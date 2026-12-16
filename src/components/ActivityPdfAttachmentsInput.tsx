import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ClosureAttachmentRef } from '../types/logistics';
import {
  formatPdfFileSize,
  readPdfFileToAttachment,
  type ActivityPdfKind,
} from '../utils/activityPdfAttachments';

interface ActivityPdfAttachmentsInputProps {
  otPdf: ClosureAttachmentRef | null;
  ocPdf: ClosureAttachmentRef | null;
  onChangeOtPdf: (att: ClosureAttachmentRef | null) => void;
  onChangeOcPdf: (att: ClosureAttachmentRef | null) => void;
  onPreviewPdf?: (att: ClosureAttachmentRef) => void;
}

export const ActivityPdfAttachmentsInput: React.FC<ActivityPdfAttachmentsInputProps> = ({
  otPdf,
  ocPdf,
  onChangeOtPdf,
  onChangeOcPdf,
  onPreviewPdf,
}) => {
  const otInputRef = useRef<HTMLInputElement | null>(null);
  const ocInputRef = useRef<HTMLInputElement | null>(null);
  const [loadingKind, setLoadingKind] = useState<ActivityPdfKind | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOverKind, setDragOverKind] = useState<ActivityPdfKind | null>(null);

  const handleSelectedFile = async (file: File | undefined, kind: ActivityPdfKind) => {
    if (!file) return;
    setLoadingKind(kind);
    setUploadError(null);
    try {
      const attachment = await readPdfFileToAttachment(file, kind);
      if (kind === 'orden_servicio') {
        onChangeOtPdf(attachment);
      } else {
        onChangeOcPdf(attachment);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'No se pudo adjuntar el PDF.');
    } finally {
      setLoadingKind(null);
    }
  };

  const renderSlot = (opts: {
    kind: ActivityPdfKind;
    title: string;
    subtitle: string;
    attachment: ClosureAttachmentRef | null;
    inputRef: React.RefObject<HTMLInputElement | null>;
    onRemove: () => void;
  }) => {
    const isBusy = loadingKind === opts.kind;
    const isDragging = dragOverKind === opts.kind;

    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverKind(opts.kind);
        }}
        onDragLeave={() => setDragOverKind(null)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverKind(null);
          const dropped = e.dataTransfer.files?.[0];
          void handleSelectedFile(dropped, opts.kind);
        }}
        className={`rounded-xl border p-3.5 transition-colors ${
          opts.attachment
            ? 'bg-emerald-50/60 border-emerald-300'
            : isDragging
            ? 'bg-blue-50 border-blue-500 border-dashed'
            : 'bg-slate-50 border-slate-200 border-dashed hover:border-slate-300'
        }`}
      >
        <input
          ref={opts.inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            void handleSelectedFile(picked, opts.kind);
          }}
        />

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
              {opts.attachment ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              ) : (
                <FileText className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
              )}
              <span>{opts.title}</span>
            </p>
            <p className="text-xs text-slate-600 mt-0.5">{opts.subtitle}</p>
          </div>
        </div>

        {opts.attachment ? (
          <div className="mt-3 space-y-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate" title={opts.attachment.fileName}>
                {opts.attachment.fileName}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-emerald-800">
                PDF adjunto · {formatPdfFileSize(opts.attachment.sizeBytes)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onPreviewPdf && (
                <button
                  type="button"
                  onClick={() => onPreviewPdf(opts.attachment!)}
                  className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-blue-700" aria-hidden="true" />
                  Ver PDF
                </button>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => opts.inputRef.current?.click()}
                className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                Cambiar
              </button>
              <button
                type="button"
                onClick={opts.onRemove}
                aria-label={`Quitar ${opts.title}`}
                className="min-h-[40px] px-2.5 py-1.5 bg-white border border-red-200 hover:bg-red-50 text-red-700 text-xs font-semibold rounded-lg inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Quitar
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => opts.inputRef.current?.click()}
              className="w-full min-h-[44px] px-3.5 py-2 bg-white border border-slate-300 hover:border-blue-600 hover:bg-blue-50/40 text-slate-900 text-xs sm:text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-4 h-4 text-blue-700 shrink-0" aria-hidden="true" />
              {isBusy ? 'Cargando PDF...' : `Adjuntar ${opts.title}`}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-bold text-slate-700">
          Documentos PDF de respaldo (opcionales al crear)
        </span>
        <span className="text-[11px] font-mono tabular-nums text-slate-500">
          Formato PDF · máx. 650 KB por archivo
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {renderSlot({
          kind: 'orden_servicio',
          title: 'PDF de la OT',
          subtitle: 'Orden de Trabajo emitida o respaldo',
          attachment: otPdf,
          inputRef: otInputRef,
          onRemove: () => onChangeOtPdf(null),
        })}

        {renderSlot({
          kind: 'oc',
          title: 'PDF de la OC',
          subtitle: 'Orden de Compra del cliente',
          attachment: ocPdf,
          inputRef: ocInputRef,
          onRemove: () => onChangeOcPdf(null),
        })}
      </div>

      {uploadError && (
        <p role="alert" className="text-xs font-semibold text-red-700">
          {uploadError}
        </p>
      )}
    </div>
  );
};
