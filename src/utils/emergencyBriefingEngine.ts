import type {
  EmergencyBriefingInfo,
  EmergencyMediaAttachment,
  EmergencyMediaKind,
  ServiceType,
  WorkOrder,
  WorkOrderPriority,
} from '../types/logistics';

/**
 * Limits aligned verbatim with firebase-blueprint.json & firestore.rules
 * so every stored photo or video fits safely under Firestore's 1MB document limit.
 */
export const MAX_EMERGENCY_MEDIA_ITEMS = 8;
export const MAX_EMERGENCY_SUGGESTIONS_LENGTH = 1500;
export const MAX_EMERGENCY_CAPTION_LENGTH = 240;
export const MAX_EMERGENCY_FILENAME_LENGTH = 180;
export const MAX_EMERGENCY_MEDIA_BYTES = 700_000; // ~700 KB raw binary -> <= 960 KB base64 dataUrl
export const MAX_EMERGENCY_MEDIA_DATAURL_CHARS = 960_000;
export const MAX_EMERGENCY_THUMBNAIL_DATAURL_CHARS = 120_000;
export const MAX_RAW_PHOTO_INPUT_BYTES = 12 * 1024 * 1024; // 12 MB raw camera photo before client JPEG compression

export const ALLOWED_EMERGENCY_PHOTO_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_EMERGENCY_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const;

export const QUICK_ADMIN_SUGGESTION_CHIPS: readonly string[] = [
  'Llevar escalera telescópica',
  'Llevar soldadora y discos de corte',
  'Llevar motor y condensador de respaldo',
  'Llevar cerradura / bombín y candado',
  'Llevar EPP trabajo en altura',
  'Coordinar ingreso con jefatura de local',
];

export interface EmergencyMediaValidationResult {
  ok: boolean;
  kind?: EmergencyMediaKind;
  error?: string;
}

export interface EmergencyBriefingSummary {
  hasContent: boolean;
  hasSuggestions: boolean;
  photoCount: number;
  videoCount: number;
  totalMediaCount: number;
  badgeText: string;
}

/**
 * Determines whether a work order qualifies as an emergency where the admin
 * should attach pre-dispatch photos/videos and preparation suggestions for technicians.
 */
export function isEmergencyOrder(
  order: Pick<WorkOrder, 'serviceType' | 'priority'> | { serviceType?: ServiceType; priority?: WorkOrderPriority }
): boolean {
  return order.serviceType === 'correctiva_emergencia' || order.priority === 'Urgente';
}

export function normalizeEmergencyMimeType(mimeType: string, fileName: string): string {
  const lower = (mimeType || '').trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (lower) return lower;
  const ext = fileName.trim().toLowerCase().split('.').pop() ?? '';
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'mp4':
    case 'm4v':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    default:
      return '';
  }
}

/**
 * Validates an incoming photo or video file before reading/compressing it.
 */
export function validateEmergencyMediaFile(file: {
  name: string;
  type: string;
  size: number;
}): EmergencyMediaValidationResult {
  const mime = normalizeEmergencyMimeType(file.type, file.name);
  const isPhoto = (ALLOWED_EMERGENCY_PHOTO_MIMES as readonly string[]).includes(mime);
  const isVideo = (ALLOWED_EMERGENCY_VIDEO_MIMES as readonly string[]).includes(mime);

  if (!isPhoto && !isVideo) {
    return {
      ok: false,
      error:
        'Formato no soportado. Adjunta fotos (JPG, PNG, WebP) o videos cortos (MP4, WebM, MOV).',
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      error: 'El archivo seleccionado está vacío.',
    };
  }

  if (isPhoto) {
    if (file.size > MAX_RAW_PHOTO_INPUT_BYTES) {
      return {
        ok: false,
        error: 'La foto supera los 12 MB. Elige una imagen más liviana.',
      };
    }
    return { ok: true, kind: 'photo' };
  }

  // Video file size guard (Firestore 1MB doc limit -> 700 KB binary cap for cloud sync)
  if (file.size > MAX_EMERGENCY_MEDIA_BYTES) {
    const sizeKb = Math.round(file.size / 1024);
    const maxKb = Math.round(MAX_EMERGENCY_MEDIA_BYTES / 1024);
    return {
      ok: false,
      error: `El video pesa ${sizeKb} KB (máximo ${maxKb} KB para sincronizarlo rápido al teléfono de los técnicos). Recorta el clip a unos segundos o adjunta fotos clave de la falla.`,
    };
  }

  return { ok: true, kind: 'video' };
}

/**
 * Builds a Firestore-safe sanitized copy of EmergencyBriefingInfo.
 * When `stripInlineBinaryWhenDocIdPresent` is true, strips large `dataUrl`
 * from media entries that have a `mediaDocId` stored in the subcollection.
 */
export function sanitizeEmergencyBriefing(
  briefing: EmergencyBriefingInfo | undefined | null,
  options?: { stripInlineBinaryWhenDocIdPresent?: boolean }
): EmergencyBriefingInfo | undefined {
  if (!briefing) return undefined;
  const adminSuggestions = (briefing.adminSuggestions ?? '')
    .trim()
    .slice(0, MAX_EMERGENCY_SUGGESTIONS_LENGTH);

  const rawMedia = Array.isArray(briefing.media) ? briefing.media : [];
  const cleanMedia: EmergencyMediaAttachment[] = [];

  for (const item of rawMedia.slice(0, MAX_EMERGENCY_MEDIA_ITEMS)) {
    if (!item || (item.kind !== 'photo' && item.kind !== 'video')) continue;
    const id = (item.id ?? '').trim().slice(0, 128);
    if (!id) continue;
    const mediaDocId = item.mediaDocId ? item.mediaDocId.trim().slice(0, 128) : undefined;
    const stripBinary = Boolean(options?.stripInlineBinaryWhenDocIdPresent && mediaDocId);

    const entry: EmergencyMediaAttachment = {
      id,
      kind: item.kind,
      fileName: (item.fileName ?? 'evidencia').trim().slice(0, MAX_EMERGENCY_FILENAME_LENGTH) || 'evidencia',
      mimeType: (item.mimeType ?? (item.kind === 'photo' ? 'image/jpeg' : 'video/mp4'))
        .trim()
        .slice(0, 100),
      sizeBytes: Math.max(0, Math.min(MAX_EMERGENCY_MEDIA_BYTES, Math.round(Number(item.sizeBytes) || 0))),
      uploadedAt: (item.uploadedAt ?? new Date().toISOString()).trim().slice(0, 60),
    };

    if (item.caption && item.caption.trim()) {
      entry.caption = item.caption.trim().slice(0, MAX_EMERGENCY_CAPTION_LENGTH);
    }
    if (mediaDocId) {
      entry.mediaDocId = mediaDocId;
    }
    if (!stripBinary && item.dataUrl) {
      entry.dataUrl = item.dataUrl.slice(0, MAX_EMERGENCY_MEDIA_DATAURL_CHARS);
    }
    if (item.thumbnailDataUrl) {
      entry.thumbnailDataUrl = item.thumbnailDataUrl.slice(0, MAX_EMERGENCY_THUMBNAIL_DATAURL_CHARS);
    }
    if (typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec >= 0) {
      entry.durationSec = Math.min(3600, Math.round(item.durationSec));
    }
    if (item.uploadedByName && item.uploadedByName.trim()) {
      entry.uploadedByName = item.uploadedByName.trim().slice(0, 120);
    }

    cleanMedia.push(entry);
  }

  if (!adminSuggestions && cleanMedia.length === 0) {
    return undefined;
  }

  return {
    adminSuggestions,
    media: cleanMedia,
    ...(briefing.updatedAt ? { updatedAt: briefing.updatedAt.trim().slice(0, 60) } : {}),
    ...(briefing.updatedByName ? { updatedByName: briefing.updatedByName.trim().slice(0, 120) } : {}),
  };
}

export function countEmergencyMediaByKind(media: EmergencyMediaAttachment[] | undefined): {
  photoCount: number;
  videoCount: number;
  total: number;
} {
  if (!Array.isArray(media) || media.length === 0) {
    return { photoCount: 0, videoCount: 0, total: 0 };
  }
  let photoCount = 0;
  let videoCount = 0;
  for (const m of media) {
    if (m.kind === 'photo') photoCount += 1;
    else if (m.kind === 'video') videoCount += 1;
  }
  return { photoCount, videoCount, total: photoCount + videoCount };
}

export function summarizeEmergencyBriefing(
  briefing: EmergencyBriefingInfo | undefined | null
): EmergencyBriefingSummary {
  const hasSuggestions = Boolean(briefing?.adminSuggestions && briefing.adminSuggestions.trim().length > 0);
  const { photoCount, videoCount, total } = countEmergencyMediaByKind(briefing?.media);
  const hasContent = hasSuggestions || total > 0;

  const parts: string[] = [];
  if (photoCount > 0) parts.push(`${photoCount} ${photoCount === 1 ? 'foto' : 'fotos'}`);
  if (videoCount > 0) parts.push(`${videoCount} ${videoCount === 1 ? 'video' : 'videos'}`);
  if (hasSuggestions) parts.push('Sugerencia admin');

  return {
    hasContent,
    hasSuggestions,
    photoCount,
    videoCount,
    totalMediaCount: total,
    badgeText: parts.length > 0 ? parts.join(' · ') : 'Sin evidencia previa',
  };
}

export function hasEmergencyBriefing(order: Pick<WorkOrder, 'emergencyBriefing'>): boolean {
  return summarizeEmergencyBriefing(order.emergencyBriefing).hasContent;
}

/**
 * Appends a quick suggestion chip cleanly to the admin suggestions textarea
 * without repeating an already present suggestion.
 */
export function appendQuickSuggestionChip(currentText: string, chip: string): string {
  const trimmedChip = chip.trim();
  if (!trimmedChip) return currentText;
  const trimmedCurrent = currentText.trim();
  if (!trimmedCurrent) return `${trimmedChip}.`;
  if (trimmedCurrent.toLowerCase().includes(trimmedChip.toLowerCase())) {
    return currentText;
  }
  const separator = /[.!?\n]$/.test(trimmedCurrent) ? ' ' : '. ';
  const combined = `${trimmedCurrent}${separator}${trimmedChip}.`;
  return combined.slice(0, MAX_EMERGENCY_SUGGESTIONS_LENGTH);
}

export function formatMediaFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatVideoDuration(durationSec?: number): string {
  if (typeof durationSec !== 'number' || !Number.isFinite(durationSec) || durationSec <= 0) {
    return '';
  }
  const mins = Math.floor(durationSec / 60);
  const secs = Math.round(durationSec % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Client-side helper to read a File as a base64 Data URL.
 */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo seleccionado.'));
      }
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Extracts a lightweight JPEG poster thumbnail and duration from a video dataUrl in browser environments.
 * Returns empty metadata gracefully if the browser cannot decode the codec (e.g. headless environments).
 */
export function extractVideoMetadata(
  videoDataUrl: string
): Promise<{ thumbnailDataUrl?: string; durationSec?: number }> {
  if (typeof document === 'undefined') {
    return Promise.resolve({});
  }
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let settled = false;

    const finish = (result: { thumbnailDataUrl?: string; durationSec?: number }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    const timer = window.setTimeout(() => finish({}), 3000);

    video.onerror = () => finish({});
    video.onloadeddata = () => {
      const durationSec =
        Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined;
      try {
        const w = video.videoWidth || 320;
        const h = video.videoHeight || 180;
        const maxW = 360;
        const scale = w > maxW ? maxW / w : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const thumb = canvas.toDataURL('image/jpeg', 0.65);
          finish({
            thumbnailDataUrl:
              thumb.length <= MAX_EMERGENCY_THUMBNAIL_DATAURL_CHARS ? thumb : undefined,
            durationSec,
          });
          return;
        }
      } catch {
        // Fallback without poster frame
      }
      finish({ durationSec });
    };

    video.src = videoDataUrl;
  });
}

/**
 * Estimates raw byte size from a base64 dataUrl string.
 */
export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((b64.length * 3) / 4);
}
