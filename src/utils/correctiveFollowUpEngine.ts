import type {
  CompanyProfile,
  CompanyTemplateConfig,
  CrewTeam,
  CurtainInspectionSheet,
  CurtainTechnicalSpecs,
  FieldExecutionRecord,
  MaintenanceHistoryEntry,
  SiteAsset,
  SiteLocation,
  WorkOrder,
} from '../types/logistics';
import { addDaysToIsoDate } from './logisticsEngine';
import {
  allocateNextOtFolio,
  summarizeExecutionFindings,
} from './fieldExecutionEngine';
import { SERVICE_TYPE_LABELS } from './montelecConfigEngine';

export interface AssetSyncFromReportResult {
  updatedAssets: SiteAsset[];
  changedAssets: SiteAsset[];
}

export interface CorrectiveWorkOrderBuildResult {
  order: WorkOrder;
  nextTemplateConfig: CompanyTemplateConfig | null;
  findingsCount: number;
  damagedCount: number;
  repairCount: number;
}

/**
 * Parses a human-readable motor spec string (e.g. "Motor Lateral · 1000 kg")
 * into structured CurtainTechnicalSpecs fields without discarding existing fields.
 */
export function parseMotorSpecsLabel(
  motorSpecs: string | undefined,
  existing?: CurtainTechnicalSpecs
): { motorType?: string; motorCapacityKg?: number } {
  const clean = (motorSpecs ?? '').trim();
  if (!clean) {
    return {
      motorType: existing?.motorType,
      motorCapacityKg: existing?.motorCapacityKg,
    };
  }

  const kgMatch = clean.match(/(\d{2,5})\s*kg/i);
  const parsedKg = kgMatch ? parseInt(kgMatch[1], 10) : existing?.motorCapacityKg;
  const cleanedType = clean
    .replace(/\b\d{2,5}\s*kg\b/gi, '')
    .replace(/[·\-/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    motorType: cleanedType.length >= 2 ? cleanedType : existing?.motorType,
    motorCapacityKg:
      parsedKg && Number.isFinite(parsedKg) && parsedKg > 0
        ? parsedKg
        : existing?.motorCapacityKg,
  };
}

function deriveSheetResult(sheet: CurtainInspectionSheet): {
  result: MaintenanceHistoryEntry['result'];
  okCount: number;
  repairCount: number;
  damagedCount: number;
} {
  let okCount = 0;
  let repairCount = 0;
  let damagedCount = 0;
  for (const item of sheet.items) {
    if (item.status === 'OK') okCount += 1;
    else if (item.status === 'R') repairCount += 1;
    else if (item.status === 'X') damagedCount += 1;
  }
  const result: MaintenanceHistoryEntry['result'] =
    damagedCount > 0
      ? 'Reparación Mayor'
      : repairCount > 0
      ? 'Con Observaciones'
      : 'Aprobado';
  return { result, okCount, repairCount, damagedCount };
}

function mergeSheetSpecsIntoAsset(
  asset: SiteAsset,
  sheet: CurtainInspectionSheet
): CurtainTechnicalSpecs | undefined {
  const existing = asset.shutterSpecs;
  const parsedMotor = parseMotorSpecsLabel(sheet.motorSpecs, existing);
  const widthMm =
    typeof sheet.widthMm === 'number' && sheet.widthMm > 0
      ? Math.round(sheet.widthMm)
      : existing?.widthMm;
  const heightMm =
    typeof sheet.heightMm === 'number' && sheet.heightMm > 0
      ? Math.round(sheet.heightMm)
      : existing?.heightMm;

  const hasAnyCurtainDetail =
    Boolean(existing) ||
    Boolean(widthMm) ||
    Boolean(heightMm) ||
    Boolean(parsedMotor.motorType) ||
    Boolean(parsedMotor.motorCapacityKg) ||
    asset.category === 'Cortina Metálica';

  if (!hasAnyCurtainDetail) return existing;

  return {
    ...existing,
    operationMode: sheet.operationMode ?? existing?.operationMode ?? 'Automatizada',
    ...(widthMm ? { widthMm } : {}),
    ...(heightMm ? { heightMm } : {}),
    ...(parsedMotor.motorType ? { motorType: parsedMotor.motorType } : {}),
    ...(parsedMotor.motorCapacityKg ? { motorCapacityKg: parsedMotor.motorCapacityKg } : {}),
  };
}

/**
 * Synchronizes QR-tracked SiteAsset records from a field execution report:
 * - Always merges newly measured field dimensions & motor specs into asset.shutterSpecs.
 * - On `Cerrado Técnico`, updates `lastInspectionDate`, recalculates `nextInspectionDate`
 *   using `inspectionIntervalDays`, and idempotently upserts a MaintenanceHistoryEntry
 *   referencing the digital OT Folio.
 */
export function syncAssetsFromFieldReport(params: {
  assets: SiteAsset[];
  report: FieldExecutionRecord;
  crew?: CrewTeam;
  referenceDateIso: string;
}): AssetSyncFromReportResult {
  const { assets, report, crew, referenceDateIso } = params;
  const isClosed = report.status === 'Cerrado Técnico';
  const sheetsByAssetId = new Map<string, CurtainInspectionSheet[]>();

  for (const sheet of report.sheets) {
    if (!sheet.assetId) continue;
    const list = sheetsByAssetId.get(sheet.assetId) ?? [];
    list.push(sheet);
    sheetsByAssetId.set(sheet.assetId, list);
  }

  if (sheetsByAssetId.size === 0) {
    return { updatedAssets: assets, changedAssets: [] };
  }

  const inspectionDate =
    /^\d{4}-\d{2}-\d{2}$/.test(report.executionDate)
      ? report.executionDate
      : referenceDateIso;
  const presentTech = report.technicianAttendance.find((t) => t.present);
  const technicianName =
    report.supervisorSignature?.signerName?.trim() ||
    presentTech?.displayName?.trim() ||
    crew?.leadName?.trim() ||
    'Técnico de Terreno';
  const serviceLabel = SERVICE_TYPE_LABELS[report.serviceType] ?? 'Mantención Técnica';

  const changedAssets: SiteAsset[] = [];

  const updatedAssets = assets.map((asset) => {
    const linkedSheets = sheetsByAssetId.get(asset.id);
    if (!linkedSheets || linkedSheets.length === 0) {
      return asset;
    }

    let nextSpecs = asset.shutterSpecs;
    let totalOk = 0;
    let totalRepair = 0;
    let totalDamaged = 0;
    const noteSnippets: string[] = [];

    for (const sheet of linkedSheets) {
      nextSpecs = mergeSheetSpecsIntoAsset({ ...asset, shutterSpecs: nextSpecs }, sheet);
      const stats = deriveSheetResult(sheet);
      totalOk += stats.okCount;
      totalRepair += stats.repairCount;
      totalDamaged += stats.damagedCount;
      if (sheet.observations?.trim()) {
        noteSnippets.push(sheet.observations.trim());
      }
    }

    let nextAsset: SiteAsset = {
      ...asset,
      ...(nextSpecs ? { shutterSpecs: nextSpecs } : {}),
    };

    if (isClosed) {
      const worstResult: MaintenanceHistoryEntry['result'] =
        totalDamaged > 0
          ? 'Reparación Mayor'
          : totalRepair > 0
          ? 'Con Observaciones'
          : 'Aprobado';

      const summaryCounts: string[] = [];
      if (totalOk > 0) summaryCounts.push(`${totalOk} OK`);
      if (totalRepair > 0) summaryCounts.push(`${totalRepair} recambio (R)`);
      if (totalDamaged > 0) summaryCounts.push(`${totalDamaged} crítico (✕)`);
      const detailText =
        noteSnippets[0] ||
        report.generalObservations?.trim() ||
        'Inspección técnica cerrada conforme a protocolo.';
      const conciseSummary = `OT N° ${report.otFolio} · ${serviceLabel}${
        summaryCounts.length > 0 ? ` (${summaryCounts.join(', ')})` : ''
      }. ${detailText}`.slice(0, 320);

      const historyEntryId = `fr-hist-${report.id}-${asset.id}`;
      const nextEntry: MaintenanceHistoryEntry = {
        id: historyEntryId,
        date: inspectionDate,
        technician: technicianName,
        summary: conciseSummary,
        result: worstResult,
      };

      const existingIdx = asset.history.findIndex((h) => h.id === historyEntryId);
      const nextHistory =
        existingIdx >= 0
          ? asset.history.map((h, idx) => (idx === existingIdx ? nextEntry : h))
          : [nextEntry, ...asset.history];

      const shouldAdvanceDates =
        !asset.lastInspectionDate || inspectionDate >= asset.lastInspectionDate;

      nextAsset = {
        ...nextAsset,
        lastInspectionDate: shouldAdvanceDates ? inspectionDate : asset.lastInspectionDate,
        nextInspectionDate: shouldAdvanceDates
          ? addDaysToIsoDate(inspectionDate, asset.inspectionIntervalDays)
          : asset.nextInspectionDate,
        history: nextHistory,
      };
    }

    const specsChanged = JSON.stringify(nextAsset.shutterSpecs) !== JSON.stringify(asset.shutterSpecs);
    const datesChanged =
      nextAsset.lastInspectionDate !== asset.lastInspectionDate ||
      nextAsset.nextInspectionDate !== asset.nextInspectionDate;
    const historyChanged = JSON.stringify(nextAsset.history) !== JSON.stringify(asset.history);

    if (!specsChanged && !datesChanged && !historyChanged) {
      return asset;
    }

    changedAssets.push(nextAsset);
    return nextAsset;
  });

  return { updatedAssets, changedAssets };
}

/**
 * Generates a pre-filled corrective/emergency WorkOrder directly from preventive
 * or inspection findings marked `✕` (critical) or `R` (needs replacement/repair).
 */
export function buildCorrectiveWorkOrderFromFindings(params: {
  company: CompanyProfile | null;
  report: FieldExecutionRecord;
  sourceOrder?: WorkOrder;
  site?: SiteLocation;
  assets: SiteAsset[];
  templateConfig: CompanyTemplateConfig;
  existingOrders: WorkOrder[];
  existingReports: FieldExecutionRecord[];
  referenceDateIso: string;
  nowIso?: string;
}): CorrectiveWorkOrderBuildResult | null {
  const {
    company,
    report,
    sourceOrder,
    site,
    assets,
    templateConfig,
    existingOrders,
    existingReports,
    referenceDateIso,
  } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const findings = summarizeExecutionFindings(report);

  if (findings.criticalFindings.length === 0) {
    return null;
  }

  // Pick the asset associated with the highest-severity finding first
  const prioritySheetWithAsset =
    report.sheets.find((sh) => sh.assetId && sh.items.some((i) => i.status === 'X')) ??
    report.sheets.find((sh) => sh.assetId && sh.items.some((i) => i.status === 'R')) ??
    report.sheets.find((sh) => sh.assetId);

  const primaryAssetId = prioritySheetWithAsset?.assetId ?? sourceOrder?.assetId;
  const primaryAsset = primaryAssetId
    ? assets.find((a) => a.id === primaryAssetId)
    : undefined;

  const existingFolios = [
    ...existingOrders.map((o) => o.otFolio ?? ''),
    ...existingReports.map((r) => r.otFolio),
  ].filter(Boolean);

  const { folio, nextCounter } = allocateNextOtFolio(
    templateConfig.nextOtFolio,
    existingFolios
  );

  const prefix = company?.codePrefix || 'OT';
  const year = referenceDateIso.slice(0, 4) || '2026';
  const code = `${prefix}-${year}-${folio}`;
  const hasCriticalX = findings.damagedCount > 0;
  const priority: WorkOrder['priority'] = hasCriticalX ? 'Urgente' : 'Alta';
  const scheduledDate = addDaysToIsoDate(referenceDateIso, hasCriticalX ? 1 : 3);
  const scheduledTime = '09:00';
  const estimatedDurationMin = Math.min(360, 90 + Math.max(0, findings.criticalFindings.length - 1) * 30);

  const siteLabel = site?.name ?? 'Sucursal cliente';
  const title = `Correctivo desde OT N° ${report.otFolio}: ${siteLabel} (${findings.criticalFindings.length} ${
    findings.criticalFindings.length === 1 ? 'hallazgo' : 'hallazgos'
  })`.slice(0, 175);

  const findingLines = findings.criticalFindings.slice(0, 8).map((f) => {
    const tag = f.status === 'X' ? '[✕ Crítico]' : '[R Cambio]';
    const note = f.note?.trim() ? ` — ${f.note.trim()}` : '';
    return `${tag} ${f.sheetLabel} · #${f.itemNumber} ${f.itemLabel}${note}`;
  });
  const extraCount = findings.criticalFindings.length - findingLines.length;
  const extraLine =
    extraCount > 0 ? `+ ${extraCount} hallazgos adicionales registrados en informe.` : '';

  const descriptionParts = [
    `Seguimiento correctivo originado desde cierre técnico de OT N° ${report.otFolio}${
      sourceOrder ? ` (${sourceOrder.code})` : ''
    }.`,
    ...findingLines,
    extraLine,
    report.recommendations?.trim() ? `Recomendación: ${report.recommendations.trim()}` : '',
  ].filter(Boolean);

  const description = descriptionParts.join('\n').slice(0, 980);
  const category = primaryAsset?.category ?? sourceOrder?.category ?? 'Cortina Metálica';
  const orderId = `wo-corr-${report.otFolio}-${Date.now().toString(36)}`;

  const order: WorkOrder = {
    id: orderId,
    code,
    otFolio: folio,
    serviceType: 'correctiva_emergencia',
    quoteNumber: '',
    purchaseOrderNumber: '',
    title,
    description,
    siteId: report.siteId,
    ...(primaryAssetId ? { assetId: primaryAssetId } : {}),
    sourceReportId: report.id,
    sourceOtFolio: report.otFolio,
    category,
    priority,
    status: 'Pendiente',
    assignedCrewId: null,
    assignedMemberUids: [],
    assignmentMode: 'Sin asignar',
    scheduledDate,
    scheduledTime,
    estimatedDurationMin,
    createdAt: nowIso,
    photos: [],
    permit: {
      permitNumber: `PT-${prefix}-${folio}`,
      status: 'Borrador',
      siteSupervisor: site?.contactName ?? sourceOrder?.permit?.siteSupervisor ?? 'Encargado de tienda',
      scheduledWindow: '09:00 – 11:30',
      workTypeTags: [category, 'Reparación Correctiva', 'Seguimiento Hallazgos ✕/R'],
      notes: `Generada desde hallazgos de OT N° ${report.otFolio}. ${site?.accessNotes ?? ''}`.trim(),
      checklist: [
        { id: 'c1', label: 'Acreditación de cuadrilla y EPP dieléctrico vigente', checked: true },
        { id: 'c2', label: 'Confirmación de repuestos/materiales según hallazgos ✕/R', checked: false },
        { id: 'c3', label: 'Bloqueo eléctrico (LOTO) y delimitación de acceso', checked: false },
      ],
    },
    laborCost: hasCriticalX ? 280000 : 190000,
    partsCost: hasCriticalX ? 140000 : 75000,
  };

  const nextTemplateConfig: CompanyTemplateConfig | null =
    nextCounter > templateConfig.nextOtFolio
      ? {
          ...templateConfig,
          nextOtFolio: nextCounter,
          updatedAt: nowIso,
        }
      : null;

  return {
    order,
    nextTemplateConfig,
    findingsCount: findings.criticalFindings.length,
    damagedCount: findings.damagedCount,
    repairCount: findings.repairCount,
  };
}
