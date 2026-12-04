/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  MapPin,
  QrCode,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type {
  ExpenseRecord,
  InvoiceRecord,
  InvoiceStatus,
  LatLngPoint,
  NavTab,
  OperationsState,
  PhotoEvidence,
  SiteAsset,
  SiteLocation,
  SparePartItem,
  WorkOrder,
  WorkOrderStatus,
  WorkshopTool,
} from './types/logistics';
import { INITIAL_STATE, REFERENCE_DATE_ISO } from './data/seedData';
import {
  addDaysToIsoDate,
  autoAssignCrews,
  detectToolReturnRisks,
  getStoreAssetAlerts,
  processToolQrTransition,
  type ToolTransitionParams,
} from './utils/logisticsEngine';
import { OperationsView } from './components/OperationsView';
import { MapLogisticsView } from './components/MapLogisticsView';
import { StoreAssetsView } from './components/StoreAssetsView';
import { ToolsQrView } from './components/ToolsQrView';
import { FinanceInventoryView } from './components/FinanceInventoryView';

const STORAGE_KEY = 'vigiaops_state_v1';

function loadInitialState(): OperationsState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<OperationsState>;
    if (
      Array.isArray(parsed.sites) &&
      Array.isArray(parsed.crews) &&
      Array.isArray(parsed.workOrders) &&
      Array.isArray(parsed.assets) &&
      Array.isArray(parsed.tools) &&
      Array.isArray(parsed.invoices) &&
      Array.isArray(parsed.expenses) &&
      Array.isArray(parsed.spareParts)
    ) {
      return parsed as OperationsState;
    }
    return INITIAL_STATE;
  } catch {
    return INITIAL_STATE;
  }
}

const SECTION_TITLES: Record<NavTab, { title: string; shortLabel: string }> = {
  operaciones: { title: 'Operaciones y Despacho', shortLabel: 'Obras' },
  mapa: { title: 'Mapa y Rutas GPS', shortLabel: 'Mapa' },
  activos: { title: 'Activos y Tiendas', shortLabel: 'Activos' },
  herramientas: { title: 'Herramientas QR', shortLabel: 'Taller QR' },
  finanzas: { title: 'Finanzas e Inventario', shortLabel: 'Finanzas' },
};

export default function App() {
  const [state, setState] = useState<OperationsState>(() => loadInitialState());
  const [activeTab, setActiveTab] = useState<NavTab>('operaciones');
  const [mapFocusCrewId, setMapFocusCrewId] = useState<string | null>(null);
  const [mapFocusSiteId, setMapFocusSiteId] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [state]);

  const urgentCount = useMemo(
    () => state.workOrders.filter((w) => w.priority === 'Urgente' && w.status !== 'Completada').length,
    [state.workOrders]
  );

  const assetAlertCount = useMemo(() => {
    const counts = getStoreAssetAlerts(state.assets, REFERENCE_DATE_ISO);
    return counts.overdue + counts.upcoming;
  }, [state.assets]);

  const toolRiskCount = useMemo(
    () =>
      detectToolReturnRisks(state.tools, state.workOrders, `${REFERENCE_DATE_ISO}T16:30:00Z`)
        .length,
    [state.tools, state.workOrders]
  );

  // Operations handlers
  const handleAutoAssign = (): number => {
    let assigned = 0;
    setState((prev) => {
      const res = autoAssignCrews(prev.workOrders, prev.crews, prev.sites);
      assigned = res.assignedCount;
      return {
        ...prev,
        workOrders: res.updatedOrders,
        crews: res.updatedCrews,
      };
    });
    return assigned;
  };

  const handleAssignCrew = (workOrderId: string, crewId: string | null) => {
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) =>
        wo.id === workOrderId
          ? {
              ...wo,
              assignedCrewId: crewId,
              assignmentMode: crewId ? 'Manual' : 'Sin asignar',
              status: crewId && wo.priority === 'Urgente' && wo.status === 'Pendiente' ? 'En Camino' : wo.status,
              estimatedArrivalMin: crewId ? wo.estimatedArrivalMin ?? 16 : undefined,
            }
          : wo
      ),
    }));
  };

  const handleUpdateOrderStatus = (workOrderId: string, status: WorkOrderStatus) => {
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) =>
        wo.id === workOrderId
          ? {
              ...wo,
              status,
              completedAt: status === 'Completada' ? new Date().toISOString() : undefined,
            }
          : wo
      ),
    }));
  };

  const handleAddPhoto = (workOrderId: string, photo: PhotoEvidence) => {
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) =>
        wo.id === workOrderId ? { ...wo, photos: [photo, ...wo.photos] } : wo
      ),
    }));
  };

  const handleTogglePermitCheck = (workOrderId: string, checkId: string) => {
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        return {
          ...wo,
          permit: {
            ...wo.permit,
            checklist: wo.permit.checklist.map((item) =>
              item.id === checkId ? { ...item, checked: !item.checked } : item
            ),
          },
        };
      }),
    }));
  };

  const handleApprovePermit = (workOrderId: string, supervisor: string, notes: string) => {
    setState((prev) => ({
      ...prev,
      workOrders: prev.workOrders.map((wo) => {
        if (wo.id !== workOrderId) return wo;
        return {
          ...wo,
          permit: {
            ...wo.permit,
            status: 'Aprobado',
            siteSupervisor: supervisor,
            notes,
            approvedAt: `${REFERENCE_DATE_ISO} ${new Date().toTimeString().slice(0, 5)}`,
          },
        };
      }),
    }));
  };

  const handleCreateWorkOrder = (order: WorkOrder) => {
    setState((prev) => ({
      ...prev,
      workOrders: [order, ...prev.workOrders],
    }));
  };

  const handleOpenRouteOnMap = (crewId: string | null, siteId: string) => {
    setMapFocusCrewId(crewId ?? state.crews[0]?.id ?? null);
    setMapFocusSiteId(siteId);
    setActiveTab('mapa');
  };

  // Map handlers
  const handleAddSite = (site: SiteLocation) => {
    setState((prev) => ({
      ...prev,
      sites: [...prev.sites, site],
    }));
  };

  const handleUpdateCrewPosition = (crewId: string, pos: LatLngPoint, label: string) => {
    setState((prev) => ({
      ...prev,
      crews: prev.crews.map((c) =>
        c.id === crewId ? { ...c, currentPosition: pos, currentZoneLabel: label } : c
      ),
    }));
  };

  // Store asset handlers
  const handleLogAssetInspection = (
    assetId: string,
    technician: string,
    summary: string,
    result: 'Aprobado' | 'Con Observaciones' | 'Reparación Mayor'
  ) => {
    setState((prev) => ({
      ...prev,
      assets: prev.assets.map((asset) => {
        if (asset.id !== assetId) return asset;
        return {
          ...asset,
          lastInspectionDate: REFERENCE_DATE_ISO,
          nextInspectionDate: addDaysToIsoDate(REFERENCE_DATE_ISO, asset.inspectionIntervalDays),
          history: [
            {
              id: `h-${Date.now()}`,
              date: REFERENCE_DATE_ISO,
              technician,
              summary,
              result,
            },
            ...asset.history,
          ],
        };
      }),
    }));
  };

  const handleCreateOrderFromAsset = (asset: SiteAsset) => {
    const site = state.sites.find((s) => s.id === asset.siteId);
    const nextNum = 105 + state.workOrders.length;
    const newOrder: WorkOrder = {
      id: `wo-${Date.now()}`,
      code: `OT-2026-${nextNum}`,
      title: `Preventivo ${asset.qrCode}: ${asset.name}`,
      description: `Revisión programada desde alerta QR en ${asset.zoneInsideStore}. Modelo ${asset.brandModel}.`,
      siteId: asset.siteId,
      assetId: asset.id,
      category: asset.category,
      priority: asset.criticality === 'Crítico' ? 'Alta' : 'Normal',
      status: 'Pendiente',
      assignedCrewId: null,
      assignmentMode: 'Sin asignar',
      scheduledDate: REFERENCE_DATE_ISO,
      scheduledTime: '18:00',
      estimatedDurationMin: 90,
      createdAt: new Date().toISOString(),
      photos: [],
      permit: {
        permitNumber: `PT-2026-${890 + state.workOrders.length}`,
        status: 'Borrador',
        siteSupervisor: site?.contactName ?? 'Supervisor de tienda',
        scheduledWindow: '18:00 – 20:00',
        workTypeTags: [asset.category, 'Mantenimiento Preventivo'],
        notes: site?.accessNotes ?? '',
        checklist: [
          { id: 'c1', label: 'Nómina técnica y seguros al día', checked: true },
          { id: 'c2', label: 'Señalización preventiva en zona de intervención', checked: false },
          { id: 'c3', label: 'Autorización del responsable de tienda', checked: false },
        ],
      },
      laborCost: 220,
      partsCost: 0,
    };
    setState((prev) => ({
      ...prev,
      workOrders: [newOrder, ...prev.workOrders],
    }));
  };

  const handleRegisterAsset = (asset: SiteAsset) => {
    setState((prev) => ({
      ...prev,
      assets: [asset, ...prev.assets],
    }));
  };

  // Tools QR handlers
  const handleToolQrTransition = (params: ToolTransitionParams): { ok: boolean; message: string } => {
    const result = processToolQrTransition(state.tools, params);
    if (result.error || !result.matchedTool) {
      return { ok: false, message: result.error ?? 'Error al procesar código QR.' };
    }
    setState((prev) => ({
      ...prev,
      tools: result.updatedTools,
    }));
    const actionLabel =
      params.mode === 'checkin'
        ? `Retorno al taller confirmado para ${result.matchedTool.qrCode} (${result.matchedTool.name}).`
        : `Salida a obra registrada para ${result.matchedTool.qrCode} → ${params.crewName}.`;
    return { ok: true, message: actionLabel };
  };

  const handleAddTool = (tool: WorkshopTool) => {
    setState((prev) => ({
      ...prev,
      tools: [tool, ...prev.tools],
    }));
  };

  // Finance & Inventory handlers
  const handleUpdateInvoiceStatus = (invoiceId: string, status: InvoiceStatus) => {
    setState((prev) => ({
      ...prev,
      invoices: prev.invoices.map((inv) => (inv.id === invoiceId ? { ...inv, status } : inv)),
    }));
  };

  const handleCreateInvoice = (invoice: InvoiceRecord) => {
    setState((prev) => ({
      ...prev,
      invoices: [invoice, ...prev.invoices],
    }));
  };

  const handleAddExpense = (expense: ExpenseRecord) => {
    setState((prev) => ({
      ...prev,
      expenses: [expense, ...prev.expenses],
    }));
  };

  const handleAdjustPartStock = (partId: string, delta: number) => {
    setState((prev) => ({
      ...prev,
      spareParts: prev.spareParts.map((p) =>
        p.id === partId ? { ...p, quantity: Math.max(0, p.quantity + delta) } : p
      ),
    }));
  };

  const handleAddSparePart = (part: SparePartItem) => {
    setState((prev) => ({
      ...prev,
      spareParts: [part, ...prev.spareParts],
    }));
  };

  const handleResetDemo = () => {
    setState(INITIAL_STATE);
    window.localStorage.removeItem(STORAGE_KEY);
  };

  const navItems: Array<{
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.FC<{ className?: string }>;
    alertCount?: number;
  }> = [
    {
      id: 'operaciones',
      label: 'Operaciones',
      shortLabel: 'Obras',
      icon: ClipboardList,
      alertCount: urgentCount,
    },
    {
      id: 'mapa',
      label: 'Mapa y Rutas',
      shortLabel: 'Mapa',
      icon: MapPin,
    },
    {
      id: 'activos',
      label: 'Activos y Tiendas',
      shortLabel: 'Activos',
      icon: ShieldCheck,
      alertCount: assetAlertCount,
    },
    {
      id: 'herramientas',
      label: 'Herramientas QR',
      shortLabel: 'Taller QR',
      icon: QrCode,
      alertCount: toolRiskCount,
    },
    {
      id: 'finanzas',
      label: 'Finanzas y Stock',
      shortLabel: 'Finanzas',
      icon: Receipt,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F6F7F9] text-slate-900">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-slate-200">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-bold text-lg tracking-tight text-slate-900 whitespace-nowrap">
            VigiaOps
          </span>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.alertCount !== undefined && item.alertCount > 0 && (
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      active ? 'text-amber-300' : 'text-red-700'
                    }`}
                  >
                    {item.alertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <p className="text-xs text-slate-500 leading-snug">
            Mantenimiento de accesos de emergencia, cortinas, climatización e instalaciones críticas.
          </p>
          <button
            type="button"
            onClick={handleResetDemo}
            className="w-full min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg inline-flex items-center gap-2 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Restablecer datos base
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
        {/* Compact Sticky Top Header (52px mobile, 64px desktop) */}
        <header className="sticky top-0 z-30 h-[52px] lg:h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="lg:hidden font-bold text-base tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              VigiaOps
            </span>
            <span className="lg:hidden text-slate-300" aria-hidden="true">
              /
            </span>
            <h1 className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 truncate">
              <span className="sm:hidden">{SECTION_TITLES[activeTab].shortLabel}</span>
              <span className="hidden sm:inline">{SECTION_TITLES[activeTab].title}</span>
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
              Jornada {REFERENCE_DATE_ISO}
            </span>
            {activeTab !== 'mapa' ? (
              <button
                type="button"
                onClick={() => setActiveTab('mapa')}
                className="min-h-[38px] lg:min-h-[40px] px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                Ver mapa
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab('operaciones')}
                className="min-h-[38px] lg:min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                Volver a obras
              </button>
            )}
          </div>
        </header>

        {/* Main Scrollable Viewport (extra bottom padding on mobile for fixed thumb tab bar) */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 pb-24 lg:pb-8">
          {activeTab === 'operaciones' && (
            <OperationsView
              workOrders={state.workOrders}
              crews={state.crews}
              sites={state.sites}
              assets={state.assets}
              onAutoAssign={handleAutoAssign}
              onAssignCrew={handleAssignCrew}
              onUpdateOrderStatus={handleUpdateOrderStatus}
              onAddPhoto={handleAddPhoto}
              onTogglePermitCheck={handleTogglePermitCheck}
              onApprovePermit={handleApprovePermit}
              onCreateWorkOrder={handleCreateWorkOrder}
              onOpenRouteOnMap={handleOpenRouteOnMap}
            />
          )}

          {activeTab === 'mapa' && (
            <MapLogisticsView
              crews={state.crews}
              sites={state.sites}
              workOrders={state.workOrders}
              initialCrewId={mapFocusCrewId}
              initialSiteId={mapFocusSiteId}
              onAddSite={handleAddSite}
              onUpdateCrewPosition={handleUpdateCrewPosition}
            />
          )}

          {activeTab === 'activos' && (
            <StoreAssetsView
              sites={state.sites}
              assets={state.assets}
              onLogAssetInspection={handleLogAssetInspection}
              onCreateOrderFromAsset={handleCreateOrderFromAsset}
              onRegisterAsset={handleRegisterAsset}
            />
          )}

          {activeTab === 'herramientas' && (
            <ToolsQrView
              tools={state.tools}
              crews={state.crews}
              workOrders={state.workOrders}
              sites={state.sites}
              onToolQrTransition={handleToolQrTransition}
              onAddTool={handleAddTool}
            />
          )}

          {activeTab === 'finanzas' && (
            <FinanceInventoryView
              invoices={state.invoices}
              expenses={state.expenses}
              spareParts={state.spareParts}
              workOrders={state.workOrders}
              sites={state.sites}
              crews={state.crews}
              onUpdateInvoiceStatus={handleUpdateInvoiceStatus}
              onCreateInvoice={handleCreateInvoice}
              onAddExpense={handleAddExpense}
              onAdjustPartStock={handleAdjustPartStock}
              onAddSparePart={handleAddSparePart}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation (64px height; combined w/ 52px top bar = 116px <= 15% of 844px) */}
      <nav
        aria-label="Navegación móvil inferior"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                  active ? 'text-blue-700 font-semibold' : 'text-slate-500'
                }`}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  {item.alertCount !== undefined && item.alertCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 text-[10px] font-mono font-bold text-red-700 bg-red-50 px-1 rounded">
                      {item.alertCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] mt-1 tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
