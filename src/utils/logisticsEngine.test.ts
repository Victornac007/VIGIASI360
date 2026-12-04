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
