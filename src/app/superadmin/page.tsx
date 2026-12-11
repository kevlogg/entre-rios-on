import React from 'react';
import { getAllCommerces, getUpcomingEvents } from '@/lib/dal/portal';
import { SuperAdminHeader } from '@/components/superadmin/SuperAdminHeader';
import { SuperAdminDashboardClient } from '@/components/superadmin/SuperAdminDashboardClient';
import { ClientFooter } from '@/components/layout/ClientFooter';
import type { Commerce, CommunityEvent } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function SuperAdminPage() {
  let commerces: Commerce[] = [];
  let events: CommunityEvent[] = [];

  try {
    const results = await Promise.allSettled([
      getAllCommerces(true),
      getUpcomingEvents(),
    ]);
    if (results[0].status === 'fulfilled') commerces = results[0].value as Commerce[];
    if (results[1].status === 'fulfilled') events = results[1].value as CommunityEvent[];
  } catch (err) {
    console.error('[SuperAdmin Portal] Error cargando datos iniciales:', err);
    // La página igual renderiza — el cliente maneja sus propios datos
  }

  return (
    <div className="min-h-screen flex flex-col">
      <SuperAdminHeader />
      <main className="flex-1 w-full max-w-[1720px] mx-auto px-3 sm:px-6 lg:px-8 py-6 space-y-6">
        <SuperAdminDashboardClient
          initialCommerces={commerces}
          initialEvents={events}
        />
      </main>
      <ClientFooter portal="comunidad" />
    </div>
  );
}
