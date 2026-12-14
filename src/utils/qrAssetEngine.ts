import type {
  ClientAccount,
  SiteAsset,
  SiteLocation,
  WorkOrder,
  WorkshopTool,
} from '../types/logistics';
import { formatCurtainSpecsSummary } from './montelecConfigEngine.ts';

export interface PrintableQrLabel {
  assetId: string;
  qrCode: string;
  qrPayload: string;
  companyName: string;
  clientName: string;
  clientCode?: string;
  clientAccentColor?: string;
  siteName: string;
  storeCode?: string;
  assetName: string;
  category: string;
  zoneInsideStore: string;
  specsLine: string;
  dimensionsLabel: string;
  motorLabel: string;
}

/**
 * Normalizes a scanned QR string into a clean lookup token.
 * Supports:
 *  - Canonical VigiaOps payloads: `VIGIA:ASSET:QR-ACM-E643-01` or `VIGIA:TOOL:TL-001`
 *  - URLs with `?qr=<code>` or `?asset=<code>`
 *  - Raw QR codes: `QR-ACM-E643-01`, `EQ-101`, etc.
 */
export function parseScannedQrCode(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';

  const upper = trimmed.toUpperCase();
  if (upper.startsWith('VIGIA:ASSET:')) {
    return trimmed.slice('VIGIA:ASSET:'.length).trim();
  }
  if (upper.startsWith('VIGIA:TOOL:')) {
    return trimmed.slice('VIGIA:TOOL:'.length).trim();
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const fromQuery =
        parsed.searchParams.get('qr') ??
        parsed.searchParams.get('asset') ??
        parsed.searchParams.get('code');
      if (fromQuery?.trim()) return fromQuery.trim();
      const lastSeg = parsed.pathname.split('/').filter(Boolean).pop();
      if (lastSeg) return decodeURIComponent(lastSeg).trim();
    } catch {
      // Fall through to raw token
    }
  }

  return trimmed;
}

/**
 * Generates the canonical QR payload encoded into printed VigiaOps stickers.
 * Keeps payloads concise so printed QR labels stay low-density and fast to scan in dim loading bays.
 */
export function buildAssetQrPayload(qrCode: string): string {
  const clean = (qrCode ?? '').trim();
  if (!clean) return 'VIGIA:ASSET:UNKNOWN';
  return clean.toUpperCase().startsWith('VIGIA:') ? clean : clean;
}

export function matchAssetByQrCode(
  assets: SiteAsset[],
  rawScan: string
): SiteAsset | null {
  const token = parseScannedQrCode(rawScan).toLowerCase();
  if (!token) return null;

  // 1. Exact qrCode match
  const exactQr = assets.find((a) => a.qrCode.trim().toLowerCase() === token);
  if (exactQr) return exactQr;

  // 2. Exact asset id match
  const exactId = assets.find((a) => a.id.trim().toLowerCase() === token);
  if (exactId) return exactId;

  // 3. Partial unique suffix/substring match (e.g. typing "E643-01")
  const partialMatches = assets.filter(
    (a) =>
      a.qrCode.toLowerCase().includes(token) ||
      a.name.toLowerCase().includes(token)
  );
  if (partialMatches.length === 1) return partialMatches[0];

  return null;
}

export function matchToolByQrCode(
  tools: WorkshopTool[],
  rawScan: string
): WorkshopTool | null {
  const token = parseScannedQrCode(rawScan).toLowerCase();
  if (!token) return null;

  const exactQr = tools.find((t) => t.qrCode.trim().toLowerCase() === token);
  if (exactQr) return exactQr;

  const exactId = tools.find((t) => t.id.trim().toLowerCase() === token);
  if (exactId) return exactId;

  const partial = tools.filter(
    (t) =>
      t.qrCode.toLowerCase().includes(token) ||
      t.name.toLowerCase().includes(token)
  );
  if (partial.length === 1) return partial[0];

  return null;
}

const ORDER_STATUS_PRIORITY: Record<WorkOrder['status'], number> = {
  'En Sitio': 0,
  'En Camino': 1,
  Pendiente: 2,
  Completada: 3,
};

/**
 * Finds the best active WorkOrder for a scanned asset so a technician can jump
 * directly into its 22-point Planilla / OT without searching manually.
 * Prioritizes active orders targeting this exact asset first, then active orders at the same branch.
 */
export function findActiveWorkOrderForAsset(
  workOrders: WorkOrder[],
  asset: SiteAsset
): WorkOrder | null {
  const activeOrders = workOrders.filter((wo) => wo.status !== 'Completada');
  if (activeOrders.length === 0) return null;

  const exactAssetOrders = activeOrders
    .filter((wo) => wo.assetId === asset.id)
    .sort((a, b) => ORDER_STATUS_PRIORITY[a.status] - ORDER_STATUS_PRIORITY[b.status]);
  if (exactAssetOrders.length > 0) return exactAssetOrders[0];

  const sameSiteOrders = activeOrders
    .filter((wo) => wo.siteId === asset.siteId)
    .sort((a, b) => ORDER_STATUS_PRIORITY[a.status] - ORDER_STATUS_PRIORITY[b.status]);
  if (sameSiteOrders.length > 0) return sameSiteOrders[0];

  return null;
}

/**
 * Builds structured print-ready label cards for adhesive QR stickers on metal shutters & site assets.
 */
export function buildPrintableQrLabels(
  assets: SiteAsset[],
  sites: SiteLocation[],
  clients: ClientAccount[],
  companyName: string
): PrintableQrLabel[] {
  const siteMap = new Map(sites.map((s) => [s.id, s]));
  const clientMap = new Map(clients.map((c) => [c.id, c]));

  return assets.map((asset) => {
    const site = siteMap.get(asset.siteId);
    const client = site?.clientId ? clientMap.get(site.clientId) : undefined;
    const specs = asset.shutterSpecs;
    const dimensionsLabel =
      specs?.widthMm && specs?.heightMm
        ? `${specs.widthMm} × ${specs.heightMm} mm`
        : asset.category === 'Cortina Metálica'
        ? 'Medidas por relevar'
        : asset.serialNumber
        ? `S/N ${asset.serialNumber}`
        : '';
    const motorLabel = specs
      ? specs.operationMode === 'Manual'
        ? 'Operación Manual'
        : [
            specs.motorType || 'Automatizada',
            specs.motorCapacityKg ? `${specs.motorCapacityKg} kg` : '',
          ]
            .filter(Boolean)
            .join(' · ')
      : asset.brandModel;

    return {
      assetId: asset.id,
      qrCode: asset.qrCode,
      qrPayload: buildAssetQrPayload(asset.qrCode),
      companyName,
      clientName: client?.name ?? site?.name ?? companyName,
      clientCode: client?.code,
      clientAccentColor: client?.accentColor,
      siteName: site?.name ?? 'Sucursal sin asignar',
      storeCode: site?.storeCode,
      assetName: asset.name,
      category: asset.category,
      zoneInsideStore: asset.zoneInsideStore,
      specsLine: specs ? formatCurtainSpecsSummary(specs) : asset.brandModel,
      dimensionsLabel,
      motorLabel,
    };
  });
}
