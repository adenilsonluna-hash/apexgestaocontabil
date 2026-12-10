import assert from 'node:assert/strict';
import test from 'node:test';
import { BookkeepingEntry, LedgerEntry } from '../types/apex';
import {
  buildOperationalCashFlowKpis,
  getPreviousMonthYm,
} from './operationalCashFlowKpis';
import {
  filterClientCashEntries,
  summarizeClientCashFlow,
} from './clientPortalWorkspace';

test('getPreviousMonthYm rolls over across year boundary cleanly', () => {
  assert.equal(getPreviousMonthYm('2026-11'), '2026-10');
  assert.equal(getPreviousMonthYm('2026-01'), '2025-12');
});

test('buildOperationalCashFlowKpis computes current vs previous month totals and MoM percentages', () => {
  const entries: BookkeepingEntry[] = [
    // Current month (2026-11)
    {
      id: 'c1',
      cli: 'emp-1',
      data: '2026-11-10',
      tipo: 'entrada',
      status: 'efetivado',
      categoria: 'Honorários Contábeis',
      descricao: 'Honorários nov',
      valor: 12000,
    },
    {
      id: 'c2',
      cli: 'emp-1',
      data: '2026-11-12',
      tipo: 'saida',
      status: 'efetivado',
      categoria: 'Despesas Administrativas',
      descricao: 'Software nov',
      valor: 3000,
    },
    // Planned entry in current month must be tracked separately and excluded from realized operational flow
    {
      id: 'c3-previsto',
      cli: 'emp-1',
      data: '2026-11-28',
      tipo: 'entrada',
      status: 'previsto',
      categoria: 'Vendas de Produtos',
      descricao: 'Venda agendada',
      valor: 5000,
    },
    // Previous month (2026-10)
    {
      id: 'p1',
      cli: 'emp-1',
      data: '2026-10-15',
      tipo: 'entrada',
      categoria: 'Honorários Contábeis',
      descricao: 'Honorários out',
      valor: 10000,
    },
    {
      id: 'p2',
      cli: 'emp-1',
      data: '2026-10-20',
      tipo: 'saida',
      categoria: 'Despesas Administrativas',
      descricao: 'Software out',
      valor: 4000,
    },
    // Another company must be strictly ignored
    {
      id: 'other-1',
      cli: 'emp-2',
      data: '2026-11-10',
      tipo: 'entrada',
      categoria: 'Vendas',
      descricao: 'Empresa 2',
      valor: 99999,
    },
  ];

  const kpis = buildOperationalCashFlowKpis({
    bookkeepingEntries: entries,
    clientId: 'emp-1',
    today: '2026-11-25',
  });

  assert.equal(kpis.source, 'livro_caixa');
  assert.equal(kpis.current.month, '2026-11');
  assert.equal(kpis.previous.month, '2026-10');
  assert.equal(kpis.current.entradas, 12000);
  assert.equal(kpis.current.saidas, 3000);
  assert.equal(kpis.current.saldoOperacional, 9000);
  assert.equal(kpis.current.margemOperacionalPct, 75);

  assert.equal(kpis.previous.entradas, 10000);
  assert.equal(kpis.previous.saidas, 4000);
  assert.equal(kpis.previous.saldoOperacional, 6000);
  assert.equal(kpis.previous.margemOperacionalPct, 60);

  // Entradas: +20.0% (favorable)
  assert.equal(kpis.entradasDelta.pct, 20);
  assert.equal(kpis.entradasDelta.tone, 'positive');
  assert.equal(kpis.entradasDelta.formatted, '+20,0%');

  // Saídas: -25.0% (reduction is favorable!)
  assert.equal(kpis.saidasDelta.pct, -25);
  assert.equal(kpis.saidasDelta.tone, 'positive');
  assert.equal(kpis.saidasDelta.direction, 'down');
  assert.equal(kpis.saidasDelta.formatted, '-25,0%');

  // Saldo: +50.0% (favorable)
  assert.equal(kpis.saldoDelta.pct, 50);
  assert.equal(kpis.saldoDelta.tone, 'positive');
  assert.equal(kpis.saldoDelta.formatted, '+50,0%');

  // Margem: +15.0 p.p. (75 - 60)
  assert.equal(kpis.margemDelta.diffPp, 15);
  assert.equal(kpis.margemDelta.tone, 'positive');
  assert.equal(kpis.margemDelta.formatted, '+15,0 p.p.');

  // Planned entries tracked separately
  assert.equal(kpis.previstoEntradasCurrent, 5000);
  assert.equal(kpis.previstoSaidasCurrent, 0);
  assert.equal(kpis.previstoCountCurrent, 1);
  assert.equal(kpis.inflowSharePct, 80);
});

test('buildOperationalCashFlowKpis handles zero previous month without NaN or Infinity', () => {
  const entries: BookkeepingEntry[] = [
    {
      id: 'only-cur',
      cli: 'emp-1',
      data: '2026-11-05',
      tipo: 'entrada',
      categoria: 'Vendas',
      descricao: 'Primeira entrada',
      valor: 2500,
    },
  ];

  const kpis = buildOperationalCashFlowKpis({
    bookkeepingEntries: entries,
    clientId: 'emp-1',
    today: '2026-11-25',
  });

  assert.equal(kpis.entradasDelta.pct, null);
  assert.equal(kpis.entradasDelta.formatted, 'Novo no mês');
  assert.equal(kpis.entradasDelta.tone, 'positive');
  assert.equal(kpis.saidasDelta.pct, 0);
  assert.equal(kpis.saidasDelta.formatted, 'Estável (0,0%)');
  assert.equal(kpis.margemDelta.formatted, 'Sem base anterior');
});

test('buildOperationalCashFlowKpis falls back to realized ledgerEntries when bookkeeping is empty', () => {
  const ledger: LedgerEntry[] = [
    {
      id: 'l-1',
      tipo: 'r',
      cli: 'emp-1',
      desc: 'Honorário nov',
      valor: 3000,
      venc: '2026-11-10',
      pago: '2026-11-10',
      forma: 'Pix',
    },
    {
      id: 'l-2',
      tipo: 'p',
      cli: 'emp-1',
      desc: 'Aluguel nov',
      valor: 1500,
      venc: '2026-11-12',
      pago: '2026-11-12',
      forma: 'Boleto',
    },
    {
      id: 'l-3',
      tipo: 'r',
      cli: 'emp-1',
      desc: 'Honorário out',
      valor: 2500,
      venc: '2026-10-10',
      pago: '2026-10-10',
      forma: 'Pix',
    },
    {
      id: 'l-4',
      tipo: 'p',
      cli: 'emp-1',
      desc: 'Aluguel out',
      valor: 1000,
      venc: '2026-10-12',
      pago: '2026-10-12',
      forma: 'Boleto',
    },
  ];

  const kpis = buildOperationalCashFlowKpis({
    bookkeepingEntries: [],
    ledgerEntries: ledger,
    clientId: 'emp-1',
    today: '2026-11-25',
  });

  assert.equal(kpis.source, 'financeiro');
  assert.equal(kpis.current.entradas, 3000);
  assert.equal(kpis.current.saidas, 1500);
  // Expenses increased from 1000 -> 1500 (+50%), which must have negative tone
  assert.equal(kpis.saidasDelta.pct, 50);
  assert.equal(kpis.saidasDelta.tone, 'negative');
  assert.equal(kpis.saidasDelta.direction, 'up');
});

test('filterClientCashEntries and summarizeClientCashFlow isolate company and separate efetivado vs previsto', () => {
  const entries: BookkeepingEntry[] = [
    {
      id: 'e1',
      cli: 'cli-a',
      data: '2026-11-15',
      tipo: 'entrada',
      status: 'efetivado',
      categoria: 'Prestação de Serviços',
      centroCusto: 'Comercial / Vendas',
      contraparte: 'Cliente Alpha Ltda',
      conta: 'Itaú Empresas',
      descricao: 'Consultoria fiscal',
      tags: 'recorrente, projeto-x',
      valor: 5000,
    },
    {
      id: 'e2',
      cli: 'cli-a',
      data: '2026-11-29',
      tipo: 'saida',
      status: 'previsto',
      categoria: 'Fornecedores e Mercadorias',
      centroCusto: 'Operacional',
      contraparte: 'Distribuidora Beta',
      conta: 'Nubank PJ',
      descricao: 'Compra programada',
      valor: 1200,
    },
    {
      id: 'e3',
      cli: 'cli-b',
      data: '2026-11-15',
      tipo: 'entrada',
      status: 'efetivado',
      categoria: 'Vendas de Produtos',
      conta: 'Itaú Empresas',
      descricao: 'Outro cliente',
      valor: 9000,
    },
  ];

  const onlyAlpha = filterClientCashEntries(entries, 'cli-a', '2026-11', 'todos', {
    search: 'alpha',
  });
  assert.equal(onlyAlpha.length, 1);
  assert.equal(onlyAlpha[0].id, 'e1');

  const onlyPrevisto = filterClientCashEntries(entries, 'cli-a', '2026-11', 'todos', {
    status: 'previsto',
  });
  assert.equal(onlyPrevisto.length, 1);
  assert.equal(onlyPrevisto[0].id, 'e2');

  const onlyItau = filterClientCashEntries(entries, 'cli-a', '2026-11', 'todos', {
    conta: 'Itaú Empresas',
  });
  assert.equal(onlyItau.length, 1);
  assert.equal(onlyItau[0].id, 'e1');

  const summary = summarizeClientCashFlow(
    filterClientCashEntries(entries, 'cli-a', '2026-11', 'todos'),
  );
  assert.equal(summary.entradasEfetivadas, 5000);
  assert.equal(summary.saidasEfetivadas, 0);
  assert.equal(summary.saldoEfetivado, 5000);
  assert.equal(summary.saidasPrevistas, 1200);
  assert.equal(summary.previstosCount, 1);
  assert.equal(summary.saldo, 3800);
});
