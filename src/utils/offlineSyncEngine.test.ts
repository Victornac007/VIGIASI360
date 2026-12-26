import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOfflineDraftKey,
  computeFieldReportProgress,
  detectFieldReportConflict,
  enqueueOfflineTask,
  getWorkOrderOfflineState,
  markTaskFailed,
  markTaskSynced,
  mergeFieldReportsWithOfflineQueue,
  sortTasksForSync,
  summarizePendingSync,
  type OfflineSyncTask,
} from './offlineSyncEngine.ts';
import { AC_MONTELEC_STATE } from '../data/seedData.ts';
import { createDefaultCompanyTemplateConfig } from './montelecConfigEngine.ts';

const templateConfig = createDefaultCompanyTemplateConfig('emp_ac_montelec');
const sampleOrder = AC_MONTELEC_STATE.workOrders[0];
const sampleReport = AC_MONTELEC_STATE.fieldReports[0];

test('enqueueOfflineTask coalesces duplicate updates to the same entity idempotently', () => {
  let queue: OfflineSyncTask[] = [];
  queue = enqueueOfflineTask(queue, {
    companyId: 'emp_ac_montelec',
    kind: 'field_report',
    entityId: sampleReport.id,
    workOrderId: sampleReport.workOrderId,
    label: 'OT N° 09367 (borrador 1)',
    payload: { ...sampleReport, status: 'En Ejecución' },
    nowIso: '2026-12-03T10:00:00Z',
  });
  queue = enqueueOfflineTask(queue, {
    companyId: 'emp_ac_montelec',
    kind: 'field_report',
    entityId: sampleReport.id,
    workOrderId: sampleReport.workOrderId,
    label: 'OT N° 09367 (cerrado)',
    payload: { ...sampleReport, status: 'Cerrado Técnico' },
    nowIso: '2026-12-03T10:20:00Z',
  });

  assert.equal(queue.length, 1);
  assert.equal(queue[0].createdAt, '2026-12-03T10:00:00Z');
  assert.equal(queue[0].updatedAt, '2026-12-03T10:20:00Z');
  assert.equal(queue[0].kind === 'field_report' && queue[0].payload.status, 'Cerrado Técnico');
});

test('sortTasksForSync orders work orders before field reports and preserves chronological order', () => {
  let queue: OfflineSyncTask[] = [];
  queue = enqueueOfflineTask(queue, {
    companyId: 'emp_ac_montelec',
    kind: 'field_report',
    entityId: sampleReport.id,
    workOrderId: sampleReport.workOrderId,
    label: 'Planilla OT',
    payload: sampleReport,
    nowIso: '2026-12-03T10:01:00Z',
  });
  queue = enqueueOfflineTask(queue, {
    companyId: 'emp_ac_montelec',
    kind: 'work_order',
    entityId: sampleOrder.id,
    workOrderId: sampleOrder.id,
    label: 'Orden de trabajo',
    payload: sampleOrder,
    nowIso: '2026-12-03T10:05:00Z',
  });

  const ordered = sortTasksForSync(queue);
  assert.equal(ordered[0].kind, 'work_order');
  assert.equal(ordered[1].kind, 'field_report');
});

test('markTaskFailed and markTaskSynced update sync status and workOrder offline badge accurately', () => {
  let queue = enqueueOfflineTask([], {
    companyId: 'emp_ac_montelec',
    kind: 'field_report',
    entityId: sampleReport.id,
    workOrderId: sampleReport.workOrderId,
    label: 'OT 09367',
    payload: sampleReport,
    nowIso: '2026-12-03T10:00:00Z',
  });

  const draftKeys = new Set<string>([buildOfflineDraftKey('emp_ac_montelec', sampleOrder.id)]);
  assert.equal(
    getWorkOrderOfflineState('emp_ac_montelec', sampleOrder.id, queue, draftKeys),
    'pending_sync'
  );

  queue = markTaskFailed(queue, queue[0].id, 'Sin conexión', '2026-12-03T10:02:00Z');
  assert.equal(queue[0].attempts, 1);
  assert.equal(
    getWorkOrderOfflineState('emp_ac_montelec', sampleOrder.id, queue, draftKeys),
    'sync_error'
  );

  const summary = summarizePendingSync(queue, 'emp_ac_montelec');
  assert.equal(summary.total, 1);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.fieldReportsCount, 1);

  queue = markTaskSynced(queue, queue[0].id);
  assert.equal(queue.length, 0);
  assert.equal(
    getWorkOrderOfflineState('emp_ac_montelec', sampleOrder.id, queue, draftKeys),
    'draft_local'
  );
  assert.equal(
    getWorkOrderOfflineState('emp_ac_montelec', sampleOrder.id, queue, new Set()),
    'synced'
  );
});

test('mergeFieldReportsWithOfflineQueue keeps unsynced local report ahead of stale remote report', () => {
  const staleRemote = [{ ...sampleReport, generalObservations: 'Versión antigua en nube' }];
  const queue = enqueueOfflineTask([], {
    companyId: 'emp_ac_montelec',
    kind: 'field_report',
    entityId: sampleReport.id,
    workOrderId: sampleReport.workOrderId,
    label: 'OT local actualizada',
    payload: { ...sampleReport, generalObservations: 'Actualizado sin señal en subterráneo' },
  });

  const merged = mergeFieldReportsWithOfflineQueue(staleRemote, queue, 'emp_ac_montelec');
  assert.equal(merged.length, 1);
  assert.equal(merged[0].generalObservations, 'Actualizado sin señal en subterráneo');
});

test('computeFieldReportProgress summarizes 22-point sheet progress, findings, and closure accurately', () => {
  const closedProgress = computeFieldReportProgress(sampleReport, templateConfig, sampleOrder);
  assert.equal(closedProgress.hasStarted, true);
  assert.equal(closedProgress.isClosed, true);
  assert.equal(closedProgress.totalItems, 22);
  assert.equal(closedProgress.checkedItems, 22);
  assert.equal(closedProgress.findingsCount, 2);
  assert.equal(closedProgress.completionPercent, 100);

  const unstartedOrder = AC_MONTELEC_STATE.workOrders.find((o) => o.id === 'acm-wo-9411')!;
  const unstartedProgress = computeFieldReportProgress(undefined, templateConfig, unstartedOrder);
  assert.equal(unstartedProgress.hasStarted, false);
  assert.equal(unstartedProgress.completionPercent, 0);
  assert.equal(unstartedProgress.statusLabel, 'Planilla sin iniciar');
});

test('detectFieldReportConflict flags office-approved or newer remote revisions', () => {
  const approvedRemote = {
    ...sampleReport,
    updatedAt: '2026-12-25T12:00:00Z',
    officeReview: { status: 'Aprobado Oficina' as const },
  };
  const localDraft = {
    ...sampleReport,
    updatedAt: '2026-12-25T11:00:00Z',
    officeReview: { status: 'Pendiente Revisión' as const },
  };
  const closedConflict = detectFieldReportConflict(localDraft, approvedRemote);
  assert.equal(closedConflict?.reason, 'remote_closed');

  const newerRemote = {
    ...sampleReport,
    updatedAt: '2026-12-25T12:30:00Z',
    officeReview: { status: 'Pendiente Revisión' as const },
  };
  const newerConflict = detectFieldReportConflict(
    localDraft,
    newerRemote,
    '2026-12-25T10:00:00Z'
  );
  assert.equal(newerConflict?.reason, 'remote_newer');

  const noConflict = detectFieldReportConflict(
    { ...localDraft, updatedAt: '2026-12-25T13:00:00Z' },
    newerRemote,
    '2026-12-25T12:30:00Z'
  );
  assert.equal(noConflict, null);
});

