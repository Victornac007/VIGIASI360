/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  applyOtPdfAttachmentToOrder,
  reconcileAutoSuggestedOtOnClosure,
} from './utils/activityPdfAttachments';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  ClipboardList,
  Eye,
  LayoutList,
  LogOut,
  MapPin,
  MoreHorizontal,
  QrCode,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Type,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  auth,
  clearCachedGmailAccessToken,
  googleProvider,
  provisionStaffEmailPasswordAuth,
  signInWithCorporateEmailPassword,
  triggerStaffPasswordResetEmail,
} from './firebase';
import {
  appendAuditLogDoc,
  appendSparePartMovementDoc,
  createCompanyWorkspace,
  deleteWorkOrderEmergencyMedia,
  deleteWorkOrderPdfDocument,
  ensureDefaultCompaniesExist,
  ensureUserEmailInvitation,
  fetchCompanyById,
  fetchWorkOrderEmergencyMediaDataUrl,
  fetchWorkOrderPdfDataUrl,
  resolveAuthenticatedProfile,
  seedInitialCatalogIfEmpty,
  subscribeAccessibleCompaniesForMember,
  subscribeAllCompanies,
  subscribeCompanyState,
  updateCompanyDoc,
  uploadWorkOrderEmergencyMedia,
  uploadWorkOrderPdfDocument,
  upsertApprovalDoc,
  upsertAssetDoc,
  upsertAttendanceDoc,
  upsertClientDoc,
  upsertCrewDoc,
  upsertExpenseDoc,
  upsertFieldReportDoc,
  upsertInvitationDoc,
  upsertInvoiceDoc,
  upsertPurchaseOrderDoc,
  upsertSiteDoc,
  upsertSparePartDoc,
  upsertStaffCredentialDoc,
  upsertStaffPrivateContactDoc,
  upsertTemplateConfigDoc,
  upsertToolDoc,
  upsertUserProfileDoc,
  upsertWorkOrderDoc,
} from './services/firestoreSync';
import type {
  ApprovalRequest,
  AttendanceLog,
  AuditLog,
  AuditModule,
  ClientAccount,
  ClosureAttachmentRef,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  EmergencyMediaAttachment,
  ExpenseCategory,
  ExpenseRecord,
  FieldExecutionRecord,
  FixedInventoryItem,
  InvoiceRecord,
  InvoiceStatus,
  LatLngPoint,
  NavTab,
  OperationsState,
  PhotoEvidence,
  PurchaseOrderRecord,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  SparePartMovement,
  StaffCredentialRecord,
  UserInvitation,
  UserProfile,
  UserRole,
  WorkOrder,
  WorkOrderStatus,
  WorkshopTool,
} from './types/logistics';
import {
  INITIAL_COMPANIES,
  INITIAL_COMPANY_STATES,
  INITIAL_STATE,
  REFERENCE_DATE_ISO,
} from './data/seedData';
import {
  addDaysToIsoDate,
  autoAssignCrews,
  detectToolReturnRisks,
  getStoreAssetAlerts,
  processToolQrTransition,
  sanitizeFixedInventoryItems,
  type ToolTransitionParams,
} from './utils/logisticsEngine';
import {
  AC_MONTELEC_COMPANY_ID,
  canAccessCompany,
  canAssignRole,
  canCreateCompany,
  canModifyUserRole,
  canSwitchCompanyWorkspace,
  computeWorkedMinutes,
  createEmptyOperationsState,
  DEFAULT_COMPANY_ID,
  DEMO_COMPANY_ID,
  detectScheduleConflicts,
  filterWorkOrdersForUser,
  getAccessibleCompaniesForUser,
  getOrderTimeWindow,
  getRolePermissions,
  isPublicDemoCompany,
  normalizeInviteId,
  ROLE_LABELS,
  shouldAutoEnterCompanyWorkspace,
  slugifyCompanyId,
} from './utils/governanceEngine';
import { AuthGateScreen } from './components/AuthGateScreen';
import { COMPANY_ACCENT_STYLES } from './lib/companyAccents';
import type {
  CreateCompanyInput,
  UpdateCompanyInput,
} from './components/CompaniesAdminView';
import {
  createWorkPermitPdfDocument,
  downloadPdfDocument,
} from './utils/reportingExportEngine';
import { useGlobalModalEscape } from './hooks/useGlobalModalEscape';
import { ModuleErrorBoundary } from './components/ModuleErrorBoundary';
import { ModuleLoadingFallback } from './components/ModuleLoadingFallback';
import { ToastProvider, ToastStack, useToastQueue } from './components/ToastStack';
import { GlobalQuickSearchModal } from './components/GlobalQuickSearchModal';
import { AlertsPopover } from './components/AlertsPopover';
import { buildOperationalAlerts } from './utils/alertsEngine';

const loadCompaniesAdminView = () =>
  import('./components/CompaniesAdminView').then((m) => ({ default: m.CompaniesAdminView }));
const loadOperationsView = () =>
  import('./components/OperationsView').then((m) => ({ default: m.OperationsView }));
const loadActivitiesCommandBoard = () =>
  import('./components/ActivitiesCommandBoard').then((m) => ({ default: m.ActivitiesCommandBoard }));
const loadScheduleView = () =>
  import('./components/ScheduleView').then((m) => ({ default: m.ScheduleView }));
const loadMapLogisticsView = () =>
  import('./components/MapLogisticsView').then((m) => ({ default: m.MapLogisticsView }));
const loadStoreAssetsView = () =>
  import('./components/StoreAssetsView').then((m) => ({ default: m.StoreAssetsView }));
const loadToolsQrView = () =>
  import('./components/ToolsQrView').then((m) => ({ default: m.ToolsQrView }));
const loadFinanceInventoryView = () =>
  import('./components/FinanceInventoryView').then((m) => ({ default: m.FinanceInventoryView }));
const loadManagementHubView = () =>
  import('./components/ManagementHubView').then((m) => ({ default: m.ManagementHubView }));
const loadOperarioHomeView = () =>
  import('./components/OperarioHomeView').then((m) => ({ default: m.OperarioHomeView }));

const MODULE_LOADERS: Partial<Record<NavTab, () => Promise<unknown>>> = {
  empresas: loadCompaniesAdminView,
  operaciones: loadOperationsView,
  cuadro_mando: loadActivitiesCommandBoard,
  agenda: loadScheduleView,
  mapa: loadMapLogisticsView,
  activos: loadStoreAssetsView,
  herramientas: loadToolsQrView,
  gestion: loadManagementHubView,
  finanzas: loadFinanceInventoryView,
};

const prefetchedModules = new Set<string>();

function prefetchModule(tab: NavTab, isOperarioFocused = false) {
  const key = tab === 'operaciones' && isOperarioFocused ? 'operaciones_campo' : tab;
  if (prefetchedModules.has(key)) return;
  const loader =
    tab === 'operaciones' && isOperarioFocused ? loadOperarioHomeView : MODULE_LOADERS[tab];
  if (!loader) return;
  prefetchedModules.add(key);
  void loader().catch(() => {
    prefetchedModules.delete(key);
  });
}

const CompaniesAdminView = lazy(loadCompaniesAdminView);
const OperationsView = lazy(loadOperationsView);
const ActivitiesCommandBoard = lazy(loadActivitiesCommandBoard);
const QuickCreateActivityModal = lazy(() =>
  import('./components/QuickCreateActivityModal').then((m) => ({
    default: m.QuickCreateActivityModal,
  }))
);
const PermitsManagementModal = lazy(() =>
  import('./components/PermitsManagementModal').then((m) => ({ default: m.PermitsManagementModal }))
);
const ScheduleView = lazy(loadScheduleView);
const MapLogisticsView = lazy(loadMapLogisticsView);
const StoreAssetsView = lazy(loadStoreAssetsView);
const ToolsQrView = lazy(loadToolsQrView);
const FinanceInventoryView = lazy(loadFinanceInventoryView);
const ManagementHubView = lazy(loadManagementHubView);
const OperarioHomeView = lazy(loadOperarioHomeView);
const FieldExecutionModal = lazy(() =>
  import('./components/FieldExecutionModal').then((m) => ({ default: m.FieldExecutionModal }))
);
const FieldReportPrintModal = lazy(() =>
  import('./components/FieldReportPrintModal').then((m) => ({ default: m.FieldReportPrintModal }))
);
const TechnicalClosureModal = lazy(() =>
  import('./components/TechnicalClosureModal').then((m) => ({ default: m.TechnicalClosureModal }))
);
const ClientPortalView = lazy(() =>
  import('./components/ClientPortalView').then((m) => ({ default: m.ClientPortalView }))
);
import type {
  CreateStaffMemberInput,
  ResetStaffPasswordInput,
  StaffActionResult,
  UpdateStaffMemberInput,
} from './components/StaffRosterTab';
import {
  hashPasswordPbkdf2,
  suggestUsername,
  validatePasswordStrength,
  validateUsername,
} from './utils/staffCredentials';
import {
  addCustomOperationCategory,
  createDefaultCompanyTemplateConfig,
  mergeMissingDefaultTemplates,
  normalizeServiceType,
} from './utils/montelecConfigEngine';
import {
  getDefaultTaxRateForCurrency,
  normalizeOcReference,
} from './utils/technicalClosureEngine';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineSyncBanner } from './components/OfflineSyncBanner';
import {
  buildCorrectiveWorkOrderFromFindings,
  syncAssetsFromFieldReport,
} from './utils/correctiveFollowUpEngine';
import { reconcileSparePartsFromFieldReport } from './utils/partsConsumptionEngine';
import { buildClosureInvoiceItems } from './utils/profitabilityEngine';
import { createLowStockPurchaseOrder, receivePurchaseOrder } from './utils/purchaseOrderEngine';
import {
  buildPreventiveWorkOrdersBatch,
  findPreventiveSchedulingCandidates,
} from './utils/analyticsEngine';
import {
  buildOfflineDraftKey,
  enqueueOfflineTask,
  markTaskFailed,
  markTaskSynced,
  mergeAssetsWithOfflineQueue,
  mergeFieldReportsWithOfflineQueue,
  mergeSparePartsWithOfflineQueue,
  sortTasksForSync,
  summarizePendingSync,
  type OfflineSyncTask,
} from './utils/offlineSyncEngine';
import {
  listLocalDraftKeys,
  loadOfflineSyncQueue,
  persistOfflineSyncQueue,
} from './services/offlineStorage';
import {
  hasAnyAssignedPersonnel,
  isWorkOrderScheduled,
} from './utils/schedulingAvailabilityEngine';

const STORAGE_KEY = 'vigiaops_multitenant_v8';

interface LocalMultiTenantStore {
  companies: CompanyProfile[];
  statesByCompany: Record<string, OperationsState>;
  activeCompanyId: string;
}

function mergeAcMontelecSeedSites(
  existingSites: SiteLocation[],
  seedSites: SiteLocation[]
): SiteLocation[] {
  const updated = existingSites.map((s) => {
    if (s.id === 'acm-site-2' && (s.storeCode ?? '').toUpperCase() === 'E512' && s.name.toLowerCase().includes('llano')) {
      const seedElLlano = seedSites.find((x) => x.id === 'acm-site-2');
      if (seedElLlano) {
        return { ...seedElLlano, address: s.address, accessNotes: s.accessNotes };
      }
    }
    if (s.id === 'acm-site-3' && (s.storeCode ?? '').toUpperCase() === 'PN01' && s.name.toLowerCase().includes('ñuñoa')) {
      const seedPortal = seedSites.find((x) => x.id === 'acm-site-3');
      if (seedPortal) {
        return { ...seedPortal, address: s.address, accessNotes: s.accessNotes };
      }
    }
    return s;
  });

  const existingIds = new Set(updated.map((s) => s.id));
  const existingCodes = new Set(
    updated.map((s) => (s.storeCode ?? '').trim().toUpperCase()).filter(Boolean)
  );
  const additions: SiteLocation[] = [];
  for (const seedSite of seedSites) {
    if (existingIds.has(seedSite.id)) continue;
    const sc = (seedSite.storeCode ?? '').trim().toUpperCase();
    if (sc && existingCodes.has(sc)) continue;
    additions.push(seedSite);
    if (sc) existingCodes.add(sc);
  }
  return additions.length > 0 ? [...updated, ...additions] : updated;
}

function normalizeCompanyState(companyId: string, raw: OperationsState): OperationsState {
  const seedFallback = INITIAL_COMPANY_STATES[companyId];
  const baseSites = Array.isArray(raw.sites) ? raw.sites : (seedFallback?.sites ?? []);
  const sites =
    companyId === AC_MONTELEC_COMPANY_ID && seedFallback
      ? mergeAcMontelecSeedSites(baseSites, seedFallback.sites)
      : baseSites;

  const rawWorkOrders = Array.isArray(raw.workOrders)
    ? raw.workOrders
    : (seedFallback?.workOrders ?? []);
  const normalizedWorkOrders = rawWorkOrders.map((wo) =>
    wo.serviceType
      ? { ...wo, serviceType: normalizeServiceType(wo.serviceType, wo.priority) }
      : wo
  );

  const rawFieldReports = Array.isArray(raw.fieldReports)
    ? raw.fieldReports
    : (seedFallback?.fieldReports ?? []);
  const normalizedFieldReports = rawFieldReports.map((fr) => ({
    ...fr,
    serviceType: normalizeServiceType(fr.serviceType),
  }));

  const baseTemplateConfig =
    raw.templateConfig && Array.isArray(raw.templateConfig.templates)
      ? raw.templateConfig
      : (seedFallback?.templateConfig ?? createDefaultCompanyTemplateConfig(companyId));

  return {
    ...raw,
    sites,
    workOrders: normalizedWorkOrders,
    clients: Array.isArray(raw.clients) ? raw.clients : (seedFallback?.clients ?? []),
    fieldReports: normalizedFieldReports,
    purchaseOrders: Array.isArray(raw.purchaseOrders)
      ? raw.purchaseOrders
      : (seedFallback?.purchaseOrders ?? []),
    sparePartMovements: Array.isArray(raw.sparePartMovements)
      ? raw.sparePartMovements
      : (seedFallback?.sparePartMovements ?? []),
    templateConfig: mergeMissingDefaultTemplates(baseTemplateConfig, companyId),
  };
}

function loadLocalMultiTenantStore(): LocalMultiTenantStore {
  const fallback: LocalMultiTenantStore = {
    companies: INITIAL_COMPANIES,
    statesByCompany: INITIAL_COMPANY_STATES,
    activeCompanyId: DEFAULT_COMPANY_ID,
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<LocalMultiTenantStore>;
    if (
      Array.isArray(parsed.companies) &&
      parsed.companies.length > 0 &&
      parsed.statesByCompany &&
      typeof parsed.statesByCompany === 'object' &&
      typeof parsed.activeCompanyId === 'string'
    ) {
      const validActive = parsed.companies.some((c) => c.id === parsed.activeCompanyId)
        ? parsed.activeCompanyId
        : parsed.companies[0].id;
      const normalizedStates: Record<string, OperationsState> = {};
      for (const [cid, st] of Object.entries(parsed.statesByCompany)) {
        normalizedStates[cid] = normalizeCompanyState(cid, st);
      }
      return {
        companies: parsed.companies,
        statesByCompany: normalizedStates,
        activeCompanyId: validActive,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function getAutostartConfig(): {
  enabled: boolean;
  welcome: boolean;
  visitor: boolean;
  initialPreviewRole: UserRole | null;
} {
  if (typeof window === 'undefined') {
    return { enabled: false, welcome: false, visitor: false, initialPreviewRole: null };
  }
  const params = new URLSearchParams(window.location.search);
  const enabled = params.get('autostart') === '1';
  const welcome = params.get('welcome') === '1';
  const visitor = params.get('visitor') === '1';
  const roleParam = params.get('role');
  const validRoles: UserRole[] = ['superadmin', 'admin', 'supervisor', 'operario'];
  const initialPreviewRole =
    roleParam && validRoles.includes(roleParam as UserRole) ? (roleParam as UserRole) : null;
  return { enabled, welcome, visitor, initialPreviewRole };
}

function getClientPortalUrlParams(): {
  enabled: boolean;
  companyId: string;
  clientId: string;
} {
  if (typeof window === 'undefined') {
    return { enabled: false, companyId: '', clientId: '' };
  }
  const params = new URLSearchParams(window.location.search);
  const enabled = params.get('portal') === 'cliente';
  return {
    enabled,
    companyId: params.get('empresa')?.trim() || DEFAULT_COMPANY_ID,
    clientId: params.get('cliente')?.trim() || '',
  };
}

const DEMO_VISITOR_PROFILE: UserProfile = {
  uid: 'visitor-demo-preview',
  companyId: DEMO_COMPANY_ID,
  displayName: 'Visitante Demo',
  email: 'visitante.prueba@gmail.com',
  role: 'operario',
  status: 'pendiente',
  isPermanentCreator: false,
  crewId: '',
  specialties: [],
  shiftStart: '08:00',
  shiftEnd: '18:00',
  createdAt: '2026-09-05T08:00:00Z',
  updatedAt: '2026-09-05T08:00:00Z',
};

const SECTION_TITLES: Record<NavTab, { title: string; shortLabel: string }> = {
  empresas: { title: 'Empresas y Espacios Aislados', shortLabel: 'Empresas' },
  operaciones: { title: 'Operaciones y Despacho', shortLabel: 'Obras' },
  cuadro_mando: { title: 'Cuadro de Mando de Actividades', shortLabel: 'Mando' },
  agenda: { title: 'Calendario y Disponibilidad', shortLabel: 'Agenda' },
  mapa: { title: 'Mapa y Rutas GPS', shortLabel: 'Mapa' },
  activos: { title: 'Activos y Tiendas', shortLabel: 'Activos' },
  herramientas: { title: 'Herramientas QR', shortLabel: 'Taller QR' },
  gestion: { title: 'Gestión, Equipos y Auditoría', shortLabel: 'Gestión' },
  finanzas: { title: 'Finanzas e Inventario', shortLabel: 'Finanzas' },
};

const VALID_NAV_TABS: ReadonlySet<NavTab> = new Set<NavTab>([
  'empresas',
  'operaciones',
  'cuadro_mando',
  'agenda',
  'mapa',
  'activos',
  'herramientas',
  'gestion',
  'finanzas',
]);

function readTabFromHash(): NavTab | null {
  if (typeof window === 'undefined') return null;
  const cleaned = window.location.hash.replace(/^#\/?/, '').trim() as NavTab;
  return VALID_NAV_TABS.has(cleaned) ? cleaned : null;
}

export default function App() {
  const autostart = useMemo(() => getAutostartConfig(), []);
  const clientPortalUrl = useMemo(() => getClientPortalUrlParams(), []);
  const initialLocalStore = useMemo(
    () => (autostart.enabled || clientPortalUrl.enabled ? loadLocalMultiTenantStore() : null),
    [autostart.enabled, clientPortalUrl.enabled]
  );

  const [portalPreviewClientId, setPortalPreviewClientId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(autostart.enabled);
  const [isCloudSession, setIsCloudSession] = useState<boolean>(false);
  const [hasEnteredWorkspace, setHasEnteredWorkspace] = useState<boolean>(
    autostart.enabled && !autostart.welcome
  );
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(
    autostart.enabled
      ? autostart.visitor
        ? DEMO_VISITOR_PROFILE
        : { ...INITIAL_STATE.users[0], companyId: AC_MONTELEC_COMPANY_ID }
      : null
  );
  const [previewRole, setPreviewRole] = useState<UserRole | null>(autostart.initialPreviewRole);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Multi-tenant directory & isolated company state buckets
  const [companies, setCompanies] = useState<CompanyProfile[]>(() =>
    initialLocalStore ? initialLocalStore.companies : []
  );
  const [activeCompanyId, setActiveCompanyId] = useState<string>(() =>
    autostart.visitor
      ? DEMO_COMPANY_ID
      : initialLocalStore
      ? initialLocalStore.activeCompanyId
      : DEFAULT_COMPANY_ID
  );
  const [companyStatesById, setCompanyStatesById] = useState<Record<string, OperationsState>>(() =>
    initialLocalStore ? initialLocalStore.statesByCompany : INITIAL_COMPANY_STATES
  );
  const [cloudState, setCloudState] = useState<OperationsState>(() => createEmptyOperationsState());

  const [activeTab, setActiveTab] = useState<NavTab>(() => readTabFromHash() ?? 'operaciones');
  const [managementInitialSubTab, setManagementInitialSubTab] = useState<
    'clientes' | 'plantillas' | 'equipos' | 'planilla' | 'asistencia' | 'aprobaciones' | 'auditoria' | 'analitica'
  >('clientes');
  const [mapFocusCrewId, setMapFocusCrewId] = useState<string | null>(null);
  const [mapFocusSiteId, setMapFocusSiteId] = useState<string | null>(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState<boolean>(false);
  const [quickSearchOpen, setQuickSearchOpen] = useState<boolean>(false);
  const [hoveredNavIdx, setHoveredNavIdx] = useState<number | null>(null);
  const [fieldExecutionOrderId, setFieldExecutionOrderId] = useState<string | null>(null);
  const [fieldExecutionFocusAssetId, setFieldExecutionFocusAssetId] = useState<string | null>(null);
  const [technicalClosureOrderId, setTechnicalClosureOrderId] = useState<string | null>(null);
  const [printPreviewState, setPrintPreviewState] = useState<{
    orderId: string;
    report: FieldExecutionRecord;
  } | null>(null);
  const [schedulingOrderId, setSchedulingOrderId] = useState<string | null>(null);
  const [quickCreateActivityOpen, setQuickCreateActivityOpen] = useState<boolean>(false);
  const [permitsModalOpen, setPermitsModalOpen] = useState<boolean>(false);
  const { toasts, pushToast, dismissToast } = useToastQueue();
  useGlobalModalEscape();

  const [comfortTextMode, setComfortTextMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('vigiaops_comfort_text_v1') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('comfort-text', comfortTextMode);
    try {
      window.localStorage.setItem('vigiaops_comfort_text_v1', comfortTextMode ? '1' : '0');
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [comfortTextMode]);

  // Sync active tab with URL hash so refresh & Back/Forward preserve navigation
  useEffect(() => {
    if (typeof window === 'undefined' || clientPortalUrl.enabled) return;
    const expectedHash = `#/${activeTab}`;
    if (window.location.hash !== expectedHash) {
      window.history.pushState(null, '', expectedHash);
    }
  }, [activeTab, clientPortalUrl.enabled]);

  useEffect(() => {
    if (typeof window === 'undefined' || clientPortalUrl.enabled) return;
    const handleHashChange = () => {
      const fromHash = readTabFromHash();
      if (fromHash) {
        setActiveTab(fromHash);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [clientPortalUrl.enabled]);

  // Global Ctrl+K / Cmd+K quick search shortcut
  useEffect(() => {
    if (typeof window === 'undefined' || clientPortalUrl.enabled) return;
    const handleQuickSearchKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setQuickSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleQuickSearchKey);
    return () => window.removeEventListener('keydown', handleQuickSearchKey);
  }, [clientPortalUrl.enabled]);

  const accessibleCompanies = useMemo(
    () => (currentUser ? getAccessibleCompaniesForUser(currentUser, companies) : []),
    [currentUser, companies]
  );

  const activeCompany = useMemo(
    () =>
      companies.find((c) => c.id === activeCompanyId) ??
      accessibleCompanies[0] ??
      companies[0] ??
      null,
    [companies, accessibleCompanies, activeCompanyId]
  );

  // Non-superadmins exploring the public DEMO company run in an isolated local session sandbox
  // so anyone signed in with Google can freely test without writing to shared Firestore collections.
  const isDemoSandboxMode = Boolean(
    currentUser &&
      currentUser.role !== 'superadmin' &&
      activeCompany &&
      isPublicDemoCompany(activeCompany)
  );
  const useCloudData = isCloudSession && !isDemoSandboxMode;

  const isOnline = useOnlineStatus();
  const [offlineQueue, setOfflineQueue] = useState<OfflineSyncTask[]>([]);
  const [localDraftKeys, setLocalDraftKeys] = useState<Set<string>>(() => new Set());
  const [isSyncingOffline, setIsSyncingOffline] = useState(false);
  const [offlineSyncFeedback, setOfflineSyncFeedback] = useState<string | null>(null);
  const offlineQueueRef = useRef<OfflineSyncTask[]>([]);
  offlineQueueRef.current = offlineQueue;
  const syncingRef = useRef(false);

  // Hydrate IndexedDB offline queue and unsaved field draft keys on mount
  useEffect(() => {
    let active = true;
    void Promise.all([loadOfflineSyncQueue(), listLocalDraftKeys()]).then(([tasks, keys]) => {
      if (!active) return;
      setOfflineQueue(tasks);
      setLocalDraftKeys(new Set(keys));
    });
    return () => {
      active = false;
    };
  }, []);

  const handleLocalDraftChanged = useCallback(
    (workOrderId: string, hasDraft: boolean) => {
      const key = buildOfflineDraftKey(activeCompanyId, workOrderId);
      setLocalDraftKeys((prev) => {
        const next = new Set(prev);
        if (hasDraft) next.add(key);
        else next.delete(key);
        return next;
      });
    },
    [activeCompanyId]
  );

  const enqueueAndPersistOfflineTask = useCallback(
    (input: Parameters<typeof enqueueOfflineTask>[1]) => {
      setOfflineQueue((prev) => {
        const next = enqueueOfflineTask(prev, input);
        void persistOfflineSyncQueue(next);
        return next;
      });
    },
    []
  );

  const pendingSyncSummary = useMemo(
    () => summarizePendingSync(offlineQueue, activeCompanyId),
    [offlineQueue, activeCompanyId]
  );

  const rawState: OperationsState = useMemo(
    () =>
      useCloudData
        ? cloudState
        : (companyStatesById[activeCompanyId] ??
          INITIAL_COMPANY_STATES[activeCompanyId] ??
          createEmptyOperationsState()),
    [useCloudData, cloudState, companyStatesById, activeCompanyId]
  );

  const state: OperationsState = useMemo(() => {
    const mergedReports = mergeFieldReportsWithOfflineQueue(
      rawState.fieldReports,
      offlineQueue,
      activeCompanyId
    );
    const mergedAssets = mergeAssetsWithOfflineQueue(
      rawState.assets,
      offlineQueue,
      activeCompanyId
    );
    const mergedSpareParts = mergeSparePartsWithOfflineQueue(
      rawState.spareParts,
      offlineQueue,
      activeCompanyId
    );
    if (
      mergedReports === rawState.fieldReports &&
      mergedAssets === rawState.assets &&
      mergedSpareParts === rawState.spareParts
    ) {
      return rawState;
    }
    return {
      ...rawState,
      fieldReports: mergedReports,
      assets: mergedAssets,
      spareParts: mergedSpareParts,
    };
  }, [rawState, offlineQueue, activeCompanyId]);

  const setState = (updater: (prev: OperationsState) => OperationsState) => {
    if (useCloudData) {
      setCloudState((prev) => updater(prev));
    } else {
      setCompanyStatesById((prevMap) => ({
        ...prevMap,
        [activeCompanyId]: updater(
          prevMap[activeCompanyId] ??
            INITIAL_COMPANY_STATES[activeCompanyId] ??
            createEmptyOperationsState()
        ),
      }));
    }
  };

  const flushOfflineQueue = useCallback(async () => {
    if (!isOnline || syncingRef.current) return;
    const currentQueue = offlineQueueRef.current;
    if (currentQueue.length === 0) return;

    syncingRef.current = true;
    setIsSyncingOffline(true);
    let workingQueue = [...currentQueue];
    let syncedCount = 0;

    try {
      const ordered = sortTasksForSync(workingQueue);
      for (const task of ordered) {
        try {
          if (useCloudData) {
            if (task.kind === 'work_order') {
              await upsertWorkOrderDoc(task.companyId, task.payload);
            } else if (task.kind === 'field_report') {
              await upsertFieldReportDoc(task.companyId, task.payload);
            } else if (task.kind === 'site_asset') {
              await upsertAssetDoc(task.companyId, task.payload);
            } else if (task.kind === 'spare_part') {
              await upsertSparePartDoc(task.companyId, task.payload);
            } else if (task.kind === 'attendance_log') {
              await upsertAttendanceDoc(task.companyId, task.payload, !task.payload.checkOutTime);
            } else if (task.kind === 'field_expense') {
              await upsertExpenseDoc(
                task.companyId,
                task.payload,
                task.payload.submittedByUid ?? currentUser?.uid ?? ''
              );
            }
          }
          workingQueue = markTaskSynced(workingQueue, task.id);
          syncedCount += 1;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Error de red al sincronizar';
          workingQueue = markTaskFailed(workingQueue, task.id, msg);
        }
      }

      setOfflineQueue(workingQueue);
      await persistOfflineSyncQueue(workingQueue);
      if (syncedCount > 0) {
        setOfflineSyncFeedback(
          `${syncedCount} ${
            syncedCount === 1 ? 'registro de terreno sincronizado' : 'registros de terreno sincronizados'
          } correctamente.`
        );
      }
    } finally {
      syncingRef.current = false;
      setIsSyncingOffline(false);
    }
  }, [isOnline, useCloudData, currentUser?.uid]);

  // Automatically flush queued offline drafts & attendance logs as soon as connectivity returns
  useEffect(() => {
    if (isOnline && offlineQueue.length > 0 && !syncingRef.current) {
      void flushOfflineQueue();
    }
  }, [isOnline, offlineQueue.length, flushOfflineQueue]);

  // 1. Firebase Auth + Company Directory Subscription
  useEffect(() => {
    if (autostart.enabled) return;

    let unsubCompanies: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (unsubCompanies) {
        unsubCompanies();
        unsubCompanies = null;
      }

      if (!fbUser) {
        setCurrentUser(null);
        setIsCloudSession(false);
        setHasEnteredWorkspace(false);
        setCompanies([]);
        setCloudState(createEmptyOperationsState());
        setActiveCompanyId(DEFAULT_COMPANY_ID);
        setAuthReady(true);
        return;
      }

      try {
        setAuthError(null);
        const profile = await resolveAuthenticatedProfile(fbUser);
        const homeCompanyId = profile.companyId || DEMO_COMPANY_ID;

        if (profile.status !== 'suspendido') {
          if (profile.status === 'activo' && profile.role === 'superadmin') {
            await ensureDefaultCompaniesExist(profile);
            unsubCompanies = subscribeAllCompanies((list) => {
              const resolved = list.length > 0 ? list : INITIAL_COMPANIES;
              setCompanies(resolved);
              setActiveCompanyId((prev) =>
                resolved.some((c) => c.id === prev) ? prev : resolved[0].id
              );
            });
          } else {
            try {
              const directCompany = await fetchCompanyById(homeCompanyId);
              if (directCompany) {
                setCompanies([directCompany]);
              } else {
                const seedFallback = INITIAL_COMPANIES.find((c) => c.id === homeCompanyId);
                if (seedFallback) setCompanies([seedFallback]);
              }
            } catch {
              const seedFallback = INITIAL_COMPANIES.find((c) => c.id === homeCompanyId);
              if (seedFallback) setCompanies([seedFallback]);
            }
            unsubCompanies = subscribeAccessibleCompaniesForMember(profile, (list) => {
              setCompanies(list);
              setActiveCompanyId((prev) =>
                list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? homeCompanyId)
              );
            });
          }
        }

        const autoEnter = shouldAutoEnterCompanyWorkspace(profile);
        setCurrentUser(profile);
        setActiveCompanyId(homeCompanyId);
        setHasEnteredWorkspace(autoEnter);
        setIsCloudSession(true);
        setAuthReady(true);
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
      if (unsubCompanies) unsubCompanies();
    };
  }, [autostart.enabled]);

  // 2. Active Company Isolated Operational State Subscription (strict teardown on company switch)
  useEffect(() => {
    if (
      autostart.enabled ||
      !isCloudSession ||
      !hasEnteredWorkspace ||
      !currentUser ||
      isDemoSandboxMode ||
      currentUser.status !== 'activo'
    ) {
      return;
    }

    const userHomeCompany = currentUser.companyId || DEMO_COMPANY_ID;
    if (currentUser.role !== 'superadmin' && activeCompanyId !== userHomeCompany) {
      setActiveCompanyId(userHomeCompany);
      return;
    }

    if (activeCompany && !canAccessCompany(currentUser, activeCompany).allowed) {
      setCloudState(createEmptyOperationsState());
      return;
    }

    let cancelled = false;
    let unsubCompanyData: (() => void) | null = null;

    // Immediately wipe previous company data from memory before attaching new listeners
    setCloudState(createEmptyOperationsState());

    void (async () => {
      try {
        if (
          activeCompanyId === AC_MONTELEC_COMPANY_ID ||
          activeCompanyId === DEMO_COMPANY_ID
        ) {
          await seedInitialCatalogIfEmpty(activeCompanyId, currentUser);
        }
        if (cancelled) return;
        unsubCompanyData = subscribeCompanyState(activeCompanyId, currentUser, (patch) => {
          if (!cancelled) {
            setCloudState((prev) => ({ ...prev, ...patch }));
          }
        });
      } catch (err) {
        if (!cancelled) {
          setAuthError(
            err instanceof Error
              ? `Error sincronizando el espacio de empresa: ${err.message}`
              : 'Error sincronizando datos de empresa.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      if (unsubCompanyData) unsubCompanyData();
    };
  }, [
    autostart.enabled,
    isCloudSession,
    hasEnteredWorkspace,
    isDemoSandboxMode,
    currentUser,
    activeCompanyId,
    activeCompany?.status,
  ]);

  // Persist local multi-tenant preview state when running in ?autostart=1 mode
  useEffect(() => {
    if (!autostart.enabled) return;
    try {
      const payload: LocalMultiTenantStore = {
        companies,
        statesByCompany: companyStatesById,
        activeCompanyId,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [companies, companyStatesById, activeCompanyId, autostart.enabled]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  const effectiveRole: UserRole = isDemoSandboxMode
    ? (previewRole ?? 'admin')
    : (previewRole ?? currentUser?.role ?? 'operario');
  const perms = useMemo(() => getRolePermissions(effectiveRole), [effectiveRole]);
  const realPerms = useMemo(
    () => getRolePermissions(currentUser?.role ?? 'operario'),
    [currentUser?.role]
  );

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

  const unscheduledActivitiesCount = useMemo(
    () =>
      visibleWorkOrders.filter(
        (w) => w.status !== 'Completada' && (!isWorkOrderScheduled(w) || !hasAnyAssignedPersonnel(w))
      ).length,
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

  const alertsSummary = useMemo(
    () =>
      buildOperationalAlerts({
        workOrders: visibleWorkOrders,
        fieldReports: state.fieldReports,
        spareParts: perms.isOperarioFocused ? [] : state.spareParts,
        assets: state.assets,
        sites: state.sites,
        canReviewReports: !perms.isOperarioFocused,
      }),
    [
      visibleWorkOrders,
      state.fieldReports,
      state.spareParts,
      state.assets,
      state.sites,
      perms.isOperarioFocused,
    ]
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
    if (useCloudData) {
      void appendAuditLogDoc(activeCompanyId, entry);
    }
  };

  // ─── Multi-Company Switching & Superadmin-Only Provisioning ──────────────
  const handleSelectCompany = (companyId: string, navigateToOps = true) => {
    if (!currentUser) return;
    const targetCompany =
      accessibleCompanies.find((c) => c.id === companyId) ??
      companies.find((c) => c.id === companyId);
    if (!targetCompany) return;
    if (!canAccessCompany(currentUser, targetCompany).allowed) return;

    setPreviewRole(null);
    setMapFocusCrewId(null);
    setMapFocusSiteId(null);
    setActiveCompanyId(companyId);
    setHasEnteredWorkspace(true);
    if (navigateToOps) {
      setActiveTab('operaciones');
    }
    pushToast(`Espacio activo: ${targetCompany.name}`, 'info', 2800);
  };

  const handleReturnToWelcomeFilter = () => {
    if (!canSwitchCompanyWorkspace(currentUser, effectiveRole)) return;
    setPreviewRole(null);
    setMobileMoreOpen(false);
    setMapFocusCrewId(null);
    setMapFocusSiteId(null);
    setHasEnteredWorkspace(false);
  };

  const handleOpenCompaniesAdminFromWelcome = () => {
    if (!currentUser || currentUser.role !== 'superadmin') return;
    setPreviewRole(null);
    setHasEnteredWorkspace(true);
    setActiveTab('empresas');
  };

  const handleCreateCompany = (input: CreateCompanyInput): { ok: boolean; message: string } => {
    if (!currentUser || currentUser.role !== 'superadmin' || !canCreateCompany(effectiveRole)) {
      return {
        ok: false,
        message: 'Solo los Superadmins de plataforma pueden crear nuevas empresas.',
      };
    }

    const baseId = slugifyCompanyId(input.name);
    const companyId = companies.some((c) => c.id === baseId)
      ? slugifyCompanyId(input.name, String(Date.now()).slice(-4))
      : baseId;

    const nowIso = new Date().toISOString();
    const newCompany: CompanyProfile = {
      id: companyId,
      name: input.name.trim(),
      codePrefix: input.codePrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'OT',
      sector: input.sector.trim(),
      currency: input.currency,
      timezone: input.timezone,
      accentColor: input.accentColor,
      visibility: 'privada',
      status: 'activa',
      adminEmail: input.adminEmail.trim().toLowerCase(),
      adminName: input.adminName.trim(),
      createdByUid: currentUser.uid,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const adminInvite: UserInvitation = {
      id: normalizeInviteId(newCompany.adminEmail),
      companyId: newCompany.id,
      email: newCompany.adminEmail,
      displayName: newCompany.adminName,
      role: 'admin',
      crewId: '',
      specialties: [],
      shiftStart: '08:00',
      shiftEnd: '18:00',
      status: 'pendiente',
      invitedByUid: currentUser.uid,
      createdAt: nowIso,
    };

    setCompanies((prev) => [...prev, newCompany]);

    if (isCloudSession) {
      void createCompanyWorkspace(newCompany, currentUser, adminInvite);
    } else {
      const freshState = createEmptyOperationsState();
      freshState.invitations = [adminInvite];
      freshState.auditLogs = [
        {
          id: `aud-company-${Date.now()}`,
          actorUid: currentUser.uid,
          actorName: currentUser.displayName,
          actorRole: currentUser.role,
          module: 'empresas',
          action: 'Empresa creada',
          targetId: newCompany.id,
          summary: `Espacio aislado "${newCompany.name}" creado por Superadmin. Invitación de Administrador preparada para ${newCompany.adminEmail}.`,
          createdAt: `${REFERENCE_DATE_ISO} ${new Date().toTimeString().slice(0, 5)}`,
        },
      ];
      setCompanyStatesById((prev) => ({ ...prev, [newCompany.id]: freshState }));
    }

    return {
      ok: true,
      message: `Empresa "${newCompany.name}" creada con espacio aislado e invitación de Administrador para ${newCompany.adminEmail}.`,
    };
  };

  const handleUpdateCompany = (
    companyId: string,
    updates: UpdateCompanyInput
  ): { ok: boolean; message: string } => {
    if (!currentUser || currentUser.role !== 'superadmin' || !canCreateCompany(effectiveRole)) {
      return { ok: false, message: 'Solo los Superadmins pueden modificar empresas.' };
    }
    const existing = companies.find((c) => c.id === companyId);
    if (!existing) return { ok: false, message: 'Empresa no encontrada.' };

    const updated: CompanyProfile = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    setCompanies((prev) => prev.map((c) => (c.id === companyId ? updated : c)));
    if (isCloudSession) {
      void updateCompanyDoc(updated, true);
    }
    return { ok: true, message: `Datos de "${updated.name}" actualizados correctamente.` };
  };

  const handleToggleCompanyStatus = (companyId: string): { ok: boolean; message: string } => {
    if (!currentUser || currentUser.role !== 'superadmin' || !canCreateCompany(effectiveRole)) {
      return { ok: false, message: 'Solo los Superadmins pueden suspender o reactivar empresas.' };
    }
    if (companyId === AC_MONTELEC_COMPANY_ID || companyId === DEMO_COMPANY_ID) {
      return {
        ok: false,
        message: 'Las empresas base de plataforma (AC MONTELEC y VigiaOps DEMO) no pueden suspenderse.',
      };
    }
    const existing = companies.find((c) => c.id === companyId);
    if (!existing) return { ok: false, message: 'Empresa no encontrada.' };

    const nextStatus = existing.status === 'activa' ? 'suspendida' : 'activa';
    const updated: CompanyProfile = {
      ...existing,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };

    setCompanies((prev) => prev.map((c) => (c.id === companyId ? updated : c)));
    if (isCloudSession) {
      void updateCompanyDoc(updated, true);
    }
    return {
      ok: true,
      message:
        nextStatus === 'suspendida'
          ? `Empresa "${updated.name}" suspendida. Su personal no podrá operar hasta reactivarla.`
          : `Empresa "${updated.name}" reactivada correctamente.`,
    };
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

  const handleEmailPasswordLogin = async (email: string, password: string) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithCorporateEmailPassword(email, password);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'El inicio de sesión con correo y contraseña aún no está habilitado en Firebase Authentication. Activa "Correo electrónico/contraseña" en Firebase Console o ingresa con Google.'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError(
          'Correo o contraseña incorrectos. Verifica tus credenciales con el Administrador de tu empresa.'
        );
      } else if (code === 'auth/too-many-requests') {
        setAuthError('Demasiados intentos fallidos. Espera unos minutos antes de reintentar.');
      } else {
        setAuthError(
          err instanceof Error
            ? `No se pudo iniciar sesión: ${err.message}`
            : 'No se pudo completar el acceso con credenciales.'
        );
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    clearCachedGmailAccessToken();
    setPreviewRole(null);
    setHasEnteredWorkspace(false);
    setMobileMoreOpen(false);
    setTechnicalClosureOrderId(null);
    if (isCloudSession) {
      await signOut(auth);
    } else {
      setCurrentUser(null);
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
    if (useCloudData) {
      void Promise.all(enrichedOrders.map((o) => upsertWorkOrderDoc(activeCompanyId, o)));
      void Promise.all(res.updatedCrews.map((c) => upsertCrewDoc(activeCompanyId, c)));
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
    if (updatedOrder && useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, updatedOrder);
    }
    recordAudit(
      'operaciones',
      'Asignación de cuadrilla',
      workOrderId,
      crew ? `Orden asignada a ${crew.name}.` : 'Cuadrilla desasignada de la orden.'
    );
  };

  const handleAssignPersonnel = (
    workOrderId: string,
    crewId: string | null,
    memberUids: string[]
  ) => {
    const crew = crewId ? state.crews.find((c) => c.id === crewId) : undefined;
    const cleanMemberUids = Array.from(new Set(memberUids.filter(Boolean)));
    const hasPersonnel = Boolean(crewId || cleanMemberUids.length > 0);
    let updatedOrder: WorkOrder | null = null;

    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        updatedOrder = {
          ...wo,
          assignedCrewId: crewId,
          assignedMemberUids: cleanMemberUids,
          assignmentMode: hasPersonnel ? 'Manual' : 'Sin asignar',
          status:
            hasPersonnel && wo.priority === 'Urgente' && wo.status === 'Pendiente'
              ? 'En Camino'
              : wo.status,
          estimatedArrivalMin: hasPersonnel ? wo.estimatedArrivalMin ?? 16 : undefined,
        };
        return updatedOrder;
      }),
    }));

    if (updatedOrder && useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, updatedOrder);
    }

    const techNames = cleanMemberUids
      .map((uid) => state.users.find((u) => u.uid === uid)?.displayName)
      .filter(Boolean)
      .join(', ');

    recordAudit(
      'operaciones',
      'Asignación de personal',
      workOrderId,
      hasPersonnel
        ? `${crew ? `${crew.name}` : 'Equipo individual'}${techNames ? ` (${techNames})` : ''}.`
        : 'Personal desasignado de la orden.'
    );
  };

  const handleBatchAssignDayCrews = (
    assignments: Array<{ orderId: string; crewId: string }>
  ) => {
    if (assignments.length === 0) return;
    const crewByOrderId = new Map(assignments.map((item) => [item.orderId, item.crewId]));
    const updatedOrders: WorkOrder[] = [];

    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        const crewId = crewByOrderId.get(wo.id);
        if (!crewId) return wo;
        const crew = prev.crews.find((c) => c.id === crewId);
        const updated: WorkOrder = {
          ...wo,
          assignedCrewId: crewId,
          assignedMemberUids: crew?.memberUids ?? [],
          assignmentMode: 'Automática',
        };
        updatedOrders.push(updated);
        return updated;
      }),
    }));

    if (useCloudData) {
      for (const updatedOrder of updatedOrders) {
        void upsertWorkOrderDoc(activeCompanyId, updatedOrder);
      }
    }

    if (updatedOrders.length > 0) {
      const sampleDate = updatedOrders[0].scheduledDate;
      recordAudit(
        'agenda',
        'Asignación masiva diaria',
        updatedOrders.map((o) => o.code).join(', '),
        `${updatedOrders.length} orden(es) del ${sampleDate} asignadas automáticamente sin conflictos horarios.`
      );
    }
  };

  const handleStartSchedulingOrder = (order: WorkOrder) => {
    setSchedulingOrderId(order.id);
    setActiveTab('agenda');
  };

  const handleRescheduleOrder = (
    orderId: string,
    updates: {
      scheduledDate: string;
      scheduledTime: string;
      workshopTime?: string;
      storeTime?: string;
      estimatedDurationMin: number;
      assignedCrewId: string | null;
      assignedMemberUids?: string[];
    }
  ) => {
    const crew = updates.assignedCrewId
      ? state.crews.find((c) => c.id === updates.assignedCrewId)
      : undefined;
    const nextMemberUids =
      updates.assignedMemberUids !== undefined
        ? updates.assignedMemberUids
        : (crew?.memberUids ?? []);
    const hasPersonnel = Boolean(updates.assignedCrewId || nextMemberUids.length > 0);
    const win = getOrderTimeWindow({
      scheduledTime: updates.scheduledTime,
      estimatedDurationMin: updates.estimatedDurationMin,
    });
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== orderId) return wo;
        const nextWorkshopTime =
          'workshopTime' in updates ? updates.workshopTime : wo.workshopTime;
        const nextStoreTime =
          'storeTime' in updates ? updates.storeTime : updates.scheduledTime || wo.storeTime;
        updatedOrder = {
          ...wo,
          scheduledDate: updates.scheduledDate,
          scheduledTime: updates.scheduledTime,
          workshopTime: nextWorkshopTime || undefined,
          storeTime: nextStoreTime || undefined,
          estimatedDurationMin: updates.estimatedDurationMin,
          assignedCrewId: updates.assignedCrewId,
          assignedMemberUids: nextMemberUids,
          assignmentMode: hasPersonnel ? 'Manual' : 'Sin asignar',
          permit: {
            ...wo.permit,
            scheduledWindow: `${win.startLabel} – ${win.endLabel}`,
          },
        };
        return updatedOrder;
      }),
    }));
    if (updatedOrder && useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, updatedOrder);
    }
    const techNames = nextMemberUids
      .map((uid) => state.users.find((u) => u.uid === uid)?.displayName)
      .filter(Boolean);
    recordAudit(
      'agenda',
      'Programación en calendario',
      orderId,
      `Ventana actualizada a ${updates.scheduledDate} ${win.startLabel}–${win.endLabel}${
        techNames.length > 0
          ? ` (Técnicos: ${techNames.join(', ')})`
          : crew
          ? ` (${crew.name})`
          : ''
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
    if (updatedOrder && useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, updatedOrder);
    }
    recordAudit('operaciones', 'Cambio de estado de orden', workOrderId, `Estado cambiado a ${status}.`);
    pushToast(`Estado actualizado a "${status}"`, 'success');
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
    if (updatedOrder) {
      const orderToSync: WorkOrder = updatedOrder;
      if (!isOnline) {
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'work_order',
          entityId: orderToSync.id,
          workOrderId: orderToSync.id,
          label: `Foto en ${orderToSync.code}`,
          payload: orderToSync,
        });
      } else if (useCloudData) {
        void upsertWorkOrderDoc(activeCompanyId, orderToSync).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'work_order',
            entityId: orderToSync.id,
            workOrderId: orderToSync.id,
            label: `Foto en ${orderToSync.code}`,
            payload: orderToSync,
          });
        });
      }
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
    if (updatedOrder) {
      const orderToSync: WorkOrder = updatedOrder;
      if (!isOnline) {
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'work_order',
          entityId: orderToSync.id,
          workOrderId: orderToSync.id,
          label: `Checklist permiso ${orderToSync.code}`,
          payload: orderToSync,
        });
      } else if (useCloudData) {
        void upsertWorkOrderDoc(activeCompanyId, orderToSync).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'work_order',
            entityId: orderToSync.id,
            workOrderId: orderToSync.id,
            label: `Checklist permiso ${orderToSync.code}`,
            payload: orderToSync,
          });
        });
      }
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
    if (updatedOrder && useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, updatedOrder);
    }
    recordAudit('aprobaciones', 'Permiso aprobado', workOrderId, `Permiso visado por ${supervisor}.`);
  };

  const pdfDataUrlCacheRef = useRef<Record<string, string>>({});
  const emergencyMediaDataUrlCacheRef = useRef<Record<string, string>>({});

  const handleResolveEmergencyMediaDataUrl = useCallback(
    async (order: WorkOrder, media: EmergencyMediaAttachment): Promise<string | null> => {
      if (media.dataUrl) return media.dataUrl;
      const mediaKey = media.mediaDocId || media.id;
      const cacheKey = `${activeCompanyId}:${order.id}:${mediaKey}`;
      if (emergencyMediaDataUrlCacheRef.current[cacheKey]) {
        return emergencyMediaDataUrlCacheRef.current[cacheKey];
      }
      if (!useCloudData || !media.mediaDocId) {
        return media.thumbnailDataUrl ?? null;
      }
      const fetched = await fetchWorkOrderEmergencyMediaDataUrl(
        activeCompanyId,
        order.id,
        media.mediaDocId
      );
      if (fetched) {
        emergencyMediaDataUrlCacheRef.current[cacheKey] = fetched;
      }
      return fetched;
    },
    [activeCompanyId, useCloudData]
  );

  const handleResolveOrderPdfDataUrl = useCallback(
    async (order: WorkOrder, attachment: ClosureAttachmentRef): Promise<string | null> => {
      if (attachment.dataUrl) return attachment.dataUrl;
      const docKey = attachment.documentId || attachment.id;
      const cacheKey = `${activeCompanyId}:${order.id}:${docKey}`;
      if (pdfDataUrlCacheRef.current[cacheKey]) {
        return pdfDataUrlCacheRef.current[cacheKey];
      }
      if (!useCloudData || !attachment.documentId) return null;
      const fetched = await fetchWorkOrderPdfDataUrl(
        activeCompanyId,
        order.id,
        attachment.documentId
      );
      if (fetched) {
        pdfDataUrlCacheRef.current[cacheKey] = fetched;
      }
      return fetched;
    },
    [activeCompanyId, useCloudData]
  );

  const handleAttachOrderPdf = (order: WorkOrder, attachment: ClosureAttachmentRef) => {
    const previousSameKind = order.technicalClosure?.attachments?.find(
      (a) => a.kind === attachment.kind
    );
    const updatedOrder = applyOtPdfAttachmentToOrder(order, attachment);

    const docKey = attachment.documentId || attachment.id;
    if (attachment.dataUrl) {
      pdfDataUrlCacheRef.current[`${activeCompanyId}:${order.id}:${docKey}`] = attachment.dataUrl;
    }

    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => (wo.id === order.id ? updatedOrder : wo)),
    }));

    if (useCloudData) {
      const uploaderUid = currentUser?.uid || auth.currentUser?.uid || 'admin';
      const uploaderName = currentUser?.displayName || auth.currentUser?.displayName || 'Administrador';
      void (async () => {
        await upsertWorkOrderDoc(activeCompanyId, updatedOrder);
        if (attachment.documentId && attachment.dataUrl) {
          await uploadWorkOrderPdfDocument(
            activeCompanyId,
            order.id,
            attachment,
            uploaderUid,
            uploaderName
          );
        }
        if (
          previousSameKind?.documentId &&
          previousSameKind.documentId !== attachment.documentId
        ) {
          await deleteWorkOrderPdfDocument(
            activeCompanyId,
            order.id,
            previousSameKind.documentId
          );
        }
      })();
    }

    recordAudit(
      'agenda',
      attachment.kind === 'oc' ? 'PDF de OC adjuntado' : 'PDF de OT adjuntado',
      order.id,
      `${order.code} · Archivo ${attachment.fileName} adjuntado desde el Cuadro de Mando.`
    );
  };

  const handleUpdateWorkOrder = (updatedOrder: WorkOrder) => {
    const previousOrder = state.workOrders.find((wo) => wo.id === updatedOrder.id);
    const prevMedia = previousOrder?.emergencyBriefing?.media ?? [];
    const nextMedia = updatedOrder.emergencyBriefing?.media ?? [];
    const nextMediaDocIds = new Set(
      nextMedia.map((m) => m.mediaDocId || m.id)
    );
    const prevMediaDocIds = new Set(
      prevMedia.map((m) => m.mediaDocId || m.id)
    );

    for (const item of nextMedia) {
      if (item.dataUrl) {
        const key = item.mediaDocId || item.id;
        emergencyMediaDataUrlCacheRef.current[`${activeCompanyId}:${updatedOrder.id}:${key}`] =
          item.dataUrl;
      }
    }

    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => (wo.id === updatedOrder.id ? updatedOrder : wo)),
    }));
    if (!isOnline) {
      enqueueAndPersistOfflineTask({
        companyId: activeCompanyId,
        kind: 'work_order',
        entityId: updatedOrder.id,
        workOrderId: updatedOrder.id,
        label: `Actualizar OT ${updatedOrder.code}`,
        payload: updatedOrder,
      });
    } else if (useCloudData) {
      const uploaderUid = currentUser?.uid || auth.currentUser?.uid || 'admin';
      const uploaderName = currentUser?.displayName || auth.currentUser?.displayName || 'Administrador';
      void (async () => {
        try {
          await upsertWorkOrderDoc(activeCompanyId, updatedOrder);
          for (const item of nextMedia) {
            const docId = item.mediaDocId || item.id;
            if (item.mediaDocId && item.dataUrl && !prevMediaDocIds.has(docId)) {
              await uploadWorkOrderEmergencyMedia(
                activeCompanyId,
                updatedOrder.id,
                item,
                uploaderUid,
                uploaderName
              );
            }
          }
          for (const oldItem of prevMedia) {
            const oldDocId = oldItem.mediaDocId || oldItem.id;
            if (oldItem.mediaDocId && !nextMediaDocIds.has(oldDocId)) {
              await deleteWorkOrderEmergencyMedia(
                activeCompanyId,
                updatedOrder.id,
                oldItem.mediaDocId
              );
            }
          }
        } catch {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'work_order',
            entityId: updatedOrder.id,
            workOrderId: updatedOrder.id,
            label: `Actualizar OT ${updatedOrder.code}`,
            payload: updatedOrder,
          });
        }
      })();
    }
    recordAudit('operaciones', 'Actualización de orden', updatedOrder.id, `Orden ${updatedOrder.code} actualizada.`);
  };

  const handleDownloadPermitPdf = (order: WorkOrder) => {
    const site = state.sites.find((s) => s.id === order.siteId);
    const crew = state.crews.find((c) => c.id === order.assignedCrewId);
    const doc = createWorkPermitPdfDocument({
      companyName: activeCompany?.name ?? 'AC MONTELEC',
      order,
      site,
      crew,
    });
    const safePermit = order.permit.permitNumber.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    downloadPdfDocument(`permiso-${safePermit}-${order.code.toLowerCase()}.pdf`, doc);
  };

  const handleCreateWorkOrder = (order: WorkOrder) => {
    const crew = order.assignedCrewId
      ? state.crews.find((c) => c.id === order.assignedCrewId)
      : undefined;
    const prefix = activeCompany?.codePrefix || 'OT';
    const normalizedCode =
      prefix !== 'OT' && order.code.startsWith('OT-')
        ? `${prefix}-${order.code.slice(3)}`
        : order.code;
    const enriched: WorkOrder = {
      ...order,
      code: normalizedCode,
      assignedMemberUids:
        order.assignedMemberUids && order.assignedMemberUids.length > 0
          ? Array.from(new Set(order.assignedMemberUids.filter(Boolean)))
          : crew?.memberUids ?? [],
    };
    const numericFolio = order.otFolio ? parseInt(order.otFolio.replace(/\D/g, ''), 10) : NaN;
    const shouldBumpFolio =
      Number.isFinite(numericFolio) && numericFolio >= state.templateConfig.nextOtFolio;
    const nextTemplateConfig: CompanyTemplateConfig | null = shouldBumpFolio
      ? {
          ...state.templateConfig,
          nextOtFolio: numericFolio + 1,
          updatedAt: new Date().toISOString(),
        }
      : null;

    const initialAttachments = enriched.technicalClosure?.attachments ?? [];
    for (const att of initialAttachments) {
      if (att.dataUrl) {
        const docKey = att.documentId || att.id;
        pdfDataUrlCacheRef.current[`${activeCompanyId}:${enriched.id}:${docKey}`] = att.dataUrl;
      }
    }

    const initialEmergencyMedia = enriched.emergencyBriefing?.media ?? [];
    for (const media of initialEmergencyMedia) {
      if (media.dataUrl) {
        const mediaKey = media.mediaDocId || media.id;
        emergencyMediaDataUrlCacheRef.current[`${activeCompanyId}:${enriched.id}:${mediaKey}`] =
          media.dataUrl;
      }
    }

    setState((prev) => ({
      ...prev,
      workOrders: [enriched, ...prev.workOrders],
      templateConfig: nextTemplateConfig ?? prev.templateConfig,
    }));
    pushToast(
      `Actividad creada: ${enriched.otFolio ? `OT ${enriched.otFolio}` : enriched.code}`,
      'success'
    );
    if (useCloudData) {
      const uploaderUid = currentUser?.uid || auth.currentUser?.uid || 'admin';
      const uploaderName = currentUser?.displayName || auth.currentUser?.displayName || 'Administrador';
      void (async () => {
        await upsertWorkOrderDoc(activeCompanyId, enriched);
        for (const att of initialAttachments) {
          if (att.documentId && att.dataUrl) {
            await uploadWorkOrderPdfDocument(
              activeCompanyId,
              enriched.id,
              att,
              uploaderUid,
              uploaderName
            );
          }
        }
        for (const media of initialEmergencyMedia) {
          if (media.mediaDocId && media.dataUrl) {
            await uploadWorkOrderEmergencyMedia(
              activeCompanyId,
              enriched.id,
              media,
              uploaderUid,
              uploaderName
            );
          }
        }
      })();
      if (nextTemplateConfig) {
        void upsertTemplateConfigDoc(activeCompanyId, nextTemplateConfig);
      }
    }
    const attachedLabels = initialAttachments
      .map((a) => (a.kind === 'oc' ? 'PDF OC' : a.kind === 'orden_servicio' ? 'PDF OT' : a.kind))
      .join(' + ');
    recordAudit(
      'agenda',
      enriched.scheduledDate ? 'Nueva orden programada' : 'Nueva actividad creada (Por programar)',
      enriched.id,
      `${enriched.code} · ${enriched.title}${
        enriched.scheduledDate ? ` (${enriched.scheduledDate} ${enriched.scheduledTime})` : ' (Por programar)'
      }${attachedLabels ? ` · Adjuntos: ${attachedLabels}` : ''}.`
    );
  };

  const handleSaveFieldReport = (
    report: FieldExecutionRecord,
    markOrderCompleted: boolean
  ): FieldExecutionRecord => {
    const nowIso = new Date().toISOString();
    const numericFolio = parseInt(report.otFolio.replace(/\D/g, ''), 10);
    const shouldBumpFolio =
      Number.isFinite(numericFolio) && numericFolio >= state.templateConfig.nextOtFolio;
    const nextTemplateConfig: CompanyTemplateConfig | null = shouldBumpFolio
      ? {
          ...state.templateConfig,
          nextOtFolio: numericFolio + 1,
          updatedAt: nowIso,
        }
      : null;

    const targetOrderForCrew = state.workOrders.find((wo) => wo.id === report.workOrderId);
    const assignedCrew = targetOrderForCrew?.assignedCrewId
      ? state.crews.find((c) => c.id === targetOrderForCrew.assignedCrewId)
      : undefined;
    const partsSync = reconcileSparePartsFromFieldReport({
      spareParts: state.spareParts,
      report,
      order: targetOrderForCrew,
      crew: assignedCrew,
      referenceDateIso: REFERENCE_DATE_ISO,
    });
    const finalReport = partsSync.normalizedReport;

    const assetSync = syncAssetsFromFieldReport({
      assets: state.assets,
      report: finalReport,
      crew: assignedCrew,
      referenceDateIso: REFERENCE_DATE_ISO,
    });

    let updatedOrder: WorkOrder | null = null;
    setState((prev) => {
      const exists = prev.fieldReports.some((r) => r.id === finalReport.id);
      const nextReports = exists
        ? prev.fieldReports.map((r) => (r.id === finalReport.id ? finalReport : r))
        : [finalReport, ...prev.fieldReports];

      const nextOrders = prev.workOrders.map((wo) => {
        if (wo.id !== finalReport.workOrderId) return wo;
        updatedOrder = {
          ...wo,
          otFolio: finalReport.otFolio,
          purchaseOrderNumber: finalReport.purchaseOrderNumber || wo.purchaseOrderNumber,
          quoteNumber: finalReport.quoteNumber || wo.quoteNumber,
          partsCost:
            partsSync.nextOrderPartsCost !== null ? partsSync.nextOrderPartsCost : wo.partsCost,
          status: markOrderCompleted
            ? 'Completada'
            : wo.status === 'Pendiente'
            ? 'En Sitio'
            : wo.status,
          completedAt: markOrderCompleted ? nowIso : wo.completedAt,
        };
        return updatedOrder;
      });

      const syncedAssetMap = new Map(assetSync.changedAssets.map((a) => [a.id, a]));
      const nextAssets =
        syncedAssetMap.size > 0
          ? prev.assets.map((a) => syncedAssetMap.get(a.id) ?? a)
          : prev.assets;

      const syncedPartMap = new Map(partsSync.changedSpareParts.map((p) => [p.id, p]));
      const nextSpareParts =
        syncedPartMap.size > 0
          ? prev.spareParts.map((p) => syncedPartMap.get(p.id) ?? p)
          : prev.spareParts;

      const nextMovements =
        partsSync.movements.length > 0
          ? [...partsSync.movements, ...(prev.sparePartMovements ?? [])]
          : prev.sparePartMovements ?? [];

      return {
        ...prev,
        fieldReports: nextReports,
        workOrders: nextOrders,
        assets: nextAssets,
        spareParts: nextSpareParts,
        sparePartMovements: nextMovements,
        templateConfig: nextTemplateConfig ?? prev.templateConfig,
      };
    });

    if (!isOnline) {
      enqueueAndPersistOfflineTask({
        companyId: activeCompanyId,
        kind: 'field_report',
        entityId: finalReport.id,
        workOrderId: finalReport.workOrderId,
        label: `Planilla / OT N° ${finalReport.otFolio}`,
        payload: finalReport,
      });
      if (updatedOrder) {
        const orderToSync: WorkOrder = updatedOrder;
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'work_order',
          entityId: orderToSync.id,
          workOrderId: orderToSync.id,
          label: `Estado OT ${orderToSync.code}`,
          payload: orderToSync,
        });
      }
      for (const assetToSync of assetSync.changedAssets) {
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'site_asset',
          entityId: assetToSync.id,
          workOrderId: finalReport.workOrderId,
          label: `Ficha QR ${assetToSync.qrCode}`,
          payload: assetToSync,
        });
      }
      for (const partToSync of partsSync.changedSpareParts) {
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'spare_part',
          entityId: partToSync.id,
          workOrderId: finalReport.workOrderId,
          label: `Stock ${partToSync.sku}`,
          payload: partToSync,
        });
      }
    } else if (useCloudData) {
      void upsertFieldReportDoc(activeCompanyId, finalReport).catch(() => {
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'field_report',
          entityId: finalReport.id,
          workOrderId: finalReport.workOrderId,
          label: `Planilla / OT N° ${finalReport.otFolio}`,
          payload: finalReport,
        });
      });
      if (updatedOrder) {
        const orderToSync: WorkOrder = updatedOrder;
        void upsertWorkOrderDoc(activeCompanyId, orderToSync).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'work_order',
            entityId: orderToSync.id,
            workOrderId: orderToSync.id,
            label: `Estado OT ${orderToSync.code}`,
            payload: orderToSync,
          });
        });
      }
      for (const assetToSync of assetSync.changedAssets) {
        void upsertAssetDoc(activeCompanyId, assetToSync).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'site_asset',
            entityId: assetToSync.id,
            workOrderId: finalReport.workOrderId,
            label: `Ficha QR ${assetToSync.qrCode}`,
            payload: assetToSync,
          });
        });
      }
      for (const partToSync of partsSync.changedSpareParts) {
        void upsertSparePartDoc(activeCompanyId, partToSync).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'spare_part',
            entityId: partToSync.id,
            workOrderId: finalReport.workOrderId,
            label: `Stock ${partToSync.sku}`,
            payload: partToSync,
          });
        });
      }
      for (const mv of partsSync.movements) {
        void appendSparePartMovementDoc(activeCompanyId, mv);
      }
      if (nextTemplateConfig) {
        void upsertTemplateConfigDoc(activeCompanyId, nextTemplateConfig);
      }
    }

    const assetSyncNote =
      assetSync.changedAssets.length > 0
        ? ` · ${assetSync.changedAssets.length} ${
            assetSync.changedAssets.length === 1 ? 'ficha QR actualizada' : 'fichas QR actualizadas'
          }`
        : '';
    const partsSyncNote =
      partsSync.changedSpareParts.length > 0
        ? ` · ${partsSync.changedSpareParts.length} ${
            partsSync.changedSpareParts.length === 1
              ? 'repuesto actualizado en bodega'
              : 'repuestos actualizados en bodega'
          }`
        : '';

    recordAudit(
      'operaciones',
      markOrderCompleted ? 'Cierre técnico de planilla y OT' : 'Borrador de planilla/OT guardado',
      finalReport.workOrderId,
      `Folio OT N° ${finalReport.otFolio} · ${finalReport.sheets.length} ${
        finalReport.sheets.length === 1 ? 'planilla' : 'planillas'
      } (${finalReport.status})${assetSyncNote}${partsSyncNote}.`
    );

    return finalReport;
  };

  const handleGenerateCorrectiveOrderFromReport = (
    report: FieldExecutionRecord,
    sourceOrder?: WorkOrder
  ): WorkOrder | null => {
    const existingLinked =
      (report.linkedCorrectiveOrderId
        ? state.workOrders.find((w) => w.id === report.linkedCorrectiveOrderId)
        : undefined) ?? state.workOrders.find((w) => w.sourceReportId === report.id);

    if (existingLinked) {
      if (report.linkedCorrectiveOrderId !== existingLinked.id) {
        const patchedReport: FieldExecutionRecord = {
          ...report,
          linkedCorrectiveOrderId: existingLinked.id,
        };
        setState((prev) => ({
          ...prev,
          fieldReports: prev.fieldReports.map((r) => (r.id === report.id ? patchedReport : r)),
        }));
      }
      return existingLinked;
    }

    const resolvedSourceOrder =
      sourceOrder ?? state.workOrders.find((w) => w.id === report.workOrderId);
    const targetSite = state.sites.find((s) => s.id === report.siteId);
    const built = buildCorrectiveWorkOrderFromFindings({
      company: activeCompany,
      report,
      sourceOrder: resolvedSourceOrder,
      site: targetSite,
      assets: state.assets,
      templateConfig: state.templateConfig,
      existingOrders: state.workOrders,
      existingReports: state.fieldReports,
      referenceDateIso: REFERENCE_DATE_ISO,
    });
    if (!built) return null;

    const updatedReport: FieldExecutionRecord = {
      ...report,
      linkedCorrectiveOrderId: built.order.id,
      updatedAt: built.order.createdAt,
    };

    setState((prev) => ({
      ...prev,
      workOrders: [built.order, ...prev.workOrders],
      fieldReports: prev.fieldReports.map((r) => (r.id === report.id ? updatedReport : r)),
      templateConfig: built.nextTemplateConfig ?? prev.templateConfig,
    }));

    setPrintPreviewState((prev) =>
      prev && prev.report.id === report.id ? { ...prev, report: updatedReport } : prev
    );

    if (useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, built.order);
      void upsertFieldReportDoc(activeCompanyId, updatedReport);
      if (built.nextTemplateConfig) {
        void upsertTemplateConfigDoc(activeCompanyId, built.nextTemplateConfig);
      }
    }

    recordAudit(
      'operaciones',
      'OT correctiva generada desde hallazgos',
      built.order.id,
      `${built.order.code} creada automáticamente con ${built.findingsCount} hallazgos (✕/R) desde OT N° ${report.otFolio}.`
    );

    return built.order;
  };

  const handleQuickRegisterAssetFromField = (
    assetInput: Omit<SiteAsset, 'id' | 'qrCode' | 'barcode' | 'history'>
  ): SiteAsset => {
    const seq = String(state.assets.length + 1).padStart(3, '0');
    const prefix = activeCompany?.codePrefix || 'EQ';
    const newAsset: SiteAsset = {
      ...assetInput,
      id: `asset-${Date.now()}`,
      qrCode: `QR-${prefix}-${seq}`,
      barcode: `780${Date.now().toString().slice(-10)}`,
      history: [
        {
          id: `h-${Date.now()}`,
          date: REFERENCE_DATE_ISO,
          technician: currentUser?.displayName ?? 'Técnico de Terreno',
          summary: 'Alta rápida en primera visita desde planilla de mantención.',
          result: 'Aprobado',
        },
      ],
    };
    handleRegisterAsset(newAsset);
    return newAsset;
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

    if (useCloudData) {
      void upsertCrewDoc(activeCompanyId, crew);
      updatedUsers
        .filter((u) => memberUidSet.has(u.uid) || (!isNew && u.crewId === ''))
        .forEach((u) => void upsertUserProfileDoc(activeCompanyId, u, false));
    }

    recordAudit(
      'equipos',
      isNew ? 'Cuadrilla creada' : 'Cuadrilla actualizada',
      crew.id,
      `${crew.name} (${crew.members.join(', ')}) · Turno ${crew.shiftStart}–${crew.shiftEnd}.`
    );
  };

  const handleInviteUser = (invitation: UserInvitation) => {
    if (!currentUser || !perms.canManageUsers) return;
    const roleCheck = canAssignRole(effectiveRole, invitation.role);
    if (!roleCheck.allowed) return;
    const scopedInvitation: UserInvitation = {
      ...invitation,
      companyId: activeCompanyId,
    };
    setState((prev) => ({
      ...prev,
      invitations: [scopedInvitation, ...prev.invitations.filter((i) => i.id !== scopedInvitation.id)],
    }));
    if (useCloudData) {
      void upsertInvitationDoc(activeCompanyId, scopedInvitation, true);
    }
    recordAudit(
      'usuarios',
      'Invitación pre-asignada',
      scopedInvitation.id,
      `${scopedInvitation.displayName} (${scopedInvitation.email}) invitado como ${ROLE_LABELS[scopedInvitation.role]}.`
    );
  };

  const handleCreateStaffMember = async (
    input: CreateStaffMemberInput
  ): Promise<StaffActionResult> => {
    if (!currentUser || !perms.canManageUsers) {
      return { ok: false, message: 'No tienes permisos para registrar personal.' };
    }

    const roleCheck = canAssignRole(effectiveRole, input.role);
    if (!roleCheck.allowed) {
      return {
        ok: false,
        message: roleCheck.reason ?? 'No tienes permisos para asignar este rol.',
      };
    }

    const usernameCheck = validateUsername(input.username, state.users);
    if (!usernameCheck.valid) {
      return { ok: false, message: usernameCheck.reason ?? 'Nombre de usuario inválido.' };
    }

    const requiresPassword = input.authMethod !== 'google';
    let passwordHash: string | null = null;
    if (requiresPassword) {
      const pwdCheck = validatePasswordStrength(input.initialPassword);
      if (!pwdCheck.valid) {
        return { ok: false, message: pwdCheck.reason ?? 'Contraseña inicial inválida.' };
      }
      passwordHash = await hashPasswordPbkdf2(input.initialPassword);
    }

    let provisionedUid = `staff-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`;
    let authNote: string | undefined;

    if (useCloudData && requiresPassword && input.email) {
      const authRes = await provisionStaffEmailPasswordAuth(input.email, input.initialPassword);
      if (authRes.status === 'created' && authRes.firebaseUid) {
        provisionedUid = authRes.firebaseUid;
        authNote = authRes.message;
      } else {
        authNote = authRes.message;
      }
    } else if (!useCloudData && requiresPassword) {
      authNote =
        'Contraseña cifrada (PBKDF2-SHA256) generada para esta sesión. En entorno nube también se sincroniza con el almacén seguro de credenciales.';
    }

    const nowIso = new Date().toISOString();
    const newUser: UserProfile = {
      uid: provisionedUid,
      companyId: activeCompanyId,
      displayName: input.displayName.trim(),
      username: usernameCheck.normalized,
      rut: input.rut?.trim() || undefined,
      mutual: input.mutual?.trim() || undefined,
      jobTitle: input.jobTitle.trim() || ROLE_LABELS[input.role],
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      role: input.role,
      status: input.status,
      isPermanentCreator: false,
      crewId: input.role === 'operario' ? input.crewId : '',
      specialties: input.role === 'operario' ? ['Puerta de Emergencia', 'Cortina Metálica'] : [],
      shiftStart: input.shiftStart || '08:00',
      shiftEnd: input.shiftEnd || '18:00',
      authMethod: input.authMethod,
      hasPasswordConfigured: Boolean(passwordHash),
      mustChangePassword: Boolean(passwordHash && input.mustChangePassword),
      passwordUpdatedAt: passwordHash ? nowIso : undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const assignedCrew =
      newUser.role === 'operario' && newUser.crewId
        ? state.crews.find((c) => c.id === newUser.crewId)
        : undefined;
    const updatedCrew: CrewTeam | null = assignedCrew
      ? {
          ...assignedCrew,
          memberUids: Array.from(new Set([...(assignedCrew.memberUids ?? []), newUser.uid])),
          members: Array.from(new Set([...assignedCrew.members, newUser.displayName])),
        }
      : null;

    setState((prev) => ({
      ...prev,
      users: [newUser, ...prev.users],
      crews: updatedCrew
        ? prev.crews.map((c) => (c.id === updatedCrew.id ? updatedCrew : c))
        : prev.crews,
    }));

    if (useCloudData) {
      void upsertUserProfileDoc(activeCompanyId, newUser, true);
      if (newUser.email) {
        void upsertStaffPrivateContactDoc(newUser.uid, newUser.email, newUser.phone);
        void ensureUserEmailInvitation(activeCompanyId, newUser, currentUser.uid, currentUser.role);
      }
      if (updatedCrew) {
        void upsertCrewDoc(activeCompanyId, updatedCrew);
      }
      if (passwordHash) {
        const credRecord: StaffCredentialRecord = {
          uid: newUser.uid,
          username: usernameCheck.normalized,
          email: newUser.email ?? '',
          passwordHash,
          mustChangePassword: input.mustChangePassword,
          updatedByUid: currentUser.uid,
          updatedByName: currentUser.displayName,
          updatedAt: nowIso,
        };
        void upsertStaffCredentialDoc(activeCompanyId, credRecord);
      }
    }

    recordAudit(
      'usuarios',
      'Miembro registrado en planilla',
      newUser.uid,
      `${newUser.displayName} (@${usernameCheck.normalized}) registrado como ${ROLE_LABELS[newUser.role]}${
        passwordHash ? ' con credencial cifrada.' : ' con acceso Google.'
      }`
    );

    return {
      ok: true,
      message: `${newUser.displayName} (@${usernameCheck.normalized}) añadido a la planilla correctamente.`,
      authNote,
      tempCredentials: passwordHash
        ? {
            displayName: newUser.displayName,
            username: usernameCheck.normalized,
            email: newUser.email ?? '',
            password: input.initialPassword,
          }
        : undefined,
    };
  };

  const handleUpdateUserProfile = (
    uid: string,
    updates: UpdateStaffMemberInput
  ): { ok: boolean; message: string } => {
    const target = state.users.find((u) => u.uid === uid);
    if (!target) return { ok: false, message: 'Usuario no encontrado.' };
    const check = canModifyUserRole(effectiveRole, target, updates.role, updates.status);
    if (!check.allowed) {
      return { ok: false, message: check.reason ?? 'Sin permisos.' };
    }

    let nextUsername = target.username;
    if (updates.username !== undefined) {
      const usernameCheck = validateUsername(updates.username, state.users, uid);
      if (!usernameCheck.valid) {
        return { ok: false, message: usernameCheck.reason ?? 'Usuario inválido.' };
      }
      nextUsername = usernameCheck.normalized;
    }

    const nextFixedInventory =
      updates.fixedInventory !== undefined
        ? sanitizeFixedInventoryItems(updates.fixedInventory)
        : target.fixedInventory;

    const updatedUser: UserProfile = {
      ...target,
      displayName: updates.displayName?.trim() || target.displayName,
      username: nextUsername,
      rut: updates.rut !== undefined ? updates.rut.trim() : target.rut,
      mutual: updates.mutual !== undefined ? updates.mutual.trim() : target.mutual,
      jobTitle: updates.jobTitle !== undefined ? updates.jobTitle.trim() : target.jobTitle,
      email: updates.email !== undefined ? updates.email.trim().toLowerCase() : target.email,
      phone: updates.phone !== undefined ? updates.phone.trim() : target.phone,
      role: updates.role,
      status: updates.status,
      crewId: updates.role === 'operario' ? updates.crewId : '',
      shiftStart: updates.shiftStart,
      shiftEnd: updates.shiftEnd,
      fixedInventory: nextFixedInventory,
      authMethod: updates.authMethod ?? target.authMethod,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === uid ? updatedUser : u)),
    }));
    if (useCloudData) {
      void upsertUserProfileDoc(activeCompanyId, updatedUser, false);
      if (updatedUser.email && (updates.email !== undefined || updates.phone !== undefined)) {
        void upsertStaffPrivateContactDoc(updatedUser.uid, updatedUser.email, updatedUser.phone);
      }
      if (updatedUser.email && currentUser) {
        void ensureUserEmailInvitation(activeCompanyId, updatedUser, currentUser.uid, currentUser.role);
      }
    }
    recordAudit(
      'usuarios',
      updates.fixedInventory !== undefined
        ? 'Inventario fijo actualizado'
        : 'Perfil de personal actualizado',
      uid,
      updates.fixedInventory !== undefined
        ? `${updatedUser.displayName}: ${nextFixedInventory?.length ?? 0} ítems asignados en su inventario fijo.`
        : `${updatedUser.displayName} (@${updatedUser.username ?? suggestUsername(updatedUser.displayName, updatedUser.email)}) -> Rol: ${ROLE_LABELS[updatedUser.role]}, Estado: ${updatedUser.status}.`
    );
    return { ok: true, message: `Perfil de ${updatedUser.displayName} actualizado correctamente.` };
  };

  const handleResetStaffPassword = async (
    uid: string,
    input: ResetStaffPasswordInput
  ): Promise<StaffActionResult> => {
    if (!currentUser || !perms.canManageUsers) {
      return { ok: false, message: 'No tienes permisos para gestionar contraseñas.' };
    }
    const target = state.users.find((u) => u.uid === uid);
    if (!target) return { ok: false, message: 'Miembro no encontrado en la planilla.' };

    const check = canModifyUserRole(effectiveRole, target, target.role, target.status);
    if (!check.allowed || (effectiveRole === 'admin' && target.role === 'admin')) {
      return {
        ok: false,
        message: check.reason ?? 'No puedes rotar la contraseña de este perfil por jerarquía de roles.',
      };
    }

    const pwdCheck = validatePasswordStrength(input.newPassword);
    if (!pwdCheck.valid) {
      return { ok: false, message: pwdCheck.reason ?? 'La contraseña no cumple la política mínima.' };
    }

    const passwordHash = await hashPasswordPbkdf2(input.newPassword);
    const nowIso = new Date().toISOString();
    const resolvedUsername =
      target.username || suggestUsername(target.displayName, target.email);
    const nextAuthMethod =
      input.authMethod ?? (target.authMethod === 'usuario_clave' ? 'usuario_clave' : 'google_y_clave');

    const updatedUser: UserProfile = {
      ...target,
      username: resolvedUsername,
      authMethod: nextAuthMethod,
      hasPasswordConfigured: true,
      mustChangePassword: input.mustChangePassword,
      passwordUpdatedAt: nowIso,
      updatedAt: nowIso,
    };

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => (u.uid === uid ? updatedUser : u)),
    }));

    let authNote: string | undefined;
    if (useCloudData) {
      void upsertUserProfileDoc(activeCompanyId, updatedUser, false);
      const credRecord: StaffCredentialRecord = {
        uid: updatedUser.uid,
        username: resolvedUsername,
        email: updatedUser.email ?? '',
        passwordHash,
        mustChangePassword: input.mustChangePassword,
        updatedByUid: currentUser.uid,
        updatedByName: currentUser.displayName,
        updatedAt: nowIso,
      };
      void upsertStaffCredentialDoc(activeCompanyId, credRecord);
      if (updatedUser.email) {
        authNote =
          'Hash PBKDF2-SHA256 actualizado en la bóveda de credenciales. Si el colaborador ya tiene cuenta activa de correo/contraseña en Firebase Auth, usa también "Enviar enlace por correo" para sincronizar su acceso.';
      }
    }

    recordAudit(
      'usuarios',
      'Contraseña actualizada',
      uid,
      `Nueva credencial cifrada emitida para ${updatedUser.displayName} (@${resolvedUsername}).`
    );

    return {
      ok: true,
      message: `Contraseña cifrada actualizada para ${updatedUser.displayName}.`,
      authNote,
      tempCredentials: {
        displayName: updatedUser.displayName,
        username: resolvedUsername,
        email: updatedUser.email ?? '',
        password: input.newPassword,
      },
    };
  };

  const handleSendStaffPasswordResetEmail = async (
    uid: string
  ): Promise<{ ok: boolean; message: string }> => {
    if (!currentUser || !perms.canManageUsers) {
      return { ok: false, message: 'No tienes permisos para enviar enlaces de restablecimiento.' };
    }
    const target = state.users.find((u) => u.uid === uid);
    if (!target || !target.email) {
      return { ok: false, message: 'Este colaborador no tiene un correo electrónico configurado.' };
    }

    if (useCloudData) {
      const res = await triggerStaffPasswordResetEmail(target.email);
      if (res.ok) {
        recordAudit(
          'usuarios',
          'Enlace de recuperación enviado',
          uid,
          `Correo de restablecimiento enviado a ${target.displayName} (${target.email}).`
        );
      }
      return res;
    }

    recordAudit(
      'usuarios',
      'Enlace de recuperación simulado',
      uid,
      `Solicitud de restablecimiento registrada para ${target.displayName} (${target.email}).`
    );
    return {
      ok: true,
      message: `Solicitud de restablecimiento registrada para ${target.email}. En sesión nube se enviará el correo oficial de Firebase Auth.`,
    };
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

    if (useCloudData) {
      void upsertApprovalDoc(activeCompanyId, updatedReq, false);
      if (updatedWorkOrder) void upsertWorkOrderDoc(activeCompanyId, updatedWorkOrder);
      if (updatedExpense) void upsertExpenseDoc(activeCompanyId, updatedExpense, currentUser.uid);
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

    if (!isOnline) {
      enqueueAndPersistOfflineTask({
        companyId: activeCompanyId,
        kind: 'attendance_log',
        entityId: log.id,
        workOrderId: params.workOrder.id,
        label: `Fichaje llegada ${params.workOrder.code}`,
        payload: log,
      });
      if (updatedOrder) {
        const orderToSync: WorkOrder = updatedOrder;
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'work_order',
          entityId: orderToSync.id,
          workOrderId: orderToSync.id,
          label: `Estado ${orderToSync.code}`,
          payload: orderToSync,
        });
      }
    } else if (useCloudData) {
      void upsertAttendanceDoc(activeCompanyId, log, true).catch(() => {
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'attendance_log',
          entityId: log.id,
          workOrderId: params.workOrder.id,
          label: `Fichaje llegada ${params.workOrder.code}`,
          payload: log,
        });
      });
      if (updatedOrder) {
        const orderToSync: WorkOrder = updatedOrder;
        void upsertWorkOrderDoc(activeCompanyId, orderToSync).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'work_order',
            entityId: orderToSync.id,
            workOrderId: orderToSync.id,
            label: `Estado ${orderToSync.code}`,
            payload: orderToSync,
          });
        });
      }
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
    completeOrderId?: string,
    pendingToolsCount?: number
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

    if (!isOnline) {
      if (updatedLog) {
        const logToSync: AttendanceLog = updatedLog;
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'attendance_log',
          entityId: logToSync.id,
          workOrderId: completeOrderId ?? logToSync.workOrderId,
          label: `Fichaje salida ${checkOutTime}`,
          payload: logToSync,
        });
      }
      if (updatedOrder) {
        const orderToSync: WorkOrder = updatedOrder;
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'work_order',
          entityId: orderToSync.id,
          workOrderId: orderToSync.id,
          label: `Cierre ${orderToSync.code}`,
          payload: orderToSync,
        });
      }
    } else if (useCloudData) {
      if (updatedLog) {
        const logToSync: AttendanceLog = updatedLog;
        void upsertAttendanceDoc(activeCompanyId, logToSync, false).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'attendance_log',
            entityId: logToSync.id,
            workOrderId: completeOrderId ?? logToSync.workOrderId,
            label: `Fichaje salida ${checkOutTime}`,
            payload: logToSync,
          });
        });
      }
      if (updatedOrder) {
        const orderToSync: WorkOrder = updatedOrder;
        void upsertWorkOrderDoc(activeCompanyId, orderToSync).catch(() => {
          enqueueAndPersistOfflineTask({
            companyId: activeCompanyId,
            kind: 'work_order',
            entityId: orderToSync.id,
            workOrderId: orderToSync.id,
            label: `Cierre ${orderToSync.code}`,
            payload: orderToSync,
          });
        });
      }
    }

    recordAudit(
      'asistencia',
      'Fichaje de salida',
      completeOrderId ?? logId,
      pendingToolsCount && pendingToolsCount > 0
        ? `Salida registrada a las ${checkOutTime} con constancia de ${pendingToolsCount} herramientas pendientes de retorno al taller.`
        : `Salida registrada a las ${checkOutTime}.`
    );
  };

  const handleSubmitFieldExpense = (params: {
    description: string;
    category: ExpenseCategory;
    amount: number;
    receiptRef: string;
    siteId?: string;
    workOrderId?: string;
  }) => {
    const actor = effectiveOperarioProfile ?? currentUser;
    if (!actor) return;

    const linkedOrder = params.workOrderId
      ? state.workOrders.find((wo) => wo.id === params.workOrderId)
      : undefined;

    const expenseId = `exp-${Date.now()}`;
    const newExpense: ExpenseRecord = {
      id: expenseId,
      date: REFERENCE_DATE_ISO,
      category: params.category,
      description: params.description,
      crewId: effectiveOperarioCrew?.id ?? actor.crewId,
      siteId: linkedOrder?.siteId ?? params.siteId,
      workOrderId: linkedOrder?.id,
      amount: params.amount,
      receiptRef: params.receiptRef,
      submittedByUid: actor.uid,
      approvalStatus: 'pendiente',
    };

    const approvalReq: ApprovalRequest = {
      id: `apr-${Date.now()}`,
      kind: 'gasto',
      title: `Gasto ${params.category}${linkedOrder ? ` (${linkedOrder.code})` : ''}: ${params.description}`,
      summary: `Comprobante ${params.receiptRef} reportado desde campo por ${actor.displayName}${linkedOrder ? ` · Imputado a ${linkedOrder.code}` : ''}.`,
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

    if (!isOnline) {
      enqueueAndPersistOfflineTask({
        companyId: activeCompanyId,
        kind: 'field_expense',
        entityId: newExpense.id,
        label: `Gasto ${params.category}`,
        payload: newExpense,
      });
    } else if (useCloudData) {
      void upsertExpenseDoc(activeCompanyId, newExpense, actor.uid).catch(() => {
        enqueueAndPersistOfflineTask({
          companyId: activeCompanyId,
          kind: 'field_expense',
          entityId: newExpense.id,
          label: `Gasto ${params.category}`,
          payload: newExpense,
        });
      });
      void upsertApprovalDoc(activeCompanyId, approvalReq, true);
    }

    recordAudit(
      'aprobaciones',
      'Gasto enviado a revisión',
      expenseId,
      `${actor.displayName} reportó $${params.amount.toFixed(2)} (${params.category}).`
    );
  };

  // ─── Clients, Branches, Templates, Map, Assets, Tools & Finance Handlers ─
  const handleSaveClient = (client: ClientAccount, isNew: boolean) => {
    setState((prev) => ({
      ...prev,
      clients: isNew
        ? [...prev.clients, client]
        : prev.clients.map((c) => (c.id === client.id ? client : c)),
    }));
    if (useCloudData) void upsertClientDoc(activeCompanyId, client);
    recordAudit(
      'clientes',
      isNew ? 'Cliente mandante creado' : 'Cliente mandante actualizado',
      client.id,
      `${client.name} (${client.code}) · Nómina ${client.accessLeadDays} días antes.`
    );
  };

  const handleSaveSite = (site: SiteLocation, isNew: boolean) => {
    setState((prev) => ({
      ...prev,
      sites: isNew ? [...prev.sites, site] : prev.sites.map((s) => (s.id === site.id ? site : s)),
    }));
    if (useCloudData) void upsertSiteDoc(activeCompanyId, site);
    recordAudit(
      'clientes',
      isNew ? 'Sucursal registrada' : 'Sucursal actualizada',
      site.id,
      `${site.name} (${site.storeCode ?? site.code}) · ${site.address}.`
    );
  };

  const handleUpdateSiteAddress = (siteId: string, newAddress: string) => {
    const cleaned = newAddress.trim().slice(0, 240);
    if (!cleaned) return;
    const targetSite = state.sites.find((s) => s.id === siteId);
    if (!targetSite) return;
    handleSaveSite({ ...targetSite, address: cleaned }, false);
  };

  const handleUpdateTemplateConfig = (nextConfig: CompanyTemplateConfig, summary: string) => {
    setState((prev) => ({ ...prev, templateConfig: nextConfig }));
    if (useCloudData) void upsertTemplateConfigDoc(activeCompanyId, nextConfig);
    recordAudit('plantillas', 'Plantilla / OT actualizada', 'templates', summary);
  };

  const handleAddCustomCategory = (
    rawLabel: string
  ): { ok: boolean; category?: string; reason?: string } => {
    if (!perms.canManageUsers) {
      return {
        ok: false,
        reason: 'Solo administradores pueden agregar nuevas operaciones al catálogo.',
      };
    }
    const res = addCustomOperationCategory(state.templateConfig, rawLabel);
    if (!res.ok) return { ok: false, reason: res.reason };
    handleUpdateTemplateConfig(
      res.config,
      `Operación / especialidad "${res.category}" añadida por administración.`
    );
    return { ok: true, category: res.category };
  };

  const handleMarkAccessRosterSent = (orderId: string) => {
    if (!currentUser) return;
    const nowIso = new Date().toISOString();
    let updatedOrder: WorkOrder | null = null;
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== orderId) return wo;
        updatedOrder = {
          ...wo,
          accessRosterSentAt: nowIso,
          accessRosterSentBy: currentUser.displayName,
        };
        return updatedOrder;
      }),
    }));
    if (updatedOrder && useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, updatedOrder);
    }
    recordAudit(
      'agenda',
      'Nómina de acceso enviada',
      orderId,
      `Nómina con RUT de técnicos marcada como enviada por ${currentUser.displayName}.`
    );
  };

  const handleAddSite = (site: SiteLocation) => {
    handleSaveSite(site, true);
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
    if (updated && useCloudData) void upsertCrewDoc(activeCompanyId, updated);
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
    if (updated && useCloudData) void upsertAssetDoc(activeCompanyId, updated);
  };

  const handleCreateOrderFromAsset = (asset: SiteAsset) => {
    const site = state.sites.find((s) => s.id === asset.siteId);
    const nextNum = 106 + state.workOrders.length;
    const prefix = activeCompany?.codePrefix || 'OT';
    const newOrder: WorkOrder = {
      id: `wo-${Date.now()}`,
      code: `${prefix}-2026-${nextNum}`,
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
      laborCost: activeCompany?.currency === 'CLP' ? 185000 : 220,
      partsCost: 0,
    };
    handleCreateWorkOrder(newOrder);
  };

  const handleRegisterAsset = (asset: SiteAsset) => {
    setState((prev) => ({ ...prev, assets: [asset, ...prev.assets] }));
    if (useCloudData) void upsertAssetDoc(activeCompanyId, asset);
    recordAudit(
      'operaciones',
      'Equipo QR registrado',
      asset.id,
      `${asset.name} (${asset.qrCode}) dado de alta en catálogo.`
    );
  };

  const handleUpdateAsset = (asset: SiteAsset) => {
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((a) => (a.id === asset.id ? asset : a)),
    }));
    if (useCloudData) void upsertAssetDoc(activeCompanyId, asset);
    recordAudit(
      'operaciones',
      'Ficha técnica actualizada',
      asset.id,
      `Especificaciones actualizadas para ${asset.name} (${asset.qrCode}).`
    );
  };

  const handleToolQrTransition = (params: ToolTransitionParams): { ok: boolean; message: string } => {
    const result = processToolQrTransition(state.tools, params);
    if (result.error || !result.matchedTool) {
      return { ok: false, message: result.error ?? 'Error al procesar código QR.' };
    }
    setState((prev) => ({ ...prev, tools: result.updatedTools }));
    if (useCloudData) {
      const updatedTool = result.updatedTools.find((t) => t.id === result.matchedTool!.id);
      if (updatedTool) void upsertToolDoc(activeCompanyId, updatedTool);
    }
    const actionLabel =
      params.mode === 'checkin'
        ? `Retorno al taller confirmado para ${result.matchedTool.qrCode} (${result.matchedTool.name}).`
        : `Salida a obra registrada para ${result.matchedTool.qrCode} → ${params.crewName}.`;
    return { ok: true, message: actionLabel };
  };

  const handleReturnToolToWorkshop = (
    tool: WorkshopTool,
    condition: WorkshopTool['lastCondition'] = 'Óptimo',
    notes?: string
  ): { ok: boolean; message: string } => {
    const actor = effectiveOperarioProfile ?? currentUser;
    const crewName =
      effectiveOperarioCrew?.name ??
      state.crews.find((c) => c.id === tool.assignedCrewId)?.name ??
      actor?.displayName ??
      'Cuadrilla en terreno';

    const res = handleToolQrTransition({
      qrCode: tool.qrCode,
      mode: 'checkin',
      timestampIso: new Date().toISOString(),
      crewId: effectiveOperarioCrew?.id ?? tool.assignedCrewId ?? undefined,
      crewName,
      siteName: 'Taller Central',
      condition,
      notes,
    });
    if (res.ok) {
      recordAudit(
        'operaciones',
        'Retorno de herramienta desde terreno',
        tool.id,
        `${actor?.displayName ?? crewName} confirmó retorno al taller de ${tool.qrCode} (${tool.name}) en estado ${condition}.`
      );
    }
    return res;
  };

  const handleReportFixedInventoryIssue = (item: FixedInventoryItem, note: string) => {
    const actor = effectiveOperarioProfile ?? currentUser;
    if (!actor) return;

    const approvalReq: ApprovalRequest = {
      id: `apr-fix-${Date.now()}`,
      kind: 'permiso',
      title: `Novedad kit fijo: ${item.name}${item.code ? ` (${item.code})` : ''}`,
      summary: `${actor.displayName} reportó novedad en su inventario fijo: ${note}`,
      targetId: item.id,
      amount: 0,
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
      approvalRequests: [approvalReq, ...prev.approvalRequests],
    }));
    if (useCloudData) void upsertApprovalDoc(activeCompanyId, approvalReq, true);
    recordAudit(
      'usuarios',
      'Novedad reportada en inventario fijo',
      item.id,
      `${actor.displayName} reportó novedad sobre "${item.name}": ${note}`
    );
  };

  const handleAddTool = (tool: WorkshopTool) => {
    setState((prev) => ({ ...prev, tools: [tool, ...prev.tools] }));
    if (useCloudData) void upsertToolDoc(activeCompanyId, tool);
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
    if (updated && useCloudData) void upsertInvoiceDoc(activeCompanyId, updated);
    recordAudit('finanzas', 'Estado de factura actualizado', invoiceId, `Factura marcada como ${status}.`);
  };

  const handleCreateInvoice = (invoice: InvoiceRecord) => {
    setState((prev) => ({ ...prev, invoices: [invoice, ...prev.invoices] }));
    if (useCloudData) void upsertInvoiceDoc(activeCompanyId, invoice);
    recordAudit('finanzas', 'Factura emitida', invoice.id, `${invoice.number} · ${invoice.clientName}.`);
  };

  const handleSaveWorkOrderClosure = (updatedOrder: WorkOrder, auditSummary: string) => {
    const reconciledOrder = reconcileAutoSuggestedOtOnClosure(updatedOrder);
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => (wo.id === reconciledOrder.id ? reconciledOrder : wo)),
    }));
    if (useCloudData) {
      void upsertWorkOrderDoc(activeCompanyId, reconciledOrder);
    }
    recordAudit('finanzas', 'Cierre Técnico / OC actualizado', reconciledOrder.id, auditSummary);
  };

  const handleCreateInvoiceFromClosure = (order: WorkOrder) => {
    const existing = state.invoices.find((inv) => inv.workOrderId === order.id);
    if (existing) return;
    const site = state.sites.find((s) => s.id === order.siteId);
    const client = site?.clientId ? state.clients.find((c) => c.id === site.clientId) : undefined;
    const linkedReport = state.fieldReports.find((r) => r.workOrderId === order.id);
    const currency = activeCompany?.currency ?? 'CLP';
    const taxRate = getDefaultTaxRateForCurrency(currency);
    const prefix = activeCompany?.codePrefix || 'ACM';
    const ocRef = normalizeOcReference(order.purchaseOrderNumber);
    const items = buildClosureInvoiceItems(order, linkedReport);

    const invoice: InvoiceRecord = {
      id: `inv-${Date.now()}`,
      number: `FAC-${prefix}-2026-0${937 + state.invoices.length}`,
      workOrderId: order.id,
      siteId: order.siteId,
      clientName: client
        ? `${client.name} / ${site?.name ?? ''}`
        : (site?.name ?? 'Cliente Mandante'),
      issueDate: REFERENCE_DATE_ISO,
      dueDate: '2027-01-02',
      status: 'Emitida',
      taxRate,
      purchaseOrderNumber: ocRef || undefined,
      quoteNumber: order.quoteNumber || undefined,
      otFolio: order.otFolio || undefined,
      items,
    };

    handleCreateInvoice(invoice);
  };

  const handleAddExpense = (expense: ExpenseRecord) => {
    const enriched: ExpenseRecord = {
      ...expense,
      submittedByUid: currentUser?.uid ?? '',
      approvalStatus: 'aprobado',
    };
    setState((prev) => ({ ...prev, expenses: [enriched, ...prev.expenses] }));
    if (useCloudData && currentUser) void upsertExpenseDoc(activeCompanyId, enriched, currentUser.uid);
  };

  const handleAdjustPartStock = (partId: string, delta: number) => {
    const targetPart = state.spareParts.find((p) => p.id === partId);
    if (!targetPart) return;
    const nextQty = Math.max(0, targetPart.quantity + delta);
    const actualDelta = nextQty - targetPart.quantity;
    if (actualDelta === 0) return;

    const updated: SparePartItem = { ...targetPart, quantity: nextQty };
    const nowIso = new Date().toISOString();
    const movement: SparePartMovement = {
      id: `mov-adj-${partId}-${Date.now()}`,
      sparePartId: targetPart.id,
      sku: targetPart.sku,
      partName: targetPart.name,
      type: 'ajuste_manual',
      quantityDelta: actualDelta,
      resultingStock: nextQty,
      unitCost: targetPart.unitCost,
      date: nowIso.split('T')[0],
      timestamp: nowIso,
      technicianName: currentUser?.displayName || 'Supervisor',
      notes:
        actualDelta > 0
          ? `Ajuste manual de entrada (+${actualDelta} un.) en bodega`
          : `Ajuste manual de salida (${actualDelta} un.) en bodega`,
    };

    setState((prev) => ({
      ...prev,
      spareParts: prev.spareParts.map((p) => (p.id === partId ? updated : p)),
      sparePartMovements: [movement, ...(prev.sparePartMovements ?? [])],
    }));
    if (useCloudData) {
      void upsertSparePartDoc(activeCompanyId, updated);
      void appendSparePartMovementDoc(activeCompanyId, movement);
    }
  };

  const handleAddSparePart = (part: SparePartItem) => {
    const nowIso = new Date().toISOString();
    const initialMovement: SparePartMovement | null =
      part.quantity > 0
        ? {
            id: `mov-init-${part.id}-${Date.now()}`,
            sparePartId: part.id,
            sku: part.sku,
            partName: part.name,
            type: 'ajuste_manual',
            quantityDelta: part.quantity,
            resultingStock: part.quantity,
            unitCost: part.unitCost,
            date: nowIso.split('T')[0],
            timestamp: nowIso,
            technicianName: currentUser?.displayName || 'Supervisor',
            notes: `Stock inicial registrado para SKU ${part.sku}`,
          }
        : null;

    setState((prev) => ({
      ...prev,
      spareParts: [part, ...prev.spareParts],
      sparePartMovements: initialMovement
        ? [initialMovement, ...(prev.sparePartMovements ?? [])]
        : prev.sparePartMovements ?? [],
    }));
    if (useCloudData) {
      void upsertSparePartDoc(activeCompanyId, part);
      if (initialMovement) void appendSparePartMovementDoc(activeCompanyId, initialMovement);
    }
  };

  const handleCreateLowStockPurchaseOrder = (): { ok: boolean; message: string } => {
    const po = createLowStockPurchaseOrder(
      activeCompanyId,
      state.spareParts,
      state.purchaseOrders.length
    );
    if (!po) {
      return {
        ok: false,
        message: 'No hay repuestos bajo stock mínimo en este momento para generar una orden de compra.',
      };
    }
    const updatedPos = [po, ...state.purchaseOrders];
    setState((prev) => ({ ...prev, purchaseOrders: updatedPos }));
    if (useCloudData) void upsertPurchaseOrderDoc(activeCompanyId, po);
    recordAudit(
      'finanzas',
      'OC de reposición emitida',
      po.id,
      `${po.poNumber} generada por ${po.items.length} ítem(s) en stock crítico.`
    );
    return {
      ok: true,
      message: `Orden de compra ${po.poNumber} emitida con ${po.items.length} ítem(s) bajo mínimo.`,
    };
  };

  const handleReceivePurchaseOrder = (poId: string): { ok: boolean; message: string } => {
    const po = state.purchaseOrders.find((p) => p.id === poId);
    if (!po || po.status !== 'emitida') {
      return { ok: false, message: 'Esta orden de compra ya fue procesada.' };
    }
    const userName = currentUser?.displayName || 'Supervisor';
    const { updatedParts, updatedPo, movements } = receivePurchaseOrder(
      po,
      state.spareParts,
      userName
    );
    const updatedPos = state.purchaseOrders.map((p) => (p.id === poId ? updatedPo : p));
    setState((prev) => ({
      ...prev,
      spareParts: updatedParts,
      purchaseOrders: updatedPos,
      sparePartMovements: [...movements, ...(prev.sparePartMovements ?? [])],
    }));
    if (useCloudData) {
      void upsertPurchaseOrderDoc(activeCompanyId, updatedPo);
      const affectedIds = new Set(po.items.map((item) => item.sparePartId));
      updatedParts
        .filter((part) => affectedIds.has(part.id))
        .forEach((part) => void upsertSparePartDoc(activeCompanyId, part));
      movements.forEach((mv) => void appendSparePartMovementDoc(activeCompanyId, mv));
    }
    recordAudit(
      'finanzas',
      'OC recibida en bodega',
      po.id,
      `${po.poNumber} recibida por ${userName}. Stock actualizado en bodega.`
    );
    return {
      ok: true,
      message: `${po.poNumber} recibida e ingresada a bodega (${po.items.length} ítem(s) actualizados).`,
    };
  };

  const handleCancelPurchaseOrder = (poId: string): { ok: boolean; message: string } => {
    const po = state.purchaseOrders.find((p) => p.id === poId);
    if (!po || po.status !== 'emitida') {
      return { ok: false, message: 'Solo se pueden anular órdenes emitidas.' };
    }
    const cancelled: PurchaseOrderRecord = {
      ...po,
      status: 'cancelada',
    };
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.map((p) => (p.id === poId ? cancelled : p)),
    }));
    if (useCloudData) void upsertPurchaseOrderDoc(activeCompanyId, cancelled);
    recordAudit('finanzas', 'OC anulada', po.id, `${po.poNumber} marcada como cancelada.`);
    return { ok: true, message: `Orden de compra ${po.poNumber} anulada.` };
  };

  const handleBatchSchedulePreventives = (
    onlyOverdue = false
  ): { count: number; message: string } => {
    const allCandidates = findPreventiveSchedulingCandidates(
      state.assets,
      state.sites,
      state.workOrders,
      state.clients,
      REFERENCE_DATE_ISO
    );
    const selectedCandidates = onlyOverdue
      ? allCandidates.filter((c) => c.status === 'Vencido')
      : allCandidates;

    if (selectedCandidates.length === 0) {
      return {
        count: 0,
        message: 'Todos los equipos vencidos o próximos ya cuentan con una orden preventiva activa.',
      };
    }

    const batch = buildPreventiveWorkOrdersBatch({
      candidates: selectedCandidates,
      codePrefix: activeCompany?.codePrefix || 'OT',
      currentNextOtFolio: state.templateConfig.nextOtFolio,
      existingWorkOrders: state.workOrders,
      existingFieldReports: state.fieldReports,
      scheduledDate: REFERENCE_DATE_ISO,
      defaultLaborCost: activeCompany?.currency === 'CLP' ? 185000 : 220,
    });

    if (batch.newOrders.length === 0) {
      return {
        count: 0,
        message: 'No fue necesario generar nuevas órdenes preventivas.',
      };
    }

    const nextTemplateConfig: CompanyTemplateConfig = {
      ...state.templateConfig,
      nextOtFolio: batch.nextOtFolio,
      updatedAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      workOrders: [...batch.newOrders, ...prev.workOrders],
      templateConfig: nextTemplateConfig,
    }));

    if (useCloudData) {
      batch.newOrders.forEach((order) => void upsertWorkOrderDoc(activeCompanyId, order));
      void upsertTemplateConfigDoc(activeCompanyId, nextTemplateConfig);
    }

    recordAudit(
      'agenda',
      'Programación preventiva masiva',
      activeCompanyId,
      `${batch.newOrders.length} OT(s) preventiva(s) generadas automáticamente por alerta de vencimiento.`
    );

    return {
      count: batch.newOrders.length,
      message: `${batch.newOrders.length} orden(es) preventiva(s) programada(s) y listas para asignar cuadrilla.`,
    };
  };

  const handleResetDemo = () => {
    if (isDemoSandboxMode) {
      setCompanyStatesById((prev) => ({
        ...prev,
        [DEMO_COMPANY_ID]: INITIAL_STATE,
      }));
      setPreviewRole(null);
      pushToast('Datos de demostración restablecidos.', 'info');
      return;
    }
    setCompanies(INITIAL_COMPANIES);
    setCompanyStatesById(INITIAL_COMPANY_STATES);
    setActiveCompanyId(DEFAULT_COMPANY_ID);
    setPreviewRole(null);
    window.localStorage.removeItem(STORAGE_KEY);
    pushToast('Datos base restablecidos.', 'info');
  };

  // ─── Read-Only Client / Mandante Portal (Direct Shareable Link) ──────────
  if (clientPortalUrl.enabled) {
    const portalCompanies =
      companies.length > 0 ? companies : initialLocalStore?.companies ?? INITIAL_COMPANIES;
    const portalCompany =
      portalCompanies.find((c) => c.id === clientPortalUrl.companyId) ??
      INITIAL_COMPANIES.find((c) => c.id === clientPortalUrl.companyId) ??
      portalCompanies[0];
    const portalState =
      (portalCompany
        ? companyStatesById[portalCompany.id] ??
          initialLocalStore?.statesByCompany[portalCompany.id] ??
          INITIAL_COMPANY_STATES[portalCompany.id]
        : undefined) ?? INITIAL_STATE;
    const portalClient = clientPortalUrl.clientId
      ? portalState.clients.find(
          (c) => c.id === clientPortalUrl.clientId || c.code === clientPortalUrl.clientId
        )
      : portalState.clients[0];

    if (!portalCompany || !portalClient) {
      return (
        <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <h1 className="text-base font-bold text-slate-900">
              Enlace de Portal Cliente no disponible
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              No pudimos encontrar la cuenta mandante asociada a este enlace. Verifica la dirección compartida o solicita un nuevo enlace de consulta de solo lectura a tu coordinador técnico.
            </p>
          </div>
        </div>
      );
    }

    return (
      <ModuleErrorBoundary moduleLabel="Portal Cliente" resetKey={`${portalCompany.id}:${portalClient.id}`}>
        <Suspense fallback={<div className="min-h-screen bg-canvas p-6"><ModuleLoadingFallback label="Cargando Portal Cliente..." /></div>}>
          <ClientPortalView
            company={portalCompany}
            client={portalClient}
            sites={portalState.sites}
            assets={portalState.assets}
            workOrders={portalState.workOrders}
            fieldReports={portalState.fieldReports}
            templateConfig={portalState.templateConfig}
            isPublicLink
          />
        </Suspense>
      </ModuleErrorBoundary>
    );
  }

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
        onEmailPasswordLogin={handleEmailPasswordLogin}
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

  // Mandatory Step 2 Welcome Filter: Choose an authorized company before entering any workspace
  if (!hasEnteredWorkspace) {
    return (
      <AuthGateScreen
        mode="select_company"
        authError={authError}
        signingIn={false}
        userProfile={currentUser}
        accessibleCompanies={accessibleCompanies}
        canManageCompanies={currentUser.role === 'superadmin'}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
        onSelectCompany={(companyId) => handleSelectCompany(companyId, true)}
        onOpenCompaniesAdmin={handleOpenCompaniesAdminFromWelcome}
      />
    );
  }

  if (activeCompany) {
    const companyAccess = canAccessCompany(currentUser, activeCompany);
    if (!companyAccess.allowed) {
      if (companyAccess.reason === 'suspended_company') {
        return (
          <AuthGateScreen
            mode="company_suspended"
            authError={null}
            signingIn={false}
            userProfile={currentUser}
            companyName={activeCompany.name}
            onGoogleLogin={handleGoogleLogin}
            onSignOut={handleSignOut}
            onReturnToSelector={
              currentUser.role === 'superadmin' ? handleReturnToWelcomeFilter : undefined
            }
          />
        );
      }
      return (
        <AuthGateScreen
          mode="select_company"
          authError={null}
          signingIn={false}
          userProfile={currentUser}
          accessibleCompanies={accessibleCompanies}
          canManageCompanies={currentUser.role === 'superadmin'}
          onGoogleLogin={handleGoogleLogin}
          onSignOut={handleSignOut}
          onSelectCompany={(companyId) => handleSelectCompany(companyId, true)}
          onOpenCompaniesAdmin={handleOpenCompaniesAdminFromWelcome}
        />
      );
    }
  }

  const brandName = activeCompany?.name ?? 'VigiaOps';
  const brandAccent = COMPANY_ACCENT_STYLES[activeCompany?.accentColor ?? 'slate'];

  // ─── Internal Admin/Supervisor Preview of Read-Only Client Portal ────────
  if (portalPreviewClientId && activeCompany) {
    const previewClient = state.clients.find((c) => c.id === portalPreviewClientId);
    if (previewClient) {
      return (
        <ModuleErrorBoundary moduleLabel="Vista previa de Portal Cliente" resetKey={portalPreviewClientId}>
          <Suspense fallback={<div className="min-h-screen bg-canvas p-6"><ModuleLoadingFallback label="Cargando Portal Cliente..." /></div>}>
            <ClientPortalView
              company={activeCompany}
              client={previewClient}
              sites={state.sites}
              assets={state.assets}
              workOrders={state.workOrders}
              fieldReports={state.fieldReports}
              templateConfig={state.templateConfig}
              onExitPreview={() => setPortalPreviewClientId(null)}
            />
          </Suspense>
        </ModuleErrorBoundary>
      );
    }
  }

  // ─── Role-Scoped Navigation Items ────────────────────────────────────────
  const allNavItems: Array<{
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    alertCount?: number;
    infoCount?: number;
  }> = [
    {
      id: 'empresas',
      label: 'Empresas',
      shortLabel: 'Empresas',
      icon: Building2,
      infoCount: companies.length,
    },
    {
      id: 'operaciones',
      label: perms.isOperarioFocused ? 'Mi Jornada' : 'Operaciones',
      shortLabel: perms.isOperarioFocused ? 'Mi Jornada' : 'Obras',
      icon: ClipboardList,
      alertCount: urgentCount,
    },
    {
      id: 'cuadro_mando',
      label: 'Cuadro de Mando',
      shortLabel: 'Mando',
      icon: LayoutList,
      alertCount: unscheduledActivitiesCount,
    },
    {
      id: 'agenda',
      label: 'Agenda y Calendario',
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

  // Mobile thumb nav: Operario uses 4 focused items; Superadmin puts Empresas up front; Managers use 4 primary + "Más" sheet
  const mobilePrimaryIds: NavTab[] = perms.isOperarioFocused
    ? ['operaciones', 'mapa', 'activos', 'herramientas']
    : realPerms.canManageCompanies && !previewRole
    ? ['empresas', 'operaciones', 'cuadro_mando', 'agenda']
    : ['operaciones', 'cuadro_mando', 'agenda', 'gestion'];

  const mobilePrimaryItems = navItems.filter((item) => mobilePrimaryIds.includes(item.id));
  const mobileOverflowItems = navItems.filter((item) => !mobilePrimaryIds.includes(item.id));

  const headerTitle =
    activeTab === 'operaciones' && perms.isOperarioFocused
      ? { title: 'Mi Jornada en Campo', shortLabel: 'Mi Jornada' }
      : SECTION_TITLES[activeTab];

  const hasBlurFocusOverlay = quickSearchOpen || mobileMoreOpen;

  return (
    <MotionConfig reducedMotion="user">
    <ToastProvider pushToast={pushToast}>
    <div className="min-h-screen flex flex-col lg:flex-row bg-canvas text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside
        className={`no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30 transition-[filter] duration-200 ${
          hasBlurFocusOverlay ? 'blur-[1.5px]' : ''
        }`}
      >
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200 min-w-0">
          <div
            className={`w-8 h-8 rounded-lg ${brandAccent.iconBg} text-white flex items-center justify-center shrink-0`}
          >
            <Wrench className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="block font-bold text-sm tracking-tight text-slate-900 truncate">
              {brandName}
            </span>
            {activeCompany && (
              <span className="block text-xs font-mono text-slate-500 truncate">
                {activeCompany.codePrefix} · {activeCompany.currency}
              </span>
            )}
          </div>
        </div>

        {/* Superadmin-only Workspace Switcher & Global Role Preview (completely hidden for company users) */}
        {realPerms.canPreviewRoles && !isDemoSandboxMode && (
          <div className="px-3 pt-3 pb-2 border-b border-slate-100 space-y-2">
            {perms.canManageCompanies && companies.length > 0 && (
              <div>
                <label
                  htmlFor="desktop-company-switcher"
                  className="block text-xs font-semibold text-slate-500 px-1 mb-1"
                >
                  Espacio de empresa
                </label>
                <select
                  id="desktop-company-switcher"
                  aria-label="Cambiar empresa activa"
                  value={activeCompanyId}
                  onChange={(e) => handleSelectCompany(e.target.value, false)}
                  className="w-full min-h-[38px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.codePrefix})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div>
              <label
                htmlFor="desktop-role-preview"
                className="block text-xs font-semibold text-slate-500 px-1 mb-1"
              >
                Vista por rol
              </label>
              <select
                id="desktop-role-preview"
                aria-label="Previsualizar vista por rol"
                value={previewRole ?? currentUser.role}
                onChange={(e) => {
                  const next = e.target.value as UserRole;
                  setPreviewRole(next === currentUser.role ? null : next);
                }}
                className={`w-full min-h-[36px] px-2.5 py-1.5 border rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600/20 ${
                  previewRole
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <option value="superadmin">Superadmin (Creador)</option>
                <option value="admin">Administrador</option>
                <option value="supervisor">Supervisor</option>
                <option value="operario">Operario (Terreno)</option>
              </select>
            </div>
          </div>
        )}

        <nav
          aria-label="Navegación principal"
          onMouseLeave={() => setHoveredNavIdx(null)}
          className="flex-1 px-3 py-4 space-y-1 overflow-y-auto"
        >
          {navItems.map((item, idx) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const distance = hoveredNavIdx === null ? 99 : Math.abs(hoveredNavIdx - idx);
            const iconScale = distance === 0 ? 1.24 : distance === 1 ? 1.1 : 1;
            const textShift = distance === 0 ? 2 : 0;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => setActiveTab(item.id)}
                onMouseEnter={() => {
                  setHoveredNavIdx(idx);
                  prefetchModule(item.id, perms.isOperarioFocused);
                }}
                onFocus={() => prefetchModule(item.id, perms.isOperarioFocused)}
                aria-current={active ? 'page' : undefined}
                className={`relative w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
                  active
                    ? 'text-white'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-active-bg"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className={`absolute inset-0 rounded-xl shadow-xs ${brandAccent.navActiveBg}`}
                    aria-hidden="true"
                  />
                )}
                <motion.span
                  animate={{ x: textShift }}
                  transition={{ type: 'spring', stiffness: 460, damping: 30 }}
                  className="relative z-10 flex items-center gap-3 whitespace-nowrap"
                >
                  <motion.span
                    animate={{ scale: iconScale }}
                    transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                    className="inline-flex items-center justify-center shrink-0 origin-center"
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </motion.span>
                  <span>{item.label}</span>
                </motion.span>
                {item.alertCount !== undefined && item.alertCount > 0 ? (
                  <span
                    className={`relative z-10 font-mono text-xs font-semibold tabular-nums ${
                      active ? 'text-amber-200' : 'text-red-700'
                    }`}
                  >
                    {item.alertCount}
                  </span>
                ) : item.infoCount !== undefined && item.infoCount > 0 ? (
                  <span
                    className={`relative z-10 font-mono text-xs font-semibold tabular-nums ${
                      active ? 'text-white/80' : 'text-slate-500'
                    }`}
                  >
                    {item.infoCount}
                  </span>
                ) : null}
              </motion.button>
            );
          })}
        </nav>

        {/* Active Account Profile Footer */}
        <div className="p-4 border-t border-slate-200 space-y-1.5">
          <div className="space-y-0.5 pb-1">
            <p className="text-xs font-bold text-slate-900 truncate">{currentUser.displayName}</p>
            <p className="text-xs text-slate-500 truncate">
              {isDemoSandboxMode
                ? 'Modo DEMO público'
                : `${ROLE_LABELS[effectiveRole]}${previewRole ? ' (Vista previa)' : ''}`}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setComfortTextMode((prev) => !prev)}
            aria-pressed={comfortTextMode}
            className={`w-full min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg inline-flex items-center justify-between gap-2 transition-colors ${
              comfortTextMode
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Type className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Texto grande</span>
            </span>
            <span className={`font-mono text-xs ${comfortTextMode ? 'text-white/80' : 'text-slate-500'}`}>
              {comfortTextMode ? 'Activo' : 'Normal'}
            </span>
          </button>

          <PWAInstallButton variant="sidebar" />

          {canSwitchCompanyWorkspace(currentUser, effectiveRole) && (
            <button
              type="button"
              onClick={handleReturnToWelcomeFilter}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              Cambiar empresa
            </button>
          )}

          {isCloudSession ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Cerrar sesión
            </button>
          ) : (
            <button
              type="button"
              onClick={handleResetDemo}
              className="w-full min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Restablecer datos base
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div
        className={`flex-1 flex flex-col lg:pl-64 min-w-0 transition-[filter] duration-200 ${
          hasBlurFocusOverlay ? 'blur-[1.5px]' : ''
        } ${printPreviewState ? 'no-print' : ''}`}
      >
        {/* Compact Sticky Top Header (52px mobile, 64px desktop) */}
        <header className="no-print sticky top-0 z-30 h-[52px] lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0">
            <span className="lg:hidden font-bold text-sm tracking-tight text-slate-900 truncate max-w-[132px] shrink-0">
              {brandName}
            </span>
            <span className="lg:hidden text-slate-300 shrink-0" aria-hidden="true">
              /
            </span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.h1
                key={`${activeTab}:${perms.isOperarioFocused ? 'op' : 'std'}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={{ duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
                className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 truncate"
              >
                <span className="sm:hidden">{headerTitle.shortLabel}</span>
                <span className="hidden sm:inline">{headerTitle.title}</span>
              </motion.h1>
            </AnimatePresence>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setQuickSearchOpen(true)}
              aria-label="Búsqueda rápida (Ctrl+K)"
              title="Búsqueda rápida (Ctrl+K)"
              className="min-h-[38px] lg:min-h-[40px] px-2.5 sm:px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Buscar...</span>
              <span className="hidden xl:inline font-mono text-xs text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded-md">
                Ctrl K
              </span>
            </button>
            <AlertsPopover
              summary={alertsSummary}
              onSelectAlert={(alert) => {
                setActiveTab(alert.targetTab);
                if (alert.reportId) {
                  const rep = state.fieldReports.find((r) => r.id === alert.reportId);
                  if (rep) {
                    setPrintPreviewState({ orderId: rep.workOrderId, report: rep });
                    return;
                  }
                }
                if (alert.workOrderId && alert.targetTab === 'operaciones') {
                  setFieldExecutionOrderId(alert.workOrderId);
                }
              }}
            />
            <span className="hidden md:inline text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
              {ROLE_LABELS[effectiveRole]} · {REFERENCE_DATE_ISO}
            </span>
            {perms.isOperarioFocused && (
              <button
                type="button"
                onClick={() => setComfortTextMode((prev) => !prev)}
                aria-pressed={comfortTextMode}
                aria-label={comfortTextMode ? 'Desactivar texto grande' : 'Activar texto grande'}
                title={comfortTextMode ? 'Texto grande activo' : 'Agrandar texto'}
                className={`lg:hidden min-h-[38px] min-w-[38px] px-2.5 rounded-xl border inline-flex items-center justify-center gap-1 text-xs font-semibold transition-colors ${
                  comfortTextMode
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Type className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Aa</span>
              </button>
            )}
            <PWAInstallButton variant="compact" className="lg:hidden" />
            {activeTab !== 'mapa' ? (
              <button
                type="button"
                onClick={() => setActiveTab('mapa')}
                className="min-h-[38px] lg:min-h-[40px] px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                Ver mapa
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('operaciones')}
                className="min-h-[38px] lg:min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                {perms.isOperarioFocused ? 'Mi jornada' : 'Volver a obras'}
              </button>
            )}
          </div>
        </header>

        {/* Main Scrollable Viewport */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 pb-24 lg:pb-8 space-y-5">
          {/* Offline / Pending Sync Banner (hidden when online & fully synced) */}
          <OfflineSyncBanner
            isOnline={isOnline}
            summary={pendingSyncSummary}
            isSyncing={isSyncingOffline}
            syncFeedback={offlineSyncFeedback}
            onSyncNow={() => void flushOfflineQueue()}
            onDismissFeedback={() => setOfflineSyncFeedback(null)}
          />

          {/* Non-sticky Role Preview Return Bar (only visible when Superadmin inspects another role) */}
          {previewRole && currentUser.role === 'superadmin' && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
              <span className="inline-flex items-center gap-2 font-medium">
                <Eye className="w-4 h-4 shrink-0" aria-hidden="true" />
                Inspeccionando la vista de <strong>{ROLE_LABELS[previewRole]}</strong> en{' '}
                <strong>{brandName}</strong>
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

          {/* Non-sticky Public DEMO Sandbox Notice (for non-superadmin users exploring DEMO) */}
          {isDemoSandboxMode && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-blue-950">
              <span className="inline-flex items-center gap-2 font-medium">
                <Building2 className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                Entorno público <strong>VigiaOps DEMO</strong> · Los cambios son de prueba en tu sesión y no afectan a otras empresas.
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleResetDemo}
                  className="min-h-[34px] px-3 py-1 bg-white border border-blue-200 hover:bg-blue-100 text-blue-900 text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Restablecer DEMO
                </button>
                <button
                  type="button"
                  onClick={handleReturnToWelcomeFilter}
                  className="min-h-[34px] px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Cambiar empresa
                </button>
              </div>
            </div>
          )}

          {/* Superadmin-only Active Tenant Context Bar (hidden for regular company users) */}
          {perms.canManageCompanies &&
            activeCompany &&
            activeCompany.id !== AC_MONTELEC_COMPANY_ID &&
            activeTab !== 'empresas' && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-blue-950">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Building2 className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  Operando en espacio aislado:{' '}
                  <strong>{activeCompany.name}</strong> ({activeCompany.codePrefix} ·{' '}
                  {activeCompany.currency})
                </span>
                <button
                  type="button"
                  onClick={handleReturnToWelcomeFilter}
                  className="min-h-[34px] px-3 py-1 bg-white border border-blue-200 hover:bg-blue-100 text-blue-900 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cambiar empresa
                </button>
              </div>
            )}

          <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${activeTab}:${activeCompanyId}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.19, ease: [0.22, 1, 0.36, 1] }}
          >
          <ModuleErrorBoundary
            moduleLabel={headerTitle.title}
            resetKey={`${activeTab}:${activeCompanyId}`}
          >
          <Suspense
            fallback={
              <ModuleLoadingFallback
                variant={activeTab}
                label={`Cargando ${headerTitle.title}...`}
              />
            }
          >
          {activeTab === 'empresas' && perms.canManageCompanies && (
            <CompaniesAdminView
              companies={companies}
              activeCompanyId={activeCompanyId}
              onSelectCompany={(id) => handleSelectCompany(id, true)}
              onCreateCompany={handleCreateCompany}
              onUpdateCompany={handleUpdateCompany}
              onToggleCompanyStatus={handleToggleCompanyStatus}
            />
          )}

          {activeTab === 'operaciones' &&
            (perms.isOperarioFocused && effectiveOperarioProfile ? (
              <OperarioHomeView
                companyId={activeCompanyId}
                currency={activeCompany?.currency}
                templateConfig={state.templateConfig}
                isOnline={isOnline}
                offlineQueue={offlineQueue}
                localDraftKeys={localDraftKeys}
                operario={effectiveOperarioProfile}
                crew={effectiveOperarioCrew}
                workOrders={visibleWorkOrders}
                sites={state.sites}
                assets={state.assets}
                tools={state.tools}
                attendanceLogs={state.attendanceLogs}
                fieldReports={state.fieldReports}
                onCheckInWorkOrder={handleCheckInWorkOrder}
                onCheckOutWorkOrder={(logId, woId, hhmm, pendingToolsCount) =>
                  handleCloseAttendanceLog(logId, hhmm, woId, pendingToolsCount)
                }
                onReturnToolToWorkshop={handleReturnToolToWorkshop}
                onReportFixedInventoryIssue={handleReportFixedInventoryIssue}
                onOpenToolsCatalog={() => setActiveTab('herramientas')}
                onOpenRouteOnMap={handleOpenRouteOnMap}
                onOpenFieldExecution={(order, focusAssetId) => {
                  setFieldExecutionFocusAssetId(focusAssetId ?? null);
                  setFieldExecutionOrderId(order.id);
                }}
                onOpenFieldReportPrint={(order, report) =>
                  setPrintPreviewState({ orderId: order.id, report })
                }
                onAddPhoto={handleAddPhoto}
                onTogglePermitCheck={handleTogglePermitCheck}
                onSubmitFieldExpense={handleSubmitFieldExpense}
                onResolveEmergencyMediaDataUrl={handleResolveEmergencyMediaDataUrl}
              />
            ) : (
              <OperationsView
                company={activeCompany}
                currentUser={currentUser}
                comfortTextMode={comfortTextMode}
                onToggleComfortTextMode={() => setComfortTextMode((prev) => !prev)}
                clients={state.clients}
                templateConfig={state.templateConfig}
                fieldReports={state.fieldReports}
                invoices={state.invoices}
                workOrders={visibleWorkOrders}
                crews={state.crews}
                sites={state.sites}
                assets={state.assets}
                tools={state.tools}
                users={state.users}
                onNavigateTab={setActiveTab}
                onAutoAssign={handleAutoAssign}
                onAssignCrew={handleAssignCrew}
                onAssignPersonnel={handleAssignPersonnel}
                onUpdateSiteAddress={handleUpdateSiteAddress}
                onUpdateOrderStatus={handleUpdateOrderStatus}
                onAddPhoto={handleAddPhoto}
                onTogglePermitCheck={handleTogglePermitCheck}
                onApprovePermit={handleApprovePermit}
                onCreateWorkOrder={handleCreateWorkOrder}
                onOpenRouteOnMap={handleOpenRouteOnMap}
                onOpenFieldExecution={(order) => setFieldExecutionOrderId(order.id)}
                onOpenFieldReportPrint={(order, report) =>
                  setPrintPreviewState({ orderId: order.id, report })
                }
                onOpenTechnicalClosure={
                  perms.canViewFinance
                    ? (order) => setTechnicalClosureOrderId(order.id)
                    : undefined
                }
                onGenerateCorrectiveOrder={
                  !perms.isOperarioFocused
                    ? (order, report) => handleGenerateCorrectiveOrderFromReport(report, order)
                    : undefined
                }
                canManageSchedule={perms.canManageSchedule}
                onScheduleOrder={handleStartSchedulingOrder}
                onOpenCommandBoardTab={() => setActiveTab('cuadro_mando')}
                onOpenCreateActivity={() => setQuickCreateActivityOpen(true)}
                onAttachOrderPdf={handleAttachOrderPdf}
                onResolveOrderPdfDataUrl={handleResolveOrderPdfDataUrl}
                onResolveEmergencyMediaDataUrl={handleResolveEmergencyMediaDataUrl}
                onOpenPermitsControl={() => setPermitsModalOpen(true)}
                onUpdateWorkOrder={handleUpdateWorkOrder}
                onAddCustomCategory={perms.canManageUsers ? handleAddCustomCategory : undefined}
                effectiveRole={effectiveRole}
                attendanceLogs={state.attendanceLogs}
                approvalRequests={state.approvalRequests}
                onOpenManagementSection={(section) => {
                  setManagementInitialSubTab(section);
                  setActiveTab('gestion');
                }}
              />
            ))}

          {activeTab === 'cuadro_mando' && perms.allowedTabs.includes('cuadro_mando') && (
            <ActivitiesCommandBoard
              mode="standalone"
              workOrders={visibleWorkOrders}
              sites={state.sites}
              clients={state.clients}
              crews={state.crews}
              users={state.users}
              fieldReports={state.fieldReports}
              invoices={state.invoices}
              canManageSchedule={perms.canManageSchedule}
              onScheduleOrder={handleStartSchedulingOrder}
              onCreateNewOrder={() => setQuickCreateActivityOpen(true)}
              onOpenCalendarView={() => setActiveTab('agenda')}
              onOpenFieldExecution={(order) => setFieldExecutionOrderId(order.id)}
              onOpenFieldReportPrint={(order, report) =>
                setPrintPreviewState({ orderId: order.id, report })
              }
              onOpenTechnicalClosure={
                perms.canViewFinance
                  ? (order) => setTechnicalClosureOrderId(order.id)
                  : undefined
              }
              onGenerateCorrectiveOrder={
                !perms.isOperarioFocused
                  ? (order, report) => handleGenerateCorrectiveOrderFromReport(report, order)
                  : undefined
              }
              onOpenRouteOnMap={handleOpenRouteOnMap}
              onAttachOrderPdf={handleAttachOrderPdf}
              onResolveOrderPdfDataUrl={handleResolveOrderPdfDataUrl}
              onResolveEmergencyMediaDataUrl={handleResolveEmergencyMediaDataUrl}
              onOpenPermitsControl={() => setPermitsModalOpen(true)}
              onUpdateWorkOrder={handleUpdateWorkOrder}
            />
          )}

          {activeTab === 'agenda' && perms.allowedTabs.includes('agenda') && (
            <ScheduleView
              companyName={brandName}
              codePrefix={activeCompany?.codePrefix}
              currency={activeCompany?.currency}
              nextOtFolio={state.templateConfig.nextOtFolio}
              customCategories={state.templateConfig.customCategories}
              clients={state.clients}
              users={state.users}
              workOrders={state.workOrders}
              fieldReports={state.fieldReports}
              crews={state.crews}
              sites={state.sites}
              assets={state.assets}
              attendanceLogs={state.attendanceLogs}
              canManageSchedule={perms.canManageSchedule}
              schedulingOrderId={schedulingOrderId}
              onSelectSchedulingOrder={setSchedulingOrderId}
              onReturnToCommandBoard={() => setActiveTab('cuadro_mando')}
              onRescheduleOrder={handleRescheduleOrder}
              onBatchAssignDayCrews={handleBatchAssignDayCrews}
              onCreateScheduledOrder={handleCreateWorkOrder}
              onMarkAccessRosterSent={handleMarkAccessRosterSent}
              onOpenRouteOnMap={handleOpenRouteOnMap}
              onUpdateSiteAddress={handleUpdateSiteAddress}
              onAddCustomCategory={perms.canManageUsers ? handleAddCustomCategory : undefined}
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
              companyName={brandName}
              customCategories={state.templateConfig.customCategories}
              clients={state.clients}
              sites={state.sites}
              assets={state.assets}
              workOrders={state.workOrders}
              fieldReports={state.fieldReports}
              onLogAssetInspection={handleLogAssetInspection}
              onCreateOrderFromAsset={handleCreateOrderFromAsset}
              onBatchSchedulePreventives={handleBatchSchedulePreventives}
              onOpenFieldExecutionForAsset={(order, asset) => {
                setFieldExecutionFocusAssetId(asset.id);
                setFieldExecutionOrderId(order.id);
              }}
              onRegisterAsset={handleRegisterAsset}
              onUpdateAsset={handleUpdateAsset}
              onAddCustomCategory={perms.canManageUsers ? handleAddCustomCategory : undefined}
            />
          )}

          {activeTab === 'herramientas' && (
            <ToolsQrView
              companyName={brandName}
              codePrefix={activeCompany?.codePrefix}
              currency={activeCompany?.currency}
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
              companyId={activeCompanyId}
              companyName={brandName}
              companyProfile={activeCompany}
              currency={activeCompany?.currency}
              currentUser={currentUser}
              effectiveRole={effectiveRole}
              previewRole={previewRole}
              onChangePreviewRole={setPreviewRole}
              users={state.users}
              invitations={state.invitations}
              crews={state.crews}
              clients={state.clients}
              sites={state.sites}
              assets={state.assets}
              templateConfig={state.templateConfig}
              attendanceLogs={state.attendanceLogs}
              approvalRequests={state.approvalRequests}
              auditLogs={state.auditLogs}
              workOrders={visibleWorkOrders}
              fieldReports={state.fieldReports}
              onBatchSchedulePreventives={handleBatchSchedulePreventives}
              onSaveCrew={handleSaveCrew}
              onSaveClient={handleSaveClient}
              onSaveSite={handleSaveSite}
              onUpdateTemplateConfig={handleUpdateTemplateConfig}
              onInviteUser={handleInviteUser}
              onCreateStaffMember={handleCreateStaffMember}
              onUpdateUserProfile={handleUpdateUserProfile}
              onResetStaffPassword={handleResetStaffPassword}
              onSendPasswordResetEmail={handleSendStaffPasswordResetEmail}
              onResolveApproval={handleResolveApproval}
              onCloseAttendanceLog={(logId, hhmm) => handleCloseAttendanceLog(logId, hhmm)}
              onOpenClientPortal={(clientId) => setPortalPreviewClientId(clientId)}
              onAddCustomCategory={perms.canManageUsers ? handleAddCustomCategory : undefined}
              initialSubTab={managementInitialSubTab}
            />
          )}

           {activeTab === 'finanzas' && perms.canViewFinance && (
            <FinanceInventoryView
              company={activeCompany}
              customCategories={state.templateConfig.customCategories}
              clients={state.clients}
              fieldReports={state.fieldReports}
              invoices={state.invoices}
              expenses={state.expenses}
              spareParts={state.spareParts}
              sparePartMovements={state.sparePartMovements ?? []}
              purchaseOrders={state.purchaseOrders}
              workOrders={state.workOrders}
              sites={state.sites}
              crews={state.crews}
              onUpdateInvoiceStatus={handleUpdateInvoiceStatus}
              onCreateInvoice={handleCreateInvoice}
              onCreateInvoiceFromClosure={handleCreateInvoiceFromClosure}
              onAddExpense={handleAddExpense}
              onAdjustPartStock={handleAdjustPartStock}
              onAddSparePart={handleAddSparePart}
              onCreatePurchaseOrder={handleCreateLowStockPurchaseOrder}
              onReceivePurchaseOrder={handleReceivePurchaseOrder}
              onCancelPurchaseOrder={handleCancelPurchaseOrder}
              onOpenTechnicalClosure={(orderId) => setTechnicalClosureOrderId(orderId)}
              onOpenFieldReportPrint={(order, report) =>
                setPrintPreviewState({ orderId: order.id, report })
              }
              onAddCustomCategory={perms.canManageUsers ? handleAddCustomCategory : undefined}
            />
          )}
          </Suspense>
          </ModuleErrorBoundary>
          </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (64px; combined w/ 52px header = 116px <= 15% of 844px) */}
      <nav
        aria-label="Navegación móvil inferior"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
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
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.88 }}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMoreOpen(false);
                }}
                onTouchStart={() => prefetchModule(item.id, perms.isOperarioFocused)}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                  active ? `${brandAccent.mobileActiveText} font-semibold` : 'text-slate-500'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-active-bar"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className={`absolute top-0 left-3 right-3 h-0.5 rounded-full ${brandAccent.navActiveBg}`}
                    aria-hidden="true"
                  />
                )}
                <motion.div
                  animate={{ scale: active ? 1.1 : 1, y: active ? -1 : 0 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 24 }}
                  className="relative"
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  {item.alertCount !== undefined && item.alertCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 text-[11px] font-mono font-bold text-red-700 bg-red-50 px-1 rounded">
                      {item.alertCount}
                    </span>
                  )}
                </motion.div>
                <span className="text-[11px] mt-0.5 tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </motion.button>
            );
          })}

          {!perms.isOperarioFocused && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.88 }}
              onClick={() => setMobileMoreOpen((v) => !v)}
              aria-expanded={mobileMoreOpen}
              aria-label="Más módulos"
              className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                mobileMoreOpen || mobileOverflowItems.some((i) => i.id === activeTab)
                  ? `${brandAccent.mobileActiveText} font-semibold`
                  : 'text-slate-500'
              }`}
            >
              <MoreHorizontal className="w-5 h-5" aria-hidden="true" />
              <span className="text-[11px] mt-0.5 tracking-tight whitespace-nowrap">Más</span>
            </motion.button>
          )}
        </div>
      </nav>

      {/* Mobile Overflow Bottom Sheet (Empresas [Superadmin only], Activos, Herramientas QR, Finanzas, Sesión) */}
      <AnimatePresence>
      {mobileMoreOpen && !perms.isOperarioFocused && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Módulos adicionales"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[6px] flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            className="w-full bg-white rounded-t-3xl border-t border-slate-200 shadow-[var(--shadow-modal)] p-5 pb-8 space-y-3 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-2" aria-hidden="true" />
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

            {realPerms.canPreviewRoles && !isDemoSandboxMode && (
              <div className="space-y-2 pb-2 border-b border-slate-100">
                {perms.canManageCompanies && companies.length > 0 && (
                  <div className="space-y-1">
                    <label
                      htmlFor="mobile-company-switcher"
                      className="block text-[11px] font-semibold text-slate-500"
                    >
                      Cambiar espacio de empresa
                    </label>
                    <select
                      id="mobile-company-switcher"
                      aria-label="Cambiar empresa activa móvil"
                      value={activeCompanyId}
                      onChange={(e) => {
                        handleSelectCompany(e.target.value, false);
                        setMobileMoreOpen(false);
                      }}
                      className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900"
                    >
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.codePrefix})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="space-y-1">
                  <label
                    htmlFor="mobile-role-preview"
                    className="block text-[11px] font-semibold text-slate-500"
                  >
                    Vista por rol
                  </label>
                  <select
                    id="mobile-role-preview"
                    aria-label="Previsualizar vista por rol móvil"
                    value={previewRole ?? currentUser.role}
                    onChange={(e) => {
                      const next = e.target.value as UserRole;
                      setPreviewRole(next === currentUser.role ? null : next);
                      setMobileMoreOpen(false);
                    }}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-900"
                  >
                    <option value="superadmin">Superadmin (Creador)</option>
                    <option value="admin">Administrador</option>
                    <option value="supervisor">Supervisor</option>
                    <option value="operario">Operario (Terreno)</option>
                  </select>
                </div>
              </div>
            )}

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
                    className={`w-full min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
                      active ? `${brandAccent.navActiveBg} text-white` : 'bg-slate-50 text-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                      <span>{item.label}</span>
                    </span>
                    {item.alertCount !== undefined && item.alertCount > 0 ? (
                      <span className={`font-mono text-xs font-semibold tabular-nums ${active ? 'text-amber-200' : 'text-red-700'}`}>
                        {item.alertCount}
                      </span>
                    ) : item.infoCount !== undefined && item.infoCount > 0 ? (
                      <span className={`font-mono text-xs font-semibold tabular-nums ${active ? 'text-white/80' : 'text-slate-500'}`}>
                        {item.infoCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <button
                type="button"
                onClick={() => setComfortTextMode((prev) => !prev)}
                aria-pressed={comfortTextMode}
                className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-between gap-2 transition-colors ${
                  comfortTextMode
                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Type className="w-4 h-4" aria-hidden="true" />
                  <span>Texto grande (mejor lectura)</span>
                </span>
                <span className="font-mono text-xs">
                  {comfortTextMode ? 'Activo' : 'Normal'}
                </span>
              </button>

              {canSwitchCompanyWorkspace(currentUser, effectiveRole) && (
                <button
                  type="button"
                  onClick={handleReturnToWelcomeFilter}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-2"
                >
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                  Cambiar empresa
                </button>
              )}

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
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Lazy Modals wrapped cleanly so opening never flashes a full skeleton */}
      <ModuleErrorBoundary
        compact
        moduleLabel="ventana modal"
        resetKey={`${fieldExecutionOrderId ?? ''}:${technicalClosureOrderId ?? ''}:${quickCreateActivityOpen ? 1 : 0}:${permitsModalOpen ? 1 : 0}:${printPreviewState?.orderId ?? ''}`}
      >
      <Suspense fallback={null}>
      {/* Fase 2: Field Execution Modal (22-Point Planilla + Digital OT + Signatures) */}
      {fieldExecutionOrderId &&
        activeCompany &&
        (() => {
          const targetOrder = state.workOrders.find((w) => w.id === fieldExecutionOrderId);
          if (!targetOrder) return null;
          const targetSite = state.sites.find((s) => s.id === targetOrder.siteId);
          const targetClient = targetSite?.clientId
            ? state.clients.find((c) => c.id === targetSite.clientId)
            : undefined;
          const targetCrew = targetOrder.assignedCrewId
            ? state.crews.find((c) => c.id === targetOrder.assignedCrewId)
            : undefined;
          const existingReport = state.fieldReports.find(
            (r) => r.workOrderId === targetOrder.id
          );

          return (
            <FieldExecutionModal
              company={activeCompany}
              order={targetOrder}
              site={targetSite}
              client={targetClient}
              crew={targetCrew}
              assets={state.assets}
              spareParts={state.spareParts}
              tools={state.tools}
              users={state.users}
              templateConfig={state.templateConfig}
              existingReport={existingReport}
              currentUser={effectiveOperarioProfile ?? currentUser}
              isOnline={isOnline}
              initialFocusAssetId={fieldExecutionFocusAssetId}
              onLocalDraftChanged={handleLocalDraftChanged}
              onSaveReport={(rep, markCompleted) => handleSaveFieldReport(rep, markCompleted)}
              onReturnToolToWorkshop={handleReturnToolToWorkshop}
              onQuickRegisterAsset={handleQuickRegisterAssetFromField}
              onOpenPrintPreview={(rep) => {
                setFieldExecutionOrderId(null);
                setFieldExecutionFocusAssetId(null);
                setPrintPreviewState({ orderId: targetOrder.id, report: rep });
              }}
              onResolveEmergencyMediaDataUrl={handleResolveEmergencyMediaDataUrl}
              onClose={() => {
                setFieldExecutionOrderId(null);
                setFieldExecutionFocusAssetId(null);
              }}
            />
          );
        })()}

      {/* Fase 2: Official Dynamic-Logo PDF & Print Document Preview */}
      {printPreviewState &&
        activeCompany &&
        (() => {
          const targetOrder = state.workOrders.find((w) => w.id === printPreviewState.orderId);
          if (!targetOrder) return null;
          const targetSite = state.sites.find((s) => s.id === targetOrder.siteId);
          const targetClient = targetSite?.clientId
            ? state.clients.find((c) => c.id === targetSite.clientId)
            : undefined;
          const targetCrew = targetOrder.assignedCrewId
            ? state.crews.find((c) => c.id === targetOrder.assignedCrewId)
            : undefined;

          const liveReport =
            state.fieldReports.find((r) => r.id === printPreviewState.report.id) ??
            printPreviewState.report;
          const linkedCorrectiveOrder =
            (liveReport.linkedCorrectiveOrderId
              ? state.workOrders.find((w) => w.id === liveReport.linkedCorrectiveOrderId)
              : undefined) ?? state.workOrders.find((w) => w.sourceReportId === liveReport.id);

          return (
            <FieldReportPrintModal
              company={activeCompany}
              order={targetOrder}
              site={targetSite}
              client={targetClient}
              crew={targetCrew}
              templateConfig={state.templateConfig}
              report={liveReport}
              canCurateReport={!perms.isOperarioFocused}
              currentUser={currentUser}
              linkedCorrectiveOrder={linkedCorrectiveOrder}
              onGenerateCorrectiveOrder={
                !perms.isOperarioFocused
                  ? (rep, wo) => handleGenerateCorrectiveOrderFromReport(rep, wo)
                  : undefined
              }
              onUpdateReport={(updated) => {
                handleSaveFieldReport(updated, false);
                setPrintPreviewState((prev) => (prev ? { ...prev, report: updated } : null));
              }}
              onEditExecution={() => {
                const oid = targetOrder.id;
                setPrintPreviewState(null);
                setFieldExecutionOrderId(oid);
              }}
              onOpenTechnicalClosure={
                perms.canViewFinance
                  ? () => {
                      const oid = targetOrder.id;
                      setPrintPreviewState(null);
                      setTechnicalClosureOrderId(oid);
                    }
                  : undefined
              }
              onClose={() => setPrintPreviewState(null)}
            />
          );
        })()}

      {/* Fase 3: Technical Closure Gmail Dispatch & Emergency OC Control Modal */}
      {technicalClosureOrderId &&
        currentUser &&
        (() => {
          const targetOrder = state.workOrders.find((w) => w.id === technicalClosureOrderId);
          if (!targetOrder) return null;
          const targetSite = state.sites.find((s) => s.id === targetOrder.siteId);
          const targetClient = targetSite?.clientId
            ? state.clients.find((c) => c.id === targetSite.clientId)
            : undefined;
          const targetReport = state.fieldReports.find((r) => r.workOrderId === targetOrder.id);
          const linkedInvoice = state.invoices.find((inv) => inv.workOrderId === targetOrder.id);

          return (
            <TechnicalClosureModal
              company={activeCompany}
              order={targetOrder}
              site={targetSite}
              client={targetClient}
              fieldReport={targetReport}
              existingInvoice={linkedInvoice}
              currentUser={currentUser}
              isSandboxMode={!useCloudData}
              onClose={() => setTechnicalClosureOrderId(null)}
              onSaveWorkOrderClosure={handleSaveWorkOrderClosure}
              onCreateInvoiceFromClosure={handleCreateInvoiceFromClosure}
              onOpenFieldReportPrint={(woId) => {
                const rep = state.fieldReports.find((r) => r.workOrderId === woId);
                if (rep) {
                  setTechnicalClosureOrderId(null);
                  setPrintPreviewState({ orderId: woId, report: rep });
                }
              }}
              onOpenFieldExecution={(woId) => {
                setTechnicalClosureOrderId(null);
                setFieldExecutionOrderId(woId);
              }}
              onResolveOrderPdfDataUrl={handleResolveOrderPdfDataUrl}
            />
          );
        })()}

      {quickCreateActivityOpen && (
        <QuickCreateActivityModal
          company={activeCompany}
          templateConfig={state.templateConfig}
          sites={state.sites}
          clients={state.clients}
          assets={state.assets}
          crews={state.crews}
          users={state.users}
          workOrders={state.workOrders}
          fieldReports={state.fieldReports}
          defaultUnscheduled
          onUpdateSiteAddress={handleUpdateSiteAddress}
          onAddCustomCategory={perms.canManageUsers ? handleAddCustomCategory : undefined}
          onClose={() => setQuickCreateActivityOpen(false)}
          onCreated={(order, openCalendarNow) => {
            handleCreateWorkOrder(order);
            setQuickCreateActivityOpen(false);
            if (openCalendarNow) {
              handleStartSchedulingOrder(order);
            }
          }}
        />
      )}

      <PermitsManagementModal
        isOpen={permitsModalOpen}
        onClose={() => setPermitsModalOpen(false)}
        workOrders={state.workOrders}
        sites={state.sites}
        clients={state.clients}
        referenceDateIso={REFERENCE_DATE_ISO}
        onUpdateWorkOrder={handleUpdateWorkOrder}
        onSelectOrderToView={() => {
          setPermitsModalOpen(false);
          setActiveTab('operaciones');
        }}
        onDownloadPermitPdf={handleDownloadPermitPdf}
      />
      </Suspense>
      </ModuleErrorBoundary>

      <GlobalQuickSearchModal
        isOpen={quickSearchOpen}
        onClose={() => setQuickSearchOpen(false)}
        navItems={navItems.map((item) => ({
          id: item.id,
          label: item.label,
          description: SECTION_TITLES[item.id].title,
        }))}
        workOrders={visibleWorkOrders}
        sites={state.sites}
        assets={state.assets}
        users={state.users}
        canManageUsers={perms.canManageUsers}
        onSelectTab={(tab) => setActiveTab(tab)}
        onOpenWorkOrder={(order) => {
          setActiveTab('operaciones');
          setFieldExecutionOrderId(order.id);
        }}
        onSelectSiteOnMap={(siteId) => {
          setMapFocusSiteId(siteId);
          setActiveTab('mapa');
        }}
        onOpenAssetsTab={() => setActiveTab('activos')}
        onOpenStaffTab={() => {
          setManagementInitialSubTab('planilla');
          setActiveTab('gestion');
        }}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
    </ToastProvider>
    </MotionConfig>
  );
}
