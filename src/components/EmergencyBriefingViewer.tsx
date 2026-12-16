import React, { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Film,
  MessageSquareText,
  Play,
  X,
} from 'lucide-react';
import type { EmergencyBriefingInfo, EmergencyMediaAttachment } from '../types/logistics';
import {
  formatMediaFileSize,
  formatVideoDuration,
  summarizeEmergencyBriefing,
} from '../utils/emergencyBriefingEngine';

interface EmergencyBriefingViewerProps {
  orderCode: string;
  orderTitle?: string;
  briefing?: EmergencyBriefingInfo;
  variant?: 'light' | 'dark';
  /** Compact mode renders a summary callout with a 1-tap button to open the full briefing modal */
  compact?: boolean;
  onResolveMediaDataUrl?: (media: EmergencyMediaAttachment) => Promise<string | null>;
}

export const EmergencyBriefingViewer: React.FC<EmergencyBriefingViewerProps> = ({
  orderCode,
  orderTitle,
  briefing,
  variant = 'light',
  compact = false,
  onResolveMediaDataUrl,
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [activeMedia, setActiveMedia] = useState<{
    media: EmergencyMediaAttachment;
    url: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  const summary = summarizeEmergencyBriefing(briefing);
  if (!summary.hasContent || !briefing) return null;

  const isDark = variant === 'dark';

  const handleOpenMedia = async (media: EmergencyMediaAttachment) => {
    if (media.dataUrl) {
      setActiveMedia({ media, url: media.dataUrl, loading: false, error: null });
      return;
    }
    if (!onResolveMediaDataUrl) {
      setActiveMedia({
        media,
        url: media.thumbnailDataUrl ?? null,
        loading: false,
        error: media.thumbnailDataUrl ? null : 'No se pudo cargar el archivo multimedia.',
      });
      return;
    }
    setActiveMedia({ media, url: null, loading: true, error: null });
    try {
      const resolved = await onResolveMediaDataUrl(media);
      setActiveMedia({
        media,
        url: resolved,
        loading: false,
        error: resolved ? null : 'No se encontró el archivo multimedia en el servidor.',
      });
    } catch {
      setActiveMedia({
        media,
        url: null,
        loading: false,
        error: 'Error al descargar el archivo. Verifica tu conexión.',
      });
    }
  };

  const renderMediaGrid = (mediaList: EmergencyMediaAttachment[], darkSurface: boolean) => {
    if (mediaList.length === 0) return null;
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {mediaList.map((item) => {
          const thumbSrc =
            item.kind === 'photo'
              ? item.dataUrl || item.thumbnailDataUrl
              : item.thumbnailDataUrl;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => void handleOpenMedia(item)}
              aria-label={`Abrir ${item.kind === 'video' ? 'video' : 'foto'} de emergencia: ${item.caption || item.fileName}`}
              className={`group text-left rounded-xl overflow-hidden border transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-500 ${
                darkSurface
                  ? 'bg-slate-900 border-white/15 hover:border-rose-400'
                  : 'bg-white border-rose-200 hover:border-rose-400'
              }`}
            >
              <div className="relative h-24 sm:h-28 bg-slate-900 flex items-center justify-center overflow-hidden">
                {thumbSrc ? (
                  <img
                    src={thumbSrc}
                    alt={item.caption || item.fileName}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1 text-slate-300 px-2 text-center">
                    {item.kind === 'video' ? (
                      <Film className="w-6 h-6 text-rose-400" aria-hidden="true" />
                    ) : (
                      <Camera className="w-6 h-6 text-sky-300" aria-hidden="true" />
                    )}
                    <span className="text-[10px] truncate max-w-full">{item.fileName}</span>
                  </div>
                )}

                {item.kind === 'video' && (
                  <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35 group-hover:bg-slate-950/20 transition-colors">
                    <span className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-md">
                      <Play className="w-5 h-5 fill-current ml-0.5" aria-hidden="true" />
                    </span>
                  </span>
                )}

                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-950/80 text-white text-[10px] font-bold inline-flex items-center gap-1">
                  {item.kind === 'video' ? (
                    <>
                      <Film className="w-2.5 h-2.5 text-rose-300" aria-hidden="true" />
                      Video {formatVideoDuration(item.durationSec)}
                    </>
                  ) : (
                    <>
                      <Camera className="w-2.5 h-2.5 text-sky-300" aria-hidden="true" />
                      Foto
                    </>
                  )}
                </span>
              </div>

              <div className="px-2.5 py-2">
                <p
                  className={`text-[11px] font-semibold leading-snug line-clamp-2 ${
                    darkSurface ? 'text-slate-100' : 'text-slate-800'
                  }`}
                >
                  {item.caption || item.fileName}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <>
      <div
        className={`rounded-xl border p-3.5 space-y-3 ${
          isDark
            ? 'bg-rose-950/55 border-rose-400/40 text-white'
            : 'bg-rose-50/80 border-rose-200 text-rose-950'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${isDark ? 'text-rose-300' : 'text-rose-600'}`}
              aria-hidden="true"
            />
            <span className="text-xs font-bold leading-snug">
              Preparación de emergencia · Qué llevar y evidencia previa
            </span>
          </div>
          <span
            className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
              isDark
                ? 'bg-rose-500/30 text-rose-100 border border-rose-400/40'
                : 'bg-white text-rose-800 border border-rose-200'
            }`}
          >
            {summary.badgeText}
          </span>
        </div>

        {/* Admin Suggestions Callout */}
        {summary.hasSuggestions && (
          <div
            className={`rounded-xl p-3 text-xs space-y-1 ${
              isDark
                ? 'bg-amber-400/15 border border-amber-300/40 text-amber-50'
                : 'bg-amber-50 border border-amber-200 text-amber-950'
            }`}
          >
            <p
              className={`font-bold inline-flex items-center gap-1.5 ${
                isDark ? 'text-amber-200' : 'text-amber-900'
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Sugerencias del administrador
              {briefing.updatedByName ? ` (${briefing.updatedByName})` : ''}:
            </p>
            <p className="whitespace-pre-wrap leading-relaxed">{briefing.adminSuggestions}</p>
          </div>
        )}

        {/* Media Gallery (inline or compact button) */}
        {briefing.media.length > 0 &&
          (compact ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 overflow-x-auto">
                {briefing.media.slice(0, 3).map((item) => {
                  const thumb =
                    item.kind === 'photo'
                      ? item.dataUrl || item.thumbnailDataUrl
                      : item.thumbnailDataUrl;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleOpenMedia(item)}
                      aria-label={`Ver ${item.kind === 'video' ? 'video' : 'foto'} ${item.fileName}`}
                      className="relative w-14 h-12 rounded-lg overflow-hidden border border-rose-300/70 bg-slate-900 shrink-0 cursor-pointer flex items-center justify-center"
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={item.caption || item.fileName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-5 h-5 text-rose-300" aria-hidden="true" />
                      )}
                      {item.kind === 'video' && (
                        <span className="absolute inset-0 bg-slate-950/40 flex items-center justify-center">
                          <Play className="w-4 h-4 text-white fill-current" aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  );
                })}
                {briefing.media.length > 3 && (
                  <span className="text-xs font-bold">+{briefing.media.length - 3}</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSheetOpen(true)}
                className={`min-h-[38px] px-3 py-1.5 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isDark
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-rose-700 hover:bg-rose-800 text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                Ver evidencia ({briefing.media.length})
              </button>
            </div>
          ) : (
            renderMediaGrid(briefing.media, isDark)
          ))}
      </div>

      {/* Full Emergency Briefing Sheet Modal (from compact view) */}
      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Evidencia de emergencia ${orderCode}`}
          className="fixed inset-0 z-[65] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-2xl max-h-[90vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden text-slate-900">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-rose-50/70">
              <div className="min-w-0">
                <p className="text-xs font-bold text-rose-700 font-mono">
                  EMERGENCIA · {orderCode}
                </p>
                <h3 className="text-base font-bold text-slate-900 mt-0.5">
                  {orderTitle || 'Evidencias y sugerencias de preparación'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Cerrar evidencia de emergencia"
                className="min-h-[42px] min-w-[42px] rounded-xl hover:bg-rose-100 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {summary.hasSuggestions && (
                <div className="rounded-xl p-4 bg-amber-50 border border-amber-200 text-amber-950 space-y-1.5">
                  <p className="text-xs font-bold text-amber-900 inline-flex items-center gap-1.5">
                    <MessageSquareText className="w-4 h-4 shrink-0" aria-hidden="true" />
                    Sugerencias del administrador
                    {briefing.updatedByName ? ` · ${briefing.updatedByName}` : ''}
                  </p>
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">
                    {briefing.adminSuggestions}
                  </p>
                </div>
              )}

              {briefing.media.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-700">
                    Fotos y videos adjuntos ({briefing.media.length}) — toca cualquiera para ampliar o reproducir
                  </p>
                  {renderMediaGrid(briefing.media, false)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Individual Photo/Video Lightbox Player */}
      {activeMedia && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Reproductor de evidencia ${activeMedia.media.fileName}`}
          className="fixed inset-0 z-[75] bg-slate-950/90 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh] text-white">
            <div className="px-4 py-3 border-b border-slate-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-rose-300 font-semibold">
                  {activeMedia.media.kind === 'video' ? 'Video de emergencia' : 'Foto de emergencia'} ·{' '}
                  {formatMediaFileSize(activeMedia.media.sizeBytes)}
                  {activeMedia.media.uploadedByName ? ` · Por ${activeMedia.media.uploadedByName}` : ''}
                </p>
                <h4 className="text-sm font-bold text-white truncate mt-0.5">
                  {activeMedia.media.caption || activeMedia.media.fileName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setActiveMedia(null)}
                aria-label="Cerrar reproductor"
                className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-4 flex items-center justify-center bg-black overflow-auto min-h-[280px]">
              {activeMedia.loading ? (
                <p className="text-sm text-slate-300">Descargando evidencia multimedia...</p>
              ) : activeMedia.error || !activeMedia.url ? (
                <p className="text-sm text-rose-300 text-center">
                  {activeMedia.error || 'No se pudo cargar la evidencia.'}
                </p>
              ) : activeMedia.media.kind === 'video' ? (
                <video
                  src={activeMedia.url}
                  controls
                  playsInline
                  autoPlay
                  className="max-h-[72vh] w-full rounded-lg bg-black"
                />
              ) : (
                <img
                  src={activeMedia.url}
                  alt={activeMedia.media.caption || activeMedia.media.fileName}
                  className="max-h-[72vh] w-auto object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
