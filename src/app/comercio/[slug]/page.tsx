import { Metadata } from 'next';
import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getCommerceBySlug, getProductsByCommerce } from '@/lib/dal/portal';
import { MapPin, CheckCircle, MessageCircle, ArrowLeft, Store, ShieldCheck, Tag } from 'lucide-react';
import { DynamicLayoutWrapper } from '@/components/layout/DynamicLayoutWrapper';
import { JsonLd } from '@/components/common/JsonLd';
import { ProfileViewTracker } from '@/components/common/ProfileViewTracker';
import { FavoriteButton } from '@/components/common/FavoriteButton';

export const revalidate = 21600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const commerce = await getCommerceBySlug(slug);

  if (!commerce) {
    return { title: 'Comercio no encontrado | ON MÁS' };
  }

  const title = `${commerce.name} - ${commerce.category} en ${commerce.cityName} | ON MÁS`;
  const description = commerce.description || `Conocé el catálogo de productos, promociones y contacto directo por WhatsApp de ${commerce.name} en ${commerce.cityName}.`;
  const canonicalUrl = `https://onmasportal.com.ar/comercio/${commerce.slug}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      url: canonicalUrl,
      siteName: 'ON MÁS Portal',
      type: 'profile',
      images: commerce.logoUrl ? [{ url: commerce.logoUrl, alt: commerce.name }] : undefined,
    },
    twitter: {
      card: 'summary',
      title,
      description,
      images: commerce.logoUrl ? [commerce.logoUrl] : undefined,
    },
  };
}

export default async function CommerceDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const commerce = await getCommerceBySlug(slug);

  if (!commerce) {
    notFound();
  }

  const products = await getProductsByCommerce(commerce.id);

  const cleanPhone = (commerce.phoneWhatsApp || '').replace(/\D/g, '');
  const waMsg = `Hola ${commerce.name}, los encontré en el portal ON MÁS y me gustaría consultar su catálogo.`;
  const trackingUrl = `/api/lead/whatsapp?phone=${encodeURIComponent(cleanPhone)}&message=${encodeURIComponent(waMsg)}&commerceId=${encodeURIComponent(commerce.id)}&cityId=${encodeURIComponent(commerce.cityId)}`;

  const jsonLdData = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: commerce.name,
    description: commerce.description,
    image: commerce.logoUrl,
    telephone: commerce.phoneWhatsApp,
    url: `https://onmasportal.com.ar/comercio/${commerce.slug}`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: commerce.address,
      addressLocality: commerce.cityName,
      addressRegion: commerce.provinceId === 'santa-fe' ? 'Santa Fe' : 'Entre Ríos',
      addressCountry: 'AR',
    },
    aggregateRating: commerce.rating ? {
      '@type': 'AggregateRating',
      ratingValue: commerce.rating,
      reviewCount: commerce.reviewCount || 1,
    } : undefined,
  };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Inicio',
        item: 'https://onmasportal.com.ar',
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Comercios',
        item: 'https://onmasportal.com.ar/comercios',
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: commerce.cityName,
        item: `https://onmasportal.com.ar/ciudad/${commerce.cityId || 'parana'}`,
      },
      {
        '@type': 'ListItem',
        position: 4,
        name: commerce.name,
        item: `https://onmasportal.com.ar/comercio/${commerce.slug}`,
      },
    ],
  };

  return (
    <DynamicLayoutWrapper>
      <JsonLd data={jsonLdData} />
      <JsonLd data={breadcrumbJsonLd} />
      <ProfileViewTracker commerceId={commerce.id} />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 w-full">
        {/* Breadcrumb Glass Badge */}
        <div className="bg-white/15 backdrop-blur-md border border-white/25 px-4 py-2 rounded-2xl w-fit flex items-center gap-2 text-xs font-extrabold text-white shadow-xs">
          <Link href="/" className="hover:text-cyan-300 text-slate-100 flex items-center gap-1">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Inicio</span>
          </Link>
          <span className="text-white/40">/</span>
          <Link href="/comercios" className="hover:text-cyan-300 text-slate-100">Comercios</Link>
          <span className="text-white/40">/</span>
          <span className="text-cyan-300 font-black">{commerce.name}</span>
        </div>

        {/* Commerce Profile Header Card */}
        <div className="bg-white rounded-3xl overflow-hidden border border-slate-200 shadow-md">
          {/* Cover Photo */}
          <div className="relative h-48 sm:h-64 w-full bg-slate-800">
            <Image
              src={commerce.coverUrl && !commerce.coverUrl.includes('city-rosario.jpg') ? commerce.coverUrl : '/images/default-commerce-cover.jpg'}
              alt={commerce.name}
              fill
              unoptimized={commerce.coverUrl?.startsWith('data:')}
              className="object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-black/20" />
            <div className="absolute top-4 right-4 bg-[#00a859] text-white text-xs font-extrabold px-3 py-1.5 rounded-full flex items-center gap-1.5 shadow-md">
              <ShieldCheck className="w-4 h-4" />
              <span>Socio Adherido Entre Ríos ON</span>
            </div>
          </div>

          {/* Profile Info Row */}
          <div className="p-6 sm:p-8 pt-0 relative">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-6 -mt-12 sm:-mt-16 mb-6">
              <div className="flex items-end gap-4">
                <div className="relative w-24 h-24 sm:w-32 sm:h-32 rounded-2xl overflow-hidden border-4 border-white shadow-xl bg-white shrink-0 flex items-center justify-center">
                  {commerce.logoUrl && !commerce.logoUrl.includes('city-rosario.jpg') && commerce.logoUrl !== '/logo.png' ? (
                    <Image
                      src={commerce.logoUrl}
                      alt={commerce.name}
                      fill
                      unoptimized={commerce.logoUrl.startsWith('data:')}
                      className="object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-100 flex flex-col items-center justify-center text-slate-400">
                      <Store className="w-10 h-10 sm:w-12 sm:h-12 text-slate-300" />
                    </div>
                  )}
                </div>
                <div className="space-y-1 pb-1">
                  <div className="flex items-center gap-2">
                    <span className="bg-[#004b87] text-white text-[11px] font-extrabold px-2.5 py-0.5 rounded-md uppercase">
                      {commerce.category}
                    </span>
                    <span className="text-xs font-bold text-slate-500 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#00a859]" />
                      {commerce.cityName}
                    </span>
                  </div>
                  <h1 className="text-2xl sm:text-4xl font-extrabold text-[#004b87] flex items-center gap-2">
                    <span>{commerce.name}</span>
                    <CheckCircle className="w-6 h-6 text-[#00a859]" />
                  </h1>
                </div>
              </div>

              {/* Direct WhatsApp CTA & Favorite */}
              <div className="flex items-center gap-3">
                <FavoriteButton itemId={commerce.id} itemType="agencia" itemTitle={commerce.name} />
                <a
                  href={trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-[#25D366] hover:bg-[#20ba5a] text-white px-6 py-3 rounded-2xl font-extrabold text-sm shadow-md flex items-center justify-center gap-2 transition-transform active:scale-95"
                >
                  <MessageCircle className="w-5 h-5 fill-current" />
                  <span>Contactar por WhatsApp</span>
                </a>
              </div>
            </div>

            {/* Description & Metadata */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-slate-100">
              <div className="md:col-span-2 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Sobre este Comercio</h3>
                <p className="text-sm text-slate-700 leading-relaxed font-medium">
                  {commerce.description}
                </p>
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#004b87]">Datos de Contacto</h3>
                <div className="text-xs space-y-2 text-slate-600">
                  <p className="flex items-center gap-2 font-medium">
                    <MapPin className="w-4 h-4 text-[#00a859]" />
                    <span>
                      {commerce.isDigitalOnly
                        ? 'Negocio 100% Digital / Venta Online'
                        : (commerce.address || 'Atención presencial en la región')}
                    </span>
                  </p>
                  <p className="flex items-center gap-2 font-bold text-[#004b87]">
                    <Store className="w-4 h-4 text-[#00a859]" />
                    <span>Atención y Envíos en Entre Ríos</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Catalog Showcase Section */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-xl sm:text-2xl font-extrabold text-[#004b87] flex items-center gap-2">
              <Tag className="w-5 h-5 text-[#00a859]" />
              <span>Catálogo de {commerce.name}</span>
            </h2>
            <span className="text-xs font-bold text-slate-500">
              {products.length} ofertas disponibles
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {products.map((prod) => (
              <Link 
                key={prod.id} 
                href={`/producto/${prod.slug}`}
                className="bg-white rounded-3xl overflow-hidden border border-slate-200 shadow-xs hover:shadow-lg transition-all flex flex-col justify-between p-5 space-y-4 group cursor-pointer hover:-translate-y-0.5"
              >
                <div className="relative h-44 w-full rounded-2xl overflow-hidden bg-slate-100">
                  <Image src={prod.imageUrl} alt={prod.title} fill className="object-cover group-hover:scale-105 transition-transform duration-500" />
                </div>

                <div className="space-y-2 flex-1">
                  <h3 className="font-bold text-slate-800 text-base line-clamp-2 group-hover:text-[#004b87] transition-colors">{prod.title}</h3>
                  <p className="text-xs text-slate-500 line-clamp-2">{prod.description}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] text-slate-400 block font-semibold">Precio</span>
                    <span className="text-base font-extrabold text-[#004b87]">
                      ${prod.price ? prod.price.toLocaleString('es-AR') : 'Consultar'} ARS
                    </span>
                  </div>

                  <span className="bg-[#00a859] group-hover:bg-[#008746] text-white px-4 py-2 rounded-xl font-extrabold text-xs transition-colors shadow-2xs">
                    Ver Detalle
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </DynamicLayoutWrapper>
  );
}
