import React, { useMemo, useState } from 'react';
import { CalendarClock, CalendarPlus, Clock, Sparkles, X } from 'lucide-react';
import type {
  AssetCategory,
  ClientAccount,
  ClosureAttachmentRef,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  EmergencyBriefingInfo,
  FieldExecutionRecord,
  ServiceType,
  SiteAsset,
  SiteLocation,
  UserProfile,
  WorkOrder,
  WorkOrderPriority,
} from '../types/logistics';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import { allocateNextOtFolio } from '../utils/fieldExecutionEngine';
import { SERVICE_TYPE_LABELS } from '../utils/montelecConfigEngine';
import { suggestPrimaryCategoryForSite } from '../utils/siteSearchEngine';
import {
  mergeActivityPdfAttachments,
  resolveDraftOtFolioOnOtPdfChange,
  resolveWorkOrderScheduleTimes,
} from '../utils/activityPdfAttachments';
import { getOrderTimeWindow } from '../utils/governanceEngine';
import { isEmergencyOrder, sanitizeEmergencyBriefing } from '../utils/emergencyBriefingEngine';
import { SmartSiteSelector } from './SmartSiteSelector';
import { ActivityPdfAttachmentsInput } from './ActivityPdfAttachmentsInput';
import { PdfAttachmentPreviewModal } from './PdfAttachmentPreviewModal';
import { EmergencyBriefingEditor } from './EmergencyBriefingEditor';
import { OperationCategorySelect } from './OperationCategorySelect';
import { PersonnelAssignmentPicker } from './PersonnelAssignmentPicker';

interface QuickCreateActivityModalProps {
  company: CompanyProfile | null;
  templateConfig: CompanyTemplateConfig;
  sites: SiteLocation[];
  clients: ClientAccount[];
  assets: SiteAsset[];
  crews: CrewTeam[];
  users?: UserProfile[];
  workOrders: WorkOrder[];
  fieldReports: FieldExecutionRecord[];
  defaultUnscheduled?: boolean;
  onUpdateSiteAddress?: (siteId: string, newAddress: string) => void;
  onAddCustomCategory?: (
    label: string
  ) => { ok: boolean; category?: string; reason?: string };
  onClose: () => void;
  onCreated: (order: WorkOrder, openCalendarNow: boolean) => void;
}

export const QuickCreateActivityModal: React.FC<QuickCreateActivityModalProps> = ({
  company,
  templateConfig,
  sites,
  clients,
  assets,
  crews,
  users = [],
  workOrders,
  fieldReports,
  defaultUnscheduled = true,
  onUpdateSiteAddress,
  onAddCustomCategory,
  onClose,
  onCreated,
}) => {
  const defaultSiteId = sites[0]?.id ?? '';
  const suggestedOtFolio = useMemo(() => {
    const existingFolios = [
      ...workOrders.map((w) => w.otFolio ?? ''),
      ...fieldReports.map((r) => r.otFolio),
    ].filter(Boolean);
    return allocateNextOtFolio(templateConfig.nextOtFolio, existingFolios).folio;
  }, [templateConfig.nextOtFolio, workOrders, fieldReports]);

  const [title, setTitle] = useState('');
  const [siteId, setSiteId] = useState(defaultSiteId);
  const [serviceType, setServiceType] = useState<ServiceType>('preventiva_cortinas');
  const [category, setCategory] = useState<AssetCategory>(
    defaultSiteId
      ? suggestPrimaryCategoryForSite(defaultSiteId, assets, 'Cortina Metálica')
      : 'Cortina Metálica'
  );
  const [purchaseOrder, setPurchaseOrder] = useState('');
  const [otFolioInput, setOtFolioInput] = useState(suggestedOtFolio);
  const [isAutoSuggestedOt, setIsAutoSuggestedOt] = useState<boolean>(true);
  const [otAutoClearedNotice, setOtAutoClearedNotice] = useState<boolean>(false);
  const [otPdf, setOtPdf] = useState<ClosureAttachmentRef | null>(null);
  const [ocPdf, setOcPdf] = useState<ClosureAttachmentRef | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<ClosureAttachmentRef | null>(null);

  const [priority, setPriority] = useState<WorkOrderPriority>('Normal');
  const [leaveUnscheduled, setLeaveUnscheduled] = useState<boolean>(defaultUnscheduled);
  const [scheduledDate, setScheduledDate] = useState<string>(REFERENCE_DATE_ISO);
  const [workshopTime, setWorkshopTime] = useState<string>('');
  const [storeTime, setStoreTime] = useState<string>('');
  const [crewId, setCrewId] = useState<string | null>(null);
  const [assignedMemberUids, setAssignedMemberUids] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [emergencyBriefing, setEmergencyBriefing] = useState<EmergencyBriefingInfo>({
    adminSuggestions: '',
    media: [],
  });
  const [formError, setFormError] = useState<string | null>(null);
  const showEmergencySection = isEmergencyOrder({ serviceType, priority });

  const handleOtPdfChange = (nextPdf: ClosureAttachmentRef | null) => {
    setOtPdf(nextPdf);
    const transition = resolveDraftOtFolioOnOtPdfChange({
      currentFolio: otFolioInput,
      isAutoSuggested: isAutoSuggestedOt,
      otPdf: nextPdf,
      suggestedFolio: suggestedOtFolio,
    });
    setOtFolioInput(transition.otFolio);
    setIsAutoSuggestedOt(transition.isAutoSuggested);
    setOtAutoClearedNotice(transition.clearedAutoSuggested);
  };

  const buildOrder = (): WorkOrder | null => {
    if (!title.trim() || !siteId) {
      setFormError('Ingresa una descripción breve de la actividad y selecciona el local.');
      return null;
    }

    const site = sites.find((s) => s.id === siteId);
    const trimmedOt = otFolioInput.trim().slice(0, 24);
    const finalOtFolio = trimmedOt || undefined;
    const codeSeq = finalOtFolio || suggestedOtFolio;
    const prefix = company?.codePrefix || 'OT';
    const attachments = mergeActivityPdfAttachments([], otPdf, ocPdf);
    const durationMin = priority === 'Urgente' ? 90 : 120;

    const times = resolveWorkOrderScheduleTimes({
      workshopTime,
      storeTime,
      scheduledTime: storeTime || '09:00',
      leaveUnscheduled,
    });

    const hasPersonnel = Boolean(crewId || assignedMemberUids.length > 0);
    const win = times.scheduledTime
      ? getOrderTimeWindow({
          scheduledTime: times.scheduledTime,
          estimatedDurationMin: durationMin,
        })
      : null;

    return {
      id: `wo-${Date.now()}`,
      code: `${prefix}-2026-${codeSeq}`,
      ...(finalOtFolio ? { otFolio: finalOtFolio } : {}),
      isAutoSuggestedOtFolio: Boolean(finalOtFolio && isAutoSuggestedOt),
      serviceType,
      purchaseOrderNumber: purchaseOrder.trim() || undefined,
      title: title.trim(),
      description:
        description.trim() ||
        'Actividad registrada desde el Cuadro de Mando para programación en terreno.',
      siteId,
      category,
      priority,
      status: 'Pendiente',
      assignedCrewId: crewId,
      assignedMemberUids,
      assignmentMode: hasPersonnel ? 'Manual' : 'Sin asignar',
      scheduledDate: leaveUnscheduled ? '' : scheduledDate,
      scheduledTime: times.scheduledTime,
      ...(times.workshopTime ? { workshopTime: times.workshopTime } : {}),
      ...(times.storeTime ? { storeTime: times.storeTime } : {}),
      estimatedDurationMin: durationMin,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-2026-${890 + workOrders.length}`,
        status: 'Borrador',
        siteSupervisor: site?.contactName ?? 'Responsable del local',
        scheduledWindow: leaveUnscheduled
          ? 'Por programar en calendario'
          : win
          ? `${win.startLabel} – ${win.endLabel}`
          : `${times.scheduledTime} – 11:00`,
        workTypeTags: [category, SERVICE_TYPE_LABELS[serviceType]],
        notes: site?.accessNotes ?? '',
        checklist: [
          { id: 'c1', label: 'Nómina de técnicos y seguros vigentes verificados', checked: true },
          { id: 'c2', label: 'Señalización de área de intervención y EPP completo', checked: false },
          { id: 'c3', label: 'Autorización del responsable del establecimiento', checked: false },
        ],
      },
      laborCost:
        company?.currency === 'CLP'
          ? priority === 'Urgente'
            ? 280000
            : 185000
          : priority === 'Urgente'
          ? 320
          : 210,
      partsCost: 0,
      ...(attachments.length > 0
        ? {
            technicalClosure: {
              isEmergencyWithoutPriorOc:
                serviceType === 'emergencia' && !purchaseOrder.trim(),
              attachments,
            },
          }
        : {}),
      ...(() => {
        const cleanBriefing = sanitizeEmergencyBriefing(emergencyBriefing);
        return cleanBriefing ? { emergencyBriefing: cleanBriefing } : {};
      })(),
    };
  };

  const handleSubmit = (e: React.FormEvent, openCalendarNow: boolean) => {
    e.preventDefault();
    const order = buildOrder();
    if (!order) return;
    onCreated(order, openCalendarNow);
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-create-activity-title"
        className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      >
        <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 id="quick-create-activity-title" className="text-lg font-bold text-slate-900">
                Crear actividad
              </h2>
              <p className="text-xs text-slate-600">
                Completa los datos clave, horarios de taller/tienda y adjunta el PDF de la OT y/o OC si ya los tienes disponibles.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar formulario"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 text-slate-600 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={(e) => handleSubmit(e, false)} className="p-5 overflow-y-auto space-y-4">
            {/* 1. Tipo de actividad, 2. OC, 3. OT */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block">
                <span className="text-xs font-bold text-slate-700">1. Tipo de actividad *</span>
                <select
                  value={serviceType}
                  onChange={(e) => {
                    const nextType = e.target.value as ServiceType;
                    setServiceType(nextType);
                    if (nextType === 'emergencia' && priority === 'Normal') {
                      setPriority('Urgente');
                    }
                    if (nextType === 'obras_civiles') {
                      setCategory('Obras Civiles');
                    }
                  }}
                  className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-slate-900"
                >
                  {(Object.keys(SERVICE_TYPE_LABELS) as ServiceType[]).map((st) => (
                    <option key={st} value={st}>
                      {SERVICE_TYPE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-xs font-bold text-slate-700">2. N° Orden de Compra (OC)</span>
                <input
                  type="text"
                  value={purchaseOrder}
                  onChange={(e) => setPurchaseOrder(e.target.value)}
                  placeholder="Ej. OC 588210"
                  className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl text-slate-900"
                />
              </label>

              <div className="block">
                <label className="block">
                  <span className="text-xs font-bold text-slate-700 flex items-center justify-between gap-1">
                    <span>3. N° Orden de Trabajo (OT)</span>
                    {isAutoSuggestedOt && otFolioInput.trim() && (
                      <span className="text-[10px] font-semibold text-blue-700 inline-flex items-center gap-0.5">
                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                        Sugerida
                      </span>
                    )}
                  </span>
                  <input
                    type="text"
                    value={otFolioInput}
                    onChange={(e) => {
                      setOtFolioInput(e.target.value);
                      setIsAutoSuggestedOt(false);
                      setOtAutoClearedNotice(false);
                    }}
                    placeholder={otPdf ? 'Opcional (PDF OT adjunto)' : suggestedOtFolio}
                    className={`mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums border rounded-xl text-slate-900 ${
                      isAutoSuggestedOt
                        ? 'border-blue-300 bg-blue-50/40'
                        : 'border-slate-300 bg-white'
                    }`}
                  />
                </label>
                {isAutoSuggestedOt && otFolioInput.trim() ? (
                  <p className="mt-1 text-[11px] text-blue-700 leading-tight">
                    Provisoria: se elimina sola al adjuntar el PDF de la OT.
                  </p>
                ) : otAutoClearedNotice && otPdf && !otFolioInput.trim() ? (
                  <p className="mt-1 text-[11px] font-medium text-emerald-700 leading-tight">
                    OT sugerida eliminada automáticamente al adjuntar el PDF de la OT.
                  </p>
                ) : !otFolioInput.trim() && !otPdf ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOtFolioInput(suggestedOtFolio);
                      setIsAutoSuggestedOt(true);
                      setOtAutoClearedNotice(false);
                    }}
                    className="mt-1 text-[11px] font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Sugerir OT N° {suggestedOtFolio}
                  </button>
                ) : null}
              </div>
            </div>

            {/* PDF Attachments for OT and OC */}
            <ActivityPdfAttachmentsInput
              otPdf={otPdf}
              ocPdf={ocPdf}
              onChangeOtPdf={handleOtPdfChange}
              onChangeOcPdf={setOcPdf}
              onPreviewPdf={(att) => setPreviewAttachment(att)}
            />

            <SmartSiteSelector
              inputId="cmd-create-site-search"
              sites={sites}
              clients={clients}
              assets={assets}
              value={siteId}
              onChange={(nextId) => {
                setSiteId(nextId);
                setCategory(suggestPrimaryCategoryForSite(nextId, assets, category));
              }}
              onUpdateSiteAddress={onUpdateSiteAddress}
            />

            <label className="block">
              <span className="text-xs font-bold text-slate-700">Descripción breve del trabajo *</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Mantención rampa niveladora andén / Puerta alto impacto / Cortina acceso"
                className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <OperationCategorySelect
                label="Operación / Especialidad"
                value={category}
                onChange={(nextCat) => {
                  setCategory(nextCat);
                  if (nextCat === 'Obras Civiles' && serviceType === 'preventiva_cortinas') {
                    setServiceType('obras_civiles');
                  }
                }}
                customCategories={templateConfig.customCategories}
                onAddCustomCategory={onAddCustomCategory}
              />

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Prioridad</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as WorkOrderPriority)}
                  className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white text-slate-900"
                >
                  <option value="Normal">Normal</option>
                  <option value="Alta">Alta</option>
                  <option value="Urgente">Urgente</option>
                </select>
              </label>
            </div>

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
                    value={workshopTime}
                    onChange={(e) => setWorkshopTime(e.target.value)}
                    aria-label="Hora de taller"
                    className="mt-1 w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-xl text-slate-900"
                  />
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Hora en que los técnicos deben llegar al taller.
                  </span>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Hora en tienda</span>
                  <input
                    type="time"
                    value={storeTime}
                    onChange={(e) => setStoreTime(e.target.value)}
                    aria-label="Hora en tienda"
                    className="mt-1 w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-xl text-slate-900"
                  />
                  <span className="mt-0.5 block text-[11px] text-slate-500">
                    Hora en que el equipo debe presentarse en la tienda.
                  </span>
                </label>
              </div>
            </div>

            {/* Scheduling Mode Choice: Por programar vs Programar fecha ahora */}
            <div className="space-y-2 pt-1">
              <span className="block text-xs font-bold text-slate-700">
                ¿Cuándo deseas programar esta actividad?
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLeaveUnscheduled(true)}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
                    leaveUnscheduled
                      ? 'bg-blue-50 border-blue-600 text-blue-950 ring-1 ring-blue-600'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <CalendarClock className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>Dejar &ldquo;Por programar&rdquo; (sin fecha aún)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLeaveUnscheduled(false);
                    if (!storeTime) setStoreTime('09:00');
                  }}
                  className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
                    !leaveUnscheduled
                      ? 'bg-blue-50 border-blue-600 text-blue-950 ring-1 ring-blue-600'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <CalendarPlus className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>Elegir fecha tentativa ahora</span>
                </button>
              </div>
            </div>

            {!leaveUnscheduled && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Fecha de ejecución</span>
                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="mt-1 w-full min-h-[42px] px-3 py-1.5 text-sm font-mono bg-white border border-slate-300 rounded-xl"
                  />
                </label>
              </div>
            )}

            {/* Crew & Individual Technician Assignment */}
            <PersonnelAssignmentPicker
              crews={crews}
              users={users}
              selectedCrewId={crewId}
              selectedMemberUids={assignedMemberUids}
              onChange={(nextCrew, nextUids) => {
                setCrewId(nextCrew);
                setAssignedMemberUids(nextUids);
              }}
              label="Cuadrilla y técnicos asignados (opcional)"
              selectId="quick-create-crew-select"
            />

            {showEmergencySection && (
              <EmergencyBriefingEditor
                value={emergencyBriefing}
                onChange={setEmergencyBriefing}
                uploaderName={company?.adminName || 'Administrador'}
              />
            )}

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Notas o detalles adicionales</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej. Coordinar ingreso con encargado de mantención del local..."
                className="mt-1 w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl text-slate-900"
              />
            </label>

            {formError && <p className="text-xs font-semibold text-red-700">{formError}</p>}

            <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl cursor-pointer"
              >
                {leaveUnscheduled ? 'Guardar "Por programar"' : 'Guardar actividad'}
              </button>
              {leaveUnscheduled && (
                <button
                  type="button"
                  onClick={(e) => handleSubmit(e, true)}
                  className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-bold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CalendarPlus className="w-4 h-4" aria-hidden="true" />
                  Guardar e ir a PROGRAMAR
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {previewAttachment && (
        <PdfAttachmentPreviewModal
          title={previewAttachment.kind === 'oc' ? 'Documento PDF de la OC' : 'Documento PDF de la OT'}
          attachment={previewAttachment}
          resolvedDataUrl={previewAttachment.dataUrl ?? null}
          loading={false}
          error={previewAttachment.dataUrl ? null : 'No se encontró el contenido del PDF.'}
          onClose={() => setPreviewAttachment(null)}
        />
      )}
    </>
  );
};
