import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Barcode,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardPlus,
  Plus,
  QrCode,
  ScanLine,
  Search,
  X,
} from 'lucide-react';
import type { AssetCategory, SiteAsset, SiteLocation } from '../types/logistics';
import {
  addDaysToIsoDate,
  computeMaintenanceStatus,
  getStoreAssetAlerts,
} from '../utils/logisticsEngine';
import { PHOTO_ASSETS, REFERENCE_DATE_ISO } from '../data/seedData';
import { BarcodeStrip, QrCodeMatrix } from './QrCodeMatrix';
import { SafeImage } from './SafeImage';

interface StoreAssetsViewProps {
  sites: SiteLocation[];
  assets: SiteAsset[];
  onLogAssetInspection: (
    assetId: string,
    technician: string,
    summary: string,
    result: 'Aprobado' | 'Con Observaciones' | 'Reparación Mayor'
  ) => void;
  onCreateOrderFromAsset: (asset: SiteAsset) => void;
  onRegisterAsset: (asset: SiteAsset) => void;
}

const CATEGORIES: AssetCategory[] = [
  'Puerta de Emergencia',
  'Cortina Metálica',
  'Aire Acondicionado',
  'Sistema Eléctrico',
  'Puerta de Seguridad',
  'Iluminación',
];

const PHOTO_BY_CAT: Record<AssetCategory, string> = {
  'Puerta de Emergencia': PHOTO_ASSETS.emergencyDoor,
  'Puerta de Seguridad': PHOTO_ASSETS.emergencyDoor,
  'Cortina Metálica': PHOTO_ASSETS.metalShutter,
  'Aire Acondicionado': PHOTO_ASSETS.hvacUnit,
  'Sistema Eléctrico': PHOTO_ASSETS.electricalPanel,
  Iluminación: PHOTO_ASSETS.electricalPanel,
};

export const StoreAssetsView: React.FC<StoreAssetsViewProps> = ({
  sites,
  assets,
  onLogAssetInspection,
  onCreateOrderFromAsset,
  onRegisterAsset,
}) => {
  const [selectedSiteId, setSelectedSiteId] = useState<string>('ALL');
  const [alertFilter, setAlertFilter] = useState<'Todos' | 'Alertas' | 'Vencido' | 'Próxima Revisión'>('Todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [scanInput, setScanInput] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Inspection form
  const [inspTech, setInspTech] = useState('Diego Morales');
  const [inspSummary, setInspSummary] = useState('');
  const [inspResult, setInspResult] = useState<'Aprobado' | 'Con Observaciones' | 'Reparación Mayor'>('Aprobado');
  const [inspError, setInspError] = useState<string | null>(null);

  // Register new asset form
  const [newName, setNewName] = useState('');
  const [newSiteId, setNewSiteId] = useState(sites[0]?.id ?? '');
  const [newCat, setNewCat] = useState<AssetCategory>('Puerta de Emergencia');
  const [newZone, setNewZone] = useState('');
  const [newBrand, setNewBrand] = useState('');
  const [newInterval, setNewInterval] = useState('90');
  const [newCriticality, setNewCriticality] = useState<'Crítico' | 'Alto' | 'Estándar'>('Crítico');
  const [addError, setAddError] = useState<string | null>(null);

  const siteMap = useMemo(() => {
    const map: Record<string, SiteLocation> = {};
    for (const s of sites) map[s.id] = s;
    return map;
  }, [sites]);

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

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedAssets
      .filter(({ asset, alert }) => {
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
          (siteMap[asset.siteId]?.name.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => a.alert.daysRemaining - b.alert.daysRemaining);
  }, [enrichedAssets, selectedSiteId, alertFilter, searchQuery, siteMap]);

  const selectedAssetObj = useMemo(
    () => enrichedAssets.find((e) => e.asset.id === selectedAssetId) ?? null,
    [enrichedAssets, selectedAssetId]
  );

  const handleScanLookup = (codeRaw: string) => {
    const cleaned = codeRaw.trim().toUpperCase();
    if (!cleaned) {
      setScanError('Ingresa o escanea un código QR o código de barras.');
      return;
    }
    const found = assets.find(
      (a) => a.qrCode.toUpperCase() === cleaned || a.barcode.toUpperCase() === cleaned
    );
    if (!found) {
      setScanError(`No se encontró ningún equipo registrado con el código "${cleaned}".`);
      return;
    }
    setShowScannerModal(false);
    setScanInput('');
    setScanError(null);
    setSelectedAssetId(found.id);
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
    setFeedbackMsg(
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
    const created: SiteAsset = {
      id: `ast-${Date.now()}`,
      qrCode: `AST-${prefix}-${seq}`,
      barcode: `780100200${300 + assets.length + 1}`,
      siteId: newSiteId,
      name: newName.trim(),
      category: newCat,
      zoneInsideStore: newZone.trim(),
      brandModel: newBrand.trim() || 'Especificación estándar comercial',
      serialNumber: `SN-${Date.now().toString().slice(-6)}`,
      inspectionIntervalDays: intervalNum,
      lastInspectionDate: REFERENCE_DATE_ISO,
      nextInspectionDate: addDaysToIsoDate(REFERENCE_DATE_ISO, intervalNum),
      criticality: newCriticality,
      photoUrl: PHOTO_BY_CAT[newCat],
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
    setAddError(null);
    setFeedbackMsg(`Equipo ${created.qrCode} registrado en ${siteMap[newSiteId]?.name}.`);
  };

  return (
    <div className="space-y-6">
      {feedbackMsg && (
        <div
          role="status"
          className="flex items-center justify-between gap-4 bg-slate-900 text-white px-4 py-3 rounded-xl text-sm"
        >
          <span>{feedbackMsg}</span>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            aria-label="Cerrar notificación"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-slate-800 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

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
            <button
              type="button"
              onClick={() => {
                setScanInput('');
                setScanError(null);
                setShowScannerModal(true);
              }}
              className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <ScanLine className="w-4 h-4" aria-hidden="true" />
              Escanear QR / Barras
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="min-h-[44px] px-3.5 py-2 border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Registrar equipo
            </button>
          </div>
        </div>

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
            <p className="text-xs font-semibold">Todos los locales</p>
            <p
              className={`text-xs mt-1 tabular-nums ${
                selectedSiteId === 'ALL' ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {assets.length} equipos · {globalSummary.overdue + globalSummary.upcoming} alertas
            </p>
          </button>

          {sites.map((site) => {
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
                  className={`text-[11px] mt-1 tabular-nums ${
                    active
                      ? 'text-slate-300'
                      : alerts.overdue > 0
                      ? 'text-red-700 font-medium'
                      : alerts.upcoming > 0
                      ? 'text-amber-700 font-medium'
                      : 'text-slate-500'
                  }`}
                >
                  {siteAssets.length} {siteAssets.length === 1 ? 'equipo' : 'equipos'} ·{' '}
                  {alerts.overdue > 0
                    ? `${alerts.overdue} vencido${alerts.overdue > 1 ? 's' : ''}`
                    : alerts.upcoming > 0
                    ? `${alerts.upcoming} próximo${alerts.upcoming > 1 ? 's' : ''}`
                    : 'Al día'}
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAssets.map(({ asset, alert }) => {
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
                    <span className="font-mono text-[10px] font-semibold text-slate-700">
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
                      {site?.name} · {asset.category}
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Ubicación en tienda: {asset.zoneInsideStore}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 mt-2 font-mono tabular-nums">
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
                        setFeedbackMsg(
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
                        setInspSummary('');
                        setInspError(null);
                      }}
                      className="min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl whitespace-nowrap"
                    >
                      Ficha y revisión
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Asset Detail + Inspection Logging Modal */}
      {selectedAssetObj && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="asset-detail-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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
                      <p className="font-semibold text-slate-900">Etiqueta digital QR / Barras</p>
                      <p className="text-slate-600">
                        Zona: {selectedAssetObj.asset.zoneInsideStore}
                      </p>
                      <p className="text-slate-500">Modelo: {selectedAssetObj.asset.brandModel}</p>
                      <p className="font-mono text-slate-500">
                        S/N: {selectedAssetObj.asset.serialNumber}
                      </p>
                    </div>
                  </div>
                  <BarcodeStrip value={selectedAssetObj.asset.barcode} className="w-full" />
                </div>
              </div>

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
                  {selectedAssetObj.asset.history.map((entry) => (
                    <div key={entry.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">{entry.date}</span>
                        <span className="font-semibold text-emerald-700">{entry.result}</span>
                      </div>
                      <p className="text-slate-700">{entry.summary}</p>
                      <p className="text-slate-500">Técnico: {entry.technician}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QR / Barcode Lookup Modal */}
      {showScannerModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="asset-scan-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="asset-scan-title" className="text-base font-bold text-slate-900">
                Lectura de QR o código de barras de equipo
              </h2>
              <button
                type="button"
                onClick={() => setShowScannerModal(false)}
                aria-label="Cerrar escáner de equipos"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleScanLookup(scanInput);
                }}
                className="space-y-3"
              >
                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">
                    Código QR o EAN de etiqueta
                  </span>
                  <input
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    placeholder="Ej. AST-PUE-001 o 780100200305"
                    className="mt-1 w-full min-h-[44px] px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl"
                  />
                </label>
                {scanError && <p className="text-xs text-red-700">{scanError}</p>}
                <button
                  type="submit"
                  className="w-full min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-xl"
                >
                  Buscar ficha del equipo
                </button>
              </form>

              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs font-semibold text-slate-500 mb-2">
                  Lectura rápida de equipos con alerta activa
                </p>
                <div className="space-y-1.5">
                  {enrichedAssets
                    .filter((e) => e.alert.status !== 'Al Día')
                    .slice(0, 4)
                    .map(({ asset }) => (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => handleScanLookup(asset.qrCode)}
                        className="w-full min-h-[44px] px-3 py-2 text-left text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-medium text-slate-800">{asset.name}</span>
                        <span className="font-mono font-semibold text-blue-700 shrink-0">
                          {asset.qrCode}
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Register New Store Equipment Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-asset-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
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

                <label className="block">
                  <span className="text-xs font-semibold text-slate-700">Categoría</span>
                  <select
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value as AssetCategory)}
                    className="mt-1 w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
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
                  className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl"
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
