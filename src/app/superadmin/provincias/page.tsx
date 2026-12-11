import { redirect } from 'next/navigation';

const COMMERCIAL_BASE_URL = (
  process.env.NEXT_PUBLIC_COMMERCIAL_URL ||
  'https://onmas-comercial--onmas-portal-prod.us-central1.hosted.app'
).replace(/\/+$/, '');

export default function SuperAdminProvinciasRedirectPage() {
  redirect(`${COMMERCIAL_BASE_URL}/superadmin?tab=geo-customizer`);
}
