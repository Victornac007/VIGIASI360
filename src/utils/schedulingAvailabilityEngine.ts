import type {
  AssetCategory,
  CrewTeam,
  SiteLocation,
  UserProfile,
  UserRole,
  WorkOrder,
} from '../types/logistics';
import {
  detectScheduleConflicts,
  formatMinutesToTime,
  getOrderTimeWindow,
  parseTimeToMinutes,
} from './governanceEngine';

export interface TechnicianDirectoryEntry {
  id: string;
  displayName: string;
  role: UserRole;
  jobTitle?: string;
  crewId: string;
  crewName: string;
  shiftStart: string;
  shiftEnd: string;
  specialties: AssetCategory[];
  isOnRest: boolean;
  isRegisteredUser: boolean;
}

export interface TechnicianCommitment {
  orderId: string;
  code: string;
  otFolio?: string;
  purchaseOrderNumber?: string;
  title: string;
  siteName: string;
  siteCode?: string;
  startMin: number;
  endMin: number;
  startLabel: string;
  endLabel: string;
  status: WorkOrder['status'];
}

export type TechnicianAvailabilityStatus =
  | 'libre_dia'
  | 'libre_franja'
  | 'ocupado_franja'
  | 'fuera_turno';

export interface TechnicianDayAvailability {
  technician: TechnicianDirectoryEntry;
  status: TechnicianAvailabilityStatus;
  isAvailableForSlot: boolean;
  commitments: TechnicianCommitment[];
  conflictingCommitments: TechnicianCommitment[];
  totalMinutesBooked: number;
  nextFreeWindowLabel: string | null;
}

export type DayOccupancyLevel = 'libre' | 'disponible' | 'alta' | 'completo';

export interface MonthlyCalendarCell {
  dateIso: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  ordersCount: number;
  unassignedCount: number;
  busyTechniciansCount: number;
  freeTechniciansCount: number;
  totalTechniciansCount: number;
  conflictCount: number;
  occupancyLevel: DayOccupancyLevel;
  orders: WorkOrder[];
}

export interface IndividualTechnicianConflict {
  id: string;
  technicianId: string;
  technicianName: string;
  orderId: string;
  relatedOrderId: string;
  message: string;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isWorkOrderScheduled(order: Pick<WorkOrder, 'scheduledDate'>): boolean {
  return typeof order.scheduledDate === 'string' && ISO_DATE_RE.test(order.scheduledDate.trim());
}

function normalizeNameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function buildSyntheticMemberId(crewId: string, memberName: string): string {
  const slug = normalizeNameKey(memberName)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `tech_${crewId}_${slug || 'miembro'}`;
}

/**
 * Builds a unified, deduplicated list of assignable field technicians combining
 * active UserProfiles (operarios/supervisores) and CrewTeam rosters.
 */
export function buildTechnicianDirectory(
  users: UserProfile[],
  crews: CrewTeam[]
): TechnicianDirectoryEntry[] {
  const crewById = new Map(crews.map((c) => [c.id, c]));
  const entries: TechnicianDirectoryEntry[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  // 1. Registered company users with operational roles (operario & supervisor)
  for (const u of users) {
    if (u.status !== 'activo') continue;
    if (u.role !== 'operario' && u.role !== 'supervisor') continue;

    const crew = u.crewId ? crewById.get(u.crewId) : undefined;
    const entry: TechnicianDirectoryEntry = {
      id: u.uid,
      displayName: u.displayName.trim(),
      role: u.role,
      jobTitle: u.jobTitle,
      crewId: crew?.id ?? '',
      crewName: crew?.name ?? (u.role === 'supervisor' ? 'Supervisión Terreno' : 'Sin cuadrilla fija'),
      shiftStart: u.shiftStart || crew?.shiftStart || '08:00',
      shiftEnd: u.shiftEnd || crew?.shiftEnd || '18:00',
      specialties:
        u.specialties && u.specialties.length > 0 ? u.specialties : (crew?.specialties ?? []),
      isOnRest: crew?.status === 'Descanso',
      isRegisteredUser: true,
    };

    entries.push(entry);
    seenIds.add(entry.id);
    seenNames.add(normalizeNameKey(entry.displayName));
  }

  // 2. Crew roster members not yet matched to a UserProfile
  for (const crew of crews) {
    const uids = crew.memberUids ?? [];
    crew.members.forEach((rawName, idx) => {
      const cleanName = rawName.trim();
      if (!cleanName) return;
      const nameKey = normalizeNameKey(cleanName);
      const pairedUid = uids[idx]?.trim();
      if ((pairedUid && seenIds.has(pairedUid)) || seenNames.has(nameKey)) {
        return;
      }

      const id = pairedUid || buildSyntheticMemberId(crew.id, cleanName);
      if (seenIds.has(id)) return;

      entries.push({
        id,
        displayName: cleanName,
        role: 'operario',
        jobTitle: crew.leadName.trim().toLowerCase() === cleanName.toLowerCase()
          ? 'Técnico Líder'
          : 'Técnico de Terreno',
        crewId: crew.id,
        crewName: crew.name,
        shiftStart: crew.shiftStart || '08:00',
        shiftEnd: crew.shiftEnd || '18:00',
        specialties: crew.specialties ?? [],
        isOnRest: crew.status === 'Descanso',
        isRegisteredUser: Boolean(pairedUid),
      });

      seenIds.add(id);
      seenNames.add(nameKey);
    });
  }

  return entries.sort((a, b) => {
    const crewDiff = a.crewName.localeCompare(b.crewName, 'es');
    if (crewDiff !== 0) return crewDiff;
    return a.displayName.localeCompare(b.displayName, 'es');
  });
}

/**
 * Resolves the exact list of technicians assigned to a WorkOrder.
 * Prioritizes explicit `assignedMemberUids`; falls back to members of `assignedCrewId`.
 */
export function resolveOrderAssignedTechnicians(
  order: Pick<WorkOrder, 'assignedCrewId' | 'assignedMemberUids'>,
  directory: TechnicianDirectoryEntry[],
  crews: CrewTeam[]
): TechnicianDirectoryEntry[] {
  const byId = new Map(directory.map((t) => [t.id, t]));
  const byName = new Map(directory.map((t) => [normalizeNameKey(t.displayName), t]));

  if (order.assignedMemberUids && order.assignedMemberUids.length > 0) {
    const resolved: TechnicianDirectoryEntry[] = [];
    const seen = new Set<string>();
    for (const uid of order.assignedMemberUids) {
      if (!uid || seen.has(uid)) continue;
      seen.add(uid);
      const found = byId.get(uid);
      if (found) {
        resolved.push(found);
      } else {
        resolved.push({
          id: uid,
          displayName: uid,
          role: 'operario',
          crewId: order.assignedCrewId ?? '',
          crewName: 'Técnico asignado',
          shiftStart: '08:00',
          shiftEnd: '18:00',
          specialties: [],
          isOnRest: false,
          isRegisteredUser: false,
        });
      }
    }
    return resolved;
  }

  if (order.assignedCrewId) {
    const crew = crews.find((c) => c.id === order.assignedCrewId);
    if (!crew) return [];
    const matched: TechnicianDirectoryEntry[] = [];
    const seen = new Set<string>();

    for (const uid of crew.memberUids ?? []) {
      const entry = byId.get(uid);
      if (entry && !seen.has(entry.id)) {
        seen.add(entry.id);
        matched.push(entry);
      }
    }

    for (const memberName of crew.members) {
      const entry = byName.get(normalizeNameKey(memberName));
      if (entry && !seen.has(entry.id)) {
        seen.add(entry.id);
        matched.push(entry);
      }
    }

    for (const entry of directory) {
      if (entry.crewId === crew.id && !seen.has(entry.id)) {
        seen.add(entry.id);
        matched.push(entry);
      }
    }

    return matched;
  }

  return [];
}

export function getOrderAssignedTechnicianIds(
  order: Pick<WorkOrder, 'assignedCrewId' | 'assignedMemberUids'>,
  directory: TechnicianDirectoryEntry[],
  crews: CrewTeam[]
): string[] {
  return resolveOrderAssignedTechnicians(order, directory, crews).map((t) => t.id);
}

export function hasAnyAssignedPersonnel(
  order: Pick<WorkOrder, 'assignedCrewId' | 'assignedMemberUids'>
): boolean {
  return Boolean(
    order.assignedCrewId || (order.assignedMemberUids && order.assignedMemberUids.length > 0)
  );
}

function findNextFreeTimeForTechnician(
  tech: TechnicianDirectoryEntry,
  commitments: TechnicianCommitment[],
  durationMin: number
): string | null {
  const shiftStart = parseTimeToMinutes(tech.shiftStart);
  const shiftEnd = parseTimeToMinutes(tech.shiftEnd);
  const dur = Math.max(15, durationMin || 60);

  for (let candidate = shiftStart; candidate + dur <= shiftEnd; candidate += 30) {
    const candidateEnd = candidate + dur;
    const overlaps = commitments.some((c) => candidate < c.endMin && candidateEnd > c.startMin);
    if (!overlaps) {
      return `${formatMinutesToTime(candidate)}–${formatMinutesToTime(candidateEnd)}`;
    }
  }
  return null;
}

/**
 * Evaluates every technician's availability on a specific date and time slot.
 */
export function evaluateTechnicianDayAvailability(params: {
  dateIso: string;
  startTime: string;
  durationMin: number;
  excludeOrderId?: string;
  workOrders: WorkOrder[];
  directory: TechnicianDirectoryEntry[];
  crews: CrewTeam[];
  sites: SiteLocation[];
}): TechnicianDayAvailability[] {
  const {
    dateIso,
    startTime,
    durationMin,
    excludeOrderId,
    workOrders,
    directory,
    crews,
    sites,
  } = params;

  const siteById = new Map(sites.map((s) => [s.id, s]));
  const slotWin = getOrderTimeWindow({
    scheduledTime: startTime || '09:00',
    estimatedDurationMin: durationMin || 90,
  });

  const commitmentsByTechId = new Map<string, TechnicianCommitment[]>();

  const activeDayOrders = workOrders.filter(
    (wo) =>
      isWorkOrderScheduled(wo) &&
      wo.scheduledDate === dateIso &&
      wo.id !== excludeOrderId &&
      wo.status !== 'Completada'
  );

  for (const order of activeDayOrders) {
    const techIds = getOrderAssignedTechnicianIds(order, directory, crews);
    if (techIds.length === 0) continue;
    const win = getOrderTimeWindow(order);
    const site = siteById.get(order.siteId);
    const commitment: TechnicianCommitment = {
      orderId: order.id,
      code: order.code,
      otFolio: order.otFolio,
      purchaseOrderNumber: order.purchaseOrderNumber,
      title: order.title,
      siteName: site?.name ?? 'Local cliente',
      siteCode: site?.storeCode ?? site?.code,
      startMin: win.startMin,
      endMin: win.endMin,
      startLabel: win.startLabel,
      endLabel: win.endLabel,
      status: order.status,
    };
    for (const techId of techIds) {
      const list = commitmentsByTechId.get(techId) ?? [];
      list.push(commitment);
      commitmentsByTechId.set(techId, list);
    }
  }

  const results: TechnicianDayAvailability[] = directory.map((technician) => {
    const commitments = (commitmentsByTechId.get(technician.id) ?? []).sort(
      (a, b) => a.startMin - b.startMin
    );
    const totalMinutesBooked = commitments.reduce((sum, c) => sum + (c.endMin - c.startMin), 0);
    const conflictingCommitments = commitments.filter(
      (c) => slotWin.startMin < c.endMin && slotWin.endMin > c.startMin
    );

    const shiftStartMin = parseTimeToMinutes(technician.shiftStart);
    const shiftEndMin = parseTimeToMinutes(technician.shiftEnd);
    const outsideShift =
      technician.isOnRest || slotWin.startMin < shiftStartMin || slotWin.endMin > shiftEndMin;

    let status: TechnicianAvailabilityStatus;
    if (conflictingCommitments.length > 0) {
      status = 'ocupado_franja';
    } else if (outsideShift) {
      status = 'fuera_turno';
    } else if (commitments.length === 0) {
      status = 'libre_dia';
    } else {
      status = 'libre_franja';
    }

    const nextFreeWindowLabel =
      status === 'ocupado_franja'
        ? findNextFreeTimeForTechnician(technician, commitments, durationMin || 90)
        : null;

    return {
      technician,
      status,
      isAvailableForSlot: status === 'libre_dia' || status === 'libre_franja',
      commitments,
      conflictingCommitments,
      totalMinutesBooked,
      nextFreeWindowLabel,
    };
  });

  const rank: Record<TechnicianAvailabilityStatus, number> = {
    libre_dia: 0,
    libre_franja: 1,
    ocupado_franja: 2,
    fuera_turno: 3,
  };

  return results.sort((a, b) => {
    const diff = rank[a.status] - rank[b.status];
    if (diff !== 0) return diff;
    return a.technician.displayName.localeCompare(b.technician.displayName, 'es');
  });
}

/**
 * Finds individual technician double-bookings on a given date across all active orders.
 */
export function detectIndividualTechnicianConflicts(
  workOrders: WorkOrder[],
  directory: TechnicianDirectoryEntry[],
  crews: CrewTeam[],
  targetDate: string
): IndividualTechnicianConflict[] {
  if (!ISO_DATE_RE.test(targetDate)) return [];

  const activeDayOrders = workOrders
    .filter((wo) => wo.scheduledDate === targetDate && wo.status !== 'Completada')
    .sort((a, b) => parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime));

  const byTechId = new Map<string, Array<{ order: WorkOrder; startMin: number; endMin: number; startLabel: string; endLabel: string }>>();
  const techNameById = new Map(directory.map((t) => [t.id, t.displayName]));

  for (const order of activeDayOrders) {
    const win = getOrderTimeWindow(order);
    const assignedIds = getOrderAssignedTechnicianIds(order, directory, crews);
    for (const techId of assignedIds) {
      const list = byTechId.get(techId) ?? [];
      list.push({ order, ...win });
      byTechId.set(techId, list);
    }
  }

  const conflicts: IndividualTechnicianConflict[] = [];
  for (const [techId, items] of byTechId.entries()) {
    const techName = techNameById.get(techId) ?? techId;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (a.endMin > b.startMin) {
          conflicts.push({
            id: `tech-overlap-${techId}-${a.order.id}-${b.order.id}`,
            technicianId: techId,
            technicianName: techName,
            orderId: b.order.id,
            relatedOrderId: a.order.id,
            message: `${techName} está asignado simultáneamente a ${a.order.code} (${a.startLabel}–${a.endLabel}) y ${b.order.code} (${b.startLabel}–${b.endLabel}).`,
          });
        }
      }
    }
  }

  return conflicts;
}

/**
 * Suggests up to 4 start times on `dateIso` when ALL selected technicians are simultaneously free.
 */
export function findSuggestedFreeTimeSlotsForTechnicians(params: {
  dateIso: string;
  durationMin: number;
  technicianIds: string[];
  excludeOrderId?: string;
  workOrders: WorkOrder[];
  directory: TechnicianDirectoryEntry[];
  crews: CrewTeam[];
  sites: SiteLocation[];
}): string[] {
  const {
    dateIso,
    durationMin,
    technicianIds,
    excludeOrderId,
    workOrders,
    directory,
    crews,
    sites,
  } = params;
  if (technicianIds.length === 0 || !ISO_DATE_RE.test(dateIso)) return [];

  const targetSet = new Set(technicianIds);
  const suggestions: string[] = [];

  for (let startMin = 7 * 60; startMin + durationMin <= 19 * 60; startMin += 30) {
    const startTime = formatMinutesToTime(startMin);
    const availability = evaluateTechnicianDayAvailability({
      dateIso,
      startTime,
      durationMin,
      excludeOrderId,
      workOrders,
      directory,
      crews,
      sites,
    });
    const allFree = availability
      .filter((a) => targetSet.has(a.technician.id))
      .every((a) => a.isAvailableForSlot);

    if (allFree) {
      suggestions.push(startTime);
      if (suggestions.length >= 4) break;
    }
  }

  return suggestions;
}

function formatUtcIsoDate(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseYearMonthFromIso(isoDate: string): { year: number; monthIndex: number } {
  const [y, m] = isoDate.split('-').map((n) => Number(n));
  if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12) {
    return { year: y, monthIndex: m - 1 };
  }
  const now = new Date();
  return { year: now.getFullYear(), monthIndex: now.getMonth() };
}

export function shiftYearMonth(
  year: number,
  monthIndex: number,
  deltaMonths: number
): { year: number; monthIndex: number } {
  const dt = new Date(Date.UTC(year, monthIndex + deltaMonths, 1));
  return { year: dt.getUTCFullYear(), monthIndex: dt.getUTCMonth() };
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export function formatMonthYearLabelEs(year: number, monthIndex: number): string {
  const month = MONTH_NAMES_ES[((monthIndex % 12) + 12) % 12] ?? '';
  return `${month} ${year}`;
}

/**
 * Builds a Monday-first monthly calendar grid with occupancy metrics per day.
 */
export function buildMonthlyOccupancyGrid(params: {
  year: number;
  monthIndex: number;
  workOrders: WorkOrder[];
  directory: TechnicianDirectoryEntry[];
  crews: CrewTeam[];
  sites: SiteLocation[];
}): MonthlyCalendarCell[] {
  const { year, monthIndex, workOrders, directory, crews, sites } = params;

  const firstOfMonth = new Date(Date.UTC(year, monthIndex, 1));
  const lastOfMonth = new Date(Date.UTC(year, monthIndex + 1, 0));
  const firstDow = firstOfMonth.getUTCDay(); // 0=Sun..6=Sat
  const leadingDays = firstDow === 0 ? 6 : firstDow - 1; // Monday-first offset
  const daysInMonth = lastOfMonth.getUTCDate();
  const totalCells = Math.ceil((leadingDays + daysInMonth) / 7) * 7;

  const activeTechPool = directory.filter((t) => !t.isOnRest);
  const totalTechniciansCount = activeTechPool.length;
  const activeTechIds = new Set(activeTechPool.map((t) => t.id));

  // Pre-group scheduled orders by dateIso
  const ordersByDate = new Map<string, WorkOrder[]>();
  for (const wo of workOrders) {
    if (!isWorkOrderScheduled(wo)) continue;
    const list = ordersByDate.get(wo.scheduledDate) ?? [];
    list.push(wo);
    ordersByDate.set(wo.scheduledDate, list);
  }

  const cells: MonthlyCalendarCell[] = [];
  for (let idx = 0; idx < totalCells; idx++) {
    const dt = new Date(Date.UTC(year, monthIndex, 1 - leadingDays + idx));
    const dateIso = formatUtcIsoDate(dt);
    const inCurrentMonth = dt.getUTCMonth() === monthIndex && dt.getUTCFullYear() === year;
    const orders = (ordersByDate.get(dateIso) ?? []).sort(
      (a, b) => parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime)
    );

    const activeOrders = orders.filter((wo) => wo.status !== 'Completada');
    const unassignedCount = activeOrders.filter((wo) => !hasAnyAssignedPersonnel(wo)).length;

    const busyTechIds = new Set<string>();
    for (const order of activeOrders) {
      const assignedIds = getOrderAssignedTechnicianIds(order, directory, crews);
      for (const tid of assignedIds) {
        if (activeTechIds.has(tid) || totalTechniciansCount === 0) {
          busyTechIds.add(tid);
        }
      }
    }

    const busyTechniciansCount = busyTechIds.size;
    const freeTechniciansCount = Math.max(0, totalTechniciansCount - busyTechniciansCount);

    const crewConflicts =
      activeOrders.length > 1 ? detectScheduleConflicts(workOrders, crews, sites, dateIso) : [];
    const techConflicts =
      activeOrders.length > 1
        ? detectIndividualTechnicianConflicts(workOrders, directory, crews, dateIso)
        : [];
    const conflictCount = Math.max(crewConflicts.length, techConflicts.length);

    let occupancyLevel: DayOccupancyLevel;
    if (orders.length === 0) {
      occupancyLevel = 'libre';
    } else if (
      conflictCount > 0 ||
      (totalTechniciansCount > 0 && busyTechniciansCount >= totalTechniciansCount)
    ) {
      occupancyLevel = 'completo';
    } else if (
      totalTechniciansCount > 0 &&
      busyTechniciansCount / totalTechniciansCount >= 0.6
    ) {
      occupancyLevel = 'alta';
    } else {
      occupancyLevel = 'disponible';
    }

    cells.push({
      dateIso,
      dayNumber: dt.getUTCDate(),
      inCurrentMonth,
      ordersCount: orders.length,
      unassignedCount,
      busyTechniciansCount,
      freeTechniciansCount,
      totalTechniciansCount,
      conflictCount,
      occupancyLevel,
      orders,
    });
  }

  return cells;
}
