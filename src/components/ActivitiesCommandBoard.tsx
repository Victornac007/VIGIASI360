import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Mail,
  MapPin,
  Maximize2,
  Navigation,
  Phone,
  Plus,
  Search,
  Upload,
  UserCheck,
  Users,
  Wrench,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import type {
  ClientAccount,
  ClosureAttachmentRef,
  CrewTeam,
  EmergencyBriefingInfo,
  EmergencyMediaAttachment,
  FieldExecutionRecord,
  InvoiceRecord,
  ServiceType,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import { SERVICE_TYPE_LABELS } from '../utils/montelecConfigEngine';
import {
  deriveTechnicalClosureStage,
  getTechnicalClosureStageMeta,
} from '../utils/technicalClosureEngine';
import {
  buildTechnicianDirectory,
  hasAnyAssignedPersonnel,
  isWorkOrderScheduled,
  resolveOrderAssignedTechnicians,
} from '../utils/schedulingAvailabilityEngine';
import { getOrderTimeWindow } from '../utils/governanceEngine';
import {
  evaluatePermitExpiration,
  summarizePermits,
} from '../utils/permitManagementEngine';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import {
  formatPdfFileSize,
  formatWorkshopAndStoreTimes,
  getOrderOcPdfAttachment,
  getOrderOtPdfAttachment,
  readPdfFileToAttachment,
  triggerPdfDataUrlDownload,
  type ActivityPdfKind,
} from '../utils/activityPdfAttachments';
import { PdfAttachmentPreviewModal } from './PdfAttachmentPreviewModal';
import { EmergencyBriefingEditor } from './EmergencyBriefingEditor';
import { EmergencyBriefingViewer } from './EmergencyBriefingViewer';
import {
  hasEmergencyBriefing,
  isEmergencyOrder,
  sanitizeEmergencyBriefing,
  summarizeEmergencyBriefing,
} from '../utils/emergencyBriefingEngine';

export type CommandBoardFilter =
  | 'por_programar'
  | 'activas'
  | 'programadas'
  | 'sin_oc'
  | 'permisos_riesgo'
  | 'completadas';

interface ActivitiesCommandBoardProps {
  mode: 'embedded' | 'standalone';
  workOrders: WorkOrder[];
  sites: SiteLocation[];
  clients: ClientAccount[];
  crews: CrewTeam[];
  users: UserProfile[];
  fieldReports: FieldExecutionRecord[];
  invoices?: InvoiceRecord[];
  canManageSchedule: boolean;
  initialFilter?: CommandBoardFilter;
  onScheduleOrder: (order: WorkOrder) => void;
  onCreateNewOrder?: (defaultUnscheduled?: boolean) => void;
  onOpenFullScreenBoard?: () => void;
  onOpenCalendarView?: () => void;
  onOpenOrderDetail?: (order: WorkOrder, tab?: 'resumen' | 'emergencia' | 'fotos' | 'permiso') => void;
  onOpenFieldExecution?: (order: WorkOrder) => void;
  onOpenFieldReportPrint?: (order: WorkOrder, report: FieldExecutionRecord) => void;
  onOpenTechnicalClosure?: (order: WorkOrder) => void;
  onGenerateCorrectiveOrder?: (order: WorkOrder, report: FieldExecutionRecord) => WorkOrder | null;
  onOpenRouteOnMap?: (crewId: string | null, siteId: string) => void;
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
}

const SHORT_SERVICE_LABELS: Record<ServiceType, string> = {
  preventiva_cortinas: 'Mantención Preventiva',
  checklist_cortinas_ac: 'Check List Cortinas (30 pts)',
  puertas_emergencia: 'Puertas Emergencia (13 pts)',
  emergencia: 'Emergencia',
  trabajo_correctivo: 'Trabajo Correctivo',
  instalacion_nueva: 'Instalación Nueva',
  ingenieria_electrica: 'Ingeniería Eléctrica',
  obras_civiles: 'Obras Civiles',
};

function getActivityTypeLabel(order: WorkOrder): string {
  if (order.serviceType && SHORT_SERVICE_LABELS[order.serviceType]) {
    return SHORT_SERVICE_LABELS[order.serviceType];
  }
  return order.category;
}

function getActivityTypeTextColor(order: WorkOrder): string {
  if (order.serviceType === 'emergencia' || order.priority === 'Urgente') {
    return 'text-red-700';
  }
  if (order.serviceType === 'trabajo_correctivo') {
    return 'text-orange-700';
  }
  if (order.serviceType === 'instalacion_nueva') {
    return 'text-indigo-700';
  }
  if (order.serviceType === 'ingenieria_electrica') {
    return 'text-amber-800';
  }
  if (order.serviceType === 'puertas_emergencia') {
    return 'text-emerald-800';
  }
  if (order.serviceType === 'checklist_cortinas_ac') {
    return 'text-blue-800';
  }
  if (order.serviceType === 'obras_civiles') {
    return 'text-teal-800';
  }
  return 'text-blue-800';
}

function formatOcDisplay(order: WorkOrder): { text: string; isMissing: boolean } {
  const raw = (order.purchaseOrderNumber ?? '').trim();
  if (raw) {
    const normalized = raw.toUpperCase().startsWith('OC') ? raw : `OC ${raw}`;
    return { text: normalized, isMissing: false };
  }
  if (
    order.serviceType === 'emergencia' ||
    order.technicalClosure?.isEmergencyWithoutPriorOc
  ) {
    return { text: 'Sin OC (Emergencia)', isMissing: true };
  }
  return { text: 'Sin OC registrada', isMissing: true };
}

function formatShortDateEs(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export const ActivitiesCommandBoard: React.FC<ActivitiesCommandBoardProps> = ({
  mode,
  workOrders,
  sites,
  clients,
  crews,
  users,
  fieldReports,
  invoices = [],
  canManageSchedule,
  initialFilter = 'activas',
  onScheduleOrder,
  onCreateNewOrder,
  onOpenFullScreenBoard,
  onOpenCalendarView,
  onOpenOrderDetail,
  onOpenFieldExecution,
  onOpenFieldReportPrint,
  onOpenTechnicalClosure,
  onGenerateCorrectiveOrder,
  onOpenRouteOnMap,
  onAttachOrderPdf,
  onResolveOrderPdfDataUrl,
  onResolveEmergencyMediaDataUrl,
  onOpenPermitsControl,
  onUpdateWorkOrder,
}) => {
  const [filter, setFilter] = useState<CommandBoardFilter>(initialFilter);
  const [serviceTypeFilter, setServiceTypeFilter] = useState<'all' | ServiceType>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [editingBriefingOrderId, setEditingBriefingOrderId] = useState<string | null>(null);
  const [briefingDraft, setBriefingDraft] = useState<EmergencyBriefingInfo>({
    adminSuggestions: '',
    media: [],
  });
  const [pdfFeedbackError, setPdfFeedbackError] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<{
    title: string;
    attachment: ClosureAttachmentRef;
    dataUrl: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<{ order: WorkOrder; kind: ActivityPdfKind } | null>(null);

  const handleOpenPdfAttachment = async (
    order: WorkOrder,
    attachment: ClosureAttachmentRef
  ) => {
    const label =
      attachment.kind === 'oc'
        ? `PDF de la OC · ${order.purchaseOrderNumber || order.code}`
        : `PDF de la OT · ${order.otFolio ? `OT N° ${order.otFolio}` : order.code}`;

    if (attachment.dataUrl) {
      setPreviewState({
        title: label,
        attachment,
        dataUrl: attachment.dataUrl,
        loading: false,
        error: null,
      });
      return;
    }

    setPreviewState({
      title: label,
      attachment,
      dataUrl: null,
      loading: true,
      error: null,
    });

    try {
      const resolved = onResolveOrderPdfDataUrl
        ? await onResolveOrderPdfDataUrl(order, attachment)
        : null;
      setPreviewState((prev) =>
        prev
          ? {
              ...prev,
              dataUrl: resolved,
              loading: false,
              error: resolved
                ? null
                : 'El archivo PDF no se encontró en la base de datos. Puedes volver a adjuntarlo.',
            }
          : null
      );
    } catch {
      setPreviewState((prev) =>
        prev
          ? {
              ...prev,
              loading: false,
              error: 'No se pudo descargar el PDF en este momento. Intenta nuevamente.',
            }
          : null
      );
    }
  };

  const handleDownloadPdfAttachment = async (
    order: WorkOrder,
    attachment: ClosureAttachmentRef
  ) => {
    setPdfFeedbackError(null);
    const dataUrl =
      attachment.dataUrl ??
      (onResolveOrderPdfDataUrl ? await onResolveOrderPdfDataUrl(order, attachment) : null);
    if (!dataUrl) {
      setPdfFeedbackError('No se encontró el archivo PDF para descargar.');
      return;
    }
    triggerPdfDataUrlDownload(attachment.fileName, dataUrl);
  };

  const handleTriggerAttachPdf = (order: WorkOrder, kind: ActivityPdfKind) => {
    setPdfFeedbackError(null);
    uploadTargetRef.current = { order, kind };
    uploadInputRef.current?.click();
  };

  const handleInlinePdfFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = uploadTargetRef.current;
    uploadTargetRef.current = null;
    if (!file || !target || !onAttachOrderPdf) return;
    try {
      const attachment = await readPdfFileToAttachment(file, target.kind);
      onAttachOrderPdf(target.order, attachment);
      setPdfFeedbackError(null);
    } catch (err) {
      setPdfFeedbackError(
        err instanceof Error ? err.message : 'No se pudo adjuntar el archivo PDF.'
      );
    }
  };

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const crewMap = useMemo(() => new Map(crews.map((c) => [c.id, c])), [crews]);
  const reportByOrderId = useMemo(
    () => new Map(fieldReports.map((r) => [r.workOrderId, r])),
    [fieldReports]
  );
  const directory = useMemo(() => buildTechnicianDirectory(users, crews), [users, crews]);

  const permitSummary = useMemo(
    () => summarizePermits(workOrders, REFERENCE_DATE_ISO),
    [workOrders]
  );

  const stats = useMemo(() => {
    let porProgramar = 0;
    let programadasActivas = 0;
    let sinOcActivas = 0;
    let completadas = 0;

    for (const wo of workOrders) {
      if (wo.status === 'Completada') {
        completadas += 1;
        continue;
      }
      const scheduled = isWorkOrderScheduled(wo);
      const assigned = hasAnyAssignedPersonnel(wo);
      if (!scheduled || !assigned) {
        porProgramar += 1;
      } else {
        programadasActivas += 1;
      }
      if (!(wo.purchaseOrderNumber ?? '').trim()) {
        sinOcActivas += 1;
      }
    }

    return {
      porProgramar,
      programadasActivas,
      activasTotales: porProgramar + programadasActivas,
      sinOcActivas,
      completadas,
    };
  }, [workOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const list = workOrders.filter((wo) => {
      const scheduled = isWorkOrderScheduled(wo);
      const assigned = hasAnyAssignedPersonnel(wo);
      const needsScheduling = wo.status !== 'Completada' && (!scheduled || !assigned);

      if (filter === 'por_programar' && !needsScheduling) return false;
      if (filter === 'activas' && wo.status === 'Completada') return false;
      if (filter === 'programadas' && (wo.status === 'Completada' || !scheduled || !assigned)) {
        return false;
      }
      if (filter === 'sin_oc' && (wo.status === 'Completada' || Boolean((wo.purchaseOrderNumber ?? '').trim()))) {
        return false;
      }
      if (filter === 'permisos_riesgo') {
        const pe = evaluatePermitExpiration(wo.permit, wo, REFERENCE_DATE_ISO);
        if (wo.status === 'Completada' || (!pe.isExpired && !pe.isExpiringSoon)) return false;
      }
      if (filter === 'completadas' && wo.status !== 'Completada') return false;

      if (serviceTypeFilter !== 'all' && wo.serviceType !== serviceTypeFilter) return false;

      if (!q) return true;
      const site = siteMap.get(wo.siteId);
      const client = site?.clientId ? clientMap.get(site.clientId) : undefined;
      const assignedTechs = resolveOrderAssignedTechnicians(wo, directory, crews);
      const activityLabel = getActivityTypeLabel(wo).toLowerCase();

      return (
        activityLabel.includes(q) ||
        (wo.purchaseOrderNumber?.toLowerCase().includes(q) ?? false) ||
        wo.code.toLowerCase().includes(q) ||
        (wo.otFolio?.toLowerCase().includes(q) ?? false) ||
        wo.title.toLowerCase().includes(q) ||
        wo.category.toLowerCase().includes(q) ||
        (site?.name.toLowerCase().includes(q) ?? false) ||
        (site?.storeCode?.toLowerCase().includes(q) ?? false) ||
        (site?.code.toLowerCase().includes(q) ?? false) ||
        (site?.sector.toLowerCase().includes(q) ?? false) ||
        (client?.name.toLowerCase().includes(q) ?? false) ||
        assignedTechs.some((t) => t.displayName.toLowerCase().includes(q))
      );
    });

    // Sort: Por programar first (Urgent -> Alta -> Normal), then scheduled by date/time, then completed
    return [...list].sort((a, b) => {
      const aCompleted = a.status === 'Completada' ? 1 : 0;
      const bCompleted = b.status === 'Completada' ? 1 : 0;
      if (aCompleted !== bCompleted) return aCompleted - bCompleted;

      const aUnscheduled = !isWorkOrderScheduled(a) || !hasAnyAssignedPersonnel(a) ? 0 : 1;
      const bUnscheduled = !isWorkOrderScheduled(b) || !hasAnyAssignedPersonnel(b) ? 0 : 1;
      if (aUnscheduled !== bUnscheduled) return aUnscheduled - bUnscheduled;

      const pWeight = (p: WorkOrder['priority']) => (p === 'Urgente' ? 0 : p === 'Alta' ? 1 : 2);
      const pDiff = pWeight(a.priority) - pWeight(b.priority);
      if (aUnscheduled === 0 && pDiff !== 0) return pDiff;

      const dateCompare = (a.scheduledDate || '9999-99-99').localeCompare(
        b.scheduledDate || '9999-99-99'
      );
      if (dateCompare !== 0) return dateCompare;
      return (a.scheduledTime || '23:59').localeCompare(b.scheduledTime || '23:59');
    });
  }, [workOrders, filter, serviceTypeFilter, searchTerm, siteMap, clientMap, directory, crews]);

  const toggleExpanded = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  return (
    <div className="space-y-5">
      {/* Standalone Top Summary Strip */}
      {mode === 'standalone' && (
        <section
          aria-label="Resumen del cuadro de mando de actividades"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          <button
            type="button"
            onClick={() => setFilter('por_programar')}
            className={`text-left bg-white border rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
              filter === 'por_programar'
                ? 'border-blue-600 ring-2 ring-blue-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <p className="text-sm font-semibold text-slate-600">Por programar</p>
            <p
              className={`mt-1 text-3xl font-bold font-mono tabular-nums ${
                stats.porProgramar > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {stats.porProgramar}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {stats.porProgramar === 0
                ? 'Todo calendarizado'
                : 'Sin fecha o sin técnicos aún'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setFilter('programadas')}
            className={`text-left bg-white border rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
              filter === 'programadas'
                ? 'border-blue-600 ring-2 ring-blue-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <p className="text-sm font-semibold text-slate-600">Programadas activas</p>
            <p className="mt-1 text-3xl font-bold font-mono tabular-nums text-blue-700">
              {stats.programadasActivas}
            </p>
            <p className="mt-1 text-xs text-slate-600">Con fecha y técnicos asignados</p>
          </button>

          <button
            type="button"
            onClick={() => setFilter('sin_oc')}
            className={`text-left bg-white border rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
              filter === 'sin_oc'
                ? 'border-blue-600 ring-2 ring-blue-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <p className="text-sm font-semibold text-slate-600">Pendientes de OC</p>
            <p
              className={`mt-1 text-3xl font-bold font-mono tabular-nums ${
                stats.sinOcActivas > 0 ? 'text-red-700' : 'text-slate-900'
              }`}
            >
              {stats.sinOcActivas}
            </p>
            <p className="mt-1 text-xs text-slate-600">Actividades activas sin OC</p>
          </button>

          <button
            type="button"
            onClick={() => setFilter('completadas')}
            className={`text-left bg-white border rounded-2xl p-4 sm:p-5 transition-colors cursor-pointer ${
              filter === 'completadas'
                ? 'border-blue-600 ring-2 ring-blue-100'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <p className="text-sm font-semibold text-slate-600">Completadas</p>
            <p className="mt-1 text-3xl font-bold font-mono tabular-nums text-emerald-700">
              {stats.completadas}
            </p>
            <p className="mt-1 text-xs text-slate-600">Trabajos ejecutados</p>
          </button>
        </section>
      )}

      {/* Main Command Board Container */}
      <section
        aria-label="Cuadro de mando de actividades"
        className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
      >
        {/* Header & Primary Controls */}
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                Cuadro de Mando de Actividades
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Identifica rápido por <strong className="text-slate-900">1. Tipo de actividad</strong>,{' '}
                <strong className="text-slate-900">2. OC</strong> y{' '}
                <strong className="text-slate-900">3. OT</strong>. Toca cualquier fila para ver el
                local y todos los datos, o pulsa <strong className="text-blue-700">PROGRAMAR</strong>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {mode === 'embedded' && onOpenFullScreenBoard && (
                <button
                  type="button"
                  onClick={onOpenFullScreenBoard}
                  className="min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Maximize2 className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  Pantalla completa
                </button>
              )}

              {mode === 'standalone' && onOpenCalendarView && (
                <button
                  type="button"
                  onClick={onOpenCalendarView}
                  className="min-h-[44px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <CalendarPlus className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  Abrir Calendario
                </button>
              )}

              {onOpenPermitsControl && (
                <button
                  type="button"
                  onClick={onOpenPermitsControl}
                  className={`min-h-[44px] px-3.5 py-2 border text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                    permitSummary.atRiskCount > 0
                      ? 'bg-rose-50 border-rose-300 text-rose-900 hover:bg-rose-100 shadow-xs'
                      : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <ShieldAlert className={`w-4 h-4 ${permitSummary.atRiskCount > 0 ? 'text-rose-600' : 'text-slate-600'}`} />
                  <span>Permisos de Obra</span>
                  {permitSummary.atRiskCount > 0 && (
                    <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded-full bg-rose-600 text-white">
                      {permitSummary.atRiskCount}
                    </span>
                  )}
                </button>
              )}

              {onCreateNewOrder && (
                <button
                  type="button"
                  onClick={() => onCreateNewOrder(true)}
                  className="min-h-[46px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Nueva Actividad
                </button>
              )}
            </div>
          </div>

          {/* Search & Activity Type Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por tipo de actividad, OC, OT, nombre o código de tienda (ej. E643) o técnico..."
                aria-label="Buscar en el cuadro de mando de actividades"
                className="w-full min-h-[46px] pl-10 pr-4 py-2.5 text-sm sm:text-base bg-slate-50 border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            </div>

            <label className="flex items-center gap-2 shrink-0">
              <span className="text-xs sm:text-sm font-semibold text-slate-700 whitespace-nowrap">
                Tipo:
              </span>
              <select
                value={serviceTypeFilter}
                onChange={(e) => setServiceTypeFilter(e.target.value as 'all' | ServiceType)}
                className="min-h-[46px] px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              >
                <option value="all">Todos los tipos</option>
                {(Object.keys(SHORT_SERVICE_LABELS) as ServiceType[]).map((st) => (
                  <option key={st} value={st}>
                    {SHORT_SERVICE_LABELS[st]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Segmented Quick Filters */}
          <div
            role="tablist"
            aria-label="Filtrar actividades del cuadro de mando"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto"
          >
            {(
              [
                { id: 'activas', label: `Activas (${stats.activasTotales})`, warn: false },
                { id: 'por_programar', label: `Por programar (${stats.porProgramar})`, warn: false },
                { id: 'programadas', label: `Programadas (${stats.programadasActivas})`, warn: false },
                { id: 'sin_oc', label: `Sin OC (${stats.sinOcActivas})`, warn: false },
                ...(permitSummary.atRiskCount > 0
                  ? [
                      {
                        id: 'permisos_riesgo' as const,
                        label: `Permisos en riesgo (${permitSummary.atRiskCount})`,
                        warn: true,
                      },
                    ]
                  : []),
                { id: 'completadas', label: `Completadas (${stats.completadas})`, warn: false },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : tab.warn
                    ? 'text-amber-800 hover:text-amber-950'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {tab.warn && <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Desktop Column Labels for Instant 1-2-3 Visual Scan */}
        {filteredOrders.length > 0 && (
          <div className="hidden lg:grid lg:grid-cols-12 gap-4 px-5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
            <div className="col-span-4">1. Tipo de actividad · Tienda</div>
            <div className="col-span-2">2. Orden de Compra (OC)</div>
            <div className="col-span-2">3. Orden de Trabajo (OT)</div>
            <div className="col-span-2">Programación y técnicos</div>
            <div className="col-span-2 text-right">Acción</div>
          </div>
        )}

        {/* Activity Rows */}
        {filteredOrders.length === 0 ? (
          <div className="p-8 sm:p-10 text-center space-y-3">
            <p className="text-base font-bold text-slate-900">
              {filter === 'por_programar'
                ? 'No hay actividades pendientes por programar en este momento.'
                : 'No hay actividades que coincidan con tu búsqueda.'}
            </p>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {filter === 'por_programar'
                ? 'Todas las actividades activas ya tienen fecha y técnicos asignados, o puedes registrar una nueva actividad.'
                : 'Prueba limpiando los filtros o registrando una nueva actividad para programarla en el calendario.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              {(filter !== 'activas' || searchTerm || serviceTypeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('activas');
                    setServiceTypeFilter('all');
                    setSearchTerm('');
                  }}
                  className="min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 text-sm font-semibold rounded-xl cursor-pointer"
                >
                  Ver todas las activas
                </button>
              )}
              {onCreateNewOrder && (
                <button
                  type="button"
                  onClick={() => onCreateNewOrder(true)}
                  className="min-h-[46px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Nueva Actividad
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredOrders.map((wo) => {
              const site = siteMap.get(wo.siteId);
              const client = site?.clientId ? clientMap.get(site.clientId) : undefined;
              const crew = wo.assignedCrewId ? crewMap.get(wo.assignedCrewId) : undefined;
              const assignedTechs = resolveOrderAssignedTechnicians(wo, directory, crews);
              const scheduled = isWorkOrderScheduled(wo);
              const needsScheduling =
                wo.status !== 'Completada' && (!scheduled || assignedTechs.length === 0);
              const ocInfo = formatOcDisplay(wo);
              const activityTypeLabel = getActivityTypeLabel(wo);
              const activityTypeColor = getActivityTypeTextColor(wo);
              const expanded = Boolean(expandedOrderIds[wo.id]);
              const win = scheduled ? getOrderTimeWindow(wo) : null;
              const fieldReport = reportByOrderId.get(wo.id);
              const closureStage = deriveTechnicalClosureStage(wo, fieldReport, invoices);
              const closureMeta = getTechnicalClosureStageMeta(closureStage);
              const hasMissingAddress =
                !site?.address ||
                site.address.toLowerCase().includes('pendiente') ||
                site.address.trim().length < 5;

              const otPdfAtt = getOrderOtPdfAttachment(wo);
              const ocPdfAtt = getOrderOcPdfAttachment(wo);

              return (
                <article
                  key={wo.id}
                  className={`transition-colors ${
                    expanded ? 'bg-slate-50/70' : 'hover:bg-slate-50/50'
                  }`}
                >
                  {/* Quick-Scan Summary Row */}
                  <div className="p-4 sm:px-5 sm:py-4 grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-center">
                    {/* Column 1: Tipo de actividad + Store quick context */}
                    <button
                      type="button"
                      onClick={() => toggleExpanded(wo.id)}
                      aria-expanded={expanded}
                      className="lg:col-span-4 text-left min-w-0 space-y-1 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg"
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className={`text-sm sm:text-base font-bold ${activityTypeColor}`}>
                          {activityTypeLabel}
                        </span>
                        {wo.category &&
                          wo.category.toLowerCase() !== activityTypeLabel.toLowerCase() && (
                            <span className="text-xs font-semibold text-slate-600">
                              · {wo.category}
                            </span>
                          )}
                        {wo.priority === 'Urgente' && (
                          <span className="text-xs font-bold text-red-700">· Urgente</span>
                        )}
                        {(() => {
                          const pe = evaluatePermitExpiration(wo.permit, wo, REFERENCE_DATE_ISO);
                          if (wo.status === 'Completada') return null;
                          if (pe.status === 'vencido') {
                            return (
                              <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md bg-rose-100 text-rose-800">
                                <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                Vencido
                              </span>
                            );
                          }
                          if (pe.status === 'vence_hoy') {
                            return (
                              <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md bg-orange-100 text-orange-950">
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                Vence hoy
                              </span>
                            );
                          }
                          if (pe.status === 'por_vencer_urgente') {
                            return (
                              <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">
                                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                Vence en {pe.daysRemaining}d
                              </span>
                            );
                          }
                          return null;
                        })()}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 truncate group-hover:text-blue-800 transition-colors">
                        {site?.name ?? 'Local por confirmar'}
                        {(site?.storeCode || site?.code) && (
                          <span className="font-mono font-normal text-slate-600">
                            {' '}
                            · {site.storeCode ?? site.code}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-600 truncate">
                        {wo.title}
                      </p>
                      {hasEmergencyBriefing(wo) && (
                        <p className="text-xs font-bold text-rose-700 truncate">
                          {summarizeEmergencyBriefing(wo.emergencyBriefing).badgeText}
                        </p>
                      )}
                    </button>

                    {/* Column 2: OC */}
                    <div className="lg:col-span-2 min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleExpanded(wo.id)}
                        className="text-left min-w-0 w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg"
                      >
                        <span className="lg:hidden text-xs font-semibold text-slate-500 mr-1.5">
                          2. OC:
                        </span>
                        <span
                          className={`text-sm font-mono tabular-nums font-bold ${
                            ocInfo.isMissing ? 'text-amber-800' : 'text-slate-900'
                          }`}
                        >
                          {ocInfo.text}
                        </span>
                        {wo.quoteNumber && (
                          <p className="text-xs font-mono text-slate-500 truncate mt-0.5">
                            Cot. {wo.quoteNumber}
                          </p>
                        )}
                      </button>
                      {ocPdfAtt && (
                        <button
                          type="button"
                          onClick={() => void handleOpenPdfAttachment(wo, ocPdfAtt)}
                          className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline-offset-2 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Ver PDF OC
                        </button>
                      )}
                    </div>

                    {/* Column 3: OT */}
                    <div className="lg:col-span-2 min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleExpanded(wo.id)}
                        className="text-left min-w-0 w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg"
                      >
                        <span className="lg:hidden text-xs font-semibold text-slate-500 mr-1.5">
                          3. OT:
                        </span>
                        <span className="text-sm font-mono tabular-nums font-bold text-slate-900">
                          {wo.otFolio ? `OT N° ${wo.otFolio}` : wo.code}
                        </span>
                        {wo.otFolio && wo.isAutoSuggestedOtFolio && (
                          <span className="ml-1.5 text-xs font-semibold text-blue-700">
                            (sugerida)
                          </span>
                        )}
                        <p className="text-xs font-mono text-slate-500 truncate mt-0.5">
                          {wo.code} · {wo.status}
                        </p>
                      </button>
                      {otPdfAtt && (
                        <button
                          type="button"
                          onClick={() => void handleOpenPdfAttachment(wo, otPdfAtt)}
                          className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline-offset-2 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          Ver PDF OT
                        </button>
                      )}
                    </div>

                    {/* Column 4: Scheduling status & assigned technicians */}
                    <button
                      type="button"
                      onClick={() => toggleExpanded(wo.id)}
                      className="lg:col-span-2 text-left min-w-0 space-y-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg"
                    >
                      {!scheduled ? (
                        <p className="text-sm font-bold text-amber-800">Por programar</p>
                      ) : (
                        <p className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                          {formatShortDateEs(wo.scheduledDate)}{' '}
                          <span className="text-slate-600 font-normal">
                            {win ? `${win.startLabel}–${win.endLabel}` : wo.scheduledTime}
                          </span>
                        </p>
                      )}
                      {formatWorkshopAndStoreTimes(wo) && (
                        <p className="text-xs font-mono font-semibold text-blue-800 truncate">
                          {formatWorkshopAndStoreTimes(wo)}
                        </p>
                      )}
                      <p className="text-xs text-slate-600 truncate">
                        {assignedTechs.length > 0
                          ? `${assignedTechs.length} ${
                              assignedTechs.length === 1 ? 'técnico' : 'técnicos'
                            }: ${assignedTechs.map((t) => t.displayName.split(' ')[0]).join(', ')}`
                          : 'Sin técnicos asignados'}
                      </p>
                    </button>

                    {/* Column 5: Primary Action Button (PROGRAMAR) + Expand toggle */}
                    <div className="lg:col-span-2 flex flex-wrap lg:flex-nowrap items-center justify-start lg:justify-end gap-2">
                      {canManageSchedule && wo.status !== 'Completada' && (
                        <button
                          type="button"
                          onClick={() => onScheduleOrder(wo)}
                          className={`min-h-[44px] px-4 py-2 text-sm font-bold rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            needsScheduling
                              ? 'bg-blue-700 hover:bg-blue-800 text-white shadow-xs'
                              : 'bg-slate-900 hover:bg-slate-800 text-white'
                          }`}
                        >
                          <CalendarPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                          {needsScheduling ? 'PROGRAMAR' : 'Reprogramar'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => toggleExpanded(wo.id)}
                        aria-expanded={expanded}
                        aria-label={
                          expanded
                            ? `Ocultar detalle de ${wo.code}`
                            : `Desglosar información de ${wo.code}`
                        }
                        className="min-h-[44px] min-w-[44px] px-2.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span className="lg:hidden">{expanded ? 'Ocultar' : 'Desglosar'}</span>
                        {expanded ? (
                          <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expandable Detailed Breakdown (Desglose completo de OC, OT, Tienda y Técnicos) */}
                  {expanded && (
                    <div className="px-4 sm:px-5 pb-5 pt-1 border-t border-slate-200/80 bg-slate-50/90 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-3 text-sm">
                        {/* Block 1: Store & Contact Details */}
                        <div className="space-y-1.5">
                          <p className="text-xs font-bold text-slate-500">
                            Tienda / Local asociado
                          </p>
                          <p className="font-bold text-slate-900">
                            {site?.name ?? 'Local no asignado'}
                            {(site?.storeCode || site?.code) && (
                              <span className="font-mono font-semibold text-slate-600">
                                {' '}
                                ({site.storeCode ?? site.code})
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-slate-700">
                            {client ? `${client.name} · ` : ''}
                            {site?.sector ?? 'Zona por definir'}
                          </p>
                          <p
                            className={`text-xs flex items-start gap-1.5 ${
                              hasMissingAddress ? 'text-amber-800 font-semibold' : 'text-slate-700'
                            }`}
                          >
                            <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                            <span>
                              {hasMissingAddress
                                ? 'Dirección pendiente de completar en catálogo de locales'
                                : site?.address}
                            </span>
                          </p>
                          {site?.contactName && (
                            <p className="text-xs text-slate-700 pt-1">
                              Encargado: <strong className="text-slate-900">{site.contactName}</strong>
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700">
                            {site?.contactPhone && (
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Phone className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                                {site.contactPhone}
                              </span>
                            )}
                            {site?.contactEmail && (
                              <span className="inline-flex items-center gap-1 break-all">
                                <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                                {site.contactEmail}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Block 2: Activity, OC, OT & Permits */}
                        <div className="space-y-1.5">
                          <p className="text-xs font-bold text-slate-500">
                            Detalle de OC, OT y Servicio
                          </p>
                          <p className="font-semibold text-slate-900">{wo.title}</p>
                          <p className="text-xs text-slate-700 leading-relaxed">
                            {wo.description}
                          </p>
                          <div className="text-xs text-slate-700 space-y-1 pt-1">
                            <p>
                              Tipo de servicio:{' '}
                              <strong className="text-slate-900">
                                {wo.serviceType
                                  ? SERVICE_TYPE_LABELS[wo.serviceType]
                                  : wo.category}
                              </strong>
                            </p>
                            <p>
                              Equipo:{' '}
                              <strong className="text-slate-900">{wo.category}</strong> · Duración
                              estimada:{' '}
                              <strong className="font-mono tabular-nums text-slate-900">
                                {wo.estimatedDurationMin} min
                              </strong>
                            </p>
                            {formatWorkshopAndStoreTimes(wo) && (
                              <p>
                                Citación:{' '}
                                <strong className="font-mono text-blue-800">
                                  {formatWorkshopAndStoreTimes(wo)}
                                </strong>
                              </p>
                            )}
                            <div className="space-y-1">
                              <p>
                                Permiso:{' '}
                                <strong
                                  className={
                                    wo.permit.status === 'Aprobado'
                                      ? 'text-emerald-700'
                                      : 'text-amber-800'
                                  }
                                >
                                  {wo.permit.permitNumber} ({wo.permit.status})
                                </strong>{' '}
                                · Nómina acceso:{' '}
                                <strong
                                  className={
                                    wo.accessRosterSentAt ? 'text-emerald-700' : 'text-amber-800'
                                  }
                                >
                                  {wo.accessRosterSentAt ? 'Enviada' : 'Pendiente'}
                                </strong>
                              </p>
                              {(() => {
                                const pe = evaluatePermitExpiration(wo.permit, wo, REFERENCE_DATE_ISO);
                                return (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    <span
                                      className={`text-xs px-2 py-0.5 rounded-full border ${pe.badgeClass}`}
                                    >
                                      {pe.badgeLabel}
                                    </span>
                                    <span className="text-xs text-slate-600 font-mono">
                                      (Vence: {pe.validUntil})
                                    </span>
                                    {pe.requiresPriorityEscalation &&
                                      wo.priority !== 'Urgente' &&
                                      onUpdateWorkOrder && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onUpdateWorkOrder({ ...wo, priority: 'Urgente' });
                                          }}
                                          className="px-2 py-0.5 text-xs font-bold bg-rose-600 text-white rounded hover:bg-rose-700 cursor-pointer inline-flex items-center gap-1"
                                        >
                                          <Zap className="w-2.5 h-2.5" />
                                          Elevar a Urgente
                                        </button>
                                      )}
                                    {onOpenPermitsControl && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOpenPermitsControl();
                                        }}
                                        className="px-2 py-0.5 text-xs font-semibold bg-blue-50 text-blue-700 rounded hover:bg-blue-100 border border-blue-200 cursor-pointer"
                                      >
                                        Gestionar / Prórroga
                                      </button>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                            <p>
                              Etapa cierre:{' '}
                              <strong className={closureMeta.toneClass}>{closureMeta.label}</strong>
                            </p>
                          </div>
                        </div>

                        {/* Block 3: Schedule & Assigned Technicians */}
                        <div className="space-y-1.5">
                          <p className="text-xs font-bold text-slate-500">
                            Programación y Técnicos Asignados
                          </p>
                          {scheduled ? (
                            <p className="text-sm font-mono tabular-nums font-bold text-slate-900">
                              {formatShortDateEs(wo.scheduledDate)} ·{' '}
                              {win ? `${win.startLabel}–${win.endLabel}` : wo.scheduledTime}
                            </p>
                          ) : (
                            <p className="text-sm font-bold text-amber-800">
                              Actividad sin fecha — lista para programar en calendario
                            </p>
                          )}

                          {crew && (
                            <p className="text-xs text-slate-700 inline-flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                              <span>
                                Cuadrilla base: <strong className="text-slate-900">{crew.name}</strong>
                              </span>
                            </p>
                          )}

                          {assignedTechs.length > 0 ? (
                            <ul className="space-y-1 pt-1">
                              {assignedTechs.map((tech) => (
                                <li
                                  key={tech.id}
                                  className="text-xs text-slate-800 flex items-center gap-1.5"
                                >
                                  <UserCheck
                                    className="w-3.5 h-3.5 text-emerald-700 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="font-semibold text-slate-900">
                                    {tech.displayName}
                                  </span>
                                  <span className="text-slate-500">· {tech.crewName}</span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-xs text-slate-600 pt-1">
                              Aún no se han sumado técnicos. Pulsa <strong>PROGRAMAR</strong> para
                              elegir fecha y técnicos disponibles en el calendario.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Emergency Evidence (Photos/Videos) & Admin Suggestions */}
                      {(isEmergencyOrder(wo) || hasEmergencyBriefing(wo)) && (
                        <div className="pt-3 border-t border-slate-200/80 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-bold text-rose-800">
                              Evidencia de emergencia (fotos/videos) y sugerencias para técnicos
                            </p>
                            {onUpdateWorkOrder && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingBriefingOrderId === wo.id) {
                                    setEditingBriefingOrderId(null);
                                  } else {
                                    setBriefingDraft(
                                      wo.emergencyBriefing
                                        ? {
                                            adminSuggestions:
                                              wo.emergencyBriefing.adminSuggestions ?? '',
                                            media: [...(wo.emergencyBriefing.media ?? [])],
                                            updatedAt: wo.emergencyBriefing.updatedAt,
                                            updatedByName: wo.emergencyBriefing.updatedByName,
                                          }
                                        : { adminSuggestions: '', media: [] }
                                    );
                                    setEditingBriefingOrderId(wo.id);
                                  }
                                }}
                                className="min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-900 cursor-pointer"
                              >
                                {editingBriefingOrderId === wo.id
                                  ? 'Cerrar editor'
                                  : hasEmergencyBriefing(wo)
                                  ? 'Editar evidencia / sugerencias'
                                  : 'Adjuntar fotos, videos y sugerencias'}
                              </button>
                            )}
                          </div>

                          {editingBriefingOrderId === wo.id ? (
                            <EmergencyBriefingEditor
                              value={briefingDraft}
                              onChange={setBriefingDraft}
                              onResolveMediaDataUrl={
                                onResolveEmergencyMediaDataUrl
                                  ? (media) => onResolveEmergencyMediaDataUrl(wo, media)
                                  : undefined
                              }
                              onSave={(briefing) => {
                                const sanitized = sanitizeEmergencyBriefing(briefing);
                                onUpdateWorkOrder?.({
                                  ...wo,
                                  emergencyBriefing: sanitized,
                                });
                                setEditingBriefingOrderId(null);
                              }}
                            />
                          ) : hasEmergencyBriefing(wo) ? (
                            <EmergencyBriefingViewer
                              orderCode={wo.code}
                              orderTitle={wo.title}
                              briefing={wo.emergencyBriefing}
                              variant="light"
                              onResolveMediaDataUrl={
                                onResolveEmergencyMediaDataUrl
                                  ? (media) => onResolveEmergencyMediaDataUrl(wo, media)
                                  : undefined
                              }
                            />
                          ) : (
                            <p className="text-xs text-slate-600 bg-white border border-dashed border-rose-200 rounded-xl p-3">
                              Aún no se han adjuntado fotos, videos ni sugerencias del administrador para esta emergencia.
                            </p>
                          )}
                        </div>
                      )}

                      {/* Attached OT & OC PDF Documents Strip */}
                      <div className="pt-3 border-t border-slate-200/80 space-y-2.5">
                        <p className="text-xs font-bold text-slate-500">
                          Documentos PDF de la actividad (OT y OC)
                        </p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {(
                            [
                              {
                                kind: 'orden_servicio' as ActivityPdfKind,
                                label: 'PDF de la Orden de Trabajo (OT)',
                                attachment: otPdfAtt,
                              },
                              {
                                kind: 'oc' as ActivityPdfKind,
                                label: 'PDF de la Orden de Compra (OC)',
                                attachment: ocPdfAtt,
                              },
                            ] as const
                          ).map((docSlot) => (
                            <div
                              key={docSlot.kind}
                              className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                                  <FileText
                                    className={`w-4 h-4 shrink-0 ${
                                      docSlot.attachment ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span>{docSlot.label}</span>
                                </p>
                                {docSlot.attachment ? (
                                  <p
                                    className="text-xs text-slate-600 truncate mt-0.5 font-mono tabular-nums"
                                    title={docSlot.attachment.fileName}
                                  >
                                    {docSlot.attachment.fileName} ·{' '}
                                    {formatPdfFileSize(docSlot.attachment.sizeBytes)}
                                  </p>
                                ) : (
                                  <p className="text-xs text-slate-500 mt-0.5">
                                    Sin documento PDF adjunto todavía
                                  </p>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {docSlot.attachment ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleOpenPdfAttachment(wo, docSlot.attachment!)
                                      }
                                      className="min-h-[40px] px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                      Ver PDF
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDownloadPdfAttachment(wo, docSlot.attachment!)
                                      }
                                      aria-label={`Descargar ${docSlot.label}`}
                                      className="min-h-[40px] px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                    >
                                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                      Descargar
                                    </button>
                                    {canManageSchedule && onAttachOrderPdf && (
                                      <button
                                        type="button"
                                        onClick={() => handleTriggerAttachPdf(wo, docSlot.kind)}
                                        className="min-h-[40px] px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                      >
                                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                                        Cambiar
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  canManageSchedule &&
                                  onAttachOrderPdf && (
                                    <button
                                      type="button"
                                      onClick={() => handleTriggerAttachPdf(wo, docSlot.kind)}
                                      className="min-h-[40px] px-3 py-1.5 bg-white hover:bg-blue-50 text-slate-900 border border-slate-300 hover:border-blue-600 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                                    >
                                      <Upload className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                                      Adjuntar PDF
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                        {pdfFeedbackError && (
                          <p role="alert" className="text-xs font-semibold text-red-700">
                            {pdfFeedbackError}
                          </p>
                        )}
                      </div>

                      {/* Drill-Down Action Bar */}
                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200/80">
                        {canManageSchedule && wo.status !== 'Completada' && (
                          <button
                            type="button"
                            onClick={() => onScheduleOrder(wo)}
                            className="min-h-[42px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-bold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                            {needsScheduling
                              ? 'PROGRAMAR en calendario y asignar técnicos'
                              : 'Cambiar fecha o técnicos en calendario'}
                          </button>
                        )}

                        {onOpenOrderDetail && (
                          <button
                            type="button"
                            onClick={() => onOpenOrderDetail(wo, 'resumen')}
                            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Wrench className="w-4 h-4 text-slate-600" aria-hidden="true" />
                            Ficha, fotos y permiso
                          </button>
                        )}

                        {onOpenFieldExecution && (
                          <button
                            type="button"
                            onClick={() => onOpenFieldExecution(wo)}
                            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <ClipboardCheck className="w-4 h-4 text-blue-700" aria-hidden="true" />
                            Planilla en terreno
                          </button>
                        )}

                        {fieldReport && onOpenFieldReportPrint && (
                          <button
                            type="button"
                            onClick={() => onOpenFieldReportPrint(wo, fieldReport)}
                            className="min-h-[42px] px-3.5 py-2 bg-emerald-50 border border-emerald-300 hover:bg-emerald-100 text-emerald-900 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <FileCheck2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                            Ver PDF
                          </button>
                        )}

                        {onOpenTechnicalClosure && (
                          <button
                            type="button"
                            onClick={() => onOpenTechnicalClosure(wo)}
                            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-900 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <FileCheck2 className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                            Cierre técnico / PDF
                          </button>
                        )}

                        {fieldReport &&
                          onGenerateCorrectiveOrder &&
                          !fieldReport.linkedCorrectiveOrderId &&
                          fieldReport.sheets.some((sh) =>
                            sh.items.some((i) => i.status === 'R' || i.status === 'X')
                          ) && (
                            <button
                              type="button"
                              onClick={() => onGenerateCorrectiveOrder(wo, fieldReport)}
                              className="min-h-[42px] px-3.5 py-2 bg-amber-50 border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Wrench className="w-4 h-4 text-amber-800" aria-hidden="true" />
                              Generar OT Correctiva
                            </button>
                          )}

                        {onOpenRouteOnMap && (
                          <button
                            type="button"
                            onClick={() => onOpenRouteOnMap(wo.assignedCrewId, wo.siteId)}
                            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Navigation className="w-4 h-4 text-slate-600" aria-hidden="true" />
                            Ver en mapa
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Hidden shared PDF input for inline attach/replace inside Command Board */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        onChange={handleInlinePdfFileChange}
      />

      {previewState && (
        <PdfAttachmentPreviewModal
          title={previewState.title}
          attachment={previewState.attachment}
          resolvedDataUrl={previewState.dataUrl}
          loading={previewState.loading}
          error={previewState.error}
          onClose={() => setPreviewState(null)}
        />
      )}
    </div>
  );
};
