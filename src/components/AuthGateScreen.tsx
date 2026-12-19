import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type { CompanyProfile, UserProfile } from '../types/logistics';
import {
  AC_MONTELEC_COMPANY_ID,
  isPublicDemoCompany,
  ROLE_LABELS,
} from '../utils/governanceEngine';
import { COMPANY_ACCENT_STYLES } from './CompaniesAdminView';

interface AuthGateScreenProps {
  mode: 'login' | 'loading' | 'select_company' | 'suspended' | 'company_suspended';
  authError: string | null;
  signingIn: boolean;
  userProfile?: UserProfile | null;
  companyName?: string | null;
  accessibleCompanies?: CompanyProfile[];
  canManageCompanies?: boolean;
  onGoogleLogin: () => void;
  onEmailPasswordLogin?: (email: string, password: string) => Promise<void>;
  onSignOut: () => void;
  onSelectCompany?: (companyId: string) => void;
  onOpenCompaniesAdmin?: () => void;
  onReturnToSelector?: () => void;
}

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  mode,
  authError,
  signingIn,
  userProfile,
  companyName,
  accessibleCompanies = [],
  canManageCompanies = false,
  onGoogleLogin,
  onEmailPasswordLogin,
  onSignOut,
  onSelectCompany,
  onOpenCompaniesAdmin,
  onReturnToSelector,
}) => {
  const [showPasswordLogin, setShowPasswordLogin] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('vigiaops_login_method') === 'password';
    } catch {
      return false;
    }
  });
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const persistLoginMethod = (method: 'google' | 'password') => {
    try {
      window.localStorage.setItem('vigiaops_login_method', method);
    } catch {
      // Ignore storage quota/privacy mode errors
    }
  };

  const handleTogglePasswordLogin = () => {
    setShowPasswordLogin((prev) => {
      const next = !prev;
      persistLoginMethod(next ? 'password' : 'google');
      return next;
    });
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onEmailPasswordLogin || !loginEmail.trim() || !loginPassword) return;
    persistLoginMethod('password');
    await onEmailPasswordLogin(loginEmail.trim().toLowerCase(), loginPassword);
  };
  // 1. Loading & Account / Company Suspension States
  if (mode === 'loading' || mode === 'suspended' || mode === 'company_suspended') {
    return (
      <div className="min-h-screen bg-[#F6F7F9] flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">VigiaOps</h1>
              <p className="text-xs text-slate-500">Logística técnica y operaciones multi-empresa</p>
            </div>
          </div>

          {mode === 'loading' && (
            <div className="py-6 space-y-3" role="status" aria-live="polite">
              <div className="h-3 w-2/3 bg-slate-200 rounded animate-pulse" />
              <div className="h-3 w-1/2 bg-slate-100 rounded animate-pulse" />
              <p className="text-xs text-slate-500 pt-2">
                Analizando tu correo y conectando con tu empresa autorizada...
              </p>
            </div>
          )}

          {mode === 'suspended' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-200">
                <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-slate-900">Cuenta suspendida</h2>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Tu cuenta ({userProfile?.email ?? 'usuario'}) está suspendida temporalmente. Contacta al Administrador de tu empresa para reactivar el acceso.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Cerrar sesión
              </button>
            </div>
          )}

          {mode === 'company_suspended' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-200">
                <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-slate-900">Espacio de empresa pausado</h2>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    El espacio operativo de{' '}
                    <span className="font-semibold text-slate-900">
                      {companyName ?? 'tu empresa'}
                    </span>{' '}
                    se encuentra temporalmente suspendido. Tus datos continúan protegidos.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                {onReturnToSelector && (
                  <button
                    type="button"
                    onClick={onReturnToSelector}
                    className="flex-1 min-h-[44px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    Ver empresas disponibles
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="flex-1 min-h-[44px] px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  Cerrar sesión
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. Mandatory Welcome Login Filter (Unauthenticated)
  if (mode === 'login') {
    return (
      <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex flex-col">
        {/* Clean Minimal Top Bar */}
        <header className="w-full border-b border-slate-200 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Wrench className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
                VigiaOps
              </span>
            </div>
            <span className="text-xs text-slate-500 whitespace-nowrap">
              Acceso corporativo verificado
            </span>
          </div>
        </header>

        {/* Main 2-Column Welcome Filter */}
        <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
            {/* Left: Platform Welcome & Active Company Environments */}
            <section className="lg:col-span-7 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-blue-700">
                  Control de acceso multi-empresa
                </p>
                <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]">
                  Inicia sesión para ingresar a tu espacio operativo
                </h1>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                  Cada empresa trabaja en un entorno completamente aislado de obras, cuadrillas, activos QR, asistencia GPS y finanzas. Al iniciar sesión, el sistema identifica automáticamente la empresa vinculada a tu correo e ingresa directamente.
                </p>
              </div>

              <div className="divide-y divide-slate-200 border-t border-b border-slate-200">
                <div className="py-4 flex items-start gap-4">
                  <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center font-mono text-xs font-bold shrink-0">
                    DEM
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm font-bold text-slate-900">01. VigiaOps DEMO</h2>
                      <span className="text-xs text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-medium text-blue-700">
                        Empresa pública de demostración
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Disponible para cualquier usuario que inicie sesión. Permite recorrer agenda multi-obra, despacho automático, rutas GPS y taller QR en un entorno de prueba seguro.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-4">
                  <div className="w-10 h-10 rounded-xl bg-red-700 text-white flex items-center justify-center font-mono text-xs font-bold shrink-0">
                    ACM
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-sm font-bold text-slate-900">02. AC MONTELEC</h2>
                      <span className="text-xs text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-medium text-slate-700">
                        Espacio privado a medida
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Ingeniería Eléctrica y Cortinas Metálicas (Servicio Técnico Industrial). Acceso exclusivo para personal autorizado e invitados de AC MONTELEC.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Right: Focused Google Sign-In Gate Card */}
            <section className="lg:col-span-5 flex flex-col">
              <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex-1 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold text-slate-900">
                      Acceso directo por empresa
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Inicia sesión con tu correo autorizado para ingresar automáticamente al espacio operativo que corresponde a tu organización.
                    </p>
                  </div>

                  {authError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed"
                    >
                      {authError}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      persistLoginMethod('google');
                      onGoogleLogin();
                    }}
                    disabled={signingIn}
                    className="w-full min-h-[48px] px-4 py-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{signingIn ? 'Conectando...' : 'Iniciar sesión con Google'}</span>
                  </button>

                  {onEmailPasswordLogin && (
                    <div className="pt-1 space-y-3">
                      <button
                        type="button"
                        onClick={handleTogglePasswordLogin}
                        aria-expanded={showPasswordLogin}
                        className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2">
                          <KeyRound className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                          <span>Técnicos / acceso con correo y contraseña</span>
                        </span>
                        {showPasswordLogin ? (
                          <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        )}
                      </button>

                      {showPasswordLogin && (
                        <form
                          onSubmit={handlePasswordSubmit}
                          className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                        >
                          <label className="block space-y-1 text-xs font-medium text-slate-700">
                            <span>Correo corporativo</span>
                            <input
                              type="email"
                              required
                              autoComplete="username"
                              value={loginEmail}
                              onChange={(e) => setLoginEmail(e.target.value)}
                              placeholder="usuario@empresa.cl"
                              className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900"
                            />
                          </label>

                          <label className="block space-y-1 text-xs font-medium text-slate-700">
                            <span>Contraseña</span>
                            <div className="relative">
                              <input
                                type={showLoginPassword ? 'text' : 'password'}
                                required
                                autoComplete="current-password"
                                value={loginPassword}
                                onChange={(e) => setLoginPassword(e.target.value)}
                                placeholder="Ingresa tu contraseña asignada"
                                className="w-full min-h-[42px] pl-3 pr-10 py-2 bg-white border border-slate-200 rounded-xl font-mono text-xs text-slate-900"
                              />
                              <button
                                type="button"
                                onClick={() => setShowLoginPassword((v) => !v)}
                                aria-label={showLoginPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                {showLoginPassword ? (
                                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-4 h-4" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </label>

                          <button
                            type="submit"
                            disabled={signingIn}
                            className="w-full min-h-[44px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                          >
                            {signingIn ? 'Verificando credenciales...' : 'Ingresar con credenciales'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-5 border-t border-slate-100 space-y-2.5 text-xs text-slate-500">
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="leading-snug">
                      <strong className="font-semibold text-slate-700">Aislamiento garantizado:</strong>{' '}
                      las sesiones, órdenes, personal y reportes de cada empresa se almacenan por separado.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Globe className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="leading-snug">
                      <strong className="font-semibold text-slate-700">Enrutamiento automático:</strong>{' '}
                      tu correo verificado determina automáticamente tu empresa y rol sin exponer espacios de otras organizaciones.
                    </p>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    );
  }

  // 3. Authenticated Company Selector (Welcome Filter Step 2)
  const hasPrivateAccess = accessibleCompanies.some((c) => !isPublicDemoCompany(c));

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-slate-900 flex flex-col">
      {/* Top Bar with Authenticated User Identity & Sign Out */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4" aria-hidden="true" />
            </div>
            <span className="font-bold text-base tracking-tight text-slate-900 whitespace-nowrap">
              VigiaOps
            </span>
          </div>

          <div className="flex items-center gap-3 min-w-0">
            {userProfile && (
              <div className="hidden sm:block text-right min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {userProfile.displayName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {userProfile.email}
                  {userProfile.status === 'activo' ? ` · ${ROLE_LABELS[userProfile.role]}` : ' · Acceso DEMO'}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Welcome Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-blue-700">
              Sesión verificada · {userProfile?.displayName ?? 'Usuario'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Elige la empresa a la que deseas ingresar
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              {canManageCompanies
                ? 'Como Superadmin puedes ingresar a AC MONTELEC, probar la empresa pública DEMO o crear nuevas empresas aisladas.'
                : hasPrivateAccess
                ? 'Tu cuenta tiene acceso habilitado a tu espacio privado y también puedes usar la empresa pública DEMO para capacitación.'
                : 'Tu sesión está activa. Puedes explorar la empresa pública DEMO ahora mismo mientras un Administrador habilita tu acceso privado.'}
            </p>
          </div>

          {canManageCompanies && onOpenCompaniesAdmin && (
            <button
              type="button"
              onClick={onOpenCompaniesAdmin}
              className="min-h-[44px] px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Building2 className="w-4 h-4 text-slate-600" aria-hidden="true" />
              Consola de empresas
            </button>
          )}
        </div>

        {/* Company Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {accessibleCompanies.map((company) => {
            const isDemo = isPublicDemoCompany(company);
            const isAcMontelec = company.id === AC_MONTELEC_COMPANY_ID;
            const accent = COMPANY_ACCENT_STYLES[company.accentColor] ?? COMPANY_ACCENT_STYLES.slate;
            const isSuspended = company.status !== 'activa';

            return (
              <article
                key={company.id}
                className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-6 transition-colors hover:border-slate-300"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-xl ${accent.iconBg} text-white flex items-center justify-center font-mono text-xs font-bold shrink-0`}
                      >
                        {company.codePrefix.slice(0, 3)}
                      </div>
                      <div className="min-w-0 space-y-0.5">
                        <h2 className="text-lg font-bold text-slate-900 truncate">
                          {company.name}
                        </h2>
                        <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500">
                          <span className={isDemo ? 'font-semibold text-blue-700' : 'font-semibold text-slate-800'}>
                            {isDemo ? 'Empresa pública DEMO' : 'Empresa privada'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {company.codePrefix} / {company.currency}
                          </span>
                          {isSuspended && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-red-700">Suspendida</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="text-sm text-slate-600 leading-relaxed">
                    {company.sector ||
                      (isDemo
                        ? 'Entorno público interactivo con datos de ejemplo para evaluar el flujo operativo completo.'
                        : 'Espacio operativo privado con sincronización en la nube y datos estrictamente aislados.')}
                  </p>

                  <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400 block text-[11px]">Tipo de acceso</span>
                      <span className="font-medium text-slate-800">
                        {isDemo
                          ? 'Abierto a cuentas verificadas'
                          : isAcMontelec
                          ? 'A medida · Personal autorizado'
                          : 'Exclusivo por invitación'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[11px]">Zona horaria</span>
                      <span className="font-mono text-slate-700">{company.timezone}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!onSelectCompany || (isSuspended && !canManageCompanies)}
                  onClick={() => onSelectCompany?.(company.id)}
                  className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer ${
                    !isDemo
                      ? 'bg-slate-900 hover:bg-slate-800 text-white'
                      : 'bg-blue-700 hover:bg-blue-800 text-white'
                  }`}
                >
                  <span>
                    {isDemo ? `Explorar ${company.name}` : `Ingresar a ${company.name}`}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </article>
            );
          })}

          {/* Calm Private-Access Notice for Verified Visitors Without a Private Company Invite */}
          {!canManageCompanies && !hasPrivateAccess && (
            <article className="bg-slate-50 border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-start gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 text-slate-600 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <h2 className="text-base font-bold text-slate-900">
                      Acceso a empresa privada
                    </h2>
                    <p className="text-xs text-slate-500">
                      Por invitación de Administrador o Superadmin
                    </p>
                  </div>
                </div>

                <p className="text-sm text-slate-600 leading-relaxed">
                  Tu correo{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {userProfile?.email ?? 'Google'}
                  </span>{' '}
                  aún no está vinculado a un espacio corporativo privado. Solicita tu alta al Administrador de tu empresa para desbloquear tu espacio operativo.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-200/80 text-xs text-slate-500">
                Mientras tanto, puedes utilizar la empresa pública DEMO con todas las herramientas activas sin afectar datos de terceros.
              </div>
            </article>
          )}
        </div>
      </main>
    </div>
  );
};
