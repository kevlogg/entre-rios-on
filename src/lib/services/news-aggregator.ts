import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { createAdminClient } from '@/lib/supabase/admin';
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
      const rawImg = img.attr('src') || img.attr('data-src') || img.attr('data-lazy-src') || img.attr('srcset') || '';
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

      const ogImg = $art('meta[property="og:image"]').attr('content') || $art('meta[name="twitter:image"]').attr('content');
      if (ogImg && !ogImg.includes('logo') && !ogImg.includes('placeholder') && !ogImg.includes('favicon')) {
        imageUrl = ogImg.startsWith('http') ? ogImg : new URL(ogImg, portal.url).href;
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
    imageUrl: imageUrl || FALLBACK_IMAGES[portal.defaultCityId] || FALLBACK_IMAGES.default,
    rawText: rawText || candidate.title,
    defaultCityName: portal.defaultCityName,
    defaultCityId: portal.defaultCityId,
    provinceId: portal.provinceId,
  };
}

export type CommunityCategory = 'Festival' | 'Gastronomía' | 'Cultura' | 'Deportes' | 'Turismo' | 'Emprendedores';

function sanitizeCategory(rawCategory: string): CommunityCategory {
  const norm = (rawCategory || '').toLowerCase();
  if (norm.includes('deport') || norm.includes('futbol') || norm.includes('fútbol') || norm.includes('liga') || norm.includes('club') || norm.includes('madelon') || norm.includes('dt') || norm.includes('cancha')) return 'Deportes';
  if (norm.includes('gastro') || norm.includes('comida') || norm.includes('vino') || norm.includes('cerveza') || norm.includes('plato') || norm.includes('chef')) return 'Gastronomía';
  if (norm.includes('festiv') || norm.includes('fiesta') || norm.includes('recital') || norm.includes('show') || norm.includes('concierto')) return 'Festival';
  if (norm.includes('turis') || norm.includes('terma') || norm.includes('río') || norm.includes('rio') || norm.includes('clima') || norm.includes('inund') || norm.includes('crecida') || norm.includes('naturaleza') || norm.includes('viaje') || norm.includes('cascarudo') || norm.includes('fauna') || norm.includes('bichos')) return 'Turismo';
  if (norm.includes('emprend') || norm.includes('econ') || norm.includes('comerc') || norm.includes('agro') || norm.includes('soja') || norm.includes('dolar') || norm.includes('gobierno') || norm.includes('polit') || norm.includes('paritaria') || norm.includes('docente') || norm.includes('pyme') || norm.includes('trabajo') || norm.includes('laboral') || norm.includes('petroleo') || norm.includes('vaca muerta')) return 'Emprendedores';
  return 'Cultura';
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
6. La categoría DEBE ser exactamente UNA de las siguientes 6: 'Emprendedores' (para Economía, Mercados, Empresas y Finanzas), 'Cultura' (para Sociedad, Política y Mundo), 'Deportes' (para Deportes), 'Turismo' (para Geopolítica y Destinos), 'Gastronomía', 'Festival'.
7. Identificá la ciudad como "${story.defaultCityName}".

NOTICIA DE REFERENCIA:
Título: ${story.originalTitle}
Texto:
${story.rawText}

Respondé EXCLUSIVAMENTE en formato JSON válido con la siguiente estructura:
{
  "title": "string",
  "category": "Emprendedores",
  "cityName": "${story.defaultCityName}",
  "cityId": "${story.defaultCityId}",
  "excerpt": "string",
  "content": "string",
  "readTimeMinutes": 3
}`
    : `Actuá como redactor periodístico profesional del portal regional ON MÁS (de Santa Fe y Entre Ríos).
Reescribí la siguiente noticia para nuestro portal con estilo informativo ágil, neutral, claro y atrapante.

REGLAS ESTRICTAS:
1. NO copies frases textuales idénticas ni plagio literal.
2. NO menciones el medio de origen bajo ninguna circunstancia (nunca menciones a ${story.portalName}, diarios, emisoras, etc.).
3. Generá un título nuevo propio, claro y de alto impacto.
4. Redactá un copete/resumen de 2 líneas informativas.
5. Redactá el cuerpo de la nota en 3 o 4 párrafos bien desarrollados y fluidos.
6. La categoría DEBE ser exactamente UNA de las siguientes 6: 'Cultura', 'Deportes', 'Emprendedores', 'Turismo', 'Gastronomía', 'Festival'.
7. Identificá la ciudad correspondiente (o usá "${story.defaultCityName}" si es general).

NOTICIA DE REFERENCIA:
Título: ${story.originalTitle}
Texto:
${story.rawText}

Respondé EXCLUSIVAMENTE en formato JSON válido con la siguiente estructura:
{
  "title": "string",
  "category": "Cultura",
  "cityName": "${story.defaultCityName}",
  "cityId": "${story.defaultCityId}",
  "excerpt": "string",
  "content": "string",
  "readTimeMinutes": 3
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

const KNOWN_PLACEHOLDER_IMAGE_HASHES = new Set([
  '6797a5e21db470bd944e0ccb539a803d', // Bing News generic typewriter "News"
  '592b3f5d000cb9e909792c6226d559c8', // Bing News generic typewriter "News" variant
]);

/**
 * Downloads full-resolution scraped image respecting anti-hotlinking headers,
 * rejects known generic placeholders or duplicate image hashes,
 * and uploads it directly to Supabase Storage so that it serves at 100% crystal-clear quality.
 */
async function persistImageToSupabaseStorage(
  imageUrl: string,
  referer: string,
  portalId: string,
  usedImageHashes?: Set<string>
): Promise<string | null> {
  if (!imageUrl || imageUrl.startsWith('/images/')) return null;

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
    });

    // Fallback if o_ fails on El Once: retry original cleanUrl
    if (!res.ok && targetUrl !== cleanUrl) {
      res = await fetch(cleanUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Referer': referer,
        },
      });
    }

    if (!res.ok) return null;

    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.startsWith('image/')) return null;

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 2500) return null; // Demasiado pequeño, ícono o respuesta vacía

    const hash = crypto.createHash('md5').update(buffer).digest('hex');
    if (KNOWN_PLACEHOLDER_IMAGE_HASHES.has(hash)) {
      console.warn(`[News Image] Rejected generic placeholder image (${hash}) for ${portalId}`);
      return null;
    }
    if (usedImageHashes?.has(hash)) {
      console.warn(`[News Image] Rejected duplicate image (${hash}) for ${portalId}`);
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

/**
 * Searches for a real, story-specific photo when the primary source image is missing,
 * blocked, or a generic placeholder (like Bing's typewriter "News" image).
 */
async function findCharacteristicNewsImage(
  title: string,
  portalId: string,
  usedImageHashes: Set<string>
): Promise<string | null> {
  const keywords = extractTitleKeywords(title).slice(0, 6).join(' ');
  if (!keywords) return null;

  try {
    const rssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(keywords)}&format=rss&mkt=es-ar`;
    const res = await fetch(rssUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'application/xml,text/xml,*/*',
      },
      next: { revalidate: 0 },
    });

    if (res.ok) {
      const xml = await res.text();
      const $ = cheerio.load(xml, { xmlMode: true });
      const candidates = $('item')
        .toArray()
        .map((el) => $(el).find('News\\:Image, image').text().trim())
        .filter(Boolean)
        .slice(0, 8);

      for (const rawImg of candidates) {
        const uploaded = await persistImageToSupabaseStorage(
          normalizeBingThumbUrl(rawImg),
          'https://www.bing.com/',
          portalId,
          usedImageHashes
        );
        if (uploaded) return uploaded;
      }
    }
  } catch {
    // fall through to Wikimedia Commons
  }

  try {
    const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=${encodeURIComponent(keywords)}&prop=imageinfo&iiprop=url|mime&iiurlwidth=1200&format=json`;
    const wikiRes = await fetch(wikiUrl, {
      headers: { 'User-Agent': 'ONMASPortal/1.0' },
      next: { revalidate: 0 },
    });
    if (wikiRes.ok) {
      const json = await wikiRes.json().catch(() => ({}));
      const pages = Object.values(json?.query?.pages || {}) as any[];
      for (const p of pages) {
        const info = p?.imageinfo?.[0];
        const mime = String(info?.mime || '');
        const imgUrl = info?.thumburl || info?.url;
        if (imgUrl && (mime.includes('jpeg') || mime.includes('png') || mime.includes('webp'))) {
          const uploaded = await persistImageToSupabaseStorage(
            imgUrl,
            'https://commons.wikimedia.org/',
            portalId,
            usedImageHashes
          );
          if (uploaded) return uploaded;
        }
      }
    }
  } catch {
    // ignore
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
          imageUrl: imageUrl || 'https://images.unsplash.com/photo-1585829365295-ab7cd400c167?w=1200&q=85',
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
      let persistedImageUrl = await persistImageToSupabaseStorage(
        scraped.imageUrl || '',
        scraped.portalId === 'reuters' ? 'https://www.reuters.com/' : scraped.articleUrl,
        scraped.portalId,
        usedImageHashes
      );

      if (!persistedImageUrl) {
        persistedImageUrl = await findCharacteristicNewsImage(
          rewritten.title || scraped.originalTitle,
          scraped.portalId,
          usedImageHashes
        );
      }

      const formattedDate = new Date().toLocaleDateString('es-AR', {
        timeZone: 'America/Argentina/Buenos_Aires',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });

      const storyWithTracking = `${rewritten.content}\n\n<!-- portal:${scraped.portalId} url:${scraped.articleUrl} -->`;

      const VALID_CITY_IDS = new Set([
        'santa-fe-capital', 'rosario', 'rafaela', 'reconquista', 'santo-tome', 'esperanza',
        'venado-tuerto', 'sauce-viejo', 'parana', 'concordia', 'gualeguaychu', 'colon',
        'concepcion-del-uruguay', 'victoria', 'federacion', 'villaguay', 'chajari', 'la-paz'
      ]);
      const resolvedCityId = VALID_CITY_IDS.has(rewritten.cityId) ? rewritten.cityId : scraped.defaultCityId;

      const { error: insertError } = await supabase.from('community_events').insert({
        title: rewritten.title,
        category: sanitizeCategory(rewritten.category),
        date: today,
        formatted_date: formattedDate,
        location: rewritten.cityName || scraped.defaultCityName,
        province_id: scraped.provinceId,
        city_id: resolvedCityId,
        city_name: rewritten.cityName || scraped.defaultCityName,
        image_url: persistedImageUrl || FALLBACK_IMAGES[scraped.defaultCityId] || FALLBACK_IMAGES.default,
        read_time_minutes: rewritten.readTimeMinutes || 3,
        excerpt: rewritten.excerpt,
        full_story: storyWithTracking,
        is_featured: true,
        author_name: scraped.portalId === 'reuters' ? 'ON MÁS Internacional' : 'Redacción ON MÁS',
        author_avatar_url: '/images/avatar-author.jpg',
        status: 'APPROVED',
      });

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
