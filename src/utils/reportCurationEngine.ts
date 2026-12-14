import type {
  ChecklistItemStatus,
  DigitalSignatureRecord,
  FieldExecutionRecord,
  OfficeReviewStatus,
} from '../types/logistics';

export const RECOMMENDED_COLLAGE_MIN_PHOTOS = 6;

export interface CollageCandidate {
  id: string;
  source: 'checklist' | 'stage';
  sheetId?: string;
  sheetLabel: string;
  itemNumber?: number;
  badgeLabel: string;
  title: string;
  status?: ChecklistItemStatus;
  stage?: 'Antes' | 'Durante' | 'Después';
  isFinding: boolean;
  priorityRank: number; // lower = higher priority (0 = X damaged, 1 = R repair, 2 = stage photo, 3 = OK)
  imageUrl: string;
  note?: string;
}

export interface ResolvedCollageSelection {
  allCandidates: CollageCandidate[];
  selectedIds: string[];
  selectedCandidates: CollageCandidate[];
  isCustomSelection: boolean;
  recommendedMinimum: number;
  meetsRecommendedMinimum: boolean;
}

/**
 * Extracts every photographic evidence record attached to a field execution
 * (both 22-point preventive checklist photos and Antes/Durante/Después stage photos)
 * into a single normalized candidate list for admin collage curation.
 */
export function buildCollageCandidates(record: FieldExecutionRecord): CollageCandidate[] {
  const candidates: CollageCandidate[] = [];

  for (const sheet of record.sheets) {
    sheet.items.forEach((item, idx) => {
      if (!item.photoDataUrl) return;
      const status = item.status ?? 'OK';
      const isFinding = status === 'X' || status === 'R';
      const priorityRank = status === 'X' ? 0 : status === 'R' ? 1 : 3;
      candidates.push({
        id: `${sheet.id}-${item.itemId}`,
        source: 'checklist',
        sheetId: sheet.id,
        sheetLabel: sheet.curtainLabel,
        itemNumber: idx + 1,
        badgeLabel: `#${idx + 1} · ${sheet.curtainLabel}`,
        title: item.label,
        status,
        isFinding,
        priorityRank,
        imageUrl: item.photoDataUrl,
        note: item.note,
      });
    });
  }

  for (const ph of record.stagePhotos ?? []) {
    if (!ph.imageUrl) continue;
    candidates.push({
      id: `stage-${ph.id}`,
      source: 'stage',
      sheetLabel: `Etapa ${ph.stage}`,
      badgeLabel: `${ph.stage} · ${ph.timestamp}`,
      title: ph.caption || `Evidencia ${ph.stage}`,
      stage: ph.stage,
      isFinding: false,
      priorityRank: 2,
      imageUrl: ph.imageUrl,
      note: ph.author ? `Registrado por ${ph.author}` : undefined,
    });
  }

  return candidates;
}

/**
 * Smart 1-click recommendation for the Admin collage selector:
 * 1) Includes all critical (X) and repair (R) findings first so defects are never omitted.
 * 2) Distributes remaining picks evenly across curtains (round-robin) and stage photos.
 * 3) Fills up to `targetCount` (default 6, or all candidates if fewer than 6 exist).
 */
export function suggestTopCollagePhotoIds(
  candidates: CollageCandidate[],
  targetCount: number = RECOMMENDED_COLLAGE_MIN_PHOTOS
): string[] {
  if (candidates.length <= targetCount) {
    return candidates.map((c) => c.id);
  }

  const chosen: string[] = [];
  const chosenSet = new Set<string>();

  const pushUnique = (id: string) => {
    if (chosenSet.has(id) || chosen.length >= targetCount) return;
    chosenSet.add(id);
    chosen.push(id);
  };

  // Priority 1: Critical X findings, then R findings
  for (const cand of candidates.filter((c) => c.status === 'X')) {
    pushUnique(cand.id);
  }
  for (const cand of candidates.filter((c) => c.status === 'R')) {
    pushUnique(cand.id);
  }

  // Priority 2: Stage photos (Antes / Durante / Después)
  for (const cand of candidates.filter((c) => c.source === 'stage')) {
    pushUnique(cand.id);
  }

  // Priority 3: Round-robin across distinct curtains so every curtain gets represented
  const bySheet = new Map<string, CollageCandidate[]>();
  for (const cand of candidates) {
    if (chosenSet.has(cand.id)) continue;
    const key = cand.sheetId ?? '__stage__';
    const bucket = bySheet.get(key) ?? [];
    bucket.push(cand);
    bySheet.set(key, bucket);
  }

  let addedInRound = true;
  while (chosen.length < targetCount && addedInRound) {
    addedInRound = false;
    for (const bucket of bySheet.values()) {
      const next = bucket.shift();
      if (next) {
        pushUnique(next.id);
        addedInRound = true;
        if (chosen.length >= targetCount) break;
      }
    }
  }

  // Keep natural report order for readability
  const orderMap = new Map(candidates.map((c, idx) => [c.id, idx]));
  return chosen.sort((a, b) => (orderMap.get(a) ?? 0) - (orderMap.get(b) ?? 0));
}

/**
 * Resolves the active collage photo list for PDF / email rendering.
 * If the administrator has explicitly curated `selectedCollagePhotoIds`, honors that exact selection
 * (filtering out stale IDs if a photo was removed). Otherwise defaults to all available photos.
 */
export function resolveSelectedCollagePhotos(
  record: FieldExecutionRecord
): ResolvedCollageSelection {
  const allCandidates = buildCollageCandidates(record);
  const candidateById = new Map(allCandidates.map((c) => [c.id, c]));
  const recommendedMinimum = Math.min(RECOMMENDED_COLLAGE_MIN_PHOTOS, allCandidates.length);

  const hasExplicitSelection = Array.isArray(record.selectedCollagePhotoIds);
  const validSelectedIds = hasExplicitSelection
    ? record.selectedCollagePhotoIds!.filter((id) => candidateById.has(id))
    : allCandidates.map((c) => c.id);

  const selectedCandidates = validSelectedIds
    .map((id) => candidateById.get(id))
    .filter((c): c is CollageCandidate => Boolean(c));

  return {
    allCandidates,
    selectedIds: validSelectedIds,
    selectedCandidates,
    isCustomSelection: hasExplicitSelection,
    recommendedMinimum,
    meetsRecommendedMinimum: selectedCandidates.length >= recommendedMinimum,
  };
}

/**
 * Toggles a single photo ID inside a curated collage selection, keeping candidates in report order.
 */
export function toggleCollagePhotoSelection(
  currentSelectedIds: string[],
  photoId: string,
  allCandidates: CollageCandidate[]
): string[] {
  const exists = currentSelectedIds.includes(photoId);
  const nextSet = new Set(currentSelectedIds);
  if (exists) {
    nextSet.delete(photoId);
  } else {
    nextSet.add(photoId);
  }
  return allCandidates.filter((c) => nextSet.has(c.id)).map((c) => c.id);
}

export interface OfficeApprovalInput {
  status: OfficeReviewStatus;
  reviewerUid: string;
  reviewerName: string;
  reviewerRut?: string;
  reviewerRole: string;
  notes?: string;
  updatedRecommendations?: string;
  officeSignatureDataUrl?: string;
  nowIso?: string;
}

/**
 * Applies office supervisor/admin review and optional digital signature from the office
 * onto a FieldExecutionRecord without mutating the original object.
 */
export function applyOfficeApproval(
  record: FieldExecutionRecord,
  input: OfficeApprovalInput
): FieldExecutionRecord {
  const nowIso = input.nowIso ?? new Date().toISOString();

  let supervisorSignature: DigitalSignatureRecord | undefined = record.supervisorSignature;
  if (input.officeSignatureDataUrl) {
    supervisorSignature = {
      signerName: input.reviewerName.trim() || 'Supervisor AC MONTELEC',
      signerRut: input.reviewerRut?.trim() || undefined,
      signerRole: input.reviewerRole.trim() || 'Supervisor Técnico (Oficina)',
      signatureDataUrl: input.officeSignatureDataUrl,
      signedAt: nowIso,
    };
  }

  return {
    ...record,
    recommendations:
      input.updatedRecommendations !== undefined
        ? input.updatedRecommendations
        : record.recommendations,
    supervisorSignature,
    officeReview: {
      status: input.status,
      reviewedByUid: input.reviewerUid,
      reviewedByName: input.reviewerName.trim(),
      reviewedByRut: input.reviewerRut?.trim() || undefined,
      reviewedByRole: input.reviewerRole.trim(),
      reviewedAt: nowIso,
      notes: input.notes?.trim() || undefined,
      signedFromOffice: Boolean(input.officeSignatureDataUrl || supervisorSignature?.signatureDataUrl),
    },
    updatedAt: nowIso,
  };
}
