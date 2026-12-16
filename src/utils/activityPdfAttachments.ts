import type { ClosureAttachmentRef, WorkOrder } from '../types/logistics';

export const MAX_ACTIVITY_PDF_BYTES = 650 * 1024; // 650 KB binary (~888 KB base64, safely under Firestore 1 MiB doc cap)
export const MAX_ACTIVITY_PDF_DATAURL_CHARS = 950_000;

export type ActivityPdfKind = 'orden_servicio' | 'oc';

export interface PdfValidationResult {
  valid: boolean;
  error?: string;
}

export function formatPdfFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function validateActivityPdfFile(file: {
  name: string;
  type: string;
  size: number;
}): PdfValidationResult {
  const cleanName = (file.name ?? '').trim();
  const mime = (file.type ?? '').toLowerCase().trim();
  const hasPdfExtension = cleanName.toLowerCase().endsWith('.pdf');
  const isPdfMime = mime === 'application/pdf' || mime === 'application/x-pdf';

  if (!hasPdfExtension && !isPdfMime) {
    return {
      valid: false,
      error: `El archivo "${cleanName || 'seleccionado'}" no es un PDF. Selecciona un documento con extensión .pdf.`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: `El archivo "${cleanName}" está vacío. Verifica el documento PDF e intenta nuevamente.`,
    };
  }

  if (file.size > MAX_ACTIVITY_PDF_BYTES) {
    return {
      valid: false,
      error: `El PDF "${cleanName}" pesa ${formatPdfFileSize(file.size)} y supera el máximo de 650 KB por documento. Comprime el PDF e intenta nuevamente.`,
    };
  }

  return { valid: true };
}

export function normalizePdfDataUrl(rawDataUrl: string): string | null {
  const trimmed = rawDataUrl.trim();
  if (!trimmed.startsWith('data:')) return null;
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx < 0) return null;
  const base64Body = trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!base64Body || !/^[A-Za-z0-9+/=]+$/.test(base64Body)) return null;
  const normalized = `data:application/pdf;base64,${base64Body}`;
  if (normalized.length > MAX_ACTIVITY_PDF_DATAURL_CHARS) return null;
  return normalized;
}

export function generateSafeAttachmentDocId(kind: ActivityPdfKind): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const tag = kind === 'orden_servicio' ? 'ot' : 'oc';
  return `doc_${tag}_${Date.now()}_${rand}`;
}

export function readPdfFileToAttachment(
  file: File,
  kind: ActivityPdfKind
): Promise<ClosureAttachmentRef> {
  return new Promise((resolve, reject) => {
    const validation = validateActivityPdfFile(file);
    if (!validation.valid) {
      reject(new Error(validation.error));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const normalized = normalizePdfDataUrl(String(reader.result ?? ''));
      if (!normalized) {
        reject(
          new Error(
            `No se pudo procesar el PDF "${file.name}" o supera el tamaño permitido.`
          )
        );
        return;
      }
      const docId = generateSafeAttachmentDocId(kind);
      resolve({
        id: docId,
        documentId: docId,
        kind,
        fileName: file.name.trim().slice(0, 180) || `${kind === 'oc' ? 'OC' : 'OT'}.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: Math.round(file.size),
        dataUrl: normalized,
        uploadedAt: new Date().toISOString(),
      });
    };
    reader.onerror = () => {
      reject(new Error(`Error leyendo el archivo "${file.name}". Intenta nuevamente.`));
    };
    reader.readAsDataURL(file);
  });
}

export function getOrderOtPdfAttachment(order: WorkOrder): ClosureAttachmentRef | undefined {
  return order.technicalClosure?.attachments?.find((a) => a.kind === 'orden_servicio');
}

export function getOrderOcPdfAttachment(order: WorkOrder): ClosureAttachmentRef | undefined {
  return order.technicalClosure?.attachments?.find((a) => a.kind === 'oc');
}

export function mergeActivityPdfAttachments(
  existing: ClosureAttachmentRef[] | undefined,
  otPdf: ClosureAttachmentRef | null | undefined,
  ocPdf: ClosureAttachmentRef | null | undefined
): ClosureAttachmentRef[] {
  const base = (existing ?? []).filter(
    (a) => a.kind !== 'orden_servicio' && a.kind !== 'oc'
  );
  const next: ClosureAttachmentRef[] = [...base];
  if (otPdf) next.push(otPdf);
  if (ocPdf) next.push(ocPdf);
  return next;
}

export function pdfDataUrlToBlob(dataUrl: string): Blob | null {
  const normalized = normalizePdfDataUrl(dataUrl);
  if (!normalized) return null;
  const base64 = normalized.slice('data:application/pdf;base64,'.length);
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'application/pdf' });
  } catch {
    return null;
  }
}

export function triggerPdfDataUrlDownload(fileName: string, dataUrl: string): boolean {
  const blob = pdfDataUrlToBlob(dataUrl);
  if (!blob) return false;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return true;
}
