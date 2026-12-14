import type {
  ClientAccount,
  ClosureAttachmentRef,
  CompanyCurrency,
  CompanyProfile,
  FieldExecutionRecord,
  InvoiceRecord,
  SiteLocation,
  TechnicalClosureStage,
  WorkOrder,
} from '../types/logistics';
import { SERVICE_TYPE_LABELS } from './montelecConfigEngine.ts';
import { resolveSelectedCollagePhotos } from './reportCurationEngine.ts';

export interface ThreeDocPackageEvaluation {
  hasOc: boolean;
  ocNumber: string;
  hasQuote: boolean;
  quoteNumber: string;
  hasServiceOrder: boolean;
  otFolio: string;
  isReportClosed: boolean;
  isEmergencyWithoutOc: boolean;
  readyCount: number;
  totalRequired: 3;
  canRequestEmergencyOc: boolean;
  canSendTechnicalClosure: boolean;
  missingItems: string[];
  ocFile?: ClosureAttachmentRef;
  quoteFile?: ClosureAttachmentRef;
}

export interface ClosurePipelineSummary {
  enTerrenoCount: number;
  esperandoOcCount: number;
  listoCierreCount: number;
  cierreEnviadoCount: number;
  facturadoCount: number;
  cobradoCount: number;
  pendingBillingEstimate: number;
}

export interface MimeAttachmentInput {
  fileName: string;
  mimeType: string;
  base64Content: string;
}

export interface EmailTemplateDraft {
  to: string;
  cc: string;
  subject: string;
  textBody: string;
}

export function normalizeOcReference(value?: string): string {
  const clean = (value ?? '').trim();
  if (!clean) return '';
  if (/^oc\.?\s+/i.test(clean)) return clean;
  return `OC. ${clean}`;
}

export function formatCompanyCurrency(amount: number, currency: CompanyCurrency = 'USD'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (currency === 'CLP') {
    const rounded = Math.round(safe);
    return `$ ${rounded.toLocaleString('es-CL')}`;
  }
  if (currency === 'EUR') {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 2,
    }).format(safe);
  }
  if (currency === 'MXN' || currency === 'COP' || currency === 'ARS') {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(safe);
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(safe);
}

export function getDefaultTaxRateForCurrency(currency: CompanyCurrency = 'USD'): number {
  if (currency === 'CLP') return 0.19;
  if (currency === 'EUR') return 0.21;
  return 0.16;
}

export function evaluateThreeDocPackage(
  order: WorkOrder,
  fieldReport?: FieldExecutionRecord | null
): ThreeDocPackageEvaluation {
  const ocRaw = (order.purchaseOrderNumber || fieldReport?.purchaseOrderNumber || '').trim();
  const quoteRaw = (order.quoteNumber || fieldReport?.quoteNumber || '').trim();
  const otFolio = (fieldReport?.otFolio || order.otFolio || '').trim();
  const isReportClosed = fieldReport?.status === 'Cerrado Técnico';
  const hasServiceOrder = Boolean(fieldReport && (isReportClosed || order.status === 'Completada'));

  const hasOc = ocRaw.length > 0;
  const hasQuote = quoteRaw.length > 0;

  const isEmergencyOrder =
    order.serviceType === 'correctiva_emergencia' ||
    order.priority === 'Urgente' ||
    Boolean(order.technicalClosure?.isEmergencyWithoutPriorOc);

  const isEmergencyWithoutOc = isEmergencyOrder && !hasOc;

  const missingItems: string[] = [];
  if (!hasOc) missingItems.push('Orden de Compra (OC)');
  if (!hasQuote) missingItems.push('Cotización aprobada');
  if (!hasServiceOrder) missingItems.push('Orden de Servicio / Informe técnico cerrado');

  const readyCount = (hasOc ? 1 : 0) + (hasQuote ? 1 : 0) + (hasServiceOrder ? 1 : 0);

  const attachments = order.technicalClosure?.attachments ?? [];
  const ocFile = attachments.find((a) => a.kind === 'oc');
  const quoteFile = attachments.find((a) => a.kind === 'cotizacion');

  return {
    hasOc,
    ocNumber: ocRaw ? normalizeOcReference(ocRaw) : '',
    hasQuote,
    quoteNumber: quoteRaw,
    hasServiceOrder,
    otFolio,
    isReportClosed,
    isEmergencyWithoutOc,
    readyCount,
    totalRequired: 3,
    canRequestEmergencyOc: isEmergencyWithoutOc && hasServiceOrder && hasQuote,
    canSendTechnicalClosure: hasOc && hasQuote && hasServiceOrder,
    missingItems,
    ocFile,
    quoteFile,
  };
}

export function deriveTechnicalClosureStage(
  order: WorkOrder,
  fieldReport: FieldExecutionRecord | null | undefined,
  invoices: InvoiceRecord[]
): TechnicalClosureStage {
  const linkedInvoices = invoices.filter((inv) => inv.workOrderId === order.id);
  if (linkedInvoices.some((inv) => inv.status === 'Pagada')) {
    return 'cobrado';
  }
  if (linkedInvoices.length > 0) {
    return 'facturado';
  }
  if (order.technicalClosure?.closureSentAt) {
    return 'cierre_enviado';
  }

  const pkg = evaluateThreeDocPackage(order, fieldReport);
  if (pkg.isEmergencyWithoutOc && (pkg.hasServiceOrder || order.status === 'Completada')) {
    return 'esperando_oc_emergencia';
  }
  if (pkg.canSendTechnicalClosure) {
    return 'listo_cierre_tecnico';
  }
  return 'en_terreno';
}

export function getTechnicalClosureStageMeta(stage: TechnicalClosureStage): {
  label: string;
  shortLabel: string;
  toneClass: string;
  bgClass: string;
} {
  switch (stage) {
    case 'esperando_oc_emergencia':
      return {
        label: 'Esperando OC (Emergencia)',
        shortLabel: 'Esperando OC',
        toneClass: 'text-amber-800',
        bgClass: 'bg-amber-50 border-amber-200',
      };
    case 'listo_cierre_tecnico':
      return {
        label: 'Listo para Cierre Técnico',
        shortLabel: 'Listo cierre',
        toneClass: 'text-blue-800',
        bgClass: 'bg-blue-50 border-blue-200',
      };
    case 'cierre_enviado':
      return {
        label: 'Cierre Enviado (Gmail)',
        shortLabel: 'Cierre enviado',
        toneClass: 'text-indigo-800',
        bgClass: 'bg-indigo-50 border-indigo-200',
      };
    case 'facturado':
      return {
        label: 'Facturado · Por cobrar',
        shortLabel: 'Facturado',
        toneClass: 'text-slate-800',
        bgClass: 'bg-slate-100 border-slate-300',
      };
    case 'cobrado':
      return {
        label: 'Cobrado',
        shortLabel: 'Cobrado',
        toneClass: 'text-emerald-800',
        bgClass: 'bg-emerald-50 border-emerald-200',
      };
    default:
      return {
        label: 'En Terreno / Ejecución',
        shortLabel: 'En terreno',
        toneClass: 'text-slate-600',
        bgClass: 'bg-slate-50 border-slate-200',
      };
  }
}

export function getOrderEstimatedNetAmount(order: WorkOrder): number {
  const quoted = Number(order.technicalClosure?.quoteAmount ?? 0);
  if (quoted > 0) return quoted;
  return Math.max(0, Number(order.laborCost || 0) + Number(order.partsCost || 0));
}

export function summarizeClosurePipeline(
  workOrders: WorkOrder[],
  fieldReports: FieldExecutionRecord[],
  invoices: InvoiceRecord[]
): ClosurePipelineSummary {
  const reportByWo = new Map<string, FieldExecutionRecord>();
  for (const r of fieldReports) {
    reportByWo.set(r.workOrderId, r);
  }

  let enTerrenoCount = 0;
  let esperandoOcCount = 0;
  let listoCierreCount = 0;
  let cierreEnviadoCount = 0;
  let facturadoCount = 0;
  let cobradoCount = 0;
  let pendingBillingEstimate = 0;

  for (const wo of workOrders) {
    const stage = deriveTechnicalClosureStage(wo, reportByWo.get(wo.id), invoices);
    if (stage === 'en_terreno') enTerrenoCount += 1;
    if (stage === 'esperando_oc_emergencia') {
      esperandoOcCount += 1;
      pendingBillingEstimate += getOrderEstimatedNetAmount(wo);
    }
    if (stage === 'listo_cierre_tecnico') {
      listoCierreCount += 1;
      pendingBillingEstimate += getOrderEstimatedNetAmount(wo);
    }
    if (stage === 'cierre_enviado') {
      cierreEnviadoCount += 1;
      pendingBillingEstimate += getOrderEstimatedNetAmount(wo);
    }
    if (stage === 'facturado') facturadoCount += 1;
    if (stage === 'cobrado') cobradoCount += 1;
  }

  return {
    enTerrenoCount,
    esperandoOcCount,
    listoCierreCount,
    cierreEnviadoCount,
    facturadoCount,
    cobradoCount,
    pendingBillingEstimate,
  };
}

export function buildEmergencyOcEmailTemplate(params: {
  company?: CompanyProfile | null;
  order: WorkOrder;
  site?: SiteLocation | null;
  client?: ClientAccount | null;
  report?: FieldExecutionRecord | null;
}): EmailTemplateDraft {
  const companyName = params.company?.name || 'AC MONTELEC';
  const currency = params.company?.currency ?? 'CLP';
  const folio = params.report?.otFolio || params.order.otFolio || params.order.code;
  const quote = params.order.quoteNumber || params.report?.quoteNumber || 'Pendiente';
  const siteName = params.site?.name || 'Sucursal atendida';
  const contactName = params.client?.primaryContactName || params.site?.contactName || 'Mandante';
  const to = params.client?.primaryContactEmail || '';
  const estimatedNet = getOrderEstimatedNetAmount(params.order);

  const subject = `Solicitud de OC (Emergencia atendida) — ${siteName} · OT N° ${folio} · ${quote}`;
  const textBody = [
    `Estimado/a ${contactName},`,
    '',
    `Junto con saludar, informamos que nuestra cuadrilla técnica de ${companyName} atendió la emergencia reportada en ${siteName} (${params.order.title}).`,
    '',
    'Resumen de respaldo adjunto para emisión de Orden de Compra (OC):',
    `- Orden de Servicio / OT Folio: N° ${folio}`,
    `- Cotización de emergencia: ${quote}`,
    `- Monto neto referencial: ${formatCompanyCurrency(estimatedNet, currency)}`,
    `- Fecha de ejecución: ${params.report?.executionDate || params.order.scheduledDate}`,
    params.report?.generalObservations ? `- Observación técnica: ${params.report.generalObservations}` : '',
    '',
    'Agradecemos emitir y enviarnos la Orden de Compra (OC) correspondiente para despachar el paquete formal de Cierre Técnico (OC + Cotización + Orden de Servicio) y proceder con la facturación.',
    '',
    `Saludos cordiales,`,
    `${companyName} · Servicio Técnico Industrial`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  return { to, cc: '', subject, textBody };
}

export function buildTechnicalClosureEmailTemplate(params: {
  company?: CompanyProfile | null;
  order: WorkOrder;
  site?: SiteLocation | null;
  client?: ClientAccount | null;
  report?: FieldExecutionRecord | null;
}): EmailTemplateDraft {
  const companyName = params.company?.name || 'AC MONTELEC';
  const currency = params.company?.currency ?? 'CLP';
  const folio = params.report?.otFolio || params.order.otFolio || params.order.code;
  const oc = normalizeOcReference(params.order.purchaseOrderNumber || params.report?.purchaseOrderNumber);
  const quote = params.order.quoteNumber || params.report?.quoteNumber || 'Sin ref.';
  const siteName = params.site?.name || 'Sucursal atendida';
  const serviceLabel = SERVICE_TYPE_LABELS[params.order.serviceType ?? 'preventiva_cortinas'];
  const contactName = params.client?.primaryContactName || params.site?.contactName || 'Equipo de Mantención';
  const to = params.client?.primaryContactEmail || '';
  const estimatedNet = getOrderEstimatedNetAmount(params.order);

  const subject = `Cierre Técnico — ${siteName} · ${oc} · OT N° ${folio}`;
  const textBody = [
    `Estimado/a ${contactName},`,
    '',
    `Enviamos el paquete documental de Cierre Técnico correspondiente al servicio realizado por ${companyName} en ${siteName}:`,
    '',
    'Documentos incluidos en este cierre (3 respaldos):',
    `1. Orden de Compra: ${oc}`,
    `2. Cotización: ${quote} (Neto referencial: ${formatCompanyCurrency(estimatedNet, currency)})`,
    `3. Orden de Servicio / Informe Técnico: OT N° ${folio} (${serviceLabel})`,
    '',
    `Trabajo ejecutado: ${params.order.title}`,
    `Fecha de ejecución: ${params.report?.executionDate || params.order.scheduledDate} (${params.report?.startTime || params.order.scheduledTime}${params.report?.endTime ? ` – ${params.report.endTime}` : ''})`,
    params.report?.recommendations ? `Recomendaciones técnicas: ${params.report.recommendations}` : '',
    '',
    'Quedamos atentos a su conformidad técnica / HES para proceder con la emisión de factura y cobro.',
    '',
    `Saludos cordiales,`,
    `${companyName} · Ingeniería Eléctrica & Cortinas Metálicas`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  return { to, cc: '', subject, textBody };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOfficialClosureHtmlAttachment(params: {
  company?: CompanyProfile | null;
  order: WorkOrder;
  site?: SiteLocation | null;
  client?: ClientAccount | null;
  report?: FieldExecutionRecord | null;
}): { fileName: string; mimeType: string; html: string } {
  const companyName = params.company?.name || 'AC MONTELEC';
  const folio = params.report?.otFolio || params.order.otFolio || params.order.code;
  const safeFolio = folio.replace(/[^a-zA-Z0-9_-]/g, '_');
  const oc = normalizeOcReference(params.order.purchaseOrderNumber || params.report?.purchaseOrderNumber) || 'Pendiente OC';
  const quote = params.order.quoteNumber || params.report?.quoteNumber || 'N/A';

  const sheetsHtml = (params.report?.sheets ?? [])
    .map((sheet) => {
      const ok = sheet.items.filter((i) => i.status === 'OK').length;
      const r = sheet.items.filter((i) => i.status === 'R').length;
      const x = sheet.items.filter((i) => i.status === 'X').length;
      const rows = sheet.items
        .map(
          (item, idx) =>
            `<tr><td style="padding:4px 6px;border:1px solid #cbd5e1;">${idx + 1}. ${escapeHtml(item.label)}</td><td style="padding:4px 6px;border:1px solid #cbd5e1;text-align:center;font-weight:700;">${escapeHtml(item.status ?? '-')}</td><td style="padding:4px 6px;border:1px solid #cbd5e1;">${escapeHtml(item.note ?? '')}</td></tr>`
        )
        .join('');
      return `
        <h3 style="margin:18px 0 6px;font-size:14px;">${escapeHtml(sheet.curtainLabel)} (${escapeHtml(sheet.operationMode)})</h3>
        <p style="margin:0 0 8px;font-size:12px;color:#475569;">Resumen 22 pts: OK ${ok} · Reparar (R) ${r} · Malo/Cambiar (X) ${x}</p>
        <table style="width:100%;border-collapse:collapse;font-size:11px;">
          <thead><tr style="background:#f1f5f9;"><th style="padding:5px;border:1px solid #cbd5e1;text-align:left;">Punto técnico</th><th style="padding:5px;border:1px solid #cbd5e1;">Estado</th><th style="padding:5px;border:1px solid #cbd5e1;text-align:left;">Observación</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      `;
    })
    .join('');

  const attendanceRows = (params.report?.technicianAttendance ?? [])
    .filter((t) => t.present)
    .map(
      (t) =>
        `<li>${escapeHtml(t.displayName)} · RUT ${escapeHtml(t.rut || 'N/A')} · ${escapeHtml(t.checkInTime)}–${escapeHtml(t.checkOutTime)}</li>`
    )
    .join('');

  const curatedCollage = params.report ? resolveSelectedCollagePhotos(params.report) : null;
  const collageSummaryHtml =
    curatedCollage && curatedCollage.selectedCandidates.length > 0
      ? `<h3 style="font-size:13px;margin:14px 0 6px;">Evidencia Fotográfica Seleccionada (${curatedCollage.selectedCandidates.length} de ${curatedCollage.allCandidates.length} fotos)</h3>
         <ul style="font-size:11px;margin:0 0 12px 18px;color:#334155;">
           ${curatedCollage.selectedCandidates
             .map(
               (c, i) =>
                 `<li>#${i + 1} [${escapeHtml(c.badgeLabel)}] ${escapeHtml(c.title)}${c.note ? ` — ${escapeHtml(c.note)}` : ''}</li>`
             )
             .join('')}
         </ul>`
      : '';

  const officeReviewHtml =
    params.report?.officeReview?.status === 'Aprobado Oficina'
      ? `<div style="margin-top:14px;padding:10px 12px;border:1px solid #059669;background:#ecfdf5;border-radius:6px;font-size:11px;color:#065f46;">
           <strong>Visado Técnico en Oficina:</strong> Aprobado por ${escapeHtml(params.report.officeReview.reviewedByName || 'Supervisión')}
           ${params.report.officeReview.reviewedByRut ? ` (RUT ${escapeHtml(params.report.officeReview.reviewedByRut)})` : ''}
           ${params.report.officeReview.reviewedAt ? ` · ${escapeHtml(params.report.officeReview.reviewedAt.slice(0, 16).replace('T', ' '))}` : ''}
           ${params.report.officeReview.notes ? `<br/><em>${escapeHtml(params.report.officeReview.notes)}</em>` : ''}
         </div>`
      : '';

  const html = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>Orden de Servicio N° ${escapeHtml(folio)} — ${escapeHtml(companyName)}</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:820px;margin:0 auto;padding:24px;">
  <div style="border-bottom:2px solid #0f172a;padding-bottom:12px;margin-bottom:16px;">
    <h1 style="margin:0;font-size:20px;">${escapeHtml(companyName)} — Orden de Servicio / Informe Técnico</h1>
    <p style="margin:4px 0 0;font-size:12px;color:#475569;">Folio OT N° ${escapeHtml(folio)} · ${escapeHtml(oc)} · Cotización ${escapeHtml(quote)}</p>
  </div>
  <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px;">
    <tr><td style="padding:6px;border:1px solid #cbd5e1;"><strong>Cliente:</strong> ${escapeHtml(params.client?.name || 'Cliente')}</td><td style="padding:6px;border:1px solid #cbd5e1;"><strong>Sucursal:</strong> ${escapeHtml(params.site?.name || '')}</td></tr>
    <tr><td style="padding:6px;border:1px solid #cbd5e1;"><strong>Servicio:</strong> ${escapeHtml(SERVICE_TYPE_LABELS[params.order.serviceType ?? 'preventiva_cortinas'])}</td><td style="padding:6px;border:1px solid #cbd5e1;"><strong>Fecha:</strong> ${escapeHtml(params.report?.executionDate || params.order.scheduledDate)}</td></tr>
    <tr><td colspan="2" style="padding:6px;border:1px solid #cbd5e1;"><strong>Trabajo:</strong> ${escapeHtml(params.order.title)}</td></tr>
  </table>
  ${attendanceRows ? `<h3 style="font-size:13px;margin:12px 0 4px;">Técnicos asistentes</h3><ul style="font-size:12px;margin:0 0 12px 18px;">${attendanceRows}</ul>` : ''}
  ${sheetsHtml}
  ${collageSummaryHtml}
  ${params.report?.generalObservations ? `<p style="margin-top:14px;font-size:12px;"><strong>Observaciones generales:</strong> ${escapeHtml(params.report.generalObservations)}</p>` : ''}
  ${params.report?.recommendations ? `<p style="margin-top:6px;font-size:12px;"><strong>Recomendaciones:</strong> ${escapeHtml(params.report.recommendations)}</p>` : ''}
  ${officeReviewHtml}
  <p style="margin-top:18px;font-size:11px;color:#64748b;">Documento generado desde la plataforma operativa de ${escapeHtml(companyName)} para respaldo de cierre técnico y cobro.</p>
</body>
</html>`;

  return {
    fileName: `OrdenServicio_OT_${safeFolio}.html`,
    mimeType: 'text/html',
    html,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return bytesToBase64(bytes);
}

export function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function encodeMimeHeaderUtf8(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
}

export function extractBase64FromDataUrl(dataUrl?: string): string | null {
  if (!dataUrl) return null;
  const idx = dataUrl.indexOf('base64,');
  if (idx === -1) return null;
  return dataUrl.slice(idx + 7).replace(/\s+/g, '');
}

function wrapBase6476(b64: string): string {
  return b64.replace(/.{1,76}/g, '$&\r\n').replace(/\r\n$/, '');
}

export function buildRawMimeMessage(params: {
  to: string;
  cc?: string;
  subject: string;
  textBody: string;
  attachments?: MimeAttachmentInput[];
}): string {
  const toClean = params.to.replace(/[\r\n]+/g, '').trim();
  const ccClean = (params.cc ?? '').replace(/[\r\n]+/g, '').trim();
  const boundary = `vigiaops_boundary_${Date.now().toString(36)}`;
  const attachments = params.attachments ?? [];

  const headers: string[] = [
    `To: ${toClean}`,
    ...(ccClean ? [`Cc: ${ccClean}`] : []),
    `Subject: ${encodeMimeHeaderUtf8(params.subject)}`,
    'MIME-Version: 1.0',
  ];

  let mimeSource = '';
  if (attachments.length === 0) {
    headers.push('Content-Type: text/plain; charset="UTF-8"');
    headers.push('Content-Transfer-Encoding: base64');
    mimeSource = `${headers.join('\r\n')}\r\n\r\n${wrapBase6476(utf8ToBase64(params.textBody))}`;
  } else {
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    const parts: string[] = [
      [
        `--${boundary}`,
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase6476(utf8ToBase64(params.textBody)),
      ].join('\r\n'),
    ];

    for (const att of attachments) {
      const safeName = att.fileName.replace(/["\r\n]/g, '_');
      parts.push(
        [
          `--${boundary}`,
          `Content-Type: ${att.mimeType}; name="${safeName}"`,
          `Content-Disposition: attachment; filename="${safeName}"`,
          'Content-Transfer-Encoding: base64',
          '',
          wrapBase6476(att.base64Content),
        ].join('\r\n')
      );
    }
    parts.push(`--${boundary}--`);
    mimeSource = `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
  }

  return toBase64Url(utf8ToBase64(mimeSource));
}
