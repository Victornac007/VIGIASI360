import type { CrewTeam, UserProfile } from '../types/logistics';
import { ROLE_LABELS } from './governanceEngine';

const PBKDF2_ITERATIONS = 100_000;
const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,39}$/;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function getCryptoApi(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API no disponible en este entorno.');
}

/**
 * Normalizes a staff username to lowercase ASCII letters, digits, dots, underscores, or hyphens.
 */
export function normalizeUsername(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^[._-]+|[._-]+$/g, '')
    .replace(/\.{2,}/g, '.')
    .slice(0, 40);
}

/**
 * Suggests a clean corporate username from a full name or email address.
 */
export function suggestUsername(displayName: string, email?: string): string {
  const fromEmail = email && email.includes('@') ? normalizeUsername(email.split('@')[0]) : '';
  if (fromEmail.length >= 3) return fromEmail;
  const parts = displayName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return normalizeUsername(`${parts[0]}.${parts[parts.length - 1]}`);
  }
  return normalizeUsername(parts[0] ?? 'usuario');
}

export function validateUsername(
  username: string,
  existingUsers: UserProfile[],
  excludeUid?: string
): { valid: boolean; normalized: string; reason?: string } {
  const normalized = normalizeUsername(username);
  if (normalized.length < 3) {
    return {
      valid: false,
      normalized,
      reason: 'El nombre de usuario debe tener al menos 3 caracteres válidos (letras o números).',
    };
  }
  if (!USERNAME_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'El usuario debe iniciar con letra o número y usar solo minúsculas, puntos, guiones o guion bajo.',
    };
  }
  const duplicate = existingUsers.find(
    (u) => u.uid !== excludeUid && normalizeUsername(u.username ?? '') === normalized
  );
  if (duplicate) {
    return {
      valid: false,
      normalized,
      reason: `El usuario "@${normalized}" ya está asignado a ${duplicate.displayName}.`,
    };
  }
  return { valid: true, normalized };
}

export interface PasswordStrengthResult {
  valid: boolean;
  score: 'debil' | 'media' | 'fuerte';
  reason?: string;
}

export function validatePasswordStrength(password: string): PasswordStrengthResult {
  if (password.length < 8) {
    return {
      valid: false,
      score: 'debil',
      reason: 'La contraseña debe tener al menos 8 caracteres.',
    };
  }
  if (password.length > 72) {
    return {
      valid: false,
      score: 'debil',
      reason: 'La contraseña no puede superar los 72 caracteres.',
    };
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  if (!hasLetter || !hasDigit) {
    return {
      valid: false,
      score: 'debil',
      reason: 'Incluye al menos una letra y un número.',
    };
  }
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasSymbol = /[^a-zA-Z0-9]/.test(password);
  if (password.length >= 10 && hasUpper && hasLower && hasDigit && hasSymbol) {
    return { valid: true, score: 'fuerte' };
  }
  return { valid: true, score: 'media' };
}

/**
 * Generates a cryptographically strong temporary password using Web Crypto CSPRNG.
 */
export function generateSecurePassword(length = 12): string {
  const safeLength = Math.max(10, Math.min(24, length));
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const cryptoApi = getCryptoApi();
  const randBytes = new Uint8Array(safeLength + 8);
  cryptoApi.getRandomValues(randBytes);

  const chars: string[] = [
    upper[randBytes[0] % upper.length],
    lower[randBytes[1] % lower.length],
    digits[randBytes[2] % digits.length],
    symbols[randBytes[3] % symbols.length],
  ];

  for (let i = 4; i < safeLength; i++) {
    chars.push(all[randBytes[i] % all.length]);
  }

  // Fisher-Yates shuffle using CSPRNG bytes
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randBytes[(i + safeLength) % randBytes.length] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

/**
 * Derives a salted PBKDF2-HMAC-SHA256 hash so passwords are never stored in plaintext.
 */
export async function hashPasswordPbkdf2(password: string): Promise<string> {
  const cryptoApi = getCryptoApi();
  const salt = new Uint8Array(16);
  cryptoApi.getRandomValues(salt);

  const enc = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  const hashHex = bytesToHex(new Uint8Array(derivedBits));
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${hashHex}`;
}

/**
 * Verifies a password against a pbkdf2_sha256$<iterations>$<saltHex>$<hashHex> hash using constant-time compare.
 */
export async function verifyPasswordPbkdf2(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;

  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2]);
  const expected = hexToBytes(parts[3]);
  if (!Number.isFinite(iterations) || iterations < 10_000 || salt.length < 8 || expected.length !== 32) {
    return false;
  }

  const cryptoApi = getCryptoApi();
  const enc = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  const actual = new Uint8Array(derivedBits);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) {
    diff |= actual[i] ^ expected[i];
  }
  return diff === 0;
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Exports the staff roster to CSV without ever including passwords or credential hashes.
 */
export function buildStaffRosterCsv(users: UserProfile[], crews: CrewTeam[]): string {
  const crewById = new Map(crews.map((c) => [c.id, c.name]));
  const header = [
    'Nombre Completo',
    'RUT / Carnet',
    'Usuario',
    'Correo Corporativo',
    'Cargo',
    'Mutualidad',
    'Rol',
    'Cuadrilla',
    'Turno',
    'Inventario Fijo',
    'Estado',
    'Método de Acceso',
    'Clave Configurada',
  ];

  const rows = users.map((u) => {
    const authLabel =
      u.authMethod === 'usuario_clave'
        ? 'Usuario y contraseña'
        : u.authMethod === 'google_y_clave'
        ? 'Google + Contraseña'
        : 'Google Workspace';
    const fixedSummary = (u.fixedInventory ?? [])
      .map((item) => `${item.quantity}x ${item.name}`)
      .join(' | ');
    return [
      u.displayName,
      u.rut || '',
      u.username || suggestUsername(u.displayName, u.email),
      u.email || '',
      u.jobTitle || '',
      u.mutual || '',
      ROLE_LABELS[u.role],
      u.crewId ? (crewById.get(u.crewId) ?? u.crewId) : 'Sin cuadrilla',
      `${u.shiftStart}-${u.shiftEnd}`,
      fixedSummary || 'Sin inventario fijo',
      u.status,
      authLabel,
      u.hasPasswordConfigured ? 'Sí' : 'No',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [header.map(escapeCsvCell).join(','), ...rows].join('\n');
}
