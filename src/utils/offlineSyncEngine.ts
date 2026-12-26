import type {
  AttendanceLog,
  CompanyTemplateConfig,
  ExpenseRecord,
  FieldExecutionRecord,
  SiteAsset,
  SparePartItem,
  WorkOrder,
} from '../types/logistics';
import { getTemplateForService } from './fieldExecutionEngine';

export type OfflineTaskKind =
  | 'field_report'
  | 'work_order'
  | 'site_asset'
  | 'spare_part'
  | 'attendance_log'
  | 'field_expense';

export type OfflineTaskStatus = 'pending' | 'failed';

export interface OfflineSyncTaskBase {
  id: string;
  companyId: string;
  entityId: string;
  workOrderId?: string;
  label: string;
  createdAt: string;
  updatedAt: string;
  attempts: number;
  status: OfflineTaskStatus;
  lastError?: string;
}

export type OfflineSyncTask =
  | (OfflineSyncTaskBase & {
      kind: 'field_report';
      payload: FieldExecutionRecord;
    })
  | (OfflineSyncTaskBase & {
      kind: 'work_order';
      payload: WorkOrder;
    })
  | (OfflineSyncTaskBase & {
      kind: 'site_asset';
      payload: SiteAsset;
    })
  | (OfflineSyncTaskBase & {
      kind: 'spare_part';
      payload: SparePartItem;
    })
  | (OfflineSyncTaskBase & {
      kind: 'attendance_log';
      payload: AttendanceLog;
    })
  | (OfflineSyncTaskBase & {
      kind: 'field_expense';
      payload: ExpenseRecord;
    });

export interface LocalFieldDraftRecord {
  key: string;
  companyId: string;
  workOrderId: string;
  savedAt: string;
  record: FieldExecutionRecord;
}

export interface PendingSyncSummary {
  total: number;
  failedCount: number;
  fieldReportsCount: number;
  workOrdersCount: number;
  assetsCount: number;
  sparePartsCount: number;
  attendanceCount: number;
  expensesCount: number;
  affectedWorkOrderIds: string[];
}

export type WorkOrderSyncBadgeState =
  | 'synced'
  | 'draft_local'
  | 'pending_sync'
  | 'sync_error';

export interface FieldReportProgressSummary {
  hasStarted: boolean;
  isClosed: boolean;
  otFolio: string;
  sheetsCount: number;
  checkedItems: number;
  totalItems: number;
  photosAttached: number;
  requiredPhotos: number;
  findingsCount: number;
  hasSupervisorSig: boolean;
  hasClientSigOrReason: boolean;
  completionPercent: number;
  statusLabel: string;
}

export function buildOfflineDraftKey(companyId: string, workOrderId: string): string {
  return `${companyId}::${workOrderId}`;
}

export function buildOfflineTaskId(
  companyId: string,
  kind: OfflineTaskKind,
  entityId: string
): string {
  return `${companyId}::${kind}::${entityId}`;
}

/**
 * Enqueues an offline mutation idempotently: repeated updates to the same
 * (companyId, kind, entityId) coalesce into a single latest task so syncing
 * never replays stale intermediate edits.
 */
export function enqueueOfflineTask(
  queue: OfflineSyncTask[],
  input:
    | {
        companyId: string;
        kind: 'field_report';
        entityId: string;
        workOrderId: string;
        label: string;
        payload: FieldExecutionRecord;
        nowIso?: string;
      }
    | {
        companyId: string;
        kind: 'work_order';
        entityId: string;
        workOrderId: string;
        label: string;
        payload: WorkOrder;
        nowIso?: string;
      }
    | {
        companyId: string;
        kind: 'site_asset';
        entityId: string;
        workOrderId?: string;
        label: string;
        payload: SiteAsset;
        nowIso?: string;
      }
    | {
        companyId: string;
        kind: 'spare_part';
        entityId: string;
        workOrderId?: string;
        label: string;
        payload: SparePartItem;
        nowIso?: string;
      }
    | {
        companyId: string;
        kind: 'attendance_log';
        entityId: string;
        workOrderId?: string;
        label: string;
        payload: AttendanceLog;
        nowIso?: string;
      }
    | {
        companyId: string;
        kind: 'field_expense';
        entityId: string;
        workOrderId?: string;
        label: string;
        payload: ExpenseRecord;
        nowIso?: string;
      }
): OfflineSyncTask[] {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const id = buildOfflineTaskId(input.companyId, input.kind, input.entityId);
  const existing = queue.find((t) => t.id === id);

  const nextTask: OfflineSyncTask = {
    id,
    companyId: input.companyId,
    kind: input.kind,
    entityId: input.entityId,
    workOrderId: input.workOrderId,
    label: input.label,
    createdAt: existing?.createdAt ?? nowIso,
    updatedAt: nowIso,
    attempts: existing ? existing.attempts : 0,
    status: 'pending',
    lastError: undefined,
    payload: input.payload,
  } as OfflineSyncTask;

  if (!existing) {
    return [...queue, nextTask];
  }
  return queue.map((t) => (t.id === id ? nextTask : t));
}

export function markTaskSynced(queue: OfflineSyncTask[], taskId: string): OfflineSyncTask[] {
  return queue.filter((t) => t.id !== taskId);
}

export function markTaskFailed(
  queue: OfflineSyncTask[],
  taskId: string,
  errorMessage: string,
  nowIso: string = new Date().toISOString()
): OfflineSyncTask[] {
  return queue.map((t) =>
    t.id === taskId
      ? {
          ...t,
          status: 'failed',
          attempts: t.attempts + 1,
          lastError: errorMessage.slice(0, 240),
          updatedAt: nowIso,
        }
      : t
  );
}

/**
 * Returns tasks ordered so dependencies sync cleanly (work orders before field reports,
 * then attendance logs and expenses, oldest first within each priority tier).
 */
export function sortTasksForSync(queue: OfflineSyncTask[]): OfflineSyncTask[] {
  const priority: Record<OfflineTaskKind, number> = {
    work_order: 0,
    field_report: 1,
    site_asset: 2,
    spare_part: 2,
    attendance_log: 3,
    field_expense: 4,
  };
  return [...queue].sort((a, b) => {
    const pDiff = priority[a.kind] - priority[b.kind];
    if (pDiff !== 0) return pDiff;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function summarizePendingSync(
  queue: OfflineSyncTask[],
  companyId?: string
): PendingSyncSummary {
  const scoped = companyId ? queue.filter((t) => t.companyId === companyId) : queue;
  const affectedSet = new Set<string>();
  let failedCount = 0;
  let fieldReportsCount = 0;
  let workOrdersCount = 0;
  let assetsCount = 0;
  let sparePartsCount = 0;
  let attendanceCount = 0;
  let expensesCount = 0;

  for (const task of scoped) {
    if (task.status === 'failed') failedCount += 1;
    if (task.kind === 'field_report') fieldReportsCount += 1;
    else if (task.kind === 'work_order') workOrdersCount += 1;
    else if (task.kind === 'site_asset') assetsCount += 1;
    else if (task.kind === 'spare_part') sparePartsCount += 1;
    else if (task.kind === 'attendance_log') attendanceCount += 1;
    else if (task.kind === 'field_expense') expensesCount += 1;
    if (task.workOrderId) affectedSet.add(task.workOrderId);
  }

  return {
    total: scoped.length,
    failedCount,
    fieldReportsCount,
    workOrdersCount,
    assetsCount,
    sparePartsCount,
    attendanceCount,
    expensesCount,
    affectedWorkOrderIds: Array.from(affectedSet),
  };
}

export function getWorkOrderOfflineState(
  companyId: string,
  workOrderId: string,
  queue: OfflineSyncTask[],
  localDraftKeys: Set<string>
): WorkOrderSyncBadgeState {
  const relatedTasks = queue.filter(
    (t) =>
      t.companyId === companyId &&
      (t.workOrderId === workOrderId || (t.kind === 'work_order' && t.entityId === workOrderId))
  );
  if (relatedTasks.some((t) => t.status === 'failed')) {
    return 'sync_error';
  }
  if (relatedTasks.length > 0) {
    return 'pending_sync';
  }
  if (localDraftKeys.has(buildOfflineDraftKey(companyId, workOrderId))) {
    return 'draft_local';
  }
  return 'synced';
}

/**
 * Merges incoming Firestore field reports with queued unsynced field reports
 * so local offline work is never overwritten by a stale cloud snapshot.
 */
export function mergeFieldReportsWithOfflineQueue(
  remoteReports: FieldExecutionRecord[],
  queue: OfflineSyncTask[],
  companyId: string
): FieldExecutionRecord[] {
  const pendingReports = queue.filter(
    (t): t is Extract<OfflineSyncTask, { kind: 'field_report' }> =>
      t.companyId === companyId && t.kind === 'field_report'
  );
  if (pendingReports.length === 0) return remoteReports;

  const merged = new Map<string, FieldExecutionRecord>();
  for (const r of remoteReports) {
    merged.set(r.id, r);
  }
  for (const task of pendingReports) {
    merged.set(task.payload.id, task.payload);
  }
  return Array.from(merged.values());
}

/**
 * Merges incoming Firestore site assets with queued unsynced asset inspection/spec updates.
 */
export function mergeAssetsWithOfflineQueue(
  remoteAssets: SiteAsset[],
  queue: OfflineSyncTask[],
  companyId: string
): SiteAsset[] {
  const pendingAssets = queue.filter(
    (t): t is Extract<OfflineSyncTask, { kind: 'site_asset' }> =>
      t.companyId === companyId && t.kind === 'site_asset'
  );
  if (pendingAssets.length === 0) return remoteAssets;

  const merged = new Map<string, SiteAsset>();
  for (const a of remoteAssets) {
    merged.set(a.id, a);
  }
  for (const task of pendingAssets) {
    merged.set(task.payload.id, task.payload);
  }
  return Array.from(merged.values());
}

/**
 * Merges incoming Firestore spare parts with queued unsynced field consumption updates.
 */
export function mergeSparePartsWithOfflineQueue(
  remoteParts: SparePartItem[],
  queue: OfflineSyncTask[],
  companyId: string
): SparePartItem[] {
  const pendingParts = queue.filter(
    (t): t is Extract<OfflineSyncTask, { kind: 'spare_part' }> =>
      t.companyId === companyId && t.kind === 'spare_part'
  );
  if (pendingParts.length === 0) return remoteParts;

  const merged = new Map<string, SparePartItem>();
  for (const p of remoteParts) {
    merged.set(p.id, p);
  }
  for (const task of pendingParts) {
    merged.set(task.payload.id, task.payload);
  }
  return Array.from(merged.values());
}

/**
 * Computes field execution completion progress for technician mobile cards.
 */
export function computeFieldReportProgress(
  report: FieldExecutionRecord | undefined,
  templateConfig: CompanyTemplateConfig,
  order: WorkOrder
): FieldReportProgressSummary {
  if (!report) {
    return {
      hasStarted: false,
      isClosed: false,
      otFolio: order.otFolio ?? '',
      sheetsCount: 0,
      checkedItems: 0,
      totalItems: 0,
      photosAttached: order.photos.length,
      requiredPhotos: 0,
      findingsCount: 0,
      hasSupervisorSig: false,
      hasClientSigOrReason: false,
      completionPercent: 0,
      statusLabel: 'Planilla sin iniciar',
    };
  }

  const template = getTemplateForService(templateConfig, report.serviceType);
  const requirePhotoPerItem =
    template.photoMode === 'foto_por_item' && template.requirePhotoPerItem;

  let totalItems = 0;
  let checkedItems = 0;
  let photosAttached = 0;
  let requiredPhotos = 0;
  let findingsCount = 0;

  for (const sheet of report.sheets) {
    for (const item of sheet.items) {
      totalItems += 1;
      if (item.status !== null) checkedItems += 1;
      if (item.status === 'R' || item.status === 'X') findingsCount += 1;
      if (item.photoDataUrl) photosAttached += 1;
      if (requirePhotoPerItem && item.requirePhoto && item.status !== 'NA') {
        requiredPhotos += 1;
      }
    }
  }

  if (report.stagePhotos && report.stagePhotos.length > 0) {
    photosAttached += report.stagePhotos.length;
  }

  const hasSupervisorSig = Boolean(report.supervisorSignature?.signatureDataUrl);
  const hasClientSigOrReason = Boolean(
    report.clientSignaturePrimary?.signatureDataUrl ||
      (report.closedWithoutClientSignature && report.noClientSignatureReason?.trim())
  );
  const isClosed = report.status === 'Cerrado Técnico';

  let completionPercent = 0;
  if (isClosed) {
    completionPercent = 100;
  } else if (totalItems > 0) {
    const itemRatio = checkedItems / totalItems;
    const photoRatio = requiredPhotos > 0 ? Math.min(1, photosAttached / requiredPhotos) : 1;
    const sigBonus = (hasSupervisorSig ? 0.1 : 0) + (hasClientSigOrReason ? 0.1 : 0);
    completionPercent = Math.min(
      99,
      Math.round((itemRatio * 0.55 + photoRatio * 0.25 + sigBonus) * 100)
    );
  } else {
    const lineScore = (report.lineItems?.length ?? 0) > 0 ? 45 : 15;
    const photoScore = photosAttached > 0 ? 30 : 0;
    const sigScore = (hasSupervisorSig ? 12 : 0) + (hasClientSigOrReason ? 12 : 0);
    completionPercent = Math.min(99, lineScore + photoScore + sigScore);
  }

  const statusLabel = isClosed
    ? `OT N° ${report.otFolio} · Cerrada`
    : totalItems > 0
    ? `${checkedItems}/${totalItems} puntos · ${photosAttached} fotos`
    : `${report.lineItems?.length ?? 0} partidas · ${photosAttached} fotos`;

  return {
    hasStarted: true,
    isClosed,
    otFolio: report.otFolio,
    sheetsCount: report.sheets.length,
    checkedItems,
    totalItems,
    photosAttached,
    requiredPhotos,
    findingsCount,
    hasSupervisorSig,
    hasClientSigOrReason,
    completionPercent,
    statusLabel,
  };
}

export interface OfflineSyncConflict {
  entityId: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  reason: 'remote_newer' | 'remote_closed';
  message: string;
}

/**
 * Detects whether applying a queued offline field report would overwrite a newer
 * cloud revision or a report already closed/approved from the office.
 */
export function detectFieldReportConflict(
  localReport: FieldExecutionRecord,
  remoteReport: FieldExecutionRecord | undefined,
  baseUpdatedAt?: string
): OfflineSyncConflict | null {
  if (!remoteReport) return null;
  const remoteMs = Date.parse(remoteReport.updatedAt || '');
  const localMs = Date.parse(localReport.updatedAt || '');
  const baseMs = baseUpdatedAt ? Date.parse(baseUpdatedAt) : NaN;

  if (
    remoteReport.officeReview?.status === 'Aprobado Oficina' &&
    localReport.officeReview?.status !== 'Aprobado Oficina'
  ) {
    return {
      entityId: localReport.id,
      localUpdatedAt: localReport.updatedAt,
      remoteUpdatedAt: remoteReport.updatedAt,
      reason: 'remote_closed',
      message: `La OT ${remoteReport.otFolio} ya fue visada por oficina. Revisa antes de sobrescribir.`,
    };
  }

  if (Number.isFinite(remoteMs) && Number.isFinite(baseMs) && remoteMs > baseMs) {
    return {
      entityId: localReport.id,
      localUpdatedAt: localReport.updatedAt,
      remoteUpdatedAt: remoteReport.updatedAt,
      reason: 'remote_newer',
      message: `Otro usuario modificó la OT ${remoteReport.otFolio} mientras estabas sin conexión.`,
    };
  }

  if (!Number.isFinite(baseMs) && Number.isFinite(remoteMs) && Number.isFinite(localMs) && remoteMs > localMs) {
    return {
      entityId: localReport.id,
      localUpdatedAt: localReport.updatedAt,
      remoteUpdatedAt: remoteReport.updatedAt,
      reason: 'remote_newer',
      message: `Existe una versión más reciente en la nube para la OT ${remoteReport.otFolio}.`,
    };
  }

  return null;
}

