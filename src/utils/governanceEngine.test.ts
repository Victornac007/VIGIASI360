import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AC_MONTELEC_ADMIN_EMAILS,
  AC_MONTELEC_COMPANY_ID,
  assignAvailableCrewsForDate,
  buildWeeklyScheduleOverview,
  canAccessCompany,
  canAssignRole,
  canCreateCompany,
  canModifyUserRole,
  canSwitchCompanyWorkspace,
  computeDelayMinutes,
  computeWorkedMinutes,
  createEmptyOperationsState,
  DEMO_COMPANY_ID,
  detectScheduleConflicts,
  evaluateGpsCheckIn,
  filterWorkOrdersForUser,
  findAvailableCrewsForSlot,
  findNextAvailableSlot,
  getAccessibleCompaniesForUser,
  getRolePermissions,
  getWeekDatesFromAnchor,
  isAcMontelecAdminEmail,
  isPermanentCreatorEmail,
  isPublicDemoCompany,
  normalizeInviteId,
  shiftIsoDateDays,
  shouldAutoEnterCompanyWorkspace,
  slugifyCompanyId,
  summarizeAttendanceForDate,
} from './governanceEngine';
import {
  INITIAL_COMPANIES,
  INITIAL_COMPANY_STATES,
  INITIAL_STATE,
  REFERENCE_DATE_ISO,
} from '../data/seedData';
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
  assert.equal(canModifyUserRole('superadmin', operario, 'superadmin', 'activo').allowed, false);

  // Nobody from any company (nor Superadmin) can assign the superadmin role to new or invited users
  assert.equal(canAssignRole('superadmin', 'superadmin').allowed, false);
  assert.equal(canAssignRole('admin', 'superadmin').allowed, false);
  assert.equal(canAssignRole('supervisor', 'superadmin').allowed, false);
  assert.equal(canAssignRole('operario', 'superadmin').allowed, false);
  assert.equal(canAssignRole('superadmin', 'admin').allowed, true);
  assert.equal(canAssignRole('admin', 'admin').allowed, false);
  assert.equal(canAssignRole('admin', 'supervisor').allowed, true);
});

test('role permissions strictly scope operario mobile tabs and hide finance/audit', () => {
  const opPerms = getRolePermissions('operario');
  assert.equal(opPerms.isOperarioFocused, true);
  assert.equal(opPerms.canViewFinance, false);
  assert.equal(opPerms.canViewAudit, false);
  assert.deepEqual(opPerms.allowedTabs, ['operaciones', 'mapa', 'activos', 'herramientas']);

  const superPerms = getRolePermissions('superadmin');
  assert.equal(superPerms.canPreviewRoles, true);
  assert.equal(superPerms.canManageCompanyAdmins, true);
  assert.equal(superPerms.canManageSuperadmins, false);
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

test('multi-tenant governance: only superadmins can create or manage companies', () => {
  assert.equal(canCreateCompany('superadmin'), true);
  assert.equal(canCreateCompany('admin'), false);
  assert.equal(canCreateCompany('supervisor'), false);
  assert.equal(canCreateCompany('operario'), false);

  assert.equal(getRolePermissions('superadmin').canManageCompanies, true);
  assert.equal(getRolePermissions('superadmin').allowedTabs.includes('empresas'), true);

  assert.equal(getRolePermissions('admin').canManageCompanies, false);
  assert.equal(getRolePermissions('admin').allowedTabs.includes('empresas'), false);

  assert.equal(getRolePermissions('supervisor').canManageCompanies, false);
  assert.equal(getRolePermissions('supervisor').allowedTabs.includes('empresas'), false);

  assert.equal(getRolePermissions('operario').canManageCompanies, false);
  assert.equal(getRolePermissions('operario').allowedTabs.includes('empresas'), false);
});

test('multi-tenant isolation: public DEMO vs private AC MONTELEC access and company filter scoping', () => {
  const demoCompany = INITIAL_COMPANIES.find((c) => c.id === DEMO_COMPANY_ID)!;
  const acMontelec = INITIAL_COMPANIES.find((c) => c.id === AC_MONTELEC_COMPANY_ID)!;
  const thirdPrivateCompany = {
    ...acMontelec,
    id: 'emp_tercero_privado',
    name: 'Otra Empresa Privada',
    visibility: 'privada' as const,
  };
  const suspendedAc = { ...acMontelec, status: 'suspendida' as const };
  const allCompanies = [demoCompany, acMontelec, thirdPrivateCompany];

  assert.equal(isPublicDemoCompany(demoCompany), true);
  assert.equal(isPublicDemoCompany(acMontelec), false);

  const founder: UserProfile = {
    ...INITIAL_STATE.users[0],
    companyId: AC_MONTELEC_COMPANY_ID,
  };
  const acAdmin: UserProfile = {
    ...INITIAL_STATE.users.find((u) => u.role === 'admin')!,
    companyId: AC_MONTELEC_COMPANY_ID,
    status: 'activo',
  };
  const pendingVisitor: UserProfile = {
    ...acAdmin,
    uid: 'visitor-uninvited',
    email: 'visitante@gmail.com',
    companyId: DEMO_COMPANY_ID,
    role: 'operario',
    status: 'pendiente',
  };
  const suspendedUser: UserProfile = {
    ...acAdmin,
    uid: 'user-suspended',
    status: 'suspendido',
  };

  // Uninvited signed-in visitor: CAN enter public DEMO, CANNOT enter AC MONTELEC, does NOT auto-enter private workspace
  assert.equal(canAccessCompany(pendingVisitor, demoCompany).allowed, true);
  assert.deepEqual(canAccessCompany(pendingVisitor, acMontelec), {
    allowed: false,
    reason: 'wrong_company',
  });
  assert.deepEqual(
    getAccessibleCompaniesForUser(pendingVisitor, allCompanies).map((c) => c.id),
    [DEMO_COMPANY_ID]
  );
  assert.equal(shouldAutoEnterCompanyWorkspace(pendingVisitor), false);
  assert.equal(canSwitchCompanyWorkspace(pendingVisitor, 'operario'), true);

  // Active AC MONTELEC admin: strictly bound to AC MONTELEC (cannot hop to DEMO or third private company)
  assert.equal(canAccessCompany(acAdmin, acMontelec).allowed, true);
  assert.deepEqual(canAccessCompany(acAdmin, demoCompany), {
    allowed: false,
    reason: 'wrong_company',
  });
  assert.deepEqual(canAccessCompany(acAdmin, thirdPrivateCompany), {
    allowed: false,
    reason: 'wrong_company',
  });
  assert.deepEqual(canAccessCompany(acAdmin, suspendedAc), {
    allowed: false,
    reason: 'suspended_company',
  });
  assert.deepEqual(
    getAccessibleCompaniesForUser(acAdmin, allCompanies).map((c) => c.id),
    [AC_MONTELEC_COMPANY_ID]
  );
  assert.equal(shouldAutoEnterCompanyWorkspace(acAdmin), true);
  assert.equal(canSwitchCompanyWorkspace(acAdmin, 'admin'), false);

  // Suspended user: blocked from ALL companies including public DEMO
  assert.equal(canAccessCompany(suspendedUser, demoCompany).allowed, false);
  assert.equal(canAccessCompany(suspendedUser, acMontelec).allowed, false);
  assert.deepEqual(getAccessibleCompaniesForUser(suspendedUser, allCompanies), []);
  assert.equal(shouldAutoEnterCompanyWorkspace(suspendedUser), false);
  assert.equal(canSwitchCompanyWorkspace(suspendedUser, 'admin'), false);

  // Platform Superadmin: auto-enters primary company, can access & switch across all companies
  assert.equal(canAccessCompany(founder, acMontelec).allowed, true);
  assert.equal(canAccessCompany(founder, demoCompany).allowed, true);
  assert.equal(canAccessCompany(founder, suspendedAc).allowed, true);
  assert.equal(getAccessibleCompaniesForUser(founder, allCompanies).length, 3);
  assert.equal(shouldAutoEnterCompanyWorkspace(founder), true);
  assert.equal(canSwitchCompanyWorkspace(founder, 'superadmin'), true);
  assert.equal(canSwitchCompanyWorkspace(founder, 'operario'), false);

  const slug = slugifyCompanyId('Tecno-Puertas Élite & Cía. S.L.', '99');
  assert.match(slug, /^[a-zA-Z0-9_\-]+$/);
  assert.ok(slug.startsWith('emp_'));

  const empty = createEmptyOperationsState();
  assert.equal(empty.workOrders.length, 0);
  assert.equal(empty.users.length, 0);

  // Seeded DEMO and AC MONTELEC states must have completely disjoint work orders & crews
  const demoOrderIds = new Set(INITIAL_COMPANY_STATES[DEMO_COMPANY_ID].workOrders.map((w) => w.id));
  const acOrderIds = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID].workOrders.map((w) => w.id);
  assert.ok(acOrderIds.length > 0);
  assert.ok(acOrderIds.every((id) => !demoOrderIds.has(id)));

  const demoCrewIds = new Set(INITIAL_COMPANY_STATES[DEMO_COMPANY_ID].crews.map((c) => c.id));
  const acCrewIds = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID].crews.map((c) => c.id);
  assert.ok(acCrewIds.length > 0);
  assert.ok(acCrewIds.every((id) => !demoCrewIds.has(id)));
});

test('weekly schedule overview computes Monday-Sunday range and aggregates per-day metrics', () => {
  // 2026-12-03 is Thursday -> week is 2026-11-30 (Lun) through 2026-12-06 (Dom)
  const week = getWeekDatesFromAnchor('2026-12-03');
  assert.deepEqual(week, [
    '2026-11-30',
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
    '2026-12-06',
  ]);
  // Sunday anchor (2026-12-06) must stay inside the same Mon-Sun week
  assert.deepEqual(getWeekDatesFromAnchor('2026-12-06'), week);
  assert.equal(shiftIsoDateDays('2026-11-30', 7), '2026-12-07');

  const acState = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const overview = buildWeeklyScheduleOverview(
    acState.workOrders,
    acState.crews,
    acState.sites,
    '2026-12-03'
  );
  assert.equal(overview.length, 7);
  assert.equal(overview[0].shortDayLabel, 'Lun');
  assert.equal(overview[6].shortDayLabel, 'Dom');

  const thursday = overview.find((d) => d.dateIso === '2026-12-03')!;
  assert.ok(thursday.totalOrders >= 3);
  assert.ok(thursday.totalMinutesBooked > 0);
});

test('assignAvailableCrewsForDate iteratively assigns open slots without double-booking same crew', () => {
  const crews = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID].crews;
  const sites = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID].sites;
  const templateOrder = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID].workOrders[0];

  const o1: WorkOrder = {
    ...templateOrder,
    id: 'wo-batch-1',
    code: 'ACM-2026-9901',
    status: 'Pendiente',
    priority: 'Urgente',
    assignedCrewId: null,
    scheduledDate: '2026-12-05',
    scheduledTime: '09:00',
    estimatedDurationMin: 90,
  };
  const o2: WorkOrder = {
    ...templateOrder,
    id: 'wo-batch-2',
    code: 'ACM-2026-9902',
    status: 'Pendiente',
    priority: 'Normal',
    assignedCrewId: null,
    scheduledDate: '2026-12-05',
    scheduledTime: '09:00', // same slot as o1!
    estimatedDurationMin: 90,
  };
  const o3: WorkOrder = {
    ...templateOrder,
    id: 'wo-batch-3',
    code: 'ACM-2026-9903',
    status: 'Pendiente',
    priority: 'Normal',
    assignedCrewId: null,
    scheduledDate: '2026-12-05',
    scheduledTime: '09:00',
    estimatedDurationMin: 90,
  };
  const o4: WorkOrder = {
    ...templateOrder,
    id: 'wo-batch-4',
    code: 'ACM-2026-9904',
    status: 'Pendiente',
    priority: 'Normal',
    assignedCrewId: null,
    scheduledDate: '2026-12-05',
    scheduledTime: '09:00', // fourth simultaneous job exceeding the 3 available crews
    estimatedDurationMin: 90,
  };

  const plan = assignAvailableCrewsForDate([o1, o2, o3, o4], crews, sites, '2026-12-05');
  assert.equal(plan.assignments.length, crews.length);
  assert.deepEqual(plan.unresolvedOrderIds, ['wo-batch-4']);
  const assignedCrewIds = new Set(plan.assignments.map((a) => a.crew.id));
  assert.equal(assignedCrewIds.size, crews.length);
});

test('AC MONTELEC administrator emails recognize acmontelec@gmail.com and vjha71@gmail.com with tenant access', () => {
  assert.deepEqual([...AC_MONTELEC_ADMIN_EMAILS], ['acmontelec@gmail.com', 'vjha71@gmail.com']);
  assert.equal(isAcMontelecAdminEmail('acmontelec@gmail.com'), true);
  assert.equal(isAcMontelecAdminEmail('AcMontelec@Gmail.Com'), true);
  assert.equal(isAcMontelecAdminEmail('vjha71@gmail.com'), true);
  assert.equal(isAcMontelecAdminEmail('VJHA71@GMAIL.COM'), true);
  assert.equal(isAcMontelecAdminEmail('other@gmail.com'), false);
  assert.equal(isAcMontelecAdminEmail(null), false);
  assert.equal(isAcMontelecAdminEmail(undefined), false);

  const acMontelec = INITIAL_COMPANIES.find((c) => c.id === AC_MONTELEC_COMPANY_ID)!;
  const demoCompany = INITIAL_COMPANIES.find((c) => c.id === DEMO_COMPANY_ID)!;
  const allCompanies = [demoCompany, acMontelec];

  const admin1: UserProfile = {
    uid: 'user-ac-1',
    displayName: 'Víctor Nac / Administración',
    email: 'acmontelec@gmail.com',
    role: 'admin',
    status: 'activo',
    companyId: AC_MONTELEC_COMPANY_ID,
    isPermanentCreator: false,
    crewId: '',
    specialties: [],
    shiftStart: '08:00',
    shiftEnd: '18:00',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const admin2: UserProfile = {
    ...admin1,
    uid: 'user-ac-2',
    displayName: 'VJHA Admin',
    email: 'vjha71@gmail.com',
  };

  assert.equal(canAccessCompany(admin1, acMontelec).allowed, true);
  assert.equal(canAccessCompany(admin2, acMontelec).allowed, true);

  const accessible1 = getAccessibleCompaniesForUser(admin1, allCompanies);
  const accessible2 = getAccessibleCompaniesForUser(admin2, allCompanies);

  assert.ok(accessible1.some((c) => c.id === AC_MONTELEC_COMPANY_ID));
  assert.ok(accessible2.some((c) => c.id === AC_MONTELEC_COMPANY_ID));
});



