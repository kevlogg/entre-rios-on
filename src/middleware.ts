import { type NextRequest, NextResponse } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  // 1. Manejo de autenticación y sesión de Supabase
  const sessionResponse = await updateSession(request);

  // Si updateSession generó una redirección (ej. proteger /admin enviando a /login), respetarla
  if (
    sessionResponse.status === 307 ||
    sessionResponse.status === 308 ||
    sessionResponse.headers.get('location')
  ) {
    return sessionResponse;
  }

  const hostname = (request.headers.get('host') || request.nextUrl.hostname || '').toLowerCase();
  const pathname = request.nextUrl.pathname;

  // 2. Redirección al Proyecto Comercial independiente (nuevo dominio / deployment)
  const isTuCompraSubdomain =
    hostname.startsWith('tucompra.') ||
    hostname.startsWith('comercial.') ||
    hostname.includes('tucompra') ||
    request.nextUrl.searchParams.get('subdomain') === 'tucompra';

  const commercialTarget =
    process.env.NEXT_PUBLIC_COMMERCIAL_URL || 'https://tucompra.onmasportal.com.ar';

  // Si acceden vía subdominio antiguo o en producción a /comercial, redirigir al nuevo dominio comercial
  if (isTuCompraSubdomain) {
    return NextResponse.redirect(commercialTarget);
  }

  const isProduction =
    process.env.NODE_ENV === 'production' &&
    !hostname.includes('localhost') &&
    !hostname.includes('127.0.0.1');

  if (isProduction && pathname === '/comercial') {
    return NextResponse.redirect(commercialTarget);
  }

  return sessionResponse;
}

export const config = {
  matcher: [
    /*
     * Aplica a todas las rutas excepto:
     * - _next/static (archivos estáticos)
     * - _next/image (optimización de imágenes)
     * - favicon.ico (icono de la pestaña)
     * - imágenes estáticas (/images/*)
     */
    '/((?!_next/static|_next/image|favicon.ico|images/|sw\\.js|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
