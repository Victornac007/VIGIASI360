import type {
  ChecklistItemResponse,
  ChecklistItemStatus,
  CompanyTemplateConfig,
  CrewTeam,
  CurtainInspectionSheet,
  CustomOtField,
  FieldExecutionRecord,
  OtTechnicianAttendance,
  ServiceChecklistTemplate,
  ServiceType,
  SiteAsset,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import { formatOtFolio } from './montelecConfigEngine';

export const CHECKLIST_STATUS_META: Record<
  ChecklistItemStatus,
  { shortSymbol: string; label: string; description: string; colorClass: string }
> = {
  OK: {
    shortSymbol: '✓',
    label: 'OK',
    description: 'Existe y opera en buen estado',
    colorClass: 'text-emerald-700',
  },
  R: {
    shortSymbol: 'R',
    label: 'Reparar',
    description: 'Está mal pero funciona (requiere cambio/reparación)',
    colorClass: 'text-amber-700',
  },
  X: {
    shortSymbol: '✕',
    label: 'Malo',
    description: 'No existe o está dañado (crítico)',
    colorClass: 'text-red-700',
  },
  NA: {
    shortSymbol: 'N/A',
    label: 'No aplica',
    description: 'No aplica en este equipo',
    colorClass: 'text-slate-500',
  },
};

export function getTemplateForService(
  config: CompanyTemplateConfig,
  serviceType: ServiceType
): ServiceChecklistTemplate {
  return (
    config.templates.find((t) => t.serviceType === serviceType) ??
    config.templates[0]
  );
}

export function getCustomOtFieldsForSite(
  config: CompanyTemplateConfig,
  siteId: string
): CustomOtField[] {
  return config.customOtFields.filter((f) => !f.siteId || f.siteId === siteId);
}

export function buildBlankInspectionSheet(params: {
  template: ServiceChecklistTemplate;
  asset?: SiteAsset;
  index: number;
}): CurtainInspectionSheet {
  const { template, asset, index } = params;
  const activeItems = [...template.items]
    .filter((i) => i.active)
    .sort((a, b) => a.order - b.order);

  const items: ChecklistItemResponse[] = activeItems.map((tplItem) => ({
    itemId: tplItem.id,
    label: tplItem.label,
    isCore: tplItem.isCore,
    requirePhoto: template.requirePhotoPerItem && tplItem.requirePhoto,
    status: null,
    procedureHint: tplItem.procedureHint,
    responseMode: tplItem.responseMode ?? 'status4',
    yesNo: tplItem.responseMode === 'si_no_brm' ? null : undefined,
    doorScale: tplItem.responseMode === 'si_no_brm' ? null : undefined,
  }));

  const isEmergencyDoor = template.serviceType === 'puertas_emergencia';

  const motorSpecs = asset?.shutterSpecs
    ? [
        asset.shutterSpecs.motorType,
        asset.shutterSpecs.motorCapacityKg
          ? `${asset.shutterSpecs.motorCapacityKg} kg`
          : undefined,
      ]
        .filter(Boolean)
        .join(' · ')
    : asset?.brandModel || '';

  return {
    id: `sheet-${Date.now()}-${index}`,
    assetId: asset?.id,
    sheetKind: isEmergencyDoor ? 'puerta_emergencia' : 'cortina',
    curtainLabel: asset
      ? asset.name
      : isEmergencyDoor
      ? `Puerta de Emergencia N° ${index}`
      : `Equipo / Cortina N° ${index}`,
    locationZone: asset?.zoneInsideStore || 'Acceso principal',
    operationMode: asset?.shutterSpecs?.operationMode ?? 'Automatizada',
    widthMm: asset?.shutterSpecs?.widthMm,
    heightMm: asset?.shutterSpecs?.heightMm,
    motorSpecs,
    doorOpening: isEmergencyDoor ? '' : undefined,
    doorMaterial: isEmergencyDoor ? '' : undefined,
    doorClosureType: isEmergencyDoor ? '' : undefined,
    items,
    observations: '',
    extraObservations: '',
  };
}

export function resolveInitialCrewAttendance(params: {
  order: WorkOrder;
  crew?: CrewTeam;
  users: UserProfile[];
}): OtTechnicianAttendance[] {
  const { order, crew, users } = params;
  const userById = new Map(users.map((u) => [u.uid, u]));
  const userByName = new Map(users.map((u) => [u.displayName.trim().toLowerCase(), u]));
  const seen = new Set<string>();
  const list: OtTechnicianAttendance[] = [];

  const candidateUids = [
    ...(order.assignedMemberUids ?? []),
    ...(crew?.memberUids ?? []),
  ];

  for (const uid of candidateUids) {
    if (seen.has(uid)) continue;
    const u = userById.get(uid);
    if (u) {
      seen.add(uid);
      list.push({
        uid: u.uid,
        displayName: u.displayName,
        rut: u.rut?.trim() || '',
        jobTitle: u.jobTitle?.trim() || 'Técnico de Terreno',
        present: true,
        checkInTime: order.scheduledTime || '09:00',
        checkOutTime: '',
      });
    }
  }

  if (list.length === 0 && crew) {
    for (const memberName of crew.members) {
      const matched = userByName.get(memberName.trim().toLowerCase());
      list.push({
        uid: matched?.uid ?? `crew-member-${memberName.toLowerCase().replace(/\s+/g, '-')}`,
        displayName: matched?.displayName ?? memberName,
        rut: matched?.rut?.trim() || '',
        jobTitle: matched?.jobTitle?.trim() || 'Técnico de Terreno',
        present: true,
        checkInTime: order.scheduledTime || '09:00',
        checkOutTime: '',
      });
    }
  }

  return list;
}

export function createDraftFieldExecution(params: {
  order: WorkOrder;
  site?: SiteLocation;
  crew?: CrewTeam;
  assets: SiteAsset[];
  users: UserProfile[];
  templateConfig: CompanyTemplateConfig;
  nowIso?: string;
}): FieldExecutionRecord {
  const { order, site, crew, assets, users, templateConfig } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const serviceType: ServiceType =
    order.serviceType ??
    (order.category.toLowerCase().includes('puertas de salida de emergencia') ||
    order.category.toLowerCase().includes('puerta de emergencia')
      ? 'puertas_emergencia'
      : order.category === 'Obras Civiles'
      ? 'obras_civiles'
      : order.category === 'Sistema Eléctrico' || order.category === 'Iluminación'
      ? 'ingenieria_electrica'
      : order.priority === 'Urgente'
      ? 'emergencia'
      : 'preventiva_cortinas');

  const template = getTemplateForService(templateConfig, serviceType);
  const linkedAsset = order.assetId
    ? assets.find((a) => a.id === order.assetId)
    : assets.find((a) => a.siteId === order.siteId && a.category === order.category) ??
      assets.find((a) => a.siteId === order.siteId && a.category === 'Cortina Metálica');

  const initialSheet = buildBlankInspectionSheet({
    template,
    asset: linkedAsset,
    index: 1,
  });

  const otFolio = order.otFolio?.trim() || formatOtFolio(templateConfig.nextOtFolio);

  return {
    id: `fr-${order.id}`,
    workOrderId: order.id,
    siteId: order.siteId,
    clientId: site?.clientId,
    serviceType,
    otFolio,
    executionDate: order.scheduledDate,
    startTime: order.scheduledTime || '09:00',
    endTime: '',
    requestedBy: order.permit?.siteSupervisor || site?.contactName || '',
    purchaseOrderNumber: order.purchaseOrderNumber || '',
    quoteNumber: order.quoteNumber || '',
    rdmNumber: '',
    customFieldValues: {},
    technicianAttendance: resolveInitialCrewAttendance({ order, crew, users }),
    sheets: [initialSheet],
    lineItems: [
      {
        id: `li-${Date.now()}-1`,
        kind: 'Servicio',
        description: order.title,
        quantity: 1,
        unit: 'Servicio',
        notes: '',
      },
    ],
    stagePhotos: [...order.photos],
    generalObservations: '',
    recommendations: '',
    closedWithoutClientSignature: false,
    status: 'En Ejecución',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export interface SheetValidationSummary {
  sheetId: string;
  totalItems: number;
  answeredCount: number;
  requiredPhotosCount: number;
  attachedPhotosCount: number;
  missingStatusCount: number;
  missingPhotoCount: number;
  firstMissingItemId: string | null;
  isComplete: boolean;
}

/**
 * Validates that every checklist item has a status and every item requiring
 * photographic evidence (when status is OK, R, or X) has a photo attached.
 */
export function validateCurtainSheetCompletion(
  sheet: CurtainInspectionSheet,
  requirePhotoPerItem: boolean
): SheetValidationSummary {
  let answeredCount = 0;
  let requiredPhotosCount = 0;
  let attachedPhotosCount = 0;
  let missingStatusCount = 0;
  let missingPhotoCount = 0;
  let firstMissingItemId: string | null = null;

  for (const item of sheet.items) {
    const isDoorMode = item.responseMode === 'si_no_brm';
    const hasStatus = isDoorMode
      ? Boolean(item.yesNo || item.doorScale || item.status !== null)
      : item.status !== null;
    if (hasStatus) {
      answeredCount += 1;
    } else {
      missingStatusCount += 1;
      if (!firstMissingItemId) firstMissingItemId = item.itemId;
    }

    const needsPhoto =
      requirePhotoPerItem && item.requirePhoto && item.status !== 'NA';
    if (needsPhoto) {
      requiredPhotosCount += 1;
      if (item.photoDataUrl && item.photoDataUrl.trim().length > 0) {
        attachedPhotosCount += 1;
      } else {
        missingPhotoCount += 1;
        if (!firstMissingItemId) firstMissingItemId = item.itemId;
      }
    }
  }

  return {
    sheetId: sheet.id,
    totalItems: sheet.items.length,
    answeredCount,
    requiredPhotosCount,
    attachedPhotosCount,
    missingStatusCount,
    missingPhotoCount,
    firstMissingItemId,
    isComplete: missingStatusCount === 0 && missingPhotoCount === 0 && sheet.items.length > 0,
  };
}

export interface ExecutionClosureValidation {
  canClose: boolean;
  blockers: string[];
  sheetSummaries: SheetValidationSummary[];
}

export function validateWorkOrderExecutionClosure(
  record: FieldExecutionRecord,
  templateConfig: CompanyTemplateConfig
): ExecutionClosureValidation {
  const blockers: string[] = [];
  const template = getTemplateForService(templateConfig, record.serviceType);
  const requirePhotoPerItem =
    template.photoMode === 'foto_por_item' && template.requirePhotoPerItem;

  if (record.sheets.length === 0) {
    blockers.push('Debes registrar al menos una planilla de equipo/cortina inspeccionada.');
  }

  const sheetSummaries = record.sheets.map((sheet) =>
    validateCurtainSheetCompletion(sheet, requirePhotoPerItem)
  );

  for (let i = 0; i < sheetSummaries.length; i += 1) {
    const s = sheetSummaries[i];
    const sheet = record.sheets[i];
    if (s.missingStatusCount > 0) {
      blockers.push(
        `Planilla "${sheet.curtainLabel}": faltan ${s.missingStatusCount} ítems por evaluar (OK / R / X / N/A).`
      );
    }
    if (s.missingPhotoCount > 0) {
      blockers.push(
        `Planilla "${sheet.curtainLabel}": faltan ${s.missingPhotoCount} fotografías obligatorias de evidencia.`
      );
    }
  }

  if (!record.requestedBy.trim()) {
    blockers.push('Indica quién solicitó el trabajo en la Orden de Trabajo (campo "Solicitó").');
  }

  if (!record.startTime.trim() || !record.endTime.trim()) {
    blockers.push('Registra la hora de inicio y la hora de término en la Orden de Trabajo.');
  }

  const presentTechs = record.technicianAttendance.filter((t) => t.present);
  if (presentTechs.length === 0) {
    blockers.push('Marca la asistencia de al menos un técnico en la Orden de Trabajo.');
  }

  const requiredCustomFields = getCustomOtFieldsForSite(templateConfig, record.siteId).filter(
    (f) => f.required
  );
  for (const cf of requiredCustomFields) {
    if (!record.customFieldValues[cf.id]?.trim()) {
      blockers.push(`Completa el campo obligatorio de OT: "${cf.label}".`);
    }
  }

  if (!record.supervisorSignature?.signatureDataUrl) {
    blockers.push('Falta la firma digital del Supervisor / Técnico responsable.');
  }

  const hasClientSignature = Boolean(record.clientSignaturePrimary?.signatureDataUrl);
  if (!hasClientSignature) {
    if (!record.closedWithoutClientSignature) {
      blockers.push(
        'Falta la firma de "Recibe Conforme" del cliente (o habilita el cierre sin firma por horario nocturno).'
      );
    } else if (!templateConfig.allowSkipPlanillaClientSignature) {
      blockers.push('La configuración de la empresa exige firma obligatoria del cliente.');
    } else if (!record.noClientSignatureReason?.trim()) {
      blockers.push('Indica el motivo por el cual se cierra la planilla sin firma del cliente.');
    }
  }

  return {
    canClose: blockers.length === 0,
    blockers,
    sheetSummaries,
  };
}

export interface ReportFindingItem {
  sheetLabel: string;
  itemNumber: number;
  itemLabel: string;
  status: 'R' | 'X';
  note?: string;
}

export interface CollagePhotoEntry {
  id: string;
  sheetLabel: string;
  itemNumber: number;
  itemLabel: string;
  status: ChecklistItemStatus;
  imageUrl: string;
  note?: string;
}

export interface ExecutionFindingsSummary {
  totalPoints: number;
  okCount: number;
  repairCount: number;
  damagedCount: number;
  naCount: number;
  unansweredCount: number;
  criticalFindings: ReportFindingItem[];
  collagePhotos: CollagePhotoEntry[];
}

export function summarizeExecutionFindings(
  record: FieldExecutionRecord
): ExecutionFindingsSummary {
  let totalPoints = 0;
  let okCount = 0;
  let repairCount = 0;
  let damagedCount = 0;
  let naCount = 0;
  let unansweredCount = 0;
  const criticalFindings: ReportFindingItem[] = [];
  const collagePhotos: CollagePhotoEntry[] = [];

  for (const sheet of record.sheets) {
    sheet.items.forEach((item, idx) => {
      totalPoints += 1;
      if (item.status === 'OK') okCount += 1;
      else if (item.status === 'R') {
        repairCount += 1;
        criticalFindings.push({
          sheetLabel: sheet.curtainLabel,
          itemNumber: idx + 1,
          itemLabel: item.label,
          status: 'R',
          note: item.note,
        });
      } else if (item.status === 'X') {
        damagedCount += 1;
        criticalFindings.push({
          sheetLabel: sheet.curtainLabel,
          itemNumber: idx + 1,
          itemLabel: item.label,
          status: 'X',
          note: item.note,
        });
      } else if (item.status === 'NA') {
        naCount += 1;
      } else {
        unansweredCount += 1;
      }

      if (item.photoDataUrl && item.status) {
        collagePhotos.push({
          id: `${sheet.id}-${item.itemId}`,
          sheetLabel: sheet.curtainLabel,
          itemNumber: idx + 1,
          itemLabel: item.label,
          status: item.status,
          imageUrl: item.photoDataUrl,
          note: item.note,
        });
      }
    });
  }

  // Sort critical findings so damaged (X) appear before repair-needed (R)
  criticalFindings.sort((a, b) => {
    if (a.status === b.status) return a.itemNumber - b.itemNumber;
    return a.status === 'X' ? -1 : 1;
  });

  return {
    totalPoints,
    okCount,
    repairCount,
    damagedCount,
    naCount,
    unansweredCount,
    criticalFindings,
    collagePhotos,
  };
}

/**
 * Computes the next available correlative digital OT folio and returns both
 * the formatted folio string (e.g. "09419") and the incremented counter.
 */
export function allocateNextOtFolio(
  currentNextFolio: number,
  existingFolios: string[]
): { folio: string; nextCounter: number } {
  const numericExisting = new Set(
    existingFolios
      .map((f) => parseInt(f.replace(/\D/g, ''), 10))
      .filter((n) => Number.isFinite(n) && n > 0)
  );
  let candidate = Math.max(1, Math.floor(Number.isFinite(currentNextFolio) ? currentNextFolio : 1));
  while (numericExisting.has(candidate)) {
    candidate += 1;
  }
  return {
    folio: formatOtFolio(candidate),
    nextCounter: candidate + 1,
  };
}

/**
 * Compresses an uploaded/captured field image on a client-side canvas to a clean JPEG
 * data URL (<= ~24 KB) so 22+ item evidence photos fit comfortably inside Firestore's 1 MB doc limit.
 */
export function compressFieldPhotoFile(file: File, maxDimension = 560, quality = 0.62): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo no es una imagen válida.'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas no disponible para compresión fotográfica.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
