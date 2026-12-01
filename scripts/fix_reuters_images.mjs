/**
 * Idempotent repair script for existing Reuters news images in Supabase `community_events`.
 * Detects Bing `c=14` white-padded borders (>= 20px on all 4 sides), crops cleanly,
 * upscales/sharpens to crisp 1200x630 JPEG, uploads a fresh file to Supabase Storage,
 * and updates `community_events.image_url`.
 */
import fs from 'node:fs';
import path from 'node:path';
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

const WHITE_THRESHOLD = 240;
const MIN_BORDER_PX = 20;
const INSET_PX = 3;

function isNearWhite(r, g, b) {
  return r >= WHITE_THRESHOLD && g >= WHITE_THRESHOLD && b >= WHITE_THRESHOLD;
}

/**
 * Finds the non-white bounding box of an image buffer if all 4 edges have white padding >= 20px.
 * Returns null if the image is already full-bleed or does not match the white-frame pattern.
 */
async function detectWhiteFrameCrop(buf) {
  const { data, info } = await sharp(buf)
    .ensureAlpha()
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  if (width < 300 || height < 200) return null;

  const pixelIsWhite = (x, y) => {
    const idx = (y * width + x) * channels;
    return isNearWhite(data[idx], data[idx + 1], data[idx + 2]);
  };

  const corners = [
    pixelIsWhite(2, 2),
    pixelIsWhite(width - 3, 2),
    pixelIsWhite(2, height - 3),
    pixelIsWhite(width - 3, height - 3),
  ];
  if (corners.some((c) => !c)) return null;

  const rowIsWhite = (y) => {
    for (let x = 0; x < width; x += 4) {
      if (!pixelIsWhite(x, y)) return false;
    }
    return true;
  };

  let top = 0;
  let bottom = height - 1;
  while (top < bottom && rowIsWhite(top)) top++;
  while (bottom > top && rowIsWhite(bottom)) bottom--;

  const colIsWhite = (x) => {
    for (let y = top; y <= bottom; y += 4) {
      if (!pixelIsWhite(x, y)) return false;
    }
    return true;
  };

  let left = 0;
  let right = width - 1;
  while (left < right && colIsWhite(left)) left++;
  while (right > left && colIsWhite(right)) right--;

  const marginTop = top;
  const marginBottom = height - 1 - bottom;
  const marginLeft = left;
  const marginRight = width - 1 - right;

  if (
    marginTop < MIN_BORDER_PX ||
    marginBottom < MIN_BORDER_PX ||
    marginLeft < MIN_BORDER_PX ||
    marginRight < MIN_BORDER_PX
  ) {
    return null;
  }

  const innerW = right - left + 1;
  const innerH = bottom - top + 1;
  if (innerW < 200 || innerH < 120) return null;

  const cropLeft = Math.min(left + INSET_PX, width - 1);
  const cropTop = Math.min(top + INSET_PX, height - 1);
  const cropWidth = Math.max(1, innerW - INSET_PX * 2);
  const cropHeight = Math.max(1, innerH - INSET_PX * 2);

  return { cropLeft, cropTop, cropWidth, cropHeight };
}

async function fetchAllReutersRows(supabase) {
  const seen = new Map();
  const pageSize = 500;
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('community_events')
      .select('id, title, city_name, image_url, full_story')
      .or('full_story.ilike.%portal:reuters%,city_name.ilike.%reuters%,image_url.ilike.%-reuters-%')
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;

    for (const row of data) {
      seen.set(row.id, row);
    }

    if (data.length < pageSize) break;
    from += pageSize;
  }

  return Array.from(seen.values());
}

async function main() {
  const env = loadEnv();
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const rows = await fetchAllReutersRows(supabase);

  let repaired = 0;
  let alreadyClean = 0;
  let failed = 0;

  for (const row of rows) {
    const url = (row.image_url || '').trim();
    if (!url.startsWith('http')) {
      alreadyClean++;
      continue;
    }

    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (!res.ok) {
        console.warn(`[FAIL] ${row.id} HTTP ${res.status} fetching ${url}`);
        failed++;
        continue;
      }

      const origBuf = Buffer.from(await res.arrayBuffer());
      const crop = await detectWhiteFrameCrop(origBuf);
      if (!crop) {
        alreadyClean++;
        continue;
      }

      const cleanedBuf = await sharp(origBuf)
        .extract({
          left: crop.cropLeft,
          top: crop.cropTop,
          width: crop.cropWidth,
          height: crop.cropHeight,
        })
        .resize(1200, 630, { fit: 'cover', kernel: 'lanczos3' })
        .sharpen({ sigma: 0.7 })
        .jpeg({ quality: 92, mozjpeg: true })
        .toBuffer();

      const rand = Math.random().toString(36).substring(2, 7);
      const storagePath = `news/reuters-hd-${Date.now()}-${rand}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('commerces')
        .upload(storagePath, cleanedBuf, {
          contentType: 'image/jpeg',
          upsert: true,
        });

      if (uploadError) {
        console.warn(`[FAIL] ${row.id} upload error:`, uploadError.message);
        failed++;
        continue;
      }

      const { data: pubData } = supabase.storage.from('commerces').getPublicUrl(storagePath);
      const newUrl = pubData.publicUrl;

      const { error: updateError } = await supabase
        .from('community_events')
        .update({ image_url: newUrl })
        .eq('id', row.id);

      if (updateError) {
        console.warn(`[FAIL] ${row.id} DB update error:`, updateError.message);
        failed++;
        continue;
      }

      repaired++;
      console.log(`[REPAIRED] ${row.id} -> ${newUrl}`);
    } catch (err) {
      console.warn(`[FAIL] ${row.id}:`, err.message);
      failed++;
    }
  }

  console.log(
    `\nSummary: total=${rows.length}, repaired=${repaired}, alreadyClean=${alreadyClean}, failed=${failed}`
  );
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
