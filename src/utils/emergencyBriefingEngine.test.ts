import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendQuickSuggestionChip,
  countEmergencyMediaByKind,
  formatMediaFileSize,
  formatVideoDuration,
  hasEmergencyBriefing,
  isEmergencyOrder,
  MAX_EMERGENCY_MEDIA_BYTES,
  MAX_EMERGENCY_MEDIA_ITEMS,
  MAX_EMERGENCY_SUGGESTIONS_LENGTH,
  sanitizeEmergencyBriefing,
  summarizeEmergencyBriefing,
  validateEmergencyMediaFile,
} from './emergencyBriefingEngine';
import type { EmergencyBriefingInfo, EmergencyMediaAttachment } from '../types/logistics';

const SAMPLE_PHOTO: EmergencyMediaAttachment = {
  id: 'em-photo-1',
  kind: 'photo',
  fileName: 'cortina-descarrilada.jpg',
  mimeType: 'image/jpeg',
  sizeBytes: 142000,
  caption: 'Guía lateral doblada por impacto de transpaleta',
  mediaDocId: 'em-photo-1',
  dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
  uploadedAt: '2026-12-03T07:10:00Z',
  uploadedByName: 'Víctor Herrera',
};

const SAMPLE_VIDEO: EmergencyMediaAttachment = {
  id: 'em-video-1',
  kind: 'video',
  fileName: 'ruido-motor-cortina.mp4',
  mimeType: 'video/mp4',
  sizeBytes: 380000,
  caption: 'Video de 6s mostrando bloqueo al subir',
  mediaDocId: 'em-video-1',
  dataUrl: 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28y',
  thumbnailDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==',
  durationSec: 6,
  uploadedAt: '2026-12-03T07:12:00Z',
  uploadedByName: 'Víctor Herrera',
};

test('isEmergencyOrder detects emergency serviceType or Urgente priority', () => {
  assert.equal(isEmergencyOrder({ serviceType: 'emergencia', priority: 'Normal' }), true);
  assert.equal(isEmergencyOrder({ serviceType: 'trabajo_correctivo', priority: 'Normal' }), false);
  assert.equal(isEmergencyOrder({ serviceType: 'trabajo_correctivo', priority: 'Urgente' }), true);
  assert.equal(isEmergencyOrder({ serviceType: 'preventiva_cortinas', priority: 'Urgente' }), true);
  assert.equal(isEmergencyOrder({ serviceType: 'preventiva_cortinas', priority: 'Normal' }), false);
  assert.equal(isEmergencyOrder({ serviceType: 'instalacion_nueva', priority: 'Alta' }), false);
});

test('validateEmergencyMediaFile accepts valid photo and video files and rejects unsupported/oversized files', () => {
  assert.deepEqual(
    validateEmergencyMediaFile({ name: 'falla.jpg', type: 'image/jpeg', size: 250_000 }),
    { ok: true, kind: 'photo' }
  );
  assert.deepEqual(
    validateEmergencyMediaFile({ name: 'clip.mp4', type: 'video/mp4', size: 420_000 }),
    { ok: true, kind: 'video' }
  );
  // Extension fallback when browser omits MIME type
  assert.deepEqual(
    validateEmergencyMediaFile({ name: 'grabacion.webm', type: '', size: 180_000 }),
    { ok: true, kind: 'video' }
  );

  // Oversized video rejected cleanly
  const oversizedVideo = validateEmergencyMediaFile({
    name: 'largo.mp4',
    type: 'video/mp4',
    size: MAX_EMERGENCY_MEDIA_BYTES + 1024,
  });
  assert.equal(oversizedVideo.ok, false);
  assert.ok(oversizedVideo.error?.includes('KB'));

  // Unsupported format rejected
  const invalidMime = validateEmergencyMediaFile({
    name: 'contrato.pdf',
    type: 'application/pdf',
    size: 50_000,
  });
  assert.equal(invalidMime.ok, false);

  // Empty file rejected
  const emptyFile = validateEmergencyMediaFile({
    name: 'vacio.jpg',
    type: 'image/jpeg',
    size: 0,
  });
  assert.equal(emptyFile.ok, false);
});

test('sanitizeEmergencyBriefing strips inline binaries when mediaDocId is present and enforces bounds', () => {
  const manyMedia: EmergencyMediaAttachment[] = Array.from({ length: 12 }, (_, idx) => ({
    ...SAMPLE_PHOTO,
    id: `em-${idx}`,
    mediaDocId: `em-${idx}`,
  }));

  const raw: EmergencyBriefingInfo = {
    adminSuggestions: 'A'.repeat(MAX_EMERGENCY_SUGGESTIONS_LENGTH + 200),
    media: manyMedia,
    updatedAt: '2026-12-03T08:00:00Z',
    updatedByName: 'Administrador',
  };

  const compact = sanitizeEmergencyBriefing(raw, { stripInlineBinaryWhenDocIdPresent: true });
  assert.ok(compact);
  assert.equal(compact.adminSuggestions.length, MAX_EMERGENCY_SUGGESTIONS_LENGTH);
  assert.equal(compact.media.length, MAX_EMERGENCY_MEDIA_ITEMS);
  assert.equal(compact.media[0].dataUrl, undefined);
  assert.equal(compact.media[0].mediaDocId, 'em-0');

  // Empty briefing collapses to undefined
  assert.equal(sanitizeEmergencyBriefing({ adminSuggestions: '   ', media: [] }), undefined);
});

test('summarizeEmergencyBriefing and countEmergencyMediaByKind report accurate counts and badge text', () => {
  const briefing: EmergencyBriefingInfo = {
    adminSuggestions: 'Llevar escalera telescópica y motor tubular 120Nm.',
    media: [SAMPLE_PHOTO, SAMPLE_VIDEO],
  };

  const counts = countEmergencyMediaByKind(briefing.media);
  assert.deepEqual(counts, { photoCount: 1, videoCount: 1, total: 2 });

  const summary = summarizeEmergencyBriefing(briefing);
  assert.equal(summary.hasContent, true);
  assert.equal(summary.hasSuggestions, true);
  assert.equal(summary.photoCount, 1);
  assert.equal(summary.videoCount, 1);
  assert.equal(summary.badgeText, '1 foto · 1 video · Sugerencia admin');

  assert.equal(hasEmergencyBriefing({ emergencyBriefing: briefing }), true);
  assert.equal(hasEmergencyBriefing({ emergencyBriefing: undefined }), false);
});

test('appendQuickSuggestionChip appends cleanly without duplicates', () => {
  const first = appendQuickSuggestionChip('', 'Llevar escalera telescópica');
  assert.equal(first, 'Llevar escalera telescópica.');

  const second = appendQuickSuggestionChip(first, 'Llevar soldadora y discos de corte');
  assert.equal(second, 'Llevar escalera telescópica. Llevar soldadora y discos de corte.');

  // Duplicate chip should not be appended again
  const dup = appendQuickSuggestionChip(second, 'llevar escalera telescópica');
  assert.equal(dup, second);
});

test('formatMediaFileSize and formatVideoDuration format human-readable labels', () => {
  assert.equal(formatMediaFileSize(512), '512 B');
  assert.equal(formatMediaFileSize(245760), '240 KB');
  assert.equal(formatMediaFileSize(1_572_864), '1.5 MB');
  assert.equal(formatVideoDuration(6), '0:06');
  assert.equal(formatVideoDuration(75), '1:15');
  assert.equal(formatVideoDuration(undefined), '');
});
