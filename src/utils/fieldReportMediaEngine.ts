import type { FieldExecutionRecord } from '../types/logistics';

export const MEDIA_REF_PREFIX = 'mediaRef:';
export const MIN_OFFLOAD_DATAURL_CHARS = 4096;
export const MAX_MEDIA_DOC_DATAURL_CHARS = 700_000;
export const SAFE_PARENT_REPORT_BYTES = 750_000;

export type FieldReportMediaKind = 'checklist_item' | 'stage_photo' | 'physical_folio';

export interface FieldReportMediaEntry {
  mediaId: string;
  kind: FieldReportMediaKind;
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
}

export interface OffloadFieldReportMediaResult {
  report: FieldExecutionRecord;
  mediaEntries: FieldReportMediaEntry[];
  parentEstimatedBytes: number;
  offloadedCount: number;
}

export function isMediaRef(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.startsWith(MEDIA_REF_PREFIX);
}

export function makeMediaRef(mediaId: string): string {
  return `${MEDIA_REF_PREFIX}${mediaId}`;
}

export function extractMediaId(value: string): string {
  return value.slice(MEDIA_REF_PREFIX.length);
}

export function isImageDataUrl(value: string | undefined | null): boolean {
  return (
    typeof value === 'string' &&
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(value)
  );
}

function sanitizeIdFragment(raw: string, maxLen = 40): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_');
  const trimmed = cleaned.replace(/^_+|_+$/g, '') || 'x';
  return trimmed.slice(0, maxLen);
}

/**
 * Deterministic short hash (FNV-1a 32-bit hex) so repeated saves of the same
 * unchanged photo reuse the exact same mediaId and skip redundant Firestore writes.
 */
export function computeMediaContentHash(value: string): string {
  let hash = 0x811c9dc5;
  const step = Math.max(1, Math.floor(value.length / 2048));
  for (let i = 0; i < value.length; i += step) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= value.length;
  hash = Math.imul(hash, 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function detectImageMimeType(dataUrl: string): string {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,/i);
  if (match) return match[1].toLowerCase();
  if (/^data:image\/jpg;base64,/i.test(dataUrl)) return 'image/jpeg';
  return 'image/jpeg';
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.max(1, Math.floor((b64Len * 3) / 4));
}

export function estimateJsonBytes(value: unknown): number {
  try {
    const str = JSON.stringify(value);
    // Conservative UTF-8 byte approximation
    return str.length;
  } catch {
    return 0;
  }
}

export function buildMediaDocId(
  kind: FieldReportMediaKind,
  slotKey: string,
  dataUrl: string
): string {
  const prefix = kind === 'checklist_item' ? 'ci' : kind === 'stage_photo' ? 'sp' : 'pf';
  const safeSlot = sanitizeIdFragment(slotKey, 48);
  const hash = computeMediaContentHash(dataUrl);
  return `${prefix}_${safeSlot}_${hash}`.slice(0, 120);
}

/**
 * Extracts large inline base64 photos from a FieldExecutionRecord so the parent
 * Firestore document stays compact and never hits the 1 MiB document size ceiling.
 * Unchanged existing `mediaRef:...` strings are preserved verbatim.
 */
export function offloadFieldReportMedia(
  report: FieldExecutionRecord
): OffloadFieldReportMediaResult {
  const mediaEntries: FieldReportMediaEntry[] = [];
  const seenIds = new Set<string>();

  const registerPhoto = (
    kind: FieldReportMediaKind,
    slotKey: string,
    rawUrl: string
  ): string => {
    if (!rawUrl || isMediaRef(rawUrl) || !isImageDataUrl(rawUrl)) return rawUrl;
    if (rawUrl.length < MIN_OFFLOAD_DATAURL_CHARS) return rawUrl;

    const normalizedDataUrl = rawUrl
      .replace(/^data:image\/jpg;base64,/i, 'data:image/jpeg;base64,')
      .slice(0, MAX_MEDIA_DOC_DATAURL_CHARS);

    const mediaId = buildMediaDocId(kind, slotKey, normalizedDataUrl);
    if (!seenIds.has(mediaId)) {
      seenIds.add(mediaId);
      mediaEntries.push({
        mediaId,
        kind,
        dataUrl: normalizedDataUrl,
        mimeType: detectImageMimeType(normalizedDataUrl),
        sizeBytes: estimateDataUrlBytes(normalizedDataUrl),
      });
    }
    return makeMediaRef(mediaId);
  };

  const nextPhysicalFolioPhotoUrl = report.physicalFolioPhotoUrl
    ? registerPhoto('physical_folio', 'folio', report.physicalFolioPhotoUrl)
    : undefined;

  const nextSheets = (report.sheets ?? []).map((sheet, sIdx) => ({
    ...sheet,
    items: (sheet.items ?? []).map((item, iIdx) => {
      if (!item.photoDataUrl) return item;
      const nextUrl = registerPhoto(
        'checklist_item',
        `${sheet.id || sIdx}_${item.itemId || iIdx}`,
        item.photoDataUrl
      );
      return nextUrl === item.photoDataUrl ? item : { ...item, photoDataUrl: nextUrl };
    }),
  }));

  const nextStagePhotos = (report.stagePhotos ?? []).map((photo, pIdx) => {
    if (!photo.imageUrl) return photo;
    const nextUrl = registerPhoto(
      'stage_photo',
      photo.id || `stage_${pIdx}`,
      photo.imageUrl
    );
    return nextUrl === photo.imageUrl ? photo : { ...photo, imageUrl: nextUrl };
  });

  const nextReport: FieldExecutionRecord = {
    ...report,
    physicalFolioPhotoUrl: nextPhysicalFolioPhotoUrl,
    sheets: nextSheets,
    stagePhotos: nextStagePhotos,
  };

  return {
    report: nextReport,
    mediaEntries,
    parentEstimatedBytes: estimateJsonBytes(nextReport),
    offloadedCount: mediaEntries.length,
  };
}

/**
 * Returns every unique mediaId referenced inside a FieldExecutionRecord.
 */
export function collectFieldReportMediaRefs(report: FieldExecutionRecord): string[] {
  const refs = new Set<string>();
  if (report.physicalFolioPhotoUrl && isMediaRef(report.physicalFolioPhotoUrl)) {
    refs.add(extractMediaId(report.physicalFolioPhotoUrl));
  }
  for (const sheet of report.sheets ?? []) {
    for (const item of sheet.items ?? []) {
      if (item.photoDataUrl && isMediaRef(item.photoDataUrl)) {
        refs.add(extractMediaId(item.photoDataUrl));
      }
    }
  }
  for (const photo of report.stagePhotos ?? []) {
    if (photo.imageUrl && isMediaRef(photo.imageUrl)) {
      refs.add(extractMediaId(photo.imageUrl));
    }
  }
  return Array.from(refs);
}

/**
 * Replaces `mediaRef:<id>` tokens inside a FieldExecutionRecord with resolved
 * data URLs from a lookup map. Any unresolved ref is kept untouched so a retry
 * can hydrate it once connectivity returns.
 */
export function hydrateFieldReportMedia(
  report: FieldExecutionRecord,
  mediaMap: ReadonlyMap<string, string>
): { report: FieldExecutionRecord; changed: boolean } {
  let changed = false;

  const resolve = (val: string | undefined): string | undefined => {
    if (!val || !isMediaRef(val)) return val;
    const resolved = mediaMap.get(extractMediaId(val));
    if (resolved) {
      changed = true;
      return resolved;
    }
    return val;
  };

  const physicalFolioPhotoUrl = resolve(report.physicalFolioPhotoUrl);

  const sheets = (report.sheets ?? []).map((sheet) => {
    let sheetChanged = false;
    const items = (sheet.items ?? []).map((item) => {
      if (!isMediaRef(item.photoDataUrl)) return item;
      const nextUrl = resolve(item.photoDataUrl);
      if (nextUrl !== item.photoDataUrl) {
        sheetChanged = true;
        return { ...item, photoDataUrl: nextUrl };
      }
      return item;
    });
    return sheetChanged ? { ...sheet, items } : sheet;
  });

  const stagePhotos = (report.stagePhotos ?? []).map((photo) => {
    if (!isMediaRef(photo.imageUrl)) return photo;
    const nextUrl = resolve(photo.imageUrl) ?? photo.imageUrl;
    return nextUrl !== photo.imageUrl ? { ...photo, imageUrl: nextUrl } : photo;
  });

  if (!changed) {
    return { report, changed: false };
  }

  return {
    report: {
      ...report,
      physicalFolioPhotoUrl,
      sheets,
      stagePhotos,
    },
    changed: true,
  };
}
