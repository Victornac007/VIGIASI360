import test from 'node:test';
import assert from 'node:assert/strict';
import type { WorkOrder, WorkPermit } from '../types/logistics';
import {
  addDaysToIso,
  diffCalendarDays,
  evaluatePermitExpiration,
  inferPermitRiskLevel,
  inferPermitType,
  renewWorkPermit,
  resolvePermitValidityDates,
  summarizePermits,
  escalateOrderPriorityForPermit,
} from './permitManagementEngine';

const MOCK_PERMIT: WorkPermit = {
  permitNumber: 'PT-TEST-001',
  status: 'Aprobado',
  siteSupervisor: 'Juan Pérez',
  scheduledWindow: '08:00 - 18:00',
  workTypeTags: ['Trabajo en Altura', 'Bloqueo LOTO'],
  checklist: [{ id: 'c1', label: 'EPP verificado', checked: true }],
  notes: 'Acceso por muelle norte',
  validFrom: '2026-12-01',
  validUntil: '2026-12-05',
};

test('diffCalendarDays accurately computes day offsets', () => {
  assert.equal(diffCalendarDays('2026-12-05', '2026-12-03'), 2);
  assert.equal(diffCalendarDays('2026-12-03', '2026-12-03'), 0);
  assert.equal(diffCalendarDays('2026-12-01', '2026-12-03'), -2);
});

test('addDaysToIso handles boundaries cleanly', () => {
  assert.equal(addDaysToIso('2026-12-03', 3), '2026-12-06');
  assert.equal(addDaysToIso('2026-12-30', 2), '2027-01-01');
});

test('resolvePermitValidityDates derives fallback dates when not explicitly set', () => {
  const barePermit: WorkPermit = {
    permitNumber: 'PT-BARE',
    status: 'Aprobado',
    siteSupervisor: 'Supervisor',
    scheduledWindow: '09:00 - 13:00',
    workTypeTags: [],
    checklist: [],
    notes: '',
  };
  const resolved = resolvePermitValidityDates(barePermit, '2026-12-03', undefined, '2026-12-03');
  assert.equal(resolved.validFrom, '2026-12-03');
  assert.equal(resolved.validUntil, '2026-12-05');
});

test('inferPermitRiskLevel and inferPermitType classify based on tags and notes', () => {
  assert.equal(inferPermitRiskLevel(MOCK_PERMIT), 'Alto');
  assert.equal(inferPermitType(MOCK_PERMIT), 'Trabajo en Altura (Andamio / Escala)');

  const hotPermit: WorkPermit = {
    ...MOCK_PERMIT,
    workTypeTags: ['Trabajo en Caliente'],
    riskLevel: undefined,
  };
  assert.equal(inferPermitRiskLevel(hotPermit), 'Crítico');
  assert.equal(inferPermitType(hotPermit), 'Trabajo en Caliente (Oxicorte / Soldadura)');
});

test('evaluatePermitExpiration flags expired permits and urges priority escalation', () => {
  const expiredPermit: WorkPermit = {
    ...MOCK_PERMIT,
    validFrom: '2026-11-28',
    validUntil: '2026-12-01', // Expired on 2026-12-03
  };

  const evalRes = evaluatePermitExpiration(
    expiredPermit,
    { scheduledDate: '2026-12-03', status: 'Pendiente', priority: 'Normal' },
    '2026-12-03'
  );

  assert.equal(evalRes.status, 'vencido');
  assert.equal(evalRes.isExpired, true);
  assert.equal(evalRes.daysRemaining, -2);
  assert.equal(evalRes.requiresPriorityEscalation, true);
  assert.match(evalRes.badgeLabel, /VENCIDO/);
});

test('evaluatePermitExpiration detects permits expiring today', () => {
  const expiringToday: WorkPermit = {
    ...MOCK_PERMIT,
    validFrom: '2026-12-01',
    validUntil: '2026-12-03', // Expiring today
  };

  const evalRes = evaluatePermitExpiration(
    expiringToday,
    { scheduledDate: '2026-12-03', status: 'En Camino', priority: 'Normal' },
    '2026-12-03'
  );

  assert.equal(evalRes.status, 'vence_hoy');
  assert.equal(evalRes.daysRemaining, 0);
  assert.equal(evalRes.requiresPriorityEscalation, true);
  assert.match(evalRes.badgeLabel, /VENCE HOY/);
});

test('evaluatePermitExpiration handles urgent upcoming expiration (1-2 days)', () => {
  const expiringSoon: WorkPermit = {
    ...MOCK_PERMIT,
    validFrom: '2026-12-01',
    validUntil: '2026-12-04', // 1 day remaining
  };

  const evalRes = evaluatePermitExpiration(
    expiringSoon,
    { scheduledDate: '2026-12-03', status: 'Pendiente', priority: 'Normal' },
    '2026-12-03'
  );

  assert.equal(evalRes.status, 'por_vencer_urgente');
  assert.equal(evalRes.daysRemaining, 1);
  assert.equal(evalRes.isExpiringSoon, true);
  assert.equal(evalRes.requiresPriorityEscalation, true);
});

test('evaluatePermitExpiration recognizes safe valid permits', () => {
  const safePermit: WorkPermit = {
    ...MOCK_PERMIT,
    validFrom: '2026-12-03',
    validUntil: '2026-12-15', // 12 days
  };

  const evalRes = evaluatePermitExpiration(
    safePermit,
    { scheduledDate: '2026-12-03', status: 'Pendiente', priority: 'Normal' },
    '2026-12-03'
  );

  assert.equal(evalRes.status, 'vigente');
  assert.equal(evalRes.daysRemaining, 12);
  assert.equal(evalRes.requiresPriorityEscalation, false);
});

test('renewWorkPermit extends validity and records renewal metadata', () => {
  const expiredPermit: WorkPermit = {
    ...MOCK_PERMIT,
    validFrom: '2026-11-20',
    validUntil: '2026-12-01',
    status: 'Vencido',
  };

  const renewed = renewWorkPermit(expiredPermit, 4, 'Aprobado por prevención mall', 'Víctor Herrera', '2026-12-03');
  assert.equal(renewed.status, 'Aprobado');
  assert.equal(renewed.renewalCount, 1);
  assert.equal(renewed.validUntil, '2026-12-07');
  assert.ok(renewed.notes.includes('Prórroga N° 1'));
});

test('escalateOrderPriorityForPermit updates priority to Urgente and appends notice', () => {
  const order: WorkOrder = {
    id: 'wo-1',
    code: 'OT-101',
    title: 'Reparación cortina',
    description: 'Falla de motor',
    siteId: 'site-1',
    category: 'Cortina Metálica',
    priority: 'Normal',
    status: 'Pendiente',
    assignedCrewId: null,
    assignmentMode: 'Sin asignar',
    scheduledDate: '2026-12-03',
    scheduledTime: '10:00',
    estimatedDurationMin: 60,
    createdAt: '2026-12-01',
    photos: [],
    permit: {
      ...MOCK_PERMIT,
      validUntil: '2026-12-01', // expired
    },
    laborCost: 100,
    partsCost: 0,
  };

  const escalated = escalateOrderPriorityForPermit(order, 'Urgente', 'Admin Montelec', '2026-12-03');
  assert.equal(escalated.priority, 'Urgente');
  assert.ok(escalated.description.includes('[ALERTA PERMISO]'));
});

test('summarizePermits produces accurate aggregate counts', () => {
  const orders: WorkOrder[] = [
    {
      id: 'o-expired',
      code: 'OT-EXP',
      title: 'T1',
      description: '',
      siteId: 's1',
      category: 'Cortina Metálica',
      priority: 'Normal',
      status: 'Pendiente',
      assignedCrewId: null,
      assignmentMode: 'Sin asignar',
      scheduledDate: '2026-12-03',
      scheduledTime: '09:00',
      estimatedDurationMin: 60,
      createdAt: '2026-12-01',
      photos: [],
      laborCost: 0,
      partsCost: 0,
      permit: { ...MOCK_PERMIT, validUntil: '2026-12-01' }, // expired (-2d)
    },
    {
      id: 'o-today',
      code: 'OT-TODAY',
      title: 'T2',
      description: '',
      siteId: 's1',
      category: 'Cortina Metálica',
      priority: 'Normal',
      status: 'En Sitio',
      assignedCrewId: null,
      assignmentMode: 'Sin asignar',
      scheduledDate: '2026-12-03',
      scheduledTime: '09:00',
      estimatedDurationMin: 60,
      createdAt: '2026-12-01',
      photos: [],
      laborCost: 0,
      partsCost: 0,
      permit: { ...MOCK_PERMIT, validUntil: '2026-12-03' }, // today
    },
    {
      id: 'o-safe',
      code: 'OT-SAFE',
      title: 'T3',
      description: '',
      siteId: 's1',
      category: 'Cortina Metálica',
      priority: 'Normal',
      status: 'Pendiente',
      assignedCrewId: null,
      assignmentMode: 'Sin asignar',
      scheduledDate: '2026-12-03',
      scheduledTime: '09:00',
      estimatedDurationMin: 60,
      createdAt: '2026-12-01',
      photos: [],
      laborCost: 0,
      partsCost: 0,
      permit: { ...MOCK_PERMIT, validUntil: '2026-12-10' }, // safe
    },
    {
      id: 'o-completed',
      code: 'OT-COMPL',
      title: 'T4',
      description: '',
      siteId: 's1',
      category: 'Cortina Metálica',
      priority: 'Normal',
      status: 'Completada',
      assignedCrewId: null,
      assignmentMode: 'Sin asignar',
      scheduledDate: '2026-12-01',
      scheduledTime: '09:00',
      estimatedDurationMin: 60,
      createdAt: '2026-12-01',
      photos: [],
      laborCost: 0,
      partsCost: 0,
      permit: { ...MOCK_PERMIT, validUntil: '2026-12-01' }, // completed, not active risk
    },
  ];

  const summary = summarizePermits(orders, '2026-12-03');
  assert.equal(summary.expiredCount, 1);
  assert.equal(summary.expiringTodayCount, 1);
  assert.equal(summary.validCount, 1);
  assert.equal(summary.completedPermitsCount, 1);
  assert.equal(summary.atRiskCount, 2);
  assert.equal(summary.needsPriorityCount, 2);
});
