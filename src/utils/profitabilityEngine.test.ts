import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClosureInvoiceItems,
  buildProfitabilityCsv,
  calculateCompanyProfitability,
  calculateOrderProfitability,
} from './profitabilityEngine';
import { AC_MONTELEC_STATE } from '../data/seedData';
import type { ExpenseRecord, FieldExecutionRecord } from '../types/logistics';

test('calculateOrderProfitability combines labor, warehouse parts, and approved direct expenses', () => {
  const order = {
    ...AC_MONTELEC_STATE.workOrders[0],
    laborCost: 220000,
    partsCost: 680000,
    technicalClosure: { quoteAmount: 1200000 },
  };
  const expenses: ExpenseRecord[] = [
    {
      id: 'e1',
      date: '2026-12-03',
      category: 'Peajes y Estacionamiento',
      description: 'Estacionamiento camión',
      workOrderId: order.id,
      amount: 15000,
      receiptRef: 'TKT-1',
      approvalStatus: 'aprobado',
    },
    {
      id: 'e2',
      date: '2026-12-03',
      category: 'Viáticos',
      description: 'Colación pendiente',
      workOrderId: order.id,
      amount: 12000,
      receiptRef: 'TKT-2',
      approvalStatus: 'pendiente',
    },
    {
      id: 'e3',
      date: '2026-12-03',
      category: 'Combustible',
      description: 'Rechazado por duplicidad',
      workOrderId: order.id,
      amount: 50000,
      receiptRef: 'TKT-3',
      approvalStatus: 'rechazado',
    },
  ];

  const row = calculateOrderProfitability(order, {
    expenses,
    site: AC_MONTELEC_STATE.sites[0],
    client: AC_MONTELEC_STATE.clients[0],
  });

  assert.equal(row.revenueNet, 1200000);
  assert.equal(row.laborCost, 220000);
  assert.equal(row.partsCost, 680000);
  assert.equal(row.directExpensesApproved, 15000);
  assert.equal(row.directExpensesPending, 12000);
  assert.equal(row.totalCost, 915000);
  assert.equal(row.grossMargin, 285000);
  assert.equal(row.marginPercent, 23.8);
});

test('calculateCompanyProfitability uses invoice subtotal when billed and isolates unassigned expenses', () => {
  const extraExpense: ExpenseRecord = {
    id: 'exp-general',
    date: '2026-12-03',
    category: 'Combustible',
    description: 'Carga general camioneta',
    amount: 35000,
    receiptRef: 'G-99',
    approvalStatus: 'aprobado',
  };

  const result = calculateCompanyProfitability({
    workOrders: AC_MONTELEC_STATE.workOrders,
    invoices: AC_MONTELEC_STATE.invoices,
    expenses: [...AC_MONTELEC_STATE.expenses, extraExpense],
    sites: AC_MONTELEC_STATE.sites,
    clients: AC_MONTELEC_STATE.clients,
  });

  assert.equal(result.rows.length, AC_MONTELEC_STATE.workOrders.length);
  assert.equal(result.summary.billedOrdersCount, 1);
  assert.equal(result.summary.unassignedExpenses, 35000);
  assert.ok(result.summary.totalDirectExpenses >= 42500);
  assert.equal(result.rows[0].isBilled, true);
  assert.equal(result.rows[0].invoiceNumber, 'FAC-ACM-2026-0936');
});

test('buildClosureInvoiceItems itemizes catalog spare parts consumed in field report', () => {
  const order = {
    ...AC_MONTELEC_STATE.workOrders[0],
    purchaseOrderNumber: 'OC. 587691',
    laborCost: 240000,
    partsCost: 708000, // 680000 motor + 28000 extra manual supplies
  };

  const report: FieldExecutionRecord = {
    ...AC_MONTELEC_STATE.fieldReports[0],
    workOrderId: order.id,
    lineItems: [
      {
        id: 'li-1',
        kind: 'Suministro',
        sparePartId: 'acm-sp-1',
        sku: 'ACM-MOT-600',
        unitCost: 340000,
        description: 'Motor Lateral Cortina Metálica 600kg',
        quantity: 2,
        unit: 'und',
      },
    ],
  };

  const items = buildClosureInvoiceItems(order, report);
  assert.equal(items.length, 3);
  assert.equal(items[0].unitPrice, 240000);
  assert.ok(items[1].description.includes('[ACM-MOT-600]'));
  assert.equal(items[1].qty, 2);
  assert.equal(items[1].unitPrice, 340000);
  assert.equal(items[2].unitPrice, 28000);
});

test('buildProfitabilityCsv neutralizes formula injection and exports headers cleanly', () => {
  const maliciousRow = calculateOrderProfitability(
    {
      ...AC_MONTELEC_STATE.workOrders[0],
      title: '=HYPERLINK("http://evil.example","Click")',
    },
    {
      expenses: [],
      site: AC_MONTELEC_STATE.sites[0],
      client: AC_MONTELEC_STATE.clients[0],
    }
  );
  const csv = buildProfitabilityCsv([maliciousRow], 'CLP');
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('"\'=HYPERLINK('));
  assert.ok(csv.includes('Margen Operativo'));
});
