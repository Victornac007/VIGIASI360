import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CloudOff,
  FileText,
  Info,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  Receipt,
  RotateCcw,
  ScanLine,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AttendanceLog,
  CompanyCurrency,
  CompanyTemplateConfig,
  CrewTeam,
  EmergencyMediaAttachment,
  ExpenseCategory,
  FieldExecutionRecord,
  FixedInventoryItem,
  LatLngPoint,
  PhotoEvidence,
  SiteAsset,
  SiteLocation,
  UserProfile,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import { PHOTO_ASSETS, REFERENCE_DATE_ISO } from '../data/seedData';
import { compressFieldPhotoFile } from '../utils/fieldExecutionEngine';
import { formatCompanyCurrency } from '../utils/technicalClosureEngine';
import {
  computeDelayMinutes,
  evaluateGpsCheckIn,
  getOrderTimeWindow,
  parseTimeToMinutes,
} from '../utils/governanceEngine';
import {
  getOperarioCrewPendingTools,
  sanitizeFixedInventoryItems,
  summarizeFixedInventory,
} from '../utils/logisticsEngine';
import {
  computeFieldReportProgress,
  getWorkOrderOfflineState,
  type OfflineSyncTask,
} from '../utils/offlineSyncEngine';
import { formatCurtainSpecsSummary } from '../utils/montelecConfigEngine';
import {
  findActiveWorkOrderForAsset,
  matchAssetByQrCode,
  matchToolByQrCode,
} from '../utils/qrAssetEngine';
import { PWAInstallButton } from './PWAInstallButton';
import { QrCameraScanner } from './QrCameraScanner';
import { EmergencyBriefingViewer } from './EmergencyBriefingViewer';
import { formatWorkshopAndStoreTimes } from '../utils/activityPdfAttachments';
import { hasEmergencyBriefing } from '../utils/emergencyBriefingEngine';

interface OperarioHomeViewProps {
  companyId: string;
  currency?: CompanyCurrency;
  templateConfig: CompanyTemplateConfig;
  isOnline: boolean;
  offlineQueue: OfflineSyncTask[];
  localDraftKeys: Set<string>;
  operario: UserProfile;
  crew: CrewTeam | null;
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  assets?: SiteAsset[];
  tools?: WorkshopTool[];
  attendanceLogs: AttendanceLog[];
  fieldReports: FieldExecutionRecord[];
  onCheckInWorkOrder: (params: {
    workOrder: WorkOrder;
    site: SiteLocation;
    coords: LatLngPoint | null;
    checkInTime: string;
    distanceMeters: number;
    geoStatus: AttendanceLog['geoStatus'];
    delayMinutes: number;
  }) => void;
  onCheckOutWorkOrder: (
    logId: string,
    workOrderId: string,
    checkOutTime: string,
    pendingToolsCount?: number
  ) => void;
  onReturnToolToWorkshop?: (
    tool: WorkshopTool,
    condition?: WorkshopTool['lastCondition'],
    notes?: string
  ) => { ok: boolean; message: string };
  onReportFixedInventoryIssue?: (item: FixedInventoryItem, note: string) => void;
  onOpenToolsCatalog?: () => void;
  onOpenRouteOnMap: (crewId: string | null, siteId: string) => void;
  onOpenFieldExecution: (order: WorkOrder, focusAssetId?: string) => void;
  onOpenFieldReportPrint: (order: WorkOrder, report: FieldExecutionRecord) => void;
  onAddPhoto: (workOrderId: string, photo: PhotoEvidence) => void;
  onTogglePermitCheck: (workOrderId: string, checkId: string) => void;
  onSubmitFieldExpense: (params: {
    description: string;
    category: ExpenseCategory;
    amount: number;
    receiptRef: string;
    siteId?: string;
    workOrderId?: string;
  }) => void;
  onResolveEmergencyMediaDataUrl?: (
    order: WorkOrder,
    media: EmergencyMediaAttachment
  ) => Promise<string | null>;
}

export const OperarioHomeView: React.FC<OperarioHomeViewProps> = ({
  companyId,
  currency = 'USD',
  templateConfig,
  isOnline,
  offlineQueue,
  localDraftKeys,
  operario,
  crew,
  workOrders,
  sites,
  assets = [],
  tools = [],
  attendanceLogs,
  fieldReports,
  onCheckInWorkOrder,
  onCheckOutWorkOrder,
  onReturnToolToWorkshop,
  onReportFixedInventoryIssue,
  onOpenToolsCatalog,
  onOpenRouteOnMap,
  onOpenFieldExecution,
  onOpenFieldReportPrint,
  onAddPhoto,
  onTogglePermitCheck,
  onSubmitFieldExpense,
  onResolveEmergencyMediaDataUrl,
}) => {
  const [locatingOrderId, setLocatingOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [photoOrderId, setPhotoOrderId] = useState<string | null>(null);
  const [photoStage, setPhotoStage] = useState<PhotoEvidence['stage']>('Durante');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string>('');
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrScanError, setQrScanError] = useState<string | null>(null);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Repuestos');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expRef, setExpRef] = useState('');
  const [expWorkOrderId, setExpWorkOrderId] = useState('');
  const [pendingToolsAlert, setPendingToolsAlert] = useState<{
    log: AttendanceLog;
    order: WorkOrder;
  } | null>(null);
  const [toolConditionById, setToolConditionById] = useState<
    Record<string, WorkshopTool['lastCondition']>
  >({});
  const [issueItem, setIssueItem] = useState<FixedInventoryItem | null>(null);
  const [issueNote, setIssueNote] = useState('');
  const [qrReturnTargetTool, setQrReturnTargetTool] = useState<WorkshopTool | null>(null);
  const [qrReturnError, setQrReturnError] = useState<string | null>(null);
  const [expandedPermitOrderIds, setExpandedPermitOrderIds] = useState<Record<string, boolean>>({});
  const [jobListFilter, setJobListFilter] = useState<'todas' | 'pendientes' | 'completadas'>('todas');

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const reportByOrderId = useMemo(
    () => new Map(fieldReports.map((r) => [r.workOrderId, r])),
    [fieldReports]
  );

  const sortedOrders = useMemo(
    () =>
      [...workOrders].sort((a, b) => {
        if (a.status === 'Completada' && b.status !== 'Completada') return 1;
        if (b.status === 'Completada' && a.status !== 'Completada') return -1;
        return parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime);
      }),
    [workOrders]
  );

  const activeOrderLogMap = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    for (const log of attendanceLogs) {
      if (log.workOrderId && log.date === REFERENCE_DATE_ISO && !log.checkOutTime) {
        map.set(log.workOrderId, log);
      }
    }
    return map;
  }, [attendanceLogs]);

  const nextActiveOrder = useMemo(
    () => sortedOrders.find((o) => o.status !== 'Completada') ?? null,
    [sortedOrders]
  );

  const referenceNowIso = `${REFERENCE_DATE_ISO}T16:30:00Z`;
  const effectiveCrewId = crew?.id ?? operario.crewId ?? '';

  const custodySummary = useMemo(
    () =>
      getOperarioCrewPendingTools(
        tools,
        workOrders,
        effectiveCrewId,
        referenceNowIso,
        pendingToolsAlert?.order.id ?? nextActiveOrder?.id
      ),
    [tools, workOrders, effectiveCrewId, referenceNowIso, pendingToolsAlert?.order.id, nextActiveOrder?.id]
  );

  const fixedKitItems = useMemo(
    () => sanitizeFixedInventoryItems(operario.fixedInventory),
    [operario.fixedInventory]
  );
  const fixedKitSummary = useMemo(
    () => summarizeFixedInventory(fixedKitItems),
    [fixedKitItems]
  );

  const pendingActiveOrdersCount = useMemo(
    () => sortedOrders.filter((o) => o.status !== 'Completada').length,
    [sortedOrders]
  );

  const completedOrdersCount = useMemo(
    () => sortedOrders.filter((o) => o.status === 'Completada').length,
    [sortedOrders]
  );

  const dayProgressPercent = useMemo(() => {
    if (sortedOrders.length === 0) return 0;
    return Math.round((completedOrdersCount / sortedOrders.length) * 100);
  }, [sortedOrders.length, completedOrdersCount]);

  const displayedOrders = useMemo(() => {
    if (jobListFilter === 'pendientes') {
      return sortedOrders.filter((o) => o.status !== 'Completada');
    }
    if (jobListFilter === 'completadas') {
      return sortedOrders.filter((o) => o.status === 'Completada');
    }
    return sortedOrders;
  }, [sortedOrders, jobListFilter]);

  const getCurrentHHMM = () => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  };

  const handleTriggerCheckIn = (order: WorkOrder) => {
    const site = siteMap.get(order.siteId);
    if (!site) return;
    setLocatingOrderId(order.id);
    const nowHHMM = getCurrentHHMM();
    const delay = computeDelayMinutes(order.scheduledTime, nowHHMM);

    const finalize = (coords: LatLngPoint | null) => {
      const geo = evaluateGpsCheckIn(coords, site.position);
      onCheckInWorkOrder({
        workOrder: order,
        site,
        coords,
        checkInTime: nowHHMM,
        distanceMeters: geo.distanceMeters,
        geoStatus: geo.geoStatus,
        delayMinutes: delay,
      });
      setLocatingOrderId(null);
      setFeedback(
        geo.geoStatus === 'en_sitio'
          ? `Llegada fichada en ${site.name} (${geo.distanceMeters} m · En sitio).`
          : geo.geoStatus === 'fuera_de_radio'
          ? `Llegada registrada a ${geo.distanceMeters} m de ${site.name} (fuera de radio 250 m).`
          : `Llegada registrada en modo manual para ${site.name}.`
      );
    };

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => finalize({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => finalize(crew?.currentPosition ?? null),
        { enableHighAccuracy: true, timeout: 4500 }
      );
    } else {
      finalize(crew?.currentPosition ?? null);
    }
  };

  const handleTriggerCheckOut = (log: AttendanceLog, order: WorkOrder) => {
    const pendingForOrderOrCrew = getOperarioCrewPendingTools(
      tools,
      workOrders,
      effectiveCrewId,
      referenceNowIso,
      order.id
    );
    if (pendingForOrderOrCrew.allPending.length > 0) {
      setPendingToolsAlert({ log, order });
      return;
    }
    const nowHHMM = getCurrentHHMM();
    onCheckOutWorkOrder(log.id, order.id, nowHHMM, 0);
    setFeedback(`Obra ${order.code} finalizada y fichaje de salida cerrado (${nowHHMM}).`);
  };

  const handleConfirmPendingDeparture = () => {
    if (!pendingToolsAlert) return;
    const nowHHMM = getCurrentHHMM();
    const remainingCount = custodySummary.allPending.length;
    onCheckOutWorkOrder(
      pendingToolsAlert.log.id,
      pendingToolsAlert.order.id,
      nowHHMM,
      remainingCount
    );
    setFeedback(
      remainingCount > 0
        ? `Obra ${pendingToolsAlert.order.code} cerrada (${nowHHMM}) con aviso de ${remainingCount} ${
            remainingCount === 1 ? 'herramienta pendiente' : 'herramientas pendientes'
          } de retorno al taller.`
        : `Todas las herramientas devueltas y obra ${pendingToolsAlert.order.code} finalizada (${nowHHMM}).`
    );
    setPendingToolsAlert(null);
  };

  const handleQuickReturnTool = (tool: WorkshopTool, notes?: string) => {
    if (!onReturnToolToWorkshop) return;
    const condition = toolConditionById[tool.id] ?? 'Óptimo';
    const res = onReturnToolToWorkshop(tool, condition, notes);
    setFeedback(res.message);
  };

  const handleQrToolReturnDetected = (raw: string) => {
    if (!qrReturnTargetTool) return;
    const cleaned = raw.trim();
    const matched = matchToolByQrCode(tools, cleaned);
    const isMatch =
      (matched && matched.id === qrReturnTargetTool.id) ||
      cleaned.toUpperCase() === qrReturnTargetTool.qrCode.toUpperCase();
    if (!isMatch) {
      setQrReturnError(
        `El código "${cleaned}" no corresponde a ${qrReturnTargetTool.qrCode} (${qrReturnTargetTool.name}). Escanea la etiqueta correcta.`
      );
      return;
    }
    handleQuickReturnTool(
      qrReturnTargetTool,
      `Retorno validado mediante escaneo físico de código QR (${qrReturnTargetTool.qrCode}) por ${operario.displayName}.`
    );
    setQrReturnTargetTool(null);
    setQrReturnError(null);
  };

  const handleSubmitFixedIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueItem || !onReportFixedInventoryIssue) return;
    onReportFixedInventoryIssue(
      issueItem,
      issueNote.trim() || 'Solicitud de revisión o reposición desde vista de campo.'
    );
    setFeedback(
      `Observación registrada sobre "${issueItem.name}". Tu administrador verá el aviso en auditoría y aprobaciones.`
    );
    setIssueItem(null);
    setIssueNote('');
  };

  const handleQuickPhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressFieldPhotoFile(file);
      setPhotoPreviewUrl(compressed);
    } catch {
      setFeedback('No se pudo procesar la foto seleccionada.');
    }
  };

  const handlePhotoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoOrderId || !photoCaption.trim()) return;
    onAddPhoto(photoOrderId, {
      id: `ph-${Date.now()}`,
      stage: photoStage,
      caption: photoCaption.trim(),
      timestamp: `${REFERENCE_DATE_ISO} ${getCurrentHHMM()}`,
      author: operario.displayName,
      imageUrl: photoPreviewUrl || PHOTO_ASSETS.metalShutter,
    });
    setPhotoCaption('');
    setPhotoPreviewUrl('');
    setPhotoOrderId(null);
    setFeedback('Reporte fotográfico cargado en la orden de trabajo.');
  };

  const handleExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(expAmount);
    if (!expDesc.trim() || !Number.isFinite(numeric) || numeric <= 0) return;
    const targetOrder = workOrders.find((o) => o.id === expWorkOrderId);
    onSubmitFieldExpense({
      description: expDesc.trim(),
      category: expCategory,
      amount: numeric,
      receiptRef: expRef.trim() || `REC-${Date.now().toString().slice(-4)}`,
      siteId: targetOrder?.siteId ?? nextActiveOrder?.siteId,
      workOrderId: targetOrder?.id,
    });
    setExpDesc('');
    setExpAmount('');
    setExpRef('');
    setExpWorkOrderId('');
    setShowExpenseModal(false);
    setFeedback(
      `Gasto de ${formatCompanyCurrency(numeric, currency)} enviado a la bandeja de aprobación de tu supervisor.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Operative Shift Header Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-xs text-slate-500">
              Mi jornada · {crew ? `${crew.name} (${crew.vehiclePlate})` : 'Operario en campo'}
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
              {operario.displayName}
            </h2>
            <p className="text-xs text-slate-600 font-mono tabular-nums">
              Turno {operario.shiftStart} – {operario.shiftEnd} · {pendingActiveOrdersCount}{' '}
              {pendingActiveOrdersCount === 1 ? 'obra pendiente' : 'obras pendientes'}
              {custodySummary.allPending.length > 0 && (
                <>
                  {' · '}
                  <span className="text-amber-700 font-semibold font-sans">
                    {custodySummary.allPending.length} herram. a cargo
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            <PWAInstallButton variant="compact" />
            {assets.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQrScanError(null);
                  setShowQrScanner(true);
                }}
                className="min-h-[48px] sm:min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ScanLine className="w-4 h-4" aria-hidden="true" />
                Escanear QR / Equipo
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setExpWorkOrderId(nextActiveOrder?.id ?? sortedOrders[0]?.id ?? '');
                setShowExpenseModal(true);
              }}
              className="min-h-[48px] sm:min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Receipt className="w-4 h-4" aria-hidden="true" />
              Reportar gasto de obra
            </button>
          </div>
        </div>

        {sortedOrders.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Avance del día</span>
              <span className="font-mono tabular-nums text-slate-600">
                <strong className="text-slate-900">{completedOrdersCount}</strong> de{' '}
                {sortedOrders.length} completadas ({dayProgressPercent}%)
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-emerald-600 rounded-full transition-all"
                style={{ width: `${dayProgressPercent}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {feedback && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-900">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar aviso"
            className="p-1 text-emerald-700"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Focused Next Job Highlight */}
      {nextActiveOrder && (
        <section
          className={`bg-slate-900 text-white rounded-2xl p-5 space-y-4 ${
            nextActiveOrder.priority === 'Urgente' ? 'ring-2 ring-red-500/80' : ''
          }`}
        >
          {(() => {
            const site = siteMap.get(nextActiveOrder.siteId);
            const win = getOrderTimeWindow(nextActiveOrder);
            const openLog = activeOrderLogMap.get(nextActiveOrder.id);
            const nextReport = reportByOrderId.get(nextActiveOrder.id);
            const nextProgress = computeFieldReportProgress(
              nextReport,
              templateConfig,
              nextActiveOrder
            );
            const nextOfflineState = getWorkOrderOfflineState(
              companyId,
              nextActiveOrder.id,
              offlineQueue,
              localDraftKeys
            );
            const nextWorkshopStoreLabel = formatWorkshopAndStoreTimes(nextActiveOrder);

            return (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-300 font-mono tabular-nums">
                      {nextActiveOrder.priority === 'Urgente' ? (
                        <span className="font-sans font-bold text-red-300 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          EMERGENCIA
                        </span>
                      ) : (
                        <span className="font-sans text-slate-300">Siguiente intervención</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap font-semibold text-white">
                        {win.startLabel}–{win.endLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap">{nextActiveOrder.code}</span>
                      {nextActiveOrder.purchaseOrderNumber && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap text-sky-300">
                            {nextActiveOrder.purchaseOrderNumber}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base sm:text-lg font-bold leading-snug">
                      {nextActiveOrder.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-200">
                      <strong className="text-white">{site?.name ?? 'Sede cliente'}</strong>
                      {site?.address ? ` · ${site.address}` : ''}
                    </p>
                    {nextWorkshopStoreLabel && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-sky-200 bg-sky-500/15 border border-sky-400/30 px-2.5 py-1 rounded-lg">
                        <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {nextWorkshopStoreLabel}
                      </p>
                    )}
                    {openLog && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-200 bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-1 rounded-lg ml-0 sm:ml-2">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        En sitio desde {openLog.checkInTime}
                      </p>
                    )}
                  </div>
                  <span className="text-xs font-semibold text-amber-300 whitespace-nowrap shrink-0">
                    {nextActiveOrder.status}
                  </span>
                </div>

                {/* Store Contact & Access Instructions for fast arrival */}
                {(site?.contactPhone || site?.accessNotes) && (
                  <div className="bg-white/5 border border-white/10 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    {site.accessNotes && (
                      <p className="text-slate-200 leading-snug flex items-start gap-2 min-w-0">
                        <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          <strong className="text-white">Acceso:</strong> {site.accessNotes}
                        </span>
                      </p>
                    )}
                    {site.contactPhone && (
                      <a
                        href={`tel:${site.contactPhone.replace(/\s+/g, '')}`}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Phone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Llamar {site.contactName || 'al local'}</span>
                      </a>
                    )}
                  </div>
                )}

                {/* Live Planilla/OT progress strip inside focused hero */}
                <div className="bg-white/10 rounded-xl px-3.5 py-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-100 inline-flex items-center gap-1.5">
                      <ClipboardCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                      {nextProgress.statusLabel}
                    </span>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      {nextOfflineState !== 'synced' && (
                        <span className="text-amber-300 font-sans font-semibold inline-flex items-center gap-1">
                          <CloudOff className="w-3 h-3" aria-hidden="true" />
                          {nextOfflineState === 'draft_local'
                            ? 'Guardado en teléfono'
                            : nextOfflineState === 'sync_error'
                            ? 'Error al enviar'
                            : 'Por enviar con señal'}
                        </span>
                      )}
                      <span className="text-slate-200">{nextProgress.completionPercent}%</span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full bg-white/15 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 rounded-full transition-all"
                      style={{ width: `${nextProgress.completionPercent}%` }}
                    />
                  </div>
                </div>

                {/* Emergency Pre-Dispatch Briefing (Photos, Videos & Admin Suggestions) */}
                {hasEmergencyBriefing(nextActiveOrder) && (
                  <EmergencyBriefingViewer
                    orderCode={nextActiveOrder.code}
                    orderTitle={nextActiveOrder.title}
                    briefing={nextActiveOrder.emergencyBriefing}
                    variant="dark"
                    compact
                    onResolveMediaDataUrl={
                      onResolveEmergencyMediaDataUrl
                        ? (media) => onResolveEmergencyMediaDataUrl(nextActiveOrder, media)
                        : undefined
                    }
                  />
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenFieldExecution(nextActiveOrder)}
                    className="min-h-[48px] px-4 py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                    {nextProgress.hasStarted || nextOfflineState === 'draft_local'
                      ? 'Continuar Planilla / OT'
                      : 'Ejecutar Planilla / OT'}
                  </button>

                  {openLog ? (
                    <button
                      type="button"
                      onClick={() => handleTriggerCheckOut(openLog, nextActiveOrder)}
                      className="min-h-[48px] px-4 py-3 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Fichar salida
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={locatingOrderId === nextActiveOrder.id}
                      onClick={() => handleTriggerCheckIn(nextActiveOrder)}
                      className="min-h-[48px] px-4 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {locatingOrderId === nextActiveOrder.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <MapPin className="w-4 h-4" aria-hidden="true" />
                      )}
                      {locatingOrderId === nextActiveOrder.id
                        ? 'Validando GPS...'
                        : isOnline
                        ? 'Fichar llegada (GPS)'
                        : 'Fichar llegada (Local)'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenRouteOnMap(crew?.id ?? null, nextActiveOrder.siteId)}
                    className="min-h-[48px] px-4 py-3 bg-white/10 hover:bg-white/20 text-white text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Navigation className="w-4 h-4" aria-hidden="true" />
                    Abrir ruta GPS
                  </button>
                </div>
              </>
            );
          })()}
        </section>
      )}

      {/* Assigned Schedule List */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <h3 className="text-sm font-bold text-slate-900">
            Mis trabajos asignados ({displayedOrders.length})
          </h3>
          {sortedOrders.length > 0 && (
            <div
              role="tablist"
              aria-label="Filtrar mis trabajos"
              className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-auto"
            >
              {(
                [
                  { id: 'todas' as const, label: `Todas (${sortedOrders.length})` },
                  { id: 'pendientes' as const, label: `Pendientes (${pendingActiveOrdersCount})` },
                  { id: 'completadas' as const, label: `Listas (${completedOrdersCount})` },
                ]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={jobListFilter === tab.id}
                  onClick={() => setJobListFilter(tab.id)}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer transition-colors ${
                    jobListFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {displayedOrders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500 space-y-2">
            <p>
              {sortedOrders.length === 0
                ? 'No tienes órdenes de trabajo asignadas para hoy. Tu supervisor te notificará cuando se programe una obra.'
                : jobListFilter === 'pendientes'
                ? '¡Buen trabajo! Ya completaste todas tus obras pendientes.'
                : 'Aún no has finalizado ninguna obra hoy.'}
            </p>
            {sortedOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setJobListFilter('todas')}
                className="text-blue-700 hover:text-blue-800 font-semibold cursor-pointer"
              >
                Ver todas las órdenes ({sortedOrders.length})
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {displayedOrders.map((order) => {
              const site = siteMap.get(order.siteId);
              const win = getOrderTimeWindow(order);
              const openLog = activeOrderLogMap.get(order.id);
              const orderReport = reportByOrderId.get(order.id);
              const progress = computeFieldReportProgress(orderReport, templateConfig, order);
              const offlineState = getWorkOrderOfflineState(
                companyId,
                order.id,
                offlineQueue,
                localDraftKeys
              );

              return (
                <div
                  key={order.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                        <span className="font-semibold text-slate-900">
                          {win.startLabel}–{win.endLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{order.code}</span>
                        {order.otFolio && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-700">OT N° {order.otFolio}</span>
                          </>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-slate-900">{order.title}</h4>
                      <p className="text-xs text-slate-600">{site?.name ?? 'Sede'}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        {formatWorkshopAndStoreTimes(order) && (
                          <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg">
                            <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                            {formatWorkshopAndStoreTimes(order)}
                          </span>
                        )}
                        {openLog && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg">
                            <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                            En sitio desde {openLog.checkInTime}
                          </span>
                        )}
                      </div>
                      {site?.accessNotes && order.status !== 'Completada' && (
                        <p className="text-xs text-slate-600 mt-1 line-clamp-2">
                          <strong className="text-slate-800">Acceso:</strong> {site.accessNotes}
                        </p>
                      )}
                    </div>
                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        order.status === 'Completada'
                          ? 'text-emerald-700'
                          : order.status === 'En Sitio'
                          ? 'text-blue-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {order.status}
                    </span>
                  </div>

                  {/* Emergency Pre-Dispatch Briefing (Photos, Videos & Admin Suggestions) */}
                  {hasEmergencyBriefing(order) && (
                    <EmergencyBriefingViewer
                      orderCode={order.code}
                      orderTitle={order.title}
                      briefing={order.emergencyBriefing}
                      variant="light"
                      compact
                      onResolveMediaDataUrl={
                        onResolveEmergencyMediaDataUrl
                          ? (media) => onResolveEmergencyMediaDataUrl(order, media)
                          : undefined
                      }
                    />
                  )}

                  {/* Planilla / OT Progress + Offline Draft Status */}
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-medium ${
                          progress.isClosed ? 'text-emerald-700' : 'text-slate-700'
                        }`}
                      >
                        {progress.statusLabel}
                        {progress.findingsCount > 0
                          ? ` · ${progress.findingsCount} ${
                              progress.findingsCount === 1
                                ? 'observación por reparar'
                                : 'observaciones por reparar'
                            }`
                          : ''}
                      </span>
                      {offlineState !== 'synced' && (
                        <span
                          className={`font-semibold inline-flex items-center gap-1 ${
                            offlineState === 'sync_error' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
                          {offlineState === 'draft_local'
                            ? 'Guardado en teléfono'
                            : offlineState === 'sync_error'
                            ? 'Reintentar envío'
                            : 'Por enviar con señal'}
                        </span>
                      )}
                    </div>
                    {progress.hasStarted && (
                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            progress.isClosed ? 'bg-emerald-600' : 'bg-blue-700'
                          }`}
                          style={{ width: `${progress.completionPercent}%` }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Permit Checklist quick preview */}
                  <div className="pt-2 border-t border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        Permiso {order.permit.permitNumber}
                      </span>
                      <span
                        className={
                          order.permit.status === 'Aprobado'
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {order.permit.status}
                      </span>
                    </div>
                    {(() => {
                      const isExpanded = Boolean(expandedPermitOrderIds[order.id]);
                      const totalItems = order.permit.checklist.length;
                      const checkedCount = order.permit.checklist.filter((i) => i.checked).length;
                      const visibleItems = isExpanded
                        ? order.permit.checklist
                        : order.permit.checklist.slice(0, 2);
                      return (
                        <>
                          {visibleItems.map((item) => (
                            <label
                              key={item.id}
                              className="flex items-start gap-2.5 py-0.5 text-xs text-slate-700 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={item.checked}
                                disabled={order.status === 'Completada'}
                                onChange={() => onTogglePermitCheck(order.id, item.id)}
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 shrink-0"
                              />
                              <span className={item.checked ? 'line-through text-slate-400' : ''}>
                                {item.label}
                              </span>
                            </label>
                          ))}
                          {totalItems > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPermitOrderIds((prev) => ({
                                  ...prev,
                                  [order.id]: !prev[order.id],
                                }))
                              }
                              aria-expanded={isExpanded}
                              className="min-h-[34px] text-xs font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
                            >
                              {isExpanded
                                ? 'Mostrar menos'
                                : `Ver checklist completo (${checkedCount}/${totalItems} marcados)`}
                            </button>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {/* Touch-friendly Actions */}
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenFieldExecution(order)}
                      className="min-h-[44px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      {progress.isClosed
                        ? 'Ver Planilla / OT'
                        : progress.hasStarted || offlineState === 'draft_local'
                        ? 'Continuar Planilla / OT'
                        : 'Planilla / OT'}
                    </button>

                    {orderReport && (
                      <button
                        type="button"
                        onClick={() => onOpenFieldReportPrint(order, orderReport)}
                        className="min-h-[44px] px-3 py-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        Ver PDF
                      </button>
                    )}

                    {order.status !== 'Completada' &&
                      (openLog ? (
                        <button
                          type="button"
                          onClick={() => handleTriggerCheckOut(openLog, order)}
                          className="min-h-[44px] px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
                        >
                          Fichar salida
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={locatingOrderId === order.id}
                          onClick={() => handleTriggerCheckIn(order)}
                          className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl whitespace-nowrap inline-flex items-center justify-center gap-1.5"
                        >
                          {locatingOrderId === order.id && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          )}
                          {locatingOrderId === order.id ? 'Validando GPS...' : 'Fichar llegada'}
                        </button>
                      ))}

                    <button
                      type="button"
                      onClick={() => {
                        setPhotoPreviewUrl('');
                        setPhotoOrderId(order.id);
                      }}
                      className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      Foto ({order.photos.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenRouteOnMap(crew?.id ?? null, order.siteId)}
                      className="min-h-[44px] px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                      Ruta
                    </button>

                    {site?.contactPhone && (
                      <a
                        href={`tel:${site.contactPhone.replace(/\s+/g, '')}`}
                        aria-label={`Llamar a ${site.contactName || site.name}`}
                        className="min-h-[44px] px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                        Llamar
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Equipamiento y Herramientas a Cargo (Temporales en Obra vs Inventario Fijo) */}
      <section className="space-y-3" aria-labelledby="operario-tools-custody-heading">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 id="operario-tools-custody-heading" className="text-sm font-bold text-slate-900">
              Equipamiento y herramientas a cargo
            </h3>
            <p className="text-xs text-slate-500">
              Control separado entre herramientas temporales retiradas por obra y tu inventario fijo permanente.
            </p>
          </div>
          {onOpenToolsCatalog && (
            <button
              type="button"
              onClick={onOpenToolsCatalog}
              className="min-h-[38px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
              Ir a Herramientas QR
            </button>
          )}
        </div>

        {/* Proactive Alert Banner when pending tools remain after finishing shift or closing an order */}
        {custodySummary.allPending.length > 0 &&
          (custodySummary.completedOrderPendingCount > 0 ||
            custodySummary.overdueCount > 0 ||
            pendingActiveOrdersCount === 0) && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-xs text-amber-950"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  Atención: {custodySummary.allPending.length}{' '}
                  {custodySummary.allPending.length === 1
                    ? 'herramienta de cuadrilla pendiente de devolución'
                    : 'herramientas de cuadrilla pendientes de devolución'}
                </p>
                <p className="text-amber-900">
                  {custodySummary.completedOrderPendingCount > 0
                    ? `${custodySummary.completedOrderPendingCount} corresponde a una obra ya finalizada. Confirma el retorno al taller antes de cerrar tu jornada.`
                    : pendingActiveOrdersCount === 0
                    ? 'Ya completaste tus órdenes asignadas y quedan herramientas temporales en custodia sin retornar al taller.'
                    : 'Recuerda confirmar su retorno al taller cuando finalices la obra o al término de tu turno.'}
                </p>
              </div>
            </div>
          )}

        {fixedKitSummary.attentionCount > 0 && (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-3 text-xs text-red-950"
          >
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-bold">
                Kit fijo con alerta: {fixedKitSummary.attentionCount}{' '}
                {fixedKitSummary.attentionCount === 1
                  ? 'ítem en estado "Reposición Requerida"'
                  : 'ítems en estado "Reposición Requerida"'}
              </p>
              <p className="text-red-900">
                Coordina el recambio en bodega antes de iniciar trabajos críticos o reporta novedad directamente en tu listado inferior.
              </p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Panel 1: Temporary Workshop Tools in Custody */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Wrench className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 truncate">
                    Herramientas temporales en obra ({custodySummary.allPending.length})
                  </h4>
                  <p className="text-xs text-slate-500 truncate">
                    {crew ? `A cargo de ${crew.name}` : 'Asignadas por orden de trabajo'}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-semibold whitespace-nowrap ${
                  custodySummary.overdueCount > 0
                    ? 'text-red-700'
                    : custodySummary.allPending.length > 0
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                }`}
              >
                {custodySummary.overdueCount > 0
                  ? `${custodySummary.overdueCount} con alerta`
                  : custodySummary.allPending.length > 0
                  ? 'En custodia'
                  : 'Sin pendientes'}
              </span>
            </div>

            {custodySummary.allPending.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200/70 text-center text-xs text-slate-500">
                Tu cuadrilla no tiene herramientas temporales pendientes de devolución al taller.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {custodySummary.allPending.map((item) => (
                  <div key={item.tool.id} className="p-3.5 bg-white space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 font-mono">
                          <span className="font-semibold text-slate-800">{item.tool.qrCode}</span>
                          {item.linkedOrderCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-700">{item.linkedOrderCode}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">{item.tool.category}</span>
                        </div>
                        <p className="text-xs font-bold text-slate-900">{item.tool.name}</p>
                        {item.tool.assignedSiteName && (
                          <p className="text-xs text-slate-600">{item.tool.assignedSiteName}</p>
                        )}
                      </div>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                          item.linkedOrderCompleted
                            ? 'text-red-700'
                            : item.isOverdue
                            ? 'text-amber-700'
                            : 'text-blue-700'
                        }`}
                      >
                        {item.alertReason}
                      </span>
                    </div>

                    {onReturnToolToWorkshop && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <select
                          aria-label={`Condición de retorno para ${item.tool.name}`}
                          value={toolConditionById[item.tool.id] ?? 'Óptimo'}
                          onChange={(e) =>
                            setToolConditionById((prev) => ({
                              ...prev,
                              [item.tool.id]: e.target.value as WorkshopTool['lastCondition'],
                            }))
                          }
                          className="min-h-[36px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                        >
                          <option value="Óptimo">Estado: Óptimo</option>
                          <option value="Desgaste Normal">Desgaste Normal</option>
                          <option value="Requiere Revisión">Requiere Revisión</option>
                        </select>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setQrReturnError(null);
                              setQrReturnTargetTool(item.tool);
                            }}
                            className="min-h-[38px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                            Devolver por QR
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickReturnTool(item.tool)}
                            className="min-h-[38px] px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Devolver al taller
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Panel 2: Fixed Permanent Technician Inventory */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Briefcase className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 truncate">
                    Mi inventario fijo a cargo ({fixedKitSummary.distinctItems})
                  </h4>
                  <p className="text-xs text-slate-500 truncate">
                    Dotación permanente asignada por administración ({fixedKitSummary.totalUnits} und)
                  </p>
                </div>
              </div>
              {fixedKitSummary.attentionCount > 0 && (
                <span className="text-xs font-semibold text-red-700 whitespace-nowrap">
                  {fixedKitSummary.attentionCount} por reponer
                </span>
              )}
            </div>

            {fixedKitItems.length === 0 ? (
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200/70 text-center text-xs text-slate-500">
                Aún no tienes herramientas ni EPP asignados en tu inventario fijo personal.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {fixedKitItems.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        {item.code && (
                          <span className="font-mono font-semibold text-slate-800">
                            {item.code}
                          </span>
                        )}
                        <span>{item.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-700">
                          Cant: {item.quantity}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-slate-900">{item.name}</p>
                      {item.notes && <p className="text-xs text-slate-500">{item.notes}</p>}
                    </div>

                    <div className="flex items-center justify-between sm:flex-col sm:items-end gap-1.5 shrink-0">
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          item.condition === 'Reposición Requerida'
                            ? 'text-red-700'
                            : item.condition === 'Desgaste'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {item.condition}
                      </span>
                      {onReportFixedInventoryIssue && (
                        <button
                          type="button"
                          onClick={() => {
                            setIssueItem(item);
                            setIssueNote('');
                          }}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer whitespace-nowrap"
                        >
                          Reportar novedad
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Quick Photo Upload Modal */}
      {photoOrderId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Registrar foto de avance"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handlePhotoSubmit}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Subir evidencia fotográfica</h3>
              <button
                type="button"
                onClick={() => setPhotoOrderId(null)}
                aria-label="Cerrar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Etapa del trabajo</span>
              <select
                value={photoStage}
                onChange={(e) => setPhotoStage(e.target.value as PhotoEvidence['stage'])}
                className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
              >
                <option value="Antes">Antes de intervenir</option>
                <option value="Durante">Durante reparación</option>
                <option value="Después">Trabajo finalizado</option>
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Fotografía desde cámara o galería</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleQuickPhotoFileChange}
                className="w-full min-h-[44px] text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-800 border border-slate-200 rounded-xl p-1"
              />
            </label>

            {photoPreviewUrl && (
              <img
                src={photoPreviewUrl}
                alt="Vista previa de evidencia"
                className="w-full h-36 object-cover rounded-xl border border-slate-200"
              />
            )}

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Descripción técnica</span>
              <textarea
                required
                rows={3}
                value={photoCaption}
                onChange={(e) => setPhotoCaption(e.target.value)}
                placeholder="Ej. Cortina metálica lubricada y límites de carrera calibrados."
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
              />
            </label>

            <button
              type="submit"
              className="w-full min-h-[48px] bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl"
            >
              Guardar evidencia
            </button>
          </form>
        </div>
      )}

      {/* Field Expense Request Modal */}
      {showExpenseModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reportar gasto de campo"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleExpenseSubmit}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Reportar gasto de obra</h3>
              <button
                type="button"
                onClick={() => setShowExpenseModal(false)}
                aria-label="Cerrar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Categoría</span>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="Repuestos">Repuestos</option>
                  <option value="Combustible">Combustible</option>
                  <option value="Peajes y Estacionamiento">Peajes y Estacionamiento</option>
                  <option value="Viáticos">Viáticos</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Importe ({currency})</span>
                <input
                  type="number"
                  required
                  min="1"
                  step={currency === 'CLP' ? '1' : '0.01'}
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder={currency === 'CLP' ? '25000' : '45.00'}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Concepto / detalle</span>
              <input
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Ej. Tornillería inox y parking muelle sur"
                className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
              />
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Orden de trabajo asociada</span>
              <select
                aria-label="Orden de trabajo asociada"
                value={expWorkOrderId}
                onChange={(e) => setExpWorkOrderId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 bg-white"
              >
                <option value="">Gasto general de cuadrilla (sin OT específica)</option>
                {sortedOrders.map((wo) => (
                  <option key={wo.id} value={wo.id}>
                    {wo.code} — {siteMap.get(wo.siteId)?.name ?? wo.title}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>N.º de ticket / recibo</span>
              <input
                type="text"
                value={expRef}
                onChange={(e) => setExpRef(e.target.value)}
                placeholder="Ej. TKT-4410"
                className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
              />
            </label>

            <button
              type="submit"
              className="w-full min-h-[48px] bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl"
            >
              Enviar para aprobación
            </button>
          </form>
        </div>
      )}

      {showQrScanner && (
        <QrCameraScanner
          title="Escanear etiqueta QR de cortina"
          subtitle="Abre directamente la planilla de 22 puntos con las medidas y motor guardados."
          placeholder="Ej. QR-ACM-E643-01"
          errorMessage={qrScanError}
          onClearError={() => setQrScanError(null)}
          onDetected={(raw) => {
            const matched = matchAssetByQrCode(assets, raw);
            if (!matched) {
              setQrScanError(`No se encontró una cortina o equipo con código "${raw}".`);
              return;
            }
            setShowQrScanner(false);
            setQrScanError(null);
            const activeOrder =
              findActiveWorkOrderForAsset(workOrders, matched) ??
              workOrders.find((w) => w.siteId === matched.siteId) ??
              null;
            if (activeOrder) {
              onOpenFieldExecution(activeOrder, matched.id);
            } else {
              const site = siteMap.get(matched.siteId);
              const specs = matched.shutterSpecs
                ? ` · ${formatCurtainSpecsSummary(matched.shutterSpecs)}`
                : '';
              setFeedback(
                `QR ${matched.qrCode}: ${matched.name} (${site?.name ?? 'Sucursal'}${specs}). Sin OT asignada hoy en este local.`
              );
            }
          }}
          onClose={() => {
            setShowQrScanner(false);
            setQrScanError(null);
          }}
          quickOptions={assets.slice(0, 8).map((a) => ({
            code: a.qrCode,
            label: a.name,
            sublabel: siteMap.get(a.siteId)?.name,
          }))}
        />
      )}

      {/* Pending Tools Custody Warning Modal on Shift/Order Check-Out */}
      {pendingToolsAlert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="operario-pending-tools-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setPendingToolsAlert(null)}
        >
          <div
            className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 id="operario-pending-tools-title" className="text-base font-bold text-slate-900">
                    Herramientas pendientes de devolución
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Antes de cerrar salida en <span className="font-mono font-semibold">{pendingToolsAlert.order.code}</span>, tu cuadrilla aún registra herramientas temporales en obra.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingToolsAlert(null)}
                aria-label="Cerrar alerta de herramientas"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {custodySummary.allPending.length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>Todas las herramientas han sido devueltas al taller. Ya puedes confirmar tu salida.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {custodySummary.allPending.map((item) => (
                  <div key={item.tool.id} className="p-3.5 bg-white space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-mono text-slate-500">
                          {item.tool.qrCode}
                          {item.isForTargetOrder ? ' · Asignada a esta obra' : ' · Custodia de cuadrilla'}
                        </p>
                        <p className="text-xs font-bold text-slate-900">{item.tool.name}</p>
                      </div>
                      <span className="text-xs font-semibold text-amber-700 whitespace-nowrap">
                        {item.alertReason}
                      </span>
                    </div>

                    {onReturnToolToWorkshop && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <select
                          aria-label={`Estado retorno ${item.tool.name}`}
                          value={toolConditionById[item.tool.id] ?? 'Óptimo'}
                          onChange={(e) =>
                            setToolConditionById((prev) => ({
                              ...prev,
                              [item.tool.id]: e.target.value as WorkshopTool['lastCondition'],
                            }))
                          }
                          className="min-h-[36px] px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                        >
                          <option value="Óptimo">Óptimo</option>
                          <option value="Desgaste Normal">Desgaste Normal</option>
                          <option value="Requiere Revisión">Requiere Revisión</option>
                        </select>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setQrReturnError(null);
                              setQrReturnTargetTool(item.tool);
                            }}
                            className="min-h-[38px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                            Devolver por QR
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickReturnTool(item.tool)}
                            className="min-h-[38px] px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Confirmar retorno
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingToolsAlert(null)}
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmPendingDeparture}
                className={`min-h-[44px] px-4 py-2 text-white text-xs font-semibold rounded-xl cursor-pointer ${
                  custodySummary.allPending.length === 0
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {custodySummary.allPending.length === 0
                  ? 'Confirmar salida'
                  : 'Confirmar salida dejando constancia'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Fixed Inventory Issue Modal */}
      {issueItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reportar novedad de inventario fijo"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIssueItem(null)}
        >
          <form
            onSubmit={handleSubmitFixedIssue}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900">Reportar novedad en kit fijo</h3>
                <p className="text-xs text-slate-500 mt-0.5">{issueItem.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setIssueItem(null)}
                aria-label="Cerrar"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Describe el desgaste, extravío o reposición requerida *</span>
              <textarea
                required
                rows={3}
                value={issueNote}
                onChange={(e) => setIssueNote(e.target.value)}
                placeholder="Ej. Puntas de multímetro dañadas o guantes con rotura, requiere recambio."
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
              />
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIssueItem(null)}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                Enviar aviso a administración
              </button>
            </div>
          </form>
        </div>
      )}

      {qrReturnTargetTool && (
        <QrCameraScanner
          title={`Confirmar retorno QR — ${qrReturnTargetTool.qrCode}`}
          subtitle={`Escanea la etiqueta física de "${qrReturnTargetTool.name}" para validar su devolución en taller.`}
          placeholder={`Ej. ${qrReturnTargetTool.qrCode}`}
          errorMessage={qrReturnError}
          onClearError={() => setQrReturnError(null)}
          onDetected={handleQrToolReturnDetected}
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
    </div>
  );
};
