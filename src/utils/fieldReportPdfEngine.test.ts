import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_COMPANIES,
  INITIAL_COMPANY_STATES,
  REFERENCE_DATE_ISO,
} from '../data/seedData';
import { AC_MONTELEC_COMPANY_ID } from './governanceEngine';
import {
  buildKardexCsv,
  createAccessRosterPdfDocument,
  createAssetQrLabelsPdfDocument,
  createClientMonthlyReportPdfDocument,
  createFieldReportPdfDocument,
  createKardexPdfDocument,
  createToolQrLabelsPdfDocument,
  pdfDocumentToBase64,
} from './fieldReportPdfEngine';
import {
  buildClientMonthlyConsolidation,
  detectOperationalHomeAlerts,
  formatMonthKeyEs,
} from './clientConsolidationEngine';
import { buildAccessRosterDocument } from './montelecConfigEngine';
import { reconcileSparePartsFromFieldReport } from './partsConsumptionEngine';
import { createLowStockPurchaseOrder, receivePurchaseOrder } from './purchaseOrderEngine';

const company = INITIAL_COMPANIES.find((c) => c.id === AC_MONTELEC_COMPANY_ID)!;
const state = INITIAL_COMPANY_STATES[AC_MONTELEC_COMPANY_ID]!;

test('createFieldReportPdfDocument generates valid PDF binary for planilla, informe, ot, and completo', async () => {
  const report = state.fieldReports[0];
  assert.ok(report, 'Seed should include at least one field report');
  const order = state.workOrders.find((w) => w.id === report.workOrderId)!;
  const site = state.sites.find((s) => s.id === report.siteId);
  const client = site?.clientId ? state.clients.find((c) => c.id === site.clientId) : undefined;
  const crew = order.assignedCrewId ? state.crews.find((c) => c.id === order.assignedCrewId) : undefined;

  for (const docType of ['planilla', 'informe', 'ot', 'completo'] as const) {
    const doc = await createFieldReportPdfDocument({
      docType,
      company,
      order,
      site,
      client,
      crew,
      templateConfig: state.templateConfig,
      report,
    });
    const raw = doc.output('datauristring');
    assert.ok(raw.startsWith('data:application/pdf'), `${docType} should produce PDF data URI`);
    const base64 = pdfDocumentToBase64(doc);
    assert.ok(base64.length > 500, `${docType} base64 payload should be non-empty`);
    const decodedHeader = Buffer.from(base64, 'base64').subarray(0, 5).toString('utf8');
    assert.equal(decodedHeader, '%PDF-', `${docType} decoded bytes must start with %PDF-`);
  }
});

test('createAccessRosterPdfDocument and QR label PDF generators output valid PDF documents', () => {
  const order = state.workOrders[0];
  const site = state.sites.find((s) => s.id === order.siteId)!;
  const client = state.clients.find((c) => c.id === site.clientId);
  const crew = state.crews.find((c) => c.id === order.assignedCrewId);

  const roster = buildAccessRosterDocument({
    companyName: company.name,
    order,
    site,
    client,
    crew,
    users: state.users,
    referenceDateIso: REFERENCE_DATE_ISO,
  });
  const rosterPdf = createAccessRosterPdfDocument(roster);
  assert.equal(
    Buffer.from(pdfDocumentToBase64(rosterPdf), 'base64').subarray(0, 5).toString('utf8'),
    '%PDF-'
  );

  const assetQrPdf = createAssetQrLabelsPdfDocument({
    companyName: company.name,
    assets: state.assets.slice(0, 4),
    sites: state.sites,
    density: 'standard',
  });
  assert.equal(
    Buffer.from(pdfDocumentToBase64(assetQrPdf), 'base64').subarray(0, 5).toString('utf8'),
    '%PDF-'
  );

  const toolQrPdf = createToolQrLabelsPdfDocument({
    companyName: company.name,
    tools: state.tools.slice(0, 4),
    density: 'compact',
  });
  assert.equal(
    Buffer.from(pdfDocumentToBase64(toolQrPdf), 'base64').subarray(0, 5).toString('utf8'),
    '%PDF-'
  );
});

test('buildClientMonthlyConsolidation, PDF report, and detectOperationalHomeAlerts work accurately', () => {
  const client = state.clients[0];
  assert.ok(client, 'Seed should include clients');

  const consolidation = buildClientMonthlyConsolidation({
    client,
    sites: state.sites,
    assets: state.assets,
    workOrders: state.workOrders,
    fieldReports: state.fieldReports,
    monthKey: 'todos',
    siteIdFilter: 'todas',
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.ok(consolidation.kpis.totalSites > 0);
  assert.equal(formatMonthKeyEs('2026-12'), 'Diciembre 2026');
  assert.equal(formatMonthKeyEs('todos'), 'Consolidado general');

  const pdfDoc = createClientMonthlyReportPdfDocument({
    companyName: company.name,
    consolidation,
  });
  assert.equal(
    Buffer.from(pdfDocumentToBase64(pdfDoc), 'base64').subarray(0, 5).toString('utf8'),
    '%PDF-'
  );

  const alerts = detectOperationalHomeAlerts({
    assets: state.assets,
    sites: state.sites,
    tools: state.tools,
    workOrders: state.workOrders,
    crews: state.crews,
    users: state.users,
    referenceDateIso: REFERENCE_DATE_ISO,
    referenceNowIso: `${REFERENCE_DATE_ISO}T16:30:00Z`,
  });

  assert.ok(
    alerts.fixedKitReplacementAlerts.length > 0,
    'Seeded fixed kit Reposición Requerida item should surface in operational home alerts'
  );
  assert.equal(
    alerts.totalAlerts,
    alerts.preventiveAlerts.length +
      alerts.overdueToolAlerts.length +
      alerts.fixedKitReplacementAlerts.length
  );
});

test('Kardex movements are emitted on field report spare part consumption and PO reception', () => {
  const samplePart = state.spareParts[0];
  const report = state.fieldReports[0];
  const order = state.workOrders.find((w) => w.id === report.workOrderId);
  const crew = order?.assignedCrewId
    ? state.crews.find((c) => c.id === order.assignedCrewId)
    : undefined;

  const modifiedReport = {
    ...report,
    stockReconciledByPartId: {},
    lineItems: [
      {
        id: 'li-test-kardex',
        kind: 'Suministro' as const,
        description: samplePart.name,
        quantity: 2,
        unit: samplePart.unit,
        sparePartId: samplePart.id,
        sku: samplePart.sku,
        unitCost: samplePart.unitCost,
      },
    ],
  };

  const syncRes = reconcileSparePartsFromFieldReport({
    spareParts: state.spareParts,
    report: modifiedReport,
    order,
    crew,
    referenceDateIso: REFERENCE_DATE_ISO,
  });

  assert.equal(syncRes.movements.length, 1);
  assert.equal(syncRes.movements[0].type, 'salida_ot');
  assert.equal(syncRes.movements[0].quantityDelta, -2);

  // Test PO reception Kardex entry
  const lowParts = state.spareParts.map((p, idx) => (idx === 0 ? { ...p, quantity: 0 } : p));
  const po = createLowStockPurchaseOrder(AC_MONTELEC_COMPANY_ID, lowParts, 1);
  assert.ok(po, 'PO should be generated when stock is below minimum');
  const rec = receivePurchaseOrder(po!, lowParts, 'Supervisor Test');
  assert.ok(rec.movements.length >= 1);
  assert.equal(rec.movements[0].type, 'entrada_oc');
  assert.ok(rec.movements[0].quantityDelta > 0);

  // Verify Kardex PDF and CSV export
  const kardexPdf = createKardexPdfDocument({
    companyName: company.name,
    currency: company.currency,
    movements: [...rec.movements, ...syncRes.movements],
  });
  assert.equal(
    Buffer.from(pdfDocumentToBase64(kardexPdf), 'base64').subarray(0, 5).toString('utf8'),
    '%PDF-'
  );
  const csv = buildKardexCsv({
    companyName: company.name,
    movements: [...rec.movements, ...syncRes.movements],
  });
  assert.ok(csv.includes('SKU') && csv.includes(samplePart.sku));
});
