import assert from 'node:assert/strict';
import test from 'node:test';
import { BookkeepingEntry, ClientFinancialBill } from '../types/apex';
import { buildClientRealityFinancialSeries } from './clientRealityMetrics';

test('buildClientRealityFinancialSeries strictly isolates data by clientId and aggregates 6m cash flow', () => {
  const entries: BookkeepingEntry[] = [
    {
      id: 'b1',
      cli: 'cli-a',
      data: '2026-10-12',
      tipo: 'entrada',
      categoria: 'Vendas / Serviços',
      descricao: 'NF 101',
      valor: 4500,
    },
    {
      id: 'b2',
      cli: 'cli-a',
      data: '2026-11-05',
      tipo: 'entrada',
      categoria: 'Vendas / Serviços',
      descricao: 'NF 102',
      valor: 6000,
    },
    {
      id: 'b3',
      cli: 'cli-a',
      data: '2026-11-10',
      tipo: 'saida',
      categoria: 'Despesas Operacionais',
      descricao: 'Energia',
      valor: 1500,
    },
    {
      id: 'b-other',
      cli: 'cli-b',
      data: '2026-11-10',
      tipo: 'entrada',
      categoria: 'Vendas / Serviços',
      descricao: 'Outra empresa (não deve vazar)',
      valor: 99000,
    },
  ];

  const result = buildClientRealityFinancialSeries('cli-a', entries, [], '2026-11-25', 6);
  assert.equal(result.preferredSource, 'fluxo_caixa');
  assert.equal(result.hasCashActivity, true);
  assert.equal(result.hasBillsActivity, false);
  assert.equal(result.months.length, 6);
  assert.equal(result.sixMonthEntradas, 10500);
  assert.equal(result.sixMonthSaidas, 1500);
  assert.equal(result.sixMonthSaldo, 9000);
  assert.equal(result.currentMonthEntradas, 6000);
  assert.equal(result.currentMonthSaidas, 1500);
  assert.equal(result.currentMonthSaldo, 4500);
  assert.equal(result.sparkEntradas.length, 6);
});

test('buildClientRealityFinancialSeries falls back to clientFinancialBills when cash flow is empty', () => {
  const bills: ClientFinancialBill[] = [
    {
      id: 'bill-1',
      cli: 'cli-a',
      tipo: 'receber',
      descricao: 'Fatura cliente X',
      categoria: 'Vendas / Serviços',
      vencimento: '2026-11-20',
      valor: 3200,
    },
    {
      id: 'bill-2',
      cli: 'cli-a',
      tipo: 'pagar',
      descricao: 'Aluguel sala',
      categoria: 'Aluguel e Utilidades',
      vencimento: '2026-11-28',
      valor: 1200,
    },
    {
      id: 'bill-other',
      cli: 'cli-z',
      tipo: 'pagar',
      descricao: 'Outra empresa',
      categoria: 'Despesas Operacionais',
      vencimento: '2026-11-28',
      valor: 88000,
    },
  ];

  const result = buildClientRealityFinancialSeries('cli-a', [], bills, '2026-11-25', 6);
  assert.equal(result.preferredSource, 'contas');
  assert.equal(result.hasCashActivity, false);
  assert.equal(result.hasBillsActivity, true);
  assert.equal(result.currentMonthEntradas, 3200);
  assert.equal(result.currentMonthSaidas, 1200);
  assert.equal(result.currentMonthSaldo, 2000);
  assert.equal(result.sparkEntradas.length, 6);
});

test('buildClientRealityFinancialSeries returns empty sparkbars when no financial activity exists', () => {
  const result = buildClientRealityFinancialSeries('cli-empty', [], [], '2026-11-25', 6);
  assert.equal(result.preferredSource, 'vazio');
  assert.equal(result.sixMonthEntradas, 0);
  assert.equal(result.sixMonthSaidas, 0);
  assert.deepEqual(result.sparkEntradas, []);
  assert.deepEqual(result.sparkSaidas, []);
  assert.deepEqual(result.sparkSaldo, []);
});
