'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ExternalLink, ShoppingBag, Palmtree, Gift, Briefcase, Calendar, Store } from 'lucide-react';

export interface ClientFooterProps {
  portal?: 'comunidad' | 'comercial' | 'auto';
}

export function ClientFooter({ portal = 'auto' }: ClientFooterProps = {}) {
  const pathname = usePathname();

  const [effectivePortal, setEffectivePortal] = useState<'comunidad' | 'comercial'>(() => {
    if (portal !== 'auto') return portal;
    if (typeof window !== 'undefined') {
      if (
        window.location.hostname.startsWith('tucompra.') ||
        window.location.hostname.startsWith('comercial.')
      ) {
        return 'comercial';
      }
    }
    if (
      pathname?.startsWith('/comercial') ||
      pathname?.startsWith('/catalogo') ||
      pathname?.startsWith('/comercios') ||
      pathname?.startsWith('/comercio') ||
      pathname?.startsWith('/comercio-online') ||
      pathname?.startsWith('/producto') ||
      pathname?.startsWith('/planes') ||
      pathname?.startsWith('/vender-on') ||
      pathname?.startsWith('/admin') ||
      pathname?.startsWith('/oportunidades') ||
      pathname?.startsWith('/mi-sitio-web') ||
      pathname?.startsWith('/supermercado')
    ) {
      return 'comercial';
    }
    return 'comunidad';
  });

  useEffect(() => {
    if (portal !== 'auto') {
      setEffectivePortal(portal);
      return;
    }
    const isCommercialHost =
      typeof window !== 'undefined' &&
      (window.location.hostname.startsWith('tucompra.') ||
        window.location.hostname.startsWith('comercial.'));
    const isCommercialPath =
      pathname?.startsWith('/comercial') ||
      pathname?.startsWith('/catalogo') ||
      pathname?.startsWith('/comercios') ||
      pathname?.startsWith('/comercio') ||
      pathname?.startsWith('/comercio-online') ||
      pathname?.startsWith('/producto') ||
      pathname?.startsWith('/planes') ||
      pathname?.startsWith('/vender-on') ||
      pathname?.startsWith('/admin') ||
      pathname?.startsWith('/oportunidades') ||
      pathname?.startsWith('/mi-sitio-web') ||
      pathname?.startsWith('/supermercado');

    if (isCommercialHost || isCommercialPath) {
      setEffectivePortal('comercial');
    } else {
      setEffectivePortal('comunidad');
    }
  }, [portal, pathname]);

  const isDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const commercialUrl =
    process.env.NEXT_PUBLIC_COMMERCIAL_URL ||
    (isDev ? '/comercial' : 'https://tucompra.onmasportal.com.ar');

  const communityUrl =
    process.env.NEXT_PUBLIC_COMMUNITY_URL ||
    (isDev ? '/' : 'https://onmasportal.com.ar');

  return (
    <footer className="w-full bg-[#e2e8f0] border-t border-slate-300 pt-10 pb-8 text-slate-700">
      <div className="max-w-[1480px] mx-auto px-4 sm:px-6 lg:px-8">
        
        {/* Main Grid matching layout */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-8 pb-8 border-b border-slate-300/80">
          
          {/* Brand Column */}
          <div className="col-span-2 md:col-span-3 lg:col-span-1 space-y-3 flex flex-col items-center sm:items-start text-center sm:text-left">
            <Link href={effectivePortal === 'comercial' ? commercialUrl : '/'} className="inline-block">
              <div className="relative w-[104px] h-[60px] sm:w-[121px] sm:h-[70px]">
                <Image
                  src="/logo1.png"
                  alt={effectivePortal === 'comercial' ? 'ON+ PORTAL COMERCIAL' : 'ON+ COMUNIDAD'}
                  fill
                  className="object-contain"
                />
              </div>
            </Link>
            <p className="text-xs text-slate-600 font-medium leading-tight">
              {effectivePortal === 'comercial'
                ? 'Tu negocio y tus compras, más cerca de más personas.'
                : 'Cultura, agenda de eventos, turismo y comunidad del Litoral.'}
            </p>
            
            {/* Social media icons (SVG) */}
            <div className="flex items-center justify-center sm:justify-start gap-2 pt-1 text-slate-600">
              {/* Instagram */}
              <a 
                href="https://instagram.com/onmasportal" 
                target="_blank" 
                rel="noopener noreferrer"
                className="w-7 h-7 rounded-full bg-slate-200/90 hover:bg-[#E0008F] hover:text-white flex items-center justify-center transition-colors border border-slate-300"
                title="Instagram"
              >
                <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689-.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
                </svg>
              </a>
              {/* WhatsApp */}
              <a 
                href="https://wa.me/5493426514889?text=Hola%20ON%2B!%20Quisiera%20recibir%20informaci%C3%B3n%20sobre%20el%20portal." 
                target="_blank" 
                rel="noopener noreferrer"
                className="w-7 h-7 rounded-full bg-slate-200/90 hover:bg-emerald-600 hover:text-white flex items-center justify-center transition-colors border border-slate-300"
                title="WhatsApp"
              >
                <svg className="w-3.5 h-3.5 fill-current" viewBox="0 0 24 24">
                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981z"/>
                </svg>
              </a>
            </div>
          </div>

          {/* Col 1: Comunidad & Cultura */}
          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-900 tracking-wider flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#0047BA]" />
              <span>Comunidad & Cultura</span>
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 font-semibold">
              <li><Link href="/" className="hover:text-[#0047BA] transition-colors">Portada Comunidad</Link></li>
              <li><Link href="/novedades" className="hover:text-[#0047BA] transition-colors">Agenda de Eventos</Link></li>
              <li><Link href="/turismo" className="hover:text-[#0047BA] transition-colors">Turismo & Paseos</Link></li>
              <li><Link href="/sorteos" className="hover:text-[#0047BA] transition-colors">Sorteos ON+</Link></li>
              <li><Link href="/empleos" className="hover:text-[#0047BA] transition-colors">Bolsa de Empleo</Link></li>
              <li><Link href="/clasificados/nuevo" className="hover:text-[#0047BA] transition-colors">Publicar Aviso</Link></li>
            </ul>
          </div>

          {/* Col 2: ON+ Comercial / Tu Compra */}
          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-900 tracking-wider flex items-center gap-1.5">
              <ShoppingBag className="w-3.5 h-3.5 text-[#00ADB5]" />
              <span>ON+ Comercial</span>
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 font-semibold">
              <li>
                <a
                  href={commercialUrl}
                  target={commercialUrl.startsWith('http') ? '_blank' : undefined}
                  rel={commercialUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                  className="hover:text-[#0047BA] transition-colors flex items-center gap-1 text-[#0047BA] font-extrabold"
                >
                  <span>Tu Compra (Directorio)</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </li>
              <li><Link href="/catalogo" className="hover:text-[#0047BA] transition-colors">Catálogo de Productos</Link></li>
              <li><Link href="/comercios" className="hover:text-[#0047BA] transition-colors">Comercios e Industria</Link></li>
              <li><Link href="/oportunidades" className="hover:text-[#0047BA] transition-colors">Ofertas & Promociones</Link></li>
              <li><Link href="/planes" prefetch={false} className="hover:text-[#0047BA] transition-colors">Planes para Comercios</Link></li>
              <li><Link href="/vender-on" className="hover:text-[#0047BA] transition-colors">Sumar mi Negocio</Link></li>
            </ul>
          </div>

          {/* Col 3: Turismo Regional */}
          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-900 tracking-wider flex items-center gap-1.5">
              <Palmtree className="w-3.5 h-3.5 text-emerald-600" />
              <span>Turismo Litoral</span>
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 font-semibold">
              <li><Link href="/turismo" className="hover:text-[#0047BA] transition-colors">Complejos Termales</Link></li>
              <li><Link href="/turismo" className="hover:text-[#0047BA] transition-colors">Playas & Costaneras</Link></li>
              <li><Link href="/turismo" className="hover:text-[#0047BA] transition-colors">Enoturismo & Bodegas</Link></li>
              <li><Link href="/turismo" className="hover:text-[#0047BA] transition-colors">Posadas & Alojamientos</Link></li>
              <li><Link href="/ayuda" className="hover:text-[#0047BA] transition-colors">Centro de Ayuda</Link></li>
            </ul>
          </div>

          {/* Col 4: Sobre ON+ */}
          <div className="space-y-2">
            <h4 className="text-xs font-black text-slate-900 tracking-wider">
              Institucional
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-700 font-semibold">
              <li><Link href="/quienes-somos" className="hover:text-[#0047BA] transition-colors">Quiénes somos</Link></li>
              <li><Link href="/terminos" className="hover:text-[#0047BA] transition-colors">Términos y condiciones</Link></li>
              <li><Link href="/privacidad" className="hover:text-[#0047BA] transition-colors">Política de privacidad</Link></li>
              <li><Link href="/ayuda" className="hover:text-[#0047BA] transition-colors">Contacto & Soporte</Link></li>
              <li><Link href="/admin" className="hover:text-[#0047BA] transition-colors">Panel del Comercio</Link></li>
            </ul>
          </div>

          {/* Col 5: Pertenece a CG PORTAL & MEDIA */}
          <div className="col-span-2 sm:col-span-1 space-y-2 flex flex-col items-center sm:items-start text-center sm:text-left">
            <span className="text-[11px] font-bold text-slate-600 block">
              Pertenece a
            </span>
            <div className="relative w-[145px] h-[48px]">
              <Image
                src="/cgportal.png"
                alt="CG PORTAL & MEDIA"
                fill
                className="object-contain object-center sm:object-left"
              />
            </div>
            <p className="text-[11px] text-slate-600 leading-snug pt-1 max-w-xs sm:max-w-none">
              Medios, tecnología y soluciones para el desarrollo regional.
            </p>
          </div>

        </div>

        {/* SEO Regional Directory & Cities Interlinking */}
        <div className="py-5 border-b border-slate-300/80 space-y-2">
          <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 block">
            Directorio Regional por Ciudad & Destino
          </span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-medium">
            <Link href="/entre-rios/parana/comercios" className="hover:text-[#0047BA] transition-colors">Paraná</Link>
            <span className="text-slate-300">•</span>
            <Link href="/santa-fe/santa-fe/comercios" className="hover:text-[#0047BA] transition-colors">Santa Fe</Link>
            <span className="text-slate-300">•</span>
            <Link href="/santa-fe/rosario/comercios" className="hover:text-[#0047BA] transition-colors">Rosario</Link>
            <span className="text-slate-300">•</span>
            <Link href="/entre-rios/concordia/comercios" className="hover:text-[#0047BA] transition-colors">Concordia</Link>
            <span className="text-slate-300">•</span>
            <Link href="/entre-rios/colon/turismo" className="hover:text-[#0047BA] transition-colors">Colón</Link>
            <span className="text-slate-300">•</span>
            <Link href="/entre-rios/gualeguaychu/comercios" className="hover:text-[#0047BA] transition-colors">Gualeguaychú</Link>
            <span className="text-slate-300">•</span>
            <Link href="/santa-fe/rafaela/catalogo" className="hover:text-[#0047BA] transition-colors">Rafaela</Link>
            <span className="text-slate-300">•</span>
            <Link href="/entre-rios/concepcion-del-uruguay/comercios" className="hover:text-[#0047BA] transition-colors">Concepción del Uruguay</Link>
            <span className="text-slate-300">•</span>
            <Link href="/empleos" className="hover:text-[#0047BA] transition-colors">Bolsa de Empleo</Link>
            <span className="text-slate-300">•</span>
            <Link href="/turismo" className="hover:text-[#0047BA] transition-colors">Guía Turística</Link>
          </div>
        </div>

        {/* Bottom copyright */}
        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] text-slate-600 font-medium">
          <p>
            © {new Date().getFullYear()} {effectivePortal === 'comercial' ? 'ON+ PORTAL COMERCIAL' : 'ON+ COMUNIDAD & TURISMO'}. Todos los derechos reservados
            <Link href="/superadmin" className="hover:text-slate-400 transition-colors select-none cursor-default">.</Link>
          </p>
          <div className="flex items-center gap-4">
            <Link href="/privacidad" className="hover:text-slate-900 transition-colors">Privacidad</Link>
            <Link href="/terminos" className="hover:text-slate-900 transition-colors">Términos</Link>
          </div>
        </div>

      </div>
    </footer>
  );
}
