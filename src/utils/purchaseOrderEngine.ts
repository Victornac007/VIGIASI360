import {
  SparePartItem,
  SparePartMovement,
  PurchaseOrderRecord,
  PurchaseOrderItem,
} from '../types/logistics';

export function createLowStockPurchaseOrder(
  companyId: string,
  spareParts: SparePartItem[],
  existingPosCount: number,
  supplierName = 'Proveedores Industriales Chile S.A.'
): PurchaseOrderRecord | null {
  const lowStockItems = spareParts.filter((p) => p.quantity <= p.minStock);
  if (lowStockItems.length === 0) return null;

  const items: PurchaseOrderItem[] = lowStockItems.map((p) => {
    const replenishQty = Math.max(10, (p.minStock * 2) - p.quantity);
    return {
      sparePartId: p.id,
      sku: p.sku,
      name: p.name,
      qty: replenishQty,
      unitCost: p.unitCost,
    };
  });

  const totalAmount = items.reduce((sum, item) => sum + (item.qty * item.unitCost), 0);
  const poNumber = `OC-PROV-${new Date().getFullYear()}-${String(existingPosCount + 1).padStart(3, '0')}`;

  return {
    id: `po-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    companyId,
    poNumber,
    supplierName,
    status: 'emitida',
    items,
    totalAmount,
    notes: `Generación automática por stock crítico (${lowStockItems.length} ítems bajo mínimo).`,
    createdAt: new Date().toISOString().split('T')[0],
  };
}

export function receivePurchaseOrder(
  po: PurchaseOrderRecord,
  spareParts: SparePartItem[],
  userName: string
): {
  updatedParts: SparePartItem[];
  updatedPo: PurchaseOrderRecord;
  movements: SparePartMovement[];
} {
  const receivedDate = new Date().toISOString().split('T')[0];
  const nowIso = new Date().toISOString();
  const movements: SparePartMovement[] = [];

  const updatedParts = spareParts.map((part) => {
    const matchItem = po.items.find((i) => i.sparePartId === part.id);
    if (!matchItem) return part;
    const nextStock = part.quantity + matchItem.qty;
    movements.push({
      id: `mov-po-${po.id}-${part.id}-${Date.now()}-${movements.length}`,
      sparePartId: part.id,
      sku: part.sku,
      partName: part.name,
      type: 'entrada_oc',
      quantityDelta: matchItem.qty,
      resultingStock: nextStock,
      unitCost: part.unitCost,
      date: receivedDate,
      timestamp: nowIso,
      purchaseOrderNumber: po.poNumber,
      technicianName: userName,
      notes: `Ingreso a bodega desde ${po.poNumber} (${po.supplierName})`,
    });
    return {
      ...part,
      quantity: nextStock,
    };
  });

  const updatedPo: PurchaseOrderRecord = {
    ...po,
    status: 'recibida',
    receivedAt: receivedDate,
    receivedBy: userName,
  };

  return { updatedParts, updatedPo, movements };
}
