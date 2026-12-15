import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Camera,
  CheckCircle2,
  Download,
  History,
  Plus,
  Printer,
  QrCode,
  ScanLine,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  CompanyCurrency,
  CrewTeam,
  SiteLocation,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import {
  detectToolReturnRisks,
  type ToolTransitionParams,
} from '../utils/logisticsEngine';
import {
  allocateNextToolQrCode,
  buildPrintableToolQrLabels,
  matchToolByQrCode,
} from '../utils/qrAssetEngine';
import { createToolQrLabelsPdfDocument } from '../utils/fieldReportPdfEngine';
import { downloadPdfDocument } from '../utils/reportingExportEngine';
import { formatCompanyCurrency } from '../utils/technicalClosureEngine';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import { QrCodeMatrix } from './QrCodeMatrix';
import { QrCameraScanner } from './QrCameraScanner';

interface ToolsQrViewProps {
  companyName?: string;
  codePrefix?: string;
  currency?: CompanyCurrency;
  tools: WorkshopTool[];
  crews: CrewTeam[];
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  onToolQrTransition: (params: ToolTransitionParams) => { ok: boolean; message: string };
  onAddTool: (tool: WorkshopTool) => void;
}

export const ToolsQrView: React.FC<ToolsQrViewProps> = ({
  companyName = 'VigiaOps',
  codePrefix = 'OT',
  currency = 'USD',
  tools,
  crews,
  workOrders,
  sites,
  onToolQrTransition,
  onAddTool,
}) => {
  const fmtMoney = (amount: number) => formatCompanyCurrency(amount, currency);
  const defaultReplacementValue = currency === 'CLP' ? '320000' : '350';

  const [statusFilter, setStatusFilter] = useState<'Todas' | 'En Riesgo' | 'En Obra' | 'En Taller'>('Todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [showQrModal, setShowQrModal] = useState(false);
  const [showCameraScanner, setShowCameraScanner] = useState(false);
  const [qrInput, setQrInput] = useState('');
  const [selectedCrewId, setSelectedCrewId] = useState(crews[0]?.id ?? '');
  const [selectedWoId, setSelectedWoId] = useState(
    workOrders.find((w) => w.status !== 'Completada')?.id ?? ''
  );
  const [returnCondition, setReturnCondition] = useState<'Óptimo' | 'Desgaste Normal' | 'Requiere Revisión'>('Óptimo');
  const [qrNotes, setQrNotes] = useState('');
  const [qrFeedback, setQrFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [expandedToolId, setExpandedToolId] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [printToolIds, setPrintToolIds] = useState<string[] | null>(null);
  const [qrReturnTargetTool, setQrReturnTargetTool] = useState<WorkshopTool | null>(null);
  const [qrReturnError, setQrReturnError] = useState<string | null>(null);

  // Add tool form
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<WorkshopTool['category']>('Herramienta Eléctrica');
  const [newSerial, setNewSerial] = useState('');
  const [newValue, setNewValue] = useState(defaultReplacementValue);
  const [addErr, setAddErr] = useState<string | null>(null);

  const nowIso = `${REFERENCE_DATE_ISO}T16:30:00Z`;

  const riskItems = useMemo(
    () => detectToolReturnRisks(tools, workOrders, nowIso),
    [tools, workOrders, nowIso]
  );

  const riskByToolId = useMemo(() => {
    const map: Record<string, (typeof riskItems)[number]> = {};
    for (const r of riskItems) map[r.toolId] = r;
    return map;
  }, [riskItems]);

  const crewMap = useMemo(() => {
    const map: Record<string, CrewTeam> = {};
    for (const c of crews) map[c.id] = c;
    return map;
  }, [crews]);

  const siteMap = useMemo(() => {
    const map: Record<string, SiteLocation> = {};
    for (const s of sites) map[s.id] = s;
    return map;
  }, [sites]);

  const totalValueAtRisk = useMemo(() => {
    return riskItems.reduce((sum, r) => {
      const t = tools.find((x) => x.id === r.toolId);
      return sum + (t?.replacementValue ?? 0);
    }, 0);
  }, [riskItems, tools]);

  const filteredTools = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tools.filter((t) => {
      if (statusFilter === 'En Riesgo' && !riskByToolId[t.id]) return false;
      if (statusFilter === 'En Obra' && t.status !== 'En Obra') return false;
      if (statusFilter === 'En Taller' && t.status !== 'En Taller') return false;
      if (!q) return true;
      const crewName = t.assignedCrewId ? crewMap[t.assignedCrewId]?.name ?? '' : '';
      return (
        t.name.toLowerCase().includes(q) ||
        t.qrCode.toLowerCase().includes(q) ||
        t.serialNumber.toLowerCase().includes(q) ||
        crewName.toLowerCase().includes(q) ||
        (t.assignedSiteName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [tools, statusFilter, searchTerm, riskByToolId, crewMap]);

  const scannedTool = useMemo(() => {
    const code = qrInput.trim().toUpperCase();
    if (!code) return null;
    return tools.find((t) => t.qrCode.toUpperCase() === code) ?? null;
  }, [tools, qrInput]);

  const handleQuickReturn = (tool: WorkshopTool, notes?: string) => {
    const crew = tool.assignedCrewId ? crewMap[tool.assignedCrewId] : undefined;
    const res = onToolQrTransition({
      qrCode: tool.qrCode,
      mode: 'checkin',
      timestampIso: new Date().toISOString(),
      crewName: crew?.name ?? 'Recepción Taller',
      siteName: 'Taller Central',
      condition: 'Óptimo',
      notes: notes ?? 'Retorno rápido registrado en almacén.',
    });
    setQrFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
  };

  const handleOpenQrVerifiedReturn = (tool: WorkshopTool) => {
    setQrReturnError(null);
    setQrReturnTargetTool(tool);
  };

  const handleQrVerifiedReturnDetected = (raw: string) => {
    if (!qrReturnTargetTool) return;
    const cleaned = raw.trim();
    const matched = matchToolByQrCode(tools, cleaned);
    const isExactMatch =
      (matched && matched.id === qrReturnTargetTool.id) ||
      cleaned.toUpperCase() === qrReturnTargetTool.qrCode.toUpperCase();

    if (!isExactMatch) {
      setQrReturnError(
        `El código escaneado "${cleaned}" no coincide con ${qrReturnTargetTool.qrCode} (${qrReturnTargetTool.name}). Escanea la etiqueta correcta.`
      );
      return;
    }

    handleQuickReturn(
      qrReturnTargetTool,
      `Retorno confirmado mediante escaneo físico de código QR (${qrReturnTargetTool.qrCode}).`
    );
    setQrReturnTargetTool(null);
    setQrReturnError(null);
  };

  const handleDownloadToolQrLabelsPdf = () => {
    if (!printToolIds) return;
    const printableTools = tools.filter((t) => printToolIds.includes(t.id));
    if (printableTools.length === 0) return;
    const pdfDoc = createToolQrLabelsPdfDocument({
      companyName,
      tools: printableTools,
      density: 'standard',
    });
    downloadPdfDocument(`etiquetas-qr-herramientas-${printableTools.length}.pdf`, pdfDoc);
    setQrFeedback({
      type: 'ok',
      text: `Pliego PDF con ${printableTools.length} etiqueta(s) QR de herramientas descargado.`,
    });
  };

  const handleModalTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scannedTool) {
      setQrFeedback({
        type: 'err',
        text: 'Escanea o selecciona un código QR válido del inventario de taller.',
      });
      return;
    }

    const mode = scannedTool.status === 'En Obra' ? 'checkin' : 'checkout';
    const crew = crewMap[selectedCrewId];
    const wo = workOrders.find((w) => w.id === selectedWoId);
    const site = wo ? siteMap[wo.siteId] : undefined;

    const res = onToolQrTransition({
      qrCode: scannedTool.qrCode,
      mode,
      timestampIso: new Date().toISOString(),
      crewId: mode === 'checkout' ? crew?.id : undefined,
      crewName:
        mode === 'checkout'
          ? crew?.name ?? 'Cuadrilla'
          : scannedTool.assignedCrewId
          ? crewMap[scannedTool.assignedCrewId]?.name ?? 'Cuadrilla'
          : 'Taller Central',
      workOrderId: mode === 'checkout' ? wo?.id : undefined,
      siteName: mode === 'checkout' ? site?.name ?? 'Obra asignada' : 'Taller Central',
      expectedReturnAt: mode === 'checkout' ? `${REFERENCE_DATE_ISO}T21:00:00Z` : undefined,
      condition: returnCondition,
      notes: qrNotes.trim() || undefined,
    });

    setQrFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
    if (res.ok) {
      setQrInput('');
      setQrNotes('');
      setShowQrModal(false);
    }
  };

  const handleAddToolSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericVal = parseFloat(newValue);
    if (!newName.trim() || Number.isNaN(numericVal) || numericVal <= 0) {
      setAddErr('Ingresa un nombre válido y un valor de reposición mayor a 0.');
      return;
    }
    const created: WorkshopTool = {
      id: `tool-${Date.now()}`,
      qrCode: allocateNextToolQrCode(codePrefix, tools),
      name: newName.trim(),
      category: newCat,
      serialNumber: newSerial.trim() || `TL-${Date.now().toString().slice(-5)}`,
      replacementValue: numericVal,
      status: 'En Taller',
      assignedCrewId: null,
      assignedWorkOrderId: null,
      lastCondition: 'Óptimo',
      custodyHistory: [
        {
          id: `tc-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'Inspección',
          crewName: 'Almacén Taller Central',
          siteName: 'Taller Central',
          condition: 'Óptimo',
          notes: 'Alta en inventario digital con código QR asignado.',
        },
      ],
    };
    onAddTool(created);
    setShowAddModal(false);
    setNewName('');
    setNewSerial('');
    setNewValue(defaultReplacementValue);
    setAddErr(null);
    setQrFeedback({
      type: 'ok',
      text: `Implemento ${created.qrCode} (${created.name}) incorporado al taller.`,
    });
  };

  return (
    <div className="space-y-6">
      {qrFeedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-4 px-4 py-3 rounded-xl text-sm ${
            qrFeedback.type === 'ok'
              ? 'bg-slate-900 text-white'
              : 'bg-red-50 text-red-900 border border-red-200'
          }`}
        >
          <span>{qrFeedback.text}</span>
          <button
            type="button"
            onClick={() => setQrFeedback(null)}
            aria-label="Cerrar aviso de herramientas"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-black/10 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Anti-Loss Risk Alert Box */}
      {riskItems.length > 0 && (
        <section
          aria-label="Alertas de herramientas sin retorno al taller"
          className="bg-white border border-amber-300 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2 text-amber-800 font-bold text-sm">
                <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Control antipérdida: {riskItems.length}{' '}
                  {riskItems.length === 1 ? 'implemento pendiente' : 'implementos pendientes'} de
                  retorno al taller
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5 tabular-nums">
                Valor expuesto en obra: <strong className="text-slate-900">{fmtMoney(totalValueAtRisk)}</strong> — Verifica escaneo de ingreso al finalizar turno.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setQrInput(riskItems[0].qrCode);
                setShowQrModal(true);
              }}
              className="min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-medium rounded-xl whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Escanear retorno ahora
            </button>
          </div>

          <div className="divide-y divide-slate-100 mt-1">
            {riskItems.map((risk) => {
              const tool = tools.find((t) => t.id === risk.toolId);
              if (!tool) return null;
              const crew = tool.assignedCrewId ? crewMap[tool.assignedCrewId] : undefined;
              return (
                <div
                  key={risk.toolId}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900">{tool.qrCode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-red-700">{risk.reason}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">+{risk.hoursOverdue} h de retraso</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">{tool.name}</p>
                    <p className="text-xs text-slate-600">
                      Custodia: {crew?.name ?? 'Sin asignar'} · Obra: {tool.assignedSiteName ?? 'N/A'} · Valor {fmtMoney(tool.replacementValue)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenQrVerifiedReturn(tool)}
                      className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                      Devolver por QR
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickReturn(tool)}
                      className="min-h-[44px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      Retorno rápido
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Custody Summary KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Total implementos QR</p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1 tabular-nums">
            {tools.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Trazabilidad digitalizada</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">En taller central</p>
          <p className="text-2xl sm:text-3xl font-bold text-emerald-700 mt-1 tabular-nums">
            {tools.filter((t) => t.status === 'En Taller').length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Disponibles para despacho</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Asignados en obra</p>
          <p className="text-2xl sm:text-3xl font-bold text-blue-700 mt-1 tabular-nums">
            {tools.filter((t) => t.status === 'En Obra').length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Bajo custodia de cuadrilla</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Retorno atrasado</p>
          <p
            className={`text-2xl sm:text-3xl font-bold mt-1 tabular-nums ${
              riskItems.length > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {riskItems.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {riskItems.length > 0 ? 'Requieren verificación' : 'Cero pérdidas activas'}
          </p>
        </div>
      </section>

      {/* Toolbar & Inventory List */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Inventario de herramientas y custodia QR
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Registra salidas a obra y retornos al taller escaneando el código QR de cada equipo.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setQrInput('');
                  setQrNotes('');
                  setShowQrModal(true);
                }}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ScanLine className="w-4 h-4" aria-hidden="true" />
                Escáner QR Salida / Retorno
              </button>
              {filteredTools.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPrintToolIds(filteredTools.map((t) => t.id))}
                  className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  Etiquetas QR
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setNewValue(defaultReplacementValue);
                  setAddErr(null);
                  setShowAddModal(true);
                }}
                className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Nuevo implemento
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por código HER-QR, herramienta, cuadrilla u obra..."
                aria-label="Buscar herramientas de taller"
                className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
              {(['Todas', 'En Riesgo', 'En Obra', 'En Taller'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                    statusFilter === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredTools.map((tool) => {
            const risk = riskByToolId[tool.id];
            const crew = tool.assignedCrewId ? crewMap[tool.assignedCrewId] : undefined;
            const isExpanded = expandedToolId === tool.id;
            return (
              <div key={tool.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <QrCodeMatrix value={tool.qrCode} size={64} className="shrink-0" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-900">{tool.qrCode}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-semibold ${
                            risk
                              ? 'text-red-700'
                              : tool.status === 'En Obra'
                              ? 'text-blue-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {risk ? `Retraso (${risk.reason})` : tool.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{tool.category}</span>
                      </div>

                      <h3 className="text-sm sm:text-base font-bold text-slate-900 mt-0.5">
                        {tool.name}
                      </h3>

                      <p className="text-xs text-slate-600 mt-1">
                        {tool.status === 'En Obra'
                          ? `Asignado a ${crew?.name ?? 'Cuadrilla'} en ${tool.assignedSiteName ?? 'obra'} · Devolución prevista: ${tool.expectedReturnAt?.slice(0, 16).replace('T', ' ') ?? 'Hoy'}`
                          : `Ubicado en Taller Central · Estado físico: ${tool.lastCondition}`}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
                        Serie: {tool.serialNumber} · Valor reposición: {fmtMoney(tool.replacementValue)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPrintToolIds([tool.id])}
                      aria-label={`Imprimir etiqueta QR de ${tool.qrCode}`}
                      className="min-h-[40px] px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                      Etiqueta
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedToolId(isExpanded ? null : tool.id)}
                      className="min-h-[40px] px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" aria-hidden="true" />
                      Historial ({tool.custodyHistory.length})
                    </button>

                    {tool.status === 'En Obra' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenQrVerifiedReturn(tool)}
                          className="min-h-[40px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                          Devolver por QR
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickReturn(tool)}
                          className="min-h-[40px] px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                          Retornar al taller
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setQrInput(tool.qrCode);
                          setShowQrModal(true);
                        }}
                        className="min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                        Asignar a obra
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <p className="text-xs font-semibold text-slate-600">
                      Bitácora de custodia QR
                    </p>
                    <div className="divide-y divide-slate-200/70">
                      {tool.custodyHistory.map((ev) => (
                        <div key={ev.id} className="py-2 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <div>
                            <span className="font-semibold text-slate-900">{ev.action}</span>
                            <span className="text-slate-600">
                              {' '}
                              · {ev.crewName} · {ev.siteName} ({ev.condition})
                            </span>
                            {ev.notes && <p className="text-slate-500 mt-0.5">{ev.notes}</p>}
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                            {ev.timestamp.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* QR Checkout / Checkin Modal */}
      {showQrModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tool-qr-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-lg max-h-[90vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="tool-qr-modal-title" className="text-lg font-bold text-slate-900">
                Control QR de salida y retorno al taller
              </h2>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                aria-label="Cerrar escáner de herramientas"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleModalTransaction} className="p-5 overflow-y-auto space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Código QR del implemento
                </span>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={qrInput}
                    onChange={(e) => setQrInput(e.target.value)}
                    placeholder="Escanea o escribe Ej. HER-QR-004"
                    className="flex-1 min-h-[44px] px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCameraScanner(true)}
                    className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Camera className="w-4 h-4" aria-hidden="true" />
                    Cámara QR
                  </button>
                </div>
              </label>

              {/* Quick QR selector pills for workshop bench / touch speed */}
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1.5">
                  Selección rápida de etiquetas QR:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {tools.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setQrInput(t.qrCode)}
                      className={`min-h-[36px] px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors ${
                        qrInput.toUpperCase() === t.qrCode
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {t.qrCode}
                    </button>
                  ))}
                </div>
              </div>

              {scannedTool && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex items-center gap-3">
                    <QrCodeMatrix value={scannedTool.qrCode} size={56} />
                    <div>
                      <p className="text-sm font-bold text-slate-900">{scannedTool.name}</p>
                      <p className="text-xs text-slate-600">
                        Estado actual: <strong>{scannedTool.status}</strong> · Acción automática:{' '}
                        <strong className="text-blue-700">
                          {scannedTool.status === 'En Obra'
                            ? 'Registrar Retorno a Taller'
                            : 'Registrar Salida a Obra'}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {scannedTool.status !== 'En Obra' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-xs font-semibold text-slate-700">
                          Cuadrilla responsable
                        </span>
                        <select
                          value={selectedCrewId}
                          onChange={(e) => setSelectedCrewId(e.target.value)}
                          className="mt-1 w-full min-h-[44px] px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                        >
                          {crews.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.leadName})
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="text-xs font-semibold text-slate-700">
                          Orden de trabajo destino
                        </span>
                        <select
                          value={selectedWoId}
                          onChange={(e) => setSelectedWoId(e.target.value)}
                          className="mt-1 w-full min-h-[44px] px-3 py-2 text-xs bg-white border border-slate-200 rounded-xl"
                        >
                          {workOrders.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.code} — {siteMap[w.siteId]?.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : (
                    <label className="block">
                      <span className="text-xs font-semibold text-slate-700">
                        Condición al retornar al taller
                      </span>
                      <select
                        value={returnCondition}
                        onChange={(e) =>
                          setReturnCondition(
                            e.target.value as 'Óptimo' | 'Desgaste Normal' | 'Requiere Revisión'
                          )
                        }
                        className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                      >
                        <option value="Óptimo">Óptimo — Listo para próximo uso</option>
                        <option value="Desgaste Normal">Desgaste normal</option>
                        <option value="Requiere Revisión">Requiere revisión técnica</option>
                      </select>
                    </label>
                  )}

                  <label className="block">
                    <span className="text-xs font-semibold text-slate-700">
                      Observación (opcional)
                    </span>
                    <input
                      type="text"
                      value={qrNotes}
                      onChange={(e) => setQrNotes(e.target.value)}
                      placeholder="Ej. Incluye maletín, 2 baterías y cargador"
                      className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                    />
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQrModal(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!scannedTool}
                  className="min-h-[44px] px-5 py-2 bg-blue-700 disabled:bg-slate-300 hover:bg-blue-800 text-white text-sm font-medium rounded-xl"
                >
                  {scannedTool?.status === 'En Obra'
                    ? 'Confirmar retorno al taller'
                    : 'Confirmar salida a obra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add New Workshop Tool Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-tool-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="add-tool-title" className="text-base font-bold text-slate-900">
                Registrar implemento con código QR
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Cerrar registro de herramienta"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddToolSubmit} className="p-5 space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Nombre del implemento *</span>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Amoladora Angular 18V Makita"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Categoría</span>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value as WorkshopTool['category'])}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="Herramienta Eléctrica">Herramienta Eléctrica</option>
                    <option value="Medición">Medición</option>
                    <option value="Acceso y Altura">Acceso y Altura</option>
                    <option value="Kit Específico">Kit Específico</option>
                    <option value="Seguridad">Seguridad</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">
                    Valor reposición ({currency}) *
                  </span>
                  <input
                    type="number"
                    min={1}
                    step={currency === 'CLP' ? '1' : '0.01'}
                    required
                    value={newValue}
                    onChange={(e) => setNewValue(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Número de serie</span>
                <input
                  type="text"
                  value={newSerial}
                  onChange={(e) => setNewSerial(e.target.value)}
                  placeholder="Ej. MK-88291"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                />
              </label>

              {addErr && <p className="text-xs text-red-700">{addErr}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl"
                >
                  Guardar y generar QR
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCameraScanner && (
        <QrCameraScanner
          title="Escanear QR de herramienta o instrumento"
          subtitle="Identifica el implemento para registrar su salida o retorno al taller."
          placeholder="Ej. HER-QR-001"
          onDetected={(raw) => {
            const matched = matchToolByQrCode(tools, raw);
            setQrInput(matched ? matched.qrCode : raw.trim());
            setShowCameraScanner(false);
          }}
          onClose={() => setShowCameraScanner(false)}
          quickOptions={tools.slice(0, 8).map((t) => ({
            code: t.qrCode,
            label: t.name,
            sublabel: t.status,
          }))}
        />
      )}

      {qrReturnTargetTool && (
        <QrCameraScanner
          title={`Validar retorno por QR — ${qrReturnTargetTool.qrCode}`}
          subtitle={`Escanea la etiqueta física de "${qrReturnTargetTool.name}" para confirmar su entrega sin errores en taller.`}
          placeholder={`Ej. ${qrReturnTargetTool.qrCode}`}
          errorMessage={qrReturnError}
          onClearError={() => setQrReturnError(null)}
          onDetected={handleQrVerifiedReturnDetected}
          onClose={() => {
            setQrReturnTargetTool(null);
            setQrReturnError(null);
          }}
          quickOptions={tools.slice(0, 8).map((t) => ({
            code: t.qrCode,
            label: t.name,
            sublabel: t.id === qrReturnTargetTool.id ? 'Etiqueta esperada' : t.status,
          }))}
        />
      )}

      {/* Printable Tool QR Labels Modal (mounted in document.body for clean print isolation) */}
      {printToolIds &&
        (() => {
          const modalNode = (
            <div
              className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 print-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-labelledby="tool-qr-print-title"
            >
              <div className="bg-white w-full sm:max-w-4xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden print-modal-shell">
                <div className="no-print px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 id="tool-qr-print-title" className="text-base font-bold text-slate-900">
                      Etiquetas QR para herramientas y equipos de taller
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Rótulos escaneables listos para adherir en maletines, soldadoras e instrumentos de medición.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="min-h-[40px] px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Printer className="w-4 h-4" aria-hidden="true" />
                      Imprimir
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadToolQrLabelsPdf}
                      className="min-h-[40px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                      Descargar .PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintToolIds(null)}
                      aria-label="Cerrar etiquetas QR de herramientas"
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-5 bg-slate-50 print-scroll-body">
                  <div className="print-paper grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {buildPrintableToolQrLabels(
                      tools.filter((t) => printToolIds.includes(t.id)),
                      crews,
                      companyName,
                      currency
                    ).map((lbl) => (
                      <div
                        key={lbl.toolId}
                        className="bg-white border border-slate-300 rounded-xl p-4 flex items-center gap-4 print-avoid-break"
                      >
                        <QrCodeMatrix value={lbl.qrCode} size={84} className="shrink-0" />
                        <div className="min-w-0 space-y-1">
                          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide truncate">
                            {lbl.companyName} · {lbl.category}
                          </p>
                          <p className="font-mono text-sm font-bold text-slate-900">{lbl.qrCode}</p>
                          <p className="text-xs font-semibold text-slate-900 line-clamp-2">
                            {lbl.toolName}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                            Serie {lbl.serialNumber} · Rep. {lbl.replacementValueFormatted}
                          </p>
                          <p className="text-[11px] text-slate-600 truncate">{lbl.custodyLabel}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
          return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
        })()}
    </div>
  );
};
