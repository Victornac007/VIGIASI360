import React, { useState } from 'react';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import introHeroImg from '../assets/images/vigiaops_b2b_intro_1797811867470.jpg';
import type { CompanyProfile, UserProfile } from '../types/logistics';
import {
  AC_MONTELEC_COMPANY_ID,
  isPublicDemoCompany,
  ROLE_LABELS,
} from '../utils/governanceEngine';
import { COMPANY_ACCENT_STYLES } from '../lib/companyAccents';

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

const DarkBrandMark: React.FC<{ size?: 'sm' | 'lg'; pulse?: boolean }> = ({
  size = 'sm',
  pulse = false,
}) => {
  const outer = size === 'lg' ? 'w-20 h-20' : 'w-11 h-11';
  const inner = size === 'lg' ? 'w-16 h-16 rounded-2xl' : 'w-10 h-10 rounded-xl';
  const iconSize = size === 'lg' ? 'w-8 h-8' : 'w-5 h-5';

  return (
    <div className={`relative inline-flex items-center justify-center shrink-0 ${outer} vo-emblem-in`}>
      {pulse && (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-2xl border border-blue-400/50 vo-ring-pulse"
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-2xl border border-sky-300/30 vo-ring-pulse-delay"
          />
        </>
      )}
      <div
        className={`relative ${inner} bg-white/10 backdrop-blur-md border border-white/20 text-white shadow-lg flex items-center justify-center`}
      >
        <Wrench className={iconSize} aria-hidden="true" />
      </div>
    </div>
  );
};

const ArchitecturalStageBackground: React.FC<{ darkOverlay?: string }> = ({
  darkOverlay = 'from-slate-950/92 via-slate-950/72 to-slate-950/55',
}) => (
  <>
    <img
      src={introHeroImg}
      alt=""
      aria-hidden="true"
      className="absolute inset-0 w-full h-full object-cover object-center vo-kenburns opacity-80"
    />
    <div
      aria-hidden="true"
      className={`absolute inset-0 bg-gradient-to-t ${darkOverlay}`}
    />
    <div
      aria-hidden="true"
      className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/50 to-slate-950/70"
    />
    <div aria-hidden="true" className="absolute inset-0 vo-arch-grid opacity-70" />
    <div
      aria-hidden="true"
      className="absolute -bottom-24 -left-24 w-[28rem] h-[28rem] rounded-full bg-blue-600/20 blur-3xl vo-drift"
    />
  </>
);

const GoogleGlyph: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    className="w-4 h-4 shrink-0"
    aria-hidden="true"
  >
    <path
      fill="currentColor"
      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
    />
  </svg>
);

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
      return (
        typeof window !== 'undefined' &&
        window.localStorage.getItem('vigiaops_login_method') === 'password'
      );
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

  // 1. Seamless Architectural Verification / Loading Stage
  if (mode === 'loading') {
    return (
      <div className="relative min-h-screen bg-slate-950 text-white flex items-center justify-center p-6 overflow-hidden">
        <ArchitecturalStageBackground darkOverlay="from-slate-950/95 via-slate-950/80 to-slate-950/75" />
        <div
          role="status"
          aria-live="polite"
          className="relative z-10 w-full max-w-sm flex flex-col items-center text-center space-y-6 vo-fade-up"
        >
          <DarkBrandMark size="lg" pulse />
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-white">VigiaOps</h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Verificando tu correo y preparando tu espacio operativo...
            </p>
          </div>
          <div className="w-56 h-1 bg-white/15 rounded-full overflow-hidden">
            <div className="h-full w-2/5 bg-blue-500 rounded-full vo-progress-bar" />
          </div>
        </div>
      </div>
    );
  }

  // 2. Account / Company Suspension States
  if (mode === 'suspended' || mode === 'company_suspended') {
    return (
      <div className="relative min-h-screen bg-slate-950 flex items-center justify-center p-4 sm:p-6 overflow-hidden">
        <ArchitecturalStageBackground darkOverlay="from-slate-950/95 via-slate-950/85 to-slate-950/80" />
        <div className="relative z-10 w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl vo-panel-in">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Wrench className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">VigiaOps</h1>
              <p className="text-xs text-slate-500">Acceso corporativo</p>
            </div>
          </div>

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
                className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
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
                    className="flex-1 min-h-[44px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    Ver empresas disponibles
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSignOut}
                  className="flex-1 min-h-[44px] px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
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

  // 3. Premium B2B Split-Stage Welcome & Sign-In Gate (never reveals registered companies)
  if (mode === 'login') {
    return (
      <div className="min-h-screen bg-slate-950 grid grid-cols-1 lg:grid-cols-12">
        {/* Left Architectural B2B Stage */}
        <section className="relative lg:col-span-7 xl:col-span-7 flex flex-col justify-between overflow-hidden px-6 py-8 sm:px-10 sm:py-10 lg:px-14 lg:py-12 min-h-[300px] lg:min-h-screen">
          <ArchitecturalStageBackground />

          {/* Top Brand Lockup */}
          <header className="relative z-10 flex items-center justify-between gap-4 vo-fade-up">
            <div className="flex items-center gap-3">
              <DarkBrandMark size="sm" pulse />
              <div className="leading-tight">
                <span className="block text-lg font-bold tracking-tight text-white">
                  VigiaOps
                </span>
                <span className="block text-[11px] font-medium tracking-wider uppercase text-slate-300/90">
                  Operaciones en terreno
                </span>
              </div>
            </div>
          </header>

          {/* Main Executive Welcome Headline */}
          <div className="relative z-10 my-8 lg:my-auto max-w-xl space-y-5">
            <h1 className="text-3xl sm:text-4xl xl:text-[3.25rem] font-bold tracking-tight text-white leading-[1.08] [text-wrap:balance] vo-fade-up-delay-1">
              Control operativo para equipos técnicos en terreno.
            </h1>

            <div className="h-0.5 w-16 bg-blue-500 vo-accent-expand" aria-hidden="true" />

            <p className="text-sm sm:text-base xl:text-lg text-slate-200/90 leading-relaxed max-w-lg vo-fade-up-delay-2">
              Inicia sesión para comenzar. Conectamos automáticamente tu correo con el espacio corporativo que te corresponde.
            </p>
          </div>

          {/* Quiet Unboxed B2B Value Pillars (Desktop / Tablet) */}
          <div className="relative z-10 hidden sm:grid grid-cols-3 gap-6 pt-6 border-t border-white/15 vo-fade-up-delay-3">
            <div className="space-y-1">
              <span className="font-mono text-xs font-semibold text-blue-400">01</span>
              <p className="text-sm font-semibold text-white">Agenda y despacho</p>
              <p className="text-xs text-slate-300/85 leading-relaxed">
                Coordinación diaria de cuadrillas, turnos y rutas.
              </p>
            </div>
            <div className="space-y-1">
              <span className="font-mono text-xs font-semibold text-blue-400">02</span>
              <p className="text-sm font-semibold text-white">Evidencia verificada</p>
              <p className="text-xs text-slate-300/85 leading-relaxed">
                Check list fotográficos, firmas digitales e informes PDF.
              </p>
            </div>
            <div className="space-y-1">
              <span className="font-mono text-xs font-semibold text-blue-400">03</span>
              <p className="text-sm font-semibold text-white">Acceso privado</p>
              <p className="text-xs text-slate-300/85 leading-relaxed">
                Entorno aislado con ingreso automático por correo.
              </p>
            </div>
          </div>
        </section>

        {/* Right Elevated Porcelain Sign-In Console */}
        <main className="lg:col-span-5 xl:col-span-5 bg-white flex flex-col justify-center px-6 py-10 sm:px-10 lg:px-12 xl:px-16">
          <div className="w-full max-w-sm mx-auto space-y-7 vo-panel-in">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700">
                Portal corporativo
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Iniciar sesión
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Accede con tu correo autorizado para ingresar directamente a tu organización.
              </p>
            </div>

            <div className="space-y-4">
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
                className="group w-full min-h-[50px] px-5 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2.5 shadow-sm transition-all cursor-pointer"
              >
                {signingIn ? (
                  <ShieldCheck className="w-4 h-4 shrink-0 animate-pulse" aria-hidden="true" />
                ) : (
                  <GoogleGlyph />
                )}
                <span>{signingIn ? 'Verificando acceso...' : 'Continuar con Google'}</span>
                {!signingIn && (
                  <ArrowRight
                    className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                )}
              </button>

              {onEmailPasswordLogin && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
                    <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
                    <span>o bien</span>
                    <span className="flex-1 h-px bg-slate-200" aria-hidden="true" />
                  </div>

                  <button
                    type="button"
                    onClick={handleTogglePasswordLogin}
                    aria-expanded={showPasswordLogin}
                    className="w-full min-h-[46px] px-4 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                      <span>Ingresar con correo y contraseña</span>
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
                      className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 vo-fade-up"
                    >
                      <label className="block space-y-1 text-xs font-medium text-slate-700">
                        <span>Correo corporativo</span>
                        <input
                          type="email"
                          required
                          autoComplete="username"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="nombre@empresa.cl"
                          className="w-full min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                            className="w-full min-h-[42px] pl-3 pr-10 py-2 bg-white border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                        className="w-full min-h-[44px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                      >
                        {signingIn ? 'Verificando credenciales...' : 'Ingresar'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>

            <div className="pt-5 border-t border-slate-200 flex items-start gap-2.5 text-xs text-slate-500">
              <Lock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Sesión cifrada con enrutamiento automático. Cada usuario accede únicamente al entorno de su empresa.
              </p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // 4a. Authenticated but unlinked email (never reveals registered private companies)
  const hasPrivateAccess = accessibleCompanies.some((c) => !isPublicDemoCompany(c));
  const demoCompany = accessibleCompanies.find((c) => isPublicDemoCompany(c));

  if (!canManageCompanies && !hasPrivateAccess) {
    return (
      <div className="relative min-h-screen bg-slate-950 flex flex-col overflow-hidden">
        <ArchitecturalStageBackground darkOverlay="from-slate-950/95 via-slate-950/82 to-slate-950/75" />

        <header className="relative z-10 w-full border-b border-white/10">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <DarkBrandMark size="sm" />
              <span className="font-bold text-base tracking-tight text-white whitespace-nowrap">
                VigiaOps
              </span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] px-3.5 py-2 bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        </header>

        <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-10">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-2xl vo-panel-in">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-blue-50 text-blue-700 flex items-center justify-center">
              <MailCheck className="w-7 h-7" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Correo pendiente de asignación
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Tu sesión está verificada como{' '}
                <strong className="font-semibold text-slate-900">
                  {userProfile?.email ?? 'usuario'}
                </strong>
                , pero este correo aún no está vinculado a ninguna organización autorizada.
              </p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Solicita al administrador de tu empresa que registre tu correo para ingresar automáticamente la próxima vez.
              </p>
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[46px] px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                Probar con otro correo
              </button>

              {demoCompany && onSelectCompany && (
                <button
                  type="button"
                  onClick={() => onSelectCompany(demoCompany.id)}
                  className="w-full min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Explorar vista de demostración</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  // 4b. Superadmin Manual Company Switcher (only shown if Superadmin explicitly switches workspace)
  return (
    <div className="min-h-screen bg-canvas text-slate-900 flex flex-col">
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
                <p className="text-xs text-slate-500 truncate">
                  {userProfile.email}
                  {userProfile.status === 'activo' ? ` · ${ROLE_LABELS[userProfile.role]}` : ''}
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
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-blue-700">
              Administración de plataforma · {userProfile?.displayName ?? 'Usuario'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
              Cambiar espacio de empresa
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              {canManageCompanies
                ? 'Selecciona una empresa para administrarla o abre la consola de empresas para registrar nuevas organizaciones.'
                : 'Selecciona tu espacio operativo autorizado.'}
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
                            {isDemo ? 'Entorno de prueba' : 'Empresa privada'}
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
                        ? 'Entorno interactivo con datos de ejemplo para probar el flujo operativo.'
                        : 'Espacio operativo privado con sincronización en la nube y datos aislados.')}
                  </p>

                  <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400 block text-xs">Tipo de acceso</span>
                      <span className="font-medium text-slate-800">
                        {isDemo
                          ? 'Abierto para pruebas'
                          : isAcMontelec
                          ? 'Personal autorizado'
                          : 'Por invitación'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-xs">Zona horaria</span>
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
                    {isDemo ? `Abrir ${company.name}` : `Ingresar a ${company.name}`}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>
      </main>
    </div>
  );
};
