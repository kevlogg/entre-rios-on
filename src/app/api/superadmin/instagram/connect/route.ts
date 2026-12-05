import { NextResponse } from 'next/server';
import {
  buildInstagramAuthorizeUrl,
  createSignedInstagramToken,
  getInstagramOAuthConfig,
  verifySignedInstagramToken,
} from '@/lib/services/instagram-publisher';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function renderErrorHtml(title: string, message: string, status = 400) {
  const safeTitle = title.replace(/[<>&"']/g, '');
  const safeMsg = message.replace(/[<>&"']/g, '');
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — ON MÁS Portal</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #020b1f; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { max-width: 440px; width: 100%; background: #0f172a; border: 1px solid #334155; border-radius: 20px; padding: 28px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.45); }
    .badge { display: inline-block; padding: 6px 14px; border-radius: 999px; background: rgba(244,63,94,0.15); color: #fda4af; font-weight: 800; font-size: 12px; margin-bottom: 16px; }
    h1 { font-size: 20px; margin: 0 0 10px; }
    p { font-size: 14px; line-height: 1.5; color: #cbd5e1; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">ON MÁS PORTAL • INSTAGRAM</div>
    <h1>${safeTitle}</h1>
    <p>${safeMsg}</p>
  </div>
</body>
</html>`;
  return new Response(html, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const inviteToken = url.searchParams.get('token');

  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'onmasportal.com.ar';
  const origin = `${proto}://${host}`;

  const oauth = getInstagramOAuthConfig(origin);
  if (!oauth.configured) {
    return renderErrorHtml(
      'Falta configurar la app de Instagram',
      'El administrador debe cargar INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET en las variables de entorno del servidor.',
      503
    );
  }

  if (!verifySignedInstagramToken(inviteToken)) {
    return renderErrorHtml(
      'Link inválido o vencido',
      'Este enlace de conexión venció o no es válido. Pedile al administrador de ON MÁS que genere un enlace nuevo desde /superadmin.',
      400
    );
  }

  const state = createSignedInstagramToken(30 * 60);
  const authUrl = buildInstagramAuthorizeUrl(state, origin);
  return NextResponse.redirect(authUrl);
}
