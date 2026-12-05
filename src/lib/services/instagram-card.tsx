import fs from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import sharp from 'sharp';

export interface InstagramCardInput {
  title: string;
  excerpt?: string;
  category: string;
  cityName: string;
  formattedDate?: string;
  date?: string;
  imageUrl?: string;
  isReuters?: boolean;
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

async function resolveRawImageBuffer(imageUrl?: string): Promise<Buffer> {
  const fallbackPath = path.join(process.cwd(), 'public', 'images', 'city-santa-fe-capital.jpg');

  if (imageUrl) {
    try {
      if (imageUrl.startsWith('/')) {
        const localPath = path.join(process.cwd(), 'public', imageUrl.replace(/^\/+/, ''));
        return await fs.readFile(localPath);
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
            const arr = await res.arrayBuffer();
            if (arr.byteLength > 500) {
              return Buffer.from(arr);
            }
          }
        } finally {
          clearTimeout(timer);
        }
      }
    } catch (err) {
      console.warn('[IG Card] Error cargando imagen de noticia, usando fallback:', (err as Error).message);
    }
  }

  return await fs.readFile(fallbackPath);
}

async function prepareBackgroundDataUri(imageUrl?: string): Promise<string> {
  const rawBuffer = await resolveRawImageBuffer(imageUrl);
  const jpegBuffer = await sharp(rawBuffer)
    .rotate()
    .resize(1080, 1350, {
      fit: 'cover',
      position: 'attention',
    })
    .jpeg({ quality: 88 })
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
 */
export async function renderInstagramNewsCard(input: InstagramCardInput): Promise<Buffer> {
  const [bgDataUri, logoDataUri] = await Promise.all([
    prepareBackgroundDataUri(input.imageUrl),
    getLogoDataUri(),
  ]);

  const title = truncateText(input.title, 132);
  const excerpt = truncateText(input.excerpt || '', 155);
  const dateLabel = formatCardDate(input.formattedDate, input.date);
  const titleFontSize = title.length <= 62 ? 58 : title.length <= 92 ? 50 : 44;

  const categoryLabel = input.isReuters
    ? 'INTERNACIONAL • REUTERS'
    : (input.category || 'ACTUALIDAD').toUpperCase();

  const cityLabel = input.isReuters
    ? 'Actualidad Global'
    : input.cityName || 'Región Litoral';

  const imgResponse = new ImageResponse(
    (
      <div
        style={{
          width: '1080px',
          height: '1350px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'relative',
          backgroundColor: '#020B1F',
          fontFamily: 'sans-serif',
        }}
      >
        {/* Full-bleed background news photo */}
        <img
          src={bgDataUri}
          width={1080}
          height={1350}
          alt=""
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '1080px',
            height: '1350px',
            objectFit: 'cover',
          }}
        />

        {/* Top atmospheric scrim */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '1080px',
            height: '320px',
            display: 'flex',
            background: 'linear-gradient(180deg, rgba(2,11,31,0.82) 0%, rgba(2,11,31,0) 100%)',
          }}
        />

        {/* Bottom deep editorial overlay */}
        <div
          style={{
            position: 'absolute',
            bottom: 0,
            left: 0,
            width: '1080px',
            height: '780px',
            display: 'flex',
            background:
              'linear-gradient(180deg, rgba(2,11,31,0) 0%, rgba(2,14,40,0.68) 28%, rgba(2,14,40,0.94) 58%, rgba(2,10,28,0.99) 100%)',
          }}
        />

        {/* Top header bar */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '46px 56px 0 56px',
            width: '1080px',
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '14px',
              backgroundColor: 'rgba(2, 14, 38, 0.88)',
              border: '2px solid rgba(0, 229, 232, 0.45)',
              borderRadius: '999px',
              padding: '12px 26px',
            }}
          >
            {logoDataUri ? (
              <img src={logoDataUri} width={76} height={34} alt="" />
            ) : null}
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'baseline',
                gap: '8px',
              }}
            >
              <span
                style={{
                  color: '#FFFFFF',
                  fontSize: '24px',
                  fontWeight: 900,
                  letterSpacing: '-0.5px',
                }}
              >
                ON MÁS
              </span>
              <span
                style={{
                  color: '#00E5E8',
                  fontSize: '19px',
                  fontWeight: 800,
                  letterSpacing: '1.2px',
                }}
              >
                PORTAL
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'rgba(2, 14, 38, 0.82)',
              border: '1.5px solid rgba(255, 255, 255, 0.2)',
              borderRadius: '999px',
              padding: '12px 22px',
              color: '#E2E8F0',
              fontSize: '19px',
              fontWeight: 700,
              letterSpacing: '1px',
            }}
          >
            {dateLabel}
          </div>
        </div>

        {/* Bottom editorial headline & CTA */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
            padding: '0 56px 52px 56px',
            width: '1080px',
          }}
        >
          {/* Badges row */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              alignItems: 'center',
              gap: '14px',
              marginBottom: '26px',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                backgroundColor: input.isReuters ? '#E11D48' : '#0047BA',
                border: input.isReuters
                  ? '1.5px solid rgba(255, 164, 182, 0.5)'
                  : '1.5px solid rgba(0, 229, 232, 0.5)',
                borderRadius: '999px',
                padding: '10px 22px',
                color: '#FFFFFF',
                fontSize: '20px',
                fontWeight: 800,
                letterSpacing: '1.2px',
              }}
            >
              {categoryLabel}
            </div>

            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: 'rgba(15, 23, 42, 0.86)',
                border: '1.5px solid rgba(255, 255, 255, 0.22)',
                borderRadius: '999px',
                padding: '10px 22px',
                color: '#F1F5F9',
                fontSize: '20px',
                fontWeight: 700,
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#00E5E8"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              <span>{cityLabel}</span>
            </div>
          </div>

          {/* Headline */}
          <div
            style={{
              display: 'flex',
              color: '#FFFFFF',
              fontSize: `${titleFontSize}px`,
              fontWeight: 900,
              lineHeight: 1.12,
              letterSpacing: '-1px',
            }}
          >
            {title}
          </div>

          {/* Excerpt */}
          {excerpt ? (
            <div
              style={{
                display: 'flex',
                marginTop: '20px',
                fontSize: '26px',
                color: '#CBD5E1',
                lineHeight: 1.38,
                fontWeight: 500,
              }}
            >
              {excerpt}
            </div>
          ) : null}

          {/* Neon gradient accent divider */}
          <div
            style={{
              display: 'flex',
              height: '5px',
              width: '100%',
              borderRadius: '999px',
              marginTop: '34px',
              marginBottom: '24px',
              background: 'linear-gradient(90deg, #00E5E8 0%, #0066FF 55%, #B026FF 100%)',
            }}
          />

          {/* Footer CTA */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              width: '100%',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'baseline',
                gap: '8px',
              }}
            >
              <span
                style={{
                  color: '#94A3B8',
                  fontSize: '23px',
                  fontWeight: 600,
                }}
              >
                Leé la nota completa en
              </span>
              <span
                style={{
                  color: '#00E5E8',
                  fontSize: '25px',
                  fontWeight: 900,
                }}
              >
                onmasportal.com.ar
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                backgroundColor: 'rgba(0, 229, 232, 0.14)',
                border: '1.5px solid rgba(0, 229, 232, 0.55)',
                borderRadius: '999px',
                padding: '10px 22px',
                color: '#00E5E8',
                fontSize: '18px',
                fontWeight: 800,
                letterSpacing: '1.2px',
              }}
            >
              LINK EN BIO
            </div>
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
