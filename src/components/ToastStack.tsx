import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastKind = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

const DEFAULT_TOAST_MS = 4000;

export function inferToastKind(message: string): ToastKind {
  const lower = message.trim().toLowerCase();
  if (
    lower.includes('no se pudo') ||
    lower.includes('error') ||
    lower.includes('inválid') ||
    lower.includes('falló') ||
    lower.includes('rechazad')
  ) {
    return 'error';
  }
  if (
    lower.includes('sin señal') ||
    lower.includes('offline') ||
    lower.includes('cola local') ||
    lower.includes('pendiente') ||
    lower.includes('conflicto') ||
    lower.includes('advertencia') ||
    lower.includes('no encontrad') ||
    lower.includes('bloquead') ||
    lower.includes('debe ') ||
    lower.includes('faltan ') ||
    lower.includes('falta ') ||
    lower.includes('límite')
  ) {
    return 'warning';
  }
  if (
    lower.includes('exportad') ||
    lower.includes('descargad') ||
    lower.includes('restablecid') ||
    lower.includes('espacio activo') ||
    lower.includes('cambiada a') ||
    lower.includes('reconocida') ||
    lower.includes('restauró')
  ) {
    return 'info';
  }
  return 'success';
}

export function useToastQueue() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, kind?: ToastKind, durationMs = DEFAULT_TOAST_MS) => {
      const trimmed = message.trim();
      if (!trimmed) return;
      const resolvedKind = kind ?? inferToastKind(trimmed);
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        const deduped = prev.filter((item) => item.message !== trimmed);
        return [...deduped.slice(-2), { id, kind: resolvedKind, message: trimmed }];
      });

      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    []
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return { toasts, pushToast, dismissToast };
}

type PushToastFn = (message: string, kind?: ToastKind, durationMs?: number) => void;

const ToastContext = createContext<PushToastFn>(() => {});

export const ToastProvider: React.FC<{
  pushToast: PushToastFn;
  children: React.ReactNode;
}> = ({ pushToast, children }) => (
  <ToastContext.Provider value={pushToast}>{children}</ToastContext.Provider>
);

export function useToast(): PushToastFn {
  return useContext(ToastContext);
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TOAST_STYLES: Record<ToastKind, { box: string; iconClass: string; Icon: typeof CheckCircle2 }> = {
  success: {
    box: 'bg-slate-900 text-white border-slate-800',
    iconClass: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  info: {
    box: 'bg-slate-900 text-white border-slate-800',
    iconClass: 'text-blue-400',
    Icon: Info,
  },
  warning: {
    box: 'bg-amber-950 text-amber-50 border-amber-800',
    iconClass: 'text-amber-300',
    Icon: AlertTriangle,
  },
  error: {
    box: 'bg-red-950 text-red-50 border-red-800',
    iconClass: 'text-red-300',
    Icon: AlertTriangle,
  },
};

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="no-print fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 lg:left-auto lg:translate-x-0 lg:right-6 z-[80] w-[calc(100%-2rem)] max-w-sm space-y-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const style = TOAST_STYLES[toast.kind];
        const Icon = style.Icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-[var(--shadow-modal)] text-xs sm:text-sm font-medium ${style.box}`}
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${style.iconClass}`} aria-hidden="true" />
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Cerrar aviso"
              className="p-0.5 -mr-1 text-white/70 hover:text-white rounded-md cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
