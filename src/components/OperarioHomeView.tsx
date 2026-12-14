import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CloudOff,
  FileText,
  MapPin,
  Navigation,
  Receipt,
  ScanLine,
  X,
} from 'lucide-react';
import type {
  AttendanceLog,
  CompanyTemplateConfig,
  CrewTeam,
  ExpenseCategory,
  FieldExecutionRecord,
  LatLngPoint,
  PhotoEvidence,
  SiteAsset,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import { PHOTO_ASSETS, REFERENCE_DATE_ISO } from '../data/seedData';
import { compressFieldPhotoFile } from '../utils/fieldExecutionEngine';
import {
  computeDelayMinutes,
  evaluateGpsCheckIn,
  getOrderTimeWindow,
  parseTimeToMinutes,
} from '../utils/governanceEngine';
import {
  computeFieldReportProgress,
  getWorkOrderOfflineState,
  type OfflineSyncTask,
} from '../utils/offlineSyncEngine';
import { formatCurtainSpecsSummary } from '../utils/montelecConfigEngine';
import {
  findActiveWorkOrderForAsset,
  matchAssetByQrCode,
} from '../utils/qrAssetEngine';
import { PWAInstallButton } from './PWAInstallButton';
import { QrCameraScanner } from './QrCameraScanner';

interface OperarioHomeViewProps {
  companyId: string;
  templateConfig: CompanyTemplateConfig;
  isOnline: boolean;
  offlineQueue: OfflineSyncTask[];
  localDraftKeys: Set<string>;
  operario: UserProfile;
  crew: CrewTeam | null;
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  assets?: SiteAsset[];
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
  onCheckOutWorkOrder: (logId: string, workOrderId: string, checkOutTime: string) => void;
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
}

export const OperarioHomeView: React.FC<OperarioHomeViewProps> = ({
  companyId,
  templateConfig,
  isOnline,
  offlineQueue,
  localDraftKeys,
  operario,
  crew,
  workOrders,
  sites,
  assets = [],
  attendanceLogs,
  fieldReports,
  onCheckInWorkOrder,
  onCheckOutWorkOrder,
  onOpenRouteOnMap,
  onOpenFieldExecution,
  onOpenFieldReportPrint,
  onAddPhoto,
  onTogglePermitCheck,
  onSubmitFieldExpense,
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
    const nowHHMM = getCurrentHHMM();
    onCheckOutWorkOrder(log.id, order.id, nowHHMM);
    setFeedback(`Obra ${order.code} finalizada y fichaje de salida cerrado (${nowHHMM}).`);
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
    setFeedback('Gasto enviado a la bandeja de aprobación de tu supervisor.');
  };

  return (
    <div className="space-y-5">
      {/* Operative Shift Header Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-slate-500">
            Mi jornada · {crew ? `${crew.name} (${crew.vehiclePlate})` : 'Operario en campo'}
          </p>
          <h2 className="text-lg font-bold text-slate-900">{operario.displayName}</h2>
          <p className="text-xs text-slate-600 font-mono tabular-nums">
            Turno {operario.shiftStart} – {operario.shiftEnd} · {sortedOrders.filter((o) => o.status !== 'Completada').length} obras activas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <PWAInstallButton variant="compact" />
          {assets.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setQrScanError(null);
                setShowQrScanner(true);
              }}
              className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScanLine className="w-4 h-4" aria-hidden="true" />
              Escanear QR cortina
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setExpWorkOrderId(nextActiveOrder?.id ?? sortedOrders[0]?.id ?? '');
              setShowExpenseModal(true);
            }}
            className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Receipt className="w-4 h-4" aria-hidden="true" />
            Reportar gasto de obra
          </button>
        </div>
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
        <section className="bg-slate-900 text-white rounded-2xl p-5 space-y-4">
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

            return (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-300 font-mono tabular-nums">
                      <span className="font-sans text-slate-300">Siguiente intervención</span>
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
                    <h3 className="text-base font-bold leading-snug">{nextActiveOrder.title}</h3>
                    <p className="text-xs text-slate-300">
                      {site?.name ?? 'Sede cliente'} · {site?.address ?? ''}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">
                    {nextActiveOrder.status}
                  </span>
                </div>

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
                            ? 'Borrador en teléfono'
                            : nextOfflineState === 'sync_error'
                            ? 'Error sync'
                            : 'Pendiente sync'}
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
                      <MapPin className="w-4 h-4" aria-hidden="true" />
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
        <h3 className="text-sm font-bold text-slate-900">
          Mis trabajos asignados ({sortedOrders.length})
        </h3>

        {sortedOrders.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
            No tienes órdenes de trabajo asignadas para hoy. Tu supervisor te notificará cuando se programe una obra.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {sortedOrders.map((order) => {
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
                              progress.findingsCount === 1 ? 'hallazgo R/X' : 'hallazgos R/X'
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
                            ? 'Borrador local'
                            : offlineState === 'sync_error'
                            ? 'Reintentar sync'
                            : 'Pendiente sync'}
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
                    {order.permit.checklist.slice(0, 2).map((item) => (
                      <label
                        key={item.id}
                        className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={item.checked}
                          disabled={order.status === 'Completada'}
                          onChange={() => onTogglePermitCheck(order.id, item.id)}
                        />
                        <span className={item.checked ? 'line-through text-slate-400' : ''}>
                          {item.label}
                        </span>
                      </label>
                    ))}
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
                          className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
                        >
                          Fichar llegada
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
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Photo Upload Modal */}
      {photoOrderId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Registrar foto de avance"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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
                <span>Importe ($)</span>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="45.00"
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
    </div>
  );
};
