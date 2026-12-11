'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Commerce, CommunityEvent } from '@/types';
import { isSuperAdminAuthenticated, grantSuperAdminAccess, ALLOWED_SUPERADMIN_EMAILS } from '@/lib/security/superadmin-auth';
import { createClient } from '@/lib/supabase/client';
import { NewsManager } from '@/components/superadmin/NewsManager';
import { RafflesManager } from '@/components/superadmin/RafflesManager';
import { JobsManager } from '@/components/superadmin/JobsManager';
import { TourismManager } from '@/components/superadmin/TourismManager';
import { KevDevPlanManager } from '@/components/superadmin/KevDevPlanManager';
import { QrGeneratorManager } from '@/components/superadmin/QrGeneratorManager';
import {
  Store,
  Gift,
  Briefcase,
  Newspaper,
  Compass,
  Crown,
  Code2,
  QrCode,
  AlertTriangle,
  ArrowRight,
  ExternalLink
} from 'lucide-react';

type PortalTabId =
  | 'news'
  | 'tourism'
  | 'raffles'
  | 'jobs'
  | 'qr-generator'
  | 'plan-kevdev';

const COMMERCIAL_BASE_URL = (
  process.env.NEXT_PUBLIC_COMMERCIAL_URL ||
  'https://onmas-comercial--onmas-portal-prod.us-central1.hosted.app'
).replace(/\/+$/, '');

const COMMERCIAL_ONLY_TABS = new Set([
  'geo-customizer',
  'provincias',
  'banners',
  'commerces',
  'comercios',
  'cash-payments',
  'pagos',
  'efectivo',
  'subscription-plans',
  'planes',
  'web-requests',
  'web',
  'mi-sitio-web',
]);

interface SuperAdminDashboardClientProps {
  initialCommerces: Commerce[];
  initialEvents: CommunityEvent[];
}

export function SuperAdminDashboardClient({
  initialCommerces,
  initialEvents,
}: SuperAdminDashboardClientProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<PortalTabId>('news');
  const [isAuthChecked, setIsAuthChecked] = useState(false);
  const [hasPaymentDebt, setHasPaymentDebt] = useState(false);
  const [pendingPayment, setPendingPayment] = useState<{
    id: string;
    period: string;
    concept: string;
    amount: string;
    dueDate: string;
  } | null>(null);

  const checkDebtFromPayments = (paymentsList: any[]) => {
    if (!Array.isArray(paymentsList)) return;
    const pending = paymentsList.find(
      (p: any) => p.status === 'pending' || p.status === 'deuda' || p.confirmed === false
    );
    if (pending) {
      setHasPaymentDebt(true);
      setPendingPayment(pending);
    } else {
      setHasPaymentDebt(false);
      setPendingPayment(null);
    }
  };

  useEffect(() => {
    async function loadKevDevPayments() {
      try {
        const res = await fetch('/api/superadmin/billing/payments', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.payments && Array.isArray(data.payments)) {
            checkDebtFromPayments(data.payments);
          }
        }
      } catch (e) {
        console.warn('Error checking KevDev debt in dashboard:', e);
      }
    }
    loadKevDevPayments();
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = (params.get('tab') || '').trim().toLowerCase();
      if (!tabParam) return;

      if (COMMERCIAL_ONLY_TABS.has(tabParam)) {
        window.location.href = `${COMMERCIAL_BASE_URL}/superadmin${window.location.search}`;
        return;
      }

      const portalAliasMap: Record<string, PortalTabId> = {
        news: 'news',
        noticias: 'news',
        novedades: 'news',
        comunidad: 'news',
        tourism: 'tourism',
        turismo: 'tourism',
        raffles: 'raffles',
        sorteos: 'raffles',
        jobs: 'jobs',
        empleos: 'jobs',
        'qr-generator': 'qr-generator',
        qr: 'qr-generator',
        'plan-kevdev': 'plan-kevdev',
        kevdev: 'plan-kevdev',
      };

      if (portalAliasMap[tabParam]) {
        setActiveTab(portalAliasMap[tabParam]);
      }
    }
  }, []);

  const handleTabChange = (tabId: PortalTabId) => {
    setActiveTab(tabId);
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', `/superadmin?tab=${tabId}`);
    }
  };

  useEffect(() => {
    async function verifySuperAdminAuth() {
      if (isSuperAdminAuthenticated()) {
        setIsAuthChecked(true);
        return;
      }

      try {
        const supabase = createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (user?.email && ALLOWED_SUPERADMIN_EMAILS.includes(user.email.trim().toLowerCase())) {
          grantSuperAdminAccess(user.email.trim().toLowerCase());
          setIsAuthChecked(true);
          return;
        }
      } catch (e) {
        console.warn('SuperAdmin dashboard auth check error:', e);
      }

      router.push('/superadmin/login');
    }

    verifySuperAdminAuth();
  }, [router]);

  if (!isAuthChecked) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 rounded-full border-4 border-[#00ADB5] border-t-transparent animate-spin" />
        <p className="text-xs font-bold text-slate-500">Verificando sesión SuperAdmin...</p>
      </div>
    );
  }

  interface TabDef {
    id: PortalTabId;
    label: string;
    icon: React.ElementType;
    badge?: string;
    badgeClass?: string;
  }

  const tabs: TabDef[] = [
    { id: 'news', label: 'Novedades & IG', icon: Newspaper, badge: `${initialEvents.length}` },
    { id: 'tourism', label: 'Turismo', icon: Compass },
    { id: 'raffles', label: 'Sorteos', icon: Gift },
    { id: 'jobs', label: 'Empleos', icon: Briefcase },
    { id: 'qr-generator', label: 'Generador QR', icon: QrCode, badge: 'HD' },
    {
      id: 'plan-kevdev',
      label: 'Plan KevDev',
      icon: Code2,
      badge: hasPaymentDebt ? '¡Pago Pendiente!' : 'Tramo 1',
      badgeClass: hasPaymentDebt ? 'bg-red-500 text-white animate-pulse font-black' : undefined,
    },
  ];

  return (
    <div className="space-y-8">
      {/* Hero Banner Header */}
      <div className="bg-gradient-to-r from-[#002878] via-[#0047BA] to-[#00ADB5] rounded-3xl p-6 sm:p-10 text-white shadow-xl flex flex-col justify-between gap-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-black px-3.5 py-1 rounded-full uppercase tracking-wider">
              <Crown className="w-4 h-4 text-amber-400 fill-current" />
              <span>Panel SuperAdmin • ON+ Portal & Comunidad</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-tight">
              Administración del Portal & Comunidad
            </h1>

            <p className="text-sm sm:text-base text-slate-100 font-medium leading-relaxed">
              Gestioná las noticias diarias y autopublicación en Instagram, guía de turismo del Litoral, sorteos mensuales, bolsa de empleo, códigos QR del portal y abono técnico.
            </p>
          </div>

          <div className="bg-white/10 backdrop-blur-md rounded-2xl p-5 border border-white/20 space-y-2 text-center shrink-0 min-w-[200px]">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 block">
              Portal de Noticias
            </span>
            <p className="text-3xl font-black text-white">{initialEvents.length}</p>
            <p className="text-xs text-slate-200 font-bold">Notas Publicadas</p>
          </div>
        </div>

        {/* ALERTA DE PAGO BIEN VISIBLE SI HAY DEUDA EN PLAN KEVDEV */}
        {hasPaymentDebt && (
          <div className="w-full bg-gradient-to-r from-red-600 via-rose-600 to-amber-600 rounded-2xl p-4 sm:p-5 text-white shadow-2xl border-2 border-white/40 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-3 duration-300">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shrink-0 border border-white/40 shadow-inner">
                <AlertTriangle className="w-6 h-6 text-white animate-bounce" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-black uppercase tracking-wider bg-white text-red-700 px-2.5 py-0.5 rounded-full shadow-xs">
                    ¡AVISO DE PAGO PENDIENTE!
                  </span>
                  <span className="text-xs font-bold text-amber-200">
                    Abono Técnico • Plan KevDev
                  </span>
                </div>
                <h3 className="text-base sm:text-lg font-black tracking-tight text-white leading-tight">
                  Tenés una cuota con estado pendiente de pago ({pendingPayment?.period || 'Abono Mensual'})
                </h3>
                <p className="text-xs sm:text-sm font-medium text-white/95">
                  Importe adeudado: <strong className="font-black text-amber-200 text-sm sm:text-base">{pendingPayment?.amount || '$49.000 ARS'}</strong>
                  {pendingPayment?.dueDate && (
                    <span> • Vencimiento: <strong className="font-bold text-white">{pendingPayment.dueDate}</strong></span>
                  )}
                  {pendingPayment?.concept && (
                    <span className="hidden sm:inline"> • {pendingPayment.concept}</span>
                  )}
                </p>
              </div>
            </div>

            <button
              onClick={() => handleTabChange('plan-kevdev')}
              className="w-full md:w-auto inline-flex items-center justify-center gap-2 bg-white text-red-700 hover:bg-amber-50 hover:text-red-800 font-black text-xs sm:text-sm uppercase tracking-wider px-6 py-3.5 rounded-xl transition-all shadow-lg shrink-0 active:scale-95 cursor-pointer"
            >
              <span>Ver deuda y pagar</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Main Layout Grid: Sidebar Panel + Tab Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        
        {/* Sticky Vertical Sidebar Access Panel */}
        <aside className="lg:col-span-3 xl:col-span-3 2xl:col-span-2 bg-white rounded-3xl p-4 border border-slate-200 shadow-sm space-y-3 sticky top-24">
          <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-slate-400">
              Menú Portal
            </span>
            <span className="text-[10px] bg-cyan-100 text-[#0047BA] font-extrabold px-2 py-0.5 rounded-full">
              {tabs.length} Módulos
            </span>
          </div>

          <nav className="space-y-1.5">
            {tabs.map((tab) => {
              const IconComp = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => handleTabChange(tab.id)}
                  className={`w-full flex items-center justify-between px-4 py-3.5 rounded-2xl text-xs font-extrabold transition-all cursor-pointer text-left ${
                    isActive
                      ? 'bg-gradient-to-r from-[#0047BA] to-[#00ADB5] text-white shadow-md'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-[#0047BA]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <IconComp className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-300' : 'text-[#00ADB5]'}`} />
                    <span className="truncate">{tab.label}</span>
                  </div>
                  {tab.badge && (
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-black shrink-0 ${
                        tab.badgeClass
                          ? tab.badgeClass
                          : isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="pt-3 border-t border-slate-100">
            <a
              href={`${COMMERCIAL_BASE_URL}/superadmin`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-extrabold text-[#0047BA] bg-indigo-50/70 hover:bg-indigo-100 transition-colors"
            >
              <span className="flex items-center gap-2.5 truncate">
                <Store className="w-4 h-4 shrink-0 text-[#0047BA]" />
                <span className="truncate">SuperAdmin Comercial</span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        </aside>

        {/* Tab Content Panel */}
        <main className="lg:col-span-9 xl:col-span-9 2xl:col-span-10 space-y-6">
          {activeTab === 'news' && (
            <NewsManager events={initialEvents} />
          )}

          {activeTab === 'tourism' && (
            <TourismManager commerces={initialCommerces} />
          )}

          {activeTab === 'raffles' && (
            <RafflesManager />
          )}

          {activeTab === 'jobs' && (
            <JobsManager />
          )}

          {activeTab === 'qr-generator' && (
            <QrGeneratorManager mode="portal" />
          )}

          {activeTab === 'plan-kevdev' && (
            <KevDevPlanManager onPaymentsLoaded={checkDebtFromPayments} />
          )}
        </main>

      </div>
    </div>
  );
}
