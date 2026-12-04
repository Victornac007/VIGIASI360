/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  CalendarClock,
  ClipboardList,
  Eye,
  LogOut,
  MapPin,
  MoreHorizontal,
  QrCode,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { auth, googleProvider } from './firebase';
import {
  appendAuditLogDoc,
  resolveAuthenticatedProfile,
  seedInitialCatalogIfEmpty,
  subscribeOrgState,
  upsertApprovalDoc,
  upsertAssetDoc,
  upsertAttendanceDoc,
  upsertCrewDoc,
  upsertExpenseDoc,
  upsertInvitationDoc,
  upsertInvoiceDoc,
  upsertSiteDoc,
  upsertSparePartDoc,
  upsertToolDoc,
  upsertUserProfileDoc,
  upsertWorkOrderDoc,
} from './services/firestoreSync';
import type {
  ApprovalRequest,
  AttendanceLog,
  AuditLog,
  AuditModule,
  CrewTeam,
  ExpenseCategory,
  ExpenseRecord,
  InvoiceRecord,
  InvoiceStatus,
  LatLngPoint,
  NavTab,
  OperationsState,
  PhotoEvidence,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  UserInvitation,
  UserProfile,
  UserRole,
  UserStatus,
  WorkOrder,
  WorkOrderStatus,
  WorkshopTool,
} from './types/logistics';
import { INITIAL_STATE, REFERENCE_DATE_ISO } from './data/seedData';
import {
  addDaysToIsoDate,
  autoAssignCrews,
  detectToolReturnRisks,
  getStoreAssetAlerts,
  processToolQrTransition,
  type ToolTransitionParams,
} from './utils/logisticsEngine';
import {
  canModifyUserRole,
  computeWorkedMinutes,
  detectScheduleConflicts,
  filterWorkOrdersForUser,
  getOrderTimeWindow,
  getRolePermissions,
  ROLE_LABELS,
} from './utils/governanceEngine';
import { AuthGateScreen } from './components/AuthGateScreen';
import { OperationsView } from './components/OperationsView';
import { ScheduleView } from './components/ScheduleView';
import { MapLogisticsView } from './components/MapLogisticsView';
import { StoreAssetsView } from './components/StoreAssetsView';
import { ToolsQrView } from './components/ToolsQrView';
import { FinanceInventoryView } from './components/FinanceInventoryView';
import { ManagementHubView } from './components/ManagementHubView';
import { OperarioHomeView } from './components/OperarioHomeView';

const STORAGE_KEY = 'vigiaops_state_v2';

function loadLocalPreviewState(): OperationsState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<OperationsState>;
    if (
      Array.isArray(parsed.sites) &&
      Array.isArray(parsed.crews) &&
      Array.isArray(parsed.workOrders) &&
      Array.isArray(parsed.assets) &&
      Array.isArray(parsed.tools) &&
      Array.isArray(parsed.invoices) &&
      Array.isArray(parsed.expenses) &&
      Array.isArray(parsed.spareParts) &&
      Array.isArray(parsed.users) &&
      Array.isArray(parsed.attendanceLogs) &&
      Array.isArray(parsed.approvalRequests) &&
      Array.isArray(parsed.auditLogs)
    ) {
      return {
        ...INITIAL_STATE,
        ...(parsed as OperationsState),
      };
    }
    return INITIAL_STATE;
  } catch {
    return INITIAL_STATE;
  }
}

function getAutostartConfig(): { enabled: boolean; initialPreviewRole: UserRole | null } {
  if (typeof window === 'undefined') return { enabled: false, initialPreviewRole: null };
  const params = new URLSearchParams(window.location.search);
  const enabled = params.get('autostart') === '1';
  const roleParam = params.get('role');
  const validRoles: UserRole[] = ['superadmin', 'admin', 'supervisor', 'operario'];
  const initialPreviewRole =
    roleParam && validRoles.includes(roleParam as UserRole) ? (roleParam as UserRole) : null;
  return { enabled, initialPreviewRole };
}

const SECTION_TITLES: Record<NavTab, { title: string; shortLabel: string }> = {
  operaciones: { title: 'Operaciones y Despacho', shortLabel: 'Obras' },
  agenda: { title: 'Agenda Multi-Obra y Turnos', shortLabel: 'Agenda' },
  mapa: { title: 'Mapa y Rutas GPS', shortLabel: 'Mapa' },
  activos: { title: 'Activos y Tiendas', shortLabel: 'Activos' },
  herramientas: { title: 'Herramientas QR', shortLabel: 'Taller QR' },
  gestion: { title: 'Gestión, Equipos y Auditoría', shortLabel: 'Gestión' },
  finanzas: { title: 'Finanzas e Inventario', shortLabel: 'Finanzas' },
};

export default function App() {
  const autostart = useMemo(() => getAutostartConfig(), []);

  const [authReady, setAuthReady] = useState<boolean>(autostart.enabled);
  const [isCloudSession, setIsCloudSession] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(
    autostart.enabled ? INITIAL_STATE.users[0] : null
  );
  const [previewRole, setPreviewRole] = useState<UserRole | null>(autostart.initialPreviewRole);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [state, setState] = useState<OperationsState>(() =>
    autostart.enabled ? loadLocalPreviewState() : INITIAL_STATE
  );
  const [activeTab, setActiveTab] = useState<NavTab>('operaciones');
  const [mapFocusCrewId, setMapFocusCrewId] = useState<string | null>(null);
  const [mapFocusSiteId, setMapFocusSiteId] = useState<string | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);

  // Firebase Auth listener (skipped only when explicit ?autostart=1 local evaluation mode is active)
  useEffect(() => {
    if (autostart.enabled) return;

    let unsubFirestore: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubFirestore) {
        unsubFirestore();
        unsubFirestore = null;
      }

      if (!fbUser) {
        setCurrentUser(null);
        setIsCloudSession(false);
        setAuthReady(true);
        return;
      }

      try {
        setAuthError(null);
        const profile = await resolveAuthenticatedProfile(fbUser);
        setCurrentUser(profile);
        setIsCloudSession(true);
        setAuthReady(true);

        if (profile.status === 'activo') {
          await seedInitialCatalogIfEmpty(profile);
          unsubFirestore = subscribeOrgState(profile, (patch) => {
            setState((prev) => ({ ...prev, ...patch }));
          });
        }
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? `No se pudo validar tu perfil en la nube: ${err.message}`
            : 'Error de autenticación con Firebase.'
        );
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      if (unsubFirestore) unsubFirestore();
    };
  }, [autostart.enabled]);

  // Persist local preview state when running in ?autostart=1 mode
  useEffect(() => {
    if (!autostart.enabled) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state, autostart.enabled]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  const effectiveRole: UserRole = previewRole ?? currentUser?.role ?? 'operario';
  const perms = useMemo(() => getRolePermissions(effectiveRole), [effectiveRole]);

  // Ensure activeTab stays valid when switching role preview
  useEffect(() => {
    if (!perms.allowedTabs.includes(activeTab)) {
      setActiveTab('operaciones');
    }
  }, [perms.allowedTabs, activeTab]);

  // Resolve operario profile for field view (if Superadmin is previewing Operario, show realistic crew-1 operario)
  const effectiveOperarioProfile = useMemo(() => {
    if (!currentUser) return null;
    if (effectiveRole !== 'operario') return currentUser;
    if (currentUser.role === 'operario') return currentUser;
    return state.users.find((u) => u.role === 'operario' && u.crewId) ?? currentUser;
  }, [currentUser, effectiveRole, state.users]);

  const effectiveOperarioCrew = useMemo(() => {
    if (!effectiveOperarioProfile) return null;
    return (
      state.crews.find(
        (c) =>
          c.id === effectiveOperarioProfile.crewId ||
          c.memberUids?.includes(effectiveOperarioProfile.uid)
      ) ?? null
    );
  }, [effectiveOperarioProfile, state.crews]);

  const visibleWorkOrders = useMemo(
    () => filterWorkOrdersForUser(state.workOrders, effectiveOperarioProfile, state.crews),
    [state.workOrders, effectiveOperarioProfile, state.crews]
  );

  // Counters
  const urgentCount = useMemo(
    () =>
      visibleWorkOrders.filter((w) => w.priority === 'Urgente' && w.status !== 'Completada').length,
    [visibleWorkOrders]
  );

  const scheduleConflictCount = useMemo(
    () => detectScheduleConflicts(state.workOrders, state.crews, state.sites, REFERENCE_DATE_ISO).length,
    [state.workOrders, state.crews, state.sites]
  );

  const assetAlertCount = useMemo(() => {
    const counts = getStoreAssetAlerts(state.assets, REFERENCE_DATE_ISO);
    return counts.overdue + counts.upcoming;
  }, [state.assets]);

  const toolRiskCount = useMemo(
    () =>
      detectToolReturnRisks(state.tools, state.workOrders, `${REFERENCE_DATE_ISO}T16:30:00Z`).length,
    [state.tools, state.workOrders]
  );

  const pendingApprovalsCount = useMemo(
    () => state.approvalRequests.filter((r) => r.status === 'pendiente').length,
    [state.approvalRequests]
  );

  // Helper to append immutable audit entry locally + in Firestore
  const recordAudit = (module: AuditModule, action: string, targetId: string, summary: string) => {
    if (!currentUser) return;
    const now = new Date();
    const formatted = `${REFERENCE_DATE_ISO} ${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
    const entry: AuditLog = {
      id: `aud-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      actorUid: currentUser.uid,
      actorName: currentUser.displayName,
      actorRole: currentUser.role,
      module,
      action,
      targetId,
      summary,
      createdAt: formatted,
    };
    setState((prev) => ({ ...prev, auditLogs: [entry, ...prev.auditLogs] }));
    if (isCloudSession) {
      void appendAuditLogDoc(entry);
    }
  };

  // Auth actions
  const handleGoogleLogin = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? `Inicio de sesión cancelado o bloqueado: ${err.message}`
          : 'No se pudo completar el acceso con Google.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setPreviewRole(null);
    if (isCloudSession) {
      await signOut(auth);
    }
  };

  // ─── Operations & Scheduling Handlers ────────────────────────────────────
  const handleAutoAssign = (): number => {
    const res = autoAssignCrews(state.workOrders, state.crews, state.sites);
    const crewMap = new Map(res.updatedCrews.map((c) => [c.id, c]));
    const enrichedOrders = res.updatedOrders.map((wo) => {
      const crew = wo.assignedCrewId ? crewMap.get(wo.assignedCrewId) : undefined;
      return crew ? { ...wo, assignedMemberUids: crew.memberUids ?? [] } : wo;
    });
    setState((prev) => ({
      ...prev,
      workOrders: enrichedOrders,
      crews: res.updatedCrews,
    }));
    if (isCloudSession) {
      void Promise.all(enrichedOrders.map((o) => upsertWorkOrderDoc(o)));
      void Promise.all(res.updatedCrews.map((c) => upsertCrewDoc(c)));
    }
    if (res.assignedCount > 0) {
      recordAudit(
        'operaciones',
        'Auto-asignación de despacho',
        'batch',
        `Asignadas automáticamente ${res.assignedCount} órdenes pendientes.`
      );
    }
    return res.assignedCount;
  };

  const handleAssignCrew = (workOrderId: string, crewId: string | null) => {
    const crew = crewId ? state.crews.find((c) => c.id === crewId) : undefined;
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        updatedOrder = {
          ...wo,
          assignedCrewId: crewId,
          assignedMemberUids: crew?.memberUids ?? [],
          assignmentMode: crewId ? 'Manual' : 'Sin asignar',
          status:
            crewId && wo.priority === 'Urgente' && wo.status === 'Pendiente'
              ? 'En Camino'
              : wo.status,
          estimatedArrivalMin: crewId ? wo.estimatedArrivalMin ?? 16 : undefined,
        };
        return updatedOrder;
      }),
    }));
    if (updatedOrder && isCloudSession) {
      void upsertWorkOrderDoc(updatedOrder);
    }
    recordAudit(
      'operaciones',
      'Asignación de cuadrilla',
      workOrderId,
      crew ? `Orden asignada a ${crew.name}.` : 'Cuadrilla desasignada de la orden.'
    );
  };

  const handleRescheduleOrder = (
    orderId: string,
    updates: {
      scheduledDate: string;
      scheduledTime: string;
      estimatedDurationMin: number;
      assignedCrewId: string | null;
    }
  ) => {
    const crew = updates.assignedCrewId
      ? state.crews.find((c) => c.id === updates.assignedCrewId)
      : undefined;
    const win = getOrderTimeWindow({
      scheduledTime: updates.scheduledTime,
      estimatedDurationMin: updates.estimatedDurationMin,
    });
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== orderId) return wo;
        updatedOrder = {
          ...wo,
          scheduledDate: updates.scheduledDate,
          scheduledTime: updates.scheduledTime,
          estimatedDurationMin: updates.estimatedDurationMin,
          assignedCrewId: updates.assignedCrewId,
          assignedMemberUids: crew?.memberUids ?? [],
          assignmentMode: updates.assignedCrewId ? 'Manual' : 'Sin asignar',
          permit: {
            ...wo.permit,
            scheduledWindow: `${win.startLabel} – ${win.endLabel}`,
          },
        };
        return updatedOrder;
      }),
    }));
    if (updatedOrder && isCloudSession) {
      void upsertWorkOrderDoc(updatedOrder);
    }
    recordAudit(
      'agenda',
      'Reprogramación horaria',
      orderId,
      `Ventana actualizada a ${updates.scheduledDate} ${win.startLabel}–${win.endLabel}${
        crew ? ` (${crew.name})` : ''
      }.`
    );
  };

  const handleUpdateOrderStatus = (workOrderId: string, status: WorkOrderStatus) => {
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        updatedOrder = {
          ...wo,
          status,
          completedAt: status === 'Completada' ? new Date().toISOString() : undefined,
        };
        return updatedOrder;
      }),
    }));
    if (updatedOrder && isCloudSession) {
      void upsertWorkOrderDoc(updatedOrder);
    }
    recordAudit('operaciones', 'Cambio de estado de orden', workOrderId, `Estado cambiado a ${status}.`);
  };

  const handleAddPhoto = (workOrderId: string, photo: PhotoEvidence) => {
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        updatedOrder = { ...wo, photos: [photo, ...wo.photos] };
        return updatedOrder;
      }),
    }));
    if (updatedOrder && isCloudSession) {
      void upsertWorkOrderDoc(updatedOrder);
    }
  };

  const handleTogglePermitCheck = (workOrderId: string, checkId: string) => {
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        updatedOrder = {
          ...wo,
          permit: {
            ...wo.permit,
            checklist: wo.permit.checklist.map((item) =>
              item.id === checkId ? { ...item, checked: !item.checked } : item
            ),
          },
        };
        return updatedOrder;
      }),
    }));
    if (updatedOrder && isCloudSession) {
      void upsertWorkOrderDoc(updatedOrder);
    }
  };

  const handleApprovePermit = (workOrderId: string, supervisor: string, notes: string) => {
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        updatedOrder = {
          ...wo,
          permit: {
            ...wo.permit,
            status: 'Aprobado',
            siteSupervisor: supervisor,
            notes,
            approvedAt: `${REFERENCE_DATE_ISO} ${new Date().toTimeString().slice(0, 5)}`,
          },
        };
        return updatedOrder;
      }),
      approvalRequests: prev.approvalRequests.map((req) =>
        req.kind === 'permiso' && req.targetId === workOrderId && req.status === 'pendiente'
          ? {
              ...req,
              status: 'aprobado',
              reviewedByUid: currentUser?.uid ?? '',
              reviewedByName: currentUser?.displayName ?? supervisor,
              reviewNotes: notes,
            }
          : req
      ),
    }));
    if (updatedOrder && isCloudSession) {
      void upsertWorkOrderDoc(updatedOrder);
    }
    recordAudit('aprobaciones', 'Permiso aprobado', workOrderId, `Permiso visado por ${supervisor}.`);
  };

  const handleCreateWorkOrder = (order: WorkOrder) => {
    const crew = order.assignedCrewId
      ? state.crews.find((c) => c.id === order.assignedCrewId)
      : undefined;
    const enriched: WorkOrder = {
      ...order,
      assignedMemberUids: crew?.memberUids ?? order.assignedMemberUids ?? [],
    };
    setState((prev) => ({
      ...prev,
      workOrders: [enriched, ...prev.workOrders],
    }));
    if (isCloudSession) {
      void upsertWorkOrderDoc(enriched);
    }
    recordAudit(
      'agenda',
      'Nueva orden programada',
      enriched.id,
      `${enriched.code} · ${enriched.title} (${enriched.scheduledDate} ${enriched.scheduledTime}).`
    );
  };

  const handleOpenRouteOnMap = (crewId: string | null, siteId: string) => {
    setMapFocusCrewId(crewId ?? state.crews[0]?.id ?? null);
    setMapFocusSiteId(siteId);
    setActiveTab('mapa');
  };

  // ─── Management, RBAC, Attendance & Approvals Handlers ───────────────────
  const handleSaveCrew = (crew: CrewTeam, isNew: boolean) => {
    const memberUidSet = new Set(crew.memberUids ?? []);
    const updatedUsers = state.users.map((u) => {
      if (memberUidSet.has(u.uid)) {
        return { ...u, crewId: crew.id, shiftStart: crew.shiftStart, shiftEnd: crew.shiftEnd };
      }
      if (!isNew && u.crewId === crew.id && !memberUidSet.has(u.uid)) {
        return { ...u, crewId: '' };
      }
      return u;
    });

    const updatedOrders = state.workOrders.map((wo) =>
      wo.assignedCrewId === crew.id
        ? { ...wo, assignedMemberUids: crew.memberUids ?? [] }
        : wo
    );

    setState((prev) => ({
      ...prev,
      crews: isNew
        ? [...prev.crews, crew]
        : prev.crews.map((c) => (c.id === crew.id ? crew : c)),
      users: updatedUsers,
      workOrders: updatedOrders,
    }));

    if (isCloudSession) {
      void upsertCrewDoc(crew);
      updatedUsers
        .filter((u) => memberUidSet.has(u.uid) || (!isNew && u.crewId === ''))
        .forEach((u) => void upsertUserProfileDoc(u, false));
    }

    recordAudit(
      'equipos',
      isNew ? 'Cuadrilla creada' : 'Cuadrilla actualizada',
      crew.id,
      `${crew.name} (${crew.members.join(', ')}) · Turno ${crew.shiftStart}–${crew.shiftEnd}.`
    );
  };

  const handleInviteUser = (invitation: UserInvitation) => {
    setState((prev) => ({
      ...prev,
      invitations: [invitation, ...prev.invitations.filter((i) => i.id !== invitation.id)],
    }));
    if (isCloudSession) {
      void upsertInvitationDoc(invitation, true);
    }
    recordAudit(
      'usuarios',
      'Invitación pre-asignada',
      invitation.id,
      `${invitation.displayName} (${invitation.email}) invitado como ${ROLE_LABELS[invitation.role]}.`
    );
  };

  const handleUpdateUserProfile = (
    uid: string,
    updates: { role: UserRole; status: UserStatus; crewId: string; shiftStart: string; shiftEnd: string }
  ): { ok: boolean; message: string } => {
    const target = state.users.find((u) => u.uid === uid);
    if (!target) return { ok: false, message: 'Usuario no encontrado.' };
    const check = canModifyUserRole(effectiveRole, target, updates.role, updates.status);
    if (!check.allowed) {
      return { ok: false, message: check.reason ?? 'Sin permisos.' };
    }

    const updatedUser: UserProfile = {
      ...target,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === uid ? updatedUser : u)),
    }));
    if (isCloudSession) {
      void upsertUserProfileDoc(updatedUser, false);
    }
    recordAudit(
      'usuarios',
      'Perfil de usuario actualizado',
      uid,
      `${target.displayName} -> Rol: ${ROLE_LABELS[updates.role]}, Estado: ${updates.status}.`
    );
    return { ok: true, message: `Perfil de ${target.displayName} actualizado correctamente.` };
  };

  const handleResolveApproval = (
    requestId: string,
    decision: 'aprobado' | 'rechazado',
    notes: string
  ) => {
    const req = state.approvalRequests.find((r) => r.id === requestId);
    if (!req || !currentUser) return;

    const updatedReq: ApprovalRequest = {
      ...req,
      status: decision,
      reviewedByUid: currentUser.uid,
      reviewedByName: currentUser.displayName,
      reviewNotes: notes.trim(),
    };

    let updatedWorkOrder: WorkOrder | null = null;
    let updatedExpense: ExpenseRecord | null = null;

    setState((prev) => ({
      ...prev,
      approvalRequests: prev.approvalRequests.map((r) => (r.id === requestId ? updatedReq : r)),
      workOrders:
        req.kind === 'permiso' && decision === 'aprobado'
          ? prev.workOrders.map((wo) => {
              if (wo.id !== req.targetId) return wo;
              updatedWorkOrder = {
                ...wo,
                permit: {
                  ...wo.permit,
                  status: 'Aprobado',
                  siteSupervisor: currentUser.displayName,
                  approvedAt: `${REFERENCE_DATE_ISO} ${new Date().toTimeString().slice(0, 5)}`,
                  notes: notes.trim() || wo.permit.notes,
                },
              };
              return updatedWorkOrder;
            })
          : prev.workOrders,
      expenses:
        req.kind === 'gasto'
          ? prev.expenses.map((exp) => {
              if (exp.id !== req.targetId) return exp;
              updatedExpense = { ...exp, approvalStatus: decision };
              return updatedExpense;
            })
          : prev.expenses,
    }));

    if (isCloudSession) {
      void upsertApprovalDoc(updatedReq, false);
      if (updatedWorkOrder) void upsertWorkOrderDoc(updatedWorkOrder);
      if (updatedExpense) void upsertExpenseDoc(updatedExpense, currentUser.uid);
    }

    recordAudit(
      'aprobaciones',
      decision === 'aprobado' ? 'Solicitud aprobada' : 'Solicitud rechazada',
      req.targetId,
      `${req.title}${notes.trim() ? ` — "${notes.trim()}"` : ''}`
    );
  };

  const handleCheckInWorkOrder = (params: {
    workOrder: WorkOrder;
    site: SiteLocation;
    coords: LatLngPoint | null;
    checkInTime: string;
    distanceMeters: number;
    geoStatus: AttendanceLog['geoStatus'];
    delayMinutes: number;
  }) => {
    const actor = effectiveOperarioProfile ?? currentUser;
    if (!actor) return;

    const log: AttendanceLog = {
      id: `att-${Date.now()}`,
      userId: actor.uid,
      userName: actor.displayName,
      crewId: effectiveOperarioCrew?.id ?? actor.crewId ?? '',
      workOrderId: params.workOrder.id,
      siteName: params.site.name,
      type: 'obra',
      date: REFERENCE_DATE_ISO,
      checkInTime: params.checkInTime,
      checkOutTime: '',
      checkInCoords: params.coords ?? undefined,
      geoStatus: params.geoStatus,
      distanceMeters: params.distanceMeters,
      workedMinutes: 0,
      delayMinutes: params.delayMinutes,
      notes:
        params.geoStatus === 'en_sitio'
          ? `Fichaje GPS validado a ${params.distanceMeters} m de la sede.`
          : params.geoStatus === 'fuera_de_radio'
          ? `Fichaje registrado fuera del radio de 250 m (${params.distanceMeters} m).`
          : 'Fichaje registrado en modo manual.',
    };

    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      attendanceLogs: [log, ...prev.attendanceLogs],
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== params.workOrder.id) return wo;
        updatedOrder = { ...wo, status: 'En Sitio' };
        return updatedOrder;
      }),
    }));

    if (isCloudSession) {
      void upsertAttendanceDoc(log, true);
      if (updatedOrder) void upsertWorkOrderDoc(updatedOrder);
    }

    recordAudit(
      'asistencia',
      'Fichaje llegada en obra',
      params.workOrder.id,
      `${actor.displayName} fichó entrada en ${params.site.name} (${params.geoStatus}).`
    );
  };

  const handleCloseAttendanceLog = (
    logId: string,
    checkOutTime: string,
    completeOrderId?: string
  ) => {
    let updatedLog: AttendanceLog | null = null;
    let updatedOrder: WorkOrder | null = null;

    setState((prev) => ({
      ...prev,
      attendanceLogs: prev.attendanceLogs.map((l) => {
        if (l.id !== logId) return l;
        const worked = Math.max(15, computeWorkedMinutes(l.checkInTime, checkOutTime));
        updatedLog = { ...l, checkOutTime, workedMinutes: worked };
        return updatedLog;
      }),
      workOrders: completeOrderId
        ? prev.workOrders.map((wo) => {
            if (wo.id !== completeOrderId) return wo;
            updatedOrder = {
              ...wo,
              status: 'Completada',
              completedAt: new Date().toISOString(),
            };
            return updatedOrder;
          })
        : prev.workOrders,
    }));

    if (isCloudSession) {
      if (updatedLog) void upsertAttendanceDoc(updatedLog, false);
      if (updatedOrder) void upsertWorkOrderDoc(updatedOrder);
    }

    recordAudit(
      'asistencia',
      'Fichaje de salida',
      completeOrderId ?? logId,
      `Salida registrada a las ${checkOutTime}.`
    );
  };

  const handleSubmitFieldExpense = (params: {
    description: string;
    category: ExpenseCategory;
    amount: number;
    receiptRef: string;
    siteId?: string;
  }) => {
    const actor = effectiveOperarioProfile ?? currentUser;
    if (!actor) return;

    const expenseId = `exp-${Date.now()}`;
    const newExpense: ExpenseRecord = {
      id: expenseId,
      date: REFERENCE_DATE_ISO,
      category: params.category,
      description: params.description,
      crewId: effectiveOperarioCrew?.id ?? actor.crewId,
      siteId: params.siteId,
      amount: params.amount,
      receiptRef: params.receiptRef,
      submittedByUid: actor.uid,
      approvalStatus: 'pendiente',
    };

    const approvalReq: ApprovalRequest = {
      id: `apr-${Date.now()}`,
      kind: 'gasto',
      title: `Gasto ${params.category}: ${params.description}`,
      summary: `Comprobante ${params.receiptRef} reportado desde campo por ${actor.displayName}.`,
      targetId: expenseId,
      amount: params.amount,
      requestedByUid: actor.uid,
      requestedByName: actor.displayName,
      status: 'pendiente',
      reviewedByUid: '',
      reviewedByName: '',
      reviewNotes: '',
      createdAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      expenses: [newExpense, ...prev.expenses],
      approvalRequests: [approvalReq, ...prev.approvalRequests],
    }));

    if (isCloudSession) {
      void upsertExpenseDoc(newExpense, actor.uid);
      void upsertApprovalDoc(approvalReq, true);
    }

    recordAudit(
      'aprobaciones',
      'Gasto enviado a revisión',
      expenseId,
      `${actor.displayName} reportó $${params.amount.toFixed(2)} (${params.category}).`
    );
  };

  // ─── Map, Assets, Tools & Finance Handlers ───────────────────────────────
  const handleAddSite = (site: SiteLocation) => {
    setState((prev) => ({ ...prev, sites: [...prev.sites, site] }));
    if (isCloudSession) void upsertSiteDoc(site);
  };

  const handleUpdateCrewPosition = (crewId: string, pos: LatLngPoint, label: string) => {
    let updated: CrewTeam | null = null;
    setState((prev) => ({
      ...prev,
      crews: prev.crews.map((c) => {
        if (c.id !== crewId) return c;
        updated = { ...c, currentPosition: pos, currentZoneLabel: label };
        return updated;
      }),
    }));
    if (updated && isCloudSession) void upsertCrewDoc(updated);
  };

  const handleLogAssetInspection = (
    assetId: string,
    technician: string,
    summary: string,
    result: 'Aprobado' | 'Con Observaciones' | 'Reparación Mayor'
  ) => {
    let updated: SiteAsset | null = null;
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((asset) => {
        if (asset.id !== assetId) return asset;
        updated = {
          ...asset,
          lastInspectionDate: REFERENCE_DATE_ISO,
          nextInspectionDate: addDaysToIsoDate(REFERENCE_DATE_ISO, asset.inspectionIntervalDays),
          history: [
            { id: `h-${Date.now()}`, date: REFERENCE_DATE_ISO, technician, summary, result },
            ...asset.history,
          ],
        };
        return updated;
      }),
    }));
    if (updated && isCloudSession) void upsertAssetDoc(updated);
  };

  const handleCreateOrderFromAsset = (asset: SiteAsset) => {
    const site = state.sites.find((s) => s.id === asset.siteId);
    const nextNum = 106 + state.workOrders.length;
    const newOrder: WorkOrder = {
      id: `wo-${Date.now()}`,
      code: `OT-2026-${nextNum}`,
      title: `Preventivo ${asset.qrCode}: ${asset.name}`,
      description: `Revisión programada desde alerta QR en ${asset.zoneInsideStore}. Modelo ${asset.brandModel}.`,
      siteId: asset.siteId,
      assetId: asset.id,
      category: asset.category,
      priority: asset.criticality === 'Crítico' ? 'Alta' : 'Normal',
      status: 'Pendiente',
      assignedCrewId: null,
      assignedMemberUids: [],
      assignmentMode: 'Sin asignar',
      scheduledDate: REFERENCE_DATE_ISO,
      scheduledTime: '18:00',
      estimatedDurationMin: 90,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-2026-${890 + state.workOrders.length}`,
        status: 'Borrador',
        siteSupervisor: site?.contactName ?? 'Supervisor de tienda',
        scheduledWindow: '18:00 – 19:30',
        workTypeTags: [asset.category, 'Mantenimiento Preventivo'],
        notes: site?.accessNotes ?? '',
        checklist: [
          { id: 'c1', label: 'Nómina técnica y seguros al día', checked: true },
          { id: 'c2', label: 'Señalización preventiva en zona de intervención', checked: false },
          { id: 'c3', label: 'Autorización del responsable de tienda', checked: false },
        ],
      },
      laborCost: 220,
      partsCost: 0,
    };
    handleCreateWorkOrder(newOrder);
  };

  const handleRegisterAsset = (asset: SiteAsset) => {
    setState((prev) => ({ ...prev, assets: [asset, ...prev.assets] }));
    if (isCloudSession) void upsertAssetDoc(asset);
  };

  const handleToolQrTransition = (params: ToolTransitionParams): { ok: boolean; message: string } => {
    const result = processToolQrTransition(state.tools, params);
    if (result.error || !result.matchedTool) {
      return { ok: false, message: result.error ?? 'Error al procesar código QR.' };
    }
    setState((prev) => ({ ...prev, tools: result.updatedTools }));
    if (isCloudSession) {
      const updatedTool = result.updatedTools.find((t) => t.id === result.matchedTool!.id);
      if (updatedTool) void upsertToolDoc(updatedTool);
    }
    const actionLabel =
      params.mode === 'checkin'
        ? `Retorno al taller confirmado para ${result.matchedTool.qrCode} (${result.matchedTool.name}).`
        : `Salida a obra registrada para ${result.matchedTool.qrCode} → ${params.crewName}.`;
    return { ok: true, message: actionLabel };
  };

  const handleAddTool = (tool: WorkshopTool) => {
    setState((prev) => ({ ...prev, tools: [tool, ...prev.tools] }));
    if (isCloudSession) void upsertToolDoc(tool);
  };

  const handleUpdateInvoiceStatus = (invoiceId: string, status: InvoiceStatus) => {
    let updated: InvoiceRecord | null = null;
    setState((prev) => ({
      ...prev,
      invoices: prev.invoices.map((inv) => {
        if (inv.id !== invoiceId) return inv;
        updated = { ...inv, status };
        return updated;
      }),
    }));
    if (updated && isCloudSession) void upsertInvoiceDoc(updated);
    recordAudit('finanzas', 'Estado de factura actualizado', invoiceId, `Factura marcada como ${status}.`);
  };

  const handleCreateInvoice = (invoice: InvoiceRecord) => {
    setState((prev) => ({ ...prev, invoices: [invoice, ...prev.invoices] }));
    if (isCloudSession) void upsertInvoiceDoc(invoice);
    recordAudit('finanzas', 'Factura emitida', invoice.id, `${invoice.number} · ${invoice.clientName}.`);
  };

  const handleAddExpense = (expense: ExpenseRecord) => {
    const enriched: ExpenseRecord = {
      ...expense,
      submittedByUid: currentUser?.uid ?? '',
      approvalStatus: 'aprobado',
    };
    setState((prev) => ({ ...prev, expenses: [enriched, ...prev.expenses] }));
    if (isCloudSession && currentUser) void upsertExpenseDoc(enriched, currentUser.uid);
  };

  const handleAdjustPartStock = (partId: string, delta: number) => {
    let updated: SparePartItem | null = null;
    setState((prev) => ({
      ...prev,
      spareParts: prev.spareParts.map((p) => {
        if (p.id !== partId) return p;
        updated = { ...p, quantity: Math.max(0, p.quantity + delta) };
        return updated;
      }),
    }));
    if (updated && isCloudSession) void upsertSparePartDoc(updated);
  };

  const handleAddSparePart = (part: SparePartItem) => {
    setState((prev) => ({ ...prev, spareParts: [part, ...prev.spareParts] }));
    if (isCloudSession) void upsertSparePartDoc(part);
  };

  const handleResetDemo = () => {
    setState(INITIAL_STATE);
    window.localStorage.removeItem(STORAGE_KEY);
  };

  // ─── Auth Gates ──────────────────────────────────────────────────────────
  if (!authReady) {
    return (
      <AuthGateScreen
        mode="loading"
        authError={null}
        signingIn={false}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
      />
    );
  }

  if (!currentUser) {
    return (
      <AuthGateScreen
        mode="login"
        authError={authError}
        signingIn={signingIn}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
      />
    );
  }

  if (currentUser.status === 'pendiente') {
    return (
      <AuthGateScreen
        mode="pending"
        authError={null}
        signingIn={false}
        userProfile={currentUser}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
      />
    );
  }

  if (currentUser.status === 'suspendido') {
    return (
      <AuthGateScreen
        mode="suspended"
        authError={null}
        signingIn={false}
        userProfile={currentUser}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
      />
    );
  }

  // ─── Role-Scoped Navigation Items ────────────────────────────────────────
  const allNavItems: Array<{
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    alertCount?: number;
  }> = [
    {
      id: 'operaciones',
      label: perms.isOperarioFocused ? 'Mi Jornada' : 'Operaciones',
      shortLabel: perms.isOperarioFocused ? 'Mi Jornada' : 'Obras',
      icon: ClipboardList,
      alertCount: urgentCount,
    },
    {
      id: 'agenda',
      label: 'Agenda y Turnos',
      shortLabel: 'Agenda',
      icon: CalendarClock,
      alertCount: scheduleConflictCount,
    },
    {
      id: 'mapa',
      label: 'Mapa y Rutas',
      shortLabel: 'Mapa',
      icon: MapPin,
    },
    {
      id: 'activos',
      label: 'Activos y Tiendas',
      shortLabel: 'Activos',
      icon: ShieldCheck,
      alertCount: assetAlertCount,
    },
    {
      id: 'herramientas',
      label: 'Herramientas QR',
      shortLabel: 'Taller QR',
      icon: QrCode,
      alertCount: toolRiskCount,
    },
    {
      id: 'gestion',
      label: 'Gestión y Equipos',
      shortLabel: 'Gestión',
      icon: Users,
      alertCount: pendingApprovalsCount,
    },
    {
      id: 'finanzas',
      label: 'Finanzas y Stock',
      shortLabel: 'Finanzas',
      icon: Receipt,
    },
  ];

  const navItems = allNavItems.filter((item) => perms.allowedTabs.includes(item.id));

  // Mobile thumb nav: Operario uses 4 focused items directly; Managers use 4 primary + "Más" sheet
  const mobilePrimaryIds: NavTab[] = perms.isOperarioFocused
    ? ['operaciones', 'mapa', 'activos', 'herramientas']
    : ['operaciones', 'agenda', 'mapa', 'gestion'];

  const mobilePrimaryItems = navItems.filter((item) => mobilePrimaryIds.includes(item.id));
  const mobileOverflowItems = navItems.filter((item) => !mobilePrimaryIds.includes(item.id));

  const headerTitle =
    activeTab === 'operaciones' && perms.isOperarioFocused
      ? { title: 'Mi Jornada en Campo', shortLabel: 'Mi Jornada' }
      : SECTION_TITLES[activeTab];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F6F7F9] text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-bold text-lg tracking-tight text-slate-900 whitespace-nowrap">
            VigiaOps
          </span>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.alertCount !== undefined && item.alertCount > 0 && (
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      active ? 'text-amber-300' : 'text-red-700'
                    }`}
                  >
                    {item.alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Active Account Profile Footer */}
        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-slate-900 truncate">{currentUser.displayName}</p>
            <p className="text-[11px] text-slate-500 truncate">
              {ROLE_LABELS[effectiveRole]}
              {previewRole ? ' (Vista previa)' : ''}
            </p>
          </div>

          {isCloudSession ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Cerrar sesión
            </button>
          ) : (
            <button
              type="button"
              onClick={handleResetDemo}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-2 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Restablecer datos base
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        {/* Compact Sticky Top Header (52px mobile, 64px desktop) */}
        <header className="sticky top-0 z-30 h-[52px] lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden font-bold text-base tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              VigiaOps
            </span>
            <span className="lg:hidden text-slate-300" aria-hidden="true">
              /
            </span>
            <h1 className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 truncate">
              <span className="sm:hidden">{headerTitle.shortLabel}</span>
              <span className="hidden sm:inline">{headerTitle.title}</span>
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
              {ROLE_LABELS[effectiveRole]} · {REFERENCE_DATE_ISO}
            </span>
            {activeTab !== 'mapa' ? (
              <button
                type="button"
                onClick={() => setActiveTab('mapa')}
                className="min-h-[38px] lg:min-h-[40px] px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                Ver mapa
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('operaciones')}
                className="min-h-[38px] lg:min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {perms.isOperarioFocused ? 'Mi jornada' : 'Volver a obras'}
              </button>
            )}
          </div>
        </header>

        {/* Main Scrollable Viewport */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 pb-24 lg:pb-8 space-y-5">
          {/* Non-sticky Role Preview Return Bar (only visible when Superadmin inspects another role) */}
          {previewRole && currentUser.role === 'superadmin' && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
              <span className="inline-flex items-center gap-2 font-medium">
                <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
                Inspeccionando la vista de <strong>{ROLE_LABELS[previewRole]}</strong>
              </span>
              <button
                type="button"
                onClick={() => setPreviewRole(null)}
                className="min-h-[36px] px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
              >
                Volver a Superadmin
              </button>
            </div>
          )}

          {activeTab === 'operaciones' &&
            (perms.isOperarioFocused && effectiveOperarioProfile ? (
              <OperarioHomeView
                operario={effectiveOperarioProfile}
                crew={effectiveOperarioCrew}
                workOrders={visibleWorkOrders}
                sites={state.sites}
                attendanceLogs={state.attendanceLogs}
                onCheckInWorkOrder={handleCheckInWorkOrder}
                onCheckOutWorkOrder={(logId, woId, hhmm) =>
                  handleCloseAttendanceLog(logId, hhmm, woId)
                }
                onOpenRouteOnMap={handleOpenRouteOnMap}
                onAddPhoto={handleAddPhoto}
                onTogglePermitCheck={handleTogglePermitCheck}
                onSubmitFieldExpense={handleSubmitFieldExpense}
              />
            ) : (
              <OperationsView
                workOrders={visibleWorkOrders}
                crews={state.crews}
                sites={state.sites}
                assets={state.assets}
                onAutoAssign={handleAutoAssign}
                onAssignCrew={handleAssignCrew}
                onUpdateOrderStatus={handleUpdateOrderStatus}
                onAddPhoto={handleAddPhoto}
                onTogglePermitCheck={handleTogglePermitCheck}
                onApprovePermit={handleApprovePermit}
                onCreateWorkOrder={handleCreateWorkOrder}
                onOpenRouteOnMap={handleOpenRouteOnMap}
              />
            ))}

          {activeTab === 'agenda' && perms.allowedTabs.includes('agenda') && (
            <ScheduleView
              workOrders={state.workOrders}
              crews={state.crews}
              sites={state.sites}
              attendanceLogs={state.attendanceLogs}
              canManageSchedule={perms.canManageSchedule}
              onRescheduleOrder={handleRescheduleOrder}
              onCreateScheduledOrder={handleCreateWorkOrder}
              onOpenRouteOnMap={handleOpenRouteOnMap}
            />
          )}

          {activeTab === 'mapa' && (
            <MapLogisticsView
              crews={state.crews}
              sites={state.sites}
              workOrders={visibleWorkOrders}
              initialCrewId={mapFocusCrewId ?? effectiveOperarioCrew?.id ?? null}
              initialSiteId={mapFocusSiteId}
              onAddSite={handleAddSite}
              onUpdateCrewPosition={handleUpdateCrewPosition}
            />
          )}

          {activeTab === 'activos' && (
            <StoreAssetsView
              sites={state.sites}
              assets={state.assets}
              onLogAssetInspection={handleLogAssetInspection}
              onCreateOrderFromAsset={handleCreateOrderFromAsset}
              onRegisterAsset={handleRegisterAsset}
            />
          )}

          {activeTab === 'herramientas' && (
            <ToolsQrView
              tools={state.tools}
              crews={state.crews}
              workOrders={visibleWorkOrders}
              sites={state.sites}
              onToolQrTransition={handleToolQrTransition}
              onAddTool={handleAddTool}
            />
          )}

          {activeTab === 'gestion' && perms.allowedTabs.includes('gestion') && (
            <ManagementHubView
              currentUser={currentUser}
              effectiveRole={effectiveRole}
              previewRole={previewRole}
              onChangePreviewRole={setPreviewRole}
              users={state.users}
              invitations={state.invitations}
              crews={state.crews}
              attendanceLogs={state.attendanceLogs}
              approvalRequests={state.approvalRequests}
              auditLogs={state.auditLogs}
              onSaveCrew={handleSaveCrew}
              onInviteUser={handleInviteUser}
              onUpdateUserProfile={handleUpdateUserProfile}
              onResolveApproval={handleResolveApproval}
              onCloseAttendanceLog={(logId, hhmm) => handleCloseAttendanceLog(logId, hhmm)}
            />
          )}

          {activeTab === 'finanzas' && perms.canViewFinance && (
            <FinanceInventoryView
              invoices={state.invoices}
              expenses={state.expenses}
              spareParts={state.spareParts}
              workOrders={state.workOrders}
              sites={state.sites}
              crews={state.crews}
              onUpdateInvoiceStatus={handleUpdateInvoiceStatus}
              onCreateInvoice={handleCreateInvoice}
              onAddExpense={handleAddExpense}
              onAdjustPartStock={handleAdjustPartStock}
              onAddSparePart={handleAddSparePart}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (64px; combined w/ 52px header = 116px <= 15% of 844px) */}
      <nav
        aria-label="Navegación móvil inferior"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div
          className={`grid h-16 ${
            perms.isOperarioFocused ? 'grid-cols-4' : 'grid-cols-5'
          }`}
        >
          {mobilePrimaryItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMoreOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                  active ? 'text-blue-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  {item.alertCount !== undefined && item.alertCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 text-[10px] font-mono font-bold text-red-700 bg-red-50 px-1 rounded">
                      {item.alertCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] mt-1 tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {!perms.isOperarioFocused && (
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              aria-expanded={mobileMoreOpen}
              aria-label="Más módulos"
              className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                mobileMoreOpen || mobileOverflowItems.some((i) => i.id === activeTab)
                  ? 'text-blue-700 font-semibold'
                  : 'text-slate-500'
              }`}
            >
              <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
              <span className="text-[10px] mt-1 tracking-tight whitespace-nowrap">Más</span>
            </button>
          )}
        </div>
      </nav>

      {/* Mobile Overflow Bottom Sheet (Activos, Herramientas QR, Finanzas, Sesión) */}
      {mobileMoreOpen && !perms.isOperarioFocused && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Módulos adicionales"
          className="lg:hidden fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl border-t border-slate-200 p-5 pb-8 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-2" />
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">Módulos y cuenta</p>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Cerrar menú"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              {mobileOverflowItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMoreOpen(false);
                    }}
                    className={`w-full min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between ${
                      active ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.alertCount !== undefined && item.alertCount > 0 && (
                      <span className="font-mono text-xs font-semibold tabular-nums text-red-700">
                        {item.alertCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {isCloudSession && (
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Cerrar sesión ({currentUser.displayName})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
