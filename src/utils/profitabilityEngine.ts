import type {
  ClientAccount,
  CompanyCurrency,
  ExpenseRecord,
  FieldExecutionRecord,
  InvoiceItem,
  InvoiceRecord,
  SiteLocation,
  WorkOrder,
} from '../types/logistics';
import { calculateInvoiceTotals } from './logisticsEngine';
import { getOrderEstimatedNetAmount, normalizeOcReference } from './technicalClosureEngine';

export interface OrderProfitabilityRow {
  workOrderId: string;
  code: string;
  otFolio?: string;
  title: string;
  status: WorkOrder['status'];
  scheduledDate: string;
  siteName: string;
  clientName: string;
  purchaseOrderNumber?: string;
  quoteNumber?: string;
  invoiceNumber?: string;
  invoiceStatus?: InvoiceRecord['status'];
  isBilled: boolean;
  revenueNet: number;
  laborCost: number;
  partsCost: number;
  directExpensesApproved: number;
  directExpensesPending: number;
  totalCost: number;
  grossMargin: number;
  marginPercent: number;
}

export interface CompanyProfitabilitySummary {
  totalOrders: number;
  billedOrdersCount: number;
  totalRevenueNet: number;
  billedRevenueNet: number;
  totalLaborCost: number;
  totalPartsCost: number;
  totalDirectExpenses: number;
  unassignedExpenses: number;
  pendingExpensesTotal: number;
  totalCost: number;
  totalMargin: number;
  avgMarginPercent: number;
  lowMarginCount: number;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function calculateOrderProfitability(
  order: WorkOrder,
  params: {
    invoice?: InvoiceRecord;
    expenses: ExpenseRecord[];
    site?: SiteLocation;
    client?: ClientAccount;
  }
): OrderProfitabilityRow {
  const { invoice, expenses, site, client } = params;
  const isBilled = Boolean(invoice && invoice.status !== 'Borrador');
  const revenueNet = invoice
    ? round2(calculateInvoiceTotals(invoice).subtotal)
    : round2(getOrderEstimatedNetAmount(order));

  const laborCost = round2(Math.max(0, Number(order.laborCost) || 0));
  const partsCost = round2(Math.max(0, Number(order.partsCost) || 0));

  let directExpensesApproved = 0;
  let directExpensesPending = 0;
  for (const exp of expenses) {
    if (exp.workOrderId !== order.id) continue;
    const amt = Math.max(0, Number(exp.amount) || 0);
    if (exp.approvalStatus === 'rechazado') continue;
    if (exp.approvalStatus === 'pendiente') {
      directExpensesPending += amt;
    } else {
      directExpensesApproved += amt;
    }
  }

  directExpensesApproved = round2(directExpensesApproved);
  directExpensesPending = round2(directExpensesPending);

  const totalCost = round2(laborCost + partsCost + directExpensesApproved);
  const grossMargin = round2(revenueNet - totalCost);
  const marginPercent =
    revenueNet > 0 ? Math.round((grossMargin / revenueNet) * 1000) / 10 : 0;

  return {
    workOrderId: order.id,
    code: order.code,
    otFolio: order.otFolio,
    title: order.title,
    status: order.status,
    scheduledDate: order.scheduledDate,
    siteName: site?.name ?? 'Sucursal',
    clientName: client?.name ?? 'Mandante',
    purchaseOrderNumber: order.purchaseOrderNumber,
    quoteNumber: order.quoteNumber,
    invoiceNumber: invoice?.number,
    invoiceStatus: invoice?.status,
    isBilled,
    revenueNet,
    laborCost,
    partsCost,
    directExpensesApproved,
    directExpensesPending,
    totalCost,
    grossMargin,
    marginPercent,
  };
}

export function calculateCompanyProfitability(params: {
  workOrders: WorkOrder[];
  invoices: InvoiceRecord[];
  expenses: ExpenseRecord[];
  sites: SiteLocation[];
  clients: ClientAccount[];
}): {
  rows: OrderProfitabilityRow[];
  summary: CompanyProfitabilitySummary;
} {
  const siteMap = new Map(params.sites.map((s) => [s.id, s]));
  const clientMap = new Map(params.clients.map((c) => [c.id, c]));
  const invoiceByWoId = new Map<string, InvoiceRecord>();
  for (const inv of params.invoices) {
    if (!invoiceByWoId.has(inv.workOrderId) || inv.status !== 'Borrador') {
      invoiceByWoId.set(inv.workOrderId, inv);
    }
  }

  const rows = params.workOrders.map((order) => {
    const site = siteMap.get(order.siteId);
    const client = site?.clientId ? clientMap.get(site.clientId) : undefined;
    return calculateOrderProfitability(order, {
      invoice: invoiceByWoId.get(order.id),
      expenses: params.expenses,
      site,
      client,
    });
  });

  // Sort: negative/low margin or billed first so finance managers spot leakage fast
  rows.sort((a, b) => {
    if (a.isBilled !== b.isBilled) return a.isBilled ? -1 : 1;
    return b.revenueNet - a.revenueNet;
  });

  const validOrderIds = new Set(params.workOrders.map((o) => o.id));
  let unassignedExpenses = 0;
  let pendingExpensesTotal = 0;
  for (const exp of params.expenses) {
    const amt = Math.max(0, Number(exp.amount) || 0);
    if (exp.approvalStatus === 'rechazado') continue;
    if (exp.approvalStatus === 'pendiente') {
      pendingExpensesTotal += amt;
    } else if (!exp.workOrderId || !validOrderIds.has(exp.workOrderId)) {
      unassignedExpenses += amt;
    }
  }

  const billedOrdersCount = rows.filter((r) => r.isBilled).length;
  const totalRevenueNet = round2(rows.reduce((s, r) => s + r.revenueNet, 0));
  const billedRevenueNet = round2(
    rows.filter((r) => r.isBilled).reduce((s, r) => s + r.revenueNet, 0)
  );
  const totalLaborCost = round2(rows.reduce((s, r) => s + r.laborCost, 0));
  const totalPartsCost = round2(rows.reduce((s, r) => s + r.partsCost, 0));
  const totalDirectExpenses = round2(rows.reduce((s, r) => s + r.directExpensesApproved, 0));
  const totalCost = round2(
    totalLaborCost + totalPartsCost + totalDirectExpenses + unassignedExpenses
  );
  const totalMargin = round2(totalRevenueNet - totalCost);
  const avgMarginPercent =
    totalRevenueNet > 0 ? Math.round((totalMargin / totalRevenueNet) * 1000) / 10 : 0;
  const lowMarginCount = rows.filter(
    (r) => r.grossMargin < 0 || (r.revenueNet > 0 && r.marginPercent < 15)
  ).length;

  return {
    rows,
    summary: {
      totalOrders: rows.length,
      billedOrdersCount,
      totalRevenueNet,
      billedRevenueNet,
      totalLaborCost,
      totalPartsCost,
      totalDirectExpenses,
      unassignedExpenses: round2(unassignedExpenses),
      pendingExpensesTotal: round2(pendingExpensesTotal),
      totalCost,
      totalMargin,
      avgMarginPercent,
      lowMarginCount,
    },
  };
}

export function buildClosureInvoiceItems(
  order: WorkOrder,
  report?: FieldExecutionRecord
): InvoiceItem[] {
  const ocRef = normalizeOcReference(order.purchaseOrderNumber);
  const netTotal = round2(getOrderEstimatedNetAmount(order));
  const catalogLines = (report?.lineItems ?? []).filter(
    (li) =>
      Boolean(li.sparePartId) &&
      typeof li.unitCost === 'number' &&
      li.unitCost > 0 &&
      li.quantity > 0
  );
  const catalogSubtotal = round2(
    catalogLines.reduce((sum, li) => sum + (li.unitCost ?? 0) * li.quantity, 0)
  );

  const laborVal = round2(
    order.laborCost > 0 ? order.laborCost : Math.max(0, netTotal - catalogSubtotal)
  );
  const effectivePartsVal = round2(
    order.partsCost > 0 ? order.partsCost : catalogSubtotal
  );

  const stamp = Date.now();
  const items: InvoiceItem[] = [];

  if (laborVal > 0 || (catalogLines.length === 0 && effectivePartsVal <= 0)) {
    items.push({
      id: `ii-${stamp}-labor`,
      description: `${order.title}${ocRef ? ` (${ocRef})` : ''}`,
      qty: 1,
      unitPrice: laborVal > 0 ? laborVal : netTotal,
    });
  }

  catalogLines.forEach((li, index) => {
    const skuPrefix = li.sku ? `[${li.sku}] ` : '';
    const cleanDesc = li.sku && li.description.includes(li.sku)
      ? li.description
      : `${skuPrefix}${li.description}`;
    items.push({
      id: `ii-${stamp}-part-${index + 1}`,
      description: cleanDesc,
      qty: li.quantity,
      unitPrice: round2(li.unitCost ?? 0),
    });
  });

  const remainderParts = round2(Math.max(0, effectivePartsVal - catalogSubtotal));
  if (remainderParts > 0 && order.laborCost > 0) {
    items.push({
      id: `ii-${stamp}-parts-extra`,
      description:
        catalogLines.length > 0
          ? `Otros insumos técnicos adicionales (${order.category})`
          : `Repuestos e insumos técnicos (${order.category})`,
      qty: 1,
      unitPrice: remainderParts,
    });
  }

  return items;
}

function sanitizeCsvCell(value: string | number | undefined): string {
  const raw = value === undefined || value === null ? '' : String(value);
  const trimmedLeading = raw.replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(trimmedLeading)
    ? `'${trimmedLeading}`
    : trimmedLeading;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildProfitabilityCsv(
  rows: OrderProfitabilityRow[],
  currency: CompanyCurrency
): string {
  const headers = [
    'OT',
    'Folio OT',
    'Mandante',
    'Sucursal',
    'Servicio',
    'Estado OT',
    'OC',
    'Cotizacion',
    'Factura',
    'Estado Factura',
    'Moneda',
    'Ingreso Neto',
    'Mano de Obra',
    'Repuestos Bodega',
    'Gastos Directos Aprobados',
    'Gastos Pendientes',
    'Costo Total',
    'Margen Operativo',
    'Margen %',
  ];

  const lines = [
    headers.map((h) => sanitizeCsvCell(h)).join(','),
    ...rows.map((r) =>
      [
        r.code,
        r.otFolio ?? '',
        r.clientName,
        r.siteName,
        r.title,
        r.status,
        r.purchaseOrderNumber ?? '',
        r.quoteNumber ?? '',
        r.invoiceNumber ?? 'Sin facturar',
        r.invoiceStatus ?? 'Pendiente',
        currency,
        r.revenueNet,
        r.laborCost,
        r.partsCost,
        r.directExpensesApproved,
        r.directExpensesPending,
        r.totalCost,
        r.grossMargin,
        `${r.marginPercent}%`,
      ]
        .map((cell) => sanitizeCsvCell(cell))
        .join(',')
    ),
  ];

  return `\uFEFF${lines.join('\n')}`;
}
