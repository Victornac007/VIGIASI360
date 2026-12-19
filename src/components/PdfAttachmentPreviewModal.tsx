import React, { useEffect, useState } from 'react';
import { AlertTriangle, Download, FileText, Loader2, X } from 'lucide-react';
import type { ClosureAttachmentRef } from '../types/logistics';
import {
  formatPdfFileSize,
  pdfDataUrlToBlob,
  triggerPdfDataUrlDownload,
} from '../utils/activityPdfAttachments';

interface PdfAttachmentPreviewModalProps {
  title: string;
  attachment: ClosureAttachmentRef;
  resolvedDataUrl: string | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}

export const PdfAttachmentPreviewModal: React.FC<PdfAttachmentPreviewModalProps> = ({
  title,
  attachment,
  resolvedDataUrl,
  loading,
  error,
  onClose,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!resolvedDataUrl) {
      setBlobUrl(null);
      return;
    }
    const blob = pdfDataUrlToBlob(resolvedDataUrl);
    if (!blob) {
      setBlobUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [resolvedDataUrl]);

  const handleDownload = () => {
    if (!resolvedDataUrl) return;
    triggerPdfDataUrlDownload(attachment.fileName, resolvedDataUrl);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-preview-modal-title"
      className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5"
    >
      <div className="bg-white w-full max-w-4xl h-[88vh] rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-blue-700 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="pdf-preview-modal-title"
                className="text-base font-bold text-slate-900 truncate"
              >
                {title}
              </h2>
              <p className="text-xs text-slate-600 truncate font-mono tabular-nums">
                {attachment.fileName} · {formatPdfFileSize(attachment.sizeBytes)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {resolvedDataUrl && (
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Descargar PDF
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar visor de PDF"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-100 text-slate-700 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 bg-slate-100 relative overflow-hidden flex items-center justify-center">
          {loading ? (
            <div className="text-center space-y-2 p-6">
              <Loader2 className="w-7 h-7 text-blue-700 animate-spin mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">Cargando documento PDF...</p>
            </div>
          ) : error ? (
            <div className="text-center space-y-2 max-w-md p-6">
              <AlertTriangle className="w-7 h-7 text-amber-700 mx-auto" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-900">No se pudo cargar el documento</p>
              <p className="text-xs text-slate-600">{error}</p>
            </div>
          ) : blobUrl ? (
            <iframe
              title={attachment.fileName}
              src={blobUrl}
              className="w-full h-full border-0 bg-white"
            />
          ) : (
            <div className="text-center space-y-3 max-w-md p-6">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-800">
                Vista previa no disponible para este archivo.
              </p>
              {resolvedDataUrl && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  Descargar PDF
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
