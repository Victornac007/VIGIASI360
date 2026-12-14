import test from 'node:test';
import assert from 'node:assert';
import {
  buildOperationalAnalyticsCsv,
  buildPreventiveWorkOrdersBatch,
  calculateOperationalAnalytics,
  findPreventiveSchedulingCandidates,
} from './analyticsEngine';
import type {
  ClientAccount,
  CrewTeam,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  WorkOrder,
} from '../types/logistics';

test('calculateOperationalAnalytics computes completion rate, crew efficiency, client SLA, and honest checklist coverage', () => {
  const workOrders = [
    {
      id: 'wo-1',
      code: 'ACM-2026-09305',
      siteId: 'site-1',
      priority: 'Urgente',
      status: 'Completada',
      assignedCrewId: 'crew-1',
    },
    {
      id: 'wo-2',
      code: 'ACM-2026-09367',
      siteId: 'site-1',
      assetId: 'asset-covered',
      priority: 'Alta',
      status: 'En Sitio',
      assignedCrewId: 'crew-1',
    },
  ] as unknown as WorkOrder[];

  const fieldReports: FieldExecutionRecord[] = [
    {
      id: 'fr-1',
      workOrderId: 'wo-1',
      siteId: 'site-1',
      serviceType: 'preventiva_cortinas',
      otFolio: '09305',
      executionDate: '2026-11-01',
      startTime: '09:00',
      endTime: '11:00',
      requestedBy: 'Juan',
      customFieldValues: {},
      technicianAttendance: [],
      sheets: [
        {
          id: 's-1',
          curtainLabel: 'Cortina 1',
          locationZone: 'Acceso',
          operationMode: 'Automatizada',
          items: [
            { itemId: 'it-1', label: 'Eje', isCore: true, requirePhoto: false, status: 'OK' },
            { itemId: 'it-2', label: 'Motor', isCore: true, requirePhoto: false, status: 'X' },
            { itemId: 'it-3', label: 'Extra', isCore: false, requirePhoto: false, status: 'NA' },
          ],
          observations: 'OK',
        },
      ],
      lineItems: [],
      stagePhotos: [],
      generalObservations: 'OK',
      recommendations: 'Ninguna',
      closedWithoutClientSignature: false,
      status: 'Cerrado Técnico',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
    },
  ];

  const crews = [
    {
      id: 'crew-1',
      name: 'Cuadrilla Alfa',
      leadName: 'Rodrigo Contreras',
    },
  ] as unknown as CrewTeam[];

  const clients = [{ id: 'cli-1', name: 'Cencosud' }] as unknown as ClientAccount[];
  const sites = [{ id: 'site-1', clientId: 'cli-1', name: 'Easy Ochagavía', contactName: 'Luis' }] as unknown as SiteLocation[];
  const assets = [
    {
      id: 'asset-overdue',
      siteId: 'site-1',
      qrCode: 'QR-001',
      name: 'Cortina Carga 1',
      category: 'Cortina Metálica',
      zoneInsideStore: 'Andén Sur',
      criticality: 'Crítico',
      nextInspectionDate: '2026-11-25',
    },
    {
      id: 'asset-covered',
      siteId: 'site-1',
      qrCode: 'QR-002',
      name: 'Cortina Carga 2',
      category: 'Cortina Metálica',
      zoneInsideStore: 'Andén Norte',
      criticality: 'Normal',
      nextInspectionDate: '2026-11-20',
    },
  ] as unknown as SiteAsset[];

  const summary = calculateOperationalAnalytics(
    workOrders,
    fieldReports,
    crews,
    clients,
    sites,
    assets,
    '2026-12-03'
  );

  assert.strictEqual(summary.totalOrders, 2);
  assert.strictEqual(summary.completedOrdersCount, 1);
  assert.strictEqual(summary.completionRatePercent, 50);
  assert.strictEqual(summary.urgentOrdersCount, 1);
  assert.strictEqual(summary.urgentCompletedCount, 1);
  assert.strictEqual(summary.hasChecklistData, true);
  assert.strictEqual(summary.totalChecklistItems, 2); // NA excluded
  assert.strictEqual(summary.checklistCompliancePercent, 50);
  assert.strictEqual(summary.overdueUnscheduledCount, 1);
  assert.strictEqual(summary.clientSlaMetrics[0].overdueAssets, 2);
  assert.strictEqual(summary.clientSlaMetrics[0].unscheduledDueAssets, 1);

  const emptyChecklistSummary = calculateOperationalAnalytics(workOrders, [], crews);
  assert.strictEqual(emptyChecklistSummary.hasChecklistData, false);
  assert.strictEqual(emptyChecklistSummary.checklistCompliancePercent, 0);
});

test('findPreventiveSchedulingCandidates & buildPreventiveWorkOrdersBatch deduplicate covered assets and allocate folios', () => {
  const clients = [{ id: 'cli-1', name: '=Cencosud' }] as unknown as ClientAccount[];
  const sites = [
    { id: 'site-1', clientId: 'cli-1', name: 'Easy Ochagavía', contactName: 'Luis', accessNotes: 'Andén' },
  ] as unknown as SiteLocation[];
  const assets = [
    {
      id: 'a-overdue',
      siteId: 'site-1',
      qrCode: 'QR-101',
      name: 'Cortina Principal',
      category: 'Cortina Metálica',
      zoneInsideStore: 'Acceso Principal',
      criticality: 'Crítico',
      nextInspectionDate: '2026-11-30',
    },
    {
      id: 'a-already-open',
      siteId: 'site-1',
      qrCode: 'QR-102',
      name: 'Cortina Bodega',
      category: 'Cortina Metálica',
      zoneInsideStore: 'Bodega',
      criticality: 'Normal',
      nextInspectionDate: '2026-11-28',
    },
  ] as unknown as SiteAsset[];
  const existingWorkOrders = [
    {
      id: 'wo-open',
      assetId: 'a-already-open',
      otFolio: '09450',
      status: 'Pendiente',
      siteId: 'site-1',
      priority: 'Normal',
    },
  ] as unknown as WorkOrder[];

  const candidates = findPreventiveSchedulingCandidates(
    assets,
    sites,
    existingWorkOrders,
    clients,
    '2026-12-03'
  );
  assert.strictEqual(candidates.length, 1);
  assert.strictEqual(candidates[0].asset.id, 'a-overdue');

  const batch = buildPreventiveWorkOrdersBatch({
    candidates,
    codePrefix: 'ACM',
    currentNextOtFolio: 9450,
    existingWorkOrders,
    existingFieldReports: [],
    scheduledDate: '2026-12-04',
  });

  assert.strictEqual(batch.newOrders.length, 1);
  assert.strictEqual(batch.newOrders[0].otFolio, '09451');
  assert.strictEqual(batch.newOrders[0].code, 'ACM-2026-09451');
  assert.strictEqual(batch.nextOtFolio, 9452);

  const summary = calculateOperationalAnalytics(
    [...existingWorkOrders, ...batch.newOrders],
    [],
    [],
    clients,
    sites,
    assets,
    '2026-12-03'
  );
  const csv = buildOperationalAnalyticsCsv('=AC_MONTELEC', summary);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=AC_MONTELEC"'));
  assert.ok(csv.includes('"\'=Cencosud"'));
});
