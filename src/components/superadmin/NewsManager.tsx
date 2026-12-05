'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { CommunityEvent } from '@/types';
import {
  Newspaper,
  Plus,
  Trash2,
  Calendar,
  MapPin,
  Sparkles,
  X,
  User,
  Upload,
  CheckCircle2,
  Users,
  Clock,
  ShieldCheck,
  Pencil,
  RefreshCw,
  Eye,
  Send,
  AlertTriangle,
  ExternalLink,
  Power,
  KeyRound,
  Link2,
  Copy
} from 'lucide-react';

function InstagramIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}
import {
  createCommunityArticleAction,
  updateCommunityArticleAction,
  getAllCommunityArticlesAction,
  approveCommunityArticleAction,
  rejectCommunityArticleAction,
  deleteCommunityArticleAction,
  triggerSyncRegionalNewsAction,
  getInstagramConnectionStatusAction,
  connectInstagramAction,
  toggleInstagramAutoPublishAction,
  disconnectInstagramAction,
  refreshInstagramTokenAction,
  publishArticleToInstagramAction,
  publishNextInstagramNewsAction,
  generateInstagramInviteLinkAction
} from '@/server/actions/superadmin';
import type { InstagramConnectionStatus } from '@/lib/services/instagram-publisher';
import { uploadImageToSupabase } from '@/lib/supabase/storage';
import { getUpcomingEvents } from '@/lib/dal/portal';

interface NewsManagerProps {
  events: CommunityEvent[];
}

export function NewsManager({ events: initialEvents }: NewsManagerProps) {
  const [events, setEvents] = useState<CommunityEvent[]>(initialEvents);
  const [pendingEvents, setPendingEvents] = useState<CommunityEvent[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<CommunityEvent | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<'Festival' | 'Gastronomía' | 'Cultura' | 'Deportes' | 'Turismo' | 'Emprendedores'>('Turismo');
  const [cityId, setCityId] = useState('gualeguaychu');
  const [excerpt, setExcerpt] = useState('');
  const [authorName, setAuthorName] = useState('Redacción ON MÁS');
  const [imageUrl, setImageUrl] = useState('');
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  // Status Loaders
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cityNameMap: Record<string, string> = {
    gualeguaychu: 'Gualeguaychú',
    parana: 'Paraná',
    colon: 'Colón',
    concordia: 'Concordia',
    federacion: 'Federación',
    'santa-fe-capital': 'Santa Fe Capital',
    rosario: 'Rosario',
    villaguay: 'Villaguay',
    victoria: 'Victoria',
  };

  const loadAllEvents = async () => {
    try {
      const [approvedRes, pendingRes] = await Promise.all([
        getAllCommunityArticlesAction('APPROVED'),
        getAllCommunityArticlesAction('PENDING'),
      ]);

      if (approvedRes.success && Array.isArray(approvedRes.data) && approvedRes.data.length > 0) {
        setEvents(approvedRes.data);
      } else {
        const fetched = await getUpcomingEvents();
        if (fetched && fetched.length > 0) setEvents(fetched);
      }

      if (pendingRes.success && Array.isArray(pendingRes.data)) {
        setPendingEvents(pendingRes.data);
      }
    } catch (err) {
      console.warn('Error cargando notas de comunidad:', err);
    }
  };

  useEffect(() => {
    loadAllEvents();
  }, []);

  const [isSyncing, setIsSyncing] = useState(false);

  // Instagram Auto-Publishing State
  const [igStatus, setIgStatus] = useState<InstagramConnectionStatus | null>(null);
  const [igTokenInput, setIgTokenInput] = useState('');
  const [igDailyLimit, setIgDailyLimit] = useState(10);
  const [igBusy, setIgBusy] = useState(false);
  const [igInviteUrl, setIgInviteUrl] = useState<string | null>(null);
  const [igPublishingId, setIgPublishingId] = useState<string | null>(null);
  const [previewCardArticle, setPreviewCardArticle] = useState<CommunityEvent | null>(null);

  const handleGenerateIgInviteLink = async () => {
    if (igBusy) return;
    setIgBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
      const res = await generateInstagramInviteLinkAction(origin);
      if (res.success && res.inviteUrl) {
        setIgInviteUrl(res.inviteUrl);
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(res.inviteUrl).catch(() => {});
        }
        setSuccessMsg('¡Link copiado! Mandalo por WhatsApp al dueño del Instagram (válido por 7 días).');
      } else {
        setErrorMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error generando link de invitación');
    } finally {
      setIgBusy(false);
    }
  };

  const loadInstagramStatus = async () => {
    try {
      const res = await getInstagramConnectionStatusAction();
      if (res.success && res.data) {
        setIgStatus(res.data);
        setIgDailyLimit(res.data.dailyLimit || 10);
      }
    } catch (err) {
      console.warn('Error cargando estado de Instagram:', err);
    }
  };

  useEffect(() => {
    loadInstagramStatus();
  }, []);

  const handleConnectInstagram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!igTokenInput.trim() || igBusy) return;
    setIgBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await connectInstagramAction(igTokenInput.trim(), igDailyLimit);
      if (res.success) {
        setIgTokenInput('');
        setSuccessMsg(res.message);
        await loadInstagramStatus();
      } else {
        setErrorMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error conectando Instagram');
    } finally {
      setIgBusy(false);
    }
  };

  const handleToggleIgAutoPublish = async () => {
    if (!igStatus || igBusy) return;
    setIgBusy(true);
    setErrorMsg(null);
    try {
      const res = await toggleInstagramAutoPublishAction(!igStatus.autoPublishEnabled, igDailyLimit);
      if (res.success) {
        setSuccessMsg(res.message);
        await loadInstagramStatus();
      } else {
        setErrorMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error actualizando configuración de IG');
    } finally {
      setIgBusy(false);
    }
  };

  const handleUpdateIgLimit = async (newLimit: number) => {
    setIgDailyLimit(newLimit);
    if (!igStatus?.connected || igStatus.source !== 'db') return;
    try {
      const res = await toggleInstagramAutoPublishAction(igStatus.autoPublishEnabled, newLimit);
      if (res.success && res.status) setIgStatus(res.status);
    } catch {
      // ignore
    }
  };

  const handleRefreshIgToken = async () => {
    if (igBusy) return;
    setIgBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await refreshInstagramTokenAction();
      if (res.success) {
        setSuccessMsg(res.message);
        await loadInstagramStatus();
      } else {
        setErrorMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error renovando token de Instagram');
    } finally {
      setIgBusy(false);
    }
  };

  const handleDisconnectInstagram = async () => {
    if (igBusy || !confirm('¿Desconectar la cuenta de Instagram de ON MÁS?')) return;
    setIgBusy(true);
    setErrorMsg(null);
    try {
      const res = await disconnectInstagramAction();
      if (res.success) {
        setSuccessMsg(res.message);
        await loadInstagramStatus();
      } else {
        setErrorMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error desconectando Instagram');
    } finally {
      setIgBusy(false);
    }
  };

  const handlePublishArticleToIg = async (evt: CommunityEvent) => {
    if (igPublishingId) return;
    const isAlreadyPublished = evt.igStatus === 'PUBLISHED';
    if (
      isAlreadyPublished &&
      !confirm('Esta noticia ya fue publicada en Instagram. ¿Querés volver a publicarla?')
    ) {
      return;
    }
    setIgPublishingId(evt.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await publishArticleToInstagramAction(evt.id, isAlreadyPublished);
      if (res.success) {
        setSuccessMsg(res.message);
        await Promise.all([loadAllEvents(), loadInstagramStatus()]);
      } else {
        setErrorMsg(res.message);
        await loadAllEvents();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error publicando noticia en Instagram');
    } finally {
      setIgPublishingId(null);
    }
  };

  const handlePublishNextIg = async () => {
    if (igBusy) return;
    setIgBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await publishNextInstagramNewsAction();
      if (res.success) {
        setSuccessMsg(res.message);
        await Promise.all([loadAllEvents(), loadInstagramStatus()]);
      } else {
        setErrorMsg(res.message);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error ejecutando goteo en Instagram');
    } finally {
      setIgBusy(false);
    }
  };

  const handleSyncRegionalNews = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await triggerSyncRegionalNewsAction();
      if (res.success) {
        setSuccessMsg(res.message);
        await loadAllEvents();
      } else {
        setErrorMsg(res.message || 'Error al sincronizar noticias');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al conectar con el servidor');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleOpenNewModal = () => {
    setEditingArticle(null);
    setTitle('');
    setCategory('Turismo');
    setCityId('gualeguaychu');
    setExcerpt('');
    setAuthorName('Redacción ON MÁS');
    setImageUrl('');
    setImagePreview(null);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (evt: CommunityEvent) => {
    setEditingArticle(evt);
    setTitle(evt.title || '');
    setCategory((evt.category as any) || 'Turismo');
    setCityId(evt.cityId || 'gualeguaychu');
    setExcerpt(evt.excerpt || evt.fullStory || '');
    setAuthorName(evt.author?.name || 'Redacción ON MÁS');
    setImageUrl(evt.imageUrl || '');
    setImagePreview(evt.imageUrl || null);
    setErrorMsg(null);
    setIsModalOpen(true);
  };

  const handleApprove = async (id: string, title: string) => {
    try {
      const res = await approveCommunityArticleAction(id);
      if (res.success) {
        setSuccessMsg(`¡Nota "${title}" aprobada y publicada en Comunidad!`);
        await loadAllEvents();
        setTimeout(() => setSuccessMsg(null), 4000);
      }
    } catch (err) {
      console.warn('Error aprobando nota:', err);
    }
  };

  const handleReject = async (id: string) => {
    try {
      const res = await rejectCommunityArticleAction(id);
      if (res.success) {
        await loadAllEvents();
      }
    } catch (err) {
      console.warn('Error rechazando nota:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('¿Estás seguro de eliminar esta publicación de la sección Comunidad?')) return;
    try {
      await deleteCommunityArticleAction(id);
      await loadAllEvents();
    } catch (e) {
      setEvents(events.filter((e) => e.id !== id));
    }
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const localUrl = URL.createObjectURL(file);
    setImagePreview(localUrl);
    setIsUploadingImage(true);
    setErrorMsg(null);

    try {
      const publicUrl = await uploadImageToSupabase(file, 'commerces');
      setImageUrl(publicUrl);
      setImagePreview(publicUrl);
    } catch (err) {
      console.warn('Error subiendo foto para artículo de Comunidad:', err);
      setErrorMsg('No se pudo subir la foto a Supabase Storage. Se usará la imagen por defecto.');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleRemoveImage = () => {
    setImageUrl('');
    setImagePreview(null);
  };

  const handleSubmitArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !excerpt.trim() || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);

    const selectedCityName = cityNameMap[cityId] || 'Entre Ríos';
    const finalImageUrl = imageUrl || imagePreview || '/images/commerce-bodega.jpg';

    try {
      if (editingArticle) {
        // MODO EDICIÓN
        const res = await updateCommunityArticleAction(editingArticle.id, {
          title: title.trim(),
          category,
          cityId,
          cityName: selectedCityName,
          excerpt: excerpt.trim(),
          authorName: authorName.trim() || 'Redacción ON MÁS',
          imageUrl: finalImageUrl,
        });

        if (res.success) {
          await loadAllEvents();
          setIsModalOpen(false);
          setEditingArticle(null);
          setSuccessMsg(`¡Nota "${title}" actualizada con éxito en la base de datos!`);
          setTimeout(() => setSuccessMsg(null), 4000);
        } else {
          setErrorMsg(res.message);
        }
      } else {
        // MODO CREACIÓN
        const res = await createCommunityArticleAction({
          title: title.trim(),
          category,
          cityId,
          cityName: selectedCityName,
          excerpt: excerpt.trim(),
          authorName: authorName.trim() || 'Redacción ON MÁS',
          imageUrl: finalImageUrl,
          isSuperAdmin: true,
        });

        if (res.success) {
          await loadAllEvents();
          setIsModalOpen(false);
          setTitle('');
          setExcerpt('');
          setImageUrl('');
          setImagePreview(null);
          setSuccessMsg(`¡Publicación "${title}" subida exitosamente a Comunidad!`);
          setTimeout(() => setSuccessMsg(null), 4000);
        } else {
          setErrorMsg(res.message);
        }
      }
    } catch (err) {
      console.warn('Fallback local creación/edición artículo:', err);
      setIsModalOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      
      {/* SECCIÓN PENDIENTES DE MODERACIÓN (NOTAS PROPUESTAS POR USUARIOS REGISTRADOS) */}
      <div className="bg-white rounded-3xl p-6 border border-amber-200 shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <span className="text-xs font-black uppercase tracking-widest text-amber-700 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-amber-600" />
              Moderación de Novedades y Notas
            </span>
            <h3 className="text-xl font-black text-slate-900 mt-1">
              Notas Propuestas Pendientes de Aprobación ({pendingEvents.length})
            </h3>
            <p className="text-xs text-slate-500">
              Noticias y novedades enviadas por usuarios registrados desde la sección /novedades que requieren ser revisadas antes de ser visibles.
            </p>
          </div>

          <div className="bg-amber-50 border border-amber-300 text-amber-900 px-3.5 py-1.5 rounded-full text-xs font-extrabold">
            {pendingEvents.length} pendiente{pendingEvents.length === 1 ? '' : 's'}
          </div>
        </div>

        {pendingEvents.length === 0 ? (
          <div className="text-center py-6 text-slate-400 text-xs font-bold space-y-2">
            <ShieldCheck className="w-8 h-8 mx-auto text-emerald-500" />
            <p>¡No hay notas propuestas pendientes de moderación! Todo al día.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingEvents.map((evt) => (
              <div key={evt.id} className="border-2 border-amber-300 rounded-2xl p-5 bg-amber-50/40 space-y-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <span className="bg-amber-200 text-amber-900 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase border border-amber-400">
                      Pendiente de Aprobación
                    </span>
                    <h4 className="font-extrabold text-slate-900 text-base leading-snug">{evt.title}</h4>
                  </div>
                </div>

                <div className="relative h-40 w-full rounded-xl overflow-hidden bg-slate-200 border border-slate-200">
                  <img src={evt.imageUrl} alt={evt.title} className="w-full h-full object-cover" />
                  <span className="absolute top-2 left-2 bg-[#0047BA] text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-md uppercase">
                    {evt.category}
                  </span>
                  <span className="absolute top-2 right-2 bg-slate-900/80 text-white text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#00ADB5]" />
                    {evt.cityName}
                  </span>
                </div>

                <div className="space-y-1 text-xs bg-white p-3 rounded-xl border border-slate-200 text-slate-700">
                  <p className="font-semibold text-slate-800">
                    <strong>Autor / Usuario:</strong> {evt.author?.name || 'Usuario Registrado'}
                  </p>
                  <p className="text-slate-600 italic pt-1 border-t border-slate-100">
                    "{evt.excerpt}"
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    onClick={() => handleOpenEditModal(evt)}
                    className="px-3 py-2 rounded-xl text-xs font-extrabold text-[#0047BA] bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 cursor-pointer flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Editar</span>
                  </button>

                  <button
                    onClick={() => handleReject(evt.id)}
                    className="px-3 py-2 rounded-xl text-xs font-extrabold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 cursor-pointer"
                  >
                    Rechazar
                  </button>

                  <button
                    onClick={() => handleApprove(evt.id, evt.title)}
                    className="px-4 py-2 rounded-xl text-xs font-black text-white bg-emerald-600 hover:bg-emerald-700 shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Aprobar y Publicar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECCIÓN NOTAS PUBLICADAS ACTIVAS EN LA WEB */}
      <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-xl font-black text-[#0047BA] flex items-center gap-2">
              <Users className="w-5 h-5 text-[#00ADB5]" />
              <span>Gestión de Novedades ON MÁS & Publicaciones Editoriales</span>
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Redactá artículos, historias de emprendedores, noticias y comunicados oficiales que se visualizan en la sección /novedades del portal.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleSyncRegionalNews}
              disabled={isSyncing}
              className="bg-gradient-to-r from-[#0047BA] to-[#005FE3] hover:opacity-95 text-white px-4 py-2.5 rounded-2xl font-extrabold text-xs shadow-md flex items-center justify-center gap-2 transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
              title="Obtiene 7 noticias de portales regionales y 3 de Reuters, y las redacta con IA"
            >
              <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Sincronizando con IA...' : 'Sincronizar 10 Noticias de Hoy (IA)'}</span>
            </button>

            <button
              onClick={handleOpenNewModal}
              className="bg-gradient-to-r from-[#00ADB5] to-[#007C8A] hover:from-[#00E5E8] hover:to-[#00ADB5] text-white px-4 py-2.5 rounded-2xl font-extrabold text-xs shadow-md flex items-center justify-center gap-2 transition-transform active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nueva Publicación Directa</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 flex items-center gap-3 text-rose-800 text-xs font-bold animate-in fade-in duration-150">
            <X className="w-5 h-5 text-rose-600 shrink-0 cursor-pointer" onClick={() => setErrorMsg(null)} />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-4 flex items-center gap-3 text-emerald-800 text-xs font-bold animate-in fade-in duration-150">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* PANEL PUBLICACIÓN AUTOMÁTICA EN INSTAGRAM (INSTAGRAM LOGIN API) */}
        <div className="rounded-2xl border border-fuchsia-200/80 bg-gradient-to-br from-fuchsia-50/70 via-white to-cyan-50/60 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 via-pink-600 to-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                <InstagramIcon className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-black text-slate-900">
                    Publicación Automática en Instagram (Goteo Diario)
                  </h4>
                  {igStatus?.connected ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                      Conectado{igStatus.igUsername ? ` • @${igStatus.igUsername}` : ''}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-200 text-slate-700">
                      Sin conectar
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Genera placas editoriales 1080×1350 (4:5) con la marca ON MÁS y publica automáticamente 1 noticia por tanda durante el día usando Instagram Login (sin Página de Facebook).
                </p>
              </div>
            </div>

            {igStatus?.connected && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handlePublishNextIg}
                  disabled={igBusy || !igStatus.migrationReady}
                  className="px-3.5 py-2 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-pink-600 to-purple-600 hover:opacity-95 shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Publica ahora la próxima noticia pendiente del mix diario"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{igBusy ? 'Procesando...' : 'Publicar siguiente ahora'}</span>
                </button>
              </div>
            )}
          </div>

          {igStatus && !igStatus.migrationReady && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900 font-semibold">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Falta aplicar la migración SQL{' '}
                <code className="bg-amber-100 px-1.5 py-0.5 rounded font-mono text-[11px]">
                  supabase/migrations/20261204_instagram_autopublish.sql
                </code>{' '}
                en el SQL Editor de Supabase para guardar la conexión y evitar publicaciones duplicadas.
              </span>
            </div>
          )}

          {igStatus?.connected ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="bg-white border border-slate-200 px-2.5 py-1 rounded-lg font-bold text-slate-700">
                  Hoy: {igStatus.publishedToday}/{igStatus.dailyLimit} publicadas
                </span>
                {igStatus.isPermanentToken ? (
                  <span className="px-2.5 py-1 rounded-lg font-bold border bg-emerald-50 border-emerald-200 text-emerald-800">
                    Token permanente (no vence)
                  </span>
                ) : (
                  igStatus.daysUntilExpiry !== null &&
                  igStatus.daysUntilExpiry !== undefined && (
                    <span
                      className={`px-2.5 py-1 rounded-lg font-bold border ${
                        igStatus.daysUntilExpiry <= 15
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      Token vence en {igStatus.daysUntilExpiry} días
                    </span>
                  )
                )}
                {igStatus.accountType && (
                  <span className="bg-white border border-slate-200 px-2.5 py-1 rounded-lg font-bold text-slate-500 uppercase text-[10px]">
                    {igStatus.accountType}
                  </span>
                )}
                {igStatus.source === 'db' && (
                  <label className="flex items-center gap-1.5 bg-white border border-slate-200 px-2.5 py-1 rounded-lg font-bold text-slate-700">
                    <span>Tope/día:</span>
                    <select
                      value={igDailyLimit}
                      onChange={(e) => handleUpdateIgLimit(Number(e.target.value))}
                      className="bg-transparent font-black text-[#0047BA] focus:outline-none cursor-pointer"
                    >
                      {[3, 5, 7, 10, 12, 15].map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {igStatus.source === 'db' && (
                  <>
                    <button
                      type="button"
                      onClick={handleToggleIgAutoPublish}
                      disabled={igBusy}
                      className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                        igStatus.autoPublishEnabled
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{igStatus.autoPublishEnabled ? 'Goteo Activo' : 'Goteo Pausado'}</span>
                    </button>

                    {!igStatus.isPermanentToken && (
                      <button
                        type="button"
                        onClick={handleRefreshIgToken}
                        disabled={igBusy}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                        title="Renovar token por 60 días más (requiere mínimo 24 hs desde la última emisión)"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Renovar Token</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleDisconnectInstagram}
                      disabled={igBusy}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 cursor-pointer"
                    >
                      Desconectar
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              {/* Opción 2: Link 1-clic para enviar por WhatsApp al dueño del IG */}
              <div className="rounded-xl bg-white/90 border border-fuchsia-200 p-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <p className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                      <Link2 className="w-3.5 h-3.5 text-pink-600" />
                      <span>Link de conexión en 1 clic (para enviar por WhatsApp)</span>
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      El dueño del Instagram solo abre este link y toca &quot;Permitir&quot; — sin pasarte contraseña ni tokens.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleGenerateIgInviteLink}
                    disabled={igBusy || !igStatus?.oauthConfigured || !igStatus?.migrationReady}
                    className="px-3.5 py-2 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-pink-600 to-purple-600 hover:opacity-95 shadow-xs disabled:opacity-45 cursor-pointer shrink-0 flex items-center gap-1.5"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{igBusy ? 'Generando...' : 'Generar y copiar link'}</span>
                  </button>
                </div>

                {igStatus && !igStatus.oauthConfigured && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 font-semibold">
                    Para habilitar el link 1-clic, agregá <code className="font-mono">INSTAGRAM_APP_ID</code>,{' '}
                    <code className="font-mono">INSTAGRAM_APP_SECRET</code> e{' '}
                    <code className="font-mono">INSTAGRAM_CONFIG_ID</code> en Vercel, y cargá en Meta Developers la URL de callback:{' '}
                    <code className="font-mono break-all">{igStatus.callbackUrl}</code>
                  </p>
                )}

                {igInviteUrl && (
                  <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2">
                    <input
                      type="text"
                      readOnly
                      value={igInviteUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      className="flex-1 bg-transparent text-[11px] font-mono text-slate-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(igInviteUrl).catch(() => {});
                        setSuccessMsg('¡Link copiado al portapapeles!');
                      }}
                      className="px-2.5 py-1 rounded-md text-[11px] font-bold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copiar</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Fallback manual si ya se cuenta con un token */}
              <details className="text-xs">
                <summary className="cursor-pointer font-bold text-slate-600 hover:text-slate-900 select-none">
                  ¿Ya tenés un token manual? Pegalo acá
                </summary>
                <form onSubmit={handleConnectInstagram} className="flex flex-col sm:flex-row gap-2.5 pt-2">
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={igTokenInput}
                      onChange={(e) => setIgTokenInput(e.target.value)}
                      placeholder="Pegá tu Token de Instagram Login (Meta Developers → API setup with Instagram login)"
                      className="w-full bg-white border border-slate-300 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-800 font-medium focus:outline-none focus:border-[#00ADB5]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={igBusy || !igTokenInput.trim() || !igStatus?.migrationReady}
                    className="px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-slate-800 hover:bg-slate-900 shadow-xs disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {igBusy ? 'Verificando...' : 'Conectar y Verificar'}
                  </button>
                </form>
              </details>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {events.map((evt) => (
            <div key={evt.id} className="bg-slate-50 rounded-2xl p-5 border border-slate-200 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="relative h-40 w-full rounded-xl overflow-hidden bg-slate-200">
                  <img src={evt.imageUrl} alt={evt.title} className="w-full h-full object-cover" />
                  <span className="absolute top-2 left-2 bg-[#0047BA] text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-md uppercase shadow-xs">
                    {evt.category}
                  </span>
                  <span className="absolute top-2 right-2 bg-slate-900/80 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#00ADB5]" />
                    {evt.cityName}
                  </span>
                  {evt.igStatus === 'PUBLISHED' && (
                    <span className="absolute bottom-2 left-2 bg-emerald-600/95 text-white text-[10px] font-black px-2 py-0.5 rounded-md flex items-center gap-1 shadow-xs">
                      <InstagramIcon className="w-3 h-3" />
                      Publicado en IG
                    </span>
                  )}
                  {evt.igStatus === 'FAILED' && (
                    <span
                      title={evt.igError || 'Error al publicar en Instagram'}
                      className="absolute bottom-2 left-2 bg-rose-600/95 text-white text-[10px] font-black px-2 py-0.5 rounded-md flex items-center gap-1 shadow-xs"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      Error IG
                    </span>
                  )}
                </div>

                <h4 className="font-extrabold text-slate-900 text-base leading-snug">{evt.title}</h4>
                <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">{evt.excerpt}</p>
              </div>

              <div className="pt-3 border-t border-slate-200/80 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-bold text-slate-700">{evt.author?.name || 'Redacción ON MÁS'}</span>
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setPreviewCardArticle(evt)}
                    className="px-2 py-1.5 text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-bold"
                    title="Ver vista previa de la placa 1080×1350 para Instagram"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Placa IG</span>
                  </button>

                  {evt.igPermalink && (
                    <a
                      href={evt.igPermalink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 text-pink-600 hover:bg-pink-50 rounded-lg transition-colors"
                      title="Ver publicación en Instagram"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => handlePublishArticleToIg(evt)}
                    disabled={!!igPublishingId || !igStatus?.connected}
                    className="px-2.5 py-1.5 text-pink-700 hover:bg-pink-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-extrabold disabled:opacity-40"
                    title={
                      !igStatus?.connected
                        ? 'Conectá Instagram arriba para poder publicar'
                        : evt.igStatus === 'PUBLISHED'
                          ? 'Volver a publicar en Instagram'
                          : 'Publicar ahora en Instagram'
                    }
                  >
                    <InstagramIcon className={`w-3.5 h-3.5 ${igPublishingId === evt.id ? 'animate-spin' : ''}`} />
                    <span>
                      {igPublishingId === evt.id
                        ? 'Subiendo...'
                        : evt.igStatus === 'PUBLISHED'
                          ? 'Republicar'
                          : 'Publicar IG'}
                    </span>
                  </button>

                  <button
                    onClick={() => handleOpenEditModal(evt)}
                    className="px-2.5 py-1.5 text-[#0047BA] hover:bg-cyan-50 rounded-lg transition-colors cursor-pointer flex items-center gap-1 text-xs font-extrabold"
                    title="Editar Nota de Comunidad"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>Editar</span>
                  </button>

                  <button
                    onClick={() => handleDelete(evt.id)}
                    className="p-1.5 text-rose-600 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer"
                    title="Eliminar Publicación de Comunidad"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Modal Redacción / Edición SuperAdmin */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-5 shadow-2xl animate-in fade-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-extrabold text-[#0047BA] flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#00ADB5]" />
                <span>
                  {editingArticle ? 'Editar Nota de Comunidad' : 'Publicar Nota Directa en Comunidad ON MÁS'}
                </span>
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="bg-rose-50 border border-rose-300 rounded-2xl p-3 text-rose-800 text-xs font-bold">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmitArticle} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Título de la Publicación *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej. El auge de las Bodegas Boutique y Enoturismo Litoral"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-xs text-slate-800 font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Categoría</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as any)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="Turismo">Turismo</option>
                    <option value="Gastronomía">Gastronomía</option>
                    <option value="Festival">Festival</option>
                    <option value="Cultura">Cultura</option>
                    <option value="Deportes">Deportes</option>
                    <option value="Emprendedores">Emprendedores</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Ciudad Destacada</label>
                  <select
                    value={cityId}
                    onChange={(e) => setCityId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="gualeguaychu">Gualeguaychú</option>
                    <option value="parana">Paraná</option>
                    <option value="colon">Colón</option>
                    <option value="concordia">Concordia</option>
                    <option value="federacion">Federación</option>
                    <option value="santa-fe-capital">Santa Fe Capital</option>
                    <option value="rosario">Rosario</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Resumen / Copete de la Nota *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="Escribí una síntesis relevante para los lectores de la Comunidad..."
                  value={excerpt}
                  onChange={(e) => setExcerpt(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2 text-xs text-slate-800 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Firma / Autor de la Publicación</label>
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="Ej. Redacción ON MÁS"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2 text-xs font-medium text-slate-800"
                />
              </div>

              {/* Subida de Imagen */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="block text-xs font-bold text-slate-700">
                    Imagen de Portada * (Almacenada en Supabase Storage)
                  </label>
                  <span className="text-[10px] font-extrabold text-[#00ADB5] bg-cyan-100/80 border border-cyan-300 px-2.5 py-0.5 rounded-md">
                    📐 Ideal: 800 × 500 px (16:10 / 16:9 en HD)
                  </span>
                </div>
                {isUploadingImage && (
                  <span className="text-[11px] text-[#00ADB5] font-extrabold flex items-center gap-1 animate-pulse">
                    <Sparkles className="w-3.5 h-3.5 animate-spin" /> Subiendo imagen...
                  </span>
                )}

                {imagePreview ? (
                  <div className="relative h-36 w-full rounded-2xl overflow-hidden border border-slate-300 group shadow-xs">
                    <Image src={imagePreview} alt="Preview" fill className="object-cover" />
                    <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className="bg-rose-600 text-white p-2 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-4 h-4" /> Cambiar Fotografía
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="border-2 border-dashed border-slate-300 hover:border-[#00ADB5] bg-slate-50 hover:bg-slate-100/80 rounded-2xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors group">
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleImageFileChange}
                        className="hidden"
                      />
                      <div className="p-2 rounded-full bg-white text-[#0047BA] shadow-xs mb-1 group-hover:scale-110 transition-transform">
                        <Upload className="w-4 h-4 text-[#00ADB5]" />
                      </div>
                      <span className="text-xs font-extrabold text-slate-800">Subir Fotografía</span>
                      <span className="text-[10px] text-slate-400">JPG, PNG o WEBP</span>
                    </label>

                    <div className="space-y-1 flex flex-col justify-center bg-slate-50 p-4 rounded-2xl border border-slate-200">
                      <label className="text-[11px] font-bold text-slate-600">O URL directa de imagen:</label>
                      <input
                        type="text"
                        value={imageUrl}
                        onChange={(e) => {
                          setImageUrl(e.target.value);
                          setImagePreview(e.target.value || null);
                        }}
                        placeholder="https://images.unsplash.com/..."
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting || isUploadingImage}
                  className="bg-gradient-to-r from-[#00ADB5] to-[#007C8A] hover:from-[#00E5E8] hover:to-[#00ADB5] text-white px-6 py-2.5 rounded-xl font-extrabold text-xs shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting 
                    ? (editingArticle ? 'Guardando...' : 'Publicando...') 
                    : (editingArticle ? 'Guardar Cambios' : 'Publicar Nota en Comunidad')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Vista Previa Placa Instagram 1080x1350 */}
      {previewCardArticle && (
        <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 space-y-4 shadow-2xl animate-in fade-in zoom-in-95 duration-200 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <InstagramIcon className="w-4 h-4 text-pink-600" />
                <span>Vista Previa Placa IG (1080×1350)</span>
              </h3>
              <button
                type="button"
                onClick={() => setPreviewCardArticle(null)}
                className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="w-full aspect-[4/5] rounded-2xl overflow-hidden bg-slate-900 border border-slate-200">
              <img
                src={`/api/instagram/card/${previewCardArticle.id}`}
                alt={previewCardArticle.title}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <a
                href={`/api/instagram/card/${previewCardArticle.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Abrir JPG</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  const target = previewCardArticle;
                  setPreviewCardArticle(null);
                  handlePublishArticleToIg(target);
                }}
                disabled={!igStatus?.connected || !!igPublishingId}
                className="px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-gradient-to-r from-pink-600 to-purple-600 hover:opacity-95 disabled:opacity-40 cursor-pointer flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Publicar en Instagram</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
