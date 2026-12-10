import assert from 'node:assert/strict';
import test from 'node:test';
import { BookkeepingEntry, LedgerEntry } from '../types/apex';
import { buildCashFlowComparisonTrend } from './cashFlowTrend';

test('buildCashFlowComparisonTrend computes 6m and 12m Entrada vs Saída from bookkeepingEntries', () => {
  const entries: BookkeepingEntry[] = [
    {
      id: 'bk-1',
      cli: 'cli-apex',
      data: '2026-06-15',
      tipo: 'entrada',
      categoria: 'Honorários',
      descricao: 'Honorários Jun',
      valor: 3000,
    },
    {
      id: 'bk-2',
      cli: 'cli-apex',
      data: '2026-06-20',
      tipo: 'saida',
      categoria: 'Aluguel',
      descricao: 'Aluguel Jun',
      valor: 2200,
    },
    {
      id: 'bk-3',
      cli: 'cli-apex',
      data: '2026-11-10',
      tipo: 'entrada',
      categoria: 'Honorários',
      descricao: 'Honorários Nov',
      valor: 4850,
    },
    {
      id: 'bk-4',
      cli: 'cli-apex',
      data: '2026-11-12',
      tipo: 'saida',
      categoria: 'Sistemas',
      descricao: 'Sistema contábil',
      valor: 790,
    },
    {
      id: 'bk-old',
      cli: 'cli-apex',
      data: '2026-02-10',
      tipo: 'entrada',
      categoria: 'Honorários',
      descricao: 'Honorários Fev (only in 12m)',
      valor: 2000,
    },
    {
      id: 'bk-other',
      cli: 'cli-other',
      data: '2026-11-15',
      tipo: 'saida',
      categoria: 'Outros',
      descricao: 'Other client entry',
      valor: 9999,
    },
  ];

  const trend6 = buildCashFlowComparisonTrend({
    bookkeepingEntries: entries,
    clientId: 'cli-apex',
    today: '2026-11-25',
    monthsCount: 6,
  });

  assert.equal(trend6.source, 'livro_caixa');
  assert.equal(trend6.points.length, 6);
  assert.equal(trend6.totalEntradas, 7850);
  assert.equal(trend6.totalSaidas, 2990);
  assert.equal(trend6.netSaldo, 4860);
  assert.equal(trend6.healthStatus, 'saudavel');
  assert.equal(trend6.trendDirection, 'alta');

  const trend12 = buildCashFlowComparisonTrend({
    bookkeepingEntries: entries,
    clientId: 'cli-apex',
    today: '2026-11-25',
    monthsCount: 12,
  });

  assert.equal(trend12.points.length, 12);
  assert.equal(trend12.totalEntradas, 9850);
  assert.equal(trend12.totalSaidas, 2990);
  assert.equal(trend12.netSaldo, 6860);
});

test('buildCashFlowComparisonTrend falls back to ledger entries and flags attention when Saída exceeds Entrada', () => {
  const ledger: LedgerEntry[] = [
    {
      id: 'l-1',
      tipo: 'r',
      desc: 'Receita exemplo',
      valor: 1000,
      venc: '2026-11-10',
      pago: '2026-11-10',
    },
    {
      id: 'l-2',
      tipo: 'p',
      desc: 'Despesa exemplo',
      valor: 2400,
      venc: '2026-11-15',
      pago: '2026-11-15',
    },
  ];

  const summary = buildCashFlowComparisonTrend({
    bookkeepingEntries: [],
    ledgerEntries: ledger,
    today: '2026-11-25',
    monthsCount: 6,
  });

  assert.equal(summary.source, 'financeiro');
  assert.equal(summary.totalEntradas, 1000);
  assert.equal(summary.totalSaidas, 2400);
  assert.equal(summary.netSaldo, -1400);
  assert.equal(summary.healthStatus, 'atencao');
  assert.equal(summary.trendDirection, 'queda');
});

test('buildCashFlowComparisonTrend returns sem_dados cleanly when no records exist', () => {
  const summary = buildCashFlowComparisonTrend({
    bookkeepingEntries: [],
    ledgerEntries: [],
    today: '2026-11-25',
    monthsCount: 12,
  });

  assert.equal(summary.source, 'vazio');
  assert.equal(summary.points.length, 12);
  assert.equal(summary.healthStatus, 'sem_dados');
  assert.equal(summary.totalEntradas, 0);
  assert.equal(summary.totalSaidas, 0);
});
