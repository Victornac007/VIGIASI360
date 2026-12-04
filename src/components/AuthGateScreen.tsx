import React from 'react';
import { Clock, LogOut, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import type { UserProfile } from '../types/logistics';

interface AuthGateScreenProps {
  mode: 'login' | 'loading' | 'pending' | 'suspended';
  authError: string | null;
  signingIn: boolean;
  userProfile?: UserProfile | null;
  onGoogleLogin: () => void;
  onSignOut: () => void;
}

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  mode,
  authError,
  signingIn,
  userProfile,
  onGoogleLogin,
  onSignOut,
}) => {
  return (
    <div className="min-h-screen bg-[#F6F7F9] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Wrench className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">VigiaOps</h1>
            <p className="text-xs text-slate-500">Logística técnica, equipos y control multi-obra</p>
          </div>
        </div>

        {mode === 'loading' && (
          <div className="py-8 space-y-3">
            <div className="h-3 w-2/3 bg-slate-200 rounded animate-pulse" />
            <div className="h-3 w-1/2 bg-slate-100 rounded animate-pulse" />
            <p className="text-xs text-slate-500 pt-2">Verificando credenciales y permisos de rol...</p>
          </div>
        )}

        {mode === 'login' && (
          <div className="space-y-5">
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900">Inicia sesión con tu cuenta laboral</h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Accede según tu perfil asignado: Superadmin, Administrador, Supervisor u Operario de campo con sincronización en tiempo real.
              </p>
            </div>

            {authError && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={signingIn}
              className="w-full min-h-[48px] px-4 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2.5 transition-colors"
            >
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{signingIn ? 'Conectando con Google...' : 'Continuar con Google'}</span>
            </button>

            <div className="pt-4 border-t border-slate-100 grid grid-cols-2 gap-3 text-xs text-slate-500">
              <div>
                <p className="font-semibold text-slate-700">Control por roles</p>
                <p className="mt-0.5 leading-snug">Permisos separados para gestión, supervisión y campo.</p>
              </div>
              <div>
                <p className="font-semibold text-slate-700">Sincronización nube</p>
                <p className="mt-0.5 leading-snug">Agendas, fichaje GPS, permisos y auditoría al instante.</p>
              </div>
            </div>
          </div>
        )}

        {mode === 'pending' && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-amber-50 border border-amber-200">
              <Clock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-slate-900">Cuenta pendiente de activación</h2>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Tu acceso con{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {userProfile?.email ?? 'tu cuenta Google'}
                  </span>{' '}
                  fue registrado correctamente, pero un Administrador o Superadmin debe asignarte rol y cuadrilla antes de ingresar.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onSignOut}
              className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        )}

        {mode === 'suspended' && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-200">
              <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-slate-900">Acceso suspendido</h2>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Esta cuenta se encuentra suspendida temporalmente. Contacta al Administrador o al equipo creador de VigiaOps para reactivarla.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onSignOut}
              className="w-full min-h-[44px] px-4 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-xl inline-flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              Cerrar sesión
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
