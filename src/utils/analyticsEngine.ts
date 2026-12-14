import type {
  ClientAccount,
  CrewTeam,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  WorkOrder,
} from '../types/logistics';
import { computeMaintenanceStatus } from './logisticsEngine';
import { allocateNextOtFolio } from './fieldExecutionEngine';

export interface CrewOperationalMetric {
  crewId: string;
  crewName: string;
  leaderName: string;
  assignedCount: number;
  completedCount: number;
  efficiencyPercent: number;
}

export interface ClientSlaMetric {
  clientId: string;
  clientName: string;
  totalOrders: number;
  completedOrders: number;
  slaCompletionPercent: number;
  totalAssets: number;
  overdueAssets: number;
  upcomingAssets: number;
  unscheduledDueAssets: number;
}

export interface OperationalAnalyticsSummary {
  totalOrders: number;
  completedOrdersCount: number;
  completionRatePercent: number;
  urgentOrdersCount: number;
  urgentCompletedCount: number;
  checklistCompliancePercent: number;
  hasChecklistData: boolean;
  totalChecklistItems: number;
  crewMetrics: CrewOperationalMetric[];
  clientSlaMetrics: ClientSlaMetric[];
  overdueUnscheduledCount: number;
  dueSoonUnscheduledCount: number;
  avgChecklistScore: number;
}

export interface PreventiveSchedulingCandidate {
  asset: SiteAsset;
  site: SiteLocation;
  clientName: string;
  status: 'Vencido' | 'Próxima Revisión';
  daysRemaining: number;
}

function isAssetCoveredByOpenOrder(assetId: string, workOrders: WorkOrder[]): boolean {
  return workOrders.some(
    (wo) => wo.assetId === assetId && wo.status !== 'Completada'
  );
}

export function findPreventiveSchedulingCandidates(
  assets: SiteAsset[],
  sites: SiteLocation[],
  workOrders: WorkOrder[],
  clients: ClientAccount[] = [],
  referenceDateIso = new Date().toISOString().slice(0, 10)
): PreventiveSchedulingCandidate[] {
  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));

  const candidates: PreventiveSchedulingCandidate[] = [];
  for (const asset of assets) {
    const site = siteMap.get(asset.siteId);
    if (!site) continue;
    const alert = computeMaintenanceStatus(asset.nextInspectionDate, referenceDateIso);
    if (alert.status === 'Al Día') continue;
    if (isAssetCoveredByOpenOrder(asset.id, workOrders)) continue;
    const clientName = site.clientId ? (clientMap.get(site.clientId)?.name ?? 'Mandante') : 'Mandante';
    candidates.push({
      asset,
      site,
      clientName,
      status: alert.status,
      daysRemaining: alert.daysRemaining,
    });
  }

  return candidates.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

export function buildPreventiveWorkOrdersBatch(params: {
  candidates: PreventiveSchedulingCandidate[];
  codePrefix: string;
  currentNextOtFolio: number;
  existingWorkOrders: WorkOrder[];
  existingFieldReports: FieldExecutionRecord[];
  scheduledDate: string;
  defaultLaborCost?: number;
}): {
  newOrders: WorkOrder[];
  nextOtFolio: number;
} {
  const existingFolios = [
    ...params.existingWorkOrders.map((o) => o.otFolio ?? ''),
    ...params.existingFieldReports.map((r) => r.otFolio),
  ].filter(Boolean);

  let nextCounter = params.currentNextOtFolio;
  const year = params.scheduledDate.slice(0, 4) || String(new Date().getFullYear());
  const prefix = (params.codePrefix || 'OT').trim().toUpperCase();
  const baseOrderCount = params.existingWorkOrders.length;
  const newOrders: WorkOrder[] = [];

  candidatesLoop: for (let i = 0; i < params.candidates.length; i++) {
    const cand = params.candidates[i];
    if (isAssetCoveredByOpenOrder(cand.asset.id, [...params.existingWorkOrders, ...newOrders])) {
      continue candidatesLoop;
    }

    const allocated = allocateNextOtFolio(nextCounter, [
      ...existingFolios,
      ...newOrders.map((o) => o.otFolio ?? ''),
    ]);
    nextCounter = allocated.nextCounter;
    const isOverdue = cand.status === 'Vencido';

    const order: WorkOrder = {
      id: `wo-prev-${Date.now()}-${i}-${cand.asset.id.slice(-4)}`,
      code: `${prefix}-${year}-${allocated.folio}`,
      otFolio: allocated.folio,
      serviceType: 'preventiva_cortinas',
      title: `Preventivo ${cand.asset.qrCode}: ${cand.asset.name}`,
      description: isOverdue
        ? `Mantención preventiva generada por revisión vencida hace ${Math.abs(cand.daysRemaining)} días en ${cand.asset.zoneInsideStore}.`
        : `Mantención preventiva programada (${cand.daysRemaining} días restantes) en ${cand.asset.zoneInsideStore}.`,
      siteId: cand.site.id,
      assetId: cand.asset.id,
      category: cand.asset.category,
      priority: isOverdue || cand.asset.criticality === 'Crítico' ? 'Alta' : 'Normal',
      status: 'Pendiente',
      assignedCrewId: null,
      assignedMemberUids: [],
      assignmentMode: 'Sin asignar',
      scheduledDate: params.scheduledDate,
      scheduledTime: '09:00',
      estimatedDurationMin: 90,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-${year}-${890 + baseOrderCount + newOrders.length}`,
        status: 'Borrador',
        siteSupervisor: cand.site.contactName || 'Supervisor de sucursal',
        scheduledWindow: '09:00 – 10:30',
        workTypeTags: [cand.asset.category, 'Mantenimiento Preventivo'],
        notes: cand.site.accessNotes ?? '',
        checklist: [
          { id: 'c1', label: 'Nómina técnica y seguros al día', checked: true },
          { id: 'c2', label: 'Señalización preventiva en zona de intervención', checked: false },
          { id: 'c3', label: 'Autorización del responsable de tienda', checked: false },
        ],
      },
      laborCost: params.defaultLaborCost ?? 220,
      partsCost: 0,
    };
    newOrders.push(order);
  }

  return { newOrders, nextOtFolio: nextCounter };
}

export function calculateOperationalAnalytics(
  workOrders: WorkOrder[],
  fieldReports: FieldExecutionRecord[],
  crews: CrewTeam[],
  clients: ClientAccount[] = [],
  sites: SiteLocation[] = [],
  assets: SiteAsset[] = [],
  referenceDateIso = new Date().toISOString().slice(0, 10)
): OperationalAnalyticsSummary {
  const totalOrders = workOrders.length;
  const completedOrdersCount = workOrders.filter((wo) => wo.status === 'Completada').length;
  const completionRatePercent =
    totalOrders > 0 ? Math.round((completedOrdersCount / totalOrders) * 100) : 0;

  const urgentOrders = workOrders.filter((wo) => wo.priority === 'Urgente');
  const urgentOrdersCount = urgentOrders.length;
  const urgentCompletedCount = urgentOrders.filter((wo) => wo.status === 'Completada').length;

  let totalChecklistItems = 0;
  let passedChecklistItems = 0;
  for (const report of fieldReports) {
    for (const sheet of report.sheets) {
      for (const item of sheet.items) {
        if (!item.status || item.status === 'NA') continue;
        totalChecklistItems++;
        if (item.status === 'OK') {
          passedChecklistItems++;
        }
      }
    }
  }

  const hasChecklistData = totalChecklistItems > 0;
  const checklistCompliancePercent = hasChecklistData
    ? Math.round((passedChecklistItems / totalChecklistItems) * 100)
    : 0;

  const crewMetrics: CrewOperationalMetric[] = crews.map((crew) => {
    const assigned = workOrders.filter((wo) => wo.assignedCrewId === crew.id);
    const completed = assigned.filter((wo) => wo.status === 'Completada');
    const efficiencyPercent =
      assigned.length > 0 ? Math.round((completed.length / assigned.length) * 100) : 0;
    return {
      crewId: crew.id,
      crewName: crew.name,
      leaderName: crew.leadName,
      assignedCount: assigned.length,
      completedCount: completed.length,
      efficiencyPercent,
    };
  });

  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const clientSiteIds = new Map<string, Set<string>>();
  for (const s of sites) {
    if (!s.clientId) continue;
    const set = clientSiteIds.get(s.clientId) ?? new Set<string>();
    set.add(s.id);
    clientSiteIds.set(s.clientId, set);
  }

  const clientSlaMetrics: ClientSlaMetric[] = clients
    .map((client) => {
      const sIds = clientSiteIds.get(client.id) ?? new Set<string>();
      const clientOrders = workOrders.filter((wo) => sIds.has(wo.siteId));
      const clientCompleted = clientOrders.filter((wo) => wo.status === 'Completada').length;
      const clientAssets = assets.filter((a) => sIds.has(a.siteId));

      let overdueAssets = 0;
      let upcomingAssets = 0;
      let unscheduledDueAssets = 0;

      for (const asset of clientAssets) {
        const alert = computeMaintenanceStatus(asset.nextInspectionDate, referenceDateIso);
        if (alert.status === 'Vencido') {
          overdueAssets++;
          if (!isAssetCoveredByOpenOrder(asset.id, workOrders)) unscheduledDueAssets++;
        } else if (alert.status === 'Próxima Revisión') {
          upcomingAssets++;
          if (!isAssetCoveredByOpenOrder(asset.id, workOrders)) unscheduledDueAssets++;
        }
      }

      const slaCompletionPercent =
        clientOrders.length > 0 ? Math.round((clientCompleted / clientOrders.length) * 100) : 0;

      return {
        clientId: client.id,
        clientName: client.name,
        totalOrders: clientOrders.length,
        completedOrders: clientCompleted,
        slaCompletionPercent,
        totalAssets: clientAssets.length,
        overdueAssets,
        upcomingAssets,
        unscheduledDueAssets,
      };
    })
    .filter((m) => m.totalOrders > 0 || m.totalAssets > 0)
    .sort((a, b) => b.totalOrders - a.totalOrders || b.totalAssets - a.totalAssets);

  // Check site-orphaned due assets too
  const candidates = findPreventiveSchedulingCandidates(
    assets,
    sites.filter((s) => siteMap.has(s.id)),
    workOrders,
    clients,
    referenceDateIso
  );
  const overdueUnscheduledCount = candidates.filter((c) => c.status === 'Vencido').length;
  const dueSoonUnscheduledCount = candidates.filter((c) => c.status === 'Próxima Revisión').length;

  return {
    totalOrders,
    completedOrdersCount,
    completionRatePercent,
    urgentOrdersCount,
    urgentCompletedCount,
    checklistCompliancePercent,
    hasChecklistData,
    totalChecklistItems,
    crewMetrics,
    clientSlaMetrics,
    overdueUnscheduledCount,
    dueSoonUnscheduledCount,
    avgChecklistScore: checklistCompliancePercent,
  };
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildOperationalAnalyticsCsv(
  companyName: string,
  summary: OperationalAnalyticsSummary
): string {
  const lines: string[] = [];
  lines.push(
    [
      'Empresa',
      'Sección',
      'Nombre / Entidad',
      'OTs Totales / Asignadas',
      'OTs Completadas',
      'Cumplimiento SLA (%)',
      'Equipos Totales',
      'Equipos Vencidos / Prox.',
      'Sin OT Abierta',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  lines.push(
    [
      companyName,
      'Resumen General',
      'Cartera Total',
      summary.totalOrders,
      summary.completedOrdersCount,
      `${summary.completionRatePercent}%`,
      '-',
      `${summary.overdueUnscheduledCount + summary.dueSoonUnscheduledCount} sin cubrir`,
      summary.overdueUnscheduledCount + summary.dueSoonUnscheduledCount,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const cm of summary.crewMetrics) {
    lines.push(
      [
        companyName,
        'Cuadrilla',
        `${cm.crewName} (${cm.leaderName})`,
        cm.assignedCount,
        cm.completedCount,
        `${cm.efficiencyPercent}%`,
        '-',
        '-',
        0,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const cli of summary.clientSlaMetrics) {
    lines.push(
      [
        companyName,
        'Cliente Mandante',
        cli.clientName,
        cli.totalOrders,
        cli.completedOrders,
        `${cli.slaCompletionPercent}%`,
        cli.totalAssets,
        cli.overdueAssets + cli.upcomingAssets,
        cli.unscheduledDueAssets,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return `\uFEFF${lines.join('\n')}`;
}
