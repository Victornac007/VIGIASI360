import React from 'react';
import { RefreshCw, WifiOff, AlertTriangle } from 'lucide-react';

export function isChunkLoadError(error: Error | null | undefined): boolean {
  if (!error) return false;
  const msg = `${error.name} ${error.message}`.toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk') ||
    msg.includes('networkerror')
  );
}

interface ModuleErrorBoundaryProps {
  children: React.ReactNode;
  moduleLabel?: string;
  resetKey?: string;
  compact?: boolean;
  onRetry?: () => void;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryCount: number;
}

export class ModuleErrorBoundary extends React.Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, retryCount: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<ModuleErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error) {
    console.error('VigiaOps ModuleErrorBoundary caught:', this.props.moduleLabel ?? 'module', error);
  }

  componentDidUpdate(prevProps: ModuleErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleRetry = () => {
    const chunkError = isChunkLoadError(this.state.error);
    if (chunkError && this.state.retryCount >= 1) {
      window.location.reload();
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      error: null,
      retryCount: prev.retryCount + 1,
    }));
    this.props.onRetry?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const chunkError = isChunkLoadError(this.state.error);
    const label = this.props.moduleLabel?.trim() || 'este módulo';

    if (this.props.compact) {
      return (
        <div
          role="alert"
          className="no-print fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 lg:left-auto lg:translate-x-0 lg:right-6 z-[78] w-[calc(100%-2rem)] max-w-sm bg-white border border-red-200 rounded-2xl p-4 shadow-[var(--shadow-modal)] space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            {chunkError ? (
              <WifiOff className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" aria-hidden="true" />
            )}
            <div className="text-xs text-slate-700 leading-snug">
              <p className="font-semibold text-slate-900">
                No se pudo abrir la ventana solicitada
              </p>
              <p className="mt-0.5">
                {chunkError
                  ? 'Revisa tu señal e intenta nuevamente.'
                  : 'Ocurrió un problema inesperado al mostrar esta sección.'}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="min-h-[36px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Reintentar
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="w-full max-w-lg mx-auto my-6 bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-4 shadow-xs"
      >
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto">
          {chunkError ? (
            <WifiOff className="w-6 h-6 text-amber-700" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-6 h-6 text-red-700" aria-hidden="true" />
          )}
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base font-bold text-slate-900">
            No se pudo cargar {label}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            {chunkError
              ? 'Parece que hubo un corte de conexión al descargar este módulo. Verifica tu señal e intenta nuevamente sin perder tu sesión.'
              : this.state.error?.message ||
                'Ocurrió un error inesperado al mostrar este módulo. Tus datos y borradores locales siguen seguros.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            {chunkError && this.state.retryCount >= 1 ? 'Recargar aplicación' : 'Reintentar'}
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-4 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold rounded-xl cursor-pointer"
          >
            Recargar página
          </button>
        </div>
      </div>
    );
  }
}
