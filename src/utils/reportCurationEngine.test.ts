import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOfficeApproval,
  buildCollageCandidates,
  resolveSelectedCollagePhotos,
  suggestTopCollagePhotoIds,
  toggleCollagePhotoSelection,
} from './reportCurationEngine.ts';
import { AC_MONTELEC_STATE } from '../data/seedData.ts';

const sampleReport = AC_MONTELEC_STATE.fieldReports[0];

test('buildCollageCandidates extracts all checklist item photos and stage photos cleanly', () => {
  const withStage = {
    ...sampleReport,
    stagePhotos: [
      {
        id: 'st-1',
        stage: 'Antes' as const,
        caption: 'Estado inicial guía izquierda',
        timestamp: '2026-12-03 09:05',
        author: 'Rodrigo Contreras',
        imageUrl: 'data:image/png;base64,AAA',
      },
    ],
  };
  const candidates = buildCollageCandidates(withStage);
  const checklistCount = candidates.filter((c) => c.source === 'checklist').length;
  const stageCount = candidates.filter((c) => c.source === 'stage').length;
  assert.ok(checklistCount >= 6, 'Expected seeded report to have at least 6 checklist photos');
  assert.equal(stageCount, 1);
  assert.ok(candidates.some((c) => c.isFinding), 'Expected at least one R/X finding candidate');
});

test('suggestTopCollagePhotoIds picks 6 photos prioritizing X/R findings and balancing curtains', () => {
  const candidates = buildCollageCandidates(sampleReport);
  assert.ok(candidates.length > 6, 'Seed report should have more than 6 photos to test curation');

  const top6 = suggestTopCollagePhotoIds(candidates, 6);
  assert.equal(top6.length, 6);

  // Every X/R finding present in the report must be included inside the top 6
  const findingIds = candidates.filter((c) => c.isFinding).map((c) => c.id);
  for (const fId of findingIds) {
    assert.ok(top6.includes(fId), `Expected finding photo ${fId} to be prioritized in top 6`);
  }
});

test('resolveSelectedCollagePhotos respects explicit admin curation and ignores stale photo IDs', () => {
  const candidates = buildCollageCandidates(sampleReport);
  const picked = candidates.slice(0, 6).map((c) => c.id);

  const curatedReport = {
    ...sampleReport,
    selectedCollagePhotoIds: [...picked, 'stale-removed-photo-id'],
  };

  const resolved = resolveSelectedCollagePhotos(curatedReport);
  assert.equal(resolved.isCustomSelection, true);
  assert.equal(resolved.selectedCandidates.length, 6);
  assert.equal(resolved.meetsRecommendedMinimum, true);

  // Toggling one out reduces count to 5 and flags meetsRecommendedMinimum as false
  const afterToggle = toggleCollagePhotoSelection(resolved.selectedIds, picked[0], candidates);
  assert.equal(afterToggle.length, 5);
  const resolved5 = resolveSelectedCollagePhotos({
    ...sampleReport,
    selectedCollagePhotoIds: afterToggle,
  });
  assert.equal(resolved5.meetsRecommendedMinimum, false);
});

test('applyOfficeApproval records office review, optional recommendations update, and office signature', () => {
  const updated = applyOfficeApproval(sampleReport, {
    status: 'Aprobado Oficina',
    reviewerUid: 'usr-admin-1',
    reviewerName: 'Carmen Herrera',
    reviewerRut: '15.442.890-3',
    reviewerRole: 'Jefe de Operaciones (Oficina)',
    notes: 'Collage curado (6 fotos) y folio validado para envío a Cencosud.',
    updatedRecommendations: 'Programar cambio de resortes en próxima ventana nocturna.',
    officeSignatureDataUrl: 'data:image/png;base64,OFFICESIG',
    nowIso: '2026-12-03T18:10:00Z',
  });

  assert.equal(updated.officeReview?.status, 'Aprobado Oficina');
  assert.equal(updated.officeReview?.reviewedByName, 'Carmen Herrera');
  assert.equal(updated.officeReview?.signedFromOffice, true);
  assert.equal(updated.supervisorSignature?.signatureDataUrl, 'data:image/png;base64,OFFICESIG');
  assert.equal(updated.supervisorSignature?.signerRut, '15.442.890-3');
  assert.equal(
    updated.recommendations,
    'Programar cambio de resortes en próxima ventana nocturna.'
  );
  // Original record remains untouched
  assert.equal(sampleReport.officeReview, undefined);
});
