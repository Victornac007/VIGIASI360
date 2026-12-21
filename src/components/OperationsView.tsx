import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from './ToastStack';
import { ShowMoreButton } from './ShowMoreButton';
import {
  AlertTriangle,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Download,
  FileCheck2,
  FileText,
  Mail,
  MapPin,
  Navigation,
  Phone,
  Plus,
  Printer,
  Search,
  Sparkles,
  Type,
  Upload,
  Users,
  Wrench,
  X,
  ShieldAlert,
  Clock,
  RefreshCw,
  Zap,
} from 'lucide-react';
import type {
  ApprovalRequest,
  AssetCategory,
  AttendanceLog,
  ClientAccount,
  ClosureAttachmentRef,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  EmergencyBriefingInfo,
  EmergencyMediaAttachment,
  FieldExecutionRecord,
  InvoiceRecord,
  NavTab,
  PhotoEvidence,
  ServiceType,
  SiteAsset,
  SiteLocation,
  UserProfile,
  UserRole,
  WorkOrder,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkshopTool,
  PermitRiskLevel,
  WorkPermit,
} from '../types/logistics';
import {
  COMMON_PERMIT_TYPES,
  evaluatePermitExpiration,
  renewWorkPermit,
  resolvePermitValidityDates,
  summarizePermits,
  escalateOrderPriorityForPermit,
} from '../utils/permitManagementEngine';
import { allocateNextOtFolio } from '../utils/fieldExecutionEngine';
import {
  SERVICE_TYPE_LABELS,
  resolveCategoryPhotoKey,
} from '../utils/montelecConfigEngine';
import {
  deriveTechnicalClosureStage,
  getTechnicalClosureStageMeta,
} from '../utils/technicalClosureEngine';
import {
  createWorkPermitPdfDocument,
  downloadPdfDocument,
} from '../utils/reportingExportEngine';
import { detectOperationalHomeAlerts } from '../utils/clientConsolidationEngine';
import { suggestPrimaryCategoryForSite } from '../utils/siteSearchEngine';
import {
  formatWorkshopAndStoreTimes,
  mergeActivityPdfAttachments,
  resolveDraftOtFolioOnOtPdfChange,
  resolveWorkOrderScheduleTimes,
} from '../utils/activityPdfAttachments';
import { getOrderTimeWindow } from '../utils/governanceEngine';
import { PHOTO_ASSETS, REFERENCE_DATE_ISO } from '../data/seedData';
import { SafeImage } from './SafeImage';
import { PrintableDocumentModal } from './PrintableDocumentModal';
import { SmartSiteSelector } from './SmartSiteSelector';
import { ActivitiesCommandBoard } from './ActivitiesCommandBoard';
import { ActivityPdfAttachmentsInput } from './ActivityPdfAttachmentsInput';
import { PdfAttachmentPreviewModal } from './PdfAttachmentPreviewModal';
import { EmergencyBriefingEditor } from './EmergencyBriefingEditor';
import { EmergencyBriefingViewer } from './EmergencyBriefingViewer';
import { OperationCategorySelect } from './OperationCategorySelect';
import { PersonnelAssignmentPicker } from './PersonnelAssignmentPicker';
import {
  hasEmergencyBriefing,
  isEmergencyOrder,
  sanitizeEmergencyBriefing,
  summarizeEmergencyBriefing,
} from '../utils/emergencyBriefingEngine';
import {
  buildTechnicianDirectory,
  isWorkOrderScheduled,
  resolveOrderAssignedTechnicians,
} from '../utils/schedulingAvailabilityEngine';

interface OperationsViewProps {
  company: CompanyProfile | null;
  currentUser?: UserProfile | null;
  comfortTextMode?: boolean;
  onToggleComfortTextMode?: () => void;
  clients: ClientAccount[];
  templateConfig: CompanyTemplateConfig;
  fieldReports: FieldExecutionRecord[];
  invoices?: InvoiceRecord[];
  workOrders: WorkOrder[];
  crews: CrewTeam[];
  sites: SiteLocation[];
  assets: SiteAsset[];
  tools?: WorkshopTool[];
  users?: UserProfile[];
  onNavigateTab?: (tab: NavTab) => void;
  onAutoAssign: () => number;
  onAssignCrew: (workOrderId: string, crewId: string | null) => void;
  onAssignPersonnel?: (
    workOrderId: string,
    crewId: string | null,
    memberUids: string[]
  ) => void;
  onUpdateSiteAddress?: (siteId: string, newAddress: string) => void;
  onUpdateOrderStatus: (workOrderId: string, status: WorkOrderStatus) => void;
  onAddPhoto: (workOrderId: string, photo: PhotoEvidence) => void;
  onTogglePermitCheck: (workOrderId: string, checkId: string) => void;
  onApprovePermit: (workOrderId: string, supervisor: string, notes: string) => void;
  onCreateWorkOrder: (order: WorkOrder) => void;
  onOpenRouteOnMap: (crewId: string | null, siteId: string) => void;
  onOpenFieldExecution: (order: WorkOrder) => void;
  onOpenFieldReportPrint: (order: WorkOrder, report: FieldExecutionRecord) => void;
  onOpenTechnicalClosure?: (order: WorkOrder) => void;
  onGenerateCorrectiveOrder?: (order: WorkOrder, report: FieldExecutionRecord) => WorkOrder | null;
  canManageSchedule?: boolean;
  onScheduleOrder?: (order: WorkOrder) => void;
  onOpenCommandBoardTab?: () => void;
  onOpenCreateActivity?: () => void;
  onAttachOrderPdf?: (order: WorkOrder, attachment: ClosureAttachmentRef) => void;
  onResolveOrderPdfDataUrl?: (
    order: WorkOrder,
    attachment: ClosureAttachmentRef
  ) => Promise<string | null>;
  onResolveEmergencyMediaDataUrl?: (
    order: WorkOrder,
    media: EmergencyMediaAttachment
  ) => Promise<string | null>;
  onOpenPermitsControl?: () => void;
  onUpdateWorkOrder?: (order: WorkOrder) => void;
  onAddCustomCategory?: (
    label: string
  ) => { ok: boolean; category?: string; reason?: string };
  effectiveRole?: UserRole;
  attendanceLogs?: AttendanceLog[];
  approvalRequests?: ApprovalRequest[];
  onOpenManagementSection?: (section: 'asistencia' | 'aprobaciones') => void;
}

type OrderStatusFilter =
  | 'Todas'
  | 'Urgentes'
  | 'Sin asignar'
  | 'Permisos'
  | 'En Curso'
  | 'Cierres / PDF'
  | 'Completadas';

type AttentionTab = 'urgentes' | 'preventivas' | 'herramientas';

function getDefaultPhotoByCategory(category?: string): string {
  return PHOTO_ASSETS[resolveCategoryPhotoKey(category)];
}

function formatReadableSpanishDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const formatted = new Intl.DateTimeFormat('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function extractFirstName(displayName?: string | null): string {
  const clean = (displayName ?? '').trim();
  if (!clean) return '';
  return clean.split(/\s+/)[0] ?? '';
}

export const OperationsView: React.FC<OperationsViewProps> = ({
  company,
  currentUser = null,
  comfortTextMode = false,
  onToggleComfortTextMode,
  clients,
  templateConfig,
  fieldReports,
  invoices = [],
  workOrders,
  crews,
  sites,
  assets,
  tools = [],
  users = [],
  onNavigateTab,
  onAutoAssign,
  onAssignCrew,
  onAssignPersonnel,
  onUpdateSiteAddress,
  onUpdateOrderStatus,
  onAddPhoto,
  onTogglePermitCheck,
  onApprovePermit,
  onCreateWorkOrder,
  onOpenRouteOnMap,
  onOpenFieldExecution,
  onOpenFieldReportPrint,
  onOpenTechnicalClosure,
  onGenerateCorrectiveOrder,
  canManageSchedule = true,
  onScheduleOrder,
  onOpenCommandBoardTab,
  onOpenCreateActivity,
  onAttachOrderPdf,
  onResolveOrderPdfDataUrl,
  onResolveEmergencyMediaDataUrl,
  onOpenPermitsControl,
  onUpdateWorkOrder,
  onAddCustomCategory,
  effectiveRole,
  attendanceLogs = [],
  approvalRequests = [],
  onOpenManagementSection,
}) => {
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('Todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [expandedPersonnelOrderId, setExpandedPersonnelOrderId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'resumen' | 'emergencia' | 'fotos' | 'permiso'>('resumen');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createAsUrgent, setCreateAsUrgent] = useState(false);
  const pushToast = useToast();
  const [ordersVisibleCount, setOrdersVisibleCount] = useState(30);
  const [attentionTab, setAttentionTab] = useState<AttentionTab>('urgentes');
  const [attentionExpanded, setAttentionExpanded] = useState<boolean>(
    () => workOrders.some((wo) => wo.priority === 'Urgente' && wo.status !== 'Completada')
  );
  const [showAllAttentionItems, setShowAllAttentionItems] = useState<boolean>(false);
  const [workspaceListView, setWorkspaceListView] = useState<'cuadro' | 'detalle'>(
    effectiveRole === 'supervisor' ? 'detalle' : 'cuadro'
  );

  useEffect(() => {
    setWorkspaceListView(effectiveRole === 'supervisor' ? 'detalle' : 'cuadro');
  }, [effectiveRole]);

  const supervisorShiftMetrics = useMemo(() => {
    const todayLogs = attendanceLogs.filter((l) => l.date === REFERENCE_DATE_ISO);
    const activeCheckIns = todayLogs.filter((l) => !l.checkOutTime).length;
    const lateArrivals = todayLogs.filter((l) => (l.delayMinutes ?? 0) > 10).length;
    const pendingApprovals = approvalRequests.filter((r) => r.status === 'pendiente').length;
    const activeCrews = crews.filter((c) => c.status !== 'Descanso').length;
    return { activeCheckIns, lateArrivals, pendingApprovals, activeCrews };
  }, [attendanceLogs, approvalRequests, crews]);

  const ordersSectionRef = useRef<HTMLElement | null>(null);
  const attentionSectionRef = useRef<HTMLElement | null>(null);

  const suggestedCreateOtFolio = useMemo(() => {
    const existingFolios = [
      ...workOrders.map((w) => w.otFolio ?? ''),
      ...fieldReports.map((r) => r.otFolio),
    ].filter(Boolean);
    return allocateNextOtFolio(templateConfig.nextOtFolio, existingFolios).folio;
  }, [templateConfig.nextOtFolio, workOrders, fieldReports]);

  const technicianDirectory = useMemo(
    () => buildTechnicianDirectory(users, crews),
    [users, crews]
  );

  // Create form state
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newSiteId, setNewSiteId] = useState(sites[0]?.id ?? '');
  const [newCategory, setNewCategory] = useState<AssetCategory>('Cortina Metálica');
  const [newServiceType, setNewServiceType] = useState<ServiceType>('preventiva_cortinas');
  const [newPurchaseOrder, setNewPurchaseOrder] = useState('');
  const [newOtFolio, setNewOtFolio] = useState('');
  const [newIsAutoSuggestedOt, setNewIsAutoSuggestedOt] = useState(true);
  const [newOtAutoClearedNotice, setNewOtAutoClearedNotice] = useState(false);
  const [newPriority, setNewPriority] = useState<WorkOrderPriority>('Normal');
  const [newCrewId, setNewCrewId] = useState<string | null>(null);
  const [newAssignedMemberUids, setNewAssignedMemberUids] = useState<string[]>([]);
  const [newWorkshopTime, setNewWorkshopTime] = useState('');
  const [newStoreTime, setNewStoreTime] = useState('');
  const [newLeaveUnscheduled, setNewLeaveUnscheduled] = useState<boolean>(true);
  const [newOtPdf, setNewOtPdf] = useState<ClosureAttachmentRef | null>(null);
  const [newOcPdf, setNewOcPdf] = useState<ClosureAttachmentRef | null>(null);
  const [newEmergencyBriefing, setNewEmergencyBriefing] = useState<EmergencyBriefingInfo>({
    adminSuggestions: '',
    media: [],
  });
  const [editEmergencyBriefingDraft, setEditEmergencyBriefingDraft] =
    useState<EmergencyBriefingInfo>({
      adminSuggestions: '',
      media: [],
    });
  const [previewCreatePdf, setPreviewCreatePdf] = useState<ClosureAttachmentRef | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Photo form state inside detail modal
  const [photoStage, setPhotoStage] = useState<'Antes' | 'Durante' | 'Después'>('Durante');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string>('');
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Permit edit & print state
  const [permitNotesDraft, setPermitNotesDraft] = useState('');
  const [permitSupervisorDraft, setPermitSupervisorDraft] = useState('');
  const [permitValidFromDraft, setPermitValidFromDraft] = useState('');
  const [permitValidUntilDraft, setPermitValidUntilDraft] = useState('');
  const [permitTypeDraft, setPermitTypeDraft] = useState('');
  const [permitRiskLevelDraft, setPermitRiskLevelDraft] = useState<PermitRiskLevel>('Normal');
  const [printPermitOrder, setPrintPermitOrder] = useState<WorkOrder | null>(null);

  const permitsSummary = useMemo(
    () => summarizePermits(workOrders, REFERENCE_DATE_ISO),
    [workOrders]
  );

  const siteMap = useMemo(() => {
    const map: Record<string, SiteLocation> = {};
    for (const s of sites) map[s.id] = s;
    return map;
  }, [sites]);

  const crewMap = useMemo(() => {
    const map: Record<string, CrewTeam> = {};
    for (const c of crews) map[c.id] = c;
    return map;
  }, [crews]);

  const clientMap = useMemo(() => {
    const map: Record<string, ClientAccount> = {};
    for (const cl of clients) map[cl.id] = cl;
    return map;
  }, [clients]);

  const reportByOrderId = useMemo(() => {
    const map = new Map<string, FieldExecutionRecord>();
    for (const fr of fieldReports) {
      map.set(fr.workOrderId, fr);
    }
    return map;
  }, [fieldReports]);

  const urgentActiveOrders = useMemo(
    () => workOrders.filter((wo) => wo.priority === 'Urgente' && wo.status !== 'Completada'),
    [workOrders]
  );

  const unassignedCount = useMemo(
    () =>
      workOrders.filter(
        (wo) =>
          !wo.assignedCrewId &&
          (wo.assignedMemberUids?.length ?? 0) === 0 &&
          wo.status !== 'Completada'
      ).length,
    [workOrders]
  );

  const pendingPermitsCount = useMemo(
    () =>
      workOrders.filter((wo) => wo.status !== 'Completada' && wo.permit.status !== 'Aprobado')
        .length,
    [workOrders]
  );

  const homeAlerts = useMemo(
    () =>
      detectOperationalHomeAlerts({
        assets,
        sites,
        tools,
        workOrders,
        users,
        crews,
        referenceDateIso: REFERENCE_DATE_ISO,
        referenceNowIso: `${REFERENCE_DATE_ISO}T16:30:00Z`,
        preventiveWindowDays: 15,
      }),
    [assets, sites, tools, workOrders, users, crews]
  );

  const activeOrdersCount = useMemo(
    () => workOrders.filter((wo) => wo.status !== 'Completada').length,
    [workOrders]
  );

  const completedOrdersCount = useMemo(
    () => workOrders.filter((wo) => wo.status === 'Completada').length,
    [workOrders]
  );

  const closureReadyCount = useMemo(
    () =>
      workOrders.filter((wo) => {
        const fr = reportByOrderId.get(wo.id);
        const stage = deriveTechnicalClosureStage(wo, fr, invoices);
        return Boolean(fr) || wo.status === 'Completada' || stage === 'esperando_oc_emergencia';
      }).length,
    [workOrders, reportByOrderId, invoices]
  );

  const pendingSupervisorReviews = useMemo(
    () =>
      workOrders
        .map((wo) => {
          const fr = reportByOrderId.get(wo.id);
          if (!fr || fr.status !== 'Cerrado Técnico') return null;
          const reviewStatus = fr.officeReview?.status ?? 'Pendiente Revisión';
          if (reviewStatus === 'Aprobado Oficina') return null;
          return { order: wo, report: fr, reviewStatus };
        })
        .filter((x): x is { order: WorkOrder; report: FieldExecutionRecord; reviewStatus: 'Pendiente Revisión' | 'Observado' } => Boolean(x)),
    [workOrders, reportByOrderId]
  );

  const canReviewReports = effectiveRole !== 'operario';

  const toolsAndKitsAlertCount =
    homeAlerts.overdueToolAlerts.length + homeAlerts.fixedKitReplacementAlerts.length;
  const totalAttentionCount = urgentActiveOrders.length + homeAlerts.totalAlerts;

  const effectiveAttentionTab: AttentionTab = useMemo(() => {
    if (attentionTab === 'urgentes' && urgentActiveOrders.length > 0) return 'urgentes';
    if (attentionTab === 'preventivas' && homeAlerts.preventiveAlerts.length > 0)
      return 'preventivas';
    if (attentionTab === 'herramientas' && toolsAndKitsAlertCount > 0) return 'herramientas';
    if (urgentActiveOrders.length > 0) return 'urgentes';
    if (homeAlerts.preventiveAlerts.length > 0) return 'preventivas';
    return 'herramientas';
  }, [
    attentionTab,
    urgentActiveOrders.length,
    homeAlerts.preventiveAlerts.length,
    toolsAndKitsAlertCount,
  ]);

  const scrollToSection = (ref: React.RefObject<HTMLElement | null>) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const jumpToOrdersWithFilter = (nextFilter: OrderStatusFilter) => {
    setStatusFilter(nextFilter);
    setSearchTerm('');
    setWorkspaceListView('detalle');
    window.setTimeout(() => {
      ordersSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const openAttentionPanel = (tab?: AttentionTab) => {
    if (tab) setAttentionTab(tab);
    setAttentionExpanded(true);
    scrollToSection(attentionSectionRef);
  };

  const readableDate = useMemo(() => formatReadableSpanishDate(REFERENCE_DATE_ISO), []);
  const greetingFirstName = useMemo(
    () => extractFirstName(currentUser?.displayName),
    [currentUser?.displayName]
  );

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return workOrders.filter((wo) => {
      if (statusFilter === 'Urgentes' && wo.priority !== 'Urgente') return false;
      if (
        statusFilter === 'Sin asignar' &&
        (Boolean(wo.assignedCrewId) ||
          (wo.assignedMemberUids?.length ?? 0) > 0 ||
          wo.status === 'Completada')
      )
        return false;
      if (
        statusFilter === 'Permisos' &&
        (wo.status === 'Completada' || wo.permit.status === 'Aprobado')
      )
        return false;
      if (statusFilter === 'En Curso' && wo.status !== 'En Camino' && wo.status !== 'En Sitio')
        return false;
      if (statusFilter === 'Cierres / PDF') {
        const fr = reportByOrderId.get(wo.id);
        const stage = deriveTechnicalClosureStage(wo, fr, invoices);
        if (!fr && wo.status !== 'Completada' && stage !== 'esperando_oc_emergencia') return false;
      }
      if (statusFilter === 'Completadas' && wo.status !== 'Completada') return false;
      if (!q) return true;
      const site = siteMap[wo.siteId];
      const crew = wo.assignedCrewId ? crewMap[wo.assignedCrewId] : undefined;
      return (
        wo.title.toLowerCase().includes(q) ||
        wo.code.toLowerCase().includes(q) ||
        (wo.otFolio?.toLowerCase().includes(q) ?? false) ||
        wo.category.toLowerCase().includes(q) ||
        (site?.name.toLowerCase().includes(q) ?? false) ||
        (site?.code?.toLowerCase().includes(q) ?? false) ||
        (crew?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [workOrders, statusFilter, searchTerm, siteMap, crewMap, reportByOrderId, invoices]);

  const selectedOrder = useMemo(
    () => workOrders.find((wo) => wo.id === selectedOrderId) ?? null,
    [workOrders, selectedOrderId]
  );

  const openOrderDetail = (
    order: WorkOrder,
    initialTab: 'resumen' | 'emergencia' | 'fotos' | 'permiso' = 'resumen'
  ) => {
    setSelectedOrderId(order.id);
    setDetailTab(initialTab);
    setEditEmergencyBriefingDraft(
      order.emergencyBriefing
        ? {
            adminSuggestions: order.emergencyBriefing.adminSuggestions ?? '',
            media: [...(order.emergencyBriefing.media ?? [])],
            updatedAt: order.emergencyBriefing.updatedAt,
            updatedByName: order.emergencyBriefing.updatedByName,
          }
        : { adminSuggestions: '', media: [] }
    );
    setPermitNotesDraft(order.permit.notes);
    setPermitSupervisorDraft(order.permit.siteSupervisor);
    const resolved = resolvePermitValidityDates(order.permit, order.scheduledDate, order.permit.approvedAt, REFERENCE_DATE_ISO);
    setPermitValidFromDraft(order.permit.validFrom || resolved.validFrom);
    setPermitValidUntilDraft(order.permit.validUntil || resolved.validUntil);
    setPermitTypeDraft(order.permit.permitType || 'Ingreso General y Garita');
    setPermitRiskLevelDraft(order.permit.riskLevel || 'Normal');
    setPhotoCaption('');
    setPhotoPreviewUrl('');
    setPhotoError(null);
  };

  const handleAutoAssignClick = () => {
    const count = onAutoAssign();
    if (count > 0) {
      pushToast(
        `Asignación automática completada: ${count} ${count === 1 ? 'orden asignada' : 'órdenes asignadas'} por especialidad, cercanía y carga operativa.`
      );
    } else {
      pushToast('Todas las órdenes activas ya cuentan con una cuadrilla asignada.');
    }
  };

  const openCreateModal = (urgent: boolean, defaultUnscheduled?: boolean) => {
    const defaultSiteId = sites[0]?.id ?? '';
    setCreateAsUrgent(urgent);
    setNewPriority(urgent ? 'Urgente' : 'Normal');
    setNewServiceType(urgent ? 'emergencia' : 'preventiva_cortinas');
    setNewPurchaseOrder('');
    setNewOtFolio(suggestedCreateOtFolio);
    setNewIsAutoSuggestedOt(true);
    setNewOtAutoClearedNotice(false);
    setNewTitle('');
    setNewDescription('');
    setNewSiteId(defaultSiteId);
    setNewCategory(
      defaultSiteId
        ? suggestPrimaryCategoryForSite(defaultSiteId, assets, 'Cortina Metálica')
        : 'Cortina Metálica'
    );
    setNewCrewId(null);
    setNewAssignedMemberUids([]);
    setNewWorkshopTime('');
    setNewStoreTime(urgent ? '17:15' : '');
    setNewLeaveUnscheduled(defaultUnscheduled !== undefined ? defaultUnscheduled : !urgent);
    setNewOtPdf(null);
    setNewOcPdf(null);
    setNewEmergencyBriefing({ adminSuggestions: '', media: [] });
    setPreviewCreatePdf(null);
    setFormError(null);
    setShowCreateModal(true);
  };

  const handleNewOtPdfChange = (nextPdf: ClosureAttachmentRef | null) => {
    setNewOtPdf(nextPdf);
    const transition = resolveDraftOtFolioOnOtPdfChange({
      currentFolio: newOtFolio,
      isAutoSuggested: newIsAutoSuggestedOt,
      otPdf: nextPdf,
      suggestedFolio: suggestedCreateOtFolio,
    });
    setNewOtFolio(transition.otFolio);
    setNewIsAutoSuggestedOt(transition.isAutoSuggested);
    setNewOtAutoClearedNotice(transition.clearedAutoSuggested);
  };

  const handleSelectCreateSite = (siteId: string) => {
    setNewSiteId(siteId);
    setNewCategory(suggestPrimaryCategoryForSite(siteId, assets, newCategory));
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newSiteId) {
      setFormError('Ingresa un título descriptivo y selecciona el local comercial.');
      return;
    }

    const site = siteMap[newSiteId];
    const trimmedOt = newOtFolio.trim().slice(0, 24);
    const finalOtFolio = trimmedOt || undefined;
    const codeSeq = finalOtFolio || suggestedCreateOtFolio;
    const prefix = company?.codePrefix || 'OT';
    const durationMin = newPriority === 'Urgente' ? 90 : 120;

    const times = resolveWorkOrderScheduleTimes({
      workshopTime: newWorkshopTime,
      storeTime: newStoreTime,
      scheduledTime: newStoreTime || (createAsUrgent ? '17:15' : '07:00'),
      leaveUnscheduled: newLeaveUnscheduled,
    });

    const hasPersonnel = Boolean(newCrewId || newAssignedMemberUids.length > 0);
    const win = times.scheduledTime
      ? getOrderTimeWindow({
          scheduledTime: times.scheduledTime,
          estimatedDurationMin: durationMin,
        })
      : null;

    const order: WorkOrder = {
      id: `wo-${Date.now()}`,
      code: `${prefix}-2026-${codeSeq}`,
      ...(finalOtFolio ? { otFolio: finalOtFolio } : {}),
      isAutoSuggestedOtFolio: Boolean(finalOtFolio && newIsAutoSuggestedOt),
      serviceType: newServiceType,
      purchaseOrderNumber: newPurchaseOrder.trim() || undefined,
      title: newTitle.trim(),
      description:
        newDescription.trim() ||
        'Orden de servicio técnico registrada desde consola operativa.',
      siteId: newSiteId,
      category: newCategory,
      priority: newPriority,
      status: hasPersonnel ? (newPriority === 'Urgente' ? 'En Camino' : 'Pendiente') : 'Pendiente',
      assignedCrewId: newCrewId,
      assignedMemberUids: newAssignedMemberUids,
      assignmentMode: hasPersonnel ? 'Manual' : 'Sin asignar',
      scheduledDate: newLeaveUnscheduled ? '' : REFERENCE_DATE_ISO,
      scheduledTime: times.scheduledTime,
      ...(times.workshopTime ? { workshopTime: times.workshopTime } : {}),
      ...(times.storeTime ? { storeTime: times.storeTime } : {}),
      estimatedDurationMin: durationMin,
      estimatedArrivalMin: hasPersonnel ? 18 : undefined,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-2026-${890 + workOrders.length}`,
        status: 'Borrador',
        siteSupervisor: site?.contactName ?? 'Responsable del local',
        scheduledWindow: newLeaveUnscheduled
          ? 'Por programar en calendario'
          : win
          ? `${win.startLabel} – ${win.endLabel}`
          : `${times.scheduledTime} – 10:00`,
        workTypeTags: [newCategory, SERVICE_TYPE_LABELS[newServiceType]],
        notes: site?.accessNotes ?? '',
        checklist: [
          { id: 'c1', label: 'Nómina de técnicos y seguros vigentes verificados', checked: true },
          { id: 'c2', label: 'Señalización de área de intervención y EPP completo', checked: false },
          { id: 'c3', label: 'Autorización del responsable del establecimiento', checked: false },
        ],
      },
      laborCost:
        company?.currency === 'CLP'
          ? newPriority === 'Urgente'
            ? 280000
            : 185000
          : newPriority === 'Urgente'
          ? 320
          : 210,
      partsCost: 0,
      ...(() => {
        const attachments = mergeActivityPdfAttachments([], newOtPdf, newOcPdf);
        return attachments.length > 0
          ? {
              technicalClosure: {
                isEmergencyWithoutPriorOc:
                  newServiceType === 'emergencia' && !newPurchaseOrder.trim(),
                attachments,
              },
            }
          : {};
      })(),
      ...(() => {
        if (!isEmergencyOrder({ serviceType: newServiceType, priority: newPriority })) {
          return {};
        }
        const sanitized = sanitizeEmergencyBriefing(newEmergencyBriefing);
        return sanitized ? { emergencyBriefing: sanitized } : {};
      })(),
    };

    onCreateWorkOrder(order);
    setShowCreateModal(false);
    pushToast(
      newLeaveUnscheduled
        ? `Actividad ${order.code}${finalOtFolio ? ` (OT N° ${finalOtFolio})` : ''} creada como "Por programar" en el Cuadro de Mando para ${site?.name ?? 'el local seleccionado'}.`
        : `Orden ${order.code}${finalOtFolio ? ` (Folio OT N° ${finalOtFolio})` : ''} creada para ${site?.name ?? 'el local seleccionado'}.`
    );
  };

  const handlePhotoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoPreviewUrl(reader.result);
        setPhotoError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSavePhoto = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    if (!photoCaption.trim()) {
      setPhotoError('Agrega una observación técnica para el reporte fotográfico.');
      return;
    }
    const assignedCrew = selectedOrder.assignedCrewId
      ? crewMap[selectedOrder.assignedCrewId]
      : undefined;
    const imageUrl =
      photoPreviewUrl || getDefaultPhotoByCategory(selectedOrder.category) || PHOTO_ASSETS.emergencyDoor;

    onAddPhoto(selectedOrder.id, {
      id: `ph-${Date.now()}`,
      stage: photoStage,
      caption: photoCaption.trim(),
      timestamp: `${REFERENCE_DATE_ISO} ${new Date().toTimeString().slice(0, 5)}`,
      author: assignedCrew?.leadName ?? 'Supervisor Operativo',
      imageUrl,
    });
    setPhotoCaption('');
    setPhotoPreviewUrl('');
    setPhotoError(null);
  };

  const handleDownloadPermitPdf = (order: WorkOrder) => {
    const site = siteMap[order.siteId];
    const crew = order.assignedCrewId ? crewMap[order.assignedCrewId] : undefined;
    const doc = createWorkPermitPdfDocument({
      companyName: company?.name ?? 'VigiaOps',
      order,
      site,
      crew,
    });
    const safePermit = order.permit.permitNumber.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    downloadPdfDocument(`permiso-${safePermit}-${order.code.toLowerCase()}.pdf`, doc);
    pushToast(`Permiso de trabajo ${order.permit.permitNumber} descargado en formato PDF.`);
  };

  return (
    <div className="space-y-6">
      {/* ZONE 1: Executive Welcome Header + 1-Click Quick Actions */}
      <section
        aria-label="Bienvenida y acciones rápidas"
        className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-medium text-slate-600">
              {company?.name ?? 'Consola Operativa'}
              <span aria-hidden="true"> · </span>
              <span>{readableDate}</span>
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mt-1">
              {greetingFirstName ? `Hola, ${greetingFirstName}` : 'Panel principal de operaciones'}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 mt-1">
              Elige una acción rápida para crear órdenes, despachar cuadrillas o revisar informes en un clic.
            </p>
          </div>

          {onToggleComfortTextMode && (
            <button
              type="button"
              onClick={onToggleComfortTextMode}
              aria-pressed={comfortTextMode}
              className={`min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start md:self-center cursor-pointer border ${
                comfortTextMode
                  ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                  : 'bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Type className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{comfortTextMode ? 'Texto grande: Activado' : 'Agrandar texto'}</span>
            </button>
          )}
        </div>

        {effectiveRole === 'supervisor' && (
          <div
            aria-label="Control de turno del día"
            className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">Control de Turno del Día</h2>
              </div>
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                {supervisorShiftMetrics.activeCrews} de {crews.length} cuadrillas activas
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenManagementSection?.('asistencia')}
                className="min-h-[60px] px-3.5 py-2.5 rounded-xl bg-white hover:bg-blue-50/60 border border-slate-200 hover:border-blue-300 text-left transition-colors cursor-pointer"
              >
                <span className="block text-xs font-semibold text-slate-600">
                  En turno ahora
                </span>
                <span className="block text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                  {supervisorShiftMetrics.activeCheckIns}
                </span>
                <span className="block text-xs text-blue-700 font-medium">
                  Ver asistencia →
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenManagementSection?.('asistencia')}
                className={`min-h-[60px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  supervisorShiftMetrics.lateArrivals > 0
                    ? 'bg-amber-50 hover:bg-amber-100/80 border-amber-300'
                    : 'bg-white hover:bg-slate-100 border-slate-200'
                }`}
              >
                <span className="block text-xs font-semibold text-slate-700">
                  Atrasos (&gt;10 min)
                </span>
                <span
                  className={`block text-xl font-bold tabular-nums mt-0.5 ${
                    supervisorShiftMetrics.lateArrivals > 0 ? 'text-amber-800' : 'text-emerald-700'
                  }`}
                >
                  {supervisorShiftMetrics.lateArrivals}
                </span>
                <span className="block text-xs text-slate-600 font-medium">
                  {supervisorShiftMetrics.lateArrivals > 0 ? 'Revisar atrasos →' : 'Sin atrasos hoy'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onOpenManagementSection?.('aprobaciones')}
                className={`min-h-[60px] px-3.5 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  supervisorShiftMetrics.pendingApprovals > 0
                    ? 'bg-rose-50 hover:bg-rose-100/80 border-rose-300'
                    : 'bg-white hover:bg-slate-100 border-slate-200'
                }`}
              >
                <span className="block text-xs font-semibold text-slate-700">
                  Aprobaciones pendientes
                </span>
                <span
                  className={`block text-xl font-bold tabular-nums mt-0.5 ${
                    supervisorShiftMetrics.pendingApprovals > 0
                      ? 'text-rose-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {supervisorShiftMetrics.pendingApprovals}
                </span>
                <span className="block text-xs text-slate-600 font-medium">
                  {supervisorShiftMetrics.pendingApprovals > 0
                    ? 'Ir a bandeja →'
                    : 'Todo al día'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab?.('mapa')}
                className="min-h-[60px] px-3.5 py-2.5 rounded-xl bg-white hover:bg-blue-50/60 border border-slate-200 hover:border-blue-300 text-left transition-colors cursor-pointer"
              >
                <span className="block text-xs font-semibold text-slate-600">
                  Cuadrillas activas
                </span>
                <span className="block text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                  {supervisorShiftMetrics.activeCrews}
                </span>
                <span className="block text-xs text-blue-700 font-medium">
                  Ubicar en mapa →
                </span>
              </button>
            </div>
          </div>
        )}

        {/* 1-Click Quick Action Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {/* 1. Primary Action: Nueva Actividad */}
          <button
            type="button"
            onClick={() => openCreateModal(false)}
            className="min-h-[82px] p-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-left flex items-center gap-3.5 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
          >
            <span className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Plus className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold leading-snug">Nueva Actividad</span>
              <span className="block text-xs sm:text-sm text-blue-100 mt-0.5 leading-snug">
                Crear actividad con buscador de local
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-blue-200 shrink-0" aria-hidden="true" />
          </button>

          {/* 2. Urgent Action: Registrar Emergencia */}
          <button
            type="button"
            onClick={() => openCreateModal(true)}
            className="min-h-[82px] p-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-left flex items-center gap-3.5 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-red-600 focus:ring-offset-2"
          >
            <span className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold leading-snug">Registrar Emergencia</span>
              <span className="block text-xs sm:text-sm text-red-100 mt-0.5 leading-snug">
                Avería crítica y despacho inmediato
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-red-200 shrink-0" aria-hidden="true" />
          </button>

          {/* 3. Auto-assign crews */}
          <button
            type="button"
            onClick={handleAutoAssignClick}
            className="min-h-[82px] p-4 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-slate-900 text-left flex items-center gap-3.5 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
          >
            <span className="w-12 h-12 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-slate-900 leading-snug">
                Asignar Cuadrillas
              </span>
              <span className="block text-xs sm:text-sm text-slate-700 mt-0.5 leading-snug tabular-nums">
                {unassignedCount > 0
                  ? `${unassignedCount} ${unassignedCount === 1 ? 'obra sin asignar' : 'obras sin asignar'} · Automático`
                  : 'Todas las obras tienen cuadrilla'}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
          </button>

          {/* 4. Today's Schedule */}
          <button
            type="button"
            onClick={() => onNavigateTab?.('agenda')}
            className="min-h-[82px] p-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-900 text-left flex items-center gap-3.5 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
          >
            <span className="w-12 h-12 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <CalendarDays className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-slate-900 leading-snug">
                Agenda de Hoy
              </span>
              <span className="block text-xs sm:text-sm text-slate-600 mt-0.5 leading-snug">
                Turnos, horarios y programación
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          {/* 5. Crews GPS Map */}
          <button
            type="button"
            onClick={() => onNavigateTab?.('mapa')}
            className="min-h-[82px] p-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-900 text-left flex items-center gap-3.5 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
          >
            <span className="w-12 h-12 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <MapPin className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-slate-900 leading-snug">
                Mapa de Cuadrillas
              </span>
              <span className="block text-xs sm:text-sm text-slate-600 mt-0.5 leading-snug tabular-nums">
                {crews.filter((c) => c.status !== 'Descanso').length} de {crews.length} equipos en ruta
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          {/* 6. Reports & Technical Closures */}
          <button
            type="button"
            onClick={() => jumpToOrdersWithFilter('Cierres / PDF')}
            className="min-h-[82px] p-4 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-900 text-left flex items-center gap-3.5 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
          >
            <span className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center shrink-0">
              <FileText className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-slate-900 leading-snug">
                {onOpenTechnicalClosure ? 'Informes y Cierres' : 'Informes PDF'}
              </span>
              <span className="block text-xs sm:text-sm text-slate-600 mt-0.5 leading-snug tabular-nums">
                {onOpenTechnicalClosure
                  ? `${closureReadyCount} ${
                      closureReadyCount === 1
                        ? 'orden con informe o PDF'
                        : 'órdenes con informe o PDF'
                    }`
                  : `${closureReadyCount} ${
                      closureReadyCount === 1 ? 'informe disponible' : 'informes disponibles'
                    }`}
              </span>
            </span>
            <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          {/* 7. Permits Control Button */}
          <button
            type="button"
            onClick={() => {
              if (onOpenPermitsControl) {
                onOpenPermitsControl();
              } else {
                jumpToOrdersWithFilter('Permisos');
              }
            }}
            className={`sm:col-span-2 lg:col-span-3 min-h-[70px] p-4 rounded-xl border text-left flex items-center gap-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
              permitsSummary.atRiskCount > 0
                ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-950 shadow-xs'
                : 'bg-white hover:bg-slate-50 border-slate-200 hover:border-slate-300 text-slate-900'
            }`}
          >
            <span
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                permitsSummary.atRiskCount > 0
                  ? 'bg-rose-600 text-white'
                  : 'bg-blue-50 text-blue-700'
              }`}
            >
              <ShieldAlert className="w-6 h-6" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold leading-snug">
                Control de Permisos
              </span>
              <span className="block text-xs sm:text-sm mt-0.5 leading-snug truncate">
                {permitsSummary.atRiskCount > 0
                  ? `${permitsSummary.atRiskCount} en riesgo (${permitsSummary.expiredCount} vencidos · ${permitsSummary.expiringSoonCount + permitsSummary.expiringTodayCount} por vencer)`
                  : `${permitsSummary.validCount} vigentes · Alertas preventivas`}
              </span>
            </span>
            <ChevronRight
              className={`w-5 h-5 shrink-0 ${
                permitsSummary.atRiskCount > 0 ? 'text-rose-600' : 'text-slate-400'
              }`}
              aria-hidden="true"
            />
          </button>
        </div>
      </section>

      {/* ZONE 2: 4 Large Clickable Interactive KPI Cards */}
      <section
        aria-label="Resumen rápido del día"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4"
      >
        <button
          type="button"
          onClick={() => jumpToOrdersWithFilter('Todas')}
          className={`bg-white rounded-2xl p-5 text-left transition-colors cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            statusFilter === 'Todas'
              ? 'border-blue-600 ring-1 ring-blue-600'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="block text-sm font-semibold text-slate-700">Obras activas hoy</span>
          <span className="block text-3xl sm:text-4xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {activeOrdersCount}
          </span>
          <span className="block text-xs sm:text-sm text-slate-600 mt-1.5 tabular-nums">
            {completedOrdersCount}{' '}
            {completedOrdersCount === 1 ? 'finalizada' : 'finalizadas'} · Ver todas
          </span>
        </button>

        <button
          type="button"
          onClick={() => jumpToOrdersWithFilter('Sin asignar')}
          className={`bg-white rounded-2xl p-5 text-left transition-colors cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            statusFilter === 'Sin asignar'
              ? 'border-blue-600 ring-1 ring-blue-600'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="block text-sm font-semibold text-slate-700">Faltan asignar</span>
          <span
            className={`block text-3xl sm:text-4xl font-bold mt-1.5 tabular-nums ${
              unassignedCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {unassignedCount}
          </span>
          <span className="block text-xs sm:text-sm text-slate-600 mt-1.5">
            {unassignedCount > 0 ? 'Clic para asignar cuadrilla' : 'Cobertura completa hoy'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (onOpenPermitsControl) {
              onOpenPermitsControl();
            } else {
              jumpToOrdersWithFilter('Permisos');
            }
          }}
          className={`bg-white rounded-2xl p-5 text-left transition-colors cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
            permitsSummary.atRiskCount > 0
              ? 'border-rose-300 ring-1 ring-rose-300 hover:border-rose-400'
              : statusFilter === 'Permisos'
              ? 'border-blue-600 ring-1 ring-blue-600'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="block text-sm font-semibold text-slate-700">Permisos y Vigencias</span>
            {permitsSummary.atRiskCount > 0 && (
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800">
                Riesgo
              </span>
            )}
          </div>
          <span
            className={`block text-3xl sm:text-4xl font-bold mt-1.5 tabular-nums ${
              permitsSummary.expiredCount > 0
                ? 'text-rose-700'
                : permitsSummary.atRiskCount > 0
                ? 'text-amber-800'
                : pendingPermitsCount > 0
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            {permitsSummary.atRiskCount > 0 ? permitsSummary.atRiskCount : pendingPermitsCount}
          </span>
          <span className="flex items-center gap-1.5 text-xs sm:text-sm text-slate-600 mt-1.5">
            {permitsSummary.expiredCount > 0 ? (
              <>
                <ShieldAlert className="w-3.5 h-3.5 text-rose-700 shrink-0" aria-hidden="true" />
                <span>
                  {permitsSummary.expiredCount} vencido{permitsSummary.expiredCount === 1 ? '' : 's'} · Gestionar
                </span>
              </>
            ) : permitsSummary.atRiskCount > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                <span>{permitsSummary.atRiskCount} por vencer · Prorrogar</span>
              </>
            ) : pendingPermitsCount > 0 ? (
              <span>Clic para aprobar accesos</span>
            ) : (
              <span>Todos los permisos al día</span>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            totalAttentionCount > 0
              ? openAttentionPanel()
              : jumpToOrdersWithFilter('Urgentes')
          }
          className={`bg-white rounded-2xl p-5 text-left transition-colors cursor-pointer border focus:outline-none focus:ring-2 focus:ring-blue-600 ${
            urgentActiveOrders.length > 0
              ? 'border-red-300 hover:border-red-400'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <span className="block text-sm font-semibold text-slate-700">Alertas del día</span>
          <span
            className={`block text-3xl sm:text-4xl font-bold mt-1.5 tabular-nums ${
              urgentActiveOrders.length > 0
                ? 'text-red-700'
                : totalAttentionCount > 0
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            {totalAttentionCount}
          </span>
          <span className="block text-xs sm:text-sm text-slate-600 mt-1.5 tabular-nums">
            {urgentActiveOrders.length > 0
              ? `${urgentActiveOrders.length} ${urgentActiveOrders.length === 1 ? 'urgencia activa' : 'urgencias activas'} · Ver`
              : totalAttentionCount > 0
              ? 'Mantención y taller · Ver'
              : 'Todo al día sin alertas'}
          </span>
        </button>
      </section>

      {/* ZONE 2.5: Supervisor Review Queue for Completed Checklists */}
      {canReviewReports && pendingSupervisorReviews.length > 0 && (
        <section
          aria-label="Informes y check list pendientes de revisión por supervisor"
          className="bg-amber-50/80 border border-amber-300 rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <ClipboardCheck className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-amber-950">
                  Informes pendientes de revisión y confirmación ({pendingSupervisorReviews.length})
                </h2>
                <p className="text-xs text-amber-900 mt-0.5">
                  Revisa las fotografías de respaldo y confirma el visado técnico de los check list finalizados por terreno.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => jumpToOrdersWithFilter('Cierres / PDF')}
              className="min-h-[38px] px-3 py-1.5 bg-white hover:bg-amber-100 border border-amber-300 text-amber-950 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
            >
              Ver todos en Cierres / PDF
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {pendingSupervisorReviews.slice(0, 6).map(({ order: reviewOrder, report: reviewReport, reviewStatus }) => {
              const reviewSite = siteMap[reviewOrder.siteId];
              return (
                <div
                  key={reviewReport.id}
                  className="bg-white border border-amber-200 rounded-xl p-3 flex flex-col justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-bold text-slate-900">
                        {reviewOrder.code} · N° {reviewReport.otFolio}
                      </span>
                      <span
                        className={`font-semibold ${
                          reviewStatus === 'Observado' ? 'text-red-700' : 'text-amber-800'
                        }`}
                      >
                        {reviewStatus}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 truncate mt-1">
                      {reviewSite?.name ?? reviewOrder.title}
                    </p>
                    <p className="text-[11px] text-slate-600 truncate">
                      {SERVICE_TYPE_LABELS[reviewReport.serviceType]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenFieldReportPrint(reviewOrder, reviewReport)}
                    className="min-h-[38px] w-full px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FileCheck2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Revisar y confirmar informe
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ZONE 3: Unified, Collapsible "Requiere tu atención hoy" Panel */}
      {totalAttentionCount > 0 && (
        <section
          ref={attentionSectionRef}
          aria-label="Avisos que requieren tu atención"
          className={`bg-white rounded-2xl overflow-hidden border ${
            urgentActiveOrders.length > 0 ? 'border-red-200' : 'border-slate-200'
          }`}
        >
          {/* Compact Summary Header Bar */}
          <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className={`w-5 h-5 shrink-0 ${
                    urgentActiveOrders.length > 0 ? 'text-red-600' : 'text-amber-600'
                  }`}
                  aria-hidden="true"
                />
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Requiere tu atención hoy ({totalAttentionCount})
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 tabular-nums">
                <span className={urgentActiveOrders.length > 0 ? 'font-semibold text-red-700' : ''}>
                  {urgentActiveOrders.length}{' '}
                  {urgentActiveOrders.length === 1 ? 'urgencia' : 'urgencias'}
                </span>
                <span aria-hidden="true"> · </span>
                <span>
                  {homeAlerts.preventiveAlerts.length}{' '}
                  {homeAlerts.preventiveAlerts.length === 1
                    ? 'mantención próxima'
                    : 'mantenciones próximas'}
                </span>
                <span aria-hidden="true"> · </span>
                <span>
                  {toolsAndKitsAlertCount}{' '}
                  {toolsAndKitsAlertCount === 1
                    ? 'aviso de taller o kit'
                    : 'avisos de taller o kits'}
                </span>
              </p>
            </div>

            <button
              type="button"
              onClick={() => setAttentionExpanded((prev) => !prev)}
              aria-expanded={attentionExpanded}
              className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
            >
              <span>{attentionExpanded ? 'Ocultar avisos' : 'Revisar avisos'}</span>
              {attentionExpanded ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {attentionExpanded && (
            <div className="border-t border-slate-200">
              {/* Segmented Attention Tabs */}
              <div className="px-4 sm:px-5 pt-3.5 pb-3 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="Categorías de avisos"
                  className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveAttentionTab === 'urgentes'}
                    onClick={() => {
                      setAttentionTab('urgentes');
                      setShowAllAttentionItems(false);
                    }}
                    className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      effectiveAttentionTab === 'urgentes'
                        ? 'bg-white text-red-700 shadow-xs'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    Urgencias ({urgentActiveOrders.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveAttentionTab === 'preventivas'}
                    onClick={() => {
                      setAttentionTab('preventivas');
                      setShowAllAttentionItems(false);
                    }}
                    className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      effectiveAttentionTab === 'preventivas'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    Mantenciones ({homeAlerts.preventiveAlerts.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveAttentionTab === 'herramientas'}
                    onClick={() => {
                      setAttentionTab('herramientas');
                      setShowAllAttentionItems(false);
                    }}
                    className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                      effectiveAttentionTab === 'herramientas'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    Herramientas y kits ({toolsAndKitsAlertCount})
                  </button>
                </div>

                {effectiveAttentionTab === 'urgentes' && (
                  <button
                    type="button"
                    onClick={() => openCreateModal(true)}
                    className="min-h-[40px] px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Nueva emergencia
                  </button>
                )}
                {effectiveAttentionTab === 'preventivas' && onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('activos')}
                    className="min-h-[40px] px-3.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Ir a Activos y Cortinas</span>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                {effectiveAttentionTab === 'herramientas' && onNavigateTab && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigateTab('herramientas')}
                      className="min-h-[40px] px-3.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Retorno QR taller</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateTab('gestion')}
                      className="min-h-[40px] px-3.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Revisar kits fijos</span>
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>

              {/* Tab 1: Urgent Active Orders */}
              {effectiveAttentionTab === 'urgentes' && (
                <div className="divide-y divide-slate-100">
                  {urgentActiveOrders.length === 0 ? (
                    <p className="p-5 text-sm text-slate-600">
                      No hay averías urgentes pendientes en este momento.
                    </p>
                  ) : (
                    <>
                      {(showAllAttentionItems
                        ? urgentActiveOrders
                        : urgentActiveOrders.slice(0, 3)
                      ).map((wo) => {
                        const site = siteMap[wo.siteId];
                        const crew = wo.assignedCrewId ? crewMap[wo.assignedCrewId] : undefined;
                        return (
                          <div
                            key={wo.id}
                            className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-slate-600">
                                <span className="font-mono font-bold text-red-700">{wo.code}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-slate-900">{site?.name}</span>
                                <span aria-hidden="true">·</span>
                                <span>{wo.category}</span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">Hora {wo.scheduledTime}</span>
                              </div>
                              <p className="text-base font-bold text-slate-900 mt-1">{wo.title}</p>
                              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                                {crew
                                  ? `Cuadrilla: ${crew.name} (${crew.leadName}) · Estado: ${wo.status}${
                                      wo.estimatedArrivalMin ? ` · Llegada ${wo.estimatedArrivalMin} min` : ''
                                    }`
                                  : 'Sin cuadrilla asignada — requiere despacho inmediato'}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => onOpenFieldExecution(wo)}
                                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                                Planilla / OT
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenRouteOnMap(wo.assignedCrewId, wo.siteId)}
                                className="min-h-[44px] px-3.5 py-2 border border-slate-300 hover:bg-slate-50 bg-white text-slate-800 text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                              >
                                <Navigation className="w-4 h-4 text-blue-700" aria-hidden="true" />
                                Ver ruta
                              </button>
                              <button
                                type="button"
                                onClick={() => openOrderDetail(wo, 'resumen')}
                                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                              >
                                Ver detalle
                                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      {urgentActiveOrders.length > 3 && (
                        <div className="px-5 py-3 bg-slate-50/60">
                          <button
                            type="button"
                            onClick={() => setShowAllAttentionItems((prev) => !prev)}
                            className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            {showAllAttentionItems
                              ? 'Mostrar menos urgencias'
                              : `Ver las ${urgentActiveOrders.length} urgencias activas`}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Tab 2: Preventive Maintenance Cycles */}
              {effectiveAttentionTab === 'preventivas' && (
                <div className="divide-y divide-slate-100">
                  {homeAlerts.preventiveAlerts.length === 0 ? (
                    <p className="p-5 text-sm text-slate-600">
                      Todos los equipos y cortinas están al día en los próximos 15 días.
                    </p>
                  ) : (
                    <>
                      {(showAllAttentionItems
                        ? homeAlerts.preventiveAlerts
                        : homeAlerts.preventiveAlerts.slice(0, 4)
                      ).map((item) => (
                        <div
                          key={item.assetId}
                          className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm sm:text-base font-semibold text-slate-900">
                              {item.siteName}
                              <span className="font-normal text-slate-600">
                                {' '}
                                · {item.assetName}
                              </span>
                            </p>
                            <p className="text-xs sm:text-sm text-slate-600 font-mono">
                              Código QR {item.qrCode} · Próxima fecha: {item.nextInspectionDate}
                            </p>
                          </div>
                          <span
                            className={`text-sm font-bold tabular-nums whitespace-nowrap shrink-0 ${
                              item.severity === 'vencido' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {item.daysUntilDue < 0
                              ? `Vencida hace ${Math.abs(item.daysUntilDue)} días`
                              : item.daysUntilDue === 0
                              ? 'Corresponde hoy'
                              : `En ${item.daysUntilDue} días`}
                          </span>
                        </div>
                      ))}
                      {homeAlerts.preventiveAlerts.length > 4 && (
                        <div className="px-5 py-3 bg-slate-50/60">
                          <button
                            type="button"
                            onClick={() => setShowAllAttentionItems((prev) => !prev)}
                            className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            {showAllAttentionItems
                              ? 'Mostrar menos'
                              : `Ver las ${homeAlerts.preventiveAlerts.length} mantenciones próximas`}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Tab 3: Overdue Tools & Fixed Kits */}
              {effectiveAttentionTab === 'herramientas' && (
                <div className="divide-y divide-slate-100">
                  {toolsAndKitsAlertCount === 0 ? (
                    <p className="p-5 text-sm text-slate-600">
                      Todas las herramientas temporales y kits fijos se encuentran al día.
                    </p>
                  ) : (
                    <>
                      {homeAlerts.overdueToolAlerts.map((item) => (
                        <div
                          key={item.toolId}
                          className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm sm:text-base font-semibold text-slate-900">
                              Herramienta vencida · {item.toolName}
                            </p>
                            <p className="text-xs sm:text-sm text-slate-600">
                              <span className="font-mono">{item.qrCode}</span> · En poder de{' '}
                              {item.crewName}
                            </p>
                          </div>
                          <span className="text-sm font-bold text-red-700 tabular-nums whitespace-nowrap shrink-0">
                            +{item.hoursOverdue} horas fuera de plazo
                          </span>
                        </div>
                      ))}
                      {homeAlerts.fixedKitReplacementAlerts.map((item) => (
                        <div
                          key={`${item.userId}-${item.itemId}`}
                          className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-sm sm:text-base font-semibold text-slate-900">
                              Kit fijo · {item.itemName}
                            </p>
                            <p className="text-xs sm:text-sm text-slate-600">
                              Técnico asignado: {item.userName}
                            </p>
                          </div>
                          <span className="text-sm font-bold text-red-700 whitespace-nowrap shrink-0">
                            Reposición requerida
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Segmented View Toggle: Cuadro de Mando vs Lista Detallada (eliminates vertical duplication) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-2">
        <div
          role="tablist"
          aria-label="Modo de visualización de actividades"
          className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={workspaceListView === 'cuadro'}
            onClick={() => setWorkspaceListView('cuadro')}
            className={`min-h-[42px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              workspaceListView === 'cuadro'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Cuadro de Mando ({activeOrdersCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceListView === 'detalle'}
            onClick={() => setWorkspaceListView('detalle')}
            className={`min-h-[42px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              workspaceListView === 'detalle'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Lista detallada y cuadrillas ({workOrders.length})
          </button>
        </div>
        <p className="text-xs text-slate-500 px-2 hidden md:block">
          {workspaceListView === 'cuadro'
            ? 'Vista ejecutiva rápida para programar y seguir estados.'
            : 'Vista operativa con filtros, asignación individual y cuadrillas en terreno.'}
        </p>
      </div>

      {/* ZONE 3.5: Cuadro de Mando de Actividades (1. Tipo · 2. OC · 3. OT + PROGRAMAR) */}
      {workspaceListView === 'cuadro' && (
        <ActivitiesCommandBoard
          mode="embedded"
          workOrders={workOrders}
          sites={sites}
          clients={clients}
          crews={crews}
          users={users}
          fieldReports={fieldReports}
          invoices={invoices}
          canManageSchedule={canManageSchedule}
          onScheduleOrder={(order) => {
            if (onScheduleOrder) {
              onScheduleOrder(order);
            } else {
              onNavigateTab?.('agenda');
            }
          }}
          onCreateNewOrder={(unscheduled) => {
            if (onOpenCreateActivity) {
              onOpenCreateActivity();
            } else {
              openCreateModal(false, unscheduled ?? true);
            }
          }}
          onOpenFullScreenBoard={
            onOpenCommandBoardTab ?? (() => onNavigateTab?.('cuadro_mando'))
          }
          onOpenCalendarView={() => onNavigateTab?.('agenda')}
          onOpenOrderDetail={(order, tab) => openOrderDetail(order, tab ?? 'resumen')}
          onOpenFieldExecution={onOpenFieldExecution}
          onOpenFieldReportPrint={onOpenFieldReportPrint}
          onOpenTechnicalClosure={onOpenTechnicalClosure}
          onGenerateCorrectiveOrder={onGenerateCorrectiveOrder}
          onOpenRouteOnMap={onOpenRouteOnMap}
          onAttachOrderPdf={onAttachOrderPdf}
          onResolveOrderPdfDataUrl={onResolveOrderPdfDataUrl}
          onResolveEmergencyMediaDataUrl={onResolveEmergencyMediaDataUrl}
          onOpenPermitsControl={onOpenPermitsControl}
          onUpdateWorkOrder={onUpdateWorkOrder}
        />
      )}

      {/* ZONE 4: Main Split — Cleaner Work Orders List (2 cols) + Active Crews (1 col) */}
      {workspaceListView === 'detalle' && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Work Orders Column */}
        <section
          ref={ordersSectionRef}
          className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden scroll-mt-6"
        >
          <div className="p-5 border-b border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  Actividades y órdenes del día
                </h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  Mostrando{' '}
                  <strong className="font-semibold text-slate-900 tabular-nums">
                    {filteredOrders.length}
                  </strong>{' '}
                  {filteredOrders.length === 1 ? 'orden' : 'órdenes'}
                  {statusFilter !== 'Todas' ? ` en filtro "${statusFilter}"` : ''}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCreateModal(false)}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Nueva Actividad
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por código OT, nombre o código de local, cuadrilla o equipo..."
                aria-label="Buscar órdenes de trabajo"
                className="w-full min-h-[46px] pl-10 pr-4 py-2.5 text-sm sm:text-base bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>

            {/* Segmented Status Filter */}
            <div
              role="tablist"
              aria-label="Filtrar órdenes por estado"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto"
            >
              {(
                [
                  'Todas',
                  'Urgentes',
                  'Sin asignar',
                  'Permisos',
                  'En Curso',
                  'Cierres / PDF',
                  'Completadas',
                ] as const
              ).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab}
                  onClick={() => setStatusFilter(tab)}
                  className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {/* Orders List */}
          {filteredOrders.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-base font-semibold text-slate-800">
                No hay órdenes que coincidan con este filtro.
              </p>
              <p className="text-sm text-slate-600">
                Puedes volver a ver todas las órdenes o registrar una nueva actividad.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('Todas');
                    setSearchTerm('');
                  }}
                  className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold rounded-xl cursor-pointer"
                >
                  Mostrar todas las órdenes
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal(false)}
                  className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
                >
                  Nueva Actividad
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredOrders.slice(0, ordersVisibleCount).map((wo) => {
                const site = siteMap[wo.siteId];
                const client = site?.clientId ? clientMap[site.clientId] : undefined;
                const fieldReport = reportByOrderId.get(wo.id);
                const reportFindingsCount = fieldReport
                  ? fieldReport.sheets.reduce(
                      (acc, sh) =>
                        acc + sh.items.filter((i) => i.status === 'R' || i.status === 'X').length,
                      0
                    )
                  : 0;
                const linkedCorrectiveOrder = fieldReport
                  ? (fieldReport.linkedCorrectiveOrderId
                      ? workOrders.find((o) => o.id === fieldReport.linkedCorrectiveOrderId)
                      : undefined) ?? workOrders.find((o) => o.sourceReportId === fieldReport.id)
                  : undefined;
                const closureStage = deriveTechnicalClosureStage(wo, fieldReport, invoices);
                const closureMeta = getTechnicalClosureStageMeta(closureStage);
                const statusColor =
                  wo.status === 'Completada'
                    ? 'text-emerald-700'
                    : wo.status === 'En Sitio' || wo.status === 'En Camino'
                    ? 'text-blue-700'
                    : 'text-amber-800';

                return (
                  <article key={wo.id} className="p-5 hover:bg-slate-50/70 transition-colors">
                    <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        {/* Primary Metadata Line — unboxed, high contrast */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-slate-600">
                          <span className="font-mono font-bold text-slate-900">{wo.code}</span>
                          {wo.otFolio && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-700">
                                Folio N° {wo.otFolio}
                                {wo.isAutoSuggestedOtFolio ? ' (sugerida)' : ''}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-bold ${
                              wo.priority === 'Urgente'
                                ? 'text-red-700'
                                : wo.priority === 'Alta'
                                ? 'text-amber-800'
                                : 'text-slate-700'
                            }`}
                          >
                            {wo.priority === 'Urgente' ? 'Urgente' : `Prioridad ${wo.priority}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-bold ${statusColor}`}>{wo.status}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`tabular-nums font-medium ${
                              isWorkOrderScheduled(wo) ? 'text-slate-700' : 'text-amber-800 font-bold'
                            }`}
                          >
                            {isWorkOrderScheduled(wo)
                              ? `${wo.scheduledDate} ${wo.scheduledTime}`
                              : 'Por programar'}
                          </span>
                          {formatWorkshopAndStoreTimes(wo) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg">
                                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                {formatWorkshopAndStoreTimes(wo)}
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-1.5 leading-snug">
                          {wo.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-700 mt-1">
                          <span className="font-semibold text-slate-900">
                            {site?.name ?? 'Local'}
                          </span>
                          {client && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{client.name}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{wo.category}</span>
                          {wo.purchaseOrderNumber ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono font-medium text-slate-800">
                                {wo.purchaseOrderNumber.toUpperCase().startsWith('OC')
                                  ? wo.purchaseOrderNumber
                                  : `OC ${wo.purchaseOrderNumber}`}
                              </span>
                            </>
                          ) : closureStage === 'esperando_oc_emergencia' ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-amber-800">
                                Sin OC previa (Emergencia)
                              </span>
                            </>
                          ) : null}
                        </div>

                        {/* Secondary operational metadata row */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600 mt-2.5">
                          <span>
                            Permiso:{' '}
                            <strong
                              className={
                                wo.permit.status === 'Aprobado'
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-amber-800 font-semibold'
                              }
                            >
                              {wo.permit.status}
                            </strong>
                          </span>
                          <span>
                            Planilla:{' '}
                            <strong
                              className={
                                fieldReport?.status === 'Cerrado Técnico'
                                  ? 'text-emerald-700 font-semibold'
                                  : fieldReport
                                  ? 'text-blue-700 font-semibold'
                                  : 'text-slate-700 font-medium'
                              }
                            >
                              {fieldReport ? fieldReport.status : 'Sin iniciar'}
                            </strong>
                          </span>
                          {fieldReport && (fieldReport.officeReview || fieldReport.status === 'Cerrado Técnico') && (
                            <span>
                              Oficina:{' '}
                              <strong
                                className={
                                  fieldReport.officeReview?.status === 'Aprobado Oficina'
                                    ? 'text-emerald-700 font-semibold'
                                    : fieldReport.officeReview?.status === 'Observado'
                                    ? 'text-red-700 font-semibold'
                                    : 'text-amber-800 font-semibold'
                                }
                              >
                                {fieldReport.officeReview?.status === 'Aprobado Oficina'
                                  ? 'Visado'
                                  : fieldReport.officeReview?.status ?? 'Pendiente Revisión'}
                              </strong>
                            </span>
                          )}
                          {closureStage !== 'en_terreno' && (
                            <span>
                              Cierre:{' '}
                              <strong className={`${closureMeta.toneClass} font-semibold`}>
                                {closureMeta.shortLabel}
                              </strong>
                            </span>
                          )}
                          {wo.sourceOtFolio && (
                            <span className="font-mono text-amber-800 font-semibold">
                              Origen: OT N° {wo.sourceOtFolio}
                            </span>
                          )}
                          {linkedCorrectiveOrder && (
                            <span className="font-mono text-emerald-800 font-semibold">
                              Seguimiento: {linkedCorrectiveOrder.code} ({linkedCorrectiveOrder.status})
                            </span>
                          )}
                          <span className="tabular-nums">
                            Fotos: <strong className="text-slate-800">{wo.photos.length}</strong>
                          </span>
                          {hasEmergencyBriefing(wo) && (
                            <button
                              type="button"
                              onClick={() => openOrderDetail(wo, 'emergencia')}
                              className="inline-flex items-center gap-1 text-xs font-bold text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-lg cursor-pointer"
                            >
                              {summarizeEmergencyBriefing(wo.emergencyBriefing).badgeText}
                            </button>
                          )}
                          {wo.estimatedArrivalMin && wo.status !== 'Completada' && (
                            <span className="tabular-nums">
                              Llegada:{' '}
                              <strong className="text-blue-700">{wo.estimatedArrivalMin} min</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Cleaner Crew Selector + Individual Technicians + Organized Action Buttons */}
                      <div className="flex flex-col gap-2.5 shrink-0 xl:w-80">
                        {(() => {
                          const assignedTechs = resolveOrderAssignedTechnicians(
                            wo,
                            technicianDirectory,
                            crews
                          );
                          const isExpanded = expandedPersonnelOrderId === wo.id;
                          return (
                            <div className="space-y-2">
                              <div className="flex items-center gap-1.5">
                                <label className="flex-1 min-w-0">
                                  <span className="sr-only">Asignar cuadrilla a {wo.code}</span>
                                  <select
                                    value={wo.assignedCrewId ?? ''}
                                    onChange={(e) => onAssignCrew(wo.id, e.target.value || null)}
                                    className="w-full min-h-[44px] px-3 py-2 text-sm font-medium bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                  >
                                    <option value="">
                                      {assignedTechs.length > 0
                                        ? 'Equipo individual'
                                        : 'Sin cuadrilla asignada'}
                                    </option>
                                    {crews.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.name} ({c.status})
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPersonnelOrderId(isExpanded ? null : wo.id)
                                  }
                                  aria-expanded={isExpanded}
                                  aria-label={`Asignar técnicos individuales a ${wo.code}`}
                                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                                    isExpanded
                                      ? 'bg-blue-700 border-blue-700 text-white'
                                      : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-800'
                                  }`}
                                >
                                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Técnicos ({assignedTechs.length})</span>
                                </button>
                              </div>

                              {assignedTechs.length > 0 && !isExpanded && (
                                <p className="text-xs text-slate-600 truncate px-1">
                                  Personal:{' '}
                                  <strong className="text-slate-800">
                                    {assignedTechs.map((t) => t.displayName).join(', ')}
                                  </strong>
                                </p>
                              )}

                              {isExpanded && (
                                <PersonnelAssignmentPicker
                                  compact
                                  crews={crews}
                                  users={users}
                                  selectedCrewId={wo.assignedCrewId}
                                  selectedMemberUids={assignedTechs.map((t) => t.id)}
                                  onChange={(nextCrewId, nextMemberUids) => {
                                    if (onAssignPersonnel) {
                                      onAssignPersonnel(wo.id, nextCrewId, nextMemberUids);
                                    } else if (onUpdateWorkOrder) {
                                      const hasAny = Boolean(
                                        nextCrewId || nextMemberUids.length > 0
                                      );
                                      onUpdateWorkOrder({
                                        ...wo,
                                        assignedCrewId: nextCrewId,
                                        assignedMemberUids: nextMemberUids,
                                        assignmentMode: hasAny ? 'Manual' : 'Sin asignar',
                                      });
                                    } else {
                                      onAssignCrew(wo.id, nextCrewId);
                                    }
                                  }}
                                  label="Cuadrilla y técnicos individuales"
                                />
                              )}
                            </div>
                          );
                        })()}

                        {/* Primary 2-button row: big, obvious, easy to tap */}
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenFieldExecution(wo)}
                            aria-label={`Planilla y OT de ${wo.code}`}
                            className="min-h-[44px] px-3 py-2 text-sm font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            Planilla / OT
                          </button>
                          <button
                            type="button"
                            onClick={() => openOrderDetail(wo, 'resumen')}
                            aria-label={`Abrir detalle de ${wo.code}`}
                            className="min-h-[44px] px-3 py-2 text-sm font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            Ver detalle
                          </button>
                        </div>

                        {/* Secondary contextual documents & follow-up row */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openOrderDetail(wo, 'permiso')}
                            aria-label={`Permiso de ${wo.code}`}
                            className="min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-100 border border-slate-300 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <FileCheck2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            Permiso
                          </button>
                          {fieldReport && (() => {
                            const isPendingReview =
                              canReviewReports &&
                              fieldReport.status === 'Cerrado Técnico' &&
                              (fieldReport.officeReview?.status ?? 'Pendiente Revisión') !== 'Aprobado Oficina';
                            return (
                              <button
                                type="button"
                                onClick={() => onOpenFieldReportPrint(wo, fieldReport)}
                                aria-label={
                                  isPendingReview
                                    ? `Revisar y confirmar informe de ${wo.code}`
                                    : `Ver PDF de ${wo.code}`
                                }
                                className={`min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border ${
                                  isPendingReview
                                    ? 'text-amber-950 bg-amber-100 hover:bg-amber-200 border-amber-300'
                                    : 'text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border-emerald-300'
                                }`}
                              >
                                <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                                {isPendingReview ? 'Revisar informe' : 'Ver PDF'}
                              </button>
                            );
                          })()}
                          {onOpenTechnicalClosure &&
                            (fieldReport ||
                              closureStage === 'esperando_oc_emergencia' ||
                              wo.status === 'Completada') && (
                              <button
                                type="button"
                                onClick={() => onOpenTechnicalClosure(wo)}
                                aria-label={`Cierre técnico Gmail de ${wo.code}`}
                                className={`min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                                  closureStage === 'esperando_oc_emergencia'
                                    ? 'bg-amber-800 hover:bg-amber-900 text-white'
                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300'
                                }`}
                              >
                                <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
                                {closureStage === 'esperando_oc_emergencia'
                                  ? 'Pedir OC'
                                  : 'Cierre / Gmail'}
                              </button>
                            )}
                          {fieldReport &&
                            reportFindingsCount > 0 &&
                            !linkedCorrectiveOrder &&
                            onGenerateCorrectiveOrder && (
                              <button
                                type="button"
                                onClick={() => {
                                  const created = onGenerateCorrectiveOrder(wo, fieldReport);
                                  if (created) {
                                    pushToast(
                                      `Orden correctiva ${created.code} generada con ${reportFindingsCount} hallazgos desde OT N° ${fieldReport.otFolio}.`
                                    );
                                  }
                                }}
                                aria-label={`Generar OT correctiva desde ${wo.code}`}
                                className="min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                              >
                                <Wrench className="w-4 h-4 shrink-0" aria-hidden="true" />
                                OT Correctiva ({reportFindingsCount})
                              </button>
                            )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
              <ShowMoreButton
                remaining={filteredOrders.length - ordersVisibleCount}
                label="Mostrar más actividades"
                onClick={() => setOrdersVisibleCount((prev) => prev + 30)}
                className="px-4 py-3"
              />
            </div>
          )}
        </section>

        {/* Active Crews & Shift Schedules Column */}
        <aside className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="text-lg font-bold text-slate-900">Cuadrillas en terreno</h2>
            <p className="text-sm text-slate-600 mt-0.5 tabular-nums">
              {crews.filter((c) => c.status === 'Disponible').length} disponibles ahora ·{' '}
              {crews.filter((c) => c.status !== 'Descanso').length}/{crews.length} activas
            </p>
          </div>
          <div className="divide-y divide-slate-200">
            {crews.map((crew) => {
              const activeJobs = workOrders.filter(
                (w) => w.assignedCrewId === crew.id && w.status !== 'Completada'
              );
              const firstJobSiteId = activeJobs[0]?.siteId ?? sites[0]?.id;
              return (
                <div key={crew.id} className="p-5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{crew.name}</h3>
                      <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                        Líder: {crew.leadName} · Patente {crew.vehiclePlate}
                      </p>
                    </div>
                    <span
                      className={`text-xs sm:text-sm font-bold whitespace-nowrap ${
                        crew.status === 'Disponible'
                          ? 'text-emerald-700'
                          : crew.status === 'En Ruta'
                          ? 'text-blue-700'
                          : 'text-amber-800'
                      }`}
                    >
                      {crew.status}
                    </span>
                  </div>

                  <div className="text-xs sm:text-sm text-slate-700 space-y-1">
                    <p className="tabular-nums">
                      Turno: {crew.shiftStart} – {crew.shiftEnd} · {activeJobs.length}{' '}
                      {activeJobs.length === 1 ? 'obra activa' : 'obras activas'}
                    </p>
                    <p className="text-slate-600">{crew.currentZoneLabel}</p>
                    <p className="text-slate-600">
                      Especialidad: {crew.specialties.join(' · ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenRouteOnMap(crew.id, firstJobSiteId)}
                      className="flex-1 min-h-[44px] px-3.5 py-2 text-sm font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                      Ubicar en mapa
                    </button>
                    <a
                      href={`tel:${crew.phone.replace(/\s+/g, '')}`}
                      aria-label={`Llamar a ${crew.name}`}
                      className="min-h-[44px] min-w-[44px] border border-slate-300 hover:bg-slate-50 rounded-xl inline-flex items-center justify-center text-slate-800"
                    >
                      <Phone className="w-4 h-4" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      </div>
      )}

      {/* Work Order Detail Modal (Summary + Photo Reports + Work Permit) */}
      {selectedOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wo-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            {/* Drag handle on mobile */}
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3" />

            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-slate-900">
                    {selectedOrder.code}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{siteMap[selectedOrder.siteId]?.name}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedOrder.category}</span>
                </div>
                <h2 id="wo-modal-title" className="text-lg font-bold text-slate-900 mt-0.5">
                  {selectedOrder.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label="Cerrar detalle de orden"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Sub-Tabs */}
            <div className="px-5 pt-3 pb-2 border-b border-slate-100 flex items-center gap-1 overflow-x-auto">
              {(
                [
                  { id: 'resumen' as const, label: 'Seguimiento' },
                  ...(isEmergencyOrder(selectedOrder) || hasEmergencyBriefing(selectedOrder)
                    ? [
                        {
                          id: 'emergencia' as const,
                          label: `Emergencia / Evidencia (${selectedOrder.emergencyBriefing?.media.length ?? 0})`,
                        },
                      ]
                    : []),
                  { id: 'fotos' as const, label: `Reporte fotográfico (${selectedOrder.photos.length})` },
                  { id: 'permiso' as const, label: `Permiso de trabajo (${selectedOrder.permit.status})` },
                ]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDetailTab(tab.id)}
                  className={`min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    detailTab === tab.id
                      ? tab.id === 'emergencia'
                        ? 'bg-rose-700 text-white'
                        : 'bg-slate-900 text-white'
                      : tab.id === 'emergencia'
                      ? 'text-rose-800 bg-rose-50 hover:bg-rose-100'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {detailTab === 'resumen' && (
                <>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    {selectedOrder.description}
                  </p>

                  {hasEmergencyBriefing(selectedOrder) && (
                    <EmergencyBriefingViewer
                      orderCode={selectedOrder.code}
                      orderTitle={selectedOrder.title}
                      briefing={selectedOrder.emergencyBriefing}
                      variant="light"
                      compact
                      onResolveMediaDataUrl={
                        onResolveEmergencyMediaDataUrl
                          ? (media) => onResolveEmergencyMediaDataUrl(selectedOrder, media)
                          : undefined
                      }
                    />
                  )}

                  {/* Status workflow buttons */}
                  <div>
                    <p className="text-xs font-semibold text-slate-500 mb-2">
                      Estado del servicio en tiempo real
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(['Pendiente', 'En Camino', 'En Sitio', 'Completada'] as const).map(
                        (st) => {
                          const active = selectedOrder.status === st;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => onUpdateOrderStatus(selectedOrder.id, st)}
                              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                                active
                                  ? 'bg-blue-700 border-blue-700 text-white'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        }
                      )}
                    </div>
                  </div>

                  {/* Site & Crew Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                    <div>
                      <p className="text-xs font-semibold text-slate-500">Ubicación de obra</p>
                      <p className="text-sm font-semibold text-slate-900 mt-1">
                        {siteMap[selectedOrder.siteId]?.name}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {siteMap[selectedOrder.siteId]?.address}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Contacto: {siteMap[selectedOrder.siteId]?.contactName} ·{' '}
                        {siteMap[selectedOrder.siteId]?.contactPhone}
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-slate-500">
                        Cuadrilla, técnicos y horario
                      </p>
                      {(() => {
                        const detailTechs = resolveOrderAssignedTechnicians(
                          selectedOrder,
                          technicianDirectory,
                          crews
                        );
                        const detailHours = formatWorkshopAndStoreTimes(selectedOrder);
                        return (
                          <>
                            <p className="text-sm font-semibold text-slate-900">
                              {selectedOrder.assignedCrewId
                                ? crewMap[selectedOrder.assignedCrewId]?.name
                                : detailTechs.length > 0
                                ? `Equipo individual (${detailTechs.length})`
                                : 'Sin cuadrilla asignada'}
                            </p>
                            {detailTechs.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {detailTechs.map((tech) => (
                                  <span
                                    key={tech.id}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-900"
                                  >
                                    <Users className="w-3 h-3 text-blue-700" aria-hidden="true" />
                                    {tech.displayName}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs font-semibold text-amber-800">
                                Sin técnicos asignados aún
                              </p>
                            )}
                            <p className="text-xs text-slate-600 tabular-nums">
                              {isWorkOrderScheduled(selectedOrder)
                                ? `Programado: ${selectedOrder.scheduledDate} · ${selectedOrder.scheduledTime} (${selectedOrder.estimatedDurationMin} min)`
                                : `Por programar en calendario (${selectedOrder.estimatedDurationMin} min)`}
                            </p>
                            {detailHours && (
                              <p className="text-xs font-mono font-semibold text-blue-800 tabular-nums">
                                {detailHours}
                              </p>
                            )}
                            <p className="text-xs text-slate-500">
                              Notas de acceso: {siteMap[selectedOrder.siteId]?.accessNotes}
                            </p>
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  {selectedOrder.status !== 'Completada' && (
                    <div className="pt-3 border-t border-slate-100">
                      <PersonnelAssignmentPicker
                        compact
                        crews={crews}
                        users={users}
                        selectedCrewId={selectedOrder.assignedCrewId}
                        selectedMemberUids={resolveOrderAssignedTechnicians(
                          selectedOrder,
                          technicianDirectory,
                          crews
                        ).map((t) => t.id)}
                        onChange={(nextCrewId, nextMemberUids) => {
                          if (onAssignPersonnel) {
                            onAssignPersonnel(selectedOrder.id, nextCrewId, nextMemberUids);
                          } else {
                            onAssignCrew(selectedOrder.id, nextCrewId);
                          }
                        }}
                        label="Asignar cuadrilla o técnicos individuales"
                        selectId={`detail-crew-select-${selectedOrder.id}`}
                      />
                    </div>
                  )}

                  {/* Linked Asset */}
                  {selectedOrder.assetId && (
                    <div className="pt-3 border-t border-slate-100">
                      <p className="text-xs font-semibold text-slate-500">Equipo vinculado</p>
                      {(() => {
                        const asset = assets.find((a) => a.id === selectedOrder.assetId);
                        if (!asset) return null;
                        return (
                          <p className="text-sm text-slate-800 mt-1">
                            <span className="font-mono font-semibold">{asset.qrCode}</span> ·{' '}
                            {asset.name} ({asset.zoneInsideStore})
                          </p>
                        );
                      })()}
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedOrder;
                        setSelectedOrderId(null);
                        onOpenFieldExecution(target);
                      }}
                      className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                      Abrir Planilla 22 pts y OT Digital
                    </button>
                    {reportByOrderId.get(selectedOrder.id) && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedOrder;
                          const rep = reportByOrderId.get(target.id)!;
                          setSelectedOrderId(null);
                          onOpenFieldReportPrint(target, rep);
                        }}
                        className="min-h-[44px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 whitespace-nowrap"
                      >
                        <FileText className="w-4 h-4" aria-hidden="true" />
                        Ver / Imprimir PDF Oficial
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(null);
                        onOpenRouteOnMap(selectedOrder.assignedCrewId, selectedOrder.siteId);
                      }}
                      className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <Navigation className="w-4 h-4" aria-hidden="true" />
                      Abrir ruta y ETA en Google Maps
                    </button>
                  </div>
                </>
              )}

              {detailTab === 'emergencia' && (
                <div className="space-y-4">
                  <EmergencyBriefingEditor
                    value={editEmergencyBriefingDraft}
                    onChange={setEditEmergencyBriefingDraft}
                    uploaderName={currentUser?.displayName || company?.adminName || 'Administrador'}
                    onResolveMediaDataUrl={
                      onResolveEmergencyMediaDataUrl
                        ? (media) => onResolveEmergencyMediaDataUrl(selectedOrder, media)
                        : undefined
                    }
                    onSave={
                      onUpdateWorkOrder
                        ? (briefing) => {
                            const sanitized = sanitizeEmergencyBriefing(briefing);
                            onUpdateWorkOrder({
                              ...selectedOrder,
                              emergencyBriefing: sanitized,
                            });
                            pushToast(
                              `Evidencia de emergencia y sugerencias actualizadas para ${selectedOrder.code}. Los técnicos asignados ya pueden verlas.`
                            );
                          }
                        : undefined
                    }
                  />
                </div>
              )}

              {detailTab === 'fotos' && (
                <div className="space-y-5">
                  {/* Photo Gallery */}
                  {selectedOrder.photos.length === 0 ? (
                    <p className="text-sm text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                      Aún no hay evidencia fotográfica registrada para esta orden.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {selectedOrder.photos.map((photo) => (
                        <figure
                          key={photo.id}
                          className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50"
                        >
                          <SafeImage
                            src={photo.imageUrl}
                            alt={`${photo.stage}: ${photo.caption}`}
                            className="w-full h-44 object-cover"
                          />
                          <figcaption className="p-3 space-y-1">
                            <div className="flex items-center justify-between text-xs text-slate-500">
                              <span className="font-semibold text-slate-900">
                                Etapa: {photo.stage}
                              </span>
                              <span className="font-mono tabular-nums">{photo.timestamp}</span>
                            </div>
                            <p className="text-xs text-slate-700 leading-snug">{photo.caption}</p>
                            <p className="text-xs text-slate-500">Por: {photo.author}</p>
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  )}

                  {/* Add Photo Form */}
                  <form
                    onSubmit={handleSavePhoto}
                    className="border-t border-slate-200 pt-4 space-y-3"
                  >
                    <h3 className="text-sm font-bold text-slate-900">
                      Cargar nueva evidencia fotográfica
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-xs font-medium text-slate-700">Etapa</span>
                        <select
                          value={photoStage}
                          onChange={(e) =>
                            setPhotoStage(e.target.value as 'Antes' | 'Durante' | 'Después')
                          }
                          className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                        >
                          <option value="Antes">Antes de intervenir</option>
                          <option value="Durante">Durante el servicio</option>
                          <option value="Después">Después / Cierre</option>
                        </select>
                      </label>

                      <label className="block">
                        <span className="text-xs font-medium text-slate-700">
                          Fotografía desde cámara o archivo
                        </span>
                        <div className="mt-1 relative">
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={handlePhotoFileChange}
                            className="w-full min-h-[44px] text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 border border-slate-200 rounded-xl p-1"
                          />
                        </div>
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-xs font-medium text-slate-700">
                        Descripción técnica de la evidencia
                      </span>
                      <input
                        type="text"
                        value={photoCaption}
                        onChange={(e) => setPhotoCaption(e.target.value)}
                        placeholder="Ej. Barra antipánico calibrada, prueba de empuje 40N aprobada"
                        className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </label>

                    {photoError && <p className="text-xs text-red-700">{photoError}</p>}

                    <button
                      type="submit"
                      className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2"
                    >
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      Guardar en reporte fotográfico
                    </button>
                  </form>
                </div>
              )}

              {detailTab === 'permiso' && (() => {
                const permitEval = evaluatePermitExpiration(
                  selectedOrder.permit,
                  selectedOrder,
                  REFERENCE_DATE_ISO
                );

                const handleSavePermit = () => {
                  const updatedPermit: WorkPermit = {
                    ...selectedOrder.permit,
                    siteSupervisor: permitSupervisorDraft.trim() || selectedOrder.permit.siteSupervisor,
                    notes: permitNotesDraft.trim(),
                    validFrom: permitValidFromDraft.trim() || selectedOrder.permit.validFrom,
                    validUntil: permitValidUntilDraft.trim() || selectedOrder.permit.validUntil,
                    permitType: permitTypeDraft || selectedOrder.permit.permitType,
                    riskLevel: permitRiskLevelDraft || selectedOrder.permit.riskLevel,
                  };
                  const updated: WorkOrder = {
                    ...selectedOrder,
                    permit: updatedPermit,
                  };
                  if (onUpdateWorkOrder) {
                    onUpdateWorkOrder(updated);
                  }
                  pushToast(`Permiso ${selectedOrder.permit.permitNumber} actualizado con éxito.`);
                };

                const handleQuickExtend = (days: number = 3) => {
                  const renewed = renewWorkPermit(
                    selectedOrder.permit,
                    days,
                    'Prórroga rápida desde detalle de orden',
                    currentUser?.displayName || 'Administrador',
                    REFERENCE_DATE_ISO
                  );
                  const updated: WorkOrder = {
                    ...selectedOrder,
                    permit: renewed,
                  };
                  setPermitValidUntilDraft(renewed.validUntil || '');
                  setPermitNotesDraft(renewed.notes);
                  if (onUpdateWorkOrder) {
                    onUpdateWorkOrder(updated);
                  }
                  pushToast(`Permiso extendido por +${days} días hasta el ${renewed.validUntil}.`);
                };

                const handleEscalateToUrgent = () => {
                  const escalated = escalateOrderPriorityForPermit(
                    selectedOrder,
                    'Urgente',
                    currentUser?.displayName || 'Administración',
                    REFERENCE_DATE_ISO
                  );
                  if (onUpdateWorkOrder) {
                    onUpdateWorkOrder(escalated);
                  }
                  pushToast(
                    `Prioridad de orden ${selectedOrder.code} elevada a "Urgente" por riesgo de permiso.`
                  );
                };

                return (
                  <div className="space-y-4">
                    {/* Expiration & Alert Status Banner */}
                    <div
                      className={`p-4 rounded-2xl border space-y-2 ${
                        permitEval.status === 'vencido'
                          ? 'bg-rose-50 border-rose-300 text-rose-950'
                          : permitEval.status === 'vence_hoy'
                          ? 'bg-orange-50 border-orange-300 text-orange-950'
                          : permitEval.status === 'por_vencer_urgente'
                          ? 'bg-amber-50 border-amber-300 text-amber-950'
                          : 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`p-1.5 rounded-lg ${
                              permitEval.isExpired || permitEval.status === 'vence_hoy'
                                ? 'bg-rose-600 text-white'
                                : 'bg-blue-600 text-white'
                            }`}
                          >
                            <ShieldAlert className="w-4 h-4" />
                          </span>
                          <div>
                            <span className="font-mono text-sm font-bold">
                              Permiso {selectedOrder.permit.permitNumber}
                            </span>
                            <span className="block text-xs text-slate-600">
                              Ventana: {selectedOrder.permit.scheduledWindow}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full border ${permitEval.badgeClass}`}
                          >
                            {permitEval.badgeLabel}
                          </span>
                          <span className="text-xs font-bold text-slate-800">
                            Estado: {selectedOrder.permit.status}
                          </span>
                        </div>
                      </div>

                      <div className="text-xs space-y-1 pt-1 border-t border-slate-200/60">
                        <p className="font-medium">{permitEval.recommendation}</p>
                        <p className="text-xs text-slate-600">
                          Vigencia autorizada:{' '}
                          <strong className="font-mono text-slate-900">
                            {permitEval.validFrom}
                          </strong>{' '}
                          ➔{' '}
                          <strong className="font-mono text-slate-900">
                            {permitEval.validUntil}
                          </strong>{' '}
                          ({permitEval.daysRemaining >= 0 ? `${permitEval.daysRemaining} días restantes` : `Expiró hace ${Math.abs(permitEval.daysRemaining)} días`})
                        </p>
                      </div>

                      {/* Urgency escalation button inside banner */}
                      {permitEval.requiresPriorityEscalation && selectedOrder.priority !== 'Urgente' && (
                        <div className="pt-1.5 flex items-center justify-between gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 text-xs text-rose-900 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-700 shrink-0" aria-hidden="true" />
                            Prioridad actual "{selectedOrder.priority}" insuficiente para la proximidad de vencimiento.
                          </span>
                          <button
                            type="button"
                            onClick={handleEscalateToUrgent}
                            className="min-h-[34px] px-3 py-1 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            Elevar OT a Urgente
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Validity and Risk Configuration Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Válido desde:
                        </label>
                        <input
                          type="date"
                          value={permitValidFromDraft}
                          onChange={(e) => setPermitValidFromDraft(e.target.value)}
                          className="w-full min-h-[38px] px-2.5 text-xs bg-white border border-slate-200 rounded-xl"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Fecha vencimiento:
                        </label>
                        <input
                          type="date"
                          value={permitValidUntilDraft}
                          onChange={(e) => setPermitValidUntilDraft(e.target.value)}
                          className="w-full min-h-[38px] px-2.5 text-xs bg-white border border-slate-200 rounded-xl font-bold"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tipo de permiso:
                        </label>
                        <select
                          value={permitTypeDraft}
                          onChange={(e) => setPermitTypeDraft(e.target.value)}
                          className="w-full min-h-[38px] px-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-800"
                        >
                          {COMMON_PERMIT_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nivel de riesgo:
                        </label>
                        <select
                          value={permitRiskLevelDraft}
                          onChange={(e) => setPermitRiskLevelDraft(e.target.value as PermitRiskLevel)}
                          className="w-full min-h-[38px] px-2 text-xs bg-white border border-slate-200 rounded-xl text-slate-800 font-semibold"
                        >
                          <option value="Normal">Normal</option>
                          <option value="Medio">Medio</option>
                          <option value="Alto">Alto</option>
                          <option value="Crítico">Crítico</option>
                        </select>
                      </div>
                    </div>

                    {/* Checklist */}
                    <div>
                      <p className="text-xs font-semibold text-slate-500 mb-2">
                        Verificación de seguridad obligatoria para ingreso a obra
                      </p>
                      <div className="space-y-2">
                        {selectedOrder.permit.checklist.map((item) => (
                          <label
                            key={item.id}
                            className="flex items-start gap-3 p-3 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50 min-h-[48px]"
                          >
                            <input
                              type="checkbox"
                              checked={item.checked}
                              onChange={() => onTogglePermitCheck(selectedOrder.id, item.id)}
                              className="mt-0.5 h-5 w-5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                            />
                            <span className="text-sm text-slate-800 leading-snug">{item.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block">
                        <span className="text-xs font-medium text-slate-700">
                          Supervisor del local / cliente
                        </span>
                        <input
                          type="text"
                          value={permitSupervisorDraft}
                          onChange={(e) => setPermitSupervisorDraft(e.target.value)}
                          className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl"
                        />
                      </label>
                      <label className="block">
                        <span className="text-xs font-medium text-slate-700">
                          Observaciones del permiso
                        </span>
                        <input
                          type="text"
                          value={permitNotesDraft}
                          onChange={(e) => setPermitNotesDraft(e.target.value)}
                          className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleSavePermit}
                        className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer shadow-xs"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Guardar vigencia y datos
                      </button>

                      <button
                        type="button"
                        onClick={() => handleQuickExtend(3)}
                        className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4 text-blue-700" />
                        +3 días prórroga
                      </button>

                      {selectedOrder.permit.status !== 'Aprobado' && (
                        <button
                          type="button"
                          onClick={() =>
                            onApprovePermit(
                              selectedOrder.id,
                              permitSupervisorDraft.trim() || selectedOrder.permit.siteSupervisor,
                              permitNotesDraft.trim()
                            )
                          }
                          className="min-h-[44px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                          Aprobar permiso
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setPrintPermitOrder(selectedOrder)}
                        className="min-h-[44px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-xl inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Printer className="w-4 h-4" aria-hidden="true" />
                        Imprimir / PDF
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadPermitPdf(selectedOrder)}
                        className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Download className="w-4 h-4" aria-hidden="true" />
                        Descargar .PDF
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Create Work Order / Urgent Incident Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-wo-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-lg max-h-[90vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="create-wo-title" className="text-lg font-bold text-slate-900">
                {createAsUrgent ? 'Registrar emergencia' : 'Nueva Actividad'}
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Cerrar formulario de orden"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 overflow-y-auto space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Título del servicio *</span>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ej. Ajuste urgente de barra antipánico salida sur"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <SmartSiteSelector
                inputId="ops-create-site-search"
                sites={sites}
                clients={clients}
                assets={assets}
                value={newSiteId}
                onChange={(siteId) => handleSelectCreateSite(siteId)}
                onUpdateSiteAddress={onUpdateSiteAddress}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Tipo de servicio / Planilla</span>
                  <select
                    value={newServiceType}
                    onChange={(e) => {
                      const next = e.target.value as ServiceType;
                      setNewServiceType(next);
                      if (next === 'emergencia' && newPriority === 'Normal') {
                        setNewPriority('Urgente');
                      }
                      if (next === 'obras_civiles') {
                        setNewCategory('Obras Civiles');
                      }
                    }}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {(Object.keys(SERVICE_TYPE_LABELS) as ServiceType[]).map((st) => (
                      <option key={st} value={st}>
                        {SERVICE_TYPE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </label>

                <OperationCategorySelect
                  label="Operación / Tipo de equipo"
                  value={newCategory}
                  onChange={(nextCat) => {
                    setNewCategory(nextCat);
                    if (nextCat === 'Obras Civiles' && newServiceType === 'preventiva_cortinas') {
                      setNewServiceType('obras_civiles');
                    }
                  }}
                  customCategories={templateConfig.customCategories}
                  onAddCustomCategory={onAddCustomCategory}
                  selectClassName="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">
                    N° Orden de Compra (OC)
                  </span>
                  <input
                    type="text"
                    value={newPurchaseOrder}
                    onChange={(e) => setNewPurchaseOrder(e.target.value)}
                    placeholder="Ej. OC-4500192840"
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>

                <div className="block">
                  <label className="block">
                    <span className="text-xs font-semibold text-slate-700 flex items-center justify-between gap-1">
                      <span>N° Orden de Trabajo (OT)</span>
                      {newIsAutoSuggestedOt && newOtFolio.trim() && (
                        <span className="text-xs font-semibold text-blue-700 inline-flex items-center gap-0.5">
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                          Sugerida
                        </span>
                      )}
                    </span>
                    <input
                      type="text"
                      value={newOtFolio}
                      onChange={(e) => {
                        setNewOtFolio(e.target.value);
                        setNewIsAutoSuggestedOt(false);
                        setNewOtAutoClearedNotice(false);
                      }}
                      placeholder={newOtPdf ? 'Opcional (PDF OT adjunto)' : suggestedCreateOtFolio}
                      className={`mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border rounded-xl ${
                        newIsAutoSuggestedOt
                          ? 'border-blue-300 bg-blue-50/40'
                          : 'border-slate-200 bg-white'
                      }`}
                    />
                  </label>
                  {newIsAutoSuggestedOt && newOtFolio.trim() ? (
                    <p className="mt-1 text-xs text-blue-700 leading-tight">
                      Provisoria: se borra al adjuntar el PDF de la OT.
                    </p>
                  ) : newOtAutoClearedNotice && newOtPdf && !newOtFolio.trim() ? (
                    <p className="mt-1 text-xs font-medium text-emerald-700 leading-tight">
                      OT sugerida eliminada al adjuntar el PDF de la OT.
                    </p>
                  ) : !newOtFolio.trim() && !newOtPdf ? (
                    <button
                      type="button"
                      onClick={() => {
                        setNewOtFolio(suggestedCreateOtFolio);
                        setNewIsAutoSuggestedOt(true);
                        setNewOtAutoClearedNotice(false);
                      }}
                      className="mt-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      Sugerir OT N° {suggestedCreateOtFolio}
                    </button>
                  ) : null}
                </div>
              </div>

              <ActivityPdfAttachmentsInput
                otPdf={newOtPdf}
                ocPdf={newOcPdf}
                onChangeOtPdf={handleNewOtPdfChange}
                onChangeOcPdf={setNewOcPdf}
                onPreviewPdf={(att) => setPreviewCreatePdf(att)}
              />

              {/* Hora de taller & Hora en tienda */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Clock className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>Horarios de citación del equipo</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-semibold text-slate-700">Hora de taller</span>
                    <input
                      type="time"
                      value={newWorkshopTime}
                      onChange={(e) => setNewWorkshopTime(e.target.value)}
                      className="mt-1 w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-white border border-slate-200 rounded-xl"
                    />
                    <span className="mt-0.5 block text-xs text-slate-500">
                      Llegada requerida al taller.
                    </span>
                  </label>
                  <label className="block">
                    <span className="text-xs font-semibold text-slate-700">Hora en tienda</span>
                    <input
                      type="time"
                      value={newStoreTime}
                      onChange={(e) => setNewStoreTime(e.target.value)}
                      className="mt-1 w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-white border border-slate-200 rounded-xl"
                    />
                    <span className="mt-0.5 block text-xs text-slate-500">
                      Llegada requerida en la tienda.
                    </span>
                  </label>
                </div>
              </div>

              {/* Scheduling Option: Por programar vs Hoy */}
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-700">
                  Programación en calendario
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewLeaveUnscheduled(true)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs font-semibold cursor-pointer transition-colors ${
                      newLeaveUnscheduled
                        ? 'bg-blue-50 border-blue-600 text-blue-950 ring-1 ring-blue-600'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Dejar &ldquo;Por programar&rdquo; (sin fecha aún)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewLeaveUnscheduled(false);
                      if (!newStoreTime) setNewStoreTime(createAsUrgent ? '17:15' : '09:00');
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs font-semibold cursor-pointer transition-colors ${
                      !newLeaveUnscheduled
                        ? 'bg-blue-50 border-blue-600 text-blue-950 ring-1 ring-blue-600'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Programar para hoy con hora
                  </button>
                </div>
              </div>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Prioridad</span>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as WorkOrderPriority)}
                  className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="Urgente">Urgente</option>
                  <option value="Alta">Alta</option>
                  <option value="Normal">Normal</option>
                </select>
              </label>

              <PersonnelAssignmentPicker
                crews={crews}
                users={users}
                selectedCrewId={newCrewId}
                selectedMemberUids={newAssignedMemberUids}
                onChange={(nextCrewId, nextMemberUids) => {
                  setNewCrewId(nextCrewId);
                  setNewAssignedMemberUids(nextMemberUids);
                }}
                label="Cuadrilla y técnicos asignados (opcional)"
                selectId="ops-create-crew-select"
              />

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Descripción técnica</span>
                <textarea
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Detalla síntoma, ubicación exacta dentro del local y repuestos estimados..."
                  className="mt-1 w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </label>

              {isEmergencyOrder({ serviceType: newServiceType, priority: newPriority }) && (
                <EmergencyBriefingEditor
                  value={newEmergencyBriefing}
                  onChange={setNewEmergencyBriefing}
                  uploaderName={currentUser?.displayName || company?.adminName || 'Administrador'}
                />
              )}

              {formError && <p className="text-xs text-red-700">{formError}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`min-h-[44px] px-5 py-2 text-sm font-medium text-white rounded-xl ${
                    newPriority === 'Urgente'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  Guardar actividad
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {previewCreatePdf && (
        <PdfAttachmentPreviewModal
          title={previewCreatePdf.kind === 'oc' ? 'Documento PDF de la OC' : 'Documento PDF de la OT'}
          attachment={previewCreatePdf}
          resolvedDataUrl={previewCreatePdf.dataUrl ?? null}
          loading={false}
          error={previewCreatePdf.dataUrl ? null : 'No se encontró el contenido del PDF.'}
          onClose={() => setPreviewCreatePdf(null)}
        />
      )}

      {/* Printable Work Permit Modal (Print without downloading or download PDF) */}
      {printPermitOrder && (
        <PrintableDocumentModal
          title={`Permiso de Trabajo en Obra · ${printPermitOrder.permit.permitNumber}`}
          subtitle={`OT ${printPermitOrder.code}${printPermitOrder.otFolio ? ` (Folio N° ${printPermitOrder.otFolio})` : ''} · Estado: ${printPermitOrder.permit.status}`}
          companyName={company?.name ?? 'VigiaOps'}
          documentCode={printPermitOrder.permit.permitNumber}
          maxWidthClass="max-w-3xl"
          onDownloadPdf={() => handleDownloadPermitPdf(printPermitOrder)}
          onClose={() => setPrintPermitOrder(null)}
        >
          {(() => {
            const site = siteMap[printPermitOrder.siteId];
            const crew = printPermitOrder.assignedCrewId
              ? crewMap[printPermitOrder.assignedCrewId]
              : undefined;
            return (
              <>
                <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
                  <div className="space-y-1">
                    <p className="text-slate-500">Orden de Trabajo y Sucursal</p>
                    <p className="font-bold text-slate-900 text-sm">{printPermitOrder.title}</p>
                    <p className="text-slate-700">
                      {site ? `${site.name} (${site.venueType})` : printPermitOrder.siteId}
                    </p>
                    <p className="text-slate-500">{site?.address ?? 'Sin dirección'}</p>
                  </div>
                  <div className="sm:text-right space-y-1 font-mono tabular-nums">
                    <p className="font-bold text-slate-900">
                      {printPermitOrder.permit.permitNumber} · {printPermitOrder.permit.status}
                    </p>
                    <p>Ventana: {printPermitOrder.permit.scheduledWindow}</p>
                    <p className="font-sans">
                      Supervisor local: {printPermitOrder.permit.siteSupervisor || 'Por confirmar'}
                    </p>
                    <p className="font-sans">
                      Cuadrilla:{' '}
                      {crew
                        ? `${crew.name} (${crew.leadName} · ${crew.vehiclePlate})`
                        : 'Por asignar'}
                    </p>
                  </div>
                </div>

                <div className="print-avoid-break text-xs">
                  <span className="font-semibold text-slate-600">Riesgos / trabajos especiales: </span>
                  <span className="text-slate-900">
                    {printPermitOrder.permit.workTypeTags.join(' · ') || 'Mantención general'}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b-2 border-slate-800 text-xs uppercase tracking-wider text-slate-600">
                        <th className="py-2 pr-2 w-10">N°</th>
                        <th className="py-2 px-2">Requisito de Seguridad Obligatorio</th>
                        <th className="py-2 pl-2 text-center w-32">Cumplimiento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {printPermitOrder.permit.checklist.map((item, idx) => (
                        <tr key={item.id} className="print-avoid-break">
                          <td className="py-2 pr-2 font-mono">{idx + 1}</td>
                          <td className="py-2 px-2">{item.label}</td>
                          <td className="py-2 pl-2 text-center font-mono font-semibold">
                            {item.checked ? '[X] Verificado' : '[ ] Pendiente'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="print-avoid-break border border-slate-200 rounded-lg p-3.5 text-xs space-y-1 bg-slate-50/50">
                  <p className="font-semibold text-slate-800">Observaciones y resolución:</p>
                  <p className="text-slate-700">
                    {printPermitOrder.permit.notes || 'Sin observaciones adicionales.'}
                  </p>
                  <p className="font-mono text-xs text-slate-600 pt-1">
                    {printPermitOrder.permit.approvedAt
                      ? `Aprobado el: ${printPermitOrder.permit.approvedAt}`
                      : 'Pendiente de aprobación formal en sitio'}
                  </p>
                </div>

                <div className="print-avoid-break grid grid-cols-2 gap-8 pt-8 text-center text-xs text-slate-600">
                  <div className="border-t border-slate-400 pt-1.5">
                    Supervisor del Local: {printPermitOrder.permit.siteSupervisor || '__________________'}
                  </div>
                  <div className="border-t border-slate-400 pt-1.5">
                    Líder Cuadrilla: {crew?.leadName ?? '__________________'}
                  </div>
                </div>
              </>
            );
          })()}
        </PrintableDocumentModal>
      )}
    </div>
  );
};
