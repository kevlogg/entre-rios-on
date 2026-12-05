import { revalidatePath } from 'next/cache';
import {
  completeInstagramOAuthCallback,
  verifySignedInstagramToken,
} from '@/lib/services/instagram-publisher';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderResultPage(params: {
  ok: boolean;
  title: string;
  message: string;
  username?: string;
}) {
  const safeTitle = escapeHtml(params.title);
  const safeMsg = escapeHtml(params.message);
  const safeUser = params.username ? escapeHtml(params.username) : '';

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — ON MÁS Portal</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: linear-gradient(135deg, #020b1f 0%, #001f54 100%); color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; }
    .card { max-width: 460px; width: 100%; background: rgba(15, 23, 42, 0.94); border: 1px solid ${params.ok ? 'rgba(16,185,129,0.45)' : 'rgba(244,63,94,0.45)'}; border-radius: 24px; padding: 32px 26px; text-align: center; box-shadow: 0 24px 60px rgba(0,0,0,0.5); }
    .icon { width: 56px; height: 56px; border-radius: 999px; margin: 0 auto 16px; display: flex; align-items: center; justify-content: center; font-size: 26px; font-weight: 900; background: ${params.ok ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)'}; color: ${params.ok ? '#34d399' : '#fda4af'}; border: 1.5px solid ${params.ok ? 'rgba(52,211,153,0.45)' : 'rgba(253,164,175,0.45)'}; }
    .brand { font-size: 11px; font-weight: 800; letter-spacing: 1.5px; color: #00e5e8; text-transform: uppercase; margin-bottom: 10px; }
    h1 { font-size: 22px; margin: 0 0 12px; font-weight: 900; }
    .user { display: inline-block; margin-bottom: 14px; padding: 6px 14px; border-radius: 999px; background: rgba(0,229,232,0.12); border: 1px solid rgba(0,229,232,0.35); color: #67e8f9; font-weight: 800; font-size: 14px; }
    p { font-size: 14px; line-height: 1.55; color: #cbd5e1; margin: 0 0 14px; }
    .hint { font-size: 12px; color: #94a3b8; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">ON MÁS PORTAL • INSTAGRAM</div>
    <div class="icon">${params.ok ? '✓' : '!'}</div>
    <h1>${safeTitle}</h1>
    ${safeUser ? `<div class="user">@${safeUser}</div>` : ''}
    <p>${safeMsg}</p>
    <p class="hint">${params.ok ? 'Ya podés cerrar esta ventana. No necesitás hacer nada más.' : 'Avisale al administrador de ON MÁS para generar un nuevo enlace o revisar los permisos.'}</p>
  </div>
</body>
</html>`;

  return new Response(html, {
    status: params.ok ? 200 : 400,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const errorDesc = url.searchParams.get('error_description') || url.searchParams.get('error_reason');

  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || 'onmasportal.com.ar';
  const origin = `${proto}://${host}`;

  if (error) {
    return renderResultPage({
      ok: false,
      title: 'Autorización cancelada o rechazada',
      message: errorDesc || `Instagram devolvió: ${error}`,
    });
  }

  if (!verifySignedInstagramToken(state)) {
    return renderResultPage({
      ok: false,
      title: 'Sesión de autorización expirada',
      message: 'El enlace de autorización venció (dura 30 minutos). Abrí nuevamente el link que te enviaron por WhatsApp.',
    });
  }

  if (!code) {
    return renderResultPage({
      ok: false,
      title: 'Falta el código de Instagram',
      message: 'Instagram no devolvió el código de autorización necesario para completar la conexión.',
    });
  }

  const result = await completeInstagramOAuthCallback(code, origin);
  if (result.success) {
    try {
      revalidatePath('/superadmin');
    } catch {
      // ignore if called outside standard path context
    }
    return renderResultPage({
      ok: true,
      title: '¡Instagram conectado con éxito!',
      username: result.username,
      message: 'ON MÁS Portal ya quedó autorizado para publicar las noticias automáticamente en tu cuenta.',
    });
  }

  return renderResultPage({
    ok: false,
    title: 'No se pudo completar la conexión',
    message: result.message || 'Ocurrió un error al verificar tu cuenta de Instagram.',
  });
}
