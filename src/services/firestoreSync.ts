import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, ORG_ID } from '../firebase';
import type {
  ApprovalRequest,
  AttendanceLog,
  AuditLog,
  CrewTeam,
  ExpenseRecord,
  InvoiceRecord,
  OperationsState,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  UserInvitation,
  UserProfile,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import {
  getRolePermissions,
  isPermanentCreatorEmail,
  normalizeInviteId,
} from '../utils/governanceEngine';
import { INITIAL_STATE } from '../data/seedData';

function tsToIso(val: unknown, fallback: string = new Date().toISOString()): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.length > 0) return val;
  return fallback;
}

function clampStr(val: string | undefined | null, max: number): string {
  return (val ?? '').trim().slice(0, max);
}

/**
 * Ensures the signed-in Google user has a Firestore profile under /users/{uid}
 * and isolated PII under /users/{uid}/private/contact.
 */
export async function resolveAuthenticatedProfile(fbUser: User): Promise<UserProfile> {
  const uid = fbUser.uid;
  const email = (fbUser.email ?? '').trim().toLowerCase();
  const displayName = clampStr(fbUser.displayName || email.split('@')[0] || 'Usuario VigiaOps', 120);
  const founder = isPermanentCreatorEmail(email);

  const userRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'contact');

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  if (existingSnap.exists()) {
    const data = existingSnap.data();
    // Always guarantee founder cannot be locked out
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
    }

    // Ensure private contact record exists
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

    return {
      uid,
      displayName: String(data.displayName ?? displayName),
      email,
      role: founder ? 'superadmin' : (data.role as UserProfile['role']),
      status: founder ? 'activo' : (data.status as UserProfile['status']),
      isPermanentCreator: founder ? true : Boolean(data.isPermanentCreator),
      crewId: String(data.crewId ?? ''),
      specialties: Array.isArray(data.specialties) ? data.specialties : [],
      shiftStart: String(data.shiftStart ?? '08:00'),
      shiftEnd: String(data.shiftEnd ?? '18:00'),
      createdAt: tsToIso(data.createdAt),
      updatedAt: tsToIso(data.updatedAt),
    };
  }

  // Check if there is a pending pre-assigned invitation for this email
  const inviteId = normalizeInviteId(email);
  let matchedInvite: Record<string, unknown> | null = null;
  if (!founder && email) {
    try {
      const invSnap = await getDoc(doc(db, 'invitations', inviteId));
      if (invSnap.exists() && invSnap.data().status === 'pendiente') {
        matchedInvite = invSnap.data();
      }
    } catch {
      // No invitation or not accessible; fall back to pending operario registration
    }
  }

  const assignedRole: UserProfile['role'] = founder
    ? 'superadmin'
    : matchedInvite
    ? (matchedInvite.role as UserProfile['role'])
    : 'operario';

  const assignedStatus: UserProfile['status'] = founder || matchedInvite ? 'activo' : 'pendiente';
  const assignedCrewId = matchedInvite ? String(matchedInvite.crewId ?? '') : '';
  const assignedSpecialties = matchedInvite && Array.isArray(matchedInvite.specialties)
    ? matchedInvite.specialties.slice(0, 10)
    : [];
  const shiftStart = matchedInvite ? String(matchedInvite.shiftStart ?? '08:00') : '08:00';
  const shiftEnd = matchedInvite ? String(matchedInvite.shiftEnd ?? '18:00') : '18:00';

  const profilePayload: Record<string, unknown> = {
    uid,
    orgId: ORG_ID,
    displayName: matchedInvite ? clampStr(String(matchedInvite.displayName ?? displayName), 120) : displayName,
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
      phone: '',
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
    displayName: String(profilePayload.displayName),
    email,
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

/**
 * Seeds initial VigiaOps catalog into Firestore once when an Admin or Superadmin
 * logs into a fresh database.
 */
export async function seedInitialCatalogIfEmpty(actor: UserProfile): Promise<void> {
  if (actor.role !== 'superadmin' && actor.role !== 'admin') return;

  try {
    const sitesQuery = query(collection(db, 'sites'), where('orgId', '==', ORG_ID));
    const existingSites = await getDocs(sitesQuery);
    if (!existingSites.empty) return;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'sites');
  }

  // Seed catalogs sequentially in small parallel groups to stay within blueprint validation
  await Promise.all(INITIAL_STATE.sites.map((s) => upsertSiteDoc(s)));
  await Promise.all(INITIAL_STATE.crews.map((c) => upsertCrewDoc(c)));
  await Promise.all(INITIAL_STATE.workOrders.map((w) => upsertWorkOrderDoc(w)));
  await Promise.all(INITIAL_STATE.assets.map((a) => upsertAssetDoc(a)));
  await Promise.all(INITIAL_STATE.tools.map((t) => upsertToolDoc(t)));
  await Promise.all(INITIAL_STATE.invoices.map((i) => upsertInvoiceDoc(i)));
  await Promise.all(INITIAL_STATE.expenses.map((e) => upsertExpenseDoc(e, actor.uid)));
  await Promise.all(INITIAL_STATE.spareParts.map((sp) => upsertSparePartDoc(sp)));
  await Promise.all(
    INITIAL_STATE.users
      .filter((u) => u.uid !== actor.uid && !u.isPermanentCreator)
      .map((u) => upsertUserProfileDoc(u, true))
  );
  await Promise.all(
    INITIAL_STATE.invitations.map((inv) => upsertInvitationDoc({ ...inv, invitedByUid: actor.uid }, true))
  );
  await Promise.all(INITIAL_STATE.attendanceLogs.map((att) => upsertAttendanceDoc(att, true)));
  await Promise.all(
    INITIAL_STATE.approvalRequests.map((req) =>
      upsertApprovalDoc({ ...req, requestedByUid: actor.uid }, true)
    )
  );
  await appendAuditLogDoc({
    id: `aud-boot-${Date.now()}`,
    actorUid: actor.uid,
    actorName: actor.displayName,
    actorRole: actor.role,
    module: 'operaciones',
    action: 'Inicialización de entorno',
    targetId: ORG_ID,
    summary: 'Catálogo inicial de VigiaOps sincronizado en Firestore.',
    createdAt: new Date().toISOString(),
  });
}

// ─── Role-Scoped Real-Time Subscriptions ──────────────────────────────────

export function subscribeOrgState(
  profile: UserProfile,
  onPatch: (patch: Partial<OperationsState>) => void
): Unsubscribe {
  const perms = getRolePermissions(profile.role);
  const unsubs: Unsubscribe[] = [];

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

  // Shared active-member collections
  listen<SiteLocation>('sites', query(collection(db, 'sites'), where('orgId', '==', ORG_ID)), 'sites');
  listen<CrewTeam>('crews', query(collection(db, 'crews'), where('orgId', '==', ORG_ID)), 'crews');
  listen<SiteAsset>('assets', query(collection(db, 'assets'), where('orgId', '==', ORG_ID)), 'assets');
  listen<WorkshopTool>('tools', query(collection(db, 'tools'), where('orgId', '==', ORG_ID)), 'tools');
  listen<UserProfile>(
    'users',
    query(collection(db, 'users'), where('orgId', '==', ORG_ID)),
    'users',
    (raw) => ({
      uid: String(raw.uid ?? raw.id),
      displayName: String(raw.displayName ?? ''),
      role: raw.role as UserProfile['role'],
      status: raw.status as UserProfile['status'],
      isPermanentCreator: Boolean(raw.isPermanentCreator),
      crewId: String(raw.crewId ?? ''),
      specialties: Array.isArray(raw.specialties) ? raw.specialties : [],
      shiftStart: String(raw.shiftStart ?? '08:00'),
      shiftEnd: String(raw.shiftEnd ?? '18:00'),
      createdAt: tsToIso(raw.createdAt),
      updatedAt: tsToIso(raw.updatedAt),
    })
  );

  // Role-scoped Work Orders
  if (perms.isOperarioFocused) {
    listen<WorkOrder>(
      'workOrders',
      query(
        collection(db, 'workOrders'),
        where('orgId', '==', ORG_ID),
        where('assignedMemberUids', 'array-contains', profile.uid)
      ),
      'workOrders'
    );
    listen<AttendanceLog>(
      'attendanceLogs',
      query(
        collection(db, 'attendanceLogs'),
        where('orgId', '==', ORG_ID),
        where('userId', '==', profile.uid)
      ),
      'attendanceLogs'
    );
    listen<ApprovalRequest>(
      'approvalRequests',
      query(
        collection(db, 'approvalRequests'),
        where('orgId', '==', ORG_ID),
        where('requestedByUid', '==', profile.uid)
      ),
      'approvalRequests',
      (raw) => ({ ...(raw as unknown as ApprovalRequest), createdAt: tsToIso(raw.createdAt) })
    );
    listen<ExpenseRecord>(
      'expenses',
      query(
        collection(db, 'expenses'),
        where('orgId', '==', ORG_ID),
        where('submittedByUid', '==', profile.uid)
      ),
      'expenses'
    );
  } else {
    // Supervisor / Admin / Superadmin
    listen<WorkOrder>(
      'workOrders',
      query(collection(db, 'workOrders'), where('orgId', '==', ORG_ID)),
      'workOrders'
    );
    listen<AttendanceLog>(
      'attendanceLogs',
      query(collection(db, 'attendanceLogs'), where('orgId', '==', ORG_ID)),
      'attendanceLogs'
    );
    listen<ApprovalRequest>(
      'approvalRequests',
      query(collection(db, 'approvalRequests'), where('orgId', '==', ORG_ID)),
      'approvalRequests',
      (raw) => ({ ...(raw as unknown as ApprovalRequest), createdAt: tsToIso(raw.createdAt) })
    );
    listen<AuditLog>(
      'auditLogs',
      query(collection(db, 'auditLogs'), where('orgId', '==', ORG_ID)),
      'auditLogs',
      (raw) => ({
        ...(raw as unknown as AuditLog),
        createdAt: tsToIso(raw.createdAt).slice(0, 16).replace('T', ' '),
      })
    );
    listen<ExpenseRecord>(
      'expenses',
      query(collection(db, 'expenses'), where('orgId', '==', ORG_ID)),
      'expenses'
    );
    listen<SparePartItem>(
      'spareParts',
      query(collection(db, 'spareParts'), where('orgId', '==', ORG_ID)),
      'spareParts'
    );

    if (perms.canManageUsers) {
      listen<UserInvitation>(
        'invitations',
        query(collection(db, 'invitations'), where('orgId', '==', ORG_ID)),
        'invitations',
        (raw) => ({ ...(raw as unknown as UserInvitation), createdAt: tsToIso(raw.createdAt) })
      );
    }
    if (perms.canViewFinance) {
      listen<InvoiceRecord>(
        'invoices',
        query(collection(db, 'invoices'), where('orgId', '==', ORG_ID)),
        'invoices'
      );
    }
  }

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

// ─── Sanitized Blueprint-Compliant Write Helpers ──────────────────────────

export async function upsertSiteDoc(site: SiteLocation): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(site.id, 128),
    orgId: ORG_ID,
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
  if (site.placeId) payload.placeId = clampStr(site.placeId, 200);
  try {
    await setDoc(doc(db, 'sites', site.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sites/${site.id}`);
  }
}

export async function upsertCrewDoc(crew: CrewTeam): Promise<void> {
  const payload = {
    id: clampStr(crew.id, 128),
    orgId: ORG_ID,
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
    await setDoc(doc(db, 'crews', crew.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `crews/${crew.id}`);
  }
}

export async function upsertWorkOrderDoc(order: WorkOrder): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(order.id, 128),
    orgId: ORG_ID,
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
  if (order.estimatedArrivalMin !== undefined) payload.estimatedArrivalMin = Number(order.estimatedArrivalMin);
  if (order.completedAt) payload.completedAt = clampStr(order.completedAt, 60);

  try {
    await setDoc(doc(db, 'workOrders', order.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workOrders/${order.id}`);
  }
}

export async function upsertAssetDoc(asset: SiteAsset): Promise<void> {
  const payload = {
    id: clampStr(asset.id, 128),
    orgId: ORG_ID,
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
  try {
    await setDoc(doc(db, 'assets', asset.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `assets/${asset.id}`);
  }
}

export async function upsertToolDoc(tool: WorkshopTool): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(tool.id, 128),
    orgId: ORG_ID,
    qrCode: clampStr(tool.qrCode, 64),
    name: clampStr(tool.name, 160),
    category: clampStr(tool.category, 60),
    serialNumber: clampStr(tool.serialNumber, 80),
    replacementValue: Math.max(0, Number(tool.replacementValue)),
    status: tool.status,
    assignedCrewId: tool.assignedCrewId ? clampStr(tool.assignedCrewId, 128) : null,
    assignedWorkOrderId: tool.assignedWorkOrderId ? clampStr(tool.assignedWorkOrderId, 128) : null,
    lastCondition: tool.lastCondition,
    custodyHistory: tool.custodyHistory.slice(0, 50),
    updatedAt: serverTimestamp(),
  };
  if (tool.assignedSiteName) payload.assignedSiteName = clampStr(tool.assignedSiteName, 160);
  if (tool.checkedOutAt) payload.checkedOutAt = clampStr(tool.checkedOutAt, 60);
  if (tool.expectedReturnAt) payload.expectedReturnAt = clampStr(tool.expectedReturnAt, 60);

  try {
    await setDoc(doc(db, 'tools', tool.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tools/${tool.id}`);
  }
}

export async function upsertInvoiceDoc(inv: InvoiceRecord): Promise<void> {
  const payload = {
    id: clampStr(inv.id, 128),
    orgId: ORG_ID,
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
  try {
    await setDoc(doc(db, 'invoices', inv.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `invoices/${inv.id}`);
  }
}

export async function upsertExpenseDoc(exp: ExpenseRecord, fallbackSubmitterUid: string): Promise<void> {
  const payload: Record<string, unknown> = {
    id: clampStr(exp.id, 128),
    orgId: ORG_ID,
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
  try {
    await setDoc(doc(db, 'expenses', exp.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `expenses/${exp.id}`);
  }
}

export async function upsertSparePartDoc(part: SparePartItem): Promise<void> {
  const payload = {
    id: clampStr(part.id, 128),
    orgId: ORG_ID,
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
  try {
    await setDoc(doc(db, 'spareParts', part.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spareParts/${part.id}`);
  }
}

export async function upsertUserProfileDoc(profile: UserProfile, isCreate = false): Promise<void> {
  const ref = doc(db, 'users', profile.uid);
  try {
    if (isCreate) {
      await setDoc(ref, {
        uid: clampStr(profile.uid, 128),
        orgId: ORG_ID,
        displayName: clampStr(profile.displayName, 120),
        role: profile.role,
        status: profile.status,
        isPermanentCreator: Boolean(profile.isPermanentCreator),
        crewId: clampStr(profile.crewId, 128),
        specialties: profile.specialties.slice(0, 10),
        shiftStart: clampStr(profile.shiftStart, 5),
        shiftEnd: clampStr(profile.shiftEnd, 5),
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
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isCreate ? OperationType.CREATE : OperationType.UPDATE, `users/${profile.uid}`);
  }
}

export async function upsertInvitationDoc(inv: UserInvitation, isCreate = false): Promise<void> {
  const ref = doc(db, 'invitations', inv.id);
  try {
    if (isCreate) {
      await setDoc(ref, {
        orgId: ORG_ID,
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

export async function upsertAttendanceDoc(log: AttendanceLog, isCreate = false): Promise<void> {
  const ref = doc(db, 'attendanceLogs', log.id);
  const basePayload: Record<string, unknown> = {
    id: clampStr(log.id, 128),
    orgId: ORG_ID,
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
      `attendanceLogs/${log.id}`
    );
  }
}

export async function upsertApprovalDoc(req: ApprovalRequest, isCreate = false): Promise<void> {
  const ref = doc(db, 'approvalRequests', req.id);
  try {
    if (isCreate) {
      await setDoc(ref, {
        id: clampStr(req.id, 128),
        orgId: ORG_ID,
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
      `approvalRequests/${req.id}`
    );
  }
}

export async function appendAuditLogDoc(entry: AuditLog): Promise<void> {
  const ref = doc(db, 'auditLogs', entry.id);
  try {
    await setDoc(ref, {
      id: clampStr(entry.id, 128),
      orgId: ORG_ID,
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
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${entry.id}`);
  }
}
