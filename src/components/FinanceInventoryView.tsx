import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Package,
  Plus,
  Receipt,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AssetCategory,
  CrewTeam,
  ExpenseCategory,
  ExpenseRecord,
  InvoiceRecord,
  InvoiceStatus,
  SiteLocation,
  SparePartItem,
  WorkOrder,
} from '../types/logistics';
import {
  calculateFinancialSummary,
  calculateInvoiceTotals,
  formatCurrency,
} from '../utils/logisticsEngine';
import { REFERENCE_DATE_ISO } from '../data/seedData';

interface FinanceInventoryViewProps {
  invoices: InvoiceRecord[];
  expenses: ExpenseRecord[];
  spareParts: SparePartItem[];
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  crews: CrewTeam[];
  onUpdateInvoiceStatus: (invoiceId: string, status: InvoiceStatus) => void;
  onCreateInvoice: (invoice: InvoiceRecord) => void;
  onAddExpense: (expense: ExpenseRecord) => void;
  onAdjustPartStock: (partId: string, delta: number) => void;
  onAddSparePart: (part: SparePartItem) => void;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Repuestos',
  'Combustible',
  'Peajes y Estacionamiento',
  'Alquiler Equipos',
  'Viáticos',
];

const ASSET_CATEGORIES: AssetCategory[] = [
  'Puerta de Emergencia',
  'Cortina Metálica',
  'Aire Acondicionado',
  'Sistema Eléctrico',
  'Puerta de Seguridad',
  'Iluminación',
];

export const FinanceInventoryView: React.FC<FinanceInventoryViewProps> = ({
  invoices,
  expenses,
  spareParts,
  workOrders,
  sites,
  crews,
  onUpdateInvoiceStatus,
  onCreateInvoice,
  onAddExpense,
  onAdjustPartStock,
  onAddSparePart,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'facturas' | 'gastos' | 'repuestos'>('facturas');
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showPartModal, setShowPartModal] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Invoice form
  const [invWoId, setInvWoId] = useState(workOrders[0]?.id ?? '');
  const [invLabor, setInvLabor] = useState('260');
  const [invParts, setInvParts] = useState('120');
  const [invErr, setInvErr] = useState<string | null>(null);

  // Expense form
  const [expDesc, setExpDesc] = useState('');
  const [expCat, setExpCat] = useState<ExpenseCategory>('Combustible');
  const [expAmount, setExpAmount] = useState('');
  const [expReceipt, setExpReceipt] = useState('');
  const [expCrewId, setExpCrewId] = useState(crews[0]?.id ?? '');
  const [expErr, setExpErr] = useState<string | null>(null);

  // Spare part form
  const [partName, setPartName] = useState('');
  const [partCat, setPartCat] = useState<AssetCategory>('Puerta de Emergencia');
  const [partQty, setPartQty] = useState('5');
  const [partMin, setPartMin] = useState('3');
  const [partCost, setPartCost] = useState('45');
  const [partBin, setPartBin] = useState('Estante A-05');
  const [partErr, setPartErr] = useState<string | null>(null);

  const summary = useMemo(
    () => calculateFinancialSummary(invoices, expenses, spareParts),
    [invoices, expenses, spareParts]
  );

  const siteMap = useMemo(() => {
    const map: Record<string, SiteLocation> = {};
    for (const s of sites) map[s.id] = s;
    return map;
  }, [sites]);

  const crewMap = useMemo(() => {
    const map: Record<string, CrewTeam> = {};
    for (const c of crews) map[c.id] = c;
    return map;
  }, [crews]);

  const handleOpenInvoiceModal = () => {
    const defaultWo = workOrders[0];
    setInvWoId(defaultWo?.id ?? '');
    setInvLabor(String(defaultWo?.laborCost ?? 240));
    setInvParts(String(defaultWo?.partsCost ?? 90));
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
      number: `FAC-2026-0${413 + invoices.length}`,
      workOrderId: wo.id,
      siteId: wo.siteId,
      clientName: site?.name ?? 'Cliente Comercial',
      issueDate: REFERENCE_DATE_ISO,
      dueDate: '2026-12-18',
      status: 'Emitida',
      taxRate: 0.16,
      items,
    };

    onCreateInvoice(record);
    setShowInvoiceModal(false);
    setFeedbackMsg(`Factura ${record.number} emitida para ${record.clientName}.`);
  };

  const handleAddExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amountVal = parseFloat(expAmount);
    if (!expDesc.trim() || Number.isNaN(amountVal) || amountVal <= 0) {
      setExpErr('Ingresa un concepto claro y un importe mayor a 0.');
      return;
    }
    const created: ExpenseRecord = {
      id: `exp-${Date.now()}`,
      date: REFERENCE_DATE_ISO,
      category: expCat,
      description: expDesc.trim(),
      crewId: expCrewId || undefined,
      amount: Math.round(amountVal * 100) / 100,
      receiptRef: expReceipt.trim() || `COMP-${Date.now().toString().slice(-4)}`,
    };
    onAddExpense(created);
    setShowExpenseModal(false);
    setExpDesc('');
    setExpAmount('');
    setExpReceipt('');
    setExpErr(null);
    setFeedbackMsg(`Gasto de ${formatCurrency(created.amount)} registrado en ${created.category}.`);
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
    setFeedbackMsg(`Repuesto ${created.sku} agregado al inventario.`);
  };

  return (
    <div className="space-y-6">
      {feedbackMsg && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 bg-slate-900 text-white px-4 py-3 rounded-xl text-sm"
        >
          <span>{feedbackMsg}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            aria-label="Cerrar notificación financiera"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Financial Summary Strip */}
      <section aria-label="Resumen financiero e inventario" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Facturado emitido</p>
          <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {formatCurrency(summary.totalBilled)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Por cobrar: {formatCurrency(summary.totalPending)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Cobrado efectivo</p>
          <p className="text-xl sm:text-2xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {formatCurrency(summary.totalCollected)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Ingresos confirmados</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Gastos operativos</p>
          <p className="text-xl sm:text-2xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
            {formatCurrency(summary.totalExpenses)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            Margen neto: {formatCurrency(summary.netMargin)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Valor stock repuestos</p>
          <p className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {formatCurrency(summary.inventoryValue)}
          </p>
          <p
            className={`text-xs mt-1 tabular-nums ${
              summary.lowStockCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-500'
            }`}
          >
            {summary.lowStockCount} {summary.lowStockCount === 1 ? 'ítem' : 'ítems'} en stock bajo
          </p>
        </div>
      </section>

      {/* Main Panel with Sub-Tabs */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Módulos de finanzas e inventario"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'facturas'}
              onClick={() => setActiveSubTab('facturas')}
              className={`min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                activeSubTab === 'facturas'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Receipt className="w-4 h-4" aria-hidden="true" />
              Facturación ({invoices.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'gastos'}
              onClick={() => setActiveSubTab('gastos')}
              className={`min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                activeSubTab === 'gastos'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wallet className="w-4 h-4" aria-hidden="true" />
              Gastos ({expenses.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'repuestos'}
              onClick={() => setActiveSubTab('repuestos')}
              className={`min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                activeSubTab === 'repuestos'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Package className="w-4 h-4" aria-hidden="true" />
              Repuestos ({spareParts.length})
            </button>
          </div>

          <div className="shrink-0">
            {activeSubTab === 'facturas' && (
              <button
                type="button"
                onClick={handleOpenInvoiceModal}
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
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
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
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
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Nuevo repuesto
              </button>
            )}
          </div>
        </div>

        {/* Sub-tab 1: Facturación */}
        {activeSubTab === 'facturas' && (
          <div className="divide-y divide-slate-100">
            {invoices.map((inv) => {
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
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Emisión: {inv.issueDate}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Vence: {inv.dueDate}</span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">{inv.clientName}</h3>
                    <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                      {inv.items.map((item) => (
                        <li key={item.id} className="tabular-nums">
                          {item.qty}× {item.description} ({formatCurrency(item.unitPrice)})
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-4 shrink-0">
                    <div className="text-left lg:text-right">
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        Subt. {formatCurrency(totals.subtotal)} + IVA {formatCurrency(totals.tax)}
                      </p>
                      <p className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                        {formatCurrency(totals.total)}
                      </p>
                    </div>
                    {inv.status !== 'Pagada' ? (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateInvoiceStatus(inv.id, 'Pagada');
                          setFeedbackMsg(`Factura ${inv.number} marcada como pagada.`);
                        }}
                        className="min-h-[44px] px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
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
              );
            })}
          </div>
        )}

        {/* Sub-tab 2: Control de Gastos */}
        {activeSubTab === 'gastos' && (
          <div className="divide-y divide-slate-100">
            {expenses.map((exp) => {
              const crew = exp.crewId ? crewMap[exp.crewId] : undefined;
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
                    </div>
                    <p className="text-sm sm:text-base font-semibold text-slate-900 mt-1">
                      {exp.description}
                    </p>
                    {crew && <p className="text-xs text-slate-500 mt-0.5">Imputado a: {crew.name}</p>}
                  </div>
                  <p className="text-base sm:text-lg font-bold text-slate-900 font-mono tabular-nums shrink-0">
                    {formatCurrency(exp.amount)}
                  </p>
                </div>
              );
            })}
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
                      Costo unitario: {formatCurrency(part.unitCost)} · Valorizado:{' '}
                      {formatCurrency(part.quantity * part.unitCost)}
                    </p>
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
                      <p className="text-[11px] text-slate-500">{part.unit}</p>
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
      </section>

      {/* Modal: Create Invoice */}
      {showInvoiceModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-inv-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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
                  <span className="text-xs font-semibold text-slate-700">Mano de obra (USD) *</span>
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    required
                    value={invLabor}
                    onChange={(e) => setInvLabor(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Repuestos (USD)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={invParts}
                    onChange={(e) => setInvParts(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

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
                  className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl"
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
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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
                  placeholder="Ej. Combustible unidad Gamma / Compra cerradura"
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
                  <span className="text-xs font-semibold text-slate-700">Importe (USD) *</span>
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    required
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="0.00"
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
                    placeholder="Ej. TKT-4092"
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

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
                  className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl"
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
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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
                  placeholder="Ej. Selector de cierre cortafuegos"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Categoría</span>
                  <select
                    value={partCat}
                    onChange={(e) => setPartCat(e.target.value as AssetCategory)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {ASSET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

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
                  <span className="text-xs font-semibold text-slate-700">Costo USD</span>
                  <input
                    type="number"
                    min={0.5}
                    step="0.01"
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
                  className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl"
                >
                  Guardar repuesto
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
