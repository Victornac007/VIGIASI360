import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Printer,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ClientAccount,
  CompanyProfile,
  CompanyTemplateConfig,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  WorkOrder,
} from '../types/logistics';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import {
  buildClientMonthlyConsolidation,
  formatMonthKeyEs,
} from '../utils/clientConsolidationEngine';
import {
  createClientMonthlyReportPdfDocument,
  createFieldReportPdfDocument,
} from '../utils/fieldReportPdfEngine';
import { downloadPdfDocument } from '../utils/reportingExportEngine';
import { SERVICE_TYPE_LABELS } from '../utils/montelecConfigEngine';
import { ClientLogoBadge } from './ClientLogoBadge';
import { PrintableDocumentModal } from './PrintableDocumentModal';

interface ClientPortalViewProps {
  company: CompanyProfile;
  client: ClientAccount;
  sites: SiteLocation[];
  assets: SiteAsset[];
  workOrders: WorkOrder[];
  fieldReports: FieldExecutionRecord[];
  templateConfig?: CompanyTemplateConfig;
  isPublicLink?: boolean;
  onExitPreview?: () => void;
}

export const ClientPortalView: React.FC<ClientPortalViewProps> = ({
  company,
  client,
  sites,
  assets,
  workOrders,
  fieldReports,
  templateConfig,
  isPublicLink = false,
  onExitPreview,
}) => {
  const [selectedSiteId, setSelectedSiteId] = useState<string>('todas');
  const [selectedMonth, setSelectedMonth] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [assetStatusFilter, setAssetStatusFilter] = useState<
    'todos' | 'Vencido' | 'Próximo' | 'Al día'
  >('todos');
  const [findingSeverityFilter, setFindingSeverityFilter] = useState<'todos' | 'X' | 'R'>('todos');
  const [portalSection, setPortalSection] = useState<
    'todo' | 'informes' | 'equipos' | 'hallazgos' | 'visitas'
  >('todo');
  const [copiedLink, setCopiedLink] = useState(false);
  const [previewReportRow, setPreviewReportRow] = useState<
    (typeof consolidation.visadoReports)[number] | null
  >(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [showConsolidadoPrint, setShowConsolidadoPrint] = useState(false);

  const clientSites = useMemo(
    () => sites.filter((s) => s.clientId === client.id),
    [sites, client.id]
  );

  const siteMap = useMemo(
    () => new Map(clientSites.map((s) => [s.id, s])),
    [clientSites]
  );

  const consolidation = useMemo(
    () =>
      buildClientMonthlyConsolidation({
        client,
        sites,
        assets,
        workOrders,
        fieldReports,
        monthKey: selectedMonth,
        siteIdFilter: selectedSiteId,
        referenceDateIso: REFERENCE_DATE_ISO,
      }),
    [client, sites, assets, workOrders, fieldReports, selectedMonth, selectedSiteId]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredReports = useMemo(() => {
    if (!normalizedQuery) return consolidation.visadoReports;
    return consolidation.visadoReports.filter((row) => {
      const serviceLabel = SERVICE_TYPE_LABELS[row.report.serviceType] ?? row.order.category;
      return [
        row.siteName,
        row.report.otFolio,
        row.report.purchaseOrderNumber ?? '',
        row.report.generalObservations ?? '',
        row.order.title,
        row.order.code,
        serviceLabel,
      ].some((val) => val.toLowerCase().includes(normalizedQuery));
    });
  }, [consolidation.visadoReports, normalizedQuery]);

  const filteredAssets = useMemo(() => {
    return consolidation.servicedAssets.filter((a) => {
      if (assetStatusFilter !== 'todos' && a.maintenanceStatus !== assetStatusFilter) return false;
      if (!normalizedQuery) return true;
      return [a.qrCode, a.siteName, a.assetName, a.latestOtFolio ?? '', a.maintenanceStatus].some(
        (val) => val.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [consolidation.servicedAssets, normalizedQuery, assetStatusFilter]);

  const filteredFindings = useMemo(() => {
    return consolidation.pendingFindings.filter((f) => {
      if (findingSeverityFilter !== 'todos' && f.status !== findingSeverityFilter) return false;
      if (!normalizedQuery) return true;
      return [
        f.siteName,
        f.curtainLabel,
        f.itemLabel,
        f.note,
        f.otFolio,
        f.linkedCorrectiveOrderCode ?? '',
      ].some((val) => val.toLowerCase().includes(normalizedQuery));
    });
  }, [consolidation.pendingFindings, normalizedQuery, findingSeverityFilter]);

  const filteredUpcoming = useMemo(() => {
    if (!normalizedQuery) return consolidation.upcomingOrders;
    return consolidation.upcomingOrders.filter((u) =>
      [
        u.siteName,
        u.title,
        u.code,
        u.status,
        u.scheduledDate,
        u.serviceType ? (SERVICE_TYPE_LABELS[u.serviceType] ?? '') : '',
      ].some((val) => val.toLowerCase().includes(normalizedQuery))
    );
  }, [consolidation.upcomingOrders, normalizedQuery]);

  const complianceBreakdown = useMemo(() => {
    const total = consolidation.servicedAssets.length;
    if (total === 0) {
      return { total: 0, ok: 0, upcoming: 0, overdue: 0, okPct: 0, upcomingPct: 0, overduePct: 0 };
    }
    const ok = consolidation.servicedAssets.filter((a) => a.maintenanceStatus === 'Al día').length;
    const upcoming = consolidation.servicedAssets.filter(
      (a) => a.maintenanceStatus === 'Próximo'
    ).length;
    const overdue = consolidation.servicedAssets.filter(
      (a) => a.maintenanceStatus === 'Vencido'
    ).length;
    return {
      total,
      ok,
      upcoming,
      overdue,
      okPct: Math.round((ok / total) * 100),
      upcomingPct: Math.round((upcoming / total) * 100),
      overduePct: Math.round((overdue / total) * 100),
    };
  }, [consolidation.servicedAssets]);

  const readableUpdateDate = useMemo(() => {
    const parsed = new Date(`${REFERENCE_DATE_ISO}T12:00:00`);
    if (Number.isNaN(parsed.getTime())) return REFERENCE_DATE_ISO;
    return new Intl.DateTimeFormat('es-CL', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(parsed);
  }, []);

  const hasActiveFilters =
    selectedSiteId !== 'todas' ||
    selectedMonth !== 'todos' ||
    Boolean(normalizedQuery) ||
    assetStatusFilter !== 'todos' ||
    findingSeverityFilter !== 'todos';

  const resetAllFilters = () => {
    setSelectedSiteId('todas');
    setSelectedMonth('todos');
    setSearchQuery('');
    setAssetStatusFilter('todos');
    setFindingSeverityFilter('todos');
  };

  const handleCopyPortalLink = async () => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('portal', '1');
    url.searchParams.set('companyId', company.id);
    url.searchParams.set('clientId', client.id);
    const shareUrl = url.toString();
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      setCopiedLink(false);
    }
  };

  const totalSearchMatches =
    filteredReports.length +
    filteredAssets.length +
    filteredFindings.length +
    filteredUpcoming.length;

  const providerPhone = company.officePhone || company.phone || '';
  const providerAltPhone =
    company.officePhone && company.phone && company.officePhone !== company.phone
      ? company.phone
      : '';
  const providerEmail = company.contactEmail || company.adminEmail || '';

  const handleDownloadConsolidadoPdf = () => {
    const doc = createClientMonthlyReportPdfDocument({
      companyName: company.name,
      consolidation,
      generatedBy: 'Portal de Consulta Mandante',
    });
    const safeClient = client.code.replace(/[^a-zA-Z0-9_-]/g, '_');
    const periodSlug = selectedMonth === 'todos' ? 'General' : selectedMonth;
    downloadPdfDocument(`Consolidado_${safeClient}_${periodSlug}.pdf`, doc);
  };

  const handleDownloadReportPdf = async (
    row: (typeof consolidation.visadoReports)[number],
    docType: 'completo' | 'informe'
  ) => {
    const busyId = `${row.report.id}:${docType}`;
    setDownloadingKey(busyId);
    try {
      const doc = await createFieldReportPdfDocument({
        docType,
        company,
        order: row.order,
        site: siteMap.get(row.report.siteId),
        client,
        templateConfig,
        report: row.report,
      });
      const prefix = docType === 'completo' ? 'Dossier_OT' : 'Informe_Tecnico_OT';
      downloadPdfDocument(`${prefix}_${row.report.otFolio}.pdf`, doc);
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-slate-900">
      {/* Top Portal Header */}
      <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ClientLogoBadge
              name={client.name}
              code={client.code}
              logoUrl={client.logoUrl}
              accentColor={client.accentColor}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-700">{company.name}</span>
                <span aria-hidden="true">·</span>
                <span>Portal de Consulta · Solo lectura</span>
                <span aria-hidden="true" className="hidden sm:inline">
                  ·
                </span>
                <span className="hidden sm:inline">Actualizado al {readableUpdateDate}</span>
              </div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
                {client.name}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="min-h-[40px] px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Volver al panel interno
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyPortalLink()}
              className="min-h-[40px] px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  <span className="text-emerald-700">Enlace copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copiar enlace</span>
                </>
              )}
            </button>
            <a
              href="#portal-contacto"
              className="min-h-[40px] px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Contacto</span>
            </a>
            <button
              type="button"
              onClick={() => setShowConsolidadoPrint(true)}
              className="min-h-[40px] px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Imprimir</span> Consolidado
            </button>
            <button
              type="button"
              onClick={handleDownloadConsolidadoPdf}
              className="min-h-[40px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Consolidado .PDF
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Filter Strip + Search */}
        <section className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Alcance del reporte y consulta
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                {isPublicLink
                  ? 'Vista segura de solo lectura para revisión de sucursales, informes visados y calendario preventivo.'
                  : 'Vista previa exacta del portal de consulta que visualiza la empresa mandante.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full md:w-auto">
              <div>
                <label
                  htmlFor="portal-site-filter"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1"
                >
                  Sucursal / Local
                </label>
                <select
                  id="portal-site-filter"
                  value={selectedSiteId}
                  onChange={(e) => setSelectedSiteId(e.target.value)}
                  className="w-full sm:w-56 min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  <option value="todas">Todas las sucursales ({clientSites.length})</option>
                  {clientSites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.storeCode ? ` (${s.storeCode})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="portal-month-filter"
                  className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1"
                >
                  Periodo mensual
                </label>
                <select
                  id="portal-month-filter"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="w-full sm:w-48 min-h-[40px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  <option value="todos">Consolidado general</option>
                  {consolidation.availableMonths.map((mk) => (
                    <option key={mk} value={mk}>
                      {formatMonthKeyEs(mk)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por sucursal, código QR, OT, OC, equipo o hallazgo..."
                aria-label="Buscar en el portal del cliente"
                className="w-full min-h-[42px] pl-10 pr-9 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 focus:bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            {normalizedQuery && (
              <div className="flex items-center gap-2 text-xs text-slate-600 shrink-0">
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  {totalSearchMatches} {totalSearchMatches === 1 ? 'resultado' : 'resultados'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setAssetStatusFilter('todos');
                  }}
                  className="text-blue-700 hover:text-blue-800 font-semibold cursor-pointer"
                >
                  Limpiar
                </button>
              </div>
            )}
          </div>
        </section>

        {/* 4 Interactive KPI Summary Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => setPortalSection('todo')}
            className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
              portalSection === 'todo'
                ? 'border-blue-600/50 ring-1 ring-blue-600/20'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase tracking-wider">Sucursales</span>
              <Building2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
              {consolidation.kpis.totalSites}
            </p>
            <p className="text-xs text-slate-500 mt-1 truncate">{consolidation.siteFilterLabel}</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setPortalSection('equipos');
              setAssetStatusFilter(consolidation.kpis.overdueAssetsCount > 0 ? 'Vencido' : 'todos');
            }}
            className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
              portalSection === 'equipos'
                ? 'border-blue-600 ring-1 ring-blue-600/20'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Equipos / Activos
              </span>
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
              {consolidation.kpis.totalAssets}
            </p>
            <p className="text-xs text-slate-600 mt-1 tabular-nums">
              {consolidation.kpis.overdueAssetsCount > 0 ? (
                <span className="text-red-700 font-semibold">
                  {consolidation.kpis.overdueAssetsCount} con ciclo vencido · Ver
                </span>
              ) : (
                <span className="text-emerald-700 font-semibold">Todos dentro de ciclo</span>
              )}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setPortalSection('informes')}
            className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
              portalSection === 'informes'
                ? 'border-blue-600 ring-1 ring-blue-600/20'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Informes Visados
              </span>
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
              {consolidation.kpis.visadoReportsCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">Ver y descargar .PDF</p>
          </button>

          <button
            type="button"
            onClick={() => {
              setPortalSection('hallazgos');
              setFindingSeverityFilter(consolidation.kpis.criticalFindingsCount > 0 ? 'X' : 'todos');
            }}
            className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
              portalSection === 'hallazgos'
                ? 'border-blue-600 ring-1 ring-blue-600/20'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-xs font-semibold uppercase tracking-wider">
                Hallazgos Pendientes
              </span>
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
            <p
              className={`text-2xl font-bold mt-2 font-mono tabular-nums ${
                consolidation.kpis.criticalFindingsCount > 0
                  ? 'text-red-700'
                  : consolidation.kpis.pendingFindingsCount > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
            >
              {consolidation.kpis.pendingFindingsCount}
            </p>
            <p className="text-xs text-slate-500 mt-1 tabular-nums">
              {consolidation.kpis.correctiveOrdersCount} OT(s) correctiva(s) vinculadas
            </p>
          </button>
        </section>

        {/* Preventive Compliance Strip + Quick Section Switcher */}
        <section className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-3.5">
          {complianceBreakdown.total > 0 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-800">
                  Cumplimiento preventivo de su red
                </span>
                <span className="text-slate-600 font-mono tabular-nums">
                  <strong className="text-emerald-700">{complianceBreakdown.okPct}%</strong> al día
                  {' · '}
                  <strong className="text-amber-700">{complianceBreakdown.upcoming}</strong> próximos
                  {' · '}
                  <strong className="text-red-700">{complianceBreakdown.overdue}</strong> vencidos
                </span>
              </div>
              <div
                role="img"
                aria-label={`${complianceBreakdown.okPct}% al día, ${complianceBreakdown.upcomingPct}% próximos, ${complianceBreakdown.overduePct}% vencidos`}
                className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex"
              >
                {complianceBreakdown.ok > 0 && (
                  <div
                    className="h-full bg-emerald-600 transition-all"
                    style={{ width: `${(complianceBreakdown.ok / complianceBreakdown.total) * 100}%` }}
                  />
                )}
                {complianceBreakdown.upcoming > 0 && (
                  <div
                    className="h-full bg-amber-500 transition-all"
                    style={{
                      width: `${(complianceBreakdown.upcoming / complianceBreakdown.total) * 100}%`,
                    }}
                  />
                )}
                {complianceBreakdown.overdue > 0 && (
                  <div
                    className="h-full bg-red-600 transition-all"
                    style={{
                      width: `${(complianceBreakdown.overdue / complianceBreakdown.total) * 100}%`,
                    }}
                  />
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
            <div
              role="tablist"
              aria-label="Secciones del portal cliente"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto"
            >
              {(
                [
                  { id: 'todo' as const, label: 'Ver todo' },
                  { id: 'informes' as const, label: `Informes (${filteredReports.length})` },
                  { id: 'equipos' as const, label: `Equipos (${filteredAssets.length})` },
                  { id: 'hallazgos' as const, label: `Hallazgos (${filteredFindings.length})` },
                  { id: 'visitas' as const, label: `Visitas (${filteredUpcoming.length})` },
                ]
              ).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={portalSection === sec.id}
                  onClick={() => setPortalSection(sec.id)}
                  className={`min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    portalSection === sec.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sec.label}
                </button>
              ))}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap self-start sm:self-center cursor-pointer"
              >
                Restablecer filtros
              </button>
            )}
          </div>
        </section>

        {/* Section 1: Visado Technical Reports ready for PDF download */}
        {(portalSection === 'todo' || portalSection === 'informes') && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Informes Técnicos Visados y Cerrados ({filteredReports.length})
              </h2>
              <p className="text-xs text-slate-500">
                Descarga el dossier completo (OT + Informe + Collage) o el informe técnico individual en formato PDF oficial.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
              {consolidation.periodLabel}
            </span>
          </div>

          {filteredReports.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <FileText className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">
                {normalizedQuery
                  ? 'Sin informes que coincidan con tu búsqueda'
                  : 'Sin informes cerrados en el periodo seleccionado'}
              </p>
              <p className="text-xs text-slate-500">
                {normalizedQuery
                  ? 'Prueba con otro número de OT, OC o nombre de sucursal.'
                  : 'Selecciona “Consolidado general” u otro mes para revisar informes técnicos anteriores.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-2 min-h-[38px] px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Restablecer filtros
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredReports.map((row) => {
                const serviceLabel =
                  SERVICE_TYPE_LABELS[row.report.serviceType] ?? row.order.category;
                const downloadingFull = downloadingKey === `${row.report.id}:completo`;
                const downloadingInfo = downloadingKey === `${row.report.id}:informe`;

                return (
                  <div
                    key={row.report.id}
                    className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono font-bold text-slate-900">
                          OT N° {row.report.otFolio}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{row.report.executionDate}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            row.isOfficeApproved
                              ? 'text-emerald-700 font-semibold'
                              : 'text-blue-700 font-semibold'
                          }
                        >
                          {row.isOfficeApproved ? 'Visado Oficina' : 'Cierre Técnico'}
                        </span>
                        {row.report.purchaseOrderNumber && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">OC {row.report.purchaseOrderNumber}</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-bold text-slate-900">
                        {row.siteName} — {serviceLabel}
                      </p>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {row.report.generalObservations || row.order.title}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {row.report.sheets.length}{' '}
                        {row.report.sheets.length === 1 ? 'equipo revisado' : 'equipos revisados'}
                        {' · '}
                        {row.findingsCount > 0 ? (
                          <span className="text-amber-700 font-semibold">
                            {row.findingsCount} hallazgo(s) registrados
                          </span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">
                            Sin observaciones críticas
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewReportRow(row)}
                        className="min-h-[40px] px-3 py-2 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                        Ver resumen
                      </button>
                      <button
                        type="button"
                        disabled={downloadingInfo || downloadingFull}
                        onClick={() => void handleDownloadReportPdf(row, 'informe')}
                        className="min-h-[40px] px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {downloadingInfo ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {downloadingInfo ? 'Generando...' : 'Informe + Collage .PDF'}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingFull || downloadingInfo}
                        onClick={() => void handleDownloadReportPdf(row, 'completo')}
                        className="min-h-[40px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        {downloadingFull ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {downloadingFull ? 'Generando...' : 'Descargar Dossier .PDF'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        )}

        {/* Section 2: Assets & Preventive Maintenance Status */}
        {(portalSection === 'todo' || portalSection === 'equipos') && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Estado de Equipos y Próximas Mantenciones Preventivas ({filteredAssets.length})
              </h2>
              <p className="text-xs text-slate-500">
                Seguimiento por código QR de última visita ejecutada y próximo vencimiento de ciclo preventivo.
              </p>
            </div>
            <div
              role="tablist"
              aria-label="Filtrar equipos por estado preventivo"
              className="no-print flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto self-start lg:self-auto"
            >
              {(['todos', 'Vencido', 'Próximo', 'Al día'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  role="tab"
                  aria-selected={assetStatusFilter === st}
                  onClick={() => setAssetStatusFilter(st)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer transition-colors ${
                    assetStatusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'todos' ? 'Todos' : st}
                </button>
              ))}
            </div>
          </div>

          {filteredAssets.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No existen equipos catastrados que coincidan con el filtro actual.
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4">Código QR</th>
                      <th className="py-2.5 px-4">Sucursal</th>
                      <th className="py-2.5 px-4">Equipo / Activo</th>
                      <th className="py-2.5 px-4">Últ. Mantención</th>
                      <th className="py-2.5 px-4">Próx. Ciclo</th>
                      <th className="py-2.5 px-4">Estado</th>
                      <th className="py-2.5 px-4">Referencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredAssets.map((a) => (
                      <tr key={a.assetId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {a.qrCode}
                        </td>
                        <td className="py-3 px-4 text-slate-700">{a.siteName}</td>
                        <td className="py-3 px-4 font-semibold text-slate-900">{a.assetName}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {a.lastInspectionDate}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {a.nextInspectionDate}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-semibold">
                          <span
                            className={
                              a.maintenanceStatus === 'Vencido'
                                ? 'text-red-700'
                                : a.maintenanceStatus === 'Próximo'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }
                          >
                            {a.maintenanceStatus}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-600 font-mono whitespace-nowrap">
                          {a.latestOtFolio ? `OT ${a.latestOtFolio}` : 'Sin OT en periodo'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-slate-100">
                {filteredAssets.map((a) => (
                  <div key={a.assetId} className="p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">{a.qrCode}</span>
                      <span
                        className={`font-semibold ${
                          a.maintenanceStatus === 'Vencido'
                            ? 'text-red-700'
                            : a.maintenanceStatus === 'Próximo'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {a.maintenanceStatus}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-900">{a.assetName}</p>
                    <p className="text-xs text-slate-600">{a.siteName}</p>
                    <p className="text-xs font-mono text-slate-500 tabular-nums">
                      Última: {a.lastInspectionDate} · Próxima: {a.nextInspectionDate}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
        )}

        {/* Section 3: Split Pending Findings & Upcoming Visits */}
        {(portalSection === 'todo' || portalSection === 'hallazgos' || portalSection === 'visitas') && (
        <section
          className={`grid grid-cols-1 gap-4 ${
            portalSection === 'todo' ? 'lg:grid-cols-2' : ''
          }`}
        >
          {/* Pending Findings */}
          {(portalSection === 'todo' || portalSection === 'hallazgos') && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-700" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">
                  Hallazgos Pendientes ({filteredFindings.length})
                </h2>
              </div>
              <div className="no-print flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'todos' as const, label: 'Todos' },
                    { id: 'X' as const, label: 'Críticos (✕)' },
                    { id: 'R' as const, label: 'Reparar (R)' },
                  ]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFindingSeverityFilter(opt.id)}
                    className={`min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                      findingSeverityFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredFindings.length === 0 ? (
              <div className="p-6 text-center space-y-1">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto" aria-hidden="true" />
                <p className="text-xs font-semibold text-slate-800">
                  {normalizedQuery
                    ? 'Sin hallazgos que coincidan con la búsqueda'
                    : 'Sin hallazgos abiertos en este periodo'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredFindings.map((f) => (
                  <div key={f.id} className="px-4 sm:px-5 py-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          f.status === 'X' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {f.status === 'X' ? 'CRÍTICO (✕)' : 'REPARAR (R)'} · {f.siteName}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        OT N° {f.otFolio}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-900">
                      {f.curtainLabel} — {f.itemLabel}
                    </p>
                    <p className="text-xs text-slate-600">{f.note}</p>
                    <p className="text-xs text-slate-500">
                      Seguimiento:{' '}
                      <span className="font-mono font-semibold text-slate-800">
                        {f.linkedCorrectiveOrderCode
                          ? `OT Correctiva ${f.linkedCorrectiveOrderCode}`
                          : 'Por programar con coordinación'}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}

          {/* Upcoming Scheduled Visits */}
          {(portalSection === 'todo' || portalSection === 'visitas') && (
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">
                  Próximas Visitas Programadas ({filteredUpcoming.length})
                </h2>
              </div>
              <span className="text-xs text-slate-500">Agenda activa</span>
            </div>

            {filteredUpcoming.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {normalizedQuery
                  ? 'No hay visitas programadas que coincidan con tu búsqueda.'
                  : 'No hay visitas pendientes en agenda para las sucursales seleccionadas.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredUpcoming.map((u) => (
                  <div key={u.workOrderId} className="px-4 sm:px-5 py-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">
                        {u.scheduledDate} · {u.scheduledTime}
                      </span>
                      <span className="text-xs font-semibold text-blue-700">{u.status}</span>
                    </div>
                    <p className="text-xs font-semibold text-slate-900">{u.siteName}</p>
                    <p className="text-xs text-slate-600">{u.title}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {u.code} ·{' '}
                      {u.serviceType
                        ? (SERVICE_TYPE_LABELS[u.serviceType] ?? 'Mantención')
                        : 'Mantención'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
          )}
        </section>
        )}

        {/* Direct Support & Contact Card */}
        <section
          id="portal-contacto"
          aria-label="Contacto directo con coordinación técnica"
          className="no-print scroll-mt-24 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
              Contacto y soporte técnico
            </p>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              ¿Necesitas reportar una incidencia o coordinar una visita?
            </h2>
            <p className="text-xs text-slate-600">
              Comunícate directamente con el equipo de{' '}
              <strong className="font-semibold text-slate-900">{company.name}</strong>
              {company.adminName ? ` (Coordinación: ${company.adminName})` : ''}.
            </p>
            {company.address && (
              <p className="text-xs text-slate-500 inline-flex items-center gap-1.5 pt-0.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{company.address}</span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {providerPhone && (
              <a
                href={`tel:${providerPhone.replace(/\s+/g, '')}`}
                className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{providerPhone}</span>
              </a>
            )}
            {providerAltPhone && (
              <a
                href={`tel:${providerAltPhone.replace(/\s+/g, '')}`}
                className="min-h-[42px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Phone className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{providerAltPhone}</span>
              </a>
            )}
            {providerEmail && (
              <a
                href={`mailto:${providerEmail}?subject=${encodeURIComponent(
                  `Consulta Portal Cliente - ${client.name}`
                )}`}
                className="min-h-[42px] px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{providerEmail}</span>
              </a>
            )}
          </div>
        </section>

        <footer className="no-print text-center text-xs text-slate-500 pt-1 pb-6">
          Portal de consulta solo lectura · Servicio técnico ejecutado por {company.name} · Contacto
          mandante: {client.primaryContactName || 'Coordinación operacional'}
        </footer>
      </main>

      {/* Print Preview Modal for Consolidado Mensual */}
      {showConsolidadoPrint && (
        <PrintableDocumentModal
          companyName={company.name}
          title={`Consolidado Mensual · ${client.name}`}
          subtitle={`${consolidation.periodLabel} · ${consolidation.siteFilterLabel}`}
          onClose={() => setShowConsolidadoPrint(false)}
          onDownloadPdf={handleDownloadConsolidadoPdf}
        >
          <div className="space-y-5 text-slate-900">
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3 gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {company.name}
                </p>
                <h2 className="text-lg font-bold text-slate-900">
                  Consolidado Mensual de Mantención por Cliente
                </h2>
                <p className="text-xs text-slate-600">
                  {client.name} · {consolidation.siteFilterLabel} · {consolidation.periodLabel}
                </p>
              </div>
              <ClientLogoBadge
                name={client.name}
                code={client.code}
                logoUrl={client.logoUrl}
                accentColor={client.accentColor}
                size="md"
              />
            </div>

            <div className="grid grid-cols-4 gap-2 text-xs">
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-xs uppercase text-slate-500 font-semibold">Sucursales</p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.totalSites}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-xs uppercase text-slate-500 font-semibold">
                  Equipos Atendidos
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.servicedAssetsCount} / {consolidation.kpis.totalAssets}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-xs uppercase text-slate-500 font-semibold">
                  Hallazgos Pend.
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.pendingFindingsCount}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-xs uppercase text-slate-500 font-semibold">
                  OTs Correctivas
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.correctiveOrdersCount}
                </p>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                1. Equipos y Activos Monitoreados
              </h3>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="py-1.5 px-2">QR</th>
                    <th className="py-1.5 px-2">Sucursal</th>
                    <th className="py-1.5 px-2">Equipo</th>
                    <th className="py-1.5 px-2">Últ. Mant.</th>
                    <th className="py-1.5 px-2">Próx. Ciclo</th>
                    <th className="py-1.5 px-2">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {consolidation.servicedAssets.map((a) => (
                    <tr key={a.assetId}>
                      <td className="py-1.5 px-2 font-mono">{a.qrCode}</td>
                      <td className="py-1.5 px-2">{a.siteName}</td>
                      <td className="py-1.5 px-2 font-semibold">{a.assetName}</td>
                      <td className="py-1.5 px-2 font-mono">{a.lastInspectionDate}</td>
                      <td className="py-1.5 px-2 font-mono">{a.nextInspectionDate}</td>
                      <td className="py-1.5 px-2 font-semibold">{a.maintenanceStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                2. Hallazgos Técnicos Pendientes ({consolidation.pendingFindings.length})
              </h3>
              {consolidation.pendingFindings.length === 0 ? (
                <p className="text-xs text-slate-600">
                  Sin hallazgos críticos ni reparaciones pendientes en el periodo.
                </p>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-800 text-white">
                      <th className="py-1.5 px-2">Sev.</th>
                      <th className="py-1.5 px-2">Sucursal / Equipo</th>
                      <th className="py-1.5 px-2">Punto y Diagnóstico</th>
                      <th className="py-1.5 px-2">OT Correctiva</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {consolidation.pendingFindings.map((f) => (
                      <tr key={f.id}>
                        <td className="py-1.5 px-2 font-bold">
                          {f.status === 'X' ? 'CRÍTICO' : 'REPARAR'}
                        </td>
                        <td className="py-1.5 px-2">
                          {f.siteName} · {f.curtainLabel}
                        </td>
                        <td className="py-1.5 px-2">
                          {f.itemLabel}: {f.note}
                        </td>
                        <td className="py-1.5 px-2 font-mono">
                          {f.linkedCorrectiveOrderCode || 'Por programar'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </PrintableDocumentModal>
      )}

      {/* Read-Only Technical Report Preview Modal */}
      {previewReportRow && (() => {
        const rep = previewReportRow.report;
        const serviceLabel =
          SERVICE_TYPE_LABELS[rep.serviceType] ?? previewReportRow.order.category;
        const downloadingFull = downloadingKey === `${rep.id}:completo`;
        const downloadingInfo = downloadingKey === `${rep.id}:informe`;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="portal-report-preview-title"
            className="no-print fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div className="bg-white w-full sm:max-w-2xl max-h-[90vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
              <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />
              <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span className="font-mono font-bold text-slate-900">OT N° {rep.otFolio}</span>
                    {rep.purchaseOrderNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">OC {rep.purchaseOrderNumber}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        previewReportRow.isOfficeApproved
                          ? 'text-emerald-700 font-semibold'
                          : 'text-blue-700 font-semibold'
                      }
                    >
                      {previewReportRow.isOfficeApproved ? 'Visado Oficina' : 'Cierre Técnico'}
                    </span>
                  </div>
                  <h2
                    id="portal-report-preview-title"
                    className="text-base sm:text-lg font-bold text-slate-900 mt-0.5"
                  >
                    {previewReportRow.siteName} — {serviceLabel}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewReportRow(null)}
                  aria-label="Cerrar resumen del informe"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 text-slate-600 shrink-0 cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-5 flex-1">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Fecha ejecución
                    </p>
                    <p className="font-mono font-bold text-slate-900 mt-0.5">{rep.executionDate}</p>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Horario en sitio
                    </p>
                    <p className="font-mono font-bold text-slate-900 mt-0.5 inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      {rep.startTime} – {rep.endTime}
                    </p>
                  </div>
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 col-span-2 sm:col-span-1">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Solicitó
                    </p>
                    <p className="font-semibold text-slate-900 mt-0.5 truncate">
                      {rep.requestedBy || client.primaryContactName || 'Mandante'}
                    </p>
                  </div>
                </div>

                {rep.generalObservations && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Observaciones generales
                    </h3>
                    <p className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                      {rep.generalObservations}
                    </p>
                  </div>
                )}

                {rep.recommendations && (
                  <div className="space-y-1">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Recomendaciones técnicas
                    </h3>
                    <p className="text-sm text-slate-800 leading-relaxed bg-amber-50/70 border border-amber-200 rounded-xl p-3.5">
                      {rep.recommendations}
                    </p>
                  </div>
                )}

                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Equipos revisados ({rep.sheets.length})
                  </h3>
                  <div className="space-y-2">
                    {rep.sheets.map((sheet) => {
                      const okCount = sheet.items.filter((i) => i.status === 'OK').length;
                      const repairItems = sheet.items.filter(
                        (i) => i.status === 'R' || i.status === 'X'
                      );
                      return (
                        <div
                          key={sheet.id}
                          className="border border-slate-200 rounded-xl p-3.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-bold text-slate-900">{sheet.curtainLabel}</p>
                            <span className="text-xs font-mono tabular-nums text-slate-600">
                              <strong className="text-emerald-700">{okCount} OK</strong>
                              {repairItems.length > 0 && (
                                <>
                                  {' · '}
                                  <strong className="text-amber-700">
                                    {repairItems.length} obs.
                                  </strong>
                                </>
                              )}
                            </span>
                          </div>
                          {repairItems.length > 0 && (
                            <ul className="space-y-1.5 pt-1 border-t border-slate-100">
                              {repairItems.map((it) => (
                                <li
                                  key={it.itemId}
                                  className="text-xs flex items-start gap-2 text-slate-700"
                                >
                                  <span
                                    className={`font-bold shrink-0 ${
                                      it.status === 'X' ? 'text-red-700' : 'text-amber-700'
                                    }`}
                                  >
                                    {it.status === 'X' ? '✕' : 'R'}
                                  </span>
                                  <span>
                                    <strong className="text-slate-900">{it.label}</strong>
                                    {it.note ? ` — ${it.note}` : ''}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {rep.stagePhotos.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Evidencia fotográfica ({rep.stagePhotos.length})
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {rep.stagePhotos.slice(0, 6).map((ph) => (
                        <figure
                          key={ph.id}
                          className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50"
                        >
                          <img
                            src={ph.imageUrl}
                            alt={ph.caption || ph.stage}
                            className="w-full h-24 object-cover"
                          />
                          <figcaption className="px-2 py-1 text-xs text-slate-600 truncate">
                            <strong>{ph.stage}</strong>
                            {ph.caption ? ` · ${ph.caption}` : ''}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <p className="text-xs font-semibold uppercase text-slate-500">
                      Conformidad técnica
                    </p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {rep.supervisorSignature?.signerName || 'Firma registrada en dossier PDF'}
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                    <p className="text-xs font-semibold uppercase text-slate-500">
                      Recepción sucursal
                    </p>
                    <p className="font-semibold text-slate-900 mt-0.5">
                      {rep.clientSignaturePrimary?.signerName
                        ? rep.clientSignaturePrimary.signerName
                        : rep.closedWithoutClientSignature
                        ? 'Cerrado sin firma en sitio'
                        : 'Disponible en dossier PDF'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={downloadingInfo || downloadingFull}
                  onClick={() => void handleDownloadReportPdf(previewReportRow, 'informe')}
                  className="min-h-[40px] px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {downloadingInfo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {downloadingInfo ? 'Generando...' : 'Informe + Collage .PDF'}
                </button>
                <button
                  type="button"
                  disabled={downloadingFull || downloadingInfo}
                  onClick={() => void handleDownloadReportPdf(previewReportRow, 'completo')}
                  className="min-h-[40px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {downloadingFull ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {downloadingFull ? 'Generando...' : 'Descargar Dossier .PDF'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
