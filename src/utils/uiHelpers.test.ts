import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPANY_ACCENT_STYLES } from '../lib/companyAccents';
import { computeTrapFocusTarget } from '../hooks/useGlobalModalEscape';
import { isChunkLoadError } from '../components/ModuleErrorBoundary';
import { inferToastKind } from '../components/ToastStack';

test('COMPANY_ACCENT_STYLES defines all required theme classes for every accent', () => {
  const expectedKeys = ['crimson', 'slate', 'blue', 'emerald', 'indigo', 'amber'] as const;
  for (const key of expectedKeys) {
    const style = COMPANY_ACCENT_STYLES[key];
    assert.ok(style, `missing style for ${key}`);
    assert.ok(style.badgeBg.length > 0);
    assert.ok(style.iconBg.length > 0);
    assert.ok(style.border.length > 0);
    assert.ok(style.navActiveBg.length > 0);
    assert.ok(style.mobileActiveText.length > 0);
    assert.ok(style.dotBg.length > 0);
  }
});

test('computeTrapFocusTarget wraps Tab and Shift+Tab cleanly inside modal dialogs', () => {
  assert.equal(computeTrapFocusTarget(0, -1, false), -1);
  assert.equal(computeTrapFocusTarget(1, 0, false), 0);
  assert.equal(computeTrapFocusTarget(1, 0, true), 0);

  // Focus outside dialog moves to first or last element
  assert.equal(computeTrapFocusTarget(4, -1, false), 0);
  assert.equal(computeTrapFocusTarget(4, -1, true), 3);

  // Wrap boundaries
  assert.equal(computeTrapFocusTarget(4, 3, false), 0);
  assert.equal(computeTrapFocusTarget(4, 0, true), 3);

  // Native tab order runs inside boundaries
  assert.equal(computeTrapFocusTarget(4, 1, false), null);
  assert.equal(computeTrapFocusTarget(4, 2, true), null);
});

test('isChunkLoadError identifies network and dynamic import failures', () => {
  assert.equal(
    isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/ScheduleView.js')),
    true
  );
  assert.equal(isChunkLoadError(new Error('Loading chunk 12 failed')), true);
  assert.equal(isChunkLoadError(new Error('ChunkLoadError: timeout')), true);
  assert.equal(isChunkLoadError(new Error('Cannot read properties of undefined')), false);
  assert.equal(isChunkLoadError(null), false);
});

test('inferToastKind classifies Spanish operational messages accurately', () => {
  assert.equal(inferToastKind('No se pudo procesar la foto seleccionada.'), 'error');
  assert.equal(inferToastKind('Solicitud "Gasto" marcada como rechazada.'), 'error');
  assert.equal(inferToastKind('Avance guardado en el teléfono (sin señal).'), 'warning');
  assert.equal(inferToastKind('No hay franjas libres compatibles para este día.'), 'success');
  assert.equal(inferToastKind('Hay un conflicto de horario con la cuadrilla.'), 'warning');
  assert.equal(inferToastKind('Bitácora de auditoría exportada en CSV (42 eventos).'), 'info');
  assert.equal(inferToastKind('PDF de factura F-101 descargado.'), 'info');
  assert.equal(inferToastKind('Orden OT-2026-01 creada con éxito.'), 'success');
});
