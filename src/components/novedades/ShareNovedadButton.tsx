'use client';

import React, { useState } from 'react';
import { Share2, Check } from 'lucide-react';

interface ShareNovedadButtonProps {
  title: string;
  excerpt?: string;
}

/**
 * Interactive share button for news/community detail pages.
 * Uses the native Web Share API when available and falls back to copying the URL.
 */
export function ShareNovedadButton({ title, excerpt }: ShareNovedadButtonProps) {
  const [copied, setCopied] = useState(false);

  const copyToClipboard = async (url: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleShare = async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title,
          text: excerpt ? `${title} — ${excerpt}` : title,
          url,
        });
        return;
      } catch (err) {
        // If user cancelled the native share sheet, do nothing
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    await copyToClipboard(url);
  };

  return (
    <button
      type="button"
      onClick={handleShare}
      className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
        copied
          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
      }`}
    >
      {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Share2 className="w-4 h-4" />}
      <span>{copied ? '¡Enlace copiado!' : 'Compartir Novedad'}</span>
    </button>
  );
}
