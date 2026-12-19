import React from 'react';
import { Loader2 } from 'lucide-react';

interface ModuleLoadingFallbackProps {
  label?: string;
}

export const ModuleLoadingFallback: React.FC<ModuleLoadingFallbackProps> = ({
  label = 'Cargando módulo...',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5"
    >
      <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-700">
        <Loader2 className="w-4 h-4 text-blue-700 animate-spin shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 animate-pulse" aria-hidden="true">
        <div className="h-20 rounded-xl bg-slate-100" />
        <div className="h-20 rounded-xl bg-slate-100" />
        <div className="h-20 rounded-xl bg-slate-100" />
        <div className="h-20 rounded-xl bg-slate-100" />
      </div>
      <div className="h-44 rounded-xl bg-slate-100/80 animate-pulse" aria-hidden="true" />
    </div>
  );
};
