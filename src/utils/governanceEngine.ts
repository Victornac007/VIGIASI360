import type {
  AttendanceGeoStatus,
  AttendanceLog,
  CompanyProfile,
  CrewTeam,
  LatLngPoint,
  NavTab,
  OperationsState,
  SiteLocation,
  UserProfile,
  UserRole,
  UserStatus,
  WorkOrder,
} from '../types/logistics';
import { estimateDriveMinutes, haversineDistanceKm } from './logisticsEngine';
import { createDefaultCompanyTemplateConfig } from './montelecConfigEngine';

export const PERMANENT_CREATOR_EMAILS = [
  'carmenvherrera01@gmail.com',
  'victornac38@gmail.com',
] as const;

export const DEMO_COMPANY_ID = 'demo_publica' as const;
export const AC_MONTELEC_COMPANY_ID = 'emp_ac_montelec' as const;
export const DEFAULT_COMPANY_ID = AC_MONTELEC_COMPANY_ID;

export const SITE_GEOFENCE_RADIUS_METERS = 250;

export const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: 'Superadmin (Creador)',
  admin: 'Administrador',
  supervisor: 'Supervisor',
  operario: 'Operario',
};

export interface RolePermissions {
  canManageCompanies: boolean;
  canManageCompanyAdmins: boolean;
  canManageSuperadmins: boolean;
  canManageUsers: boolean;
  canManageCrews: boolean;
  canManageSchedule: boolean;
  canApproveRequests: boolean;
  canViewFinance: boolean;
  canEditFinance: boolean;
  canViewAudit: boolean;
  canPreviewRoles: boolean;
  isOperarioFocused: boolean;
  allowedTabs: NavTab[];
}

export const AC_MONTELEC_ADMIN_EMAILS = [
  'acmontelec@gmail.com',
  'vjha71@gmail.com',
] as const;

export function isPermanentCreatorEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (PERMANENT_CREATOR_EMAILS as readonly string[]).includes(normalized);
}

export function isAcMontelecAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (AC_MONTELEC_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function normalizeInviteId(email: string): string {
  const clean = email
    .trim()
    .toLowerCase()
    .replace(/@/g, '_at_')
    .replace(/\./g, '_dot_')
    .replace(/[^a-z0-9_\-]/g, '_');
  return `inv_${clean}`.slice(0, 120);
}

export function slugifyCompanyId(name: string, suffix?: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  const safeBase = base.length >= 2 ? base : 'empresa';
  const tail = suffix ? `_${suffix.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10)}` : '';
  return `emp_${safeBase}${tail}`.slice(0, 64);
}

export function canCreateCompany(role: UserRole): boolean {
  return role === 'superadmin';
}

export function isPublicDemoCompany(company: Pick<CompanyProfile, 'id' | 'visibility'>): boolean {
  return company.visibility === 'publica' || company.id === DEMO_COMPANY_ID;
}

export function canAccessCompany(
  user: UserProfile,
  company: CompanyProfile
): { allowed: boolean; reason?: 'suspended_company' | 'wrong_company' | 'suspended_user' } {
  if (user.status === 'suspendido') {
    return { allowed: false, reason: 'suspended_user' };
  }
  if (user.role === 'superadmin' || user.isPermanentCreator || isPermanentCreatorEmail(user.email)) {
    return { allowed: true };
  }
  if (isAcMontelecAdminEmail(user.email)) {
    if (company.id !== AC_MONTELEC_COMPANY_ID) {
      return { allowed: false, reason: 'wrong_company' };
    }
    if (company.status !== 'activa') {
      return { allowed: false, reason: 'suspended_company' };
    }
    return { allowed: true };
  }
  const userCompany = user.companyId ?? '';
  const hasPrivateCompanyBinding =
    user.status === 'activo' && userCompany.length > 0 && userCompany !== DEMO_COMPANY_ID;

  // Private company members are strictly isolated to their assigned company (cannot hop to DEMO or other tenants)
  if (hasPrivateCompanyBinding) {
    if (userCompany !== company.id) {
      return { allowed: false, reason: 'wrong_company' };
    }
    if (company.status !== 'activa') {
      return { allowed: false, reason: 'suspended_company' };
    }
    return { allowed: true };
  }

  // Uninvited / pending users (without a private company) can only access public DEMO
  if (isPublicDemoCompany(company)) {
    if (company.status !== 'activa') {
      return { allowed: false, reason: 'suspended_company' };
    }
    return { allowed: true };
  }
  if (user.status === 'activo' && userCompany === company.id) {
    if (company.status !== 'activa') {
      return { allowed: false, reason: 'suspended_company' };
    }
    return { allowed: true };
  }
  return { allowed: false, reason: 'wrong_company' };
}

/**
 * Returns only the companies a signed-in user is permitted to access.
 * Active members of a private company see exclusively their own company.
 */
export function getAccessibleCompaniesForUser(
  user: UserProfile,
  allCompanies: CompanyProfile[]
): CompanyProfile[] {
  if (user.status === 'suspendido') return [];
  if (user.role === 'superadmin' || user.isPermanentCreator || isPermanentCreatorEmail(user.email)) {
    return [...allCompanies].sort((a, b) => {
      if (a.id === AC_MONTELEC_COMPANY_ID) return -1;
      if (b.id === AC_MONTELEC_COMPANY_ID) return 1;
      if (isPublicDemoCompany(a)) return -1;
      if (isPublicDemoCompany(b)) return 1;
      return a.name.localeCompare(b.name);
    });
  }

  return allCompanies
    .filter((company) => canAccessCompany(user, company).allowed)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Determines whether an authenticated user should enter their associated company workspace automatically.
 * Suspended or uninvited pending visitors are held at the security gate instead of silently entering a workspace.
 */
export function shouldAutoEnterCompanyWorkspace(user: UserProfile | null): boolean {
  if (!user) return false;
  if (user.status === 'suspendido') return false;
  if (user.role === 'superadmin' || user.isPermanentCreator || isPermanentCreatorEmail(user.email)) {
    return true;
  }
  return user.status === 'activo' && Boolean(user.companyId);
}

/**
 * Only platform Superadmins (or uninvited DEMO visitors returning to the access notice) can leave the active workspace.
 */
export function canSwitchCompanyWorkspace(
  user: UserProfile | null,
  effectiveRole: UserRole
): boolean {
  if (!user || user.status === 'suspendido') return false;
  if (
    effectiveRole === 'superadmin' &&
    (user.role === 'superadmin' || user.isPermanentCreator || isPermanentCreatorEmail(user.email))
  ) {
    return true;
  }
  return user.status === 'pendiente';
}

export function createEmptyOperationsState(companyId = 'default'): OperationsState {
  return {
    clients: [],
    templateConfig: createDefaultCompanyTemplateConfig(companyId),
    sites: [],
    crews: [],
    workOrders: [],
    assets: [],
    tools: [],
    invoices: [],
    expenses: [],
    spareParts: [],
    sparePartMovements: [],
    purchaseOrders: [],
    users: [],
    invitations: [],
    attendanceLogs: [],
    approvalRequests: [],
    auditLogs: [],
    fieldReports: [],
  };
}

export function getRolePermissions(role: UserRole): RolePermissions {
  switch (role) {
    case 'superadmin':
      return {
        canManageCompanies: true,
        canManageCompanyAdmins: true,
        canManageSuperadmins: false,
        canManageUsers: true,
        canManageCrews: true,
        canManageSchedule: true,
        canApproveRequests: true,
        canViewFinance: true,
        canEditFinance: true,
        canViewAudit: true,
        canPreviewRoles: true,
        isOperarioFocused: false,
        allowedTabs: ['empresas', 'operaciones', 'cuadro_mando', 'agenda', 'mapa', 'activos', 'herramientas', 'gestion', 'finanzas'],
      };
    case 'admin':
      return {
        canManageCompanies: false,
        canManageCompanyAdmins: false,
        canManageSuperadmins: false,
        canManageUsers: true,
        canManageCrews: true,
        canManageSchedule: true,
        canApproveRequests: true,
        canViewFinance: true,
        canEditFinance: true,
        canViewAudit: true,
        canPreviewRoles: false,
        isOperarioFocused: false,
        allowedTabs: ['operaciones', 'cuadro_mando', 'agenda', 'mapa', 'activos', 'herramientas', 'gestion', 'finanzas'],
      };
    case 'supervisor':
      return {
        canManageCompanies: false,
        canManageCompanyAdmins: false,
        canManageSuperadmins: false,
        canManageUsers: false,
        canManageCrews: true,
        canManageSchedule: true,
        canApproveRequests: true,
        canViewFinance: false,
        canEditFinance: false,
        canViewAudit: true,
        canPreviewRoles: false,
        isOperarioFocused: false,
        allowedTabs: ['operaciones', 'cuadro_mando', 'agenda', 'mapa', 'activos', 'herramientas', 'gestion'],
      };
    case 'operario':
      return {
        canManageCompanies: false,
        canManageCompanyAdmins: false,
        canManageSuperadmins: false,
        canManageUsers: false,
        canManageCrews: false,
        canManageSchedule: false,
        canApproveRequests: false,
        canViewFinance: false,
        canEditFinance: false,
        canViewAudit: false,
        canPreviewRoles: false,
        isOperarioFocused: true,
        allowedTabs: ['operaciones', 'mapa', 'activos', 'herramientas'],
      };
  }
}

export function canAssignRole(
  actorRole: UserRole,
  nextRole: UserRole
): { allowed: boolean; reason?: string } {
  if (nextRole === 'superadmin') {
    return {
      allowed: false,
      reason:
        'El rol Superadmin es exclusivo de los creadores de la plataforma y no se puede añadir desde ninguna empresa.',
    };
  }

  if (actorRole === 'superadmin') {
    return { allowed: true };
  }

  if (actorRole === 'admin') {
    if (nextRole === 'admin') {
      return {
        allowed: false,
        reason: 'Solo un Superadmin puede otorgar el rol de Administrador de empresa.',
      };
    }
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Tu rol actual no tiene permisos para asignar roles de personal.',
  };
}

export function canModifyUserRole(
  actorRole: UserRole,
  targetUser: UserProfile,
  nextRole: UserRole,
  nextStatus: UserStatus
): { allowed: boolean; reason?: string } {
  const isTargetPermanentCreator =
    targetUser.isPermanentCreator || isPermanentCreatorEmail(targetUser.email);

  if (isTargetPermanentCreator) {
    if (nextRole !== 'superadmin' || nextStatus !== 'activo') {
      return {
        allowed: false,
        reason: 'Las cuentas de Superadmin (Creador) tienen acceso permanente e irrevocable.',
      };
    }
    if (actorRole !== 'superadmin') {
      return {
        allowed: false,
        reason: 'Un Administrador no puede modificar una cuenta de Superadmin.',
      };
    }
    return { allowed: true };
  }

  if (nextRole === 'superadmin') {
    return {
      allowed: false,
      reason:
        'No está permitido añadir ni promover nuevos usuarios al rol Superadmin en la aplicación web.',
    };
  }

  if (actorRole === 'superadmin') {
    return { allowed: true };
  }

  if (actorRole === 'admin') {
    if (targetUser.role === 'superadmin') {
      return {
        allowed: false,
        reason: 'Un Administrador no puede modificar ni suspender a un Superadmin.',
      };
    }
    if (nextRole === 'admin') {
      return {
        allowed: false,
        reason: 'Solo un Superadmin puede otorgar roles de Administrador.',
      };
    }
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Tu rol actual no tiene permisos para modificar perfiles de usuario.',
  };
}

// ─── Multi-Job Scheduling & Conflict Detection ─────────────────────────────

export function parseTimeToMinutes(hhmm: string): number {
  const parts = hhmm.split(':');
  const h = Number(parts[0] ?? 0);
  const m = Number(parts[1] ?? 0);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface OrderTimeWindow {
  startMin: number;
  endMin: number;
  startLabel: string;
  endLabel: string;
}

export function getOrderTimeWindow(order: Pick<WorkOrder, 'scheduledTime' | 'estimatedDurationMin'>): OrderTimeWindow {
  const startMin = parseTimeToMinutes(order.scheduledTime);
  const duration = Math.max(15, order.estimatedDurationMin || 60);
  const endMin = startMin + duration;
  return {
    startMin,
    endMin,
    startLabel: formatMinutesToTime(startMin),
    endLabel: formatMinutesToTime(Math.min(23 * 60 + 59, endMin)),
  };
}

export type ScheduleConflictType =
  | 'solapamiento_cuadrilla'
  | 'solapamiento_operario'
  | 'traslado_insuficiente'
  | 'fuera_de_turno';

export interface ScheduleConflict {
  id: string;
  type: ScheduleConflictType;
  severity: 'alta' | 'media';
  orderId: string;
  relatedOrderId?: string;
  crewId: string;
  crewName: string;
  message: string;
  requiredTravelMin?: number;
  availableGapMin?: number;
}

export function detectScheduleConflicts(
  workOrders: WorkOrder[],
  crews: CrewTeam[],
  sites: SiteLocation[],
  targetDate: string
): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];
  const crewMap = new Map(crews.map((c) => [c.id, c]));
  const siteMap = new Map(sites.map((s) => [s.id, s]));

  const dayOrders = workOrders
    .filter((wo) => wo.scheduledDate === targetDate && wo.assignedCrewId && wo.status !== 'Completada')
    .sort((a, b) => parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime));

  // 1. Shift window checks & same-crew overlap/travel checks
  const ordersByCrew = new Map<string, WorkOrder[]>();
  for (const order of dayOrders) {
    const crewId = order.assignedCrewId!;
    const list = ordersByCrew.get(crewId) ?? [];
    list.push(order);
    ordersByCrew.set(crewId, list);
  }

  for (const [crewId, crewOrders] of ordersByCrew.entries()) {
    const crew = crewMap.get(crewId);
    if (!crew) continue;
    const shiftStartMin = parseTimeToMinutes(crew.shiftStart);
    const shiftEndMin = parseTimeToMinutes(crew.shiftEnd);

    for (const order of crewOrders) {
      const win = getOrderTimeWindow(order);
      if (win.startMin < shiftStartMin || win.endMin > shiftEndMin) {
        conflicts.push({
          id: `shift-${order.id}-${crewId}`,
          type: 'fuera_de_turno',
          severity: 'media',
          orderId: order.id,
          crewId,
          crewName: crew.name,
          message: `${order.code} (${win.startLabel}–${win.endLabel}) queda fuera del turno de ${crew.name} (${crew.shiftStart}–${crew.shiftEnd}).`,
        });
      }
    }

    for (let i = 0; i < crewOrders.length; i++) {
      const a = crewOrders[i];
      const winA = getOrderTimeWindow(a);
      for (let j = i + 1; j < crewOrders.length; j++) {
        const b = crewOrders[j];
        const winB = getOrderTimeWindow(b);

        if (winA.endMin > winB.startMin) {
          conflicts.push({
            id: `overlap-${a.id}-${b.id}`,
            type: 'solapamiento_cuadrilla',
            severity: 'alta',
            orderId: b.id,
            relatedOrderId: a.id,
            crewId,
            crewName: crew.name,
            message: `${crew.name} tiene solapamiento entre ${a.code} (${winA.startLabel}–${winA.endLabel}) y ${b.code} (${winB.startLabel}–${winB.endLabel}).`,
          });
        } else if (j === i + 1 && a.siteId !== b.siteId) {
          const siteA = siteMap.get(a.siteId);
          const siteB = siteMap.get(b.siteId);
          if (siteA && siteB) {
            const km = haversineDistanceKm(siteA.position, siteB.position);
            const travelMin = estimateDriveMinutes(km);
            const gapMin = winB.startMin - winA.endMin;
            if (gapMin < travelMin) {
              conflicts.push({
                id: `travel-${a.id}-${b.id}`,
                type: 'traslado_insuficiente',
                severity: 'media',
                orderId: b.id,
                relatedOrderId: a.id,
                crewId,
                crewName: crew.name,
                requiredTravelMin: travelMin,
                availableGapMin: gapMin,
                message: `Margen de traslado insuficiente (${gapMin} min) entre ${siteA.name} y ${siteB.name} para ${crew.name} (requiere ~${travelMin} min).`,
              });
            }
          }
        }
      }
    }
  }

  // 2. Shared operario overlap across two different crews
  for (let i = 0; i < dayOrders.length; i++) {
    const a = dayOrders[i];
    const crewA = a.assignedCrewId ? crewMap.get(a.assignedCrewId) : undefined;
    if (!crewA) continue;
    const winA = getOrderTimeWindow(a);
    const membersA = new Set(crewA.members.map((m) => m.trim().toLowerCase()));

    for (let j = i + 1; j < dayOrders.length; j++) {
      const b = dayOrders[j];
      if (a.assignedCrewId === b.assignedCrewId) continue;
      const crewB = b.assignedCrewId ? crewMap.get(b.assignedCrewId) : undefined;
      if (!crewB) continue;
      const winB = getOrderTimeWindow(b);
      if (winA.endMin <= winB.startMin) continue;

      const sharedMember = crewB.members.find((m) => membersA.has(m.trim().toLowerCase()));
      if (sharedMember) {
        conflicts.push({
          id: `member-${a.id}-${b.id}-${sharedMember}`,
          type: 'solapamiento_operario',
          severity: 'alta',
          orderId: b.id,
          relatedOrderId: a.id,
          crewId: crewB.id,
          crewName: crewB.name,
          message: `El operario ${sharedMember} figura en ${crewA.name} (${a.code}) y ${crewB.name} (${b.code}) en horarios superpuestos.`,
        });
      }
    }
  }

  return conflicts;
}

export function findNextAvailableSlot(
  order: WorkOrder,
  allOrders: WorkOrder[],
  crew: CrewTeam,
  sites: SiteLocation[]
): string | null {
  const shiftStart = parseTimeToMinutes(crew.shiftStart);
  const shiftEnd = parseTimeToMinutes(crew.shiftEnd);
  const duration = Math.max(15, order.estimatedDurationMin || 60);

  for (let candidateMin = shiftStart; candidateMin + duration <= shiftEnd; candidateMin += 15) {
    const candidateTime = formatMinutesToTime(candidateMin);
    const simulatedOrders = allOrders.map((o) =>
      o.id === order.id ? { ...o, assignedCrewId: crew.id, scheduledTime: candidateTime } : o
    );
    const conflicts = detectScheduleConflicts(simulatedOrders, [crew], sites, order.scheduledDate);
    const orderHasConflict = conflicts.some(
      (c) => c.orderId === order.id || c.relatedOrderId === order.id
    );
    if (!orderHasConflict) {
      return candidateTime;
    }
  }

  return null;
}

export function findAvailableCrewsForSlot(
  order: WorkOrder,
  allOrders: WorkOrder[],
  crews: CrewTeam[],
  sites: SiteLocation[]
): CrewTeam[] {
  return crews.filter((crew) => {
    if (crew.status === 'Descanso') return false;
    const simulatedOrders = allOrders.map((o) =>
      o.id === order.id ? { ...o, assignedCrewId: crew.id } : o
    );
    const conflicts = detectScheduleConflicts(simulatedOrders, crews, sites, order.scheduledDate);
    return !conflicts.some((c) => c.orderId === order.id || c.relatedOrderId === order.id);
  });
}

const WEEKDAY_SHORT_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

export function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map((n) => Number(n));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return isoDate;
  }
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getWeekDatesFromAnchor(anchorIsoDate: string): string[] {
  const [y, m, d] = anchorIsoDate.split('-').map((n) => Number(n));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return [anchorIsoDate];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  return Array.from({ length: 7 }, (_, idx) => shiftIsoDateDays(anchorIsoDate, offsetToMonday + idx));
}

export interface WeeklyDaySummary {
  dateIso: string;
  shortDayLabel: string;
  dayNumber: string;
  totalOrders: number;
  completedOrders: number;
  unassignedOrders: number;
  pendingRosterOrders: number;
  conflictCount: number;
  totalMinutesBooked: number;
  orders: WorkOrder[];
}

export function buildWeeklyScheduleOverview(
  workOrders: WorkOrder[],
  crews: CrewTeam[],
  sites: SiteLocation[],
  anchorIsoDate: string
): WeeklyDaySummary[] {
  const dates = getWeekDatesFromAnchor(anchorIsoDate);

  return dates.map((dateIso) => {
    const [y, m, d] = dateIso.split('-').map((n) => Number(n));
    const dt = new Date(Date.UTC(y, m - 1, d));
    const shortDayLabel = WEEKDAY_SHORT_ES[dt.getUTCDay()] ?? '';
    const dayNumber = String(d).padStart(2, '0');

    const orders = workOrders
      .filter((wo) => wo.scheduledDate === dateIso)
      .sort((a, b) => parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime));

    const completedOrders = orders.filter((wo) => wo.status === 'Completada').length;
    const unassignedOrders = orders.filter(
      (wo) => !wo.assignedCrewId && wo.status !== 'Completada'
    ).length;
    const pendingRosterOrders = orders.filter(
      (wo) => wo.status !== 'Completada' && !wo.accessRosterSentAt
    ).length;
    const totalMinutesBooked = orders.reduce(
      (sum, wo) => sum + Math.max(15, wo.estimatedDurationMin || 60),
      0
    );
    const conflictCount = detectScheduleConflicts(workOrders, crews, sites, dateIso).length;

    return {
      dateIso,
      shortDayLabel,
      dayNumber,
      totalOrders: orders.length,
      completedOrders,
      unassignedOrders,
      pendingRosterOrders,
      conflictCount,
      totalMinutesBooked,
      orders,
    };
  });
}

export interface DailyCrewAssignmentPlan {
  assignments: Array<{ order: WorkOrder; crew: CrewTeam }>;
  unresolvedOrderIds: string[];
}

export function assignAvailableCrewsForDate(
  workOrders: WorkOrder[],
  crews: CrewTeam[],
  sites: SiteLocation[],
  targetDate: string
): DailyCrewAssignmentPlan {
  let workingOrders = [...workOrders];
  const assignments: Array<{ order: WorkOrder; crew: CrewTeam }> = [];
  const unresolvedOrderIds: string[] = [];

  const pendingForDate = workingOrders
    .filter((o) => o.scheduledDate === targetDate && !o.assignedCrewId && o.status !== 'Completada')
    .sort((a, b) => {
      const pWeight = (p: WorkOrder['priority']) => (p === 'Urgente' ? 0 : p === 'Alta' ? 1 : 2);
      const diff = pWeight(a.priority) - pWeight(b.priority);
      return diff !== 0
        ? diff
        : parseTimeToMinutes(a.scheduledTime) - parseTimeToMinutes(b.scheduledTime);
    });

  for (const order of pendingForDate) {
    const candidates = findAvailableCrewsForSlot(order, workingOrders, crews, sites);
    if (candidates.length === 0) {
      unresolvedOrderIds.push(order.id);
      continue;
    }
    const chosen =
      candidates.find((c) => c.specialties.includes(order.category)) ?? candidates[0];
    const updatedOrder: WorkOrder = {
      ...order,
      assignedCrewId: chosen.id,
      assignedMemberUids: chosen.memberUids ?? [],
      assignmentMode: 'Automática',
    };
    workingOrders = workingOrders.map((wo) => (wo.id === order.id ? updatedOrder : wo));
    assignments.push({ order: updatedOrder, crew: chosen });
  }

  return { assignments, unresolvedOrderIds };
}

// ─── GPS Attendance & Worked Hours ─────────────────────────────────────────

export function evaluateGpsCheckIn(
  coords: LatLngPoint | null | undefined,
  sitePosition: LatLngPoint | null | undefined,
  radiusMeters: number = SITE_GEOFENCE_RADIUS_METERS
): { distanceMeters: number; geoStatus: AttendanceGeoStatus } {
  if (!coords || !sitePosition) {
    return { distanceMeters: -1, geoStatus: 'manual' };
  }
  const km = haversineDistanceKm(coords, sitePosition);
  const meters = Math.round(km * 1000);
  return {
    distanceMeters: meters,
    geoStatus: meters <= radiusMeters ? 'en_sitio' : 'fuera_de_radio',
  };
}

export function computeDelayMinutes(scheduledTime: string, actualCheckInTime: string): number {
  const scheduled = parseTimeToMinutes(scheduledTime);
  const actual = parseTimeToMinutes(actualCheckInTime);
  return Math.max(0, actual - scheduled);
}

export function computeWorkedMinutes(checkInTime: string, checkOutTime: string): number {
  if (!checkInTime || !checkOutTime) return 0;
  const start = parseTimeToMinutes(checkInTime);
  const end = parseTimeToMinutes(checkOutTime);
  if (end < start) return 0;
  return end - start;
}

export interface AttendanceSummary {
  totalActiveCheckIns: number;
  totalWorkedMinutes: number;
  outOfRadiusCount: number;
  lateArrivalsCount: number;
}

export function summarizeAttendanceForDate(logs: AttendanceLog[], date: string): AttendanceSummary {
  const dayLogs = logs.filter((l) => l.date === date);
  let totalActiveCheckIns = 0;
  let totalWorkedMinutes = 0;
  let outOfRadiusCount = 0;
  let lateArrivalsCount = 0;

  for (const log of dayLogs) {
    if (!log.checkOutTime) totalActiveCheckIns += 1;
    totalWorkedMinutes += log.workedMinutes;
    if (log.geoStatus === 'fuera_de_radio') outOfRadiusCount += 1;
    if (log.delayMinutes > 10) lateArrivalsCount += 1;
  }

  return {
    totalActiveCheckIns,
    totalWorkedMinutes,
    outOfRadiusCount,
    lateArrivalsCount,
  };
}

// ─── Operario Scoping ──────────────────────────────────────────────────────

export function filterWorkOrdersForUser(
  workOrders: WorkOrder[],
  user: UserProfile | null,
  crews: CrewTeam[]
): WorkOrder[] {
  if (!user || user.role !== 'operario') {
    return workOrders;
  }

  const memberCrewIds = new Set<string>();
  if (user.crewId) memberCrewIds.add(user.crewId);
  const normalizedName = user.displayName.trim().toLowerCase();
  for (const crew of crews) {
    if (
      crew.memberUids?.includes(user.uid) ||
      crew.leadUid === user.uid ||
      crew.members.some((m) => m.trim().toLowerCase() === normalizedName)
    ) {
      memberCrewIds.add(crew.id);
    }
  }

  return workOrders.filter(
    (wo) =>
      (wo.assignedCrewId !== null && memberCrewIds.has(wo.assignedCrewId)) ||
      (wo.assignedMemberUids?.includes(user.uid) ?? false)
  );
}
