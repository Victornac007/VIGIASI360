import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateNextOtFolio,
  createDraftFieldExecution,
  summarizeExecutionFindings,
  validateCurtainSheetCompletion,
  validateWorkOrderExecutionClosure,
} from './fieldExecutionEngine';
import { createDefaultCompanyTemplateConfig } from './montelecConfigEngine';
import { INITIAL_COMPANY_STATES } from '../data/seedData';
import { AC_MONTELEC_COMPANY_ID } from './governanceEngine';

test('draft field execution initializes 22 core items, digital OT folio, and crew attendance with RUTs', () => {
  const montelec = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const order = montelec.workOrders[0];
  const site = montelec.sites.find((s) => s.id === order.siteId);
  const crew = montelec.crews.find((c) => c.id === order.assignedCrewId);

  const draft = createDraftFieldExecution({
    order,
    site,
    crew,
    assets: montelec.assets,
    users: montelec.users,
    templateConfig: montelec.templateConfig,
    nowIso: '2026-12-03T09:00:00Z',
  });

  assert.equal(draft.sheets.length, 1);
  assert.equal(draft.sheets[0].items.length, 22);
  assert.ok(draft.sheets[0].items.every((i) => i.isCore && i.requirePhoto));
  assert.ok(draft.technicianAttendance.length >= 2);
  assert.ok(draft.technicianAttendance.some((t) => t.rut.includes('-')));
  assert.equal(draft.otFolio, order.otFolio);
});

test('validateCurtainSheetCompletion enforces status and mandatory photo per item (skipping photo only for N/A)', () => {
  const montelec = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const draft = createDraftFieldExecution({
    order: montelec.workOrders[0],
    site: montelec.sites[0],
    crew: montelec.crews[0],
    assets: montelec.assets,
    users: montelec.users,
    templateConfig: montelec.templateConfig,
  });

  const emptyCheck = validateCurtainSheetCompletion(draft.sheets[0], true);
  assert.equal(emptyCheck.isComplete, false);
  assert.equal(emptyCheck.missingStatusCount, 22);
  assert.equal(emptyCheck.missingPhotoCount, 22);
  assert.equal(emptyCheck.firstMissingItemId, 'core-curtain-01');

  // Fill all 22 statuses without photos -> still blocked by mandatory photo gate
  const withStatuses = {
    ...draft.sheets[0],
    items: draft.sheets[0].items.map((item, idx) => ({
      ...item,
      status: idx === 21 ? ('NA' as const) : ('OK' as const),
    })),
  };
  const missingPhotosCheck = validateCurtainSheetCompletion(withStatuses, true);
  assert.equal(missingPhotosCheck.isComplete, false);
  assert.equal(missingPhotosCheck.missingStatusCount, 0);
  assert.equal(missingPhotosCheck.missingPhotoCount, 21);

  // Attach photos to the 21 non-NA items -> passes validation cleanly
  const completeSheet = {
    ...withStatuses,
    items: withStatuses.items.map((item) =>
      item.status === 'NA' ? item : { ...item, photoDataUrl: 'data:image/jpeg;base64,abc123' }
    ),
  };
  const passed = validateCurtainSheetCompletion(completeSheet, true);
  assert.equal(passed.isComplete, true);
  assert.equal(passed.attachedPhotosCount, 21);
  assert.equal(passed.missingPhotoCount, 0);
});

test('validateWorkOrderExecutionClosure gates signatures, times, custom fields, and allows nocturnal no-signature constancia', () => {
  const config = createDefaultCompanyTemplateConfig(AC_MONTELEC_COMPANY_ID);
  const montelec = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const draft = createDraftFieldExecution({
    order: montelec.workOrders[0],
    site: montelec.sites[0],
    crew: montelec.crews[0],
    assets: montelec.assets,
    users: montelec.users,
    templateConfig: config,
  });

  const completeSheet = {
    ...draft.sheets[0],
    items: draft.sheets[0].items.map((item) => ({
      ...item,
      status: 'OK' as const,
      photoDataUrl: 'data:image/jpeg;base64,ok',
    })),
  };

  // Missing endTime and signatures -> blocked
  const blocked = validateWorkOrderExecutionClosure(
    { ...draft, sheets: [completeSheet], endTime: '' },
    config
  );
  assert.equal(blocked.canClose, false);
  assert.ok(blocked.blockers.some((b) => b.includes('hora de término')));
  assert.ok(blocked.blockers.some((b) => b.includes('Supervisor')));
  assert.ok(blocked.blockers.some((b) => b.includes('Recibe Conforme')));

  // Close with Supervisor signature + authorized nocturnal constancia (no client signature)
  const nocturnalReady = validateWorkOrderExecutionClosure(
    {
      ...draft,
      sheets: [completeSheet],
      requestedBy: 'Luis Vargas Arcos',
      startTime: '22:00',
      endTime: '23:45',
      supervisorSignature: {
        signerName: 'Rodrigo Contreras',
        signerRut: '18.421.903-4',
        signerRole: 'Supervisor AC MONTELEC',
        signatureDataUrl: 'data:image/png;base64,sig1',
        signedAt: '2026-12-03T23:45:00Z',
      },
      closedWithoutClientSignature: true,
      noClientSignatureReason: 'Turno nocturno con tienda cerrada; respaldo enviado por Gmail.',
    },
    config
  );
  assert.equal(nocturnalReady.canClose, true);
  assert.equal(nocturnalReady.blockers.length, 0);
});

test('summarizeExecutionFindings prioritizes X over R findings and builds collage photos', () => {
  const montelec = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const draft = createDraftFieldExecution({
    order: montelec.workOrders[0],
    site: montelec.sites[0],
    crew: montelec.crews[0],
    assets: montelec.assets,
    users: montelec.users,
    templateConfig: montelec.templateConfig,
  });

  const populated = {
    ...draft,
    sheets: [
      {
        ...draft.sheets[0],
        items: draft.sheets[0].items.map((item, idx) => ({
          ...item,
          status:
            idx === 2
              ? ('R' as const)
              : idx === 5
              ? ('X' as const)
              : idx === 12
              ? ('X' as const)
              : ('OK' as const),
          note: idx === 5 ? 'Tope inferior quebrado' : undefined,
          photoDataUrl: `data:image/jpeg;base64,p${idx}`,
        })),
      },
    ],
  };

  const summary = summarizeExecutionFindings(populated);
  assert.equal(summary.totalPoints, 22);
  assert.equal(summary.okCount, 19);
  assert.equal(summary.repairCount, 1);
  assert.equal(summary.damagedCount, 2);
  assert.equal(summary.criticalFindings.length, 3);
  assert.equal(summary.criticalFindings[0].status, 'X');
  assert.equal(summary.criticalFindings[2].status, 'R');
  assert.equal(summary.collagePhotos.length, 22);
});

test('allocateNextOtFolio skips already-used folios and formats with 5 digits', () => {
  const res = allocateNextOtFolio(9419, ['09367', '09419', '09420']);
  assert.equal(res.folio, '09421');
  assert.equal(res.nextCounter, 9422);
});

test('puertas_emergencia supports si_no_brm answers while strictly requiring proof photo per item', () => {
  const montelec = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const order = {
    ...montelec.workOrders[0],
    serviceType: 'puertas_emergencia' as const,
    category: 'Puerta de Emergencia' as const,
  };
  const draft = createDraftFieldExecution({
    order,
    site: montelec.sites[0],
    crew: montelec.crews[0],
    assets: montelec.assets,
    users: montelec.users,
    templateConfig: montelec.templateConfig,
  });

  assert.equal(draft.serviceType, 'puertas_emergencia');
  assert.equal(draft.sheets[0].sheetKind, 'puerta_emergencia');
  assert.equal(draft.sheets[0].items.length, 13);

  const answeredNoPhotos = {
    ...draft.sheets[0],
    items: draft.sheets[0].items.map((item, idx) => ({
      ...item,
      yesNo: idx === 0 ? ('SI' as const) : null,
      doorScale: idx === 0 ? ('BIEN' as const) : idx === 1 ? ('REGULAR' as const) : ('BIEN' as const),
      status: null,
    })),
  };
  const blocked = validateCurtainSheetCompletion(answeredNoPhotos, true);
  assert.equal(blocked.missingStatusCount, 0);
  assert.equal(blocked.missingPhotoCount, 13);
  assert.equal(blocked.isComplete, false);

  const withPhotos = {
    ...answeredNoPhotos,
    items: answeredNoPhotos.items.map((item) => ({
      ...item,
      photoDataUrl: 'data:image/jpeg;base64,door-proof',
    })),
  };
  const ok = validateCurtainSheetCompletion(withPhotos, true);
  assert.equal(ok.isComplete, true);
  assert.equal(ok.missingPhotoCount, 0);
});

test('checklist_cortinas_ac creates 30 subtasks with procedure hints and requires proof photos', () => {
  const montelec = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID];
  const order = {
    ...montelec.workOrders[0],
    serviceType: 'checklist_cortinas_ac' as const,
  };
  const draft = createDraftFieldExecution({
    order,
    site: montelec.sites[0],
    crew: montelec.crews[0],
    assets: montelec.assets,
    users: montelec.users,
    templateConfig: montelec.templateConfig,
  });

  assert.equal(draft.sheets[0].items.length, 30);
  assert.ok(draft.sheets[0].items.every((i) => Boolean(i.procedureHint) && i.requirePhoto));

  const missingPhotos = {
    ...draft.sheets[0],
    items: draft.sheets[0].items.map((i) => ({ ...i, status: 'OK' as const })),
  };
  const blocked = validateCurtainSheetCompletion(missingPhotos, true);
  assert.equal(blocked.isComplete, false);
  assert.equal(blocked.missingStatusCount, 0);
  assert.equal(blocked.missingPhotoCount, 30);
});

