import React, { useEffect, useMemo, useState } from 'react';
import { useToast } from './ToastStack';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  FileText,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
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
import {
  buildMonthlyOccupancyGrid,
  buildTechnicianDirectory,
  detectIndividualTechnicianConflicts,
  evaluateTechnicianDayAvailability,
  findSuggestedFreeTimeSlotsForTechnicians,
  formatMonthYearLabelEs,
  hasAnyAssignedPersonnel,
  isWorkOrderScheduled,
  parseYearMonthFromIso,
  resolveOrderAssignedTechnicians,
  shiftYearMonth,
} from '../utils/schedulingAvailabilityEngine';
import { AccessRosterModal } from './AccessRosterModal';
import { SmartSiteSelector } from './SmartSiteSelector';
import { OperationCategorySelect } from './OperationCategorySelect';
import { PersonnelAssignmentPicker } from './PersonnelAssignmentPicker';
import {
  formatWorkshopAndStoreTimes,
  normalizeTimeHHMM,
} from '../utils/activityPdfAttachments';

interface ScheduleViewProps {
  companyName: string;
  codePrefix?: string;
  currency?: CompanyCurrency;
  nextOtFolio?: number;
  customCategories?: string[];
  clients: ClientAccount[];
  users: UserProfile[];
  workOrders: WorkOrder[];
  fieldReports?: FieldExecutionRecord[];
  crews: CrewTeam[];
  sites: SiteLocation[];
  assets?: SiteAsset[];
  attendanceLogs: AttendanceLog[];
  canManageSchedule: boolean;
  schedulingOrderId?: string | null;
  onSelectSchedulingOrder?: (orderId: string | null) => void;
  onReturnToCommandBoard?: () => void;
  onRescheduleOrder: (
    orderId: string,
    updates: {
      scheduledDate: string;
      scheduledTime: string;
      workshopTime?: string;
      storeTime?: string;
      estimatedDurationMin: number;
      assignedCrewId: string | null;
      assignedMemberUids?: string[];
    }
  ) => void;
  onBatchAssignDayCrews?: (
    assignments: Array<{ orderId: string; crewId: string }>
  ) => void;
  onCreateScheduledOrder: (order: WorkOrder) => void;
  onMarkAccessRosterSent: (orderId: string) => void;
  onOpenRouteOnMap: (crewId: string | null, siteId: string) => void;
  onUpdateSiteAddress?: (siteId: string, newAddress: string) => void;
  onAddCustomCategory?: (
    label: string
  ) => { ok: boolean; category?: string; reason?: string };
}

const WEEKDAY_HEADERS_MON_FIRST = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

const SHORT_SERVICE_LABELS: Record<ServiceType, string> = {
  preventiva_cortinas: 'Mantención Preventiva',
  checklist_cortinas_ac: 'Check List Cortinas (30 pts)',
  puertas_emergencia: 'Puertas Emergencia (13 pts)',
  emergencia: 'Emergencia',
  trabajo_correctivo: 'Trabajo Correctivo',
  instalacion_nueva: 'Instalación Nueva',
  ingenieria_electrica: 'Ingeniería Eléctrica',
  obras_civiles: 'Obras Civiles',
};

function formatReadableDateEs(isoDate: string): string {
  const parsed = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const formatted = new Intl.DateTimeFormat('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function deriveCrewIdFromTechnicians(
  selectedTechIds: string[],
  directoryById: Map<string, { crewId: string }>
): string | null {
  if (selectedTechIds.length === 0) return null;
  const crewIds = new Set<string>();
  for (const id of selectedTechIds) {
    const entry = directoryById.get(id);
    if (entry?.crewId) crewIds.add(entry.crewId);
  }
  return crewIds.size === 1 ? Array.from(crewIds)[0] : null;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  companyName,
  codePrefix = 'OT',
  currency = 'CLP',
  nextOtFolio = 9425,
  customCategories = [],
  clients,
  users,
  workOrders,
  fieldReports = [],
  crews,
  sites,
  assets = [],
  attendanceLogs,
  canManageSchedule,
  schedulingOrderId = null,
  onSelectSchedulingOrder,
  onReturnToCommandBoard,
  onRescheduleOrder,
  onBatchAssignDayCrews,
  onCreateScheduledOrder,
  onMarkAccessRosterSent,
  onOpenRouteOnMap,
  onUpdateSiteAddress,
  onAddCustomCategory,
}) => {
  const [selectedDate, setSelectedDate] = useState<string>(REFERENCE_DATE_ISO);
  const [calendarMonth, setCalendarMonth] = useState<{ year: number; monthIndex: number }>(() =>
    parseYearMonthFromIso(REFERENCE_DATE_ISO)
  );
  const [viewMode, setViewMode] = useState<'mes' | 'dia' | 'semana'>('mes');
  const [selectedCrewFilter, setSelectedCrewFilter] = useState<string>('all');
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [rosterOrderId, setRosterOrderId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState<string>(REFERENCE_DATE_ISO);
  const [editTime, setEditTime] = useState<string>('09:00');
  const [editWorkshopTime, setEditWorkshopTime] = useState<string>('');
  const [editDuration, setEditDuration] = useState<number>(90);
  const [editCrewId, setEditCrewId] = useState<string>('');
  const [editMemberUids, setEditMemberUids] = useState<string[]>([]);
  const [showNewModal, setShowNewModal] = useState(false);
  const pushToast = useToast();

  // Active scheduling mode state (monthly calendar + individual technician picker)
  const [localSchedulingOrderId, setLocalSchedulingOrderId] = useState<string | null>(
    schedulingOrderId
  );
  const [planTime, setPlanTime] = useState<string>('09:00');
  const [planWorkshopTime, setPlanWorkshopTime] = useState<string>('');
  const [planDuration, setPlanDuration] = useState<number>(120);
  const [planSelectedTechIds, setPlanSelectedTechIds] = useState<string[]>([]);
  const [lastScheduledSummary, setLastScheduledSummary] = useState<string | null>(null);
  const [techFilterQuery, setTechFilterQuery] = useState<string>('');
  const [showBusyTechs, setShowBusyTechs] = useState<boolean>(false);

  // New scheduled job form state
  const [newTitle, setNewTitle] = useState('');
  const [newSiteId, setNewSiteId] = useState(sites[0]?.id ?? '');
  const [newCategory, setNewCategory] = useState<AssetCategory>('Cortina Metálica');
  const [newServiceType, setNewServiceType] = useState<ServiceType>('preventiva_cortinas');
  const [newPurchaseOrder, setNewPurchaseOrder] = useState('');
  const [newPriority, setNewPriority] = useState<WorkOrderPriority>('Normal');
  const [newCrewId, setNewCrewId] = useState<string | null>(crews[0]?.id ?? null);
  const [newMemberUids, setNewMemberUids] = useState<string[]>(crews[0]?.memberUids ?? []);
  const [newWorkshopTime, setNewWorkshopTime] = useState('');
  const [newTime, setNewTime] = useState('10:00');
  const [newDuration, setNewDuration] = useState(90);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const crewMap = useMemo(() => new Map(crews.map((c) => [c.id, c])), [crews]);
  const technicianDirectory = useMemo(
    () => buildTechnicianDirectory(users, crews),
    [users, crews]
  );
  const technicianById = useMemo(
    () => new Map(technicianDirectory.map((t) => [t.id, t])),
    [technicianDirectory]
  );

  const activeSchedulingId =
    schedulingOrderId !== undefined ? schedulingOrderId : localSchedulingOrderId;

  const setActiveSchedulingId = (orderId: string | null) => {
    setLocalSchedulingOrderId(orderId);
    onSelectSchedulingOrder?.(orderId);
  };

  const schedulingOrder = useMemo(
    () => (activeSchedulingId ? workOrders.find((o) => o.id === activeSchedulingId) ?? null : null),
    [activeSchedulingId, workOrders]
  );

  // Sync calendar date, time, duration, and pre-selected technicians when entering scheduling mode
  useEffect(() => {
    if (!schedulingOrder) return;
    setViewMode('mes');
    const targetDate = isWorkOrderScheduled(schedulingOrder)
      ? schedulingOrder.scheduledDate
      : REFERENCE_DATE_ISO;
    setSelectedDate(targetDate);
    setCalendarMonth(parseYearMonthFromIso(targetDate));
    setPlanTime(schedulingOrder.storeTime || schedulingOrder.scheduledTime || '09:00');
    setPlanWorkshopTime(schedulingOrder.workshopTime || '');
    setPlanDuration(schedulingOrder.estimatedDurationMin || 120);
    const existingTechs = resolveOrderAssignedTechnicians(
      schedulingOrder,
      technicianDirectory,
      crews
    );
    setPlanSelectedTechIds(existingTechs.map((t) => t.id));
    setLastScheduledSummary(null);
  }, [schedulingOrder?.id]);

  // Keep calendarMonth aligned when user picks a date via native input or week strip
  const handleSelectDate = (isoDate: string) => {
    setSelectedDate(isoDate);
    setCalendarMonth(parseYearMonthFromIso(isoDate));
  };

  const pendingToScheduleOrders = useMemo(
    () =>
      workOrders
        .filter(
          (wo) =>
            wo.status !== 'Completada' &&
            (!isWorkOrderScheduled(wo) || !hasAnyAssignedPersonnel(wo))
        )
        .sort((a, b) => {
          const pWeight = (p: WorkOrder['priority']) => (p === 'Urgente' ? 0 : p === 'Alta' ? 1 : 2);
          return pWeight(a.priority) - pWeight(b.priority);
        }),
    [workOrders]
  );

  const dayOrders = useMemo(
    () =>
      workOrders
        .filter((o) => isWorkOrderScheduled(o) && o.scheduledDate === selectedDate)
        .sort((a, b) => parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime)),
    [workOrders, selectedDate]
  );

  const unassignedOrders = useMemo(
    () => dayOrders.filter((o) => !hasAnyAssignedPersonnel(o) && o.status !== 'Completada'),
    [dayOrders]
  );

  const conflicts = useMemo(
    () => detectScheduleConflicts(workOrders, crews, sites, selectedDate),
    [workOrders, crews, sites, selectedDate]
  );

  const individualTechConflicts = useMemo(
    () =>
      detectIndividualTechnicianConflicts(workOrders, technicianDirectory, crews, selectedDate),
    [workOrders, technicianDirectory, crews, selectedDate]
  );

  const totalDayConflictCount = Math.max(conflicts.length, individualTechConflicts.length);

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

  // Orders on selectedDate assigned to individual technicians without a single crew
  const customTeamDayOrders = useMemo(
    () =>
      dayOrders.filter(
        (o) => !o.assignedCrewId && (o.assignedMemberUids?.length ?? 0) > 0
      ),
    [dayOrders]
  );

  const monthlyCells = useMemo(
    () =>
      buildMonthlyOccupancyGrid({
        year: calendarMonth.year,
        monthIndex: calendarMonth.monthIndex,
        workOrders,
        directory: technicianDirectory,
        crews,
        sites,
      }),
    [calendarMonth.year, calendarMonth.monthIndex, workOrders, technicianDirectory, crews, sites]
  );

  // Map dateIso -> unique assigned technician first names for quick visibility on monthly grid cells
  const assignedTechNamesByDate = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const order of workOrders) {
      if (!isWorkOrderScheduled(order)) continue;
      const techs = resolveOrderAssignedTechnicians(order, technicianDirectory, crews);
      if (techs.length === 0) continue;
      const existing = map.get(order.scheduledDate) ?? [];
      for (const tech of techs) {
        const firstName = tech.displayName.trim().split(/\s+/)[0] || tech.displayName;
        if (!existing.includes(firstName)) {
          existing.push(firstName);
        }
      }
      map.set(order.scheduledDate, existing);
    }
    return map;
  }, [workOrders, technicianDirectory, crews]);

  const technicianAvailability = useMemo(
    () =>
      evaluateTechnicianDayAvailability({
        dateIso: selectedDate,
        startTime: planTime,
        durationMin: planDuration,
        excludeOrderId: schedulingOrder?.id,
        workOrders,
        directory: technicianDirectory,
        crews,
        sites,
      }),
    [
      selectedDate,
      planTime,
      planDuration,
      schedulingOrder?.id,
      workOrders,
      technicianDirectory,
      crews,
      sites,
    ]
  );

  const freeTechnicians = useMemo(
    () => technicianAvailability.filter((a) => a.isAvailableForSlot),
    [technicianAvailability]
  );

  const busyTechnicians = useMemo(
    () => technicianAvailability.filter((a) => !a.isAvailableForSlot),
    [technicianAvailability]
  );

  // Live check: do any of the currently selected technicians clash at planTime/planDuration?
  const selectedTechClashes = useMemo(() => {
    if (planSelectedTechIds.length === 0) return [];
    const selectedSet = new Set(planSelectedTechIds);
    return technicianAvailability.filter(
      (a) => selectedSet.has(a.technician.id) && !a.isAvailableForSlot
    );
  }, [planSelectedTechIds, technicianAvailability]);

  const suggestedSlotsForSelectedTechs = useMemo(() => {
    if (selectedTechClashes.length === 0 || planSelectedTechIds.length === 0) return [];
    return findSuggestedFreeTimeSlotsForTechnicians({
      dateIso: selectedDate,
      durationMin: planDuration,
      technicianIds: planSelectedTechIds,
      excludeOrderId: schedulingOrder?.id,
      workOrders,
      directory: technicianDirectory,
      crews,
      sites,
    });
  }, [
    selectedTechClashes.length,
    planSelectedTechIds,
    selectedDate,
    planDuration,
    schedulingOrder?.id,
    workOrders,
    technicianDirectory,
    crews,
    sites,
  ]);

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

  // Live preview of conflicts while editing an order in the modal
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
            assignedMemberUids: editMemberUids,
          }
        : o
    );
    const crewConflicts = detectScheduleConflicts(simulated, crews, sites, editDate).filter(
      (c) => c.orderId === editingOrderId || c.relatedOrderId === editingOrderId
    );
    const techConflicts = detectIndividualTechnicianConflicts(
      simulated,
      technicianDirectory,
      crews,
      editDate
    ).filter((c) => c.orderId === editingOrderId || c.relatedOrderId === editingOrderId);

    return [
      ...crewConflicts.map((c) => ({ id: c.id, message: c.message })),
      ...techConflicts.map((c) => ({ id: c.id, message: c.message })),
    ];
  }, [
    editingOrderId,
    editDate,
    editTime,
    editDuration,
    editCrewId,
    editMemberUids,
    workOrders,
    crews,
    sites,
    technicianDirectory,
  ]);

  const togglePlanTechnician = (techId: string) => {
    setPlanSelectedTechIds((prev) =>
      prev.includes(techId) ? prev.filter((id) => id !== techId) : [...prev, techId]
    );
  };

  const handleApplyCrewShortcut = (crewId: string) => {
    if (!crewId) return;
    const crew = crewMap.get(crewId);
    if (!crew) return;
    const crewTechIds = technicianDirectory
      .filter(
        (t) =>
          t.crewId === crew.id ||
          (crew.memberUids ?? []).includes(t.id) ||
          crew.members.some((m) => m.trim().toLowerCase() === t.displayName.trim().toLowerCase())
      )
      .map((t) => t.id);
    setPlanSelectedTechIds((prev) => Array.from(new Set([...prev, ...crewTechIds])));
  };

  const handleConfirmMonthlyScheduling = () => {
    if (!schedulingOrder) return;
    const matchedCrewId = deriveCrewIdFromTechnicians(planSelectedTechIds, technicianById);
    const win = getOrderTimeWindow({
      scheduledTime: planTime,
      estimatedDurationMin: planDuration,
    });
    const assignedNames = planSelectedTechIds
      .map((id) => technicianById.get(id)?.displayName)
      .filter(Boolean)
      .join(', ');

    onRescheduleOrder(schedulingOrder.id, {
      scheduledDate: selectedDate,
      scheduledTime: planTime,
      workshopTime: normalizeTimeHHMM(planWorkshopTime) || undefined,
      storeTime: normalizeTimeHHMM(planTime) || undefined,
      estimatedDurationMin: planDuration,
      assignedCrewId: matchedCrewId,
      assignedMemberUids: planSelectedTechIds,
    });

    const summary = `${schedulingOrder.otFolio ? `OT N° ${schedulingOrder.otFolio}` : schedulingOrder.code} programada para el ${selectedDate} (${win.startLabel}–${win.endLabel})${
      assignedNames ? ` con ${assignedNames}` : ' sin técnicos asignados aún'
    }.`;

    setLastScheduledSummary(summary);
    pushToast(summary);
    setActiveSchedulingId(null);
  };

  const openEditor = (order: WorkOrder) => {
    const assignedTechs = resolveOrderAssignedTechnicians(order, technicianDirectory, crews);
    setEditingOrderId(order.id);
    setEditDate(isWorkOrderScheduled(order) ? order.scheduledDate : selectedDate);
    setEditTime(order.storeTime || order.scheduledTime || '09:00');
    setEditWorkshopTime(order.workshopTime || '');
    setEditDuration(order.estimatedDurationMin || 90);
    setEditCrewId(order.assignedCrewId ?? '');
    setEditMemberUids(assignedTechs.map((t) => t.id));
  };

  const handleSaveEdit = () => {
    if (!editingOrderId) return;
    const matchedCrewId =
      editCrewId || deriveCrewIdFromTechnicians(editMemberUids, technicianById);
    onRescheduleOrder(editingOrderId, {
      scheduledDate: editDate,
      scheduledTime: editTime,
      workshopTime: normalizeTimeHHMM(editWorkshopTime) || undefined,
      storeTime: normalizeTimeHHMM(editTime) || undefined,
      estimatedDurationMin: editDuration,
      assignedCrewId: matchedCrewId,
      assignedMemberUids: editMemberUids,
    });
    pushToast('Horario y técnicos actualizados en el calendario.');
    setEditingOrderId(null);
  };

  const handleQuickResolveSlot = (orderId: string, crewId: string) => {
    const order = workOrders.find((o) => o.id === orderId);
    const crew = crewMap.get(crewId);
    if (!order || !crew) return;
    const nextSlot = findNextAvailableSlot(order, workOrders, crew, sites);
    if (!nextSlot) {
      pushToast(
        `No hay hueco libre en el turno de ${crew.name} (${crew.shiftStart}–${crew.shiftEnd}). Prueba reasignar técnicos o cuadrilla.`
      );
      return;
    }
    onRescheduleOrder(order.id, {
      scheduledDate: order.scheduledDate,
      scheduledTime: nextSlot,
      estimatedDurationMin: order.estimatedDurationMin,
      assignedCrewId: crew.id,
      assignedMemberUids: order.assignedMemberUids?.length
        ? order.assignedMemberUids
        : crew.memberUids ?? [],
    });
    pushToast(
      `${order.code} reprogramada al siguiente hueco libre (${nextSlot}) con ${crew.name}.`
    );
  };

  const handleQuickReassignCrew = (orderId: string) => {
    const order = workOrders.find((o) => o.id === orderId);
    if (!order) return;
    const candidates = findAvailableCrewsForSlot(order, workOrders, crews, sites);
    if (candidates.length === 0) {
      pushToast(
        `Ninguna cuadrilla tiene libre la franja ${order.scheduledTime}. Usa el panel de técnicos o "Siguiente hueco libre".`
      );
      return;
    }
    const chosen =
      candidates.find((c) => c.specialties.includes(order.category)) ?? candidates[0];
    onRescheduleOrder(order.id, {
      scheduledDate: order.scheduledDate,
      scheduledTime: order.scheduledTime,
      estimatedDurationMin: order.estimatedDurationMin,
      assignedCrewId: chosen.id,
      assignedMemberUids: chosen.memberUids ?? [],
    });
    pushToast(`${order.code} reasignada sin conflictos a ${chosen.name}.`);
  };

  const handleBatchAssignDay = () => {
    const plan = assignAvailableCrewsForDate(workOrders, crews, sites, selectedDate);
    if (plan.assignments.length === 0) {
      pushToast(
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
          assignedMemberUids: item.crew.memberUids ?? [],
        });
      }
    }
    pushToast(
      plan.unresolvedOrderIds.length > 0
        ? `${plan.assignments.length} orden(es) asignadas sin solapamiento; ${plan.unresolvedOrderIds.length} requiere(n) ajuste manual de hora.`
        : `${plan.assignments.length} orden(es) del ${selectedDate} asignadas automáticamente a cuadrillas libres.`
    );
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newSiteId) return;
    const site = siteMap.get(newSiteId);
    const existingFolios = [
      ...workOrders.map((w) => w.otFolio ?? ''),
      ...fieldReports.map((r) => r.otFolio),
    ].filter(Boolean);
    const { folio } = allocateNextOtFolio(nextOtFolio, existingFolios);
    const prefix = (codePrefix || 'OT').trim().toUpperCase();
    const year = selectedDate.slice(0, 4) || '2026';
    const cleanStoreTime = normalizeTimeHHMM(newTime) || '10:00';
    const cleanWorkshopTime = normalizeTimeHHMM(newWorkshopTime) || undefined;
    const hasPersonnel = Boolean(newCrewId || newMemberUids.length > 0);
    const endTime = getOrderTimeWindow({
      scheduledTime: cleanStoreTime,
      estimatedDurationMin: newDuration,
    }).endLabel;

    const newOrder: WorkOrder = {
      id: `wo-${Date.now()}`,
      code: `${prefix}-${year}-${folio}`,
      otFolio: folio,
      isAutoSuggestedOtFolio: true,
      serviceType: newServiceType,
      purchaseOrderNumber: newPurchaseOrder.trim() || undefined,
      title: newTitle.trim(),
      description: `Trabajo programado desde Calendario y Agenda para ${site?.name ?? 'sede cliente'}.`,
      siteId: newSiteId,
      category: newCategory,
      priority: newPriority,
      status: 'Pendiente',
      assignedCrewId: newCrewId,
      assignedMemberUids: newMemberUids,
      assignmentMode: hasPersonnel ? 'Manual' : 'Sin asignar',
      scheduledDate: selectedDate,
      scheduledTime: cleanStoreTime,
      ...(cleanWorkshopTime ? { workshopTime: cleanWorkshopTime } : {}),
      storeTime: cleanStoreTime,
      estimatedDurationMin: newDuration,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-${year}-${895 + workOrders.length}`,
        status: 'Pendiente Firma',
        siteSupervisor: site?.contactName ?? 'Responsable de sede',
        scheduledWindow: `${cleanStoreTime} – ${endTime}`,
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
    setNewWorkshopTime('');
    setShowNewModal(false);
    pushToast(
      `Trabajo ${newOrder.code} (Folio OT N° ${folio}) programado para las ${cleanStoreTime} (${selectedDate}).`
    );
  };

  const editingOrder = editingOrderId ? workOrders.find((o) => o.id === editingOrderId) : null;
  const rosterOrder = rosterOrderId ? workOrders.find((o) => o.id === rosterOrderId) : null;
  const planTimeWindow = getOrderTimeWindow({
    scheduledTime: planTime,
    estimatedDurationMin: planDuration,
  });

  return (
    <div className="space-y-5">
      {/* ACTIVE SCHEDULING BANNER (when arriving from Cuadro de Mando "PROGRAMAR") */}
      {schedulingOrder && (
        <section
          aria-label="Actividad en modo programación"
          className="bg-slate-900 text-white rounded-2xl p-5 space-y-3"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300">
                <span className="font-bold text-blue-300">PROGRAMANDO ACTIVIDAD</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-white">
                  {schedulingOrder.serviceType
                    ? SHORT_SERVICE_LABELS[schedulingOrder.serviceType]
                    : schedulingOrder.category}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-white">
                  {schedulingOrder.purchaseOrderNumber
                    ? schedulingOrder.purchaseOrderNumber.toUpperCase().startsWith('OC')
                      ? schedulingOrder.purchaseOrderNumber
                      : `OC ${schedulingOrder.purchaseOrderNumber}`
                    : 'Sin OC'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-white font-bold">
                  {schedulingOrder.otFolio
                    ? `OT N° ${schedulingOrder.otFolio}`
                    : schedulingOrder.code}
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white leading-snug">
                {siteMap.get(schedulingOrder.siteId)?.name ?? 'Local'}
                {siteMap.get(schedulingOrder.siteId)?.storeCode && (
                  <span className="font-mono font-normal text-slate-300">
                    {' '}
                    ({siteMap.get(schedulingOrder.siteId)?.storeCode})
                  </span>
                )}{' '}
                — {schedulingOrder.title}
              </h2>
              {formatWorkshopAndStoreTimes(schedulingOrder) && (
                <p className="text-xs font-mono font-semibold text-blue-200 tabular-nums">
                  {formatWorkshopAndStoreTimes(schedulingOrder)}
                </p>
              )}
              <p className="text-xs sm:text-sm text-slate-300">
                Paso 1: Elige un día disponible en el calendario mensual · Paso 2: Ajusta hora y
                suma a los técnicos libres a la derecha · Paso 3: Pulsa{' '}
                <strong className="text-white">Confirmar programación</strong>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onReturnToCommandBoard && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSchedulingId(null);
                    onReturnToCommandBoard();
                  }}
                  className="min-h-[42px] px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                  Volver al Cuadro de Mando
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveSchedulingId(null)}
                className="min-h-[42px] px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Confirmation Banner after scheduling with quick next-step actions */}
      {lastScheduledSummary && !schedulingOrder && (
        <section className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-emerald-950">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-bold">Programación guardada correctamente</p>
              <p className="text-xs sm:text-sm text-emerald-900">{lastScheduledSummary}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {pendingToScheduleOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setActiveSchedulingId(pendingToScheduleOrders[0].id)}
                className="min-h-[40px] px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold rounded-xl whitespace-nowrap cursor-pointer"
              >
                Programar siguiente ({pendingToScheduleOrders.length})
              </button>
            )}
            {onReturnToCommandBoard && (
              <button
                type="button"
                onClick={onReturnToCommandBoard}
                className="min-h-[40px] px-3.5 py-1.5 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap cursor-pointer"
              >
                Volver al Cuadro de Mando
              </button>
            )}
            <button
              type="button"
              onClick={() => setLastScheduledSummary(null)}
              aria-label="Cerrar confirmación"
              className="p-2 text-emerald-700 hover:text-emerald-950 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* Top KPI Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs sm:text-sm text-slate-600 font-medium">Actividades del día</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {dayOrders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">{selectedDate}</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs sm:text-sm text-slate-600 font-medium">Técnicos libres hoy</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {freeTechnicians.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            de {technicianDirectory.length} en franja {planTimeWindow.startLabel}–
            {planTimeWindow.endLabel}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs sm:text-sm text-slate-600 font-medium">Por programar</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              pendingToScheduleOrders.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {pendingToScheduleOrders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Sin fecha o sin técnicos</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs sm:text-sm text-slate-600 font-medium">Conflictos horarios</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              totalDayConflictCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {totalDayConflictCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {totalDayConflictCount === 0 ? 'Sin solapamientos' : 'Requieren ajuste'}
          </p>
        </div>
      </section>

      {/* Toolbar: View mode switcher (Mes / Día / Semana), Date selector, Quick New */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Modo de visualización del calendario"
              className="inline-flex items-center p-1 bg-slate-100 rounded-xl"
            >
              <button
                type="button"
                onClick={() => setViewMode('mes')}
                className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'mes'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mes y Técnicos
              </button>
              <button
                type="button"
                onClick={() => setViewMode('dia')}
                className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'dia'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Día ({dayOrders.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('semana')}
                className={`min-h-[38px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'semana'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semana ({weeklyTotals.totalOrders})
              </button>
            </div>

            <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-700">
              <Calendar className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Fecha</span>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => handleSelectDate(e.target.value)}
                className="min-h-[42px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-mono text-slate-900"
              />
            </label>

            {viewMode !== 'mes' && (
              <label className="flex sm:inline-flex w-full sm:w-auto max-w-full min-w-0 items-center gap-2 text-xs sm:text-sm font-medium text-slate-700">
                <span className="shrink-0">Cuadrilla</span>
                <select
                  value={selectedCrewFilter}
                  onChange={(e) => setSelectedCrewFilter(e.target.value)}
                  className="flex-1 min-w-0 max-w-full sm:flex-initial min-h-[42px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm text-slate-900"
                >
                  <option value="all">Todas las cuadrillas</option>
                  {crews.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.shiftStart}–{c.shiftEnd})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onReturnToCommandBoard && !schedulingOrder && (
              <button
                type="button"
                onClick={onReturnToCommandBoard}
                className="min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap cursor-pointer"
              >
                Cuadro de Mando
              </button>
            )}
            {canManageSchedule && (
              <button
                type="button"
                onClick={() => setShowNewModal(true)}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Nueva actividad en fecha
              </button>
            )}
          </div>
        </div>

        {/* Pending Queue Strip inside Calendar when no order is actively pinned */}
        {canManageSchedule && !schedulingOrder && pendingToScheduleOrders.length > 0 && (
          <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs sm:text-sm text-slate-700">
              <strong className="text-amber-800">
                {pendingToScheduleOrders.length}{' '}
                {pendingToScheduleOrders.length === 1
                  ? 'actividad pendiente por programar'
                  : 'actividades pendientes por programar'}
                :
              </strong>{' '}
              elige una para asignarle fecha y técnicos en este calendario.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pendingToScheduleOrders.slice(0, 3).map((wo) => {
                const site = siteMap.get(wo.siteId);
                return (
                  <button
                    key={wo.id}
                    type="button"
                    onClick={() => setActiveSchedulingId(wo.id)}
                    className="min-h-[38px] px-3 py-1.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-900 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <CalendarCheck2 className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                    <span className="font-mono">
                      {wo.otFolio ? `OT ${wo.otFolio}` : wo.code}
                    </span>
                    <span className="font-normal text-blue-800 truncate max-w-[130px]">
                      · {site?.name ?? wo.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* VIEW 1: MONTHLY OCCUPANCY CALENDAR + DAILY TECHNICIAN AVAILABILITY      */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {viewMode === 'mes' && (
        <div className="flex flex-col xl:grid xl:grid-cols-12 xl:grid-rows-[auto_1fr] gap-5 items-start">
          {/* LEFT TOP: Monthly Occupancy Calendar Grid (7 cols) */}
          <section
            aria-label="Calendario mensual de ocupación"
            className="order-1 xl:order-none xl:col-span-7 xl:col-start-1 xl:row-start-1 w-full bg-white border border-slate-200 rounded-2xl overflow-hidden"
          >
            {/* Month Header */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {formatMonthYearLabelEs(calendarMonth.year, calendarMonth.monthIndex)}
                </h2>
                <p className="text-xs text-slate-600">
                  Toca cualquier día para ver sus actividades y disponibilidad de técnicos.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectDate(REFERENCE_DATE_ISO)}
                  className="min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl cursor-pointer"
                >
                  Hoy
                </button>
                <div className="inline-flex items-center border border-slate-300 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      setCalendarMonth((prev) => shiftYearMonth(prev.year, prev.monthIndex, -1))
                    }
                    aria-label="Mes anterior"
                    className="min-h-[40px] px-3 bg-white hover:bg-slate-50 text-slate-800 border-r border-slate-300 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCalendarMonth((prev) => shiftYearMonth(prev.year, prev.monthIndex, 1))
                    }
                    aria-label="Mes siguiente"
                    className="min-h-[40px] px-3 bg-white hover:bg-slate-50 text-slate-800 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {/* Clear Color + Text Legend */}
            <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-700">
              <span className="font-semibold text-slate-600">Ocupación diaria:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-xs bg-white border border-slate-400" aria-hidden="true" />
                Libre (0 act.)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-xs bg-emerald-200 border border-emerald-600" aria-hidden="true" />
                Disponible
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-xs bg-amber-200 border border-amber-600" aria-hidden="true" />
                Alta carga
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-xs bg-red-200 border border-red-600" aria-hidden="true" />
                Completo / Conflicto
              </span>
            </div>

            {/* Weekday Header Row */}
            <div className="grid grid-cols-7 border-b border-slate-300 bg-slate-100/80">
              {WEEKDAY_HEADERS_MON_FIRST.map((wd) => (
                <div
                  key={wd}
                  className="py-2 text-center text-xs font-bold text-slate-700"
                >
                  {wd}
                </div>
              ))}
            </div>

            {/* Calendar Day Cells */}
            <div className="grid grid-cols-7 divide-x divide-y divide-slate-300/80">
              {monthlyCells.map((cell) => {
                const isSelected = cell.dateIso === selectedDate;
                const isToday = cell.dateIso === REFERENCE_DATE_ISO;

                const cellTone = !cell.inCurrentMonth
                  ? 'bg-slate-100/70 text-slate-400'
                  : cell.occupancyLevel === 'completo'
                  ? 'bg-red-200 hover:bg-red-300/90'
                  : cell.occupancyLevel === 'alta'
                  ? 'bg-amber-200 hover:bg-amber-300/90'
                  : cell.occupancyLevel === 'disponible'
                  ? 'bg-emerald-200 hover:bg-emerald-300/90'
                  : 'bg-white hover:bg-slate-100';

                return (
                  <button
                    key={cell.dateIso}
                    type="button"
                    onClick={() => handleSelectDate(cell.dateIso)}
                    aria-pressed={isSelected}
                    aria-label={`${cell.dateIso}, ${cell.ordersCount} actividades, ${cell.freeTechniciansCount} técnicos libres`}
                    className={`min-h-[68px] sm:min-h-[78px] p-1.5 sm:p-2 text-left flex flex-col justify-between transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-700 ${cellTone} ${
                      isSelected ? 'relative z-10 ring-[3px] ring-inset ring-blue-700' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs sm:text-sm font-mono tabular-nums font-bold ${
                          isSelected
                            ? 'bg-blue-700 text-white px-1.5 py-0.5 rounded-md leading-none'
                            : isToday
                            ? 'text-blue-800 underline decoration-2 underline-offset-2'
                            : cell.inCurrentMonth
                            ? 'text-slate-900'
                            : 'text-slate-400'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>
                      {cell.ordersCount > 0 && (
                        <span
                          className={`text-[10px] sm:text-xs font-mono tabular-nums font-bold ${
                            !cell.inCurrentMonth
                              ? 'text-slate-500'
                              : cell.conflictCount > 0 || cell.occupancyLevel === 'completo'
                              ? 'text-red-950'
                              : cell.occupancyLevel === 'alta'
                              ? 'text-amber-950'
                              : cell.occupancyLevel === 'disponible'
                              ? 'text-emerald-950'
                              : 'text-slate-900'
                          }`}
                        >
                          {cell.ordersCount} {cell.ordersCount === 1 ? 'act.' : 'acts.'}
                        </span>
                      )}
                    </div>

                    {cell.inCurrentMonth && (
                      <div className="space-y-0.5 mt-1">
                        {cell.conflictCount > 0 ? (
                          <p className="text-[10px] sm:text-[11px] font-bold text-red-950 truncate">
                            Conflicto ({cell.conflictCount})
                          </p>
                        ) : cell.ordersCount === 0 ? (
                          <p className="text-[10px] sm:text-[11px] font-medium text-slate-500 truncate">
                            Libre
                          </p>
                        ) : (
                          <p
                            className={`text-[10px] sm:text-[11px] font-mono tabular-nums font-bold truncate ${
                              cell.freeTechniciansCount === 0 || cell.occupancyLevel === 'completo'
                                ? 'text-red-950'
                                : cell.occupancyLevel === 'alta'
                                ? 'text-amber-950'
                                : 'text-emerald-950'
                            }`}
                          >
                            {cell.freeTechniciansCount}/{cell.totalTechniciansCount} lib.
                          </p>
                        )}
                        {cell.unassignedCount > 0 && (
                          <p className="hidden sm:block text-[10px] font-bold text-amber-950 truncate">
                            {cell.unassignedCount} sin téc.
                          </p>
                        )}
                        {(() => {
                          const dayTechNames = assignedTechNamesByDate.get(cell.dateIso) ?? [];
                          if (dayTechNames.length === 0) return null;
                          const preview =
                            dayTechNames.length <= 2
                              ? dayTechNames.join(', ')
                              : `${dayTechNames.slice(0, 2).join(', ')} +${dayTechNames.length - 2}`;
                          return (
                            <p
                              title={`Técnicos asignados: ${dayTechNames.join(', ')}`}
                              className="hidden sm:block text-[10px] font-semibold text-slate-900 bg-white/85 border border-slate-900/10 rounded px-1 py-0.5 truncate"
                            >
                              {preview}
                            </p>
                          );
                        })()}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* RIGHT: Daily Technician Availability & Assignment Panel (5 cols, spans rows 1-2 on xl) */}
          <aside
            aria-label="Disponibilidad diaria de técnicos y programación"
            className={`w-full xl:col-span-5 xl:col-start-8 xl:row-start-1 xl:row-span-2 space-y-4 ${
              schedulingOrder ? 'order-2 xl:order-none' : 'order-3 xl:order-none'
            }`}
          >
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
                <div>
                  <p className="text-xs font-bold text-blue-700">
                    {schedulingOrder ? 'Asignación para esta fecha' : 'Disponibilidad del día'}
                  </p>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-0.5">
                    {formatReadableDateEs(selectedDate)}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5 tabular-nums">
                    <strong className="text-emerald-700">{freeTechnicians.length} libres</strong> ·{' '}
                    <strong className="text-red-700">{busyTechnicians.length} ocupados</strong> ·{' '}
                    {dayOrders.length}{' '}
                    {dayOrders.length === 1 ? 'actividad agendada' : 'actividades agendadas'}
                  </p>
                </div>

                {/* Time & Duration Picker + Quick Crew Pre-fill */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                  <label className="block space-y-1 text-xs font-semibold text-slate-700">
                    <span>Hora de taller</span>
                    <input
                      type="time"
                      value={planWorkshopTime}
                      onChange={(e) => setPlanWorkshopTime(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-sm text-slate-900"
                    />
                  </label>

                  <label className="block space-y-1 text-xs font-semibold text-slate-700">
                    <span>Hora en tienda</span>
                    <input
                      type="time"
                      value={planTime}
                      onChange={(e) => setPlanTime(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-sm text-slate-900"
                    />
                  </label>

                  <label className="block space-y-1 text-xs font-semibold text-slate-700">
                    <span>Duración estimada</span>
                    <select
                      value={planDuration}
                      onChange={(e) => setPlanDuration(Number(e.target.value))}
                      className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono text-sm text-slate-900"
                    >
                      <option value={60}>1 hora (60 min)</option>
                      <option value={90}>1,5 horas (90 min)</option>
                      <option value={120}>2 horas (120 min)</option>
                      <option value={150}>2,5 horas (150 min)</option>
                      <option value={180}>3 horas (180 min)</option>
                      <option value={240}>4 horas (240 min)</option>
                    </select>
                  </label>
                </div>

                {schedulingOrder && crews.length > 0 && (
                  <div className="flex items-center gap-2 pt-1">
                    <label className="flex-1 block text-xs font-semibold text-slate-600">
                      <span className="sr-only">Atajo: sumar técnicos de una cuadrilla</span>
                      <select
                        value=""
                        onChange={(e) => handleApplyCrewShortcut(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-800"
                      >
                        <option value="">Atajo: sumar técnicos de una cuadrilla...</option>
                        {crews.map((c) => (
                          <option key={c.id} value={c.id}>
                            + {c.name} ({c.members.join(', ')})
                          </option>
                        ))}
                      </select>
                    </label>
                    {planSelectedTechIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPlanSelectedTechIds([])}
                        className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        Limpiar ({planSelectedTechIds.length})
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Live Clash Warning + Suggested Free Slots */}
              {schedulingOrder && selectedTechClashes.length > 0 && (
                <div className="px-4 sm:px-5 py-3.5 bg-red-50 border-b border-red-200 space-y-2">
                  <div className="flex items-start gap-2 text-xs sm:text-sm text-red-900">
                    <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-bold">
                        Atención: {selectedTechClashes.length}{' '}
                        {selectedTechClashes.length === 1
                          ? 'técnico seleccionado tiene cruce horario'
                          : 'técnicos seleccionados tienen cruce horario'}
                      </p>
                      <p className="text-xs text-red-800 mt-0.5">
                        {selectedTechClashes
                          .map((c) => c.technician.displayName)
                          .join(', ')}{' '}
                        no está disponible de {planTimeWindow.startLabel} a {planTimeWindow.endLabel}.
                      </p>
                    </div>
                  </div>
                  {suggestedSlotsForSelectedTechs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-xs font-semibold text-red-900">
                        Horarios libres hoy para este equipo:
                      </span>
                      {suggestedSlotsForSelectedTechs.map((slot) => (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setPlanTime(slot)}
                          className="min-h-[34px] px-2.5 py-1 bg-white border border-red-300 hover:bg-red-100 text-red-900 font-mono text-xs font-bold rounded-lg cursor-pointer"
                        >
                          Usar {slot}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* FREE TECHNICIANS SECTION */}
              <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-emerald-800">
                    Técnicos LIBRES ({freeTechnicians.length})
                  </h4>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {planTimeWindow.startLabel}–{planTimeWindow.endLabel}
                  </span>
                </div>

                {(freeTechnicians.length + busyTechnicians.length > 4 || techFilterQuery) && (
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={techFilterQuery}
                      onChange={(e) => setTechFilterQuery(e.target.value)}
                      placeholder="Filtrar técnico o cuadrilla..."
                      aria-label="Filtrar técnicos por nombre o cuadrilla"
                      className="w-full min-h-[38px] pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                )}

                {(() => {
                  const q = techFilterQuery.trim().toLowerCase();
                  const visibleFree = q
                    ? freeTechnicians.filter((item) =>
                        `${item.technician.displayName} ${item.technician.crewName ?? ''}`
                          .toLowerCase()
                          .includes(q)
                      )
                    : freeTechnicians;

                  if (visibleFree.length === 0) {
                    return (
                      <p className="text-xs sm:text-sm text-slate-600">
                        {q
                          ? `Sin técnicos libres que coincidan con "${techFilterQuery}".`
                          : `No hay técnicos libres en la franja ${planTimeWindow.startLabel}–${planTimeWindow.endLabel}. Prueba cambiar la hora o elegir otro día del mes.`}
                      </p>
                    );
                  }

                  return (
                    <div className="divide-y divide-slate-100">
                      {visibleFree.map((item) => {
                      const isPicked = planSelectedTechIds.includes(item.technician.id);
                      return (
                        <div
                          key={item.technician.id}
                          className={`py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 ${
                            isPicked ? 'bg-blue-50/60 -mx-2 px-2 rounded-xl' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">
                              {item.technician.displayName}
                            </p>
                            <p className="text-xs text-slate-600 truncate">
                              {item.technician.crewName} · Turno{' '}
                              <span className="font-mono tabular-nums">
                                {item.technician.shiftStart}–{item.technician.shiftEnd}
                              </span>
                            </p>
                            {item.status === 'libre_dia' ? (
                              <p className="text-xs font-semibold text-emerald-700 mt-0.5">
                                Libre todo el día
                              </p>
                            ) : (
                              <p className="text-xs text-emerald-800 mt-0.5">
                                <strong>Libre en esta hora</strong> · Ocupado en otro tramo:{' '}
                                <span className="font-mono">
                                  {item.commitments
                                    .map((c) => `${c.startLabel}–${c.endLabel}`)
                                    .join(', ')}
                                </span>
                              </p>
                            )}
                          </div>

                          {schedulingOrder && canManageSchedule && (
                            <button
                              type="button"
                              onClick={() => togglePlanTechnician(item.technician.id)}
                              className={`min-h-[40px] px-3 py-1.5 text-xs font-bold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                                isPicked
                                  ? 'bg-blue-700 hover:bg-blue-800 text-white'
                                  : 'bg-white border border-slate-300 hover:border-blue-600 hover:text-blue-800 text-slate-900'
                              }`}
                            >
                              {isPicked ? (
                                <>
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  Asignado
                                </>
                              ) : (
                                <>
                                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                  Sumar
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  );
                })()}
              </div>

              {/* BUSY / OUT-OF-SHIFT TECHNICIANS SECTION (collapsible for balanced height) */}
              {(() => {
                const q = techFilterQuery.trim().toLowerCase();
                const visibleBusy = q
                  ? busyTechnicians.filter((item) =>
                      `${item.technician.displayName} ${item.technician.crewName ?? ''}`
                        .toLowerCase()
                        .includes(q)
                    )
                  : busyTechnicians;
                const expanded =
                  showBusyTechs || Boolean(q) || (Boolean(schedulingOrder) && selectedTechClashes.length > 0);

                return (
                  <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3 bg-slate-50/50">
                    <button
                      type="button"
                      onClick={() => setShowBusyTechs((prev) => !prev)}
                      aria-expanded={expanded}
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <h4 className="text-sm font-bold text-red-800">
                        Técnicos OCUPADOS o fuera de turno ({visibleBusy.length})
                      </h4>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 shrink-0">
                        {expanded ? 'Ocultar' : 'Ver detalle'}
                        {expanded ? (
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    {!expanded ? (
                      visibleBusy.length === 0 ? (
                        <p className="text-xs text-slate-600">
                          Todo el personal técnico está libre en este horario.
                        </p>
                      ) : (
                        <p className="text-xs text-slate-600 truncate">
                          {visibleBusy
                            .slice(0, 4)
                            .map((i) => i.technician.displayName)
                            .join(', ')}
                          {visibleBusy.length > 4 ? ` y ${visibleBusy.length - 4} más` : ''}
                        </p>
                      )
                    ) : visibleBusy.length === 0 ? (
                      <p className="text-xs sm:text-sm text-slate-600">
                        {q
                          ? `Sin técnicos ocupados que coincidan con "${techFilterQuery}".`
                          : 'Todo el personal técnico está libre en este horario.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200/70">
                        {visibleBusy.map((item) => {
                          const isPicked = planSelectedTechIds.includes(item.technician.id);
                          return (
                            <div
                              key={item.technician.id}
                              className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-sm font-bold text-slate-900 truncate">
                                  {item.technician.displayName}
                                </p>
                                <p className="text-xs text-slate-600 truncate">
                                  {item.technician.crewName} · Turno{' '}
                                  <span className="font-mono tabular-nums">
                                    {item.technician.shiftStart}–{item.technician.shiftEnd}
                                  </span>
                                </p>
                                {item.status === 'fuera_turno' ? (
                                  <p className="text-xs font-semibold text-amber-800">
                                    {item.technician.isOnRest
                                      ? 'En descanso'
                                      : `Fuera de turno (${item.technician.shiftStart}–${item.technician.shiftEnd})`}
                                  </p>
                                ) : (
                                  <div className="space-y-0.5">
                                    {item.conflictingCommitments.map((c) => (
                                      <p key={c.orderId} className="text-xs text-red-800 font-medium">
                                        Ocupado{' '}
                                        <span className="font-mono font-bold">
                                          {c.startLabel}–{c.endLabel}
                                        </span>{' '}
                                        · {c.siteName} ({c.otFolio ? `OT ${c.otFolio}` : c.code})
                                      </p>
                                    ))}
                                    {item.nextFreeWindowLabel && (
                                      <p className="text-xs text-emerald-800 font-medium">
                                        Libre hoy en tramo:{' '}
                                        <span className="font-mono font-bold">
                                          {item.nextFreeWindowLabel}
                                        </span>
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>

                              {schedulingOrder && canManageSchedule && (
                                <button
                                  type="button"
                                  onClick={() => togglePlanTechnician(item.technician.id)}
                                  className={`min-h-[38px] px-2.5 py-1.5 text-xs font-semibold rounded-xl inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                                    isPicked
                                      ? 'bg-red-700 hover:bg-red-800 text-white'
                                      : 'bg-white border border-slate-300 hover:bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {isPicked ? (
                                    <>
                                      <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                                      Quitar
                                    </>
                                  ) : (
                                    <>
                                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                                      Igual sumar
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* CONFIRM SCHEDULING FOOTER */}
              {schedulingOrder && canManageSchedule && (
                <div className="p-4 sm:p-5 bg-white space-y-3">
                  <div className="text-xs sm:text-sm text-slate-700 space-y-0.5">
                    <p>
                      Fecha y hora:{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {selectedDate} · {planTimeWindow.startLabel}–{planTimeWindow.endLabel}
                      </strong>
                    </p>
                    <p>
                      Técnicos seleccionados ({planSelectedTechIds.length}):{' '}
                      <strong className="text-slate-900">
                        {planSelectedTechIds.length > 0
                          ? planSelectedTechIds
                              .map((id) => technicianById.get(id)?.displayName ?? id)
                              .join(', ')
                          : 'Ninguno todavía — suma técnicos libres arriba'}
                      </strong>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleConfirmMonthlyScheduling}
                    className="w-full min-h-[48px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm sm:text-base font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <CalendarCheck2 className="w-5 h-5" aria-hidden="true" />
                    Confirmar programación ({planSelectedTechIds.length}{' '}
                    {planSelectedTechIds.length === 1 ? 'técnico' : 'técnicos'})
                  </button>
                </div>
              )}
            </section>
          </aside>

          {/* LEFT BOTTOM: Activities Scheduled on Selected Date (fills empty space below calendar!) */}
          <section
            aria-label="Actividades del día seleccionado"
            className={`w-full xl:col-span-7 xl:col-start-1 xl:row-start-2 bg-white border border-slate-200 rounded-2xl overflow-hidden ${
              schedulingOrder ? 'order-3 xl:order-none' : 'order-2 xl:order-none'
            }`}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2.5">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Actividades del {formatReadableDateEs(selectedDate)} ({dayOrders.length})
                </h3>
                <p className="text-xs text-slate-600 tabular-nums">
                  {dayOrders.length === 0
                    ? 'Día completamente despejado'
                    : `${
                        dayOrders.filter(
                          (o) =>
                            resolveOrderAssignedTechnicians(o, technicianDirectory, crews)
                              .length > 0
                        ).length
                      } con equipo asignado · ${
                        dayOrders.filter(
                          (o) =>
                            resolveOrderAssignedTechnicians(o, technicianDirectory, crews)
                              .length === 0
                        ).length
                      } sin técnicos`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {canManageSchedule && (
                  <button
                    type="button"
                    onClick={() => setShowNewModal(true)}
                    className="min-h-[36px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Agregar en esta fecha
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewMode('dia')}
                  className="min-h-[36px] px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer transition-colors"
                >
                  Cronograma horario
                </button>
              </div>
            </div>

            {dayOrders.length === 0 ? (
              <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs sm:text-sm text-slate-600">
                  No hay actividades programadas en esta fecha. Selecciona otro día del calendario o crea una nueva actividad aquí.
                </p>
                {canManageSchedule && (
                  <button
                    type="button"
                    onClick={() => setShowNewModal(true)}
                    className="min-h-[40px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Programar actividad
                  </button>
                )}
              </div>
            ) : (
              <div
                className={`p-3.5 sm:p-4 grid gap-3 ${
                  dayOrders.length > 1 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {dayOrders.map((order) => {
                  const win = getOrderTimeWindow(order);
                  const site = siteMap.get(order.siteId);
                  const assignedTechs = resolveOrderAssignedTechnicians(
                    order,
                    technicianDirectory,
                    crews
                  );
                  const isCurrentlyBeingScheduled = schedulingOrder?.id === order.id;

                  return (
                    <article
                      key={order.id}
                      className={`p-3.5 rounded-xl border space-y-2 transition-colors ${
                        isCurrentlyBeingScheduled
                          ? 'bg-blue-50/70 border-blue-400 ring-1 ring-blue-300'
                          : assignedTechs.length === 0 && order.status !== 'Completada'
                          ? 'bg-amber-50/40 border-amber-300'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono tabular-nums text-slate-700 min-w-0">
                          <span className="font-bold text-slate-900">
                            {win.startLabel}–{win.endLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{order.otFolio ? `OT ${order.otFolio}` : order.code}</span>
                          {order.purchaseOrderNumber && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{order.purchaseOrderNumber}</span>
                            </>
                          )}
                        </div>
                        {canManageSchedule && order.status !== 'Completada' && (
                          <button
                            type="button"
                            onClick={() => setActiveSchedulingId(order.id)}
                            className="text-xs font-bold text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {isCurrentlyBeingScheduled ? 'Editando' : 'Reprogramar'}
                          </button>
                        )}
                      </div>

                      <div className="space-y-0.5">
                        <p className="text-sm font-bold text-slate-900 leading-snug">
                          {site?.name ?? 'Local'}
                          {site?.storeCode ? ` (${site.storeCode})` : ''}
                        </p>
                        <p className="text-xs text-slate-700 line-clamp-2">{order.title}</p>
                      </div>

                      {formatWorkshopAndStoreTimes(order) && (
                        <p className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-2 py-0.5 tabular-nums">
                          <Clock className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                          <span>{formatWorkshopAndStoreTimes(order)}</span>
                        </p>
                      )}

                      <div className="pt-0.5 space-y-1">
                        <p className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                          <span>Técnicos asignados ({assignedTechs.length}):</span>
                        </p>
                        {assignedTechs.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {assignedTechs.map((tech) => (
                              <span
                                key={tech.id}
                                className="inline-flex items-center px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-900"
                              >
                                {tech.displayName}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-300 text-xs font-semibold text-amber-900">
                            Sin técnicos asignados
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* VIEW 2: WEEKLY OVERVIEW                                                 */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {viewMode === 'semana' && (
        <section
          aria-label="Resumen semanal de agenda multi-obra"
          className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
        >
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Carga semanal multi-obra ({weeklyOverview[0]?.dateIso} al{' '}
                {weeklyOverview[6]?.dateIso})
              </h2>
              <p className="text-xs text-slate-500">
                {weeklyTotals.totalOrders} órdenes programadas · {weeklyTotals.totalUnassigned} sin
                equipo · {weeklyTotals.totalConflicts} conflictos horarios en la semana
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleSelectDate(shiftIsoDateDays(selectedDate, -7))}
                  aria-label="Semana anterior"
                  className="min-h-[38px] px-2.5 bg-white hover:bg-slate-50 text-slate-700 border-r border-slate-200 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="px-3 text-xs font-mono tabular-nums text-slate-700 bg-slate-50/70">
                  {weeklyOverview[0]?.dateIso.slice(5)} · {weeklyOverview[6]?.dateIso.slice(5)}
                </span>
                <button
                  type="button"
                  onClick={() => handleSelectDate(shiftIsoDateDays(selectedDate, 7))}
                  aria-label="Semana siguiente"
                  className="min-h-[38px] px-2.5 bg-white hover:bg-slate-50 text-slate-700 border-l border-slate-200 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('mes')}
                className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
              >
                Ver calendario mensual
              </button>
            </div>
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
                        handleSelectDate(day.dateIso);
                        setViewMode('mes');
                      }}
                      className="min-h-[36px] px-3 py-1 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl whitespace-nowrap cursor-pointer"
                    >
                      Ver técnicos del día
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
                        const assignedTechs = resolveOrderAssignedTechnicians(
                          order,
                          technicianDirectory,
                          crews
                        );
                        const workshopStoreLabel = formatWorkshopAndStoreTimes(order);
                        return (
                          <div
                            key={order.id}
                            className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                                <span className="font-mono font-bold text-slate-900 tabular-nums">
                                  {win.startLabel}–{win.endLabel}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-slate-700">
                                  {order.otFolio ? `OT ${order.otFolio}` : order.code}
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
                              {workshopStoreLabel && (
                                <p className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-2 py-0.5 tabular-nums">
                                  <Clock className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                                  <span>{workshopStoreLabel}</span>
                                </p>
                              )}
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                                  <Users className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                                  Técnicos ({assignedTechs.length}):
                                </span>
                                {assignedTechs.length > 0 ? (
                                  assignedTechs.map((tech) => (
                                    <span
                                      key={tech.id}
                                      className="inline-flex items-center px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-950"
                                    >
                                      {tech.displayName}
                                    </span>
                                  ))
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                                    Sin técnicos asignados
                                  </span>
                                )}
                              </div>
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
                                  onClick={() => setActiveSchedulingId(order.id)}
                                  className="min-h-[36px] px-2.5 py-1 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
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
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* VIEW 3: DAILY CREW & TECHNICIAN TIMELINE                                */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {viewMode === 'dia' && (
        <>
          {/* Conflict Alert Panel (Crew + Individual Technician Overlaps) */}
          {(conflicts.length > 0 || individualTechConflicts.length > 0) && (
            <section
              aria-label="Conflictos horarios detectados"
              className="bg-red-50 border border-red-200 rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-red-800">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-bold">
                  {totalDayConflictCount}{' '}
                  {totalDayConflictCount === 1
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
                          ? 'Operario en dos actividades simultáneas'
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
                          className="min-h-[38px] px-3 py-1.5 bg-white border border-red-300 hover:bg-red-100 text-red-900 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Siguiente hueco libre
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickReassignCrew(conflict.orderId)}
                          className="min-h-[38px] px-3 py-1.5 bg-red-700 hover:bg-red-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Reasignar cuadrilla libre
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {conflicts.length === 0 &&
                  individualTechConflicts.map((tc) => (
                    <div
                      key={tc.id}
                      className="py-3 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-red-900">
                          Técnico asignado en horarios superpuestos
                        </p>
                        <p className="text-xs text-red-800">{tc.message}</p>
                      </div>
                      {canManageSchedule && (
                        <button
                          type="button"
                          onClick={() => setActiveSchedulingId(tc.orderId)}
                          className="min-h-[38px] px-3 py-1.5 bg-red-700 hover:bg-red-800 text-white text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer self-start lg:self-auto"
                        >
                          Ajustar técnicos en calendario
                        </button>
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
                    Trabajos sin técnicos asignados ({unassignedOrders.length})
                  </h2>
                  <span className="text-xs text-slate-500">
                    Asigna técnicos individuales o cuadrilla para integrar al cronograma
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
                            onClick={() => setActiveSchedulingId(order.id)}
                            className="min-h-[40px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold rounded-xl whitespace-nowrap cursor-pointer"
                          >
                            Elegir técnicos
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditor(order)}
                            className="min-h-[40px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl whitespace-nowrap cursor-pointer"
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

          {/* Custom / Individual Technician Teams Block */}
          {customTeamDayOrders.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 bg-blue-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Equipos armados por técnico individual ({customTeamDayOrders.length})
                  </h3>
                  <p className="text-xs text-slate-600">
                    Actividades con técnicos seleccionados uno por uno desde el calendario
                  </p>
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {customTeamDayOrders.map((order) => {
                  const win = getOrderTimeWindow(order);
                  const site = siteMap.get(order.siteId);
                  const assignedTechs = resolveOrderAssignedTechnicians(
                    order,
                    technicianDirectory,
                    crews
                  );
                  const workshopStoreLabel = formatWorkshopAndStoreTimes(order);
                  return (
                    <div
                      key={order.id}
                      className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {win.startLabel}–{win.endLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">
                            {order.otFolio ? `OT ${order.otFolio}` : order.code}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-800">
                            {site?.name ?? 'Local'}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900">{order.title}</p>
                        {workshopStoreLabel && (
                          <p className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-2 py-0.5 tabular-nums">
                            <Clock className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                            <span>{workshopStoreLabel}</span>
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                            <Users className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                            Técnicos asignados ({assignedTechs.length}):
                          </span>
                          {assignedTechs.map((tech) => (
                            <span
                              key={tech.id}
                              className="inline-flex items-center px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-950"
                            >
                              {tech.displayName}
                            </span>
                          ))}
                        </div>
                      </div>
                      {canManageSchedule && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRosterOrderId(order.id)}
                            className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                            Nómina
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveSchedulingId(order.id)}
                            className="min-h-[40px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                          >
                            Reprogramar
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
              <span className="text-xs text-slate-500">
                Validación continua de solapamientos y traslados
              </span>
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
                        <span>
                          Sin trabajos programados en esta fecha. Cuadrilla disponible en todo su
                          turno.
                        </span>
                        <CheckCircle2
                          className="w-4 h-4 text-emerald-600 shrink-0"
                          aria-hidden="true"
                        />
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {crewOrders.map((order) => {
                          const win = getOrderTimeWindow(order);
                          const site = siteMap.get(order.siteId);
                          const orderConflicts = conflictsByOrder.get(order.id) ?? [];
                          const checkIn = activeCheckInByOrder.get(order.id);
                          const assignedTechs = resolveOrderAssignedTechnicians(
                            order,
                            technicianDirectory,
                            crews
                          );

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
                                    <Clock
                                      className="w-3.5 h-3.5 text-blue-700 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {win.startLabel}–{win.endLabel}
                                    </span>
                                  </div>
                                  <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5 whitespace-nowrap">
                                    {order.estimatedDurationMin} min · {order.code}
                                  </p>
                                </div>

                                {/* Job Details */}
                                <div className="min-w-0 space-y-1.5">
                                  <p className="text-sm font-semibold text-slate-900">
                                    {order.title}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                                    <span className="text-slate-700 font-medium">
                                      {site?.name ?? 'Sede'}
                                    </span>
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
                                          {checkIn.checkOutTime
                                            ? `–${checkIn.checkOutTime}`
                                            : ' (activo)'}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                  {formatWorkshopAndStoreTimes(order) && (
                                    <p className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-2 py-0.5 tabular-nums">
                                      <Clock className="w-3 h-3 text-blue-700 shrink-0" aria-hidden="true" />
                                      <span>{formatWorkshopAndStoreTimes(order)}</span>
                                    </p>
                                  )}
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                                      <Users className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                                      Técnicos asignados ({assignedTechs.length}):
                                    </span>
                                    {assignedTechs.length > 0 ? (
                                      assignedTechs.map((tech) => (
                                        <span
                                          key={tech.id}
                                          className="inline-flex items-center px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-950"
                                        >
                                          {tech.displayName}
                                        </span>
                                      ))
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                                        Sin técnicos asignados
                                      </span>
                                    )}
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
                                  <FileText
                                    className="w-3.5 h-3.5 text-blue-700"
                                    aria-hidden="true"
                                  />
                                  Nómina
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenRouteOnMap(crew.id, order.siteId)}
                                  className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                >
                                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                                  Ruta
                                </button>
                                {canManageSchedule && (
                                  <button
                                    type="button"
                                    onClick={() => setActiveSchedulingId(order.id)}
                                    className="min-h-[40px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-xl whitespace-nowrap cursor-pointer"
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

      {/* Reschedule Modal (with individual technician checkboxes) */}
      {editingOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Reprogramar ${editingOrder.code}`}
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-slate-500">{editingOrder.code}</p>
                <h3 className="text-base font-bold text-slate-900">
                  Ajustar horario y técnicos asignados
                </h3>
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
                <span>Hora en tienda</span>
                <input
                  type="time"
                  value={editTime}
                  onChange={(e) => setEditTime(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Hora de taller (opcional)</span>
                <input
                  type="time"
                  value={editWorkshopTime}
                  onChange={(e) => setEditWorkshopTime(e.target.value)}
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

              <div className="sm:col-span-2">
                <PersonnelAssignmentPicker
                  compact
                  crews={crews}
                  users={users}
                  selectedCrewId={editCrewId || null}
                  selectedMemberUids={editMemberUids}
                  onChange={(nextCrewId, nextMemberUids) => {
                    setEditCrewId(nextCrewId ?? '');
                    setEditMemberUids(nextMemberUids);
                  }}
                  label="Cuadrilla y técnicos asignados"
                  selectId="schedule-edit-crew-select"
                />
              </div>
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
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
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
          aria-label="Programar nueva actividad"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateSubmit}
            className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Programar actividad en agenda</h3>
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
                placeholder="Ej. Mantención preventiva cortina patio constructor"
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
              onUpdateSiteAddress={onUpdateSiteAddress}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <OperationCategorySelect
                  label="Operación / Especialidad"
                  value={newCategory}
                  onChange={(nextCat) => {
                    setNewCategory(nextCat);
                    if (nextCat === 'Obras Civiles' && newServiceType === 'preventiva_cortinas') {
                      setNewServiceType('obras_civiles');
                    }
                  }}
                  customCategories={customCategories}
                  onAddCustomCategory={onAddCustomCategory}
                  selectClassName="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 bg-white"
                  labelClassName="text-xs font-medium text-slate-700"
                />
              </div>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Hora de taller (opcional)</span>
                <input
                  type="time"
                  value={newWorkshopTime}
                  onChange={(e) => setNewWorkshopTime(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Hora en tienda ({selectedDate})</span>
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
                <span>Tipo de servicio / planilla</span>
                <select
                  value={newServiceType}
                  onChange={(e) => {
                    const next = e.target.value as ServiceType;
                    setNewServiceType(next);
                    if (next === 'emergencia' && newPriority === 'Normal') {
                      setNewPriority('Urgente');
                    }
                    if (next === 'obras_civiles') {
                      setNewCategory('Obras Civiles');
                    }
                  }}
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

              <div className="sm:col-span-2">
                <PersonnelAssignmentPicker
                  compact
                  crews={crews}
                  users={users}
                  selectedCrewId={newCrewId}
                  selectedMemberUids={newMemberUids}
                  onChange={(nextCrewId, nextMemberUids) => {
                    setNewCrewId(nextCrewId);
                    setNewMemberUids(nextMemberUids);
                  }}
                  label="Cuadrilla y técnicos individuales"
                  selectId="schedule-create-crew-select"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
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
            pushToast(`Nómina de acceso marcada como enviada para ${rosterOrder.code}.`);
          }}
        />
      )}
    </div>
  );
};
