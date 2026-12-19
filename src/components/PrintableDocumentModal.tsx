import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { FileDown, Printer, X } from 'lucide-react';

interface PrintableDocumentModalProps {
  title: string;
  subtitle?: string;
  companyName: string;
  documentCode?: string;
  issuedBy?: string;
  maxWidthClass?: string;
  onDownloadPdf: () => void;
  onClose: () => void;
  children: React.ReactNode;
}

export const PrintableDocumentModal: React.FC<PrintableDocumentModalProps> = ({
  title,
  subtitle,
  companyName,
  documentCode,
  issuedBy,
  maxWidthClass = 'max-w-5xl',
  onDownloadPdf,
  onClose,
  children,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Vista imprimible · ${title}`}
      className="print-modal-backdrop fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-2 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className={`print-modal-shell w-full ${maxWidthClass} max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-modal)] flex flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Screen Toolbar (hidden when printing) */}
        <div className="no-print px-4 sm:px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-900 truncate">{title}</p>
            <p className="text-[11px] text-slate-500">
              Imprime directamente sin descargar o descarga el documento en formato .PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onDownloadPdf}
              className="min-h-[38px] px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              Descargar .PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista previa"
              className="min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 rounded-lg inline-flex items-center gap-1 text-xs cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Cerrar
            </button>
          </div>
        </div>

        {/* Printable Sheet */}
        <div className="print-scroll-body overflow-y-auto p-3 sm:p-6 bg-slate-100">
          <div className="print-paper bg-white border border-slate-200 rounded-xl p-5 sm:p-7 space-y-5 text-slate-900">
            <header className="border-b-2 border-slate-900 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                  {companyName} · VigiaOps
                  {documentCode ? ` · ${documentCode}` : ''}
                </p>
                <h2 className="text-lg font-bold text-slate-900 mt-0.5">{title}</h2>
                {subtitle && <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>}
              </div>
              <div className="text-xs text-slate-600 sm:text-right font-mono tabular-nums space-y-0.5">
                <p>Emitido: {new Date().toISOString().slice(0, 16).replace('T', ' ')}</p>
                {issuedBy && <p>Responsable: {issuedBy}</p>}
              </div>
            </header>

            {children}

            <footer className="pt-3 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 font-mono">
              <span>VigiaOps · {companyName}</span>
              <span>Documento operativo oficial</span>
            </footer>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
};
