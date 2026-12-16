import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  MapPin,
  Plus,
  RefreshCw,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AssetCategory,
  AttendanceLog,
  ClientAccount,
  CompanyCurrency,
  CrewTeam,
  FieldExecutionRecord,
  ServiceType,
  SiteAsset,
  SiteLocation,
  UserProfile,
  WorkOrder,
  WorkOrderPriority,
} from '../types/logistics';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import {
  assignAvailableCrewsForDate,
  buildWeeklyScheduleOverview,
  detectScheduleConflicts,
  findAvailableCrewsForSlot,
  findNextAvailableSlot,
  getOrderTimeWindow,
  parseTimeToMinutes,
  shiftIsoDateDays,
} from '../utils/governanceEngine';
import { allocateNextOtFolio } from '../utils/fieldExecutionEngine';
import { SERVICE_TYPE_LABELS } from '../utils/montelecConfigEngine';
import { suggestPrimaryCategoryForSite } from '../utils/siteSearchEngine';
import { AccessRosterModal } from './AccessRosterModal';
import { SmartSiteSelector } from './SmartSiteSelector';

interface ScheduleViewProps {
  companyName: string;
  codePrefix?: string;
  currency?: CompanyCurrency;
  nextOtFolio?: number;
  clients: ClientAccount[];
  users: UserProfile[];
  workOrders: WorkOrder[];
  fieldReports?: FieldExecutionRecord[];
  crews: CrewTeam[];
  sites: SiteLocation[];
  assets?: SiteAsset[];
  attendanceLogs: AttendanceLog[];
  canManageSchedule: boolean;
  onRescheduleOrder: (
    orderId: string,
    updates: {
      scheduledDate: string;
      scheduledTime: string;
      estimatedDurationMin: number;
      assignedCrewId: string | null;
    }
  ) => void;
  onBatchAssignDayCrews?: (
    assignments: Array<{ orderId: string; crewId: string }>
  ) => void;
  onCreateScheduledOrder: (order: WorkOrder) => void;
  onMarkAccessRosterSent: (orderId: string) => void;
  onOpenRouteOnMap: (crewId: string | null, siteId: string) => void;
}

const CATEGORIES: AssetCategory[] = [
  'Puerta de Emergencia',
  'Cortina Metálica',
  'Aire Acondicionado',
  'Sistema Eléctrico',
  'Puerta de Seguridad',
  'Iluminación',
];

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  companyName,
  codePrefix = 'OT',
  currency = 'CLP',
  nextOtFolio = 9425,
  clients,
  users,
  workOrders,
  fieldReports = [],
  crews,
  sites,
  assets = [],
  attendanceLogs,
  canManageSchedule,
  onRescheduleOrder,
  onBatchAssignDayCrews,
  onCreateScheduledOrder,
  onMarkAccessRosterSent,
  onOpenRouteOnMap,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>(REFERENCE_DATE_ISO);
  const [viewMode, setViewMode] = useState<'dia' | 'semana'>('dia');
  const [selectedCrewFilter, setSelectedCrewFilter] = useState<string>('all');
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [rosterOrderId, setRosterOrderId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState<string>(REFERENCE_DATE_ISO);
  const [editTime, setEditTime] = useState<string>('09:00');
  const [editDuration, setEditDuration] = useState<number>(90);
  const [editCrewId, setEditCrewId] = useState<string>('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // New scheduled job form state
  const [newTitle, setNewTitle] = useState('');
  const [newSiteId, setNewSiteId] = useState(sites[0]?.id ?? '');
  const [newCategory, setNewCategory] = useState<AssetCategory>('Cortina Metálica');
  const [newServiceType, setNewServiceType] = useState<ServiceType>('preventiva_cortinas');
  const [newPurchaseOrder, setNewPurchaseOrder] = useState('');
  const [newPriority, setNewPriority] = useState<WorkOrderPriority>('Normal');
  const [newCrewId, setNewCrewId] = useState<string>(crews[0]?.id ?? '');
  const [newTime, setNewTime] = useState('10:00');
  const [newDuration, setNewDuration] = useState(90);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const crewMap = useMemo(() => new Map(crews.map((c) => [c.id, c])), [crews]);

  const dayOrders = useMemo(
    () =>
      workOrders
        .filter((o) => o.scheduledDate === selectedDate)
        .sort((a, b) => parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime)),
    [workOrders, selectedDate]
  );

  const unassignedOrders = useMemo(
    () => dayOrders.filter((o) => !o.assignedCrewId && o.status !== 'Completada'),
    [dayOrders]
  );

  const conflicts = useMemo(
    () => detectScheduleConflicts(workOrders, crews, sites, selectedDate),
    [workOrders, crews, sites, selectedDate]
  );

  const conflictsByOrder = useMemo(() => {
    const map = new Map<string, typeof conflicts>();
    for (const c of conflicts) {
      const list = map.get(c.orderId) ?? [];
      list.push(c);
      map.set(c.orderId, list);
    }
    return map;
  }, [conflicts]);

  const activeCheckInByOrder = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    for (const log of attendanceLogs) {
      if (log.workOrderId && log.date === selectedDate) {
        map.set(log.workOrderId, log);
      }
    }
    return map;
  }, [attendanceLogs, selectedDate]);

  const visibleCrews = useMemo(
    () => (selectedCrewFilter === 'all' ? crews : crews.filter((c) => c.id === selectedCrewFilter)),
    [crews, selectedCrewFilter]
  );

  const weeklyOverview = useMemo(
    () => buildWeeklyScheduleOverview(workOrders, crews, sites, selectedDate),
    [workOrders, crews, sites, selectedDate]
  );

  const weeklyTotals = useMemo(() => {
    let totalOrders = 0;
    let totalConflicts = 0;
    let totalUnassigned = 0;
    for (const d of weeklyOverview) {
      totalOrders += d.totalOrders;
      totalConflicts += d.conflictCount;
      totalUnassigned += d.unassignedOrders;
    }
    return { totalOrders, totalConflicts, totalUnassigned };
  }, [weeklyOverview]);

  // Live preview of conflicts while editing an order
  const editPreviewConflicts = useMemo(() => {
    if (!editingOrderId) return [];
    const simulated = workOrders.map((o) =>
      o.id === editingOrderId
        ? {
            ...o,
            scheduledDate: editDate,
            scheduledTime: editTime,
            estimatedDurationMin: editDuration,
            assignedCrewId: editCrewId || null,
          }
        : o
    );
    return detectScheduleConflicts(simulated, crews, sites, editDate).filter(
      (c) => c.orderId === editingOrderId || c.relatedOrderId === editingOrderId
    );
  }, [editingOrderId, editDate, editTime, editDuration, editCrewId, workOrders, crews, sites]);

  const openEditor = (order: WorkOrder) => {
    setEditingOrderId(order.id);
    setEditDate(order.scheduledDate);
    setEditTime(order.scheduledTime);
    setEditDuration(order.estimatedDurationMin);
    setEditCrewId(order.assignedCrewId ?? '');
  };

  const handleSaveEdit = () => {
    if (!editingOrderId) return;
    onRescheduleOrder(editingOrderId, {
      scheduledDate: editDate,
      scheduledTime: editTime,
      estimatedDurationMin: editDuration,
      assignedCrewId: editCrewId || null,
    });
    setFeedback('Horario actualizado en la agenda multi-obra.');
    setEditingOrderId(null);
  };

  const handleQuickResolveSlot = (orderId: string, crewId: string) => {
    const order = workOrders.find((o) => o.id === orderId);
    const crew = crewMap.get(crewId);
    if (!order || !crew) return;
    const nextSlot = findNextAvailableSlot(order, workOrders, crew, sites);
    if (!nextSlot) {
      setFeedback(`No hay hueco libre en el turno de ${crew.name} (${crew.shiftStart}–${crew.shiftEnd}). Prueba reasignar cuadrilla.`);
      return;
    }
    onRescheduleOrder(order.id, {
      scheduledDate: order.scheduledDate,
      scheduledTime: nextSlot,
      estimatedDurationMin: order.estimatedDurationMin,
      assignedCrewId: crew.id,
    });
    setFeedback(`${order.code} reprogramada al siguiente hueco libre (${nextSlot}) con ${crew.name}.`);
  };

  const handleQuickReassignCrew = (orderId: string) => {
    const order = workOrders.find((o) => o.id === orderId);
    if (!order) return;
    const candidates = findAvailableCrewsForSlot(order, workOrders, crews, sites);
    if (candidates.length === 0) {
      setFeedback(`Ninguna cuadrilla tiene libre la franja ${order.scheduledTime}. Usa "Siguiente hueco libre".`);
      return;
    }
    const chosen =
      candidates.find((c) => c.specialties.includes(order.category)) ?? candidates[0];
    onRescheduleOrder(order.id, {
      scheduledDate: order.scheduledDate,
      scheduledTime: order.scheduledTime,
      estimatedDurationMin: order.estimatedDurationMin,
      assignedCrewId: chosen.id,
    });
    setFeedback(`${order.code} reasignada sin conflictos a ${chosen.name}.`);
  };

  const handleBatchAssignDay = () => {
    const plan = assignAvailableCrewsForDate(workOrders, crews, sites, selectedDate);
    if (plan.assignments.length === 0) {
      setFeedback(
        'No hay franjas libres compatibles para las órdenes pendientes de este día. Ajusta hora manualmente.'
      );
      return;
    }
    if (onBatchAssignDayCrews) {
      onBatchAssignDayCrews(
        plan.assignments.map((a) => ({ orderId: a.order.id, crewId: a.crew.id }))
      );
    } else {
      for (const item of plan.assignments) {
        onRescheduleOrder(item.order.id, {
          scheduledDate: item.order.scheduledDate,
          scheduledTime: item.order.scheduledTime,
          estimatedDurationMin: item.order.estimatedDurationMin,
          assignedCrewId: item.crew.id,
        });
      }
    }
    setFeedback(
      plan.unresolvedOrderIds.length > 0
        ? `${plan.assignments.length} orden(es) asignadas sin solapamiento; ${plan.unresolvedOrderIds.length} requiere(n) ajuste manual de hora.`
        : `${plan.assignments.length} orden(es) del ${selectedDate} asignadas automáticamente a cuadrillas libres.`
    );
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newSiteId) return;
    const site = siteMap.get(newSiteId);
    const crew = newCrewId ? crewMap.get(newCrewId) : undefined;
    const existingFolios = [
      ...workOrders.map((w) => w.otFolio ?? ''),
      ...fieldReports.map((r) => r.otFolio),
    ].filter(Boolean);
    const { folio } = allocateNextOtFolio(nextOtFolio, existingFolios);
    const prefix = (codePrefix || 'OT').trim().toUpperCase();
    const year = selectedDate.slice(0, 4) || '2026';
    const endTime = getOrderTimeWindow({
      scheduledTime: newTime,
      estimatedDurationMin: newDuration,
    }).endLabel;

    const newOrder: WorkOrder = {
      id: `wo-${Date.now()}`,
      code: `${prefix}-${year}-${folio}`,
      otFolio: folio,
      serviceType: newServiceType,
      purchaseOrderNumber: newPurchaseOrder.trim() || undefined,
      title: newTitle.trim(),
      description: `Trabajo programado desde Agenda Multi-Obra para ${site?.name ?? 'sede cliente'}.`,
      siteId: newSiteId,
      category: newCategory,
      priority: newPriority,
      status: 'Pendiente',
      assignedCrewId: crew ? crew.id : null,
      assignedMemberUids: crew?.memberUids ?? [],
      assignmentMode: crew ? 'Manual' : 'Sin asignar',
      scheduledDate: selectedDate,
      scheduledTime: newTime,
      estimatedDurationMin: newDuration,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-${year}-${895 + workOrders.length}`,
        status: 'Pendiente Firma',
        siteSupervisor: site?.contactName ?? 'Responsable de sede',
        scheduledWindow: `${newTime} – ${endTime}`,
        workTypeTags: [newCategory, SERVICE_TYPE_LABELS[newServiceType]],
        notes: site?.accessNotes ?? '',
        checklist: [
          { id: 'c1', label: 'Nómina de técnicos y seguros vigentes', checked: true },
          { id: 'c2', label: 'Aprobación de acceso en ventana programada', checked: false },
        ],
      },
      laborCost:
        currency === 'CLP'
          ? newPriority === 'Urgente'
            ? 280000
            : 185000
          : newPriority === 'Urgente'
          ? 320
          : 210,
      partsCost: 0,
    };
    onCreateScheduledOrder(newOrder);
    setNewTitle('');
    setNewPurchaseOrder('');
    setShowNewModal(false);
    setFeedback(
      `Trabajo ${newOrder.code} (Folio OT N° ${folio}) programado para las ${newTime} (${selectedDate}).`
    );
  };

  const editingOrder = editingOrderId ? workOrders.find((o) => o.id === editingOrderId) : null;
  const rosterOrder = rosterOrderId ? workOrders.find((o) => o.id === rosterOrderId) : null;

  return (
    <div className="space-y-6">
      {/* Top KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Trabajos del día</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {dayOrders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">{selectedDate}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Conflictos horarios</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              conflicts.length > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {conflicts.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {conflicts.length === 0 ? 'Sin solapamientos' : 'Requieren ajuste'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Pendientes de cuadrilla</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              unassignedOrders.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {unassignedOrders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Listas para asignar</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Cuadrillas con turno</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {crews.filter((c) => c.status !== 'Descanso').length}
          </p>
          <p className="mt-1 text-xs text-slate-500">de {crews.length} totales</p>
        </div>
      </section>

      {/* Toolbar: Date picker, Crew filter, View mode, Schedule New */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
              <Calendar className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Fecha</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-900"
              />
            </label>

            <label className="flex sm:inline-flex w-full sm:w-auto max-w-full min-w-0 items-center gap-2 text-xs font-medium text-slate-600">
              <span className="shrink-0">Cuadrilla</span>
              <select
                value={selectedCrewFilter}
                onChange={(e) => setSelectedCrewFilter(e.target.value)}
                className="flex-1 min-w-0 max-w-full sm:flex-initial min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900"
              >
                <option value="all">Todas las cuadrillas</option>
                {crews.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.shiftStart}–{c.shiftEnd})
                  </option>
                ))}
              </select>
            </label>

            <div
              role="group"
              aria-label="Modo de visualización de agenda"
              className="inline-flex items-center p-1 bg-slate-100 rounded-xl"
            >
              <button
                type="button"
                onClick={() => setViewMode('dia')}
                className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'dia'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Día seleccionado
              </button>
              <button
                type="button"
                onClick={() => setViewMode('semana')}
                className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'semana'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semana ({weeklyTotals.totalOrders})
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center border border-slate-200 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftIsoDateDays(selectedDate, -7))}
                aria-label="Semana anterior"
                className="min-h-[40px] px-2.5 bg-white hover:bg-slate-50 text-slate-700 border-r border-slate-200 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="px-3 text-xs font-mono tabular-nums text-slate-700 bg-slate-50/70">
                {weeklyOverview[0]?.dateIso.slice(5)} · {weeklyOverview[6]?.dateIso.slice(5)}
              </span>
              <button
                type="button"
                onClick={() => setSelectedDate(shiftIsoDateDays(selectedDate, 7))}
                aria-label="Semana siguiente"
                className="min-h-[40px] px-2.5 bg-white hover:bg-slate-50 text-slate-700 border-l border-slate-200 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {canManageSchedule && (
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Programar trabajo
              </button>
            )}
          </div>
        </div>

        {/* 7-Day Week Navigator Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-3 border-t border-slate-100">
          {weeklyOverview.map((day) => {
            const active = day.dateIso === selectedDate;
            return (
              <button
                key={day.dateIso}
                type="button"
                onClick={() => setSelectedDate(day.dateIso)}
                className={`text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50/70 text-slate-800 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-semibold">
                    {day.shortDayLabel} {day.dayNumber}
                  </span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      active ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {day.totalOrders} OT{day.totalOrders === 1 ? '' : 's'}
                  </span>
                </div>
                <p
                  className={`text-[11px] mt-1 font-mono tabular-nums truncate ${
                    active
                      ? 'text-slate-300'
                      : day.conflictCount > 0
                      ? 'text-red-700 font-semibold'
                      : day.unassignedOrders > 0
                      ? 'text-amber-700 font-medium'
                      : 'text-slate-500'
                  }`}
                >
                  {day.conflictCount > 0
                    ? `${day.conflictCount} conflicto${day.conflictCount > 1 ? 's' : ''}`
                    : day.unassignedOrders > 0
                    ? `${day.unassignedOrders} sin cuadrilla`
                    : day.totalOrders > 0
                    ? `${Math.round((day.totalMinutesBooked / 60) * 10) / 10} h prog.`
                    : 'Disponible'}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {feedback && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-blue-900">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar aviso"
            className="p-1 text-blue-700 hover:text-blue-900"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {viewMode === 'semana' ? (
        <section
          aria-label="Resumen semanal de agenda multi-obra"
          className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Carga semanal multi-obra ({weeklyOverview[0]?.dateIso} al{' '}
                {weeklyOverview[6]?.dateIso})
              </h2>
              <p className="text-xs text-slate-500">
                {weeklyTotals.totalOrders} órdenes programadas · {weeklyTotals.totalUnassigned} sin
                cuadrilla · {weeklyTotals.totalConflicts} conflictos horarios en la semana
              </p>
            </div>
            <button
              type="button"
              onClick={() => setViewMode('dia')}
              className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer self-start sm:self-auto"
            >
              Ver línea horaria del día
            </button>
          </div>

          <div className="divide-y divide-slate-200">
            {weeklyOverview.map((day) => {
              const dayOrdersFiltered =
                selectedCrewFilter === 'all'
                  ? day.orders
                  : day.orders.filter((o) => o.assignedCrewId === selectedCrewFilter);

              return (
                <div key={day.dateIso} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs">
                      <span className="text-sm font-bold text-slate-900">
                        {day.shortDayLabel} {day.dateIso}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {dayOrdersFiltered.length}{' '}
                        {dayOrdersFiltered.length === 1 ? 'obra' : 'obras'}
                      </span>
                      {day.conflictCount > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="font-semibold text-red-700">
                            {day.conflictCount} conflicto(s)
                          </span>
                        </>
                      )}
                      {day.pendingRosterOrders > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="font-medium text-amber-700">
                            {day.pendingRosterOrders} nómina(s) pendiente(s)
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(day.dateIso);
                        setViewMode('dia');
                      }}
                      className="min-h-[36px] px-3 py-1 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      Abrir día
                    </button>
                  </div>

                  {dayOrdersFiltered.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Sin obras programadas para este día.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 border-t border-slate-100">
                      {dayOrdersFiltered.map((order) => {
                        const win = getOrderTimeWindow(order);
                        const site = siteMap.get(order.siteId);
                        const crew = order.assignedCrewId ? crewMap.get(order.assignedCrewId) : null;
                        return (
                          <div
                            key={order.id}
                            className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                                <span className="font-mono font-bold text-slate-900 tabular-nums">
                                  {win.startLabel}–{win.endLabel}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-slate-700">{order.code}</span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    crew
                                      ? 'font-medium text-slate-800'
                                      : 'font-semibold text-amber-700'
                                  }
                                >
                                  {crew ? crew.name : 'Sin cuadrilla asignada'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    order.accessRosterSentAt
                                      ? 'text-emerald-700 font-medium'
                                      : 'text-amber-700'
                                  }
                                >
                                  {order.accessRosterSentAt ? 'Nómina enviada' : 'Pendiente nómina'}
                                </span>
                              </div>
                              <p className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                                {order.title}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {site?.name ?? 'Sucursal'} · {order.category} · {order.status}
                              </p>
                            </div>

                            {canManageSchedule && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setRosterOrderId(order.id)}
                                  className="min-h-[36px] px-2.5 py-1 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                                >
                                  Nómina
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditor(order)}
                                  className="min-h-[36px] px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                                >
                                  Reprogramar
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <>
          {/* Conflict Alert Panel */}
          {conflicts.length > 0 && (
            <section
              aria-label="Conflictos horarios detectados"
              className="bg-red-50 border border-red-200 rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-red-800">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-bold">
                  {conflicts.length}{' '}
                  {conflicts.length === 1
                    ? 'conflicto horario detectado'
                    : 'conflictos horarios detectados'}
                </h2>
              </div>

              <div className="divide-y divide-red-200/70">
                {conflicts.map((conflict) => (
                  <div
                    key={conflict.id}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-red-900">
                        {conflict.type === 'solapamiento_cuadrilla'
                          ? 'Solapamiento de cuadrilla'
                          : conflict.type === 'solapamiento_operario'
                          ? 'Operario en dos cuadrillas simultáneas'
                          : conflict.type === 'traslado_insuficiente'
                          ? 'Tiempo de traslado insuficiente'
                          : 'Fuera de horario de turno'}
                      </p>
                      <p className="text-xs text-red-800">{conflict.message}</p>
                    </div>

                    {canManageSchedule && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleQuickResolveSlot(conflict.orderId, conflict.crewId)}
                          className="min-h-[38px] px-3 py-1.5 bg-white border border-red-300 hover:bg-red-100 text-red-900 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Siguiente hueco libre
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickReassignCrew(conflict.orderId)}
                          className="min-h-[38px] px-3 py-1.5 bg-red-700 hover:bg-red-800 text-white text-xs font-medium rounded-lg whitespace-nowrap"
                        >
                          Reasignar cuadrilla libre
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Unassigned Jobs Queue */}
          {unassignedOrders.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Trabajos sin cuadrilla asignada ({unassignedOrders.length})
                  </h2>
                  <span className="text-xs text-slate-500">
                    Asigna horario y equipo para integrar al cronograma
                  </span>
                </div>
                {canManageSchedule && (
                  <button
                    type="button"
                    onClick={handleBatchAssignDay}
                    className="min-h-[40px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
                  >
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    Asignar disponibles ({unassignedOrders.length})
                  </button>
                )}
              </div>

              <div className="divide-y divide-slate-100">
            {unassignedOrders.map((order) => {
              const site = siteMap.get(order.siteId);
              const win = getOrderTimeWindow(order);
              const availableCrews = findAvailableCrewsForSlot(order, workOrders, crews, sites);

              return (
                <div
                  key={order.id}
                  className="py-3 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {win.startLabel}–{win.endLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-700">{order.code}</span>
                      <span aria-hidden="true">·</span>
                      <span className={order.priority === 'Urgente' ? 'text-red-700 font-semibold' : ''}>
                        {order.priority}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 truncate">{order.title}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {site?.name ?? 'Sede'} · {order.category} · {availableCrews.length}{' '}
                      {availableCrews.length === 1 ? 'cuadrilla libre' : 'cuadrillas libres'} en esta hora
                    </p>
                  </div>

                  {canManageSchedule && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setRosterOrderId(order.id)}
                        className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                        Nómina de acceso
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickReassignCrew(order.id)}
                        className="min-h-[40px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-xl whitespace-nowrap"
                      >
                        Asignar disponible
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditor(order)}
                        className="min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl whitespace-nowrap"
                      >
                        Ajustar hora
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Multi-Crew Daily Timeline */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Cronograma por cuadrilla y franja horaria
          </h2>
          <span className="text-xs text-slate-500">Validación continua de solapamientos y traslados</span>
        </div>

        <div className="space-y-4">
          {visibleCrews.map((crew) => {
            const crewOrders = dayOrders.filter((o) => o.assignedCrewId === crew.id);

            return (
              <div
                key={crew.id}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
              >
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">{crew.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Líder: {crew.leadName} · Equipo: {crew.members.join(', ')} · Patente{' '}
                      <span className="font-mono text-slate-700">{crew.vehiclePlate}</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
                    <span className="font-mono tabular-nums font-medium text-slate-800">
                      Turno {crew.shiftStart}–{crew.shiftEnd}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {crewOrders.length} {crewOrders.length === 1 ? 'obra' : 'obras'}
                    </span>
                  </div>
                </div>

                {crewOrders.length === 0 ? (
                  <div className="px-5 py-6 text-xs text-slate-500 flex items-center justify-between">
                    <span>Sin trabajos programados en esta fecha. Cuadrilla disponible en todo su turno.</span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {crewOrders.map((order) => {
                      const win = getOrderTimeWindow(order);
                      const site = siteMap.get(order.siteId);
                      const orderConflicts = conflictsByOrder.get(order.id) ?? [];
                      const checkIn = activeCheckInByOrder.get(order.id);

                      return (
                        <div
                          key={order.id}
                          className={`px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                            orderConflicts.length > 0 ? 'bg-red-50/40' : ''
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-5 min-w-0">
                            {/* Time Block */}
                            <div className="sm:w-44 shrink-0">
                              <div className="inline-flex items-center gap-1.5 text-sm font-bold font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                <Clock className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                                <span>
                                  {win.startLabel}–{win.endLabel}
                                </span>
                              </div>
                              <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5 whitespace-nowrap">
                                {order.estimatedDurationMin} min · {order.code}
                              </p>
                            </div>

                            {/* Job Details */}
                            <div className="min-w-0 space-y-1">
                              <p className="text-sm font-semibold text-slate-900">{order.title}</p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                                <span className="text-slate-700 font-medium">{site?.name ?? 'Sede'}</span>
                                <span aria-hidden="true">·</span>
                                <span>{order.category}</span>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    order.status === 'Completada'
                                      ? 'text-emerald-700 font-medium'
                                      : order.status === 'En Sitio'
                                      ? 'text-blue-700 font-medium'
                                      : 'text-slate-700'
                                  }
                                >
                                  {order.status}
                                </span>
                                {checkIn && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                      <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                      Fichaje {checkIn.checkInTime}
                                      {checkIn.checkOutTime ? `–${checkIn.checkOutTime}` : ' (activo)'}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    order.accessRosterSentAt
                                      ? 'text-emerald-700 font-medium'
                                      : 'text-amber-700 font-medium'
                                  }
                                >
                                  {order.accessRosterSentAt
                                    ? 'Nómina enviada'
                                    : 'Pendiente nómina'}
                                </span>
                              </div>
                              {orderConflicts.length > 0 && (
                                <p className="text-xs font-medium text-red-700">
                                  Conflicto: {orderConflicts[0].message}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Row Actions */}
                          <div className="flex flex-wrap items-center gap-2 shrink-0 sm:flex-nowrap">
                            <button
                              type="button"
                              onClick={() => setRosterOrderId(order.id)}
                              className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                              Nómina de acceso
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenRouteOnMap(crew.id, order.siteId)}
                              className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                              Ruta
                            </button>
                            {canManageSchedule && (
                              <button
                                type="button"
                                onClick={() => openEditor(order)}
                                className="min-h-[40px] px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl whitespace-nowrap"
                              >
                                Reprogramar
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
        </>
      )}

      {/* Reschedule Modal */}
      {editingOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Reprogramar ${editingOrder.code}`}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-slate-500">{editingOrder.code}</p>
                <h3 className="text-base font-bold text-slate-900">Ajustar horario y cuadrilla</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrderId(null)}
                aria-label="Cerrar ventana"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs text-slate-600">{editingOrder.title}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Fecha</span>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Hora de inicio</span>
                <input
                  type="time"
                  value={editTime}
                  onChange={(e) => setEditTime(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Duración estimada (min)</span>
                <select
                  value={editDuration}
                  onChange={(e) => setEditDuration(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                >
                  <option value={45}>45 min</option>
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                  <option value={120}>120 min</option>
                  <option value={150}>150 min</option>
                  <option value={180}>180 min</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Cuadrilla asignada</span>
                <select
                  value={editCrewId}
                  onChange={(e) => setEditCrewId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="">Sin asignar</option>
                  {crews.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.shiftStart}–{c.shiftEnd})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {editPreviewConflicts.length > 0 ? (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-1 text-xs text-red-800">
                <p className="font-semibold">Atención — conflicto con la configuración elegida:</p>
                {editPreviewConflicts.map((c) => (
                  <p key={c.id}>• {c.message}</p>
                ))}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                Franja horaria libre de solapamientos y dentro de turno.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOrderId(null)}
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl"
              >
                Guardar horario
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create New Scheduled Job Modal */}
      {showNewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Programar nuevo trabajo"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateSubmit}
            className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Programar trabajo en agenda</h3>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                aria-label="Cerrar formulario"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Título del trabajo</span>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ej. Ajuste cierrapuertas salida lateral banco"
                className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-900"
              />
            </label>

            <SmartSiteSelector
              inputId="schedule-create-site-search"
              label="Sede / Local (busca por código o nombre)"
              sites={sites}
              clients={clients}
              assets={assets}
              value={newSiteId}
              onChange={(siteId) => {
                setNewSiteId(siteId);
                setNewCategory(suggestPrimaryCategoryForSite(siteId, assets, newCategory));
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Especialidad</span>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as AssetCategory)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Hora inicio ({selectedDate})</span>
                <input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Duración (min)</span>
                <select
                  value={newDuration}
                  onChange={(e) => setNewDuration(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                >
                  <option value={60}>60 min</option>
                  <option value={90}>90 min</option>
                  <option value={120}>120 min</option>
                  <option value={150}>150 min</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Cuadrilla</span>
                <select
                  value={newCrewId}
                  onChange={(e) => setNewCrewId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="">Sin asignar</option>
                  {crews.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.shiftStart}–{c.shiftEnd})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Tipo de servicio / planilla</span>
                <select
                  value={newServiceType}
                  onChange={(e) => setNewServiceType(e.target.value as ServiceType)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  {(Object.keys(SERVICE_TYPE_LABELS) as ServiceType[]).map((st) => (
                    <option key={st} value={st}>
                      {SERVICE_TYPE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Orden de Compra (OC) opcional</span>
                <input
                  type="text"
                  value={newPurchaseOrder}
                  onChange={(e) => setNewPurchaseOrder(e.target.value)}
                  placeholder="Ej. OC-45018932"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Prioridad</span>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as WorkOrderPriority)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                >
                  <option value="Normal">Normal</option>
                  <option value="Alta">Alta</option>
                  <option value="Urgente">Urgente</option>
                </select>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl"
              >
                Confirmar programación
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pre-Visit Access Roster Modal (Nómina con RUT y Patente) */}
      {rosterOrder && (
        <AccessRosterModal
          companyName={companyName}
          order={rosterOrder}
          site={siteMap.get(rosterOrder.siteId)}
          client={
            siteMap.get(rosterOrder.siteId)?.clientId
              ? clientMap.get(siteMap.get(rosterOrder.siteId)!.clientId!)
              : undefined
          }
          crew={rosterOrder.assignedCrewId ? crewMap.get(rosterOrder.assignedCrewId) : undefined}
          users={users}
          onClose={() => setRosterOrderId(null)}
          onMarkAccessRosterSent={(orderId) => {
            onMarkAccessRosterSent(orderId);
            setFeedback(`Nómina de acceso marcada como enviada para ${rosterOrder.code}.`);
          }}
        />
      )}
    </div>
  );
};
