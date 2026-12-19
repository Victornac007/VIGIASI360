import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Edit3,
  Globe,
  Lock,
  Mail,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  CompanyAccent,
  CompanyCurrency,
  CompanyProfile,
  CompanyStatus,
} from '../types/logistics';
import {
  AC_MONTELEC_COMPANY_ID,
  DEMO_COMPANY_ID,
  isPublicDemoCompany,
} from '../utils/governanceEngine';

export interface CreateCompanyInput {
  name: string;
  codePrefix: string;
  sector: string;
  currency: CompanyCurrency;
  timezone: string;
  accentColor: CompanyAccent;
  adminName: string;
  adminEmail: string;
}

export interface UpdateCompanyInput {
  name: string;
  codePrefix: string;
  sector: string;
  currency: CompanyCurrency;
  timezone: string;
  accentColor: CompanyAccent;
  adminName: string;
  adminEmail: string;
  status: CompanyStatus;
}

interface CompaniesAdminViewProps {
  companies: CompanyProfile[];
  activeCompanyId: string;
  onSelectCompany: (companyId: string) => void;
  onCreateCompany: (input: CreateCompanyInput) => { ok: boolean; message: string };
  onUpdateCompany: (companyId: string, updates: UpdateCompanyInput) => { ok: boolean; message: string };
  onToggleCompanyStatus: (companyId: string) => { ok: boolean; message: string };
}

const CURRENCIES: CompanyCurrency[] = ['USD', 'EUR', 'MXN', 'CLP', 'COP', 'ARS'];

const TIMEZONES = [
  { value: 'Europe/Madrid', label: 'Europe/Madrid (CET/CEST)' },
  { value: 'America/Bogota', label: 'America/Bogota (COT)' },
  { value: 'America/Mexico_City', label: 'America/Mexico_City (CST)' },
  { value: 'America/Santiago', label: 'America/Santiago (CLT)' },
  { value: 'America/Argentina/Buenos_Aires', label: 'America/Buenos_Aires (ART)' },
  { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
];

const ACCENT_OPTIONS: Array<{ value: CompanyAccent; label: string; swatchClass: string }> = [
  { value: 'crimson', label: 'Rojo Industrial', swatchClass: 'bg-red-700' },
  { value: 'slate', label: 'Grafito', swatchClass: 'bg-slate-900' },
  { value: 'blue', label: 'Azul Técnico', swatchClass: 'bg-blue-700' },
  { value: 'emerald', label: 'Verde Operativo', swatchClass: 'bg-emerald-700' },
  { value: 'indigo', label: 'Índigo', swatchClass: 'bg-indigo-700' },
  { value: 'amber', label: 'Ámbar', swatchClass: 'bg-amber-600' },
];

export const COMPANY_ACCENT_STYLES: Record<
  CompanyAccent,
  { badgeBg: string; iconBg: string; border: string; navActiveBg: string; mobileActiveText: string; dotBg: string }
> = {
  crimson: {
    badgeBg: 'bg-red-50 text-red-800',
    iconBg: 'bg-red-700',
    border: 'border-red-300',
    navActiveBg: 'bg-red-700',
    mobileActiveText: 'text-red-700',
    dotBg: 'bg-red-600',
  },
  slate: {
    badgeBg: 'bg-slate-100 text-slate-800',
    iconBg: 'bg-slate-900',
    border: 'border-slate-300',
    navActiveBg: 'bg-slate-900',
    mobileActiveText: 'text-blue-700',
    dotBg: 'bg-slate-700',
  },
  blue: {
    badgeBg: 'bg-blue-50 text-blue-800',
    iconBg: 'bg-blue-700',
    border: 'border-blue-300',
    navActiveBg: 'bg-blue-700',
    mobileActiveText: 'text-blue-700',
    dotBg: 'bg-blue-600',
  },
  emerald: {
    badgeBg: 'bg-emerald-50 text-emerald-800',
    iconBg: 'bg-emerald-700',
    border: 'border-emerald-300',
    navActiveBg: 'bg-emerald-700',
    mobileActiveText: 'text-emerald-700',
    dotBg: 'bg-emerald-600',
  },
  indigo: {
    badgeBg: 'bg-indigo-50 text-indigo-800',
    iconBg: 'bg-indigo-700',
    border: 'border-indigo-300',
    navActiveBg: 'bg-indigo-700',
    mobileActiveText: 'text-indigo-700',
    dotBg: 'bg-indigo-600',
  },
  amber: {
    badgeBg: 'bg-amber-50 text-amber-800',
    iconBg: 'bg-amber-600',
    border: 'border-amber-300',
    navActiveBg: 'bg-amber-700',
    mobileActiveText: 'text-amber-700',
    dotBg: 'bg-amber-500',
  },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const CompaniesAdminView: React.FC<CompaniesAdminViewProps> = ({
  companies,
  activeCompanyId,
  onSelectCompany,
  onCreateCompany,
  onUpdateCompany,
  onToggleCompanyStatus,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todas' | CompanyStatus>('todas');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPrefix, setNewPrefix] = useState('');
  const [newSector, setNewSector] = useState('');
  const [newCurrency, setNewCurrency] = useState<CompanyCurrency>('EUR');
  const [newTimezone, setNewTimezone] = useState('Europe/Madrid');
  const [newAccent, setNewAccent] = useState<CompanyAccent>('blue');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Edit modal state
  const [editingCompany, setEditingCompany] = useState<CompanyProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editPrefix, setEditPrefix] = useState('');
  const [editSector, setEditSector] = useState('');
  const [editCurrency, setEditCurrency] = useState<CompanyCurrency>('USD');
  const [editTimezone, setEditTimezone] = useState('Europe/Madrid');
  const [editAccent, setEditAccent] = useState<CompanyAccent>('slate');
  const [editAdminName, setEditAdminName] = useState('');
  const [editAdminEmail, setEditAdminEmail] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmStatusCompany, setConfirmStatusCompany] = useState<CompanyProfile | null>(null);

  const activeCompany = useMemo(
    () => companies.find((c) => c.id === activeCompanyId) ?? companies[0] ?? null,
    [companies, activeCompanyId]
  );

  const stats = useMemo(() => {
    const activeCount = companies.filter((c) => c.status === 'activa').length;
    const suspendedCount = companies.filter((c) => c.status === 'suspendida').length;
    return {
      total: companies.length,
      active: activeCount,
      suspended: suspendedCount,
    };
  }, [companies]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (statusFilter !== 'todas' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.codePrefix.toLowerCase().includes(q) ||
        c.sector.toLowerCase().includes(q) ||
        c.adminEmail.toLowerCase().includes(q) ||
        c.adminName.toLowerCase().includes(q)
      );
    });
  }, [companies, search, statusFilter]);

  const openCreateModal = () => {
    setNewName('');
    setNewPrefix('');
    setNewSector('');
    setNewCurrency('EUR');
    setNewTimezone('Europe/Madrid');
    setNewAccent('blue');
    setNewAdminName('');
    setNewAdminEmail('');
    setFormError(null);
    setCreateOpen(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanPrefix = newPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanAdminName = newAdminName.trim();
    const cleanAdminEmail = newAdminEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setFormError('Ingresa un nombre comercial de al menos 2 caracteres.');
      return;
    }
    if (cleanPrefix.length < 2 || cleanPrefix.length > 8) {
      setFormError('El prefijo de órdenes debe tener entre 2 y 8 caracteres alfanuméricos (ej. GSI).');
      return;
    }
    if (cleanAdminName.length < 2) {
      setFormError('Ingresa el nombre completo del Administrador principal de la empresa.');
      return;
    }
    if (!EMAIL_RE.test(cleanAdminEmail)) {
      setFormError('Ingresa un correo Google válido para el Administrador inicial.');
      return;
    }

    const res = onCreateCompany({
      name: cleanName,
      codePrefix: cleanPrefix,
      sector: newSector.trim() || 'Mantenimiento técnico e instalaciones',
      currency: newCurrency,
      timezone: newTimezone,
      accentColor: newAccent,
      adminName: cleanAdminName,
      adminEmail: cleanAdminEmail,
    });

    if (!res.ok) {
      setFormError(res.message);
      return;
    }

    setCreateOpen(false);
    setFeedback({ kind: 'ok', text: res.message });
  };

  const openEditModal = (company: CompanyProfile) => {
    setEditingCompany(company);
    setEditName(company.name);
    setEditPrefix(company.codePrefix);
    setEditSector(company.sector);
    setEditCurrency(company.currency);
    setEditTimezone(company.timezone);
    setEditAccent(company.accentColor);
    setEditAdminName(company.adminName);
    setEditAdminEmail(company.adminEmail);
    setEditError(null);
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCompany) return;

    const cleanName = editName.trim();
    const cleanPrefix = editPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    const cleanAdminName = editAdminName.trim();
    const cleanAdminEmail = editAdminEmail.trim().toLowerCase();

    if (cleanName.length < 2) {
      setEditError('El nombre de la empresa debe tener al menos 2 caracteres.');
      return;
    }
    if (cleanPrefix.length < 2 || cleanPrefix.length > 8) {
      setEditError('El prefijo debe tener entre 2 y 8 caracteres alfanuméricos.');
      return;
    }
    if (!EMAIL_RE.test(cleanAdminEmail)) {
      setEditError('Ingresa un correo válido para el Administrador principal.');
      return;
    }

    const res = onUpdateCompany(editingCompany.id, {
      name: cleanName,
      codePrefix: cleanPrefix,
      sector: editSector.trim(),
      currency: editCurrency,
      timezone: editTimezone,
      accentColor: editAccent,
      adminName: cleanAdminName || editingCompany.adminName,
      adminEmail: cleanAdminEmail,
      status: editingCompany.status,
    });

    if (!res.ok) {
      setEditError(res.message);
      return;
    }

    setEditingCompany(null);
    setFeedback({ kind: 'ok', text: res.message });
  };

  const handleToggleStatus = (company: CompanyProfile) => {
    setConfirmStatusCompany(company);
  };

  const handleConfirmToggleStatus = () => {
    if (!confirmStatusCompany) return;
    const res = onToggleCompanyStatus(confirmStatusCompany.id);
    setFeedback({ kind: res.ok ? 'ok' : 'error', text: res.message });
    setConfirmStatusCompany(null);
  };

  return (
    <div className="space-y-6">
      {/* Header & Exclusive Superadmin Notice */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-800">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Consola exclusiva de Superadmin</span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Empresas y Espacios Aislados
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl">
            Cada empresa opera en su propio espacio independiente de datos, personal, órdenes, finanzas y sesiones. Ninguna empresa puede ver ni acceder a la información de otra.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="min-h-[44px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Nueva empresa
        </button>
      </div>

      {/* Interactive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter('activa')}
          className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
            statusFilter === 'activa'
              ? 'border-emerald-600 ring-1 ring-emerald-600/20'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Empresas activas</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {stats.active}
          </p>
          <p className="text-xs text-emerald-700 mt-1">Operando con aislamiento total</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('suspendida')}
          className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
            statusFilter === 'suspendida'
              ? 'border-red-600 ring-1 ring-red-600/20'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Suspendidas</p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              stats.suspended > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {stats.suspended}
          </p>
          <p className="text-xs text-slate-500 mt-1">Bloqueadas a nivel de base de datos</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('todas')}
          className={`bg-white border rounded-2xl p-4 text-left transition-colors cursor-pointer ${
            statusFilter === 'todas'
              ? 'border-slate-900 ring-1 ring-slate-900/15'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Espacios registrados</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {stats.total}
          </p>
          <p className="text-xs text-slate-500 mt-1">Ver todas las empresas</p>
        </button>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Espacio en inspección</p>
          <p className="text-sm font-bold text-slate-900 mt-1.5 truncate">
            {activeCompany?.name ?? '—'}
          </p>
          <p className="text-xs font-mono text-slate-500 mt-1 truncate">
            {activeCompany ? `${activeCompany.codePrefix} · ${activeCompany.currency}` : 'Sin seleccionar'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3 border ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Cerrar notificación"
            className="p-1 rounded-lg hover:bg-black/5"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Search and Status Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar empresa, prefijo, sector o correo..."
            aria-label="Buscar empresas"
            className="w-full min-h-[44px] pl-10 pr-9 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Limpiar búsqueda de empresas"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="inline-flex items-center bg-white border border-slate-200 rounded-xl p-1 self-start sm:self-auto">
          {(['todas', 'activa', 'suspendida'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                statusFilter === status
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {status === 'todas' ? 'Todas' : status === 'activa' ? 'Activas' : 'Suspendidas'}
            </button>
          ))}
        </div>
      </div>

      {/* Company Directory Grid */}
      {filteredCompanies.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2.5">
          <Building2 className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-900">No se encontraron empresas</p>
          <p className="text-xs text-slate-500">
            Ajusta el filtro de búsqueda o crea una nueva empresa aislada desde el botón superior.
          </p>
          {(search.trim() || statusFilter !== 'todas') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('todas');
              }}
              className="mt-1 min-h-[38px] px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-semibold rounded-xl cursor-pointer"
            >
              Restablecer filtros
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredCompanies.map((company) => {
            const isCurrent = company.id === activeCompanyId;
            const accent = COMPANY_ACCENT_STYLES[company.accentColor] ?? COMPANY_ACCENT_STYLES.slate;
            const isPublicDemo = isPublicDemoCompany(company);
            const isProtectedCore =
              company.id === DEMO_COMPANY_ID || company.id === AC_MONTELEC_COMPANY_ID;

            return (
              <article
                key={company.id}
                className={`bg-white rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isCurrent ? 'border-slate-900 ring-1 ring-slate-900/10' : 'border-slate-200'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl ${accent.iconBg} text-white flex items-center justify-center shrink-0 font-mono text-xs font-bold`}
                      >
                        {company.codePrefix.slice(0, 3)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-slate-900 truncate">
                            {company.name}
                          </h3>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span className={isPublicDemo ? 'font-semibold text-blue-700' : 'font-semibold text-slate-700'}>
                            {isPublicDemo ? 'Pública · DEMO' : 'Privada · A medida'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{company.sector || 'Operaciones técnicas'}</span>
                          {isCurrent && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-slate-900">Espacio activo</span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        company.status === 'activa' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {company.status === 'activa' ? 'Activa' : 'Suspendida'}
                    </span>
                  </div>

                  {/* Metadata Table */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 text-xs">
                    <div>
                      <span className="text-slate-400 block text-xs">ID aislado</span>
                      <span className="font-mono font-medium text-slate-800 break-all">
                        {company.id}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-xs">
                        {company.rut ? 'RUT · Prefijo / Moneda' : 'Prefijo / Moneda'}
                      </span>
                      <span className="font-mono font-semibold text-slate-800">
                        {company.rut ? `${company.rut} · ` : ''}
                        {company.codePrefix} · {company.currency}
                      </span>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="text-slate-400 block text-xs">Zona horaria</span>
                      <span className="text-slate-700 inline-flex items-center gap-1 truncate max-w-full">
                        <Globe className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">{company.timezone}</span>
                      </span>
                    </div>
                    {(company.address || company.phone || company.officePhone) && (
                      <div className="col-span-2 sm:col-span-3 text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-1">
                        {company.address && <span>{company.address}</span>}
                        {company.phone && <span className="font-mono">Tel: {company.phone}</span>}
                        {company.officePhone && (
                          <span className="font-mono">Oficina: {company.officePhone}</span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Primary Admin Box */}
                  <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="text-xs text-slate-500 block">Administrador asignado</span>
                      <p className="font-semibold text-slate-900 truncate">{company.adminName}</p>
                      <p className="font-mono text-xs text-slate-600 inline-flex items-center gap-1 truncate max-w-full">
                        <Mail className="w-3 h-3 shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="truncate">{company.adminEmail}</span>
                      </p>
                    </div>
                    <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => onSelectCompany(company.id)}
                    aria-label={`Entrar al espacio de ${company.name}`}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      isCurrent
                        ? 'bg-blue-700 hover:bg-blue-800 text-white'
                        : 'bg-slate-900 hover:bg-slate-800 text-white'
                    }`}
                  >
                    <span>{isCurrent ? 'Abrir operaciones' : 'Entrar al espacio'}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(company)}
                      aria-label={`Editar ${company.name}`}
                      className="min-h-[40px] px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      Editar
                    </button>

                    <button
                      type="button"
                      disabled={isProtectedCore}
                      onClick={() => handleToggleStatus(company)}
                      aria-label={
                        company.status === 'activa'
                          ? `Suspender ${company.name}`
                          : `Reactivar ${company.name}`
                      }
                      title={
                        isProtectedCore
                          ? 'Los espacios base (DEMO y AC MONTELEC) no pueden suspenderse.'
                          : undefined
                      }
                      className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        company.status === 'activa'
                          ? 'bg-white border-red-200 text-red-700 hover:bg-red-50'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      {company.status === 'activa' ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Suspender
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          Reactivar
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create Company Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-company-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-[var(--shadow-modal)] max-h-[92vh] sm:max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-2.5" aria-hidden="true" />
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 id="create-company-title" className="text-base font-bold text-slate-900">
                  Crear nueva empresa aislada
                </h3>
                <p className="text-xs text-slate-500">
                  Se generará un espacio independiente y una invitación de Administrador vinculada solo a esta empresa.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Cerrar formulario de nueva empresa"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="new-company-name" className="text-xs font-semibold text-slate-700">
                    Nombre comercial *
                  </label>
                  <input
                    id="new-company-name"
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Ej. Grupo Seguridad Iberia"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="new-company-prefix" className="text-xs font-semibold text-slate-700">
                    Prefijo OT *
                  </label>
                  <input
                    id="new-company-prefix"
                    type="text"
                    required
                    maxLength={8}
                    value={newPrefix}
                    onChange={(e) => setNewPrefix(e.target.value.toUpperCase())}
                    placeholder="Ej. GSI"
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="new-company-sector" className="text-xs font-semibold text-slate-700">
                  Sector operativo
                </label>
                <input
                  id="new-company-sector"
                  type="text"
                  value={newSector}
                  onChange={(e) => setNewSector(e.target.value)}
                  placeholder="Ej. Control de accesos, climatización y mantenimiento retail"
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="new-company-currency" className="text-xs font-semibold text-slate-700">
                    Moneda
                  </label>
                  <select
                    id="new-company-currency"
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value as CompanyCurrency)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="new-company-timezone" className="text-xs font-semibold text-slate-700">
                    Zona horaria
                  </label>
                  <select
                    id="new-company-timezone"
                    value={newTimezone}
                    onChange={(e) => setNewTimezone(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  >
                    {TIMEZONES.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">
                  Color distintivo del espacio
                </span>
                <div className="flex flex-wrap gap-2">
                  {ACCENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setNewAccent(opt.value)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-2 ${
                        newAccent === opt.value
                          ? 'border-slate-900 bg-slate-50 text-slate-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${opt.swatchClass}`} aria-hidden="true" />
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-3">
                <p className="text-xs font-bold text-slate-900">
                  Administrador inicial de la empresa
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="new-admin-name" className="text-xs font-semibold text-slate-700">
                      Nombre completo *
                    </label>
                    <input
                      id="new-admin-name"
                      type="text"
                      required
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value)}
                      placeholder="Ej. Laura Mendoza"
                      className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="new-admin-email" className="text-xs font-semibold text-slate-700">
                      Correo Google *
                    </label>
                    <input
                      id="new-admin-email"
                      type="email"
                      required
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="laura@empresa.com"
                      className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
                >
                  Crear empresa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Company Modal */}
      {editingCompany && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-company-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingCompany(null)}
        >
          <div
            className="w-full max-w-lg bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-[var(--shadow-modal)] max-h-[92vh] sm:max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-2.5" aria-hidden="true" />
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 id="edit-company-title" className="text-base font-bold text-slate-900">
                  Editar {editingCompany.name}
                </h3>
                <p className="text-xs font-mono text-slate-500">{editingCompany.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCompany(null)}
                aria-label="Cerrar edición de empresa"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-5 space-y-4">
              {editError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-800">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="edit-company-name" className="text-xs font-semibold text-slate-700">
                    Nombre comercial
                  </label>
                  <input
                    id="edit-company-name"
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="edit-company-prefix" className="text-xs font-semibold text-slate-700">
                    Prefijo OT
                  </label>
                  <input
                    id="edit-company-prefix"
                    type="text"
                    required
                    maxLength={8}
                    value={editPrefix}
                    onChange={(e) => setEditPrefix(e.target.value.toUpperCase())}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm font-mono uppercase"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="edit-company-sector" className="text-xs font-semibold text-slate-700">
                  Sector operativo
                </label>
                <input
                  id="edit-company-sector"
                  type="text"
                  value={editSector}
                  onChange={(e) => setEditSector(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="edit-company-currency" className="text-xs font-semibold text-slate-700">
                    Moneda
                  </label>
                  <select
                    id="edit-company-currency"
                    value={editCurrency}
                    onChange={(e) => setEditCurrency(e.target.value as CompanyCurrency)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="edit-company-timezone" className="text-xs font-semibold text-slate-700">
                    Zona horaria
                  </label>
                  <select
                    id="edit-company-timezone"
                    value={editTimezone}
                    onChange={(e) => setEditTimezone(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm"
                  >
                    {TIMEZONES.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-slate-700 block">Color distintivo</span>
                <div className="flex flex-wrap gap-2">
                  {ACCENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setEditAccent(opt.value)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-2 ${
                        editAccent === opt.value
                          ? 'border-slate-900 bg-slate-50 text-slate-900 font-semibold'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${opt.swatchClass}`} aria-hidden="true" />
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                <div className="space-y-1">
                  <label htmlFor="edit-admin-name" className="text-xs font-semibold text-slate-700">
                    Administrador principal
                  </label>
                  <input
                    id="edit-admin-name"
                    type="text"
                    value={editAdminName}
                    onChange={(e) => setEditAdminName(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="edit-admin-email" className="text-xs font-semibold text-slate-700">
                    Correo del Administrador
                  </label>
                  <input
                    id="edit-admin-email"
                    type="email"
                    required
                    value={editAdminEmail}
                    onChange={(e) => setEditAdminEmail(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCompany(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition-colors"
                >
                  Guardar cambios
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Suspend / Reactivate Confirmation Modal */}
      {confirmStatusCompany && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-company-status-title"
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setConfirmStatusCompany(null)}
        >
          <div
            className="w-full max-w-md bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-[var(--shadow-modal)] p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden w-10 h-1.5 bg-slate-300 rounded-full mx-auto -mt-2 mb-1" aria-hidden="true" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    confirmStatusCompany.status === 'activa'
                      ? 'bg-red-50 text-red-700'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {confirmStatusCompany.status === 'activa' ? (
                    <PauseCircle className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <PlayCircle className="w-5 h-5" aria-hidden="true" />
                  )}
                </span>
                <div>
                  <h3
                    id="confirm-company-status-title"
                    className="text-base font-bold text-slate-900"
                  >
                    {confirmStatusCompany.status === 'activa'
                      ? '¿Suspender espacio de empresa?'
                      : '¿Reactivar espacio de empresa?'}
                  </h3>
                  <p className="text-xs font-semibold text-slate-600 mt-0.5">
                    {confirmStatusCompany.name} ({confirmStatusCompany.codePrefix})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmStatusCompany(null)}
                aria-label="Cerrar confirmación"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {confirmStatusCompany.status === 'activa'
                ? 'Al suspenderla, sus usuarios no podrán ingresar ni registrar actividades hasta que la vuelvas a reactivar. Todos los datos, órdenes y reportes se mantienen protegidos.'
                : 'Al reactivarla, el administrador y su equipo recuperarán acceso inmediato a su espacio aislado con todos sus datos intactos.'}
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmStatusCompany(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmToggleStatus}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold text-white cursor-pointer ${
                  confirmStatusCompany.status === 'activa'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {confirmStatusCompany.status === 'activa'
                  ? 'Sí, suspender empresa'
                  : 'Sí, reactivar empresa'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
