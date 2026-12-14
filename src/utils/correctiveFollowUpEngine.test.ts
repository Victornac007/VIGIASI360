import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCorrectiveWorkOrderFromFindings,
  parseMotorSpecsLabel,
  syncAssetsFromFieldReport,
} from './correctiveFollowUpEngine.ts';
import { AC_MONTELEC_STATE, REFERENCE_DATE_ISO } from '../data/seedData.ts';
import { createDefaultCompanyTemplateConfig } from './montelecConfigEngine.ts';

test('parseMotorSpecsLabel extracts motor type and kg capacity cleanly', () => {
  assert.deepEqual(parseMotorSpecsLabel('Motor Lateral · 1000 kg'), {
    motorType: 'Motor Lateral',
    motorCapacityKg: 1000,
  });
  assert.deepEqual(parseMotorSpecsLabel('Motor Central 600kg'), {
    motorType: 'Motor Central',
    motorCapacityKg: 600,
  });
  assert.deepEqual(parseMotorSpecsLabel('', { operationMode: 'Manual', motorType: 'Manual cadena' }), {
    motorType: 'Manual cadena',
    motorCapacityKg: undefined,
  });
});

test('syncAssetsFromFieldReport updates specs, dates, and idempotent history on Cerrado Técnico', () => {
  const report = AC_MONTELEC_STATE.fieldReports.find((r) => r.id === 'fr-acm-wo-9367')!;
  const crew = AC_MONTELEC_STATE.crews.find((c) => c.id === 'acm-crew-1');
  const beforeAsset = AC_MONTELEC_STATE.assets.find((a) => a.id === 'acm-ast-2')!;

  assert.equal(beforeAsset.lastInspectionDate, '2026-09-28');
  assert.equal(beforeAsset.nextInspectionDate, '2026-11-27');

  const firstPass = syncAssetsFromFieldReport({
    assets: AC_MONTELEC_STATE.assets,
    report,
    crew,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(firstPass.changedAssets.length, 1);
  const updated = firstPass.changedAssets[0];
  assert.equal(updated.id, 'acm-ast-2');
  assert.equal(updated.lastInspectionDate, '2026-12-03');
  // 2026-12-03 + 60 days = 2027-02-01
  assert.equal(updated.nextInspectionDate, '2027-02-01');
  // Specs updated from field measurement (10000 x 4300 mm, 1000 kg) while retaining existing springCount/guideProfile
  assert.equal(updated.shutterSpecs?.widthMm, 10000);
  assert.equal(updated.shutterSpecs?.heightMm, 4300);
  assert.equal(updated.shutterSpecs?.motorCapacityKg, 1000);
  assert.equal(updated.shutterSpecs?.springCount, 6);
  // History entry prepended with 'Reparación Mayor' because item #6 was 'X'
  assert.equal(updated.history.length, beforeAsset.history.length + 1);
  assert.equal(updated.history[0].result, 'Reparación Mayor');
  assert.match(updated.history[0].summary, /OT N° 09367/);
  assert.match(updated.history[0].summary, /1 crítico \(✕\)/);

  // Re-running on identical report must be idempotent (no duplicate history entry)
  const secondPass = syncAssetsFromFieldReport({
    assets: firstPass.updatedAssets,
    report,
    crew,
    referenceDateIso: REFERENCE_DATE_ISO,
  });
  assert.equal(secondPass.changedAssets.length, 0);
  const stillUpdated = secondPass.updatedAssets.find((a) => a.id === 'acm-ast-2')!;
  assert.equal(stillUpdated.history.length, beforeAsset.history.length + 1);
});

test('syncAssetsFromFieldReport only syncs specs on draft reports without advancing preventive date', () => {
  const closedReport = AC_MONTELEC_STATE.fieldReports.find((r) => r.id === 'fr-acm-wo-9367')!;
  const draftReport = {
    ...closedReport,
    status: 'En Ejecución' as const,
  };
  const beforeAsset = AC_MONTELEC_STATE.assets.find((a) => a.id === 'acm-ast-2')!;

  const res = syncAssetsFromFieldReport({
    assets: AC_MONTELEC_STATE.assets,
    report: draftReport,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(res.changedAssets.length, 1);
  const updated = res.changedAssets[0];
  assert.equal(updated.lastInspectionDate, beforeAsset.lastInspectionDate);
  assert.equal(updated.nextInspectionDate, beforeAsset.nextInspectionDate);
  assert.equal(updated.history.length, beforeAsset.history.length);
  assert.equal(updated.shutterSpecs?.widthMm, 10000);
});

test('buildCorrectiveWorkOrderFromFindings spawns prefilled Urgent corrective WO from X/R findings', () => {
  const report = AC_MONTELEC_STATE.fieldReports.find((r) => r.id === 'fr-acm-wo-9367')!;
  const sourceOrder = AC_MONTELEC_STATE.workOrders.find((o) => o.id === report.workOrderId)!;
  const site = AC_MONTELEC_STATE.sites.find((s) => s.id === report.siteId)!;
  const templateConfig = createDefaultCompanyTemplateConfig('emp_ac_montelec');

  const built = buildCorrectiveWorkOrderFromFindings({
    company: {
      id: 'emp_ac_montelec',
      name: 'AC MONTELEC',
      codePrefix: 'ACM',
      sector: 'Cortinas Metálicas',
      currency: 'CLP',
      timezone: 'America/Santiago',
      accentColor: 'crimson',
      status: 'activa',
      visibility: 'privada',
      adminEmail: 'claudio.morales@acmontelec.cl',
      adminName: 'Claudio Morales',
      createdByUid: 'u1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    report,
    sourceOrder,
    site,
    assets: AC_MONTELEC_STATE.assets,
    templateConfig,
    existingOrders: AC_MONTELEC_STATE.workOrders,
    existingReports: AC_MONTELEC_STATE.fieldReports,
    referenceDateIso: REFERENCE_DATE_ISO,
    nowIso: '2026-12-03T12:00:00Z',
  });

  assert.ok(built);
  assert.equal(built.findingsCount, 2);
  assert.equal(built.damagedCount, 1);
  assert.equal(built.repairCount, 1);
  assert.equal(built.order.priority, 'Urgente');
  assert.equal(built.order.serviceType, 'correctiva_emergencia');
  assert.equal(built.order.assetId, 'acm-ast-2');
  assert.equal(built.order.sourceReportId, 'fr-acm-wo-9367');
  assert.equal(built.order.sourceOtFolio, '09367');
  // Next folio from 9419 (not conflicting with existing 09420 -> 09421, or 09419 is free)
  assert.equal(built.order.otFolio, '09419');
  assert.equal(built.order.code, 'ACM-2026-09419');
  assert.equal(built.order.scheduledDate, '2026-12-04');
  assert.match(built.order.description, /Buen estado de topes/);
  assert.match(built.order.description, /Buen estado de resortes/);
  assert.equal(built.nextTemplateConfig?.nextOtFolio, 9420);

  // Conforming report returns null
  const cleanReport = AC_MONTELEC_STATE.fieldReports.find((r) => r.id === 'fr-acm-wo-9305')!;
  const noFindings = buildCorrectiveWorkOrderFromFindings({
    company: null,
    report: cleanReport,
    site,
    assets: AC_MONTELEC_STATE.assets,
    templateConfig,
    existingOrders: AC_MONTELEC_STATE.workOrders,
    existingReports: AC_MONTELEC_STATE.fieldReports,
    referenceDateIso: REFERENCE_DATE_ISO,
  });
  assert.equal(noFindings, null);
});
