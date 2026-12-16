import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  Mail,
  Paperclip,
  Printer,
  Receipt,
  Send,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ClientAccount,
  ClosureAttachmentRef,
  ClosureEmailLog,
  CompanyProfile,
  FieldExecutionRecord,
  InvoiceRecord,
  SiteLocation,
  UserProfile,
  WorkOrder,
} from '../types/logistics';
import {
  getCachedGmailAccessToken,
  getCachedGmailAccountEmail,
  requestGmailSendToken,
} from '../firebase';
import { sendClosureEmailViaGmail } from '../services/gmailClosureService';
import {
  buildEmergencyOcEmailTemplate,
  buildOfficialClosureHtmlAttachment,
  buildRawMimeMessage,
  buildTechnicalClosureEmailTemplate,
  deriveTechnicalClosureStage,
  evaluateThreeDocPackage,
  extractBase64FromDataUrl,
  formatCompanyCurrency,
  getOrderEstimatedNetAmount,
  getTechnicalClosureStageMeta,
  normalizeOcReference,
  utf8ToBase64,
  type MimeAttachmentInput,
} from '../utils/technicalClosureEngine';
import {
  createFieldReportPdfDocument,
  pdfDocumentToBase64,
} from '../utils/fieldReportPdfEngine';
import { downloadPdfDocument } from '../utils/reportingExportEngine';

interface TechnicalClosureModalProps {
  company: CompanyProfile | null;
  order: WorkOrder;
  site?: SiteLocation;
  client?: ClientAccount;
  fieldReport?: FieldExecutionRecord;
  existingInvoice?: InvoiceRecord;
  currentUser: UserProfile;
  isSandboxMode: boolean;
  onClose: () => void;
  onSaveWorkOrderClosure: (updatedOrder: WorkOrder, auditSummary: string) => void;
  onCreateInvoiceFromClosure?: (order: WorkOrder) => void;
  onOpenFieldReportPrint?: (workOrderId: string) => void;
  onOpenFieldExecution?: (workOrderId: string) => void;
  onResolveOrderPdfDataUrl?: (
    order: WorkOrder,
    attachment: ClosureAttachmentRef
  ) => Promise<string | null>;
}

const MAX_ATTACHMENT_BYTES = 350 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

export const TechnicalClosureModal: React.FC<TechnicalClosureModalProps> = ({
  company,
  order,
  site,
  client,
  fieldReport,
  existingInvoice,
  currentUser,
  isSandboxMode,
  onClose,
  onSaveWorkOrderClosure,
  onCreateInvoiceFromClosure,
  onOpenFieldReportPrint,
  onOpenFieldExecution,
  onResolveOrderPdfDataUrl,
}) => {
  const currency = company?.currency ?? 'CLP';

  // Local editable commercial refs
  const [ocInput, setOcInput] = useState(
    order.purchaseOrderNumber || fieldReport?.purchaseOrderNumber || ''
  );
  const [quoteInput, setQuoteInput] = useState(
    order.quoteNumber || fieldReport?.quoteNumber || ''
  );
  const [quoteAmountInput, setQuoteAmountInput] = useState(
    String(getOrderEstimatedNetAmount(order))
  );
  const [attachments, setAttachments] = useState<ClosureAttachmentRef[]>(
    order.technicalClosure?.attachments ?? []
  );
  const [closureNotes, setClosureNotes] = useState(order.technicalClosure?.notes ?? '');

  // Quick emergency OC registration input
  const [incomingOcInput, setIncomingOcInput] = useState('');

  // Working virtual order reflecting live edits
  const draftOrder: WorkOrder = useMemo(
    () => ({
      ...order,
      purchaseOrderNumber: ocInput.trim(),
      quoteNumber: quoteInput.trim(),
      technicalClosure: {
        ...order.technicalClosure,
        quoteAmount: Math.max(0, Number(quoteAmountInput) || 0),
        attachments,
        notes: closureNotes.trim() || undefined,
      },
    }),
    [order, ocInput, quoteInput, quoteAmountInput, attachments, closureNotes]
  );

  const pkg = useMemo(
    () => evaluateThreeDocPackage(draftOrder, fieldReport),
    [draftOrder, fieldReport]
  );
  const stage = useMemo(
    () =>
      deriveTechnicalClosureStage(
        draftOrder,
        fieldReport,
        existingInvoice ? [existingInvoice] : []
      ),
    [draftOrder, fieldReport, existingInvoice]
  );
  const stageMeta = getTechnicalClosureStageMeta(stage);

  const [sendMode, setSendMode] = useState<'solicitud_oc_emergencia' | 'cierre_tecnico'>(
    pkg.isEmergencyWithoutOc ? 'solicitud_oc_emergencia' : 'cierre_tecnico'
  );

  // Sync default mode when OC gets registered
  useEffect(() => {
    if (!pkg.isEmergencyWithoutOc && sendMode === 'solicitud_oc_emergencia' && pkg.hasOc) {
      setSendMode('cierre_tecnico');
    }
  }, [pkg.isEmergencyWithoutOc, pkg.hasOc, sendMode]);

  const initialTemplate = useMemo(() => {
    return sendMode === 'solicitud_oc_emergencia'
      ? buildEmergencyOcEmailTemplate({ company, order: draftOrder, site, client, report: fieldReport })
      : buildTechnicalClosureEmailTemplate({ company, order: draftOrder, site, client, report: fieldReport });
  }, [sendMode, company, draftOrder, site, client, fieldReport]);

  const [emailTo, setEmailTo] = useState(
    order.technicalClosure?.closureSentTo || initialTemplate.to || ''
  );
  const [emailCc, setEmailCc] = useState('');
  const [emailSubject, setEmailSubject] = useState(initialTemplate.subject);
  const [emailBody, setEmailBody] = useState(initialTemplate.textBody);

  // Refresh subject & body when switching mode or when OC/Quote change
  useEffect(() => {
    setEmailSubject(initialTemplate.subject);
    setEmailBody(initialTemplate.textBody);
    if (!emailTo && initialTemplate.to) {
      setEmailTo(initialTemplate.to);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendMode, draftOrder.purchaseOrderNumber, draftOrder.quoteNumber]);

  // Gmail OAuth in-memory status
  const [gmailToken, setGmailToken] = useState<string | null>(() => getCachedGmailAccessToken());
  const [gmailEmail, setGmailEmail] = useState<string | null>(() => getCachedGmailAccountEmail());
  const [connectingGmail, setConnectingGmail] = useState(false);

  // Confirmation dialog & feedback state
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [downloadingOfficialPdf, setDownloadingOfficialPdf] = useState(false);

  const officialPdfFileName = useMemo(() => {
    const rawFolio = (pkg.otFolio || order.code || 'OT').replace(/[^a-zA-Z0-9_-]/g, '_');
    return `Informe_Cierre_OT_${rawFolio}.pdf`;
  }, [pkg.otFolio, order.code]);

  const officialHtmlAtt = useMemo(
    () =>
      buildOfficialClosureHtmlAttachment({
        company,
        order: draftOrder,
        site,
        client,
        report: fieldReport,
      }),
    [company, draftOrder, site, client, fieldReport]
  );

  const canAttachOfficialPdf = Boolean(pkg.hasServiceOrder && fieldReport && company);

  const plannedAttachmentNames = useMemo(() => {
    const names: string[] = [];
    if (canAttachOfficialPdf) {
      names.push(officialPdfFileName);
    } else if (pkg.hasServiceOrder) {
      names.push(officialHtmlAtt.fileName);
    }
    for (const att of attachments) {
      if (sendMode === 'solicitud_oc_emergencia' && att.kind === 'oc') continue;
      names.push(att.fileName);
    }
    return names;
  }, [canAttachOfficialPdf, officialPdfFileName, pkg.hasServiceOrder, officialHtmlAtt.fileName, attachments, sendMode]);

  const handleDownloadOfficialPdf = async () => {
    if (!company || !fieldReport) return;
    setDownloadingOfficialPdf(true);
    setErrorMsg(null);
    try {
      const pdfDoc = await createFieldReportPdfDocument({
        docType: 'completo',
        company,
        order: draftOrder,
        site,
        client,
        report: fieldReport,
      });
      downloadPdfDocument(officialPdfFileName, pdfDoc);
      setSuccessMsg(`Dossier oficial descargado (${officialPdfFileName}).`);
    } catch {
      setErrorMsg('No se pudo generar la vista previa del PDF adjunto.');
    } finally {
      setDownloadingOfficialPdf(false);
    }
  };

  const handleUploadAttachment = async (
    kind: 'oc' | 'cotizacion',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setErrorMsg(
        `El archivo "${file.name}" supera el límite de 350 KB para adjunto rápido. Comprime el PDF o imagen e intenta nuevamente.`
      );
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const nextAtt: ClosureAttachmentRef = {
        id: `att-${kind}-${Date.now()}`,
        kind,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl,
        uploadedAt: new Date().toISOString(),
      };
      setAttachments((prev) => [...prev.filter((a) => a.kind !== kind), nextAtt]);
      setErrorMsg(null);
      setSuccessMsg(`Archivo "${file.name}" adjuntado como respaldo de ${kind === 'oc' ? 'OC' : 'Cotización'}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo cargar el archivo.');
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const handleSaveRefsOnly = () => {
    const normalizedOc = ocInput.trim() ? normalizeOcReference(ocInput) : '';
    const updated: WorkOrder = {
      ...draftOrder,
      purchaseOrderNumber: normalizedOc,
      quoteNumber: quoteInput.trim(),
      technicalClosure: {
        ...draftOrder.technicalClosure,
        ocReceivedAt:
          normalizedOc && !order.purchaseOrderNumber
            ? new Date().toISOString()
            : order.technicalClosure?.ocReceivedAt,
      },
    };
    setOcInput(normalizedOc);
    onSaveWorkOrderClosure(
      updated,
      `Actualizados respaldos comerciales de ${order.code} (${normalizedOc || 'Sin OC'} · ${quoteInput.trim() || 'Sin cotización'}).`
    );
    setSuccessMsg('Respaldos comerciales guardados en la orden de trabajo.');
    setErrorMsg(null);
  };

  const handleRegisterReceivedEmergencyOc = () => {
    const clean = incomingOcInput.trim();
    if (!clean) {
      setErrorMsg('Ingresa el número de Orden de Compra (OC) recibida del mandante.');
      return;
    }
    const normalized = normalizeOcReference(clean);
    const nowIso = new Date().toISOString();
    setOcInput(normalized);
    setIncomingOcInput('');
    const updated: WorkOrder = {
      ...draftOrder,
      purchaseOrderNumber: normalized,
      technicalClosure: {
        ...draftOrder.technicalClosure,
        ocReceivedAt: nowIso,
        notes: closureNotes.trim() || `OC posterior recibida (${normalized}). Listo para envío de Cierre Técnico.`,
      },
    };
    onSaveWorkOrderClosure(
      updated,
      `OC posterior ${normalized} registrada para emergencia ${order.code}. Desbloqueado cierre técnico de 3 documentos.`
    );
    setSendMode('cierre_tecnico');
    setErrorMsg(null);
    setSuccessMsg(`${normalized} registrada correctamente. Ya puedes enviar el Cierre Técnico completo (3 documentos).`);
  };

  const handleConnectGmail = async () => {
    setConnectingGmail(true);
    setErrorMsg(null);
    try {
      const { accessToken, email } = await requestGmailSendToken();
      setGmailToken(accessToken);
      setGmailEmail(email);
      setSuccessMsg(`Cuenta Gmail conectada (${email}). Lista para enviar el cierre técnico.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo conectar la cuenta de Gmail. Verifica que las ventanas emergentes estén habilitadas.'
      );
    } finally {
      setConnectingGmail(false);
    }
  };

  const handleRequestConfirmation = () => {
    setErrorMsg(null);
    const cleanTo = emailTo.trim();
    if (!cleanTo || !cleanTo.includes('@')) {
      setErrorMsg('Ingresa un correo destinatario válido en el campo "Para".');
      return;
    }
    if (!emailSubject.trim() || !emailBody.trim()) {
      setErrorMsg('Completa el asunto y el mensaje del correo antes de confirmar.');
      return;
    }
    if (sendMode === 'cierre_tecnico' && !pkg.canSendTechnicalClosure) {
      setErrorMsg(
        `Faltan respaldos obligatorios para el Cierre Técnico (3 documentos): ${pkg.missingItems.join(', ')}.`
      );
      return;
    }
    if (sendMode === 'solicitud_oc_emergencia' && (!pkg.hasQuote || !pkg.hasServiceOrder)) {
      setErrorMsg(
        'Para solicitar la OC de emergencia necesitas tener la Orden de Servicio cerrada y el número de Cotización.'
      );
      return;
    }
    if (!isSandboxMode && !gmailToken) {
      setErrorMsg('Conecta primero tu cuenta Gmail con el botón "Conectar cuenta Gmail" para despachar el correo.');
      return;
    }
    setShowConfirmDialog(true);
  };

  const handleConfirmAndSend = async () => {
    setIsSending(true);
    setErrorMsg(null);
    try {
      const mimeAttachments: MimeAttachmentInput[] = [];
      if (canAttachOfficialPdf && company && fieldReport) {
        const pdfDoc = await createFieldReportPdfDocument({
          docType: 'completo',
          company,
          order: draftOrder,
          site,
          client,
          report: fieldReport,
        });
        mimeAttachments.push({
          fileName: officialPdfFileName,
          mimeType: 'application/pdf',
          base64Content: pdfDocumentToBase64(pdfDoc),
        });
      } else if (pkg.hasServiceOrder) {
        mimeAttachments.push({
          fileName: officialHtmlAtt.fileName,
          mimeType: officialHtmlAtt.mimeType,
          base64Content: utf8ToBase64(officialHtmlAtt.html),
        });
      }
      for (const att of attachments) {
        if (sendMode === 'solicitud_oc_emergencia' && att.kind === 'oc') continue;
        const resolvedUrl =
          att.dataUrl ||
          (onResolveOrderPdfDataUrl ? await onResolveOrderPdfDataUrl(order, att) : null) ||
          undefined;
        const b64 = extractBase64FromDataUrl(resolvedUrl);
        if (b64) {
          mimeAttachments.push({
            fileName: att.fileName,
            mimeType: att.mimeType,
            base64Content: b64,
          });
        }
      }

      const rawMime = buildRawMimeMessage({
        to: emailTo.trim(),
        cc: emailCc.trim() || undefined,
        subject: emailSubject.trim(),
        textBody: emailBody.trim(),
        attachments: mimeAttachments,
      });

      let gmailMessageId: string | undefined;
      let deliveryMode: 'gmail_api' | 'demo_sandbox' = 'demo_sandbox';

      if (!isSandboxMode) {
        const token = gmailToken || getCachedGmailAccessToken();
        if (!token) {
          throw new Error('La sesión de Gmail expiró. Conecta nuevamente tu cuenta Gmail.');
        }
        const res = await sendClosureEmailViaGmail({ accessToken: token, rawMime });
        gmailMessageId = res.messageId;
        deliveryMode = 'gmail_api';
      } else {
        gmailMessageId = `demo-gmail-${Date.now().toString(36)}`;
        deliveryMode = 'demo_sandbox';
      }

      const nowIso = new Date().toISOString();
      const newLog: ClosureEmailLog = {
        id: `eml-${Date.now()}`,
        kind: sendMode,
        to: emailTo.trim(),
        cc: emailCc.trim() || undefined,
        subject: emailSubject.trim(),
        sentAt: nowIso,
        sentByName: currentUser.displayName,
        gmailMessageId,
        deliveryMode,
        attachments: plannedAttachmentNames,
      };

      const normalizedOc = ocInput.trim() ? normalizeOcReference(ocInput) : '';
      const updatedOrder: WorkOrder = {
        ...draftOrder,
        purchaseOrderNumber: normalizedOc,
        quoteNumber: quoteInput.trim(),
        technicalClosure: {
          ...draftOrder.technicalClosure,
          emergencyOcRequestedAt:
            sendMode === 'solicitud_oc_emergencia'
              ? nowIso
              : draftOrder.technicalClosure?.emergencyOcRequestedAt,
          closureSentAt:
            sendMode === 'cierre_tecnico'
              ? nowIso
              : draftOrder.technicalClosure?.closureSentAt,
          closureSentTo:
            sendMode === 'cierre_tecnico'
              ? emailTo.trim()
              : draftOrder.technicalClosure?.closureSentTo,
          closureSentBy:
            sendMode === 'cierre_tecnico'
              ? currentUser.displayName
              : draftOrder.technicalClosure?.closureSentBy,
          lastGmailMessageId: gmailMessageId,
          emailHistory: [newLog, ...(order.technicalClosure?.emailHistory ?? [])],
        },
      };

      onSaveWorkOrderClosure(
        updatedOrder,
        sendMode === 'solicitud_oc_emergencia'
          ? `Solicitud de OC (Emergencia) enviada a ${emailTo.trim()} para ${order.code}.`
          : `Cierre Técnico (3 documentos) enviado por Gmail a ${emailTo.trim()} para ${order.code}.`
      );

      setShowConfirmDialog(false);
      setSuccessMsg(
        sendMode === 'solicitud_oc_emergencia'
          ? `Solicitud de OC enviada a ${emailTo.trim()}. Cuando llegue la OC, regístrala aquí para despachar el Cierre Técnico.`
          : `Cierre Técnico enviado a ${emailTo.trim()} (Ref. ${gmailMessageId}). Ya puedes emitir la factura para cobro.`
      );
    } catch (err) {
      setShowConfirmDialog(false);
      setErrorMsg(err instanceof Error ? err.message : 'No se pudo completar el envío por Gmail.');
      if (!getCachedGmailAccessToken()) {
        setGmailToken(null);
      }
    } finally {
      setIsSending(false);
    }
  };

  const emailHistory = order.technicalClosure?.emailHistory ?? [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="technical-closure-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="bg-white w-full sm:max-w-4xl max-h-[94vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
              <span className="font-mono font-bold text-slate-900">{order.code}</span>
              {pkg.otFolio && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-slate-800">OT N° {pkg.otFolio}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${stageMeta.toneClass}`}>{stageMeta.label}</span>
            </div>
            <h2 id="technical-closure-title" className="text-base sm:text-lg font-bold text-slate-900 mt-0.5 truncate">
              Cierre Técnico por Gmail y Control de OC — {site?.name ?? 'Sucursal'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {fieldReport && onOpenFieldReportPrint && (
              <button
                type="button"
                onClick={() => onOpenFieldReportPrint(order.id)}
                className="min-h-[40px] px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Ver PDF oficial
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar ventana de cierre técnico"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-200/70 text-slate-600 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs sm:text-sm flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Emergency OC-After-Work Banner + Instant OC Registration */}
          {pkg.isEmergencyWithoutOc && (
            <section
              aria-label="Flujo de emergencia sin OC previa"
              className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-amber-950">
                    Emergencia ejecutada sin OC previa
                  </h3>
                  <p className="text-xs text-amber-900 mt-0.5 leading-relaxed">
                    Paso 1: envía la solicitud de OC al mandante adjuntando Orden de Servicio + Cotización. Paso 2: cuando llegue la OC, regístrala abajo para desbloquear el Cierre Técnico de 3 documentos.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 pt-1">
                <label className="flex-1">
                  <span className="text-xs font-semibold text-amber-950">
                    ¿Ya recibiste la OC del mandante? Regístrala aquí:
                  </span>
                  <input
                    type="text"
                    value={incomingOcInput}
                    onChange={(e) => setIncomingOcInput(e.target.value)}
                    placeholder="Ej. OC. 588120"
                    className="mt-1 w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-white border border-amber-300 rounded-xl text-slate-900"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleRegisterReceivedEmergencyOc}
                  className="min-h-[42px] px-4 py-2 bg-amber-900 hover:bg-amber-950 text-white text-xs sm:text-sm font-semibold rounded-xl whitespace-nowrap shrink-0"
                >
                  Registrar OC recibida
                </button>
              </div>
            </section>
          )}

          {/* 3-Document Checklist & Editable Commercial References */}
          <section aria-label="Checklist de 3 documentos para cierre técnico" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Paquete documental para cobro ({pkg.readyCount}/3 documentos listos)
              </h3>
              <button
                type="button"
                onClick={handleSaveRefsOnly}
                className="min-h-[36px] px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
              >
                Guardar referencias
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Doc 1: OC */}
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  pkg.hasOc ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">1. Orden de Compra (OC)</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      pkg.hasOc ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {pkg.hasOc ? 'Registrada' : 'Pendiente'}
                  </span>
                </div>
                <input
                  type="text"
                  aria-label="Número de Orden de Compra"
                  value={ocInput}
                  onChange={(e) => setOcInput(e.target.value)}
                  placeholder="Ej. OC. 587691"
                  className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="min-h-[36px] px-2.5 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {pkg.ocFile ? 'Reemplazar archivo' : 'Adjuntar PDF/Img OC'}
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      onChange={(e) => void handleUploadAttachment('oc', e)}
                      className="sr-only"
                    />
                  </label>
                  {pkg.ocFile && (
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(pkg.ocFile!.id)}
                      aria-label="Quitar archivo adjunto de OC"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-red-50 text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {pkg.ocFile && (
                  <p className="text-[11px] text-slate-600 truncate font-mono" title={pkg.ocFile.fileName}>
                    Adjunto: {pkg.ocFile.fileName}
                  </p>
                )}
              </div>

              {/* Doc 2: Cotización */}
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  pkg.hasQuote ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">2. Cotización</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      pkg.hasQuote ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {pkg.hasQuote ? 'Lista' : 'Faltante'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    aria-label="Número de Cotización"
                    value={quoteInput}
                    onChange={(e) => setQuoteInput(e.target.value)}
                    placeholder="COT-2026-412"
                    className="w-full min-h-[40px] px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    aria-label={`Monto neto cotizado (${currency})`}
                    value={quoteAmountInput}
                    onChange={(e) => setQuoteAmountInput(e.target.value)}
                    placeholder="Neto"
                    className="w-full min-h-[40px] px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="min-h-[36px] px-2.5 py-1.5 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {pkg.quoteFile ? 'Reemplazar archivo' : 'Adjuntar Cotización'}
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      onChange={(e) => void handleUploadAttachment('cotizacion', e)}
                      className="sr-only"
                    />
                  </label>
                  {pkg.quoteFile && (
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(pkg.quoteFile!.id)}
                      aria-label="Quitar archivo adjunto de Cotización"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-red-50 text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {pkg.quoteFile && (
                  <p className="text-[11px] text-slate-600 truncate font-mono" title={pkg.quoteFile.fileName}>
                    Adjunto: {pkg.quoteFile.fileName}
                  </p>
                )}
              </div>

              {/* Doc 3: Orden de Servicio / Informe */}
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  pkg.hasServiceOrder ? 'bg-emerald-50/40 border-emerald-200' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">3. Orden de Servicio</span>
                  <span
                    className={`text-[11px] font-semibold ${
                      pkg.hasServiceOrder ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {pkg.hasServiceOrder ? 'Cerrada' : 'Pendiente terreno'}
                  </span>
                </div>
                <p className="text-xs text-slate-700 leading-snug">
                  {pkg.hasServiceOrder ? (
                    <>
                      Folio <span className="font-mono font-bold">N° {pkg.otFolio || order.code}</span> listo. Se adjuntará automáticamente el PDF oficial{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {canAttachOfficialPdf ? officialPdfFileName : officialHtmlAtt.fileName}
                      </span>
                      .
                    </>
                  ) : (
                    'Completa y cierra la planilla / OT en terreno para adjuntar la Orden de Servicio oficial.'
                  )}
                </p>
                {canAttachOfficialPdf && (
                  <button
                    type="button"
                    disabled={downloadingOfficialPdf}
                    onClick={() => void handleDownloadOfficialPdf()}
                    className="min-h-[36px] px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    {downloadingOfficialPdf ? 'Generando...' : 'Descargar PDF adjunto'}
                  </button>
                )}
                {!pkg.hasServiceOrder && onOpenFieldExecution && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFieldExecution(order.id);
                    }}
                    className="min-h-[36px] px-3 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Ir a Planilla / OT
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Mode Selector + Gmail Connection Bar */}
          <section className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSendMode('solicitud_oc_emergencia')}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                    sendMode === 'solicitud_oc_emergencia'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Solicitar OC (Emergencia)
                </button>
                <button
                  type="button"
                  onClick={() => setSendMode('cierre_tecnico')}
                  className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                    sendMode === 'cierre_tecnico'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Cierre Técnico (3 Documentos)
                </button>
              </div>

              {/* Official Google Sign-In styled Gmail authorization button */}
              {isSandboxMode ? (
                <span className="text-xs text-slate-600 font-medium">
                  Entorno demostración · envío registrado localmente
                </span>
              ) : gmailToken ? (
                <div className="flex items-center gap-2 text-xs text-emerald-800 font-semibold">
                  <Mail className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                  <span>Gmail conectado{gmailEmail ? `: ${gmailEmail}` : ''}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleConnectGmail()}
                  disabled={connectingGmail}
                  className="min-h-[40px] px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 inline-flex items-center gap-2 shadow-2xs whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                  </svg>
                  {connectingGmail ? 'Conectando Gmail...' : 'Conectar cuenta Gmail'}
                </button>
              )}
            </div>

            {/* Email Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Para (Mandante) *</span>
                <input
                  type="email"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="mantencion@cliente.cl"
                  className="mt-1 w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                />
              </label>
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">CC (Opcional · Administración / Zonal)</span>
                <input
                  type="text"
                  value={emailCc}
                  onChange={(e) => setEmailCc(e.target.value)}
                  placeholder="cobranzas@acmontelec.cl"
                  className="mt-1 w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Asunto *</span>
              <input
                type="text"
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                className="mt-1 w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl"
              />
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Mensaje de respaldo</span>
              <textarea
                rows={6}
                value={emailBody}
                onChange={(e) => setEmailBody(e.target.value)}
                className="mt-1 w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-xl leading-relaxed"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <Paperclip className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span className="font-semibold text-slate-800">Adjuntos en este correo:</span>
                {plannedAttachmentNames.length > 0 ? (
                  <span className="font-mono text-slate-700">{plannedAttachmentNames.join(' · ')}</span>
                ) : (
                  <span className="text-amber-700">Ninguno aún</span>
                )}
              </div>
              <span className="font-mono font-semibold text-slate-800 tabular-nums">
                Neto ref.: {formatCompanyCurrency(getOrderEstimatedNetAmount(draftOrder), currency)}
              </span>
            </div>
          </section>

          {/* Closure Notes & Billing Handoff */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Notas internas de cierre / seguimiento OC</span>
              <input
                type="text"
                value={closureNotes}
                onChange={(e) => setClosureNotes(e.target.value)}
                placeholder="Ej. Mandante confirmó HES para el viernes"
                className="mt-1 w-full min-h-[42px] px-3 py-2 text-sm border border-slate-200 rounded-xl"
              />
            </label>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">Trazabilidad de Facturación</p>
                {existingInvoice ? (
                  <p className="text-xs text-emerald-800 font-medium mt-0.5">
                    Factura <span className="font-mono font-bold">{existingInvoice.number}</span> ({existingInvoice.status})
                  </p>
                ) : (
                  <p className="text-xs text-slate-600 mt-0.5">
                    Sin factura emitida aún para esta orden.
                  </p>
                )}
              </div>
              {!existingInvoice && onCreateInvoiceFromClosure && (
                <button
                  type="button"
                  onClick={() => {
                    onCreateInvoiceFromClosure(draftOrder);
                    setSuccessMsg(`Factura emitida para ${order.code} con referencia ${pkg.ocNumber || 'comercial'}.`);
                  }}
                  className="min-h-[40px] px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                  Emitir factura para cobro
                </button>
              )}
            </div>
          </div>

          {/* Sent Email History */}
          {emailHistory.length > 0 && (
            <section aria-label="Historial de correos enviados" className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Historial de despachos por correo ({emailHistory.length})
              </h3>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {emailHistory.map((item) => (
                  <div key={item.id} className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">
                        {item.kind === 'solicitud_oc_emergencia' ? 'Solicitud OC Emergencia' : 'Cierre Técnico 3 Docs'} · {item.to}
                      </p>
                      <p className="text-slate-600 truncate mt-0.5">{item.subject}</p>
                      {item.attachments.length > 0 && (
                        <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                          Adjuntos: {item.attachments.join(', ')}
                        </p>
                      )}
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      <p className="font-mono text-[11px] text-slate-700 tabular-nums">
                        {item.sentAt.slice(0, 16).replace('T', ' ')}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {item.sentByName} · {item.deliveryMode === 'gmail_api' ? 'Gmail' : 'Demo'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600 flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <span>
              {sendMode === 'solicitud_oc_emergencia'
                ? 'Enviará Orden de Servicio + Cotización para solicitar OC.'
                : 'Enviará paquete completo (OC + Cotización + Orden de Servicio).'}
            </span>
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl whitespace-nowrap"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handleRequestConfirmation}
              className="min-h-[44px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              {sendMode === 'solicitud_oc_emergencia'
                ? 'Revisar y solicitar OC por Gmail'
                : 'Revisar y enviar Cierre por Gmail'}
            </button>
          </div>
        </div>
      </div>

      {/* MANDATORY Explicit Confirmation Dialog before Gmail messages.send */}
      {showConfirmDialog && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="gmail-confirm-title"
          className="fixed inset-0 z-[60] bg-slate-950/70 flex items-center justify-center p-4"
        >
          <div className="bg-white w-full max-w-lg rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center gap-2.5">
              <Mail className="w-5 h-5 text-slate-900 shrink-0" aria-hidden="true" />
              <h3 id="gmail-confirm-title" className="text-base font-bold text-slate-900">
                Confirmar envío de correo por Gmail
              </h3>
            </div>
            <div className="p-5 space-y-3 text-sm text-slate-700">
              <p className="text-xs sm:text-sm text-slate-600">
                Confirma los datos antes de transmitir este correo {isSandboxMode ? '(modo demostración)' : 'desde tu cuenta de Gmail'}:
              </p>
              <dl className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                <div className="flex justify-between gap-3">
                  <dt className="font-semibold text-slate-500">Tipo de despacho</dt>
                  <dd className="font-bold text-slate-900 text-right">
                    {sendMode === 'solicitud_oc_emergencia'
                      ? 'Solicitud de OC (Emergencia)'
                      : 'Cierre Técnico (3 Documentos)'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="font-semibold text-slate-500">Para</dt>
                  <dd className="font-mono text-slate-900 text-right break-all">{emailTo.trim()}</dd>
                </div>
                {emailCc.trim() && (
                  <div className="flex justify-between gap-3">
                    <dt className="font-semibold text-slate-500">CC</dt>
                    <dd className="font-mono text-slate-900 text-right break-all">{emailCc.trim()}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="font-semibold text-slate-500">Asunto</dt>
                  <dd className="font-medium text-slate-900 text-right">{emailSubject.trim()}</dd>
                </div>
                <div className="pt-1 border-t border-slate-200">
                  <dt className="font-semibold text-slate-500 mb-1">
                    Adjuntos ({plannedAttachmentNames.length})
                  </dt>
                  <dd className="font-mono text-[11px] text-slate-800">
                    {plannedAttachmentNames.length > 0
                      ? plannedAttachmentNames.join(' · ')
                      : 'Sin adjuntos binarios'}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="px-5 py-4 border-t border-slate-200 flex items-center justify-end gap-2.5 bg-white">
              <button
                type="button"
                disabled={isSending}
                onClick={() => setShowConfirmDialog(false)}
                className="min-h-[42px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-xl whitespace-nowrap"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isSending}
                onClick={() => void handleConfirmAndSend()}
                className="min-h-[42px] px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-xl inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {isSending
                  ? 'Enviando...'
                  : isSandboxMode
                  ? 'Confirmar envío (Demo)'
                  : 'Confirmar y enviar por Gmail'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
