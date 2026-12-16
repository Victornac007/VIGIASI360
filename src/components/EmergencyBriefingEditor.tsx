import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Film,
  MessageSquarePlus,
  Play,
  Trash2,
  X,
} from 'lucide-react';
import type { EmergencyBriefingInfo, EmergencyMediaAttachment } from '../types/logistics';
import { compressFieldPhotoFile } from '../utils/fieldExecutionEngine';
import {
  appendQuickSuggestionChip,
  estimateDataUrlBytes,
  extractVideoMetadata,
  formatMediaFileSize,
  formatVideoDuration,
  MAX_EMERGENCY_CAPTION_LENGTH,
  MAX_EMERGENCY_MEDIA_BYTES,
  MAX_EMERGENCY_MEDIA_ITEMS,
  MAX_EMERGENCY_SUGGESTIONS_LENGTH,
  normalizeEmergencyMimeType,
  QUICK_ADMIN_SUGGESTION_CHIPS,
  readFileAsDataUrl,
  validateEmergencyMediaFile,
} from '../utils/emergencyBriefingEngine';

interface EmergencyBriefingEditorProps {
  value: EmergencyBriefingInfo;
  onChange: (next: EmergencyBriefingInfo) => void;
  uploaderName?: string;
  /** When provided, renders an explicit Save button (for editing existing orders) */
  onSave?: (briefing: EmergencyBriefingInfo) => void;
  saveLabel?: string;
  onResolveMediaDataUrl?: (media: EmergencyMediaAttachment) => Promise<string | null>;
}

export const EmergencyBriefingEditor: React.FC<EmergencyBriefingEditorProps> = ({
  value,
  onChange,
  uploaderName = 'Administrador',
  onSave,
  saveLabel = 'Guardar evidencias y sugerencias',
  onResolveMediaDataUrl,
}) => {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const [processingKind, setProcessingKind] = useState<'photo' | 'video' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<{
    media: EmergencyMediaAttachment;
    resolvedUrl: string | null;
    loading: boolean;
  } | null>(null);

  const mediaList = value.media ?? [];
  const remainingSlots = Math.max(0, MAX_EMERGENCY_MEDIA_ITEMS - mediaList.length);

  const handleFilesSelected = async (
    files: FileList | null,
    expectedKind: 'photo' | 'video'
  ) => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setSavedNotice(null);

    if (remainingSlots <= 0) {
      setErrorMsg(`Máximo ${MAX_EMERGENCY_MEDIA_ITEMS} archivos de evidencia por emergencia.`);
      return;
    }

    setProcessingKind(expectedKind);
    const added: EmergencyMediaAttachment[] = [];
    const errors: string[] = [];

    const selected = Array.from(files).slice(0, remainingSlots);
    for (const file of selected) {
      const check = validateEmergencyMediaFile({
        name: file.name,
        type: file.type,
        size: file.size,
      });
      if (!check.ok || !check.kind) {
        errors.push(`${file.name}: ${check.error ?? 'Archivo inválido.'}`);
        continue;
      }

      try {
        const mediaId = `em-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        if (check.kind === 'photo') {
          let compressedUrl = '';
          try {
            compressedUrl = await compressFieldPhotoFile(file, 1200, 0.78);
          } catch {
            compressedUrl = await readFileAsDataUrl(file);
          }
          const estimatedBytes = estimateDataUrlBytes(compressedUrl);
          if (estimatedBytes > MAX_EMERGENCY_MEDIA_BYTES) {
            // Re-compress more aggressively if still large
            try {
              compressedUrl = await compressFieldPhotoFile(file, 880, 0.65);
            } catch {
              // Keep existing if canvas unavailable
            }
          }
          const finalBytes = Math.min(
            MAX_EMERGENCY_MEDIA_BYTES,
            Math.max(1, estimateDataUrlBytes(compressedUrl))
          );
          added.push({
            id: mediaId,
            mediaDocId: mediaId,
            kind: 'photo',
            fileName: file.name.slice(0, 180),
            mimeType: compressedUrl.startsWith('data:image/png')
              ? 'image/png'
              : compressedUrl.startsWith('data:image/webp')
              ? 'image/webp'
              : 'image/jpeg',
            sizeBytes: finalBytes,
            caption: '',
            dataUrl: compressedUrl,
            uploadedAt: new Date().toISOString(),
            uploadedByName: uploaderName,
          });
        } else {
          const videoDataUrl = await readFileAsDataUrl(file);
          const meta = await extractVideoMetadata(videoDataUrl);
          const mimeType = normalizeEmergencyMimeType(file.type, file.name) || 'video/mp4';
          added.push({
            id: mediaId,
            mediaDocId: mediaId,
            kind: 'video',
            fileName: file.name.slice(0, 180),
            mimeType,
            sizeBytes: Math.min(MAX_EMERGENCY_MEDIA_BYTES, Math.max(1, file.size)),
            caption: '',
            dataUrl: videoDataUrl,
            thumbnailDataUrl: meta.thumbnailDataUrl,
            durationSec: meta.durationSec,
            uploadedAt: new Date().toISOString(),
            uploadedByName: uploaderName,
          });
        }
      } catch {
        errors.push(`No se pudo procesar "${file.name}".`);
      }
    }

    if (added.length > 0) {
      onChange({
        ...value,
        media: [...mediaList, ...added],
        updatedAt: new Date().toISOString(),
        updatedByName: uploaderName,
      });
    }
    if (errors.length > 0) {
      setErrorMsg(errors.join(' '));
    }
    setProcessingKind(null);
  };

  const handleRemoveMedia = (id: string) => {
    setSavedNotice(null);
    onChange({
      ...value,
      media: mediaList.filter((m) => m.id !== id),
      updatedAt: new Date().toISOString(),
      updatedByName: uploaderName,
    });
  };

  const handleCaptionChange = (id: string, caption: string) => {
    setSavedNotice(null);
    onChange({
      ...value,
      media: mediaList.map((m) =>
        m.id === id ? { ...m, caption: caption.slice(0, MAX_EMERGENCY_CAPTION_LENGTH) } : m
      ),
      updatedAt: new Date().toISOString(),
      updatedByName: uploaderName,
    });
  };

  const handleSuggestionsChange = (nextSuggestions: string) => {
    setSavedNotice(null);
    onChange({
      ...value,
      adminSuggestions: nextSuggestions.slice(0, MAX_EMERGENCY_SUGGESTIONS_LENGTH),
      updatedAt: new Date().toISOString(),
      updatedByName: uploaderName,
    });
  };

  const handleAddQuickChip = (chip: string) => {
    handleSuggestionsChange(appendQuickSuggestionChip(value.adminSuggestions, chip));
  };

  const handleOpenPreview = async (media: EmergencyMediaAttachment) => {
    if (media.dataUrl) {
      setPreviewItem({ media, resolvedUrl: media.dataUrl, loading: false });
      return;
    }
    if (!onResolveMediaDataUrl) {
      setPreviewItem({ media, resolvedUrl: media.thumbnailDataUrl ?? null, loading: false });
      return;
    }
    setPreviewItem({ media, resolvedUrl: null, loading: true });
    try {
      const url = await onResolveMediaDataUrl(media);
      setPreviewItem({ media, resolvedUrl: url, loading: false });
    } catch {
      setPreviewItem({ media, resolvedUrl: null, loading: false });
    }
  };

  const handleSaveClick = () => {
    if (!onSave) return;
    const payload: EmergencyBriefingInfo = {
      ...value,
      updatedAt: new Date().toISOString(),
      updatedByName: uploaderName,
    };
    onSave(payload);
    setSavedNotice('Evidencias y sugerencias guardadas y visibles para los técnicos asignados.');
  };

  return (
    <section
      aria-label="Evidencia de emergencia y sugerencias del administrador"
      className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 space-y-4"
    >
      <div className="flex items-start gap-2.5">
        <span className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-rose-950">
            Evidencia de emergencia (fotos y videos) + sugerencias para técnicos
          </h3>
          <p className="text-xs text-rose-900/90 mt-0.5 leading-snug">
            Los técnicos asignados verán estas fotos, videos y tus comentarios antes de salir a terreno para llevar las herramientas y repuestos exactos.
          </p>
        </div>
      </div>

      {/* Upload buttons */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800">
            1. Fotos y videos del trabajo a realizar ({mediaList.length}/{MAX_EMERGENCY_MEDIA_ITEMS})
          </span>
          <span className="text-[11px] text-slate-600">
            Fotos JPG/PNG/WebP · Videos cortos MP4/WebM (máx. 700 KB)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={processingKind !== null || remainingSlots <= 0}
            onClick={() => photoInputRef.current?.click()}
            className="min-h-[46px] px-4 py-2.5 bg-white hover:bg-rose-100/70 disabled:opacity-50 border border-rose-300 text-rose-950 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Camera className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            <span>{processingKind === 'photo' ? 'Procesando foto...' : 'Adjuntar fotos de emergencia'}</span>
          </button>

          <button
            type="button"
            disabled={processingKind !== null || remainingSlots <= 0}
            onClick={() => videoInputRef.current?.click()}
            className="min-h-[46px] px-4 py-2.5 bg-white hover:bg-rose-100/70 disabled:opacity-50 border border-rose-300 text-rose-950 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Film className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            <span>{processingKind === 'video' ? 'Procesando video...' : 'Adjuntar video de emergencia'}</span>
          </button>
        </div>

        <input
          ref={photoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          aria-label="Seleccionar fotos de emergencia"
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, 'photo');
            e.target.value = '';
          }}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          aria-label="Seleccionar video de emergencia"
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files, 'video');
            e.target.value = '';
          }}
        />

        {errorMsg && (
          <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {errorMsg}
          </p>
        )}

        {/* Attached media thumbnails + caption inputs */}
        {mediaList.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {mediaList.map((item) => {
              const thumbSrc =
                item.kind === 'photo'
                  ? item.dataUrl || item.thumbnailDataUrl
                  : item.thumbnailDataUrl;

              return (
                <div
                  key={item.id}
                  className="bg-white border border-rose-200 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="relative h-32 bg-slate-900 flex items-center justify-center overflow-hidden">
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt={item.caption || item.fileName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-200 gap-1 px-3 text-center">
                        {item.kind === 'video' ? (
                          <Film className="w-7 h-7 text-rose-400" aria-hidden="true" />
                        ) : (
                          <Camera className="w-7 h-7 text-slate-300" aria-hidden="true" />
                        )}
                        <span className="text-[11px] font-medium truncate max-w-full">
                          {item.fileName}
                        </span>
                      </div>
                    )}

                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-950/80 text-white inline-flex items-center gap-1">
                      {item.kind === 'video' ? (
                        <>
                          <Film className="w-3 h-3 text-rose-300" aria-hidden="true" />
                          Video {formatVideoDuration(item.durationSec)}
                        </>
                      ) : (
                        <>
                          <Camera className="w-3 h-3 text-sky-300" aria-hidden="true" />
                          Foto
                        </>
                      )}
                      <span className="opacity-75">· {formatMediaFileSize(item.sizeBytes)}</span>
                    </span>

                    <div className="absolute top-2 right-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleOpenPreview(item)}
                        aria-label={`Ver ${item.fileName}`}
                        className="min-h-[30px] px-2 py-1 rounded-lg bg-slate-950/80 hover:bg-slate-900 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" aria-hidden="true" />
                        Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveMedia(item.id)}
                        aria-label={`Quitar ${item.fileName}`}
                        className="min-h-[30px] min-w-[30px] rounded-lg bg-red-600 hover:bg-red-700 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="p-2.5 space-y-1.5">
                    <p className="text-[11px] font-mono text-slate-500 truncate">{item.fileName}</p>
                    <input
                      type="text"
                      value={item.caption ?? ''}
                      onChange={(e) => handleCaptionChange(item.id, e.target.value)}
                      placeholder="Nota breve (ej. motor trabado en lado norte)..."
                      aria-label={`Nota para ${item.fileName}`}
                      className="w-full min-h-[36px] px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Admin Suggestions Box */}
      <div className="space-y-2 pt-2 border-t border-rose-200/80">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="emergency-admin-suggestions"
            className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
          >
            <MessageSquarePlus className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
            2. Casilla de sugerencias del administrador (opcional)
          </label>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
            {(value.adminSuggestions ?? '').length}/{MAX_EMERGENCY_SUGGESTIONS_LENGTH}
          </span>
        </div>

        <textarea
          id="emergency-admin-suggestions"
          rows={3}
          value={value.adminSuggestions ?? ''}
          onChange={(e) => handleSuggestionsChange(e.target.value)}
          placeholder="Ej. Llevar escalera telescópica de 4m, motor de respaldo, soldadora y juego de cerraduras. Ingresar por portón de carga y avisar al jefe de seguridad..."
          className="w-full px-3.5 py-2.5 text-sm bg-white border border-rose-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-600"
        />

        {/* 1-click quick suggestions */}
        <div className="space-y-1">
          <span className="block text-[11px] font-semibold text-slate-600">
            Agregar sugerencia rápida con un clic:
          </span>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_ADMIN_SUGGESTION_CHIPS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => handleAddQuickChip(chip)}
                className="min-h-[32px] px-2.5 py-1 text-xs font-medium bg-white hover:bg-rose-100 border border-rose-200 text-rose-950 rounded-lg transition-colors cursor-pointer"
              >
                + {chip}
              </button>
            ))}
          </div>
        </div>
      </div>

      {savedNotice && (
        <div
          role="status"
          className="flex items-center gap-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      )}

      {onSave && (
        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={handleSaveClick}
            className="min-h-[44px] px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer shadow-xs"
          >
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            {saveLabel}
          </button>
        </div>
      )}

      {/* Lightbox preview */}
      {previewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Vista previa de ${previewItem.media.fileName}`}
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3 text-white">
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">{previewItem.media.fileName}</p>
                {previewItem.media.caption && (
                  <p className="text-xs text-slate-300 truncate">{previewItem.media.caption}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Cerrar vista previa"
                className="min-h-[40px] min-w-[40px] rounded-xl hover:bg-slate-800 flex items-center justify-center text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="p-4 flex items-center justify-center bg-black overflow-auto min-h-[260px]">
              {previewItem.loading ? (
                <p className="text-sm text-slate-300">Cargando archivo...</p>
              ) : !previewItem.resolvedUrl ? (
                <p className="text-sm text-slate-300">No se encontró el contenido del archivo.</p>
              ) : previewItem.media.kind === 'video' ? (
                <video
                  src={previewItem.resolvedUrl}
                  controls
                  playsInline
                  autoPlay
                  className="max-h-[70vh] w-full rounded-lg bg-black"
                />
              ) : (
                <img
                  src={previewItem.resolvedUrl}
                  alt={previewItem.media.caption || previewItem.media.fileName}
                  className="max-h-[70vh] w-auto object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
