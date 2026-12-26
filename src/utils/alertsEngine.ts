import type {
  FieldExecutionRecord,
  NavTab,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  WorkOrder,
} from '../types/logistics';

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertCategory =
  | 'supervisor_review'
  | 'overdue_ot'
  | 'expiring_permit'
  | 'low_stock'
  | 'asset_inspection'
  | 'critical_finding';

export interface OperationalAlert {
  id: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  subtitle: string;
  targetTab: NavTab;
  workOrderId?: string;
  reportId?: string;
  siteId?: string;
  assetId?: string;
  sparePartId?: string;
  dateLabel?: string;
}

export interface AlertsSummary {
  total: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  alerts: OperationalAlert[];
}

function daysBetweenIso(fromYmd: string, toYmd: string): number {
  const from = Date.parse(`${fromYmd}T00:00:00Z`);
  const to = Date.parse(`${toYmd}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return NaN;
  return Math.round((to - from) / 86_400_000);
}

function getTodayYmd(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildOperationalAlerts(params: {
  workOrders: WorkOrder[];
  fieldReports: FieldExecutionRecord[];
  spareParts: SparePartItem[];
  assets: SiteAsset[];
  sites: SiteLocation[];
  canReviewReports?: boolean;
  now?: Date;
}): AlertsSummary {
  const {
    workOrders,
    fieldReports,
    spareParts,
    assets,
    sites,
    canReviewReports = true,
    now = new Date(),
  } = params;

  const todayYmd = getTodayYmd(now);
  const siteById = new Map<string, SiteLocation>();
  for (const s of sites) siteById.set(s.id, s);

  const alerts: OperationalAlert[] = [];

  // 1. Field reports awaiting supervisor review
  if (canReviewReports) {
    for (const report of fieldReports) {
      if (report.status !== 'Cerrado Técnico') continue;
      const reviewStatus = report.officeReview?.status ?? 'Pendiente Revisión';
      if (reviewStatus === 'Pendiente Revisión' || reviewStatus === 'Observado') {
        const siteName = siteById.get(report.siteId)?.name ?? 'Sede';
        alerts.push({
          id: `rev_${report.id}`,
          category: 'supervisor_review',
          severity: reviewStatus === 'Observado' ? 'critical' : 'warning',
          title:
            reviewStatus === 'Observado'
              ? `Informe OT ${report.otFolio} observado`
              : `Informe OT ${report.otFolio} por revisar`,
          subtitle: `${siteName} · ${report.executionDate}`,
          targetTab: 'operaciones',
          workOrderId: report.workOrderId,
          reportId: report.id,
          siteId: report.siteId,
          dateLabel: report.executionDate,
        });
      }
    }
  }

  // 2. Overdue or due-today open work orders & expiring permits
  for (const wo of workOrders) {
    const isClosed = wo.status === 'Completada';
    if (isClosed) continue;
    const siteName = siteById.get(wo.siteId)?.name ?? 'Sede';

    if (wo.scheduledDate) {
      const diff = daysBetweenIso(todayYmd, wo.scheduledDate);
      if (Number.isFinite(diff) && diff < 0) {
        alerts.push({
          id: `ot_over_${wo.id}`,
          category: 'overdue_ot',
          severity: wo.priority === 'Urgente' || diff <= -3 ? 'critical' : 'warning',
          title: `OT atrasada: ${wo.code || wo.otFolio || wo.title}`,
          subtitle: `${siteName} · Programada ${wo.scheduledDate} (${Math.abs(diff)} d)`,
          targetTab: 'operaciones',
          workOrderId: wo.id,
          siteId: wo.siteId,
          dateLabel: wo.scheduledDate,
        });
      }
    }

    if (wo.permit?.validUntil) {
      const pDiff = daysBetweenIso(todayYmd, wo.permit.validUntil.slice(0, 10));
      if (Number.isFinite(pDiff) && pDiff <= 3 && wo.permit.status !== 'Vencido') {
        alerts.push({
          id: `perm_${wo.id}`,
          category: 'expiring_permit',
          severity: pDiff <= 0 ? 'critical' : 'warning',
          title:
            pDiff < 0
              ? `Permiso vencido · ${wo.code || wo.title}`
              : pDiff === 0
              ? `Permiso vence hoy · ${wo.code || wo.title}`
              : `Permiso vence en ${pDiff} d · ${wo.code || wo.title}`,
          subtitle: `${siteName} · ${wo.permit.permitNumber || 'Sin folio'}`,
          targetTab: 'operaciones',
          workOrderId: wo.id,
          siteId: wo.siteId,
          dateLabel: wo.permit.validUntil.slice(0, 10),
        });
      }
    }
  }

  // 3. Unresolved critical findings in closed field reports without linked corrective OT
  for (const report of fieldReports) {
    if (report.linkedCorrectiveOrderId) continue;
    let badCount = 0;
    for (const sheet of report.sheets ?? []) {
      for (const item of sheet.items ?? []) {
        if (item.status === 'X' || item.doorScale === 'MALO' || item.yesNo === 'NO') {
          badCount += 1;
        }
      }
    }
    if (badCount > 0 && report.status === 'Cerrado Técnico') {
      const siteName = siteById.get(report.siteId)?.name ?? 'Sede';
      alerts.push({
        id: `find_${report.id}`,
        category: 'critical_finding',
        severity: 'warning',
        title: `${badCount} ${badCount === 1 ? 'hallazgo crítico' : 'hallazgos críticos'} en OT ${report.otFolio}`,
        subtitle: `${siteName} · Sin orden correctiva vinculada`,
        targetTab: 'operaciones',
        workOrderId: report.workOrderId,
        reportId: report.id,
        siteId: report.siteId,
        dateLabel: report.executionDate,
      });
    }
  }

  // 4. Spare parts at or below minimum stock
  for (const part of spareParts) {
    if (part.quantity <= part.minStock) {
      alerts.push({
        id: `stk_${part.id}`,
        category: 'low_stock',
        severity: part.quantity === 0 ? 'critical' : 'warning',
        title:
          part.quantity === 0
            ? `Sin stock: ${part.name}`
            : `Stock bajo: ${part.name}`,
        subtitle: `Disponible ${part.quantity} / mín. ${part.minStock} ${part.unit} · ${part.sku}`,
        targetTab: 'finanzas',
        sparePartId: part.id,
      });
    }
  }

  // 5. Upcoming/overdue preventive asset inspections (next 7 days)
  for (const asset of assets) {
    if (!asset.nextInspectionDate) continue;
    const diff = daysBetweenIso(todayYmd, asset.nextInspectionDate.slice(0, 10));
    if (Number.isFinite(diff) && diff <= 7) {
      const siteName = siteById.get(asset.siteId)?.name ?? 'Sede';
      alerts.push({
        id: `ast_${asset.id}`,
        category: 'asset_inspection',
        severity: diff < 0 ? 'warning' : 'info',
        title:
          diff < 0
            ? `Mantención vencida: ${asset.name}`
            : diff === 0
            ? `Mantención hoy: ${asset.name}`
            : `Mantención en ${diff} d: ${asset.name}`,
        subtitle: `${siteName} · QR ${asset.qrCode}`,
        targetTab: 'activos',
        siteId: asset.siteId,
        assetId: asset.id,
        dateLabel: asset.nextInspectionDate.slice(0, 10),
      });
    }
  }

  const severityOrder: Record<AlertSeverity, number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  alerts.sort((a, b) => {
    const sevDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return (a.dateLabel ?? '9999-99-99').localeCompare(b.dateLabel ?? '9999-99-99');
  });

  let criticalCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const alert of alerts) {
    if (alert.severity === 'critical') criticalCount += 1;
    else if (alert.severity === 'warning') warningCount += 1;
    else infoCount += 1;
  }

  return {
    total: alerts.length,
    criticalCount,
    warningCount,
    infoCount,
    alerts,
  };
}
