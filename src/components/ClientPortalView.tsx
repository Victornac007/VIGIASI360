import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  FileText,
  Printer,
  ShieldCheck,
  Wrench,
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
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900">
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
                <span>Portal de Consulta para Mandantes · Solo lectura</span>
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
              onClick={() => setShowConsolidadoPrint(true)}
              className="min-h-[40px] px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Imprimir Consolidado
            </button>
            <button
              type="button"
              onClick={handleDownloadConsolidadoPdf}
              className="min-h-[40px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Descargar Consolidado .PDF
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Filter Strip */}
        <section className="no-print bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-end justify-between gap-3">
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
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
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
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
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
        </section>

        {/* 4 KPI Summary Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold uppercase tracking-wider">Sucursales</span>
              <Building2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
              {consolidation.kpis.totalSites}
            </p>
            <p className="text-xs text-slate-500 mt-1 truncate">{consolidation.siteFilterLabel}</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold uppercase tracking-wider">
                Cortinas / Equipos
              </span>
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
              {consolidation.kpis.totalAssets}
            </p>
            <p className="text-xs text-slate-600 mt-1 tabular-nums">
              {consolidation.kpis.overdueAssetsCount > 0 ? (
                <span className="text-red-700 font-semibold">
                  {consolidation.kpis.overdueAssetsCount} con ciclo vencido
                </span>
              ) : (
                <span className="text-emerald-700 font-semibold">Todos dentro de ciclo</span>
              )}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold uppercase tracking-wider">
                Informes Visados
              </span>
              <FileText className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
              {consolidation.kpis.visadoReportsCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">Listos para descarga .PDF</p>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="flex items-center justify-between text-slate-500">
              <span className="text-[11px] font-semibold uppercase tracking-wider">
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
          </div>
        </section>

        {/* Section 1: Visado Technical Reports ready for PDF download */}
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Informes Técnicos Visados y Cerrados ({consolidation.visadoReports.length})
              </h2>
              <p className="text-xs text-slate-500">
                Descarga el dossier completo (OT + Informe + Collage) o el informe técnico individual en formato PDF oficial.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
              {consolidation.periodLabel}
            </span>
          </div>

          {consolidation.visadoReports.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <FileText className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">
                Sin informes cerrados en el periodo seleccionado
              </p>
              <p className="text-xs text-slate-500">
                Selecciona &ldquo;Consolidado general&rdquo; u otro mes para revisar informes técnicos anteriores.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {consolidation.visadoReports.map((row) => {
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
                      <p className="text-[11px] text-slate-500 tabular-nums">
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
                        disabled={downloadingInfo || downloadingFull}
                        onClick={() => void handleDownloadReportPdf(row, 'informe')}
                        className="min-h-[40px] px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        {downloadingInfo ? 'Generando...' : 'Informe + Collage .PDF'}
                      </button>
                      <button
                        type="button"
                        disabled={downloadingFull || downloadingInfo}
                        onClick={() => void handleDownloadReportPdf(row, 'completo')}
                        className="min-h-[40px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        {downloadingFull ? 'Generando...' : 'Descargar Dossier .PDF'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 2: Assets & Preventive Maintenance Status */}
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              Estado de Cortinas y Próximas Mantenciones Preventivas (
              {consolidation.servicedAssets.length})
            </h2>
            <p className="text-xs text-slate-500">
              Seguimiento por código QR de última visita ejecutada y próximo vencimiento de ciclo preventivo.
            </p>
          </div>

          {consolidation.servicedAssets.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No existen cortinas o equipos catastrados para el filtro actual.
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4">Código QR</th>
                      <th className="py-2.5 px-4">Sucursal</th>
                      <th className="py-2.5 px-4">Equipo / Cortina</th>
                      <th className="py-2.5 px-4">Últ. Mantención</th>
                      <th className="py-2.5 px-4">Próx. Ciclo</th>
                      <th className="py-2.5 px-4">Estado</th>
                      <th className="py-2.5 px-4">Referencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {consolidation.servicedAssets.map((a) => (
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
                {consolidation.servicedAssets.map((a) => (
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
                    <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                      Última: {a.lastInspectionDate} · Próxima: {a.nextInspectionDate}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Section 3: Split Pending Findings & Upcoming Visits */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Pending Findings */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-amber-700" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">
                  Hallazgos Pendientes ({consolidation.pendingFindings.length})
                </h2>
              </div>
              <span className="text-[11px] text-slate-500">Puntos ✕ / R</span>
            </div>

            {consolidation.pendingFindings.length === 0 ? (
              <div className="p-6 text-center space-y-1">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto" aria-hidden="true" />
                <p className="text-xs font-semibold text-slate-800">
                  Sin hallazgos abiertos en este periodo
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {consolidation.pendingFindings.map((f) => (
                  <div key={f.id} className="px-4 sm:px-5 py-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-bold ${
                          f.status === 'X' ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        {f.status === 'X' ? 'CRÍTICO (✕)' : 'REPARAR (R)'} · {f.siteName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        OT N° {f.otFolio}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-900">
                      {f.curtainLabel} — {f.itemLabel}
                    </p>
                    <p className="text-xs text-slate-600">{f.note}</p>
                    <p className="text-[11px] text-slate-500">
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

          {/* Upcoming Scheduled Visits */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-blue-700" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">
                  Próximas Visitas Programadas ({consolidation.upcomingOrders.length})
                </h2>
              </div>
              <span className="text-[11px] text-slate-500">Agenda activa</span>
            </div>

            {consolidation.upcomingOrders.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No hay visitas pendientes en agenda para las sucursales seleccionadas.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {consolidation.upcomingOrders.map((u) => (
                  <div key={u.workOrderId} className="px-4 sm:px-5 py-3.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-bold text-slate-900">
                        {u.scheduledDate} · {u.scheduledTime}
                      </span>
                      <span className="text-[11px] font-semibold text-blue-700">{u.status}</span>
                    </div>
                    <p className="text-xs font-semibold text-slate-900">{u.siteName}</p>
                    <p className="text-xs text-slate-600">{u.title}</p>
                    <p className="text-[11px] font-mono text-slate-500">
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
        </section>

        <footer className="no-print text-center text-[11px] text-slate-500 pt-2 pb-6">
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
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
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
                <p className="text-[10px] uppercase text-slate-500 font-semibold">Sucursales</p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.totalSites}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] uppercase text-slate-500 font-semibold">
                  Equipos Atendidos
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.servicedAssetsCount} / {consolidation.kpis.totalAssets}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] uppercase text-slate-500 font-semibold">
                  Hallazgos Pend.
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.pendingFindingsCount}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] uppercase text-slate-500 font-semibold">
                  OTs Correctivas
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {consolidation.kpis.correctiveOrdersCount}
                </p>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                1. Cortinas y Equipos Monitoreados
              </h3>
              <table className="w-full text-left border-collapse text-[11px]">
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
                <table className="w-full text-left border-collapse text-[11px]">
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
    </div>
  );
};
