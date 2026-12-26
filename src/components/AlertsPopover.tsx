import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  PackageX,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import type { AlertCategory, AlertsSummary, OperationalAlert } from '../utils/alertsEngine';

interface AlertsPopoverProps {
  summary: AlertsSummary;
  onSelectAlert: (alert: OperationalAlert) => void;
}

type FilterKey = 'todas' | 'criticas' | 'revision' | 'operacion';

const CATEGORY_ICON: Record<AlertCategory, React.FC<{ className?: string }>> = {
  supervisor_review: ClipboardCheck,
  overdue_ot: CalendarClock,
  expiring_permit: ShieldAlert,
  low_stock: PackageX,
  asset_inspection: Wrench,
  critical_finding: AlertTriangle,
};

export const AlertsPopover: React.FC<AlertsPopoverProps> = ({ summary, onSelectAlert }) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('todas');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const filtered = useMemo(() => {
    if (filter === 'criticas') return summary.alerts.filter((a) => a.severity === 'critical');
    if (filter === 'revision') {
      return summary.alerts.filter(
        (a) => a.category === 'supervisor_review' || a.category === 'critical_finding'
      );
    }
    if (filter === 'operacion') {
      return summary.alerts.filter(
        (a) =>
          a.category === 'overdue_ot' ||
          a.category === 'expiring_permit' ||
          a.category === 'low_stock' ||
          a.category === 'asset_inspection'
      );
    }
    return summary.alerts;
  }, [summary.alerts, filter]);

  const badgeTone =
    summary.criticalCount > 0 ? 'bg-red-600 text-white' : 'bg-amber-500 text-white';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          summary.total > 0
            ? `Alertas preventivas (${summary.total} activas)`
            : 'Alertas preventivas'
        }
        title="Alertas preventivas"
        className={`relative min-h-[38px] min-w-[38px] lg:min-h-[40px] lg:min-w-[40px] px-2.5 rounded-xl border inline-flex items-center justify-center transition-colors ${
          open
            ? 'bg-slate-900 border-slate-900 text-white'
            : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
        }`}
      >
        <Bell className="w-4 h-4 shrink-0" aria-hidden="true" />
        {summary.total > 0 && (
          <span
            className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold font-mono inline-flex items-center justify-center tabular-nums shadow-xs ${badgeTone}`}
          >
            {summary.total > 99 ? '99+' : summary.total}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Centro de alertas preventivas"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="no-print fixed sm:absolute right-3 left-3 sm:left-auto sm:right-0 top-[62px] sm:top-[calc(100%+8px)] sm:w-[390px] max-h-[75vh] bg-white border border-slate-200 rounded-2xl shadow-2xl z-[60] flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Alertas preventivas</h2>
                <p className="text-xs text-slate-500">
                  {summary.total === 0
                    ? 'Todo al día en tu operación.'
                    : `${summary.criticalCount} críticas · ${summary.warningCount} por atender`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Cerrar alertas"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-500 inline-flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {summary.total > 0 && (
              <div className="px-3 py-2 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto">
                {(
                  [
                    { key: 'todas', label: `Todas (${summary.total})` },
                    { key: 'criticas', label: `Críticas (${summary.criticalCount})` },
                    { key: 'revision', label: 'Informes' },
                    { key: 'operacion', label: 'Operación' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setFilter(chip.key)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      filter === chip.key
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <div className="px-5 py-10 text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-slate-800">Sin alertas en esta vista</p>
                  <p className="text-xs text-slate-500">
                    Las revisiones pendientes, permisos, stock y vencimientos aparecerán aquí.
                  </p>
                </div>
              ) : (
                filtered.slice(0, 40).map((alert) => {
                  const Icon = CATEGORY_ICON[alert.category];
                  const tone =
                    alert.severity === 'critical'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : alert.severity === 'warning'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-blue-50 text-blue-700 border-blue-200';
                  return (
                    <button
                      key={alert.id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onSelectAlert(alert);
                      }}
                      className="w-full px-4 py-3 text-left hover:bg-slate-50 transition-colors flex items-start gap-3"
                    >
                      <span
                        className={`w-8 h-8 rounded-lg border shrink-0 inline-flex items-center justify-center mt-0.5 ${tone}`}
                      >
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-900 leading-snug">
                          {alert.title}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {alert.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
