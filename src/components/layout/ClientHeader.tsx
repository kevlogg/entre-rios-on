'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { 
  Search, 
  User, 
  Menu, 
  X, 
  ChevronDown,
  Store, 
  MapPin, 
  ShoppingBag, 
  ArrowRight,
  LayoutGrid,
  ChevronRight,
  Car,
  Wrench,
  Flower2,
  Wine,
  Leaf,
  Smartphone,
  Shirt,
  Armchair,
  Home,
  WashingMachine,
  Dumbbell,
  UtensilsCrossed,
  Palmtree,
  Gift,
  ExternalLink,
  Newspaper,
  Briefcase,
  PlusCircle
} from 'lucide-react';
import { trackSearchQuery, trackCitySelect } from '@/lib/analytics/events';
import { PROVINCES, getCitiesByProvince, getProvinceBySlug, getCityBySlug } from '@/lib/constants/locations';
import { useActiveProvinces, getPersistedProvince, setPersistedProvince } from '@/lib/services/province-store';
import { CATEGORIES_LIST } from '@/lib/constants/categories';
import { getFeaturedProducts, getAllCommerces } from '@/lib/dal/portal';
import { Product, Commerce } from '@/types';
import { MarketWeatherWidget } from '@/components/common/MarketWeatherWidget';

// Categorías del desplegable con estructura visual exacta a la imagen de referencia
const HEADER_DROPDOWN_CATEGORIES = [
  // Fila 1
  {
    id: 'autos',
    title: 'Autos, motos y vehículos',
    subtitle: 'Autos, motos, utilitarios y más',
    icon: Car,
    href: '/catalogo?categoria=autos',
  },
  {
    id: 'tecnologia',
    title: 'Celulares y tecnología',
    subtitle: 'Celulares, accesorios y electrónica',
    icon: Smartphone,
    href: '/catalogo?categoria=tecnologia',
  },
  {
    id: 'electro',
    title: 'Electrodomésticos',
    subtitle: 'Para tu hogar, con la mejor tecnología',
    icon: WashingMachine,
    href: '/catalogo?categoria=electro',
  },
  // Fila 2
  {
    id: 'industria',
    title: 'Herramientas e industria',
    subtitle: 'Herramientas, insumos y maquinaria',
    icon: Wrench,
    href: '/catalogo?categoria=industria',
  },
  {
    id: 'indumentaria',
    title: 'Ropa, calzado y accesorios',
    subtitle: 'Moda para toda la familia',
    icon: Shirt,
    href: '/catalogo?categoria=indumentaria',
  },
  {
    id: 'deportes',
    title: 'Deportes y fitness',
    subtitle: 'Indumentaria, accesorios y equipamiento',
    icon: Dumbbell,
    href: '/catalogo?categoria=deportes',
  },
  // Fila 3
  {
    id: 'salud',
    title: 'Belleza y cuidado personal',
    subtitle: 'Cosmética, cuidado y bienestar',
    icon: Flower2,
    href: '/catalogo?categoria=salud',
  },
  {
    id: 'hogar',
    title: 'Hogar, muebles y jardín',
    subtitle: 'Muebles, decoración y vida al aire libre',
    icon: Armchair,
    href: '/catalogo?categoria=hogar',
  },
  {
    id: 'gastronomia',
    title: 'Gastronomía y sabores',
    subtitle: 'Alimentos, bebidas y productos gourmet',
    icon: UtensilsCrossed,
    href: '/catalogo?categoria=gastronomia',
  },
  // Fila 4
  {
    id: 'bebidas',
    title: 'Vinos, cervezas y bodegas',
    subtitle: 'Vinos, cervezas y experiencias',
    icon: Wine,
    href: '/catalogo?categoria=bebidas',
  },
  {
    id: 'construccion',
    title: 'Construcción e inmuebles',
    subtitle: 'Materiales, servicios y propiedades',
    icon: Home,
    href: '/catalogo?categoria=construccion',
  },
  {
    id: 'turismo',
    title: 'Turismo, termas y posadas',
    subtitle: 'Escapadas, alojamientos y experiencias',
    icon: Palmtree,
    href: '/catalogo?categoria=turismo',
  },
  // Fila 5
  {
    id: 'agro',
    title: 'Agro, campo y alimentos',
    subtitle: 'Insumos, maquinaria y productos del campo',
    icon: Leaf,
    href: '/catalogo?categoria=agro',
  },
  {
    id: 'productos',
    title: 'Productos y artesanías',
    subtitle: 'Artículos únicos y regionales',
    icon: ShoppingBag,
    href: '/catalogo?categoria=productos',
  },
  {
    id: 'comercios',
    title: 'Comercios y servicios B2B',
    subtitle: 'Soluciones para empresas y profesionales',
    icon: Store,
    href: '/catalogo?categoria=comercios',
  },
];

// Temas y colores característicos por provincia (Rojo Federal para Entre Ríos, Azul Invencible para Santa Fe, Turquesa para Nacional)
export const PROVINCE_THEMES: Record<string, {
  name: string;
  gradientClass: string;
  borderClass: string;
  shadowClass: string;
  accentHex: string;
  badgeBg: string;
  sublabel: string;
}> = {
  'entre-rios': {
    name: 'Entre Ríos',
    gradientClass: 'bg-gradient-to-r from-[#991b1b] via-[#b91c1c] to-[#dc2626]',
    borderClass: 'border-red-400/40 hover:border-red-300',
    shadowClass: 'shadow-md shadow-red-950/20',
    accentHex: '#b91c1c',
    badgeBg: 'bg-white/20 text-white',
    sublabel: 'PROVINCIA',
  },
  'santa-fe': {
    name: 'Santa Fe',
    gradientClass: 'bg-gradient-to-r from-[#002f87] via-[#0047BA] to-[#0260db]',
    borderClass: 'border-blue-400/40 hover:border-blue-300',
    shadowClass: 'shadow-md shadow-blue-950/20',
    accentHex: '#0047BA',
    badgeBg: 'bg-white/20 text-white',
    sublabel: 'PROVINCIA',
  },
  'all': {
    name: 'Todas las provincias',
    gradientClass: 'bg-gradient-to-r from-[#002878] via-[#004e92] to-[#00ADB5]',
    borderClass: 'border-cyan-400/40 hover:border-cyan-300',
    shadowClass: 'shadow-md shadow-cyan-950/20',
    accentHex: '#00ADB5',
    badgeBg: 'bg-white/20 text-white',
    sublabel: 'COBERTURA',
  },
  'cordoba': {
    name: 'Córdoba',
    gradientClass: 'bg-gradient-to-r from-[#00529b] via-[#b71c1c] to-[#0284c7]',
    borderClass: 'border-sky-400/40 hover:border-sky-300',
    shadowClass: 'shadow-md shadow-sky-950/20',
    accentHex: '#00529b',
    badgeBg: 'bg-white/20 text-white',
    sublabel: 'PROVINCIA',
  },
  'buenos-aires': {
    name: 'Buenos Aires',
    gradientClass: 'bg-gradient-to-r from-[#065f46] via-[#047857] to-[#0284c7]',
    borderClass: 'border-emerald-400/40 hover:border-emerald-300',
    shadowClass: 'shadow-md shadow-emerald-950/20',
    accentHex: '#047857',
    badgeBg: 'bg-white/20 text-white',
    sublabel: 'PROVINCIA',
  },
  'caba': {
    name: 'CABA',
    gradientClass: 'bg-gradient-to-r from-[#ca8a04] via-[#eab308] to-[#facc15]',
    borderClass: 'border-yellow-400/40 hover:border-yellow-300',
    shadowClass: 'shadow-md shadow-amber-950/20',
    accentHex: '#eab308',
    badgeBg: 'bg-white/20 text-white',
    sublabel: 'CIUDAD',
  },
};

export interface ClientHeaderProps {
  withBackground?: boolean;
  portal?: 'comunidad' | 'comercial' | 'auto';
}

export function ClientHeader({ withBackground = false, portal = 'auto' }: ClientHeaderProps = {}) {
  const pathname = usePathname();
  const router = useRouter();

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

  const [selectedProvince, setSelectedProvince] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const [isProvinceDropdownOpen, setIsProvinceDropdownOpen] = useState(false);
  const [isCategoriesHovered, setIsCategoriesHovered] = useState(false);
  const categoriesTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [isMoreMenuHovered, setIsMoreMenuHovered] = useState(false);
  const moreMenuTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [currentUrlSearch, setCurrentUrlSearch] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setCurrentUrlSearch(window.location.search);
    }
  }, [pathname]);

  const activeProvinces = useActiveProvinces();

  // User & Commerce Auth State
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [userCommerce, setUserCommerce] = useState<{ name: string; logoUrl?: string; initial: string } | null>(null);

  // Search Data Index
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [allCommerces, setAllCommerces] = useState<Commerce[]>([]);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const provinceContainerRef = useRef<HTMLDivElement>(null);
  const subnavScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const checkSubnavScroll = () => {
    if (!subnavScrollRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = subnavScrollRef.current;
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 10);
  };

  useEffect(() => {
    checkSubnavScroll();
    window.addEventListener('resize', checkSubnavScroll);
    return () => window.removeEventListener('resize', checkSubnavScroll);
  }, []);

  // Load search index on mount
  useEffect(() => {
    async function loadSearchIndex() {
      try {
        const [prods, comms] = await Promise.all([
          getFeaturedProducts(),
          getAllCommerces(false),
        ]);
        if (prods) setAllProducts(prods);
        if (comms) setAllCommerces(comms);
      } catch (e) {
        console.warn('Error cargando índice de búsqueda:', e);
      }
    }
    loadSearchIndex();
  }, []);

  // Close search dropdown and province dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setIsSearchFocused(false);
      }
      if (provinceContainerRef.current && !provinceContainerRef.current.contains(event.target as Node)) {
        setIsProvinceDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    let isMounted = true;
    let subscription: { unsubscribe: () => void } | null = null;

    async function initAuth() {
      try {
        const { createClient } = await import('@/lib/supabase/client');
        const supabase = createClient();

        async function checkUser() {
          if (!isMounted) return;
          try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!isMounted) return;

            if (user) {
              setCurrentUser(user);

              if (!getPersistedProvince()) {
                const userProv = user.user_metadata?.preferred_province_id || user.user_metadata?.province_id;
                if (userProv && userProv !== 'all') {
                  setPersistedProvince(userProv, false);
                  setSelectedProvince(userProv);
                }
              }

              const { data: commerces } = await supabase
                .from('commerces')
                .select('name, logo_url')
                .eq('owner_id', user.id)
                .order('created_at', { ascending: false })
                .limit(1);

              if (!isMounted) return;
              const commerceObj = commerces && commerces.length > 0 ? commerces[0] : null;
              const commerceName =
                commerceObj?.name ||
                user.user_metadata?.commerce_name ||
                user.user_metadata?.full_name ||
                user.email?.split('@')[0] ||
                'Mi Comercio';

              const rawLogo = commerceObj?.logo_url || user.user_metadata?.logo_url || '';
              const hasValidCustomLogo =
                rawLogo &&
                !rawLogo.includes('city-rosario.jpg') &&
                (rawLogo.startsWith('http') || rawLogo.startsWith('data:') || rawLogo.startsWith('/uploads'));

              setUserCommerce({
                name: commerceName,
                logoUrl: hasValidCustomLogo ? rawLogo : undefined,
                initial: commerceName.trim().charAt(0).toUpperCase() || 'M',
              });
            } else {
              setCurrentUser(null);
              setUserCommerce(null);
            }
          } catch (err) {
            console.warn('Error verificando autenticación en ClientHeader:', err);
          }
        }

        await checkUser();

        // Suscribir a cambios de auth — reutilizando el mismo cliente (sin nuevas instancias)
        const { data } = supabase.auth.onAuthStateChange((_event, session) => {
          if (!isMounted) return;
          if (!session?.user) {
            setCurrentUser(null);
            setUserCommerce(null);
          } else {
            checkUser();
          }
        });
        subscription = data.subscription;
      } catch (err) {
        console.warn('Error inicializando auth en ClientHeader:', err);
      }
    }

    initAuth();

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  // Sync state from URL pathname or persistent storage
  useEffect(() => {
    if (!pathname) return;
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length > 0) {
      const provMatch = getProvinceBySlug(parts[0]);
      if (provMatch && provMatch.id !== 'all') {
        setSelectedProvince(provMatch.id);
        setPersistedProvince(provMatch.id, false);
        return;
      }
    }
    if (pathname === '/') {
      setSelectedProvince('');
      return;
    }
    // Si estamos en una sección sin provincia en la URL (ej. /catalogo, /comercios),
    // mantener la provincia seleccionada previamente por el usuario si existe
    const savedProv = getPersistedProvince();
    if (savedProv && savedProv !== 'all') {
      setSelectedProvince(savedProv);
    } else {
      setSelectedProvince('');
    }
  }, [pathname]);

  // Escuchar cambios de provincia disparados por otros componentes en tiempo real
  useEffect(() => {
    const handleProvinceChange = (e: any) => {
      const newProvId = e.detail?.provinceId;
      if (newProvId) {
        setSelectedProvince(newProvId);
      }
    };
    window.addEventListener('onmas:province_changed', handleProvinceChange);
    return () => window.removeEventListener('onmas:province_changed', handleProvinceChange);
  }, []);

  const activeCitySlug = useMemo(() => {
    if (!pathname) return null;
    const parts = pathname.split('/').filter(Boolean);
    if (parts.length >= 2) {
      const provMatch = getProvinceBySlug(parts[0]);
      if (provMatch) return parts[1];
    }
    return null;
  }, [pathname]);

  const activeCityObj = useMemo(() => {
    if (!activeCitySlug) return null;
    return getCityBySlug(activeCitySlug);
  }, [activeCitySlug]);

  const currentProvinceObj = selectedProvince
    ? activeProvinces.find((p) => p.id === selectedProvince || p.slug === selectedProvince) || null
    : null;
  const currentTheme = currentProvinceObj
    ? (PROVINCE_THEMES[currentProvinceObj.id] || PROVINCE_THEMES['santa-fe'])
    : PROVINCE_THEMES['santa-fe'];

  const handleProvinceSelect = (provId: string) => {
    setSelectedProvince(provId);
    setPersistedProvince(provId, true);
    setIsProvinceDropdownOpen(false);

    const targetProv = activeProvinces.find((p) => p.id === provId || p.slug === provId);
    if (targetProv && targetProv.slug) {
      router.push(`/${targetProv.slug}`);
    } else {
      router.push('/');
    }
  };

  // Dynamic Live Search Results
  const liveSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return null;

    const categories = CATEGORIES_LIST.filter(c =>
      c.label.toLowerCase().includes(q) ||
      c.id.toLowerCase().includes(q)
    ).slice(0, 3);

    const commerces = allCommerces.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q) ||
      c.cityName.toLowerCase().includes(q)
    ).slice(0, 4);

    const products = allProducts.filter(p =>
      p.title.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      p.commerceName.toLowerCase().includes(q) ||
      p.cityName.toLowerCase().includes(q)
    ).slice(0, 4);

    const totalCount = categories.length + commerces.length + products.length;

    return { categories, commerces, products, totalCount };
  }, [searchQuery, allCommerces, allProducts]);

  const isDev =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const commercialUrl =
    process.env.NEXT_PUBLIC_COMMERCIAL_URL ||
    (isDev ? '/comercial' : 'https://tucompra.onmasportal.com.ar');

  const communityUrl =
    process.env.NEXT_PUBLIC_COMMUNITY_URL ||
    (isDev ? '/' : 'https://onmasportal.com.ar');

  const isTuCompraHost =
    typeof window !== 'undefined' &&
    (window.location.hostname.startsWith('tucompra.') ||
      window.location.hostname.startsWith('comercial.'));

  const commercialHomeUrl = isTuCompraHost ? '/' : '/comercial';
  const logoHref = effectivePortal === 'comercial' ? commercialHomeUrl : '/';

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    trackSearchQuery(q);
    setIsSearchFocused(false);
    if (effectivePortal === 'comunidad') {
      router.push(`/novedades?q=${encodeURIComponent(q)}`);
    } else {
      router.push(`/catalogo?q=${encodeURIComponent(q)}`);
    }
  };

  const handleCategoriesMouseEnter = () => {
    if (categoriesTimeoutRef.current) clearTimeout(categoriesTimeoutRef.current);
    setIsCategoriesHovered(true);
  };

  const handleCategoriesMouseLeave = () => {
    categoriesTimeoutRef.current = setTimeout(() => {
      setIsCategoriesHovered(false);
    }, 200);
  };

  const handleMoreMenuMouseEnter = () => {
    if (moreMenuTimeoutRef.current) clearTimeout(moreMenuTimeoutRef.current);
    setIsMoreMenuHovered(true);
  };

  const handleMoreMenuMouseLeave = () => {
    moreMenuTimeoutRef.current = setTimeout(() => {
      setIsMoreMenuHovered(false);
    }, 200);
  };

  const communityMoreLinks = useMemo(
    () => [
      { name: 'Todas las Novedades', subtitle: 'Ver todas las noticias sin filtros', href: '/novedades', icon: Newspaper },
      { name: 'Turismo & Termas', subtitle: 'Guía turística del Litoral', href: '/turismo', icon: Palmtree },
      { name: 'Sorteos ON+', subtitle: 'Participá gratis cada mes', href: '/sorteos', icon: Gift },
      { name: 'Bolsa de Empleo', subtitle: 'Búsquedas y ofertas laborales', href: '/empleos', icon: Briefcase },
      { name: 'Publicar Aviso', subtitle: 'Sumá tu clasificado gratis', href: '/clasificados/nuevo', icon: PlusCircle },
    ],
    []
  );

  // Enlaces de la barra superior según portal activo (Comunidad vs Comercial)
  const subNavLinks = useMemo(() => {
    if (effectivePortal === 'comunidad') {
      return [
        { name: 'INICIO', href: '/', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
        { name: 'CULTURA', href: '/novedades?categoria=cultura', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
        { name: 'DEPORTES', href: '/novedades?categoria=deportes', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
        { name: 'TURISMO', href: '/novedades?categoria=turismo', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
        { name: 'GASTRONOMÍA', href: '/novedades?categoria=gastronomia', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
        { name: 'EMPRENDEDORES', href: '/novedades?categoria=emprendedores', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
        { name: 'FESTIVAL', href: '/novedades?categoria=festival', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
        { name: 'MÁS', href: '/novedades', isCategory: false, isMoreMenu: true, isExternal: false, isHighlight: false },
        { 
          name: '🛒 TIENDA ON+', 
          href: commercialUrl, 
          isCategory: false, 
          isMoreMenu: false,
          isExternal: commercialUrl.startsWith('http'), 
          isHighlight: true 
        },
      ];
    }

    return [
      { name: 'INICIO', href: commercialHomeUrl, isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
      { name: 'CATEGORÍAS', href: '/catalogo', isCategory: true, isMoreMenu: false, isExternal: false, isHighlight: false },
      { name: 'COMERCIOS E INDUSTRIA', href: '/comercios', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
      { name: 'TURISMO', href: '/turismo', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
      { name: 'VENDER ON+', href: '/vender-on', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
      { name: 'AYUDA', href: '/ayuda', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
      { name: 'NOVEDADES', href: '/novedades', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
      { name: 'OPORTUNIDADES', href: '/oportunidades', isCategory: false, isMoreMenu: false, isExternal: false, isHighlight: false },
      { 
        name: '🏛️ ON+ COMUNIDAD', 
        href: communityUrl, 
        isCategory: false, 
        isMoreMenu: false,
        isExternal: communityUrl.startsWith('http'), 
        isHighlight: true 
      },
    ];
  }, [effectivePortal, commercialUrl, communityUrl, commercialHomeUrl]);

  return (
    <header className="sticky top-0 z-50 shadow-sm bg-[#e2e8f0]">
      {/* 1. TOP BAR GRIS CLARO CON LOGO, SELECTOR DE PROVINCIA, BUSCADOR CENTRADO Y ACCESOS */}
      <div className="bg-[#e2e8f0] border-b border-slate-300">
        <div className="max-w-[1480px] mx-auto px-2 min-[360px]:px-3 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
          
          {/* Left: Logo ON+ Portal + Province Selector */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1 sm:flex-initial">
            <Link href={logoHref} className="flex items-center group shrink-0">
              <div className="relative w-[62px] h-9 sm:w-[96px] sm:h-14 lg:w-[116px] lg:h-[67px] flex items-center">
                <Image
                  src="/logo1.png"
                  alt={effectivePortal === 'comercial' ? 'ON+ PORTAL COMERCIAL' : 'ON+ COMUNIDAD'}
                  fill
                  priority
                  className="object-contain group-hover:scale-105 transition-transform duration-200"
                />
              </div>
            </Link>

            {/* Selector de Provincia Prominente (Solo en Comercial; en Comunidad se oculta y se muestra Dólar y Clima Santa Fe) */}
            {effectivePortal !== 'comunidad' ? (
              <div ref={provinceContainerRef} className="relative flex items-center min-w-0">
                <button
                  type="button"
                  onClick={() => setIsProvinceDropdownOpen(!isProvinceDropdownOpen)}
                  style={currentProvinceObj?.badgeColor ? { backgroundColor: currentProvinceObj.badgeColor, borderColor: 'rgba(255, 255, 255, 0.35)' } : undefined}
                  className={`relative flex items-center gap-1.5 sm:gap-2.5 px-2 sm:px-4 h-9 sm:h-14 lg:h-[62px] rounded-xl sm:rounded-2xl ${
                    currentProvinceObj?.badgeColor
                      ? 'text-white shadow-md'
                      : currentProvinceObj
                        ? `${currentTheme.gradientClass} ${currentTheme.borderClass} ${currentTheme.shadowClass}`
                        : 'bg-gradient-to-r from-[#002878] via-[#0047BA] to-[#00ADB5] border-cyan-400/40 hover:border-cyan-300 shadow-md shadow-blue-950/20'
                  } border transition-all duration-200 cursor-pointer group hover:scale-[1.02] active:scale-[0.98] min-w-0 max-w-[130px] min-[390px]:max-w-[160px] sm:max-w-none text-white select-none`}
                  title="Cambiar Provincia o Región"
                >
                  <div 
                    className="w-6 h-6 sm:w-9 sm:h-9 lg:w-10 lg:h-10 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 border border-white/20 bg-white/20 group-hover:bg-white/30 transition-colors shadow-2xs"
                  >
                    <MapPin className="w-3 h-3 sm:w-4 sm:h-4 lg:w-5 lg:h-5 text-white drop-shadow-xs" />
                  </div>
                  <div className="flex flex-col text-left justify-center min-w-0 pr-0.5 sm:pr-1">
                    <span className="hidden sm:block text-[8px] sm:text-[9px] lg:text-[10px] font-black uppercase tracking-wider text-white/80 leading-none">
                      {activeCityObj ? currentProvinceObj?.name.toUpperCase() : (currentProvinceObj ? currentTheme.sublabel : 'UBICACIÓN')}
                    </span>
                    <span className="text-xs sm:text-sm lg:text-[15px] font-black text-white leading-tight truncate drop-shadow-xs">
                      {activeCityObj ? activeCityObj.name : (currentProvinceObj ? currentProvinceObj.name : (
                        selectedProvince === 'all' ? (
                          <>
                            <span className="sm:hidden">General</span>
                            <span className="hidden sm:inline">Portada General</span>
                          </>
                        ) : (
                          <>
                            <span className="sm:hidden">Provincia</span>
                            <span className="hidden sm:inline">Selecciona tu provincia</span>
                          </>
                        )
                      ))}
                    </span>
                  </div>
                  <ChevronDown className={`w-3 h-3 sm:w-4 sm:h-4 text-white/80 shrink-0 transition-transform duration-200 ${isProvinceDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                {isProvinceDropdownOpen && (
                  <div className="absolute top-full left-0 mt-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-2xl py-2 z-50 animate-in fade-in duration-100 divide-y divide-slate-100">
                    <div className="px-3.5 py-1.5 text-[10px] font-black text-slate-400 uppercase tracking-wider">
                      Selecciona tu Provincia
                    </div>
                    <div className="py-1">
                      {/* Opción Portada General (Sin provincia específica) */}
                      <button
                        type="button"
                        onClick={() => handleProvinceSelect('all')}
                        className={`w-full text-left px-3.5 py-2.5 text-xs font-bold flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer border-b border-slate-100 ${
                          !selectedProvince || selectedProvince === 'all'
                            ? 'text-slate-900 bg-slate-50 font-black'
                            : 'text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs border border-white"
                            style={{ backgroundColor: '#00ADB5' }}
                          />
                          <span className="truncate">Portada General (Todas)</span>
                        </div>
                        <span
                          className={`text-[9px] font-black px-2 py-0.5 rounded-full text-white shadow-2xs ${
                            !selectedProvince || selectedProvince === 'all' ? 'ring-2 ring-white/60' : 'opacity-90'
                          }`}
                          style={{ backgroundColor: '#00ADB5' }}
                        >
                          Nacional
                        </span>
                      </button>

                      {activeProvinces.map((prov) => {
                        const theme = PROVINCE_THEMES[prov.id] || PROVINCE_THEMES['santa-fe'];
                        const isSelected = selectedProvince === prov.id || selectedProvince === prov.slug;
                        const color = prov.badgeColor || theme.accentHex;
                        return (
                          <button
                            key={prov.id}
                            type="button"
                            onClick={() => handleProvinceSelect(prov.id)}
                            className={`w-full text-left px-3.5 py-2.5 text-xs font-bold flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer ${
                              isSelected
                                ? 'text-slate-900 bg-slate-50 font-black'
                                : 'text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-3.5 h-3.5 rounded-full shrink-0 shadow-xs border border-white"
                                style={{ backgroundColor: color }}
                              />
                              <span className="truncate">{prov.name}</span>
                            </div>
                            <span
                              className={`text-[9px] font-black px-2 py-0.5 rounded-full text-white shadow-2xs ${
                                isSelected ? 'ring-2 ring-white/60' : 'opacity-90'
                              }`}
                              style={{ backgroundColor: color }}
                            >
                              {prov.isActive ? 'Activa' : 'Próximamente'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* En Sección Comunidad: No va selector de provincia, mostramos cotización Dólar y Clima Santa Fe */
              <div className="flex items-center min-w-0">
                <MarketWeatherWidget variant="compact" />
              </div>
            )}
          </div>

          {/* Center: Buscador Centrado */}
          <div ref={searchContainerRef} className="hidden lg:block flex-1 max-w-xl mx-auto relative z-30">
            <form onSubmit={handleSearchSubmit} className="relative flex items-center h-10 w-full">
              <input
                type="text"
                placeholder="Buscá productos, comercios, categorías..."
                value={searchQuery}
                onFocus={() => setIsSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setIsSearchFocused(true);
                }}
                className="w-full h-full bg-white border border-slate-400/60 focus:border-[#0070F3] rounded-lg pl-3.5 pr-11 text-xs sm:text-sm font-medium text-slate-800 placeholder-slate-500 focus:outline-hidden transition-all shadow-xs"
              />
              <button
                type="submit"
                className="absolute right-0.5 top-0.5 bottom-0.5 w-9 bg-[#0070F3] hover:bg-[#005bb5] text-white rounded-md flex items-center justify-center transition-all cursor-pointer shadow-2xs"
                aria-label="Buscar"
              >
                <Search className="w-4 h-4" />
              </button>
            </form>

            {/* Live Search Dropdown */}
            {isSearchFocused && liveSearchResults && (
              <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden z-50 max-h-[75vh] overflow-y-auto animate-in fade-in duration-150">
                {liveSearchResults.totalCount === 0 ? (
                  <div className="p-5 text-center text-slate-500 space-y-1">
                    <Search className="w-6 h-6 text-slate-400 mx-auto mb-1" />
                    <p className="text-xs font-bold text-slate-700">Sin coincidencias exactas</p>
                    <p className="text-[11px] text-slate-400">Presioná Enter para buscar &ldquo;{searchQuery}&rdquo; en el catálogo.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 text-slate-800">
                    {liveSearchResults.categories.length > 0 && (
                      <div className="p-2.5 bg-slate-50/60">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#0047BA] block mb-1 px-1">
                          Categorías
                        </span>
                        <div className="space-y-0.5">
                          {liveSearchResults.categories.map((c) => (
                            <Link
                              key={c.id}
                              href={`/catalogo?categoria=${c.id}`}
                              onClick={() => setIsSearchFocused(false)}
                              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-blue-50 text-xs font-bold text-slate-700 transition-colors"
                            >
                              <span>{c.label}</span>
                              <ArrowRight className="w-3 h-3 text-slate-400" />
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    {liveSearchResults.commerces.length > 0 && (
                      <div className="p-2.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1 px-1">
                          Comercios ({liveSearchResults.commerces.length})
                        </span>
                        <div className="space-y-1">
                          {liveSearchResults.commerces.map((c) => (
                            <Link
                              key={c.id}
                              href={`/comercio/${c.slug}`}
                              onClick={() => setIsSearchFocused(false)}
                              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-slate-50 transition-colors"
                            >
                              <div className="flex items-center gap-2">
                                <div className="relative w-6 h-6 rounded-md overflow-hidden border border-slate-200 bg-white shrink-0">
                                  <img src={c.logoUrl} alt={c.name} className="w-full h-full object-cover" />
                                </div>
                                <span className="text-xs font-bold text-slate-800">{c.name}</span>
                              </div>
                              <span className="text-[10px] text-slate-500">{c.cityName}</span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    {liveSearchResults.products.length > 0 && (
                      <div className="p-2.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-emerald-600 block mb-1 px-1">
                          Productos ({liveSearchResults.products.length})
                        </span>
                        <div className="space-y-1">
                          {liveSearchResults.products.map((p) => (
                            <Link
                              key={p.id}
                              href={`/producto/${p.slug}`}
                              onClick={() => setIsSearchFocused(false)}
                              className="flex items-center justify-between p-1.5 rounded-lg hover:bg-slate-50 transition-colors"
                            >
                              <div className="flex items-center gap-2 truncate">
                                <div className="relative w-6 h-6 rounded-md overflow-hidden border border-slate-200 bg-white shrink-0">
                                  <img src={p.imageUrl} alt={p.title} className="w-full h-full object-cover" />
                                </div>
                                <span className="text-xs font-medium text-slate-800 truncate">{p.title}</span>
                              </div>
                              <span className="text-xs font-black text-emerald-600 shrink-0">
                                {p.price ? `$${p.price.toLocaleString('es-AR')}` : 'Consultar'}
                              </span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Publicá tu negocio, Mi cuenta, Carrito / Mobile toggle */}
          <div className="flex items-center gap-1 min-[360px]:gap-2 sm:gap-4 shrink-0">
            {/* Mobile Search Icon */}
            <button
              type="button"
              onClick={() => setIsMobileSearchOpen(!isMobileSearchOpen)}
              className="lg:hidden p-1.5 sm:p-2 text-slate-700 hover:text-[#0070F3] transition-colors rounded-lg hover:bg-slate-200/80"
              aria-label="Buscar"
            >
              <Search className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
            </button>

            {/* Botón Destacado: En Comunidad lleva a Comercial / En Comercial lleva a Suscripciones */}
            {effectivePortal === 'comunidad' ? (
              <a
                href={commercialUrl}
                target={commercialUrl.startsWith('http') ? '_blank' : undefined}
                rel={commercialUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                className="hidden md:flex items-center gap-2 text-xs sm:text-sm font-black text-slate-900 bg-white/80 hover:bg-white border border-slate-300 hover:border-[#0047BA]/50 shadow-2xs hover:shadow-xs transition-all py-1.5 px-3 rounded-xl group cursor-pointer hover:scale-105"
                title="Ir a ON+ Comercial / Tu Compra"
              >
                <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-[#00ADB5] via-[#0047BA] to-[#7B2CBF] text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-110 transition-transform">
                  <ShoppingBag className="w-3.5 h-3.5 fill-current" />
                </div>
                <span className="tracking-tight group-hover:text-[#0047BA] transition-colors">ON+ Comercial ↗</span>
              </a>
            ) : (
              <Link
                href="/planes"
                prefetch={false}
                className="hidden md:flex items-center gap-2 text-xs sm:text-sm font-black text-slate-900 bg-white/80 hover:bg-white border border-slate-300 hover:border-[#0047BA]/50 shadow-2xs hover:shadow-xs transition-all py-1.5 px-3 rounded-xl group cursor-pointer"
              >
                <div className="w-6 h-6 rounded-lg bg-gradient-to-tr from-[#00ADB5] via-[#0047BA] to-[#7B2CBF] text-white flex items-center justify-center shadow-xs shrink-0 group-hover:scale-110 transition-transform">
                  <Store className="w-3.5 h-3.5 fill-current" />
                </div>
                <span className="tracking-tight group-hover:text-[#0047BA] transition-colors">Suscripciones</span>
              </Link>
            )}

            {/* Mi Cuenta / Iniciar sesión (Exclusivo del portal comercial) */}
            {effectivePortal === 'comercial' && (
              !currentUser ? (
                <Link
                  href="/login"
                  className="flex items-center gap-1.5 text-xs font-bold text-slate-800 hover:text-[#0047BA] transition-colors p-1.5 sm:py-1.5 sm:px-2 rounded-lg hover:bg-slate-200/80"
                  title="Mi Cuenta"
                >
                  <User className="w-4 h-4 text-slate-700" />
                  <span className="hidden sm:inline">Mi cuenta</span>
                </Link>
              ) : (
                <Link
                  href="/admin"
                  className="flex items-center gap-1.5 text-xs font-bold text-slate-800 hover:text-[#0047BA] transition-colors p-1 sm:py-1 sm:px-2 rounded-lg hover:bg-slate-200/80"
                  title="Mi Panel de Control"
                >
                  {userCommerce?.logoUrl ? (
                    <div className="relative w-6 h-6 rounded-md overflow-hidden border border-slate-300 bg-white shrink-0">
                      <Image src={userCommerce.logoUrl} alt={userCommerce.name} fill className="object-cover" />
                    </div>
                  ) : (
                    <div className="w-6 h-6 rounded-md bg-gradient-to-tr from-[#00ADB5] to-[#0047BA] text-white flex items-center justify-center font-black text-xs shrink-0">
                      {userCommerce?.initial || 'M'}
                    </div>
                  )}
                  <span className="hidden sm:inline truncate max-w-[100px]">{userCommerce?.name || 'Mi Comercio'}</span>
                </Link>
              )
            )}

            {/* Acceso Rápido: Turismo en Comunidad / Catálogo en Comercial */}
            {effectivePortal === 'comunidad' ? (
              <Link
                href="/turismo"
                className="p-1.5 sm:p-2 text-slate-800 hover:text-[#0047BA] hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer"
                title="Guía Turística del Litoral"
              >
                <Palmtree className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-slate-800" />
              </Link>
            ) : (
              <Link
                href="/catalogo"
                className="p-1.5 sm:p-2 text-slate-800 hover:text-[#0047BA] hover:bg-slate-200/80 rounded-lg transition-colors cursor-pointer"
                title="Catálogo & Pedidos"
              >
                <ShoppingBag className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-slate-800" />
              </Link>
            )}

            {/* Mobile Menu Toggle */}
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="lg:hidden p-1.5 sm:p-2 text-slate-800 hover:text-[#0047BA] hover:bg-slate-200/80 rounded-lg transition-colors"
              aria-label="Abrir Menú"
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>

        </div>
      </div>

      {/* Mobile Search Expandable */}
      {isMobileSearchOpen && (
        <div className="lg:hidden px-4 py-2.5 bg-[#e2e8f0] border-b border-slate-300 animate-in slide-in-from-top-2 duration-150">
          <form 
            onSubmit={(e) => { 
              handleSearchSubmit(e); 
              setIsMobileSearchOpen(false); 
            }} 
            className="relative flex items-center h-10"
          >
            <input
              type="text"
              placeholder="Buscá productos, comercios, categorías..."
              value={searchQuery}
              autoFocus
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-full bg-white border border-slate-300 rounded-lg pl-3 pr-10 text-xs font-medium text-slate-800 placeholder-slate-500 focus:outline-hidden focus:ring-1 focus:ring-[#0070F3]"
            />
            <button
              type="submit"
              className="absolute right-1 top-1 bottom-1 w-8 bg-[#0070F3] text-white rounded-md flex items-center justify-center"
              aria-label="Buscar"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* 2. SUB-NAVBAR CON DEGRADÉ OFICIAL ON+ (Inicio, Categorías, Comercios & Pymes, Turismo, Vender ON+, Ayuda, Novedades, Oportunidades) */}
      <nav className="bg-[#e2e8f0] py-1.5 relative z-40 overflow-visible">
        <div className="max-w-[1480px] mx-auto px-3 sm:px-6 lg:px-8 relative overflow-visible">
          <div className="bg-gradient-to-r from-[#0047BA] via-[#6C1CD1] to-[#E5007D] text-white shadow-xs rounded-xl px-2 sm:px-3 relative overflow-visible">
            <div 
              ref={subnavScrollRef}
              onScroll={checkSubnavScroll}
              className="flex items-center justify-between overflow-x-auto lg:overflow-visible scrollbar-none h-10 sm:h-11 gap-1 sm:gap-2 pr-8 lg:pr-0"
            >
            {subNavLinks.map((item) => {
              const [itemPath, itemQuery] = item.href.split('?');
              const isActive = itemQuery
                ? pathname === itemPath && currentUrlSearch === `?${itemQuery}`
                : item.isMoreMenu
                  ? communityMoreLinks.some((m) => pathname === m.href) && !currentUrlSearch.includes('categoria=')
                  : pathname === item.href;

              if (item.isMoreMenu) {
                return (
                  <div
                    key={item.name}
                    className="relative shrink-0"
                    onMouseEnter={handleMoreMenuMouseEnter}
                    onMouseLeave={handleMoreMenuMouseLeave}
                  >
                    <button
                      type="button"
                      onClick={() => setIsMoreMenuHovered((prev) => !prev)}
                      className={`flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-black tracking-wider transition-colors whitespace-nowrap cursor-pointer ${
                        isActive || isMoreMenuHovered
                          ? 'bg-white/25 text-white'
                          : 'text-white/90 hover:text-white hover:bg-white/15'
                      }`}
                    >
                      <span>{item.name}</span>
                      <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isMoreMenuHovered ? 'rotate-180' : ''}`} />
                    </button>

                    {isMoreMenuHovered && (
                      <div
                        className="absolute top-full right-0 mt-1.5 w-72 bg-white border border-slate-200/90 rounded-2xl p-2 shadow-2xl z-50 animate-in fade-in slide-in-from-top-1.5 duration-150 text-slate-800 text-left space-y-1"
                        onMouseEnter={handleMoreMenuMouseEnter}
                        onMouseLeave={handleMoreMenuMouseLeave}
                      >
                        {communityMoreLinks.map((sub) => {
                          const SubIcon = sub.icon;
                          const isSubActive = pathname === sub.href && !currentUrlSearch.includes('categoria=');
                          return (
                            <Link
                              key={sub.href}
                              href={sub.href}
                              onClick={() => {
                                setCurrentUrlSearch('');
                                setIsMoreMenuHovered(false);
                              }}
                              className={`flex items-center gap-3 p-2.5 rounded-xl transition-colors group ${
                                isSubActive ? 'bg-blue-50 text-[#0047BA]' : 'hover:bg-slate-50 text-slate-800'
                              }`}
                            >
                              <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                isSubActive ? 'bg-[#0047BA] text-white' : 'bg-slate-100 text-[#0047BA] group-hover:bg-[#0047BA] group-hover:text-white transition-colors'
                              }`}>
                                <SubIcon className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <span className="text-xs font-black block leading-tight">{sub.name}</span>
                                <span className="text-[10px] text-slate-500 font-medium block truncate">{sub.subtitle}</span>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              if (item.isCategory) {
                return (
                  <div
                    key={item.name}
                    className="relative shrink-0"
                    onMouseEnter={handleCategoriesMouseEnter}
                    onMouseLeave={handleCategoriesMouseLeave}
                  >
                    <Link
                      href={item.href}
                      className={`flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-black tracking-wider transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-white/25 text-white'
                          : 'text-white/90 hover:text-white hover:bg-white/15'
                      }`}
                    >
                      <span>{item.name}</span>
                      <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isCategoriesHovered ? 'rotate-180' : ''}`} />
                    </Link>

                    {/* Desplegable de Categorías */}
                    {isCategoriesHovered && (
                      <div
                        className="absolute top-full left-0 mt-1.5 w-[920px] max-w-[95vw] bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-6 shadow-2xl z-50 animate-in fade-in slide-in-from-top-1.5 duration-150 text-slate-800 text-left"
                        onMouseEnter={handleCategoriesMouseEnter}
                        onMouseLeave={handleCategoriesMouseLeave}
                      >
                        {/* Cabecera del Desplegable */}
                        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5 mb-3.5">
                          <div className="flex items-center gap-2 text-[#0f172a]">
                            <LayoutGrid className="w-5 h-5 text-[#0f172a] stroke-[2]" />
                            <span className="text-xs sm:text-sm font-black tracking-wider uppercase text-[#0f172a]">
                              EXPLORÁ POR CATEGORÍA
                            </span>
                          </div>
                          <Link
                            href="/catalogo"
                            onClick={() => setIsCategoriesHovered(false)}
                            className="text-xs sm:text-[13px] font-black text-[#0052cc] hover:text-[#002878] flex items-center gap-1.5 transition-colors group"
                          >
                            <span>Ver todas las categorías</span>
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                          </Link>
                        </div>

                        {/* Grilla 3 columnas x 5 filas (15 Categorías) */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
                          {HEADER_DROPDOWN_CATEGORIES.map((cat) => {
                            const IconComp = cat.icon;
                            return (
                              <Link
                                key={cat.id}
                                href={cat.href}
                                onClick={() => setIsCategoriesHovered(false)}
                                className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/90 transition-all duration-150 group cursor-pointer bg-white"
                              >
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <IconComp className="w-6 h-6 sm:w-7 sm:h-7 text-[#0f172a] shrink-0 stroke-[1.8] group-hover:text-[#0047BA] transition-colors" />
                                  <div className="min-w-0">
                                    <span className="text-xs sm:text-[13px] font-black text-slate-900 group-hover:text-[#0047BA] leading-tight block truncate transition-colors">
                                      {cat.title}
                                    </span>
                                    <span className="text-[10px] sm:text-[11px] font-medium text-slate-500 leading-tight block truncate mt-0.5">
                                      {cat.subtitle}
                                    </span>
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#0047BA] group-hover:translate-x-0.5 transition-all shrink-0 ml-1" />
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              if (item.isHighlight) {
                const isComunidadTarget = effectivePortal === 'comercial';
                return (
                  <a
                    key={item.name}
                    href={item.href}
                    target={item.isExternal ? '_blank' : undefined}
                    rel={item.isExternal ? 'noopener noreferrer' : undefined}
                    className={`px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-black tracking-wider transition-all whitespace-nowrap shrink-0 flex items-center gap-1.5 shadow-sm hover:scale-105 cursor-pointer ${
                      isComunidadTarget
                        ? 'bg-emerald-500 hover:bg-emerald-400 text-white'
                        : 'bg-white hover:bg-slate-100 text-[#0047BA]'
                    }`}
                  >
                    <span>{item.name}</span>
                    {item.isExternal && <ExternalLink className="w-3 h-3 shrink-0" />}
                  </a>
                );
              }

              return (
                <Link
                  key={item.name}
                  href={item.href}
                  onClick={() => {
                    const [, q] = item.href.split('?');
                    setCurrentUrlSearch(q ? `?${q}` : '');
                  }}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-md text-[11px] sm:text-xs font-black tracking-wider transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white/25 text-white'
                      : 'text-white/90 hover:text-white hover:bg-white/15'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
          </div>

          {/* Mobile Scroll Indicator (indicio visible de que hay más opciones al scrollear a la derecha) */}
          {canScrollRight && (
            <button
              type="button"
              onClick={() => {
                if (subnavScrollRef.current) {
                  subnavScrollRef.current.scrollBy({ left: 160, behavior: 'smooth' });
                }
              }}
              className="lg:hidden absolute right-0 top-0 bottom-0 w-12 bg-gradient-to-l from-[#E5007D] via-[#E5007D]/90 to-transparent rounded-r-xl flex items-center justify-end pr-1.5 z-20 pointer-events-auto cursor-pointer"
              aria-label="Ver más opciones"
            >
              <div className="flex items-center text-white/95 animate-pulse">
                <ChevronRight className="w-4 h-4 text-white drop-shadow-sm" />
              </div>
            </button>
          )}
          </div>
        </div>
      </nav>

      {/* Mobile Drawer Menu */}
      {isMobileMenuOpen && (
        <div className="lg:hidden bg-[#e2e8f0] border-b border-slate-300 px-4 pt-3 pb-5 space-y-3 animate-in fade-in duration-200 text-slate-800">
          {effectivePortal !== 'comunidad' ? (
            <div className="flex flex-col gap-1.5 border-b border-slate-300/80 pb-3">
              <label className="text-[10px] font-black uppercase tracking-wider text-slate-600">Provincia</label>
              <div className="flex flex-wrap gap-2">
                {activeProvinces.map((prov) => {
                  const theme = PROVINCE_THEMES[prov.id] || PROVINCE_THEMES['santa-fe'];
                  const isSelected = selectedProvince === prov.id || selectedProvince === prov.slug;
                  const color = prov.badgeColor || theme.accentHex;
                  return (
                    <button
                      key={prov.id}
                      onClick={() => handleProvinceSelect(prov.id)}
                      style={isSelected && prov.badgeColor ? { backgroundColor: prov.badgeColor, borderColor: 'transparent' } : undefined}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-2 transition-all cursor-pointer ${
                        isSelected
                          ? `${prov.badgeColor ? '' : theme.gradientClass} text-white border-transparent shadow-xs`
                          : 'border-slate-300 text-slate-700 bg-slate-100 hover:bg-slate-200'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/60"
                        style={{ backgroundColor: color }}
                      />
                      <span>{prov.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="border-b border-slate-300/80 pb-3">
              <MarketWeatherWidget variant="drawer" />
            </div>
          )}

          <div className="flex flex-col gap-1">
            {subNavLinks
              .filter((item) => !item.isHighlight && !item.isMoreMenu)
              .map((item) => {
                if (item.isExternal) {
                  return (
                    <a
                      key={item.name}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="py-2 px-3 rounded-lg text-xs font-bold text-slate-800 hover:bg-slate-200/80 hover:text-[#0047BA] flex items-center justify-between"
                    >
                      <span>{item.name}</span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                    </a>
                  );
                }
                return (
                  <Link
                    key={item.name}
                    href={item.href}
                    onClick={() => {
                      const [, q] = item.href.split('?');
                      setCurrentUrlSearch(q ? `?${q}` : '');
                      setIsMobileMenuOpen(false);
                    }}
                    className="py-2 px-3 rounded-lg text-xs font-bold text-slate-800 hover:bg-slate-200/80 hover:text-[#0047BA]"
                  >
                    {item.name}
                  </Link>
                );
              })}
            {effectivePortal === 'comunidad' && (
              <div className="pt-2 mt-1 border-t border-slate-300/80 flex flex-col gap-1">
                <span className="px-3 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  Más Secciones
                </span>
                {communityMoreLinks.map((sub) => (
                  <Link
                    key={sub.href}
                    href={sub.href}
                    onClick={() => {
                      setCurrentUrlSearch('');
                      setIsMobileMenuOpen(false);
                    }}
                    className="py-2 px-3 rounded-lg text-xs font-bold text-slate-800 hover:bg-slate-200/80 hover:text-[#0047BA]"
                  >
                    {sub.name}
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-300/80 flex gap-2">
            {effectivePortal === 'comunidad' ? (
              <a
                href={commercialUrl}
                target={commercialUrl.startsWith('http') ? '_blank' : undefined}
                rel={commercialUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex-1 text-center py-2.5 bg-gradient-to-r from-[#0047BA] via-[#6C1CD1] to-[#E5007D] text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2 hover:scale-[1.01] transition-transform"
              >
                <ShoppingBag className="w-4 h-4 text-white" />
                <span>Ir a Tienda ON+ ↗</span>
              </a>
            ) : (
              <Link
                href="/planes"
                prefetch={false}
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex-1 text-center py-2.5 bg-gradient-to-r from-[#0047BA] via-[#6C1CD1] to-[#E5007D] text-white text-xs font-black rounded-xl shadow-sm flex items-center justify-center gap-2"
              >
                <Store className="w-4 h-4 text-white" />
                <span>Suscripciones</span>
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
