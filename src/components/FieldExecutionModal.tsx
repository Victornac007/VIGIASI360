import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from './ToastStack';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  FileText,
  Lock,
  Package,
  PenTool,
  Plus,
  Printer,
  RotateCcw,
  Save,
  ScanLine,
  Trash2,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ChecklistItemStatus,
  ClientAccount,
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  CurtainInspectionSheet,
  EmergencyMediaAttachment,
  FieldExecutionRecord,
  OtLineItem,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  UserProfile,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import {
  buildBlankInspectionSheet,
  CHECKLIST_STATUS_META,
  compressFieldPhotoFile,
  createDraftFieldExecution,
  getCustomOtFieldsForSite,
  getTemplateForService,
  validateCurtainSheetCompletion,
  validateWorkOrderExecutionClosure,
} from '../utils/fieldExecutionEngine';
import { SERVICE_TYPE_LABELS } from '../utils/montelecConfigEngine';
import { formatCompanyCurrency } from '../utils/technicalClosureEngine';
import { summarizeReportPartsConsumption } from '../utils/partsConsumptionEngine';
import { matchAssetByQrCode } from '../utils/qrAssetEngine';
import { getOperarioCrewPendingTools } from '../utils/logisticsEngine';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import { ClientLogoBadge } from './ClientLogoBadge';
import { SignaturePadCanvas } from './SignaturePadCanvas';
import { QrCameraScanner } from './QrCameraScanner';
import { EmergencyBriefingViewer } from './EmergencyBriefingViewer';
import { hasEmergencyBriefing } from '../utils/emergencyBriefingEngine';
import {
  deleteLocalFieldDraft,
  loadLocalFieldDraft,
  saveLocalFieldDraft,
} from '../services/offlineStorage';

interface FieldExecutionModalProps {
  company: CompanyProfile;
  order: WorkOrder;
  site?: SiteLocation;
  client?: ClientAccount;
  crew?: CrewTeam;
  assets: SiteAsset[];
  spareParts?: SparePartItem[];
  tools?: WorkshopTool[];
  users: UserProfile[];
  templateConfig: CompanyTemplateConfig;
  existingReport?: FieldExecutionRecord;
  currentUser: UserProfile;
  isOnline?: boolean;
  initialFocusAssetId?: string | null;
  onLocalDraftChanged?: (workOrderId: string, hasDraft: boolean) => void;
  onSaveReport: (report: FieldExecutionRecord, markOrderCompleted: boolean) => FieldExecutionRecord | void;
  onReturnToolToWorkshop?: (
    tool: WorkshopTool,
    condition?: WorkshopTool['lastCondition'],
    notes?: string
  ) => { ok: boolean; message: string };
  onQuickRegisterAsset: (asset: Omit<SiteAsset, 'id' | 'qrCode' | 'barcode' | 'history'>) => SiteAsset;
  onOpenPrintPreview: (report: FieldExecutionRecord) => void;
  onResolveEmergencyMediaDataUrl?: (
    order: WorkOrder,
    media: EmergencyMediaAttachment
  ) => Promise<string | null>;
  onClose: () => void;
}

type ModalTab = 'planilla' | 'ot' | 'firmas';

export const FieldExecutionModal: React.FC<FieldExecutionModalProps> = ({
  company,
  order,
  site,
  client,
  crew,
  assets,
  spareParts = [],
  tools = [],
  users,
  templateConfig,
  existingReport,
  currentUser,
  isOnline = true,
  initialFocusAssetId = null,
  onLocalDraftChanged,
  onSaveReport,
  onReturnToolToWorkshop,
  onQuickRegisterAsset,
  onOpenPrintPreview,
  onResolveEmergencyMediaDataUrl,
  onClose,
}) => {
  const [record, setRecord] = useState<FieldExecutionRecord>(() =>
    existingReport
      ? structuredClone(existingReport)
      : createDraftFieldExecution({
          order,
          site,
          crew,
          assets,
          users,
          templateConfig,
        })
  );
  const [activeTab, setActiveTab] = useState<ModalTab>('planilla');
  const [activeSheetId, setActiveSheetId] = useState<string>(
    () => (existingReport?.sheets[0]?.id ?? record.sheets[0]?.id ?? '')
  );
  const [showAddCurtainForm, setShowAddCurtainForm] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrScanError, setQrScanError] = useState<string | null>(null);
  const [showSecondClientSig, setShowSecondClientSig] = useState(
    Boolean(existingReport?.clientSignatureSecondary?.signatureDataUrl)
  );
  const pushToast = useToast();
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [recoveredDraftAt, setRecoveredDraftAt] = useState<string | null>(null);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);
  const [failedPhotoIds, setFailedPhotoIds] = useState<Record<string, boolean>>({});
  const [showPendingToolsClosureAlert, setShowPendingToolsClosureAlert] = useState(false);
  const hasHydratedDraftRef = useRef(false);
  const skipNextAutosaveRef = useRef(false);
  const initialRecordRef = useRef(record);
  const appliedInitialFocusRef = useRef(false);

  useEffect(() => {
    let active = true;
    void loadLocalFieldDraft(company.id, order.id).then((savedDraft) => {
      if (!active) return;
      hasHydratedDraftRef.current = true;
      if (!savedDraft) {
        skipNextAutosaveRef.current = false;
        return;
      }
      const existingUpdated = existingReport?.updatedAt ?? '';
      if (!existingUpdated || savedDraft.savedAt > existingUpdated) {
        skipNextAutosaveRef.current = true;
        setRecord(savedDraft.record);
        setActiveSheetId(savedDraft.record.sheets[0]?.id ?? '');
        setRecoveredDraftAt(savedDraft.savedAt);
        setShowSecondClientSig(Boolean(savedDraft.record.clientSignatureSecondary?.signatureDataUrl));
      } else {
        skipNextAutosaveRef.current = false;
      }
    });
    return () => {
      active = false;
    };
  }, [company.id, order.id, existingReport?.updatedAt]);

  useEffect(() => {
    if (!hasHydratedDraftRef.current) return;
    if (record === initialRecordRef.current) return;
    if (skipNextAutosaveRef.current) {
      skipNextAutosaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void saveLocalFieldDraft(company.id, order.id, record).then((saved) => {
        setLastAutoSavedAt(saved.savedAt);
        onLocalDraftChanged?.(order.id, true);
      });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [company.id, order.id, record, onLocalDraftChanged]);

  const handleDiscardRecoveredDraft = () => {
    void deleteLocalFieldDraft(company.id, order.id).then(() => {
      onLocalDraftChanged?.(order.id, false);
    });
    const baseRecord = existingReport
      ? structuredClone(existingReport)
      : createDraftFieldExecution({
          order,
          site,
          crew,
          assets,
          users,
          templateConfig,
        });
    skipNextAutosaveRef.current = true;
    setRecord(baseRecord);
    setActiveSheetId(baseRecord.sheets[0]?.id ?? '');
    setRecoveredDraftAt(null);
    setLastAutoSavedAt(null);
    pushToast('Se restauró la última versión guardada.');
  };

  // Quick 1st-visit curtain registration state
  const [newCurtainName, setNewCurtainName] = useState('');
  const [newCurtainZone, setNewCurtainZone] = useState('');
  const [newCurtainMode, setNewCurtainMode] = useState<'Automatizada' | 'Manual'>('Automatizada');
  const [newCurtainWidth, setNewCurtainWidth] = useState('');
  const [newCurtainHeight, setNewCurtainHeight] = useState('');
  const [newCurtainMotor, setNewCurtainMotor] = useState('Motor Lateral');
  const [newCurtainCapacity, setNewCurtainCapacity] = useState('1000');

  // Extra technician & OT line item form state
  const [extraTechUid, setExtraTechUid] = useState('');
  const [selectedPartId, setSelectedPartId] = useState('');
  const [selectedPartQty, setSelectedPartQty] = useState('1');
  const [newLineKind, setNewLineKind] = useState<OtLineItem['kind']>('Suministro');
  const [newLineDesc, setNewLineDesc] = useState('');
  const [newLineQty, setNewLineQty] = useState('1');
  const [newLineUnit, setNewLineUnit] = useState('Unidad');

  const catalogPartsSummary = useMemo(
    () => summarizeReportPartsConsumption(record.lineItems, spareParts),
    [record.lineItems, spareParts]
  );

  const getRemainingStockForPart = (part: SparePartItem): number => {
    const inFormQty = record.lineItems
      .filter((li) => li.sparePartId === part.id)
      .reduce((sum, li) => sum + Math.max(1, Math.round(li.quantity || 1)), 0);
    const alreadyApplied = Math.max(0, Math.round(record.appliedPartsUsage?.[part.id] ?? 0));
    const pendingDelta = Math.max(0, inFormQty - alreadyApplied);
    return Math.max(0, part.quantity - pendingDelta);
  };

  const template = useMemo(
    () => getTemplateForService(templateConfig, record.serviceType),
    [templateConfig, record.serviceType]
  );

  const requirePhotoPerItem =
    template.photoMode === 'foto_por_item' && template.requirePhotoPerItem;

  const siteAssets = useMemo(
    () => assets.filter((a) => a.siteId === order.siteId),
    [assets, order.siteId]
  );

  const siteCustomFields = useMemo(
    () => getCustomOtFieldsForSite(templateConfig, order.siteId),
    [templateConfig, order.siteId]
  );

  const activeSheet = useMemo(
    () => record.sheets.find((s) => s.id === activeSheetId) ?? record.sheets[0] ?? null,
    [record.sheets, activeSheetId]
  );

  const activeSheetValidation = useMemo(
    () =>
      activeSheet
        ? validateCurtainSheetCompletion(activeSheet, requirePhotoPerItem)
        : null,
    [activeSheet, requirePhotoPerItem]
  );

  const closureValidation = useMemo(
    () => validateWorkOrderExecutionClosure(record, templateConfig),
    [record, templateConfig]
  );

  const updateActiveSheet = (updater: (sheet: CurtainInspectionSheet) => CurtainInspectionSheet) => {
    if (!activeSheet) return;
    setRecord((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      sheets: prev.sheets.map((s) => (s.id === activeSheet.id ? updater(s) : s)),
    }));
  };

  const handleSetItemStatus = (itemId: string, status: ChecklistItemStatus) => {
    updateActiveSheet((sheet) => ({
      ...sheet,
      items: sheet.items.map((item) =>
        item.itemId === itemId
          ? {
              ...item,
              status,
              ...(status === 'NA' ? { yesNo: null, doorScale: null } : {}),
            }
          : item
      ),
    }));
  };

  const handleSetDoorYesNo = (itemId: string, yesNo: 'SI' | 'NO') => {
    updateActiveSheet((sheet) => ({
      ...sheet,
      items: sheet.items.map((item) => {
        if (item.itemId !== itemId) return item;
        const derivedStatus: ChecklistItemStatus =
          item.doorScale === 'MALO'
            ? 'X'
            : item.doorScale === 'REGULAR'
            ? 'R'
            : item.doorScale === 'BIEN'
            ? 'OK'
            : yesNo === 'SI'
            ? 'OK'
            : 'X';
        return { ...item, yesNo, status: derivedStatus };
      }),
    }));
  };

  const handleSetDoorScale = (itemId: string, doorScale: 'BIEN' | 'REGULAR' | 'MALO') => {
    const derivedStatus: ChecklistItemStatus =
      doorScale === 'MALO' ? 'X' : doorScale === 'REGULAR' ? 'R' : 'OK';
    updateActiveSheet((sheet) => ({
      ...sheet,
      items: sheet.items.map((item) =>
        item.itemId === itemId ? { ...item, doorScale, status: derivedStatus } : item
      ),
    }));
  };

  const handleSetItemNote = (itemId: string, note: string) => {
    updateActiveSheet((sheet) => ({
      ...sheet,
      items: sheet.items.map((item) =>
        item.itemId === itemId ? { ...item, note } : item
      ),
    }));
  };

  const handleItemPhotoUpload = async (
    itemId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingItemId(itemId);
    setErrorBanner(null);
    try {
      const compressed = await compressFieldPhotoFile(file, 560, 0.62);
      const nowStamp = `${record.executionDate} ${new Date().toTimeString().slice(0, 5)}`;
      updateActiveSheet((sheet) => ({
        ...sheet,
        items: sheet.items.map((item) =>
          item.itemId === itemId
            ? { ...item, photoDataUrl: compressed, photoTimestamp: nowStamp }
            : item
        ),
      }));
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'No se pudo procesar la fotografía seleccionada.'
      );
    } finally {
      setUploadingItemId(null);
    }
  };

  const handleRemoveItemPhoto = (itemId: string) => {
    updateActiveSheet((sheet) => ({
      ...sheet,
      items: sheet.items.map((item) =>
        item.itemId === itemId
          ? { ...item, photoDataUrl: undefined, photoTimestamp: undefined }
          : item
      ),
    }));
  };

  const handlePhysicalFolioPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressFieldPhotoFile(file, 720, 0.68);
      setRecord((prev) => ({
        ...prev,
        physicalFolioPhotoUrl: compressed,
        updatedAt: new Date().toISOString(),
      }));
      pushToast('Fotografía del folio físico en transición adjuntada.');
    } catch {
      setErrorBanner('No se pudo cargar la foto del folio físico.');
    }
  };

  const handleStagePhotoUpload = async (
    stage: 'Antes' | 'Durante' | 'Después',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressFieldPhotoFile(file, 680, 0.65);
      setRecord((prev) => ({
        ...prev,
        stagePhotos: [
          ...prev.stagePhotos,
          {
            id: `sph-${Date.now()}`,
            stage,
            caption: `Evidencia ${stage} — ${activeSheet?.curtainLabel ?? order.title}`,
            timestamp: `${record.executionDate} ${new Date().toTimeString().slice(0, 5)}`,
            author: currentUser.displayName,
            imageUrl: compressed,
          },
        ],
        updatedAt: new Date().toISOString(),
      }));
    } catch {
      setErrorBanner('No se pudo cargar la fotografía de etapa.');
    }
  };

  const handleAddSheetFromExistingAsset = (assetId: string) => {
    const existingSheet = record.sheets.find((s) => s.assetId === assetId);
    if (existingSheet) {
      setActiveSheetId(existingSheet.id);
      setActiveTab('planilla');
      pushToast(`Planilla activa cambiada a "${existingSheet.curtainLabel}".`);
      return;
    }
    const asset = siteAssets.find((a) => a.id === assetId) ?? assets.find((a) => a.id === assetId);
    const nextSheet = buildBlankInspectionSheet({
      template,
      asset,
      index: record.sheets.length + 1,
    });
    setRecord((prev) => ({
      ...prev,
      sheets: [...prev.sheets, nextSheet],
      updatedAt: new Date().toISOString(),
    }));
    setActiveSheetId(nextSheet.id);
    setActiveTab('planilla');
    pushToast(`Planilla cargada con ficha técnica de "${nextSheet.curtainLabel}".`);
  };

  useEffect(() => {
    if (!initialFocusAssetId || appliedInitialFocusRef.current) return;
    appliedInitialFocusRef.current = true;
    const existingSheet = record.sheets.find((s) => s.assetId === initialFocusAssetId);
    if (existingSheet) {
      setActiveSheetId(existingSheet.id);
      setActiveTab('planilla');
      pushToast(`Cortina identificada por QR: "${existingSheet.curtainLabel}".`);
      return;
    }
    const matchedAsset = assets.find((a) => a.id === initialFocusAssetId);
    if (!matchedAsset) return;
    const nextSheet = buildBlankInspectionSheet({
      template,
      asset: matchedAsset,
      index: record.sheets.length + 1,
    });
    setRecord((prev) => ({
      ...prev,
      sheets: [...prev.sheets, nextSheet],
      updatedAt: new Date().toISOString(),
    }));
    setActiveSheetId(nextSheet.id);
    setActiveTab('planilla');
    pushToast(`Planilla creada desde QR con datos técnicos de "${nextSheet.curtainLabel}".`);
  }, [initialFocusAssetId, assets, record.sheets, template]);

  const handleQrCurtainDetected = (rawCode: string) => {
    const matched =
      matchAssetByQrCode(siteAssets, rawCode) ??
      matchAssetByQrCode(assets, rawCode);
    if (!matched) {
      setQrScanError(`No se encontró una cortina o equipo con el código "${rawCode}".`);
      return;
    }
    setShowQrScanner(false);
    setQrScanError(null);
    handleAddSheetFromExistingAsset(matched.id);
  };

  const handleQuickCreateCurtain = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCurtainName.trim()) {
      setErrorBanner('Ingresa el nombre o número de la cortina (ej. Cortina N° 2 — Bodega).');
      return;
    }
    const widthNum = Number(newCurtainWidth) || undefined;
    const heightNum = Number(newCurtainHeight) || undefined;
    const capNum = Number(newCurtainCapacity) || undefined;

    const createdAsset = onQuickRegisterAsset({
      siteId: order.siteId,
      name: newCurtainName.trim(),
      category: 'Cortina Metálica',
      zoneInsideStore: newCurtainZone.trim() || 'Acceso local',
      brandModel: `${newCurtainMode} · ${newCurtainMotor || 'Estándar'}`,
      serialNumber: `ACM-${Date.now().toString().slice(-6)}`,
      shutterSpecs: {
        operationMode: newCurtainMode,
        widthMm: widthNum,
        heightMm: heightNum,
        motorType: newCurtainMode === 'Automatizada' ? newCurtainMotor.trim() || undefined : undefined,
        motorCapacityKg: newCurtainMode === 'Automatizada' ? capNum : undefined,
      },
      inspectionIntervalDays: 90,
      lastInspectionDate: record.executionDate,
      nextInspectionDate: record.executionDate,
      criticality: 'Alto',
      photoUrl: '',
    });

    const newSheet = buildBlankInspectionSheet({
      template,
      asset: createdAsset,
      index: record.sheets.length + 1,
    });
    setRecord((prev) => ({
      ...prev,
      sheets: [...prev.sheets, newSheet],
      updatedAt: new Date().toISOString(),
    }));
    setActiveSheetId(newSheet.id);
    setShowAddCurtainForm(false);
    setNewCurtainName('');
    setNewCurtainZone('');
    setNewCurtainWidth('');
    setNewCurtainHeight('');
    setErrorBanner(null);
    pushToast(
      `Cortina "${createdAsset.name}" registrada en el catálogo QR de la sucursal y abierta para inspección.`
    );
  };

  const handleRemoveSheet = (sheetId: string) => {
    if (record.sheets.length <= 1) return;
    const remaining = record.sheets.filter((s) => s.id !== sheetId);
    setRecord((prev) => ({
      ...prev,
      sheets: remaining,
      updatedAt: new Date().toISOString(),
    }));
    if (activeSheetId === sheetId) {
      setActiveSheetId(remaining[0]?.id ?? '');
    }
  };

  const handleJumpToMissing = () => {
    if (!activeSheetValidation?.firstMissingItemId) return;
    const el = document.getElementById(`chk-row-${activeSheetValidation.firstMissingItemId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleAddSupportTech = () => {
    if (!extraTechUid) return;
    if (record.technicianAttendance.some((t) => t.uid === extraTechUid)) return;
    const u = users.find((x) => x.uid === extraTechUid);
    if (!u) return;
    setRecord((prev) => ({
      ...prev,
      technicianAttendance: [
        ...prev.technicianAttendance,
        {
          uid: u.uid,
          displayName: u.displayName,
          rut: u.rut?.trim() || '',
          jobTitle: u.jobTitle?.trim() || 'Técnico de Apoyo',
          present: true,
          checkInTime: prev.startTime || '09:00',
          checkOutTime: prev.endTime || '',
        },
      ],
      updatedAt: new Date().toISOString(),
    }));
    setExtraTechUid('');
  };

  const handleAddLineItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLineDesc.trim()) return;
    const item: OtLineItem = {
      id: `li-${Date.now()}`,
      kind: newLineKind,
      description: newLineDesc.trim(),
      quantity: Math.max(1, Number(newLineQty) || 1),
      unit: newLineUnit.trim() || 'Unidad',
    };
    setRecord((prev) => ({
      ...prev,
      lineItems: [...prev.lineItems, item],
      updatedAt: new Date().toISOString(),
    }));
    setNewLineDesc('');
    setNewLineQty('1');
  };

  const handleAddCatalogPart = () => {
    if (!selectedPartId) return;
    const part = spareParts.find((p) => p.id === selectedPartId);
    if (!part) return;
    const qty = Math.max(1, Math.round(Number(selectedPartQty) || 1));
    const remaining = getRemainingStockForPart(part);

    setRecord((prev) => {
      const existingIdx = prev.lineItems.findIndex((li) => li.sparePartId === part.id);
      const nextLineItems =
        existingIdx >= 0
          ? prev.lineItems.map((li, idx) =>
              idx === existingIdx
                ? {
                    ...li,
                    quantity: li.quantity + qty,
                    sku: part.sku,
                    unitCost: part.unitCost,
                    unit: part.unit,
                  }
                : li
            )
          : [
              ...prev.lineItems,
              {
                id: `li-part-${part.id}-${Date.now()}`,
                kind: 'Suministro' as const,
                sparePartId: part.id,
                sku: part.sku,
                unitCost: part.unitCost,
                description: `${part.name} (${part.sku})`,
                quantity: qty,
                unit: part.unit,
                notes: `Retirado de ${part.warehouseBin}`,
              },
            ];
      return {
        ...prev,
        lineItems: nextLineItems,
        updatedAt: new Date().toISOString(),
      };
    });

    setSelectedPartId('');
    setSelectedPartQty('1');
    setErrorBanner(null);
    pushToast(
      qty > remaining
        ? `Repuesto ${part.sku} agregado (+${qty} ${part.unit}). Atención: bodega solo registra ${remaining} disponibles.`
        : `Repuesto ${part.sku} · ${part.name} (+${qty} ${part.unit}) agregado. El stock se descontará al guardar o cerrar.`
    );
  };

  const handleSaveDraft = () => {
    const updated: FieldExecutionRecord = {
      ...record,
      status: record.status === 'Cerrado Técnico' ? 'Cerrado Técnico' : 'En Ejecución',
      updatedAt: new Date().toISOString(),
    };
    skipNextAutosaveRef.current = true;
    const savedReport = onSaveReport(updated, false) ?? updated;
    setRecord(savedReport);
    setRecoveredDraftAt(null);
    void deleteLocalFieldDraft(company.id, order.id).then(() => {
      onLocalDraftChanged?.(order.id, false);
    });
    setErrorBanner(null);
    pushToast(
      isOnline
        ? `Avance guardado para Folio OT N° ${savedReport.otFolio}.`
        : `Avance guardado en el teléfono (sin señal) para Folio OT N° ${savedReport.otFolio}. Se subirá automáticamente al recuperar conexión.`
    );
  };

  const pendingToolsOnClosure = useMemo(
    () =>
      getOperarioCrewPendingTools(
        tools,
        [order],
        crew?.id ?? order.assignedCrewId,
        `${REFERENCE_DATE_ISO}T16:30:00Z`,
        order.id
      ),
    [tools, order, crew?.id]
  );

  const commitFinalizeExecution = () => {
    const nowIso = new Date().toISOString();
    const closedRecord: FieldExecutionRecord = {
      ...record,
      status: 'Cerrado Técnico',
      sheets: record.sheets.map((s) => ({ ...s, completedAt: s.completedAt ?? nowIso })),
      updatedAt: nowIso,
    };
    skipNextAutosaveRef.current = true;
    const savedReport = onSaveReport(closedRecord, true) ?? closedRecord;
    setRecord(savedReport);
    setRecoveredDraftAt(null);
    setShowPendingToolsClosureAlert(false);
    void deleteLocalFieldDraft(company.id, order.id).then(() => {
      onLocalDraftChanged?.(order.id, false);
    });
    setErrorBanner(null);
    pushToast(
      `Informe OT N° ${savedReport.otFolio} finalizado y enviado a revisión de Supervisor.`,
      'success',
      5000
    );
    onOpenPrintPreview(savedReport);
  };

  const handleFinalizeExecution = () => {
    if (!closureValidation.canClose) {
      setErrorBanner(
        `No es posible emitir el cierre técnico todavía: ${closureValidation.blockers[0]}`
      );
      setActiveTab('firmas');
      return;
    }

    if (pendingToolsOnClosure.allPending.length > 0) {
      setShowPendingToolsClosureAlert(true);
      return;
    }

    commitFinalizeExecution();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="field-exec-title"
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-5xl max-h-[95vh] bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* Sticky Header */}
        <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-2.5 bg-white">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <ClientLogoBadge
              name={client?.name ?? site?.name ?? company.name}
              code={client?.code}
              logoUrl={client?.logoUrl}
              accentColor={client?.accentColor ?? company.accentColor}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500">
                <span className="font-mono font-bold text-slate-900">
                  OT N° {record.otFolio}
                </span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline">{order.code}</span>
                <span className="hidden md:inline" aria-hidden="true">·</span>
                <span className="hidden md:inline">{SERVICE_TYPE_LABELS[record.serviceType]}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    record.status === 'Cerrado Técnico'
                      ? 'font-semibold text-emerald-700'
                      : 'font-semibold text-blue-700'
                  }
                >
                  {record.status}
                </span>
              </div>
              <h2
                id="field-exec-title"
                className="text-sm sm:text-lg font-bold text-slate-900 truncate mt-0.5"
              >
                {site?.name ?? 'Sucursal'} — {client?.name ?? 'Cliente Mandante'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenPrintPreview(record)}
              className="min-h-[40px] px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4 text-blue-700" aria-hidden="true" />
              <span className="hidden sm:inline">Vista PDF / Imprimir</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar ejecución en terreno"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Navigation Sub-Tabs */}
        <div
          role="tablist"
          aria-label="Etapas de ejecución en terreno"
          className="px-4 sm:px-6 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5 overflow-x-auto"
        >
          {(
            [
              {
                id: 'planilla' as const,
                label: `1. Planilla (${record.sheets.length})`,
                icon: ClipboardCheck,
              },
              {
                id: 'ot' as const,
                label: '2. Orden de Trabajo (OT)',
                icon: FileText,
              },
              {
                id: 'firmas' as const,
                label: closureValidation.canClose
                  ? '3. Firmas y Cierre (Listo)'
                  : `3. Firmas y Cierre (${closureValidation.blockers.length})`,
                icon: PenTool,
              },
            ]
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Offline / Draft Recovery / Error Banners */}
        {(!isOnline || recoveredDraftAt || lastAutoSavedAt || errorBanner) && (
          <div className="px-4 sm:px-6 py-2.5 space-y-2 bg-white border-b border-slate-200/80">
            {!isOnline && (
              <div
                role="status"
                className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs text-amber-950"
              >
                <CloudOff className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                <span>
                  Sin señal — tus avances, fotos y firmas se respaldan en el teléfono y se subirán al volver a tener internet.
                </span>
              </div>
            )}
            {recoveredDraftAt && (
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-950">
                <span>
                  Borrador local recuperado automáticamente ({recoveredDraftAt.slice(11, 16)} hrs).
                </span>
                <button
                  type="button"
                  onClick={handleDiscardRecoveredDraft}
                  className="px-2.5 py-1 bg-white border border-blue-200 hover:bg-blue-100 text-blue-900 font-semibold rounded-lg cursor-pointer"
                >
                  Descartar borrador
                </button>
              </div>
            )}
            {!recoveredDraftAt && lastAutoSavedAt && (
              <p className="text-xs font-mono text-slate-500">
                Respaldo local guardado automáticamente ({lastAutoSavedAt.slice(11, 16)} hrs)
              </p>
            )}
            {errorBanner && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-center justify-between gap-2 text-xs text-red-800"
              >
                <span className="inline-flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {errorBanner}
                </span>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  aria-label="Cerrar alerta"
                  className="p-1 text-red-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-slate-50/50">
          {/* Emergency Preparation Briefing (photos, videos & admin suggestions) */}
          {hasEmergencyBriefing(order) && (
            <EmergencyBriefingViewer
              orderCode={order.code}
              orderTitle={order.title}
              briefing={order.emergencyBriefing}
              variant="light"
              compact
              onResolveMediaDataUrl={
                onResolveEmergencyMediaDataUrl
                  ? (media) => onResolveEmergencyMediaDataUrl(order, media)
                  : undefined
              }
            />
          )}

          {/* ═══════════════ TAB 1: PLANILLA 22 PUNTOS ═══════════════ */}
          {activeTab === 'planilla' && (
            <>
              {/* Multi-curtain sheet selector + Quick 1st-visit curtain creation */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col gap-2.5">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Cortinas / Equipos intervenidos en esta visita ({record.sheets.length})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Cada equipo genera su propia planilla de {template.items.filter((i) => i.active).length} puntos y se consolida en el informe técnico.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {siteAssets.length > 0 && (
                      <select
                        aria-label="Agregar planilla para otro equipo registrado"
                        defaultValue=""
                        onChange={(e) => {
                          if (e.target.value) {
                            handleAddSheetFromExistingAsset(e.target.value);
                            e.target.value = '';
                          }
                        }}
                        className="flex-1 min-w-[220px] min-h-[40px] px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl text-slate-800"
                      >
                        <option value="">+ Agregar equipo registrado...</option>
                        {siteAssets.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.zoneInsideStore})
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setQrScanError(null);
                        setShowQrScanner(true);
                      }}
                      className="min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ScanLine className="w-3.5 h-3.5" aria-hidden="true" />
                      Escanear QR cortina
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddCurtainForm((v) => !v)}
                      className="min-h-[40px] px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      Alta cortina (1ra visita)
                    </button>
                  </div>
                </div>

                {/* Sheet Switcher */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {record.sheets.map((sheet, idx) => {
                    const summary = validateCurtainSheetCompletion(sheet, requirePhotoPerItem);
                    const isSelected = activeSheet?.id === sheet.id;
                    return (
                      <div key={sheet.id} className="inline-flex items-center shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveSheetId(sheet.id)}
                          className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold rounded-xl border transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                            isSelected
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span>
                            #{idx + 1} {sheet.curtainLabel}
                          </span>
                          <span
                            className={`font-mono text-xs tabular-nums ${
                              summary.isComplete
                                ? isSelected
                                  ? 'text-emerald-300'
                                  : 'text-emerald-700'
                                : isSelected
                                ? 'text-amber-300'
                                : 'text-amber-700'
                            }`}
                          >
                            {summary.answeredCount}/{summary.totalItems}
                          </span>
                        </button>
                        {record.sheets.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSheet(sheet.id)}
                            aria-label={`Quitar planilla ${sheet.curtainLabel}`}
                            className="ml-1 p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Inline 1st-Visit New Curtain Registration Form */}
                {showAddCurtainForm && (
                  <form
                    onSubmit={handleQuickCreateCurtain}
                    className="mt-2 pt-3 border-t border-slate-200 space-y-3"
                  >
                    <p className="text-xs font-bold text-slate-900">
                      Registrar nueva cortina en terreno (se guarda automáticamente en Activos QR de esta sucursal)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={newCurtainName}
                        onChange={(e) => setNewCurtainName(e.target.value)}
                        placeholder="Ej. Cortina N° 2 — Bodega Trasera"
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                      />
                      <input
                        type="text"
                        value={newCurtainZone}
                        onChange={(e) => setNewCurtainZone(e.target.value)}
                        placeholder="Ubicación (Ej. Andén de Carga)"
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                      />
                      <select
                        value={newCurtainMode}
                        onChange={(e) =>
                          setNewCurtainMode(e.target.value as 'Automatizada' | 'Manual')
                        }
                        className="min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                      >
                        <option value="Automatizada">Modelo: Automatizada</option>
                        <option value="Manual">Modelo: Manual</option>
                      </select>
                      <input
                        type="number"
                        value={newCurtainWidth}
                        onChange={(e) => setNewCurtainWidth(e.target.value)}
                        placeholder="Ancho mm (Ej. 10000)"
                        className="min-h-[40px] px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                      />
                      <input
                        type="number"
                        value={newCurtainHeight}
                        onChange={(e) => setNewCurtainHeight(e.target.value)}
                        placeholder="Alto mm (Ej. 4300)"
                        className="min-h-[40px] px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newCurtainMotor}
                          onChange={(e) => setNewCurtainMotor(e.target.value)}
                          placeholder="Motor (Ej. Lateral)"
                          className="flex-1 min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                        />
                        <input
                          type="number"
                          value={newCurtainCapacity}
                          onChange={(e) => setNewCurtainCapacity(e.target.value)}
                          placeholder="Kg"
                          className="w-20 min-h-[40px] px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddCurtainForm(false)}
                        className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="min-h-[38px] px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-xl hover:bg-slate-800 cursor-pointer"
                      >
                        Crear QR y abrir planilla
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {activeSheet && activeSheetValidation && (
                <>
                  {/* Active Equipment Technical Header (Curtain or Emergency Door) */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                    {activeSheet.sheetKind === 'puerta_emergencia' ||
                    record.serviceType === 'puertas_emergencia' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <label className="block space-y-1 lg:col-span-2">
                          <span className="text-xs font-medium text-slate-600">
                            Puerta de Emergencia / Identificación
                          </span>
                          <input
                            type="text"
                            value={activeSheet.curtainLabel}
                            onChange={(e) =>
                              updateActiveSheet((s) => ({ ...s, curtainLabel: e.target.value }))
                            }
                            placeholder="Ej. Puerta Emergencia N° 1 — Pasillo Cine"
                            className="w-full min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl"
                          />
                        </label>
                        <div className="space-y-1 lg:col-span-2">
                          <span className="block text-xs font-medium text-slate-600">
                            Tipo de apertura
                          </span>
                          <div className="grid grid-cols-2 gap-2">
                            {(['DERECHA', 'IZQUIERDA'] as const).map((side) => {
                              const active = activeSheet.doorOpening === side;
                              return (
                                <button
                                  key={side}
                                  type="button"
                                  onClick={() =>
                                    updateActiveSheet((s) => ({
                                      ...s,
                                      doorOpening: active ? '' : side,
                                    }))
                                  }
                                  aria-pressed={active}
                                  className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                                    active
                                      ? 'bg-blue-700 border-blue-700 text-white'
                                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  {side}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <label className="block space-y-1 sm:col-span-2">
                          <span className="text-xs font-medium text-slate-600">
                            Tipo de puerta (Materiales)
                          </span>
                          <input
                            type="text"
                            value={activeSheet.doorMaterial ?? ''}
                            onChange={(e) =>
                              updateActiveSheet((s) => ({ ...s, doorMaterial: e.target.value }))
                            }
                            placeholder="Ej. Metálica cortafuego RF-60, alma de acero"
                            className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                          />
                        </label>
                        <label className="block space-y-1 sm:col-span-2">
                          <span className="text-xs font-medium text-slate-600">
                            Tipo de cierre
                          </span>
                          <input
                            type="text"
                            value={activeSheet.doorClosureType ?? ''}
                            onChange={(e) =>
                              updateActiveSheet((s) => ({ ...s, doorClosureType: e.target.value }))
                            }
                            placeholder="Ej. Barra antipánico con brazo hidráulico"
                            className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                          />
                        </label>
                        <label className="block space-y-1 lg:col-span-4">
                          <span className="text-xs font-medium text-slate-600">
                            Ubicación de la puerta dentro del centro comercial / local
                          </span>
                          <input
                            type="text"
                            value={activeSheet.locationZone}
                            onChange={(e) =>
                              updateActiveSheet((s) => ({ ...s, locationZone: e.target.value }))
                            }
                            placeholder="Ej. Nivel -1, salida de evacuación sector patio comidas"
                            className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                          />
                        </label>
                      </div>
                    ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <label className="block space-y-1 lg:col-span-2">
                        <span className="text-xs font-medium text-slate-600">
                          Cortina N° / Identificación
                        </span>
                        <input
                          type="text"
                          value={activeSheet.curtainLabel}
                          onChange={(e) =>
                            updateActiveSheet((s) => ({ ...s, curtainLabel: e.target.value }))
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600">
                          Modelo (Cortina / Motor)
                        </span>
                        <select
                          value={activeSheet.operationMode}
                          onChange={(e) =>
                            updateActiveSheet((s) => ({
                              ...s,
                              operationMode: e.target.value as 'Automatizada' | 'Manual',
                            }))
                          }
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl"
                        >
                          <option value="Automatizada">Automatizada</option>
                          <option value="Manual">Manual</option>
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600">
                          Motor / Capacidad
                        </span>
                        <input
                          type="text"
                          value={activeSheet.motorSpecs ?? ''}
                          onChange={(e) =>
                            updateActiveSheet((s) => ({ ...s, motorSpecs: e.target.value }))
                          }
                          placeholder="Ej. Motor Lateral 1000 kg"
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600">Ancho (mm)</span>
                        <input
                          type="number"
                          value={activeSheet.widthMm ?? ''}
                          onChange={(e) =>
                            updateActiveSheet((s) => ({
                              ...s,
                              widthMm: e.target.value ? Number(e.target.value) : undefined,
                            }))
                          }
                          placeholder="10000"
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-600">Alto (mm)</span>
                        <input
                          type="number"
                          value={activeSheet.heightMm ?? ''}
                          onChange={(e) =>
                            updateActiveSheet((s) => ({
                              ...s,
                              heightMm: e.target.value ? Number(e.target.value) : undefined,
                            }))
                          }
                          placeholder="4300"
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                        />
                      </label>
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-xs font-medium text-slate-600">
                          Ubicación exacta dentro del local
                        </span>
                        <input
                          type="text"
                          value={activeSheet.locationZone}
                          onChange={(e) =>
                            updateActiveSheet((s) => ({ ...s, locationZone: e.target.value }))
                          }
                          placeholder="Ej. Acceso Principal Ingreso"
                          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                        />
                      </label>
                    </div>
                    )}

                    {/* Progress Bar & Mandatory Photo Status */}
                    <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-1 flex-1">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                          <span className="font-semibold text-slate-900 tabular-nums">
                            Ítems evaluados: {activeSheetValidation.answeredCount} /{' '}
                            {activeSheetValidation.totalItems}
                          </span>
                          {requirePhotoPerItem && (
                            <span
                              className={`font-semibold tabular-nums ${
                                activeSheetValidation.missingPhotoCount > 0
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              Fotos obligatorias: {activeSheetValidation.attachedPhotosCount} /{' '}
                              {activeSheetValidation.requiredPhotosCount}
                            </span>
                          )}
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              activeSheetValidation.isComplete ? 'bg-emerald-600' : 'bg-blue-700'
                            }`}
                            style={{
                              width: `${Math.round(
                                ((activeSheetValidation.answeredCount +
                                  (requirePhotoPerItem
                                    ? activeSheetValidation.attachedPhotosCount
                                    : 0)) /
                                  Math.max(
                                    1,
                                    activeSheetValidation.totalItems +
                                      (requirePhotoPerItem
                                        ? activeSheetValidation.requiredPhotosCount
                                        : 0)
                                  )) *
                                  100
                              )}%`,
                            }}
                          />
                        </div>
                      </div>

                      {!activeSheetValidation.isComplete &&
                        activeSheetValidation.firstMissingItemId && (
                          <button
                            type="button"
                            onClick={handleJumpToMissing}
                            className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Ir al siguiente faltante
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Checklist Items Table / Cards */}
                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span className="font-bold text-slate-900">{template.name}</span>
                      <span>
                        {record.serviceType === 'puertas_emergencia'
                          ? 'SI / NO · BIEN / REGULAR / MALO · Foto obligatoria por ítem'
                          : '✓ OK · R Requiere cambio · ✕ Malo/No existe · N/A No aplica'}
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {activeSheet.items.map((item, idx) => {
                        const needsPhoto =
                          requirePhotoPerItem && item.requirePhoto && item.status !== 'NA';
                        const missingPhoto = needsPhoto && !item.photoDataUrl;
                        return (
                          <div
                            key={item.itemId}
                            id={`chk-row-${item.itemId}`}
                            className="p-3.5 sm:px-4 space-y-2.5 hover:bg-slate-50/60"
                          >
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <span className="font-mono text-xs font-bold text-slate-400 tabular-nums w-6 shrink-0 pt-0.5">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-900 leading-snug">
                                    {item.label}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5">
                                    {item.isCore ? (
                                      <span className="inline-flex items-center gap-1">
                                        <Lock className="w-3 h-3" aria-hidden="true" />
                                        Obligatorio base
                                      </span>
                                    ) : (
                                      <span className="text-blue-700 font-medium">Personalizado</span>
                                    )}
                                    {item.procedureHint && item.responseMode !== 'si_no_brm' && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-medium text-slate-700">
                                          {item.procedureHint}
                                        </span>
                                      </>
                                    )}
                                    {needsPhoto && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span
                                          className={
                                            missingPhoto
                                              ? 'text-amber-700 font-semibold'
                                              : 'text-emerald-700 font-semibold'
                                          }
                                        >
                                          {missingPhoto ? 'Foto obligatoria pendiente' : 'Foto adjunta'}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Status Controls: SI/NO + BIEN/REGULAR/MALO (Puertas Emergencia) OR 4-Status (Cortinas) */}
                              {item.responseMode === 'si_no_brm' ? (
                                <div className="flex flex-wrap items-center gap-1.5 shrink-0 pl-8 lg:pl-0">
                                  {(['SI', 'NO'] as const).map((yn) => {
                                    const active = item.yesNo === yn;
                                    return (
                                      <button
                                        key={yn}
                                        type="button"
                                        onClick={() => handleSetDoorYesNo(item.itemId, yn)}
                                        aria-pressed={active}
                                        className={`min-h-[38px] min-w-[44px] px-2.5 py-1 rounded-xl border text-xs font-bold cursor-pointer ${
                                          active
                                            ? yn === 'SI'
                                              ? 'bg-emerald-700 border-emerald-700 text-white'
                                              : 'bg-red-600 border-red-600 text-white'
                                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                        }`}
                                      >
                                        {yn}
                                      </button>
                                    );
                                  })}
                                  <span className="text-slate-300 px-0.5 hidden sm:inline" aria-hidden="true">
                                    |
                                  </span>
                                  {(['BIEN', 'REGULAR', 'MALO'] as const).map((scale) => {
                                    const active = item.doorScale === scale;
                                    const activeStyle =
                                      scale === 'BIEN'
                                        ? 'bg-emerald-700 border-emerald-700 text-white'
                                        : scale === 'REGULAR'
                                        ? 'bg-amber-600 border-amber-600 text-white'
                                        : 'bg-red-600 border-red-600 text-white';
                                    return (
                                      <button
                                        key={scale}
                                        type="button"
                                        onClick={() => handleSetDoorScale(item.itemId, scale)}
                                        aria-pressed={active}
                                        className={`min-h-[38px] px-2.5 py-1 rounded-xl border text-xs font-bold cursor-pointer ${
                                          active
                                            ? activeStyle
                                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                        }`}
                                      >
                                        {scale}
                                      </button>
                                    );
                                  })}
                                  <button
                                    type="button"
                                    onClick={() => handleSetItemStatus(item.itemId, 'NA')}
                                    aria-pressed={item.status === 'NA'}
                                    className={`min-h-[38px] px-2.5 py-1 rounded-xl border text-xs font-bold cursor-pointer ${
                                      item.status === 'NA'
                                        ? 'bg-slate-700 border-slate-700 text-white'
                                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    N/A
                                  </button>
                                </div>
                              ) : (
                              <div className="flex items-center gap-1.5 shrink-0 pl-8 lg:pl-0">
                                {(['OK', 'R', 'X', 'NA'] as const).map((st) => {
                                  const meta = CHECKLIST_STATUS_META[st];
                                  const active = item.status === st;
                                  const activeStyle =
                                    st === 'OK'
                                      ? 'bg-emerald-700 border-emerald-700 text-white'
                                      : st === 'R'
                                      ? 'bg-amber-600 border-amber-600 text-white'
                                      : st === 'X'
                                      ? 'bg-red-600 border-red-600 text-white'
                                      : 'bg-slate-700 border-slate-700 text-white';
                                  return (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => handleSetItemStatus(item.itemId, st)}
                                      aria-pressed={active}
                                      aria-label={`Marcar ítem ${idx + 1} como ${meta.label}`}
                                      className={`min-h-[40px] min-w-[54px] px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                                        active
                                          ? activeStyle
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                                      }`}
                                    >
                                      {meta.shortSymbol} {st === 'NA' ? '' : meta.label}
                                    </button>
                                  );
                                })}
                              </div>
                              )}
                            </div>

                            {/* Photo Upload (Camera + Gallery) + Technical Note Row */}
                            <div className="pl-8 flex flex-col sm:flex-row sm:items-center gap-2.5">
                              <input
                                type="text"
                                value={item.note ?? ''}
                                onChange={(e) => handleSetItemNote(item.itemId, e.target.value)}
                                placeholder={
                                  item.procedureHint?.toLowerCase().includes('indicar')
                                    ? 'Indicar resultado / medida / tipo (obligatorio según planilla)...'
                                    : 'Medida / observación del punto (ej. Ángulo 5mm, Eje tubular, tope dañado...)'
                                }
                                className="flex-1 min-h-[38px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                              />

                              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                {item.photoDataUrl ? (
                                  <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl p-1 pr-2">
                                    {failedPhotoIds[item.itemId] ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-200/80 text-xs font-medium text-slate-700">
                                        <Camera className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                                        Foto en nube
                                      </span>
                                    ) : (
                                      <img
                                        src={item.photoDataUrl}
                                        alt={`Evidencia punto ${idx + 1}`}
                                        onError={() =>
                                          setFailedPhotoIds((prev) => ({ ...prev, [item.itemId]: true }))
                                        }
                                        className="w-10 h-10 rounded-lg object-cover"
                                      />
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItemPhoto(item.itemId)}
                                      aria-label={`Eliminar foto del ítem ${idx + 1}`}
                                      className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                                    >
                                      Quitar
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <label
                                      className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                        missingPhoto
                                          ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                                      {uploadingItemId === item.itemId
                                        ? 'Procesando...'
                                        : needsPhoto
                                        ? 'Tomar foto *'
                                        : 'Cámara'}
                                      <input
                                        type="file"
                                        accept="image/*"
                                        capture="environment"
                                        aria-label={`Tomar foto para ítem ${idx + 1}`}
                                        onChange={(e) => handleItemPhotoUpload(item.itemId, e)}
                                        className="sr-only"
                                      />
                                    </label>
                                    <label
                                      className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                                        missingPhoto
                                          ? 'bg-white border-amber-300 text-amber-900 hover:bg-amber-50'
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      Galería
                                      <input
                                        type="file"
                                        accept="image/*"
                                        aria-label={`Elegir foto desde galería para ítem ${idx + 1}`}
                                        onChange={(e) => handleItemPhotoUpload(item.itemId, e)}
                                        className="sr-only"
                                      />
                                    </label>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Sheet Observations */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-slate-900">
                        {record.serviceType === 'checklist_cortinas_ac'
                          ? 'Observaciones (comentarios acerca de lo encontrado en el mantenimiento)'
                          : `Observaciones técnicas de ${activeSheet.curtainLabel}`}
                      </span>
                      <textarea
                        rows={3}
                        value={activeSheet.observations}
                        onChange={(e) =>
                          updateActiveSheet((s) => ({ ...s, observations: e.target.value }))
                        }
                        placeholder="Ej. Motor 1000 kg, círculo de pernos 19x14. Cornisa presenta daño estructural leve."
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                      />
                    </label>
                    {record.serviceType === 'checklist_cortinas_ac' && (
                      <label className="block space-y-1">
                        <span className="text-xs font-bold text-slate-900">
                          Observaciones adicionales
                        </span>
                        <textarea
                          rows={2}
                          value={activeSheet.extraObservations ?? ''}
                          onChange={(e) =>
                            updateActiveSheet((s) => ({ ...s, extraObservations: e.target.value }))
                          }
                          placeholder="Comentarios adicionales o compromisos de seguimiento..."
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                        />
                      </label>
                    )}
                  </div>

                  {/* Stage Photos Strip for Antes/Durante/Después Templates */}
                  {!requirePhotoPerItem && (
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            Registro fotográfico (Antes / Durante / Después)
                          </h4>
                          <p className="text-xs text-slate-500">
                            Adjunta evidencia por etapa para incluirla en el Informe Técnico.
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(['Antes', 'Durante', 'Después'] as const).map((st) => (
                            <label
                              key={st}
                              className="min-h-[38px] px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                              + {st}
                              <input
                                type="file"
                                accept="image/*"
                                capture="environment"
                                onChange={(e) => handleStagePhotoUpload(st, e)}
                                className="sr-only"
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                      {record.stagePhotos.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          {record.stagePhotos.map((ph) => (
                            <div
                              key={ph.id}
                              className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50"
                            >
                              <img
                                src={ph.imageUrl}
                                alt={ph.caption}
                                className="w-full h-24 object-cover"
                              />
                              <p className="p-2 text-xs font-medium text-slate-700 truncate">
                                {ph.stage} · {ph.timestamp}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* ═══════════════ TAB 2: ORDEN DE TRABAJO (OT) DIGITAL ═══════════════ */}
          {activeTab === 'ot' && (
            <div className="space-y-4">
              {/* Folio Digital & Transition Physical Folio Photo */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <p className="text-xs text-slate-500">
                      Orden de Trabajo Digital Foliada · {company.name}
                    </p>
                    <h3 className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                      Folio Correlativo N° {record.otFolio}
                    </h3>
                  </div>

                  {templateConfig.allowPhysicalFolioPhoto && (
                    <div className="flex items-center gap-2">
                      {record.physicalFolioPhotoUrl && (
                        <img
                          src={record.physicalFolioPhotoUrl}
                          alt="Respaldo folio físico"
                          className="w-11 h-11 rounded-lg object-cover border border-slate-200"
                        />
                      )}
                      <label className="min-h-[40px] px-3 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                        <Camera className="w-4 h-4 text-blue-700" aria-hidden="true" />
                        {record.physicalFolioPhotoUrl
                          ? 'Cambiar foto folio físico'
                          : 'Foto folio físico (transición)'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={handlePhysicalFolioPhoto}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  )}
                </div>

                {/* Core OT Fields (CO/Reporte/Mail explicitly removed per client instructions) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">Solicitó (Mandante) *</span>
                    <input
                      type="text"
                      value={record.requestedBy}
                      onChange={(e) =>
                        setRecord((p) => ({ ...p, requestedBy: e.target.value }))
                      }
                      placeholder="Ej. Luis Vargas Arcos"
                      className="w-full min-h-[42px] px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">
                      N° Orden de Compra (OC)
                    </span>
                    <input
                      type="text"
                      value={record.purchaseOrderNumber ?? ''}
                      onChange={(e) =>
                        setRecord((p) => ({ ...p, purchaseOrderNumber: e.target.value }))
                      }
                      placeholder="Ej. OC. 587691 (opcional en emergencias)"
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">N° Cotización</span>
                    <input
                      type="text"
                      value={record.quoteNumber ?? ''}
                      onChange={(e) =>
                        setRecord((p) => ({ ...p, quoteNumber: e.target.value }))
                      }
                      placeholder="Ej. COT-2026-412"
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">Fecha ejecución *</span>
                    <input
                      type="date"
                      value={record.executionDate}
                      onChange={(e) =>
                        setRecord((p) => ({ ...p, executionDate: e.target.value }))
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">Hora inicio *</span>
                    <input
                      type="time"
                      value={record.startTime}
                      onChange={(e) => setRecord((p) => ({ ...p, startTime: e.target.value }))}
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-700">Hora término *</span>
                    <input
                      type="time"
                      value={record.endTime}
                      onChange={(e) => setRecord((p) => ({ ...p, endTime: e.target.value }))}
                      className="w-full min-h-[42px] px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </label>
                </div>

                {/* Dynamic Custom OT Fields (Global + Site Specific) */}
                {siteCustomFields.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2.5">
                    <p className="text-xs font-bold text-slate-900">
                      Campos adicionales configurados para este local
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {siteCustomFields.map((cf) => (
                        <label key={cf.id} className="block space-y-1">
                          <span className="text-xs font-medium text-slate-700">
                            {cf.label} {cf.required ? '*' : ''}
                          </span>
                          <input
                            type={cf.type === 'number' ? 'number' : 'text'}
                            value={record.customFieldValues[cf.id] ?? ''}
                            onChange={(e) =>
                              setRecord((p) => ({
                                ...p,
                                customFieldValues: {
                                  ...p.customFieldValues,
                                  [cf.id]: e.target.value,
                                },
                              }))
                            }
                            placeholder={`Ingresar ${cf.label}`}
                            className="w-full min-h-[42px] px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Crew Attendance on Same OT */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-blue-700" aria-hidden="true" />
                      Asistencia de cuadrilla en esta OT ({record.technicianAttendance.filter((t) => t.present).length} presentes)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Todos los técnicos que participan en la visita registran su asistencia y RUT en la misma Orden de Trabajo.
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Seleccionar técnico de apoyo"
                      value={extraTechUid}
                      onChange={(e) => setExtraTechUid(e.target.value)}
                      className="min-h-[38px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                    >
                      <option value="">Añadir técnico de apoyo...</option>
                      {users
                        .filter(
                          (u) => !record.technicianAttendance.some((t) => t.uid === u.uid)
                        )
                        .map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} {u.rut ? `(${u.rut})` : ''}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddSupportTech}
                      disabled={!extraTechUid}
                      className="min-h-[38px] px-3 py-1.5 bg-slate-900 disabled:opacity-40 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                      Sumar
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {record.technicianAttendance.map((tech) => (
                    <div
                      key={tech.uid}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white"
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={tech.present}
                          onChange={(e) =>
                            setRecord((prev) => ({
                              ...prev,
                              technicianAttendance: prev.technicianAttendance.map((t) =>
                                t.uid === tech.uid ? { ...t, present: e.target.checked } : t
                              ),
                            }))
                          }
                          className="w-4 h-4 rounded border-slate-300 text-blue-700"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {tech.displayName}
                          </p>
                          <p className="text-xs text-slate-500 font-mono">
                            RUT: {tech.rut || 'Sin RUT'} · <span className="font-sans">{tech.jobTitle}</span>
                          </p>
                        </div>
                      </label>

                      <div className="flex items-center gap-2 pl-6 sm:pl-0">
                        <input
                          type="time"
                          aria-label={`Hora entrada de ${tech.displayName}`}
                          value={tech.checkInTime}
                          onChange={(e) =>
                            setRecord((prev) => ({
                              ...prev,
                              technicianAttendance: prev.technicianAttendance.map((t) =>
                                t.uid === tech.uid ? { ...t, checkInTime: e.target.value } : t
                              ),
                            }))
                          }
                          className="min-h-[36px] px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
                        />
                        <span className="text-xs text-slate-400">–</span>
                        <input
                          type="time"
                          aria-label={`Hora salida de ${tech.displayName}`}
                          value={tech.checkOutTime}
                          onChange={(e) =>
                            setRecord((prev) => ({
                              ...prev,
                              technicianAttendance: prev.technicianAttendance.map((t) =>
                                t.uid === tech.uid ? { ...t, checkOutTime: e.target.value } : t
                              ),
                            }))
                          }
                          className="min-h-[36px] px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Suministro / Reparación Table */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <Wrench className="w-4 h-4 text-blue-700" aria-hidden="true" />
                    Detalle de Suministro / Reparación / Servicio
                  </h3>
                  {catalogPartsSummary.catalogLinesCount > 0 && (
                    <span className="text-xs font-mono tabular-nums text-slate-700">
                      Bodega en OT:{' '}
                      <strong className="text-slate-900">
                        {catalogPartsSummary.totalCatalogUnits} unid. ·{' '}
                        {formatCompanyCurrency(catalogPartsSummary.totalCatalogCost, company.currency)}
                      </strong>
                    </span>
                  )}
                </div>

                {spareParts.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                        Descontar repuesto desde Inventario / Bodega
                      </span>
                      <span className="text-xs text-slate-500">
                        Actualiza stock y costo de repuestos al guardar
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <select
                        aria-label="Seleccionar repuesto de bodega"
                        value={selectedPartId}
                        onChange={(e) => setSelectedPartId(e.target.value)}
                        className="sm:col-span-7 min-h-[40px] px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-xl text-slate-900"
                      >
                        <option value="">Seleccionar repuesto del catálogo ({spareParts.length})...</option>
                        {spareParts.map((part) => {
                          const rem = getRemainingStockForPart(part);
                          return (
                            <option key={part.id} value={part.id} disabled={rem <= 0}>
                              {part.sku} · {part.name} (Disp: {rem} {part.unit} ·{' '}
                              {formatCompanyCurrency(part.unitCost, company.currency)})
                            </option>
                          );
                        })}
                      </select>
                      <input
                        type="number"
                        min={1}
                        aria-label="Cantidad de repuesto de bodega"
                        value={selectedPartQty}
                        onChange={(e) => setSelectedPartQty(e.target.value)}
                        className="sm:col-span-2 min-h-[40px] px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={handleAddCatalogPart}
                        disabled={!selectedPartId}
                        className="sm:col-span-3 min-h-[40px] px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                      >
                        + Usar de bodega
                      </button>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {record.lineItems.map((li) => (
                    <div
                      key={li.id}
                      className="p-3 flex items-center justify-between gap-3 bg-white text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">{li.description}</p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          {li.kind}
                          {li.sku ? ` · SKU ${li.sku}` : ''}
                          {' · '}Cantidad: <strong className="text-slate-800">{li.quantity}</strong> {li.unit}
                          {li.sparePartId && typeof li.unitCost === 'number'
                            ? ` · Costo: ${formatCompanyCurrency(li.unitCost * li.quantity, company.currency)} (Descuento bodega)`
                            : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setRecord((prev) => ({
                            ...prev,
                            lineItems: prev.lineItems.filter((x) => x.id !== li.id),
                          }))
                        }
                        aria-label={`Eliminar línea ${li.description}`}
                        className="p-2 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={handleAddLineItem}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1"
                >
                  <select
                    value={newLineKind}
                    onChange={(e) => setNewLineKind(e.target.value as OtLineItem['kind'])}
                    className="sm:col-span-3 min-h-[40px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="Suministro">Suministro</option>
                    <option value="Reparación">Reparación</option>
                    <option value="Servicio">Servicio</option>
                  </select>
                  <input
                    type="text"
                    value={newLineDesc}
                    onChange={(e) => setNewLineDesc(e.target.value)}
                    placeholder="Otro suministro o trabajo manual..."
                    className="sm:col-span-5 min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                  />
                  <input
                    type="number"
                    min={1}
                    value={newLineQty}
                    onChange={(e) => setNewLineQty(e.target.value)}
                    aria-label="Cantidad"
                    className="sm:col-span-1 min-h-[40px] px-2 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                  />
                  <input
                    type="text"
                    value={newLineUnit}
                    onChange={(e) => setNewLineUnit(e.target.value)}
                    placeholder="Unidad"
                    className="sm:col-span-1 min-h-[40px] px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                  />
                  <button
                    type="submit"
                    className="sm:col-span-2 min-h-[40px] px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap cursor-pointer"
                  >
                    + Agregar
                  </button>
                </form>
              </div>

              {/* General Observations & Recommendations */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-900">
                    Observaciones generales del servicio
                  </span>
                  <textarea
                    rows={3}
                    value={record.generalObservations}
                    onChange={(e) =>
                      setRecord((p) => ({ ...p, generalObservations: e.target.value }))
                    }
                    placeholder="Resumen de trabajos realizados y condición operativa al retiro..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-slate-900">
                    Recomendaciones técnicas / Cotización correctiva
                  </span>
                  <textarea
                    rows={3}
                    value={record.recommendations}
                    onChange={(e) =>
                      setRecord((p) => ({ ...p, recommendations: e.target.value }))
                    }
                    placeholder="Repuestos recomendados para cambio en próxima visita o emergencia..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </label>
              </div>
            </div>
          )}

          {/* ═══════════════ TAB 3: FIRMAS DIGITALES Y CIERRE ═══════════════ */}
          {activeTab === 'firmas' && (
            <div className="space-y-4">
              {/* Validation Gate Summary */}
              {closureValidation.canClose ? (
                <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-3 text-xs text-emerald-950">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-bold">Documentación técnica completa y validada</p>
                    <p className="mt-0.5 text-emerald-800">
                      Todos los puntos de inspección, fotografías obligatorias, datos de OT y firmas requeridas están listos para emitir el Cierre Técnico y generar los PDFs.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2 text-xs text-amber-950">
                  <p className="font-bold inline-flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700" aria-hidden="true" />
                    Requisitos pendientes antes de emitir el Cierre Técnico ({closureValidation.blockers.length})
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    {closureValidation.blockers.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Supervisor Signature */}
              <SignaturePadCanvas
                title={`Firma Supervisor / Técnico Responsable (${company.name})`}
                subtitle="Respalda la ejecución técnica y veracidad de las evidencias registradas."
                defaultName={currentUser.displayName}
                defaultRut={currentUser.rut ?? ''}
                defaultRole={`Técnico / Supervisor · ${company.name}`}
                value={record.supervisorSignature}
                onChange={(sig) =>
                  setRecord((p) => ({
                    ...p,
                    supervisorSignature: sig,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                testIdPrefix="sig-supervisor"
              />

              {/* Nocturnal / No-Client-Signature Constancia Toggle */}
              {templateConfig.allowSkipPlanillaClientSignature && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={record.closedWithoutClientSignature}
                      onChange={(e) =>
                        setRecord((p) => ({
                          ...p,
                          closedWithoutClientSignature: e.target.checked,
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700"
                    />
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Cierre sin firma del cliente (horario nocturno o encargado ausente)
                      </p>
                      <p className="text-xs text-slate-500">
                        Deja constancia en la planilla e informe PDF cuando el local opera fuera de horario administrativo.
                      </p>
                    </div>
                  </label>

                  {record.closedWithoutClientSignature && (
                    <input
                      type="text"
                      value={record.noClientSignatureReason ?? ''}
                      onChange={(e) =>
                        setRecord((p) => ({ ...p, noClientSignatureReason: e.target.value }))
                      }
                      placeholder="Indica el motivo (ej. Turno nocturno con sala cerrada; respaldo enviado al correo del encargado)"
                      className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                    />
                  )}
                </div>
              )}

              {/* Primary Client Signature */}
              {!record.closedWithoutClientSignature && (
                <>
                  <SignaturePadCanvas
                    title={`Recibe Conforme — Cliente (${client?.name ?? site?.name ?? 'Mandante'})`}
                    subtitle="Firma, nombre y RUT de quien recepciona conforme los trabajos en sucursal."
                    defaultName={record.requestedBy || site?.contactName || ''}
                    defaultRole={`Encargado Mantención · ${site?.name ?? ''}`}
                    value={record.clientSignaturePrimary}
                    onChange={(sig) =>
                      setRecord((p) => ({
                        ...p,
                        clientSignaturePrimary: sig,
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                    testIdPrefix="sig-client-primary"
                  />

                  {/* Optional Second Client Signature */}
                  {templateConfig.allowSecondClientSignature && (
                    <div className="space-y-2">
                      {!showSecondClientSig ? (
                        <button
                          type="button"
                          onClick={() => setShowSecondClientSig(true)}
                          className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          Agregar segunda firma de recepción del cliente (ej. Jefa de Ventas / Jefe de Local)
                        </button>
                      ) : (
                        <SignaturePadCanvas
                          title="Segunda Recepción Conforme (Opcional)"
                          subtitle="Firma adicional requerida por jefatura de tienda o centro comercial."
                          defaultRole={`Jefatura de Local · ${site?.name ?? ''}`}
                          value={record.clientSignatureSecondary}
                          onChange={(sig) =>
                            setRecord((p) => ({
                              ...p,
                              clientSignatureSecondary: sig,
                              updatedAt: new Date().toISOString(),
                            }))
                          }
                          testIdPrefix="sig-client-secondary"
                        />
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleSaveDraft}
            className="min-h-[44px] px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            Guardar borrador
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleFinalizeExecution}
              className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              Cerrar trabajo y emitir PDF
            </button>
          </div>
        </div>
      </div>

      {showQrScanner && (
        <QrCameraScanner
          title="Escanear QR de cortina en sitio"
          subtitle="Selecciona o agrega automáticamente la planilla de 22 puntos con las medidas y motor guardados."
          placeholder="Ej. QR-ACM-E643-01"
          errorMessage={qrScanError}
          onClearError={() => setQrScanError(null)}
          onDetected={handleQrCurtainDetected}
          onClose={() => {
            setShowQrScanner(false);
            setQrScanError(null);
          }}
          quickOptions={(siteAssets.length > 0 ? siteAssets : assets).slice(0, 8).map((a) => ({
            code: a.qrCode,
            label: a.name,
            sublabel: a.zoneInsideStore,
          }))}
        />
      )}

      {showPendingToolsClosureAlert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Herramientas pendientes al cerrar obra"
          className="fixed inset-0 z-[60] bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Herramientas pendientes de retorno al taller
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Al cerrar la obra <span className="font-mono font-semibold">{order.code}</span>, tu cuadrilla aún tiene herramientas temporales en custodia.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPendingToolsClosureAlert(false)}
                aria-label="Cerrar alerta"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {pendingToolsOnClosure.allPending.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>Todas las herramientas fueron devueltas. Listo para cerrar el trabajo.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {pendingToolsOnClosure.allPending.map((item) => (
                  <div
                    key={item.tool.id}
                    className="p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-slate-500">
                        {item.tool.qrCode} · {item.alertReason}
                      </p>
                      <p className="text-xs font-bold text-slate-900">{item.tool.name}</p>
                    </div>
                    {onReturnToolToWorkshop && (
                      <button
                        type="button"
                        onClick={() => {
                          const res = onReturnToolToWorkshop(item.tool, 'Óptimo');
                          pushToast(res.message);
                        }}
                        className="min-h-[38px] px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Marcar devuelta
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex flex-col-reverse sm:flex-row justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPendingToolsClosureAlert(false)}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Volver a planilla
              </button>
              <button
                type="button"
                onClick={commitFinalizeExecution}
                className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {pendingToolsOnClosure.allPending.length === 0
                  ? 'Cerrar trabajo y emitir PDF'
                  : 'Cerrar obra dejando pendiente'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
