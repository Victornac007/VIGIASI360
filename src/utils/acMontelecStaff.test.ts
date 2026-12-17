import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AC_MONTELEC_COMPANY_METADATA,
  AC_MONTELEC_CREWS,
  AC_MONTELEC_MUTUAL_DEFAULT,
  AC_MONTELEC_STAFF,
  LEGACY_AC_PLACEHOLDER_UIDS,
} from '../data/acMontelecStaff';
import { INITIAL_COMPANIES, INITIAL_COMPANY_STATES } from '../data/seedData';
import { AC_MONTELEC_COMPANY_ID } from './governanceEngine';

const EXPECTED_REAL_RUTS = [
  '14.524.986-4',
  '18.616.701-5',
  '28.555.728-3',
  '19.235.562-1',
  '28.183.793-1',
  '18.598.322-6',
  '29.304.783-9',
  '28.874.178-6',
  '28.912.568-K',
  '44.408.731-5',
  '26.511.608-6',
  '28.850.623-K',
  '15.554.204-7',
];

test('AC MONTELEC company metadata matches official corporate document', () => {
  const company = INITIAL_COMPANIES.find((c) => c.id === AC_MONTELEC_COMPANY_ID);
  assert.ok(company, 'AC MONTELEC must exist in INITIAL_COMPANIES');
  assert.equal(company.rut, AC_MONTELEC_COMPANY_METADATA.rut);
  assert.equal(company.address, AC_MONTELEC_COMPANY_METADATA.address);
  assert.equal(company.phone, AC_MONTELEC_COMPANY_METADATA.phone);
  assert.equal(company.officePhone, AC_MONTELEC_COMPANY_METADATA.officePhone);
  assert.equal(company.contactEmail, AC_MONTELEC_COMPANY_METADATA.emailOffice);
  assert.equal(company.adminEmail, AC_MONTELEC_COMPANY_METADATA.emailPrimary);
  assert.equal(company.adminName, AC_MONTELEC_COMPANY_METADATA.managerName);
});

test('AC MONTELEC roster includes all 13 real workers with valid Firestore limits and unique identifiers', () => {
  assert.equal(AC_MONTELEC_STAFF.length, 13);

  const uidSet = new Set<string>();
  const rutSet = new Set<string>();
  const usernameSet = new Set<string>();

  for (const member of AC_MONTELEC_STAFF) {
    assert.ok(member.uid.length >= 2 && member.uid.length <= 128);
    assert.ok(!uidSet.has(member.uid), `Duplicate UID: ${member.uid}`);
    uidSet.add(member.uid);

    assert.ok(member.rut, `Missing RUT for ${member.displayName}`);
    assert.ok(!rutSet.has(member.rut), `Duplicate RUT: ${member.rut}`);
    rutSet.add(member.rut);

    assert.ok(member.username, `Missing username for ${member.displayName}`);
    assert.ok(!usernameSet.has(member.username), `Duplicate username: ${member.username}`);
    usernameSet.add(member.username);

    assert.equal(member.mutual, AC_MONTELEC_MUTUAL_DEFAULT);
    assert.ok(member.jobTitle && member.jobTitle.length <= 100, `jobTitle exceeds 100 chars: ${member.displayName}`);
    assert.equal(member.companyId, AC_MONTELEC_COMPANY_ID);
    assert.equal(member.status, 'activo');
  }

  for (const expectedRut of EXPECTED_REAL_RUTS) {
    assert.ok(rutSet.has(expectedRut), `Missing real worker RUT ${expectedRut}`);
  }
});

test('All 10 AC MONTELEC field operarios belong to balanced crews and no legacy placeholder staff remain', () => {
  const operarios = AC_MONTELEC_STAFF.filter((u) => u.role === 'operario');
  assert.equal(operarios.length, 10);

  const assignedInCrews = new Set<string>();
  for (const crew of AC_MONTELEC_CREWS) {
    for (const uid of crew.memberUids ?? []) {
      assert.ok(!assignedInCrews.has(uid), `Operario ${uid} assigned to multiple crews`);
      assignedInCrews.add(uid);
      const staff = AC_MONTELEC_STAFF.find((u) => u.uid === uid);
      assert.ok(staff, `Crew member UID ${uid} missing from AC_MONTELEC_STAFF`);
      assert.equal(staff.crewId, crew.id);
    }
  }

  assert.equal(assignedInCrews.size, operarios.length);

  const acState = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const serialized = JSON.stringify(acState);
  for (const legacyUid of LEGACY_AC_PLACEHOLDER_UIDS) {
    assert.ok(!serialized.includes(legacyUid), `Legacy placeholder UID ${legacyUid} still present in seed state`);
  }
  for (const legacyName of ['Claudio Morales', 'Rodrigo Contreras', 'Felipe Araya', 'Cristián Muñoz', 'Matías Rojas']) {
    assert.ok(!serialized.includes(legacyName), `Legacy placeholder name ${legacyName} still present in seed state`);
  }
});
