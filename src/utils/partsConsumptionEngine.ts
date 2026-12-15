import type {
  CrewTeam,
  FieldExecutionRecord,
  OtLineItem,
  SparePartItem,
  SparePartMovement,
  WorkOrder,
} from '../types/logistics';

export interface ReportPartsSummary {
  catalogLinesCount: number;
  totalCatalogUnits: number;
  totalCatalogCost: number;
}

export interface SparePartShortage {
  partId: string;
  sku: string;
  name: string;
  requestedDelta: number;
  availableStock: number;
}

export interface SparePartsReconcileResult {
  updatedSpareParts: SparePartItem[];
  changedSpareParts: SparePartItem[];
  movements: SparePartMovement[];
  normalizedReport: FieldExecutionRecord;
  nextOrderPartsCost: number | null;
  totalConsumedDelta: number;
  totalRestoredDelta: number;
  lowStockAlerts: SparePartItem[];
  shortages: SparePartShortage[];
}

export function summarizeReportPartsConsumption(
  lineItems: OtLineItem[],
  spareParts: SparePartItem[]
): ReportPartsSummary {
  const partMap = new Map(spareParts.map((p) => [p.id, p]));
  let catalogLinesCount = 0;
  let totalCatalogUnits = 0;
  let totalCatalogCost = 0;

  for (const item of lineItems) {
    if (!item.sparePartId) continue;
    const part = partMap.get(item.sparePartId);
    const qty = Math.max(1, Math.round(item.quantity || 1));
    const unitCost =
      typeof item.unitCost === 'number' && Number.isFinite(item.unitCost)
        ? Math.max(0, item.unitCost)
        : Math.max(0, part?.unitCost ?? 0);

    catalogLinesCount += 1;
    totalCatalogUnits += qty;
    totalCatalogCost += qty * unitCost;
  }

  return {
    catalogLinesCount,
    totalCatalogUnits,
    totalCatalogCost,
  };
}

/**
 * Idempotently reconciles warehouse SparePartItem quantities against a FieldExecutionRecord:
 * - Tracks previously deducted quantities in `report.appliedPartsUsage`.
 * - Computes delta = desired - applied so repeated saves never double-deduct stock.
 * - Restores stock cleanly if a line item is removed or its quantity is reduced.
 * - Updates WorkOrder.partsCost with the real warehouse cost when catalog parts are consumed.
 */
export function reconcileSparePartsFromFieldReport(params: {
  spareParts: SparePartItem[];
  report: FieldExecutionRecord;
  order?: WorkOrder;
  crew?: CrewTeam;
  referenceDateIso: string;
}): SparePartsReconcileResult {
  const { spareParts, report, order, crew, referenceDateIso } = params;
  const partMap = new Map(spareParts.map((p) => [p.id, p]));

  const normalizedLineItems: OtLineItem[] = (report.lineItems ?? []).map((li) => {
    if (!li.sparePartId) return li;
    const matched = partMap.get(li.sparePartId);
    return {
      ...li,
      sku: li.sku || matched?.sku,
      unitCost:
        typeof li.unitCost === 'number' && Number.isFinite(li.unitCost)
          ? Math.max(0, li.unitCost)
          : matched?.unitCost ?? 0,
      unit: li.unit || matched?.unit || 'Unidad',
    };
  });

  const desiredUsage: Record<string, number> = {};
  for (const li of normalizedLineItems) {
    if (!li.sparePartId) continue;
    const qty = Math.max(1, Math.round(li.quantity || 1));
    desiredUsage[li.sparePartId] = (desiredUsage[li.sparePartId] ?? 0) + qty;
  }

  const prevUsage = report.appliedPartsUsage ?? {};
  const hadPreviousCatalogUsage = Object.keys(prevUsage).length > 0;
  const hasDesiredCatalogUsage = Object.keys(desiredUsage).length > 0;

  if (!hadPreviousCatalogUsage && !hasDesiredCatalogUsage) {
    return {
      updatedSpareParts: spareParts,
      changedSpareParts: [],
      movements: [],
      normalizedReport:
        normalizedLineItems === report.lineItems
          ? report
          : { ...report, lineItems: normalizedLineItems },
      nextOrderPartsCost: null,
      totalConsumedDelta: 0,
      totalRestoredDelta: 0,
      lowStockAlerts: [],
      shortages: [],
    };
  }

  const executionDate = /^\d{4}-\d{2}-\d{2}$/.test(report.executionDate)
    ? report.executionDate
    : referenceDateIso;
  const presentTech = report.technicianAttendance.find((t) => t.present);
  const technicianName =
    report.supervisorSignature?.signerName?.trim() ||
    presentTech?.displayName?.trim() ||
    crew?.leadName?.trim() ||
    'Técnico de Terreno';

  const nextAppliedUsage: Record<string, number> = {};
  const changedSpareParts: SparePartItem[] = [];
  const movements: SparePartMovement[] = [];
  const shortages: SparePartShortage[] = [];
  const nowIso = new Date().toISOString();
  let totalConsumedDelta = 0;
  let totalRestoredDelta = 0;

  const updatedSpareParts = spareParts.map((part) => {
    const prevQty = Math.max(0, Math.round(prevUsage[part.id] ?? 0));
    const desiredQty = Math.max(0, Math.round(desiredUsage[part.id] ?? 0));
    const delta = desiredQty - prevQty;

    if (delta === 0) {
      if (prevQty > 0) {
        nextAppliedUsage[part.id] = prevQty;
      }
      return part;
    }

    if (delta > 0) {
      if (delta > part.quantity) {
        shortages.push({
          partId: part.id,
          sku: part.sku,
          name: part.name,
          requestedDelta: delta,
          availableStock: part.quantity,
        });
      }
      const actualDeduct = Math.min(part.quantity, delta);
      const nextStock = Math.max(0, part.quantity - actualDeduct);
      const appliedFinal = prevQty + actualDeduct;
      if (appliedFinal > 0) {
        nextAppliedUsage[part.id] = appliedFinal;
      }
      if (actualDeduct === 0) {
        return part;
      }
      totalConsumedDelta += actualDeduct;
      const updatedPart: SparePartItem = {
        ...part,
        quantity: nextStock,
        lastConsumption: {
          otFolio: report.otFolio,
          ...(order?.code ? { workOrderCode: order.code } : {}),
          quantity: appliedFinal,
          date: executionDate,
          technician: technicianName,
        },
      };
      changedSpareParts.push(updatedPart);
      movements.push({
        id: `mov-ot-${report.workOrderId}-${part.id}-${Date.now()}-${movements.length}`,
        sparePartId: part.id,
        sku: part.sku,
        partName: part.name,
        type: 'salida_ot',
        quantityDelta: -actualDeduct,
        resultingStock: nextStock,
        unitCost: part.unitCost,
        date: executionDate,
        timestamp: nowIso,
        workOrderId: report.workOrderId,
        ...(order?.code ? { workOrderCode: order.code } : {}),
        otFolio: report.otFolio,
        technicianName,
        notes: `Consumo en obra (OT N° ${report.otFolio})`,
      });
      return updatedPart;
    }

    // delta < 0: technician reduced or removed catalog parts previously deducted
    const restoreAmount = Math.abs(delta);
    const nextStock = part.quantity + restoreAmount;
    const appliedFinal = desiredQty;
    if (appliedFinal > 0) {
      nextAppliedUsage[part.id] = appliedFinal;
    }
    totalRestoredDelta += restoreAmount;

    let nextLastConsumption = part.lastConsumption;
    if (appliedFinal > 0) {
      nextLastConsumption = {
        otFolio: report.otFolio,
        ...(order?.code ? { workOrderCode: order.code } : {}),
        quantity: appliedFinal,
        date: executionDate,
        technician: technicianName,
      };
    } else if (part.lastConsumption?.otFolio === report.otFolio) {
      nextLastConsumption = undefined;
    }

    const updatedPart: SparePartItem = {
      ...part,
      quantity: nextStock,
      ...(nextLastConsumption ? { lastConsumption: nextLastConsumption } : { lastConsumption: undefined }),
    };
    if (!nextLastConsumption) {
      delete updatedPart.lastConsumption;
    }
    changedSpareParts.push(updatedPart);
    movements.push({
      id: `mov-ot-${report.workOrderId}-${part.id}-${Date.now()}-${movements.length}`,
      sparePartId: part.id,
      sku: part.sku,
      partName: part.name,
      type: 'devolucion_ot',
      quantityDelta: restoreAmount,
      resultingStock: nextStock,
      unitCost: part.unitCost,
      date: executionDate,
      timestamp: nowIso,
      workOrderId: report.workOrderId,
      ...(order?.code ? { workOrderCode: order.code } : {}),
      otFolio: report.otFolio,
      technicianName,
      notes: `Devolución a bodega desde OT N° ${report.otFolio}`,
    });
    return updatedPart;
  });

  // Preserve any applied usage entries referencing parts not found in catalog
  for (const [partId, qty] of Object.entries(prevUsage)) {
    if (!partMap.has(partId) && qty > 0) {
      nextAppliedUsage[partId] = qty;
    }
  }

  let nextCatalogCost = 0;
  for (const [partId, qty] of Object.entries(nextAppliedUsage)) {
    const part = partMap.get(partId);
    const lineItem = normalizedLineItems.find((li) => li.sparePartId === partId);
    const unitCost =
      typeof lineItem?.unitCost === 'number' && Number.isFinite(lineItem.unitCost)
        ? lineItem.unitCost
        : part?.unitCost ?? 0;
    nextCatalogCost += qty * Math.max(0, unitCost);
  }

  const normalizedReport: FieldExecutionRecord = {
    ...report,
    lineItems: normalizedLineItems,
    appliedPartsUsage: nextAppliedUsage,
  };

  const lowStockAlerts = changedSpareParts.filter((p) => p.quantity <= p.minStock);

  return {
    updatedSpareParts,
    changedSpareParts,
    movements,
    normalizedReport,
    nextOrderPartsCost: Math.round(nextCatalogCost),
    totalConsumedDelta,
    totalRestoredDelta,
    lowStockAlerts,
    shortages,
  };
}
