import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  Navigation,
  Receipt,
  X,
} from 'lucide-react';
import type {
  AttendanceLog,
  CrewTeam,
  ExpenseCategory,
  LatLngPoint,
  PhotoEvidence,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import { PHOTO_ASSETS, REFERENCE_DATE_ISO } from '../data/seedData';
import {
  computeDelayMinutes,
  evaluateGpsCheckIn,
  getOrderTimeWindow,
  parseTimeToMinutes,
} from '../utils/governanceEngine';

interface OperarioHomeViewProps {
  operario: UserProfile;
  crew: CrewTeam | null;
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  attendanceLogs: AttendanceLog[];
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
  onAddPhoto: (workOrderId: string, photo: PhotoEvidence) => void;
  onTogglePermitCheck: (workOrderId: string, checkId: string) => void;
  onSubmitFieldExpense: (params: {
    description: string;
    category: ExpenseCategory;
    amount: number;
    receiptRef: string;
    siteId?: string;
  }) => void;
}

export const OperarioHomeView: React.FC<OperarioHomeViewProps> = ({
  operario,
  crew,
  workOrders,
  sites,
  attendanceLogs,
  onCheckInWorkOrder,
  onCheckOutWorkOrder,
  onOpenRouteOnMap,
  onAddPhoto,
  onTogglePermitCheck,
  onSubmitFieldExpense,
}) => {
  const [locatingOrderId, setLocatingOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [photoOrderId, setPhotoOrderId] = useState<string | null>(null);
  const [photoStage, setPhotoStage] = useState<PhotoEvidence['stage']>('Durante');
  const [photoCaption, setPhotoCaption] = useState('');
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Repuestos');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expRef, setExpRef] = useState('');

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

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

  const handlePhotoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoOrderId || !photoCaption.trim()) return;
    onAddPhoto(photoOrderId, {
      id: `ph-${Date.now()}`,
      stage: photoStage,
      caption: photoCaption.trim(),
      timestamp: `${REFERENCE_DATE_ISO} ${getCurrentHHMM()}`,
      author: operario.displayName,
      imageUrl: PHOTO_ASSETS.emergencyDoor,
    });
    setPhotoCaption('');
    setPhotoOrderId(null);
    setFeedback('Reporte fotográfico cargado en la orden de trabajo.');
  };

  const handleExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(expAmount);
    if (!expDesc.trim() || !Number.isFinite(numeric) || numeric <= 0) return;
    onSubmitFieldExpense({
      description: expDesc.trim(),
      category: expCategory,
      amount: numeric,
      receiptRef: expRef.trim() || `REC-${Date.now().toString().slice(-4)}`,
      siteId: nextActiveOrder?.siteId,
    });
    setExpDesc('');
    setExpAmount('');
    setExpRef('');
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

        <button
          type="button"
          onClick={() => setShowExpenseModal(true)}
          className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
        >
          <Receipt className="w-4 h-4" aria-hidden="true" />
          Reportar gasto de obra
        </button>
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {openLog ? (
                    <button
                      type="button"
                      onClick={() => handleTriggerCheckOut(openLog, nextActiveOrder)}
                      className="min-h-[48px] px-4 py-3 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Finalizar obra y fichar salida
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={locatingOrderId === nextActiveOrder.id}
                      onClick={() => handleTriggerCheckIn(nextActiveOrder)}
                      className="min-h-[48px] px-4 py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                    >
                      <MapPin className="w-4 h-4" aria-hidden="true" />
                      {locatingOrderId === nextActiveOrder.id
                        ? 'Validando GPS...'
                        : 'Fichar llegada en obra (GPS)'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenRouteOnMap(crew?.id ?? null, nextActiveOrder.siteId)}
                    className="min-h-[48px] px-4 py-3 bg-white/10 hover:bg-white/20 text-white text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2"
                  >
                    <Navigation className="w-4 h-4" aria-hidden="true" />
                    Abrir ruta en Google Maps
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

              return (
                <div
                  key={order.id}
                  className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                        <span className="font-semibold text-slate-900">
                          {win.startLabel}–{win.endLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{order.code}</span>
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
                      onClick={() => setPhotoOrderId(order.id)}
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
              <span>Descripción técnica</span>
              <textarea
                required
                rows={3}
                value={photoCaption}
                onChange={(e) => setPhotoCaption(e.target.value)}
                placeholder="Ej. Barra antipánico recalibrada y probada a 40N."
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
    </div>
  );
};
