import React, { useEffect, useState } from 'react';
import type { NavTab } from '../types/logistics';

export type SkeletonVariant = NavTab | 'portal' | 'generic';

interface ModuleLoadingFallbackProps {
  label?: string;
  variant?: SkeletonVariant;
  /** Anti-flicker delay in ms before rendering the skeleton (skips flash on cached chunks). */
  delayMs?: number;
}

const Bone: React.FC<{ className: string }> = ({ className }) => (
  <div className={`vo-shimmer rounded-xl ${className}`} aria-hidden="true" />
);

const OperationsSkeleton: React.FC = () => (
  <div className="space-y-5">
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="space-y-2.5 flex-1">
          <Bone className="h-3.5 w-44 rounded-md" />
          <Bone className="h-8 w-64 max-w-full rounded-lg" />
          <Bone className="h-4 w-96 max-w-full rounded-md" />
        </div>
        <Bone className="h-11 w-36 rounded-xl shrink-0" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <Bone className="h-20" />
        <Bone className="h-20" />
        <Bone className="h-20" />
        <Bone className="h-20" />
        <Bone className="h-20" />
        <Bone className="h-20" />
      </div>
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      <Bone className="h-28 rounded-2xl" />
      <Bone className="h-28 rounded-2xl" />
      <Bone className="h-28 rounded-2xl" />
      <Bone className="h-28 rounded-2xl" />
    </div>
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
      <Bone className="h-6 w-52 rounded-md" />
      <Bone className="h-16" />
      <Bone className="h-16" />
      <Bone className="h-16" />
    </div>
  </div>
);

const ScheduleSkeleton: React.FC = () => (
  <div className="space-y-5">
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
      <Bone className="h-9 w-56 rounded-lg" />
      <div className="flex gap-2">
        <Bone className="h-10 w-24" />
        <Bone className="h-10 w-24" />
        <Bone className="h-10 w-32" />
      </div>
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <div className="xl:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: 7 }).map((_, i) => (
            <Bone key={i} className="h-5 rounded-md" />
          ))}
        </div>
        <div className="grid grid-cols-7 gap-2">
          {Array.from({ length: 28 }).map((_, i) => (
            <Bone key={i} className="h-16 sm:h-20 rounded-xl" />
          ))}
        </div>
      </div>
      <div className="xl:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <Bone className="h-6 w-40 rounded-md" />
        <Bone className="h-20" />
        <Bone className="h-20" />
        <Bone className="h-20" />
        <Bone className="h-20" />
      </div>
    </div>
  </div>
);

const MapSkeleton: React.FC = () => (
  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
    <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Bone className="h-8 w-48 rounded-lg" />
        <Bone className="h-9 w-28" />
      </div>
      <Bone className="h-[460px] rounded-2xl" />
    </div>
    <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
      <Bone className="h-6 w-44 rounded-md" />
      <Bone className="h-20" />
      <Bone className="h-20" />
      <Bone className="h-20" />
      <Bone className="h-20" />
    </div>
  </div>
);

const TableModuleSkeleton: React.FC<{ kpis?: number }> = ({ kpis = 4 }) => (
  <div className="space-y-5">
    <div className={`grid grid-cols-2 ${kpis === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'} gap-3.5`}>
      {Array.from({ length: kpis }).map((_, i) => (
        <Bone key={i} className="h-24 rounded-2xl" />
      ))}
    </div>
    <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Bone className="h-10 w-full sm:w-80" />
        <div className="flex gap-2">
          <Bone className="h-10 w-28" />
          <Bone className="h-10 w-32" />
        </div>
      </div>
      <div className="space-y-2.5 pt-2">
        <Bone className="h-10 rounded-lg" />
        {Array.from({ length: 6 }).map((_, i) => (
          <Bone key={i} className="h-14 rounded-xl" />
        ))}
      </div>
    </div>
  </div>
);

const BoardSkeleton: React.FC = () => (
  <div className="space-y-5">
    <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
      <Bone className="h-10 w-64" />
      <div className="flex gap-2">
        <Bone className="h-10 w-28" />
        <Bone className="h-10 w-36" />
      </div>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex justify-between gap-2">
            <Bone className="h-4 w-24 rounded-md" />
            <Bone className="h-4 w-16 rounded-md" />
          </div>
          <Bone className="h-5 w-4/5 rounded-md" />
          <Bone className="h-4 w-2/3 rounded-md" />
          <div className="pt-2 flex gap-2">
            <Bone className="h-9 flex-1 rounded-lg" />
            <Bone className="h-9 flex-1 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const ModuleLoadingFallback: React.FC<ModuleLoadingFallbackProps> = ({
  label = 'Cargando módulo...',
  variant = 'generic',
  delayMs = 120,
}) => {
  const [visible, setVisible] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs]);

  if (!visible) {
    return (
      <div className="min-h-[260px]" role="status" aria-live="polite" aria-label={label} />
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="no-print vo-fade-up"
    >
      <span className="sr-only">{label}</span>
      {variant === 'operaciones' ? (
        <OperationsSkeleton />
      ) : variant === 'agenda' ? (
        <ScheduleSkeleton />
      ) : variant === 'mapa' ? (
        <MapSkeleton />
      ) : variant === 'cuadro_mando' ? (
        <BoardSkeleton />
      ) : variant === 'empresas' ? (
        <TableModuleSkeleton kpis={3} />
      ) : (
        <TableModuleSkeleton kpis={4} />
      )}
    </div>
  );
};
