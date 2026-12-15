import type {
  CrewTeam,
  ExpenseRecord,
  FixedInventoryCategory,
  FixedInventoryCondition,
  FixedInventoryItem,
  InvoiceRecord,
  LatLngPoint,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';

export type MaintenanceAlertState = 'Vencido' | 'Próxima Revisión' | 'Al Día';

export interface MaintenanceAlertResult {
  status: MaintenanceAlertState;
  daysRemaining: number;
}

export interface AutoAssignResult {
  updatedOrders: WorkOrder[];
  updatedCrews: CrewTeam[];
  assignedCount: number;
}

export interface ToolRiskItem {
  toolId: string;
  qrCode: string;
  toolName: string;
  reason: 'Plazo vencido' | 'Obra finalizada sin retorno';
  hoursOverdue: number;
}

export interface FinancialSummary {
  totalBilled: number;
  totalCollected: number;
  totalPending: number;
  totalExpenses: number;
  netMargin: number;
  lowStockCount: number;
  inventoryValue: number;
}

export function haversineDistanceKm(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function estimateDriveMinutes(distanceKm: number): number {
  // Urban commercial dispatch average ~28 km/h + 5 min staging
  return Math.max(6, Math.round((distanceKm / 28) * 60 + 5));
}

export function computeMaintenanceStatus(
  nextInspectionDate: string,
  referenceDateIso: string,
  warningWindowDays = 15
): MaintenanceAlertResult {
  const target = new Date(`${nextInspectionDate}T00:00:00Z`);
  const ref = new Date(`${referenceDateIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(target.getTime()) || Number.isNaN(ref.getTime())) {
    return { status: 'Al Día', daysRemaining: 30 };
  }
  const diffMs = target.getTime() - ref.getTime();
  const daysRemaining = Math.round(diffMs / 86_400_000);

  if (daysRemaining < 0) {
    return { status: 'Vencido', daysRemaining };
  }
  if (daysRemaining <= warningWindowDays) {
    return { status: 'Próxima Revisión', daysRemaining };
  }
  return { status: 'Al Día', daysRemaining };
}

export function addDaysToIsoDate(dateIso: string, days: number): string {
  const base = new Date(`${dateIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return dateIso;
  }
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

const PRIORITY_RANK: Record<WorkOrder['priority'], number> = {
  Urgente: 0,
  Alta: 1,
  Normal: 2,
};

export function autoAssignCrews(
  workOrders: WorkOrder[],
  crews: CrewTeam[],
  sites: SiteLocation[]
): AutoAssignResult {
  const siteById: Record<string, SiteLocation> = {};
  for (const s of sites) {
    siteById[s.id] = s;
  }

  const activeLoadByCrew: Record<string, number> = {};
  for (const c of crews) {
    activeLoadByCrew[c.id] = 0;
  }
  for (const wo of workOrders) {
    if (wo.assignedCrewId && wo.status !== 'Completada') {
      activeLoadByCrew[wo.assignedCrewId] = (activeLoadByCrew[wo.assignedCrewId] ?? 0) + 1;
    }
  }

  const candidateCrews = crews.filter((c) => c.status !== 'Descanso');
  if (candidateCrews.length === 0) {
    return { updatedOrders: workOrders, updatedCrews: crews, assignedCount: 0 };
  }

  const unassignedIndices = workOrders
    .map((wo, idx) => ({ wo, idx }))
    .filter(({ wo }) => !wo.assignedCrewId && wo.status !== 'Completada')
    .sort((a, b) => PRIORITY_RANK[a.wo.priority] - PRIORITY_RANK[b.wo.priority]);

  if (unassignedIndices.length === 0) {
    return { updatedOrders: workOrders, updatedCrews: crews, assignedCount: 0 };
  }

  const nextOrders = workOrders.map((wo) => ({ ...wo }));
  const assignedCrewIds: Record<string, boolean> = {};
  let assignedCount = 0;

  for (const { wo, idx } of unassignedIndices) {
    const site = siteById[wo.siteId];
    let bestCrew: CrewTeam | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    let bestEta = 20;

    for (const crew of candidateCrews) {
      const hasSpecialty = crew.specialties.includes(wo.category);
      const distanceKm = site ? haversineDistanceKm(crew.currentPosition, site.position) : 5;
      const load = activeLoadByCrew[crew.id] ?? 0;
      const availabilityPenalty = crew.status === 'Disponible' ? 0 : 8;
      const specialtyPenalty = hasSpecialty ? 0 : 18;
      // Lower score wins: balances specialty match, active workload, availability, and distance
      const score = specialtyPenalty + availabilityPenalty + load * 6 + distanceKm * 1.4;

      if (score < bestScore) {
        bestScore = score;
        bestCrew = crew;
        bestEta = estimateDriveMinutes(distanceKm);
      }
    }

    if (bestCrew) {
      nextOrders[idx] = {
        ...nextOrders[idx],
        assignedCrewId: bestCrew.id,
        assignmentMode: 'Automática',
        status: nextOrders[idx].priority === 'Urgente' ? 'En Camino' : nextOrders[idx].status,
        estimatedArrivalMin: bestEta,
      };
      activeLoadByCrew[bestCrew.id] = (activeLoadByCrew[bestCrew.id] ?? 0) + 1;
      assignedCrewIds[bestCrew.id] = true;
      assignedCount += 1;
    }
  }

  const nextCrews = crews.map((crew) => {
    if (assignedCrewIds[crew.id] && crew.status === 'Disponible') {
      return { ...crew, status: 'En Ruta' as const };
    }
    return crew;
  });

  return {
    updatedOrders: nextOrders,
    updatedCrews: nextCrews,
    assignedCount,
  };
}

export function detectToolReturnRisks(
  tools: WorkshopTool[],
  workOrders: WorkOrder[],
  nowIso: string
): ToolRiskItem[] {
  const orderById: Record<string, WorkOrder> = {};
  for (const wo of workOrders) {
    orderById[wo.id] = wo;
  }

  const nowMs = new Date(nowIso).getTime();
  const risks: ToolRiskItem[] = [];

  for (const tool of tools) {
    if (tool.status !== 'En Obra') continue;

    const linkedOrder = tool.assignedWorkOrderId ? orderById[tool.assignedWorkOrderId] : undefined;
    if (linkedOrder && linkedOrder.status === 'Completada') {
      const completedMs = linkedOrder.completedAt ? new Date(linkedOrder.completedAt).getTime() : nowMs;
      const hoursOverdue = Math.max(1, Math.round((nowMs - completedMs) / 3_600_000));
      risks.push({
        toolId: tool.id,
        qrCode: tool.qrCode,
        toolName: tool.name,
        reason: 'Obra finalizada sin retorno',
        hoursOverdue,
      });
      continue;
    }

    if (tool.expectedReturnAt) {
      const dueMs = new Date(tool.expectedReturnAt).getTime();
      if (!Number.isNaN(dueMs) && nowMs > dueMs) {
        const hoursOverdue = Math.max(1, Math.round((nowMs - dueMs) / 3_600_000));
        risks.push({
          toolId: tool.id,
          qrCode: tool.qrCode,
          toolName: tool.name,
          reason: 'Plazo vencido',
          hoursOverdue,
        });
      }
    }
  }

  return risks.sort((a, b) => b.hoursOverdue - a.hoursOverdue);
}

export interface ToolTransitionParams {
  qrCode: string;
  mode: 'checkout' | 'checkin';
  timestampIso: string;
  crewId?: string;
  crewName: string;
  workOrderId?: string;
  siteName: string;
  expectedReturnAt?: string;
  condition?: 'Óptimo' | 'Desgaste Normal' | 'Requiere Revisión';
  notes?: string;
}

export function processToolQrTransition(
  tools: WorkshopTool[],
  params: ToolTransitionParams
): { updatedTools: WorkshopTool[]; matchedTool: WorkshopTool | null; error?: string } {
  const normalized = params.qrCode.trim().toUpperCase();
  const idx = tools.findIndex((t) => t.qrCode.toUpperCase() === normalized);
  if (idx === -1) {
    return {
      updatedTools: tools,
      matchedTool: null,
      error: `No se encontró ninguna herramienta con el código QR "${params.qrCode}".`,
    };
  }

  const target = tools[idx];
  const condition = params.condition ?? target.lastCondition;

  if (params.mode === 'checkout') {
    if (target.status === 'En Obra') {
      return {
        updatedTools: tools,
        matchedTool: target,
        error: `La herramienta ${target.qrCode} ya figura asignada en obra.`,
      };
    }
    const updated: WorkshopTool = {
      ...target,
      status: 'En Obra',
      assignedCrewId: params.crewId ?? null,
      assignedWorkOrderId: params.workOrderId ?? null,
      assignedSiteName: params.siteName,
      checkedOutAt: params.timestampIso,
      expectedReturnAt: params.expectedReturnAt,
      lastCondition: condition,
      custodyHistory: [
        {
          id: `evt-${Date.now()}`,
          timestamp: params.timestampIso,
          action: 'Salida a Obra',
          crewName: params.crewName,
          siteName: params.siteName,
          condition,
          notes: params.notes,
        },
        ...target.custodyHistory,
      ],
    };
    const next = [...tools];
    next[idx] = updated;
    return { updatedTools: next, matchedTool: updated };
  }

  // check-in back to workshop
  const updated: WorkshopTool = {
    ...target,
    status: condition === 'Requiere Revisión' ? 'Mantenimiento' : 'En Taller',
    assignedCrewId: null,
    assignedWorkOrderId: null,
    assignedSiteName: undefined,
    checkedOutAt: undefined,
    expectedReturnAt: undefined,
    lastCondition: condition,
    custodyHistory: [
      {
        id: `evt-${Date.now()}`,
        timestamp: params.timestampIso,
        action: 'Retorno a Taller',
        crewName: params.crewName,
        siteName: params.siteName || 'Taller Central',
        condition,
        notes: params.notes,
      },
      ...target.custodyHistory,
    ],
  };
  const next = [...tools];
  next[idx] = updated;
  return { updatedTools: next, matchedTool: updated };
}

export function calculateInvoiceTotals(invoice: InvoiceRecord): {
  subtotal: number;
  tax: number;
  total: number;
} {
  const subtotal = invoice.items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0);
  const tax = Math.round(subtotal * invoice.taxRate * 100) / 100;
  const total = Math.round((subtotal + tax) * 100) / 100;
  return { subtotal, tax, total };
}

export function calculateFinancialSummary(
  invoices: InvoiceRecord[],
  expenses: ExpenseRecord[],
  spareParts: SparePartItem[]
): FinancialSummary {
  let totalBilled = 0;
  let totalCollected = 0;
  let totalPending = 0;

  for (const inv of invoices) {
    const { total } = calculateInvoiceTotals(inv);
    if (inv.status !== 'Borrador') {
      totalBilled += total;
    }
    if (inv.status === 'Pagada') {
      totalCollected += total;
    } else if (inv.status === 'Emitida' || inv.status === 'Vencida') {
      totalPending += total;
    }
  }

  const totalExpenses = expenses.reduce((sum, e) => sum + e.amount, 0);
  const netMargin = Math.round((totalCollected - totalExpenses) * 100) / 100;
  const lowStockCount = spareParts.filter((p) => p.quantity <= p.minStock).length;
  const inventoryValue = spareParts.reduce((sum, p) => sum + p.quantity * p.unitCost, 0);

  return {
    totalBilled: Math.round(totalBilled * 100) / 100,
    totalCollected: Math.round(totalCollected * 100) / 100,
    totalPending: Math.round(totalPending * 100) / 100,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    netMargin,
    lowStockCount,
    inventoryValue: Math.round(inventoryValue * 100) / 100,
  };
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function getStoreAssetAlerts(
  assets: SiteAsset[],
  referenceDateIso: string
): { overdue: number; upcoming: number; ok: number } {
  let overdue = 0;
  let upcoming = 0;
  let ok = 0;
  for (const asset of assets) {
    const res = computeMaintenanceStatus(asset.nextInspectionDate, referenceDateIso);
    if (res.status === 'Vencido') overdue += 1;
    else if (res.status === 'Próxima Revisión') upcoming += 1;
    else ok += 1;
  }
  return { overdue, upcoming, ok };
}

export function generatePermitReportText(
  order: WorkOrder,
  site?: SiteLocation,
  crew?: CrewTeam
): string {
  const checkedItems = order.permit.checklist
    .map((item) => `[${item.checked ? 'X' : ' '}] ${item.label}`)
    .join('\n');

  return [
    '====================================================',
    'VIGIAOPS — INFORME DE PERMISO DE TRABAJO EN OBRA',
    '====================================================',
    `Permiso N°: ${order.permit.permitNumber}`,
    `Estado: ${order.permit.status}`,
    `Orden de Trabajo: ${order.code} — ${order.title}`,
    `Categoría: ${order.category} | Prioridad: ${order.priority}`,
    `Local / Obra: ${site ? `${site.name} (${site.venueType})` : order.siteId}`,
    `Dirección: ${site ? site.address : 'N/A'}`,
    `Supervisor del Local: ${order.permit.siteSupervisor}`,
    `Ventana Horaria Autorizada: ${order.permit.scheduledWindow}`,
    `Cuadrilla Asignada: ${crew ? `${crew.name} — Líder: ${crew.leadName} (${crew.vehiclePlate})` : 'Por asignar'}`,
    `Tipos de Riesgo / Trabajo: ${order.permit.workTypeTags.join(', ')}`,
    '----------------------------------------------------',
    'LISTA DE VERIFICACIÓN DE SEGURIDAD:',
    checkedItems,
    '----------------------------------------------------',
    `Observaciones: ${order.permit.notes || 'Sin observaciones adicionales.'}`,
    `Aprobado el: ${order.permit.approvedAt || 'Pendiente de autorización'}`,
    '====================================================',
  ].join('\n');
}

export type DailyRouteOrderStrategy = 'horario' | 'cercania';

export interface DailyRouteStop {
  stopNumber: number;
  workOrder: WorkOrder;
  site: SiteLocation;
  legDistanceKm: number;
  legDriveMin: number;
  cumulativeDriveMin: number;
  scheduledEndTime: string;
}

export interface DailyCrewRoutePlan {
  crew: CrewTeam | null;
  dateIso: string;
  origin: LatLngPoint;
  originLabel: string;
  orderStrategy: DailyRouteOrderStrategy;
  includeCompleted: boolean;
  stops: DailyRouteStop[];
  intermediateWaypoints: LatLngPoint[];
  destination: LatLngPoint | null;
  totalDistanceKm: number;
  totalDriveMinutes: number;
  totalServiceMinutes: number;
}

function parseClockMinutesSafe(timeStr: string): number {
  const [hRaw, mRaw] = timeStr.split(':');
  const h = Number.parseInt(hRaw ?? '', 10);
  const m = Number.parseInt(mRaw ?? '', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60;
  return h * 60 + m;
}

function formatClockMinutesSafe(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function buildDailyCrewRoutePlan(params: {
  crew: CrewTeam | null;
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  dateIso: string;
  originFallback: LatLngPoint;
  originFallbackLabel?: string;
  includeCompleted?: boolean;
  orderStrategy?: DailyRouteOrderStrategy;
}): DailyCrewRoutePlan {
  const {
    crew,
    workOrders,
    sites,
    dateIso,
    originFallback,
    originFallbackLabel = 'Taller Central',
    includeCompleted = false,
    orderStrategy = 'horario',
  } = params;

  const origin = crew?.currentPosition ?? originFallback;
  const originLabel = crew
    ? `${crew.name} (${crew.vehiclePlate})`
    : originFallbackLabel;

  if (!crew) {
    return {
      crew: null,
      dateIso,
      origin,
      originLabel,
      orderStrategy,
      includeCompleted,
      stops: [],
      intermediateWaypoints: [],
      destination: null,
      totalDistanceKm: 0,
      totalDriveMinutes: 0,
      totalServiceMinutes: 0,
    };
  }

  const siteById: Record<string, SiteLocation> = {};
  for (const site of sites) {
    siteById[site.id] = site;
  }

  const eligible = workOrders
    .filter((wo) => {
      if (wo.assignedCrewId !== crew.id) return false;
      if (wo.scheduledDate !== dateIso) return false;
      if (!includeCompleted && wo.status === 'Completada') return false;
      return Boolean(siteById[wo.siteId]);
    })
    .map((wo) => ({ workOrder: wo, site: siteById[wo.siteId] }));

  let ordered: Array<{ workOrder: WorkOrder; site: SiteLocation }> = [];

  if (orderStrategy === 'cercania' && eligible.length > 1) {
    // Nearest-neighbor greedy ordering starting from crew's current position
    const remaining = [...eligible].sort((a, b) => {
      const timeDiff =
        parseClockMinutesSafe(a.workOrder.scheduledTime) -
        parseClockMinutesSafe(b.workOrder.scheduledTime);
      if (timeDiff !== 0) return timeDiff;
      return PRIORITY_RANK[a.workOrder.priority] - PRIORITY_RANK[b.workOrder.priority];
    });
    let cursor = origin;
    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < remaining.length; i += 1) {
        const dist = haversineDistanceKm(cursor, remaining[i].site.position);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      const [picked] = remaining.splice(bestIdx, 1);
      ordered.push(picked);
      cursor = picked.site.position;
    }
  } else {
    ordered = [...eligible].sort((a, b) => {
      const timeDiff =
        parseClockMinutesSafe(a.workOrder.scheduledTime) -
        parseClockMinutesSafe(b.workOrder.scheduledTime);
      if (timeDiff !== 0) return timeDiff;
      const prioDiff =
        PRIORITY_RANK[a.workOrder.priority] - PRIORITY_RANK[b.workOrder.priority];
      if (prioDiff !== 0) return prioDiff;
      return a.workOrder.code.localeCompare(b.workOrder.code);
    });
  }

  const stops: DailyRouteStop[] = [];
  let prevPoint = origin;
  let totalDistanceKm = 0;
  let totalDriveMinutes = 0;
  let totalServiceMinutes = 0;

  for (let i = 0; i < ordered.length; i += 1) {
    const { workOrder, site } = ordered[i];
    const legKmRaw = haversineDistanceKm(prevPoint, site.position);
    const legDistanceKm = Math.round(legKmRaw * 10) / 10;
    const legDriveMin = legKmRaw < 0.05 ? 0 : estimateDriveMinutes(legKmRaw);

    totalDistanceKm = Math.round((totalDistanceKm + legKmRaw) * 10) / 10;
    totalDriveMinutes += legDriveMin;
    totalServiceMinutes += Math.max(0, workOrder.estimatedDurationMin);

    const startMin = parseClockMinutesSafe(workOrder.scheduledTime);
    const scheduledEndTime = formatClockMinutesSafe(startMin + workOrder.estimatedDurationMin);

    stops.push({
      stopNumber: i + 1,
      workOrder,
      site,
      legDistanceKm,
      legDriveMin,
      cumulativeDriveMin: totalDriveMinutes,
      scheduledEndTime,
    });

    prevPoint = site.position;
  }

  const intermediateWaypoints =
    stops.length >= 2 ? stops.slice(0, -1).map((s) => s.site.position) : [];
  const destination = stops.length > 0 ? stops[stops.length - 1].site.position : null;

  return {
    crew,
    dateIso,
    origin,
    originLabel,
    orderStrategy,
    includeCompleted,
    stops,
    intermediateWaypoints,
    destination,
    totalDistanceKm,
    totalDriveMinutes,
    totalServiceMinutes,
  };
}

export function buildGoogleMapsMultiStopUrl(
  origin: LatLngPoint | null,
  stopPoints: LatLngPoint[]
): string {
  if (!origin || stopPoints.length === 0) return '#';
  const formatPoint = (pt: LatLngPoint) => `${pt.lat},${pt.lng}`;
  const destination = stopPoints[stopPoints.length - 1];
  const base = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
    formatPoint(origin)
  )}&destination=${encodeURIComponent(formatPoint(destination))}&travelmode=driving`;

  if (stopPoints.length === 1) {
    return base;
  }

  const waypoints = stopPoints
    .slice(0, -1)
    .map(formatPoint)
    .join('|');
  return `${base}&waypoints=${encodeURIComponent(waypoints)}`;
}

export function getCrewScheduledDatesSummary(
  workOrders: WorkOrder[],
  crewId: string | null | undefined,
  includeCompleted = true
): Array<{ dateIso: string; count: number; pendingCount: number }> {
  if (!crewId) return [];
  const countsByDate: Record<string, { count: number; pendingCount: number }> = {};

  for (const wo of workOrders) {
    if (wo.assignedCrewId !== crewId) continue;
    if (!includeCompleted && wo.status === 'Completada') continue;
    const entry = countsByDate[wo.scheduledDate] ?? { count: 0, pendingCount: 0 };
    entry.count += 1;
    if (wo.status !== 'Completada') {
      entry.pendingCount += 1;
    }
    countsByDate[wo.scheduledDate] = entry;
  }

  return Object.entries(countsByDate)
    .map(([dateIso, stats]) => ({ dateIso, ...stats }))
    .sort((a, b) => a.dateIso.localeCompare(b.dateIso));
}

// ─── Operario Tool Custody & Fixed Kit Inventory ────────────────────────────

const VALID_FIXED_CATEGORIES = new Set<FixedInventoryCategory>([
  'Herramienta Manual',
  'Herramienta Eléctrica',
  'EPP y Seguridad',
  'Medición',
  'Insumo Base',
]);

const VALID_FIXED_CONDITIONS = new Set<FixedInventoryCondition>([
  'Operativo',
  'Desgaste',
  'Reposición Requerida',
]);

export interface OperarioPendingToolInfo {
  tool: WorkshopTool;
  linkedOrderCode: string | null;
  linkedOrderCompleted: boolean;
  isForTargetOrder: boolean;
  isOverdue: boolean;
  hoursOverdue: number;
  alertReason: 'Obra finalizada sin retorno' | 'Plazo vencido' | 'Pendiente de retorno en obra';
}

export interface OperarioToolsCustodySummary {
  allPending: OperarioPendingToolInfo[];
  orderSpecific: OperarioPendingToolInfo[];
  crewGeneral: OperarioPendingToolInfo[];
  overdueCount: number;
  completedOrderPendingCount: number;
}

export function getOperarioCrewPendingTools(
  tools: WorkshopTool[],
  workOrders: WorkOrder[],
  crewId: string | null | undefined,
  nowIso: string,
  targetWorkOrderId?: string | null
): OperarioToolsCustodySummary {
  const orderById = new Map(workOrders.map((wo) => [wo.id, wo]));
  const scopedOrderIds = new Set(workOrders.map((wo) => wo.id));
  const nowMs = new Date(nowIso).getTime();

  const allPending: OperarioPendingToolInfo[] = [];

  for (const tool of tools) {
    if (tool.status !== 'En Obra') continue;

    const belongsToCrew = Boolean(crewId && tool.assignedCrewId === crewId);
    const belongsToScopedOrder = Boolean(
      tool.assignedWorkOrderId && scopedOrderIds.has(tool.assignedWorkOrderId)
    );
    if (!belongsToCrew && !belongsToScopedOrder) continue;

    const linkedOrder = tool.assignedWorkOrderId
      ? orderById.get(tool.assignedWorkOrderId)
      : undefined;
    const linkedOrderCompleted = linkedOrder?.status === 'Completada';

    let isOverdue = false;
    let hoursOverdue = 0;

    if (linkedOrderCompleted) {
      isOverdue = true;
      const completedMs = linkedOrder?.completedAt
        ? new Date(linkedOrder.completedAt).getTime()
        : nowMs;
      hoursOverdue = Number.isNaN(completedMs)
        ? 1
        : Math.max(1, Math.round((nowMs - completedMs) / 3_600_000));
    } else if (tool.expectedReturnAt) {
      const dueMs = new Date(tool.expectedReturnAt).getTime();
      if (!Number.isNaN(dueMs) && !Number.isNaN(nowMs) && nowMs > dueMs) {
        isOverdue = true;
        hoursOverdue = Math.max(1, Math.round((nowMs - dueMs) / 3_600_000));
      }
    }

    const alertReason: OperarioPendingToolInfo['alertReason'] = linkedOrderCompleted
      ? 'Obra finalizada sin retorno'
      : isOverdue
      ? 'Plazo vencido'
      : 'Pendiente de retorno en obra';

    allPending.push({
      tool,
      linkedOrderCode: linkedOrder?.code ?? null,
      linkedOrderCompleted,
      isForTargetOrder: Boolean(
        targetWorkOrderId && tool.assignedWorkOrderId === targetWorkOrderId
      ),
      isOverdue,
      hoursOverdue,
      alertReason,
    });
  }

  allPending.sort((a, b) => {
    if (a.isForTargetOrder !== b.isForTargetOrder) return a.isForTargetOrder ? -1 : 1;
    if (a.linkedOrderCompleted !== b.linkedOrderCompleted) return a.linkedOrderCompleted ? -1 : 1;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    return b.hoursOverdue - a.hoursOverdue;
  });

  const orderSpecific = allPending.filter((item) => item.isForTargetOrder);
  const crewGeneral = allPending.filter((item) => !item.isForTargetOrder);

  return {
    allPending,
    orderSpecific,
    crewGeneral,
    overdueCount: allPending.filter((item) => item.isOverdue).length,
    completedOrderPendingCount: allPending.filter((item) => item.linkedOrderCompleted).length,
  };
}

export function sanitizeFixedInventoryItems(
  items: FixedInventoryItem[] | undefined | null
): FixedInventoryItem[] {
  if (!Array.isArray(items)) return [];

  const sanitized: FixedInventoryItem[] = [];
  for (let i = 0; i < items.length && sanitized.length < 40; i++) {
    const raw = items[i];
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name ?? '').trim().slice(0, 120);
    if (!name) continue;

    const id =
      String(raw.id ?? '')
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 64) || `fix-${i + 1}`;
    const code = raw.code !== undefined ? String(raw.code).trim().slice(0, 40) : '';
    const notes = raw.notes !== undefined ? String(raw.notes).trim().slice(0, 200) : '';
    const category: FixedInventoryCategory = VALID_FIXED_CATEGORIES.has(raw.category)
      ? raw.category
      : 'Herramienta Manual';
    const condition: FixedInventoryCondition = VALID_FIXED_CONDITIONS.has(raw.condition)
      ? raw.condition
      : 'Operativo';
    const quantityNum = Number(raw.quantity);
    const quantity = Number.isFinite(quantityNum)
      ? Math.max(1, Math.min(999, Math.round(quantityNum)))
      : 1;
    const rawDate = String(raw.assignedAt ?? '').trim().slice(0, 10);
    const assignedAt = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '2026-12-03';

    const cleanItem: FixedInventoryItem = {
      id,
      name,
      category,
      quantity,
      condition,
      assignedAt,
    };
    if (code) cleanItem.code = code;
    if (notes) cleanItem.notes = notes;

    sanitized.push(cleanItem);
  }

  return sanitized;
}

export function summarizeFixedInventory(items: FixedInventoryItem[] | undefined | null): {
  distinctItems: number;
  totalUnits: number;
  attentionCount: number;
  wearCount: number;
} {
  const safe = sanitizeFixedInventoryItems(items);
  let totalUnits = 0;
  let attentionCount = 0;
  let wearCount = 0;

  for (const item of safe) {
    totalUnits += item.quantity;
    if (item.condition === 'Reposición Requerida') attentionCount += 1;
    else if (item.condition === 'Desgaste') wearCount += 1;
  }

  return {
    distinctItems: safe.length,
    totalUnits,
    attentionCount,
    wearCount,
  };
}


