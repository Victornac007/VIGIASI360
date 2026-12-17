import type {
  ClientAccount,
  CrewTeam,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  UserProfile,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import {
  detectToolReturnRisks,
  sanitizeFixedInventoryItems,
} from './logisticsEngine';

function daysUntilDate(referenceDateIso: string, targetDateIso: string): number {
  const refMs = Date.parse(`${referenceDateIso}T00:00:00Z`);
  const targetMs = Date.parse(`${targetDateIso}T00:00:00Z`);
  if (!Number.isFinite(refMs) || !Number.isFinite(targetMs)) return 999;
  return Math.round((targetMs - refMs) / (1000 * 60 * 60 * 24));
}

export interface ClientServicedAssetRow {
  assetId: string;
  qrCode: string;
  assetName: string;
  siteId: string;
  siteName: string;
  category: string;
  lastInspectionDate: string;
  nextInspectionDate: string;
  daysUntilDue: number;
  maintenanceStatus: 'Vencido' | 'Próximo' | 'Al día';
  servicedInPeriod: boolean;
  latestOtFolio?: string;
  findingsCount: number;
}

export interface ClientPendingFindingRow {
  id: string;
  siteName: string;
  curtainLabel: string;
  otFolio: string;
  executionDate: string;
  itemLabel: string;
  status: 'R' | 'X';
  note: string;
  linkedCorrectiveOrderCode?: string;
}

export interface ClientCorrectiveOrderRow {
  workOrderId: string;
  code: string;
  otFolio?: string;
  siteName: string;
  title: string;
  priority: WorkOrder['priority'];
  status: WorkOrder['status'];
  scheduledDate: string;
  sourceOtFolio?: string;
}

export interface ClientVisadoReportRow {
  report: FieldExecutionRecord;
  order: WorkOrder;
  siteName: string;
  findingsCount: number;
  isOfficeApproved: boolean;
}

export interface ClientMonthlyConsolidation {
  client: ClientAccount;
  periodKey: string; // 'todos' or 'YYYY-MM'
  periodLabel: string;
  siteIdFilter: string; // 'todas' or siteId
  siteFilterLabel: string;
  sites: SiteLocation[];
  kpis: {
    totalSites: number;
    totalAssets: number;
    servicedAssetsCount: number;
    totalOrders: number;
    completedOrdersCount: number;
    visadoReportsCount: number;
    pendingFindingsCount: number;
    criticalFindingsCount: number;
    correctiveOrdersCount: number;
    overdueAssetsCount: number;
    upcomingPreventiveCount: number;
  };
  servicedAssets: ClientServicedAssetRow[];
  pendingFindings: ClientPendingFindingRow[];
  correctiveOrders: ClientCorrectiveOrderRow[];
  upcomingOrders: Array<{
    workOrderId: string;
    code: string;
    siteName: string;
    title: string;
    scheduledDate: string;
    scheduledTime: string;
    status: WorkOrder['status'];
    serviceType: WorkOrder['serviceType'];
  }>;
  visadoReports: ClientVisadoReportRow[];
  availableMonths: string[];
}

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function formatMonthKeyEs(monthKey: string): string {
  if (!monthKey || monthKey === 'todos') return 'Consolidado general';
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const monthName = MONTH_NAMES_ES[monthIdx] ?? match[2];
  return `${monthName} ${year}`;
}

export function buildClientMonthlyConsolidation(params: {
  client: ClientAccount;
  sites: SiteLocation[];
  assets: SiteAsset[];
  workOrders: WorkOrder[];
  fieldReports: FieldExecutionRecord[];
  monthKey?: string; // 'todos' or 'YYYY-MM'
  siteIdFilter?: string; // 'todas' or siteId
  referenceDateIso: string;
  preventiveWindowDays?: number;
}): ClientMonthlyConsolidation {
  const {
    client,
    sites,
    assets,
    workOrders,
    fieldReports,
    monthKey = 'todos',
    siteIdFilter = 'todas',
    referenceDateIso,
    preventiveWindowDays = 15,
  } = params;

  const clientSites = sites.filter((s) => s.clientId === client.id);
  const scopedSites =
    siteIdFilter && siteIdFilter !== 'todas'
      ? clientSites.filter((s) => s.id === siteIdFilter)
      : clientSites;
  const siteMap = new Map(clientSites.map((s) => [s.id, s]));
  const scopedSiteIds = new Set(scopedSites.map((s) => s.id));

  const scopedAssets = assets.filter((a) => scopedSiteIds.has(a.siteId));
  const allScopedOrders = workOrders.filter((w) => scopedSiteIds.has(w.siteId));
  const orderById = new Map(allScopedOrders.map((w) => [w.id, w]));

  // Available months across orders and reports for the filter selector
  const monthSet = new Set<string>();
  for (const w of allScopedOrders) {
    if (/^\d{4}-\d{2}/.test(w.scheduledDate)) monthSet.add(w.scheduledDate.slice(0, 7));
  }
  for (const r of fieldReports) {
    if (scopedSiteIds.has(r.siteId) && /^\d{4}-\d{2}/.test(r.executionDate)) {
      monthSet.add(r.executionDate.slice(0, 7));
    }
  }
  const availableMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));

  const matchesMonth = (dateStr?: string) => {
    if (!monthKey || monthKey === 'todos') return true;
    return Boolean(dateStr && dateStr.startsWith(monthKey));
  };

  const scopedOrders = allScopedOrders.filter((w) => matchesMonth(w.scheduledDate));
  const scopedReports = fieldReports.filter(
    (r) => scopedSiteIds.has(r.siteId) && matchesMonth(r.executionDate)
  );

  // Map latest report & findings per asset
  const latestFolioByAssetId = new Map<string, string>();
  const findingsCountByAssetId = new Map<string, number>();
  const servicedAssetIds = new Set<string>();
  const pendingFindings: ClientPendingFindingRow[] = [];

  for (const rep of scopedReports) {
    const siteName = siteMap.get(rep.siteId)?.name ?? 'Sucursal';
    const linkedCorrective = rep.linkedCorrectiveOrderId
      ? workOrders.find((w) => w.id === rep.linkedCorrectiveOrderId)
      : workOrders.find((w) => w.sourceReportId === rep.id);

    for (const sheet of rep.sheets) {
      if (sheet.assetId) {
        servicedAssetIds.add(sheet.assetId);
        if (!latestFolioByAssetId.has(sheet.assetId)) {
          latestFolioByAssetId.set(sheet.assetId, rep.otFolio);
        }
      }

      for (const item of sheet.items) {
        if (item.status === 'R' || item.status === 'X') {
          if (sheet.assetId) {
            findingsCountByAssetId.set(
              sheet.assetId,
              (findingsCountByAssetId.get(sheet.assetId) ?? 0) + 1
            );
          }
          pendingFindings.push({
            id: `${rep.id}-${sheet.id}-${item.itemId}`,
            siteName,
            curtainLabel: sheet.curtainLabel,
            otFolio: rep.otFolio,
            executionDate: rep.executionDate,
            itemLabel: item.label,
            status: item.status,
            note: item.note?.trim() || (item.status === 'X' ? 'Falla crítica reportada' : 'Requiere reparación'),
            linkedCorrectiveOrderCode: linkedCorrective?.code,
          });
        }
      }
    }
  }

  for (const order of scopedOrders) {
    if (order.assetId && order.status === 'Completada') {
      servicedAssetIds.add(order.assetId);
      if (order.otFolio && !latestFolioByAssetId.has(order.assetId)) {
        latestFolioByAssetId.set(order.assetId, order.otFolio);
      }
    }
  }

  // Sort findings: Critical (X) first, then newest execution date
  pendingFindings.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'X' ? -1 : 1;
    return b.executionDate.localeCompare(a.executionDate);
  });

  const servicedAssets: ClientServicedAssetRow[] = scopedAssets
    .map((asset) => {
      const days = daysUntilDate(referenceDateIso, asset.nextInspectionDate);
      const maintenanceStatus: ClientServicedAssetRow['maintenanceStatus'] =
        days < 0 ? 'Vencido' : days <= preventiveWindowDays ? 'Próximo' : 'Al día';
      const servicedInPeriod =
        servicedAssetIds.has(asset.id) || matchesMonth(asset.lastInspectionDate);
      return {
        assetId: asset.id,
        qrCode: asset.qrCode,
        assetName: asset.name,
        siteId: asset.siteId,
        siteName: siteMap.get(asset.siteId)?.name ?? 'Sucursal',
        category: asset.category,
        lastInspectionDate: asset.lastInspectionDate,
        nextInspectionDate: asset.nextInspectionDate,
        daysUntilDue: days,
        maintenanceStatus,
        servicedInPeriod,
        latestOtFolio: latestFolioByAssetId.get(asset.id),
        findingsCount: findingsCountByAssetId.get(asset.id) ?? 0,
      };
    })
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  const correctiveOrders: ClientCorrectiveOrderRow[] = scopedOrders
    .filter(
      (w) =>
        w.serviceType === 'trabajo_correctivo' ||
        w.serviceType === 'emergencia' ||
        Boolean(w.sourceReportId)
    )
    .map((w) => ({
      workOrderId: w.id,
      code: w.code,
      otFolio: w.otFolio,
      siteName: siteMap.get(w.siteId)?.name ?? 'Sucursal',
      title: w.title,
      priority: w.priority,
      status: w.status,
      scheduledDate: w.scheduledDate,
      sourceOtFolio: w.sourceOtFolio,
    }))
    .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));

  const upcomingOrders = allScopedOrders
    .filter((w) => w.status !== 'Completada')
    .map((w) => ({
      workOrderId: w.id,
      code: w.code,
      siteName: siteMap.get(w.siteId)?.name ?? 'Sucursal',
      title: w.title,
      scheduledDate: w.scheduledDate,
      scheduledTime: w.scheduledTime,
      status: w.status,
      serviceType: w.serviceType,
    }))
    .sort((a, b) => `${a.scheduledDate} ${a.scheduledTime}`.localeCompare(`${b.scheduledDate} ${b.scheduledTime}`));

  const visadoReports: ClientVisadoReportRow[] = scopedReports
    .filter((r) => r.status === 'Cerrado Técnico' || r.officeReview?.status === 'Aprobado Oficina')
    .map((report) => {
      const order = orderById.get(report.workOrderId) ?? workOrders.find((w) => w.id === report.workOrderId);
      if (!order) return null;
      const findingsCount = report.sheets.reduce(
        (sum, sh) => sum + sh.items.filter((i) => i.status === 'R' || i.status === 'X').length,
        0
      );
      return {
        report,
        order,
        siteName: siteMap.get(report.siteId)?.name ?? 'Sucursal',
        findingsCount,
        isOfficeApproved: report.officeReview?.status === 'Aprobado Oficina',
      };
    })
    .filter((row): row is ClientVisadoReportRow => Boolean(row))
    .sort((a, b) => b.report.executionDate.localeCompare(a.report.executionDate));

  const selectedSiteObj =
    siteIdFilter && siteIdFilter !== 'todas' ? siteMap.get(siteIdFilter) : undefined;

  return {
    client,
    periodKey: monthKey,
    periodLabel: formatMonthKeyEs(monthKey),
    siteIdFilter,
    siteFilterLabel: selectedSiteObj ? selectedSiteObj.name : 'Todas las sucursales',
    sites: clientSites,
    kpis: {
      totalSites: scopedSites.length,
      totalAssets: scopedAssets.length,
      servicedAssetsCount: servicedAssets.filter((a) => a.servicedInPeriod).length,
      totalOrders: scopedOrders.length,
      completedOrdersCount: scopedOrders.filter((w) => w.status === 'Completada').length,
      visadoReportsCount: visadoReports.length,
      pendingFindingsCount: pendingFindings.length,
      criticalFindingsCount: pendingFindings.filter((f) => f.status === 'X').length,
      correctiveOrdersCount: correctiveOrders.length,
      overdueAssetsCount: servicedAssets.filter((a) => a.maintenanceStatus === 'Vencido').length,
      upcomingPreventiveCount: servicedAssets.filter((a) => a.maintenanceStatus === 'Próximo').length,
    },
    servicedAssets,
    pendingFindings,
    correctiveOrders,
    upcomingOrders,
    visadoReports,
    availableMonths,
  };
}

export interface PreventiveHomeAlert {
  assetId: string;
  qrCode: string;
  assetName: string;
  siteId: string;
  siteName: string;
  nextInspectionDate: string;
  daysUntilDue: number;
  severity: 'vencido' | 'proximo';
}

export interface FixedKitReplacementAlert {
  userId: string;
  userName: string;
  crewName: string;
  itemId: string;
  itemCode?: string;
  itemName: string;
  category: string;
  quantity: number;
  notes?: string;
}

export interface OverdueToolHomeAlert {
  toolId: string;
  qrCode: string;
  toolName: string;
  reason: string;
  hoursOverdue: number;
  crewName: string;
  siteName?: string;
}

export interface OperationalHomeAlerts {
  preventiveAlerts: PreventiveHomeAlert[];
  overdueToolAlerts: OverdueToolHomeAlert[];
  fixedKitReplacementAlerts: FixedKitReplacementAlert[];
  totalAlerts: number;
}

/**
 * Computes actionable operational alerts for the home dashboard:
 * 1. Curtains/assets overdue or approaching preventive maintenance cycle.
 * 2. Temporary workshop tools overdue or held past completed orders.
 * 3. Technician fixed-kit items marked as "Reposición Requerida".
 */
export function detectOperationalHomeAlerts(params: {
  assets: SiteAsset[];
  sites: SiteLocation[];
  tools: WorkshopTool[];
  workOrders: WorkOrder[];
  users: UserProfile[];
  crews: CrewTeam[];
  referenceDateIso: string;
  referenceNowIso: string;
  preventiveWindowDays?: number;
}): OperationalHomeAlerts {
  const {
    assets,
    sites,
    tools,
    workOrders,
    users,
    crews,
    referenceDateIso,
    referenceNowIso,
    preventiveWindowDays = 15,
  } = params;

  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const crewMap = new Map(crews.map((c) => [c.id, c]));

  const preventiveAlerts: PreventiveHomeAlert[] = [];
  for (const asset of assets) {
    const days = daysUntilDate(referenceDateIso, asset.nextInspectionDate);
    if (days <= preventiveWindowDays) {
      preventiveAlerts.push({
        assetId: asset.id,
        qrCode: asset.qrCode,
        assetName: asset.name,
        siteId: asset.siteId,
        siteName: siteMap.get(asset.siteId)?.name ?? 'Sucursal',
        nextInspectionDate: asset.nextInspectionDate,
        daysUntilDue: days,
        severity: days < 0 ? 'vencido' : 'proximo',
      });
    }
  }
  preventiveAlerts.sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  const toolMap = new Map(tools.map((t) => [t.id, t]));
  const rawToolRisks = detectToolReturnRisks(tools, workOrders, referenceNowIso);
  const overdueToolAlerts: OverdueToolHomeAlert[] = rawToolRisks.map((risk) => {
    const matchedTool = toolMap.get(risk.toolId);
    return {
      ...risk,
      crewName: matchedTool?.assignedCrewId
        ? (crewMap.get(matchedTool.assignedCrewId)?.name ?? 'Cuadrilla asignada')
        : 'Sin cuadrilla',
      siteName: matchedTool?.assignedSiteName,
    };
  });

  const fixedKitReplacementAlerts: FixedKitReplacementAlert[] = [];
  for (const user of users) {
    if (user.status !== 'activo') continue;
    const kit = sanitizeFixedInventoryItems(user.fixedInventory);
    const crewName = user.crewId ? (crewMap.get(user.crewId)?.name ?? 'Sin cuadrilla') : 'Sin cuadrilla';
    for (const item of kit) {
      if (item.condition === 'Reposición Requerida') {
        fixedKitReplacementAlerts.push({
          userId: user.uid,
          userName: user.displayName,
          crewName,
          itemId: item.id,
          itemCode: item.code,
          itemName: item.name,
          category: item.category,
          quantity: item.quantity,
          notes: item.notes,
        });
      }
    }
  }

  return {
    preventiveAlerts,
    overdueToolAlerts,
    fixedKitReplacementAlerts,
    totalAlerts:
      preventiveAlerts.length + overdueToolAlerts.length + fixedKitReplacementAlerts.length,
  };
}
