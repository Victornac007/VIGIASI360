import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckSquare, Download, Printer, QrCode, Square, Wrench, X } from 'lucide-react';
import type { ClientAccount, SiteAsset, SiteLocation } from '../types/logistics';
import { buildPrintableQrLabels } from '../utils/qrAssetEngine';
import { createAssetQrLabelsPdfDocument } from '../utils/fieldReportPdfEngine';
import { downloadPdfDocument } from '../utils/reportingExportEngine';
import { QrCodeMatrix } from './QrCodeMatrix';

interface QrLabelPrintModalProps {
  companyName: string;
  assets: SiteAsset[];
  sites: SiteLocation[];
  clients: ClientAccount[];
  initialSelectedIds?: string[];
  title?: string;
  onClose: () => void;
}

export const QrLabelPrintModal: React.FC<QrLabelPrintModalProps> = ({
  companyName,
  assets,
  sites,
  clients,
  initialSelectedIds,
  title = 'Etiquetas QR Adhesivas para Cortinas y Equipos',
  onClose,
}) => {
  const [layout, setLayout] = useState<'standard' | 'compact'>('standard');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    if (initialSelectedIds && initialSelectedIds.length > 0) {
      return new Set(initialSelectedIds);
    }
    return new Set(assets.map((a) => a.id));
  });

  const allLabels = useMemo(
    () => buildPrintableQrLabels(assets, sites, clients, companyName),
    [assets, sites, clients, companyName]
  );

  const visibleLabels = useMemo(
    () => allLabels.filter((l) => selectedIds.has(l.assetId)),
    [allLabels, selectedIds]
  );

  const toggleAsset = (assetId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(assets.map((a) => a.id)));
  const clearAll = () => setSelectedIds(new Set());

  const handleDownloadPdf = () => {
    const selectedAssets = assets.filter((a) => selectedIds.has(a.id));
    if (selectedAssets.length === 0) return;
    const pdfDoc = createAssetQrLabelsPdfDocument({
      companyName,
      assets: selectedAssets,
      sites,
      density: layout,
    });
    downloadPdfDocument(`etiquetas-qr-activos-${selectedAssets.length}.pdf`, pdfDoc);
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 print-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-label-print-title"
    >
      <div className="bg-white w-full sm:max-w-5xl max-h-[94vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden print-modal-shell">
        {/* Top Action Bar (hidden when printing) */}
        <div className="no-print px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
          <div className="min-w-0">
            <h2
              id="qr-label-print-title"
              className="text-base font-bold text-slate-900 flex items-center gap-2"
            >
              <QrCode className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              {title}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Códigos QR reales escaneables desde cámara móvil para pegar en guías, tableros o motores.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={visibleLabels.length === 0}
              onClick={() => window.print()}
              className="min-h-[42px] px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Imprimir ({visibleLabels.length})
            </button>
            <button
              type="button"
              disabled={visibleLabels.length === 0}
              onClick={handleDownloadPdf}
              className="min-h-[42px] px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Descargar .PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar vista de etiquetas QR"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Layout & Selection Controls (hidden when printing) */}
        <div className="no-print px-5 py-3 border-b border-slate-200 bg-slate-50 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLayout('standard')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  layout === 'standard'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Estándar · 2 por fila (Cortinas + ficha)
              </button>
              <button
                type="button"
                onClick={() => setLayout('compact')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  layout === 'compact'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Compacta · 3 por fila
              </button>
            </div>

            {assets.length > 1 && (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 font-medium">
                  Seleccionadas: <strong className="text-slate-900">{selectedIds.size}/{assets.length}</strong>
                </span>
                <button
                  type="button"
                  onClick={selectAll}
                  className="text-blue-700 hover:underline font-semibold cursor-pointer"
                >
                  Todas
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={clearAll}
                  className="text-slate-600 hover:underline font-medium cursor-pointer"
                >
                  Ninguna
                </button>
              </div>
            )}
          </div>

          {assets.length > 1 && (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-0.5">
              {allLabels.map((lbl) => {
                const checked = selectedIds.has(lbl.assetId);
                return (
                  <button
                    key={lbl.assetId}
                    type="button"
                    onClick={() => toggleAsset(lbl.assetId)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                      checked
                        ? 'bg-blue-50 border-blue-200 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    )}
                    <span className="font-mono font-bold">{lbl.qrCode}</span>
                    <span className="truncate max-w-[160px]">{lbl.assetName}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Printable Label Sheet Preview */}
        <div className="flex-1 overflow-y-auto p-5 bg-slate-100/80 print-scroll-body">
          {visibleLabels.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center text-sm text-slate-500">
              Selecciona al menos un equipo arriba para generar su etiqueta QR imprimible.
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 max-w-4xl mx-auto print-paper">
              <div
                className={
                  layout === 'standard'
                    ? 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                    : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3'
                }
              >
                {visibleLabels.map((lbl) => (
                  <article
                    key={lbl.assetId}
                    className="border-2 border-slate-900 rounded-xl p-3 bg-white flex flex-col justify-between gap-2.5 print-avoid-break"
                  >
                    {/* Brand Strip */}
                    <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <div className="w-5 h-5 rounded bg-slate-900 text-white flex items-center justify-center shrink-0">
                          <Wrench className="w-3 h-3" aria-hidden="true" />
                        </div>
                        <span className="text-[11px] font-extrabold uppercase tracking-wide text-slate-900 truncate">
                          {lbl.companyName}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 shrink-0">
                        {lbl.storeCode || lbl.clientCode || 'ACTIVO'}
                      </span>
                    </div>

                    {/* QR + Core Technical Info */}
                    <div className="flex items-center gap-3">
                      <QrCodeMatrix
                        value={lbl.qrPayload}
                        size={layout === 'standard' ? 92 : 76}
                        className="shrink-0 border-slate-300"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-mono text-[11px] font-extrabold text-blue-800 tracking-wide">
                          {lbl.qrCode}
                        </p>
                        <h3 className="text-xs font-extrabold text-slate-900 leading-tight line-clamp-2">
                          {lbl.assetName}
                        </h3>
                        <p className="text-[11px] text-slate-600 leading-tight truncate">
                          {lbl.siteName}
                        </p>
                        {layout === 'standard' && (
                          <div className="pt-1 space-y-0.5 text-[10px] text-slate-700 border-t border-slate-100">
                            <p className="truncate">
                              <span className="text-slate-500">Ubicación:</span> {lbl.zoneInsideStore}
                            </p>
                            <p className="font-mono font-semibold text-slate-900 tabular-nums">
                              {lbl.dimensionsLabel}
                            </p>
                            <p className="truncate text-slate-600">{lbl.motorLabel}</p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Footer instruction */}
                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[9px] text-slate-500">
                      <span>Escanear para ficha y planilla de mantención</span>
                      <span className="font-mono font-semibold text-slate-700">{lbl.category}</span>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
