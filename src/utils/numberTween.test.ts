import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTweenProgress,
  easeOutCubic,
  interpolateTweenValue,
  shouldRunFirstLoadTween,
} from './numberTween';

test('easeOutCubic satisfies boundaries and decelerates monotonically', () => {
  assert.equal(easeOutCubic(-0.5), 0);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(1.5), 1);

  const q1 = easeOutCubic(0.25);
  const mid = easeOutCubic(0.5);
  const q3 = easeOutCubic(0.75);
  assert.ok(q1 > 0.25, 'ease-out starts faster than linear');
  assert.ok(q1 < mid && mid < q3 && q3 < 1);
  assert.ok(mid - q1 > q3 - mid, 'ease-out decelerates toward the end');
});

test('computeTweenProgress handles stagger delays and zero durations cleanly', () => {
  assert.equal(computeTweenProgress(50, 900, 100), 0);
  assert.equal(computeTweenProgress(100, 900, 100), 0);
  assert.equal(computeTweenProgress(550, 900, 100), 0.5);
  assert.equal(computeTweenProgress(1000, 900, 100), 1);
  assert.equal(computeTweenProgress(1500, 900, 100), 1);
  assert.equal(computeTweenProgress(10, 0, 0), 1);
});

test('interpolateTweenValue handles positive, negative, zero, and exact boundary values', () => {
  assert.equal(interpolateTweenValue(0, 125430.5, 0), 0);
  assert.equal(interpolateTweenValue(0, 125430.5, 1), 125430.5);

  const midPositive = interpolateTweenValue(0, 1000, 0.5);
  assert.ok(midPositive > 800 && midPositive < 950);

  const midNegative = interpolateTweenValue(0, -5000, 0.5);
  assert.ok(midNegative < -4000 && midNegative > -4800);
  assert.equal(interpolateTweenValue(0, -5000, 1), -5000);
  assert.equal(interpolateTweenValue(0, 0, 0.5), 0);
});

test('shouldRunFirstLoadTween runs only on initial load and respects reduced motion', () => {
  assert.equal(shouldRunFirstLoadTween(false, false, true), true);
  assert.equal(shouldRunFirstLoadTween(true, false, true), false);
  assert.equal(shouldRunFirstLoadTween(false, true, true), false);
  assert.equal(shouldRunFirstLoadTween(false, false, false), false);
});
