import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { buildDashboardOverview } from './dashboardMetrics';
import {
  buildClientPortalSummaryMetrics,
  buildUpcomingCalendarAgenda,
  computeExecutiveMarginMetrics,
  formatCalendarDateParts,
  getInitials,
} from './executivePresentation';

test('formatCalendarDateParts and getInitials produce clean executive display values', () => {
  assert.deepEqual(formatCalendarDateParts('2026-11-25'), { day: '25', month: 'Nov' });
  assert.deepEqual(formatCalendarDateParts('2026-01-05'), { day: '05', month: 'Jan' });
  assert.deepEqual(formatCalendarDateParts(''), { day: '--', month: '---' });
  assert.equal(getInitials('Adenilson de Lima Luna'), 'AL');
  assert.equal(getInitials('APEX'), 'AP');
});

test('computeExecutiveMarginMetrics derives margin and compliance shares safely from live metrics', () => {
  const positive = computeExecutiveMarginMetrics({
    monthHighlights: {
      currentMonth: '2026-11',
      previousMonth: '2026-10',
      currentMonthLabel: 'nov/26',
      previousMonthLabel: 'out/26',
      entradasAtual: 100000,
      entradasAnterior: 90000,
      entradasPrevistoAtual: 100000,
      saidasAtual: 30000,
      saidasAnterior: 35000,
      saidasPrevistoAtual: 30000,
      saldoAtual: 70000,
      saldoAnterior: 55000,
      saldoPrevistoAtual: 70000,
      entradasDelta: { pct: 11, direction: 'up', formattedPct: '+11%', label: '+11%', hasBase: true },
      saidasDelta: { pct: -14, direction: 'down', formattedPct: '-14%', label: '-14%', hasBase: true },
      saldoDelta: { pct: 27, direction: 'up', formattedPct: '+27%', label: '+27%', hasBase: true },
    },
    recPct: 85,
    complianceRate: 92,
    activeClientsCount: 25,
    onTimeClientsCount: 23,
    overdueClientsCount: 2,
  });

  assert.equal(positive.netMarginPct, 70);
  assert.equal(positive.ringScorePct, 70);
  assert.equal(positive.ringLabel, 'Margem Líquida');
  assert.equal(positive.onTimeSharePct, 92);
  assert.equal(positive.overdueSharePct, 8);

  // When realized revenue is zero, gracefully falls back to collection rate without NaN
  const zeroRev = computeExecutiveMarginMetrics({
    monthHighlights: {
      currentMonth: '2026-11',
      previousMonth: '2026-10',
      currentMonthLabel: 'nov/26',
      previousMonthLabel: 'out/26',
      entradasAtual: 0,
      entradasAnterior: 0,
      entradasPrevistoAtual: 5000,
      saidasAtual: 0,
      saidasAnterior: 0,
      saidasPrevistoAtual: 1000,
      saldoAtual: 0,
      saldoAnterior: 0,
      saldoPrevistoAtual: 4000,
      entradasDelta: { pct: 0, direction: 'flat', formattedPct: '0%', label: '0%', hasBase: false },
      saidasDelta: { pct: 0, direction: 'flat', formattedPct: '0%', label: '0%', hasBase: false },
      saldoDelta: { pct: 0, direction: 'flat', formattedPct: '0%', label: '0%', hasBase: false },
    },
    recPct: 60,
    complianceRate: 100,
    activeClientsCount: 0,
    onTimeClientsCount: 0,
    overdueClientsCount: 0,
  });

  assert.equal(zeroRev.ringScorePct, 60);
  assert.equal(zeroRev.ringLabel, 'Taxa de Recebimento');
  assert.equal(zeroRev.onTimeSharePct, 100);
});

test('buildUpcomingCalendarAgenda and buildClientPortalSummaryMetrics compute sorted obligations from seeded state', () => {
  const state = createSeededState();
  const today = '2026-11-23';
  const overview = buildDashboardOverview(state, today);
  assert.ok(overview.activeClientsCount >= 1);

  const agenda = buildUpcomingCalendarAgenda(state, today, 5);
  assert.ok(agenda.length > 0);
  for (let i = 1; i < agenda.length; i++) {
    assert.ok(
      agenda[i - 1].dueDateIso <= agenda[i].dueDateIso,
      'Agenda items must be sorted chronologically',
    );
  }

  const client = state.c[0];
  const portalSummary = buildClientPortalSummaryMetrics(client, state, today);
  assert.ok(portalSummary.dossierCompletionPct >= 0 && portalSummary.dossierCompletionPct <= 100);
  assert.equal(portalSummary.deliveredDocTypesCount <= portalSummary.totalCoreDocTypesCount, true);
  for (let i = 1; i < portalSummary.upcomingItems.length; i++) {
    assert.ok(
      portalSummary.upcomingItems[i - 1].dueDateIso <= portalSummary.upcomingItems[i].dueDateIso,
      'Portal upcoming items must be sorted chronologically',
    );
  }
});
