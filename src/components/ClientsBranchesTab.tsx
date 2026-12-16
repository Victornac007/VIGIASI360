import React, { useMemo, useRef, useState } from 'react';
import {
  Building2,
  ExternalLink,
  FileText,
  Link2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ClientAccount,
  CompanyAccent,
  FieldExecutionRecord,
  SiteAsset,
  SiteLocation,
  VenueType,
  WorkOrder,
} from '../types/logistics';
import { REFERENCE_DATE_ISO, WORKSHOP_ORIGIN } from '../data/seedData';
import { isSiteAddressPending, PENDING_ADDRESS_PLACEHOLDER } from '../data/acMontelecEasySites';
import {
  buildClientMonthlyConsolidation,
  formatMonthKeyEs,
} from '../utils/clientConsolidationEngine';
import { createClientMonthlyReportPdfDocument } from '../utils/fieldReportPdfEngine';
import { downloadPdfDocument } from '../utils/reportingExportEngine';
import { ClientLogoBadge } from './ClientLogoBadge';
import { PrintableDocumentModal } from './PrintableDocumentModal';

interface ClientsBranchesTabProps {
  companyId?: string;
  companyName: string;
  clients: ClientAccount[];
  sites: SiteLocation[];
  assets: SiteAsset[];
  workOrders?: WorkOrder[];
  fieldReports?: FieldExecutionRecord[];
  onSaveClient: (client: ClientAccount, isNew: boolean) => void;
  onSaveSite: (site: SiteLocation, isNew: boolean) => void;
  onOpenClientPortal?: (clientId: string) => void;
  onNotice: (message: string) => void;
}

const ACCENT_OPTIONS: Array<{ value: CompanyAccent; label: string }> = [
  { value: 'crimson', label: 'Rojo corporativo' },
  { value: 'blue', label: 'Azul técnico' },
  { value: 'emerald', label: 'Verde retail' },
  { value: 'indigo', label: 'Índigo' },
  { value: 'amber', label: 'Ámbar' },
  { value: 'slate', label: 'Grafito' },
];

const VENUE_TYPES: VenueType[] = [
  'Tienda Retail',
  'Centro Comercial',
  'Banco',
  'Edificio Corporativo',
];

/**
 * Compresses an uploaded client logo image to a crisp data URL (max 280px wide, <= 90 KB)
 * so Firestore documents remain lightweight and fast to load.
 */
async function compressLogoFileToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = objectUrl;
    });

    const maxWidth = 280;
    const maxHeight = 200;
    const ratio = Math.min(maxWidth / img.width, maxHeight / img.height, 1);
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No fue posible procesar el logo en este navegador.');
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 115_000) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (dataUrl.length > 125_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    }
    if (dataUrl.length > 130_000) {
      throw new Error('El archivo de logo es demasiado pesado. Usa una imagen más compacta.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const ClientsBranchesTab: React.FC<ClientsBranchesTabProps> = ({
  companyId,
  companyName,
  clients,
  sites,
  assets,
  workOrders = [],
  fieldReports = [],
  onSaveClient,
  onSaveSite,
  onOpenClientPortal,
  onNotice,
}) => {
  const [selectedClientId, setSelectedClientId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyPendingAddress, setOnlyPendingAddress] = useState(false);
  const [consolidationClientId, setConsolidationClientId] = useState<string | null>(null);
  const [consolidationMonth, setConsolidationMonth] = useState<string>('todos');
  const [consolidationSiteId, setConsolidationSiteId] = useState<string>('todas');

  const consolidationClient = useMemo(
    () => (consolidationClientId ? clients.find((c) => c.id === consolidationClientId) ?? null : null),
    [clients, consolidationClientId]
  );

  const consolidationClientSites = useMemo(
    () => (consolidationClient ? sites.filter((s) => s.clientId === consolidationClient.id) : []),
    [consolidationClient, sites]
  );

  const activeConsolidation = useMemo(() => {
    if (!consolidationClient) return null;
    return buildClientMonthlyConsolidation({
      client: consolidationClient,
      sites,
      assets,
      workOrders,
      fieldReports,
      monthKey: consolidationMonth,
      siteIdFilter: consolidationSiteId,
      referenceDateIso: REFERENCE_DATE_ISO,
    });
  }, [
    consolidationClient,
    sites,
    assets,
    workOrders,
    fieldReports,
    consolidationMonth,
    consolidationSiteId,
  ]);

  // Client Modal state
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientAccount | null>(null);
  const [cName, setCName] = useState('');
  const [cCode, setCCode] = useState('');
  const [cAccent, setCAccent] = useState<CompanyAccent>('blue');
  const [cLogoUrl, setCLogoUrl] = useState('');
  const [cContactName, setCContactName] = useState('');
  const [cContactEmail, setCContactEmail] = useState('');
  const [cContactPhone, setCContactPhone] = useState('');
  const [cZonal, setCZonal] = useState('');
  const [cRequiresRoster, setCRequiresRoster] = useState(true);
  const [cLeadDays, setCLeadDays] = useState('3');
  const [cNotes, setCNotes] = useState('');
  const [cStatus, setCStatus] = useState<'activo' | 'inactivo'>('activo');
  const [cError, setCError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Branch (Sucursal) Modal state
  const [siteModalOpen, setSiteModalOpen] = useState(false);
  const [editingSite, setEditingSite] = useState<SiteLocation | null>(null);
  const [sClientId, setSClientId] = useState('');
  const [sStoreCode, setSStoreCode] = useState('');
  const [sName, setSName] = useState('');
  const [sVenueType, setSVenueType] = useState<VenueType>('Tienda Retail');
  const [sSector, setSSector] = useState('');
  const [sAddress, setSAddress] = useState('');
  const [sContactName, setSContactName] = useState('');
  const [sContactPhone, setSContactPhone] = useState('');
  const [sContactEmail, setSContactEmail] = useState('');
  const [sZonal, setSZonal] = useState('');
  const [sLeadDays, setSLeadDays] = useState('3');
  const [sAccessNotes, setSAccessNotes] = useState('');
  const [sError, setSError] = useState<string | null>(null);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const assetCountBySite = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of assets) {
      counts.set(a.siteId, (counts.get(a.siteId) ?? 0) + 1);
    }
    return counts;
  }, [assets]);

  const branchCountByClient = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of sites) {
      if (s.clientId) {
        counts.set(s.clientId, (counts.get(s.clientId) ?? 0) + 1);
      }
    }
    return counts;
  }, [sites]);

  const kpis = useMemo(() => {
    const activeClients = clients.filter((c) => c.status === 'activo').length;
    const pendingFirstVisitSites = sites.filter((s) => (assetCountBySite.get(s.id) ?? 0) === 0).length;
    return {
      activeClients,
      totalSites: sites.length,
      totalAssets: assets.length,
      pendingFirstVisitSites,
    };
  }, [clients, sites, assets, assetCountBySite]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.primaryContactName.toLowerCase().includes(q) ||
        (c.zonalManagerName ?? '').toLowerCase().includes(q)
    );
  }, [clients, searchQuery]);

  const pendingAddressCount = useMemo(
    () =>
      sites.filter(
        (s) =>
          (selectedClientId === 'ALL' || s.clientId === selectedClientId) &&
          isSiteAddressPending(s.address)
      ).length,
    [sites, selectedClientId]
  );

  const filteredSites = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sites.filter((s) => {
      if (selectedClientId !== 'ALL' && s.clientId !== selectedClientId) return false;
      if (onlyPendingAddress && !isSiteAddressPending(s.address)) return false;
      if (!q) return true;
      const clientName = s.clientId ? (clientMap.get(s.clientId)?.name ?? '') : '';
      return (
        s.name.toLowerCase().includes(q) ||
        (s.storeCode ?? s.code).toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.sector.toLowerCase().includes(q) ||
        s.address.toLowerCase().includes(q) ||
        s.contactName.toLowerCase().includes(q) ||
        (s.contactEmail ?? '').toLowerCase().includes(q) ||
        (s.zonalManager ?? '').toLowerCase().includes(q) ||
        clientName.toLowerCase().includes(q)
      );
    });
  }, [sites, selectedClientId, onlyPendingAddress, searchQuery, clientMap]);

  const openNewClientModal = () => {
    setEditingClient(null);
    setCName('');
    setCCode('');
    setCAccent('blue');
    setCLogoUrl('');
    setCContactName('');
    setCContactEmail('');
    setCContactPhone('');
    setCZonal('');
    setCRequiresRoster(true);
    setCLeadDays('3');
    setCNotes('');
    setCStatus('activo');
    setCError(null);
    setClientModalOpen(true);
  };

  const openEditClientModal = (client: ClientAccount) => {
    setEditingClient(client);
    setCName(client.name);
    setCCode(client.code);
    setCAccent(client.accentColor);
    setCLogoUrl(client.logoUrl ?? '');
    setCContactName(client.primaryContactName);
    setCContactEmail(client.primaryContactEmail);
    setCContactPhone(client.primaryContactPhone);
    setCZonal(client.zonalManagerName ?? '');
    setCRequiresRoster(client.requiresAccessRoster);
    setCLeadDays(String(client.accessLeadDays));
    setCNotes(client.notes ?? '');
    setCStatus(client.status);
    setCError(null);
    setClientModalOpen(true);
  };

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setCError('Selecciona una imagen PNG, JPG o WebP para el logo del cliente.');
      return;
    }
    try {
      setCError(null);
      const dataUrl = await compressLogoFileToDataUrl(file);
      setCLogoUrl(dataUrl);
    } catch (err) {
      setCError(err instanceof Error ? err.message : 'Error procesando la imagen del logo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleClientSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = cName.trim();
    if (cleanName.length < 2) {
      setCError('Ingresa el nombre del cliente mandante.');
      return;
    }
    const cleanCode =
      cCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') ||
      cleanName
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 4)
        .toUpperCase();
    const leadDays = Math.min(15, Math.max(1, parseInt(cLeadDays, 10) || 3));
    const nowIso = new Date().toISOString();

    const payload: ClientAccount = {
      id: editingClient ? editingClient.id : `cli-${Date.now()}`,
      name: cleanName,
      code: cleanCode,
      logoUrl: cLogoUrl.trim() || undefined,
      accentColor: cAccent,
      primaryContactName: cContactName.trim() || 'Encargado de Mantención',
      primaryContactEmail: cContactEmail.trim().toLowerCase(),
      primaryContactPhone: cContactPhone.trim(),
      zonalManagerName: cZonal.trim() || undefined,
      requiresAccessRoster: cRequiresRoster,
      accessLeadDays: leadDays,
      notes: cNotes.trim() || undefined,
      status: cStatus,
      createdAt: editingClient?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };

    onSaveClient(payload, !editingClient);
    setClientModalOpen(false);
    setSelectedClientId(payload.id);
    onNotice(
      editingClient
        ? `Cliente "${payload.name}" actualizado correctamente.`
        : `Cliente mandante "${payload.name}" creado y listo para vincular sucursales.`
    );
  };

  const openNewSiteModal = (presetClientId?: string) => {
    const resolvedClientId =
      presetClientId ??
      (selectedClientId !== 'ALL' ? selectedClientId : (clients[0]?.id ?? ''));
    const linkedClient = resolvedClientId ? clientMap.get(resolvedClientId) : undefined;
    setEditingSite(null);
    setSClientId(resolvedClientId);
    setSStoreCode('');
    setSName('');
    setSVenueType('Tienda Retail');
    setSSector('');
    setSAddress('');
    setSContactName(linkedClient?.primaryContactName ?? '');
    setSContactPhone(linkedClient?.primaryContactPhone ?? '');
    setSContactEmail(linkedClient?.primaryContactEmail ?? '');
    setSZonal(linkedClient?.zonalManagerName ?? '');
    setSLeadDays(String(linkedClient?.accessLeadDays ?? 3));
    setSAccessNotes('');
    setSError(null);
    setSiteModalOpen(true);
  };

  const openEditSiteModal = (site: SiteLocation) => {
    setEditingSite(site);
    setSClientId(site.clientId ?? '');
    setSStoreCode(site.storeCode ?? site.code);
    setSName(site.name);
    setSVenueType(site.venueType);
    setSSector(site.sector);
    setSAddress(isSiteAddressPending(site.address) ? '' : site.address);
    setSContactName(site.contactName);
    setSContactPhone(site.contactPhone);
    setSContactEmail(site.contactEmail ?? '');
    setSZonal(site.zonalManager ?? '');
    setSLeadDays(String(site.accessLeadDays ?? 3));
    setSAccessNotes(site.accessNotes);
    setSError(null);
    setSiteModalOpen(true);
  };

  const handleSiteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sName.trim()) {
      setSError('Completa el nombre de la sucursal.');
      return;
    }
    const cleanCode =
      sStoreCode.trim().toUpperCase() || `SUC-${String(sites.length + 1).padStart(3, '0')}`;
    const leadDays = Math.min(15, Math.max(1, parseInt(sLeadDays, 10) || 3));

    const payload: SiteLocation = {
      id: editingSite ? editingSite.id : `site-${Date.now()}`,
      clientId: sClientId || undefined,
      code: editingSite?.code ?? cleanCode,
      storeCode: cleanCode,
      name: sName.trim(),
      venueType: sVenueType,
      sector: sSector.trim() || 'Región Metropolitana',
      address: sAddress.trim() || PENDING_ADDRESS_PLACEHOLDER,
      contactName: sContactName.trim() || 'Encargado de Local',
      contactPhone: sContactPhone.trim() || '+56 9 0000 0000',
      contactEmail: sContactEmail.trim().toLowerCase() || undefined,
      zonalManager: sZonal.trim() || undefined,
      accessLeadDays: leadDays,
      accessNotes:
        sAccessNotes.trim() ||
        `Enviar nómina con RUT de técnicos ${leadDays} días antes de la visita.`,
      position: editingSite?.position ?? {
        lat: WORKSHOP_ORIGIN.position.lat + (Math.random() - 0.5) * 0.04,
        lng: WORKSHOP_ORIGIN.position.lng + (Math.random() - 0.5) * 0.04,
      },
    };

    onSaveSite(payload, !editingSite);
    setSiteModalOpen(false);
    onNotice(
      editingSite
        ? `Sucursal "${payload.name}" actualizada.`
        : `Sucursal "${payload.name}" creada. Sus cortinas podrán darse de alta en la 1ra visita o desde Activos QR.`
    );
  };

  const selectedClient = selectedClientId !== 'ALL' ? clientMap.get(selectedClientId) ?? null : null;

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Clientes mandantes y sucursales · {companyName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Gestiona el logo de cada mandante para informes técnicos, sucursales asociadas y antelación de nómina de acceso.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openNewSiteModal()}
            className="min-h-[42px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            Nueva sucursal
          </button>
          <button
            type="button"
            onClick={openNewClientModal}
            className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Nuevo cliente
          </button>
        </div>
      </div>

      {/* 4-KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Clientes activos</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.activeClients}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Sucursales registradas</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {kpis.totalSites}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Cortinas / equipos QR</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {kpis.totalAssets}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs text-slate-500">Alta en 1ra visita</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              kpis.pendingFirstVisitSites > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {kpis.pendingFirstVisitSites}
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar cliente mandante, código, zonal o sucursal..."
            aria-label="Buscar clientes y sucursales"
            className="w-full min-h-[40px] pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {pendingAddressCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyPendingAddress((prev) => !prev)}
              aria-pressed={onlyPendingAddress}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                onlyPendingAddress
                  ? 'bg-amber-700 text-white border-amber-700 hover:bg-amber-800'
                  : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
              }`}
            >
              Pendientes de dirección ({pendingAddressCount})
            </button>
          )}
          {selectedClientId !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedClientId('ALL')}
              className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ver todas las sucursales ({sites.length})
            </button>
          )}
        </div>
      </div>

      {/* Client Accounts Directory Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Directorio de clientes mandantes ({filteredClients.length})
          </h3>
          <span className="text-xs text-slate-500">
            Selecciona un cliente para filtrar sus sucursales
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredClients.map((client) => {
            const isSelected = selectedClientId === client.id;
            const branchCount = branchCountByClient.get(client.id) ?? 0;

            return (
              <div
                key={client.id}
                onClick={() =>
                  setSelectedClientId((prev) => (prev === client.id ? 'ALL' : client.id))
                }
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedClientId((prev) => (prev === client.id ? 'ALL' : client.id));
                  }
                }}
                className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                  isSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <ClientLogoBadge
                      name={client.name}
                      code={client.code}
                      logoUrl={client.logoUrl}
                      accentColor={client.accentColor}
                      size="md"
                    />
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold truncate">{client.name}</h4>
                      <p
                        className={`text-[11px] font-mono mt-0.5 ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {client.code} · {branchCount}{' '}
                        {branchCount === 1 ? 'sucursal' : 'sucursales'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditClientModal(client);
                    }}
                    aria-label={`Editar cliente ${client.name}`}
                    className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg shrink-0 cursor-pointer ${
                      isSelected
                        ? 'text-slate-200 hover:bg-slate-800'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div
                  className={`text-xs space-y-1 ${
                    isSelected ? 'text-slate-300' : 'text-slate-600'
                  }`}
                >
                  <p className="truncate">
                    {client.primaryContactName}
                    {client.zonalManagerName ? ` · Zonal: ${client.zonalManagerName}` : ''}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-1 border-t border-current/10">
                    <span>
                      {client.requiresAccessRoster
                        ? `Nómina ${client.accessLeadDays}d antes`
                        : 'Sin nómina previa'}
                    </span>
                    <span className={client.logoUrl ? 'font-medium' : 'opacity-80'}>
                      {client.logoUrl ? 'Logo cargado' : 'Monograma'}
                    </span>
                  </div>

                  {/* Consolidado PDF & Client Portal quick actions */}
                  <div
                    className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-current/10"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConsolidationClientId(client.id);
                        setConsolidationMonth('todos');
                        setConsolidationSiteId('todas');
                      }}
                      className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-white/15 hover:bg-white/25 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                      Consolidado PDF
                    </button>
                    {onOpenClientPortal && (
                      <button
                        type="button"
                        onClick={() => onOpenClientPortal(client.id)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-white text-slate-900 hover:bg-slate-100'
                            : 'bg-blue-50 hover:bg-blue-100 text-blue-800'
                        }`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        Portal Cliente
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const baseUrl = `${window.location.origin}${window.location.pathname}`;
                        const portalUrl = `${baseUrl}?portal=cliente&empresa=${encodeURIComponent(
                          companyId || ''
                        )}&cliente=${encodeURIComponent(client.id)}`;
                        if (navigator.clipboard?.writeText) {
                          void navigator.clipboard.writeText(portalUrl);
                        }
                        onNotice(
                          `Enlace de solo lectura copiado para ${client.name}: ${portalUrl}`
                        );
                      }}
                      title="Copiar enlace público de solo lectura"
                      className={`min-h-[34px] px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-white/10 hover:bg-white/20 text-white'
                          : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Enlace
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Linked Branches (Sucursales) Directory */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {selectedClient
                ? `Sucursales de ${selectedClient.name} (${filteredSites.length})`
                : `Todas las sucursales vinculadas (${filteredSites.length})`}
            </h3>
            <p className="text-xs text-slate-500">
              Las sucursales con 0 equipos permiten levantar sus cortinas progresivamente durante la 1ra visita en terreno.
            </p>
          </div>
          {selectedClient && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setConsolidationClientId(selectedClient.id);
                  setConsolidationMonth('todos');
                  setConsolidationSiteId('todas');
                }}
                className="min-h-[38px] px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                Consolidado mensual
              </button>
              <button
                type="button"
                onClick={() => openNewSiteModal(selectedClient.id)}
                className="min-h-[38px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Agregar sucursal a {selectedClient.code}
              </button>
            </div>
          )}
        </div>

        {filteredSites.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Building2 className="w-6 h-6 text-slate-400 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-800">
              Sin sucursales registradas para este filtro
            </p>
            <p className="text-xs text-slate-500">
              Crea una nueva sucursal para asociar visitas, nóminas de acceso y cortinas QR.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredSites.map((site) => {
              const client = site.clientId ? clientMap.get(site.clientId) : undefined;
              const equipmentCount = assetCountBySite.get(site.id) ?? 0;

              return (
                <div
                  key={site.id}
                  className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {client && (
                      <ClientLogoBadge
                        name={client.name}
                        code={client.code}
                        logoUrl={client.logoUrl}
                        accentColor={client.accentColor}
                        size="sm"
                      />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-700">
                          {site.storeCode ?? site.code}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{client?.name ?? 'Sin cliente vinculado'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{site.venueType}</span>
                      </div>

                      <h4 className="text-sm font-bold text-slate-900">{site.name}</h4>

                      <p
                        className={`text-xs ${
                          isSiteAddressPending(site.address)
                            ? 'text-amber-800 font-medium'
                            : 'text-slate-600'
                        }`}
                      >
                        {isSiteAddressPending(site.address)
                          ? `Dirección exacta pendiente de completar · ${site.sector}`
                          : `${site.address} · ${site.sector}`}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500">
                        <span>
                          Coordinador:{' '}
                          <strong className="font-medium text-slate-700">{site.contactName}</strong>
                          {site.contactPhone ? ` (${site.contactPhone})` : ''}
                        </span>
                        {site.contactEmail && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-[11px] text-slate-600">
                              {site.contactEmail}
                            </span>
                          </>
                        )}
                        {site.zonalManager && !site.zonalManager.includes(site.contactName) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Zonal: {site.zonalManager}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            equipmentCount === 0
                              ? 'font-semibold text-amber-700'
                              : 'font-semibold text-emerald-700'
                          }
                        >
                          {equipmentCount === 0
                            ? '0 equipos · Alta en 1ra visita'
                            : `${equipmentCount} ${equipmentCount === 1 ? 'equipo QR' : 'equipos QR'}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditSiteModal(site)}
                      className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border ${
                        isSiteAddressPending(site.address)
                          ? 'bg-amber-50 border-amber-300 hover:bg-amber-100 text-amber-900'
                          : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      {isSiteAddressPending(site.address) ? 'Completar dirección' : 'Editar sucursal'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ─── MODAL 1: CREATE / EDIT CLIENT ACCOUNT ─────────────────────────── */}
      {clientModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setClientModalOpen(false)}
        >
          <form
            onSubmit={handleClientSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="client-modal-title" className="text-base font-bold text-slate-900">
                  {editingClient
                    ? `Editar cliente mandante: ${editingClient.name}`
                    : 'Registrar nuevo cliente mandante'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  El logo cargado aparecerá automáticamente en informes técnicos, planillas y nóminas de acceso.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClientModalOpen(false)}
                aria-label="Cerrar ventana de cliente"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {cError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
              >
                {cError}
              </div>
            )}

            {/* Logo Upload Preview Strip */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <ClientLogoBadge
                  name={cName || 'Cliente'}
                  code={cCode}
                  logoUrl={cLogoUrl}
                  accentColor={cAccent}
                  size="lg"
                />
                <div className="text-xs">
                  <p className="font-semibold text-slate-900">Logo dinámico para informes</p>
                  <p className="text-[11px] text-slate-500">
                    PNG, WebP o JPG. Se optimiza automáticamente (máx. 280px).
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={handleLogoFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Subir logo
                </button>
                {cLogoUrl && (
                  <button
                    type="button"
                    onClick={() => setCLogoUrl('')}
                    aria-label="Quitar logo"
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center bg-white border border-red-200 hover:bg-red-50 text-red-700 rounded-xl cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Nombre del cliente mandante *</span>
                <input
                  type="text"
                  required
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="Ej. Sodimac Homecenter"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Código corto</span>
                <input
                  type="text"
                  value={cCode}
                  onChange={(e) => setCCode(e.target.value.toUpperCase())}
                  placeholder="Ej. SOD"
                  maxLength={8}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Color distintivo</span>
                <select
                  value={cAccent}
                  onChange={(e) => setCAccent(e.target.value as CompanyAccent)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 bg-white"
                >
                  {ACCENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Antelación nómina de acceso (días)</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={cLeadDays}
                  onChange={(e) => setCLeadDays(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Contacto principal</span>
                <input
                  type="text"
                  value={cContactName}
                  onChange={(e) => setCContactName(e.target.value)}
                  placeholder="Ej. Luis Vargas Arcos"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Correo de cierre técnico / OC</span>
                <input
                  type="email"
                  value={cContactEmail}
                  onChange={(e) => setCContactEmail(e.target.value)}
                  placeholder="mantencion@cliente.cl"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Teléfono / WhatsApp mandante</span>
                <input
                  type="tel"
                  value={cContactPhone}
                  onChange={(e) => setCContactPhone(e.target.value)}
                  placeholder="+56 9 8000 0000"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Zonal / Jefe de mantenimiento</span>
                <input
                  type="text"
                  value={cZonal}
                  onChange={(e) => setCZonal(e.target.value)}
                  placeholder="Ej. Zonal RM Sur"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cRequiresRoster}
                  onChange={(e) => setCRequiresRoster(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>Exige nómina de acceso con RUT antes de la visita</span>
              </label>

              <select
                aria-label="Estado del cliente"
                value={cStatus}
                onChange={(e) => setCStatus(e.target.value as 'activo' | 'inactivo')}
                className="min-h-[36px] px-2.5 py-1 border border-slate-200 rounded-xl text-xs text-slate-900 bg-white"
              >
                <option value="activo">Cliente activo</option>
                <option value="inactivo">Inactivo</option>
              </select>
            </div>

            <label className="block space-y-1 text-xs font-medium text-slate-700">
              <span>Notas operativas y requisitos de informe</span>
              <input
                type="text"
                value={cNotes}
                onChange={(e) => setCNotes(e.target.value)}
                placeholder="Ej. Enviar informe + OC + orden de servicio por Gmail al cierre técnico."
                className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setClientModalOpen(false)}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {editingClient ? 'Guardar cambios' : 'Crear cliente'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ─── MODAL 2: CREATE / EDIT BRANCH (SUCURSAL) ──────────────────────── */}
      {siteModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="site-modal-title"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSiteModalOpen(false)}
        >
          <form
            onSubmit={handleSiteSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl max-h-[90vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="site-modal-title" className="text-base font-bold text-slate-900">
                  {editingSite ? `Editar sucursal: ${editingSite.name}` : 'Registrar nueva sucursal'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Vincula la tienda o edificio a un cliente mandante para agrupar visitas, nóminas y cortinas.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSiteModalOpen(false)}
                aria-label="Cerrar ventana de sucursal"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {sError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
              >
                {sError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Cliente mandante</span>
                <select
                  value={sClientId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSClientId(nextId);
                    const matched = clientMap.get(nextId);
                    if (matched && !editingSite) {
                      setSLeadDays(String(matched.accessLeadDays));
                      if (!sZonal && matched.zonalManagerName) setSZonal(matched.zonalManagerName);
                    }
                  }}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 bg-white"
                >
                  <option value="">Sin cliente asociado</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Código de tienda / sucursal</span>
                <input
                  type="text"
                  value={sStoreCode}
                  onChange={(e) => setSStoreCode(e.target.value.toUpperCase())}
                  placeholder="Ej. SOD-LC01"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                <span>Nombre de sucursal / local *</span>
                <input
                  type="text"
                  required
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  placeholder="Ej. Sodimac Las Condes"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Tipo de recinto</span>
                <select
                  value={sVenueType}
                  onChange={(e) => setSVenueType(e.target.value as VenueType)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900 bg-white"
                >
                  {VENUE_TYPES.map((vt) => (
                    <option key={vt} value={vt}>
                      {vt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Comuna / Sector</span>
                <input
                  type="text"
                  value={sSector}
                  onChange={(e) => setSSector(e.target.value)}
                  placeholder="Ej. Las Condes · RM"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                <span>Dirección física (dejar vacío si aún está por completar)</span>
                <input
                  type="text"
                  value={sAddress}
                  onChange={(e) => setSAddress(e.target.value)}
                  placeholder="Ej. Av. Kennedy 9001, Las Condes, Región Metropolitana"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Encargado / Coordinador</span>
                <input
                  type="text"
                  value={sContactName}
                  onChange={(e) => setSContactName(e.target.value)}
                  placeholder="Nombre encargado o coordinador"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Teléfono local / coordinador</span>
                <input
                  type="tel"
                  value={sContactPhone}
                  onChange={(e) => setSContactPhone(e.target.value)}
                  placeholder="+56 9 0000 0000"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                <span>Correo Jefe / Coordinador</span>
                <input
                  type="email"
                  value={sContactEmail}
                  onChange={(e) => setSContactEmail(e.target.value)}
                  placeholder="coordinador@cencosud.cl"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Zona / Zonal responsable</span>
                <input
                  type="text"
                  value={sZonal}
                  onChange={(e) => setSZonal(e.target.value)}
                  placeholder="Ej. Zona 1 · Oscar Ortega"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700">
                <span>Antelación nómina (días)</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={sLeadDays}
                  onChange={(e) => setSLeadDays(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                />
              </label>

              <label className="block space-y-1 text-xs font-medium text-slate-700 sm:col-span-2">
                <span>Protocolo de ingreso / garita</span>
                <input
                  type="text"
                  value={sAccessNotes}
                  onChange={(e) => setSAccessNotes(e.target.value)}
                  placeholder="Ej. Ingreso por andén de carga con EPP y nómina aprobada."
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-900"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSiteModalOpen(false)}
                className="min-h-[42px] px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                {editingSite ? 'Guardar sucursal' : 'Crear sucursal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Executive Monthly Consolidation Modal (Print + Binary PDF) */}
      {activeConsolidation && consolidationClient && (
        <PrintableDocumentModal
          companyName={companyName}
          title={`Consolidado Mensual · ${consolidationClient.name}`}
          subtitle={`${activeConsolidation.periodLabel} · ${activeConsolidation.siteFilterLabel}`}
          onClose={() => setConsolidationClientId(null)}
          onDownloadPdf={() => {
            const doc = createClientMonthlyReportPdfDocument({
              companyName,
              consolidation: activeConsolidation,
            });
            const safeClient = consolidationClient.code.replace(/[^a-zA-Z0-9_-]/g, '_');
            const periodSlug = consolidationMonth === 'todos' ? 'General' : consolidationMonth;
            downloadPdfDocument(`Consolidado_${safeClient}_${periodSlug}.pdf`, doc);
          }}
        >
          <div className="space-y-5 text-slate-900">
            {/* Interactive filters (hidden on print) */}
            <div className="no-print bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
                <label className="block space-y-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <span>Sucursal / Local</span>
                  <select
                    value={consolidationSiteId}
                    onChange={(e) => setConsolidationSiteId(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 normal-case tracking-normal"
                  >
                    <option value="todas">
                      Todas las sucursales ({consolidationClientSites.length})
                    </option>
                    {consolidationClientSites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.storeCode ? ` (${s.storeCode})` : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <span>Mes / Periodo</span>
                  <select
                    value={consolidationMonth}
                    onChange={(e) => setConsolidationMonth(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 normal-case tracking-normal"
                  >
                    <option value="todos">Consolidado general</option>
                    {activeConsolidation.availableMonths.map((mk) => (
                      <option key={mk} value={mk}>
                        {formatMonthKeyEs(mk)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {onOpenClientPortal && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = consolidationClient.id;
                    setConsolidationClientId(null);
                    onOpenClientPortal(targetId);
                  }}
                  className="min-h-[38px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Abrir Portal Cliente
                </button>
              )}
            </div>

            {/* Printable Header */}
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3 gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {companyName}
                </p>
                <h2 className="text-lg font-bold text-slate-900">
                  Consolidado Mensual de Mantención por Cliente
                </h2>
                <p className="text-xs text-slate-600">
                  {consolidationClient.name} · {activeConsolidation.siteFilterLabel} ·{' '}
                  {activeConsolidation.periodLabel}
                </p>
              </div>
              <ClientLogoBadge
                name={consolidationClient.name}
                code={consolidationClient.code}
                logoUrl={consolidationClient.logoUrl}
                accentColor={consolidationClient.accentColor}
                size="md"
              />
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] uppercase text-slate-500 font-semibold">Sucursales</p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {activeConsolidation.kpis.totalSites}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] uppercase text-slate-500 font-semibold">
                  Cortinas atendidas
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {activeConsolidation.kpis.servicedAssetsCount} /{' '}
                  {activeConsolidation.kpis.totalAssets}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] uppercase text-slate-500 font-semibold">
                  Hallazgos pendientes
                </p>
                <p className="text-base font-bold font-mono tabular-nums text-amber-700">
                  {activeConsolidation.kpis.pendingFindingsCount}
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-2.5">
                <p className="text-[10px] uppercase text-slate-500 font-semibold">
                  OTs correctivas
                </p>
                <p className="text-base font-bold font-mono tabular-nums">
                  {activeConsolidation.kpis.correctiveOrdersCount}
                </p>
              </div>
            </div>

            {/* 1. Serviced Assets Table */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                1. Cortinas y Equipos Monitoreados ({activeConsolidation.servicedAssets.length})
              </h3>
              {activeConsolidation.servicedAssets.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Sin equipos catastrados para el cliente/sucursal seleccionado.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-900 text-white">
                        <th className="py-1.5 px-2">QR</th>
                        <th className="py-1.5 px-2">Sucursal</th>
                        <th className="py-1.5 px-2">Equipo / Cortina</th>
                        <th className="py-1.5 px-2">Últ. Mant.</th>
                        <th className="py-1.5 px-2">Próx. Ciclo</th>
                        <th className="py-1.5 px-2">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeConsolidation.servicedAssets.map((a) => (
                        <tr key={a.assetId}>
                          <td className="py-1.5 px-2 font-mono font-semibold">{a.qrCode}</td>
                          <td className="py-1.5 px-2">{a.siteName}</td>
                          <td className="py-1.5 px-2 font-semibold">{a.assetName}</td>
                          <td className="py-1.5 px-2 font-mono">{a.lastInspectionDate}</td>
                          <td className="py-1.5 px-2 font-mono">{a.nextInspectionDate}</td>
                          <td
                            className={`py-1.5 px-2 font-semibold ${
                              a.maintenanceStatus === 'Vencido'
                                ? 'text-red-700'
                                : a.maintenanceStatus === 'Próximo'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {a.maintenanceStatus}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 2. Pending Findings */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                2. Hallazgos Pendientes ({activeConsolidation.pendingFindings.length})
              </h3>
              {activeConsolidation.pendingFindings.length === 0 ? (
                <p className="text-xs text-emerald-700">
                  Sin hallazgos críticos ni reparaciones pendientes en este periodo.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-800 text-white">
                        <th className="py-1.5 px-2">Sev.</th>
                        <th className="py-1.5 px-2">Sucursal / Equipo</th>
                        <th className="py-1.5 px-2">OT</th>
                        <th className="py-1.5 px-2">Diagnóstico</th>
                        <th className="py-1.5 px-2">OT Correctiva</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeConsolidation.pendingFindings.map((f) => (
                        <tr key={f.id}>
                          <td
                            className={`py-1.5 px-2 font-bold ${
                              f.status === 'X' ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {f.status === 'X' ? 'CRÍTICO' : 'REPARAR'}
                          </td>
                          <td className="py-1.5 px-2">
                            {f.siteName} · {f.curtainLabel}
                          </td>
                          <td className="py-1.5 px-2 font-mono">N° {f.otFolio}</td>
                          <td className="py-1.5 px-2">
                            {f.itemLabel}: {f.note}
                          </td>
                          <td className="py-1.5 px-2 font-mono">
                            {f.linkedCorrectiveOrderCode || 'Por programar'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* 3. Corrective Work Orders */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                3. Órdenes Correctivas Generadas ({activeConsolidation.correctiveOrders.length})
              </h3>
              {activeConsolidation.correctiveOrders.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No se registran órdenes correctivas o de emergencia en el periodo seleccionado.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-800 text-white">
                        <th className="py-1.5 px-2">Código</th>
                        <th className="py-1.5 px-2">Fecha</th>
                        <th className="py-1.5 px-2">Sucursal</th>
                        <th className="py-1.5 px-2">Descripción</th>
                        <th className="py-1.5 px-2">Prioridad</th>
                        <th className="py-1.5 px-2">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {activeConsolidation.correctiveOrders.map((o) => (
                        <tr key={o.workOrderId}>
                          <td className="py-1.5 px-2 font-mono font-semibold">{o.code}</td>
                          <td className="py-1.5 px-2 font-mono">{o.scheduledDate}</td>
                          <td className="py-1.5 px-2">{o.siteName}</td>
                          <td className="py-1.5 px-2">{o.title}</td>
                          <td className="py-1.5 px-2 font-semibold">{o.priority}</td>
                          <td className="py-1.5 px-2">{o.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </PrintableDocumentModal>
      )}
    </div>
  );
};
