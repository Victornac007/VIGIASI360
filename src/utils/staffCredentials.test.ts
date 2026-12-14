import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStaffRosterCsv,
  generateSecurePassword,
  hashPasswordPbkdf2,
  normalizeUsername,
  suggestUsername,
  validatePasswordStrength,
  validateUsername,
  verifyPasswordPbkdf2,
} from './staffCredentials';
import { INITIAL_COMPANY_STATES } from '../data/seedData';
import { AC_MONTELEC_COMPANY_ID } from './governanceEngine';

test('normalizeUsername and suggestUsername produce clean ASCII handles', () => {
  assert.equal(normalizeUsername('  Cristián Muñoz!  '), 'cristian.munoz');
  assert.equal(normalizeUsername('..Rodrigo__Araya..'), 'rodrigo__araya');
  assert.equal(suggestUsername('Claudio Morales', 'claudio.morales@acmontelec.cl'), 'claudio.morales');
  assert.equal(suggestUsername('Felipe Araya'), 'felipe.araya');
});

test('validateUsername enforces format and company uniqueness', () => {
  const existing = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID].users.map((u, idx) => ({
    ...u,
    username: idx === 0 ? 'claudio.morales' : u.username,
  }));

  assert.equal(validateUsername('ab', existing).valid, false);
  assert.equal(validateUsername('claudio.morales', existing).valid, false);
  assert.equal(validateUsername('claudio.morales', existing, existing[0].uid).valid, true);
  assert.equal(validateUsername('nuevo.tecnico', existing).valid, true);
});

test('validatePasswordStrength and generateSecurePassword enforce strong credentials', () => {
  assert.equal(validatePasswordStrength('12345').valid, false);
  assert.equal(validatePasswordStrength('sololetters').valid, false);
  assert.equal(validatePasswordStrength('12345678').valid, false);
  assert.equal(validatePasswordStrength('clave2026').score, 'media');
  assert.equal(validatePasswordStrength('Montelec#2026').score, 'fuerte');

  const generated = generateSecurePassword(12);
  assert.equal(generated.length, 12);
  const strength = validatePasswordStrength(generated);
  assert.equal(strength.valid, true);
  assert.equal(strength.score, 'fuerte');
});

test('hashPasswordPbkdf2 and verifyPasswordPbkdf2 hash securely without plaintext exposure', async () => {
  const plain = 'ACMontelec$2026';
  const hash1 = await hashPasswordPbkdf2(plain);
  const hash2 = await hashPasswordPbkdf2(plain);

  assert.ok(hash1.startsWith('pbkdf2_sha256$100000$'));
  assert.ok(!hash1.includes(plain));
  assert.notEqual(hash1, hash2); // unique random salt per hash

  assert.equal(await verifyPasswordPbkdf2(plain, hash1), true);
  assert.equal(await verifyPasswordPbkdf2('WrongPass$2026', hash1), false);
  assert.equal(await verifyPasswordPbkdf2(plain, 'plaintext_not_allowed'), false);
});

test('buildStaffRosterCsv exports roster safely and mitigates CSV formula injection', () => {
  const state = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const usersWithFormula = [
    {
      ...state.users[0],
      displayName: '=HYPERLINK("http://evil")',
      username: 'claudio.morales',
    },
  ];
  const csv = buildStaffRosterCsv(usersWithFormula, state.crews);
  assert.ok(csv.includes('Nombre Completo,RUT / Carnet,Usuario,Correo Corporativo'));
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(!csv.includes('pbkdf2_sha256'));
});
