import React from 'react';
import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw, X } from 'lucide-react';
import type { PendingSyncSummary } from '../utils/offlineSyncEngine';

interface OfflineSyncBannerProps {
  isOnline: boolean;
  summary: PendingSyncSummary;
  isSyncing: boolean;
  syncFeedback: string | null;
  onSyncNow: () => void;
  onDismissFeedback: () => void;
}

export const OfflineSyncBanner: React.FC<OfflineSyncBannerProps> = ({
  isOnline,
  summary,
  isSyncing,
  syncFeedback,
  onSyncNow,
  onDismissFeedback,
}) => {
  // Strictly silent when online, synced, and no transient feedback message exists
  if (isOnline && summary.total === 0 && !syncFeedback) {
    return null;
  }

  if (!isOnline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="no-print bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950"
      >
        <div className="flex items-start sm:items-center gap-2.5">
          <CloudOff className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold text-amber-950">
              Modo sin señal activo — trabajando con respaldo local
            </p>
            <p className="text-amber-800">
              Tus planillas de 22 puntos, fotos, firmas y fichajes GPS se guardan en el teléfono
              {summary.total > 0
                ? ` (${summary.total} ${
                    summary.total === 1 ? 'registro en cola' : 'registros en cola'
                  } para subir al recuperar conexión).`
                : ' y se sincronizarán automáticamente al recuperar conexión.'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (summary.total > 0) {
    const hasFailed = summary.failedCount > 0;
    return (
      <div
        role="status"
        aria-live="polite"
        className={`no-print rounded-xl px-4 py-3 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
          hasFailed
            ? 'bg-red-50 border-red-200 text-red-950'
            : 'bg-blue-50 border-blue-200 text-blue-950'
        }`}
      >
        <div className="flex items-start sm:items-center gap-2.5">
          {hasFailed ? (
            <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
          ) : (
            <RefreshCw
              className={`w-4 h-4 text-blue-700 shrink-0 mt-0.5 sm:mt-0 ${
                isSyncing ? 'animate-spin' : ''
              }`}
              aria-hidden="true"
            />
          )}
          <div>
            <p className="font-semibold">
              {isSyncing
                ? `Sincronizando ${summary.total} ${
                    summary.total === 1 ? 'registro local' : 'registros locales'
                  } con la nube...`
                : `${summary.total} ${
                    summary.total === 1 ? 'registro pendiente' : 'registros pendientes'
                  } de sincronizar`}
            </p>
            <p className={hasFailed ? 'text-red-800' : 'text-blue-800'}>
              {hasFailed
                ? 'Algunos registros no pudieron subirse en el último intento. Pulsa sincronizar para reintentar.'
                : 'Conexión recuperada. Puedes subir los respaldos locales guardados en terreno.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isSyncing}
          onClick={onSyncNow}
          className="min-h-[38px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          {isSyncing ? 'Sincronizando...' : 'Sincronizar ahora'}
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-950"
    >
      <span className="inline-flex items-center gap-2 font-medium">
        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
        {syncFeedback}
      </span>
      <button
        type="button"
        onClick={onDismissFeedback}
        aria-label="Cerrar aviso de sincronización"
        className="p-1 text-emerald-700 hover:bg-emerald-100 rounded-lg"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
};
