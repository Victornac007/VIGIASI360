import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateNextToolQrCode,
  buildPrintableQrLabels,
  buildPrintableToolQrLabels,
  findActiveWorkOrderForAsset,
  matchAssetByQrCode,
  matchToolByQrCode,
  parseScannedQrCode,
} from './qrAssetEngine.ts';
import { AC_MONTELEC_STATE } from '../data/seedData.ts';

test('parseScannedQrCode extracts codes from canonical prefixes, URLs, and bare tokens', () => {
  assert.equal(parseScannedQrCode('  QR-ACM-E643-01  '), 'QR-ACM-E643-01');
  assert.equal(parseScannedQrCode('VIGIA:ASSET:QR-ACM-E643-01'), 'QR-ACM-E643-01');
  assert.equal(parseScannedQrCode('VIGIA:TOOL:TL-ACM-01'), 'TL-ACM-01');
  assert.equal(
    parseScannedQrCode('https://vigiaops.app/scan?qr=QR-ACM-E643-02'),
    'QR-ACM-E643-02'
  );
  assert.equal(parseScannedQrCode(''), '');
});

test('matchAssetByQrCode resolves exact codes case-insensitively and unique partial tokens', () => {
  const target = AC_MONTELEC_STATE.assets[0];
  assert.equal(matchAssetByQrCode(AC_MONTELEC_STATE.assets, target.qrCode)?.id, target.id);
  assert.equal(
    matchAssetByQrCode(AC_MONTELEC_STATE.assets, `vigia:asset:${target.qrCode.toLowerCase()}`)?.id,
    target.id
  );
  assert.equal(matchAssetByQrCode(AC_MONTELEC_STATE.assets, target.id)?.id, target.id);
  assert.equal(matchAssetByQrCode(AC_MONTELEC_STATE.assets, 'CODIGO-INEXISTENTE-999'), null);
});

test('matchToolByQrCode resolves workshop tools by QR code and id', () => {
  const tool = AC_MONTELEC_STATE.tools[0];
  assert.equal(matchToolByQrCode(AC_MONTELEC_STATE.tools, tool.qrCode)?.id, tool.id);
  assert.equal(
    matchToolByQrCode(AC_MONTELEC_STATE.tools, `VIGIA:TOOL:${tool.qrCode}`)?.id,
    tool.id
  );
  assert.equal(matchToolByQrCode(AC_MONTELEC_STATE.tools, 'NO-EXISTE'), null);
});

test('findActiveWorkOrderForAsset prioritizes active branch work orders and ignores completed ones', () => {
  const seededActiveOrder = AC_MONTELEC_STATE.workOrders.find((w) => w.status !== 'Completada');
  assert.ok(seededActiveOrder, 'Expected at least one active work order in seed data');
  const matchingAsset =
    AC_MONTELEC_STATE.assets.find((a) => a.siteId === seededActiveOrder.siteId) ??
    AC_MONTELEC_STATE.assets[0];

  const activeOrder = findActiveWorkOrderForAsset(
    [{ ...seededActiveOrder, siteId: matchingAsset.siteId }],
    matchingAsset
  );
  assert.ok(activeOrder, 'Expected active work order at asset branch');
  assert.notEqual(activeOrder.status, 'Completada');
  assert.equal(activeOrder.siteId, matchingAsset.siteId);

  // Completed-only list should return null
  const completedOnly = AC_MONTELEC_STATE.workOrders.filter((w) => w.status === 'Completada');
  assert.equal(findActiveWorkOrderForAsset(completedOnly, matchingAsset), null);
});

test('buildPrintableQrLabels formats dimensions, motor specs, and branch metadata cleanly', () => {
  const labels = buildPrintableQrLabels(
    AC_MONTELEC_STATE.assets,
    AC_MONTELEC_STATE.sites,
    AC_MONTELEC_STATE.clients,
    'AC MONTELEC'
  );
  assert.equal(labels.length, AC_MONTELEC_STATE.assets.length);
  const shutterLabel = labels.find((l) => l.category === 'Cortina Metálica');
  assert.ok(shutterLabel, 'Expected at least one shutter QR label');
  assert.equal(shutterLabel.companyName, 'AC MONTELEC');
  assert.ok(shutterLabel.qrCode.length > 0);
  assert.ok(shutterLabel.dimensionsLabel.includes('mm') || shutterLabel.dimensionsLabel.includes('relevar'));
});

test('allocateNextToolQrCode uses company prefix cleanly and avoids collisions', () => {
  assert.equal(
    allocateNextToolQrCode('ACM', AC_MONTELEC_STATE.tools),
    'ACM-HER-004'
  );
  assert.equal(
    allocateNextToolQrCode(undefined, [{ qrCode: 'HER-QR-001' }, { qrCode: 'HER-QR-005' }]),
    'HER-QR-006'
  );
});

test('buildPrintableToolQrLabels formats CLP replacement values and crew custody cleanly', () => {
  const labels = buildPrintableToolQrLabels(
    AC_MONTELEC_STATE.tools,
    AC_MONTELEC_STATE.crews,
    'AC MONTELEC',
    'CLP'
  );
  assert.equal(labels.length, AC_MONTELEC_STATE.tools.length);
  assert.equal(labels[0].companyName, 'AC MONTELEC');
  assert.match(labels[0].replacementValueFormatted, /490\.000/);
  assert.ok(!labels[0].replacementValueFormatted.includes('US'));
});
