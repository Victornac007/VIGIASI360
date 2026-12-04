import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canModifyUserRole,
  computeDelayMinutes,
  computeWorkedMinutes,
  detectScheduleConflicts,
  evaluateGpsCheckIn,
  filterWorkOrdersForUser,
  findAvailableCrewsForSlot,
  findNextAvailableSlot,
  getRolePermissions,
  isPermanentCreatorEmail,
  normalizeInviteId,
  summarizeAttendanceForDate,
} from './governanceEngine';
import { INITIAL_STATE, REFERENCE_DATE_ISO } from '../data/seedData';
import type { UserProfile, WorkOrder } from '../types/logistics';

test('permanent creator protection prevents downgrade or suspension by any role', () => {
  assert.equal(isPermanentCreatorEmail('CarmenVHerrera01@gmail.com'), true);
  assert.equal(isPermanentCreatorEmail('VictorNac38@gmail.com'), true);
  assert.equal(isPermanentCreatorEmail('other@vigiaops.com'), false);

  const creator: UserProfile = {
    uid: 'user-superadmin',
    displayName: 'Carmen Herrera',
    email: 'carmenvherrera01@gmail.com',
    role: 'superadmin',
    status: 'activo',
    isPermanentCreator: true,
    crewId: '',
    specialties: [],
    shiftStart: '08:00',
    shiftEnd: '18:00',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  assert.equal(canModifyUserRole('admin', creator, 'operario', 'activo').allowed, false);
  assert.equal(canModifyUserRole('superadmin', creator, 'admin', 'activo').allowed, false);
  assert.equal(canModifyUserRole('superadmin', creator, 'superadmin', 'suspendido').allowed, false);
  assert.equal(canModifyUserRole('superadmin', creator, 'superadmin', 'activo').allowed, true);
});

test('admin can manage supervisors and operarios but cannot elevate to admin or superadmin', () => {
  const operario: UserProfile = {
    uid: 'user-op-1',
    displayName: 'Diego Morales',
    email: 'diego@vigiaops.com',
    role: 'operario',
    status: 'activo',
    isPermanentCreator: false,
    crewId: 'crew-1',
    specialties: ['Puerta de Emergencia'],
    shiftStart: '07:00',
    shiftEnd: '16:00',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  assert.equal(canModifyUserRole('admin', operario, 'supervisor', 'activo').allowed, true);
  assert.equal(canModifyUserRole('admin', operario, 'admin', 'activo').allowed, false);
  assert.equal(canModifyUserRole('admin', operario, 'superadmin', 'activo').allowed, false);
  assert.equal(canModifyUserRole('supervisor', operario, 'supervisor', 'activo').allowed, false);
  assert.equal(canModifyUserRole('superadmin', operario, 'admin', 'activo').allowed, true);
});

test('role permissions strictly scope operario mobile tabs and hide finance/audit', () => {
  const opPerms = getRolePermissions('operario');
  assert.equal(opPerms.isOperarioFocused, true);
  assert.equal(opPerms.canViewFinance, false);
  assert.equal(opPerms.canViewAudit, false);
  assert.deepEqual(opPerms.allowedTabs, ['operaciones', 'mapa', 'activos', 'herramientas']);

  const superPerms = getRolePermissions('superadmin');
  assert.equal(superPerms.canPreviewRoles, true);
  assert.equal(superPerms.canManageSuperadmins, true);
  assert.equal(superPerms.allowedTabs.includes('finanzas'), true);
  assert.equal(superPerms.allowedTabs.includes('gestion'), true);
});

test('detectScheduleConflicts catches crew overlap, travel buffer shortage, and out-of-shift jobs', () => {
  const baseOrder = INITIAL_STATE.workOrders[0]; // crew-1, 15:30, 90 min -> 15:30-17:00
  const overlappingOrder: WorkOrder = {
    ...INITIAL_STATE.workOrders[1],
    id: 'wo-overlap',
    code: 'OT-TEST-999',
    assignedCrewId: 'crew-1',
    scheduledDate: REFERENCE_DATE_ISO,
    scheduledTime: '15:00',
    estimatedDurationMin: 60,
  };
  const lateOrder: WorkOrder = {
    ...INITIAL_STATE.workOrders[2],
    id: 'wo-late',
    code: 'OT-TEST-LATE',
    assignedCrewId: 'crew-1',
    scheduledDate: REFERENCE_DATE_ISO,
    scheduledTime: '17:00',
    estimatedDurationMin: 60, // ends 18:00 > crew-1 shiftEnd 17:30
  };

  const conflicts = detectScheduleConflicts(
    [baseOrder, overlappingOrder, lateOrder],
    INITIAL_STATE.crews,
    INITIAL_STATE.sites,
    REFERENCE_DATE_ISO
  );

  assert.ok(conflicts.some((c) => c.type === 'solapamiento_cuadrilla'));
  assert.ok(conflicts.some((c) => c.type === 'fuera_de_turno'));

  // Next available slot for overlappingOrder on crew-1 should be 07:00 (earliest free 60m slot)
  const slot = findNextAvailableSlot(
    overlappingOrder,
    [baseOrder, overlappingOrder],
    INITIAL_STATE.crews[0],
    INITIAL_STATE.sites
  );
  assert.equal(slot, '07:00');

  // Available crews for 15:00 slot should include crew-2 and crew-3
  const availableCrews = findAvailableCrewsForSlot(
    overlappingOrder,
    [baseOrder, overlappingOrder],
    INITIAL_STATE.crews,
    INITIAL_STATE.sites
  );
  assert.ok(availableCrews.some((c) => c.id === 'crew-2'));
  assert.ok(!availableCrews.some((c) => c.id === 'crew-1'));
});

test('detectScheduleConflicts catches insufficient travel gap between distant sites', () => {
  const crew2 = INITIAL_STATE.crews[1]; // shift 08:00-17:00
  const o1: WorkOrder = {
    ...INITIAL_STATE.workOrders[0],
    id: 'wo-t1',
    code: 'OT-T1',
    siteId: 'site-1', // North mall
    assignedCrewId: crew2.id,
    scheduledDate: REFERENCE_DATE_ISO,
    scheduledTime: '09:00',
    estimatedDurationMin: 60, // ends 10:00
  };
  const o2: WorkOrder = {
    ...INITIAL_STATE.workOrders[2],
    id: 'wo-t2',
    code: 'OT-T2',
    siteId: 'site-4', // South mall (~7.7 km away -> ~22 min drive)
    assignedCrewId: crew2.id,
    scheduledDate: REFERENCE_DATE_ISO,
    scheduledTime: '10:05', // only 5 min gap!
    estimatedDurationMin: 60,
  };

  const conflicts = detectScheduleConflicts([o1, o2], [crew2], INITIAL_STATE.sites, REFERENCE_DATE_ISO);
  assert.ok(conflicts.some((c) => c.type === 'traslado_insuficiente'));
});

test('GPS check-in evaluation, delay minutes, worked hours, and invite ID normalization', () => {
  const sitePos = INITIAL_STATE.sites[0].position;
  const near = evaluateGpsCheckIn({ lat: sitePos.lat + 0.0005, lng: sitePos.lng }, sitePos);
  assert.equal(near.geoStatus, 'en_sitio');
  assert.ok(near.distanceMeters <= 250);

  const far = evaluateGpsCheckIn({ lat: sitePos.lat + 0.02, lng: sitePos.lng }, sitePos);
  assert.equal(far.geoStatus, 'fuera_de_radio');
  assert.ok(far.distanceMeters > 250);

  const manual = evaluateGpsCheckIn(null, sitePos);
  assert.equal(manual.geoStatus, 'manual');
  assert.equal(manual.distanceMeters, -1);

  assert.equal(computeDelayMinutes('09:00', '09:18'), 18);
  assert.equal(computeDelayMinutes('09:00', '08:50'), 0);
  assert.equal(computeWorkedMinutes('09:15', '11:45'), 150);

  assert.match(normalizeInviteId('Diego.Morales@VigiaOps.com'), /^[a-zA-Z0-9_\-]+$/);
});

test('operario work order scoping and attendance summary', () => {
  const operario = INITIAL_STATE.users.find((u) => u.role === 'operario')!;
  const scoped = filterWorkOrdersForUser(INITIAL_STATE.workOrders, operario, INITIAL_STATE.crews);
  assert.ok(scoped.length > 0);
  assert.ok(scoped.every((wo) => wo.assignedCrewId === operario.crewId));

  const summary = summarizeAttendanceForDate(INITIAL_STATE.attendanceLogs, REFERENCE_DATE_ISO);
  assert.ok(summary.totalWorkedMinutes >= 0);
  assert.ok(summary.totalActiveCheckIns >= 1);
});
