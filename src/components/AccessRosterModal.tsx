import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  Printer,
  Send,
  X,
} from 'lucide-react';
import type {
  ClientAccount,
  CrewTeam,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import { REFERENCE_DATE_ISO } from '../data/seedData';
import { buildAccessRosterDocument } from '../utils/montelecConfigEngine';
import { createAccessRosterPdfDocument } from '../utils/fieldReportPdfEngine';
import { downloadPdfDocument } from '../utils/reportingExportEngine';
import { ClientLogoBadge } from './ClientLogoBadge';

interface AccessRosterModalProps {
  companyName: string;
  order: WorkOrder;
  site?: SiteLocation;
  client?: ClientAccount;
  crew?: CrewTeam;
  users: UserProfile[];
  onClose: () => void;
  onMarkAccessRosterSent: (orderId: string) => void;
}

export const AccessRosterModal: React.FC<AccessRosterModalProps> = ({
  companyName,
  order,
  site,
  client,
  crew,
  users,
  onClose,
  onMarkAccessRosterSent,
}) => {
  const [copied, setCopied] = useState(false);

  const doc = useMemo(
    () =>
      buildAccessRosterDocument({
        companyName,
        order,
        site,
        client,
        crew,
        users,
        referenceDateIso: REFERENCE_DATE_ISO,
      }),
    [companyName, order, site, client, crew, users]
  );

  const handleCopyWhatsapp = async () => {
    try {
      await navigator.clipboard.writeText(doc.whatsappMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadCsv = () => {
    const blob = new Blob([`\uFEFF${doc.csvContent}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nomina-acceso-${order.code.toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    const pdfDoc = createAccessRosterPdfDocument(doc);
    const safeCode = order.code.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    downloadPdfDocument(`nomina-acceso-${safeCode}.pdf`, pdfDoc);
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="access-roster-title"
      className="print-modal-backdrop fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="print-modal-shell w-full sm:max-w-2xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <ClientLogoBadge
              name={client?.name ?? doc.clientName}
              code={client?.code}
              logoUrl={client?.logoUrl}
              accentColor={client?.accentColor ?? 'blue'}
              size="md"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-mono text-slate-500">
                {doc.companyName} · {doc.workOrderCode}
                {order.purchaseOrderNumber
                  ? ` · ${order.purchaseOrderNumber.trim().toUpperCase().startsWith('OC') ? order.purchaseOrderNumber.trim() : `OC ${order.purchaseOrderNumber.trim()}`}`
                  : ''}
              </p>
              <h3 id="access-roster-title" className="text-base font-bold text-slate-900 truncate">
                Nómina de acceso previa — {doc.siteName}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {doc.clientName} · Visita {doc.scheduledDate} ({doc.scheduledWindow})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar nómina de acceso"
            className="no-print min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="print-scroll-body print-paper p-5 overflow-y-auto space-y-4 flex-1">
          {/* Status / Lead-Time Warning */}
          {order.accessRosterSentAt ? (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              <span>
                Nómina marcada como enviada ({order.accessRosterSentAt.slice(0, 16).replace('T', ' ')})
                {order.accessRosterSentBy ? ` por ${order.accessRosterSentBy}` : ''}.
              </span>
            </div>
          ) : doc.needsUrgentSend ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                <strong>Envío prioritario requerido:</strong> Este cliente exige nómina{' '}
                {doc.leadDaysRequired} días antes de la visita y aún no registra envío.
              </span>
            </div>
          ) : null}

          {doc.missingRutCount > 0 && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              Atención: {doc.missingRutCount}{' '}
              {doc.missingRutCount === 1 ? 'técnico no tiene' : 'técnicos no tienen'} RUT / Carnet registrado en la Planilla de Personal.
            </div>
          )}

          {/* Visit & Vehicle Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div>
              <span className="block text-[11px] text-slate-500">Cuadrilla / Unidad</span>
              <span className="font-semibold text-slate-900">{doc.crewName}</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Patente vehículo</span>
              <span className="font-mono font-bold text-slate-900">{doc.vehiclePlate}</span>
            </div>
            <div>
              <span className="block text-[11px] text-slate-500">Servicio / OC</span>
              <span className="font-medium text-slate-900">
                {doc.serviceLabel} · {doc.purchaseOrderNumber}
              </span>
            </div>
          </div>

          {/* Technicians Roster Table */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900">
                Personal técnico acreditado ({doc.technicians.length})
              </span>
              <span className="text-slate-500">Con Cédula de Identidad / RUT</span>
            </div>

            {doc.technicians.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Asigna una cuadrilla a esta orden para incluir automáticamente los técnicos y sus RUT.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      <th className="py-2.5 pl-4 pr-2">#</th>
                      <th className="py-2.5 px-2">Nombre completo</th>
                      <th className="py-2.5 px-2">RUT / Carnet</th>
                      <th className="py-2.5 px-2">Mutual</th>
                      <th className="py-2.5 px-2">Cargo</th>
                      <th className="py-2.5 pl-2 pr-4">Teléfono</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {doc.technicians.map((tech, idx) => (
                      <tr key={tech.uid}>
                        <td className="py-2.5 pl-4 pr-2 font-mono text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-2 font-semibold text-slate-900">
                          {tech.displayName}
                        </td>
                        <td
                          className={`py-2.5 px-2 font-mono tabular-nums whitespace-nowrap ${
                            tech.rut ? 'font-semibold text-slate-900' : 'font-semibold text-red-700'
                          }`}
                        >
                          {tech.rut || 'RUT PENDIENTE'}
                        </td>
                        <td className="py-2.5 px-2 text-slate-600">{tech.mutual || '—'}</td>
                        <td className="py-2.5 px-2 text-slate-600">{tech.jobTitle}</td>
                        <td className="py-2.5 pl-2 pr-4 font-mono text-slate-600 whitespace-nowrap">
                          {tech.phone || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* WhatsApp / Email Text Preview */}
          <div className="no-print space-y-1.5">
            <p className="text-xs font-semibold text-slate-700">
              Mensaje listo para enviar por WhatsApp o Correo al mandante
            </p>
            <pre className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-700 whitespace-pre-wrap leading-relaxed max-h-44 overflow-y-auto">
              {doc.whatsappMessage}
            </pre>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="no-print px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyWhatsapp}
              className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  Texto copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copiar WhatsApp / Correo
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="min-h-[40px] px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              Descargar .PDF
            </button>
          </div>

          <button
            type="button"
            onClick={() => onMarkAccessRosterSent(order.id)}
            className="min-h-[40px] px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {order.accessRosterSentAt ? 'Reconfirmar envío' : 'Marcar nómina enviada'}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
