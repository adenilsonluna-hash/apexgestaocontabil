import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDashboardOverview, buildFinancialAlertsSummary } from './dashboardMetrics';
import { createSeededState } from './finance';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

test('buildDashboardOverview aggregates financial, accounting, fiscal, HR, regime, and APEX self-office metrics', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-presumido',
    nome: 'Construtora Norte Ltda',
    regime: 'lucro_presumido',
    st: 'ativo',
  });

  const overview = buildDashboardOverview(state, '2026-11-20');

  assert.equal(overview.totalClientsCount, 3);
  assert.equal(overview.activeClientsCount, 3);
  assert.equal(overview.mrrTotal, 650);
  assert.ok(overview.openRecTotal > 0);
  assert.ok(overview.openPayTotal > 0);
  assert.ok(overview.journalEntriesCount >= 2);
  assert.ok(overview.bookkeepingCount >= 2);

  // Regime breakdown sums to active clients
  const totalRegimeCount = overview.regimeBreakdown.reduce((s, r) => s + r.count, 0);
  assert.equal(totalRegimeCount, 3);
  const simples = overview.regimeBreakdown.find((r) => r.regime === 'simples_nacional');
  const presumido = overview.regimeBreakdown.find((r) => r.regime === 'lucro_presumido');
  assert.equal(simples?.count, 2);
  assert.equal(presumido?.count, 1);

  // Self-office summary points to APEX client and counts its accounting records
  assert.equal(overview.selfOffice.client?.id, SELF_OFFICE_CLIENT_ID);
  assert.ok(overview.selfOffice.journalCount >= 2);
  assert.ok(overview.selfOffice.bookkeepingCount >= 2);
  assert.equal(overview.recentAudit.length >= 1, true);
});

test('buildDashboardOverview reflects custom config.payableAlertDays (5, 10, 15 days)', () => {
  const state = createSeededState();
  const refToday = '2026-11-20';
  state.l = [
    { id: 'p-5d', tipo: 'p', desc: 'Aluguel', valor: 2200, venc: '2026-11-25', pago: null, forn: 'Imob' },
    { id: 'p-12d', tipo: 'p', desc: 'Condomínio', valor: 900, venc: '2026-12-02', pago: null, forn: 'Cond' },
  ];

  state.config.payableAlertDays = 3;
  const ov3 = buildDashboardOverview(state, refToday);
  assert.equal(ov3.payableAlertDays, 3);
  assert.equal(ov3.dueSoonPayablesCount, 0);
  assert.equal(ov3.dueSoonCount, 0);

  state.config.payableAlertDays = 5;
  const ov5 = buildDashboardOverview(state, refToday);
  assert.equal(ov5.payableAlertDays, 5);
  assert.equal(ov5.dueSoonPayablesCount, 1);
  assert.equal(ov5.dueSoonPayablesTotal, 2200);

  state.config.payableAlertDays = 15;
  const ov15 = buildDashboardOverview(state, refToday);
  assert.equal(ov15.payableAlertDays, 15);
  assert.equal(ov15.dueSoonPayablesCount, 2);
  assert.equal(ov15.dueSoonPayablesTotal, 3100);
});

test('buildDashboardOverview reflects custom config.receivableAlertDays independently of payableAlertDays', () => {
  const state = createSeededState();
  const externalClientId = state.c.find((c) => c.id !== SELF_OFFICE_CLIENT_ID)?.id || 'cli-ext-1';
  const refToday = '2026-11-20';
  state.l = [
    { id: 'r-6d', tipo: 'r', desc: 'Honorário A', valor: 1500, venc: '2026-11-26', pago: null, cli: externalClientId },
    { id: 'r-14d', tipo: 'r', desc: 'Honorário B', valor: 2500, venc: '2026-12-04', pago: null, cli: externalClientId },
    { id: 'p-10d', tipo: 'p', desc: 'Fornecedor X', valor: 800, venc: '2026-11-30', pago: null, forn: 'Fornecedor X' },
  ];

  state.config.payableAlertDays = 5;
  state.config.receivableAlertDays = 10;
  const ov1 = buildDashboardOverview(state, refToday);
  assert.equal(ov1.payableAlertDays, 5);
  assert.equal(ov1.receivableAlertDays, 10);
  assert.equal(ov1.dueSoonPayablesCount, 0);
  assert.equal(ov1.dueSoonReceivablesCount, 1);
  assert.equal(ov1.dueSoonReceivablesTotal, 1500);
  assert.equal(ov1.dueSoonCount, 1);

  state.config.payableAlertDays = 10;
  state.config.receivableAlertDays = 15;
  const ov2 = buildDashboardOverview(state, refToday);
  assert.equal(ov2.payableAlertDays, 10);
  assert.equal(ov2.receivableAlertDays, 15);
  assert.equal(ov2.dueSoonPayablesCount, 1);
  assert.equal(ov2.dueSoonReceivablesCount, 2);
  assert.equal(ov2.dueSoonReceivablesTotal, 4000);
  assert.equal(ov2.dueSoonCount, 3);
});

test('buildFinancialAlertsSummary computes em_dia, atencao, and critico states with accurate channel shares', () => {
  const refToday = '2026-11-20';

  // 1. em_dia: no overdue, no items inside windows
  const calmState = createSeededState();
  const calmExternalClientId =
    calmState.c.find((c) => c.id !== SELF_OFFICE_CLIENT_ID)?.id || 'cli-ext-calm';
  calmState.config.payableAlertDays = 5;
  calmState.config.receivableAlertDays = 5;
  calmState.l = [
    { id: 'p-far', tipo: 'p', desc: 'Aluguel', valor: 2000, venc: '2026-12-20', pago: null, forn: 'Imob' },
    { id: 'r-far', tipo: 'r', desc: 'Honorário', valor: 3000, venc: '2026-12-25', pago: null, cli: calmExternalClientId },
  ];
  const calmSummary = buildFinancialAlertsSummary(buildDashboardOverview(calmState, refToday));
  assert.equal(calmSummary.level, 'em_dia');
  assert.equal(calmSummary.statusLabel, 'Tudo em dia');
  assert.equal(calmSummary.totalDueSoonCount, 0);
  assert.equal(calmSummary.totalDueSoonAmount, 0);
  assert.equal(calmSummary.payableVolumeSharePct, 0);
  assert.equal(calmSummary.receivableVolumeSharePct, 0);
  assert.equal(calmSummary.payable.alertSharePct, 0);
  assert.equal(calmSummary.receivable.alertSharePct, 0);

  // 2. atencao: items due within configured windows, no overdue
  const warnState = createSeededState();
  const warnExternalClientId =
    warnState.c.find((c) => c.id !== SELF_OFFICE_CLIENT_ID)?.id || 'cli-ext-warn';
  warnState.config.payableAlertDays = 10;
  warnState.config.receivableAlertDays = 15;
  warnState.l = [
    { id: 'p-in', tipo: 'p', desc: 'Energia', valor: 1000, venc: '2026-11-28', pago: null, forn: 'CPFL' },
    { id: 'p-out', tipo: 'p', desc: 'Internet', valor: 500, venc: '2026-12-15', pago: null, forn: 'Vivo' },
    { id: 'r-in', tipo: 'r', desc: 'Honorário', valor: 3000, venc: '2026-12-03', pago: null, cli: warnExternalClientId },
  ];
  const warnSummary = buildFinancialAlertsSummary(buildDashboardOverview(warnState, refToday));
  assert.equal(warnSummary.level, 'atencao');
  assert.equal(warnSummary.statusLabel, 'Vencimentos próximos');
  assert.equal(warnSummary.totalDueSoonCount, 2);
  assert.equal(warnSummary.totalDueSoonAmount, 4000);
  assert.equal(warnSummary.payableVolumeSharePct, 25);
  assert.equal(warnSummary.receivableVolumeSharePct, 75);
  assert.equal(warnSummary.payable.alertDays, 10);
  assert.equal(warnSummary.payable.dueSoonCount, 1);
  assert.equal(warnSummary.payable.openCount, 2);
  assert.equal(warnSummary.payable.alertSharePct, 50);
  assert.equal(warnSummary.receivable.alertDays, 15);
  assert.equal(warnSummary.receivable.dueSoonCount, 1);
  assert.equal(warnSummary.receivable.openCount, 1);
  assert.equal(warnSummary.receivable.alertSharePct, 100);

  // 3. critico: overdue item present alongside upcoming item
  const critState = createSeededState();
  const critExternalClientId =
    critState.c.find((c) => c.id !== SELF_OFFICE_CLIENT_ID)?.id || 'cli-ext-crit';
  critState.config.payableAlertDays = 5;
  critState.config.receivableAlertDays = 5;
  critState.l = [
    { id: 'p-late', tipo: 'p', desc: 'Fornecedor Atrasado', valor: 600, venc: '2026-11-10', pago: null, forn: 'Forn' },
    { id: 'r-soon', tipo: 'r', desc: 'Mensalidade', valor: 1400, venc: '2026-11-23', pago: null, cli: critExternalClientId },
  ];
  const critSummary = buildFinancialAlertsSummary(buildDashboardOverview(critState, refToday));
  assert.equal(critSummary.level, 'critico');
  assert.equal(critSummary.statusLabel, 'Atenção imediata');
  assert.equal(critSummary.totalOverdueCount, 1);
  assert.equal(critSummary.totalOverdueAmount, 600);
  assert.equal(critSummary.payable.overdueCount, 1);
  assert.equal(critSummary.receivable.dueSoonCount, 1);
});


