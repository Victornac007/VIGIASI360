import test from 'node:test';
import assert from 'node:assert';
import { createLowStockPurchaseOrder, receivePurchaseOrder } from './purchaseOrderEngine';
import { SparePartItem } from '../types/logistics';

test('createLowStockPurchaseOrder groups low stock items and calculates total', () => {
  const parts: SparePartItem[] = [
    {
      id: 'p1',
      sku: 'REP-MOT-01',
      name: 'Motor Tubular 140kg',
      category: 'Cortina Metálica',
      quantity: 1,
      minStock: 2,
      unit: 'unid',
      unitCost: 180000,
      warehouseBin: 'Estante A-1',
    },
    {
      id: 'p2',
      sku: 'REP-CABLE-01',
      name: 'Cable de Acero',
      category: 'Cortina Metálica',
      quantity: 15,
      minStock: 5,
      unit: 'm',
      unitCost: 3500,
      warehouseBin: 'Estante B-2',
    },
  ];

  const po = createLowStockPurchaseOrder('comp-1', parts, 0);
  assert.notStrictEqual(po, null);
  assert.strictEqual(po?.items.length, 1);
  assert.strictEqual(po?.items[0].sku, 'REP-MOT-01');
  assert.strictEqual(po?.status, 'emitida');
  assert.strictEqual(po?.totalAmount, po?.items[0].qty * 180000);
});

test('receivePurchaseOrder updates spare parts quantities and po status', () => {
  const parts: SparePartItem[] = [
    {
      id: 'p1',
      sku: 'REP-MOT-01',
      name: 'Motor Tubular 140kg',
      category: 'Cortina Metálica',
      quantity: 1,
      minStock: 2,
      unit: 'unid',
      unitCost: 180000,
      warehouseBin: 'Estante A-1',
    },
  ];

  const po = createLowStockPurchaseOrder('comp-1', parts, 0)!;
  const originalQty = parts[0].quantity;
  const addedQty = po.items[0].qty;

  const { updatedParts, updatedPo } = receivePurchaseOrder(po, parts, 'Admin Test');

  assert.strictEqual(updatedParts[0].quantity, originalQty + addedQty);
  assert.strictEqual(updatedPo.status, 'recibida');
  assert.strictEqual(updatedPo.receivedBy, 'Admin Test');
});
