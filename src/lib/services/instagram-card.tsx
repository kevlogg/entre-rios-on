import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import sharp from 'sharp';
import { isGenericOrFallbackImageUrl, KNOWN_PLACEHOLDER_IMAGE_HASHES } from '@/lib/services/news-aggregator';

export interface InstagramCardInput {
  title: string;
  excerpt?: string;
  category: string;
  cityName: string;
  formattedDate?: string;
  date?: string;
  imageUrl?: string;
  isReuters?: boolean;
  strictImage?: boolean;
}

let cachedLogoDataUri: string | null = null;

async function getLogoDataUri(): Promise<string | null> {
  if (cachedLogoDataUri) return cachedLogoDataUri;
  try {
    const logoPath = path.join(process.cwd(), 'public', 'logo-icon.png');
    const buf = await fs.readFile(logoPath);
    cachedLogoDataUri = `data:image/png;base64,${buf.toString('base64')}`;
    return cachedLogoDataUri;
  } catch {
    return null;
  }
}

async function validateStrictImageBuffer(buf: Buffer): Promise<Buffer> {
  if (buf.length < 4000) {
    throw new Error('La imagen de la noticia es demasiado pequeña o está vacía.');
  }
  const hash = crypto.createHash('md5').update(buf).digest('hex');
  if (KNOWN_PLACEHOLDER_IMAGE_HASHES.has(hash)) {
    throw new Error('La imagen de la noticia es un placeholder genérico prohibido.');
  }
  const meta = await sharp(buf).metadata();
  if (!meta.width || !meta.height || meta.format === 'svg') {
    throw new Error('La imagen de la noticia no tiene un formato raster válido.');
  }
  if (meta.width < 400 || meta.height < 250) {
    throw new Error(`La imagen de la noticia tiene baja resolución (${meta.width}x${meta.height}).`);
  }
  return buf;
}

async function resolveRawImageBuffer(imageUrl?: string, strictImage = false): Promise<Buffer> {
  const fallbackPath = path.join(process.cwd(), 'public', 'images', 'default-commerce-cover.jpg');

  if (strictImage && (!imageUrl || isGenericOrFallbackImageUrl(imageUrl))) {
    throw new Error('La noticia no tiene una imagen válida para publicar en Instagram.');
  }

  if (imageUrl) {
    try {
      if (imageUrl.startsWith('/')) {
        const localPath = path.join(process.cwd(), 'public', imageUrl.replace(/^\/+/, ''));
        const localBuf = await fs.readFile(localPath);
        return strictImage ? await validateStrictImageBuffer(localBuf) : localBuf;
      }
      if (/^https?:\/\//i.test(imageUrl)) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          const res = await fetch(imageUrl, {
            signal: controller.signal,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
            },
          });
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            if (strictImage) {
              return await validateStrictImageBuffer(buf);
            }
            if (buf.length > 500) {
              return buf;
            }
          } else if (strictImage) {
            throw new Error(`No se pudo descargar la imagen de la noticia (HTTP ${res.status}).`);
          }
        } finally {
          clearTimeout(timer);
        }
      }
    } catch (err) {
      if (strictImage) {
        throw err instanceof Error
          ? err
          : new Error('No se pudo validar la imagen de la noticia para Instagram.');
      }
      console.warn('[IG Card] Error cargando imagen de noticia, usando fallback:', (err as Error).message);
    }
  }

  if (strictImage) {
    throw new Error('No se pudo obtener la imagen de la noticia para generar la placa de Instagram.');
  }

  return await fs.readFile(fallbackPath);
}

async function prepareTopPhotoDataUri(imageUrl?: string, strictImage = false): Promise<string> {
  const rawBuffer = await resolveRawImageBuffer(imageUrl, strictImage);
  const jpegBuffer = await sharp(rawBuffer)
    .rotate()
    .resize(1080, 820, {
      fit: 'cover',
      position: 'attention',
    })
    .jpeg({ quality: 90 })
    .toBuffer();

  return `data:image/jpeg;base64,${jpegBuffer.toString('base64')}`;
}

function truncateText(text: string, maxChars: number): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const cut = lastSpace > maxChars * 0.65 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.trim()}...`;
}

function formatCardDate(formattedDate?: string, isoDate?: string): string {
  if (isoDate && /^\d{4}-\d{2}-\d{2}/.test(isoDate)) {
    try {
      const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return new Intl.DateTimeFormat('es-AR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      })
        .format(dt)
        .replace(/\./g, '')
        .toUpperCase();
    } catch {
      // ignore and fall back
    }
  }
  if (formattedDate) {
    return formattedDate.toUpperCase().slice(0, 24);
  }
  return new Intl.DateTimeFormat('es-AR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'America/Argentina/Buenos_Aires',
  })
    .format(new Date())
    .replace(/\./g, '')
    .toUpperCase();
}

/**
 * Renders a 1080x1350 (4:5) JPEG editorial news card for Instagram using next/og + sharp.
 * Layout: top full-bleed photo with circular top-right brand badge, centered category pill
 * straddling the seam, and bottom gradient panel with bold uppercase centered headline.
 */
export async function renderInstagramNewsCard(input: InstagramCardInput): Promise<Buffer> {
  const [photoDataUri, logoDataUri] = await Promise.all([
    prepareTopPhotoDataUri(input.imageUrl, Boolean(input.strictImage)),
    getLogoDataUri(),
  ]);

  const title = truncateText(input.title, 130).toUpperCase();
  const dateLabel = formatCardDate(input.formattedDate, input.date);
  const titleFontSize =
    title.length <= 55 ? 52 : title.length <= 85 ? 44 : title.length <= 115 ? 38 : 34;

  const pillLabel = input.isReuters
    ? 'INTERNACIONAL'
    : (input.category || 'ACTUALIDAD').toUpperCase();

  const cityLabel = input.isReuters
    ? 'REUTERS GLOBAL'
    : (input.cityName || 'REGIÓN LITORAL').toUpperCase();

  const imgResponse = new ImageResponse(
    (
      <div
        style={{
          width: '1080px',
          height: '1350px',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          backgroundColor: '#002878',
          fontFamily: 'sans-serif',
        }}
      >
        {/* Top photo section (1080x820) */}
        <div
          style={{
            width: '1080px',
            height: '820px',
            display: 'flex',
            position: 'relative',
            overflow: 'hidden',
            backgroundColor: '#0F172A',
          }}
        >
          <img
            src={photoDataUri}
            width={1080}
            height={820}
            alt=""
            style={{
              width: '1080px',
              height: '820px',
              objectFit: 'cover',
            }}
          />

          {/* Subtle top-left corner accent */}
          <div
            style={{
              position: 'absolute',
              top: '-60px',
              left: '-60px',
              width: '140px',
              height: '140px',
              display: 'flex',
              backgroundColor: '#00E5E8',
              transform: 'rotate(45deg)',
              opacity: 0.9,
            }}
          />

          {/* Top-right circular brand emblem */}
          <div
            style={{
              position: 'absolute',
              top: '36px',
              right: '40px',
              width: '148px',
              height: '148px',
              borderRadius: '999px',
              backgroundColor: 'rgba(255, 255, 255, 0.96)',
              border: '4px solid rgba(0, 229, 232, 0.85)',
              boxShadow: '0 10px 28px rgba(2, 11, 31, 0.35)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '12px',
            }}
          >
            {logoDataUri ? (
              <img
                src={logoDataUri}
                width={86}
                height={38}
                alt=""
                style={{ objectFit: 'contain' }}
              />
            ) : null}
            <span
              style={{
                color: '#002878',
                fontSize: '18px',
                fontWeight: 900,
                letterSpacing: '0.5px',
              }}
            >
              ON MÁS
            </span>
            <span
              style={{
                color: '#0091A8',
                fontSize: '11px',
                fontWeight: 800,
                letterSpacing: '1.6px',
              }}
            >
              PORTAL
            </span>
          </div>
        </div>

        {/* Bottom colored headline panel (1080x530) */}
        <div
          style={{
            width: '1080px',
            height: '530px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '74px 60px 38px 60px',
            background:
              'linear-gradient(115deg, #002878 0%, #0047BA 48%, #0091A8 100%)',
            borderTop: '5px solid rgba(255, 255, 255, 0.35)',
          }}
        >
          {/* Centered bold uppercase headline */}
          <div
            style={{
              flex: 1,
              width: '960px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              color: '#FFFFFF',
              fontSize: `${titleFontSize}px`,
              fontWeight: 900,
              lineHeight: 1.15,
              letterSpacing: '-0.5px',
              textShadow: '0 4px 16px rgba(0, 0, 0, 0.28)',
            }}
          >
            {title}
          </div>

          {/* Footer bar: Brand on left, City & Date on right */}
          <div
            style={{
              width: '960px',
              display: 'flex',
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: '18px',
              borderTop: '1.5px solid rgba(255, 255, 255, 0.22)',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              {logoDataUri ? (
                <img
                  src={logoDataUri}
                  width={56}
                  height={25}
                  alt=""
                  style={{ objectFit: 'contain' }}
                />
              ) : null}
              <span
                style={{
                  color: '#FFFFFF',
                  fontSize: '22px',
                  fontWeight: 900,
                  letterSpacing: '0.4px',
                }}
              >
                ON MÁS
              </span>
              <span
                style={{
                  color: '#7CEEFF',
                  fontSize: '20px',
                  fontWeight: 700,
                }}
              >
                • onmasportal.com.ar
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '10px',
                color: '#E2E8F0',
                fontSize: '18px',
                fontWeight: 800,
                letterSpacing: '0.8px',
              }}
            >
              <span>{cityLabel}</span>
              <span style={{ color: '#7CEEFF' }}>•</span>
              <span>{dateLabel}</span>
            </div>
          </div>
        </div>

        {/* Centered floating category/urgency pill straddling the photo/panel seam */}
        <div
          style={{
            position: 'absolute',
            top: '782px',
            left: 0,
            width: '1080px',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'linear-gradient(90deg, #E11D48 0%, #F97316 100%)',
              borderRadius: '14px',
              padding: '14px 48px',
              color: '#FFFFFF',
              fontSize: '34px',
              fontWeight: 900,
              letterSpacing: '2.5px',
              boxShadow: '0 10px 28px rgba(0, 0, 0, 0.35)',
              border: '2px solid rgba(255, 255, 255, 0.28)',
            }}
          >
            {pillLabel}
          </div>
        </div>
      </div>
    ),
    {
      width: 1080,
      height: 1350,
    }
  );

  const pngBuffer = Buffer.from(await imgResponse.arrayBuffer());
  return await sharp(pngBuffer).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
}
