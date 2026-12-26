import React, { useMemo, useState } from 'react';
import { useToast } from './ToastStack';
import { ShowMoreButton } from './ShowMoreButton';
import {
  AlertCircle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardPlus,
  Pencil,
  Plus,
  Printer,
  ScanLine,
  Search,
  X,
} from 'lucide-react';
import type {
  AssetCategory,
  ClientAccount,
  CurtainTechnicalSpecs,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  WorkOrder,
} from '../types/logistics';
import {
  addDaysToIsoDate,
  computeMaintenanceStatus,
  getStoreAssetAlerts,
} from '../utils/logisticsEngine';
import { findPreventiveSchedulingCandidates } from '../utils/analyticsEngine';
import {
  formatCurtainSpecsSummary,
  resolveCategoryPhotoKey,
} from '../utils/montelecConfigEngine';
import {
  findActiveWorkOrderForAsset,
  matchAssetByQrCode,
  parseScannedQrCode,
} from '../utils/qrAssetEngine';
import { PHOTO_ASSETS, REFERENCE_DATE_ISO } from '../data/seedData';
import { BarcodeStrip, QrCodeMatrix } from './QrCodeMatrix';
import { SafeImage } from './SafeImage';
import { ClientLogoBadge } from './ClientLogoBadge';
import { QrCameraScanner } from './QrCameraScanner';
import { QrLabelPrintModal } from './QrLabelPrintModal';
import { OperationCategorySelect } from './OperationCategorySelect';

interface StoreAssetsViewProps {
  companyName?: string;
  customCategories?: string[];
  clients: ClientAccount[];
  sites: SiteLocation[];
  assets: SiteAsset[];
  workOrders?: WorkOrder[];
  fieldReports?: FieldExecutionRecord[];
  onLogAssetInspection: (
    assetId: string,
    technician: string,
    summary: string,
    result: 'Aprobado' | 'Con Observaciones' | 'Reparación Mayor'
  ) => void;
  onCreateOrderFromAsset: (asset: SiteAsset) => void;
  onBatchSchedulePreventives?: (onlyOverdue?: boolean) => { count: number; message: string };
  onOpenFieldExecutionForAsset?: (order: WorkOrder, asset: SiteAsset) => void;
  onRegisterAsset: (asset: SiteAsset) => void;
  onUpdateAsset?: (asset: SiteAsset) => void;
  onAddCustomCategory?: (
    label: string
  ) => { ok: boolean; category?: string; reason?: string };
}

function getPhotoByCategory(category?: string): string {
  return PHOTO_ASSETS[resolveCategoryPhotoKey(category)];
}

export const StoreAssetsView: React.FC<StoreAssetsViewProps> = ({
  companyName = 'VigiaOps',
  customCategories = [],
  clients,
  sites,
  assets,
  workOrders = [],
  fieldReports = [],
  onLogAssetInspection,
  onCreateOrderFromAsset,
  onBatchSchedulePreventives,
  onOpenFieldExecutionForAsset,
  onRegisterAsset,
  onUpdateAsset,
  onAddCustomCategory,
}) => {
  const [selectedClientId, setSelectedClientId] = useState<string>('ALL');
  const [selectedSiteId, setSelectedSiteId] = useState<string>('ALL');
  const [alertFilter, setAlertFilter] = useState<'Todos' | 'Alertas' | 'Vencido' | 'Próxima Revisión'>('Todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [printLabelIds, setPrintLabelIds] = useState<string[] | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [assetsVisibleCount, setAssetsVisibleCount] = useState(30);
  const [historyVisibleCount, setHistoryVisibleCount] = useState(20);
  const pushToast = useToast();

  // Inspection form
  const [inspTech, setInspTech] = useState('Alejandro Lozano');
  const [inspSummary, setInspSummary] = useState('');
  const [inspResult, setInspResult] = useState<'Aprobado' | 'Con Observaciones' | 'Reparación Mayor'>('Aprobado');
  const [inspError, setInspError] = useState<string | null>(null);

  // Inline Curtain Specs editor inside Asset Detail Modal
  const [editingSpecs, setEditingSpecs] = useState(false);
  const [editOpMode, setEditOpMode] = useState<'Automatizada' | 'Manual'>('Automatizada');
  const [editWidthMm, setEditWidthMm] = useState('');
  const [editHeightMm, setEditHeightMm] = useState('');
  const [editMotorType, setEditMotorType] = useState('');
  const [editMotorKg, setEditMotorKg] = useState('');
  const [editAxleType, setEditAxleType] = useState('');
  const [editSpringCount, setEditSpringCount] = useState('');
  const [editGuideProfile, setEditGuideProfile] = useState('');
  const [editSlatType, setEditSlatType] = useState('');

  // Register new asset form
  const prefersShutter = assets.some((a) => a.category === 'Cortina Metálica');
  const [newName, setNewName] = useState('');
  const [newSiteId, setNewSiteId] = useState(sites[0]?.id ?? '');
  const [newCat, setNewCat] = useState<AssetCategory>(
    prefersShutter ? 'Cortina Metálica' : 'Puerta de Emergencia'
  );
  const [newZone, setNewZone] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newInterval, setNewInterval] = useState('90');
  const [newCriticality, setNewCriticality] = useState<'Crítico' | 'Alto' | 'Estándar'>('Crítico');
  const [newOpMode, setNewOpMode] = useState<'Automatizada' | 'Manual'>('Automatizada');
  const [newWidthMm, setNewWidthMm] = useState('');
  const [newHeightMm, setNewHeightMm] = useState('');
  const [newMotorType, setNewMotorType] = useState('');
  const [newMotorKg, setNewMotorKg] = useState('');
  const [newAxleType, setNewAxleType] = useState('');
  const [newSpringCount, setNewSpringCount] = useState('');
  const [newGuideProfile, setNewGuideProfile] = useState('');
  const [newSlatType, setNewSlatType] = useState('');
  const [addError, setAddError] = useState<string | null>(null);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const siteMap = useMemo(() => {
    const map: Record<string, SiteLocation> = {};
    for (const s of sites) map[s.id] = s;
    return map;
  }, [sites]);

  const visibleSites = useMemo(
    () =>
      selectedClientId === 'ALL'
        ? sites
        : sites.filter((s) => s.clientId === selectedClientId),
    [sites, selectedClientId]
  );

  const enrichedAssets = useMemo(() => {
    return assets.map((asset) => ({
      asset,
      alert: computeMaintenanceStatus(asset.nextInspectionDate, REFERENCE_DATE_ISO),
    }));
  }, [assets]);

  const globalSummary = useMemo(
    () => getStoreAssetAlerts(assets, REFERENCE_DATE_ISO),
    [assets]
  );

  const unscheduledDueCount = useMemo(
    () =>
      findPreventiveSchedulingCandidates(
        assets,
        sites,
        workOrders,
        clients,
        REFERENCE_DATE_ISO
      ).length,
    [assets, sites, workOrders, clients]
  );

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedAssets
      .filter(({ asset, alert }) => {
        const site = siteMap[asset.siteId];
        if (selectedClientId !== 'ALL' && site?.clientId !== selectedClientId) return false;
        if (selectedSiteId !== 'ALL' && asset.siteId !== selectedSiteId) return false;
        if (alertFilter === 'Alertas' && alert.status === 'Al Día') return false;
        if (alertFilter === 'Vencido' && alert.status !== 'Vencido') return false;
        if (alertFilter === 'Próxima Revisión' && alert.status !== 'Próxima Revisión')
          return false;
        if (!q) return true;
        return (
          asset.name.toLowerCase().includes(q) ||
          asset.qrCode.toLowerCase().includes(q) ||
          asset.barcode.toLowerCase().includes(q) ||
          asset.zoneInsideStore.toLowerCase().includes(q) ||
          asset.category.toLowerCase().includes(q) ||
          formatCurtainSpecsSummary(asset.shutterSpecs).toLowerCase().includes(q) ||
          (site?.name.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => a.alert.daysRemaining - b.alert.daysRemaining);
  }, [enrichedAssets, selectedClientId, selectedSiteId, alertFilter, searchQuery, siteMap]);

  const selectedAssetObj = useMemo(
    () => enrichedAssets.find((e) => e.asset.id === selectedAssetId) ?? null,
    [enrichedAssets, selectedAssetId]
  );

  const startEditSpecs = (asset: SiteAsset) => {
    const s = asset.shutterSpecs;
    setEditOpMode(s?.operationMode ?? 'Automatizada');
    setEditWidthMm(s?.widthMm ? String(s.widthMm) : '');
    setEditHeightMm(s?.heightMm ? String(s.heightMm) : '');
    setEditMotorType(s?.motorType ?? '');
    setEditMotorKg(s?.motorCapacityKg ? String(s.motorCapacityKg) : '');
    setEditAxleType(s?.axleType ?? '');
    setEditSpringCount(s?.springCount !== undefined ? String(s.springCount) : '');
    setEditGuideProfile(s?.guideProfile ?? '');
    setEditSlatType(s?.slatType ?? '');
    setEditingSpecs(true);
  };

  const handleSaveEditedSpecs = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssetObj || !onUpdateAsset) return;
    const specs: CurtainTechnicalSpecs = {
      operationMode: editOpMode,
      widthMm: parseInt(editWidthMm, 10) || undefined,
      heightMm: parseInt(editHeightMm, 10) || undefined,
      motorType: editMotorType.trim() || undefined,
      motorCapacityKg: parseInt(editMotorKg, 10) || undefined,
      axleType: editAxleType.trim() || undefined,
      springCount: editSpringCount.trim() ? parseInt(editSpringCount, 10) : undefined,
      guideProfile: editGuideProfile.trim() || undefined,
      slatType: editSlatType.trim() || undefined,
    };
    onUpdateAsset({ ...selectedAssetObj.asset, shutterSpecs: specs });
    setEditingSpecs(false);
    pushToast(`Ficha técnica de ${selectedAssetObj.asset.name} actualizada correctamente.`);
  };

  const handleScanLookup = (codeRaw: string) => {
    const token = parseScannedQrCode(codeRaw);
    if (!token) {
      setScanError('Ingresa o escanea un código QR o código de barras.');
      return;
    }
    const found =
      matchAssetByQrCode(assets, token) ??
      assets.find((a) => a.barcode.toUpperCase() === token.toUpperCase()) ??
      null;
    if (!found) {
      setScanError(`No se encontró ningún equipo registrado con el código "${token}".`);
      return;
    }
    setShowScannerModal(false);
    setScanError(null);
    setSelectedAssetId(found.id);
    pushToast(`Etiqueta ${found.qrCode} reconocida: ${found.name}.`);
  };

  const handleInspectionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssetObj) return;
    if (!inspSummary.trim()) {
      setInspError('Describe el resultado de la inspección técnica realizada.');
      return;
    }
    onLogAssetInspection(
      selectedAssetObj.asset.id,
      inspTech.trim() || 'Técnico de Campo',
      inspSummary.trim(),
      inspResult
    );
    setInspSummary('');
    setInspError(null);
    pushToast(
      `Revisión registrada para ${selectedAssetObj.asset.qrCode}. Próxima revisión recalculada automáticamente.`
    );
  };

  const handleAddAssetSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newZone.trim() || !newSiteId) {
      setAddError('Completa el nombre del equipo, local comercial y ubicación interna.');
      return;
    }
    const intervalNum = Math.max(15, parseInt(newInterval, 10) || 90);
    const seq = String(assets.length + 1).padStart(3, '0');
    const prefix = newCat.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'E');
    const shutterSpecs: CurtainTechnicalSpecs | undefined =
      newCat === 'Cortina Metálica'
        ? {
            operationMode: newOpMode,
            widthMm: parseInt(newWidthMm, 10) || undefined,
            heightMm: parseInt(newHeightMm, 10) || undefined,
            motorType: newMotorType.trim() || undefined,
            motorCapacityKg: parseInt(newMotorKg, 10) || undefined,
            axleType: newAxleType.trim() || undefined,
            springCount: newSpringCount.trim() ? parseInt(newSpringCount, 10) : undefined,
            guideProfile: newGuideProfile.trim() || undefined,
            slatType: newSlatType.trim() || undefined,
          }
        : undefined;

    const created: SiteAsset = {
      id: `ast-${Date.now()}`,
      qrCode: `AST-${prefix}-${seq}`,
      barcode: `780100200${300 + assets.length + 1}`,
      siteId: newSiteId,
      name: newName.trim(),
      category: newCat,
      zoneInsideStore: newZone.trim(),
      brandModel: newBrand.trim() || (shutterSpecs ? `Cortina ${shutterSpecs.operationMode}` : 'Especificación estándar comercial'),
      serialNumber: `SN-${Date.now().toString().slice(-6)}`,
      shutterSpecs,
      inspectionIntervalDays: intervalNum,
      lastInspectionDate: REFERENCE_DATE_ISO,
      nextInspectionDate: addDaysToIsoDate(REFERENCE_DATE_ISO, intervalNum),
      criticality: newCriticality,
      photoUrl: getPhotoByCategory(newCat),
      history: [
        {
          id: `h-${Date.now()}`,
          date: REFERENCE_DATE_ISO,
          technician: 'Alta Digital QR',
          summary: 'Registro inicial e instalación de etiqueta QR/código de barras.',
          result: 'Aprobado',
        },
      ],
    };
    onRegisterAsset(created);
    setShowAddModal(false);
    setNewName('');
    setNewZone('');
    setNewBrand('');
    setNewWidthMm('');
    setNewHeightMm('');
    setNewMotorType('');
    setNewMotorKg('');
    setNewAxleType('');
    setNewSpringCount('');
    setNewGuideProfile('');
    setNewSlatType('');
    setAddError(null);
    pushToast(`Equipo ${created.qrCode} registrado en ${siteMap[newSiteId]?.name}.`);
  };

  return (
    <div className="space-y-6">
      {/* Automatic Maintenance Alert Strip */}
      <section aria-label="Resumen de alertas de mantenimiento preventivo" className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white border border-red-200 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-red-700">Revisión vencida</span>
            <AlertCircle className="w-4 h-4 text-red-600" aria-hidden="true" />
          </div>
          <p className="text-3xl font-bold text-red-700 mt-1 tabular-nums">{globalSummary.overdue}</p>
          <p className="text-xs text-slate-500 mt-1">
            Equipos que superaron su fecha límite técnica
          </p>
        </div>

        <div className="bg-white border border-amber-200 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-800">Próxima revisión (≤ 15 días)</span>
            <CalendarClock className="w-4 h-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="text-3xl font-bold text-amber-700 mt-1 tabular-nums">{globalSummary.upcoming}</p>
          <p className="text-xs text-slate-500 mt-1">
            Alertas preventivas programables antes de fallo
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-700">Operativos al día</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-1 tabular-nums">{globalSummary.ok}</p>
          <p className="text-xs text-slate-500 mt-1">
            Inspección vigente dentro de ciclo normativo
          </p>
        </div>
      </section>

      {/* Store Selector Strip (Which equipment inside each store needs maintenance?) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Equipos críticos por tienda y seguimiento QR / Código de barras
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Selecciona un local para identificar exactamente qué puerta, cortina, aire acondicionado o tablero requiere mantenimiento.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onBatchSchedulePreventives && unscheduledDueCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  const res = onBatchSchedulePreventives(false);
                  pushToast(res.message);
                }}
                className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <CalendarClock className="w-4 h-4" aria-hidden="true" />
                Programar preventivos ({unscheduledDueCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setScanError(null);
                setShowScannerModal(true);
              }}
              className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ScanLine className="w-4 h-4" aria-hidden="true" />
              Escanear QR
            </button>
            <button
              type="button"
              disabled={filteredAssets.length === 0}
              onClick={() => setPrintLabelIds(filteredAssets.map((e) => e.asset.id))}
              className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4 text-slate-600" aria-hidden="true" />
              Imprimir etiquetas QR ({filteredAssets.length})
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Registrar equipo
            </button>
          </div>
        </div>

        {/* Client Account Filter Strip */}
        {clients.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setSelectedClientId('ALL');
                setSelectedSiteId('ALL');
              }}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                selectedClientId === 'ALL'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Todos los mandantes ({clients.length})
            </button>
            {clients.map((client) => {
              const active = selectedClientId === client.id;
              return (
                <button
                  key={client.id}
                  type="button"
                  onClick={() => {
                    setSelectedClientId(client.id);
                    setSelectedSiteId('ALL');
                  }}
                  className={`min-h-[38px] px-2.5 py-1 rounded-xl text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <ClientLogoBadge
                    name={client.name}
                    code={client.code}
                    logoUrl={client.logoUrl}
                    accentColor={client.accentColor}
                    size="sm"
                  />
                  <span>{client.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Interactive Store Selector Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <button
            type="button"
            onClick={() => setSelectedSiteId('ALL')}
            className={`text-left p-3.5 rounded-xl border transition-colors min-h-[76px] ${
              selectedSiteId === 'ALL'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-slate-300'
            }`}
          >
            <p className="text-xs font-semibold">
              {selectedClientId === 'ALL' ? 'Todos los locales' : 'Todas las sucursales'}
            </p>
            <p
              className={`text-xs mt-1 tabular-nums ${
                selectedSiteId === 'ALL' ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {visibleSites.length} {visibleSites.length === 1 ? 'sucursal' : 'sucursales'} ·{' '}
              {filteredAssets.length} equipos
            </p>
          </button>

          {visibleSites.map((site) => {
            const siteAssets = assets.filter((a) => a.siteId === site.id);
            const alerts = getStoreAssetAlerts(siteAssets, REFERENCE_DATE_ISO);
            const active = selectedSiteId === site.id;
            return (
              <button
                key={site.id}
                type="button"
                onClick={() => setSelectedSiteId(site.id)}
                className={`text-left p-3.5 rounded-xl border transition-colors min-h-[76px] ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold truncate">{site.name}</span>
                  <Building2
                    className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-slate-300' : 'text-slate-400'}`}
                    aria-hidden="true"
                  />
                </div>
                <p
                  className={`text-xs mt-1 tabular-nums ${
                    active
                      ? 'text-slate-300'
                      : siteAssets.length === 0
                      ? 'text-amber-700 font-medium'
                      : alerts.overdue > 0
                      ? 'text-red-700 font-medium'
                      : alerts.upcoming > 0
                      ? 'text-amber-700 font-medium'
                      : 'text-slate-500'
                  }`}
                >
                  {siteAssets.length === 0
                    ? '0 equipos · Alta en 1ra visita'
                    : `${siteAssets.length} ${siteAssets.length === 1 ? 'equipo' : 'equipos'} · ${
                        alerts.overdue > 0
                          ? `${alerts.overdue} vencido${alerts.overdue > 1 ? 's' : ''}`
                          : alerts.upcoming > 0
                          ? `${alerts.upcoming} próximo${alerts.upcoming > 1 ? 's' : ''}`
                          : 'Al día'
                      }`}
                </p>
              </button>
            );
          })}
        </div>

        {/* Search & Alert Status Tabs */}
        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por QR, código de barras, zona interna, cortina, HVAC, puerta..."
              aria-label="Buscar equipos en tiendas"
              className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
            {(['Todos', 'Alertas', 'Vencido', 'Próxima Revisión'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setAlertFilter(f)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  alertFilter === f
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Equipment List Grid */}
      {filteredAssets.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-sm font-medium text-slate-700">
            No se encontraron equipos con los filtros aplicados.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAssets.slice(0, assetsVisibleCount).map(({ asset, alert }) => {
            const site = siteMap[asset.siteId];
            const statusTextClass =
              alert.status === 'Vencido'
                ? 'text-red-700'
                : alert.status === 'Próxima Revisión'
                ? 'text-amber-700'
                : 'text-emerald-700';

            const timingLabel =
              alert.daysRemaining < 0
                ? `Vencido hace ${Math.abs(alert.daysRemaining)} días`
                : alert.daysRemaining === 0
                ? 'Vence hoy'
                : `Próxima revisión en ${alert.daysRemaining} días`;

            return (
              <article
                key={asset.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex gap-4">
                  <div className="shrink-0 flex flex-col items-center gap-1.5">
                    <QrCodeMatrix value={asset.qrCode} size={74} />
                    <span className="font-mono text-xs font-semibold text-slate-700">
                      {asset.qrCode}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className={`font-semibold ${statusTextClass}`}>{alert.status}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums font-medium text-slate-700">{timingLabel}</span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900 mt-1 leading-snug">
                      {asset.name}
                    </h3>

                    <p className="text-xs font-medium text-slate-800 mt-1">
                      {site?.clientId && clientMap.get(site.clientId)
                        ? `${clientMap.get(site.clientId)?.name} · `
                        : ''}
                      {site?.name} · {asset.category}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Ubicación en tienda: {asset.zoneInsideStore}
                    </p>
                    {asset.shutterSpecs && (
                      <p className="text-xs font-medium text-blue-800 mt-1 font-mono">
                        {formatCurtainSpecsSummary(asset.shutterSpecs)}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-2 font-mono tabular-nums">
                      <span>Últ. rev: {asset.lastInspectionDate}</span>
                      <span aria-hidden="true">/</span>
                      <span>Próx. rev: {asset.nextInspectionDate}</span>
                      <span aria-hidden="true">/</span>
                      <span>EAN: {asset.barcode}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <span className="text-xs text-slate-500">
                    Criticidad: <strong className="text-slate-800">{asset.criticality}</strong> ·
                    Ciclo {asset.inspectionIntervalDays}d
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onCreateOrderFromAsset(asset);
                        pushToast(
                          `Orden preventiva creada para ${asset.name} (${site?.name}). Disponible en Operaciones.`
                        );
                      }}
                      className="min-h-[40px] px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <ClipboardPlus className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                      Crear orden
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAssetId(asset.id);
                        setEditingSpecs(false);
                        setInspSummary('');
                        setInspError(null);
                      }}
                      className="min-h-[40px] px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-xl whitespace-nowrap"
                    >
                      Ficha y revisión
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        <ShowMoreButton
          remaining={filteredAssets.length - assetsVisibleCount}
          label="Mostrar más equipos"
          onClick={() => setAssetsVisibleCount((prev) => prev + 30)}
        />
        </div>
      )}

      {/* Asset Detail + Inspection Logging Modal */}
      {selectedAssetObj && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="asset-detail-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-2xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-semibold text-blue-700">
                  {selectedAssetObj.asset.qrCode} · {siteMap[selectedAssetObj.asset.siteId]?.name}
                </p>
                <h2 id="asset-detail-title" className="text-lg font-bold text-slate-900 mt-0.5">
                  {selectedAssetObj.asset.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAssetId(null)}
                aria-label="Cerrar ficha de equipo"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 text-slate-600 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <SafeImage
                  src={selectedAssetObj.asset.photoUrl}
                  alt={selectedAssetObj.asset.name}
                  className="w-full h-44 object-cover rounded-xl border border-slate-200"
                />
                <div className="flex flex-col justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <QrCodeMatrix value={selectedAssetObj.asset.qrCode} size={86} />
                    <div className="text-xs space-y-1">
                      <p className="font-semibold text-slate-900">Etiqueta QR escaneable</p>
                      <p className="text-slate-600">
                        Zona: {selectedAssetObj.asset.zoneInsideStore}
                      </p>
                      <p className="text-slate-500">Modelo: {selectedAssetObj.asset.brandModel}</p>
                      <p className="font-mono text-slate-500">
                        S/N: {selectedAssetObj.asset.serialNumber}
                      </p>
                      <button
                        type="button"
                        onClick={() => setPrintLabelIds([selectedAssetObj.asset.id])}
                        className="mt-1 inline-flex items-center gap-1.5 text-blue-700 hover:text-blue-800 font-semibold cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        Imprimir etiqueta QR
                      </button>
                    </div>
                  </div>
                  {(() => {
                    const activeOrder = findActiveWorkOrderForAsset(
                      workOrders,
                      selectedAssetObj.asset
                    );
                    if (!activeOrder || !onOpenFieldExecutionForAsset) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          const targetAsset = selectedAssetObj.asset;
                          setSelectedAssetId(null);
                          onOpenFieldExecutionForAsset(activeOrder, targetAsset);
                        }}
                        className="w-full min-h-[42px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                        Abrir Planilla de esta cortina ({activeOrder.code})
                      </button>
                    );
                  })()}
                  <BarcodeStrip value={selectedAssetObj.asset.barcode} className="w-full" />
                </div>
              </div>

              {/* Structured Curtain Technical Specs Card + Inline Editor */}
              {selectedAssetObj.asset.category === 'Cortina Metálica' && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      Ficha técnica de cortina metálica
                    </h3>
                    {onUpdateAsset && !editingSpecs && (
                      <button
                        type="button"
                        onClick={() => startEditSpecs(selectedAssetObj.asset)}
                        className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        Editar ficha
                      </button>
                    )}
                  </div>

                  {editingSpecs ? (
                    <form onSubmit={handleSaveEditedSpecs} className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Modalidad</span>
                          <select
                            value={editOpMode}
                            onChange={(e) =>
                              setEditOpMode(e.target.value as 'Automatizada' | 'Manual')
                            }
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                          >
                            <option value="Automatizada">Automatizada</option>
                            <option value="Manual">Manual</option>
                          </select>
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Ancho (mm)</span>
                          <input
                            type="number"
                            value={editWidthMm}
                            onChange={(e) => setEditWidthMm(e.target.value)}
                            placeholder="Ej. 10000"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Alto (mm)</span>
                          <input
                            type="number"
                            value={editHeightMm}
                            onChange={(e) => setEditHeightMm(e.target.value)}
                            placeholder="Ej. 4300"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Tipo de motor</span>
                          <input
                            type="text"
                            value={editMotorType}
                            onChange={(e) => setEditMotorType(e.target.value)}
                            placeholder="Ej. Motor Lateral"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Capacidad (kg)</span>
                          <input
                            type="number"
                            value={editMotorKg}
                            onChange={(e) => setEditMotorKg(e.target.value)}
                            placeholder="Ej. 1000"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">N° resortes</span>
                          <input
                            type="number"
                            value={editSpringCount}
                            onChange={(e) => setEditSpringCount(e.target.value)}
                            placeholder="Ej. 4"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Tipo de eje</span>
                          <input
                            type="text"
                            value={editAxleType}
                            onChange={(e) => setEditAxleType(e.target.value)}
                            placeholder="Eje tubular / Octógono"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Perfil guías</span>
                          <input
                            type="text"
                            value={editGuideProfile}
                            onChange={(e) => setEditGuideProfile(e.target.value)}
                            placeholder="Ej. U 75x45 Ángulo 5mm"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                          />
                        </label>
                        <label className="block space-y-1">
                          <span className="font-medium text-slate-700">Tipo lámina</span>
                          <input
                            type="text"
                            value={editSlatType}
                            onChange={(e) => setEditSlatType(e.target.value)}
                            placeholder="Microperforada / Ciegalisa"
                            className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                          />
                        </label>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingSpecs(false)}
                          className="min-h-[36px] px-3 py-1 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-lg"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="min-h-[36px] px-3.5 py-1 bg-slate-900 text-white text-xs font-semibold rounded-lg"
                        >
                          Guardar ficha
                        </button>
                      </div>
                    </form>
                  ) : selectedAssetObj.asset.shutterSpecs ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <span className="block text-xs text-slate-500">Modalidad</span>
                        <span className="font-semibold text-slate-900">
                          {selectedAssetObj.asset.shutterSpecs.operationMode}
                        </span>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <span className="block text-xs text-slate-500">Medidas (mm)</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {selectedAssetObj.asset.shutterSpecs.widthMm &&
                          selectedAssetObj.asset.shutterSpecs.heightMm
                            ? `${selectedAssetObj.asset.shutterSpecs.widthMm} x ${selectedAssetObj.asset.shutterSpecs.heightMm}`
                            : 'Por levantar'}
                        </span>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <span className="block text-xs text-slate-500">Motor / Capacidad</span>
                        <span className="font-semibold text-slate-900">
                          {selectedAssetObj.asset.shutterSpecs.motorType || '—'}
                          {selectedAssetObj.asset.shutterSpecs.motorCapacityKg
                            ? ` (${selectedAssetObj.asset.shutterSpecs.motorCapacityKg} kg)`
                            : ''}
                        </span>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <span className="block text-xs text-slate-500">Eje / Resortes</span>
                        <span className="font-semibold text-slate-900">
                          {selectedAssetObj.asset.shutterSpecs.axleType || '—'}
                          {selectedAssetObj.asset.shutterSpecs.springCount
                            ? ` · ${selectedAssetObj.asset.shutterSpecs.springCount} resortes`
                            : ''}
                        </span>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <span className="block text-xs text-slate-500">Perfil guías</span>
                        <span className="font-semibold text-slate-900">
                          {selectedAssetObj.asset.shutterSpecs.guideProfile || '—'}
                        </span>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <span className="block text-xs text-slate-500">Tipo de lámina</span>
                        <span className="font-semibold text-slate-900">
                          {selectedAssetObj.asset.shutterSpecs.slatType || '—'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Sin medidas ni especificaciones registradas aún. Pulsa &quot;Editar ficha&quot; para completar el levantamiento técnico.
                    </p>
                  )}
                </div>
              )}

              {/* Log Technical Inspection Form */}
              <form
                onSubmit={handleInspectionSubmit}
                className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3"
              >
                <h3 className="text-sm font-bold text-slate-900">
                  Registrar revisión técnica completada
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">Técnico responsable</span>
                    <input
                      type="text"
                      value={inspTech}
                      onChange={(e) => setInspTech(e.target.value)}
                      className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-slate-700">Dictamen técnico</span>
                    <select
                      value={inspResult}
                      onChange={(e) =>
                        setInspResult(
                          e.target.value as 'Aprobado' | 'Con Observaciones' | 'Reparación Mayor'
                        )
                      }
                      className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                    >
                      <option value="Aprobado">Aprobado — Operativo</option>
                      <option value="Con Observaciones">Con observaciones menores</option>
                      <option value="Reparación Mayor">Requiere reparación mayor</option>
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="text-xs font-medium text-slate-700">
                    Detalle de tareas realizadas *
                  </span>
                  <input
                    type="text"
                    value={inspSummary}
                    onChange={(e) => setInspSummary(e.target.value)}
                    placeholder="Ej. Prueba de apertura antipánico, ajuste de bisagra y lubricación"
                    className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                  />
                </label>

                {inspError && <p className="text-xs text-red-700">{inspError}</p>}

                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium rounded-xl"
                >
                  Confirmar inspección y actualizar próximo vencimiento
                </button>
              </form>

              {/* History */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2">
                  Historial de mantenimientos ({selectedAssetObj.asset.history.length})
                </h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {selectedAssetObj.asset.history.slice(0, historyVisibleCount).map((entry) => (
                    <div key={entry.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">{entry.date}</span>
                        <span
                          className={`font-semibold ${
                            entry.result === 'Reparación Mayor'
                              ? 'text-red-700'
                              : entry.result === 'Con Observaciones'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {entry.result}
                        </span>
                      </div>
                      <p className="text-slate-700">{entry.summary}</p>
                      <p className="text-slate-500">Técnico: {entry.technician}</p>
                    </div>
                  ))}
                </div>
                <ShowMoreButton
                  remaining={selectedAssetObj.asset.history.length - historyVisibleCount}
                  label="Mostrar más registros"
                  onClick={() => setHistoryVisibleCount((prev) => prev + 20)}
                />
              </div>

              {/* Linked Field Reports Timeline (QR Traceability) */}
              {(() => {
                const matchedReports = fieldReports
                  .filter((rep) => {
                    const hasSheet = (rep.sheets ?? []).some(
                      (sh) => sh.assetId === selectedAssetObj.asset.id
                    );
                    if (hasSheet) return true;
                    const linkedOrder = workOrders.find((wo) => wo.id === rep.workOrderId);
                    return linkedOrder?.assetId === selectedAssetObj.asset.id;
                  })
                  .sort((a, b) => b.executionDate.localeCompare(a.executionDate));
                if (matchedReports.length === 0) return null;
                return (
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2">
                      Informes de terreno vinculados ({matchedReports.length})
                    </h3>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                      {matchedReports.slice(0, 12).map((rep) => {
                        let photosCount = rep.stagePhotos?.length ?? 0;
                        let badCount = 0;
                        for (const sh of rep.sheets ?? []) {
                          for (const it of sh.items ?? []) {
                            if (it.photoDataUrl) photosCount += 1;
                            if (it.status === 'X' || it.doorScale === 'MALO' || it.yesNo === 'NO') {
                              badCount += 1;
                            }
                          }
                        }
                        const reviewLabel =
                          rep.officeReview?.status ?? (rep.status === 'Cerrado Técnico' ? 'Pendiente Revisión' : rep.status);
                        return (
                          <div key={rep.id} className="p-3 text-xs space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                OT N° {rep.otFolio} · {rep.executionDate}
                              </span>
                              <span
                                className={`font-semibold ${
                                  reviewLabel === 'Aprobado Oficina'
                                    ? 'text-emerald-700'
                                    : reviewLabel === 'Observado'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {reviewLabel}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600">
                              <span>{photosCount} fotos de respaldo</span>
                              <span className={badCount > 0 ? 'text-red-700 font-medium' : ''}>
                                {badCount > 0 ? `${badCount} hallazgos críticos` : 'Sin fallas críticas'}
                              </span>
                            </div>
                            {rep.recommendations && (
                              <p className="text-slate-500 line-clamp-2">{rep.recommendations}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Real Camera + Photo + Manual QR Scanner Modal */}
      {showScannerModal && (
        <QrCameraScanner
          title="Escanear etiqueta QR de cortina o equipo"
          subtitle="Abre al instante la ficha técnica permanente o salta directo a su planilla de mantención."
          placeholder="Ej. QR-ACM-E643-01"
          errorMessage={scanError}
          onClearError={() => setScanError(null)}
          onDetected={handleScanLookup}
          onClose={() => {
            setShowScannerModal(false);
            setScanError(null);
          }}
          quickOptions={enrichedAssets.slice(0, 8).map(({ asset }) => ({
            code: asset.qrCode,
            label: asset.name,
            sublabel: siteMap[asset.siteId]?.name,
          }))}
        />
      )}

      {/* Printable Adhesive QR Labels Modal */}
      {printLabelIds && (
        <QrLabelPrintModal
          companyName={companyName}
          assets={assets}
          sites={sites}
          clients={clients}
          initialSelectedIds={printLabelIds}
          onClose={() => setPrintLabelIds(null)}
        />
      )}

      {/* Register New Store Equipment Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-asset-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-lg max-h-[90vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="add-asset-title" className="text-lg font-bold text-slate-900">
                Registrar equipo con etiqueta QR
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Cerrar registro de equipo"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddAssetSubmit} className="p-5 overflow-y-auto space-y-4">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Nombre del equipo *</span>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Cortina metálica bodega posterior"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Local / Tienda *</span>
                  <select
                    value={newSiteId}
                    onChange={(e) => setNewSiteId(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <OperationCategorySelect
                  label="Operación / Categoría"
                  value={newCat}
                  onChange={setNewCat}
                  customCategories={customCategories}
                  onAddCustomCategory={onAddCustomCategory}
                  selectClassName="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900"
                />
              </div>

              <label className="block">
                <span className="text-xs font-semibold text-slate-700">
                  Ubicación exacta dentro de la tienda *
                </span>
                <input
                  type="text"
                  required
                  value={newZone}
                  onChange={(e) => setNewZone(e.target.value)}
                  placeholder="Ej. Nivel 1 · Pasillo de salida trasera"
                  className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Marca / Modelo</span>
                  <input
                    type="text"
                    value={newBrand}
                    onChange={(e) => setNewBrand(e.target.value)}
                    placeholder="Ej. Dorma / Trane"
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Ciclo (días)</span>
                  <input
                    type="number"
                    min={15}
                    max={365}
                    value={newInterval}
                    onChange={(e) => setNewInterval(e.target.value)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Criticidad</span>
                  <select
                    value={newCriticality}
                    onChange={(e) =>
                      setNewCriticality(e.target.value as 'Crítico' | 'Alto' | 'Estándar')
                    }
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="Crítico">Crítico</option>
                    <option value="Alto">Alto</option>
                    <option value="Estándar">Estándar</option>
                  </select>
                </label>
              </div>

              {newCat === 'Cortina Metálica' && (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <p className="text-xs font-bold text-slate-900">
                    Ficha técnica de cortina (medidas mm, motor, guías y eje)
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Modalidad</span>
                      <select
                        value={newOpMode}
                        onChange={(e) =>
                          setNewOpMode(e.target.value as 'Automatizada' | 'Manual')
                        }
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                      >
                        <option value="Automatizada">Automatizada</option>
                        <option value="Manual">Manual</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Ancho (mm)</span>
                      <input
                        type="number"
                        value={newWidthMm}
                        onChange={(e) => setNewWidthMm(e.target.value)}
                        placeholder="Ej. 6000"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Alto (mm)</span>
                      <input
                        type="number"
                        value={newHeightMm}
                        onChange={(e) => setNewHeightMm(e.target.value)}
                        placeholder="Ej. 3800"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Tipo de motor</span>
                      <input
                        type="text"
                        value={newMotorType}
                        onChange={(e) => setNewMotorType(e.target.value)}
                        placeholder="Ej. Motor Lateral"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Capacidad (kg)</span>
                      <input
                        type="number"
                        value={newMotorKg}
                        onChange={(e) => setNewMotorKg(e.target.value)}
                        placeholder="Ej. 1000"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">N° resortes</span>
                      <input
                        type="number"
                        value={newSpringCount}
                        onChange={(e) => setNewSpringCount(e.target.value)}
                        placeholder="Ej. 4"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-mono"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Tipo de eje</span>
                      <input
                        type="text"
                        value={newAxleType}
                        onChange={(e) => setNewAxleType(e.target.value)}
                        placeholder="Eje tubular / Octógono"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Perfil guías</span>
                      <input
                        type="text"
                        value={newGuideProfile}
                        onChange={(e) => setNewGuideProfile(e.target.value)}
                        placeholder="U 75x45 Ángulo 5mm"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-medium text-slate-700">Tipo lámina</span>
                      <input
                        type="text"
                        value={newSlatType}
                        onChange={(e) => setNewSlatType(e.target.value)}
                        placeholder="Microperforada / Ciega"
                        className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                      />
                    </label>
                  </div>
                </div>
              )}

              {addError && <p className="text-xs text-red-700">{addError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl"
                >
                  Generar QR y guardar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
