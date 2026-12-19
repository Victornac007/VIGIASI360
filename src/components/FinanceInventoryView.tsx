import React, { useMemo, useState } from 'react';
import { useToast } from './ToastStack';
import { ShowMoreButton } from './ShowMoreButton';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileText,
  History,
  Mail,
  Minus,
  Package,
  Plus,
  Printer,
  Receipt,
  Send,
  ShieldAlert,
  ShoppingCart,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AssetCategory,
  ClientAccount,
  CompanyProfile,
  CrewTeam,
  ExpenseCategory,
  ExpenseRecord,
  FieldExecutionRecord,
  InvoiceRecord,
  InvoiceStatus,
  PurchaseOrderRecord,
  SiteLocation,
  SparePartItem,
  SparePartMovement,
  SparePartMovementType,
  TechnicalClosureStage,
  WorkOrder,
} from '../types/logistics';
import {
  calculateFinancialSummary,
  calculateInvoiceTotals,
} from '../utils/logisticsEngine';
import {
  deriveTechnicalClosureStage,
  evaluateThreeDocPackage,
  formatCompanyCurrency,
  getDefaultTaxRateForCurrency,
  getOrderEstimatedNetAmount,
  getTechnicalClosureStageMeta,
  summarizeClosurePipeline,
} from '../utils/technicalClosureEngine';
import {
  buildProfitabilityCsv,
  calculateCompanyProfitability,
} from '../utils/profitabilityEngine';
import {
  createInvoicePdfDocument,
  createProfitabilityPdfDocument,
  createPurchaseOrderPdfDocument,
  downloadCsvFile,
  downloadPdfDocument,
} from '../utils/reportingExportEngine';
import {
  buildKardexCsv,
  createKardexPdfDocument,
  KARDEX_MOVEMENT_LABELS,
} from '../utils/fieldReportPdfEngine';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import { PrintableDocumentModal } from './PrintableDocumentModal';
import { OperationCategorySelect } from './OperationCategorySelect';

interface FinanceInventoryViewProps {
  company: CompanyProfile | null;
  customCategories?: string[];
  clients: ClientAccount[];
  fieldReports: FieldExecutionRecord[];
  invoices: InvoiceRecord[];
  expenses: ExpenseRecord[];
  spareParts: SparePartItem[];
  sparePartMovements?: SparePartMovement[];
  purchaseOrders: PurchaseOrderRecord[];
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  crews: CrewTeam[];
  onUpdateInvoiceStatus: (invoiceId: string, status: InvoiceStatus) => void;
  onCreateInvoice: (invoice: InvoiceRecord) => void;
  onCreateInvoiceFromClosure: (order: WorkOrder) => void;
  onAddExpense: (expense: ExpenseRecord) => void;
  onAdjustPartStock: (partId: string, delta: number) => void;
  onAddSparePart: (part: SparePartItem) => void;
  onCreatePurchaseOrder: () => { ok: boolean; message: string };
  onReceivePurchaseOrder: (poId: string) => { ok: boolean; message: string };
  onCancelPurchaseOrder?: (poId: string) => { ok: boolean; message: string };
  onOpenTechnicalClosure: (orderId: string) => void;
  onOpenFieldReportPrint: (order: WorkOrder, report: FieldExecutionRecord) => void;
  onAddCustomCategory?: (
    label: string
  ) => { ok: boolean; category?: string; reason?: string };
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Repuestos',
  'Combustible',
  'Peajes y Estacionamiento',
  'Alquiler Equipos',
  'Viáticos',
];

type ClosureFilter =
  | 'todas'
  | 'esperando_oc_emergencia'
  | 'listo_cierre_tecnico'
  | 'cierre_enviado'
  | 'facturado_cobrado';

export const FinanceInventoryView: React.FC<FinanceInventoryViewProps> = ({
  company,
  customCategories = [],
  clients,
  fieldReports,
  invoices,
  expenses,
  spareParts,
  sparePartMovements = [],
  purchaseOrders,
  workOrders,
  sites,
  crews,
  onUpdateInvoiceStatus,
  onCreateInvoice,
  onCreateInvoiceFromClosure,
  onAddExpense,
  onAdjustPartStock,
  onAddSparePart,
  onCreatePurchaseOrder,
  onReceivePurchaseOrder,
  onCancelPurchaseOrder,
  onOpenTechnicalClosure,
  onOpenFieldReportPrint,
  onAddCustomCategory,
}) => {
  const currency = company?.currency ?? 'USD';
  const defaultTaxRate = getDefaultTaxRateForCurrency(currency);
  const fmtMoney = (n: number) => formatCompanyCurrency(n, currency);

  const [activeSubTab, setActiveSubTab] = useState<
    'cierres' | 'rentabilidad' | 'facturas' | 'gastos' | 'repuestos' | 'kardex' | 'ordenes_compra'
  >('cierres');
  const [kardexTypeFilter, setKardexTypeFilter] = useState<'todos' | SparePartMovementType>('todos');
  const [kardexPartFilter, setKardexPartFilter] = useState<string>('todos');
  const [kardexSearch, setKardexSearch] = useState('');
  const [kardexVisibleCount, setKardexVisibleCount] = useState(30);
  const [invoicesVisibleCount, setInvoicesVisibleCount] = useState(30);
  const [expensesVisibleCount, setExpensesVisibleCount] = useState(30);
  const [purchaseOrdersVisibleCount, setPurchaseOrdersVisibleCount] = useState(30);
  const [closureFilter, setClosureFilter] = useState<ClosureFilter>('todas');
  const [profitabilityFilter, setProfitabilityFilter] = useState<
    'todas' | 'facturadas' | 'alerta_margen'
  >('todas');
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showPartModal, setShowPartModal] = useState(false);
  const pushToast = useToast();
  const [printDocument, setPrintDocument] = useState<
    | { kind: 'profitability' }
    | { kind: 'invoice'; invoice: InvoiceRecord }
    | { kind: 'po'; po: PurchaseOrderRecord }
    | { kind: 'kardex' }
    | null
  >(null);

  // Invoice form
  const [invWoId, setInvWoId] = useState(workOrders[0]?.id ?? '');
  const [invLabor, setInvLabor] = useState(currency === 'CLP' ? '185000' : '260');
  const [invParts, setInvParts] = useState(currency === 'CLP' ? '45000' : '120');
  const [invErr, setInvErr] = useState<string | null>(null);

  // Expense form
  const [expDesc, setExpDesc] = useState('');
  const [expCat, setExpCat] = useState<ExpenseCategory>('Combustible');
  const [expAmount, setExpAmount] = useState('');
  const [expReceipt, setExpReceipt] = useState('');
  const [expCrewId, setExpCrewId] = useState(crews[0]?.id ?? '');
  const [expWorkOrderId, setExpWorkOrderId] = useState('');
  const [expErr, setExpErr] = useState<string | null>(null);

  // Spare part form
  const [partName, setPartName] = useState('');
  const [partCat, setPartCat] = useState<AssetCategory>('Cortina Metálica');
  const [partQty, setPartQty] = useState('5');
  const [partMin, setPartMin] = useState('3');
  const [partCost, setPartCost] = useState(currency === 'CLP' ? '45000' : '45');
  const [partBin, setPartBin] = useState('Estante A-05');
  const [partErr, setPartErr] = useState<string | null>(null);

  const summary = useMemo(
    () => calculateFinancialSummary(invoices, expenses, spareParts),
    [invoices, expenses, spareParts]
  );

  const pipelineSummary = useMemo(
    () => summarizeClosurePipeline(workOrders, fieldReports, invoices),
    [workOrders, fieldReports, invoices]
  );

  const siteMap = useMemo(() => {
    const map: Record<string, SiteLocation> = {};
    for (const s of sites) map[s.id] = s;
    return map;
  }, [sites]);

  const clientMap = useMemo(() => {
    const map: Record<string, ClientAccount> = {};
    for (const c of clients) map[c.id] = c;
    return map;
  }, [clients]);

  const crewMap = useMemo(() => {
    const map: Record<string, CrewTeam> = {};
    for (const c of crews) map[c.id] = c;
    return map;
  }, [crews]);

  const reportByWoId = useMemo(() => {
    const map: Record<string, FieldExecutionRecord> = {};
    for (const r of fieldReports) map[r.workOrderId] = r;
    return map;
  }, [fieldReports]);

  const invoiceByWoId = useMemo(() => {
    const map: Record<string, InvoiceRecord> = {};
    for (const inv of invoices) map[inv.workOrderId] = inv;
    return map;
  }, [invoices]);

  const workOrderMap = useMemo(() => {
    const map: Record<string, WorkOrder> = {};
    for (const wo of workOrders) map[wo.id] = wo;
    return map;
  }, [workOrders]);

  const profitability = useMemo(
    () =>
      calculateCompanyProfitability({
        workOrders,
        invoices,
        expenses,
        sites,
        clients,
      }),
    [workOrders, invoices, expenses, sites, clients]
  );

  const filteredProfitabilityRows = useMemo(() => {
    return profitability.rows.filter((row) => {
      if (profitabilityFilter === 'facturadas') return row.isBilled;
      if (profitabilityFilter === 'alerta_margen') {
        return row.grossMargin < 0 || (row.revenueNet > 0 && row.marginPercent < 15);
      }
      return true;
    });
  }, [profitability.rows, profitabilityFilter]);

  const filteredKardexMovements = useMemo(() => {
    const q = kardexSearch.trim().toLowerCase();
    return [...sparePartMovements]
      .filter((m) => {
        if (kardexTypeFilter !== 'todos' && m.type !== kardexTypeFilter) return false;
        if (kardexPartFilter !== 'todos' && m.sparePartId !== kardexPartFilter) return false;
        if (!q) return true;
        return (
          m.sku.toLowerCase().includes(q) ||
          m.partName.toLowerCase().includes(q) ||
          m.technicianName.toLowerCase().includes(q) ||
          (m.workOrderCode?.toLowerCase().includes(q) ?? false) ||
          (m.otFolio?.toLowerCase().includes(q) ?? false) ||
          (m.purchaseOrderNumber?.toLowerCase().includes(q) ?? false) ||
          (m.notes?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }, [sparePartMovements, kardexTypeFilter, kardexPartFilter, kardexSearch]);

  const kardexTotals = useMemo(() => {
    let entries = 0;
    let exits = 0;
    let totalValue = 0;
    for (const m of filteredKardexMovements) {
      if (m.quantityDelta > 0) entries += m.quantityDelta;
      else exits += Math.abs(m.quantityDelta);
      totalValue += Math.abs(m.quantityDelta) * m.unitCost;
    }
    return { entries, exits, totalValue };
  }, [filteredKardexMovements]);

  const kardexFilterLabel = useMemo(() => {
    const parts: string[] = [];
    parts.push(
      kardexTypeFilter === 'todos' ? 'Todos los tipos' : KARDEX_MOVEMENT_LABELS[kardexTypeFilter]
    );
    if (kardexPartFilter !== 'todos') {
      const sp = spareParts.find((p) => p.id === kardexPartFilter);
      if (sp) parts.push(`${sp.sku} (${sp.name})`);
    }
    if (kardexSearch.trim()) parts.push(`Búsqueda: "${kardexSearch.trim()}"`);
    return parts.join(' · ');
  }, [kardexTypeFilter, kardexPartFilter, kardexSearch, spareParts]);

  const closureRows = useMemo(() => {
    const stageWeight: Record<TechnicalClosureStage, number> = {
      esperando_oc_emergencia: 0,
      listo_cierre_tecnico: 1,
      cierre_enviado: 2,
      en_terreno: 3,
      facturado: 4,
      cobrado: 5,
    };

    return workOrders
      .map((order) => {
        const report = reportByWoId[order.id];
        const stage = deriveTechnicalClosureStage(order, report, invoices);
        const pkg = evaluateThreeDocPackage(order, report);
        const invoice = invoiceByWoId[order.id];
        const site = siteMap[order.siteId];
        const client = site?.clientId ? clientMap[site.clientId] : undefined;
        return { order, report, stage, pkg, invoice, site, client };
      })
      .filter((row) => {
        if (closureFilter === 'todas') return true;
        if (closureFilter === 'facturado_cobrado') {
          return row.stage === 'facturado' || row.stage === 'cobrado';
        }
        return row.stage === closureFilter;
      })
      .sort((a, b) => stageWeight[a.stage] - stageWeight[b.stage]);
  }, [workOrders, reportByWoId, invoices, invoiceByWoId, siteMap, clientMap, closureFilter]);

  const handleOpenInvoiceModal = () => {
    const defaultWo = workOrders[0];
    setInvWoId(defaultWo?.id ?? '');
    setInvLabor(String(defaultWo?.laborCost ?? (currency === 'CLP' ? 250000 : 240)));
    setInvParts(String(defaultWo?.partsCost ?? (currency === 'CLP' ? 60000 : 90)));
    setInvErr(null);
    setShowInvoiceModal(true);
  };

  const handleCreateInvoiceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const wo = workOrders.find((w) => w.id === invWoId);
    const laborVal = parseFloat(invLabor);
    const partsVal = parseFloat(invParts) || 0;
    if (!wo || Number.isNaN(laborVal) || laborVal <= 0) {
      setInvErr('Selecciona una orden de trabajo e ingresa un monto de mano de obra mayor a 0.');
      return;
    }
    const site = siteMap[wo.siteId];
    const client = site?.clientId ? clientMap[site.clientId] : undefined;
    const prefix = company?.codePrefix || 'FAC';
    const items = [
      {
        id: `ii-${Date.now()}-1`,
        description: `Servicio técnico ${wo.code}: ${wo.title}`,
        qty: 1,
        unitPrice: laborVal,
      },
      ...(partsVal > 0
        ? [
            {
              id: `ii-${Date.now()}-2`,
              description: `Repuestos e insumos técnicos (${wo.category})`,
              qty: 1,
              unitPrice: partsVal,
            },
          ]
        : []),
    ];

    const record: InvoiceRecord = {
      id: `inv-${Date.now()}`,
      number: `FAC-${prefix}-2026-0${413 + invoices.length}`,
      workOrderId: wo.id,
      siteId: wo.siteId,
      clientName: client ? `${client.name} / ${site?.name ?? ''}` : (site?.name ?? 'Cliente Comercial'),
      issueDate: REFERENCE_DATE_ISO,
      dueDate: '2027-01-02',
      status: 'Emitida',
      taxRate: defaultTaxRate,
      purchaseOrderNumber: wo.purchaseOrderNumber || undefined,
      quoteNumber: wo.quoteNumber || undefined,
      otFolio: wo.otFolio || undefined,
      items,
    };

    onCreateInvoice(record);
    setShowInvoiceModal(false);
    pushToast(`Factura ${record.number} emitida para ${record.clientName}.`);
  };

  const handleExportProfitabilityCsv = () => {
    const csv = buildProfitabilityCsv(filteredProfitabilityRows, currency);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const prefix = (company?.codePrefix ?? 'VIGIA').toLowerCase();
    a.download = `rentabilidad-ot-${prefix}-${REFERENCE_DATE_ISO}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      `CSV contable exportado (${filteredProfitabilityRows.length} ${filteredProfitabilityRows.length === 1 ? 'OT' : 'OTs'}).`
    );
  };

  const profitabilityFilterLabel =
    profitabilityFilter === 'todas'
      ? 'Todas las OT'
      : profitabilityFilter === 'facturadas'
      ? 'Solo facturadas'
      : 'Margen bajo / negativo';

  const handleDownloadProfitabilityPdf = () => {
    const doc = createProfitabilityPdfDocument({
      companyName: company?.name ?? 'VigiaOps',
      rows: filteredProfitabilityRows,
      summary: profitability.summary,
      filterLabel: profitabilityFilterLabel,
      currency,
    });
    const prefix = (company?.codePrefix ?? 'VIGIA').toLowerCase();
    downloadPdfDocument(`rentabilidad-ot-${prefix}-${REFERENCE_DATE_ISO}.pdf`, doc);
    pushToast(
      `PDF de rentabilidad descargado (${filteredProfitabilityRows.length} ${filteredProfitabilityRows.length === 1 ? 'OT' : 'OTs'}).`
    );
  };

  const handleDownloadInvoicePdf = (invoice: InvoiceRecord) => {
    const doc = createInvoicePdfDocument({
      companyName: company?.name ?? 'VigiaOps',
      invoice,
      currency,
    });
    const safeNum = invoice.number.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    downloadPdfDocument(`factura-${safeNum}.pdf`, doc);
    pushToast(`PDF de factura ${invoice.number} descargado.`);
  };

  const handleDownloadPurchaseOrderPdf = (po: PurchaseOrderRecord) => {
    const doc = createPurchaseOrderPdfDocument({
      companyName: company?.name ?? 'VigiaOps',
      po,
      currency,
    });
    const safeNum = po.poNumber.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    downloadPdfDocument(`orden-compra-${safeNum}.pdf`, doc);
    pushToast(`PDF de orden de compra ${po.poNumber} descargado.`);
  };

  const handleExportKardexCsv = () => {
    const csv = buildKardexCsv({
      companyName: company?.name ?? 'VigiaOps',
      movements: filteredKardexMovements,
    });
    const prefix = (company?.codePrefix ?? 'VIGIA').toLowerCase();
    downloadCsvFile(`kardex-repuestos-${prefix}-${REFERENCE_DATE_ISO}.csv`, csv);
    pushToast(
      `Kardex CSV exportado (${filteredKardexMovements.length} movimientos).`
    );
  };

  const handleDownloadKardexPdf = () => {
    const doc = createKardexPdfDocument({
      companyName: company?.name ?? 'VigiaOps',
      currency,
      movements: filteredKardexMovements,
      filterLabel: kardexFilterLabel,
    });
    const prefix = (company?.codePrefix ?? 'VIGIA').toLowerCase();
    downloadPdfDocument(`kardex-repuestos-${prefix}-${REFERENCE_DATE_ISO}.pdf`, doc);
    pushToast(
      `Kardex PDF descargado (${filteredKardexMovements.length} movimientos).`
    );
  };

  const handleAddExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amountVal = parseFloat(expAmount);
    if (!expDesc.trim() || Number.isNaN(amountVal) || amountVal <= 0) {
      setExpErr('Ingresa un concepto claro y un importe mayor a 0.');
      return;
    }
    const linkedWo = expWorkOrderId ? workOrderMap[expWorkOrderId] : undefined;
    const created: ExpenseRecord = {
      id: `exp-${Date.now()}`,
      date: REFERENCE_DATE_ISO,
      category: expCat,
      description: expDesc.trim(),
      crewId: expCrewId || undefined,
      siteId: linkedWo?.siteId,
      workOrderId: linkedWo?.id,
      amount: Math.round(amountVal * 100) / 100,
      receiptRef: expReceipt.trim() || `COMP-${Date.now().toString().slice(-4)}`,
    };
    onAddExpense(created);
    setShowExpenseModal(false);
    setExpDesc('');
    setExpAmount('');
    setExpReceipt('');
    setExpWorkOrderId('');
    setExpErr(null);
    pushToast(
      `Gasto de ${fmtMoney(created.amount)} registrado en ${created.category}${linkedWo ? ` (${linkedWo.code})` : ''}.`
    );
  };

  const handleAddPartSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qtyNum = parseInt(partQty, 10);
    const minNum = parseInt(partMin, 10);
    const costNum = parseFloat(partCost);
    if (!partName.trim() || Number.isNaN(qtyNum) || qtyNum < 0 || Number.isNaN(costNum) || costNum <= 0) {
      setPartErr('Completa el nombre, cantidad y costo unitario válido.');
      return;
    }
    const created: SparePartItem = {
      id: `sp-${Date.now()}`,
      sku: `REP-${partCat.slice(0, 3).toUpperCase()}-${String(spareParts.length + 1).padStart(2, '0')}`,
      name: partName.trim(),
      category: partCat,
      quantity: qtyNum,
      minStock: Math.max(1, minNum || 2),
      unit: 'und',
      unitCost: costNum,
      warehouseBin: partBin.trim() || 'Estante General',
    };
    onAddSparePart(created);
    setShowPartModal(false);
    setPartName('');
    setPartErr(null);
    pushToast(`Repuesto ${created.sku} agregado al inventario.`);
  };

  return (
    <div className="space-y-6">
      {/* Interactive Financial & Technical Closure Summary Strip */}
      <section aria-label="Resumen financiero y cierre técnico" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setActiveSubTab('cierres')}
          className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
            activeSubTab === 'cierres'
              ? 'border-slate-900 ring-1 ring-slate-900/15'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Por cerrar / cobrar (Neto)</p>
          <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {fmtMoney(pipelineSummary.pendingBillingEstimate)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {pipelineSummary.listoCierreCount} listas cierre · {pipelineSummary.esperandoOcCount} esperando OC
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('facturas')}
          className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
            activeSubTab === 'facturas'
              ? 'border-blue-600 ring-1 ring-blue-600/20'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Facturado emitido</p>
          <p className="text-xl sm:text-2xl font-bold text-blue-800 mt-1 font-mono tabular-nums">
            {fmtMoney(summary.totalBilled)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Cobrado: {fmtMoney(summary.totalCollected)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('gastos')}
          className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
            activeSubTab === 'gastos'
              ? 'border-amber-600 ring-1 ring-amber-600/20'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Gastos operativos</p>
          <p className="text-xl sm:text-2xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
            {fmtMoney(summary.totalExpenses)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Margen neto: {fmtMoney(summary.netMargin)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('repuestos')}
          className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
            activeSubTab === 'repuestos' || activeSubTab === 'kardex' || activeSubTab === 'ordenes_compra'
              ? 'border-slate-900 ring-1 ring-slate-900/15'
              : summary.lowStockCount > 0
              ? 'border-red-300 hover:border-red-400'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Valor stock repuestos</p>
          <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {fmtMoney(summary.inventoryValue)}
          </p>
          <p
            className={`text-xs mt-1 tabular-nums ${
              summary.lowStockCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'
            }`}
          >
            {summary.lowStockCount} {summary.lowStockCount === 1 ? 'ítem' : 'ítems'} en stock bajo
          </p>
        </button>
      </section>

      {/* Main Panel with Grouped Two-Tier Sub-Tabs */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {(() => {
            const isInventoryGroup =
              activeSubTab === 'repuestos' ||
              activeSubTab === 'kardex' ||
              activeSubTab === 'ordenes_compra';
            const financeTabs = [
              { id: 'cierres' as const, label: `Cierre Técnico y Cobro (${workOrders.length})`, icon: Mail },
              { id: 'rentabilidad' as const, label: `Rentabilidad OT (${profitability.rows.length})`, icon: BarChart3 },
              { id: 'facturas' as const, label: `Facturación (${invoices.length})`, icon: Receipt },
              { id: 'gastos' as const, label: `Gastos (${expenses.length})`, icon: Wallet },
            ];
            const inventoryTabs = [
              { id: 'repuestos' as const, label: `Repuestos (${spareParts.length})`, icon: Package },
              { id: 'kardex' as const, label: `Kardex de Stock (${sparePartMovements.length})`, icon: History },
              { id: 'ordenes_compra' as const, label: `Órdenes de Compra (${purchaseOrders.length})`, icon: ShoppingCart },
            ];
            const visibleTabs = isInventoryGroup ? inventoryTabs : financeTabs;
            return (
              <div className="space-y-2.5 min-w-0 flex-1">
                <div
                  role="tablist"
                  aria-label="Categorías de finanzas e inventario"
                  className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!isInventoryGroup}
                    onClick={() => {
                      if (isInventoryGroup) setActiveSubTab('cierres');
                    }}
                    className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      !isInventoryGroup
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Receipt className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Facturación y Costos</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isInventoryGroup}
                    onClick={() => {
                      if (!isInventoryGroup) setActiveSubTab('repuestos');
                    }}
                    className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                      isInventoryGroup
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Package className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Inventario y Compras</span>
                    {summary.lowStockCount > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-white font-mono text-xs font-bold inline-flex items-center justify-center tabular-nums">
                        {summary.lowStockCount}
                      </span>
                    )}
                  </button>
                </div>

                <div
                  role="tablist"
                  aria-label="Módulos de la categoría seleccionada"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {visibleTabs.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeSubTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setActiveSubTab(tab.id)}
                        className={`min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-50 border border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          <div className="shrink-0">
            {activeSubTab === 'rentabilidad' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrintDocument({ kind: 'profitability' })}
                  className="min-h-[44px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  Imprimir / PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportProfitabilityCsv}
                  className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Exportar CSV contable
                </button>
              </div>
            )}
            {activeSubTab === 'facturas' && (
              <button
                type="button"
                onClick={handleOpenInvoiceModal}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Emitir factura desde OT
              </button>
            )}
            {activeSubTab === 'gastos' && (
              <button
                type="button"
                onClick={() => {
                  setExpErr(null);
                  setShowExpenseModal(true);
                }}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Registrar gasto
              </button>
            )}
            {activeSubTab === 'repuestos' && (
              <button
                type="button"
                onClick={() => {
                  setPartErr(null);
                  setShowPartModal(true);
                }}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Nuevo repuesto
              </button>
            )}
            {activeSubTab === 'kardex' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrintDocument({ kind: 'kardex' })}
                  className="min-h-[44px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  Imprimir / PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportKardexCsv}
                  className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Exportar CSV
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Sub-tab 0: Cierre Técnico y Trazabilidad de Cobro */}
        {activeSubTab === 'cierres' && (
          <div>
            {/* Stage Filter Bar */}
            <div className="px-4 sm:px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'todas', label: `Todas (${workOrders.length})` },
                    {
                      id: 'esperando_oc_emergencia',
                      label: `Esperando OC (${pipelineSummary.esperandoOcCount})`,
                    },
                    {
                      id: 'listo_cierre_tecnico',
                      label: `Listas cierre (${pipelineSummary.listoCierreCount})`,
                    },
                    {
                      id: 'cierre_enviado',
                      label: `Cierre enviado (${pipelineSummary.cierreEnviadoCount})`,
                    },
                    {
                      id: 'facturado_cobrado',
                      label: `Facturadas (${pipelineSummary.facturadoCount + pipelineSummary.cobradoCount})`,
                    },
                  ] as const
                ).map((item) => {
                  const active = closureFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setClosureFilter(item.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500">
                Paquete estándar: OC + Cotización + Orden de Servicio enviados por Gmail
              </p>
            </div>

            {closureRows.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No hay órdenes en esta etapa del cierre técnico.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {closureRows.map(({ order, report, stage, pkg, invoice, site, client }) => {
                  const meta = getTechnicalClosureStageMeta(stage);
                  const netAmount = getOrderEstimatedNetAmount(order);
                  return (
                    <article
                      key={order.id}
                      className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-mono font-bold text-slate-900">{order.code}</span>
                          {pkg.otFolio && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-700">OT N° {pkg.otFolio}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${meta.toneClass}`}>{meta.label}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-slate-800 tabular-nums">
                            {fmtMoney(netAmount)} neto
                          </span>
                        </div>

                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          {order.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                          <span className="font-medium text-slate-800">
                            {client ? `${client.name} · ` : ''}
                            {site?.name ?? 'Sucursal'}
                          </span>
                          <span className="font-mono text-slate-500">
                            Docs {pkg.readyCount}/3:
                          </span>
                          <span
                            className={`font-mono ${
                              pkg.hasOc ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'
                            }`}
                          >
                            {pkg.hasOc ? pkg.ocNumber : 'OC pendiente'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono ${
                              pkg.hasQuote ? 'text-emerald-700 font-semibold' : 'text-amber-700'
                            }`}
                          >
                            {pkg.hasQuote ? pkg.quoteNumber : 'Sin cotización'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              pkg.hasServiceOrder ? 'text-emerald-700 font-semibold' : 'text-slate-500'
                            }
                          >
                            {pkg.hasServiceOrder ? 'OT cerrada' : 'OT en curso'}
                          </span>
                        </div>

                        {stage === 'esperando_oc_emergencia' && (
                          <p className="text-xs text-amber-800 flex items-center gap-1.5 pt-0.5">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            {order.technicalClosure?.emergencyOcRequestedAt
                              ? `OC solicitada el ${order.technicalClosure.emergencyOcRequestedAt.slice(0, 10)} — registra el N° de OC apenas llegue para despachar el cierre.`
                              : 'Emergencia ejecutada sin OC previa — envía OT + Cotización al mandante para solicitar la OC.'}
                          </p>
                        )}

                        {order.technicalClosure?.closureSentAt && (
                          <p className="text-xs text-indigo-800 pt-0.5">
                            Cierre enviado el{' '}
                            <span className="font-mono tabular-nums">
                              {order.technicalClosure.closureSentAt.slice(0, 16).replace('T', ' ')}
                            </span>{' '}
                            a {order.technicalClosure.closureSentTo}
                            {invoice ? ` · Factura ${invoice.number} (${invoice.status})` : ''}
                          </p>
                        )}
                      </div>

                      {/* Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {report && (
                          <button
                            type="button"
                            onClick={() => onOpenFieldReportPrint(order, report)}
                            aria-label={`Ver PDF de ${order.code}`}
                            className="min-h-[42px] px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            Ver PDF
                          </button>
                        )}

                        {stage === 'esperando_oc_emergencia' ? (
                          <button
                            type="button"
                            onClick={() => onOpenTechnicalClosure(order.id)}
                            aria-label={`Pedir o registrar OC de ${order.code}`}
                            className="min-h-[42px] px-3.5 py-2 bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" aria-hidden="true" />
                            Pedir / Registrar OC
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenTechnicalClosure(order.id)}
                            aria-label={`Cierre técnico Gmail de ${order.code}`}
                            className={`min-h-[42px] px-3.5 py-2 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap ${
                              stage === 'listo_cierre_tecnico'
                                ? 'bg-blue-700 hover:bg-blue-800 text-white'
                                : 'border border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                            {stage === 'listo_cierre_tecnico'
                              ? 'Enviar Cierre Gmail'
                              : stage === 'cierre_enviado'
                              ? 'Ver Cierre / Reenviar'
                              : 'Cierre / OC'}
                          </button>
                        )}

                        {!invoice &&
                          (stage === 'cierre_enviado' || stage === 'listo_cierre_tecnico') && (
                            <button
                              type="button"
                              onClick={() => {
                                onCreateInvoiceFromClosure(order);
                                pushToast(
                                  `Factura emitida para ${order.code} (${pkg.ocNumber || 'respaldo comercial'}).`
                                );
                              }}
                              aria-label={`Emitir factura para ${order.code}`}
                              className="min-h-[42px] px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                              Emitir factura
                            </button>
                          )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Sub-tab 1: Rentabilidad Real por OT */}
        {activeSubTab === 'rentabilidad' && (
          <div>
            {/* Compact Margin Summary Strip (flat hairline cells, no nested cards) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
              <div className="p-4">
                <p className="text-xs text-slate-500">Ingreso neto cartera</p>
                <p className="text-base sm:text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {fmtMoney(profitability.summary.totalRevenueNet)}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {profitability.summary.billedOrdersCount} facturadas ({fmtMoney(profitability.summary.billedRevenueNet)})
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500">Mano de obra + Bodega</p>
                <p className="text-base sm:text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {fmtMoney(profitability.summary.totalLaborCost + profitability.summary.totalPartsCost)}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  MO {fmtMoney(profitability.summary.totalLaborCost)} · Rep.{' '}
                  {fmtMoney(profitability.summary.totalPartsCost)}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500">Gastos aprobados en obra</p>
                <p className="text-base sm:text-lg font-bold text-amber-700 font-mono tabular-nums mt-0.5">
                  {fmtMoney(profitability.summary.totalDirectExpenses)}
                </p>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {profitability.summary.unassignedExpenses > 0
                    ? `Sin OT asignada: ${fmtMoney(profitability.summary.unassignedExpenses)}`
                    : '100% imputados a OT'}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-slate-500">Margen operativo real</p>
                <p
                  className={`text-base sm:text-lg font-bold font-mono tabular-nums mt-0.5 ${
                    profitability.summary.totalMargin < 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {fmtMoney(profitability.summary.totalMargin)}
                </p>
                <p className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                  {profitability.summary.avgMarginPercent}% margen promedio ·{' '}
                  {profitability.summary.lowMarginCount} en alerta
                </p>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'todas', label: `Todas las OT (${profitability.rows.length})` },
                    { id: 'facturadas', label: `Facturadas (${profitability.summary.billedOrdersCount})` },
                    {
                      id: 'alerta_margen',
                      label: `Margen bajo / negativo (${profitability.summary.lowMarginCount})`,
                    },
                  ] as const
                ).map((item) => {
                  const active = profitabilityFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setProfitabilityFilter(item.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500">
                Cruza ingreso facturable vs mano de obra, repuestos descontados de bodega y gastos aprobados
              </p>
            </div>

            {filteredProfitabilityRows.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No hay órdenes de trabajo en este filtro de rentabilidad.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredProfitabilityRows.map((row) => {
                  const isNegative = row.grossMargin < 0;
                  const isLowMargin = !isNegative && row.revenueNet > 0 && row.marginPercent < 15;
                  const linkedOrder = workOrderMap[row.workOrderId];
                  const linkedReport = reportByWoId[row.workOrderId];

                  return (
                    <article
                      key={row.workOrderId}
                      className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-mono font-bold text-slate-900">{row.code}</span>
                          {row.otFolio && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-700">OT N° {row.otFolio}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            {row.clientName} · {row.siteName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-mono ${
                              row.isBilled ? 'text-blue-800 font-semibold' : 'text-slate-600'
                            }`}
                          >
                            {row.invoiceNumber
                              ? `${row.invoiceNumber} (${row.invoiceStatus})`
                              : `Valor ref. (${row.status})`}
                          </span>
                        </div>

                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          {row.title}
                        </h3>

                        <p className="text-xs text-slate-600 font-mono tabular-nums">
                          MO: {fmtMoney(row.laborCost)} · Repuestos bodega:{' '}
                          <strong className="text-slate-900">{fmtMoney(row.partsCost)}</strong> ·
                          Gastos OT: {fmtMoney(row.directExpensesApproved)}
                          {row.directExpensesPending > 0
                            ? ` · Pend. aprob.: ${fmtMoney(row.directExpensesPending)}`
                            : ''}
                          {' · '}Costo total: {fmtMoney(row.totalCost)}
                        </p>
                      </div>

                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-4 shrink-0">
                        <div className="text-left lg:text-right">
                          <p className="text-xs text-slate-500 font-mono tabular-nums">
                            Neto: {fmtMoney(row.revenueNet)}
                          </p>
                          <p
                            className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
                              isNegative
                                ? 'text-red-700'
                                : isLowMargin
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {fmtMoney(row.grossMargin)} ({row.marginPercent}%)
                          </p>
                          <p
                            className={`text-xs font-semibold inline-flex items-center gap-1 ${
                              isNegative
                                ? 'text-red-700'
                                : isLowMargin
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {isNegative ? (
                              <>
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                Margen negativo
                              </>
                            ) : isLowMargin ? (
                              <>
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                Margen ajustado
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                Margen saludable
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {linkedOrder && linkedReport && (
                            <button
                              type="button"
                              onClick={() => onOpenFieldReportPrint(linkedOrder, linkedReport)}
                              className="min-h-[40px] px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl whitespace-nowrap"
                            >
                              Ver OT
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenTechnicalClosure(row.workOrderId)}
                            className="min-h-[40px] px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl whitespace-nowrap"
                          >
                            Cierre / Cobro
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Sub-tab 1: Facturación */}
        {activeSubTab === 'facturas' && (
          <div className="divide-y divide-slate-100">
            {invoices.slice(0, invoicesVisibleCount).map((inv) => {
              const totals = calculateInvoiceTotals(inv);
              const statusColor =
                inv.status === 'Pagada'
                  ? 'text-emerald-700'
                  : inv.status === 'Vencida'
                  ? 'text-red-700'
                  : 'text-blue-700';

              return (
                <div
                  key={inv.id}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">{inv.number}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusColor}`}>{inv.status}</span>
                      {inv.purchaseOrderNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">{inv.purchaseOrderNumber}</span>
                        </>
                      )}
                      {inv.otFolio && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">OT N° {inv.otFolio}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Emisión: {inv.issueDate}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Vence: {inv.dueDate}</span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">{inv.clientName}</h3>
                    <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                      {inv.items.map((item) => (
                        <li key={item.id} className="tabular-nums">
                          {item.qty}× {item.description} ({fmtMoney(item.unitPrice)})
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-4 shrink-0">
                    <div className="text-left lg:text-right">
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        Neto {fmtMoney(totals.subtotal)} + IVA ({Math.round(inv.taxRate * 100)}%){' '}
                        {fmtMoney(totals.tax)}
                      </p>
                      <p className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                        {fmtMoney(totals.total)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPrintDocument({ kind: 'invoice', invoice: inv })}
                        aria-label={`Imprimir o descargar PDF de factura ${inv.number}`}
                        className="min-h-[44px] px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        Imprimir / PDF
                      </button>
                      {inv.status !== 'Pagada' ? (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateInvoiceStatus(inv.id, 'Pagada');
                            pushToast(`Factura ${inv.number} marcada como pagada.`);
                          }}
                          className="min-h-[44px] px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Marcar pagada
                        </button>
                      ) : (
                        <span className="text-xs font-semibold text-emerald-700 px-3 py-2">
                          Cobro conciliado
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            <ShowMoreButton
              remaining={invoices.length - invoicesVisibleCount}
              label="Mostrar más facturas"
              onClick={() => setInvoicesVisibleCount((prev) => prev + 30)}
              className="px-4 py-3"
            />
          </div>
        )}

        {/* Sub-tab 2: Control de Gastos */}
        {activeSubTab === 'gastos' && (
          <div className="divide-y divide-slate-100">
            {expenses.slice(0, expensesVisibleCount).map((exp) => {
              const crew = exp.crewId ? crewMap[exp.crewId] : undefined;
              const linkedWo = exp.workOrderId ? workOrderMap[exp.workOrderId] : undefined;
              const statusLabel =
                exp.approvalStatus === 'pendiente'
                  ? 'Pendiente aprobación'
                  : exp.approvalStatus === 'rechazado'
                  ? 'Rechazado'
                  : 'Aprobado';
              const statusClass =
                exp.approvalStatus === 'pendiente'
                  ? 'text-amber-700 font-semibold'
                  : exp.approvalStatus === 'rechazado'
                  ? 'text-red-700 font-semibold'
                  : 'text-emerald-700 font-semibold';

              return (
                <div
                  key={exp.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">{exp.date}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-800">{exp.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Ref. {exp.receiptRef}</span>
                      <span aria-hidden="true">·</span>
                      <span className={statusClass}>{statusLabel}</span>
                      {linkedWo && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-blue-800">
                            OT {linkedWo.code}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm sm:text-base font-semibold text-slate-900 mt-1">
                      {exp.description}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {crew ? `Imputado a: ${crew.name}` : 'Gasto operativo'}
                      {linkedWo ? ` · Obra: ${linkedWo.title}` : ''}
                    </p>
                  </div>
                  <p className="text-base sm:text-lg font-bold text-slate-900 font-mono tabular-nums shrink-0">
                    {fmtMoney(exp.amount)}
                  </p>
                </div>
              );
            })}
            <ShowMoreButton
              remaining={expenses.length - expensesVisibleCount}
              label="Mostrar más gastos"
              onClick={() => setExpensesVisibleCount((prev) => prev + 30)}
              className="px-4 py-3"
            />
          </div>
        )}

        {/* Sub-tab 3: Inventario de Repuestos */}
        {activeSubTab === 'repuestos' && (
          <div className="divide-y divide-slate-100">
            {spareParts.map((part) => {
              const isLow = part.quantity <= part.minStock;
              return (
                <div
                  key={part.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">{part.sku}</span>
                      <span aria-hidden="true">·</span>
                      <span>{part.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{part.warehouseBin}</span>
                      {isLow && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-red-700 inline-flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                            Stock bajo (mín. {part.minStock})
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-1">
                      {part.name}
                    </h3>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Costo unitario: {fmtMoney(part.unitCost)} · Valorizado:{' '}
                      {fmtMoney(part.quantity * part.unitCost)}
                    </p>
                    {part.lastConsumption && (
                      <p className="text-xs text-blue-800 mt-0.5 font-mono tabular-nums">
                        Último consumo en obra: OT N° {part.lastConsumption.otFolio} (-
                        {part.lastConsumption.quantity} {part.unit}) · {part.lastConsumption.date} ·{' '}
                        {part.lastConsumption.technician}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onAdjustPartStock(part.id, -1)}
                      disabled={part.quantity <= 0}
                      aria-label={`Descontar 1 unidad de ${part.name}`}
                      className="min-h-[44px] min-w-[44px] border border-slate-200 hover:bg-slate-100 disabled:opacity-40 rounded-xl flex items-center justify-center text-slate-800"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <div className="min-w-[74px] text-center">
                      <p
                        className={`text-lg font-bold font-mono tabular-nums ${
                          isLow ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {part.quantity}
                      </p>
                      <p className="text-xs text-slate-500">{part.unit}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onAdjustPartStock(part.id, 1)}
                      aria-label={`Sumar 1 unidad de ${part.name}`}
                      className="min-h-[44px] min-w-[44px] border border-slate-200 hover:bg-slate-100 rounded-xl flex items-center justify-center text-slate-800"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Sub-tab 6: Órdenes de Compra de Repuestos */}
        {activeSubTab === 'ordenes_compra' && (
          <div className="divide-y divide-slate-100">
            <div className="p-4 sm:p-5 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Órdenes de compra a proveedores
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Reposición automática de insumos bajo stock mínimo y confirmación de ingreso a bodega.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const res = onCreatePurchaseOrder();
                  pushToast(res.message);
                }}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Generar OC por Stock Crítico
              </button>
            </div>

            {purchaseOrders.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  No hay órdenes de compra registradas
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Usa el botón superior para generar una OC automática con los repuestos bajo mínimo.
                </p>
              </div>
            ) : (
              purchaseOrders.slice(0, purchaseOrdersVisibleCount).map((po) => {
                const isReceived = po.status === 'recibida';
                const isCancelled = po.status === 'cancelada';
                const statusColor = isReceived
                  ? 'text-emerald-700'
                  : isCancelled
                  ? 'text-slate-500'
                  : 'text-amber-700';
                const statusLabel = isReceived
                  ? `Recibida · ${po.receivedAt ?? ''}`
                  : isCancelled
                  ? 'Anulada'
                  : 'Emitida · Pendiente recepción';

                return (
                  <article
                    key={po.id}
                    className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                  >
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono font-bold text-slate-900">{po.poNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800">{po.supplierName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">Creada: {po.createdAt}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                      </div>

                      <p className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                        Total OC: {fmtMoney(po.totalAmount)}
                      </p>
                      {po.notes && <p className="text-xs text-slate-600">{po.notes}</p>}

                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        {po.items.map((item, idx) => (
                          <div
                            key={`${po.id}-${item.sparePartId}-${idx}`}
                            className="flex items-center justify-between gap-4 text-xs font-mono tabular-nums text-slate-700"
                          >
                            <span className="truncate">
                              [{item.sku}] {item.name} × {item.qty}
                            </span>
                            <span className="shrink-0 font-semibold text-slate-900">
                              {fmtMoney(item.qty * item.unitCost)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPrintDocument({ kind: 'po', po })}
                        aria-label={`Imprimir o descargar PDF de orden de compra ${po.poNumber}`}
                        className="min-h-[44px] px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        Imprimir / PDF
                      </button>
                      {po.status === 'emitida' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              const res = onReceivePurchaseOrder(po.id);
                              pushToast(res.message);
                            }}
                            aria-label={`Recibir orden de compra ${po.poNumber}`}
                            className="min-h-[44px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            Recibir e ingresar stock
                          </button>
                          {onCancelPurchaseOrder && (
                            <button
                              type="button"
                              onClick={() => {
                                const res = onCancelPurchaseOrder(po.id);
                                pushToast(res.message);
                              }}
                              className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium rounded-xl whitespace-nowrap cursor-pointer"
                            >
                              Anular
                            </button>
                          )}
                        </>
                      ) : (
                        <span className={`text-xs font-semibold ${statusColor}`}>
                          {isReceived
                            ? `Ingresada a bodega por ${po.receivedBy ?? 'Supervisor'}`
                            : 'Orden cancelada'}
                        </span>
                      )}
                    </div>
                  </article>
                );
              })
            )}
            <ShowMoreButton
              remaining={purchaseOrders.length - purchaseOrdersVisibleCount}
              label="Mostrar más órdenes de compra"
              onClick={() => setPurchaseOrdersVisibleCount((prev) => prev + 30)}
            />
          </div>
        )}

        {/* Sub-tab: Kardex de Stock (Historial de Movimientos de Repuestos) */}
        {activeSubTab === 'kardex' && (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="search"
                value={kardexSearch}
                onChange={(e) => setKardexSearch(e.target.value)}
                placeholder="Buscar por SKU, OT, OC, técnico o detalle..."
                aria-label="Buscar en Kardex de repuestos"
                className="min-h-[42px] px-3.5 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
              <select
                aria-label="Filtrar por tipo de movimiento"
                value={kardexTypeFilter}
                onChange={(e) => setKardexTypeFilter(e.target.value as 'todos' | SparePartMovementType)}
                className="min-h-[42px] px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl"
              >
                <option value="todos">Todos los tipos de movimiento</option>
                <option value="salida_ot">Salida a OT (Consumo en terreno)</option>
                <option value="devolucion_ot">Devolución desde OT</option>
                <option value="entrada_oc">Entrada por OC Proveedor</option>
                <option value="ajuste_manual">Ajuste Manual en Bodega</option>
              </select>
              <select
                aria-label="Filtrar por repuesto SKU"
                value={kardexPartFilter}
                onChange={(e) => setKardexPartFilter(e.target.value)}
                className="min-h-[42px] px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl"
              >
                <option value="todos">Todos los repuestos ({spareParts.length})</option>
                {spareParts.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.sku} — {sp.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                <p className="text-xs font-medium text-slate-500">Movimientos</p>
                <p className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {filteredKardexMovements.length}
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                <p className="text-xs font-medium text-slate-500">Entradas (+)</p>
                <p className="text-lg font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                  +{kardexTotals.entries} und
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                <p className="text-xs font-medium text-slate-500">Salidas (-)</p>
                <p className="text-lg font-bold text-red-700 font-mono tabular-nums mt-0.5">
                  -{kardexTotals.exits} und
                </p>
              </div>
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70">
                <p className="text-xs font-medium text-slate-500">Volumen valorizado</p>
                <p className="text-lg font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                  {fmtMoney(kardexTotals.totalValue)}
                </p>
              </div>
            </div>

            {filteredKardexMovements.length === 0 ? (
              <div className="p-8 border border-dashed border-slate-200 rounded-2xl text-center text-xs text-slate-500">
                No hay movimientos de inventario registrados para el filtro seleccionado. Cada consumo en Planilla/OT, recepción de OC o ajuste manual aparecerá aquí automáticamente.
              </div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 pl-4 pr-2">Fecha</th>
                        <th className="py-2.5 px-2">Tipo</th>
                        <th className="py-2.5 px-2">SKU / Repuesto</th>
                        <th className="py-2.5 px-2 text-right">Var.</th>
                        <th className="py-2.5 px-2 text-right">Saldo</th>
                        <th className="py-2.5 px-2 text-right">Valorizado</th>
                        <th className="py-2.5 px-2">Referencia OT / OC</th>
                        <th className="py-2.5 pl-2 pr-4">Responsable y Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredKardexMovements.slice(0, kardexVisibleCount).map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50/60">
                          <td className="py-2.5 pl-4 pr-2 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                            {m.date}
                          </td>
                          <td className="py-2.5 px-2 font-semibold text-slate-800 whitespace-nowrap">
                            {KARDEX_MOVEMENT_LABELS[m.type]}
                          </td>
                          <td className="py-2.5 px-2">
                            <p className="font-mono font-semibold text-slate-900">{m.sku}</p>
                            <p className="text-xs text-slate-600">{m.partName}</p>
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                              m.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {m.resultingStock}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                            {fmtMoney(Math.abs(m.quantityDelta) * m.unitCost)}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-slate-800 whitespace-nowrap">
                            {m.otFolio ? `OT N° ${m.otFolio}` : m.purchaseOrderNumber || m.workOrderCode || '—'}
                          </td>
                          <td className="py-2.5 pl-2 pr-4">
                            <p className="font-medium text-slate-900">{m.technicianName}</p>
                            {m.notes && <p className="text-xs text-slate-500">{m.notes}</p>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Kardex Cards */}
                <div className="md:hidden divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {filteredKardexMovements.slice(0, kardexVisibleCount).map((m) => (
                    <div key={m.id} className="p-3.5 bg-white space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {m.sku} · {m.date}
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            m.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta} (Saldo {m.resultingStock})
                        </span>
                      </div>
                      <p className="font-semibold text-slate-900">{m.partName}</p>
                      <p className="text-slate-600">
                        {KARDEX_MOVEMENT_LABELS[m.type]} ·{' '}
                        {m.otFolio ? `OT N° ${m.otFolio}` : m.purchaseOrderNumber || m.workOrderCode || 'Bodega'} ·{' '}
                        {m.technicianName}
                      </p>
                      {m.notes && <p className="text-xs text-slate-500">{m.notes}</p>}
                    </div>
                  ))}
                </div>

                {filteredKardexMovements.length > kardexVisibleCount && (
                  <div className="pt-1 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setKardexVisibleCount((prev) => prev + 30)}
                      className="min-h-[40px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                    >
                      Mostrar más movimientos ({filteredKardexMovements.length - kardexVisibleCount} restantes)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {/* Modal: Create Invoice */}
      {showInvoiceModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-inv-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="new-inv-title" className="text-base font-bold text-slate-900">
                Emitir factura desde orden de trabajo
              </h2>
              <button
                type="button"
                onClick={() => setShowInvoiceModal(false)}
                aria-label="Cerrar emisión de factura"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateInvoiceSubmit} className="p-5 space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Orden de trabajo *</span>
                <select
                  value={invWoId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setInvWoId(nextId);
                    const wo = workOrders.find((w) => w.id === nextId);
                    if (wo) {
                      setInvLabor(String(wo.laborCost));
                      setInvParts(String(wo.partsCost));
                    }
                  }}
                  className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  {workOrders.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {siteMap[w.siteId]?.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Mano de obra ({currency}) *</span>
                  <input
                    type="number"
                    min={1}
                    step={currency === 'CLP' ? '1' : '0.01'}
                    required
                    value={invLabor}
                    onChange={(e) => setInvLabor(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Repuestos ({currency})</span>
                  <input
                    type="number"
                    min={0}
                    step={currency === 'CLP' ? '1' : '0.01'}
                    value={invParts}
                    onChange={(e) => setInvParts(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

              <p className="text-xs text-slate-500">
                Se aplicará IVA estándar de {Math.round(defaultTaxRate * 100)}% ({currency}).
              </p>

              {invErr && <p className="text-xs text-red-700">{invErr}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowInvoiceModal(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl"
                >
                  Emitir factura
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Register Expense */}
      {showExpenseModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-exp-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="new-exp-title" className="text-base font-bold text-slate-900">
                Registrar gasto operativo
              </h2>
              <button
                type="button"
                onClick={() => setShowExpenseModal(false)}
                aria-label="Cerrar registro de gasto"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddExpenseSubmit} className="p-5 space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Concepto del gasto *</span>
                <input
                  type="text"
                  required
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Ej. Combustible unidad 01 / Pernos grado 8"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Categoría</span>
                  <select
                    value={expCat}
                    onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Importe ({currency}) *</span>
                  <input
                    type="number"
                    min={currency === 'CLP' ? 1 : 0.01}
                    step={currency === 'CLP' ? '1' : '0.01'}
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="0"
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Cuadrilla</span>
                  <select
                    value={expCrewId}
                    onChange={(e) => setExpCrewId(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {crews.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">N° Comprobante</span>
                  <input
                    type="text"
                    value={expReceipt}
                    onChange={(e) => setExpReceipt(e.target.value)}
                    placeholder="Ej. BOL-4092"
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Imputar a Orden de Trabajo (para margen por OT)
                </span>
                <select
                  aria-label="Orden de trabajo imputada"
                  value={expWorkOrderId}
                  onChange={(e) => setExpWorkOrderId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="">Sin OT específica (gasto general)</option>
                  {workOrders.map((wo) => (
                    <option key={wo.id} value={wo.id}>
                      {wo.code} — {siteMap[wo.siteId]?.name ?? wo.title}
                    </option>
                  ))}
                </select>
              </label>

              {expErr && <p className="text-xs text-red-700">{expErr}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExpenseModal(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl"
                >
                  Guardar gasto
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Spare Part */}
      {showPartModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-part-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="new-part-title" className="text-base font-bold text-slate-900">
                Registrar repuesto en almacén
              </h2>
              <button
                type="button"
                onClick={() => setShowPartModal(false)}
                aria-label="Cerrar registro de repuesto"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddPartSubmit} className="p-5 space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Nombre del repuesto *</span>
                <input
                  type="text"
                  required
                  value={partName}
                  onChange={(e) => setPartName(e.target.value)}
                  placeholder="Ej. Contactor inversor de giro 380V"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <OperationCategorySelect
                  label="Operación / Categoría"
                  value={partCat}
                  onChange={setPartCat}
                  customCategories={customCategories}
                  onAddCustomCategory={onAddCustomCategory}
                  selectClassName="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900"
                />

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Ubicación almacén</span>
                  <input
                    type="text"
                    value={partBin}
                    onChange={(e) => setPartBin(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Stock inicial</span>
                  <input
                    type="number"
                    min={0}
                    value={partQty}
                    onChange={(e) => setPartQty(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Stock mín.</span>
                  <input
                    type="number"
                    min={1}
                    value={partMin}
                    onChange={(e) => setPartMin(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Costo ({currency})</span>
                  <input
                    type="number"
                    min={currency === 'CLP' ? 1 : 0.5}
                    step={currency === 'CLP' ? '1' : '0.01'}
                    value={partCost}
                    onChange={(e) => setPartCost(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

              {partErr && <p className="text-xs text-red-700">{partErr}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPartModal(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl"
                >
                  Guardar repuesto
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Financial Document Modal (Profitability / Invoice / Purchase Order) */}
      {printDocument?.kind === 'profitability' && (
        <PrintableDocumentModal
          title="Reporte de Rentabilidad por Orden de Trabajo"
          subtitle={`Filtro: ${profitabilityFilterLabel} · Moneda: ${currency} · ${filteredProfitabilityRows.length} OT(s)`}
          companyName={company?.name ?? 'VigiaOps'}
          onDownloadPdf={handleDownloadProfitabilityPdf}
          onClose={() => setPrintDocument(null)}
        >
          <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Ingreso neto cartera</p>
              <p className="text-base font-bold font-mono tabular-nums">
                {fmtMoney(profitability.summary.totalRevenueNet)}
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Mano de obra + Repuestos</p>
              <p className="text-base font-bold font-mono tabular-nums">
                {fmtMoney(profitability.summary.totalLaborCost + profitability.summary.totalPartsCost)}
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Gastos aprobados</p>
              <p className="text-base font-bold font-mono tabular-nums">
                {fmtMoney(profitability.summary.totalDirectExpenses)}
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Margen operativo</p>
              <p className="text-base font-bold font-mono tabular-nums">
                {fmtMoney(profitability.summary.totalMargin)} ({profitability.summary.avgMarginPercent}%)
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-slate-800 text-xs uppercase tracking-wider text-slate-600">
                  <th className="py-2 pr-2">OT / Folio</th>
                  <th className="py-2 px-2">Cliente y Sucursal</th>
                  <th className="py-2 px-2">Facturación</th>
                  <th className="py-2 px-2 text-right">Neto</th>
                  <th className="py-2 px-2 text-right">MO</th>
                  <th className="py-2 px-2 text-right">Repuestos</th>
                  <th className="py-2 px-2 text-right">Gastos OT</th>
                  <th className="py-2 px-2 text-right">Costo Total</th>
                  <th className="py-2 pl-2 text-right">Margen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                {filteredProfitabilityRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-6 text-center font-sans text-slate-500">
                      No hay órdenes en el filtro actual.
                    </td>
                  </tr>
                ) : (
                  filteredProfitabilityRows.map((row) => (
                    <tr key={row.workOrderId} className="print-avoid-break">
                      <td className="py-2 pr-2 font-semibold text-slate-900">
                        {row.code}
                        {row.otFolio ? ` · ${row.otFolio}` : ''}
                      </td>
                      <td className="py-2 px-2 font-sans">
                        <p className="font-medium text-slate-900">{row.clientName}</p>
                        <p className="text-xs text-slate-500">{row.siteName}</p>
                      </td>
                      <td className="py-2 px-2 font-sans text-xs">
                        {row.invoiceNumber ? `${row.invoiceNumber} (${row.invoiceStatus})` : row.status}
                      </td>
                      <td className="py-2 px-2 text-right">{fmtMoney(row.revenueNet)}</td>
                      <td className="py-2 px-2 text-right">{fmtMoney(row.laborCost)}</td>
                      <td className="py-2 px-2 text-right">{fmtMoney(row.partsCost)}</td>
                      <td className="py-2 px-2 text-right">{fmtMoney(row.directExpensesApproved)}</td>
                      <td className="py-2 px-2 text-right">{fmtMoney(row.totalCost)}</td>
                      <td className="py-2 pl-2 text-right font-bold">
                        {fmtMoney(row.grossMargin)} ({row.marginPercent}%)
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PrintableDocumentModal>
      )}

      {printDocument?.kind === 'invoice' && (
        <PrintableDocumentModal
          title={`Comprobante de Facturación · ${printDocument.invoice.number}`}
          subtitle={`Cliente: ${printDocument.invoice.clientName} · Estado: ${printDocument.invoice.status}`}
          companyName={company?.name ?? 'VigiaOps'}
          documentCode={printDocument.invoice.number}
          maxWidthClass="max-w-3xl"
          onDownloadPdf={() => handleDownloadInvoicePdf(printDocument.invoice)}
          onClose={() => setPrintDocument(null)}
        >
          {(() => {
            const inv = printDocument.invoice;
            const totals = calculateInvoiceTotals(inv);
            return (
              <>
                <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
                  <div>
                    <p className="text-slate-500">Mandante / Cliente</p>
                    <p className="font-bold text-slate-900 text-sm">{inv.clientName}</p>
                  </div>
                  <div className="sm:text-right font-mono tabular-nums">
                    <p>Emisión: {inv.issueDate} · Vencimiento: {inv.dueDate}</p>
                    <p>
                      {inv.purchaseOrderNumber ? `OC: ${inv.purchaseOrderNumber}` : 'Sin OC'}
                      {inv.otFolio ? ` · OT N° ${inv.otFolio}` : ''}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b-2 border-slate-800 text-xs uppercase tracking-wider text-slate-600">
                        <th className="py-2 pr-2">N°</th>
                        <th className="py-2 px-2">Descripción del ítem</th>
                        <th className="py-2 px-2 text-right">Cant.</th>
                        <th className="py-2 px-2 text-right">Precio Unit.</th>
                        <th className="py-2 pl-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {inv.items.map((item, idx) => (
                        <tr key={item.id} className="print-avoid-break">
                          <td className="py-2 pr-2 font-mono">{idx + 1}</td>
                          <td className="py-2 px-2">{item.description}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{item.qty}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">
                            {fmtMoney(item.unitPrice)}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold">
                            {fmtMoney(item.qty * item.unitPrice)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="print-avoid-break flex justify-end">
                  <div className="w-full sm:w-72 border border-slate-200 rounded-lg p-3.5 space-y-1.5 text-xs font-mono tabular-nums bg-slate-50">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Subtotal Neto</span>
                      <span>{fmtMoney(totals.subtotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">IVA ({Math.round(inv.taxRate * 100)}%)</span>
                      <span>{fmtMoney(totals.tax)}</span>
                    </div>
                    <div className="flex justify-between pt-1.5 border-t border-slate-300 text-sm font-bold text-slate-900">
                      <span>TOTAL FACTURA</span>
                      <span>{fmtMoney(totals.total)}</span>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </PrintableDocumentModal>
      )}

      {printDocument?.kind === 'po' && (
        <PrintableDocumentModal
          title={`Orden de Compra de Repuestos · ${printDocument.po.poNumber}`}
          subtitle={`Proveedor: ${printDocument.po.supplierName} · Creada: ${printDocument.po.createdAt}`}
          companyName={company?.name ?? 'VigiaOps'}
          documentCode={printDocument.po.poNumber}
          maxWidthClass="max-w-3xl"
          onDownloadPdf={() => handleDownloadPurchaseOrderPdf(printDocument.po)}
          onClose={() => setPrintDocument(null)}
        >
          {(() => {
            const po = printDocument.po;
            const statusText =
              po.status === 'recibida'
                ? `Recibida el ${po.receivedAt ?? ''}${po.receivedBy ? ` por ${po.receivedBy}` : ''}`
                : po.status === 'cancelada'
                ? 'Anulada'
                : 'Emitida · Pendiente de recepción en bodega';
            return (
              <>
                <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
                  <div>
                    <p className="text-slate-500">Proveedor</p>
                    <p className="font-bold text-slate-900 text-sm">{po.supplierName}</p>
                    {po.notes && <p className="text-slate-600 mt-1">{po.notes}</p>}
                  </div>
                  <div className="sm:text-right font-mono tabular-nums">
                    <p className="font-semibold text-slate-900">{po.poNumber}</p>
                    <p>Estado: {statusText}</p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b-2 border-slate-800 text-xs uppercase tracking-wider text-slate-600">
                        <th className="py-2 pr-2">SKU</th>
                        <th className="py-2 px-2">Repuesto / Insumo</th>
                        <th className="py-2 px-2 text-right">Cant.</th>
                        <th className="py-2 px-2 text-right">Costo Unit.</th>
                        <th className="py-2 pl-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {po.items.map((item, idx) => (
                        <tr key={`${po.id}-${item.sparePartId}-${idx}`} className="print-avoid-break">
                          <td className="py-2 pr-2 font-mono">{item.sku}</td>
                          <td className="py-2 px-2">{item.name}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">{item.qty}</td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums">
                            {fmtMoney(item.unitCost)}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold">
                            {fmtMoney(item.qty * item.unitCost)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="print-avoid-break flex justify-end">
                  <div className="w-full sm:w-64 border border-slate-200 rounded-lg p-3.5 text-xs font-mono tabular-nums bg-slate-50 flex justify-between items-center font-bold text-slate-900">
                    <span>TOTAL OC</span>
                    <span className="text-sm">{fmtMoney(po.totalAmount)}</span>
                  </div>
                </div>

                <div className="print-avoid-break grid grid-cols-2 gap-8 pt-8 text-center text-xs text-slate-600">
                  <div className="border-t border-slate-400 pt-1.5">
                    Autorización Compras / Administración
                  </div>
                  <div className="border-t border-slate-400 pt-1.5">
                    Recepción Bodega{po.receivedBy ? `: ${po.receivedBy}` : ''}
                  </div>
                </div>
              </>
            );
          })()}
        </PrintableDocumentModal>
      )}

      {printDocument?.kind === 'kardex' && (
        <PrintableDocumentModal
          title="Kardex de Movimientos de Repuestos e Insumos"
          subtitle={`${kardexFilterLabel} · ${filteredKardexMovements.length} movimiento(s)`}
          companyName={company?.name ?? 'VigiaOps'}
          onDownloadPdf={handleDownloadKardexPdf}
          onClose={() => setPrintDocument(null)}
        >
          <div className="print-avoid-break grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Movimientos</p>
              <p className="text-base font-bold font-mono tabular-nums">{filteredKardexMovements.length}</p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Entradas (+)</p>
              <p className="text-base font-bold font-mono tabular-nums text-emerald-700">
                +{kardexTotals.entries} und
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Salidas (-)</p>
              <p className="text-base font-bold font-mono tabular-nums text-red-700">
                -{kardexTotals.exits} und
              </p>
            </div>
            <div className="border border-slate-200 rounded-lg p-3">
              <p className="text-xs text-slate-500">Volumen valorizado</p>
              <p className="text-base font-bold font-mono tabular-nums">
                {fmtMoney(kardexTotals.totalValue)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-slate-800 text-xs uppercase tracking-wider text-slate-600">
                  <th className="py-2 pr-2">Fecha</th>
                  <th className="py-2 px-2">Tipo</th>
                  <th className="py-2 px-2">SKU</th>
                  <th className="py-2 px-2">Repuesto</th>
                  <th className="py-2 px-2 text-right">Var.</th>
                  <th className="py-2 px-2 text-right">Saldo</th>
                  <th className="py-2 px-2">Ref. OT / OC</th>
                  <th className="py-2 pl-2">Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredKardexMovements.map((m) => (
                  <tr key={m.id} className="print-avoid-break">
                    <td className="py-2 pr-2 font-mono tabular-nums">{m.date}</td>
                    <td className="py-2 px-2">{KARDEX_MOVEMENT_LABELS[m.type]}</td>
                    <td className="py-2 px-2 font-mono">{m.sku}</td>
                    <td className="py-2 px-2">{m.partName}</td>
                    <td
                      className={`py-2 px-2 text-right font-mono font-bold tabular-nums ${
                        m.quantityDelta > 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">{m.resultingStock}</td>
                    <td className="py-2 px-2 font-mono">
                      {m.otFolio ? `OT N° ${m.otFolio}` : m.purchaseOrderNumber || m.workOrderCode || '—'}
                    </td>
                    <td className="py-2 pl-2">{m.technicianName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </PrintableDocumentModal>
      )}
    </div>
  );
};
