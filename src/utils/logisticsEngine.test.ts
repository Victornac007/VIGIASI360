import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIsoDate,
  autoAssignCrews,
  calculateFinancialSummary,
  computeMaintenanceStatus,
  detectToolReturnRisks,
  processToolQrTransition,
} from './logisticsEngine';
import { INITIAL_STATE, REFERENCE_DATE_ISO } from '../data/seedData';

test('computeMaintenanceStatus classifies overdue, upcoming, and nominal dates accurately', () => {
  const overdue = computeMaintenanceStatus('2026-11-28', '2026-12-03');
  assert.equal(overdue.status, 'Vencido');
  assert.equal(overdue.daysRemaining, -5);

  const upcoming = computeMaintenanceStatus('2026-12-12', '2026-12-03');
  assert.equal(upcoming.status, 'Próxima Revisión');
  assert.equal(upcoming.daysRemaining, 9);

  const nominal = computeMaintenanceStatus('2027-02-01', '2026-12-03');
  assert.equal(nominal.status, 'Al Día');
  assert.ok(nominal.daysRemaining > 15);
});

test('addDaysToIsoDate computes next technical review date cleanly', () => {
  assert.equal(addDaysToIsoDate('2026-12-03', 30), '2027-01-02');
  assert.equal(addDaysToIsoDate('2026-12-03', 90), '2027-03-03');
});

test('autoAssignCrews assigns all unassigned pending work orders to eligible crews', () => {
  const beforeUnassigned = INITIAL_STATE.workOrders.filter(
    (wo) => !wo.assignedCrewId && wo.status !== 'Completada'
  ).length;
  assert.ok(beforeUnassigned >= 2, 'Seed should include unassigned orders to test auto-assign');

  const result = autoAssignCrews(INITIAL_STATE.workOrders, INITIAL_STATE.crews, INITIAL_STATE.sites);
  assert.equal(result.assignedCount, beforeUnassigned);

  const afterUnassigned = result.updatedOrders.filter(
    (wo) => !wo.assignedCrewId && wo.status !== 'Completada'
  ).length;
  assert.equal(afterUnassigned, 0);

  // Urgent orders assigned automatically transition to En Camino
  const urgentAssigned = result.updatedOrders.filter(
    (wo) => wo.priority === 'Urgente' && wo.assignmentMode === 'Automática'
  );
  for (const wo of urgentAssigned) {
    assert.equal(wo.status, 'En Camino');
    assert.ok(typeof wo.estimatedArrivalMin === 'number' && wo.estimatedArrivalMin > 0);
  }
});

test('detectToolReturnRisks flags tools past deadline or left on completed jobs', () => {
  const risks = detectToolReturnRisks(
    INITIAL_STATE.tools,
    INITIAL_STATE.workOrders,
    `${REFERENCE_DATE_ISO}T16:30:00Z`
  );
  assert.ok(risks.length >= 2, 'Expected at least 2 overdue/unreturned tools in seed data');
  assert.ok(
    risks.some((r) => r.reason === 'Obra finalizada sin retorno'),
    'Should detect tool still checked out on a completed work order'
  );
  assert.ok(
    risks.some((r) => r.reason === 'Plazo vencido'),
    'Should detect tool past expected return deadline'
  );
});

test('processToolQrTransition handles workshop checkout and return check-in cleanly', () => {
  const inShopTool = INITIAL_STATE.tools.find((t) => t.status === 'En Taller');
  assert.ok(inShopTool, 'Need an in-workshop tool');

  const checkout = processToolQrTransition(INITIAL_STATE.tools, {
    qrCode: inShopTool.qrCode,
    mode: 'checkout',
    timestampIso: '2026-12-03T17:00:00Z',
    crewId: 'crew-1',
    crewName: 'Cuadrilla Alfa',
    workOrderId: 'wo-101',
    siteName: 'Centro Comercial Plaza Norte',
    expectedReturnAt: '2026-12-03T21:00:00Z',
    condition: 'Óptimo',
  });
  assert.equal(checkout.error, undefined);
  assert.equal(checkout.matchedTool?.status, 'En Obra');
  assert.equal(checkout.matchedTool?.assignedCrewId, 'crew-1');

  const checkin = processToolQrTransition(checkout.updatedTools, {
    qrCode: inShopTool.qrCode,
    mode: 'checkin',
    timestampIso: '2026-12-03T20:15:00Z',
    crewName: 'Cuadrilla Alfa',
    siteName: 'Taller Central',
    condition: 'Óptimo',
  });
  assert.equal(checkin.error, undefined);
  assert.equal(checkin.matchedTool?.status, 'En Taller');
  assert.equal(checkin.matchedTool?.assignedCrewId, null);
  assert.equal(checkin.matchedTool?.custodyHistory[0].action, 'Retorno a Taller');
});

test('calculateFinancialSummary aggregates invoices, expenses, margin, and low-stock parts', () => {
  const summary = calculateFinancialSummary(
    INITIAL_STATE.invoices,
    INITIAL_STATE.expenses,
    INITIAL_STATE.spareParts
  );
  assert.ok(summary.totalBilled > 0);
  assert.ok(summary.totalCollected > 0);
  assert.ok(summary.totalPending > 0);
  assert.ok(summary.totalExpenses > 0);
  assert.equal(
    summary.netMargin,
    Math.round((summary.totalCollected - summary.totalExpenses) * 100) / 100
  );
  assert.ok(summary.lowStockCount >= 2);
});

import {
  buildDailyCrewRoutePlan,
  buildGoogleMapsMultiStopUrl,
  getCrewScheduledDatesSummary,
  getOperarioCrewPendingTools,
  sanitizeFixedInventoryItems,
  summarizeFixedInventory,
} from './logisticsEngine';
import type { CrewTeam, FixedInventoryItem, SiteLocation, WorkOrder } from '../types/logistics';

test('buildDailyCrewRoutePlan orders stops chronologically and filters completed when requested', () => {
  const crew: CrewTeam = {
    ...INITIAL_STATE.crews[0],
    id: 'crew-route-test',
    currentPosition: { lat: -33.45, lng: -70.66 },
  };
  const sites: SiteLocation[] = [
    { ...INITIAL_STATE.sites[0], id: 's1', name: 'Local Centro', position: { lat: -33.44, lng: -70.65 } },
    { ...INITIAL_STATE.sites[0], id: 's2', name: 'Local Sur', position: { lat: -33.52, lng: -70.68 } },
    { ...INITIAL_STATE.sites[0], id: 's3', name: 'Local Oriente', position: { lat: -33.41, lng: -70.58 } },
  ];
  const baseOrder = INITIAL_STATE.workOrders[0];
  const orders: WorkOrder[] = [
    {
      ...baseOrder,
      id: 'wo-afternoon',
      code: 'ACM-2026-00003',
      siteId: 's3',
      assignedCrewId: 'crew-route-test',
      scheduledDate: '2026-12-03',
      scheduledTime: '16:00',
      estimatedDurationMin: 90,
      status: 'Pendiente',
    },
    {
      ...baseOrder,
      id: 'wo-done',
      code: 'ACM-2026-00001',
      siteId: 's1',
      assignedCrewId: 'crew-route-test',
      scheduledDate: '2026-12-03',
      scheduledTime: '08:30',
      estimatedDurationMin: 60,
      status: 'Completada',
    },
    {
      ...baseOrder,
      id: 'wo-midday',
      code: 'ACM-2026-00002',
      siteId: 's2',
      assignedCrewId: 'crew-route-test',
      scheduledDate: '2026-12-03',
      scheduledTime: '11:00',
      estimatedDurationMin: 120,
      status: 'En Camino',
    },
  ];

  const activeOnly = buildDailyCrewRoutePlan({
    crew,
    workOrders: orders,
    sites,
    dateIso: '2026-12-03',
    originFallback: { lat: -33.45, lng: -70.66 },
    includeCompleted: false,
    orderStrategy: 'horario',
  });
  assert.equal(activeOnly.stops.length, 2);
  assert.equal(activeOnly.stops[0].workOrder.id, 'wo-midday');
  assert.equal(activeOnly.stops[0].stopNumber, 1);
  assert.equal(activeOnly.stops[0].scheduledEndTime, '13:00');
  assert.equal(activeOnly.stops[1].workOrder.id, 'wo-afternoon');
  assert.equal(activeOnly.stops[1].stopNumber, 2);
  assert.equal(activeOnly.intermediateWaypoints.length, 1);
  assert.deepEqual(activeOnly.destination, sites[2].position);
  assert.equal(activeOnly.totalServiceMinutes, 210);
  assert.ok(activeOnly.totalDistanceKm > 0);
  assert.ok(activeOnly.totalDriveMinutes > 0);

  const withCompleted = buildDailyCrewRoutePlan({
    crew,
    workOrders: orders,
    sites,
    dateIso: '2026-12-03',
    originFallback: { lat: -33.45, lng: -70.66 },
    includeCompleted: true,
    orderStrategy: 'horario',
  });
  assert.equal(withCompleted.stops.length, 3);
  assert.equal(withCompleted.stops[0].workOrder.id, 'wo-done');
  assert.equal(withCompleted.intermediateWaypoints.length, 2);
});

test('buildDailyCrewRoutePlan nearest-neighbor ordering reduces zig-zag distance', () => {
  const crew: CrewTeam = {
    ...INITIAL_STATE.crews[0],
    id: 'crew-opt',
    currentPosition: { lat: -33.45, lng: -70.66 },
  };
  const sites: SiteLocation[] = [
    { ...INITIAL_STATE.sites[0], id: 's-far', name: 'Lejos Norte', position: { lat: -33.30, lng: -70.66 } },
    { ...INITIAL_STATE.sites[0], id: 's-near', name: 'Cerca', position: { lat: -33.46, lng: -70.66 } },
    { ...INITIAL_STATE.sites[0], id: 's-mid', name: 'Intermedio', position: { lat: -33.38, lng: -70.66 } },
  ];
  const baseOrder = INITIAL_STATE.workOrders[0];
  // Chronologically ordered to zig-zag: near -> far -> mid
  const orders: WorkOrder[] = [
    { ...baseOrder, id: 'o1', code: 'O-1', siteId: 's-far', assignedCrewId: 'crew-opt', scheduledDate: '2026-12-03', scheduledTime: '09:00', status: 'Pendiente' },
    { ...baseOrder, id: 'o2', code: 'O-2', siteId: 's-near', assignedCrewId: 'crew-opt', scheduledDate: '2026-12-03', scheduledTime: '11:00', status: 'Pendiente' },
    { ...baseOrder, id: 'o3', code: 'O-3', siteId: 's-mid', assignedCrewId: 'crew-opt', scheduledDate: '2026-12-03', scheduledTime: '13:00', status: 'Pendiente' },
  ];

  const chrono = buildDailyCrewRoutePlan({
    crew,
    workOrders: orders,
    sites,
    dateIso: '2026-12-03',
    originFallback: crew.currentPosition,
    orderStrategy: 'horario',
  });
  const nearest = buildDailyCrewRoutePlan({
    crew,
    workOrders: orders,
    sites,
    dateIso: '2026-12-03',
    originFallback: crew.currentPosition,
    orderStrategy: 'cercania',
  });

  assert.equal(nearest.stops[0].site.id, 's-near');
  assert.equal(nearest.stops[1].site.id, 's-mid');
  assert.equal(nearest.stops[2].site.id, 's-far');
  assert.ok(nearest.totalDistanceKm < chrono.totalDistanceKm);
});

test('buildGoogleMapsMultiStopUrl builds valid Google Maps directions URLs for 0, 1, and multi-stop routes', () => {
  const origin = { lat: -33.45, lng: -70.66 };
  assert.equal(buildGoogleMapsMultiStopUrl(origin, []), '#');

  const singleUrl = buildGoogleMapsMultiStopUrl(origin, [{ lat: -33.50, lng: -70.67 }]);
  assert.ok(singleUrl.includes('destination=-33.5%2C-70.67'));
  assert.ok(!singleUrl.includes('waypoints='));

  const multiUrl = buildGoogleMapsMultiStopUrl(origin, [
    { lat: -33.48, lng: -70.65 },
    { lat: -33.50, lng: -70.67 },
    { lat: -33.43, lng: -70.60 },
  ]);
  assert.ok(multiUrl.includes('destination=-33.43%2C-70.6'));
  assert.ok(multiUrl.includes('waypoints='));
  assert.ok(multiUrl.includes('-33.48%2C-70.65'));
  assert.ok(multiUrl.includes('-33.5%2C-70.67'));
});

test('getCrewScheduledDatesSummary groups stops by date chronologically', () => {
  const baseOrder = INITIAL_STATE.workOrders[0];
  const orders: WorkOrder[] = [
    { ...baseOrder, id: 'a', assignedCrewId: 'c1', scheduledDate: '2026-12-05', status: 'Pendiente' },
    { ...baseOrder, id: 'b', assignedCrewId: 'c1', scheduledDate: '2026-12-03', status: 'Completada' },
    { ...baseOrder, id: 'c', assignedCrewId: 'c1', scheduledDate: '2026-12-03', status: 'Pendiente' },
    { ...baseOrder, id: 'd', assignedCrewId: 'c2', scheduledDate: '2026-12-04', status: 'Pendiente' },
  ];
  const summary = getCrewScheduledDatesSummary(orders, 'c1', true);
  assert.deepEqual(summary, [
    { dateIso: '2026-12-03', count: 2, pendingCount: 1 },
    { dateIso: '2026-12-05', count: 1, pendingCount: 1 },
  ]);
});

test('getOperarioCrewPendingTools isolates crew custody tools, highlights target order & overdue alerts', () => {
  const crewOrders = INITIAL_STATE.workOrders.filter((w) => w.assignedCrewId === 'crew-1');
  const summary = getOperarioCrewPendingTools(
    INITIAL_STATE.tools,
    crewOrders,
    'crew-1',
    `${REFERENCE_DATE_ISO}T20:00:00Z`,
    'wo-101'
  );

  assert.equal(summary.allPending.length, 2);
  assert.equal(summary.orderSpecific.length, 2);
  assert.equal(summary.crewGeneral.length, 0);
  assert.equal(summary.overdueCount, 2);
  assert.equal(summary.allPending[0].alertReason, 'Plazo vencido');

  const crew3Orders = INITIAL_STATE.workOrders.filter((w) => w.assignedCrewId === 'crew-3');
  const completedOrderSummary = getOperarioCrewPendingTools(
    INITIAL_STATE.tools,
    crew3Orders,
    'crew-3',
    `${REFERENCE_DATE_ISO}T16:30:00Z`
  );
  assert.equal(completedOrderSummary.allPending.length, 1);
  assert.equal(completedOrderSummary.completedOrderPendingCount, 1);
  assert.equal(completedOrderSummary.allPending[0].alertReason, 'Obra finalizada sin retorno');
});

test('sanitizeFixedInventoryItems & summarizeFixedInventory enforce bounds and compute metrics cleanly', () => {
  const noisy: FixedInventoryItem[] = [
    {
      id: 'fix 1',
      code: '  KIT-01  ',
      name: '  Taladro Inalámbrico  ',
      category: 'Herramienta Eléctrica',
      quantity: 2,
      condition: 'Operativo',
      assignedAt: '2026-12-01',
      notes: '  Cargador doble  ',
    },
    {
      id: '',
      name: '   ',
      category: 'Insumo Base',
      quantity: 1,
      condition: 'Operativo',
      assignedAt: 'bad-date',
    },
    {
      id: 'fix-2',
      name: 'Casco Dieléctrico',
      category: 'EPP y Seguridad',
      quantity: 0,
      condition: 'Reposición Requerida',
      assignedAt: 'invalid',
    },
  ];

  const clean = sanitizeFixedInventoryItems(noisy);
  assert.equal(clean.length, 2);
  assert.equal(clean[0].id, 'fix_1');
  assert.equal(clean[0].code, 'KIT-01');
  assert.equal(clean[0].notes, 'Cargador doble');
  assert.equal(clean[1].quantity, 1);
  assert.equal(clean[1].assignedAt, '2026-12-03');
  assert.equal('code' in clean[1], false);

  const summary = summarizeFixedInventory(clean);
  assert.equal(summary.distinctItems, 2);
  assert.equal(summary.totalUnits, 3);
  assert.equal(summary.attentionCount, 1);
  assert.equal(summary.wearCount, 0);
});


