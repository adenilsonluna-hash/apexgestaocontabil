import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDashboardOverview } from './dashboardMetrics';
import {
  buildDashboardExportCsv,
  buildDashboardExportFilename,
  buildDashboardExportPayload,
  escapeCsvCell,
} from './dashboardExport';
import { createSeededState } from './finance';

test('escapeCsvCell neutralizes spreadsheet formula injection and escapes semicolons/quotes', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(escapeCsvCell('+100'), "'+100");
  assert.equal(escapeCsvCell('Empresa; "Alpha"'), '"Empresa; ""Alpha"""');
  assert.equal(escapeCsvCell(1250.5), '1250,50');
  assert.equal(escapeCsvCell(null), '');
});

test('buildDashboardExportFilename produces clean ASCII slug with date and extension', () => {
  assert.equal(
    buildDashboardExportFilename('APEX Inteligência Empresarial LTDA', 'csv', '2026-11-25'),
    'dashboard-apex-inteligencia-empresarial-ltda-2026-11-25.csv',
  );
  assert.equal(
    buildDashboardExportFilename('Empresa Modelo Ltda', 'pdf', '2026-11-25'),
    'dashboard-empresa-modelo-ltda-2026-11-25.pdf',
  );
});

test('buildDashboardExportPayload & CSV include KPIs, 6m/12m cash flow comparison, obligations, and open bills', () => {
  const state = createSeededState();
  const today = '2026-11-25';
  const overview = buildDashboardOverview(state, today);

  const payload = buildDashboardExportPayload({
    state,
    overview,
    officeName: 'APEX Inteligência Empresarial LTDA',
    today,
    chartMode: 'historico',
    cashFlowBasis: 'previsto',
    chartWindow: 6,
    miniTrendWindow: 12,
    forecastIncludeContracts: true,
  });

  assert.equal(payload.cashFlowTrend6m.points.length, 6);
  assert.equal(payload.cashFlowTrend12m.points.length, 12);
  assert.equal(payload.activeCashFlowTrend.monthsCount, 12);
  assert.ok(payload.obligations.length > 0, 'Should include seeded tax & routine obligations');
  assert.ok(payload.openBills.length > 0, 'Should include seeded open receivables & payables');

  const csv = buildDashboardExportCsv(payload);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM for Brazilian Excel');
  assert.ok(csv.includes('1. RESUMO EXECUTIVO E INDICADORES'));
  assert.ok(csv.includes('2A. FLUXO DE CAIXA — ENTRADA VS. SAÍDA (ÚLTIMOS 6 MESES)'));
  assert.ok(csv.includes('2B. FLUXO DE CAIXA — ENTRADA VS. SAÍDA (ÚLTIMOS 12 MESES)'));
  assert.ok(csv.includes('4. RESUMO DE OBRIGAÇÕES E ALERTAS'));
  assert.ok(csv.includes('5. TÍTULOS FINANCEIROS EM ABERTO'));
});
