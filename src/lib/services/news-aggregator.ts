import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  classifyNewsCategory,
  embedCategoryInStory,
  isCategoryCheckConstraintError,
  toLegacyDbCategory,
} from '@/lib/utils/news-categories';
import { areTitlesSimilar, extractTitleKeywords, interleaveNewsLists } from '@/lib/utils/news-mix';

export interface RegionalPortalSource {
  id: string;
  name: string;
  url: string;
  defaultCityName: string;
  defaultCityId: string;
  provinceId: string;
}

export const REGIONAL_PORTALS: RegionalPortalSource[] = [
  {
    id: 'elonce',
    name: 'El Once',
    url: 'https://www.elonce.com/',
    defaultCityName: 'Paraná / Región',
    defaultCityId: 'parana',
    provinceId: 'entre-rios',
  },
  {
    id: 'ellitoral',
    name: 'El Litoral',
    url: 'https://www.ellitoral.com/',
    defaultCityName: 'Santa Fe Capital',
    defaultCityId: 'santa-fe-capital',
    provinceId: 'santa-fe',
  },
  {
    id: 'airedesantafe',
    name: 'Aire de Santa Fe',
    url: 'https://www.airedesantafe.com.ar/',
    defaultCityName: 'Santa Fe Capital',
    defaultCityId: 'santa-fe-capital',
    provinceId: 'santa-fe',
  },
  {
    id: 'rosario3',
    name: 'Rosario3',
    url: 'https://www.rosario3.com/',
    defaultCityName: 'Rosario',
    defaultCityId: 'rosario',
    provinceId: 'santa-fe',
  },
  {
    id: 'unosantafe',
    name: 'Uno Santa Fe',
    url: 'https://www.unosantafe.com.ar/',
    defaultCityName: 'Santa Fe Capital',
    defaultCityId: 'santa-fe-capital',
    provinceId: 'santa-fe',
  },
  {
    id: 'diarioriouruguay',
    name: 'Diario Río Uruguay',
    url: 'https://www.diarioriouruguay.com.ar/',
    defaultCityName: 'Concordia',
    defaultCityId: 'concordia',
    provinceId: 'entre-rios',
  },
  {
    id: 'eldiaonline',
    name: 'El Día Online',
    url: 'https://www.eldiaonline.com/',
    defaultCityName: 'Gualeguaychú',
    defaultCityId: 'gualeguaychu',
    provinceId: 'entre-rios',
  },
  {
    id: 'unoentrerios',
    name: 'UNO Entre Ríos',
    url: 'https://www.unoentrerios.com.ar/',
    defaultCityName: 'Paraná / Entre Ríos',
    defaultCityId: 'parana',
    provinceId: 'entre-rios',
  },
];

const REGIONAL_DAILY_LIMIT = 8;
const REUTERS_DAILY_LIMIT = 2;

interface RawScrapedStory {
  portalId: string;
  portalName: string;
  originalTitle: string;
  articleUrl: string;
  imageUrl?: string;
  rawText: string;
  defaultCityName: string;
  defaultCityId: string;
  provinceId: string;
}

interface RewrittenStory {
  title: string;
  category: string;
  cityName: string;
  cityId: string;
  excerpt: string;
  content: string;
  readTimeMinutes: number;
  imageSearchQueries?: string[];
}

const FALLBACK_IMAGES: Record<string, string> = {
  'santa-fe-capital': '/images/city-santa-fe-capital.jpg',
  'rosario': '/images/city-rosario.jpg',
  'parana': '/images/city-parana.jpg',
  'concordia': '/images/city-concordia.jpg',
  'colon': '/images/city-colon.jpg',
  'gualeguaychu': '/images/city-gualeguaychu.jpg',
  'default': '/images/commerce-bodega.jpg',
};

/**
 * Normalizes Bing News thumbnail URLs (`bing.com/th`) to full-bleed 1200x630 HD
 * using `c=7&rs=1` (crop-to-fill) instead of `c=14` (which adds white padding bars).
 */
function normalizeBingThumbUrl(rawUrl: string): string {
  const clean = (rawUrl || '').split('#')[0].trim().replace(/^http:\/\//i, 'https://');
  if (!clean) return '';
  if (clean.includes('bing.com/th')) {
    const base = clean.split('&')[0];
    return `${base}&w=1200&h=630&c=7&rs=1&qlt=95`;
  }
  return clean;
}

interface PortalCandidate {
  title: string;
  link: string;
  imageUrl: string;
}

/**
 * Scrapes multiple candidate headlines from a regional portal homepage so duplicates can be skipped.
 */
async function scrapePortalCandidateStories(
  portal: RegionalPortalSource,
  limit = 6
): Promise<PortalCandidate[]> {
  try {
    const res = await fetch(portal.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-AR,es;q=0.9',
      },
      next: { revalidate: 0 },
    });

    if (!res.ok) return [];
    const html = await res.text();
    const $ = cheerio.load(html);

    const IGNORE_PATTERNS = [
      /horóscopo/i, /pronóstico/i, /quiniela/i, /clima hoy/i, /efemérides/i,
      /clasificados/i, /radio en vivo/i, /vivo/i, /sorteo/i
    ];

    const candidates: PortalCandidate[] = [];
    const seenLinks = new Set<string>();

    const pushCandidate = (rawTitle: string, rawHref: string, rawImg: string) => {
      if (candidates.length >= limit) return;
      const text = (rawTitle || '').trim().replace(/\s+/g, ' ');
      if (text.length < 25 || IGNORE_PATTERNS.some((p) => p.test(text))) return;
      if (!rawHref) return;

      const link = rawHref.startsWith('http') ? rawHref : new URL(rawHref, portal.url).href;
      const cleanLink = link.toLowerCase().trim();
      if (seenLinks.has(cleanLink)) return;
      seenLinks.add(cleanLink);

      let imageUrl = rawImg ? rawImg.split(' ')[0].trim() : '';
      if (imageUrl && !imageUrl.startsWith('http')) {
        imageUrl = new URL(imageUrl, portal.url).href;
      }

      candidates.push({ title: text, link, imageUrl });
    };

    $('article, .nota, .article, .card-noticia, .main-story, .story, .c-story, div[class*="nota"], div[class*="card"]').each((_, el) => {
      if (candidates.length >= limit) return;
      const heading = $(el).find('h1, h2, h3, .title, .titular').first();
      const text = (heading.text() || '').trim().replace(/\s+/g, ' ');

      let href = '';
      const headingA = heading.is('a') ? heading : heading.find('a[href]').first();
      const hA = headingA.attr('href');
      if (
        hA &&
        hA !== '#' &&
        !hA.startsWith('#') &&
        !hA.startsWith('javascript:') &&
        !hA.includes('/autor/') &&
        !hA.includes('/tag/') &&
        !hA.includes('/usuario/')
      ) {
        href = hA;
      }

      if (!href) {
        $(el).find('a[href]').each((_, aEl) => {
          if (href) return;
          const h = $(aEl).attr('href');
          if (
            h &&
            h !== '#' &&
            !h.startsWith('#') &&
            !h.startsWith('javascript:') &&
            !h.includes('/autor/') &&
            !h.includes('/tag/') &&
            !h.includes('/usuario/') &&
            (h.includes('/') || h.startsWith('http'))
          ) {
            href = h;
          }
        });
      }

      const img = $(el).find('img').first();
      const rawCandidates = [
        img.attr('data-src'),
        img.attr('data-lazy-src'),
        img.attr('data-original'),
        img.attr('src'),
        img.attr('srcset'),
      ];
      let rawImg = '';
      for (const candidate of rawCandidates) {
        const firstToken = (candidate || '').split(',')[0].trim().split(/\s+/)[0].trim();
        if (firstToken && !firstToken.startsWith('data:') && !isGenericOrFallbackImageUrl(firstToken)) {
          rawImg = firstToken;
          break;
        }
      }
      pushCandidate(text, href, rawImg);
    });

    if (candidates.length < limit) {
      $('h1 a, h2 a, h3 a').each((_, el) => {
        if (candidates.length >= limit) return;
        const text = $(el).text().trim().replace(/\s+/g, ' ');
        const href = $(el).attr('href') || '';
        if (
          href &&
          href !== '#' &&
          !href.startsWith('#') &&
          !href.includes('/autor/') &&
          !href.includes('/tag/')
        ) {
          pushCandidate(text, href, '');
        }
      });
    }

    return candidates;
  } catch (err) {
    console.warn(`Error scraping ${portal.name}:`, (err as Error).message);
    return [];
  }
}

/**
 * Fetches full article paragraphs and og:image for a selected regional candidate.
 */
async function enrichPortalCandidate(
  portal: RegionalPortalSource,
  candidate: PortalCandidate
): Promise<RawScrapedStory> {
  let imageUrl = candidate.imageUrl;
  let rawText = '';

  try {
    const articleRes = await fetch(candidate.link, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      },
    });
    if (articleRes.ok) {
      const articleHtml = await articleRes.text();
      const $art = cheerio.load(articleHtml);

      const metaCandidates = [
        $art('meta[property="og:image:secure_url"]').attr('content'),
        $art('meta[property="og:image"]').attr('content'),
        $art('meta[name="twitter:image"]').attr('content'),
      ];
      let pickedImg = '';
      for (const candidate of metaCandidates) {
        if (!candidate) continue;
        const resolved = candidate.startsWith('http') ? candidate.trim() : new URL(candidate.trim(), portal.url).href;
        if (!isGenericOrFallbackImageUrl(resolved)) {
          pickedImg = resolved;
          break;
        }
      }

      if (!pickedImg) {
        $art('article img, .article-body img, .cuerpo img, .entry-content img, .detail-body img, figure img').each((_, imgEl) => {
          if (pickedImg) return;
          const raw =
            $art(imgEl).attr('data-src') ||
            $art(imgEl).attr('data-lazy-src') ||
            $art(imgEl).attr('data-original') ||
            $art(imgEl).attr('src') ||
            '';
          const clean = raw.split(',')[0].trim().split(/\s+/)[0].trim();
          if (!clean || clean.startsWith('data:')) return;
          const resolved = clean.startsWith('http') ? clean : new URL(clean, portal.url).href;
          if (!isGenericOrFallbackImageUrl(resolved)) {
            pickedImg = resolved;
          }
        });
      }

      if (pickedImg) {
        imageUrl = pickedImg;
      } else if (isGenericOrFallbackImageUrl(imageUrl)) {
        imageUrl = '';
      }

      const paragraphs: string[] = [];
      $art('article p, .article-body p, .cuerpo p, .entry-content p, .detail-body p, p').each((_, pel) => {
        const pText = $art(pel).text().trim().replace(/\s+/g, ' ');
        if (pText.length > 45 && !pText.toLowerCase().includes('suscribite') && !pText.toLowerCase().includes('derechos reservados')) {
          paragraphs.push(pText);
        }
      });
      rawText = paragraphs.slice(0, 6).join('\n\n');
    }
  } catch {
    rawText = candidate.title;
  }

  return {
    portalId: portal.id,
    portalName: portal.name,
    originalTitle: candidate.title,
    articleUrl: candidate.link,
    imageUrl: isGenericOrFallbackImageUrl(imageUrl) ? '' : imageUrl,
    rawText: rawText || candidate.title,
    defaultCityName: portal.defaultCityName,
    defaultCityId: portal.defaultCityId,
    provinceId: portal.provinceId,
  };
}

/**
 * Rewrites news story using Gemini Flash API
 */
async function rewriteNewsWithGemini(story: RawScrapedStory): Promise<RewrittenStory | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const isReuters = story.portalId === 'reuters';

  const prompt = isReuters
    ? `Actuá como redactor periodístico profesional de la sección Internacional, Negocios y Sociedad del portal ON MÁS.
Reescribí la siguiente noticia internacional de alto impacto para nuestro portal con estilo informativo ágil, neutral, claro y atrapante en perfecto español neutro.

REGLAS ESTRICTAS:
1. NO copies frases textuales idénticas ni plagio literal.
2. NO menciones cables ni agencias de origen (nunca menciones a Reuters, agencias, emisoras ni fuentes ajenas). Redactá como cobertura propia y cuidada de ON MÁS Internacional.
3. Generá un título nuevo propio, periodísticamente claro, verídico y de alto impacto en español.
4. Redactá un copete/resumen de 2 líneas informativas.
5. Redactá el cuerpo de la nota en 3 o 4 párrafos bien desarrollados, fluidos y de excelente calidad periodística.
6. La categoría DEBE ser exactamente UNA de las siguientes: 'Internacional' (para Geopolítica, Defensa, Conflictos y Mundo), 'Economía' (para Mercados, Finanzas, Empresas, Comercio y Energía), 'Política' (para Gobiernos, Elecciones y Diplomacia), 'Sociedad' (para Salud, Educación, Ciencia y Justicia), 'Deportes', 'Cultura', 'Turismo'.
7. Identificá la ciudad como "${story.defaultCityName}".
8. Generá "imageSearchQueries": 2 consultas cortas (2 a 4 palabras clave concretas con los protagonistas, empresas, países o lugares reales de la nota, sin adjetivos ni palabras de relleno, por ejemplo ["Javier Milei Mercosur Union Europea", "Commerzbank UniCredit"]).

NOTICIA DE REFERENCIA:
Título: ${story.originalTitle}
Texto:
${story.rawText}

Respondé EXCLUSIVAMENTE en formato JSON válido con la siguiente estructura:
{
  "title": "string",
  "category": "Economía",
  "cityName": "${story.defaultCityName}",
  "cityId": "${story.defaultCityId}",
  "excerpt": "string",
  "content": "string",
  "readTimeMinutes": 3,
  "imageSearchQueries": ["string", "string"]
}`
    : `Actuá como redactor periodístico profesional del portal regional ON MÁS (de Santa Fe y Entre Ríos).
Reescribí la siguiente noticia para nuestro portal con estilo informativo ágil, neutral, claro y atrapante.

REGLAS ESTRICTAS:
1. NO copies frases textuales idénticas ni plagio literal.
2. NO menciones el medio de origen bajo ninguna circunstancia (nunca menciones a ${story.portalName}, diarios, emisoras, etc.).
3. Generá un título nuevo propio, claro y de alto impacto.
4. Redactá un copete/resumen de 2 líneas informativas.
5. Redactá el cuerpo de la nota en 3 o 4 párrafos bien desarrollados y fluidos.
6. La categoría DEBE ser exactamente UNA de las siguientes según el tema real de la nota:
   - 'Policiales': delitos, ataques, robos, secuestro de vehículos, picadas clandestinas, operativos policiales, detenciones, búsquedas de personas, causas penales.
   - 'Política': elecciones, partidos políticos, gobierno, legislatura, funcionarios, medidas oficiales.
   - 'Economía': inflación, dólar, industria, agro, paritarias, presupuesto, finanzas, comercio.
   - 'Sociedad': servicios, transporte, educación, universidades, salud, justicia civil, reclamos vecinales, desalojos.
   - 'Clima': alertas meteorológicas, tormentas, lluvias, crecidas o bajantes del río.
   - 'Deportes': únicamente competencias deportivas, partidos, torneos, clubes en competencia o atletas (NO uses Deportes para picadas clandestinas ni desalojos).
   - 'Turismo': destinos, termas, escapadas, paseos turísticos.
   - 'Gastronomía': comidas, bebidas, bodegas, cocina regional.
   - 'Festival': festivales, fiestas populares, recitales.
   - 'Cultura': únicamente arte, museos, libros, teatro, música, patrimonio o fundaciones culturales (NO uses Cultura para policiales, política ni clima).
   - 'Emprendedores': pymes, ferias de emprendedores, proyectos productivos locales.
   - 'Actualidad': información general si no encaja en las anteriores.
7. Identificá la ciudad correspondiente (o usá "${story.defaultCityName}" si es general).
8. Generá "imageSearchQueries": 2 consultas cortas (2 a 4 palabras clave concretas con protagonistas, lugares o hechos reales de la nota para buscar foto periodística).

NOTICIA DE REFERENCIA:
Título: ${story.originalTitle}
Texto:
${story.rawText}

Respondé EXCLUSIVAMENTE en formato JSON válido con la siguiente estructura:
{
  "title": "string",
  "category": "Sociedad",
  "cityName": "${story.defaultCityName}",
  "cityId": "${story.defaultCityId}",
  "excerpt": "string",
  "content": "string",
  "readTimeMinutes": 3,
  "imageSearchQueries": ["string", "string"]
}`;

  const models = ['gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];

  for (const model of models) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);

      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (res.status === 200) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text) as RewrittenStory;
          return parsed;
        }
      } else {
        console.warn(`[Gemini Rewrite] Model ${model} returned status ${res.status}. Falling back to next model...`);
      }
    } catch (err) {
      console.warn(`[Gemini Rewrite] Model ${model} failed:`, (err as Error).message);
    }
  }

  return null;
}

export const KNOWN_PLACEHOLDER_IMAGE_HASHES = new Set([
  '6797a5e21db470bd944e0ccb539a803d', // Bing News generic typewriter "News"
  '592b3f5d000cb9e909792c6226d559c8', // Bing News generic typewriter "News" variant
]);

const GENERIC_IMAGE_URL_PATTERN =
  /(?:^|[\/._-])(logo|favicon|placeholder|default[-_]?share|default[-_]?og|avatar|blank|spacer|pixel|no[-_]?image|sin[-_]?imagen)(?:[\/._-]|$)/i;

export function isGenericOrFallbackImageUrl(url?: string | null): boolean {
  const clean = (url || '').trim();
  if (!clean) return true;
  if (clean.startsWith('/images/') || clean.startsWith('data:')) return true;
  if (clean.includes('images.unsplash.com/photo-1585829365295')) return true;

  try {
    const parsed = new URL(clean);
    if (GENERIC_IMAGE_URL_PATTERN.test(parsed.pathname)) return true;
  } catch {
    if (clean.startsWith('/')) return true;
    if (GENERIC_IMAGE_URL_PATTERN.test(clean)) return true;
  }

  return false;
}

/**
 * Downloads full-resolution scraped image respecting anti-hotlinking headers,
 * rejects known generic placeholders, low-res icons, extreme aspect ratios, or duplicate hashes,
 * and uploads it directly to Supabase Storage so that it serves at 100% crystal-clear quality.
 */
export async function persistImageToSupabaseStorage(
  imageUrl: string,
  referer: string,
  portalId: string,
  usedImageHashes?: Set<string>
): Promise<string | null> {
  if (isGenericOrFallbackImageUrl(imageUrl)) return null;

  // Strip hash fragments or cache-busters before fetching
  const cleanUrl = imageUrl.split('#')[0].trim();
  let targetUrl = cleanUrl;
  if (portalId === 'elonce') {
    targetUrl = cleanUrl.replace(/\/(xs_|s_|m_|l_)/, '/o_');
  } else if (portalId === 'ellitoral') {
    // Reemplazar thumbnails de 300x200 o 248x166 por el banner maestro 1300x655
    targetUrl = cleanUrl.replace(/_([0-9]+x[0-9]+)__/, '_1300x655__');
  } else if (targetUrl.includes('bing.com/th')) {
    // Asegurar máxima resolución 1200x630 sin bordes blancos
    targetUrl = normalizeBingThumbUrl(cleanUrl);
  }

  try {
    const supabase = createAdminClient();
    let res = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Referer': referer,
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(10000),
    });

    // Fallback if o_ fails on El Once: retry original cleanUrl
    if (!res.ok && targetUrl !== cleanUrl) {
      res = await fetch(cleanUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Referer': referer,
        },
        signal: AbortSignal.timeout(10000),
      });
    }

    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.startsWith('image/')) return null;

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 4000) return null; // Demasiado pequeño, ícono o respuesta vacía

    const hash = crypto.createHash('md5').update(buffer).digest('hex');
    if (KNOWN_PLACEHOLDER_IMAGE_HASHES.has(hash)) {
      console.warn(`[News Image] Rejected generic placeholder image (${hash}) for ${portalId}`);
      return null;
    }
    if (usedImageHashes?.has(hash)) {
      console.warn(`[News Image] Rejected duplicate image (${hash}) for ${portalId}`);
      return null;
    }

    // Validate real raster image dimensions and aspect ratio
    try {
      const meta = await sharp(buffer).metadata();
      if (!meta.width || !meta.height || meta.format === 'svg') {
        console.warn(`[News Image] Rejected non-raster/invalid image (${meta.format}) for ${portalId}`);
        return null;
      }
      if (meta.width < 400 || meta.height < 250) {
        console.warn(`[News Image] Rejected low-res image (${meta.width}x${meta.height}) for ${portalId}`);
        return null;
      }
      const ratio = meta.width / meta.height;
      if (ratio > 4.0 || ratio < 1 / 2.8) {
        console.warn(`[News Image] Rejected extreme aspect ratio (${meta.width}x${meta.height}) for ${portalId}`);
        return null;
      }
    } catch {
      console.warn(`[News Image] Rejected unreadable image buffer for ${portalId}`);
      return null;
    }

    const effectiveType = contentType || 'image/jpeg';
    const ext = effectiveType.includes('webp') ? 'webp' : effectiveType.includes('png') ? 'png' : 'jpg';
    const storagePath = `news/${Date.now()}-${portalId}-${Math.random().toString(36).substring(2, 7)}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('commerces')
      .upload(storagePath, buffer, {
        contentType: effectiveType,
        upsert: true,
      });

    if (uploadError) {
      console.warn('Storage upload error for news:', uploadError.message);
      return null;
    }

    usedImageHashes?.add(hash);
    const { data: pubData } = supabase.storage.from('commerces').getPublicUrl(storagePath);
    return pubData.publicUrl || null;
  } catch (err) {
    console.warn('Error persisting image to Supabase:', err);
    return null;
  }
}

export interface FindNewsImageOptions {
  title: string;
  originalTitle?: string;
  searchQueries?: string[];
  portalId: string;
  usedImageHashes?: Set<string>;
  isInternational?: boolean;
}

function isRelevantNewsCandidate(candidateTitle: string, query: string, referenceTitles: string[]): boolean {
  const candKw = new Set(extractTitleKeywords(candidateTitle));
  if (candKw.size === 0) return false;

  const refKw = new Set<string>();
  for (const ref of referenceTitles) {
    for (const w of extractTitleKeywords(ref)) refKw.add(w);
  }
  const queryKw = extractTitleKeywords(query);
  for (const w of queryKw) refKw.add(w);

  let shared = 0;
  for (const w of candKw) {
    if (refKw.has(w)) shared++;
  }

  const required = queryKw.length <= 2 ? 1 : 2;
  return shared >= required;
}

function buildSearchQueries(opts: FindNewsImageOptions): string[] {
  const queries: string[] = [];
  const seen = new Set<string>();
  const add = (q?: string) => {
    const clean = (q || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const words = clean.split(' ').filter(Boolean);
    if (words.length < 2) return;
    const trimmed = words.slice(0, 6).join(' ');
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      queries.push(trimmed);
    }
  };

  for (const sq of opts.searchQueries || []) {
    add(sq);
  }

  if (opts.originalTitle) {
    const origKw = extractTitleKeywords(opts.originalTitle);
    add(origKw.slice(0, 5).join(' '));
    add(origKw.slice(0, 3).join(' '));
  }

  const titleKw = extractTitleKeywords(opts.title);
  add(titleKw.slice(0, 5).join(' '));
  add(titleKw.slice(0, 3).join(' '));

  return queries;
}

/**
 * Searches for a real, story-specific photo when the primary source image is missing,
 * blocked, or a generic placeholder (like Bing's typewriter "News" image).
 * Queries Bing News RSS (thumb + article og:image) and Wikimedia Commons with relevance guards.
 */
export async function findCharacteristicNewsImage(
  titleOrOptions: string | FindNewsImageOptions,
  portalIdArg?: string,
  usedImageHashesArg?: Set<string>
): Promise<string | null> {
  const opts: FindNewsImageOptions =
    typeof titleOrOptions === 'string'
      ? {
          title: titleOrOptions,
          portalId: portalIdArg || 'news',
          usedImageHashes: usedImageHashesArg,
        }
      : titleOrOptions;

  const queries = buildSearchQueries(opts);
  if (queries.length === 0) return null;

  const referenceTitles = [opts.title, opts.originalTitle || ''].filter(Boolean);
  const markets = opts.isInternational ? ['es-ar', 'en-us'] : ['es-ar'];

  for (const mkt of markets) {
    for (const query of queries) {
      try {
        const rssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&mkt=${mkt}`;
        const res = await fetch(rssUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Accept': 'application/xml,text/xml,*/*',
          },
          next: { revalidate: 0 },
          signal: AbortSignal.timeout(8000),
        });

        if (!res.ok) continue;
        const xml = await res.text();
        const $ = cheerio.load(xml, { xmlMode: true });

        const matchedItems: Array<{ title: string; link: string; rawImg: string }> = [];
        $('item').each((_, el) => {
          const itemTitle = $(el).find('title').text().trim();
          if (!isRelevantNewsCandidate(itemTitle, query, referenceTitles)) return;
          const rawLink = $(el).find('link').text().trim();
          const urlMatch = rawLink.match(/[?&]url=([^&]+)/);
          let link = rawLink;
          if (urlMatch) {
            try {
              link = decodeURIComponent(urlMatch[1]);
            } catch {}
          }
          const rawImg = $(el).find('News\\:Image, image').text().trim();
          matchedItems.push({ title: itemTitle, link, rawImg });
        });

        // 1a) Try Bing News RSS embedded thumbnails first
        for (const item of matchedItems.slice(0, 6)) {
          if (!item.rawImg) continue;
          const uploaded = await persistImageToSupabaseStorage(
            normalizeBingThumbUrl(item.rawImg),
            'https://www.bing.com/',
            opts.portalId,
            opts.usedImageHashes
          );
          if (uploaded) return uploaded;
        }

        // 1b) Fall back to scraping og:image from up to 4 matched news articles
        for (const item of matchedItems.slice(0, 4)) {
          if (!item.link || !/^https?:\/\//i.test(item.link)) continue;
          try {
            const artRes = await fetch(item.link, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              },
              signal: AbortSignal.timeout(6000),
            });
            if (!artRes.ok) continue;
            const html = await artRes.text();
            const $art = cheerio.load(html);
            const ogImg =
              $art('meta[property="og:image:secure_url"]').attr('content') ||
              $art('meta[property="og:image"]').attr('content') ||
              $art('meta[name="twitter:image"]').attr('content') ||
              '';
            if (!ogImg) continue;
            const resolved = ogImg.startsWith('http') ? ogImg.trim() : new URL(ogImg.trim(), item.link).href;
            const uploaded = await persistImageToSupabaseStorage(
              resolved,
              item.link,
              opts.portalId,
              opts.usedImageHashes
            );
            if (uploaded) return uploaded;
          } catch {
            // ignore unreachable publisher article
          }
        }
      } catch {
        // continue to next query/market
      }
    }
  }

  // 2) Wikimedia Commons entity lookup (short 2-3 word queries, excluding logos/flags/maps/SVGs)
  const WIKI_IGNORE_FILE = /logo|icon|flag|escudo|coat|map|svg|seal|symbol|emblem|banner/i;
  for (const query of queries.slice(0, 3)) {
    const wikiQuery = query.split(' ').slice(0, 3).join(' ');
    try {
      const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=${encodeURIComponent(wikiQuery)}&prop=imageinfo&iiprop=url|mime&iiurlwidth=1200&format=json`;
      const wikiRes = await fetch(wikiUrl, {
        headers: { 'User-Agent': 'ONMASPortal/1.0 (https://onmasportal.com.ar)' },
        next: { revalidate: 0 },
        signal: AbortSignal.timeout(7000),
      });
      if (!wikiRes.ok) continue;
      const json = await wikiRes.json().catch(() => ({}));
      const pages = Object.values(json?.query?.pages || {}) as any[];
      for (const p of pages) {
        const pageTitle = String(p?.title || '');
        if (WIKI_IGNORE_FILE.test(pageTitle)) continue;
        const info = p?.imageinfo?.[0];
        const mime = String(info?.mime || '');
        const imgUrl = info?.thumburl || info?.url;
        if (imgUrl && (mime.includes('jpeg') || mime.includes('png') || mime.includes('webp'))) {
          const uploaded = await persistImageToSupabaseStorage(
            imgUrl,
            'https://commons.wikimedia.org/',
            opts.portalId,
            opts.usedImageHashes
          );
          if (uploaded) return uploaded;
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

/**
 * Scrapes top stories from Reuters in Spanish via authenticated Bing News RSS wire,
 * extracting high-resolution 1200x630 photos and clean Reuters URLs.
 */
export async function scrapeReutersTopStories(limit: number = 5): Promise<RawScrapedStory[]> {
  try {
    const rssUrl = 'https://www.bing.com/news/search?q=site:reuters.com&format=rss&mkt=es-ar';
    const res = await fetch(rssUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'application/xml,text/xml,*/*',
      },
      next: { revalidate: 0 },
    });

    if (!res.ok) return [];
    const xml = await res.text();
    const $ = cheerio.load(xml, { xmlMode: true });

    const rawStories: RawScrapedStory[] = [];

    $('item').each((_, el) => {
      if (rawStories.length >= limit) return;

      const title = $(el).find('title').text().trim().replace(/\s+/g, ' ');
      const rawLink = $(el).find('link').text().trim();
      const rawDesc = $(el).find('description').text().trim().replace(/\s+/g, ' ');
      const rawImg = $(el).find('News\\:Image, image').text().trim();

      // Desempaquetar URL directa de Reuters
      let articleUrl = rawLink;
      const urlMatch = rawLink.match(/[?&]url=([^&]+)/);
      if (urlMatch) {
        try {
          articleUrl = decodeURIComponent(urlMatch[1]);
        } catch { }
      }

      const imageUrl = rawImg ? normalizeBingThumbUrl(rawImg) : '';

      if (title && articleUrl && articleUrl.includes('reuters.com')) {
        rawStories.push({
          portalId: 'reuters',
          portalName: 'Reuters',
          originalTitle: title,
          articleUrl,
          imageUrl,
          rawText: `${title}\n\n${rawDesc}`,
          defaultCityName: 'Internacional / Reuters',
          defaultCityId: 'santa-fe-capital',
          provinceId: 'santa-fe',
        });
      }
    });

    return rawStories;
  } catch (err) {
    console.warn('Error scraping Reuters stories:', (err as Error).message);
    return [];
  }
}

/**
 * Main function: Syncs 10 news articles daily:
 * - 8 from Regional Portals (without repeating stories across portals or previous days)
 * - 2 from Reuters (Internacional, Finanzas & Actualidad)
 * Interleaves insertion order so `created_at DESC` serves a balanced regional/international mix.
 */
export async function syncDailyRegionalNews(force = false): Promise<{
  success: boolean;
  importedCount: number;
  results: Array<{ portal: string; title: string; success: boolean; error?: string }>;
}> {
  const supabase = createAdminClient();
  const results: Array<{ portal: string; title: string; success: boolean; error?: string }> = [];
  let importedCount = 0;

  // 1. Get recent records from DB to avoid inserting exact duplicates
  const now = new Date();
  const today = now.toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
  const { data: existingRows } = await supabase
    .from('community_events')
    .select('title, image_url, full_story, date, created_at')
    .order('created_at', { ascending: false })
    .limit(100);

  const existingTitles = new Set(
    (existingRows || []).map((r: { title: string }) => r.title.toLowerCase().trim())
  );
  const existingImages = new Set(
    (existingRows || [])
      .map((r: { image_url: string }) => r.image_url)
      .filter((img: string) => img && !img.startsWith('/images/'))
  );
  const existingUrls = new Set<string>();
  const usedImageHashes = new Set<string>(KNOWN_PLACEHOLDER_IMAGE_HASHES);
  const syncedPortalsToday = new Set<string>();
  let regionalSyncedToday = 0;
  let reutersSyncedToday = 0;

  const toArgentinaDate = (iso?: string | null) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
    } catch {
      return '';
    }
  };

  (existingRows || []).forEach((r: any) => {
    if (r.full_story) {
      const match = r.full_story.match(/<!--\s*portal:([a-z0-9_-]+)\s+url:([^\s]+)\s*-->/);
      if (match) {
        const [, portalId, url] = match;
        const normUrl = (url || '').toLowerCase().trim();
        if (normUrl && !normUrl.endsWith('/#') && !normUrl.endsWith('#') && normUrl !== 'none') {
          existingUrls.add(normUrl);
        }
        const isToday = r.date === today || (!r.date && toArgentinaDate(r.created_at) === today);
        if (isToday) {
          if (portalId === 'reuters') {
            reutersSyncedToday++;
          } else if (portalId) {
            regionalSyncedToday++;
            syncedPortalsToday.add(portalId);
          }
        }
      }
    }
  });

  const isTitleDuplicate = (candidateTitle: string) => {
    const clean = (candidateTitle || '').toLowerCase().trim();
    if (!clean) return false;
    if (existingTitles.has(clean)) return true;
    for (const existing of existingTitles) {
      if (areTitlesSimilar(existing, clean)) return true;
    }
    return false;
  };

  const isStoryDuplicate = (scraped: { originalTitle: string; articleUrl: string; imageUrl?: string }) => {
    const cleanUrl = (scraped.articleUrl || '').toLowerCase().trim();
    const isUrlDup = Boolean(cleanUrl && !cleanUrl.endsWith('/#') && !cleanUrl.endsWith('#') && existingUrls.has(cleanUrl));
    const isImgDup = Boolean(scraped.imageUrl && existingImages.has(scraped.imageUrl));
    const isTitleDup = isTitleDuplicate(scraped.originalTitle);
    return isUrlDup || isImgDup || isTitleDup;
  };

  const registerSeenStory = (title: string, url?: string, imageUrl?: string) => {
    const cleanTitle = (title || '').toLowerCase().trim();
    if (cleanTitle) existingTitles.add(cleanTitle);
    const cleanUrl = (url || '').toLowerCase().trim();
    if (cleanUrl && !cleanUrl.endsWith('/#') && !cleanUrl.endsWith('#')) {
      existingUrls.add(cleanUrl);
    }
    if (imageUrl && !imageUrl.startsWith('/images/')) {
      existingImages.add(imageUrl);
    }
  };

  // In-batch queue dedup sets strictly for Phase A & Phase B (never pollute existing* before DB insert)
  const queuedTitles = new Set<string>();
  const queuedUrls = new Set<string>();
  const queuedImages = new Set<string>();

  const isDuplicateInQueue = (scraped: { originalTitle: string; articleUrl: string; imageUrl?: string }) => {
    if (isStoryDuplicate(scraped)) return true;
    const cleanUrl = (scraped.articleUrl || '').toLowerCase().trim();
    if (cleanUrl && !cleanUrl.endsWith('/#') && !cleanUrl.endsWith('#') && queuedUrls.has(cleanUrl)) {
      return true;
    }
    if (scraped.imageUrl && queuedImages.has(scraped.imageUrl)) {
      return true;
    }
    const cleanTitle = (scraped.originalTitle || '').toLowerCase().trim();
    if (cleanTitle) {
      if (queuedTitles.has(cleanTitle)) return true;
      for (const qTitle of queuedTitles) {
        if (areTitlesSimilar(qTitle, cleanTitle)) return true;
      }
    }
    return false;
  };

  const registerQueuedStory = (title: string, url?: string, imageUrl?: string) => {
    const cleanTitle = (title || '').toLowerCase().trim();
    if (cleanTitle) queuedTitles.add(cleanTitle);
    const cleanUrl = (url || '').toLowerCase().trim();
    if (cleanUrl && !cleanUrl.endsWith('/#') && !cleanUrl.endsWith('#')) {
      queuedUrls.add(cleanUrl);
    }
    if (imageUrl && !imageUrl.startsWith('/images/')) {
      queuedImages.add(imageUrl);
    }
  };

  // Helper para procesar y guardar una noticia
  const processStory = async (scraped: RawScrapedStory) => {
    try {
      const cleanUrl = scraped.articleUrl.toLowerCase().trim();
      if (isStoryDuplicate(scraped)) {
        return { portal: scraped.portalName, title: scraped.originalTitle, success: true, error: 'Ya procesada anteriormente' };
      }

      // Reescribir con IA (Gemini)
      const rewritten = await rewriteNewsWithGemini(scraped);
      if (!rewritten || !rewritten.title) {
        return { portal: scraped.portalName, title: scraped.originalTitle, success: false, error: 'IA no devolvió texto' };
      }

      if (isTitleDuplicate(rewritten.title)) {
        return { portal: scraped.portalName, title: rewritten.title, success: true, error: 'Nota repetida omitida' };
      }

      // Persistir imagen en Supabase Storage en máxima calidad (rechazando placeholders genéricos o repetidos)
      let persistedImageUrl = scraped.imageUrl
        ? await persistImageToSupabaseStorage(
            scraped.imageUrl,
            scraped.portalId === 'reuters' ? 'https://www.reuters.com/' : scraped.articleUrl,
            scraped.portalId,
            usedImageHashes
          )
        : null;

      if (!persistedImageUrl) {
        persistedImageUrl = await findCharacteristicNewsImage({
          title: rewritten.title,
          originalTitle: scraped.originalTitle,
          searchQueries: rewritten.imageSearchQueries,
          portalId: scraped.portalId,
          usedImageHashes,
          isInternational: scraped.portalId === 'reuters',
        });
      }

      if (!persistedImageUrl) {
        return {
          portal: scraped.portalName,
          title: rewritten.title,
          success: false,
          error: 'Sin imagen real verificada para la nota',
        };
      }

      const formattedDate = new Date().toLocaleDateString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });

      const resolvedCategory = classifyNewsCategory({
        title: rewritten.title,
        excerpt: rewritten.excerpt,
        content: rewritten.content,
        sourceUrl: scraped.articleUrl,
        aiCategory: rewritten.category,
        isReuters: scraped.portalId === 'reuters',
      });

      const storyWithTracking = embedCategoryInStory(
        `${rewritten.content}\n\n<!-- portal:${scraped.portalId} url:${scraped.articleUrl} -->`,
        resolvedCategory
      );

      const VALID_CITY_IDS = new Set([
        'santa-fe-capital', 'rosario', 'rafaela', 'reconquista', 'santo-tome', 'esperanza',
        'venado-tuerto', 'sauce-viejo', 'parana', 'concordia', 'gualeguaychu', 'colon',
        'concepcion-del-uruguay', 'victoria', 'federacion', 'villaguay', 'chajari', 'la-paz'
      ]);
      const resolvedCityId = VALID_CITY_IDS.has(rewritten.cityId) ? rewritten.cityId : scraped.defaultCityId;

      const insertPayload = {
        title: rewritten.title,
        category: resolvedCategory,
        date: today,
        formatted_date: formattedDate,
        location: rewritten.cityName || scraped.defaultCityName,
        province_id: scraped.provinceId,
        city_id: resolvedCityId,
        city_name: rewritten.cityName || scraped.defaultCityName,
        image_url: persistedImageUrl,
        read_time_minutes: rewritten.readTimeMinutes || 3,
        excerpt: rewritten.excerpt,
        full_story: storyWithTracking,
        is_featured: true,
        author_name: scraped.portalId === 'reuters' ? 'ON MÁS Internacional' : 'Redacción ON MÁS',
        author_avatar_url: '/images/avatar-author.jpg',
        status: 'APPROVED',
      };

      let { error: insertError } = await supabase.from('community_events').insert(insertPayload);
      if (isCategoryCheckConstraintError(insertError)) {
        const retry = await supabase.from('community_events').insert({
          ...insertPayload,
          category: toLegacyDbCategory(resolvedCategory),
        });
        insertError = retry.error;
      }

      if (insertError) {
        return { portal: scraped.portalName, title: rewritten.title, success: false, error: insertError.message };
      }

      registerSeenStory(rewritten.title, cleanUrl, scraped.imageUrl);
      registerSeenStory(scraped.originalTitle);

      return { portal: scraped.portalName, title: rewritten.title, success: true };
    } catch (err) {
      return { portal: scraped.portalName, title: scraped.originalTitle, success: false, error: (err as Error).message };
    }
  };

  // Phase A: Scrape pending Regional Portals in parallel (target REGIONAL_DAILY_LIMIT = 8 unique stories)
  const regionalNeeded = force ? REGIONAL_DAILY_LIMIT : Math.max(0, REGIONAL_DAILY_LIMIT - regionalSyncedToday);
  const regionalScraped: RawScrapedStory[] = [];
  const regionalCandidatePools: Array<{ portal: RegionalPortalSource; candidates: PortalCandidate[] }> = [];

  if (regionalNeeded > 0) {
    const settledRegional = await Promise.allSettled(
      REGIONAL_PORTALS.map(async (portal, index) => {
        if (index > 0) {
          await new Promise((r) => setTimeout(r, index * 180));
        }
        if (!force && syncedPortalsToday.has(portal.id)) {
          return { status: 'skipped' as const, portal };
        }
        const candidates = await scrapePortalCandidateStories(portal, 6);
        if (candidates.length === 0) {
          return { status: 'failed' as const, portal };
        }
        return { status: 'ready' as const, portal, candidates };
      })
    );

    settledRegional.forEach((res, i) => {
      if (res.status === 'fulfilled') {
        const val = res.value;
        if (val.status === 'skipped') {
          results.push({
            portal: val.portal.name,
            title: 'Ya sincronizado hoy',
            success: true,
            error: 'Portal ya cuenta con informe publicado para el día de hoy',
          });
        } else if (val.status === 'failed') {
          results.push({
            portal: val.portal.name,
            title: 'No se pudo obtener noticia',
            success: false,
            error: 'Scraping falló',
          });
        } else {
          regionalCandidatePools.push({ portal: val.portal, candidates: val.candidates });
        }
      } else {
        results.push({
          portal: REGIONAL_PORTALS[i].name,
          title: '',
          success: false,
          error: res.reason?.message || 'Error desconocido',
        });
      }
    });

    // Pass 1: pick 1 unique non-duplicate story per distinct portal
    const usedCandidateLinks = new Set<string>();
    for (const pool of regionalCandidatePools) {
      if (regionalScraped.length >= regionalNeeded) break;
      const picked = pool.candidates.find((c) => {
        const cleanLink = c.link.toLowerCase().trim();
        if (usedCandidateLinks.has(cleanLink)) return false;
        return !isDuplicateInQueue({ originalTitle: c.title, articleUrl: c.link, imageUrl: c.imageUrl });
      });
      if (picked) {
        usedCandidateLinks.add(picked.link.toLowerCase().trim());
        const enriched = await enrichPortalCandidate(pool.portal, picked);
        if (!isDuplicateInQueue(enriched)) {
          registerQueuedStory(enriched.originalTitle, enriched.articleUrl, enriched.imageUrl);
          regionalScraped.push(enriched);
        }
      }
    }

    // Pass 2: if any portal failed/skipped and we still need up to regionalNeeded (8), fill from remaining candidates
    if (regionalScraped.length < regionalNeeded) {
      for (const pool of regionalCandidatePools) {
        if (regionalScraped.length >= regionalNeeded) break;
        for (const candidate of pool.candidates) {
          if (regionalScraped.length >= regionalNeeded) break;
          const cleanLink = candidate.link.toLowerCase().trim();
          if (usedCandidateLinks.has(cleanLink)) continue;
          if (isDuplicateInQueue({ originalTitle: candidate.title, articleUrl: candidate.link, imageUrl: candidate.imageUrl })) {
            continue;
          }
          usedCandidateLinks.add(cleanLink);
          const enriched = await enrichPortalCandidate(pool.portal, candidate);
          if (!isDuplicateInQueue(enriched)) {
            registerQueuedStory(enriched.originalTitle, enriched.articleUrl, enriched.imageUrl);
            regionalScraped.push(enriched);
          }
        }
      }
    }
  }

  // Phase B: Scrape Reuters (capped at REUTERS_DAILY_LIMIT = 2 daily)
  const reutersScraped: RawScrapedStory[] = [];
  try {
    const reutersNeeded = force ? REUTERS_DAILY_LIMIT : Math.max(0, REUTERS_DAILY_LIMIT - reutersSyncedToday);
    if (reutersNeeded > 0) {
      const pool = await scrapeReutersTopStories(8);
      for (const item of pool) {
        if (reutersScraped.length >= reutersNeeded) break;
        if (isDuplicateInQueue(item)) continue;
        registerQueuedStory(item.originalTitle, item.articleUrl, item.imageUrl);
        reutersScraped.push(item);
      }
    } else {
      results.push({
        portal: 'Reuters',
        title: 'Ya sincronizadas hoy',
        success: true,
        error: `Reuters ya cuenta con sus ${REUTERS_DAILY_LIMIT} informes publicados para el día de hoy`,
      });
    }
  } catch (err) {
    results.push({
      portal: 'Reuters',
      title: '',
      success: false,
      error: (err as Error).message,
    });
  }

  // Phase C: Interleave [R, R, Reu, R, R, Reu, R, R, Reu, R] and insert in REVERSE order
  // so `created_at DESC` naturally returns the mixed order with a regional headline first.
  const orderedQueue = interleaveNewsLists(regionalScraped, reutersScraped);
  for (let i = orderedQueue.length - 1; i >= 0; i--) {
    const item = orderedQueue[i];
    const res = await processStory(item);
    results.push(res);
    if (res.success && !res.error) {
      importedCount++;
      if (item.portalId !== 'reuters') {
        syncedPortalsToday.add(item.portalId);
      }
    }
    if (i > 0) {
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  return {
    success: importedCount > 0,
    importedCount,
    results,
  };
}
