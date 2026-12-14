import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmergencyOcEmailTemplate,
  buildOfficialClosureHtmlAttachment,
  buildRawMimeMessage,
  buildTechnicalClosureEmailTemplate,
  deriveTechnicalClosureStage,
  evaluateThreeDocPackage,
  formatCompanyCurrency,
  summarizeClosurePipeline,
  utf8ToBase64,
} from './technicalClosureEngine';
import type { FieldExecutionRecord, InvoiceRecord, WorkOrder } from '../types/logistics';

function makeOrder(overrides: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id: 'wo-1',
    code: 'ACM-2026-09367',
    otFolio: '09367',
    serviceType: 'preventiva_cortinas',
    purchaseOrderNumber: 'OC. 587691',
    quoteNumber: 'COT-2026-412',
    title: 'Mantención preventiva 4 cortinas — Easy Ochagavía',
    description: 'Trabajo preventivo estándar',
    siteId: 'acm-site-1',
    category: 'Cortina Metálica',
    priority: 'Alta',
    status: 'Completada',
    assignedCrewId: 'acm-crew-1',
    assignedMemberUids: ['acm-op-rodrigo'],
    assignmentMode: 'Manual',
    scheduledDate: '2026-12-03',
    scheduledTime: '09:00',
    estimatedDurationMin: 180,
    createdAt: '2026-12-03T08:00:00Z',
    photos: [],
    permit: {
      permitNumber: 'PT-1',
      status: 'Aprobado',
      siteSupervisor: 'Supervisor',
      scheduledWindow: '09:00–12:00',
      workTypeTags: [],
      checklist: [],
      notes: '',
    },
    laborCost: 480000,
    partsCost: 95000,
    ...overrides,
  };
}

function makeClosedReport(overrides: Partial<FieldExecutionRecord> = {}): FieldExecutionRecord {
  return {
    id: 'fr-1',
    workOrderId: 'wo-1',
    siteId: 'acm-site-1',
    serviceType: 'preventiva_cortinas',
    otFolio: '09367',
    executionDate: '2026-12-03',
    startTime: '09:00',
    endTime: '11:45',
    requestedBy: 'Luis Vargas',
    purchaseOrderNumber: 'OC. 587691',
    quoteNumber: 'COT-2026-412',
    customFieldValues: {},
    technicianAttendance: [],
    sheets: [],
    lineItems: [],
    stagePhotos: [],
    generalObservations: 'Equipos operativos al cierre.',
    recommendations: 'Cotizar cambio de resorte.',
    closedWithoutClientSignature: false,
    status: 'Cerrado Técnico',
    createdAt: '2026-12-03T09:00:00Z',
    updatedAt: '2026-12-03T11:45:00Z',
    ...overrides,
  };
}

test('evaluateThreeDocPackage validates full 3-document closure readiness', () => {
  const order = makeOrder();
  const report = makeClosedReport();
  const pkg = evaluateThreeDocPackage(order, report);
  assert.equal(pkg.readyCount, 3);
  assert.equal(pkg.canSendTechnicalClosure, true);
  assert.equal(pkg.isEmergencyWithoutOc, false);
  assert.deepEqual(pkg.missingItems, []);
});

test('evaluateThreeDocPackage detects emergency executed without OC and enables OC request', () => {
  const emergencyOrder = makeOrder({
    id: 'wo-emg',
    serviceType: 'correctiva_emergencia',
    priority: 'Urgente',
    purchaseOrderNumber: '',
    quoteNumber: 'COT-2026-425',
    technicalClosure: { isEmergencyWithoutPriorOc: true, quoteAmount: 385000 },
  });
  const report = makeClosedReport({
    workOrderId: 'wo-emg',
    otFolio: '09420',
    purchaseOrderNumber: '',
    quoteNumber: 'COT-2026-425',
  });
  const pkg = evaluateThreeDocPackage(emergencyOrder, report);
  assert.equal(pkg.hasOc, false);
  assert.equal(pkg.isEmergencyWithoutOc, true);
  assert.equal(pkg.canRequestEmergencyOc, true);
  assert.equal(pkg.canSendTechnicalClosure, false);
  assert.equal(deriveTechnicalClosureStage(emergencyOrder, report, []), 'esperando_oc_emergencia');
});

test('deriveTechnicalClosureStage transitions across all 5 billing stages', () => {
  const order = makeOrder();
  const report = makeClosedReport();
  assert.equal(deriveTechnicalClosureStage(order, null, []), 'en_terreno');
  assert.equal(deriveTechnicalClosureStage(order, report, []), 'listo_cierre_tecnico');

  const sentOrder = makeOrder({
    technicalClosure: { closureSentAt: '2026-12-03T13:00:00Z', closureSentTo: 'mantencion@cencosud.cl' },
  });
  assert.equal(deriveTechnicalClosureStage(sentOrder, report, []), 'cierre_enviado');

  const issuedInvoice: InvoiceRecord = {
    id: 'inv-1',
    number: 'FAC-1',
    workOrderId: 'wo-1',
    siteId: 'acm-site-1',
    clientName: 'Cencosud',
    issueDate: '2026-12-03',
    dueDate: '2027-01-02',
    status: 'Emitida',
    items: [],
    taxRate: 0.19,
  };
  assert.equal(deriveTechnicalClosureStage(sentOrder, report, [issuedInvoice]), 'facturado');
  assert.equal(
    deriveTechnicalClosureStage(sentOrder, report, [{ ...issuedInvoice, status: 'Pagada' }]),
    'cobrado'
  );
});

test('summarizeClosurePipeline aggregates counts and pending billing estimate accurately', () => {
  const woReady = makeOrder({ id: 'wo-ready', laborCost: 400000, partsCost: 50000 });
  const woEmg = makeOrder({
    id: 'wo-emg',
    serviceType: 'correctiva_emergencia',
    purchaseOrderNumber: '',
    technicalClosure: { isEmergencyWithoutPriorOc: true, quoteAmount: 300000 },
  });
  const woField = makeOrder({ id: 'wo-field', status: 'Pendiente' });
  const reports = [
    makeClosedReport({ id: 'r1', workOrderId: 'wo-ready' }),
    makeClosedReport({ id: 'r2', workOrderId: 'wo-emg', purchaseOrderNumber: '' }),
  ];

  const summary = summarizeClosurePipeline([woReady, woEmg, woField], reports, []);
  assert.equal(summary.listoCierreCount, 1);
  assert.equal(summary.esperandoOcCount, 1);
  assert.equal(summary.enTerrenoCount, 1);
  assert.equal(summary.pendingBillingEstimate, 750000);
});

test('email templates and HTML attachment contain OC, Cotización and OT Folio', () => {
  const order = makeOrder();
  const report = makeClosedReport();
  const emgDraft = buildEmergencyOcEmailTemplate({ order, report });
  assert.ok(emgDraft.subject.includes('OT N° 09367'));
  assert.ok(emgDraft.textBody.includes('COT-2026-412'));

  const closureDraft = buildTechnicalClosureEmailTemplate({ order, report });
  assert.ok(closureDraft.subject.includes('OC. 587691'));
  assert.ok(closureDraft.textBody.includes('3 respaldos'));

  const htmlAtt = buildOfficialClosureHtmlAttachment({ order, report });
  assert.equal(htmlAtt.fileName, 'OrdenServicio_OT_09367.html');
  assert.ok(htmlAtt.html.includes('OC. 587691'));
});

test('buildRawMimeMessage outputs valid base64url RFC 2822 multipart email with UTF-8 subject', () => {
  const raw = buildRawMimeMessage({
    to: 'mantencion@cencosud.cl',
    cc: 'finanzas@acmontelec.cl',
    subject: 'Cierre Técnico — Easy Ochagavía · OT N° 09367',
    textBody: 'Adjuntamos OC, Cotización y Orden de Servicio.',
    attachments: [
      {
        fileName: 'OrdenServicio_OT_09367.html',
        mimeType: 'text/html',
        base64Content: utf8ToBase64('<html><body>OT 09367</body></html>'),
      },
    ],
  });
  assert.equal(/[+/=]/.test(raw), false);
  const decoded = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.ok(decoded.includes('To: mantencion@cencosud.cl'));
  assert.ok(decoded.includes('Cc: finanzas@acmontelec.cl'));
  assert.ok(decoded.includes('Subject: =?UTF-8?B?'));
  assert.ok(decoded.includes('Content-Type: multipart/mixed;'));
  assert.ok(decoded.includes('filename="OrdenServicio_OT_09367.html"'));
});

test('formatCompanyCurrency handles CLP without decimals and USD with decimals', () => {
  assert.match(formatCompanyCurrency(575000, 'CLP'), /^\$\s?575[.,]000$/);
  assert.equal(formatCompanyCurrency(1250.5, 'USD'), '$1,250.50');
});
