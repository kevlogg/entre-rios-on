'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createClient as createSupabaseJSClient } from '@supabase/supabase-js';
import { uploadImageServerAction } from '@/server/actions/storage';
import { PlanConfigItem, DEFAULT_SUBSCRIPTION_PLANS } from '@/lib/services/plans-config';
import { KevDevTierConfig, DEFAULT_KEVDEV_TIER_CONFIG, KEVDEV_TRAMOS, getTramoById, KevDevTramo } from '@/lib/services/kevdev-tier';
import {
  embedCategoryInStory,
  isCategoryCheckConstraintError,
  normalizeNewsCategoryLabel,
  resolveEffectiveCategory,
  toLegacyDbCategory,
} from '@/lib/utils/news-categories';

export async function toggleCommerceVerificationAction(
  commerceId: string,
  currentStatus: boolean
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client
      .from('commerces')
      .update({ is_verified: !currentStatus })
      .eq('id', commerceId);

    if (error) {
      return { success: false, message: `Error cambiando estado: ${error.message}` };
    }

    revalidatePath('/superadmin');
    return { success: true, message: 'Estado de verificación actualizado en Supabase.' };
  } catch (err) {
    return { success: false, message: `Error inesperado: ${(err as Error).message}` };
  }
}

export async function toggleCommerceSubscriptionAction(
  commerceId: string,
  currentStatus: boolean
): Promise<{ success: boolean; message: string; newStatus?: boolean }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());
    const newStatus = !currentStatus;

    // Si se intenta activar el comercio, validar si el tramo KevDev está bloqueado
    if (newStatus) {
      const tierStatus = await getKevDevTierStatusAction();
      if (tierStatus.isRegistrationLocked) {
        return {
          success: false,
          message: `Límite de capacidad alcanzado (${tierStatus.activeCommercesCount} de ${tierStatus.maxCommerces} comercios activos). Para habilitar nuevos comercios, comunicate con Soporte Técnico para ampliar la capacidad.`,
        };
      }
    }

    const { error } = await client
      .from('commerces')
      .update({ 
        is_subscription_active: newStatus,
        updated_at: new Date().toISOString()
      })
      .eq('id', commerceId);

    if (error) {
      return { success: false, message: `Error cambiando suscripción: ${error.message}` };
    }

    revalidatePath('/comercios');
    revalidatePath('/catalogo');
    revalidatePath('/turismo');
    revalidatePath('/superadmin');
    revalidatePath('/admin');
    return {
      success: true,
      message: newStatus
        ? 'Plan activado exitosamente. El comercio y sus productos ahora se muestran públicamente.'
        : 'Plan desactivado. El comercio y sus productos fueron ocultados.',
      newStatus,
    };
  } catch (err) {
    return { success: false, message: `Error inesperado: ${(err as Error).message}` };
  }
}

export async function updateCommercePlanAction(
  commerceId: string,
  planTier: 'BRONCE' | 'PLATA' | 'ORO'
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client
      .from('commerces')
      .update({
        subscription_tier: planTier,
        updated_at: new Date().toISOString(),
      })
      .eq('id', commerceId);

    if (error) {
      return { success: false, message: `Error actualizando plan: ${error.message}` };
    }

    revalidatePath('/comercios');
    revalidatePath('/superadmin');
    revalidatePath('/admin');
    return { success: true, message: `Plan actualizado correctamente a ${planTier}` };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function deleteCommerceAction(
  commerceId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    // 1. Obtener el owner_id (ID de usuario registrado) antes de eliminar el comercio
    let ownerId: string | null = null;
    const { data: commerceData } = await client
      .from('commerces')
      .select('owner_id')
      .eq('id', commerceId)
      .maybeSingle();

    if (commerceData && commerceData.owner_id) {
      ownerId = commerceData.owner_id;
    }

    // 2. Eliminar productos asociados a este comercio
    try {
      await client.from('products').delete().eq('commerce_id', commerceId);
    } catch (pErr) {
      console.warn('Nota eliminando productos:', pErr);
    }

    // 3. Eliminar la fila del comercio en la base de datos
    const { error } = await client
      .from('commerces')
      .delete()
      .eq('id', commerceId);

    if (error) {
      return { success: false, message: `Error eliminando comercio: ${error.message}` };
    }

    // 4. Eliminar el usuario registrado en Supabase Auth
    if (ownerId && adminSupabase) {
      try {
        await adminSupabase.auth.admin.deleteUser(ownerId);
      } catch (uErr) {
        console.warn('Nota eliminando usuario auth de Supabase:', uErr);
      }
    }

    revalidatePath('/comercios');
    revalidatePath('/catalogo');
    revalidatePath('/turismo');
    revalidatePath('/superadmin');

    return { success: true, message: 'Comercio y su usuario registrado fueron eliminados exitosamente.' };
  } catch (err) {
    return { success: false, message: `Error inesperado: ${(err as Error).message}` };
  }
}

export async function createJobAction(jobData: {
  title: string;
  company: string;
  cityName: string;
  provinceId?: string;
  workModality?: string;
  jobType?: string;
  salary?: string;
  description: string;
  phoneWhatsApp: string;
  isSuperAdmin?: boolean;
}): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const initialStatus = jobData.isSuperAdmin ? 'APPROVED' : 'PENDING';
    const modality = jobData.workModality || 'Presencial';

    // Intento 1: Con columna work_modality
    const { error: err1 } = await client.from('jobs').insert({
      title: jobData.title,
      company: jobData.company,
      city_name: jobData.cityName,
      province_id: jobData.provinceId || 'entre-rios',
      work_modality: modality,
      job_type: jobData.jobType || 'Tiempo Completo',
      salary: jobData.salary || 'A convenir',
      description: jobData.description,
      phone_whatsapp: jobData.phoneWhatsApp,
      status: initialStatus,
    });

    if (!err1) {
      revalidatePath('/empleos');
      revalidatePath('/superadmin');
      return {
        success: true,
        message: jobData.isSuperAdmin
          ? 'Búsqueda laboral publicada directamente en la web.'
          : 'Oferta laboral enviada a revisión. Quedará pendiente de aprobación por el equipo OnMás.',
      };
    }

    // Intento 2: Si Supabase reporta falta de columna work_modality en cache, reintentar integrándolo en job_type
    if (err1.message.includes('work_modality') || err1.message.includes('schema cache')) {
      const fallbackJobType = `${jobData.jobType || 'Tiempo Completo'} • ${modality}`;
      const { error: err2 } = await client.from('jobs').insert({
        title: jobData.title,
        company: jobData.company,
        city_name: jobData.cityName,
        province_id: jobData.provinceId || 'entre-rios',
        job_type: fallbackJobType,
        salary: jobData.salary || 'A convenir',
        description: jobData.description,
        phone_whatsapp: jobData.phoneWhatsApp,
        status: initialStatus,
      });

      if (!err2) {
        revalidatePath('/empleos');
        revalidatePath('/superadmin');
        return {
          success: true,
          message: jobData.isSuperAdmin
            ? 'Búsqueda laboral publicada directamente en la web.'
            : 'Oferta laboral enviada a revisión. Quedará pendiente de aprobación por el equipo OnMás.',
        };
      }

      return { success: false, message: `Error registrando en Supabase: ${err2.message}` };
    }

    return { success: false, message: `Error registrando en Supabase: ${err1.message}` };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function getAllJobsAction(statusFilter?: string): Promise<{
  success: boolean;
  data: Array<{
    id: string;
    title: string;
    company: string;
    cityName: string;
    provinceId?: string;
    workModality?: string;
    jobType: string;
    salary: string;
    description: string;
    phoneWhatsApp: string;
    status: string;
    createdAt?: string;
  }>;
}> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    let query = client.from('jobs').select('*').order('created_at', { ascending: false });
    if (statusFilter) {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) {
      console.warn('Error cargando empleos:', error.message);
      return { success: false, data: [] };
    }

    return {
      success: true,
      data: (data || []).map((j: any) => {
        let rawJobType = j.job_type || 'Tiempo Completo';
        let resolvedModality = j.work_modality || 'Presencial';
        if (rawJobType.includes(' • ')) {
          const parts = rawJobType.split(' • ');
          rawJobType = parts[0];
          resolvedModality = parts[1] || resolvedModality;
        }

        return {
          id: j.id,
          title: j.title,
          company: j.company,
          cityName: j.city_name || 'Paraná',
          provinceId: j.province_id || 'entre-rios',
          workModality: resolvedModality,
          jobType: rawJobType,
          salary: j.salary || 'A convenir',
          description: j.description || '',
          phoneWhatsApp: j.phone_whatsapp || '',
          status: j.status || 'APPROVED',
          createdAt: j.created_at,
        };
      }),
    };
  } catch (err) {
    return { success: false, data: [] };
  }
}

export async function approveJobAction(jobId: string): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('jobs').update({ status: 'APPROVED' }).eq('id', jobId);
    if (error) {
      return { success: false, message: `Error aprobando empleo: ${error.message}` };
    }

    revalidatePath('/empleos');
    revalidatePath('/superadmin');
    return { success: true, message: 'Oferta laboral aprobada y publicada en la web.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function rejectJobAction(jobId: string): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('jobs').update({ status: 'REJECTED' }).eq('id', jobId);
    if (error) {
      return { success: false, message: `Error rechazando empleo: ${error.message}` };
    }

    revalidatePath('/empleos');
    revalidatePath('/superadmin');
    return { success: true, message: 'Oferta laboral rechazada.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function deleteJobAction(jobId: string): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('jobs').delete().eq('id', jobId);
    if (error) {
      return { success: false, message: `Error eliminando empleo: ${error.message}` };
    }

    revalidatePath('/empleos');
    revalidatePath('/superadmin');
    return { success: true, message: 'Oferta laboral eliminada.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function createWebRequestAction(requestData: {
  businessName: string;
  contactName: string;
  phoneWhatsApp: string;
  email?: string;
  desiredDomain?: string;
  notes?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar con Supabase.' };
    }

    const { error } = await adminSupabase.from('web_requests').insert({
      business_name: requestData.businessName,
      contact_name: requestData.contactName,
      phone_whatsapp: requestData.phoneWhatsApp,
      email: requestData.email || '',
      desired_domain: requestData.desiredDomain || '',
      notes: requestData.notes || '',
      status: 'PENDING'
    });

    if (error) {
      console.warn('Error registrando solicitud web en Supabase:', error.message);
      return { success: false, message: `Error guardando en Supabase: ${error.message}` };
    }

    revalidatePath('/mi-sitio-web');
    revalidatePath('/superadmin');
    return { success: true, message: 'Solicitud enviada e ingresada en Supabase.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function saveProvinceConfigAction(config: {
  provinceId: string;
  name: string;
  bannerDesktop: string;
  bannerMobile: string;
  textColor?: string;
  buttonBgColor?: string;
  cardAccentColor?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (supabaseUrl && !supabaseUrl.includes('your-supabase-project')) {
      const supabase = await createClient();
      const { error } = await supabase.from('province_configs').upsert({
        id: config.provinceId,
        name: config.name,
        banner_desktop: config.bannerDesktop,
        banner_mobile: config.bannerMobile,
        text_color: config.textColor || '#0047BA',
        button_bg_color: config.buttonBgColor || '#00ADB5',
        card_accent_color: config.cardAccentColor || '#00E5E8',
        updated_at: new Date().toISOString()
      });

      if (error) {
        return { success: false, message: `Error en Supabase: ${error.message}` };
      }

      revalidatePath('/superadmin');
      return { success: true, message: 'Configuración visual de provincia persistida en Supabase.' };
    }

    revalidatePath('/superadmin');
    return { success: true, message: 'Configuración guardada correctamente.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function getProvincesConfigAction(): Promise<{ success: boolean; data: any[] }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { data, error } = await client.storage.from('commerces').download('config/province_config.json');
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { success: true, data: parsed };
      }
    }
  } catch (err) {
    console.warn('Error fetching provinces config from Supabase storage:', err);
  }
  return { success: false, data: [] };
}

export async function saveProvincesConfigAction(provinces: any[]): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const buffer = Buffer.from(JSON.stringify(provinces, null, 2));
    const { error } = await client.storage.from('commerces').upload('config/province_config.json', buffer, {
      contentType: 'application/json',
      upsert: true,
    });

    if (error) {
      return { success: false, message: `Error guardando provincias en Supabase: ${error.message}` };
    }

    revalidatePath('/');
    revalidatePath('/inicio');
    revalidatePath('/superadmin');
    return { success: true, message: 'Configuración global de provincias guardada en Supabase.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function saveBannerSlidesAction(
  provinceId: string,
  banners: Array<{
    id?: string;
    imageUrl?: string;
    image_url?: string;
    device?: string;
    ctaHref?: string;
    cta_url?: string;
    titleLine1?: string;
    title?: string;
    subtitle?: string;
    badgeText?: string;
    badge_text?: string;
    badgeType?: string;
    badge_type?: string;
    ctaText?: string;
    cta_text?: string;
    location?: string;
  }>
): Promise<{ success: boolean; message: string; banners?: any[] }> {
  try {
    const adminSupabase = getAdminClient();
    const supabase = adminSupabase || (await createClient());

    const isUuid = (str?: string) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

    // 1. Process each banner slide: upload base64 images to Supabase Storage if needed
    const processedBanners = await Promise.all(
      banners.map(async (banner, idx) => {
        let imageUrl = banner.imageUrl || banner.image_url || '';

        // If it's a base64 Data URL, upload it via uploadImageServerAction to Supabase Storage bucket 'commerces'
        if (typeof imageUrl === 'string' && imageUrl.startsWith('data:image/')) {
          const uploadRes = await uploadImageServerAction(imageUrl, `banner-${provinceId}-${Date.now()}-${idx}.jpg`, 'commerces');
          if (uploadRes.success && uploadRes.url) {
            imageUrl = uploadRes.url;
          }
        }

        const validId = isUuid(banner.id)
          ? banner.id!
          : typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Math.random().toString(36).substring(2, 10)}-${Date.now().toString(36)}`;
        const rawBadgeType = banner.badgeType || banner.badge_type || 'tourism';
        const validBadgeType = ['tourism', 'commerce', 'event', 'news', 'general'].includes(rawBadgeType) ? rawBadgeType : 'tourism';

        return {
          id: validId,
          province_id: provinceId,
          image_url: imageUrl,
          title: banner.titleLine1 || banner.title || 'ON MÁS Portal Regional',
          subtitle: banner.subtitle || 'Comprá. Vendé. Publicá. Conectá.',
          badge_text: banner.badgeText || banner.badge_text || 'PORTAL REGIONAL',
          badge_type: validBadgeType,
          city_tag: banner.location || provinceId,
          cta_text: banner.ctaText || banner.cta_text || 'Ver Más',
          cta_url: banner.ctaHref || banner.cta_url || `/${provinceId}`,
          published_at: new Date().toISOString().split('T')[0],
          created_at: new Date().toISOString(),
        };
      })
    );

    // 2. Replace banner slides for this province in database
    if (supabase) {
      try {
        const delRes = await supabase.from('banner_slides').delete().eq('province_id', provinceId);
        if (delRes.error) {
          console.error('Error deleting old banner_slides:', delRes.error.message);
        }
        if (processedBanners.length > 0) {
          const { error } = await supabase.from('banner_slides').insert(processedBanners);
          if (error) {
            console.error('Error inserting banner_slides into Supabase:', error.message);
          } else {
            console.log(`Successfully saved ${processedBanners.length} banners for ${provinceId} in Supabase DB.`);
          }
        }
      } catch (dbErr) {
        console.error('Exception saving banner_slides to Supabase:', dbErr);
      }
    }

    // 3. Map back for frontend
    const finalBanners = processedBanners.map((p, idx) => ({
      id: p.id,
      provinceId: p.province_id,
      imageUrl: p.image_url,
      titleLine1: p.title,
      location: p.city_tag,
      ctaHref: p.cta_url,
      isExternal: Boolean((banners[idx] as any)?.isExternal || (p.cta_url || '').startsWith('http')),
      device: banners[idx]?.device || 'all',
    }));

    revalidatePath('/');
    revalidatePath('/inicio');
    revalidatePath(`/${provinceId}`);
    revalidatePath('/superadmin');

    return { success: true, message: 'Banners guardados exitosamente en la plataforma.', banners: finalBanners };
  } catch (err) {
    console.error('Error en saveBannerSlidesAction:', err);
    return { success: false, message: `Error guardando banners: ${(err as Error).message}` };
  }
}

export async function drawRaffleWinnerAction(
  raffleId: string
): Promise<{ success: boolean; winnerName?: string; winnerPhone?: string; message: string }> {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

    if (supabaseUrl && !supabaseUrl.includes('your-supabase-project')) {
      const supabase = await createClient();

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        return { success: false, message: 'No autorizado.' };
      }

      const { data: participants, error } = await supabase
        .from('raffle_participants')
        .select('*')
        .eq('raffle_id', raffleId);

      if (error || !participants || participants.length === 0) {
        return { success: false, message: 'No se encontraron inscriptos para este sorteo.' };
      }

      const randomIndex = Math.floor(Math.random() * participants.length);
      const winner = participants[randomIndex];

      await supabase
        .from('raffles')
        .update({
          status: 'DRAWN',
          winner_name: winner.full_name,
          winner_phone: winner.phone_whatsapp,
        })
        .eq('id', raffleId);

      revalidatePath('/superadmin');
      revalidatePath('/sorteos');

      return {
        success: true,
        winnerName: winner.full_name,
        winnerPhone: winner.phone_whatsapp,
        message: `¡Ganador seleccionado con éxito: ${winner.full_name}!`,
      };
    }

    const mockWinners = [
      { name: 'Gabriel Benítez (Concordia)', phone: '5493454998877' },
      { name: 'María Elena Rossi (Paraná)', phone: '5493434223344' },
      { name: 'Rodrigo Casaux (Colón)', phone: '5493447411223' },
    ];
    const winner = mockWinners[Math.floor(Math.random() * mockWinners.length)];

    revalidatePath('/superadmin');
    return {
      success: true,
      winnerName: winner.name,
      winnerPhone: winner.phone,
      message: `¡Sorteo ejecutado! Ganador: ${winner.name}`,
    };
  } catch (err) {
    return { success: false, message: `Error en sorteador: ${(err as Error).message}` };
  }
}

export async function createRaffleAction(raffleData: {
  title: string;
  prize: string;
  prizesList?: string[];
  prizesCount?: number;
  ticketPrice?: string;
  sponsorName?: string;
  drawDate?: string;
  imageUrl?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('raffles').insert({
      title: raffleData.title,
      prize: raffleData.prize,
      sponsor_name: raffleData.sponsorName || 'ON MÁS Portal Regional',
      draw_date: raffleData.drawDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      ticket_price: raffleData.ticketPrice || '$2.500 ARS',
      prizes_count: raffleData.prizesCount || 3,
      prizes_list: raffleData.prizesList || [raffleData.prize],
      image_url: raffleData.imageUrl || '/images/city-federacion.jpg',
      status: 'ACTIVE',
    });

    if (error) {
      console.warn('Note on Supabase raffle creation:', error.message);
    }

    revalidatePath('/sorteos');
    revalidatePath('/superadmin');
    return { success: true, message: '¡Sorteo mensual creado e ingresado exitosamente!' };
  } catch (err) {
    return { success: false, message: `Error creando sorteo: ${(err as Error).message}` };
  }
}

export async function createCommunityArticleAction(articleData: {
  title: string;
  category: string;
  cityId: string;
  cityName: string;
  excerpt: string;
  authorName?: string;
  imageUrl?: string;
  status?: string;
  isSuperAdmin?: boolean;
}): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());
    const status = articleData.isSuperAdmin ? 'APPROVED' : (articleData.status || 'PENDING');
    const resolvedCategory = normalizeNewsCategoryLabel(articleData.category);
    const storyWithCat = embedCategoryInStory(articleData.excerpt, resolvedCategory);

    const insertPayload = {
      title: articleData.title,
      category: resolvedCategory,
      date: new Date().toISOString().split('T')[0],
      formatted_date: new Date().toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' }),
      location: articleData.cityName,
      city_id: articleData.cityId,
      city_name: articleData.cityName,
      image_url: articleData.imageUrl || '/images/commerce-bodega.jpg',
      read_time_minutes: 4,
      excerpt: articleData.excerpt,
      full_story: storyWithCat,
      is_featured: true,
      author_name: articleData.authorName || 'Vecino / Redacción ON MÁS',
      author_avatar_url: '/images/avatar-author.jpg',
      status: status,
    };

    let { error } = await client.from('community_events').insert(insertPayload);
    if (isCategoryCheckConstraintError(error)) {
      const retry = await client.from('community_events').insert({
        ...insertPayload,
        category: toLegacyDbCategory(resolvedCategory),
      });
      error = retry.error;
    }

    if (error) {
      console.warn('Note on Supabase community article creation:', error.message);
      return { success: false, message: `No se pudo guardar la nota: ${error.message}` };
    }

    revalidatePath('/novedades');
    revalidatePath('/comunidad');
    revalidatePath('/superadmin');
    return {
      success: true,
      message: articleData.isSuperAdmin
        ? 'Publicación subida exitosamente a la sección Novedades.'
        : 'Nota enviada exitosamente. Quedó en revisión por el equipo OnMás antes de su publicación.',
    };
  } catch (err) {
    return { success: false, message: `Error al publicar nota: ${(err as Error).message}` };
  }
}

export async function updateCommunityArticleAction(
  articleId: string,
  articleData: {
    title: string;
    category: string;
    cityId: string;
    cityName: string;
    excerpt: string;
    authorName?: string;
    imageUrl?: string;
  }
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const resolvedCategory = normalizeNewsCategoryLabel(articleData.category);

    const { data: existingRow } = await client
      .from('community_events')
      .select('full_story')
      .eq('id', articleId)
      .maybeSingle();

    const updatePayload: Record<string, any> = {
      title: articleData.title,
      category: resolvedCategory,
      city_id: articleData.cityId,
      city_name: articleData.cityName,
      location: articleData.cityName,
      excerpt: articleData.excerpt,
      full_story: embedCategoryInStory(existingRow?.full_story || articleData.excerpt, resolvedCategory),
    };

    if (articleData.authorName) {
      updatePayload.author_name = articleData.authorName;
    }
    if (articleData.imageUrl) {
      updatePayload.image_url = articleData.imageUrl;
    }

    let { error } = await client
      .from('community_events')
      .update(updatePayload)
      .eq('id', articleId);

    if (isCategoryCheckConstraintError(error)) {
      const retry = await client
        .from('community_events')
        .update({
          ...updatePayload,
          category: toLegacyDbCategory(resolvedCategory),
        })
        .eq('id', articleId);
      error = retry.error;
    }

    if (error) {
      console.warn('Error actualizando nota en Supabase:', error.message);
      return { success: false, message: `Error en Supabase: ${error.message}` };
    }

    revalidatePath('/novedades');
    revalidatePath('/comunidad');
    revalidatePath('/superadmin');
    return { success: true, message: 'Nota actualizada exitosamente.' };
  } catch (err) {
    return { success: false, message: `Error al actualizar nota: ${(err as Error).message}` };
  }
}

export async function approveCommunityArticleAction(articleId: string): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('community_events').update({ status: 'APPROVED' }).eq('id', articleId);
    if (error) {
      console.warn('Error aprobando nota en Supabase:', error.message);
    }

    revalidatePath('/novedades');
    revalidatePath('/comunidad');
    revalidatePath('/superadmin');
    return { success: true, message: 'Nota aprobada y publicada en la web.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function rejectCommunityArticleAction(articleId: string): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('community_events').update({ status: 'REJECTED' }).eq('id', articleId);
    if (error) {
      console.warn('Error rechazando nota en Supabase:', error.message);
    }

    revalidatePath('/novedades');
    revalidatePath('/comunidad');
    revalidatePath('/superadmin');
    return { success: true, message: 'Nota rechazada.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function deleteCommunityArticleAction(articleId: string): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('community_events').delete().eq('id', articleId);
    if (error) {
      console.warn('Error eliminando nota en Supabase:', error.message);
    }

    revalidatePath('/novedades');
    revalidatePath('/comunidad');
    revalidatePath('/superadmin');
    return { success: true, message: 'Nota eliminada.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function getAllCommunityArticlesAction(statusFilter?: string): Promise<{ success: boolean; data: any[]; message?: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    let query = client.from('community_events').select('*').order('created_at', { ascending: false });
    if (statusFilter) {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) {
      return { success: false, data: [], message: error.message };
    }

    const mapped = (data || []).map((e: any) => ({
      id: e.id,
      title: e.title,
      category: resolveEffectiveCategory(e.category, e.full_story),
      date: e.date,
      formattedDate: e.formatted_date || e.date,
      location: e.location || e.city_name,
      cityId: e.city_id,
      cityName: e.city_name,
      imageUrl: e.image_url || '/images/commerce-bodega.jpg',
      readTimeMinutes: e.read_time_minutes || 4,
      excerpt: e.excerpt,
      isFeatured: e.is_featured ?? true,
      status: e.status || 'APPROVED',
      author: {
        name: e.author_name || 'Redacción ON MÁS',
        avatarUrl: e.author_avatar_url || '/images/avatar-author.jpg',
      },
      igStatus: e.ig_status ?? null,
      igMediaId: e.ig_media_id ?? null,
      igPermalink: e.ig_permalink ?? null,
      igCardUrl: e.ig_card_url ?? null,
      igPublishedAt: e.ig_published_at ?? null,
      igError: e.ig_error ?? null,
    }));

    return { success: true, data: mapped };
  } catch (err) {
    return { success: false, data: [], message: (err as Error).message };
  }
}

export async function createTourismServiceAction(serviceData: {
  name: string;
  category: string;
  cityName: string;
  provinceId?: string;
  price: string;
  planTier?: string;
  imageUrl?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('tourism_services').insert({
      name: serviceData.name,
      category: serviceData.category,
      city_name: serviceData.cityName,
      province_id: serviceData.provinceId || 'entre-rios',
      price: serviceData.price,
      plan_tier: serviceData.planTier || 'Plata',
      image_url: serviceData.imageUrl || '/images/city-federacion.jpg',
      is_verified: true,
    });

    if (error) {
      console.warn('Error insertando servicio turístico:', error.message);
      return { success: false, message: `Error en Supabase: ${error.message}` };
    }

    revalidatePath('/turismo');
    revalidatePath('/superadmin');
    return { success: true, message: 'Servicio turístico registrado con éxito en Supabase.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function deleteTourismServiceAction(serviceId: string): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client.from('tourism_services').delete().eq('id', serviceId);

    if (error) {
      return { success: false, message: `Error eliminando servicio: ${error.message}` };
    }

    revalidatePath('/turismo');
    revalidatePath('/superadmin');
    return { success: true, message: 'Servicio turístico eliminado.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}


function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://oetagnusdhbqrznugwuo.supabase.co';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const key = serviceKey || anonKey;

  if (url && key) {
    return createSupabaseJSClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      }
    });
  }
  return null;
}

export async function createCashPaymentAction(paymentData: {
  commerceName: string;
  ownerName: string;
  phoneWhatsApp: string;
  planName: string;
  amount: number;
  cityName: string;
  commerceId?: string;
  paymentType?: 'INITIAL' | 'MONTHLY_RENEWAL';
  paymentMethod?: 'EFECTIVO' | 'TRANSFERENCIA' | 'MERCADOPAGO';
  referenceNote?: string;
}): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar con Supabase.' };
    }

    // Si es un alta nueva (no renovación mensual), verificar si el tramo KevDev está bloqueado
    if (paymentData.paymentType !== 'MONTHLY_RENEWAL') {
      const tierStatus = await getKevDevTierStatusAction();
      if (tierStatus.isRegistrationLocked) {
        return {
          success: false,
          message: 'Por favor, comunicate con Soporte para activar tu comercio.',
        };
      }
    }

    let resolvedName = paymentData.commerceName || 'Comercio Adherido';
    let resolvedOwner = paymentData.ownerName || 'Titular';
    let resolvedPhone = paymentData.phoneWhatsApp || '5493426514889';
    let resolvedCity = paymentData.cityName || 'Entre Ríos / Santa Fe';

    if (paymentData.commerceId) {
      const cleanId = paymentData.commerceId.replace(/^comm-/, '');
      const { data: comm } = await adminSupabase
        .from('commerces')
        .select('*')
        .or(`id.eq.${paymentData.commerceId},slug.eq.${cleanId},slug.eq.${paymentData.commerceId}`)
        .maybeSingle();

      if (comm) {
        resolvedName = comm.name || resolvedName;
        resolvedPhone = comm.phone_whatsapp || resolvedPhone;
        resolvedCity = comm.city_name || resolvedCity;
      }
    }

    const rawPlan = (paymentData.planName || '').toLowerCase();
    const cleanPlanName = rawPlan.includes('oro') ? 'Oro' : rawPlan.includes('plata') ? 'Plata' : 'Bronce';

    let finalOwnerName = resolvedOwner;
    if (paymentData.referenceNote) {
      finalOwnerName = `${resolvedOwner} (${paymentData.referenceNote})`;
    }

    const insertPayload: Record<string, any> = {
      commerce_name: resolvedName,
      owner_name: finalOwnerName,
      phone_whatsapp: resolvedPhone,
      plan_name: cleanPlanName,
      amount: paymentData.amount || 29000,
      city_name: resolvedCity,
      status: 'PENDING',
    };

    const { error } = await adminSupabase.from('cash_payments').insert(insertPayload);

    if (error) {
      console.warn('Error insertando pago en efectivo:', error.message);
      return { success: false, message: `Error registrando pago en Supabase: ${error.message}` };
    }

    try {
      revalidatePath('/superadmin');
      revalidatePath('/admin');
    } catch {}

    return { success: true, message: 'Aviso de pago de cuota mensual registrado exitosamente.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function getPendingCashPaymentForCommerceAction(
  commerceId?: string,
  commerceName?: string
): Promise<{
  hasPending: boolean;
  pendingPayment?: {
    id: string;
    planName: string;
    amount: number;
    createdAt?: string;
    notes?: string;
  };
}> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) return { hasPending: false };

    let query = adminSupabase.from('cash_payments').select('*').eq('status', 'PENDING');

    if (commerceName) {
      query = query.ilike('commerce_name', `%${commerceName}%`);
    }

    const { data, error } = await query.order('created_at', { ascending: false }).limit(1);

    if (error || !data || data.length === 0) {
      return { hasPending: false };
    }

    const pending = data[0];
    return {
      hasPending: true,
      pendingPayment: {
        id: pending.id,
        planName: pending.plan_name || 'Bronce',
        amount: Number(pending.amount || 0),
        createdAt: pending.created_at,
        notes: pending.notes || '',
      },
    };
  } catch (err) {
    return { hasPending: false };
  }
}

export async function cancelCashPaymentAction(
  paymentId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar a Supabase.' };
    }

    const { error } = await adminSupabase
      .from('cash_payments')
      .delete()
      .eq('id', paymentId);

    if (error) {
      return { success: false, message: `Error al cancelar solicitud: ${error.message}` };
    }

    revalidatePath('/superadmin');
    revalidatePath('/admin');
    return { success: true, message: 'Solicitud de pago cancelada correctamente.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}


export async function approveCashPaymentAction(
  paymentId: string,
  commerceName?: string,
  commerceId?: string
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar a Supabase.' };
    }

    // 1. Obtener la solicitud de pago completa
    const { data: payment } = await adminSupabase
      .from('cash_payments')
      .select('*')
      .eq('id', paymentId)
      .maybeSingle();

    const planName = (payment?.plan_name || 'BRONCE').toUpperCase();
    const resolvedTier = planName.includes('ORO') ? 'ORO' : planName.includes('PLATA') ? 'PLATA' : 'BRONCE';

    // Verificar si es un alta nueva y el tramo KevDev está bloqueado
    const isRenewal = payment?.payment_type === 'MONTHLY_RENEWAL' || payment?.paymentType === 'MONTHLY_RENEWAL';
    if (!isRenewal) {
      const tierStatus = await getKevDevTierStatusAction();
      if (tierStatus.isRegistrationLocked) {
        return {
          success: false,
          message: `Límite de capacidad alcanzado (${tierStatus.activeCommercesCount} de ${tierStatus.maxCommerces} comercios activos). Para habilitar nuevos comercios, comunicate con Soporte Técnico para ampliar la capacidad.`,
        };
      }
    }

    // 2. Marcar pago como APPROVED y renovar fecha de inicio del ciclo de 30 días
    const { error: payErr } = await adminSupabase
      .from('cash_payments')
      .update({ 
        status: 'APPROVED',
        created_at: new Date().toISOString()
      })
      .eq('id', paymentId);

    if (payErr) {
      return { success: false, message: `Error al aprobar pago: ${payErr.message}` };
    }

    const effectiveName = (commerceName || payment?.commerce_name || '').trim();
    const effectivePhone = (payment?.phone_whatsapp || '').trim();

    // 3. Buscar el comercio existente
    let targetCommerce: any = null;

    if (commerceId) {
      const { data: cById } = await adminSupabase
        .from('commerces')
        .select('*')
        .eq('id', commerceId)
        .maybeSingle();
      targetCommerce = cById;
    }

    if (!targetCommerce && effectiveName) {
      const cleanSlugPart = effectiveName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const { data: cByName } = await adminSupabase
        .from('commerces')
        .select('*')
        .or(`name.ilike.%${effectiveName}%,slug.ilike.%${cleanSlugPart}%`)
        .limit(1);
      if (cByName && cByName[0]) {
        targetCommerce = cByName[0];
      }
    }

    if (!targetCommerce && effectivePhone) {
      const cleanPhone = effectivePhone.replace(/[^\d]/g, '');
      if (cleanPhone.length >= 6) {
        const { data: cByPhone } = await adminSupabase
          .from('commerces')
          .select('*')
          .ilike('phone_whatsapp', `%${cleanPhone.slice(-8)}%`)
          .limit(1);
        if (cByPhone && cByPhone[0]) {
          targetCommerce = cByPhone[0];
        }
      }
    }

    const paymentText = `${payment?.plan_name || ''} ${payment?.owner_name || ''} ${payment?.notes || ''}`.toLowerCase();
    const isTurismoPayment = paymentText.includes('turismo') || paymentText.includes('cabaña') || paymentText.includes('alojamiento') || paymentText.includes('posada') || paymentText.includes('complejo');
    const newTargetTrack = isTurismoPayment ? 'turismo' : 'comercio';

    if (targetCommerce) {
      // Comercio existe: activarlo y renovarlo
      await adminSupabase
        .from('commerces')
        .update({ 
          is_subscription_active: true, 
          is_verified: true,
          subscription_tier: resolvedTier,
          updated_at: new Date().toISOString()
        })
        .eq('id', targetCommerce.id);

      // Si el dueño era particular, convertirlo a comercio o turismo
      if (targetCommerce.owner_id) {
        const { data: ownerProf } = await adminSupabase
          .from('profiles')
          .select('user_type, role')
          .eq('id', targetCommerce.owner_id)
          .maybeSingle();

        if (ownerProf?.user_type === 'particular' || ownerProf?.role === 'PUBLIC_USER') {
          await adminSupabase
            .from('profiles')
            .update({
              user_type: newTargetTrack,
              role: 'MERCHANT_ADMIN',
              commerce_id: targetCommerce.id,
              updated_at: new Date().toISOString()
            })
            .eq('id', targetCommerce.owner_id);

          try {
            await adminSupabase.auth.admin.updateUserById(targetCommerce.owner_id, {
              user_metadata: {
                user_type: newTargetTrack,
                role: 'MERCHANT_ADMIN',
                is_subscription_active: true,
                subscription_tier: resolvedTier,
              }
            });
          } catch (e) {
            console.warn('Nota actualizando auth metadata en approveCashPaymentAction:', e);
          }
        } else {
          await adminSupabase
            .from('profiles')
            .update({ commerce_id: targetCommerce.id })
            .eq('id', targetCommerce.owner_id);
        }
      }
    } else {
      // El comercio no existía en commerces: buscar perfil del dueño o crearlo directamente
      let ownerId: string | null = null;
      if (effectivePhone || effectiveName) {
        const cleanPhone = effectivePhone.replace(/[^\d]/g, '');
        let profQuery = adminSupabase.from('profiles').select('id, full_name, phone_whatsapp, province_id, city_name');
        if (cleanPhone.length >= 6 && effectiveName) {
          profQuery = profQuery.or(`phone_whatsapp.ilike.%${cleanPhone.slice(-8)}%,full_name.ilike.%${effectiveName}%`);
        } else if (cleanPhone.length >= 6) {
          profQuery = profQuery.ilike('phone_whatsapp', `%${cleanPhone.slice(-8)}%`);
        } else if (effectiveName) {
          profQuery = profQuery.ilike('full_name', `%${effectiveName}%`);
        }
        const { data: foundProfile } = await profQuery.limit(1);
        if (foundProfile && foundProfile[0]) {
          ownerId = foundProfile[0].id;
        }
      }

      const rawCityName = payment?.city_name || 'Venta Online / Cobertura Nacional';
      const isOnline = rawCityName.toLowerCase().includes('online') || rawCityName.toLowerCase().includes('nacional');
      const cleanSlug = effectiveName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `comercio-${Date.now()}`;

      const { data: newComm, error: newCommErr } = await adminSupabase
        .from('commerces')
        .insert({
          name: effectiveName || 'Comercio Adherido',
          slug: cleanSlug,
          category: isTurismoPayment ? 'Turismo & Alojamientos' : 'Comercio General',
          province_id: isOnline ? 'online' : 'entre-rios',
          city_id: isOnline ? 'online' : 'parana',
          city_name: rawCityName,
          description: `${effectiveName} - ${isTurismoPayment ? 'Prestador turístico' : 'Comercio'} adherido al portal ON MÁS.`,
          phone_whatsapp: effectivePhone || '',
          address: isOnline ? 'Atención Online / Todo el País' : `${rawCityName}, Argentina`,
          logo_url: '',
          cover_url: '/images/default-commerce-cover.jpg',
          is_verified: true,
          is_subscription_active: true,
          subscription_tier: resolvedTier,
          owner_id: ownerId,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .select('id')
        .single();

      if (!newCommErr && newComm?.id && ownerId) {
        await adminSupabase
          .from('profiles')
          .update({
            user_type: newTargetTrack,
            role: 'MERCHANT_ADMIN',
            commerce_id: newComm.id,
            updated_at: new Date().toISOString(),
          })
          .eq('id', ownerId);

        try {
          await adminSupabase.auth.admin.updateUserById(ownerId, {
            user_metadata: {
              user_type: newTargetTrack,
              role: 'MERCHANT_ADMIN',
              is_subscription_active: true,
              subscription_tier: resolvedTier,
              commerce_name: effectiveName || 'Mi Negocio',
            }
          });
        } catch (e) {
          console.warn('Nota actualizando auth metadata en approveCashPaymentAction:', e);
        }
      }
    }

    revalidatePath('/superadmin');
    revalidatePath('/admin');
    revalidatePath('/comercios');
    revalidatePath('/turismo');
    return { success: true, message: 'Pago de cuota mensual aprobado exitosamente. El perfil ha sido activado y renovado en el portal.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function deleteCashPaymentAction(
  paymentId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar a Supabase.' };
    }

    const { error } = await adminSupabase
      .from('cash_payments')
      .delete()
      .eq('id', paymentId);

    if (error) {
      return { success: false, message: `Error eliminando aviso de pago: ${error.message}` };
    }

    revalidatePath('/superadmin');
    return { success: true, message: 'Aviso de pago eliminado exitosamente.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function getCashPaymentsAction(): Promise<{
  success: boolean;
  data: Array<{
    id: string;
    commerceName: string;
    ownerName: string;
    phoneWhatsApp: string;
    planName: string;
    amount: number;
    cityName: string;
    status: string;
    createdAt?: string;
    notes?: string;
  }>;
}> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, data: [] };
    }

    // Auto-eliminar prueba vieja kevin de Supabase si existe
    try {
      await adminSupabase
        .from('cash_payments')
        .delete()
        .or('owner_name.ilike.%kevin%,commerce_name.ilike.%kevin%');
    } catch (e) {
      console.warn('Note cleaning kevin test payment:', e);
    }

    const { data, error } = await adminSupabase
      .from('cash_payments')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Error fetching cash payments:', error.message);
      return { success: false, data: [] };
    }

    const filtered = (data || []).filter(
      (p: any) => !(p.owner_name || '').toLowerCase().includes('kevin') && !(p.commerce_name || '').toLowerCase().includes('kevin')
    );

    return {
      success: true,
      data: filtered.map((p: any) => ({
        id: p.id,
        commerceName: p.commerce_name || 'Comercio',
        ownerName: p.owner_name || 'Titular',
        phoneWhatsApp: p.phone_whatsapp || '',
        planName: p.plan_name || 'Plan ON MÁS',
        amount: Number(p.amount || 0),
        cityName: p.city_name || 'Entre Ríos',
        status: p.status || 'PENDING',
        createdAt: p.created_at,
        notes: p.notes || '',
      })),
    };
  } catch (err) {
    return { success: false, data: [] };
  }
}

export async function getCommercePaymentHistoryAction(
  commerceName?: string,
  commerceId?: string
): Promise<{
  success: boolean;
  data: Array<{
    id: string;
    planName: string;
    amount: number;
    status: string;
    createdAt: string;
    notes?: string;
    commerceName?: string;
  }>;
}> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) return { success: false, data: [] };

    let query = adminSupabase.from('cash_payments').select('*');

    if (commerceName) {
      query = query.ilike('commerce_name', `%${commerceName}%`);
    }

    const { data, error } = await query.order('created_at', { ascending: false });

    if (error || !data) return { success: false, data: [] };

    return {
      success: true,
      data: data.map((p: any) => ({
        id: p.id,
        planName: p.plan_name || 'Bronce',
        amount: Number(p.amount || 0),
        status: p.status || 'PENDING',
        createdAt: p.created_at,
        notes: p.notes || '',
        commerceName: p.commerce_name || '',
      })),
    };
  } catch (err) {
    return { success: false, data: [] };
  }
}

export async function getWebRequestsAction(): Promise<{
  success: boolean;
  data: Array<{
    id: string;
    businessName: string;
    contactName: string;
    phoneWhatsApp: string;
    email: string;
    desiredDomain: string;
    notes: string;
    status: string;
    createdAt?: string;
  }>;
}> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, data: [] };
    }

    const { data: webReqs, error: webErr } = await adminSupabase
      .from('web_requests')
      .select('*')
      .order('created_at', { ascending: false });

    if (webErr) {
      console.warn('Error fetching web requests:', webErr.message);
    }

    let launchSubs: any[] = [];
    try {
      const { data: subs, error: subErr } = await adminSupabase
        .from('launch_subscribers')
        .select('*')
        .order('created_at', { ascending: false });

      if (!subErr && subs) {
        launchSubs = subs;
      }
    } catch (e) {
      console.warn('launch_subscribers fetch note:', e);
    }

    const formattedWeb = (webReqs || []).map((r: any) => ({
      id: r.id,
      businessName: r.business_name || 'Comercio',
      contactName: r.contact_name || 'Contacto',
      phoneWhatsApp: r.phone_whatsapp || '',
      email: r.email || '',
      desiredDomain: r.desired_domain || '',
      notes: r.notes || '',
      status: r.status || 'PENDING',
      createdAt: r.created_at,
    }));

    const formattedLaunch = launchSubs.map((s: any) => ({
      id: s.id || `sub_${s.email}`,
      businessName: 'Suscriptor Lanzamiento ON MÁS',
      contactName: s.email ? s.email.split('@')[0] : 'Suscriptor',
      phoneWhatsApp: '',
      email: s.email || '',
      desiredDomain: 'onmasportal.com.ar',
      notes: 'Suscrito desde la pantalla de Próximamente',
      status: 'LAUNCH_SUBSCRIBER',
      createdAt: s.created_at || s.subscribed_at,
    }));

    const existingEmails = new Set(formattedWeb.map((w) => w.email.toLowerCase()).filter(Boolean));
    const uniqueLaunch = formattedLaunch.filter((l) => !existingEmails.has(l.email.toLowerCase()));

    return {
      success: true,
      data: [...formattedWeb, ...uniqueLaunch],
    };
  } catch (err) {
    return { success: false, data: [] };
  }
}

export async function updateWebRequestStatusAction(
  requestId: string,
  status: string
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar a Supabase.' };
    }

    const { error } = await adminSupabase
      .from('web_requests')
      .update({ status })
      .eq('id', requestId);

    if (error) {
      return { success: false, message: `Error en Supabase: ${error.message}` };
    }

    revalidatePath('/superadmin');
    return { success: true, message: 'Estado de solicitud web actualizado.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function deleteWebRequestAction(
  requestId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar a Supabase.' };
    }

    const { error } = await adminSupabase
      .from('web_requests')
      .delete()
      .eq('id', requestId);

    if (error) {
      return { success: false, message: `Error eliminando solicitud web: ${error.message}` };
    }

    revalidatePath('/superadmin');
    return { success: true, message: 'Solicitud de sitio web eliminada exitosamente.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}



export async function getSubscriptionPlansAction(): Promise<{
  success: boolean;
  plans: PlanConfigItem[];
}> {
  try {
    const adminSupabase = getAdminClient();
    if (adminSupabase) {
      // 1. Intentar leer de tabla subscription_plans si existe
      try {
        const { data, error } = await adminSupabase.from('subscription_plans').select('*');
        if (!error && Array.isArray(data) && data.length > 0) {
          const mapped = data.map((p: any) => {
            let feats: string[] = [];
            if (Array.isArray(p.features)) {
              feats = p.features;
            } else if (typeof p.features === 'string') {
              try {
                feats = JSON.parse(p.features);
              } catch (e) {
                feats = [];
              }
            }

            return {
              id: String(p.id || ''),
              name: String(p.name || (p.id === 'oro' ? 'Plan Oro' : p.id === 'plata' ? 'Plan Plata' : 'Plan Bronce')),
              price: Number(p.price) || (p.id === 'oro' ? 99000 : p.id === 'plata' ? 49000 : 29000),
              period: String(p.period || 'mes'),
              badge: String(p.badge || (p.id === 'oro' ? 'MÁXIMO ALCANCE • VIP' : p.id === 'plata' ? 'Mayor Visibilidad' : 'Presencia Básica')),
              catalogLimitText: String(p.catalog_limit_text || (p.id === 'oro' ? 'Catálogo ILIMITADO de productos y servicios' : p.id === 'plata' ? 'Catálogo de hasta 60 productos / servicios' : 'Catálogo de hasta 25 productos / servicios')),
              description: String(p.description || ''),
              targetAudience: String(p.target_audience || 'Comercios y Turismo'),
              features: Array.isArray(feats) ? feats.map((f: string) => f.replace(/hasta 5 /gi, 'hasta 25 ').replace(/hasta 20 /gi, 'hasta 60 ')) : [],
            };
          });

          const mapById = new Map(mapped.map((m) => [m.id, m]));
          const fullPlans = DEFAULT_SUBSCRIPTION_PLANS.map((d) => mapById.get(d.id) || d);
          return { success: true, plans: fullPlans };
        }
      } catch (errPlansTable) {
        // subscription_plans no existe, continuar al almacenamiento persistente en province_configs
      }

      // 2. Leer desde almacenamiento persistente en Supabase province_configs
      const { data: configRow, error: cfgErr } = await adminSupabase
        .from('province_configs')
        .select('*')
        .eq('id', 'config_subscription_plans')
        .maybeSingle();

      if (!cfgErr && configRow && configRow.banner_desktop) {
        try {
          const parsed = JSON.parse(configRow.banner_desktop);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const mapById = new Map(parsed.map((m: PlanConfigItem) => [m.id, m]));
            const fullPlans = DEFAULT_SUBSCRIPTION_PLANS.map((d) => {
              const saved = mapById.get(d.id);
              if (saved) {
                const normLimit = (saved.catalogLimitText || d.catalogLimitText)
                  .replace(/hasta 5 /gi, 'hasta 25 ')
                  .replace(/hasta 20 /gi, 'hasta 60 ');
                const rawFeatures = Array.isArray(saved.features) && saved.features.length > 0 ? saved.features : d.features;
                const normFeatures = rawFeatures.map((f: string) =>
                  f.replace(/hasta 5 /gi, 'hasta 25 ').replace(/hasta 20 /gi, 'hasta 60 ')
                );
                return {
                  ...d,
                  name: saved.name || d.name,
                  price: typeof saved.price === 'number' ? saved.price : d.price,
                  badge: saved.badge || d.badge,
                  catalogLimitText: normLimit,
                  description: saved.description || d.description,
                  features: normFeatures,
                };
              }
              return d;
            });
            return { success: true, plans: fullPlans };
          }
        } catch (parseErr) {
          console.warn('Error parseando planes desde province_configs:', parseErr);
        }
      }
    }
    return { success: true, plans: DEFAULT_SUBSCRIPTION_PLANS };
  } catch (err) {
    console.warn('Error en getSubscriptionPlansAction:', err);
    return { success: true, plans: DEFAULT_SUBSCRIPTION_PLANS };
  }
}

export async function updateSubscriptionPlansAction(
  plans: PlanConfigItem[]
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    if (!adminSupabase) {
      return { success: false, message: 'No se pudo conectar con el cliente administrativo de base de datos.' };
    }

    // 1. Guardar en province_configs (tabla persistente confirmada en Supabase)
    const { error: cfgError } = await adminSupabase
      .from('province_configs')
      .upsert({
        id: 'config_subscription_plans',
        name: 'Configuración Oficial de Planes de Suscripción',
        banner_desktop: JSON.stringify(plans),
        banner_mobile: 'system_plans',
        updated_at: new Date().toISOString(),
      });

    if (cfgError) {
      console.error('Error guardando planes en province_configs:', cfgError);
      return { success: false, message: `Error guardando planes en la base de datos: ${cfgError.message}` };
    }

    // 2. Si existe la tabla subscription_plans, también actualizarla en paralelo
    try {
      for (const p of plans) {
        await adminSupabase.from('subscription_plans').upsert({
          id: p.id,
          name: p.name,
          price: p.price,
          period: p.period,
          badge: p.badge,
          catalog_limit_text: p.catalogLimitText,
          description: p.description,
          target_audience: p.targetAudience,
          features: p.features,
          updated_at: new Date().toISOString(),
        });
      }
    } catch {
      // Opcional si la tabla no existe en la base de datos
    }

    revalidatePath('/admin');
    revalidatePath('/superadmin');
    revalidatePath('/comercios');
    revalidatePath('/turismo');
    revalidatePath('/planes');
    revalidatePath('/');
    return { success: true, message: '¡Valores y configuración de los planes actualizados con éxito con vigencia inmediata!' };
  } catch (err) {
    return { success: false, message: `Error guardando planes: ${(err as Error).message}` };
  }
}

export async function deleteRaffleAction(
  raffleId: string
): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { error } = await client
      .from('raffles')
      .delete()
      .eq('id', raffleId);

    if (error) {
      console.warn('Error eliminando sorteo de Supabase:', error.message);
      return { success: false, message: `Error eliminando sorteo: ${error.message}` };
    }

    revalidatePath('/sorteos');
    revalidatePath('/superadmin');
    return { success: true, message: 'Sorteo eliminado exitosamente.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function getSectionCardsAction(): Promise<{ success: boolean; data: any[] }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { data, error } = await client.storage.from('commerces').download('config/section_cards.json');
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { success: true, data: parsed };
      }
    }
  } catch (err) {
    console.warn('Error fetching section cards config from Supabase storage:', err);
  }
  return { success: false, data: [] };
}

export async function saveSectionCardsAction(cards: any[]): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const buffer = Buffer.from(JSON.stringify(cards, null, 2));
    const { error } = await client.storage.from('commerces').upload('config/section_cards.json', buffer, {
      contentType: 'application/json',
      upsert: true,
    });

    if (error) {
      return { success: false, message: `Error guardando section cards en Supabase: ${error.message}` };
    }

    revalidatePath('/');
    revalidatePath('/inicio');
    revalidatePath('/santa-fe');
    revalidatePath('/entre-rios');
    revalidatePath('/[provincia]', 'layout');
    revalidatePath('/superadmin');
    return { success: true, message: 'Imágenes de cards de secciones guardadas en Supabase.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}







export async function getHeroBadgeAction(): Promise<{ success: boolean; data: any }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { data, error } = await client.storage.from('commerces').download('config/hero_badge.json');
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        return { success: true, data: parsed };
      }
    }
  } catch (err) {
    console.warn('Error fetching hero badge config from Supabase storage:', err);
  }
  return { success: false, data: null };
}

export async function saveHeroBadgeAction(badgeStyle: any): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const buffer = Buffer.from(JSON.stringify(badgeStyle, null, 2));
    const { error } = await client.storage.from('commerces').upload('config/hero_badge.json', buffer, {
      contentType: 'application/json',
      upsert: true,
    });

    if (error) {
      return { success: false, message: `Error guardando badge del hero en Supabase: ${error.message}` };
    }

    revalidatePath('/');
    revalidatePath('/superadmin');
    return { success: true, message: 'Estilos del badge del hero guardados en Supabase.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

export async function getSideBannersAction(): Promise<{ success: boolean; data: any[] }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const { data, error } = await client.storage.from('commerces').download('config/side_banners.json');
    if (!error && data) {
      const text = await data.text();
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return { success: true, data: parsed };
      }
    }
  } catch (err) {
    console.warn('Error fetching side banners config from Supabase storage:', err);
  }
  return { success: false, data: [] };
}

export async function saveSideBannersAction(banners: any[]): Promise<{ success: boolean; message: string }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    const buffer = Buffer.from(JSON.stringify(banners, null, 2));
    const { error } = await client.storage.from('commerces').upload('config/side_banners.json', buffer, {
      contentType: 'application/json',
      upsert: true,
    });

    if (error) {
      return { success: false, message: `Error guardando publicidad lateral en Supabase: ${error.message}` };
    }

    revalidatePath('/');
    revalidatePath('/inicio');
    revalidatePath('/santa-fe');
    revalidatePath('/entre-rios');
    revalidatePath('/[provincia]', 'layout');
    revalidatePath('/superadmin');
    return { success: true, message: 'Banners de publicidad lateral guardados en Supabase.' };
  } catch (err) {
    return { success: false, message: `Error: ${(err as Error).message}` };
  }
}

// ========================================================
// CONTROL DE CAPACIDAD DE COMERCIOS & TRAMOS KEVDEV
// ========================================================

export async function getKevDevTierStatusAction(): Promise<{
  success: boolean;
  config: KevDevTierConfig;
  currentTramo: KevDevTramo;
  nextTramo: KevDevTramo | null;
  activeCommercesCount: number;
  totalCommercesCount: number;
  maxCommerces: number;
  remainingSlots: number;
  isLimitReached: boolean;
  isRegistrationLocked: boolean;
  tramos: KevDevTramo[];
}> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    let config: KevDevTierConfig = { ...DEFAULT_KEVDEV_TIER_CONFIG };

    if (client) {
      const { data: row, error: cfgErr } = await client
        .from('province_configs')
        .select('banner_desktop')
        .eq('id', 'config_kevdev_tier')
        .maybeSingle();

      if (!cfgErr && row && row.banner_desktop) {
        try {
          const parsed = JSON.parse(row.banner_desktop);
          if (parsed && typeof parsed.currentTierId === 'number') {
            config = { ...config, ...parsed };
          }
        } catch (e) {
          console.warn('Error parseando config_kevdev_tier:', e);
        }
      }
    }

    let activeCount = 0;
    let totalCount = 0;

    if (client) {
      const { count: actCount } = await client
        .from('commerces')
        .select('id', { count: 'exact', head: true })
        .eq('is_subscription_active', true);

      const { count: totCount } = await client
        .from('commerces')
        .select('id', { count: 'exact', head: true });

      activeCount = actCount || 0;
      totalCount = totCount || 0;
    }

    const currentTramo = getTramoById(config.currentTierId);
    const nextTramo = KEVDEV_TRAMOS.find((t) => t.id === config.currentTierId + 1) || null;
    const maxCommerces = config.customMaxCommerces || currentTramo.maxCommerces;
    const remainingSlots = Math.max(0, maxCommerces - activeCount);
    const isLimitReached = activeCount >= maxCommerces;
    const isRegistrationLocked = isLimitReached && Boolean(config.isLockActive) && !Boolean(config.unlockedByDev);

    return {
      success: true,
      config,
      currentTramo,
      nextTramo,
      activeCommercesCount: activeCount,
      totalCommercesCount: totalCount,
      maxCommerces,
      remainingSlots,
      isLimitReached,
      isRegistrationLocked,
      tramos: KEVDEV_TRAMOS,
    };
  } catch (err: any) {
    console.warn('Error en getKevDevTierStatusAction:', err);
    const defaultTramo = KEVDEV_TRAMOS[0];
    return {
      success: false,
      config: DEFAULT_KEVDEV_TIER_CONFIG,
      currentTramo: defaultTramo,
      nextTramo: KEVDEV_TRAMOS[1],
      activeCommercesCount: 0,
      totalCommercesCount: 0,
      maxCommerces: defaultTramo.maxCommerces,
      remainingSlots: defaultTramo.maxCommerces,
      isLimitReached: false,
      isRegistrationLocked: false,
      tramos: KEVDEV_TRAMOS,
    };
  }
}

export async function updateKevDevTierConfigAction(
  updates: Partial<KevDevTierConfig>
): Promise<{ success: boolean; message: string; config?: KevDevTierConfig }> {
  try {
    const adminSupabase = getAdminClient();
    const client = adminSupabase || (await createClient());

    let currentConfig: KevDevTierConfig = { ...DEFAULT_KEVDEV_TIER_CONFIG };

    if (client) {
      const { data: row } = await client
        .from('province_configs')
        .select('banner_desktop')
        .eq('id', 'config_kevdev_tier')
        .maybeSingle();

      if (row && row.banner_desktop) {
        try {
          currentConfig = { ...currentConfig, ...JSON.parse(row.banner_desktop) };
        } catch {}
      }
    }

    const mergedConfig: KevDevTierConfig = {
      ...currentConfig,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    if (client) {
      const { error } = await client.from('province_configs').upsert({
        id: 'config_kevdev_tier',
        name: 'Configuración de Tramos y Freno KevDev',
        banner_desktop: JSON.stringify(mergedConfig),
        banner_mobile: `tramo_${mergedConfig.currentTierId}`,
        updated_at: new Date().toISOString(),
      });

      if (error) {
        return { success: false, message: `Error guardando tramo: ${error.message}` };
      }
    }

    revalidatePath('/superadmin');
    revalidatePath('/admin');
    revalidatePath('/login');
    return { success: true, message: 'Configuración de tramo actualizada con éxito.', config: mergedConfig };
  } catch (err: any) {
    return { success: false, message: `Error inesperado: ${err.message}` };
  }
}

export async function checkCommerceRegistrationAllowedAction(): Promise<{
  allowed: boolean;
  reason?: string;
  supportWhatsApp: string;
  supportMessage: string;
  currentTierName: string;
  activeCount: number;
  maxAllowed: number;
}> {
  try {
    const status = await getKevDevTierStatusAction();
    if (status.isRegistrationLocked) {
      return {
        allowed: false,
        reason: 'Para registrar y activar tu comercio en la plataforma, por favor comunicate con nuestro equipo de Soporte y Atención al Cliente.',
        supportWhatsApp: status.config.supportWhatsApp || '5493426514889',
        supportMessage: status.config.supportMessage || 'Hola, quiero consultar para habilitar mi comercio en ON MÁS.',
        currentTierName: status.currentTramo.name,
        activeCount: status.activeCommercesCount,
        maxAllowed: status.maxCommerces,
      };
    }
    return {
      allowed: true,
      supportWhatsApp: status.config.supportWhatsApp || '5493426514889',
      supportMessage: status.config.supportMessage || 'Hola, quiero consultar para habilitar mi comercio en ON MÁS.',
      currentTierName: status.currentTramo.name,
      activeCount: status.activeCommercesCount,
      maxAllowed: status.maxCommerces,
    };
  } catch {
    return {
      allowed: true,
      supportWhatsApp: '5493426514889',
      supportMessage: 'Hola, quiero consultar sobre mi comercio.',
      currentTierName: 'Tramo 1: Semilla',
      activeCount: 0,
      maxAllowed: 15,
    };
  }
}

export async function triggerSyncRegionalNewsAction(): Promise<{
  success: boolean;
  message: string;
  importedCount?: number;
  results?: Array<{ portal: string; title: string; success: boolean; error?: string }>;
}> {
  try {
    const { syncDailyRegionalNews } = await import('@/lib/services/news-aggregator');
    const result = await syncDailyRegionalNews();

    revalidatePath('/');
    revalidatePath('/novedades');
    revalidatePath('/superadmin');

    return {
      success: result.success,
      message: result.success
        ? `¡Sincronización completada! Se procesaron y redactaron con IA ${result.importedCount} noticias de la región.`
        : 'No se encontraron nuevas noticias para procesar (ya estaban actualizadas).',
      importedCount: result.importedCount,
      results: result.results,
    };
  } catch (err: any) {
    console.error('Error in triggerSyncRegionalNewsAction:', err);
    return {
      success: false,
      message: `Error al sincronizar noticias: ${err?.message || 'Error desconocido'}`,
    };
  }
}

// ========================================================
// INSTAGRAM AUTO-PUBLISHING (INSTAGRAM LOGIN API)
// ========================================================

export async function getInstagramConnectionStatusAction() {
  try {
    const { getInstagramConnectionStatus } = await import('@/lib/services/instagram-publisher');
    const status = await getInstagramConnectionStatus();
    return { success: true, data: status };
  } catch (err: any) {
    return {
      success: false,
      data: null,
      message: err?.message || 'Error consultando estado de Instagram',
    };
  }
}

export async function connectInstagramAction(accessToken: string, dailyLimit = 10) {
  try {
    const { saveInstagramConnection } = await import('@/lib/services/instagram-publisher');
    const res = await saveInstagramConnection({
      accessToken,
      autoPublishEnabled: true,
      dailyLimit,
    });
    revalidatePath('/superadmin');
    return res;
  } catch (err: any) {
    return {
      success: false,
      message: `Error conectando Instagram: ${err?.message || 'Error desconocido'}`,
    };
  }
}

export async function toggleInstagramAutoPublishAction(enabled: boolean, dailyLimit?: number) {
  try {
    const { updateInstagramSettings } = await import('@/lib/services/instagram-publisher');
    const res = await updateInstagramSettings({
      autoPublishEnabled: enabled,
      dailyLimit,
    });
    revalidatePath('/superadmin');
    return res;
  } catch (err: any) {
    return {
      success: false,
      message: `Error actualizando configuración de Instagram: ${err?.message || 'Error desconocido'}`,
    };
  }
}

export async function disconnectInstagramAction() {
  try {
    const { disconnectInstagramConnection } = await import('@/lib/services/instagram-publisher');
    const res = await disconnectInstagramConnection();
    revalidatePath('/superadmin');
    return res;
  } catch (err: any) {
    return {
      success: false,
      message: `Error desconectando Instagram: ${err?.message || 'Error desconocido'}`,
    };
  }
}

export async function refreshInstagramTokenAction() {
  try {
    const { refreshInstagramTokenIfNeeded } = await import('@/lib/services/instagram-publisher');
    const res = await refreshInstagramTokenIfNeeded(true);
    revalidatePath('/superadmin');
    return { success: res.refreshed, message: res.message };
  } catch (err: any) {
    return {
      success: false,
      message: `Error renovando token de Instagram: ${err?.message || 'Error desconocido'}`,
    };
  }
}

export async function publishArticleToInstagramAction(articleId: string, force = false) {
  try {
    const { publishArticleToInstagram } = await import('@/lib/services/instagram-publisher');
    const res = await publishArticleToInstagram(articleId, { force });
    revalidatePath('/superadmin');
    return {
      success: res.success,
      message: res.message || res.error || 'Operación finalizada',
      data: res,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Error publicando en Instagram: ${err?.message || 'Error desconocido'}`,
    };
  }
}

export async function publishNextInstagramNewsAction() {
  try {
    const { publishNextPendingNewsToInstagram } = await import('@/lib/services/instagram-publisher');
    const res = await publishNextPendingNewsToInstagram();
    revalidatePath('/superadmin');
    return {
      success: res.success,
      message: res.message || res.error || 'Operación finalizada',
      data: res,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `Error ejecutando publicación automática en Instagram: ${err?.message || 'Error desconocido'}`,
    };
  }
}

export async function generateInstagramInviteLinkAction(origin?: string) {
  try {
    const { generateInstagramInviteLink } = await import('@/lib/services/instagram-publisher');
    return generateInstagramInviteLink(origin);
  } catch (err: any) {
    return {
      success: false,
      redirectUri: '',
      message: `Error generando link de invitación: ${err?.message || 'Error desconocido'}`,
    };
  }
}

