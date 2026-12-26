import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ApprovalRequest,
  AttendanceLog,
  AuditLog,
  ClientAccount,
  ClosureAttachmentRef,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  EmergencyMediaAttachment,
  ExpenseRecord,
  FieldExecutionRecord,
  FixedInventoryItem,
  InvoiceRecord,
  OperationsState,
  PurchaseOrderRecord,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  SparePartMovement,
  StaffAuthMethod,
  StaffCredentialRecord,
  UserInvitation,
  UserProfile,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import {
  AC_MONTELEC_ADMIN_EMAILS,
  AC_MONTELEC_COMPANY_ID,
  DEMO_COMPANY_ID,
  getRolePermissions,
  isAcMontelecAdminEmail,
  isPermanentCreatorEmail,
  normalizeInviteId,
} from '../utils/governanceEngine';
import { sanitizeFixedInventoryItems } from '../utils/logisticsEngine';
import {
  MAX_EMERGENCY_MEDIA_BYTES,
  MAX_EMERGENCY_MEDIA_DATAURL_CHARS,
  MAX_EMERGENCY_THUMBNAIL_DATAURL_CHARS,
  sanitizeEmergencyBriefing,
} from '../utils/emergencyBriefingEngine';
import {
  createDefaultCompanyTemplateConfig,
  mergeMissingDefaultTemplates,
  normalizeServiceType,
} from '../utils/montelecConfigEngine';
import {
  collectFieldReportMediaRefs,
  hydrateFieldReportMedia,
  offloadFieldReportMedia,
} from '../utils/fieldReportMediaEngine';
import { INITIAL_COMPANIES, INITIAL_COMPANY_STATES } from '../data/seedData';
import {
  AC_MONTELEC_COMPANY_METADATA,
  AC_MONTELEC_CREWS,
  AC_MONTELEC_STAFF,
  LEGACY_AC_PLACEHOLDER_UIDS,
} from '../data/acMontelecStaff';

function normalizeRutDigits(rut: string | undefined | null): string {
  return (rut ?? '').replace(/[^0-9kK]/g, '').toUpperCase();
}

function tsToIso(val: unknown, fallback: string = new Date().toISOString()): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.length > 0) return val;
  return fallback;
}

function clampStr(val: string | undefined | null, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

function companyCollection(companyId: string, subcollection: string) {
  return collection(db, 'companies', companyId, subcollection);
}

function companyDocRef(companyId: string, subcollection: string, docId: string) {
  return doc(db, 'companies', companyId, subcollection, docId);
}

function mapCompanyDoc(id: string, raw: Record<string, unknown>): CompanyProfile {
  const resolvedId = String(raw.id ?? id);
  const visibility: CompanyProfile['visibility'] =
    raw.visibility === 'publica' || raw.visibility === 'privada'
      ? raw.visibility
      : resolvedId === DEMO_COMPANY_ID
      ? 'publica'
      : 'privada';
  return {
    id: resolvedId,
    name: String(raw.name ?? 'Empresa'),
    codePrefix: String(raw.codePrefix ?? 'OT'),
    sector: String(raw.sector ?? ''),
    rut: typeof raw.rut === 'string' && raw.rut ? raw.rut : undefined,
    address: typeof raw.address === 'string' && raw.address ? raw.address : undefined,
    phone: typeof raw.phone === 'string' && raw.phone ? raw.phone : undefined,
    officePhone: typeof raw.officePhone === 'string' && raw.officePhone ? raw.officePhone : undefined,
    contactEmail: typeof raw.contactEmail === 'string' && raw.contactEmail ? raw.contactEmail : undefined,
    currency: (raw.currency as CompanyProfile['currency']) ?? 'USD',
    timezone: String(raw.timezone ?? 'America/Santiago'),
    accentColor: (raw.accentColor as CompanyProfile['accentColor']) ?? 'slate',
    status: (raw.status as CompanyProfile['status']) ?? 'activa',
    visibility,
    adminEmail: String(raw.adminEmail ?? ''),
    adminName: String(raw.adminName ?? ''),
    createdByUid: String(raw.createdByUid ?? ''),
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

/**
 * Ensures the signed-in Google user has a Firestore profile under /users/{uid}
 * bound strictly to their tenant company (orgId) and isolated PII under /users/{uid}/private/contact.
 */
export async function resolveAuthenticatedProfile(fbUser: User): Promise<UserProfile> {
  const uid = fbUser.uid;
  const email = (fbUser.email ?? '').trim().toLowerCase();
  const displayName = clampStr(fbUser.displayName || email.split('@')[0] || 'Usuario VigiaOps', 120);
  const founder = isPermanentCreatorEmail(email);
  const isAcAdmin = isAcMontelecAdminEmail(email);

  if (!fbUser.emailVerified && !founder) {
    throw new Error(
      'Debes verificar tu correo electrónico (revisa el enlace enviado a tu bandeja de entrada) o iniciar sesión con Google para ingresar a tu empresa.'
    );
  }

  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'contact');

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  const matchedAcAdminStaff = isAcAdmin
    ? AC_MONTELEC_STAFF.find((u) => (u.email ?? '').toLowerCase() === email)
    : undefined;

  if (existingSnap.exists()) {
    let data = existingSnap.data();
    if (founder && (data.role !== 'superadmin' || data.status !== 'activo' || !data.isPermanentCreator)) {
      try {
        await updateDoc(userRef, {
          role: 'superadmin',
          status: 'activo',
          isPermanentCreator: true,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      }
    } else if (
      isAcAdmin &&
      (data.role !== 'admin' ||
        data.orgId !== AC_MONTELEC_COMPANY_ID ||
        data.status !== 'activo' ||
        (matchedAcAdminStaff &&
          (!data.rut || !data.mutual || !data.jobTitle || !data.username)))
    ) {
      const adminSyncPatch: Record<string, unknown> = {
        role: 'admin',
        orgId: AC_MONTELEC_COMPANY_ID,
        status: 'activo',
        updatedAt: serverTimestamp(),
      };
      if (matchedAcAdminStaff) {
        if (!data.displayName || String(data.displayName).includes('@')) {
          adminSyncPatch.displayName = clampStr(matchedAcAdminStaff.displayName, 120);
        }
        if (!data.username && matchedAcAdminStaff.username) {
          adminSyncPatch.username = clampStr(matchedAcAdminStaff.username, 40);
        }
        if (!data.rut && matchedAcAdminStaff.rut) {
          adminSyncPatch.rut = clampStr(matchedAcAdminStaff.rut, 24);
        }
        if (!data.mutual && matchedAcAdminStaff.mutual) {
          adminSyncPatch.mutual = clampStr(matchedAcAdminStaff.mutual, 80);
        }
        if (!data.jobTitle && matchedAcAdminStaff.jobTitle) {
          adminSyncPatch.jobTitle = clampStr(matchedAcAdminStaff.jobTitle, 100);
        }
      }
      try {
        await updateDoc(userRef, adminSyncPatch);
        data = { ...data, ...adminSyncPatch };
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      }
    } else if (
      !founder &&
      !isAcAdmin &&
      email &&
      (data.orgId === DEMO_COMPANY_ID || data.status === 'pendiente')
    ) {
      const inviteId = normalizeInviteId(email);
      try {
        const invSnap = await getDoc(doc(db, 'invitations', inviteId));
        if (
          invSnap.exists() &&
          invSnap.data().status === 'pendiente' &&
          invSnap.data().role !== 'superadmin' &&
          typeof invSnap.data().orgId === 'string' &&
          invSnap.data().orgId.length >= 2 &&
          invSnap.data().orgId !== DEMO_COMPANY_ID
        ) {
          const invData = invSnap.data();
          const promotedPayload = {
            orgId: invData.orgId,
            displayName: clampStr(String(invData.displayName ?? data.displayName ?? displayName), 120),
            role: invData.role as UserProfile['role'],
            status: 'activo' as const,
            crewId: clampStr(String(invData.crewId ?? ''), 128),
            specialties: Array.isArray(invData.specialties) ? invData.specialties.slice(0, 10) : [],
            shiftStart: String(invData.shiftStart ?? '08:00'),
            shiftEnd: String(invData.shiftEnd ?? '18:00'),
            inviteId,
          };
          await updateDoc(userRef, {
            ...promotedPayload,
            updatedAt: serverTimestamp(),
          });
          data = { ...data, ...promotedPayload };
          try {
            await updateDoc(doc(db, 'invitations', inviteId), {
              status: 'aceptada',
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-fatal if invite status update fails
          }
        }
      } catch {
        // No pending invitation found for this email; keep existing profile
      }
    }

    try {
      const privSnap = await getDoc(privateRef);
      if (!privSnap.exists()) {
        await setDoc(privateRef, {
          uid,
          email: clampStr(email, 200),
          phone: '',
          emergencyContact: '',
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal if private contact cannot be checked immediately
    }

    const isLegacyOrg =
      data.orgId === 'emp_default' ||
      data.orgId === 'default' ||
      data.orgId === 'demo' ||
      ((founder || isAcAdmin) && data.orgId !== AC_MONTELEC_COMPANY_ID);

    const resolvedOrgId =
      typeof data.orgId === 'string' && data.orgId.length >= 2 && !isLegacyOrg
        ? data.orgId
        : founder || isAcAdmin
        ? AC_MONTELEC_COMPANY_ID
        : DEMO_COMPANY_ID;

    const rawRole = data.role as UserProfile['role'];
    const resolvedRole: UserProfile['role'] = founder
      ? 'superadmin'
      : isAcAdmin
      ? 'admin'
      : rawRole === 'superadmin'
      ? 'operario'
      : rawRole;

    const resolvedStatus = founder || isAcAdmin ? 'activo' : (data.status as UserProfile['status']);

    return {
      uid,
      companyId: resolvedOrgId,
      displayName: String(data.displayName ?? displayName),
      username: typeof data.username === 'string' ? data.username : undefined,
      rut: typeof data.rut === 'string' ? data.rut : undefined,
      mutual: typeof data.mutual === 'string' ? data.mutual : undefined,
      jobTitle: typeof data.jobTitle === 'string' ? data.jobTitle : undefined,
      email,
      role: resolvedRole,
      status: resolvedStatus,
      isPermanentCreator: founder ? true : Boolean(data.isPermanentCreator),
      crewId: String(data.crewId ?? ''),
      specialties: Array.isArray(data.specialties) ? data.specialties : [],
      shiftStart: String(data.shiftStart ?? '08:00'),
      shiftEnd: String(data.shiftEnd ?? '18:00'),
      fixedInventory: Array.isArray(data.fixedInventory)
        ? sanitizeFixedInventoryItems(data.fixedInventory as FixedInventoryItem[])
        : undefined,
      authMethod: (data.authMethod as StaffAuthMethod) ?? 'google',
      hasPasswordConfigured: Boolean(data.hasPasswordConfigured),
      mustChangePassword: Boolean(data.mustChangePassword),
      passwordUpdatedAt: typeof data.passwordUpdatedAt === 'string' ? data.passwordUpdatedAt : undefined,
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
    };
  }

  // Check if there is a pending tenant-bound invitation for this email
  const inviteId = normalizeInviteId(email);
  let matchedInvite: Record<string, unknown> | null = null;
  if (!founder && email) {
    try {
      const invSnap = await getDoc(doc(db, 'invitations', inviteId));
      if (
        invSnap.exists() &&
        invSnap.data().status === 'pendiente' &&
        invSnap.data().role !== 'superadmin'
      ) {
        matchedInvite = invSnap.data();
      }
    } catch {
      // No invitation or not accessible; fall back to public DEMO / pending registration
    }
  }

  const assignedOrgId = founder || isAcAdmin
    ? AC_MONTELEC_COMPANY_ID
    : matchedInvite && typeof matchedInvite.orgId === 'string' && matchedInvite.orgId.length >= 2
    ? matchedInvite.orgId
    : DEMO_COMPANY_ID;

  const assignedRole: UserProfile['role'] = founder
    ? 'superadmin'
    : isAcAdmin
    ? 'admin'
    : matchedInvite
    ? (matchedInvite.role as UserProfile['role'])
    : 'operario';

  const assignedStatus: UserProfile['status'] = founder || isAcAdmin || matchedInvite ? 'activo' : 'pendiente';
  const assignedCrewId = matchedInvite ? String(matchedInvite.crewId ?? '') : '';
  const assignedSpecialties =
    matchedInvite && Array.isArray(matchedInvite.specialties)
      ? matchedInvite.specialties.slice(0, 10)
      : [];
  const shiftStart = matchedInvite ? String(matchedInvite.shiftStart ?? '08:00') : '08:00';
  const shiftEnd = matchedInvite ? String(matchedInvite.shiftEnd ?? '18:00') : '18:00';

  const resolvedDisplayName = matchedAcAdminStaff
    ? clampStr(matchedAcAdminStaff.displayName, 120)
    : matchedInvite
    ? clampStr(String(matchedInvite.displayName ?? displayName), 120)
    : displayName;

  const profilePayload: Record<string, unknown> = {
    uid,
    orgId: assignedOrgId,
    displayName: resolvedDisplayName,
    role: assignedRole,
    status: assignedStatus,
    isPermanentCreator: founder,
    crewId: clampStr(assignedCrewId, 128),
    specialties: assignedSpecialties,
    shiftStart,
    shiftEnd,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (matchedAcAdminStaff?.username) {
    profilePayload.username = clampStr(matchedAcAdminStaff.username, 40);
  }
  if (matchedAcAdminStaff?.rut) {
    profilePayload.rut = clampStr(matchedAcAdminStaff.rut, 24);
  }
  if (matchedAcAdminStaff?.mutual) {
    profilePayload.mutual = clampStr(matchedAcAdminStaff.mutual, 80);
  }
  if (matchedAcAdminStaff?.jobTitle) {
    profilePayload.jobTitle = clampStr(matchedAcAdminStaff.jobTitle, 100);
  }
  if (matchedInvite) {
    profilePayload.inviteId = inviteId;
  }

  try {
    await setDoc(userRef, profilePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
  }

  try {
    await setDoc(privateRef, {
      uid,
      email: clampStr(email, 200),
      phone: matchedAcAdminStaff?.phone ? clampStr(matchedAcAdminStaff.phone, 40) : '',
      emergencyContact: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${uid}/private/contact`);
  }

  if (matchedInvite) {
    try {
      await updateDoc(doc(db, 'invitations', inviteId), {
        status: 'aceptada',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if invite status update fails
    }
  }

  const nowIso = new Date().toISOString();
  return {
    uid,
    companyId: assignedOrgId,
    displayName: String(profilePayload.displayName),
    username: matchedAcAdminStaff?.username,
    rut: matchedAcAdminStaff?.rut,
    mutual: matchedAcAdminStaff?.mutual,
    jobTitle: matchedAcAdminStaff?.jobTitle,
    email,
    phone: matchedAcAdminStaff?.phone,
    role: assignedRole,
    status: assignedStatus,
    isPermanentCreator: founder,
    crewId: assignedCrewId,
    specialties: assignedSpecialties as UserProfile['specialties'],
    shiftStart,
    shiftEnd,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

// ─── Company Directory & Provisioning (Superadmin Only for Create/List) ────

export async function ensureDefaultCompaniesExist(actor: UserProfile): Promise<void> {
  if (actor.role !== 'superadmin') return;
  for (const base of INITIAL_COMPANIES) {
    const ref = doc(db, 'companies', base.id);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          id: base.id,
          name: clampStr(base.name, 140),
          codePrefix: clampStr(base.codePrefix.toUpperCase(), 8),
          sector: clampStr(base.sector, 160),
          ...(base.rut ? { rut: clampStr(base.rut, 50) } : {}),
          ...(base.address ? { address: clampStr(base.address, 240) } : {}),
          ...(base.phone ? { phone: clampStr(base.phone, 40) } : {}),
          ...(base.officePhone ? { officePhone: clampStr(base.officePhone, 40) } : {}),
          ...(base.contactEmail ? { contactEmail: clampStr(base.contactEmail, 200) } : {}),
          currency: base.currency,
          timezone: clampStr(base.timezone, 64),
          accentColor: base.accentColor,
          status: base.status,
          visibility: base.visibility,
          adminEmail: clampStr(base.adminEmail || actor.email, 200).toLowerCase(),
          adminName: clampStr(base.adminName || actor.displayName, 120),
          createdByUid: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (base.id === AC_MONTELEC_COMPANY_ID) {
        const cur = snap.data() as Record<string, unknown>;
        if (!cur.rut || !cur.address || !cur.phone || !cur.officePhone || !cur.contactEmail) {
          await updateDoc(ref, {
            rut: clampStr(AC_MONTELEC_COMPANY_METADATA.rut, 50),
            address: clampStr(AC_MONTELEC_COMPANY_METADATA.address, 240),
            phone: clampStr(AC_MONTELEC_COMPANY_METADATA.phone, 40),
            officePhone: clampStr(AC_MONTELEC_COMPANY_METADATA.officePhone, 40),
            contactEmail: clampStr(AC_MONTELEC_COMPANY_METADATA.emailOffice, 200),
            adminName: clampStr(AC_MONTELEC_COMPANY_METADATA.managerName, 120),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `companies/${base.id}`);
    }
  }

  // Pre-seed default invitations for AC MONTELEC administrators in Firestore
  for (const adminEmail of AC_MONTELEC_ADMIN_EMAILS) {
    const inviteId = normalizeInviteId(adminEmail);
    const invRef = doc(db, 'invitations', inviteId);
    try {
      const invSnap = await getDoc(invRef);
      if (!invSnap.exists()) {
        const invDisplayName =
          adminEmail === 'acmontelec@gmail.com'
            ? 'Alex Sandro Cifuentes Melo'
            : 'Victor José Herrera Aguilar';
        await setDoc(invRef, {
          orgId: AC_MONTELEC_COMPANY_ID,
          email: adminEmail,
          displayName: invDisplayName,
          role: 'admin',
          crewId: '',
          specialties: ['Cortina Metálica', 'Sistema Eléctrico'],
          shiftStart: '08:00',
          shiftEnd: '18:00',
          status: 'pendiente',
          invitedByUid: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal if invitation pre-seeding is skipped or already configured
    }
  }
}

export async function fetchCompanyById(companyId: string): Promise<CompanyProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'companies', companyId));
    if (!snap.exists()) return null;
    return mapCompanyDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `companies/${companyId}`);
  }
}

export function subscribeAllCompanies(
  onCompanies: (companies: CompanyProfile[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'companies'), limit(100)),
    (snap) => {
      const list = snap.docs
        .map((d) => mapCompanyDoc(d.id, d.data() as Record<string, unknown>))
        .filter((c) => c.id !== 'vigiaops_main')
        .sort((a, b) => {
          if (a.id === AC_MONTELEC_COMPANY_ID) return -1;
          if (b.id === AC_MONTELEC_COMPANY_ID) return 1;
          if (a.id === DEMO_COMPANY_ID) return -1;
          if (b.id === DEMO_COMPANY_ID) return 1;
          return a.name.localeCompare(b.name);
        });
      onCompanies(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'companies');
    }
  );
}

/**
 * Subscribes only to the specific company document a non-superadmin user is allowed to see:
 * active members bound to a private company see ONLY their assigned company;
 * uninvited pending visitors see ONLY the public DEMO company.
 * Never runs a collection list query on /companies.
 */
export function subscribeAccessibleCompaniesForMember(
  profile: UserProfile,
  onCompanies: (companies: CompanyProfile[]) => void
): Unsubscribe {
  const hasPrivateBinding =
    profile.status === 'activo' &&
    Boolean(profile.companyId) &&
    profile.companyId !== DEMO_COMPANY_ID &&
    profile.companyId !== 'vigiaops_main';

  const targetIds = new Set<string>(
    hasPrivateBinding ? [profile.companyId!] : [DEMO_COMPANY_ID]
  );

  const byId = new Map<string, CompanyProfile>();
  const demoFallback = INITIAL_COMPANIES.find((c) => c.id === DEMO_COMPANY_ID)!;
  const acFallback = INITIAL_COMPANIES.find((c) => c.id === AC_MONTELEC_COMPANY_ID);

  if (hasPrivateBinding) {
    if (profile.companyId === AC_MONTELEC_COMPANY_ID && acFallback) {
      byId.set(AC_MONTELEC_COMPANY_ID, acFallback);
    }
  } else {
    byId.set(DEMO_COMPANY_ID, demoFallback);
  }

  const emit = () => {
    const list = Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
    onCompanies(list);
  };

  if (byId.size > 0) {
    emit();
  }

  const unsubs: Unsubscribe[] = [];
  for (const companyId of targetIds) {
    const unsub = onSnapshot(
      doc(db, 'companies', companyId),
      (snap) => {
        if (snap.exists()) {
          byId.set(companyId, mapCompanyDoc(snap.id, snap.data() as Record<string, unknown>));
        } else if (companyId === DEMO_COMPANY_ID) {
          byId.set(DEMO_COMPANY_ID, demoFallback);
        } else if (companyId === AC_MONTELEC_COMPANY_ID && acFallback) {
          byId.set(AC_MONTELEC_COMPANY_ID, acFallback);
        } else {
          byId.delete(companyId);
        }
        emit();
      },
      (error) => {
        if (companyId === DEMO_COMPANY_ID) {
          byId.set(DEMO_COMPANY_ID, demoFallback);
          emit();
          return;
        }
        if (companyId === AC_MONTELEC_COMPANY_ID && acFallback) {
          byId.set(AC_MONTELEC_COMPANY_ID, acFallback);
          emit();
          return;
        }
        handleFirestoreError(error, OperationType.GET, `companies/${companyId}`);
      }
    );
    unsubs.push(unsub);
  }

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

/**
 * Ensures an active staff member with a verified email has a matching /invitations/{inviteId}
 * entry so signing in via Google automatically routes their account to the right company and role.
 */
export async function ensureUserEmailInvitation(
  companyId: string,
  staff: UserProfile,
  actorUid: string,
  actorRole: UserProfile['role']
): Promise<void> {
  const email = (staff.email ?? '').trim().toLowerCase();
  if (!email || staff.isPermanentCreator || staff.role === 'superadmin') return;
  if (actorRole !== 'superadmin' && staff.role === 'admin') return;

  const inviteId = normalizeInviteId(email);
  const ref = doc(db, 'invitations', inviteId);
  const desiredStatus: UserInvitation['status'] =
    staff.status === 'activo' ? 'pendiente' : 'revocada';

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        orgId: companyId,
        email: clampStr(email, 200),
        displayName: clampStr(staff.displayName, 120),
        role: staff.role,
        crewId: clampStr(staff.crewId, 128),
        specialties: staff.specialties.slice(0, 10),
        shiftStart: clampStr(staff.shiftStart || '08:00', 5),
        shiftEnd: clampStr(staff.shiftEnd || '18:00', 5),
        status: desiredStatus,
        invitedByUid: clampStr(actorUid, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data().orgId === companyId && snap.data().status !== 'aceptada') {
      await updateDoc(ref, {
        displayName: clampStr(staff.displayName, 120),
        role: staff.role,
        crewId: clampStr(staff.crewId, 128),
        specialties: staff.specialties.slice(0, 10),
        shiftStart: clampStr(staff.shiftStart || '08:00', 5),
        shiftEnd: clampStr(staff.shiftEnd || '18:00', 5),
        status: desiredStatus,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if invite cannot be written (e.g. non-superadmin updating admin user)
  }
}

export async function createCompanyWorkspace(
  company: CompanyProfile,
  actor: UserProfile,
  initialInvite: UserInvitation
): Promise<void> {
  const ref = doc(db, 'companies', company.id);
  try {
    await setDoc(ref, {
      id: clampStr(company.id, 64),
      name: clampStr(company.name, 140),
      codePrefix: clampStr(company.codePrefix.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OT', 8),
      sector: clampStr(company.sector, 160),
      ...(company.rut ? { rut: clampStr(company.rut, 50) } : {}),
      ...(company.address ? { address: clampStr(company.address, 240) } : {}),
      ...(company.phone ? { phone: clampStr(company.phone, 40) } : {}),
      ...(company.officePhone ? { officePhone: clampStr(company.officePhone, 40) } : {}),
      ...(company.contactEmail ? { contactEmail: clampStr(company.contactEmail, 200) } : {}),
      currency: company.currency,
      timezone: clampStr(company.timezone, 64),
      accentColor: company.accentColor,
      status: company.status,
      visibility: company.visibility ?? 'privada',
      adminEmail: clampStr(company.adminEmail.toLowerCase(), 200),
      adminName: clampStr(company.adminName, 120),
      createdByUid: clampStr(actor.uid, 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `companies/${company.id}`);
  }

  await upsertInvitationDoc(company.id, initialInvite, true);

  await appendAuditLogDoc(company.id, {
    id: `aud-company-${Date.now()}`,
    actorUid: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    module: 'empresas',
    action: 'Empresa creada',
    targetId: company.id,
    summary: `Espacio aislado "${company.name}" creado por Superadmin. Invitación enviada a ${company.adminEmail}.`,
    createdAt: new Date().toISOString(),
  });
}

export async function updateCompanyDoc(
  company: CompanyProfile,
  isPlatformSuperadmin: boolean
): Promise<void> {
  const ref = doc(db, 'companies', company.id);
  const payload: Record<string, unknown> = {
    name: clampStr(company.name, 140),
    codePrefix: clampStr(company.codePrefix.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OT', 8),
    sector: clampStr(company.sector, 160),
    ...(company.rut !== undefined ? { rut: clampStr(company.rut, 50) } : {}),
    ...(company.address !== undefined ? { address: clampStr(company.address, 240) } : {}),
    ...(company.phone !== undefined ? { phone: clampStr(company.phone, 40) } : {}),
    ...(company.officePhone !== undefined ? { officePhone: clampStr(company.officePhone, 40) } : {}),
    ...(company.contactEmail !== undefined ? { contactEmail: clampStr(company.contactEmail, 200) } : {}),
    currency: company.currency,
    timezone: clampStr(company.timezone, 64),
    accentColor: company.accentColor,
    updatedAt: serverTimestamp(),
  };
  if (isPlatformSuperadmin) {
    payload.status = company.status;
    payload.visibility = company.visibility ?? 'privada';
    payload.adminEmail = clampStr(company.adminEmail.toLowerCase(), 200);
    payload.adminName = clampStr(company.adminName, 120);
  }
  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `companies/${company.id}`);
  }
}

const syncedSeedCatalogCompanies = new Set<string>();

/**
 * Seeds initial catalog into /companies/demo_publica or /companies/emp_ac_montelec once
 * when an Admin or Superadmin enters a fresh core workspace. For AC MONTELEC, also
 * incrementally inserts any newly added Easy 2026 catalog stores that do not exist yet
 * without overwriting addresses or fields already edited by company administrators.
 */
export async function seedInitialCatalogIfEmpty(
  companyId: string,
  actor: UserProfile
): Promise<void> {
  const seed = INITIAL_COMPANY_STATES[companyId];
  if (!seed) return;
  if (actor.role !== 'superadmin' && actor.role !== 'admin') return;
  if (syncedSeedCatalogCompanies.has(companyId)) return;

  let existingSites;
  try {
    const sitesQuery = query(companyCollection(companyId, 'sites'), where('orgId', '==', companyId));
    existingSites = await getDocs(sitesQuery);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `companies/${companyId}/sites`);
  }

  syncedSeedCatalogCompanies.add(companyId);

  if (existingSites && !existingSites.empty) {
    if (companyId === AC_MONTELEC_COMPANY_ID) {
      const existingById = new Map<string, Record<string, unknown>>();
      const existingStoreCodes = new Set<string>();
      for (const docSnap of existingSites.docs) {
        const data = docSnap.data() as Record<string, unknown>;
        existingById.set(docSnap.id, data);
        const sc = String(data.storeCode ?? '').trim().toUpperCase();
        if (sc) existingStoreCodes.add(sc);
      }

      const sitesToUpsert: SiteLocation[] = [];

      // Reconcile legacy seed site codes (El Llano E512 -> E513, Portal Ñuñoa PN01 -> E775)
      // while strictly preserving any address/notes previously customized by admins.
      const legacyElLlano = existingById.get('acm-site-2');
      if (
        legacyElLlano &&
        String(legacyElLlano.storeCode ?? '').toUpperCase() === 'E512' &&
        String(legacyElLlano.name ?? '').toLowerCase().includes('llano')
      ) {
        const seedElLlano = seed.sites.find((s) => s.id === 'acm-site-2');
        if (seedElLlano) {
          existingStoreCodes.delete('E512');
          existingStoreCodes.add('E513');
          sitesToUpsert.push({
            ...seedElLlano,
            address: String(legacyElLlano.address ?? seedElLlano.address),
            accessNotes: String(legacyElLlano.accessNotes ?? seedElLlano.accessNotes),
          });
        }
      }

      const legacyPortalNunoa = existingById.get('acm-site-3');
      if (
        legacyPortalNunoa &&
        String(legacyPortalNunoa.storeCode ?? '').toUpperCase() === 'PN01' &&
        String(legacyPortalNunoa.name ?? '').toLowerCase().includes('ñuñoa')
      ) {
        const seedPortalNunoa = seed.sites.find((s) => s.id === 'acm-site-3');
        if (seedPortalNunoa) {
          existingStoreCodes.add('E775');
          sitesToUpsert.push({
            ...seedPortalNunoa,
            address: String(legacyPortalNunoa.address ?? seedPortalNunoa.address),
            accessNotes: String(legacyPortalNunoa.accessNotes ?? seedPortalNunoa.accessNotes),
          });
        }
      }

      for (const seedSite of seed.sites) {
        if (existingById.has(seedSite.id)) continue;
        const sc = (seedSite.storeCode ?? '').trim().toUpperCase();
        if (sc && existingStoreCodes.has(sc)) continue;
        sitesToUpsert.push(seedSite);
        if (sc) existingStoreCodes.add(sc);
      }

      if (sitesToUpsert.length > 0) {
        for (let i = 0; i < sitesToUpsert.length; i += 40) {
          await Promise.all(sitesToUpsert.slice(i, i + 40).map((s) => upsertSiteDoc(companyId, s)));
        }
      }

      // Idempotent real AC MONTELEC personnel, crew, and company metadata reconciliation
      try {
        const [existingUsersSnap, existingCrewsSnap, existingInvitesSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), where('orgId', '==', companyId))),
          getDocs(query(companyCollection(companyId, 'crews'), where('orgId', '==', companyId))),
          getDocs(query(collection(db, 'invitations'), where('orgId', '==', companyId))),
        ]);

        const existingUserByUid = new Map<string, Record<string, unknown>>();
        const existingUserByRut = new Map<string, string>();
        const existingUserByUsername = new Map<string, string>();
        for (const docSnap of existingUsersSnap.docs) {
          const data = docSnap.data() as Record<string, unknown>;
          existingUserByUid.set(docSnap.id, data);
          const normRut = normalizeRutDigits(String(data.rut ?? ''));
          if (normRut) existingUserByRut.set(normRut, docSnap.id);
          const uname = String(data.username ?? '').trim().toLowerCase();
          if (uname) existingUserByUsername.set(uname, docSnap.id);
        }

        const acceptedEmails = new Set<string>();
        for (const invSnap of existingInvitesSnap.docs) {
          const invData = invSnap.data() as Record<string, unknown>;
          if (invData.status === 'aceptada' && typeof invData.email === 'string') {
            acceptedEmails.add(invData.email.trim().toLowerCase());
          }
        }
        if (actor.email) {
          acceptedEmails.add(actor.email.trim().toLowerCase());
        }

        // Remove or suspend legacy fictional placeholder users
        const legacyUidSet = new Set<string>(LEGACY_AC_PLACEHOLDER_UIDS);
        for (const legacyUid of LEGACY_AC_PLACEHOLDER_UIDS) {
          const legacyData = existingUserByUid.get(legacyUid);
          if (!legacyData) continue;
          if (actor.role === 'superadmin') {
            await deleteDoc(doc(db, 'users', legacyUid));
          } else if (legacyData.status !== 'suspendido') {
            await updateDoc(doc(db, 'users', legacyUid), {
              status: 'suspendido',
              crewId: '',
              updatedAt: serverTimestamp(),
            });
          }
        }

        // Upsert missing real AC MONTELEC workers without overwriting admin-customized Google users
        for (const staff of AC_MONTELEC_STAFF) {
          const staffEmail = (staff.email ?? '').trim().toLowerCase();
          const normRut = normalizeRutDigits(staff.rut);
          const matchedUid =
            (existingUserByUid.has(staff.uid) ? staff.uid : undefined) ??
            (normRut ? existingUserByRut.get(normRut) : undefined) ??
            (staff.username ? existingUserByUsername.get(staff.username.toLowerCase()) : undefined);

          if (!matchedUid) {
            if (staffEmail && acceptedEmails.has(staffEmail)) {
              // Admin/user already signed in via Google under Firebase Auth UID; avoid creating a duplicate card
              continue;
            }
            if (staff.role === 'admin' && actor.role !== 'superadmin') {
              // Only Superadmin can create other admin records or invitations per Firestore rules
              continue;
            }
            await upsertUserProfileDoc(companyId, staff, true);
            if (staffEmail) {
              await upsertStaffPrivateContactDoc(staff.uid, staffEmail, staff.phone ?? '');
              await ensureUserEmailInvitation(companyId, staff, actor.uid, actor.role);
            }
          } else {
            const existingDoc = existingUserByUid.get(matchedUid)!;
            const existingRole = String(existingDoc.role ?? '');
            const canEditExisting =
              actor.role === 'superadmin' ||
              matchedUid === actor.uid ||
              (actor.role === 'admin' && existingRole !== 'admin' && existingRole !== 'superadmin');

            if (canEditExisting && (!existingDoc.rut || !existingDoc.mutual || !existingDoc.jobTitle)) {
              await updateDoc(doc(db, 'users', matchedUid), {
                ...(existingDoc.rut ? {} : { rut: clampStr(staff.rut, 24) }),
                ...(existingDoc.mutual ? {} : { mutual: clampStr(staff.mutual, 80) }),
                ...(existingDoc.jobTitle ? {} : { jobTitle: clampStr(staff.jobTitle, 100) }),
                updatedAt: serverTimestamp(),
              });
            }
          }
        }

        // Sync balanced AC MONTELEC crews if missing or still referencing legacy placeholder UIDs
        const existingCrewById = new Map<string, Record<string, unknown>>();
        for (const cSnap of existingCrewsSnap.docs) {
          existingCrewById.set(cSnap.id, cSnap.data() as Record<string, unknown>);
        }
        for (const crew of AC_MONTELEC_CREWS) {
          const existingCrew = existingCrewById.get(crew.id);
          const existingMemberUids = Array.isArray(existingCrew?.memberUids)
            ? (existingCrew!.memberUids as string[])
            : [];
          const hasLegacyMember = existingMemberUids.some((uid) => legacyUidSet.has(uid));
          if (!existingCrew || hasLegacyMember || existingMemberUids.length === 0) {
            await upsertCrewDoc(companyId, crew);
          }
        }

        // Ensure company metadata fields are populated on /companies/emp_ac_montelec
        const companySnap = await getDoc(doc(db, 'companies', companyId));
        if (companySnap.exists()) {
          const cData = companySnap.data() as Record<string, unknown>;
          if (!cData.rut || !cData.address || !cData.phone || !cData.officePhone || !cData.contactEmail) {
            await updateDoc(doc(db, 'companies', companyId), {
              rut: clampStr(AC_MONTELEC_COMPANY_METADATA.rut, 50),
              address: clampStr(AC_MONTELEC_COMPANY_METADATA.address, 240),
              phone: clampStr(AC_MONTELEC_COMPANY_METADATA.phone, 40),
              officePhone: clampStr(AC_MONTELEC_COMPANY_METADATA.officePhone, 40),
              contactEmail: clampStr(AC_MONTELEC_COMPANY_METADATA.emailOffice, 200),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch {
        // Non-fatal if background reconciliation encounters a transient permission/network state
      }
    }
    return;
  }

  await Promise.all(seed.clients.map((c) => upsertClientDoc(companyId, c)));
  await upsertTemplateConfigDoc(companyId, seed.templateConfig);
  for (let i = 0; i < seed.sites.length; i += 40) {
    await Promise.all(seed.sites.slice(i, i + 40).map((s) => upsertSiteDoc(companyId, s)));
  }
  await Promise.all(seed.crews.map((c) => upsertCrewDoc(companyId, c)));
  await Promise.all(seed.workOrders.map((w) => upsertWorkOrderDoc(companyId, w)));
  await Promise.all(seed.assets.map((a) => upsertAssetDoc(companyId, a)));
  await Promise.all(seed.tools.map((t) => upsertToolDoc(companyId, t)));
  await Promise.all(seed.invoices.map((i) => upsertInvoiceDoc(companyId, i)));
  await Promise.all(seed.expenses.map((e) => upsertExpenseDoc(companyId, e, actor.uid)));
  await Promise.all(seed.spareParts.map((sp) => upsertSparePartDoc(companyId, sp)));
  await Promise.all(
    (seed.sparePartMovements ?? []).map((mov) => appendSparePartMovementDoc(companyId, mov))
  );
  await Promise.all((seed.purchaseOrders ?? []).map((po) => upsertPurchaseOrderDoc(companyId, po)));
  await Promise.all((seed.fieldReports ?? []).map((fr) => upsertFieldReportDoc(companyId, fr)));
  await Promise.all(
    seed.users
      .filter((u) => u.uid !== actor.uid && !u.isPermanentCreator && u.role !== 'superadmin')
      .map((u) => upsertUserProfileDoc(companyId, u, true))
  );
  await Promise.all(
    seed.invitations.map((inv) =>
      upsertInvitationDoc(companyId, { ...inv, invitedByUid: actor.uid }, true)
    )
  );
  await Promise.all(
    seed.users
      .filter((u) => Boolean(u.email) && !u.isPermanentCreator)
      .map((u) => ensureUserEmailInvitation(companyId, u, actor.uid, actor.role))
  );
  await Promise.all(seed.attendanceLogs.map((att) => upsertAttendanceDoc(companyId, att, true)));
  await Promise.all(
    seed.approvalRequests.map((req) =>
      upsertApprovalDoc(companyId, { ...req, requestedByUid: actor.uid }, true)
    )
  );
  await appendAuditLogDoc(companyId, {
    id: `aud-boot-${Date.now()}`,
    actorUid: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    module: 'operaciones',
    action: 'Inicialización de empresa',
    targetId: companyId,
    summary: `Catálogo inicial de ${companyId === AC_MONTELEC_COMPANY_ID ? 'AC MONTELEC' : 'VigiaOps DEMO'} sincronizado en Firestore.`,
    createdAt: new Date().toISOString(),
  });
}

// ─── Tenant-Isolated & Role-Scoped Real-Time Subscriptions ─────────────────

// In-memory cache of hydrated field report photo blobs keyed by `${companyId}/${reportId}/${mediaId}`
const fieldReportMediaCache = new Map<string, string>();
const inflightFieldReportMedia = new Map<string, Promise<string | null>>();

const QUERY_LIMITS = {
  clients: 100,
  sites: 500,
  crews: 100,
  assets: 1000,
  tools: 500,
  fieldReports: 300,
  users: 300,
  workOrders: 500,
  attendanceLogs: 400,
  approvalRequests: 200,
  auditLogs: 300,
  expenses: 400,
  spareParts: 500,
  sparePartMovements: 500,
  purchaseOrders: 250,
  invitations: 200,
  invoices: 300,
} as const;

function fieldReportMediaCacheKey(companyId: string, reportId: string, mediaId: string): string {
  return `${companyId}/${reportId}/${mediaId}`;
}

async function fetchFieldReportMediaOnce(
  companyId: string,
  reportId: string,
  mediaId: string
): Promise<string | null> {
  const key = fieldReportMediaCacheKey(companyId, reportId, mediaId);
  const cached = fieldReportMediaCache.get(key);
  if (cached) return cached;
  const inflight = inflightFieldReportMedia.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const ref = doc(db, 'companies', companyId, 'fieldReports', reportId, 'media', mediaId);
      const snap = await getDoc(ref);
      if (!snap.exists()) return null;
      const dataUrl = snap.data().dataUrl;
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        fieldReportMediaCache.set(key, dataUrl);
        return dataUrl;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightFieldReportMedia.delete(key);
    }
  })();

  inflightFieldReportMedia.set(key, task);
  return task;
}

export function subscribeCompanyState(
  companyId: string,
  profile: UserProfile,
  onPatch: (patch: Partial<OperationsState>) => void
): Unsubscribe {
  const perms = getRolePermissions(profile.role);
  const unsubs: Unsubscribe[] = [];
  let isActive = true;

  const listen = <T,>(
    pathName: string,
    q: ReturnType<typeof query>,
    key: keyof OperationsState,
    mapper?: (raw: Record<string, unknown>) => T
  ) => {
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return mapper ? mapper({ ...data, id: data.id ?? d.id }) : ({ ...data, id: data.id ?? d.id } as T);
        });
        onPatch({ [key]: rows } as Partial<OperationsState>);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, pathName);
      }
    );
    unsubs.push(unsub);
  };

  // Physically isolated company subcollections
  listen<ClientAccount>(
    `companies/${companyId}/clients`,
    query(companyCollection(companyId, 'clients'), where('orgId', '==', companyId), limit(QUERY_LIMITS.clients)),
    'clients',
    (raw) => ({
      ...(raw as unknown as ClientAccount),
      createdAt: tsToIso(raw.createdAt),
      updatedAt: tsToIso(raw.updatedAt),
    })
  );

  // Company-level configurable checklist templates & OT fields
  const unsubTemplateConfig = onSnapshot(
    companyDocRef(companyId, 'config', 'templates'),
    (snap) => {
      if (snap.exists()) {
        const raw = snap.data() as Record<string, unknown>;
        const parsedConfig: CompanyTemplateConfig = {
          nextOtFolio: Number(raw.nextOtFolio ?? 100),
          allowPhysicalFolioPhoto: Boolean(raw.allowPhysicalFolioPhoto ?? true),
          allowSecondClientSignature: Boolean(raw.allowSecondClientSignature ?? true),
          allowSkipPlanillaClientSignature: Boolean(raw.allowSkipPlanillaClientSignature ?? true),
          templates: Array.isArray(raw.templates)
            ? (raw.templates as CompanyTemplateConfig['templates'])
            : createDefaultCompanyTemplateConfig(companyId).templates,
          customOtFields: Array.isArray(raw.customOtFields)
            ? (raw.customOtFields as CompanyTemplateConfig['customOtFields'])
            : [],
          customCategories: Array.isArray(raw.customCategories)
            ? (raw.customCategories as unknown[])
                .map((c) => (typeof c === 'string' ? c.trim() : ''))
                .filter(Boolean)
                .slice(0, 60)
            : [],
          updatedAt: tsToIso(raw.updatedAt),
        };
        onPatch({
          templateConfig: mergeMissingDefaultTemplates(parsedConfig, companyId),
        });
      } else {
        onPatch({ templateConfig: createDefaultCompanyTemplateConfig(companyId) });
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `companies/${companyId}/config/templates`);
    }
  );
  unsubs.push(unsubTemplateConfig);

  listen<SiteLocation>(
    `companies/${companyId}/sites`,
    query(companyCollection(companyId, 'sites'), where('orgId', '==', companyId), limit(QUERY_LIMITS.sites)),
    'sites'
  );
  listen<CrewTeam>(
    `companies/${companyId}/crews`,
    query(companyCollection(companyId, 'crews'), where('orgId', '==', companyId), limit(QUERY_LIMITS.crews)),
    'crews'
  );
  listen<SiteAsset>(
    `companies/${companyId}/assets`,
    query(companyCollection(companyId, 'assets'), where('orgId', '==', companyId), limit(QUERY_LIMITS.assets)),
    'assets'
  );
  listen<WorkshopTool>(
    `companies/${companyId}/tools`,
    query(companyCollection(companyId, 'tools'), where('orgId', '==', companyId), limit(QUERY_LIMITS.tools)),
    'tools'
  );
  const unsubFieldReports = onSnapshot(
    query(
      companyCollection(companyId, 'fieldReports'),
      where('orgId', '==', companyId),
      limit(QUERY_LIMITS.fieldReports)
    ),
    (snap) => {
      const baseReports: FieldExecutionRecord[] = snap.docs.map((d) => {
        const raw: Record<string, unknown> = {
          ...(d.data() as Record<string, unknown>),
          id: d.data().id ?? d.id,
        };
        const mapped: FieldExecutionRecord = {
          ...(raw as unknown as FieldExecutionRecord),
          serviceType: normalizeServiceType(
            typeof raw.serviceType === 'string' ? raw.serviceType : undefined
          ),
          createdAt: tsToIso(raw.createdAt),
          updatedAt: tsToIso(raw.updatedAt),
        };
        const reportMediaMap = new Map<string, string>();
        for (const mediaId of collectFieldReportMediaRefs(mapped)) {
          const hit = fieldReportMediaCache.get(
            fieldReportMediaCacheKey(companyId, mapped.id, mediaId)
          );
          if (hit) reportMediaMap.set(mediaId, hit);
        }
        return reportMediaMap.size > 0
          ? hydrateFieldReportMedia(mapped, reportMediaMap).report
          : mapped;
      });

      onPatch({ fieldReports: baseReports });

      // Lazily hydrate any uncached media subcollection photos in parallel
      const missingPairs: Array<{ reportId: string; mediaId: string }> = [];
      for (const report of baseReports) {
        for (const mediaId of collectFieldReportMediaRefs(report)) {
          const key = fieldReportMediaCacheKey(companyId, report.id, mediaId);
          if (!fieldReportMediaCache.has(key)) {
            missingPairs.push({ reportId: report.id, mediaId });
          }
        }
      }
      if (missingPairs.length > 0) {
        void Promise.all(
          missingPairs.map(async ({ reportId, mediaId }) => ({
            reportId,
            mediaId,
            dataUrl: await fetchFieldReportMediaOnce(companyId, reportId, mediaId),
          }))
        ).then((resolved) => {
          if (!isActive) return;
          const byReport = new Map<string, Map<string, string>>();
          for (const item of resolved) {
            if (!item.dataUrl) continue;
            let map = byReport.get(item.reportId);
            if (!map) {
              map = new Map<string, string>();
              byReport.set(item.reportId, map);
            }
            map.set(item.mediaId, item.dataUrl);
          }
          if (byReport.size === 0) return;
          const hydratedRows = baseReports.map((report) => {
            const mediaMap = byReport.get(report.id);
            return mediaMap ? hydrateFieldReportMedia(report, mediaMap).report : report;
          });
          onPatch({ fieldReports: hydratedRows });
        });
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `companies/${companyId}/fieldReports`);
    }
  );
  unsubs.push(unsubFieldReports);
  listen<UserProfile>(
    'users',
    query(collection(db, 'users'), where('orgId', '==', companyId), limit(QUERY_LIMITS.users)),
    'users',
    (raw) => ({
      uid: String(raw.uid ?? raw.id),
      companyId: String(raw.orgId ?? companyId),
      displayName: String(raw.displayName ?? ''),
      username: typeof raw.username === 'string' ? raw.username : undefined,
      rut: typeof raw.rut === 'string' ? raw.rut : undefined,
      mutual: typeof raw.mutual === 'string' ? raw.mutual : undefined,
      jobTitle: typeof raw.jobTitle === 'string' ? raw.jobTitle : undefined,
      role: raw.role as UserProfile['role'],
      status: raw.status as UserProfile['status'],
      isPermanentCreator: Boolean(raw.isPermanentCreator),
      crewId: String(raw.crewId ?? ''),
      specialties: Array.isArray(raw.specialties) ? raw.specialties : [],
      shiftStart: String(raw.shiftStart ?? '08:00'),
      shiftEnd: String(raw.shiftEnd ?? '18:00'),
      fixedInventory: Array.isArray(raw.fixedInventory)
        ? sanitizeFixedInventoryItems(raw.fixedInventory as FixedInventoryItem[])
        : undefined,
      authMethod: (raw.authMethod as StaffAuthMethod) ?? 'google',
      hasPasswordConfigured: Boolean(raw.hasPasswordConfigured),
      mustChangePassword: Boolean(raw.mustChangePassword),
      passwordUpdatedAt: typeof raw.passwordUpdatedAt === 'string' ? raw.passwordUpdatedAt : undefined,
      createdAt: tsToIso(raw.createdAt),
      updatedAt: tsToIso(raw.updatedAt),
    })
  );

  // Role-scoped subcollections inside /companies/{companyId}
  if (perms.isOperarioFocused) {
    listen<WorkOrder>(
      `companies/${companyId}/workOrders`,
      query(
        companyCollection(companyId, 'workOrders'),
        where('orgId', '==', companyId),
        where('assignedMemberUids', 'array-contains', profile.uid),
        limit(QUERY_LIMITS.workOrders)
      ),
      'workOrders',
      (raw) => {
        const order = raw as unknown as WorkOrder;
        return order.serviceType
          ? { ...order, serviceType: normalizeServiceType(order.serviceType, order.priority) }
          : order;
      }
    );
    listen<AttendanceLog>(
      `companies/${companyId}/attendanceLogs`,
      query(
        companyCollection(companyId, 'attendanceLogs'),
        where('orgId', '==', companyId),
        where('userId', '==', profile.uid),
        limit(QUERY_LIMITS.attendanceLogs)
      ),
      'attendanceLogs'
    );
    listen<ApprovalRequest>(
      `companies/${companyId}/approvalRequests`,
      query(
        companyCollection(companyId, 'approvalRequests'),
        where('orgId', '==', companyId),
        where('requestedByUid', '==', profile.uid),
        limit(QUERY_LIMITS.approvalRequests)
      ),
      'approvalRequests',
      (raw) => ({ ...(raw as unknown as ApprovalRequest), createdAt: tsToIso(raw.createdAt) })
    );
    listen<ExpenseRecord>(
      `companies/${companyId}/expenses`,
      query(
        companyCollection(companyId, 'expenses'),
        where('orgId', '==', companyId),
        where('submittedByUid', '==', profile.uid),
        limit(QUERY_LIMITS.expenses)
      ),
      'expenses'
    );
  } else {
    listen<WorkOrder>(
      `companies/${companyId}/workOrders`,
      query(companyCollection(companyId, 'workOrders'), where('orgId', '==', companyId), limit(QUERY_LIMITS.workOrders)),
      'workOrders',
      (raw) => {
        const order = raw as unknown as WorkOrder;
        return order.serviceType
          ? { ...order, serviceType: normalizeServiceType(order.serviceType, order.priority) }
          : order;
      }
    );
    listen<AttendanceLog>(
      `companies/${companyId}/attendanceLogs`,
      query(companyCollection(companyId, 'attendanceLogs'), where('orgId', '==', companyId), limit(QUERY_LIMITS.attendanceLogs)),
      'attendanceLogs'
    );
    listen<ApprovalRequest>(
      `companies/${companyId}/approvalRequests`,
      query(companyCollection(companyId, 'approvalRequests'), where('orgId', '==', companyId), limit(QUERY_LIMITS.approvalRequests)),
      'approvalRequests',
      (raw) => ({ ...(raw as unknown as ApprovalRequest), createdAt: tsToIso(raw.createdAt) })
    );
    listen<AuditLog>(
      `companies/${companyId}/auditLogs`,
      query(companyCollection(companyId, 'auditLogs'), where('orgId', '==', companyId), limit(QUERY_LIMITS.auditLogs)),
      'auditLogs',
      (raw) => ({
        ...(raw as unknown as AuditLog),
        createdAt: tsToIso(raw.createdAt).slice(0, 16).replace('T', ' '),
      })
    );
    listen<ExpenseRecord>(
      `companies/${companyId}/expenses`,
      query(companyCollection(companyId, 'expenses'), where('orgId', '==', companyId), limit(QUERY_LIMITS.expenses)),
      'expenses'
    );
    listen<SparePartItem>(
      `companies/${companyId}/spareParts`,
      query(companyCollection(companyId, 'spareParts'), where('orgId', '==', companyId), limit(QUERY_LIMITS.spareParts)),
      'spareParts'
    );
    listen<SparePartMovement>(
      `companies/${companyId}/sparePartMovements`,
      query(companyCollection(companyId, 'sparePartMovements'), where('orgId', '==', companyId), limit(QUERY_LIMITS.sparePartMovements)),
      'sparePartMovements',
      (raw) => ({
        ...(raw as unknown as SparePartMovement),
        timestamp: tsToIso(raw.timestamp ?? raw.createdAt),
      })
    );
    listen<PurchaseOrderRecord>(
      `companies/${companyId}/purchaseOrders`,
      query(companyCollection(companyId, 'purchaseOrders'), where('orgId', '==', companyId), limit(QUERY_LIMITS.purchaseOrders)),
      'purchaseOrders',
      (raw) => ({
        ...(raw as unknown as PurchaseOrderRecord),
        companyId: String(raw.orgId ?? companyId),
      })
    );

    if (perms.canManageUsers) {
      listen<UserInvitation>(
        'invitations',
        query(collection(db, 'invitations'), where('orgId', '==', companyId), limit(QUERY_LIMITS.invitations)),
        'invitations',
        (raw) => ({
          ...(raw as unknown as UserInvitation),
          companyId: String(raw.orgId ?? companyId),
          createdAt: tsToIso(raw.createdAt),
        })
      );
    }
    if (perms.canViewFinance) {
      listen<InvoiceRecord>(
        `companies/${companyId}/invoices`,
        query(companyCollection(companyId, 'invoices'), where('orgId', '==', companyId), limit(QUERY_LIMITS.invoices)),
        'invoices'
      );
    }
  }

  return () => {
    isActive = false;
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

// ─── Sanitized Blueprint-Compliant Tenant Write Helpers ───────────────────

export async function upsertClientDoc(companyId: string, client: ClientAccount): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(client.id, 128),
    orgId: companyId,
    name: clampStr(client.name, 140),
    code: clampStr(client.code.toUpperCase(), 20),
    accentColor: client.accentColor,
    primaryContactName: clampStr(client.primaryContactName, 120),
    primaryContactEmail: clampStr(client.primaryContactEmail, 200),
    primaryContactPhone: clampStr(client.primaryContactPhone, 40),
    requiresAccessRoster: Boolean(client.requiresAccessRoster),
    accessLeadDays: Math.max(0, Math.min(30, Math.round(client.accessLeadDays))),
    status: client.status,
    createdAt: clampStr(client.createdAt, 60),
    updatedAt: serverTimestamp(),
  };
  if (client.logoUrl) payload.logoUrl = clampStr(client.logoUrl, 120000);
  if (client.zonalManagerName) payload.zonalManagerName = clampStr(client.zonalManagerName, 120);
  if (client.notes) payload.notes = clampStr(client.notes, 600);
  try {
    await setDoc(companyDocRef(companyId, 'clients', client.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/clients/${client.id}`);
  }
}

export async function upsertTemplateConfigDoc(
  companyId: string,
  config: CompanyTemplateConfig
): Promise<void> {
  const payload = {
    id: 'templates',
    orgId: companyId,
    nextOtFolio: Math.max(1, Math.floor(Number(config.nextOtFolio) || 1)),
    allowPhysicalFolioPhoto: Boolean(config.allowPhysicalFolioPhoto),
    allowSecondClientSignature: Boolean(config.allowSecondClientSignature),
    allowSkipPlanillaClientSignature: Boolean(config.allowSkipPlanillaClientSignature),
    templates: config.templates.slice(0, 12),
    customOtFields: config.customOtFields.slice(0, 40),
    customCategories: (config.customCategories ?? [])
      .map((c) => clampStr(c, 60))
      .filter((c) => c.length >= 2)
      .slice(0, 60),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(companyDocRef(companyId, 'config', 'templates'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/config/templates`);
  }
}

export async function upsertSiteDoc(companyId: string, site: SiteLocation): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(site.id, 128),
    orgId: companyId,
    code: clampStr(site.code, 40),
    name: clampStr(site.name, 140),
    venueType: site.venueType,
    sector: clampStr(site.sector, 100),
    address: clampStr(site.address, 240),
    contactName: clampStr(site.contactName, 120),
    contactPhone: clampStr(site.contactPhone, 40),
    accessNotes: clampStr(site.accessNotes, 500),
    position: { lat: Number(site.position.lat), lng: Number(site.position.lng) },
    updatedAt: serverTimestamp(),
  };
  if (site.clientId) payload.clientId = clampStr(site.clientId, 128);
  if (site.storeCode) payload.storeCode = clampStr(site.storeCode, 32);
  if (site.contactEmail) payload.contactEmail = clampStr(site.contactEmail, 200);
  if (site.zonalManager) payload.zonalManager = clampStr(site.zonalManager, 120);
  if (site.accessLeadDays !== undefined) {
    payload.accessLeadDays = Math.max(0, Math.min(30, Math.round(site.accessLeadDays)));
  }
  if (site.placeId) payload.placeId = clampStr(site.placeId, 200);
  try {
    await setDoc(companyDocRef(companyId, 'sites', site.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/sites/${site.id}`);
  }
}

export async function upsertCrewDoc(companyId: string, crew: CrewTeam): Promise<void> {
  const payload = {
    id: clampStr(crew.id, 128),
    orgId: companyId,
    name: clampStr(crew.name, 120),
    leadUid: clampStr(crew.leadUid ?? '', 128),
    leadName: clampStr(crew.leadName, 120),
    memberUids: (crew.memberUids ?? []).slice(0, 12),
    members: crew.members.slice(0, 12).map((m) => clampStr(m, 120)),
    vehiclePlate: clampStr(crew.vehiclePlate, 32),
    specialties: crew.specialties.slice(0, 10),
    status: crew.status,
    shiftStart: clampStr(crew.shiftStart, 5),
    shiftEnd: clampStr(crew.shiftEnd, 5),
    currentPosition: { lat: Number(crew.currentPosition.lat), lng: Number(crew.currentPosition.lng) },
    currentZoneLabel: clampStr(crew.currentZoneLabel, 140),
    phone: clampStr(crew.phone, 40),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(companyDocRef(companyId, 'crews', crew.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/crews/${crew.id}`);
  }
}

export async function upsertWorkOrderDoc(companyId: string, order: WorkOrder): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(order.id, 128),
    orgId: companyId,
    code: clampStr(order.code, 40),
    title: clampStr(order.title, 180),
    description: clampStr(order.description, 1000),
    siteId: clampStr(order.siteId, 128),
    category: clampStr(order.category, 60),
    priority: order.priority,
    status: order.status,
    assignedCrewId: order.assignedCrewId ? clampStr(order.assignedCrewId, 128) : null,
    assignedMemberUids: (order.assignedMemberUids ?? []).slice(0, 12),
    assignmentMode: order.assignmentMode,
    scheduledDate: clampStr(order.scheduledDate, 10),
    scheduledTime: clampStr(order.scheduledTime, 5),
    estimatedDurationMin: Math.max(15, Math.min(720, Math.round(order.estimatedDurationMin))),
    createdAt: clampStr(order.createdAt, 60),
    photos: order.photos.slice(0, 20),
    permit: order.permit,
    laborCost: Math.max(0, Number(order.laborCost)),
    partsCost: Math.max(0, Number(order.partsCost)),
    updatedAt: serverTimestamp(),
  };
  if (order.assetId) payload.assetId = clampStr(order.assetId, 128);
  if (order.sourceReportId) payload.sourceReportId = clampStr(order.sourceReportId, 128);
  if (order.sourceOtFolio) payload.sourceOtFolio = clampStr(order.sourceOtFolio, 24);
  if (order.otFolio) payload.otFolio = clampStr(order.otFolio, 24);
  if (order.isAutoSuggestedOtFolio !== undefined) {
    payload.isAutoSuggestedOtFolio = Boolean(order.isAutoSuggestedOtFolio);
  }
  if (order.workshopTime) payload.workshopTime = clampStr(order.workshopTime, 5);
  if (order.storeTime) payload.storeTime = clampStr(order.storeTime, 5);
  if (order.serviceType) {
    payload.serviceType = normalizeServiceType(order.serviceType, order.priority);
  }
  if (order.purchaseOrderNumber) payload.purchaseOrderNumber = clampStr(order.purchaseOrderNumber, 60);
  if (order.quoteNumber) payload.quoteNumber = clampStr(order.quoteNumber, 60);
  if (order.accessRosterSentAt) payload.accessRosterSentAt = clampStr(order.accessRosterSentAt, 60);
  if (order.accessRosterSentBy) payload.accessRosterSentBy = clampStr(order.accessRosterSentBy, 120);
  if (order.estimatedArrivalMin !== undefined) payload.estimatedArrivalMin = Number(order.estimatedArrivalMin);
  if (order.completedAt) payload.completedAt = clampStr(order.completedAt, 60);
  if (order.technicalClosure) {
    const tc = order.technicalClosure;
    const cleanTc: Record<string, unknown> = {};
    if (tc.isEmergencyWithoutPriorOc !== undefined) {
      cleanTc.isEmergencyWithoutPriorOc = Boolean(tc.isEmergencyWithoutPriorOc);
    }
    if (tc.emergencyOcRequestedAt) cleanTc.emergencyOcRequestedAt = clampStr(tc.emergencyOcRequestedAt, 60);
    if (tc.ocReceivedAt) cleanTc.ocReceivedAt = clampStr(tc.ocReceivedAt, 60);
    if (tc.quoteAmount !== undefined && Number.isFinite(Number(tc.quoteAmount))) {
      cleanTc.quoteAmount = Math.max(0, Number(tc.quoteAmount));
    }
    if (tc.closureSentAt) cleanTc.closureSentAt = clampStr(tc.closureSentAt, 60);
    if (tc.closureSentTo) cleanTc.closureSentTo = clampStr(tc.closureSentTo, 200);
    if (tc.closureSentBy) cleanTc.closureSentBy = clampStr(tc.closureSentBy, 120);
    if (tc.lastGmailMessageId) cleanTc.lastGmailMessageId = clampStr(tc.lastGmailMessageId, 160);
    if (tc.notes) cleanTc.notes = clampStr(tc.notes, 600);
    if (Array.isArray(tc.attachments)) {
      cleanTc.attachments = tc.attachments.slice(0, 6).map((a) => ({
        id: clampStr(a.id, 80),
        kind: a.kind,
        fileName: clampStr(a.fileName, 180),
        mimeType: clampStr(a.mimeType, 100),
        sizeBytes: Math.max(0, Math.round(a.sizeBytes)),
        uploadedAt: clampStr(a.uploadedAt, 60),
        ...(a.documentId ? { documentId: clampStr(a.documentId, 128) } : {}),
        // Keep parent workOrder doc compact when PDF binary is stored in workOrders/{id}/documents/{docId}
        ...(!a.documentId && a.dataUrl ? { dataUrl: a.dataUrl.slice(0, 480000) } : {}),
      }));
    }
    if (Array.isArray(tc.emailHistory)) {
      cleanTc.emailHistory = tc.emailHistory.slice(0, 20).map((e) => ({
        id: clampStr(e.id, 80),
        kind: e.kind,
        to: clampStr(e.to, 200),
        ...(e.cc ? { cc: clampStr(e.cc, 200) } : {}),
        subject: clampStr(e.subject, 240),
        sentAt: clampStr(e.sentAt, 60),
        sentByName: clampStr(e.sentByName, 120),
        ...(e.gmailMessageId ? { gmailMessageId: clampStr(e.gmailMessageId, 160) } : {}),
        deliveryMode: e.deliveryMode,
        attachments: (e.attachments ?? []).slice(0, 10).map((n) => clampStr(n, 160)),
      }));
    }
    payload.technicalClosure = cleanTc;
  }
  if (order.emergencyBriefing) {
    const cleanBriefing = sanitizeEmergencyBriefing(order.emergencyBriefing, {
      stripInlineBinaryWhenDocIdPresent: true,
    });
    if (cleanBriefing) {
      payload.emergencyBriefing = cleanBriefing;
    }
  }

  try {
    await setDoc(companyDocRef(companyId, 'workOrders', order.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/workOrders/${order.id}`);
  }
}

export async function uploadWorkOrderPdfDocument(
  companyId: string,
  workOrderId: string,
  attachment: ClosureAttachmentRef,
  uploadedByUid: string,
  uploadedByName: string
): Promise<void> {
  const docId = clampStr(attachment.documentId || attachment.id, 128);
  const dataUrl = (attachment.dataUrl ?? '').trim();
  if (!docId || !dataUrl.startsWith('data:application/pdf;base64,')) return;

  const ref = doc(db, 'companies', companyId, 'workOrders', workOrderId, 'documents', docId);
  const payload: Record<string, unknown> = {
    id: docId,
    orgId: companyId,
    workOrderId: clampStr(workOrderId, 128),
    kind: attachment.kind,
    fileName: clampStr(attachment.fileName, 180) || 'documento.pdf',
    mimeType: 'application/pdf',
    sizeBytes: Math.max(1, Math.min(700000, Math.round(attachment.sizeBytes))),
    dataUrl: dataUrl.slice(0, 960000),
    uploadedByUid: clampStr(uploadedByUid, 128),
    uploadedByName: clampStr(uploadedByName, 120) || 'Administrador',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `companies/${companyId}/workOrders/${workOrderId}/documents/${docId}`
    );
  }
}

export async function fetchWorkOrderPdfDataUrl(
  companyId: string,
  workOrderId: string,
  docId: string
): Promise<string | null> {
  const cleanDocId = clampStr(docId, 128);
  if (!cleanDocId) return null;
  const ref = doc(db, 'companies', companyId, 'workOrders', workOrderId, 'documents', cleanDocId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:application/pdf;base64,')
      ? data.dataUrl
      : null;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `companies/${companyId}/workOrders/${workOrderId}/documents/${cleanDocId}`
    );
    return null;
  }
}

export async function deleteWorkOrderPdfDocument(
  companyId: string,
  workOrderId: string,
  docId: string
): Promise<void> {
  const cleanDocId = clampStr(docId, 128);
  if (!cleanDocId) return;
  const ref = doc(db, 'companies', companyId, 'workOrders', workOrderId, 'documents', cleanDocId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `companies/${companyId}/workOrders/${workOrderId}/documents/${cleanDocId}`
    );
  }
}

export async function uploadWorkOrderEmergencyMedia(
  companyId: string,
  workOrderId: string,
  media: EmergencyMediaAttachment,
  uploadedByUid: string,
  uploadedByName: string
): Promise<void> {
  const mediaId = clampStr(media.mediaDocId || media.id, 128);
  const dataUrl = (media.dataUrl ?? '').trim();
  const isValidDataUrl = /^data:(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime));base64,[A-Za-z0-9+/=]+$/.test(
    dataUrl
  );
  if (!mediaId || !isValidDataUrl || dataUrl.length > MAX_EMERGENCY_MEDIA_DATAURL_CHARS) return;

  const ref = doc(db, 'companies', companyId, 'workOrders', workOrderId, 'emergencyMedia', mediaId);
  const payload: Record<string, unknown> = {
    id: mediaId,
    orgId: companyId,
    workOrderId: clampStr(workOrderId, 128),
    kind: media.kind,
    fileName: clampStr(media.fileName, 180) || (media.kind === 'video' ? 'video-emergencia.mp4' : 'foto-emergencia.jpg'),
    mimeType: clampStr(media.mimeType, 100),
    sizeBytes: Math.max(1, Math.min(MAX_EMERGENCY_MEDIA_BYTES, Math.round(media.sizeBytes || 1))),
    dataUrl: dataUrl.slice(0, MAX_EMERGENCY_MEDIA_DATAURL_CHARS),
    uploadedByUid: clampStr(uploadedByUid, 128),
    uploadedByName: clampStr(uploadedByName, 120) || 'Administrador',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (media.caption && media.caption.trim()) {
    payload.caption = clampStr(media.caption, 240);
  }
  if (
    media.thumbnailDataUrl &&
    media.thumbnailDataUrl.length <= MAX_EMERGENCY_THUMBNAIL_DATAURL_CHARS &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(media.thumbnailDataUrl)
  ) {
    payload.thumbnailDataUrl = media.thumbnailDataUrl;
  }
  if (typeof media.durationSec === 'number' && Number.isFinite(media.durationSec) && media.durationSec >= 0) {
    payload.durationSec = Math.min(3600, Math.round(media.durationSec));
  }

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `companies/${companyId}/workOrders/${workOrderId}/emergencyMedia/${mediaId}`
    );
  }
}

export async function fetchWorkOrderEmergencyMediaDataUrl(
  companyId: string,
  workOrderId: string,
  mediaDocId: string
): Promise<string | null> {
  const cleanId = clampStr(mediaDocId, 128);
  if (!cleanId) return null;
  const ref = doc(db, 'companies', companyId, 'workOrders', workOrderId, 'emergencyMedia', cleanId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:')
      ? data.dataUrl
      : null;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `companies/${companyId}/workOrders/${workOrderId}/emergencyMedia/${cleanId}`
    );
    return null;
  }
}

export async function deleteWorkOrderEmergencyMedia(
  companyId: string,
  workOrderId: string,
  mediaDocId: string
): Promise<void> {
  const cleanId = clampStr(mediaDocId, 128);
  if (!cleanId) return;
  const ref = doc(db, 'companies', companyId, 'workOrders', workOrderId, 'emergencyMedia', cleanId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `companies/${companyId}/workOrders/${workOrderId}/emergencyMedia/${cleanId}`
    );
  }
}

export async function upsertAssetDoc(companyId: string, asset: SiteAsset): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(asset.id, 128),
    orgId: companyId,
    qrCode: clampStr(asset.qrCode, 64),
    barcode: clampStr(asset.barcode, 64),
    siteId: clampStr(asset.siteId, 128),
    name: clampStr(asset.name, 160),
    category: clampStr(asset.category, 60),
    zoneInsideStore: clampStr(asset.zoneInsideStore, 160),
    brandModel: clampStr(asset.brandModel, 140),
    serialNumber: clampStr(asset.serialNumber, 80),
    inspectionIntervalDays: Math.max(7, Math.min(730, Math.round(asset.inspectionIntervalDays))),
    lastInspectionDate: clampStr(asset.lastInspectionDate, 10),
    nextInspectionDate: clampStr(asset.nextInspectionDate, 10),
    criticality: asset.criticality,
    photoUrl: clampStr(asset.photoUrl, 300),
    history: asset.history.slice(0, 50),
    updatedAt: serverTimestamp(),
  };
  if (asset.shutterSpecs) {
    payload.shutterSpecs = asset.shutterSpecs;
  }
  try {
    await setDoc(companyDocRef(companyId, 'assets', asset.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/assets/${asset.id}`);
  }
}

export async function upsertToolDoc(companyId: string, tool: WorkshopTool): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(tool.id, 128),
    orgId: companyId,
    qrCode: clampStr(tool.qrCode, 64),
    name: clampStr(tool.name, 160),
    category: clampStr(tool.category, 60),
    serialNumber: clampStr(tool.serialNumber, 80),
    replacementValue: Math.max(0, Number(tool.replacementValue)),
    status: tool.status,
    assignedCrewId: tool.assignedCrewId ? clampStr(tool.assignedCrewId, 128) : null,
    assignedWorkOrderId: tool.assignedWorkOrderId ? clampStr(tool.assignedWorkOrderId, 128) : null,
    lastCondition: tool.lastCondition,
    custodyHistory: tool.custodyHistory.slice(0, 50).map((evt) => ({
      id: clampStr(evt.id, 128),
      timestamp: clampStr(evt.timestamp, 60),
      action: evt.action,
      crewName: clampStr(evt.crewName, 120),
      siteName: clampStr(evt.siteName, 160),
      condition: evt.condition,
      ...(evt.notes ? { notes: clampStr(evt.notes, 200) } : {}),
    })),
    updatedAt: serverTimestamp(),
  };
  if (tool.assignedSiteName) payload.assignedSiteName = clampStr(tool.assignedSiteName, 160);
  if (tool.checkedOutAt) payload.checkedOutAt = clampStr(tool.checkedOutAt, 60);
  if (tool.expectedReturnAt) payload.expectedReturnAt = clampStr(tool.expectedReturnAt, 60);

  try {
    await setDoc(companyDocRef(companyId, 'tools', tool.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/tools/${tool.id}`);
  }
}

export async function upsertInvoiceDoc(companyId: string, inv: InvoiceRecord): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(inv.id, 128),
    orgId: companyId,
    number: clampStr(inv.number, 60),
    workOrderId: clampStr(inv.workOrderId, 128),
    siteId: clampStr(inv.siteId, 128),
    clientName: clampStr(inv.clientName, 160),
    issueDate: clampStr(inv.issueDate, 10),
    dueDate: clampStr(inv.dueDate, 10),
    status: inv.status,
    items: inv.items.slice(0, 30),
    taxRate: Math.max(0, Math.min(1, Number(inv.taxRate))),
    updatedAt: serverTimestamp(),
  };
  if (inv.purchaseOrderNumber) payload.purchaseOrderNumber = clampStr(inv.purchaseOrderNumber, 60);
  if (inv.quoteNumber) payload.quoteNumber = clampStr(inv.quoteNumber, 60);
  if (inv.otFolio) payload.otFolio = clampStr(inv.otFolio, 24);
  try {
    await setDoc(companyDocRef(companyId, 'invoices', inv.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/invoices/${inv.id}`);
  }
}

export async function upsertExpenseDoc(
  companyId: string,
  exp: ExpenseRecord,
  fallbackSubmitterUid: string
): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(exp.id, 128),
    orgId: companyId,
    date: clampStr(exp.date, 10),
    category: clampStr(exp.category, 80),
    description: clampStr(exp.description, 300),
    amount: Math.max(0, Number(exp.amount)),
    receiptRef: clampStr(exp.receiptRef, 80),
    submittedByUid: clampStr(exp.submittedByUid ?? fallbackSubmitterUid, 128),
    approvalStatus: exp.approvalStatus ?? 'aprobado',
    updatedAt: serverTimestamp(),
  };
  if (exp.crewId) payload.crewId = clampStr(exp.crewId, 128);
  if (exp.siteId) payload.siteId = clampStr(exp.siteId, 128);
  if (exp.workOrderId) payload.workOrderId = clampStr(exp.workOrderId, 128);
  try {
    await setDoc(companyDocRef(companyId, 'expenses', exp.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/expenses/${exp.id}`);
  }
}

export async function upsertSparePartDoc(companyId: string, part: SparePartItem): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(part.id, 128),
    orgId: companyId,
    sku: clampStr(part.sku, 60),
    name: clampStr(part.name, 160),
    category: clampStr(part.category, 60),
    quantity: Math.max(0, Math.round(part.quantity)),
    minStock: Math.max(0, Math.round(part.minStock)),
    unit: clampStr(part.unit, 32),
    unitCost: Math.max(0, Number(part.unitCost)),
    warehouseBin: clampStr(part.warehouseBin, 40),
    updatedAt: serverTimestamp(),
  };
  if (part.lastConsumption) {
    payload.lastConsumption = {
      otFolio: clampStr(part.lastConsumption.otFolio, 24),
      ...(part.lastConsumption.workOrderCode
        ? { workOrderCode: clampStr(part.lastConsumption.workOrderCode, 40) }
        : {}),
      quantity: Math.max(0, Math.round(part.lastConsumption.quantity)),
      date: clampStr(part.lastConsumption.date, 20),
      technician: clampStr(part.lastConsumption.technician, 120),
    };
  }
  try {
    await setDoc(companyDocRef(companyId, 'spareParts', part.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `companies/${companyId}/spareParts/${part.id}`);
  }
}

export async function upsertPurchaseOrderDoc(
  companyId: string,
  po: PurchaseOrderRecord
): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(po.id, 128),
    orgId: companyId,
    poNumber: clampStr(po.poNumber, 40),
    supplierName: clampStr(po.supplierName, 160),
    status: po.status,
    items: (po.items ?? []).slice(0, 50).map((it) => ({
      sparePartId: clampStr(it.sparePartId, 128),
      sku: clampStr(it.sku, 60),
      name: clampStr(it.name, 160),
      qty: Math.max(1, Math.round(Number(it.qty) || 1)),
      unitCost: Math.max(0, Number(it.unitCost) || 0),
    })),
    totalAmount: Math.max(0, Number(po.totalAmount) || 0),
    createdAt: clampStr(po.createdAt, 60),
    updatedAt: serverTimestamp(),
  };
  if (po.notes) payload.notes = clampStr(po.notes, 500);
  if (po.receivedAt) payload.receivedAt = clampStr(po.receivedAt, 60);
  if (po.receivedBy) payload.receivedBy = clampStr(po.receivedBy, 120);
  try {
    await setDoc(companyDocRef(companyId, 'purchaseOrders', po.id), payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `companies/${companyId}/purchaseOrders/${po.id}`
    );
  }
}

export async function upsertUserProfileDoc(
  companyId: string,
  profile: UserProfile,
  isCreate = false
): Promise<void> {
  if ((profile.role === 'superadmin' || profile.isPermanentCreator) && !isPermanentCreatorEmail(profile.email)) {
    throw new Error('No está permitido crear ni promover nuevos Superadmin en la aplicación web.');
  }
  const ref = doc(db, 'users', profile.uid);
  const optionalMeta: Record<string, unknown> = {};
  if (profile.username !== undefined) optionalMeta.username = clampStr(profile.username.toLowerCase(), 40);
  if (profile.rut !== undefined) optionalMeta.rut = clampStr(profile.rut, 24);
  if (profile.mutual !== undefined) optionalMeta.mutual = clampStr(profile.mutual, 80);
  if (profile.jobTitle !== undefined) optionalMeta.jobTitle = clampStr(profile.jobTitle, 100);
  if (profile.authMethod !== undefined) optionalMeta.authMethod = profile.authMethod;
  if (profile.hasPasswordConfigured !== undefined) {
    optionalMeta.hasPasswordConfigured = Boolean(profile.hasPasswordConfigured);
  }
  if (profile.mustChangePassword !== undefined) {
    optionalMeta.mustChangePassword = Boolean(profile.mustChangePassword);
  }
  if (profile.passwordUpdatedAt !== undefined) {
    optionalMeta.passwordUpdatedAt = clampStr(profile.passwordUpdatedAt, 60);
  }
  if (profile.fixedInventory !== undefined) {
    optionalMeta.fixedInventory = sanitizeFixedInventoryItems(profile.fixedInventory);
  }

  try {
    if (isCreate) {
      await setDoc(ref, {
        uid: clampStr(profile.uid, 128),
        orgId: companyId,
        displayName: clampStr(profile.displayName, 120),
        role: profile.role,
        status: profile.status,
        isPermanentCreator: Boolean(profile.isPermanentCreator),
        crewId: clampStr(profile.crewId, 128),
        specialties: profile.specialties.slice(0, 10),
        shiftStart: clampStr(profile.shiftStart, 5),
        shiftEnd: clampStr(profile.shiftEnd, 5),
        ...optionalMeta,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: clampStr(profile.displayName, 120),
        role: profile.role,
        status: profile.status,
        crewId: clampStr(profile.crewId, 128),
        specialties: profile.specialties.slice(0, 10),
        shiftStart: clampStr(profile.shiftStart, 5),
        shiftEnd: clampStr(profile.shiftEnd, 5),
        ...optionalMeta,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function upsertStaffPrivateContactDoc(
  uid: string,
  email: string,
  phone = ''
): Promise<void> {
  const cleanEmail = clampStr(email.toLowerCase(), 200);
  if (!cleanEmail) return;
  const ref = doc(db, 'users', uid, 'private', 'contact');
  try {
    await setDoc(ref, {
      uid: clampStr(uid, 128),
      email: cleanEmail,
      phone: clampStr(phone, 40),
      emergencyContact: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/contact`);
  }
}

export async function upsertStaffCredentialDoc(
  companyId: string,
  record: StaffCredentialRecord
): Promise<void> {
  const ref = companyDocRef(companyId, 'staffCredentials', record.uid);
  try {
    await setDoc(ref, {
      uid: clampStr(record.uid, 128),
      orgId: companyId,
      username: clampStr(record.username.toLowerCase(), 40),
      email: clampStr(record.email.toLowerCase(), 200),
      passwordHash: clampStr(record.passwordHash, 220),
      mustChangePassword: Boolean(record.mustChangePassword),
      updatedByUid: clampStr(record.updatedByUid, 128),
      updatedByName: clampStr(record.updatedByName, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `companies/${companyId}/staffCredentials/${record.uid}`
    );
  }
}

export async function upsertInvitationDoc(
  companyId: string,
  inv: UserInvitation,
  isCreate = false
): Promise<void> {
  if (inv.role === 'superadmin') {
    throw new Error('No está permitido crear invitaciones con rol Superadmin.');
  }
  const ref = doc(db, 'invitations', inv.id);
  try {
    if (isCreate) {
      await setDoc(ref, {
        orgId: companyId,
        email: clampStr(inv.email.toLowerCase(), 200),
        displayName: clampStr(inv.displayName, 120),
        role: inv.role,
        crewId: clampStr(inv.crewId, 128),
        specialties: inv.specialties.slice(0, 10),
        shiftStart: clampStr(inv.shiftStart, 5),
        shiftEnd: clampStr(inv.shiftEnd, 5),
        status: inv.status,
        invitedByUid: clampStr(inv.invitedByUid, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: clampStr(inv.displayName, 120),
        role: inv.role,
        crewId: clampStr(inv.crewId, 128),
        specialties: inv.specialties.slice(0, 10),
        shiftStart: clampStr(inv.shiftStart, 5),
        shiftEnd: clampStr(inv.shiftEnd, 5),
        status: inv.status,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, `invitations/${inv.id}`);
  }
}

export async function upsertAttendanceDoc(
  companyId: string,
  log: AttendanceLog,
  isCreate = false
): Promise<void> {
  const ref = companyDocRef(companyId, 'attendanceLogs', log.id);
  const basePayload: Record<string, unknown> = {
    id: clampStr(log.id, 128),
    orgId: companyId,
    userId: clampStr(log.userId, 128),
    userName: clampStr(log.userName, 120),
    crewId: clampStr(log.crewId, 128),
    workOrderId: clampStr(log.workOrderId, 128),
    siteName: clampStr(log.siteName, 160),
    type: log.type,
    date: clampStr(log.date, 10),
    checkInTime: clampStr(log.checkInTime, 40),
    checkOutTime: clampStr(log.checkOutTime, 40),
    geoStatus: log.geoStatus,
    distanceMeters: Math.max(-1, Math.round(log.distanceMeters)),
    workedMinutes: Math.max(0, Math.min(1440, Math.round(log.workedMinutes))),
    delayMinutes: Math.max(0, Math.min(1440, Math.round(log.delayMinutes))),
    notes: clampStr(log.notes, 400),
    updatedAt: serverTimestamp(),
  };
  if (log.checkInCoords) {
    basePayload.checkInCoords = {
      lat: Number(log.checkInCoords.lat),
      lng: Number(log.checkInCoords.lng),
    };
  }
  try {
    if (isCreate) {
      await setDoc(ref, { ...basePayload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        checkOutTime: basePayload.checkOutTime,
        workedMinutes: basePayload.workedMinutes,
        notes: basePayload.notes,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isCreate ? OperationType.CREATE : OperationType.UPDATE,
      `companies/${companyId}/attendanceLogs/${log.id}`
    );
  }
}

export async function upsertApprovalDoc(
  companyId: string,
  req: ApprovalRequest,
  isCreate = false
): Promise<void> {
  const ref = companyDocRef(companyId, 'approvalRequests', req.id);
  try {
    if (isCreate) {
      await setDoc(ref, {
        id: clampStr(req.id, 128),
        orgId: companyId,
        kind: req.kind,
        title: clampStr(req.title, 180),
        summary: clampStr(req.summary, 600),
        targetId: clampStr(req.targetId, 128),
        amount: Math.max(0, Number(req.amount)),
        requestedByUid: clampStr(req.requestedByUid, 128),
        requestedByName: clampStr(req.requestedByName, 120),
        status: req.status,
        reviewedByUid: clampStr(req.reviewedByUid, 128),
        reviewedByName: clampStr(req.reviewedByName, 120),
        reviewNotes: clampStr(req.reviewNotes, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        status: req.status,
        reviewedByUid: clampStr(req.reviewedByUid, 128),
        reviewedByName: clampStr(req.reviewedByName, 120),
        reviewNotes: clampStr(req.reviewNotes, 400),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isCreate ? OperationType.CREATE : OperationType.UPDATE,
      `companies/${companyId}/approvalRequests/${req.id}`
    );
  }
}

export async function appendAuditLogDoc(companyId: string, entry: AuditLog): Promise<void> {
  const ref = companyDocRef(companyId, 'auditLogs', entry.id);
  try {
    await setDoc(ref, {
      id: clampStr(entry.id, 128),
      orgId: companyId,
      actorUid: clampStr(entry.actorUid, 128),
      actorName: clampStr(entry.actorName, 120),
      actorRole: entry.actorRole,
      module: entry.module,
      action: clampStr(entry.action, 120),
      targetId: clampStr(entry.targetId, 128),
      summary: clampStr(entry.summary, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `companies/${companyId}/auditLogs/${entry.id}`);
  }
}

export async function appendSparePartMovementDoc(
  companyId: string,
  movement: SparePartMovement
): Promise<void> {
  const ref = companyDocRef(companyId, 'sparePartMovements', movement.id);
  const payload: Record<string, unknown> = {
    id: clampStr(movement.id, 128),
    orgId: companyId,
    sparePartId: clampStr(movement.sparePartId, 128),
    sku: clampStr(movement.sku, 60),
    partName: clampStr(movement.partName, 160),
    type: movement.type,
    quantityDelta: Number(movement.quantityDelta) || 0,
    resultingStock: Math.max(0, Number(movement.resultingStock) || 0),
    unitCost: Math.max(0, Number(movement.unitCost) || 0),
    date: clampStr(movement.date, 10),
    timestamp: clampStr(movement.timestamp, 60),
    technicianName: clampStr(movement.technicianName, 120),
    createdAt: serverTimestamp(),
  };
  if (movement.workOrderId) payload.workOrderId = clampStr(movement.workOrderId, 128);
  if (movement.workOrderCode) payload.workOrderCode = clampStr(movement.workOrderCode, 60);
  if (movement.otFolio) payload.otFolio = clampStr(movement.otFolio, 24);
  if (movement.purchaseOrderNumber) {
    payload.purchaseOrderNumber = clampStr(movement.purchaseOrderNumber, 60);
  }
  if (movement.notes) payload.notes = clampStr(movement.notes, 400);

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `companies/${companyId}/sparePartMovements/${movement.id}`
    );
  }
}

export async function upsertFieldReportDoc(
  companyId: string,
  report: FieldExecutionRecord
): Promise<void> {
  const { report: compactReport, mediaEntries } = offloadFieldReportMedia(report);

  const payload: Record<string, unknown> = {
    id: clampStr(compactReport.id, 128),
    orgId: companyId,
    workOrderId: clampStr(compactReport.workOrderId, 128),
    siteId: clampStr(compactReport.siteId, 128),
    serviceType: normalizeServiceType(compactReport.serviceType),
    otFolio: clampStr(compactReport.otFolio, 24),
    executionDate: clampStr(compactReport.executionDate, 10),
    startTime: clampStr(compactReport.startTime, 10),
    endTime: clampStr(compactReport.endTime, 10),
    requestedBy: clampStr(compactReport.requestedBy, 140),
    customFieldValues: compactReport.customFieldValues ?? {},
    technicianAttendance: (compactReport.technicianAttendance ?? []).slice(0, 20),
    sheets: (compactReport.sheets ?? []).slice(0, 12),
    lineItems: (compactReport.lineItems ?? []).slice(0, 40),
    stagePhotos: (compactReport.stagePhotos ?? []).slice(0, 20),
    generalObservations: clampStr(compactReport.generalObservations, 2000),
    recommendations: clampStr(compactReport.recommendations, 2000),
    closedWithoutClientSignature: Boolean(compactReport.closedWithoutClientSignature),
    status: compactReport.status,
    createdAt: clampStr(compactReport.createdAt, 60),
    updatedAt: serverTimestamp(),
  };
  if (compactReport.clientId) payload.clientId = clampStr(compactReport.clientId, 128);
  if (compactReport.physicalFolioPhotoUrl) {
    payload.physicalFolioPhotoUrl = clampStr(compactReport.physicalFolioPhotoUrl, 120000);
  }
  if (compactReport.purchaseOrderNumber) payload.purchaseOrderNumber = clampStr(compactReport.purchaseOrderNumber, 60);
  if (compactReport.quoteNumber) payload.quoteNumber = clampStr(compactReport.quoteNumber, 60);
  if (compactReport.rdmNumber) payload.rdmNumber = clampStr(compactReport.rdmNumber, 60);
  if (Array.isArray(compactReport.selectedCollagePhotoIds)) {
    payload.selectedCollagePhotoIds = compactReport.selectedCollagePhotoIds
      .slice(0, 40)
      .map((id) => clampStr(id, 120));
  }
  if (compactReport.officeReview) {
    payload.officeReview = compactReport.officeReview;
  }
  if (compactReport.linkedCorrectiveOrderId) {
    payload.linkedCorrectiveOrderId = clampStr(compactReport.linkedCorrectiveOrderId, 128);
  }
  if (compactReport.appliedPartsUsage && Object.keys(compactReport.appliedPartsUsage).length > 0) {
    payload.appliedPartsUsage = compactReport.appliedPartsUsage;
  }
  if (compactReport.supervisorSignature) payload.supervisorSignature = compactReport.supervisorSignature;
  if (compactReport.clientSignaturePrimary) payload.clientSignaturePrimary = compactReport.clientSignaturePrimary;
  if (compactReport.clientSignatureSecondary) payload.clientSignatureSecondary = compactReport.clientSignatureSecondary;
  if (compactReport.noClientSignatureReason) {
    payload.noClientSignatureReason = clampStr(compactReport.noClientSignatureReason, 500);
  }

  try {
    // 1. Write parent report document first so subcollection security rules see the parent doc
    await setDoc(companyDocRef(companyId, 'fieldReports', compactReport.id), payload);

    // 2. Upload any new/uncached photo blobs into the fieldReports/{id}/media subcollection
    const uncachedEntries = mediaEntries.filter(
      (entry) => !fieldReportMediaCache.has(fieldReportMediaCacheKey(companyId, compactReport.id, entry.mediaId))
    );
    if (uncachedEntries.length > 0) {
      await Promise.all(
        uncachedEntries.map(async (entry) => {
          const mediaRef = doc(
            db,
            'companies',
            companyId,
            'fieldReports',
            compactReport.id,
            'media',
            entry.mediaId
          );
          await setDoc(mediaRef, {
            id: entry.mediaId,
            orgId: companyId,
            reportId: compactReport.id,
            kind: entry.kind,
            mimeType: entry.mimeType,
            sizeBytes: entry.sizeBytes,
            dataUrl: entry.dataUrl,
            updatedAt: serverTimestamp(),
          });
          fieldReportMediaCache.set(
            fieldReportMediaCacheKey(companyId, compactReport.id, entry.mediaId),
            entry.dataUrl
          );
        })
      );
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `companies/${companyId}/fieldReports/${report.id}`
    );
  }
}
