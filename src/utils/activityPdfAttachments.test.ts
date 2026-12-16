import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPdfFileSize,
  generateSafeAttachmentDocId,
  getOrderOcPdfAttachment,
  getOrderOtPdfAttachment,
  MAX_ACTIVITY_PDF_BYTES,
  mergeActivityPdfAttachments,
  normalizePdfDataUrl,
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
});
