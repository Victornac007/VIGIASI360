import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcileSparePartsFromFieldReport,
  summarizeReportPartsConsumption,
} from './partsConsumptionEngine.ts';
import { AC_MONTELEC_STATE, REFERENCE_DATE_ISO } from '../data/seedData.ts';
import type { FieldExecutionRecord, OtLineItem } from '../types/logistics.ts';

test('summarizeReportPartsConsumption computes catalog units and total cost accurately', () => {
  const parts = AC_MONTELEC_STATE.spareParts;
  const part0 = parts[0];
  const part1 = parts[1];
  const items: OtLineItem[] = [
    {
      id: 'li-1',
      kind: 'Suministro',
      sparePartId: part0.id,
      sku: part0.sku,
      unitCost: part0.unitCost,
      description: part0.name,
      quantity: 2,
      unit: part0.unit,
    },
    {
      id: 'li-2',
      kind: 'Servicio',
      description: 'Mano de obra mantención preventiva',
      quantity: 1,
      unit: 'Servicio',
    },
    {
      id: 'li-3',
      kind: 'Suministro',
      sparePartId: part1.id,
      sku: part1.sku,
      description: part1.name,
      quantity: 3,
      unit: part1.unit,
    },
  ];

  const summary = summarizeReportPartsConsumption(items, parts);
  assert.equal(summary.catalogLinesCount, 2);
  assert.equal(summary.totalCatalogUnits, 5);
  assert.equal(summary.totalCatalogCost, 2 * part0.unitCost + 3 * part1.unitCost);
});

test('reconcileSparePartsFromFieldReport deducts stock idempotently and updates WorkOrder partsCost', () => {
  const parts = structuredClone(AC_MONTELEC_STATE.spareParts);
  const partA = parts[0];
  const initialQty = partA.quantity;
  const order = structuredClone(AC_MONTELEC_STATE.workOrders[0]);
  const crew = AC_MONTELEC_STATE.crews[0];
  const baseReport = structuredClone(AC_MONTELEC_STATE.fieldReports[0]);

  const reportWithPart: FieldExecutionRecord = {
    ...baseReport,
    lineItems: [
      ...baseReport.lineItems,
      {
        id: 'li-stock-1',
        kind: 'Suministro',
        sparePartId: partA.id,
        sku: partA.sku,
        unitCost: partA.unitCost,
        description: `${partA.name} (${partA.sku})`,
        quantity: 2,
        unit: partA.unit,
      },
    ],
  };

  // First save deducts 2 units
  const first = reconcileSparePartsFromFieldReport({
    spareParts: parts,
    report: reportWithPart,
    order,
    crew,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(first.changedSpareParts.length, 1);
  assert.equal(first.changedSpareParts[0].quantity, initialQty - 2);
  assert.equal(first.changedSpareParts[0].lastConsumption?.otFolio, baseReport.otFolio);
  assert.equal(first.changedSpareParts[0].lastConsumption?.quantity, 2);
  assert.equal(first.normalizedReport.appliedPartsUsage?.[partA.id], 2);
  assert.equal(first.nextOrderPartsCost, 2 * partA.unitCost);
  assert.equal(first.totalConsumedDelta, 2);

  // Saving the exact same report a second time must NOT double-deduct stock
  const second = reconcileSparePartsFromFieldReport({
    spareParts: first.updatedSpareParts,
    report: first.normalizedReport,
    order: { ...order, partsCost: first.nextOrderPartsCost ?? order.partsCost },
    crew,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(second.changedSpareParts.length, 0);
  assert.equal(second.totalConsumedDelta, 0);
  assert.equal(second.updatedSpareParts.find((p) => p.id === partA.id)?.quantity, initialQty - 2);
});

test('reconcileSparePartsFromFieldReport restores stock when line item is reduced or removed', () => {
  const parts = structuredClone(AC_MONTELEC_STATE.spareParts);
  parts[0] = { ...parts[0], quantity: 10 };
  const partA = parts[0];
  const initialQty = partA.quantity;
  const order = structuredClone(AC_MONTELEC_STATE.workOrders[0]);
  const crew = AC_MONTELEC_STATE.crews[0];
  const baseReport = structuredClone(AC_MONTELEC_STATE.fieldReports[0]);

  const first = reconcileSparePartsFromFieldReport({
    spareParts: parts,
    report: {
      ...baseReport,
      lineItems: [
        {
          id: 'li-stock-1',
          kind: 'Suministro',
          sparePartId: partA.id,
          sku: partA.sku,
          unitCost: partA.unitCost,
          description: partA.name,
          quantity: 3,
          unit: partA.unit,
        },
      ],
    },
    order,
    crew,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(first.changedSpareParts[0].quantity, initialQty - 3);

  // Now remove the line item completely -> stock must return +3 and lastConsumption cleared
  const reverted = reconcileSparePartsFromFieldReport({
    spareParts: first.updatedSpareParts,
    report: {
      ...first.normalizedReport,
      lineItems: [],
    },
    order,
    crew,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(reverted.totalRestoredDelta, 3);
  const restoredPart = reverted.updatedSpareParts.find((p) => p.id === partA.id)!;
  assert.equal(restoredPart.quantity, initialQty);
  assert.equal(restoredPart.lastConsumption, undefined);
  assert.equal(reverted.nextOrderPartsCost, 0);
});

test('reconcileSparePartsFromFieldReport detects low stock alerts and shortages cleanly', () => {
  const parts = structuredClone(AC_MONTELEC_STATE.spareParts);
  // Pick a part near minStock or force low quantity
  const targetPart = { ...parts[0], quantity: 3, minStock: 2 };
  parts[0] = targetPart;
  const order = structuredClone(AC_MONTELEC_STATE.workOrders[0]);
  const baseReport = structuredClone(AC_MONTELEC_STATE.fieldReports[0]);

  const res = reconcileSparePartsFromFieldReport({
    spareParts: parts,
    report: {
      ...baseReport,
      lineItems: [
        {
          id: 'li-low',
          kind: 'Suministro',
          sparePartId: targetPart.id,
          description: targetPart.name,
          quantity: 5,
          unit: targetPart.unit,
        },
      ],
    },
    order,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(res.shortages.length, 1);
  assert.equal(res.shortages[0].availableStock, 3);
  assert.equal(res.changedSpareParts[0].quantity, 0);
  assert.equal(res.normalizedReport.appliedPartsUsage?.[targetPart.id], 3);
  assert.equal(res.lowStockAlerts.length, 1);
});
