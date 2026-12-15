import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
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
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AssetCategory,
  ClientAccount,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  FieldExecutionRecord,
  InvoiceRecord,
  NavTab,
  PhotoEvidence,
  ServiceType,
  SiteAsset,
  SiteLocation,
  UserProfile,
  WorkOrder,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkshopTool,
} from '../types/logistics';
import { allocateNextOtFolio } from '../utils/fieldExecutionEngine';
import { SERVICE_TYPE_LABELS } from '../utils/montelecConfigEngine';
import {
  deriveTechnicalClosureStage,
  getTechnicalClosureStageMeta,
} from '../utils/technicalClosureEngine';
import {
  createWorkPermitPdfDocument,
  downloadPdfDocument,
} from '../utils/reportingExportEngine';
import { detectOperationalHomeAlerts } from '../utils/clientConsolidationEngine';
import { PHOTO_ASSETS, REFERENCE_DATE_ISO } from '../data/seedData';
import { SafeImage } from './SafeImage';
import { PrintableDocumentModal } from './PrintableDocumentModal';

interface OperationsViewProps {
  company: CompanyProfile | null;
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
}

const CATEGORIES: AssetCategory[] = [
  'Puerta de Emergencia',
  'Cortina Metálica',
  'Aire Acondicionado',
  'Sistema Eléctrico',
  'Puerta de Seguridad',
  'Iluminación',
];

const DEFAULT_PHOTO_BY_CATEGORY: Record<AssetCategory, string> = {
  'Puerta de Emergencia': PHOTO_ASSETS.emergencyDoor,
  'Puerta de Seguridad': PHOTO_ASSETS.emergencyDoor,
  'Cortina Metálica': PHOTO_ASSETS.metalShutter,
  'Aire Acondicionado': PHOTO_ASSETS.hvacUnit,
  'Sistema Eléctrico': PHOTO_ASSETS.electricalPanel,
  Iluminación: PHOTO_ASSETS.electricalPanel,
};

export const OperationsView: React.FC<OperationsViewProps> = ({
  company,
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
}) => {
  const [statusFilter, setStatusFilter] = useState<'Todas' | 'Urgentes' | 'En Curso' | 'Pendientes' | 'Completadas'>('Todas');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'resumen' | 'fotos' | 'permiso'>('resumen');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createAsUrgent, setCreateAsUrgent] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Create form state
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newSiteId, setNewSiteId] = useState(sites[0]?.id ?? '');
  const [newCategory, setNewCategory] = useState<AssetCategory>('Cortina Metálica');
  const [newServiceType, setNewServiceType] = useState<ServiceType>('preventiva_cortinas');
  const [newPurchaseOrder, setNewPurchaseOrder] = useState('');
  const [newPriority, setNewPriority] = useState<WorkOrderPriority>('Normal');
  const [newCrewId, setNewCrewId] = useState<string>('');
  const [newTime, setNewTime] = useState('07:00');
  const [formError, setFormError] = useState<string | null>(null);

  // Photo form state inside detail modal
  const [photoStage, setPhotoStage] = useState<'Antes' | 'Durante' | 'Después'>('Durante');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string>('');
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Permit edit & print state
  const [permitNotesDraft, setPermitNotesDraft] = useState('');
  const [permitSupervisorDraft, setPermitSupervisorDraft] = useState('');
  const [printPermitOrder, setPrintPermitOrder] = useState<WorkOrder | null>(null);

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
    () => workOrders.filter((wo) => !wo.assignedCrewId && wo.status !== 'Completada').length,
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

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return workOrders.filter((wo) => {
      if (statusFilter === 'Urgentes' && wo.priority !== 'Urgente') return false;
      if (statusFilter === 'En Curso' && wo.status !== 'En Camino' && wo.status !== 'En Sitio')
        return false;
      if (statusFilter === 'Pendientes' && wo.status !== 'Pendiente') return false;
      if (statusFilter === 'Completadas' && wo.status !== 'Completada') return false;
      if (!q) return true;
      const site = siteMap[wo.siteId];
      const crew = wo.assignedCrewId ? crewMap[wo.assignedCrewId] : undefined;
      return (
        wo.title.toLowerCase().includes(q) ||
        wo.code.toLowerCase().includes(q) ||
        wo.category.toLowerCase().includes(q) ||
        (site?.name.toLowerCase().includes(q) ?? false) ||
        (crew?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [workOrders, statusFilter, searchTerm, siteMap, crewMap]);

  const selectedOrder = useMemo(
    () => workOrders.find((wo) => wo.id === selectedOrderId) ?? null,
    [workOrders, selectedOrderId]
  );

  const openOrderDetail = (order: WorkOrder, initialTab: 'resumen' | 'fotos' | 'permiso' = 'resumen') => {
    setSelectedOrderId(order.id);
    setDetailTab(initialTab);
    setPermitNotesDraft(order.permit.notes);
    setPermitSupervisorDraft(order.permit.siteSupervisor);
    setPhotoCaption('');
    setPhotoPreviewUrl('');
    setPhotoError(null);
  };

  const handleAutoAssignClick = () => {
    const count = onAutoAssign();
    if (count > 0) {
      setFeedbackBanner(
        `Asignación automática completada: ${count} ${count === 1 ? 'orden asignada' : 'órdenes asignadas'} por especialidad, cercanía y carga operativa.`
      );
    } else {
      setFeedbackBanner('Todas las órdenes activas ya cuentan con una cuadrilla asignada.');
    }
  };

  const openCreateModal = (urgent: boolean) => {
    setCreateAsUrgent(urgent);
    setNewPriority(urgent ? 'Urgente' : 'Normal');
    setNewServiceType(urgent ? 'correctiva_emergencia' : 'preventiva_cortinas');
    setNewPurchaseOrder('');
    setNewTitle('');
    setNewDescription('');
    setNewSiteId(sites[0]?.id ?? '');
    setNewCategory('Cortina Metálica');
    setNewCrewId('');
    setNewTime(urgent ? '17:15' : '07:00');
    setFormError(null);
    setShowCreateModal(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newSiteId) {
      setFormError('Ingresa un título descriptivo y selecciona el local comercial.');
      return;
    }

    const site = siteMap[newSiteId];
    const existingFolios = [
      ...workOrders.map((w) => w.otFolio ?? ''),
      ...fieldReports.map((r) => r.otFolio),
    ].filter(Boolean);
    const { folio } = allocateNextOtFolio(templateConfig.nextOtFolio, existingFolios);
    const prefix = company?.codePrefix || 'OT';
    const order: WorkOrder = {
      id: `wo-${Date.now()}`,
      code: `${prefix}-2026-${folio}`,
      otFolio: folio,
      serviceType: newServiceType,
      purchaseOrderNumber: newPurchaseOrder.trim() || undefined,
      title: newTitle.trim(),
      description:
        newDescription.trim() ||
        'Orden de servicio técnico registrada desde consola operativa.',
      siteId: newSiteId,
      category: newCategory,
      priority: newPriority,
      status: newCrewId ? (newPriority === 'Urgente' ? 'En Camino' : 'Pendiente') : 'Pendiente',
      assignedCrewId: newCrewId || null,
      assignmentMode: newCrewId ? 'Manual' : 'Sin asignar',
      scheduledDate: REFERENCE_DATE_ISO,
      scheduledTime: newTime,
      estimatedDurationMin: newPriority === 'Urgente' ? 90 : 120,
      estimatedArrivalMin: newCrewId ? 18 : undefined,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-2026-${890 + workOrders.length}`,
        status: 'Borrador',
        siteSupervisor: site?.contactName ?? 'Responsable del local',
        scheduledWindow: `${newTime} – 10:00`,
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
    };

    onCreateWorkOrder(order);
    setShowCreateModal(false);
    setFeedbackBanner(
      `Orden ${order.code} (Folio OT N° ${folio}) creada para ${site?.name ?? 'el local seleccionado'}.`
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
      photoPreviewUrl || DEFAULT_PHOTO_BY_CATEGORY[selectedOrder.category] || PHOTO_ASSETS.emergencyDoor;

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
    setFeedbackBanner(`Permiso de trabajo ${order.permit.permitNumber} descargado en formato PDF.`);
  };

  return (
    <div className="space-y-6">
      {/* Feedback notification */}
      {feedbackBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 bg-slate-900 text-white px-4 py-3 rounded-xl text-sm"
        >
          <span className="leading-snug">{feedbackBanner}</span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Cerrar aviso"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Urgent Breakdowns / Priority Action Banner */}
      {urgentActiveOrders.length > 0 && (
        <section
          aria-label="Averías urgentes y llamadas a la acción"
          className="bg-white border border-red-200 rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2 text-red-700 font-semibold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Averías urgentes activas ({urgentActiveOrders.length}) — Servicio prioritario
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Incidencias críticas en accesos de emergencia y cortinas motorizadas que requieren respuesta inmediata.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openCreateModal(true)}
              className="min-h-[44px] px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              Registrar avería urgente
            </button>
          </div>

          <div className="divide-y divide-slate-100 mt-1">
            {urgentActiveOrders.map((wo) => {
              const site = siteMap[wo.siteId];
              const crew = wo.assignedCrewId ? crewMap[wo.assignedCrewId] : undefined;
              return (
                <div
                  key={wo.id}
                  className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-red-700">{wo.code}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-800">{site?.name}</span>
                      <span aria-hidden="true">·</span>
                      <span>{wo.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Hora {wo.scheduledTime}</span>
                    </div>
                    <p className="text-sm sm:text-base font-semibold text-slate-900 mt-1">
                      {wo.title}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {crew
                        ? `Asignada a ${crew.name} (${crew.leadName}) · Estado: ${wo.status}${wo.estimatedArrivalMin ? ` · ETA ${wo.estimatedArrivalMin} min` : ''}`
                        : 'Sin cuadrilla asignada — requiere despacho inmediato'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenFieldExecution(wo)}
                      className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      Planilla / OT
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenRouteOnMap(wo.assignedCrewId, wo.siteId)}
                      className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:border-slate-300 bg-white text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Navigation className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                      Ruta en mapa
                    </button>
                    <button
                      type="button"
                      onClick={() => openOrderDetail(wo, 'resumen')}
                      className="min-h-[44px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      Gestionar incidencia
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Automatic Operational Alerts: Preventive Cycles, Overdue Tools & Fixed Kit Replacements */}
      {homeAlerts.totalAlerts > 0 && (
        <section
          aria-label="Alertas automáticas de mantención preventiva y custodia"
          className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                Alertas automáticas de prevención y custodia ({homeAlerts.totalAlerts})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ciclos de mantención preventiva próximos/vencidos, herramientas temporales fuera de plazo y kits fijos por reponer.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* 1. Preventive Maintenance Cycles */}
            <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-900">Mantención preventiva</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      homeAlerts.preventiveAlerts.length > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {homeAlerts.preventiveAlerts.length}
                  </span>
                </div>
                {homeAlerts.preventiveAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">Todos los equipos al día en los próximos 15 días.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {homeAlerts.preventiveAlerts.slice(0, 3).map((item) => (
                      <li key={item.assetId} className="flex items-baseline justify-between gap-2">
                        <span className="text-slate-800 truncate">
                          <span className="font-mono text-[11px] text-slate-500">{item.qrCode}</span> · {item.siteName}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                            item.severity === 'vencido' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {item.daysUntilDue < 0
                            ? `Vencida ${Math.abs(item.daysUntilDue)}d`
                            : item.daysUntilDue === 0
                            ? 'Hoy'
                            : `En ${item.daysUntilDue}d`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('activos')}
                  className="min-h-[36px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span>Revisar activos y cortinas</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* 2. Overdue Temporary Tools */}
            <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-900">Herramientas vencidas</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      homeAlerts.overdueToolAlerts.length > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {homeAlerts.overdueToolAlerts.length}
                  </span>
                </div>
                {homeAlerts.overdueToolAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">Sin herramientas temporales fuera de plazo.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {homeAlerts.overdueToolAlerts.slice(0, 3).map((item) => (
                      <li key={item.toolId} className="flex items-baseline justify-between gap-2">
                        <span className="text-slate-800 truncate">
                          <span className="font-mono text-[11px] text-slate-500">{item.qrCode}</span> · {item.crewName}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-red-700 tabular-nums whitespace-nowrap shrink-0">
                          +{item.hoursOverdue}h
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('herramientas')}
                  className="min-h-[36px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span>Gestionar retorno QR</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* 3. Technician Fixed-Kit Replacements */}
            <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/60 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-900">Kit fijo · Reposición</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      homeAlerts.fixedKitReplacementAlerts.length > 0
                        ? 'text-red-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {homeAlerts.fixedKitReplacementAlerts.length}
                  </span>
                </div>
                {homeAlerts.fixedKitReplacementAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">Dotación permanente de técnicos operativa.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {homeAlerts.fixedKitReplacementAlerts.slice(0, 3).map((item) => (
                      <li key={`${item.userId}-${item.itemId}`} className="flex items-baseline justify-between gap-2">
                        <span className="text-slate-800 truncate">
                          {item.userName} · {item.itemName}
                        </span>
                        <span className="text-[11px] font-semibold text-red-700 whitespace-nowrap shrink-0">
                          Reponer
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('gestion')}
                  className="min-h-[36px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span>Revisar planilla y kits</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Key Operational Metrics Row */}
      <section aria-label="Indicadores operativos" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Órdenes activas hoy</p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1 tabular-nums">
            {workOrders.filter((w) => w.status !== 'Completada').length}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {(() => {
              const doneCount = workOrders.filter((w) => w.status === 'Completada').length;
              return `${doneCount} ${doneCount === 1 ? 'finalizada' : 'finalizadas'}`;
            })()}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Por asignar a cuadrilla</p>
          <p
            className={`text-2xl sm:text-3xl font-bold mt-1 tabular-nums ${
              unassignedCount > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {unassignedCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {unassignedCount > 0 ? 'Listas para despacho' : 'Cobertura completa'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Cuadrillas operativas</p>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1 tabular-nums">
            {crews.filter((c) => c.status !== 'Descanso').length}/{crews.length}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {crews.filter((c) => c.status === 'Disponible').length} disponibles ahora
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Permisos por aprobar</p>
          <p
            className={`text-2xl sm:text-3xl font-bold mt-1 tabular-nums ${
              pendingPermitsCount > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {pendingPermitsCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Centros comerciales y bancos</p>
        </div>
      </section>

      {/* Main Split: Work Orders (2 cols) + Active Crews & Schedules (1 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Work Orders Column */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Órdenes de trabajo y horarios
                </h2>
                <p className="text-xs sm:text-sm text-slate-500">
                  Asigna cuadrillas automática o manualmente, valida permisos y carga reportes fotográficos.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAutoAssignClick}
                  className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  Asignación automática
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal(false)}
                  className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Nueva orden
                </button>
              </div>
            </div>

            {/* Search & Segmented Status Filter */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por código OT, local, cuadrilla o equipo..."
                  aria-label="Buscar órdenes de trabajo"
                  className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                />
              </div>

              <div
                role="tablist"
                aria-label="Filtrar órdenes por estado"
                className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto"
              >
                {(['Todas', 'Urgentes', 'En Curso', 'Pendientes', 'Completadas'] as const).map(
                  (tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={statusFilter === tab}
                      onClick={() => setStatusFilter(tab)}
                      className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === tab
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab}
                    </button>
                  )
                )}
              </div>
            </div>
          </div>

          {/* Orders List */}
          {filteredOrders.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-700">
                No hay órdenes que coincidan con este filtro.
              </p>
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('Todas');
                  setSearchTerm('');
                }}
                className="mt-3 min-h-[44px] px-4 py-2 text-xs font-medium text-blue-700 hover:underline"
              >
                Restablecer filtros
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredOrders.map((wo) => {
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
                    : 'text-amber-700';

                return (
                  <article key={wo.id} className="p-4 sm:p-5 hover:bg-slate-50/70 transition-colors">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-800">{wo.code}</span>
                          {wo.otFolio && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-slate-700">Folio N° {wo.otFolio}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-semibold ${
                              wo.priority === 'Urgente'
                                ? 'text-red-700'
                                : wo.priority === 'Alta'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                            }`}
                          >
                            Prioridad {wo.priority}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${statusColor}`}>{wo.status}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {wo.scheduledDate} {wo.scheduledTime}
                          </span>
                        </div>

                        <h3 className="text-base font-semibold text-slate-900 mt-1">
                          {wo.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 mt-1">
                          <span className="font-medium text-slate-800">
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
                              <span className="font-mono text-slate-700">
                                {wo.purchaseOrderNumber.toUpperCase().startsWith('OC')
                                  ? wo.purchaseOrderNumber
                                  : `OC ${wo.purchaseOrderNumber}`}
                              </span>
                            </>
                          ) : closureStage === 'esperando_oc_emergencia' ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-amber-800">Sin OC previa (Emergencia)</span>
                            </>
                          ) : null}
                        </div>

                        {/* Secondary operational metadata row */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-2.5">
                          <span>
                            Permiso{' '}
                            <strong
                              className={
                                wo.permit.status === 'Aprobado'
                                  ? 'text-emerald-700 font-medium'
                                  : 'text-amber-700 font-medium'
                              }
                            >
                              {wo.permit.status}
                            </strong>
                          </span>
                          <span>
                            Planilla/OT:{' '}
                            <strong
                              className={
                                fieldReport?.status === 'Cerrado Técnico'
                                  ? 'text-emerald-700 font-medium'
                                  : fieldReport
                                  ? 'text-blue-700 font-medium'
                                  : 'text-slate-600 font-medium'
                              }
                            >
                              {fieldReport ? fieldReport.status : 'Sin iniciar'}
                            </strong>
                          </span>
                          {fieldReport?.officeReview && (
                            <span>
                              Oficina:{' '}
                              <strong
                                className={
                                  fieldReport.officeReview.status === 'Aprobado Oficina'
                                    ? 'text-emerald-700 font-semibold'
                                    : fieldReport.officeReview.status === 'Observado'
                                    ? 'text-amber-700 font-semibold'
                                    : 'text-slate-600 font-medium'
                                }
                              >
                                {fieldReport.officeReview.status === 'Aprobado Oficina'
                                  ? 'Visado Oficina'
                                  : fieldReport.officeReview.status}
                              </strong>
                            </span>
                          )}
                          {fieldReport?.selectedCollagePhotoIds &&
                            fieldReport.selectedCollagePhotoIds.length > 0 && (
                              <span className="tabular-nums">
                                Collage:{' '}
                                <strong className="text-slate-700 font-medium">
                                  {fieldReport.selectedCollagePhotoIds.length} fotos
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
                            Fotos: <strong className="text-slate-700">{wo.photos.length}</strong>
                          </span>
                          {wo.estimatedArrivalMin && wo.status !== 'Completada' && (
                            <span className="tabular-nums">
                              ETA:{' '}
                              <strong className="text-blue-700">{wo.estimatedArrivalMin} min</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Manual crew selector + action triggers */}
                      <div className="flex flex-col sm:items-end gap-2 shrink-0 sm:w-72">
                        <label className="w-full">
                          <span className="sr-only">Asignar cuadrilla a {wo.code}</span>
                          <select
                            value={wo.assignedCrewId ?? ''}
                            onChange={(e) => onAssignCrew(wo.id, e.target.value || null)}
                            className="w-full min-h-[44px] px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          >
                            <option value="">Sin cuadrilla asignada</option>
                            {crews.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.status})
                              </option>
                            ))}
                          </select>
                        </label>

                        <div className="flex flex-wrap items-center gap-1.5 w-full sm:justify-end">
                          <button
                            type="button"
                            onClick={() => onOpenFieldExecution(wo)}
                            aria-label={`Planilla y OT de ${wo.code}`}
                            className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold bg-blue-700 hover:bg-blue-800 text-white rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            Planilla / OT
                          </button>
                          {fieldReport && (
                            <button
                              type="button"
                              onClick={() => onOpenFieldReportPrint(wo, fieldReport)}
                              aria-label={`Ver PDF de ${wo.code}`}
                              className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                              PDF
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
                                    setFeedbackBanner(
                                      `Orden correctiva ${created.code} generada con ${reportFindingsCount} hallazgos desde OT N° ${fieldReport.otFolio}.`
                                    );
                                  }
                                }}
                                aria-label={`Generar OT correctiva desde ${wo.code}`}
                                className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                              >
                                <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                                OT Correctiva ({reportFindingsCount})
                              </button>
                            )}
                          {onOpenTechnicalClosure &&
                            (fieldReport ||
                              closureStage === 'esperando_oc_emergencia' ||
                              wo.status === 'Completada') && (
                              <button
                                type="button"
                                onClick={() => onOpenTechnicalClosure(wo)}
                                aria-label={`Cierre técnico Gmail de ${wo.code}`}
                                className={`min-h-[40px] px-2.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap ${
                                  closureStage === 'esperando_oc_emergencia'
                                    ? 'bg-amber-800 hover:bg-amber-900 text-white'
                                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                                }`}
                              >
                                <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                                {closureStage === 'esperando_oc_emergencia'
                                  ? 'Pedir OC'
                                  : 'Cierre / Gmail'}
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => openOrderDetail(wo, 'permiso')}
                            aria-label={`Permiso de ${wo.code}`}
                            className="min-h-[40px] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Permiso
                          </button>
                          <button
                            type="button"
                            onClick={() => openOrderDetail(wo, 'resumen')}
                            aria-label={`Abrir detalle de ${wo.code}`}
                            className="min-h-[40px] px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            Detalle
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Active Crews & Shift Schedules Column */}
        <aside className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200">
            <h2 className="text-base font-bold text-slate-900">Cuadrillas y turnos activos</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Disponibilidad en campo, especialidades y enlace directo a GPS.
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {crews.map((crew) => {
              const activeJobs = workOrders.filter(
                (w) => w.assignedCrewId === crew.id && w.status !== 'Completada'
              );
              const firstJobSiteId = activeJobs[0]?.siteId ?? sites[0]?.id;
              return (
                <div key={crew.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{crew.name}</h3>
                      <p className="text-xs text-slate-500">
                        Líder: {crew.leadName} · Vehículo {crew.vehiclePlate}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-semibold whitespace-nowrap ${
                        crew.status === 'Disponible'
                          ? 'text-emerald-700'
                          : crew.status === 'En Ruta'
                          ? 'text-blue-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {crew.status}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 space-y-1">
                    <p className="tabular-nums">
                      Turno: {crew.shiftStart} – {crew.shiftEnd} · {activeJobs.length}{' '}
                      {activeJobs.length === 1 ? 'obra activa' : 'obras activas'}
                    </p>
                    <p className="text-slate-500">{crew.currentZoneLabel}</p>
                    <p className="text-slate-500">
                      Especialidades: {crew.specialties.join(' · ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenRouteOnMap(crew.id, firstJobSiteId)}
                      className="flex-1 min-h-[40px] px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                      Ubicar en mapa
                    </button>
                    <a
                      href={`tel:${crew.phone.replace(/\s+/g, '')}`}
                      aria-label={`Llamar a ${crew.name}`}
                      className="min-h-[40px] min-w-[40px] border border-slate-200 hover:bg-slate-50 rounded-xl inline-flex items-center justify-center text-slate-700"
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

      {/* Work Order Detail Modal (Summary + Photo Reports + Work Permit) */}
      {selectedOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wo-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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
                  { id: 'resumen', label: 'Seguimiento' },
                  { id: 'fotos', label: `Reporte fotográfico (${selectedOrder.photos.length})` },
                  { id: 'permiso', label: `Permiso de trabajo (${selectedOrder.permit.status})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDetailTab(tab.id)}
                  className={`min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                    detailTab === tab.id
                      ? 'bg-slate-900 text-white'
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
                    <div>
                      <p className="text-xs font-semibold text-slate-500">Cuadrilla y horario</p>
                      <p className="text-sm font-semibold text-slate-900 mt-1">
                        {selectedOrder.assignedCrewId
                          ? crewMap[selectedOrder.assignedCrewId]?.name
                          : 'Sin cuadrilla asignada'}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                        Programado: {selectedOrder.scheduledDate} · {selectedOrder.scheduledTime}{' '}
                        ({selectedOrder.estimatedDurationMin} min)
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        Notas de acceso: {siteMap[selectedOrder.siteId]?.accessNotes}
                      </p>
                    </div>
                  </div>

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
                      className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 whitespace-nowrap"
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
                            <p className="text-[11px] text-slate-500">Por: {photo.author}</p>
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
                      className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2"
                    >
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      Guardar en reporte fotográfico
                    </button>
                  </form>
                </div>
              )}

              {detailTab === 'permiso' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div>
                      <p className="font-mono text-sm font-bold text-slate-900">
                        {selectedOrder.permit.permitNumber}
                      </p>
                      <p className="text-xs text-slate-600">
                        Ventana autorizada: {selectedOrder.permit.scheduledWindow} · Riesgos:{' '}
                        {selectedOrder.permit.workTypeTags.join(' / ')}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-bold ${
                        selectedOrder.permit.status === 'Aprobado'
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      Estado: {selectedOrder.permit.status}
                    </span>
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
                      onClick={() =>
                        onApprovePermit(
                          selectedOrder.id,
                          permitSupervisorDraft.trim() || selectedOrder.permit.siteSupervisor,
                          permitNotesDraft.trim()
                        )
                      }
                      className="min-h-[44px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      Aprobar permiso de trabajo
                    </button>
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
                      className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" aria-hidden="true" />
                      Descargar .PDF
                    </button>
                  </div>
                </div>
              )}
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
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-lg max-h-[90vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="create-wo-title" className="text-lg font-bold text-slate-900">
                {createAsUrgent ? 'Registrar avería urgente' : 'Nueva orden de trabajo'}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Local / Obra *</span>
                  <select
                    value={newSiteId}
                    onChange={(e) => setNewSiteId(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Tipo de servicio / Planilla</span>
                  <select
                    value={newServiceType}
                    onChange={(e) => setNewServiceType(e.target.value as ServiceType)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {(Object.keys(SERVICE_TYPE_LABELS) as ServiceType[]).map((st) => (
                      <option key={st} value={st}>
                        {SERVICE_TYPE_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Tipo de equipo</span>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as AssetCategory)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">
                    N° Orden de Compra (opcional en emergencias)
                  </span>
                  <input
                    type="text"
                    value={newPurchaseOrder}
                    onChange={(e) => setNewPurchaseOrder(e.target.value)}
                    placeholder="Ej. OC-4500192840"
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Hora programada</span>
                  <input
                    type="time"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Cuadrilla</span>
                  <select
                    value={newCrewId}
                    onChange={(e) => setNewCrewId(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="">Asignar luego</option>
                    {crews.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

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
                      : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  Guardar orden
                </button>
              </div>
            </form>
          </div>
        </div>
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
                      <tr className="border-b-2 border-slate-800 text-[11px] uppercase tracking-wider text-slate-600">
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
                  <p className="font-mono text-[11px] text-slate-600 pt-1">
                    {printPermitOrder.permit.approvedAt
                      ? `Aprobado el: ${printPermitOrder.permit.approvedAt}`
                      : 'Pendiente de aprobación formal en sitio'}
                  </p>
                </div>

                <div className="print-avoid-break grid grid-cols-2 gap-8 pt-8 text-center text-[11px] text-slate-600">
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
