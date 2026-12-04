import type {
  CrewTeam,
  ExpenseRecord,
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
