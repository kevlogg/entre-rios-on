import crypto from 'node:crypto';
import sharp from 'sharp';
import { createAdminClient } from '@/lib/supabase/admin';
import { renderInstagramNewsCard } from '@/lib/services/instagram-card';
import {
  findCharacteristicNewsImage,
  isGenericOrFallbackImageUrl,
  KNOWN_PLACEHOLDER_IMAGE_HASHES,
} from '@/lib/services/news-aggregator';
import { resolveEffectiveCategory } from '@/lib/utils/news-categories';
import { curateDailyNewsMix, extractPortalId, isReutersArticle } from '@/lib/utils/news-mix';
import { CommunityEvent } from '@/types';

const IG_GRAPH_BASE = 'https://graph.instagram.com/v22.0';
const IG_REFRESH_URL = 'https://graph.instagram.com/refresh_access_token';
const IG_AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';
const IG_TOKEN_URL = 'https://api.instagram.com/oauth/access_token';
const IG_EXCHANGE_URL = 'https://graph.instagram.com/access_token';
const FB_GRAPH_BASE = 'https://graph.facebook.com/v22.0';
const FB_OAUTH_DIALOG_URL = 'https://www.facebook.com/dialog/oauth';

function getGraphBaseForToken(accessToken: string): string {
  return accessToken.trim().startsWith('IG') ? IG_GRAPH_BASE : FB_GRAPH_BASE;
}

export interface InstagramConnectionStatus {
  connected: boolean;
  source: 'db' | 'env' | 'none';
  migrationReady: boolean;
  oauthConfigured: boolean;
  oauthMode: 'unified' | 'instagram';
  isPermanentToken: boolean;
  callbackUrl: string;
  igUserId?: string;
  igUsername?: string | null;
  accountType?: string | null;
  tokenExpiresAt?: string | null;
  lastRefreshedAt?: string | null;
  daysUntilExpiry?: number | null;
  autoPublishEnabled: boolean;
  dailyLimit: number;
  publishedToday: number;
}

interface InternalInstagramConnection {
  source: 'db' | 'env';
  igUserId: string;
  igUsername: string | null;
  accountType: string | null;
  accessToken: string;
  tokenExpiresAt: string | null;
  lastRefreshedAt: string | null;
  autoPublishEnabled: boolean;
  dailyLimit: number;
  updatedAt: string | null;
}

export interface PublishResult {
  success: boolean;
  skipped?: boolean;
  reason?: string;
  message?: string;
  error?: string;
  articleId?: string;
  articleTitle?: string;
  igMediaId?: string;
  igPermalink?: string | null;
  igCardUrl?: string;
  publishedToday?: number;
  dailyLimit?: number;
}

export function getArgentinaDateString(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function isMissingSchemaError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === '42P01' ||
    err.code === '42703' ||
    /does not exist|schema cache|Could not find/i.test(err.message || '')
  );
}

function mapDbRowToCommunityEvent(row: any): CommunityEvent {
  return {
    id: row.id,
    title: row.title,
    category: resolveEffectiveCategory(row.category, row.full_story),
    date: row.date,
    formattedDate: row.formatted_date || row.date,
    location: row.location || row.city_name,
    cityId: row.city_id,
    cityName: row.city_name,
    provinceId: row.province_id,
    imageUrl: row.image_url || '',
    readTimeMinutes: row.read_time_minutes || 4,
    excerpt: row.excerpt || '',
    fullStory: row.full_story || '',
    isFeatured: row.is_featured ?? true,
    author: {
      name: row.author_name || 'Redacción ON MÁS',
      avatarUrl: row.author_avatar_url || '/images/avatar-author.jpg',
    },
    igStatus: row.ig_status ?? null,
    igMediaId: row.ig_media_id ?? null,
    igPermalink: row.ig_permalink ?? null,
    igCardUrl: row.ig_card_url ?? null,
    igPublishedAt: row.ig_published_at ?? null,
    igError: row.ig_error ?? null,
  };
}

async function resolveFacebookGraphInstagramAccount(
  accessToken: string,
  appId?: string,
  appSecret?: string
): Promise<{
  valid: boolean;
  igUserId?: string;
  username?: string;
  accountType?: string;
  error?: string;
}> {
  const token = accessToken.trim();

  // 1. Inspect granular_scopes via /debug_token (fastest & works even without Pages)
  if (appId && appSecret) {
    try {
      const dbgRes = await fetch(
        `${FB_GRAPH_BASE}/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(
          `${appId}|${appSecret}`
        )}`,
        { cache: 'no-store' }
      );
      const dbgJson = await dbgRes.json().catch(() => ({}));
      if (dbgJson?.data?.is_valid === false) {
        return {
          valid: false,
          error: dbgJson?.data?.error?.message || 'El token de Meta no es válido o fue revocado.',
        };
      }
      const scopes: any[] = Array.isArray(dbgJson?.data?.granular_scopes) ? dbgJson.data.granular_scopes : [];
      const igScope = scopes.find(
        (s) =>
          (s?.scope === 'instagram_content_publish' || s?.scope === 'instagram_basic') &&
          Array.isArray(s?.target_ids) &&
          s.target_ids.length > 0
      );
      const targetId = igScope?.target_ids?.[0] ? String(igScope.target_ids[0]) : '';
      if (targetId) {
        const infoRes = await fetch(
          `${FB_GRAPH_BASE}/${encodeURIComponent(targetId)}?fields=id,username,name&access_token=${encodeURIComponent(
            token
          )}`,
          { cache: 'no-store' }
        );
        const info = await infoRes.json().catch(() => ({}));
        return {
          valid: true,
          igUserId: targetId,
          username: info?.username || info?.name || undefined,
          accountType: 'UNIFIED_SUAT',
        };
      }
    } catch {
      // fall through to direct graph endpoints
    }
  }

  // 2. Unified Login assigned Instagram accounts
  try {
    const res = await fetch(
      `${FB_GRAPH_BASE}/me/assigned_instagram_accounts?fields=id,username,name&access_token=${encodeURIComponent(
        token
      )}`,
      { cache: 'no-store' }
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(json?.data) && json.data[0]?.id) {
      return {
        valid: true,
        igUserId: String(json.data[0].id),
        username: json.data[0].username || json.data[0].name || undefined,
        accountType: 'UNIFIED_SUAT',
      };
    }
  } catch {
    // ignore
  }

  // 3. Facebook Pages linked Instagram Business account
  try {
    const res = await fetch(
      `${FB_GRAPH_BASE}/me/accounts?fields=id,name,instagram_business_account{id,username}&access_token=${encodeURIComponent(
        token
      )}`,
      { cache: 'no-store' }
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(json?.data)) {
      const pageWithIg = json.data.find((p: any) => p?.instagram_business_account?.id);
      if (pageWithIg?.instagram_business_account?.id) {
        return {
          valid: true,
          igUserId: String(pageWithIg.instagram_business_account.id),
          username: pageWithIg.instagram_business_account.username || undefined,
          accountType: 'UNIFIED_SUAT',
        };
      }
    }
  } catch {
    // ignore
  }

  // 4. Business portfolio owned/client Instagram accounts
  try {
    const res = await fetch(
      `${FB_GRAPH_BASE}/me/businesses?fields=id,name,owned_instagram_accounts{id,username},client_instagram_accounts{id,username}&access_token=${encodeURIComponent(
        token
      )}`,
      { cache: 'no-store' }
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok && Array.isArray(json?.data)) {
      for (const biz of json.data) {
        const owned = biz?.owned_instagram_accounts?.data?.[0];
        const client = biz?.client_instagram_accounts?.data?.[0];
        const acct = owned || client;
        if (acct?.id) {
          return {
            valid: true,
            igUserId: String(acct.id),
            username: acct.username || undefined,
            accountType: 'UNIFIED_SUAT',
          };
        }
      }
    }
  } catch {
    // ignore
  }

  // 5. Explicit IG_USER_ID fallback
  const fallbackIgId = (process.env.IG_USER_ID || '').trim();
  if (fallbackIgId) {
    try {
      const res = await fetch(
        `${FB_GRAPH_BASE}/${encodeURIComponent(fallbackIgId)}?fields=id,username&access_token=${encodeURIComponent(
          token
        )}`,
        { cache: 'no-store' }
      );
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.id) {
        return {
          valid: true,
          igUserId: String(json.id),
          username: json.username || undefined,
          accountType: 'UNIFIED_SUAT',
        };
      }
    } catch {
      // ignore
    }
  }

  return {
    valid: false,
    error:
      'No se encontró ninguna cuenta profesional de Instagram vinculada a este token. Asegurate de seleccionar la cuenta de Instagram en la ventana de inicio de sesión.',
  };
}

/**
 * Verifies either an Instagram Login token (`IG...` via `graph.instagram.com`)
 * or a Unified Login SUAT (`EAA...` via `graph.facebook.com`).
 */
export async function verifyInstagramToken(accessToken: string): Promise<{
  valid: boolean;
  igUserId?: string;
  username?: string;
  accountType?: string;
  error?: string;
}> {
  const token = (accessToken || '').trim();
  if (!token) {
    return { valid: false, error: 'El token de Instagram está vacío.' };
  }

  if (!token.startsWith('IG')) {
    const oauth = getInstagramOAuthConfig();
    return await resolveFacebookGraphInstagramAccount(token, oauth.appId, oauth.appSecret);
  }

  try {
    const url = `${IG_GRAPH_BASE}/me?fields=id,user_id,username,account_type&access_token=${encodeURIComponent(token)}`;
    const res = await fetch(url, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || data?.error) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      return { valid: false, error: `Token inválido o vencido: ${msg}` };
    }

    const igUserId = String(data.user_id || data.id || '').trim();
    if (!igUserId) {
      return { valid: false, error: 'Meta no devolvió un Instagram User ID válido.' };
    }

    const accountType = String(data.account_type || '').toUpperCase();
    if (accountType === 'PERSONAL') {
      return {
        valid: false,
        error:
          'Tu cuenta de Instagram es Personal. Cambiala a Profesional (Empresa o Creador) desde Configuración de Instagram para poder publicar automáticamente.',
      };
    }

    return {
      valid: true,
      igUserId,
      username: data.username || undefined,
      accountType: data.account_type || undefined,
    };
  } catch (err) {
    return { valid: false, error: `Error conectando con Meta: ${(err as Error).message}` };
  }
}

async function checkMigrationReady(supabase: ReturnType<typeof createAdminClient>): Promise<boolean> {
  const [connProbe, evtProbe] = await Promise.all([
    supabase.from('instagram_connection').select('id').limit(1),
    supabase.from('community_events').select('ig_status').limit(1),
  ]);

  if (isMissingSchemaError(connProbe.error) || isMissingSchemaError(evtProbe.error)) {
    return false;
  }
  return true;
}

async function getActiveInstagramConnection(): Promise<{
  connection: InternalInstagramConnection | null;
  migrationReady: boolean;
}> {
  const supabase = createAdminClient();
  const migrationReady = await checkMigrationReady(supabase);

  if (migrationReady) {
    const { data, error } = await supabase
      .from('instagram_connection')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();

    if (!error && data?.access_token && data?.ig_user_id) {
      return {
        migrationReady,
        connection: {
          source: 'db',
          igUserId: data.ig_user_id,
          igUsername: data.ig_username || null,
          accountType: data.account_type || null,
          accessToken: data.access_token,
          tokenExpiresAt: data.token_expires_at || null,
          lastRefreshedAt: data.last_refreshed_at || null,
          autoPublishEnabled: data.auto_publish_enabled ?? true,
          dailyLimit: data.daily_limit ?? 10,
          updatedAt: data.updated_at || null,
        },
      };
    }
  }

  const envToken = (process.env.IG_ACCESS_TOKEN || '').trim();
  if (envToken) {
    let igUserId = (process.env.IG_USER_ID || '').trim();
    let igUsername: string | null = null;
    let accountType: string | null = null;

    if (!igUserId) {
      const verified = await verifyInstagramToken(envToken);
      if (verified.valid && verified.igUserId) {
        igUserId = verified.igUserId;
        igUsername = verified.username || null;
        accountType = verified.accountType || null;
      }
    }

    if (igUserId) {
      return {
        migrationReady,
        connection: {
          source: 'env',
          igUserId,
          igUsername,
          accountType,
          accessToken: envToken,
          tokenExpiresAt: null,
          lastRefreshedAt: null,
          autoPublishEnabled: true,
          dailyLimit: 10,
          updatedAt: null,
        },
      };
    }
  }

  return { migrationReady, connection: null };
}

async function countPublishedToday(
  supabase: ReturnType<typeof createAdminClient>,
  migrationReady: boolean
): Promise<number> {
  if (!migrationReady) return 0;
  const todayArg = getArgentinaDateString();
  const sinceIso = new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from('community_events')
    .select('ig_published_at')
    .eq('ig_status', 'PUBLISHED')
    .gte('ig_published_at', sinceIso);

  if (error || !data) return 0;

  return data.filter((r: any) => {
    if (!r.ig_published_at) return false;
    return getArgentinaDateString(new Date(r.ig_published_at)) === todayArg;
  }).length;
}

/**
 * Returns connection status safe for SuperAdmin UI (never exposes the access token).
 */
export async function getInstagramConnectionStatus(): Promise<InstagramConnectionStatus> {
  const supabase = createAdminClient();
  const { connection, migrationReady } = await getActiveInstagramConnection();
  const publishedToday = await countPublishedToday(supabase, migrationReady);
  const oauth = getInstagramOAuthConfig();

  if (!connection) {
    return {
      connected: false,
      source: 'none',
      migrationReady,
      oauthConfigured: oauth.configured,
      oauthMode: oauth.mode,
      isPermanentToken: false,
      callbackUrl: oauth.redirectUri,
      autoPublishEnabled: false,
      dailyLimit: 10,
      publishedToday,
    };
  }

  let daysUntilExpiry: number | null = null;
  if (connection.tokenExpiresAt) {
    const diffMs = new Date(connection.tokenExpiresAt).getTime() - Date.now();
    daysUntilExpiry = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
  }

  const isPermanentToken =
    connection.source === 'db' &&
    (!connection.tokenExpiresAt || !connection.accessToken.startsWith('IG'));

  return {
    connected: true,
    source: connection.source,
    migrationReady,
    oauthConfigured: oauth.configured,
    oauthMode: oauth.mode,
    isPermanentToken,
    callbackUrl: oauth.redirectUri,
    igUserId: connection.igUserId,
    igUsername: connection.igUsername,
    accountType: connection.accountType,
    tokenExpiresAt: connection.tokenExpiresAt,
    lastRefreshedAt: connection.lastRefreshedAt,
    daysUntilExpiry,
    autoPublishEnabled: connection.autoPublishEnabled,
    dailyLimit: connection.dailyLimit,
    publishedToday,
  };
}

export async function saveInstagramConnection(params: {
  accessToken: string;
  autoPublishEnabled?: boolean;
  dailyLimit?: number;
  expiresInSec?: number | null;
}): Promise<{
  success: boolean;
  message: string;
  igUserId?: string;
  username?: string;
  status?: InstagramConnectionStatus;
}> {
  const token = (params.accessToken || '').trim();
  const verified = await verifyInstagramToken(token);
  if (!verified.valid || !verified.igUserId) {
    return { success: false, message: verified.error || 'No se pudo validar el token de Instagram.' };
  }

  const supabase = createAdminClient();
  const migrationReady = await checkMigrationReady(supabase);
  if (!migrationReady) {
    return {
      success: false,
      message:
        'Falta ejecutar la migración SQL supabase/migrations/20261204_instagram_autopublish.sql en Supabase antes de guardar la conexión.',
    };
  }

  const now = new Date();
  let expiresAt: string | null;
  if (params.expiresInSec === null || !token.startsWith('IG')) {
    // Unified Login System User Access Token (SUAT) never expires
    expiresAt = null;
  } else {
    const ttlSec = params.expiresInSec && params.expiresInSec > 0 ? params.expiresInSec : 60 * 24 * 60 * 60;
    expiresAt = new Date(now.getTime() + ttlSec * 1000).toISOString();
  }
  const dailyLimit = Math.min(25, Math.max(1, Number(params.dailyLimit ?? 10)));

  const { error } = await supabase.from('instagram_connection').upsert({
    id: 'default',
    ig_user_id: verified.igUserId,
    ig_username: verified.username || null,
    account_type: verified.accountType || null,
    access_token: token,
    token_expires_at: expiresAt,
    last_refreshed_at: now.toISOString(),
    auto_publish_enabled: params.autoPublishEnabled ?? true,
    daily_limit: dailyLimit,
    updated_at: now.toISOString(),
  });

  if (error) {
    return { success: false, message: `Error guardando conexión en Supabase: ${error.message}` };
  }

  const status = await getInstagramConnectionStatus();
  return {
    success: true,
    igUserId: verified.igUserId,
    username: verified.username,
    message: verified.username
      ? `¡Instagram @${verified.username} conectado y verificado correctamente!`
      : '¡Cuenta de Instagram conectada y verificada correctamente!',
    status,
  };
}

export async function updateInstagramSettings(params: {
  autoPublishEnabled?: boolean;
  dailyLimit?: number;
}): Promise<{ success: boolean; message: string; status?: InstagramConnectionStatus }> {
  const supabase = createAdminClient();
  const migrationReady = await checkMigrationReady(supabase);
  if (!migrationReady) {
    return {
      success: false,
      message: 'Falta ejecutar la migración SQL 20261204_instagram_autopublish.sql en Supabase.',
    };
  }

  const patch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (typeof params.autoPublishEnabled === 'boolean') {
    patch.auto_publish_enabled = params.autoPublishEnabled;
  }
  if (typeof params.dailyLimit === 'number' && Number.isFinite(params.dailyLimit)) {
    patch.daily_limit = Math.min(25, Math.max(1, Math.round(params.dailyLimit)));
  }

  const { error } = await supabase
    .from('instagram_connection')
    .update(patch)
    .eq('id', 'default');

  if (error) {
    return { success: false, message: `Error actualizando configuración: ${error.message}` };
  }

  const status = await getInstagramConnectionStatus();
  return { success: true, message: 'Configuración de Instagram actualizada.', status };
}

export async function disconnectInstagramConnection(): Promise<{ success: boolean; message: string }> {
  const supabase = createAdminClient();
  const { error } = await supabase.from('instagram_connection').delete().eq('id', 'default');
  if (error && !isMissingSchemaError(error)) {
    return { success: false, message: `Error desconectando cuenta: ${error.message}` };
  }
  return { success: true, message: 'Cuenta de Instagram desconectada.' };
}

/**
 * Refreshes the 60-day long-lived Instagram Login token via `graph.instagram.com/refresh_access_token`.
 */
export async function refreshInstagramTokenIfNeeded(force = false): Promise<{
  refreshed: boolean;
  message: string;
  tokenExpiresAt?: string | null;
}> {
  const { connection, migrationReady } = await getActiveInstagramConnection();
  if (!connection) {
    return { refreshed: false, message: 'No hay cuenta de Instagram conectada.' };
  }
  if (connection.source !== 'db' || !migrationReady) {
    return {
      refreshed: false,
      message: 'El token proviene de variables de entorno; conectalo desde /superadmin para auto-renovarlo.',
    };
  }

  if (!connection.accessToken.startsWith('IG') || connection.tokenExpiresAt === null) {
    return {
      refreshed: false,
      message: 'Token de Usuario del Sistema (SUAT): no caduca, no requiere renovación.',
      tokenExpiresAt: null,
    };
  }

  const nowMs = Date.now();
  const lastRefreshMs = connection.lastRefreshedAt ? new Date(connection.lastRefreshedAt).getTime() : 0;
  const ageHours = lastRefreshMs ? (nowMs - lastRefreshMs) / (1000 * 60 * 60) : 999;

  // Meta requires token to be at least 24 hours old before refreshing
  if (ageHours < 24 && !force) {
    return {
      refreshed: false,
      message: 'El token fue renovado hace menos de 24 horas.',
      tokenExpiresAt: connection.tokenExpiresAt,
    };
  }

  const expiresMs = connection.tokenExpiresAt ? new Date(connection.tokenExpiresAt).getTime() : 0;
  const daysLeft = expiresMs ? (expiresMs - nowMs) / (1000 * 60 * 60 * 24) : 0;
  const daysSinceRefresh = lastRefreshMs ? (nowMs - lastRefreshMs) / (1000 * 60 * 60 * 24) : 999;

  const needsRefresh = force || !expiresMs || daysLeft <= 20 || daysSinceRefresh >= 30;
  if (!needsRefresh) {
    return {
      refreshed: false,
      message: `El token sigue vigente (${Math.round(daysLeft)} días restantes).`,
      tokenExpiresAt: connection.tokenExpiresAt,
    };
  }

  try {
    const url = `${IG_REFRESH_URL}?grant_type=ig_refresh_token&access_token=${encodeURIComponent(
      connection.accessToken
    )}`;
    const res = await fetch(url, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data?.access_token) {
      const errMsg = data?.error?.message || `HTTP ${res.status}`;
      return { refreshed: false, message: `No se pudo renovar el token: ${errMsg}` };
    }

    const expiresInSec = Number(data.expires_in) || 60 * 24 * 60 * 60;
    const newExpiresAt = new Date(nowMs + expiresInSec * 1000).toISOString();
    const nowIso = new Date(nowMs).toISOString();

    const supabase = createAdminClient();
    const { error } = await supabase
      .from('instagram_connection')
      .update({
        access_token: data.access_token,
        token_expires_at: newExpiresAt,
        last_refreshed_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', 'default');

    if (error) {
      return { refreshed: false, message: `Token renovado en Meta pero falló al guardar: ${error.message}` };
    }

    return {
      refreshed: true,
      message: 'Token de Instagram renovado por 60 días más.',
      tokenExpiresAt: newExpiresAt,
    };
  } catch (err) {
    return { refreshed: false, message: `Error renovando token: ${(err as Error).message}` };
  }
}

function buildFallbackCaption(article: CommunityEvent, isReuters: boolean): string {
  const headline = (article.title || '').trim();
  const excerpt = (article.excerpt || '').replace(/\s+/g, ' ').trim();
  const shortSummary = excerpt.length > 210 ? `${excerpt.slice(0, 207).trim()}...` : excerpt;
  const cityTag = (article.cityName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '');
  const catTag = (article.category || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '');

  const hashtags = isReuters
    ? `#OnMasPortal #Noticias #Internacional #Reuters ${catTag ? `#${catTag}` : ''} #Actualidad #Mundo`
        .replace(/\s+/g, ' ')
        .trim()
    : `#OnMasPortal #Noticias #Litoral #SantaFe #EntreRios ${cityTag ? `#${cityTag}` : ''} ${catTag ? `#${catTag}` : ''}`
        .replace(/\s+/g, ' ')
        .trim();

  const headerEmoji =
    article.category === 'Policiales'
      ? '🚨'
      : article.category === 'Clima'
        ? '🌦️'
        : article.category === 'Deportes'
          ? '⚽'
          : isReuters
            ? '🌎'
            : '📰';
  const locLine = isReuters ? 'Internacional • Reuters' : `${article.cityName} • ${article.category}`;

  return [
    `${headerEmoji} ${headline}`,
    '',
    shortSummary,
    '',
    `📍 ${locLine}`,
    '📲 Leé la nota completa en onmasportal.com.ar (link en bio)',
    '',
    hashtags,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

async function generateInstagramCaption(article: CommunityEvent, isReuters: boolean): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return buildFallbackCaption(article, isReuters);
  }

  const prompt = `Sos el community manager de "ON MÁS Portal" (portal de noticias del Litoral argentino: Santa Fe y Entre Ríos, y actualidad internacional).
Redactá un caption atractivo para publicar esta noticia en Instagram (español rioplatense natural, claro, informativo y con buen ritmo).

DATOS DE LA NOTICIA:
- Título: ${article.title}
- Categoría: ${article.category}
- Ciudad / Alcance: ${isReuters ? 'Internacional (Reuters)' : article.cityName}
- Bajada: ${article.excerpt}

REGLAS ESTRICTAS:
1. Línea 1: gancho corto con 1 o 2 emojis relevantes y el título o idea principal.
2. Cuerpo: 2 líneas cortas separadas resumiendo lo más importante para que el lector se entere rápido.
3. CTA obligatorio en una línea aparte: "📲 Leé la nota completa en onmasportal.com.ar (link en bio)"
4. Al final, 6 a 8 hashtags relevantes en una sola línea (incluí #OnMasPortal, #SantaFe #EntreRios si es regional, o #Internacional #Reuters si es global).
5. PROHIBIDO usar formato Markdown (nada de asteriscos ** o *, ni corchetes). Texto plano listo para Instagram.
6. Longitud total máxima: 1100 caracteres.`;

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.55 },
          }),
        }
      );

      if (res.ok) {
        const data = await res.json();
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (rawText && typeof rawText === 'string') {
          const cleaned = rawText
            .replace(/\*\*/g, '')
            .replace(/^#+\s*/gm, '')
            .trim()
            .slice(0, 2100);
          if (cleaned.length > 40) {
            return cleaned;
          }
        }
      }
    } catch (err) {
      console.warn(`[IG Caption] Gemini ${model} error:`, (err as Error).message);
    }
  }

  return buildFallbackCaption(article, isReuters);
}

async function isRemoteImageValid(imageUrl: string): Promise<boolean> {
  if (!imageUrl || isGenericOrFallbackImageUrl(imageUrl)) return false;
  if (!/^https?:\/\//i.test(imageUrl)) return false;
  try {
    const res = await fetch(imageUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4000) return false;
    const hash = crypto.createHash('md5').update(buf).digest('hex');
    if (KNOWN_PLACEHOLDER_IMAGE_HASHES.has(hash)) return false;
    const meta = await sharp(buf).metadata();
    if (!meta.width || !meta.height || meta.format === 'svg') return false;
    return meta.width >= 400 && meta.height >= 250;
  } catch {
    return false;
  }
}

async function ensureValidArticleImageForInstagram(
  supabase: ReturnType<typeof createAdminClient>,
  article: CommunityEvent,
  isReuters: boolean
): Promise<{ ok: boolean; error?: string }> {
  if (await isRemoteImageValid(article.imageUrl)) {
    return { ok: true };
  }

  const portalId = extractPortalId(article) || (isReuters ? 'reuters' : 'news');
  const repairedUrl = await findCharacteristicNewsImage({
    title: article.title,
    portalId,
    usedImageHashes: new Set(KNOWN_PLACEHOLDER_IMAGE_HASHES),
    isInternational: isReuters,
  });

  if (repairedUrl && (await isRemoteImageValid(repairedUrl))) {
    article.imageUrl = repairedUrl;
    await supabase
      .from('community_events')
      .update({ image_url: repairedUrl })
      .eq('id', article.id);
    return { ok: true };
  }

  return {
    ok: false,
    error: 'Imagen de la nota ausente, genérica o inválida; publicación en Instagram bloqueada.',
  };
}

async function uploadInstagramCardToStorage(article: CommunityEvent, isReuters: boolean): Promise<string> {
  const jpegBuffer = await renderInstagramNewsCard({
    title: article.title,
    excerpt: article.excerpt,
    category: article.category,
    cityName: article.cityName,
    formattedDate: article.formattedDate,
    date: article.date,
    imageUrl: article.imageUrl,
    isReuters,
    strictImage: true,
  });

  const supabase = createAdminClient();
  const folderDate = article.date || getArgentinaDateString();
  const storagePath = `instagram-cards/${folderDate}/${article.id}.jpg`;

  const { error: uploadError } = await supabase.storage
    .from('commerces')
    .upload(storagePath, jpegBuffer, {
      contentType: 'image/jpeg',
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`No se pudo subir la placa a Supabase Storage: ${uploadError.message}`);
  }

  const { data: pubData } = supabase.storage.from('commerces').getPublicUrl(storagePath);
  if (!pubData?.publicUrl) {
    throw new Error('Supabase Storage no devolvió URL pública para la placa.');
  }

  return pubData.publicUrl;
}

async function waitForIgContainerReady(
  graphBase: string,
  creationId: string,
  accessToken: string
): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const res = await fetch(
      `${graphBase}/${creationId}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`,
      { cache: 'no-store' }
    );
    const data = await res.json().catch(() => ({}));
    const statusCode = String(data?.status_code || '').toUpperCase();

    if (statusCode === 'FINISHED' || statusCode === 'PUBLISHED') {
      return;
    }
    if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
      throw new Error(`Meta rechazó el contenedor de media (${statusCode}): ${data?.status || 'Error desconocido'}`);
    }

    await new Promise((r) => setTimeout(r, 2000));
  }
}

/**
 * Publishes a single `community_events` article to Instagram via Instagram Login API (`graph.instagram.com/v22.0`).
 */
export async function publishArticleToInstagram(
  articleId: string,
  options?: { force?: boolean }
): Promise<PublishResult> {
  const supabase = createAdminClient();
  const { data: row, error: fetchErr } = await supabase
    .from('community_events')
    .select('*')
    .eq('id', articleId)
    .maybeSingle();

  if (fetchErr || !row) {
    return {
      success: false,
      articleId,
      error: fetchErr ? fetchErr.message : 'Noticia no encontrada en Supabase.',
    };
  }

  const article = mapDbRowToCommunityEvent(row);

  if (row.ig_status === 'PUBLISHED' && !options?.force) {
    return {
      success: true,
      skipped: true,
      reason: 'already_published',
      articleId: article.id,
      articleTitle: article.title,
      igMediaId: row.ig_media_id || undefined,
      igPermalink: row.ig_permalink || null,
      message: 'Esta noticia ya fue publicada en Instagram.',
    };
  }

  const { connection, migrationReady } = await getActiveInstagramConnection();
  if (!connection) {
    return {
      success: false,
      articleId: article.id,
      articleTitle: article.title,
      error: 'No hay ninguna cuenta de Instagram conectada.',
    };
  }

  // Opportunistic auto-refresh before publishing if token is close to expiry
  try {
    await refreshInstagramTokenIfNeeded(false);
  } catch {
    // Non-fatal while current token is still valid
  }

  // Re-read in case token was just refreshed
  const latestConn = (await getActiveInstagramConnection()).connection || connection;
  const graphBase = getGraphBaseForToken(latestConn.accessToken);
  const isReuters = isReutersArticle(article);

  try {
    const imgCheck = await ensureValidArticleImageForInstagram(supabase, article, isReuters);
    if (!imgCheck.ok) {
      throw new Error(imgCheck.error || 'La noticia no tiene una imagen válida para Instagram.');
    }

    const cardUrl = await uploadInstagramCardToStorage(article, isReuters);
    const caption =
      (typeof row.ig_caption === 'string' && row.ig_caption.trim()) ||
      (await generateInstagramCaption(article, isReuters));

    // Step 1: Create media container
    const createParams = new URLSearchParams({
      image_url: cardUrl,
      caption,
      access_token: latestConn.accessToken,
    });

    const createRes = await fetch(`${graphBase}/${latestConn.igUserId}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: createParams.toString(),
    });
    const createData = await createRes.json().catch(() => ({}));

    if (!createRes.ok || !createData?.id) {
      const msg = createData?.error?.message || `HTTP ${createRes.status}`;
      throw new Error(`Error creando contenedor en Instagram: ${msg}`);
    }

    const creationId = String(createData.id);

    // Step 2: Poll container status until FINISHED
    await waitForIgContainerReady(graphBase, creationId, latestConn.accessToken);

    // Step 3: Publish container
    const publishParams = new URLSearchParams({
      creation_id: creationId,
      access_token: latestConn.accessToken,
    });

    const publishRes = await fetch(`${graphBase}/${latestConn.igUserId}/media_publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: publishParams.toString(),
    });
    const publishData = await publishRes.json().catch(() => ({}));

    if (!publishRes.ok || !publishData?.id) {
      const msg = publishData?.error?.message || `HTTP ${publishRes.status}`;
      throw new Error(`Error publicando en Instagram: ${msg}`);
    }

    const igMediaId = String(publishData.id);

    // Step 4: Best-effort permalink lookup
    let igPermalink: string | null = null;
    try {
      const permRes = await fetch(
        `${graphBase}/${igMediaId}?fields=permalink&access_token=${encodeURIComponent(latestConn.accessToken)}`,
        { cache: 'no-store' }
      );
      const permData = await permRes.json().catch(() => ({}));
      if (permRes.ok && permData?.permalink) {
        igPermalink = String(permData.permalink);
      }
    } catch {
      // ignore permalink failure
    }

    if (migrationReady) {
      const { error: updateErr } = await supabase
        .from('community_events')
        .update({
          ig_status: 'PUBLISHED',
          ig_media_id: igMediaId,
          ig_permalink: igPermalink,
          ig_card_url: cardUrl,
          ig_caption: caption,
          ig_published_at: new Date().toISOString(),
          ig_error: null,
        })
        .eq('id', article.id);

      if (updateErr && !isMissingSchemaError(updateErr)) {
        console.warn('[IG Publish] Error actualizando estado en Supabase:', updateErr.message);
      }
    }

    return {
      success: true,
      articleId: article.id,
      articleTitle: article.title,
      igMediaId,
      igPermalink,
      igCardUrl: cardUrl,
      message: `Noticia "${article.title}" publicada en Instagram.`,
    };
  } catch (err) {
    const errorMsg = (err as Error).message || 'Error desconocido publicando en Instagram';
    if (migrationReady) {
      await supabase
        .from('community_events')
        .update({
          ig_status: 'FAILED',
          ig_error: errorMsg.slice(0, 500),
        })
        .eq('id', article.id);
    }

    return {
      success: false,
      articleId: article.id,
      articleTitle: article.title,
      error: errorMsg,
    };
  }
}

/**
 * Picks the next unpublished news article of the day (following the 7 regional + 3 Reuters interleaved mix)
 * and publishes it to Instagram. Intended for staggered cron drips.
 */
export async function publishNextPendingNewsToInstagram(): Promise<PublishResult> {
  const supabase = createAdminClient();
  const { connection, migrationReady } = await getActiveInstagramConnection();

  if (!migrationReady) {
    return {
      success: false,
      error:
        'Falta ejecutar la migración SQL supabase/migrations/20261204_instagram_autopublish.sql en Supabase para habilitar el seguimiento sin duplicados.',
    };
  }

  if (!connection) {
    return {
      success: true,
      skipped: true,
      reason: 'not_connected',
      message: 'No hay cuenta de Instagram conectada todavía.',
    };
  }

  if (!connection.autoPublishEnabled) {
    return {
      success: true,
      skipped: true,
      reason: 'auto_publish_disabled',
      message: 'La publicación automática en Instagram está pausada desde /superadmin.',
    };
  }

  const publishedToday = await countPublishedToday(supabase, migrationReady);
  if (publishedToday >= connection.dailyLimit) {
    return {
      success: true,
      skipped: true,
      reason: 'daily_limit_reached',
      publishedToday,
      dailyLimit: connection.dailyLimit,
      message: `Cupo diario alcanzado (${publishedToday}/${connection.dailyLimit} publicaciones hoy).`,
    };
  }

  const { data: rows, error } = await supabase
    .from('community_events')
    .select('*')
    .eq('status', 'APPROVED')
    .order('created_at', { ascending: false })
    .limit(40);

  if (error || !rows || rows.length === 0) {
    return {
      success: true,
      skipped: true,
      reason: 'no_articles',
      publishedToday,
      dailyLimit: connection.dailyLimit,
      message: 'No hay noticias aprobadas disponibles.',
    };
  }

  const todayArg = getArgentinaDateString();
  const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;

  let pool = rows.filter((r: any) => r.date === todayArg);
  if (pool.length === 0) {
    pool = rows.filter((r: any) => new Date(r.created_at).getTime() >= cutoff24h);
  }

  if (pool.length === 0) {
    return {
      success: true,
      skipped: true,
      reason: 'no_today_articles',
      publishedToday,
      dailyLimit: connection.dailyLimit,
      message: 'Todavía no hay noticias nuevas de hoy para publicar.',
    };
  }

  const mapped = pool.map(mapDbRowToCommunityEvent);
  const orderedMix = curateDailyNewsMix(mapped, 10, 2);

  const unpublished = orderedMix.filter(
    (item) => item.igStatus !== 'PUBLISHED' && item.igStatus !== 'SKIPPED'
  );
  const candidate =
    unpublished.find((item) => !isGenericOrFallbackImageUrl(item.imageUrl)) || unpublished[0];

  if (!candidate) {
    return {
      success: true,
      skipped: true,
      reason: 'no_pending_articles',
      publishedToday,
      dailyLimit: connection.dailyLimit,
      message: 'Todas las noticias del mix de hoy ya fueron publicadas en Instagram.',
    };
  }

  const result = await publishArticleToInstagram(candidate.id);
  return {
    ...result,
    publishedToday: result.success && !result.skipped ? publishedToday + 1 : publishedToday,
    dailyLimit: connection.dailyLimit,
  };
}

// ========================================================
// OAUTH 1-CLIC PARA DUEÑO DE CUENTA EXTERNO (INSTAGRAM LOGIN)
// ========================================================

export function getInstagramOAuthConfig(origin?: string) {
  const appId = (process.env.INSTAGRAM_APP_ID || process.env.META_APP_ID || '').trim();
  const appSecret = (process.env.INSTAGRAM_APP_SECRET || process.env.META_APP_SECRET || '').trim();
  const configId = (process.env.INSTAGRAM_CONFIG_ID || '').trim();
  const mode: 'unified' | 'instagram' = configId ? 'unified' : 'instagram';

  const isLocal = Boolean(origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin));
  const envSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  const baseUrl = (isLocal && origin ? origin : envSiteUrl || 'https://onmasportal.com.ar').replace(
    /\/+$/,
    ''
  );
  const redirectUri =
    (!isLocal && (process.env.INSTAGRAM_REDIRECT_URI || '').trim()) ||
    `${baseUrl}/api/superadmin/instagram/callback`;
  const signingSecret = appSecret || (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  return {
    configured: Boolean(appId && appSecret),
    mode,
    appId,
    appSecret,
    configId,
    baseUrl,
    redirectUri,
    signingSecret,
  };
}

export function createSignedInstagramToken(ttlSeconds = 7 * 24 * 60 * 60): string {
  const { signingSecret } = getInstagramOAuthConfig();
  if (!signingSecret) {
    throw new Error('Falta configurar INSTAGRAM_APP_SECRET o SUPABASE_SERVICE_ROLE_KEY para firmar tokens.');
  }

  const payload = Buffer.from(
    JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');

  const sig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedInstagramToken(token?: string | null): boolean {
  if (!token || !token.includes('.')) return false;
  const { signingSecret } = getInstagramOAuthConfig();
  if (!signingSecret) return false;

  const [payload, sig] = token.split('.', 2);
  if (!payload || !sig) return false;

  const expectedSig = crypto.createHmac('sha256', signingSecret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof parsed?.exp === 'number' && parsed.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function generateInstagramInviteLink(origin?: string): {
  success: boolean;
  inviteUrl?: string;
  redirectUri: string;
  message: string;
} {
  const oauth = getInstagramOAuthConfig(origin);
  if (!oauth.configured) {
    return {
      success: false,
      redirectUri: oauth.redirectUri,
      message:
        'Faltan las variables INSTAGRAM_APP_ID y/o INSTAGRAM_APP_SECRET en el servidor (Vercel / .env.local).',
    };
  }

  const token = createSignedInstagramToken(7 * 24 * 60 * 60);
  const inviteUrl = `${oauth.baseUrl}/api/superadmin/instagram/connect?token=${encodeURIComponent(token)}`;
  return {
    success: true,
    inviteUrl,
    redirectUri: oauth.redirectUri,
    message: '¡Link de invitación generado! Válido por 7 días.',
  };
}

export function buildInstagramAuthorizeUrl(state: string, origin?: string): string {
  const oauth = getInstagramOAuthConfig(origin);
  if (!oauth.configured) {
    throw new Error('Faltan INSTAGRAM_APP_ID y/o INSTAGRAM_APP_SECRET.');
  }

  if (oauth.mode === 'unified') {
    const url = new URL(FB_OAUTH_DIALOG_URL);
    url.searchParams.set('client_id', oauth.appId);
    url.searchParams.set('config_id', oauth.configId);
    url.searchParams.set('override_default_response_type', 'true');
    url.searchParams.set('redirect_uri', oauth.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('state', state);
    url.searchParams.set('prompt', 'login');
    return url.toString();
  }

  const url = new URL(IG_AUTHORIZE_URL);
  url.searchParams.set('enable_fb_login', '0');
  url.searchParams.set('force_authentication', '1');
  url.searchParams.set('client_id', oauth.appId);
  url.searchParams.set('redirect_uri', oauth.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'instagram_business_basic,instagram_business_content_publish');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function completeInstagramOAuthCallback(
  rawCode: string,
  origin?: string
): Promise<{
  success: boolean;
  message: string;
  username?: string;
  igUserId?: string;
}> {
  const oauth = getInstagramOAuthConfig(origin);
  if (!oauth.configured) {
    return {
      success: false,
      message: 'Faltan INSTAGRAM_APP_ID y/o INSTAGRAM_APP_SECRET en el servidor.',
    };
  }

  const code = (rawCode || '').replace(/#_$/, '').trim();
  if (!code) {
    return { success: false, message: 'No se recibió el código de autorización de Instagram.' };
  }

  try {
    if (oauth.mode === 'unified') {
      // Unified Login: exchange code via graph.facebook.com for System User Access Token (SUAT)
      const tokenUrl = new URL(`${FB_GRAPH_BASE}/oauth/access_token`);
      tokenUrl.searchParams.set('client_id', oauth.appId);
      tokenUrl.searchParams.set('client_secret', oauth.appSecret);
      tokenUrl.searchParams.set('redirect_uri', oauth.redirectUri);
      tokenUrl.searchParams.set('code', code);

      const res = await fetch(tokenUrl.toString(), { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      const suat: string | undefined = json?.access_token;

      if (!res.ok || !suat) {
        const errDetail = json?.error?.message || `HTTP ${res.status}`;
        return {
          success: false,
          message: `Meta rechazó el intercambio de código (${errDetail}). Verificá que la URL de redireccionamiento en Meta sea exactamente ${oauth.redirectUri}.`,
        };
      }

      const saved = await saveInstagramConnection({
        accessToken: suat,
        autoPublishEnabled: true,
        dailyLimit: 10,
        expiresInSec: null,
      });

      return {
        success: saved.success,
        message: saved.message,
        username: saved.username,
        igUserId: saved.igUserId,
      };
    }

    // Legacy standalone Instagram Login flow
    const tokenParams = new URLSearchParams({
      client_id: oauth.appId,
      client_secret: oauth.appSecret,
      grant_type: 'authorization_code',
      redirect_uri: oauth.redirectUri,
      code,
    });

    const shortRes = await fetch(IG_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
      cache: 'no-store',
    });

    const shortJson = await shortRes.json().catch(() => ({}));
    const shortToken: string | undefined =
      shortJson?.access_token || shortJson?.data?.[0]?.access_token;

    if (!shortRes.ok || !shortToken) {
      const errDetail =
        shortJson?.error_message ||
        shortJson?.error?.message ||
        shortJson?.error_type ||
        `HTTP ${shortRes.status}`;
      return {
        success: false,
        message: `Meta rechazó el intercambio de código (${errDetail}). Verificá que la URL de callback coincida exactamente con ${oauth.redirectUri}.`,
      };
    }

    // Step B: Upgrade short-lived token to 60-day long-lived token
    let finalToken = shortToken;
    let expiresInSec = 60 * 24 * 60 * 60;

    try {
      const exchangeUrl = new URL(IG_EXCHANGE_URL);
      exchangeUrl.searchParams.set('grant_type', 'ig_exchange_token');
      exchangeUrl.searchParams.set('client_secret', oauth.appSecret);
      exchangeUrl.searchParams.set('access_token', shortToken);

      const longRes = await fetch(exchangeUrl.toString(), { cache: 'no-store' });
      const longJson = await longRes.json().catch(() => ({}));
      if (longRes.ok && longJson?.access_token) {
        finalToken = String(longJson.access_token);
        if (Number(longJson.expires_in) > 0) {
          expiresInSec = Number(longJson.expires_in);
        }
      } else {
        console.warn('[IG OAuth] No se pudo intercambiar a long-lived token, usando token recibido:', longJson);
      }
    } catch (exErr) {
      console.warn('[IG OAuth] Error intercambiando a long-lived token:', (exErr as Error).message);
    }

    // Step C: Verify account & save into Supabase
    const saved = await saveInstagramConnection({
      accessToken: finalToken,
      autoPublishEnabled: true,
      dailyLimit: 10,
      expiresInSec,
    });

    return {
      success: saved.success,
      message: saved.message,
      username: saved.username,
      igUserId: saved.igUserId,
    };
  } catch (err) {
    return {
      success: false,
      message: `Error completando la conexión con Instagram: ${(err as Error).message}`,
    };
  }
}
