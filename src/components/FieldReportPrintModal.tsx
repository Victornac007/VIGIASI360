import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useToast } from './ToastStack';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Images,
  Mail,
  Printer,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ClientAccount,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  CurtainInspectionSheet,
  DigitalSignatureRecord,
  FieldExecutionRecord,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import {
  CHECKLIST_STATUS_META,
  getCustomOtFieldsForSite,
  summarizeExecutionFindings,
} from '../utils/fieldExecutionEngine';
import { SERVICE_TYPE_LABELS } from '../utils/montelecConfigEngine';
import {
  applyOfficeApproval,
  RECOMMENDED_COLLAGE_MIN_PHOTOS,
  resolveSelectedCollagePhotos,
  suggestTopCollagePhotoIds,
  toggleCollagePhotoSelection,
} from '../utils/reportCurationEngine';
import { ClientLogoBadge } from './ClientLogoBadge';
import { SafeImage } from './SafeImage';
import { SignaturePadCanvas } from './SignaturePadCanvas';
import { createFieldReportPdfDocument } from '../utils/fieldReportPdfEngine';
import { downloadPdfDocument } from '../utils/reportingExportEngine';

export type PrintDocumentTab = 'planilla' | 'informe' | 'ot';

interface FieldReportPrintModalProps {
  company: CompanyProfile;
  order: WorkOrder;
  site?: SiteLocation;
  client?: ClientAccount;
  crew?: CrewTeam;
  templateConfig: CompanyTemplateConfig;
  report: FieldExecutionRecord;
  initialTab?: PrintDocumentTab;
  canCurateReport?: boolean;
  currentUser?: UserProfile | null;
  linkedCorrectiveOrder?: WorkOrder;
  onGenerateCorrectiveOrder?: (
    report: FieldExecutionRecord,
    sourceOrder: WorkOrder
  ) => WorkOrder | null;
  onUpdateReport?: (updatedReport: FieldExecutionRecord) => void;
  onEditExecution?: () => void;
  onOpenTechnicalClosure?: () => void;
  onClose: () => void;
}

function formatDateCl(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]} / ${parts[1]} / ${parts[0]}`;
  }
  return isoDate;
}

function formatDimensions(sheet: CurtainInspectionSheet): string {
  if (sheet.widthMm && sheet.heightMm) {
    return `${sheet.widthMm.toLocaleString('es-CL')} mm × ${sheet.heightMm.toLocaleString('es-CL')} mm`;
  }
  if (sheet.widthMm) return `Ancho ${sheet.widthMm.toLocaleString('es-CL')} mm`;
  if (sheet.heightMm) return `Alto ${sheet.heightMm.toLocaleString('es-CL')} mm`;
  return 'Por relevar en terreno';
}

function formatOcLabel(raw?: string): string {
  const clean = (raw ?? '').trim();
  if (!clean) return 'OC Pendiente';
  return clean.toUpperCase().startsWith('OC') ? clean : `OC ${clean}`;
}

const OfficialLetterhead: React.FC<{
  company: CompanyProfile;
  client?: ClientAccount;
  site?: SiteLocation;
  docTitle: string;
  docSubtitle?: string;
  folioBadge?: string;
}> = ({ company, client, site, docTitle, docSubtitle, folioBadge }) => {
  const clientName = client?.name ?? site?.name ?? 'Cliente Mandante';
  return (
    <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4 pb-4 border-b-2 border-slate-900">
      <div className="space-y-1 min-w-0">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Wrench className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-base font-extrabold tracking-tight text-slate-900 leading-none uppercase">
              {company.name}
            </p>
            <p className="text-[10px] font-semibold tracking-wider text-slate-600 uppercase mt-0.5">
              {company.sector}
            </p>
          </div>
        </div>
        <p className="text-xs font-bold text-slate-900 tracking-wide uppercase pt-1">
          {docTitle}
        </p>
        {docSubtitle && <p className="text-[11px] text-slate-600">{docSubtitle}</p>}
      </div>

      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
        {folioBadge && (
          <div className="border-2 border-slate-900 rounded-lg px-3 py-1.5 text-left sm:text-right bg-slate-50">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
              Folio Digital OT
            </p>
            <p className="font-mono text-base font-extrabold text-red-700 tabular-nums leading-tight">
              N° {folioBadge}
            </p>
          </div>
        )}
        <div className="flex items-center gap-2.5 sm:pl-3 sm:border-l sm:border-slate-200">
          <div className="text-right">
            <p className="text-xs font-bold text-slate-900 leading-tight">{clientName}</p>
            {site?.storeCode && (
              <p className="text-[10px] font-mono text-slate-500">{site.storeCode}</p>
            )}
          </div>
          <ClientLogoBadge
            name={clientName}
            code={client?.code}
            logoUrl={client?.logoUrl}
            accentColor={client?.accentColor ?? company.accentColor}
            size="lg"
          />
        </div>
      </div>
    </header>
  );
};

const SignatureBlocksRow: React.FC<{
  report: FieldExecutionRecord;
  leftTitle?: string;
  rightTitle?: string;
}> = ({
  report,
  leftTitle = 'Supervisor / Técnico Responsable',
  rightTitle = 'Recibe Conforme — RUT y Firma',
}) => {
  return (
    <section
      aria-label="Firmas de conformidad"
      className="pt-5 mt-5 border-t border-slate-300 grid grid-cols-1 sm:grid-cols-2 gap-6 print-avoid-break"
    >
      {/* Supervisor Signature */}
      <div className="flex flex-col items-center text-center">
        <div className="w-full h-24 border-b border-slate-800 flex items-center justify-center bg-slate-50/40 rounded-t-lg overflow-hidden">
          {report.supervisorSignature?.signatureDataUrl ? (
            <img
              src={report.supervisorSignature.signatureDataUrl}
              alt="Firma digital de supervisor"
              className="max-h-20 max-w-full object-contain"
            />
          ) : (
            <span className="text-xs text-slate-400 italic">Sin firma registrada</span>
          )}
        </div>
        <p className="text-xs font-bold text-slate-900 mt-1.5 uppercase tracking-wide">
          {leftTitle}
        </p>
        {report.supervisorSignature && (
          <p className="text-[11px] text-slate-600 mt-0.5">
            {report.supervisorSignature.signerName}
            {report.supervisorSignature.signerRut ? ` · RUT ${report.supervisorSignature.signerRut}` : ''}
          </p>
        )}
        {report.officeReview?.status === 'Aprobado Oficina' && (
          <p className="text-[10px] font-semibold text-emerald-700 mt-1">
            Visado Técnico en Oficina · {report.officeReview.reviewedByName}
            {report.officeReview.reviewedAt
              ? ` (${report.officeReview.reviewedAt.slice(0, 16).replace('T', ' ')})`
              : ''}
          </p>
        )}
      </div>

      {/* Client Primary / Secondary / Nocturnal Constancia */}
      <div className="flex flex-col items-center text-center">
        {report.closedWithoutClientSignature && !report.clientSignaturePrimary?.signatureDataUrl ? (
          <div className="w-full min-h-24 border border-amber-300 bg-amber-50/70 rounded-lg p-3 flex flex-col justify-center text-left">
            <p className="text-[11px] font-bold text-amber-900 uppercase">
              Constancia de Cierre sin Firma en Terreno
            </p>
            <p className="text-xs text-amber-900 mt-1 leading-snug">
              {report.noClientSignatureReason ||
                'Trabajo ejecutado fuera de horario comercial; recepción sujeta a cierre técnico por correo.'}
            </p>
          </div>
        ) : (
          <>
            <div className="w-full h-24 border-b border-slate-800 flex items-center justify-center bg-slate-50/40 rounded-t-lg overflow-hidden">
              {report.clientSignaturePrimary?.signatureDataUrl ? (
                <img
                  src={report.clientSignaturePrimary.signatureDataUrl}
                  alt="Firma Recibe Conforme"
                  className="max-h-20 max-w-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-400 italic">Pendiente de recepción</span>
              )}
            </div>
            <p className="text-xs font-bold text-slate-900 mt-1.5 uppercase tracking-wide">
              {rightTitle}
            </p>
            {report.clientSignaturePrimary && (
              <p className="text-[11px] text-slate-600 mt-0.5">
                {report.clientSignaturePrimary.signerName}
                {report.clientSignaturePrimary.signerRut
                  ? ` · RUT ${report.clientSignaturePrimary.signerRut}`
                  : ''}
                {report.clientSignaturePrimary.signerRole
                  ? ` · ${report.clientSignaturePrimary.signerRole}`
                  : ''}
              </p>
            )}
          </>
        )}

        {report.clientSignatureSecondary?.signatureDataUrl && (
          <div className="w-full mt-4 pt-3 border-t border-dashed border-slate-300 flex flex-col items-center">
            <div className="w-full h-16 border-b border-slate-600 flex items-center justify-center">
              <img
                src={report.clientSignatureSecondary.signatureDataUrl}
                alt="Segunda firma de conformidad"
                className="max-h-14 max-w-full object-contain"
              />
            </div>
            <p className="text-[11px] font-semibold text-slate-800 mt-1">
              Segunda Firma: {report.clientSignatureSecondary.signerName}
              {report.clientSignatureSecondary.signerRole
                ? ` (${report.clientSignatureSecondary.signerRole})`
                : ''}
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

export const FieldReportPrintModal: React.FC<FieldReportPrintModalProps> = ({
  company,
  order,
  site,
  client,
  crew,
  templateConfig,
  report,
  initialTab = 'planilla',
  canCurateReport = false,
  currentUser = null,
  linkedCorrectiveOrder,
  onGenerateCorrectiveOrder,
  onUpdateReport,
  onEditExecution,
  onOpenTechnicalClosure,
  onClose,
}) => {
  const [activeDoc, setActiveDoc] = useState<PrintDocumentTab>(initialTab);
  const [selectedSheetFilter, setSelectedSheetFilter] = useState<'all' | string>('all');
  const [showCollageCurator, setShowCollageCurator] = useState(false);
  const [showOfficeReview, setShowOfficeReview] = useState<boolean>(
    () =>
      Boolean(canCurateReport && onUpdateReport) &&
      (report.officeReview?.status ?? 'Pendiente Revisión') === 'Pendiente Revisión'
  );
  const pushToast = useToast();
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Office supervisor review & signature form state
  const defaultReviewerName =
    report.officeReview?.reviewedByName ??
    report.supervisorSignature?.signerName ??
    currentUser?.displayName ??
    '';
  const defaultReviewerRut =
    report.officeReview?.reviewedByRut ??
    report.supervisorSignature?.signerRut ??
    currentUser?.rut ??
    '';
  const defaultReviewerRole =
    report.officeReview?.reviewedByRole ??
    currentUser?.jobTitle ??
    'Supervisor Técnico (Oficina)';

  const [officeNotes, setOfficeNotes] = useState(report.officeReview?.notes ?? '');
  const [officeRecommendations, setOfficeRecommendations] = useState(report.recommendations ?? '');
  const [officeSignatureRecord, setOfficeSignatureRecord] = useState<
    DigitalSignatureRecord | undefined
  >(report.supervisorSignature);

  const findings = useMemo(() => summarizeExecutionFindings(report), [report]);
  const collage = useMemo(() => resolveSelectedCollagePhotos(report), [report]);
  const [draftCollageIds, setDraftCollageIds] = useState<string[]>(() => collage.selectedIds);

  const activeCollageSelection = useMemo(() => {
    const idSet = new Set(draftCollageIds);
    return collage.allCandidates.filter((c) => idSet.has(c.id));
  }, [collage.allCandidates, draftCollageIds]);

  const hasUnsavedCollageChanges = useMemo(() => {
    if (draftCollageIds.length !== collage.selectedIds.length) return true;
    return draftCollageIds.some((id, idx) => collage.selectedIds[idx] !== id);
  }, [draftCollageIds, collage.selectedIds]);

  const customOtFields = useMemo(
    () => getCustomOtFieldsForSite(templateConfig, report.siteId),
    [templateConfig, report.siteId]
  );

  const visibleSheets = useMemo(() => {
    if (selectedSheetFilter === 'all') return report.sheets;
    return report.sheets.filter((s) => s.id === selectedSheetFilter);
  }, [report.sheets, selectedSheetFilter]);

  const presentTechs = useMemo(
    () => report.technicianAttendance.filter((t) => t.present),
    [report.technicianAttendance]
  );

  const okRate =
    findings.totalPoints > 0
      ? Math.round((findings.okCount / Math.max(1, findings.totalPoints - findings.naCount)) * 100)
      : 0;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const reportForPdf: FieldExecutionRecord = {
        ...report,
        selectedCollagePhotoIds: draftCollageIds,
      };
      const pdfDoc = await createFieldReportPdfDocument({
        docType: activeDoc,
        company,
        order,
        site,
        client,
        crew,
        templateConfig,
        report: reportForPdf,
      });
      const prefix =
        activeDoc === 'planilla'
          ? report.serviceType === 'puertas_emergencia'
            ? 'planilla-puerta-emergencia'
            : report.serviceType === 'checklist_cortinas_ac'
            ? 'checklist-cortinas-30pts'
            : 'planilla-22pts'
          : activeDoc === 'informe'
          ? 'informe-tecnico'
          : 'orden-trabajo';
      const safeFolio = (report.otFolio || order.code).replace(/[^a-zA-Z0-9_-]/g, '-');
      downloadPdfDocument(`${prefix}-ot-${safeFolio}.pdf`, pdfDoc);
      pushToast(`Documento .PDF descargado (${prefix}-ot-${safeFolio}.pdf).`);
    } catch {
      pushToast('No se pudo generar el archivo PDF. Intenta nuevamente.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handlePersistCollageSelection = (idsToSave: string[], msg?: string) => {
    setDraftCollageIds(idsToSave);
    if (!onUpdateReport) return;
    const updated: FieldExecutionRecord = {
      ...report,
      selectedCollagePhotoIds: idsToSave,
      updatedAt: new Date().toISOString(),
    };
    onUpdateReport(updated);
    pushToast(
      msg ?? `Collage oficial guardado con ${idsToSave.length} fotografía(s) seleccionadas.`
    );
  };

  const handleAutoPickTop6 = () => {
    const suggested = suggestTopCollagePhotoIds(
      collage.allCandidates,
      RECOMMENDED_COLLAGE_MIN_PHOTOS
    );
    handlePersistCollageSelection(
      suggested,
      `Se seleccionaron automáticamente las ${suggested.length} mejores fotos (priorizando hallazgos ✕/R y cobertura por cortina).`
    );
  };

  const handleSubmitOfficeReview = (status: 'Aprobado Oficina' | 'Observado') => {
    if (!onUpdateReport) return;
    const resolvedReviewerName =
      officeSignatureRecord?.signerName?.trim() ||
      defaultReviewerName.trim() ||
      currentUser?.displayName ||
      'Supervisor Oficina';
    const resolvedReviewerRut =
      officeSignatureRecord?.signerRut?.trim() || defaultReviewerRut.trim() || undefined;
    const resolvedReviewerRole =
      officeSignatureRecord?.signerRole?.trim() ||
      defaultReviewerRole.trim() ||
      'Supervisor Técnico (Oficina)';

    const updated = applyOfficeApproval(
      {
        ...report,
        selectedCollagePhotoIds: draftCollageIds,
      },
      {
        status,
        reviewerUid: currentUser?.uid ?? 'office-reviewer',
        reviewerName: resolvedReviewerName,
        reviewerRut: resolvedReviewerRut,
        reviewerRole: resolvedReviewerRole,
        notes: officeNotes,
        updatedRecommendations: officeRecommendations,
        officeSignatureDataUrl: officeSignatureRecord?.signatureDataUrl || undefined,
      }
    );
    onUpdateReport(updated);
    setShowOfficeReview(false);
    pushToast(
      status === 'Aprobado Oficina'
        ? 'Informe revisado, visado y firmado desde oficina. Listo para PDF o despacho por Gmail.'
        : 'Observaciones de oficina registradas en el informe técnico.'
    );
  };

  const officeStatus = report.officeReview?.status ?? 'Pendiente Revisión';

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Generador de documentos e informes PDF"
      className="print-modal-backdrop fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
    >
      <div className="print-modal-shell bg-slate-100 w-full sm:max-w-5xl h-full sm:max-h-[94vh] sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Top Controls Toolbar (hidden in print) */}
        <div className="no-print bg-white border-b border-slate-200 px-3.5 sm:px-5 py-3 space-y-2.5 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex items-start justify-between gap-2 min-w-0 flex-1">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-900">{order.code}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-red-700 font-semibold">Folio N° {report.otFolio}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-700">{report.status}</span>
                  {report.officeReview?.status === 'Aprobado Oficina' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-emerald-700 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Visado Oficina
                      </span>
                    </>
                  )}
                  {report.officeReview?.status === 'Observado' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-amber-700">Observado en Oficina</span>
                    </>
                  )}
                </div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  Documentos Oficiales PDF — {site?.name ?? 'Sucursal'}
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar vista previa PDF"
                className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 text-slate-600 shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 max-w-full">
              {canCurateReport && onUpdateReport && (
                <button
                  type="button"
                  onClick={() => setShowOfficeReview((v) => !v)}
                  className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 border text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                    officeStatus === 'Aprobado Oficina'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                      : 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  {officeStatus === 'Aprobado Oficina'
                    ? 'Visado Oficina'
                    : 'Revisión / Firma Oficina'}
                </button>
              )}

              {onEditExecution && (
                <button
                  type="button"
                  onClick={onEditExecution}
                  className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 border border-slate-200 hover:bg-slate-50 bg-white text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  Editar
                </button>
              )}

              {onOpenTechnicalClosure && (
                <button
                  type="button"
                  onClick={onOpenTechnicalClosure}
                  className="min-h-[38px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  Cierre / Gmail
                </button>
              )}

              <button
                type="button"
                onClick={handlePrint}
                className="min-h-[38px] sm:min-h-[40px] px-3 sm:px-3.5 py-1.5 border border-slate-200 hover:bg-slate-50 bg-white text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Imprimir
              </button>

              <button
                type="button"
                disabled={downloadingPdf}
                onClick={() => void handleDownloadPdf()}
                className="min-h-[38px] sm:min-h-[40px] px-3 sm:px-4 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                {downloadingPdf ? 'Generando PDF...' : 'Descargar .PDF'}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar vista previa PDF"
                className="hidden lg:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl hover:bg-slate-100 text-slate-600 shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Document Switcher Row */}
          <div
            role="tablist"
            aria-label="Tipo de documento oficial"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto w-fit max-w-full"
          >
            {(
              [
                {
                  id: 'planilla',
                  label:
                    report.serviceType === 'puertas_emergencia'
                      ? 'Planilla Puerta Emergencia'
                      : report.serviceType === 'checklist_cortinas_ac'
                      ? 'Check List Cortinas (30 pts)'
                      : 'Planilla 22 Puntos',
                  icon: FileSpreadsheet,
                },
                { id: 'informe', label: 'Informe Técnico + Collage', icon: ClipboardList },
                { id: 'ot', label: 'Orden de Trabajo (OT)', icon: FileText },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeDoc === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveDoc(tab.id)}
                  className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional sheet filter bar for multi-curtain planilla */}
        {activeDoc === 'planilla' && report.sheets.length > 1 && (
          <div className="no-print bg-slate-50 border-b border-slate-200 px-5 py-2 flex items-center gap-2 overflow-x-auto text-xs">
            <span className="font-semibold text-slate-500 whitespace-nowrap">Cortinas:</span>
            <button
              type="button"
              onClick={() => setSelectedSheetFilter('all')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg font-medium whitespace-nowrap ${
                selectedSheetFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              Todas ({report.sheets.length})
            </button>
            {report.sheets.map((sh) => (
              <button
                key={sh.id}
                type="button"
                onClick={() => setSelectedSheetFilter(sh.id)}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg font-medium whitespace-nowrap ${
                  selectedSheetFilter === sh.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {sh.curtainLabel}
              </button>
            ))}
          </div>
        )}

        {/* Paper Preview Scroll Container */}
        <div className="print-scroll-body flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-200/70">
          {/* Office Supervisor Review & Digital Signature Panel (hidden in print) */}
          {showOfficeReview && canCurateReport && onUpdateReport && (
            <section
              aria-label="Revisión y firma interna de supervisión desde oficina"
              className="no-print max-w-[820px] mx-auto mb-4 p-4 sm:p-5 rounded-2xl bg-white border border-slate-300 shadow-sm space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                    Revisión y Firma Interna de Supervisión desde Oficina
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Valida el informe técnico, ajusta recomendaciones y estampa la firma interna de{' '}
                    {company.name} antes de enviar al mandante.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOfficeReview(false)}
                  className="min-h-[36px] px-2.5 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Ocultar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700">
                    Recomendaciones técnicas para el cliente (aparece en PDF)
                  </span>
                  <textarea
                    rows={2}
                    value={officeRecommendations}
                    onChange={(e) => setOfficeRecommendations(e.target.value)}
                    placeholder="Ej. Se recomienda cotizar recambio de resortes y ajuste de tope inferior..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white resize-none"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700">
                    Nota de revisión interna / visado
                  </span>
                  <textarea
                    rows={2}
                    value={officeNotes}
                    onChange={(e) => setOfficeNotes(e.target.value)}
                    placeholder="Ej. Revisado folio, 6 fotos de collage aprobadas para envío a Cencosud."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white resize-none"
                  />
                </label>
              </div>

              <SignaturePadCanvas
                title="Firma Interna de Supervisor / Oficina"
                subtitle="Identificación y firma digital del responsable de oficina. Puedes conservar la firma actual o volver a firmar."
                defaultName={defaultReviewerName}
                defaultRut={defaultReviewerRut}
                defaultRole={defaultReviewerRole}
                value={officeSignatureRecord}
                onChange={setOfficeSignatureRecord}
                testIdPrefix="office-supervisor-signature"
              />

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSubmitOfficeReview('Observado')}
                  className="min-h-[40px] px-3.5 py-2 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold rounded-xl cursor-pointer"
                >
                  Marcar con observaciones
                </button>
                <button
                  type="button"
                  onClick={() => handleSubmitOfficeReview('Aprobado Oficina')}
                  className="min-h-[40px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  Aprobar y firmar desde oficina
                </button>
              </div>
            </section>
          )}

          {/* ─── DOCUMENT 1: PLANILLA OFICIAL (30 pts / Puerta Emergencia / 22 pts) ─── */}
          {activeDoc === 'planilla' && (
            <div className="space-y-6">
              {visibleSheets.map((sheet, sheetIdx) => {
                const isEmergencyDoor =
                  report.serviceType === 'puertas_emergencia' ||
                  sheet.sheetKind === 'puerta_emergencia';
                const isChecklist30 = report.serviceType === 'checklist_cortinas_ac';

                if (isEmergencyDoor) {
                  return (
                    <article
                      key={sheet.id}
                      className={`print-paper bg-white max-w-[820px] mx-auto p-6 sm:p-9 rounded-xl border border-slate-300 shadow-sm text-slate-900 ${
                        sheetIdx > 0 ? 'print-page-break' : ''
                      }`}
                    >
                      <OfficialLetterhead
                        company={company}
                        client={client}
                        site={site}
                        docTitle="SERVICIO TÉCNICO INDUSTRIAL"
                        docSubtitle="PLANILLA DE MANTENCIÓN — PUERTAS DE EMERGENCIA"
                        folioBadge={report.otFolio}
                      />

                      <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 py-4 text-xs border-b border-slate-200">
                        <div className="flex items-baseline gap-2 border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-800 shrink-0">Cliente:</span>
                          <span className="font-semibold text-slate-900 truncate">
                            {client?.name ?? site?.name ?? '—'}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2 border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-800 shrink-0">Fecha:</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatDateCl(report.executionDate)}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2 border-b border-slate-400 pb-1 sm:col-span-2">
                          <span className="font-bold text-slate-800 shrink-0">Centro comercial:</span>
                          <span className="font-semibold text-slate-900 truncate">
                            {site?.name ?? '—'}
                            {site?.address ? ` — ${site.address}` : ''}
                          </span>
                        </div>
                      </section>

                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full border-collapse border border-slate-900 text-xs">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-900 px-3 py-2 text-left font-bold uppercase tracking-wide">
                                PUERTA DE EMERGENCIA. ({sheet.curtainLabel})
                              </th>
                              <th className="border border-slate-900 px-1.5 py-2 text-center font-bold w-11 text-[10px]">
                                SI
                              </th>
                              <th className="border border-slate-900 px-1.5 py-2 text-center font-bold w-11 text-[10px]">
                                NO
                              </th>
                              <th className="border border-slate-900 px-1.5 py-2 text-center font-bold w-14 text-[10px]">
                                BIEN
                              </th>
                              <th className="border border-slate-900 px-1.5 py-2 text-center font-bold w-16 text-[10px]">
                                REGULAR
                              </th>
                              <th className="border border-slate-900 px-1.5 py-2 text-center font-bold w-14 text-[10px]">
                                MALO
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {sheet.items.map((item, idx) => {
                              const resolvedYesNo =
                                item.yesNo ??
                                (item.status === 'OK'
                                  ? 'SI'
                                  : item.status === 'X'
                                  ? 'NO'
                                  : null);
                              const resolvedScale =
                                item.doorScale ??
                                (item.status === 'OK'
                                  ? 'BIEN'
                                  : item.status === 'R'
                                  ? 'REGULAR'
                                  : item.status === 'X'
                                  ? 'MALO'
                                  : null);
                              return (
                                <tr
                                  key={item.itemId}
                                  className={
                                    resolvedScale === 'MALO'
                                      ? 'bg-red-50/60'
                                      : resolvedScale === 'REGULAR'
                                      ? 'bg-amber-50/50'
                                      : idx % 2 === 1
                                      ? 'bg-slate-50/40'
                                      : 'bg-white'
                                  }
                                >
                                  <td className="border border-slate-800 px-3 py-1.5 text-slate-900">
                                    <div className="flex items-start justify-between gap-2">
                                      <div>
                                        <span className="font-medium">{item.label}</span>
                                        {item.note && (
                                          <p className="text-[11px] text-slate-600 mt-0.5">
                                            {item.note}
                                          </p>
                                        )}
                                      </div>
                                      {item.photoDataUrl && (
                                        <div className="shrink-0 flex items-center gap-1">
                                          <img
                                            src={item.photoDataUrl}
                                            alt={`Foto evidencia ${item.label}`}
                                            className="w-7 h-7 object-cover rounded border border-slate-300"
                                          />
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                  <td className="border border-slate-800 px-1 py-1 text-center font-bold text-emerald-700">
                                    {resolvedYesNo === 'SI' ? '✕' : ''}
                                  </td>
                                  <td className="border border-slate-800 px-1 py-1 text-center font-bold text-red-700">
                                    {resolvedYesNo === 'NO' ? '✕' : ''}
                                  </td>
                                  <td className="border border-slate-800 px-1 py-1 text-center font-bold text-emerald-700">
                                    {resolvedScale === 'BIEN' ? '✕' : ''}
                                  </td>
                                  <td className="border border-slate-800 px-1 py-1 text-center font-bold text-amber-700">
                                    {resolvedScale === 'REGULAR' ? '✕' : ''}
                                  </td>
                                  <td className="border border-slate-800 px-1 py-1 text-center font-bold text-red-700">
                                    {resolvedScale === 'MALO' ? '✕' : ''}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Official AC Montelec / Cenco Malls Extra Fields */}
                      <section className="mt-4 space-y-2.5 text-xs print-avoid-break">
                        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-slate-400 pb-1.5">
                          <span className="font-bold text-slate-900">Tipo de apertura:</span>
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            DERECHA
                            <span className="inline-flex items-center justify-center w-5 h-5 border-2 border-slate-900 font-bold text-xs">
                              {sheet.doorOpening === 'DERECHA' ? '✕' : ''}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            IZQUIERDA
                            <span className="inline-flex items-center justify-center w-5 h-5 border-2 border-slate-900 font-bold text-xs">
                              {sheet.doorOpening === 'IZQUIERDA' ? '✕' : ''}
                            </span>
                          </span>
                        </div>
                        <div className="border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-900">Tipo de puerta. (Materiales): </span>
                          <span className="text-slate-800">{sheet.doorMaterial || '—'}</span>
                        </div>
                        <div className="border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-900">Tipo de cierre.: </span>
                          <span className="text-slate-800">{sheet.doorClosureType || '—'}</span>
                        </div>
                        <div className="border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-900">Ubicación de la puerta.: </span>
                          <span className="text-slate-800">{sheet.locationZone || '—'}</span>
                        </div>
                      </section>

                      <section className="mt-4 border border-slate-800 rounded-lg p-3 print-avoid-break">
                        <p className="text-xs font-bold text-slate-900 uppercase">Observaciones:</p>
                        <p className="text-xs text-slate-800 mt-1.5 leading-relaxed whitespace-pre-line min-h-[52px]">
                          {[sheet.observations, sheet.extraObservations, report.generalObservations]
                            .filter((t) => t && t.trim().length > 0)
                            .join('\n') || 'Sin observaciones adicionales registradas.'}
                        </p>
                      </section>

                      <SignatureBlocksRow
                        report={report}
                        leftTitle="Supervisor"
                        rightTitle="Recibe Conforme Rut. Y Firma"
                      />
                    </article>
                  );
                }

                if (isChecklist30) {
                  return (
                    <article
                      key={sheet.id}
                      className={`print-paper bg-white max-w-[820px] mx-auto p-6 sm:p-9 rounded-xl border border-slate-300 shadow-sm text-slate-900 ${
                        sheetIdx > 0 ? 'print-page-break' : ''
                      }`}
                    >
                      <OfficialLetterhead
                        company={company}
                        client={client}
                        site={site}
                        docTitle="CHECK LIST DE INSPECCIÓN Y MANTENCIÓN"
                        docSubtitle="SISTEMA DE GESTIÓN DE PROCESO · Plan de Tareas"
                        folioBadge={report.otFolio}
                      />

                      <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 py-4 text-xs border-b border-slate-200">
                        <div className="flex items-baseline gap-2 border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-800 shrink-0">Cliente:</span>
                          <span className="font-semibold text-slate-900 truncate">
                            {client?.name ?? site?.name ?? '—'}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2 border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-800 shrink-0">Nro. De Cortinas:</span>
                          <span className="font-semibold text-slate-900">
                            {sheet.curtainLabel} ({sheetIdx + 1}/{report.sheets.length})
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2 border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-800 shrink-0">Sucursal:</span>
                          <span className="font-semibold text-slate-900 truncate">
                            {site?.name ?? '—'}
                            {site?.storeCode ? ` (${site.storeCode})` : ''}
                          </span>
                        </div>
                        <div className="flex items-baseline gap-2 border-b border-slate-400 pb-1">
                          <span className="font-bold text-slate-800 shrink-0">Fecha:</span>
                          <span className="font-mono font-semibold tabular-nums">
                            {formatDateCl(report.executionDate)}
                          </span>
                        </div>
                      </section>

                      <div className="mt-4 overflow-x-auto">
                        <table className="w-full border-collapse border border-slate-900 text-xs">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="border border-slate-900 px-2 py-1.5 text-center font-mono w-9">
                                N°
                              </th>
                              <th className="border border-slate-900 px-3 py-1.5 text-left font-bold">
                                <span className="uppercase">SUBTAREAS</span>
                                <span className="block text-[10px] font-semibold text-slate-600">
                                  Grupo/Parte: Cortinas Metálicas · {formatDimensions(sheet)}
                                </span>
                              </th>
                              <th className="border border-slate-900 px-2 py-1.5 text-center font-bold w-28">
                                Procedimiento
                              </th>
                              <th className="border border-slate-900 px-2.5 py-1.5 text-left font-bold w-40">
                                Resultado
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {sheet.items.map((item, idx) => {
                              const meta = item.status ? CHECKLIST_STATUS_META[item.status] : null;
                              const resultText =
                                item.status === 'OK'
                                  ? 'SI / Conforme'
                                  : item.status === 'X'
                                  ? 'NO / Hallazgo'
                                  : item.status === 'R'
                                  ? 'Requiere cambio (R)'
                                  : item.status === 'NA'
                                  ? 'N/A'
                                  : 'Pendiente';
                              return (
                                <tr
                                  key={item.itemId}
                                  className={
                                    item.status === 'X'
                                      ? 'bg-red-50/60'
                                      : item.status === 'R'
                                      ? 'bg-amber-50/50'
                                      : idx % 2 === 1
                                      ? 'bg-slate-50/40'
                                      : 'bg-white'
                                  }
                                >
                                  <td className="border border-slate-800 px-2 py-1 text-center font-mono text-[11px] text-slate-600 tabular-nums">
                                    {idx + 1}
                                  </td>
                                  <td className="border border-slate-800 px-3 py-1.5 font-medium text-slate-900 leading-snug">
                                    {item.label}
                                  </td>
                                  <td className="border border-slate-800 px-2 py-1 text-center text-[10px] text-slate-700 leading-tight">
                                    {item.procedureHint || 'SI / No'}
                                  </td>
                                  <td className="border border-slate-800 px-2.5 py-1">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <span
                                          className={`font-bold text-[11px] ${
                                            meta?.colorClass ?? 'text-slate-400'
                                          }`}
                                        >
                                          {resultText}
                                        </span>
                                        {item.note && (
                                          <p className="text-[11px] text-slate-700 leading-snug mt-0.5">
                                            {item.note}
                                          </p>
                                        )}
                                      </div>
                                      {item.photoDataUrl && (
                                        <img
                                          src={item.photoDataUrl}
                                          alt={`Foto evidencia punto ${idx + 1}`}
                                          className="w-7 h-7 object-cover rounded border border-slate-300 shrink-0"
                                        />
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="mt-4 space-y-3 print-avoid-break">
                        <section className="border border-slate-800 rounded-lg p-3">
                          <p className="text-xs font-bold text-slate-900">
                            Observaciones:{' '}
                            <span className="font-normal text-slate-600">
                              (Por favor ingresar los comentarios acerca de lo encontrado en el mantenimiento).
                            </span>
                          </p>
                          <p className="text-xs text-slate-800 mt-1.5 leading-relaxed whitespace-pre-line min-h-[40px]">
                            {sheet.observations?.trim() || 'Sin observaciones registradas.'}
                          </p>
                        </section>

                        <section className="border border-slate-800 rounded-lg p-3">
                          <p className="text-xs font-bold text-slate-900">Observaciones:</p>
                          <p className="text-xs text-slate-800 mt-1.5 leading-relaxed whitespace-pre-line min-h-[36px]">
                            {[sheet.extraObservations, report.generalObservations]
                              .filter((t) => t && t.trim().length > 0)
                              .join('\n') || '—'}
                          </p>
                        </section>
                      </div>

                      <SignatureBlocksRow
                        report={report}
                        leftTitle="Técnico Responsable · Rut. y Firma"
                        rightTitle="Recibe Conforme · Rut., Firma y Timbre"
                      />
                    </article>
                  );
                }

                return (
                <article
                  key={sheet.id}
                  className={`print-paper bg-white max-w-[820px] mx-auto p-6 sm:p-9 rounded-xl border border-slate-300 shadow-sm text-slate-900 ${
                    sheetIdx > 0 ? 'print-page-break' : ''
                  }`}
                >
                  <OfficialLetterhead
                    company={company}
                    client={client}
                    site={site}
                    docTitle="SERVICIO TÉCNICO INDUSTRIAL — PLANILLA DE MANTENCIÓN"
                    docSubtitle={SERVICE_TYPE_LABELS[report.serviceType]}
                    folioBadge={report.otFolio}
                  />

                  {/* Client / Site Header Metadata matching official AC MONTELEC sheet */}
                  <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 py-4 text-xs border-b border-slate-200">
                    <div className="flex items-baseline gap-2 border-b border-slate-300 pb-1">
                      <span className="font-bold text-slate-700 shrink-0">Cliente:</span>
                      <span className="font-semibold text-slate-900 truncate">
                        {site?.name ?? client?.name ?? '—'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 border-b border-slate-300 pb-1">
                      <span className="font-bold text-slate-700 shrink-0">Fecha:</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatDateCl(report.executionDate)}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 border-b border-slate-300 pb-1">
                      <span className="font-bold text-slate-700 shrink-0">Dirección:</span>
                      <span className="text-slate-800 truncate">{site?.address ?? '—'}</span>
                    </div>
                    <div className="flex items-baseline gap-2 border-b border-slate-300 pb-1">
                      <span className="font-bold text-slate-700 shrink-0">Modelo:</span>
                      <span className="font-semibold text-slate-900">
                        {sheet.operationMode}
                        {sheet.motorSpecs ? ` · ${sheet.motorSpecs}` : ''}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 border-b border-slate-300 pb-1">
                      <span className="font-bold text-slate-700 shrink-0">Ubicación / Zona:</span>
                      <span className="text-slate-800">{sheet.locationZone}</span>
                    </div>
                    <div className="flex items-baseline gap-2 border-b border-slate-300 pb-1">
                      <span className="font-bold text-slate-700 shrink-0">OC / Cotización:</span>
                      <span className="font-mono text-slate-800">
                        {report.purchaseOrderNumber || 'Pendiente'}
                        {report.quoteNumber ? ` · ${report.quoteNumber}` : ''}
                      </span>
                    </div>
                  </section>

                  {/* 22-Point Official Checklist Table */}
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full border-collapse border border-slate-900 text-xs">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="border border-slate-900 px-2 py-1.5 text-center font-mono w-9">
                            N°
                          </th>
                          <th className="border border-slate-900 px-3 py-1.5 text-left font-bold uppercase">
                            CORTINA N° {sheet.curtainLabel}
                          </th>
                          <th className="border border-slate-900 px-2 py-1.5 text-center font-bold w-20">
                            ESTADO
                          </th>
                          <th className="border border-slate-900 px-3 py-1.5 text-left font-bold">
                            MEDIDA: <span className="font-mono font-semibold">{formatDimensions(sheet)}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.items.map((item, idx) => {
                          const meta = item.status ? CHECKLIST_STATUS_META[item.status] : null;
                          return (
                            <tr
                              key={item.itemId}
                              className={
                                item.status === 'X'
                                  ? 'bg-red-50/60'
                                  : item.status === 'R'
                                  ? 'bg-amber-50/50'
                                  : idx % 2 === 1
                                  ? 'bg-slate-50/40'
                                  : 'bg-white'
                              }
                            >
                              <td className="border border-slate-800 px-2 py-1 text-center font-mono text-[11px] text-slate-600 tabular-nums">
                                {idx + 1}
                              </td>
                              <td className="border border-slate-800 px-3 py-1 font-medium text-slate-900">
                                {item.label}
                              </td>
                              <td
                                className={`border border-slate-800 px-2 py-1 text-center font-mono font-extrabold text-sm ${
                                  meta?.colorClass ?? 'text-slate-300'
                                }`}
                              >
                                {meta ? meta.shortSymbol : '—'}
                              </td>
                              <td className="border border-slate-800 px-3 py-1 text-slate-700">
                                <div className="flex items-center justify-between gap-2">
                                  <span>
                                    {item.note || (item.photoDataUrl ? 'Evidencia fotográfica adjunta' : '')}
                                  </span>
                                  {item.photoDataUrl && (
                                    <img
                                      src={item.photoDataUrl}
                                      alt={`Evidencia punto ${idx + 1}`}
                                      className="w-6 h-6 object-cover rounded border border-slate-300 shrink-0"
                                    />
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Symbol Legend */}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-600">
                    <span>
                      <strong className="text-emerald-700 font-mono">✓</strong> Existe / Buen estado
                    </span>
                    <span>
                      <strong className="text-amber-700 font-mono">R</strong> Malo pero funciona (requiere cambio)
                    </span>
                    <span>
                      <strong className="text-red-700 font-mono">✕</strong> No existe o dañado (crítico)
                    </span>
                    <span>
                      <strong className="text-slate-600 font-mono">N/A</strong> No aplica
                    </span>
                  </div>

                  {/* Observaciones Box */}
                  <section className="mt-4 border border-slate-800 rounded-lg p-3 print-avoid-break">
                    <p className="text-xs font-bold text-slate-900 uppercase">Observaciones:</p>
                    <p className="text-xs text-slate-800 mt-1.5 leading-relaxed whitespace-pre-line min-h-[44px]">
                      {[sheet.observations, report.generalObservations]
                        .filter((t) => t && t.trim().length > 0)
                        .join('\n') || 'Sin observaciones adicionales registradas en terreno.'}
                    </p>
                  </section>

                  <SignatureBlocksRow report={report} />
                </article>
                );
              })}
            </div>
          )}

          {/* ─── DOCUMENT 2: INFORME TÉCNICO DE GESTIÓN + COLLAGE ─────────── */}
          {activeDoc === 'informe' && (
            <article className="print-paper bg-white max-w-[820px] mx-auto p-6 sm:p-9 rounded-xl border border-slate-300 shadow-sm text-slate-900 space-y-6">
              <OfficialLetterhead
                company={company}
                client={client}
                site={site}
                docTitle="INFORME TÉCNICO DE GESTIÓN"
                docSubtitle={`${SERVICE_TYPE_LABELS[report.serviceType]} · ${report.sheets.length} ${
                  report.sheets.length === 1 ? 'equipo inspeccionado' : 'equipos inspeccionados'
                }`}
                folioBadge={report.otFolio}
              />

              {/* Executive Visit Summary Grid */}
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-500">Mandante / Sucursal</p>
                  <p className="font-bold text-slate-900 mt-0.5">{site?.name ?? client?.name}</p>
                  <p className="text-[11px] text-slate-600">{site?.address}</p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-500">Fecha y Horario</p>
                  <p className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                    {formatDateCl(report.executionDate)}
                  </p>
                  <p className="font-mono text-[11px] text-slate-600 tabular-nums">
                    {report.startTime || '--:--'} – {report.endTime || '--:--'}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-500">Respaldo Comercial</p>
                  <p className="font-mono font-bold text-slate-900 mt-0.5">
                    {formatOcLabel(report.purchaseOrderNumber)}
                  </p>
                  <p className="font-mono text-[11px] text-slate-600">
                    {report.quoteNumber ? `Cot: ${report.quoteNumber}` : `OT ${order.code}`}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase text-slate-500">Cuadrilla Responsable</p>
                  <p className="font-bold text-slate-900 mt-0.5">{crew?.name ?? 'Servicio Técnico'}</p>
                  <p className="text-[11px] text-slate-600">
                    {presentTechs.length} {presentTechs.length === 1 ? 'técnico' : 'técnicos'} · Solicitó:{' '}
                    {report.requestedBy || 'Cliente'}
                  </p>
                </div>
              </section>

              {/* KPI Strip */}
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 print-avoid-break">
                <div className="border border-emerald-200 bg-emerald-50/60 rounded-xl p-3.5">
                  <p className="text-[11px] font-semibold text-emerald-900">Conformidad (✓ OK)</p>
                  <p className="text-2xl font-extrabold text-emerald-700 font-mono tabular-nums mt-1">
                    {findings.okCount}
                    <span className="text-xs font-semibold text-emerald-800 ml-1.5">({okRate}%)</span>
                  </p>
                </div>
                <div className="border border-amber-200 bg-amber-50/60 rounded-xl p-3.5">
                  <p className="text-[11px] font-semibold text-amber-900">Requiere Cambio (R)</p>
                  <p className="text-2xl font-extrabold text-amber-700 font-mono tabular-nums mt-1">
                    {findings.repairCount}
                  </p>
                </div>
                <div className="border border-red-200 bg-red-50/60 rounded-xl p-3.5">
                  <p className="text-[11px] font-semibold text-red-900">Crítico / Dañado (✕)</p>
                  <p className="text-2xl font-extrabold text-red-700 font-mono tabular-nums mt-1">
                    {findings.damagedCount}
                  </p>
                </div>
                <div className="border border-slate-200 bg-slate-50 rounded-xl p-3.5">
                  <p className="text-[11px] font-semibold text-slate-700">Evidencias en Collage</p>
                  <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
                    {activeCollageSelection.length}
                    {collage.allCandidates.length > activeCollageSelection.length && (
                      <span className="text-xs font-normal text-slate-500 ml-1">
                        /{collage.allCandidates.length}
                      </span>
                    )}
                  </p>
                </div>
              </section>

              {/* Prioritized Critical Findings for Corrective Quoting */}
              <section className="space-y-2.5 print-avoid-break">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                      Hallazgos Prioritarios para Cotización Correctiva ({findings.criticalFindings.length})
                    </h3>
                  </div>
                  {canCurateReport && findings.criticalFindings.length > 0 && (
                    <div className="no-print shrink-0">
                      {linkedCorrectiveOrder ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                          OT Correctiva generada: {linkedCorrectiveOrder.code} ({linkedCorrectiveOrder.status})
                        </span>
                      ) : (
                        onGenerateCorrectiveOrder && (
                          <button
                            type="button"
                            onClick={() => {
                              const created = onGenerateCorrectiveOrder(report, order);
                              if (created) {
                                pushToast(
                                  `Orden correctiva ${created.code} (Prioridad ${created.priority}) creada con ${findings.criticalFindings.length} hallazgos.`
                                );
                              }
                            }}
                            className="min-h-[36px] px-3 py-1.5 bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                            Generar OT Correctiva ({findings.criticalFindings.length})
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>

                {findings.criticalFindings.length === 0 ? (
                  <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl p-4 flex items-center gap-2.5 text-xs text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    <span>
                      Todos los puntos evaluados operan en condiciones conformes. No se detectaron fallas críticas ni componentes pendientes de recambio.
                    </span>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse border border-slate-300 text-xs">
                      <thead>
                        <tr className="bg-slate-900 text-white">
                          <th className="border border-slate-700 px-2.5 py-2 text-left">Equipo / Cortina</th>
                          <th className="border border-slate-700 px-2 py-2 text-center w-12">Ítem</th>
                          <th className="border border-slate-700 px-2.5 py-2 text-left">Punto Inspeccionado</th>
                          <th className="border border-slate-700 px-2.5 py-2 text-center w-24">Prioridad</th>
                          <th className="border border-slate-700 px-2.5 py-2 text-left">Detalle Técnico</th>
                        </tr>
                      </thead>
                      <tbody>
                        {findings.criticalFindings.map((f, idx) => (
                          <tr
                            key={`${f.sheetLabel}-${f.itemNumber}-${idx}`}
                            className={f.status === 'X' ? 'bg-red-50/70' : 'bg-amber-50/50'}
                          >
                            <td className="border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-900">
                              {f.sheetLabel}
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">
                              #{f.itemNumber}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-slate-800">
                              {f.itemLabel}
                            </td>
                            <td
                              className={`border border-slate-300 px-2.5 py-1.5 text-center font-bold ${
                                f.status === 'X' ? 'text-red-700' : 'text-amber-700'
                              }`}
                            >
                              {f.status === 'X' ? '✕ Crítico' : 'R Cambio'}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-slate-700">
                              {f.note || 'Requiere evaluación para presupuesto correctivo.'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Technical Conclusions & Recommendations */}
              <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 print-avoid-break">
                <div className="border border-slate-200 rounded-xl p-4">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Observaciones Generales de Terreno
                  </h3>
                  <p className="text-xs text-slate-700 mt-2 leading-relaxed whitespace-pre-line">
                    {report.generalObservations ||
                      report.sheets
                        .map((s) => s.observations)
                        .filter(Boolean)
                        .join('\n') ||
                      'Mantención ejecutada conforme a protocolo de seguridad industrial y limpieza de área de trabajo.'}
                  </p>
                </div>
                <div className="border border-slate-200 rounded-xl p-4">
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Recomendaciones Técnicas y Siguiente Acción
                  </h3>
                  <p className="text-xs text-slate-700 mt-2 leading-relaxed whitespace-pre-line">
                    {report.recommendations ||
                      (findings.criticalFindings.length > 0
                        ? 'Se recomienda aprobar cotización correctiva de los ítems marcados con ✕ y R para asegurar la continuidad operativa de los accesos.'
                        : 'Mantener calendario preventivo programado según criticidad del local.')}
                  </p>
                </div>
              </section>

              {/* Photographic Evidence Collage + Admin Curator */}
              <section className="space-y-3">
                {/* Admin Collage Selector Panel (hidden when printing) */}
                {canCurateReport && collage.allCandidates.length > 0 && (
                  <div className="no-print rounded-2xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          <Images className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                          Selector de Collage del Informe ({activeCollageSelection.length} de {collage.allCandidates.length} fotos)
                        </p>
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          {activeCollageSelection.length >= collage.recommendedMinimum
                            ? `Cumple el estándar mínimo de ${collage.recommendedMinimum} fotos de evidencia para el informe.`
                            : `Recomendado elegir al menos ${collage.recommendedMinimum} fotos para el informe final.`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleAutoPickTop6}
                          className="min-h-[34px] px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          Auto-elegir 6 mejores
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handlePersistCollageSelection(
                              collage.allCandidates.map((c) => c.id),
                              `Todas las ${collage.allCandidates.length} fotos incluidas en el collage.`
                            )
                          }
                          className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold rounded-lg cursor-pointer"
                        >
                          Todas ({collage.allCandidates.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCollageCurator((v) => !v)}
                          className="min-h-[34px] px-2.5 py-1 bg-white border border-blue-200 hover:bg-blue-100 text-blue-900 text-[11px] font-semibold rounded-lg cursor-pointer"
                        >
                          {showCollageCurator ? 'Ocultar selector' : 'Elegir fotos'}
                        </button>
                        {hasUnsavedCollageChanges && onUpdateReport && (
                          <button
                            type="button"
                            onClick={() => handlePersistCollageSelection(draftCollageIds)}
                            className="min-h-[34px] px-3 py-1 bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            Guardar selección
                          </button>
                        )}
                      </div>
                    </div>

                    {showCollageCurator && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 pt-2 border-t border-blue-200/70 max-h-72 overflow-y-auto">
                        {collage.allCandidates.map((cand) => {
                          const orderIdx = draftCollageIds.indexOf(cand.id);
                          const isSelected = orderIdx !== -1;
                          return (
                            <button
                              key={cand.id}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => {
                                const next = toggleCollagePhotoSelection(
                                  draftCollageIds,
                                  cand.id,
                                  collage.allCandidates
                                );
                                setDraftCollageIds(next);
                              }}
                              className={`text-left rounded-xl overflow-hidden border-2 transition-all cursor-pointer bg-white ${
                                isSelected
                                  ? 'border-blue-600 ring-1 ring-blue-600/30'
                                  : 'border-slate-200 opacity-65 hover:opacity-100'
                              }`}
                            >
                              <div className="relative aspect-4/3 bg-slate-100">
                                <SafeImage
                                  src={cand.imageUrl}
                                  alt={cand.title}
                                  className="w-full h-full object-cover"
                                />
                                <span
                                  className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                                    isSelected
                                      ? 'bg-blue-700 text-white shadow'
                                      : 'bg-white/90 text-slate-500 border border-slate-300'
                                  }`}
                                >
                                  {isSelected ? orderIdx + 1 : <Check className="w-3 h-3 opacity-30" />}
                                </span>
                                {cand.isFinding && (
                                  <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-red-700/90 text-white text-[9px] font-bold">
                                    Hallazgo {cand.status}
                                  </span>
                                )}
                              </div>
                              <div className="p-1.5">
                                <p className="text-[10px] font-mono font-bold text-slate-500 truncate">
                                  {cand.badgeLabel}
                                </p>
                                <p className="text-[10px] font-semibold text-slate-900 truncate">
                                  {cand.title}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
                    Collage Fotográfico de Evidencia ({activeCollageSelection.length} seleccionada
                    {activeCollageSelection.length === 1 ? '' : 's'})
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {collage.allCandidates.length > activeCollageSelection.length
                      ? `Curado para informe (${activeCollageSelection.length} de ${collage.allCandidates.length} fotos)`
                      : 'Ordenado por cortina y punto de inspección'}
                  </span>
                </div>

                {activeCollageSelection.length === 0 ? (
                  <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center text-xs text-slate-500">
                    {collage.allCandidates.length === 0
                      ? 'Aún no se han adjuntado fotografías en los ítems de la planilla.'
                      : 'No hay fotografías seleccionadas para el collage. Usa "Auto-elegir 6 mejores" o "Elegir fotos".'}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {activeCollageSelection.map((entry) => {
                      const meta = entry.status ? CHECKLIST_STATUS_META[entry.status] : null;
                      return (
                        <figure
                          key={entry.id}
                          className="border border-slate-200 rounded-xl overflow-hidden bg-white print-avoid-break"
                        >
                          <div className="aspect-4/3 bg-slate-100 overflow-hidden">
                            <SafeImage
                              src={entry.imageUrl}
                              alt={`${entry.badgeLabel}: ${entry.title}`}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <figcaption className="p-2.5 space-y-0.5">
                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              <span className="font-mono font-bold text-slate-500 truncate">
                                {entry.badgeLabel}
                              </span>
                              {meta ? (
                                <span className={`font-mono font-extrabold shrink-0 ${meta.colorClass}`}>
                                  {meta.shortSymbol} {meta.label}
                                </span>
                              ) : (
                                <span className="font-mono font-bold text-blue-700 shrink-0 uppercase">
                                  {entry.stage || 'Obra'}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] font-semibold text-slate-900 leading-tight line-clamp-2">
                              {entry.title}
                            </p>
                            {entry.note && (
                              <p className="text-[10px] text-slate-600 leading-snug line-clamp-2">
                                {entry.note}
                              </p>
                            )}
                          </figcaption>
                        </figure>
                      );
                    })}
                  </div>
                )}
              </section>

              {report.officeReview?.status === 'Aprobado Oficina' && (
                <section className="border border-emerald-300 bg-emerald-50/60 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs print-avoid-break">
                  <div className="flex items-center gap-2 text-emerald-950">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-bold uppercase tracking-wide text-[11px]">
                        Visado Técnico en Oficina — {company.name}
                      </p>
                      <p className="text-[11px] text-emerald-900">
                        Revisado y aprobado por {report.officeReview.reviewedByName}
                        {report.officeReview.reviewedByRut ? ` · RUT ${report.officeReview.reviewedByRut}` : ''}
                        {report.officeReview.reviewedByRole ? ` (${report.officeReview.reviewedByRole})` : ''}
                        {report.officeReview.notes ? ` — "${report.officeReview.notes}"` : ''}
                      </p>
                    </div>
                  </div>
                  {report.officeReview.reviewedAt && (
                    <span className="font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
                      {report.officeReview.reviewedAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  )}
                </section>
              )}

              <SignatureBlocksRow report={report} />
            </article>
          )}

          {/* ─── DOCUMENT 3: ORDEN DE TRABAJO (OT) DIGITAL FOLIADA ────────── */}
          {activeDoc === 'ot' && (
            <article className="print-paper bg-white max-w-[820px] mx-auto p-6 sm:p-9 rounded-xl border border-slate-300 shadow-sm text-slate-900 space-y-5">
              <OfficialLetterhead
                company={company}
                client={client}
                site={site}
                docTitle="ORDEN DE TRABAJO (OT) DIGITAL"
                docSubtitle={`Código interno ${order.code} · ${SERVICE_TYPE_LABELS[report.serviceType]}`}
                folioBadge={report.otFolio}
              />

              {/* OT Core Metadata (CO / Reporte / Mail intentionally excluded) */}
              <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 border border-slate-800 rounded-xl p-4 text-xs">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Mandante / Cliente</p>
                  <p className="font-bold text-slate-900 mt-0.5">{client?.name ?? site?.name}</p>
                  {client?.code && (
                    <p className="font-mono text-[11px] text-slate-600">
                      Cód. {client.code}{site?.storeCode ? ` · Local ${site.storeCode}` : ''}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Sucursal / Dirección</p>
                  <p className="font-bold text-slate-900 mt-0.5">{site?.name}</p>
                  <p className="text-[11px] text-slate-600">{site?.address}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Solicitó</p>
                  <p className="font-bold text-slate-900 mt-0.5">{report.requestedBy || '—'}</p>
                  <p className="text-[11px] text-slate-600">{site?.contactPhone}</p>
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Fecha de Ejecución</p>
                  <p className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                    {formatDateCl(report.executionDate)}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Hora Inicio / Término</p>
                  <p className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">
                    {report.startTime || '--:--'} a {report.endTime || '--:--'}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-500">OC / Cotización / RDM</p>
                  <p className="font-mono font-semibold text-slate-900 mt-0.5">
                    {formatOcLabel(report.purchaseOrderNumber)}
                    {report.quoteNumber ? ` · ${report.quoteNumber}` : ''}
                    {report.rdmNumber ? ` · RDM ${report.rdmNumber}` : ''}
                  </p>
                </div>

                {customOtFields.length > 0 && (
                  <div className="sm:col-span-3 pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {customOtFields.map((cf) => (
                      <div key={cf.id}>
                        <p className="text-[10px] font-bold uppercase text-slate-500">{cf.label}</p>
                        <p className="font-semibold text-slate-900 mt-0.5">
                          {report.customFieldValues[cf.id] || '—'}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Crew Attendance Table */}
              <section className="space-y-2 print-avoid-break">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Asistencia de Técnicos en Terreno ({presentTechs.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-800 px-3 py-1.5 text-left">Nombre Técnico</th>
                        <th className="border border-slate-800 px-3 py-1.5 text-left">RUT</th>
                        <th className="border border-slate-800 px-3 py-1.5 text-left">Cargo</th>
                        <th className="border border-slate-800 px-2.5 py-1.5 text-center w-24">Inicio</th>
                        <th className="border border-slate-800 px-2.5 py-1.5 text-center w-24">Término</th>
                      </tr>
                    </thead>
                    <tbody>
                      {presentTechs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="border border-slate-800 px-3 py-3 text-center text-slate-500">
                            Sin asistencia marcada.
                          </td>
                        </tr>
                      ) : (
                        presentTechs.map((tech) => (
                          <tr key={tech.uid}>
                            <td className="border border-slate-800 px-3 py-1.5 font-semibold text-slate-900">
                              {tech.displayName}
                            </td>
                            <td className="border border-slate-800 px-3 py-1.5 font-mono text-slate-700">
                              {tech.rut || '—'}
                            </td>
                            <td className="border border-slate-800 px-3 py-1.5 text-slate-700">
                              {tech.jobTitle}
                            </td>
                            <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono tabular-nums">
                              {tech.checkInTime || report.startTime || '—'}
                            </td>
                            <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono tabular-nums">
                              {tech.checkOutTime || report.endTime || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Suministro / Reparación / Servicio Table */}
              <section className="space-y-2 print-avoid-break">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  Detalle de Suministros, Reparaciones y Trabajos Ejecutados
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <thead>
                      <tr className="bg-slate-900 text-white">
                        <th className="border border-slate-700 px-3 py-1.5 text-left w-28">Tipo</th>
                        <th className="border border-slate-700 px-3 py-1.5 text-left">Descripción</th>
                        <th className="border border-slate-700 px-2.5 py-1.5 text-center w-16">Cant.</th>
                        <th className="border border-slate-700 px-2.5 py-1.5 text-center w-24">Unidad</th>
                        <th className="border border-slate-700 px-3 py-1.5 text-left">Observación</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.lineItems.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="border border-slate-800 px-3 py-3 text-center text-slate-500">
                            Sin ítems detallados.
                          </td>
                        </tr>
                      ) : (
                        report.lineItems.map((line) => (
                          <tr key={line.id}>
                            <td className="border border-slate-800 px-3 py-1.5 font-semibold text-slate-800">
                              {line.kind}
                            </td>
                            <td className="border border-slate-800 px-3 py-1.5 text-slate-900">
                              <span>{line.description}</span>
                              {line.sku && !line.description.includes(line.sku) && (
                                <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                                  ({line.sku})
                                </span>
                              )}
                            </td>
                            <td className="border border-slate-800 px-2.5 py-1.5 text-center font-mono tabular-nums font-semibold">
                              {line.quantity}
                            </td>
                            <td className="border border-slate-800 px-2.5 py-1.5 text-center text-slate-700">
                              {line.unit}
                            </td>
                            <td className="border border-slate-800 px-3 py-1.5 text-slate-600">
                              {line.notes || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* General observations & transition physical folio photo */}
              <section className="border border-slate-800 rounded-xl p-3.5 print-avoid-break">
                <p className="text-xs font-bold uppercase text-slate-900">
                  Observaciones y Conformidad Técnica
                </p>
                <p className="text-xs text-slate-800 mt-1.5 leading-relaxed whitespace-pre-line">
                  {report.generalObservations || order.description}
                </p>
                {findings.criticalFindings.length > 0 && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-200 flex items-start gap-2 text-xs text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Se registraron {findings.criticalFindings.length} hallazgos en planilla (
                      {findings.damagedCount} críticos ✕, {findings.repairCount} para recambio R) detallados en el Informe Técnico adjunto.
                    </span>
                  </div>
                )}
              </section>

              {report.physicalFolioPhotoUrl && (
                <section className="border border-slate-200 rounded-xl p-3.5 print-avoid-break">
                  <p className="text-xs font-bold uppercase text-slate-700 mb-2">
                    Respaldo Fotográfico de Talonario Físico (Transición)
                  </p>
                  <SafeImage
                    src={report.physicalFolioPhotoUrl}
                    alt="Respaldo de folio físico en transición"
                    className="max-h-56 rounded-lg border border-slate-200 object-contain"
                  />
                </section>
              )}

              <SignatureBlocksRow report={report} />
            </article>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
