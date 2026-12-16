import type {
  PermitExpirationStatus,
  PermitRiskLevel,
  WorkOrder,
  WorkOrderPriority,
  WorkPermit,
} from '../types/logistics';
import { REFERENCE_DATE_ISO } from '../data/seedData';

export const COMMON_PERMIT_TYPES = [
  'Ingreso General y Garita',
  'Trabajo en Altura (Andamio / Escala)',
  'Bloqueo y Desconexión Eléctrica LOTO',
  'Trabajo en Caliente (Oxicorte / Soldadura)',
  'Horario Nocturno / Fuera de Apertura',
  'Espacio Confinado / Pozo / Foso',
] as const;

export interface PermitEvaluation {
  status: PermitExpirationStatus;
  validFrom: string;
  validUntil: string;
  daysRemaining: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
  badgeLabel: string;
  badgeClass: string;
  bannerTone: 'rose' | 'amber' | 'yellow' | 'emerald' | 'slate';
  urgencyLevel: 'critica' | 'alta' | 'media' | 'normal';
  requiresPriorityEscalation: boolean;
  recommendation: string;
  riskLevel: PermitRiskLevel;
  permitType: string;
}

export interface PermitsSummary {
  total: number;
  expiredCount: number;
  expiringTodayCount: number;
  expiringSoonCount: number; // <= 2 days
  expiringWeekCount: number; // 3-5 days
  pendingApprovalCount: number;
  validCount: number;
  completedPermitsCount: number;
  needsPriorityCount: number;
  atRiskCount: number; // expired + expiring soon on active orders
}

/**
 * Calculates calendar day difference (target - reference).
 * Negative means target is in the past.
 */
export function diffCalendarDays(targetIsoDate: string, referenceIsoDate: string = REFERENCE_DATE_ISO): number {
  if (!targetIsoDate) return 0;
  const t = new Date(`${targetIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  const r = new Date(`${referenceIsoDate.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(t) || Number.isNaN(r)) return 0;
  return Math.round((t - r) / (1000 * 60 * 60 * 24));
}

/**
 * Adds N days to an ISO date (YYYY-MM-DD).
 */
export function addDaysToIso(baseIsoDate: string, days: number): string {
  const d = new Date(`${baseIsoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Determines effective validity bounds for a permit.
 * If validUntil is missing, derives a conservative validity date (scheduledDate or approvedAt + 2 days).
 */
export function resolvePermitValidityDates(
  permit: WorkPermit,
  scheduledDate?: string,
  approvedAt?: string,
  referenceDateIso: string = REFERENCE_DATE_ISO
): { validFrom: string; validUntil: string } {
  const from =
    permit.validFrom ||
    (approvedAt ? approvedAt.slice(0, 10) : '') ||
    (scheduledDate ? scheduledDate.slice(0, 10) : '') ||
    referenceDateIso;

  let until = permit.validUntil;
  if (!until) {
    // Default retail permits are valid for 2-3 days from start/approval
    until = addDaysToIso(from, 2);
  }
  return { validFrom: from, validUntil: until };
}

/**
 * Infers an initial risk level for a permit based on work tags and notes.
 */
export function inferPermitRiskLevel(permit: WorkPermit): PermitRiskLevel {
  if (permit.riskLevel) return permit.riskLevel;
  const hay = `${(permit.workTypeTags ?? []).join(' ')} ${permit.notes || ''}`.toLowerCase();
  if (hay.includes('loto') || hay.includes('alta tension') || hay.includes('electrico') || hay.includes('altura')) {
    return 'Alto';
  }
  if (hay.includes('caliente') || hay.includes('soldadura') || hay.includes('confinado')) {
    return 'Crítico';
  }
  if (hay.includes('nocturno') || hay.includes('garita') || hay.includes('emergencia')) {
    return 'Medio';
  }
  return 'Normal';
}

/**
 * Infers or standardizes the primary permit type.
 */
export function inferPermitType(permit: WorkPermit): string {
  if (permit.permitType) return permit.permitType;
  const hay = `${(permit.workTypeTags ?? []).join(' ')} ${permit.notes || ''}`.toLowerCase();
  if (hay.includes('altura')) return 'Trabajo en Altura (Andamio / Escala)';
  if (hay.includes('loto') || hay.includes('electrico')) return 'Bloqueo y Desconexión Eléctrica LOTO';
  if (hay.includes('caliente') || hay.includes('soldadura')) return 'Trabajo en Caliente (Oxicorte / Soldadura)';
  if (hay.includes('nocturno')) return 'Horario Nocturno / Fuera de Apertura';
  if (hay.includes('confinado')) return 'Espacio Confinado / Pozo / Foso';
  return 'Ingreso General y Garita';
}

/**
 * Evaluates the expiration, urgency, and recommended actions for a permit.
 */
export function evaluatePermitExpiration(
  permit: WorkPermit,
  orderMeta: {
    scheduledDate?: string;
    status?: WorkOrder['status'];
    priority?: WorkOrderPriority;
  } = {},
  referenceDateIso: string = REFERENCE_DATE_ISO
): PermitEvaluation {
  const { validFrom, validUntil } = resolvePermitValidityDates(
    permit,
    orderMeta.scheduledDate,
    permit.approvedAt,
    referenceDateIso
  );

  const daysRemaining = diffCalendarDays(validUntil, referenceDateIso);
  const isCompleted = orderMeta.status === 'Completada';
  const riskLevel = inferPermitRiskLevel(permit);
  const permitType = inferPermitType(permit);

  // If permit was explicitly marked as 'Vencido' or date has passed on active order
  if (permit.status === 'Vencido' || (daysRemaining < 0 && !isCompleted)) {
    const absDays = Math.abs(daysRemaining);
    const requiresPriorityEscalation = !isCompleted && orderMeta.priority !== 'Urgente';
    return {
      status: 'vencido',
      validFrom,
      validUntil,
      daysRemaining,
      isExpired: true,
      isExpiringSoon: true,
      badgeLabel: absDays === 0 ? 'Vencido hoy' : `VENCIDO (-${absDays} d)`,
      badgeClass: 'bg-rose-100 text-rose-800 border-rose-300 font-bold',
      bannerTone: 'rose',
      urgencyLevel: 'critica',
      requiresPriorityEscalation,
      recommendation:
        'Permiso vencido. Existe riesgo de rebote en garita y paralización de faena. Renueva la vigencia de inmediato.',
      riskLevel,
      permitType,
    };
  }

  // Not yet approved
  if (permit.status !== 'Aprobado') {
    return {
      status: 'pendiente_aprobacion',
      validFrom,
      validUntil,
      daysRemaining,
      isExpired: false,
      isExpiringSoon: daysRemaining <= 1,
      badgeLabel: permit.status === 'Pendiente Firma' ? 'Pendiente Firma' : 'Borrador',
      badgeClass: 'bg-amber-100 text-amber-900 border-amber-300 font-semibold',
      bannerTone: 'amber',
      urgencyLevel: 'media',
      requiresPriorityEscalation: !isCompleted && daysRemaining <= 1 && orderMeta.priority === 'Normal',
      recommendation:
        'Permiso pendiente de visación. Se requiere firma del supervisor del local antes del ingreso de cuadrilla.',
      riskLevel,
      permitType,
    };
  }

  // Approved and expires today
  if (daysRemaining === 0) {
    const requiresPriorityEscalation = !isCompleted && orderMeta.priority !== 'Urgente';
    return {
      status: 'vence_hoy',
      validFrom,
      validUntil,
      daysRemaining: 0,
      isExpired: false,
      isExpiringSoon: true,
      badgeLabel: '¡VENCE HOY!',
      badgeClass: 'bg-orange-100 text-orange-950 border-orange-400 font-bold animate-pulse',
      bannerTone: 'amber',
      urgencyLevel: 'critica',
      requiresPriorityEscalation,
      recommendation:
        'El permiso expira hoy. Se recomienda ejecutar con prioridad o gestionar prórroga antes del fin de turno.',
      riskLevel,
      permitType,
    };
  }

  // Expiring within 1-2 days
  if (daysRemaining > 0 && daysRemaining <= 2) {
    const requiresPriorityEscalation = !isCompleted && orderMeta.priority === 'Normal';
    return {
      status: 'por_vencer_urgente',
      validFrom,
      validUntil,
      daysRemaining,
      isExpired: false,
      isExpiringSoon: true,
      badgeLabel: `Vence en ${daysRemaining} d`,
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-300 font-bold',
      bannerTone: 'amber',
      urgencyLevel: 'alta',
      requiresPriorityEscalation,
      recommendation:
        'Vigencia próxima a expirar (< 48h). Conviene subir prioridad de la OT o coordinar extensión con el mandante.',
      riskLevel,
      permitType,
    };
  }

  // Expiring in 3-5 days
  if (daysRemaining > 2 && daysRemaining <= 5) {
    return {
      status: 'por_vencer_proximo',
      validFrom,
      validUntil,
      daysRemaining,
      isExpired: false,
      isExpiringSoon: false,
      badgeLabel: `Vence en ${daysRemaining} d`,
      badgeClass: 'bg-yellow-50 text-yellow-800 border-yellow-200 font-medium',
      bannerTone: 'yellow',
      urgencyLevel: 'media',
      requiresPriorityEscalation: false,
      recommendation:
        'Permiso con vigencia suficiente para esta semana. Mantener en monitoreo preventivo.',
      riskLevel,
      permitType,
    };
  }

  // Valid and safe (> 5 days)
  return {
    status: 'vigente',
    validFrom,
    validUntil,
    daysRemaining,
    isExpired: false,
    isExpiringSoon: false,
    badgeLabel: `Vigente (${daysRemaining} d)`,
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-medium',
    bannerTone: 'emerald',
    urgencyLevel: 'normal',
    requiresPriorityEscalation: false,
    recommendation: 'Permiso en regla y con ventana de autorización amplia.',
    riskLevel,
    permitType,
  };
}

/**
 * Summarizes permit statuses across all active and completed work orders.
 */
export function summarizePermits(
  workOrders: WorkOrder[],
  referenceDateIso: string = REFERENCE_DATE_ISO
): PermitsSummary {
  let expiredCount = 0;
  let expiringTodayCount = 0;
  let expiringSoonCount = 0;
  let expiringWeekCount = 0;
  let pendingApprovalCount = 0;
  let validCount = 0;
  let completedPermitsCount = 0;
  let needsPriorityCount = 0;

  for (const order of workOrders) {
    const permit = order.permit;
    if (!permit) continue;

    if (order.status === 'Completada') {
      completedPermitsCount += 1;
      continue;
    }

    const evalRes = evaluatePermitExpiration(
      permit,
      {
        scheduledDate: order.scheduledDate,
        status: order.status,
        priority: order.priority,
      },
      referenceDateIso
    );

    if (evalRes.status === 'vencido') {
      expiredCount += 1;
    } else if (evalRes.status === 'vence_hoy') {
      expiringTodayCount += 1;
    } else if (evalRes.status === 'por_vencer_urgente') {
      expiringSoonCount += 1;
    } else if (evalRes.status === 'por_vencer_proximo') {
      expiringWeekCount += 1;
    } else if (evalRes.status === 'pendiente_aprobacion') {
      pendingApprovalCount += 1;
    } else if (evalRes.status === 'vigente') {
      validCount += 1;
    }

    if (evalRes.requiresPriorityEscalation) {
      needsPriorityCount += 1;
    }
  }

  const atRiskCount = expiredCount + expiringTodayCount + expiringSoonCount;

  return {
    total: workOrders.length,
    expiredCount,
    expiringTodayCount,
    expiringSoonCount,
    expiringWeekCount,
    pendingApprovalCount,
    validCount,
    completedPermitsCount,
    needsPriorityCount,
    atRiskCount,
  };
}

/**
 * Extends/renews a permit by N days, updating validity dates, renewal count, and approval status.
 */
export function renewWorkPermit(
  permit: WorkPermit,
  daysToAdd: number = 3,
  notes: string = '',
  actorName: string = 'Administrador',
  referenceDateIso: string = REFERENCE_DATE_ISO
): WorkPermit {
  const currentDates = resolvePermitValidityDates(permit, undefined, undefined, referenceDateIso);
  // If already expired, extend from today; otherwise extend from validUntil
  const baseDate = diffCalendarDays(currentDates.validUntil, referenceDateIso) < 0
    ? referenceDateIso
    : currentDates.validUntil;

  const newValidUntil = addDaysToIso(baseDate, Math.max(1, daysToAdd));
  const count = (permit.renewalCount ?? 0) + 1;
  const renewalNote = `Prórroga N° ${count} otorgada por ${actorName} (+${daysToAdd} días hasta ${newValidUntil}). ${notes}`.trim();

  return {
    ...permit,
    status: 'Aprobado',
    validFrom: permit.validFrom || currentDates.validFrom,
    validUntil: newValidUntil,
    renewalCount: count,
    lastRenewedAt: `${referenceDateIso} ${new Date().toTimeString().slice(0, 5)}`,
    renewalNotes: renewalNote,
    notes: permit.notes ? `${permit.notes}\n[${renewalNote}]` : renewalNote,
  };
}

/**
 * Escalates a work order's priority to Alta or Urgente when permit expiration threatens obra access.
 */
export function escalateOrderPriorityForPermit(
  order: WorkOrder,
  targetPriority: WorkOrderPriority = 'Urgente',
  actorName: string = 'Administración',
  referenceDateIso: string = REFERENCE_DATE_ISO
): WorkOrder {
  const permitEval = evaluatePermitExpiration(
    order.permit,
    { scheduledDate: order.scheduledDate, status: order.status, priority: order.priority },
    referenceDateIso
  );

  const escalationNotice = `Prioridad elevada a ${targetPriority} por riesgo de vencimiento de permiso (${permitEval.badgeLabel}). Acción registrada por ${actorName} el ${referenceDateIso}.`;

  return {
    ...order,
    priority: targetPriority,
    description: order.description.includes('riesgo de vencimiento de permiso')
      ? order.description
      : `${order.description}\n[ALERTA PERMISO]: ${escalationNotice}`,
  };
}
