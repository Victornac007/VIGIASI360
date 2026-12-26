import assert from 'node:assert/strict';
import test from 'node:test';
import type { FieldExecutionRecord } from '../types/logistics';
import {
  collectFieldReportMediaRefs,
  hydrateFieldReportMedia,
  isMediaRef,
  offloadFieldReportMedia,
} from './fieldReportMediaEngine';

function buildBigPhoto(tag: string, len = 6000): string {
  const payload = `${tag}${'A'.repeat(len)}`.slice(0, len);
  return `data:image/jpeg;base64,${payload}`;
}

function makeReport(): FieldExecutionRecord {
  return {
    id: 'rep_test_1',
    workOrderId: 'wo_1',
    siteId: 'site_1',
    serviceType: 'checklist_cortinas_ac',
    otFolio: '09419',
    executionDate: '2026-12-25',
    startTime: '09:00',
    endTime: '11:00',
    requestedBy: 'Cencosud',
    customFieldValues: {},
    technicianAttendance: [],
    sheets: [
      {
        id: 'sheet_1',
        curtainLabel: 'Cortina 1',
        locationZone: 'Acceso',
        operationMode: 'Automatizada',
        observations: '',
        items: [
          {
            itemId: 'pt_1',
            label: 'Motor',
            isCore: true,
            requirePhoto: true,
            status: 'OK',
            photoDataUrl: buildBigPhoto('BBBB', 8000),
          },
          {
            itemId: 'pt_2',
            label: 'Eje',
            isCore: true,
            requirePhoto: false,
            status: 'OK',
            photoDataUrl: 'data:image/jpeg;base64,tiny',
          },
        ],
      },
    ],
    lineItems: [],
    stagePhotos: [
      {
        id: 'sp_1',
        stage: 'Antes',
        imageUrl: buildBigPhoto('CCCC', 8000),
        caption: 'Estado inicial',
        timestamp: '09:10',
        author: 'Técnico Prueba',
      },
    ],
    physicalFolioPhotoUrl: buildBigPhoto('DDDD', 8000),
    generalObservations: '',
    recommendations: '',
    closedWithoutClientSignature: false,
    status: 'Cerrado Técnico',
    createdAt: '2026-12-25T12:00:00Z',
    updatedAt: '2026-12-25T12:00:00Z',
  };
}

test('offloadFieldReportMedia extracts large base64 photos and keeps parent compact', () => {
  const original = makeReport();
  const res = offloadFieldReportMedia(original);

  assert.equal(res.offloadedCount, 3);
  assert.ok(isMediaRef(res.report.sheets[0].items[0].photoDataUrl));
  assert.equal(res.report.sheets[0].items[1].photoDataUrl, 'data:image/jpeg;base64,tiny');
  assert.ok(isMediaRef(res.report.stagePhotos[0].imageUrl));
  assert.ok(isMediaRef(res.report.physicalFolioPhotoUrl));
  assert.ok(res.parentEstimatedBytes < 5000, 'Parent report must be compact after offload');

  const refs = collectFieldReportMediaRefs(res.report);
  assert.equal(refs.length, 3);
});

test('hydrateFieldReportMedia restores original dataUrls losslessly and is idempotent on offload', () => {
  const original = makeReport();
  const offloaded = offloadFieldReportMedia(original);

  const reOffloaded = offloadFieldReportMedia(offloaded.report);
  assert.equal(reOffloaded.offloadedCount, 0);
  assert.equal(
    reOffloaded.report.sheets[0].items[0].photoDataUrl,
    offloaded.report.sheets[0].items[0].photoDataUrl
  );

  const map = new Map<string, string>();
  for (const entry of offloaded.mediaEntries) {
    map.set(entry.mediaId, entry.dataUrl);
  }
  const hydrated = hydrateFieldReportMedia(offloaded.report, map);
  assert.equal(hydrated.changed, true);
  assert.equal(
    hydrated.report.sheets[0].items[0].photoDataUrl,
    original.sheets[0].items[0].photoDataUrl
  );
  assert.equal(hydrated.report.stagePhotos[0].imageUrl, original.stagePhotos[0].imageUrl);
  assert.equal(hydrated.report.physicalFolioPhotoUrl, original.physicalFolioPhotoUrl);
});
