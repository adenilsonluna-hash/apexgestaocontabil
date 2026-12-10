import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { lastMonths } from './format';
import {
  buildFinancialKpiSummary,
  buildMonthlyKpiBarSeries,
  computeDivergingBarLayout,
  computeGroupedBarLayout,
  computeSingleBarLayout,
  normalizeSparkBarHeights,
} from './d3FinancialKpis';

const BOUNDS = {
  width: 260,
  height: 76,
  marginTop: 6,
  marginRight: 4,
  marginBottom: 18,
  marginLeft: 4,
};

test('buildMonthlyKpiBarSeries and summary compute accurate 6-month revenue vs expenses from seeded state', () => {
  const state = createSeededState();
  const months = lastMonths(6, new Date('2026-11-23T12:00:00'));
  const series = buildMonthlyKpiBarSeries(state.l, months, 'previsto');

  assert.equal(series.length, 6);
  assert.equal(series[5].shortLabel, 'Nov');

  const summary = buildFinancialKpiSummary(series);
  assert.equal(summary.totalSaldo, summary.totalReceitas - summary.totalDespesas);
  assert.ok(Number.isFinite(summary.avgReceitas));
  assert.ok(Number.isFinite(summary.avgDespesas));
  assert.equal(summary.latestMonth?.ym, months[5]);
});

test('computeGroupedBarLayout uses D3 scales cleanly and handles zero-only datasets without NaN', () => {
  const populated = [
    { ym: '2026-06', label: 'jun/26', shortLabel: 'Jun', receitas: 1200, despesas: 800, saldo: 400 },
    { ym: '2026-07', label: 'jul/26', shortLabel: 'Jul', receitas: 2400, despesas: 1600, saldo: 800 },
    { ym: '2026-08', label: 'ago/26', shortLabel: 'Ago', receitas: 0, despesas: 500, saldo: -500 },
  ];

  const layout = computeGroupedBarLayout(populated, BOUNDS);
  assert.equal(layout.items.length, 3);
  assert.equal(layout.baselineY, BOUNDS.height - BOUNDS.marginBottom);

  for (const item of layout.items) {
    assert.ok(item.receitaBar.height >= 2);
    assert.ok(item.despesaBar.height >= 2);
    assert.ok(item.receitaBar.y >= BOUNDS.marginTop);
    assert.ok(item.despesaBar.y >= BOUNDS.marginTop);
    assert.ok(item.receitaBar.x < item.despesaBar.x);
  }
  assert.ok(layout.items[1].receitaBar.height > layout.items[0].receitaBar.height);

  const zeros = populated.map((p) => ({ ...p, receitas: 0, despesas: 0, saldo: 0 }));
  const zeroLayout = computeGroupedBarLayout(zeros, BOUNDS);
  for (const item of zeroLayout.items) {
    assert.equal(Number.isNaN(item.receitaBar.y), false);
    assert.equal(item.receitaBar.height, 2);
  }
});

test('computeSingleBarLayout and computeDivergingBarLayout keep bars strictly inside chart bounds', () => {
  const points = [
    { ym: '2026-08', label: 'ago/26', shortLabel: 'Ago', receitas: 1500, despesas: 900, saldo: 600 },
    { ym: '2026-09', label: 'set/26', shortLabel: 'Set', receitas: 500, despesas: 1200, saldo: -700 },
    { ym: '2026-10', label: 'out/26', shortLabel: 'Out', receitas: 1000, despesas: 1000, saldo: 0 },
  ];

  const single = computeSingleBarLayout(points, (p) => p.receitas, BOUNDS);
  assert.equal(single.items.length, 3);
  assert.ok(single.items[0].height > single.items[1].height);

  const diverging = computeDivergingBarLayout(points, BOUNDS);
  assert.equal(diverging.items.length, 3);
  assert.equal(diverging.items[0].isPositive, true);
  assert.equal(diverging.items[1].isPositive, false);
  // Positive bar extends upward above baseline; negative bar extends downward below baseline
  assert.ok(diverging.items[0].y < diverging.baselineY);
  assert.ok(diverging.items[1].y >= diverging.baselineY - 1);

  for (const item of diverging.items) {
    assert.ok(item.y >= BOUNDS.marginTop - 1);
    assert.ok(item.y + item.height <= BOUNDS.height - BOUNDS.marginBottom + 1);
  }

  const normalized = normalizeSparkBarHeights([0, 500, 1000]);
  assert.deepEqual(normalized, [16, 50, 100]);
});
