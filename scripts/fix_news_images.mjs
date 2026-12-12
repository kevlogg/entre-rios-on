/**
 * Idempotent repair script for automated news articles in Supabase `community_events`.
 * Finds rows whose `image_url` is a local `/images/...` fallback, a known generic
 * placeholder (e.g. Bing's typewriter "News"), or an unreachable/low-res image,
 * fetches a real story-specific photo via Gemini entity queries + Bing News RSS
 * (+ article og:image) + Wikimedia Commons, uploads it to Supabase Storage,
 * and updates `community_events.image_url`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';

function loadEnv() {
  const candidates = ['.env.local', '.env'];
  const env = {};
  for (const fname of candidates) {
    const p = path.resolve(process.cwd(), fname);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^([^#=]+)=(.*)$/);
      if (m) {
        const key = m[1].trim();
        if (!(key in env)) {
          env[key] = m[2].trim().replace(/^['"]|['"]$/g, '');
        }
      }
    }
  }
  return env;
}

const KNOWN_PLACEHOLDER_HASHES = new Set([
  '6797a5e21db470bd944e0ccb539a803d',
  '592b3f5d000cb9e909792c6226d559c8',
]);

const STOPWORDS = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'al',
  'en', 'y', 'e', 'o', 'u', 'que', 'por', 'para', 'con', 'sin', 'sobre',
  'tras', 'ante', 'bajo', 'se', 'su', 'sus', 'es', 'son', 'fue', 'ser',
  'ha', 'han', 'hay', 'mas', 'pero', 'como', 'ya', 'le', 'lo', 'les',
  'entre', 'hasta', 'desde', 'hacia', 'donde', 'cuando', 'quien', 'cual',
]);

function extractKeywords(text) {
  const norm = (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!norm) return [];
  return norm.split(' ').filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function normalizeBingThumbUrl(rawUrl) {
  const clean = (rawUrl || '').split('#')[0].trim().replace(/^http:\/\//i, 'https://');
  if (!clean) return '';
  if (clean.includes('bing.com/th')) {
    const base = clean.split('&')[0];
    return `${base}&w=1200&h=630&c=7&rs=1&qlt=95`;
  }
  return clean;
}

function isGenericUrl(url) {
  const clean = (url || '').trim();
  if (!clean) return true;
  if (clean.startsWith('/images/') || clean.startsWith('data:')) return true;
  if (clean.includes('images.unsplash.com/photo-1585829365295')) return true;
  return /(?:^|[\/._-])(logo|favicon|placeholder|default[-_]?share|default[-_]?og|avatar|blank|spacer|pixel|no[-_]?image|sin[-_]?imagen)(?:[\/._-]|$)/i.test(
    clean
  );
}

function isRelevantCandidate(candidateTitle, query, refTitle) {
  const candKw = new Set(extractKeywords(candidateTitle));
  if (candKw.size === 0) return false;
  const refKw = new Set([...extractKeywords(refTitle), ...extractKeywords(query)]);
  let shared = 0;
  for (const w of candKw) {
    if (refKw.has(w)) shared++;
  }
  const queryKw = extractKeywords(query);
  return shared >= (queryKw.length <= 2 ? 1 : 2);
}

async function generateEntityQueries(title, excerpt, apiKey) {
  if (!apiKey) return [];
  const prompt = `Generá 3 consultas cortas (2 a 4 palabras concretas con nombres propios, empresas, países, lugares o eventos específicos, sin adjetivos ni relleno) para buscar una foto periodística real de esta noticia en Bing News o Wikimedia Commons.
Incluí al menos 1 consulta en español y 1 en inglés si es noticia internacional.

Título: ${title}
Bajada: ${excerpt || ''}

Respondé EXCLUSIVAMENTE un array JSON de strings: ["consulta 1", "consulta 2", "consulta 3"]`;

  for (const model of ['gemini-2.5-flash', 'gemini-2.0-flash']) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(10000),
        }
      );
      if (res.ok) {
        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          const parsed = JSON.parse(text);
          if (Array.isArray(parsed)) {
            return parsed.map((q) => String(q || '').trim()).filter(Boolean).slice(0, 4);
          }
        }
      }
    } catch {
      // try next model
    }
  }
  return [];
}

async function validateAndUploadImage(supabase, imageUrl, referer, portalId, usedHashes) {
  if (isGenericUrl(imageUrl)) return null;
  const targetUrl = imageUrl.includes('bing.com/th') ? normalizeBingThumbUrl(imageUrl) : imageUrl;
  try {
    const res = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
        Referer: referer,
        Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (ct && !ct.startsWith('image/')) return null;

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4000) return null;

    const hash = crypto.createHash('md5').update(buf).digest('hex');
    if (KNOWN_PLACEHOLDER_HASHES.has(hash) || usedHashes.has(hash)) return null;

    const meta = await sharp(buf).metadata();
    if (!meta.width || !meta.height || meta.format === 'svg') return null;
    if (meta.width < 400 || meta.height < 250) return null;
    const ratio = meta.width / meta.height;
    if (ratio > 4.0 || ratio < 1 / 2.8) return null;

    const finalBuf = await sharp(buf)
      .rotate()
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer();

    const rand = Math.random().toString(36).substring(2, 7);
    const storagePath = `news/repaired-${Date.now()}-${portalId}-${rand}.jpg`;
    const { error: uploadErr } = await supabase.storage
      .from('commerces')
      .upload(storagePath, finalBuf, { contentType: 'image/jpeg', upsert: true });
    if (uploadErr) return null;

    usedHashes.add(hash);
    const { data: pubData } = supabase.storage.from('commerces').getPublicUrl(storagePath);
    return pubData?.publicUrl || null;
  } catch {
    return null;
  }
}

async function searchAndPersistNewsImage(supabase, row, portalId, apiKey, usedHashes) {
  const aiQueries = await generateEntityQueries(row.title, row.excerpt, apiKey);
  const kw = extractKeywords(row.title);
  const queries = [];
  const seenQ = new Set();
  for (const q of [...aiQueries, kw.slice(0, 5).join(' '), kw.slice(0, 3).join(' ')]) {
    const clean = (q || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.split(' ').length < 2) continue;
    if (!seenQ.has(clean.toLowerCase())) {
      seenQ.add(clean.toLowerCase());
      queries.push(clean);
    }
  }

  const markets = portalId === 'reuters' ? ['es-ar', 'en-us'] : ['es-ar'];
  for (const mkt of markets) {
    for (const query of queries) {
      try {
        const rssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&mkt=${mkt}`;
        const res = await fetch(rssUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
            Accept: 'application/xml,text/xml,*/*',
          },
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) continue;
        const $ = cheerio.load(await res.text(), { xmlMode: true });
        const matches = [];
        $('item').each((_, el) => {
          const itemTitle = $(el).find('title').text().trim();
          if (!isRelevantCandidate(itemTitle, query, row.title)) return;
          const rawLink = $(el).find('link').text().trim();
          const um = rawLink.match(/[?&]url=([^&]+)/);
          let link = rawLink;
          if (um) {
            try { link = decodeURIComponent(um[1]); } catch {}
          }
          const rawImg = $(el).find('News\\:Image, image').text().trim();
          matches.push({ itemTitle, link, rawImg });
        });

        for (const m of matches.slice(0, 6)) {
          if (!m.rawImg) continue;
          const uploaded = await validateAndUploadImage(
            supabase,
            m.rawImg,
            'https://www.bing.com/',
            portalId,
            usedHashes
          );
          if (uploaded) return { url: uploaded, source: `bing-thumb:${query}` };
        }

        for (const m of matches.slice(0, 4)) {
          if (!m.link || !/^https?:\/\//i.test(m.link)) continue;
          try {
            const ar = await fetch(m.link, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
              },
              signal: AbortSignal.timeout(6000),
            });
            if (!ar.ok) continue;
            const $a = cheerio.load(await ar.text());
            const og =
              $a('meta[property="og:image:secure_url"]').attr('content') ||
              $a('meta[property="og:image"]').attr('content') ||
              $a('meta[name="twitter:image"]').attr('content') ||
              '';
            if (!og) continue;
            const resolved = og.startsWith('http') ? og.trim() : new URL(og.trim(), m.link).href;
            const uploaded = await validateAndUploadImage(
              supabase,
              resolved,
              m.link,
              portalId,
              usedHashes
            );
            if (uploaded) return { url: uploaded, source: `article-og:${query}` };
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
    }
  }

  const WIKI_IGNORE = /logo|icon|flag|escudo|coat|map|svg|seal|symbol|emblem|banner/i;
  for (const query of queries.slice(0, 4)) {
    const wikiQ = query.split(' ').slice(0, 3).join(' ');
    try {
      const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=${encodeURIComponent(wikiQ)}&prop=imageinfo&iiprop=url|mime&iiurlwidth=1200&format=json`;
      const wr = await fetch(wikiUrl, {
        headers: { 'User-Agent': 'ONMASPortal/1.0 (https://onmasportal.com.ar)' },
        signal: AbortSignal.timeout(7000),
      });
      if (!wr.ok) continue;
      const json = await wr.json().catch(() => ({}));
      const pages = Object.values(json?.query?.pages || {});
      for (const p of pages) {
        if (WIKI_IGNORE.test(String(p?.title || ''))) continue;
        const info = p?.imageinfo?.[0];
        const mime = String(info?.mime || '');
        const imgUrl = info?.thumburl || info?.url;
        if (imgUrl && (mime.includes('jpeg') || mime.includes('png') || mime.includes('webp'))) {
          const uploaded = await validateAndUploadImage(
            supabase,
            imgUrl,
            'https://commons.wikimedia.org/',
            portalId,
            usedHashes
          );
          if (uploaded) return { url: uploaded, source: `wikimedia:${wikiQ}` };
        }
      }
    } catch {
      // ignore
    }
  }

  return null;
}

async function checkNeedsRepair(row) {
  const url = (row.image_url || '').trim();
  const hasPortalMarker = /<!--\s*portal:([a-z0-9_-]+)/i.test(row.full_story || '');
  const isReuters =
    hasPortalMarker && /portal:reuters/i.test(row.full_story || '') ||
    (row.city_name || '').toLowerCase().includes('reuters');

  if (url.startsWith('/images/')) {
    // Only repair automated news rows (do not overwrite manual seed events without portal marker)
    return hasPortalMarker || isReuters ? 'LOCAL_FALLBACK' : null;
  }

  if (isGenericUrl(url)) return 'GENERIC_URL';

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return `HTTP_${res.status}`;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4000) return 'TOO_SMALL';
    const hash = crypto.createHash('md5').update(buf).digest('hex');
    if (KNOWN_PLACEHOLDER_HASHES.has(hash)) return `PLACEHOLDER_HASH:${hash}`;
    const meta = await sharp(buf).metadata();
    if (!meta.width || !meta.height || meta.width < 400 || meta.height < 250) {
      return `LOW_RES:${meta.width}x${meta.height}`;
    }
  } catch (err) {
    return `FETCH_ERR:${err.message}`;
  }
  return null;
}

async function main() {
  const env = loadEnv();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const geminiKey = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const { data: rows, error } = await supabase
    .from('community_events')
    .select('id, date, title, excerpt, city_name, image_url, ig_status, ig_card_url, full_story, created_at')
    .order('created_at', { ascending: false })
    .limit(150);

  if (error) throw error;

  const usedHashes = new Set(KNOWN_PLACEHOLDER_HASHES);
  const repairedIgIds = [];
  let fixed = 0;
  let failed = 0;

  for (const row of rows || []) {
    const reason = await checkNeedsRepair(row);
    if (!reason) continue;

    const portalMatch = (row.full_story || '').match(/<!--\s*portal:([a-z0-9_-]+)/i);
    const portalId = portalMatch ? portalMatch[1].toLowerCase() : 'reuters';

    console.log(`[NEEDS_REPAIR] ${row.id} (${row.date}, ${portalId}, ${reason}): ${row.title}`);
    const found = await searchAndPersistNewsImage(supabase, row, portalId, geminiKey, usedHashes);
    if (!found) {
      console.warn(`  -> FAILED: No suitable image found for ${row.id}`);
      failed++;
      continue;
    }

    const { error: updErr } = await supabase
      .from('community_events')
      .update({ image_url: found.url })
      .eq('id', row.id);

    if (updErr) {
      console.warn(`  -> DB UPDATE FAILED: ${updErr.message}`);
      failed++;
      continue;
    }

    fixed++;
    console.log(`  -> REPAIRED (${found.source}): ${found.url}`);
    if (row.ig_status === 'PUBLISHED' || row.ig_card_url) {
      repairedIgIds.push({ id: row.id, date: row.date, title: row.title, ig_card_url: row.ig_card_url });
    }
  }

  console.log(`\nSummary: fixed=${fixed}, failed=${failed}, igCardsToRegenerate=${repairedIgIds.length}`);
  if (repairedIgIds.length > 0) {
    console.log('IG_CARDS_JSON=' + JSON.stringify(repairedIgIds));
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
