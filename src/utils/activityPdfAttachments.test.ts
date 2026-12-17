import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOtPdfAttachmentToOrder,
  formatPdfFileSize,
  formatWorkshopAndStoreTimes,
  generateSafeAttachmentDocId,
  getOrderOcPdfAttachment,
  getOrderOtPdfAttachment,
  MAX_ACTIVITY_PDF_BYTES,
  mergeActivityPdfAttachments,
  normalizePdfDataUrl,
  normalizeTimeHHMM,
  reconcileAutoSuggestedOtOnClosure,
  resolveDraftOtFolioOnOtPdfChange,
  resolveWorkOrderScheduleTimes,
  validateActivityPdfFile,
} from './activityPdfAttachments';
import type { ClosureAttachmentRef, WorkOrder } from '../types/logistics';

describe('activityPdfAttachments', () => {
  it('validates valid PDF files and rejects non-PDF, empty, or oversized files', () => {
    assert.equal(
      validateActivityPdfFile({
        name: 'OC_588210.pdf',
        type: 'application/pdf',
        size: 120_000,
      }).valid,
      true
    );

    assert.equal(
      validateActivityPdfFile({
        name: 'OT_009450.PDF',
        type: '',
        size: 48_000,
      }).valid,
      true
    );

    const wrongType = validateActivityPdfFile({
      name: 'foto.png',
      type: 'image/png',
      size: 50_000,
    });
    assert.equal(wrongType.valid, false);
    assert.match(wrongType.error ?? '', /no es un PDF/i);

    const emptyFile = validateActivityPdfFile({
      name: 'vacio.pdf',
      type: 'application/pdf',
      size: 0,
    });
    assert.equal(emptyFile.valid, false);

    const tooLarge = validateActivityPdfFile({
      name: 'pesado.pdf',
      type: 'application/pdf',
      size: MAX_ACTIVITY_PDF_BYTES + 1,
    });
    assert.equal(tooLarge.valid, false);
    assert.match(tooLarge.error ?? '', /650 KB/i);
  });

  it('normalizes PDF data URLs and rejects invalid base64 payloads', () => {
    const sample = normalizePdfDataUrl('data:application/octet-stream;base64,JVBERi0xLjQ=');
    assert.equal(sample, 'data:application/pdf;base64,JVBERi0xLjQ=');

    assert.equal(normalizePdfDataUrl('not-a-data-url'), null);
    assert.equal(normalizePdfDataUrl('data:application/pdf;base64,@@@invalid@@@'), null);
  });

  it('generates Firestore-safe document IDs matching ^[a-zA-Z0-9_-]+$', () => {
    const otId = generateSafeAttachmentDocId('orden_servicio');
    const ocId = generateSafeAttachmentDocId('oc');
    assert.match(otId, /^doc_ot_[a-zA-Z0-9_-]+$/);
    assert.match(ocId, /^doc_oc_[a-zA-Z0-9_-]+$/);
    assert.ok(otId.length <= 128 && ocId.length <= 128);
  });

  it('merges OT and OC PDFs while preserving existing quote attachments and extracts them cleanly', () => {
    const quoteAtt: ClosureAttachmentRef = {
      id: 'att-cot-1',
      kind: 'cotizacion',
      fileName: 'Cotizacion_123.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 32_000,
      uploadedAt: '2026-12-15T10:00:00Z',
    };
    const otAtt: ClosureAttachmentRef = {
      id: 'doc_ot_1',
      documentId: 'doc_ot_1',
      kind: 'orden_servicio',
      fileName: 'OT_009500.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 90_000,
      uploadedAt: '2026-12-15T10:01:00Z',
    };
    const ocAtt: ClosureAttachmentRef = {
      id: 'doc_oc_1',
      documentId: 'doc_oc_1',
      kind: 'oc',
      fileName: 'OC_588210.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 75_000,
      uploadedAt: '2026-12-15T10:02:00Z',
    };

    const merged = mergeActivityPdfAttachments([quoteAtt], otAtt, ocAtt);
    assert.equal(merged.length, 3);

    const mockOrder = {
      id: 'wo-1',
      technicalClosure: { attachments: merged },
    } as WorkOrder;

    assert.equal(getOrderOtPdfAttachment(mockOrder)?.fileName, 'OT_009500.pdf');
    assert.equal(getOrderOcPdfAttachment(mockOrder)?.fileName, 'OC_588210.pdf');
  });

  it('formats file sizes clearly', () => {
    assert.equal(formatPdfFileSize(512), '512 B');
    assert.equal(formatPdfFileSize(45 * 1024), '45.0 KB');
    assert.equal(formatPdfFileSize(320 * 1024), '320 KB');
  });

  it('auto-clears suggested OT folio when attaching an OT PDF in draft form, preserves manual OT, and restores suggestion if removed', () => {
    const otPdf: ClosureAttachmentRef = {
      id: 'doc_ot_99',
      documentId: 'doc_ot_99',
      kind: 'orden_servicio',
      fileName: 'OT_Cliente_8821.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 42_000,
      uploadedAt: '2026-12-16T10:00:00Z',
    };

    // Auto-suggested OT clears automatically when OT PDF is attached
    const cleared = resolveDraftOtFolioOnOtPdfChange({
      currentFolio: '009501',
      isAutoSuggested: true,
      otPdf,
      suggestedFolio: '009501',
    });
    assert.equal(cleared.otFolio, '');
    assert.equal(cleared.isAutoSuggested, false);
    assert.equal(cleared.clearedAutoSuggested, true);

    // Manually entered OT is preserved even when attaching an OT PDF
    const manualKept = resolveDraftOtFolioOnOtPdfChange({
      currentFolio: '8821',
      isAutoSuggested: false,
      otPdf,
      suggestedFolio: '009501',
    });
    assert.equal(manualKept.otFolio, '8821');
    assert.equal(manualKept.isAutoSuggested, false);
    assert.equal(manualKept.clearedAutoSuggested, false);

    // Removing the OT PDF when folio is empty restores the suggestion
    const restored = resolveDraftOtFolioOnOtPdfChange({
      currentFolio: '',
      isAutoSuggested: false,
      otPdf: null,
      suggestedFolio: '009501',
    });
    assert.equal(restored.otFolio, '009501');
    assert.equal(restored.isAutoSuggested, true);
  });

  it('clears auto-suggested OT folio on existing orders only when attaching an OT PDF (not OC PDF)', () => {
    const baseOrder = {
      id: 'wo-auto-1',
      code: 'ACM-2026-009501',
      otFolio: '009501',
      isAutoSuggestedOtFolio: true,
    } as WorkOrder;

    const ocPdf: ClosureAttachmentRef = {
      id: 'doc_oc_1',
      kind: 'oc',
      fileName: 'OC_55012.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 25_000,
      uploadedAt: '2026-12-16T10:05:00Z',
    };

    // OC PDF must NOT clear auto-suggested OT
    const afterOc = applyOtPdfAttachmentToOrder(baseOrder, ocPdf);
    assert.equal(afterOc.otFolio, '009501');
    assert.equal(afterOc.isAutoSuggestedOtFolio, true);

    const otPdf: ClosureAttachmentRef = {
      id: 'doc_ot_2',
      kind: 'orden_servicio',
      fileName: 'OT_Real.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 30_000,
      uploadedAt: '2026-12-16T10:06:00Z',
    };

    // OT PDF clears auto-suggested OT
    const afterOt = applyOtPdfAttachmentToOrder(afterOc, otPdf);
    assert.equal(afterOt.otFolio, undefined);
    assert.equal(afterOt.isAutoSuggestedOtFolio, false);
    assert.equal(getOrderOtPdfAttachment(afterOt)?.fileName, 'OT_Real.pdf');
    assert.equal(getOrderOcPdfAttachment(afterOt)?.fileName, 'OC_55012.pdf');

    // Manual OT order keeps its otFolio when attaching OT PDF
    const manualOrder = {
      id: 'wo-manual-1',
      code: 'ACM-2026-0042',
      otFolio: '0042',
      isAutoSuggestedOtFolio: false,
    } as WorkOrder;
    const afterManualOt = applyOtPdfAttachmentToOrder(manualOrder, otPdf);
    assert.equal(afterManualOt.otFolio, '0042');

    // Closure reconciliation clears suggested OT when OT PDF is present
    const reconciled = reconcileAutoSuggestedOtOnClosure({
      ...baseOrder,
      technicalClosure: { attachments: [otPdf] },
    });
    assert.equal(reconciled.otFolio, undefined);
    assert.equal(reconciled.isAutoSuggestedOtFolio, false);
  });

  it('normalizes and resolves Hora de taller (workshopTime) and Hora en tienda (storeTime)', () => {
    assert.equal(normalizeTimeHHMM('07:30'), '07:30');
    assert.equal(normalizeTimeHHMM('25:00'), '');
    assert.equal(normalizeTimeHHMM(''), '');

    // Scheduled: storeTime syncs scheduledTime while preserving workshopTime
    const scheduled = resolveWorkOrderScheduleTimes({
      workshopTime: '07:30',
      storeTime: '08:45',
      scheduledTime: '09:00',
      leaveUnscheduled: false,
    });
    assert.equal(scheduled.scheduledTime, '08:45');
    assert.equal(scheduled.workshopTime, '07:30');
    assert.equal(scheduled.storeTime, '08:45');

    // Unscheduled ("Por programar"): scheduledTime is empty, but workshopTime and storeTime are preserved
    const unscheduled = resolveWorkOrderScheduleTimes({
      workshopTime: '07:00',
      storeTime: '08:00',
      leaveUnscheduled: true,
    });
    assert.equal(unscheduled.scheduledTime, '');
    assert.equal(unscheduled.workshopTime, '07:00');
    assert.equal(unscheduled.storeTime, '08:00');

    assert.equal(
      formatWorkshopAndStoreTimes({ workshopTime: '07:30', storeTime: '08:30' }),
      'Taller 07:30 · Tienda 08:30'
    );
    assert.equal(formatWorkshopAndStoreTimes({ workshopTime: '07:30' }), 'Taller 07:30');
    assert.equal(formatWorkshopAndStoreTimes({ storeTime: '09:15' }), 'Tienda 09:15');
    assert.equal(formatWorkshopAndStoreTimes({}), null);
  });
});

