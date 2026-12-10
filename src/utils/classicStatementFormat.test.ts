import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAccountingDre,
  calculateBalanceSheet,
  createSeededJournalEntries,
  DEFAULT_CHART_OF_ACCOUNTS,
} from './accounting';
import { calculateDfcReport } from './advancedStatements';
import {
  buildClassicBalanceSheetRows,
  buildClassicDfcRows,
  buildClassicDreRows,
  formatAccountingBalanceDc,
} from './classicStatementFormat';

test('formatAccountingBalanceDc formats Brazilian numbers with D/C suffix and flips negative values', () => {
  assert.equal(formatAccountingBalanceDc(1274421.57, 'D'), '1.274.421,57D');
  assert.equal(formatAccountingBalanceDc(1274421.57, 'C'), '1.274.421,57C');
  assert.equal(formatAccountingBalanceDc(-2074.18, 'D'), '2.074,18C');
  assert.equal(formatAccountingBalanceDc(-500, 'C'), '500,00D');
  assert.equal(formatAccountingBalanceDc(0, 'D'), '0,00D');
});

test('buildClassicBalanceSheetRows builds hierarchical synthetic + analytic rows with ATIVO and PASSIVO roots', () => {
  const entries = createSeededJournalEntries('modelo-c1');
  const bs = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, 'modelo-c1');
  const rows = buildClassicBalanceSheetRows(bs, DEFAULT_CHART_OF_ACCOUNTS);

  assert.ok(rows.length > 4, 'expected hierarchical rows');
  const ativoRoot = rows.find((r) => r.classificacao === '1');
  const passivoRoot = rows.find((r) => r.classificacao === '2');

  assert.ok(ativoRoot, 'expected ATIVO root row (1)');
  assert.ok(passivoRoot, 'expected PASSIVO root row (2)');
  assert.equal(ativoRoot.descricao, 'ATIVO');
  assert.equal(passivoRoot.descricao, 'PASSIVO');
  assert.equal(ativoRoot.isGroup, true);
  assert.equal(passivoRoot.isGroup, true);
  assert.ok(ativoRoot.saldoFormatado.endsWith('D'));
  assert.ok(passivoRoot.saldoFormatado.endsWith('C'));
  assert.equal(ativoRoot.valor, bs.totalAtivo);
  assert.equal(passivoRoot.valor, bs.totalPassivoEPl);

  // Every row has numeric reduced code and non-empty classification
  for (const row of rows) {
    assert.ok(/^\d+$/.test(row.codigoReduzido), `invalid reduced code: ${row.codigoReduzido}`);
    assert.ok(row.classificacao.length > 0);
  }
});

test('buildClassicDreRows and buildClassicDfcRows produce structured 4-column rows with D/C balances', () => {
  const entries = createSeededJournalEntries('modelo-c1');
  const dre = calculateAccountingDre(DEFAULT_CHART_OF_ACCOUNTS, entries, 'modelo-c1');
  const dfc = calculateDfcReport(DEFAULT_CHART_OF_ACCOUNTS, entries, 'modelo-c1');

  const dreRows = buildClassicDreRows(dre, DEFAULT_CHART_OF_ACCOUNTS);
  assert.ok(dreRows.length >= 3);
  assert.equal(dreRows[dreRows.length - 1].isMajorTotal, true);
  assert.ok(dreRows.every((r) => /[DC]$/.test(r.saldoFormatado)));

  const dfcRows = buildClassicDfcRows(dfc);
  assert.ok(dfcRows.length >= 8);
  assert.ok(dfcRows.some((r) => r.classificacao === '1' && r.descricao.includes('OPERACIONAIS')));
  assert.ok(dfcRows.some((r) => r.classificacao === '2' && r.descricao.includes('INVESTIMENTO')));
  assert.ok(dfcRows.some((r) => r.classificacao === '3' && r.descricao.includes('FINANCIAMENTO')));
  const finalCash = dfcRows.find((r) => r.isMajorTotal);
  assert.ok(finalCash);
  assert.equal(finalCash.valor, dfc.caixaFinal);
});
