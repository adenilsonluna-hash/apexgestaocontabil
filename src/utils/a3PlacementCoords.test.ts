import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import {
  applyKeyboardNudge,
  applyResizeHandleDelta,
  arePlacementsEqual,
  computeExactPdfCoordinates,
  DEFAULT_A4_PAGE_DIMS_PT,
  formatSavedPlacementSummary,
  persistA3PlacementInState,
} from './a3PlacementCoords';
import type { SignaturePlacement } from '../types/apex';

test('computeExactPdfCoordinates converts top-left percentages into bottom-left PDF points and mm accurately', () => {
  const placement: SignaturePlacement = {
    page: 2,
    xPercent: 25,
    yPercent: 50,
    widthPercent: 40,
    heightPercent: 10,
  };
  const coords = computeExactPdfCoordinates(placement, DEFAULT_A4_PAGE_DIMS_PT, 3);
  assert.equal(coords.page, 2);
  assert.equal(coords.xPercent, 25);
  assert.equal(coords.yPercent, 50);
  // xPt = 25% of 595.28 = 148.82
  assert.ok(Math.abs(coords.xPt - 148.82) < 0.05);
  // widthPt = 40% of 595.28 = 238.11
  assert.ok(Math.abs(coords.widthPt - 238.11) < 0.05);
  // heightPt = 10% of 841.89 = 84.19
  assert.ok(Math.abs(coords.heightPt - 84.19) < 0.05);
  // yPt (bottom-left) = 841.89 - 0.5*841.89 - 84.189 = 336.76
  assert.ok(Math.abs(coords.yPt - 336.76) < 0.1);
  // xMm = 25% of 210mm = 52.5mm
  assert.ok(Math.abs(coords.xMm - 52.5) < 0.2);

  const summary = formatSavedPlacementSummary(coords);
  assert.match(summary, /Pág\. 2/);
  assert.match(summary, /149 pt/);
});

test('arePlacementsEqual detects identical vs modified coordinates accurately', () => {
  const base: SignaturePlacement = {
    page: 1,
    xPercent: 57,
    yPercent: 83,
    widthPercent: 38,
    heightPercent: 10.5,
  };
  assert.equal(arePlacementsEqual(base, { ...base }), true);
  assert.equal(arePlacementsEqual(base, { ...base, xPercent: 57.05 }), true);
  assert.equal(arePlacementsEqual(base, { ...base, xPercent: 40 }), false);
  assert.equal(arePlacementsEqual(base, { ...base, page: 2 }), false);
  assert.equal(arePlacementsEqual(base, null), false);
});

test('applyResizeHandleDelta and applyKeyboardNudge clamp cleanly inside page bounds', () => {
  const start: SignaturePlacement = {
    page: 1,
    xPercent: 60,
    yPercent: 80,
    widthPercent: 35,
    heightPercent: 10,
  };

  // Enlarging width beyond right edge pulls xPercent inward safely
  const resized = applyResizeHandleDelta(start, 15, 4, 2);
  assert.equal(resized.widthPercent, 50);
  assert.equal(resized.heightPercent, 14);
  assert.ok(resized.xPercent + resized.widthPercent <= 100.01);
  assert.ok(resized.yPercent + resized.heightPercent <= 100.01);

  // Keyboard arrow nudge works for all 4 directions and ignores non-arrow keys
  const left = applyKeyboardNudge(start, 'ArrowLeft', 2, 2)!;
  assert.equal(left.xPercent, 58);
  const up = applyKeyboardNudge(start, 'ArrowUp', 1.5, 2)!;
  assert.equal(up.yPercent, 78.5);
  assert.equal(applyKeyboardNudge(start, 'Enter', 2, 2), null);
});

test('persistA3PlacementInState saves confirmed A3 coordinates without losing existing A3 preferences', () => {
  const initial = createSeededState();
  initial.config.a3Preferences = {
    defaultProvider: 'assinador_serpro',
    defaultTokenLabel: 'Token SafeNet 5110',
    defaultSignerName: 'Adenilson Luna',
    defaultSignerDoc: '885.862.352-53',
    defaultStampSize: 'amplo',
  };

  const savedCoords: SignaturePlacement = {
    page: 2,
    xPercent: 22.5,
    yPercent: 71.25,
    widthPercent: 42,
    heightPercent: 11.5,
  };

  const updated = persistA3PlacementInState(initial, savedCoords, '2026-11-22T21:00:00.000Z');
  assert.equal(updated.config.a3Preferences?.defaultProvider, 'assinador_serpro');
  assert.equal(updated.config.a3Preferences?.defaultTokenLabel, 'Token SafeNet 5110');
  assert.equal(updated.config.a3Preferences?.defaultSignerName, 'Adenilson Luna');
  assert.deepEqual(updated.config.a3Preferences?.savedPlacement, savedCoords);
  assert.equal(updated.config.a3Preferences?.savedPlacementUpdatedAtIso, '2026-11-22T21:00:00.000Z');
});
