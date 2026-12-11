import { redirect } from 'next/navigation';

const COMMERCIAL_BASE_URL = (
  process.env.NEXT_PUBLIC_COMMERCIAL_URL ||
  'https://onmas-comercial--onmas-portal-prod.us-central1.hosted.app'
).replace(/\/+$/, '');

export default async function SuperAdminSectionPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  const key = section.toLowerCase();

  const commercialTabMap: Record<string, string> = {
    planes: 'planes',
    'subscription-plans': 'planes',
    provincias: 'geo-customizer',
    banners: 'geo-customizer',
    'geo-customizer': 'geo-customizer',
    comercios: 'commerces',
    commerces: 'commerces',
    pagos: 'cash-payments',
    efectivo: 'cash-payments',
    'cash-payments': 'cash-payments',
    web: 'web-requests',
    'mi-sitio-web': 'web-requests',
    'web-requests': 'web-requests',
  };

  if (commercialTabMap[key]) {
    redirect(`${COMMERCIAL_BASE_URL}/superadmin?tab=${commercialTabMap[key]}`);
  }

  const portalTabMap: Record<string, string> = {
    turismo: 'tourism',
    tourism: 'tourism',
    sorteos: 'raffles',
    raffles: 'raffles',
    empleos: 'jobs',
    jobs: 'jobs',
    noticias: 'news',
    novedades: 'news',
    comunidad: 'news',
    news: 'news',
    qr: 'qr-generator',
    'qr-generator': 'qr-generator',
    kevdev: 'plan-kevdev',
    'plan-kevdev': 'plan-kevdev',
  };

  const resolvedTab = portalTabMap[key] || 'news';
  redirect(`/superadmin?tab=${resolvedTab}`);
}
