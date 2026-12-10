import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAccountingDre,
  calculateBalanceSheet,
  createSeededJournalEntries,
  DEFAULT_CHART_OF_ACCOUNTS,
  validateJournalEntryLines,
} from './accounting';
import {
  buildAreClosingJournalEntry,
  buildDefaultExplanatoryNotes,
  buildFormalCashBookData,
  buildJournalBookData,
  calculateAreClosingPreview,
  calculateComparativeBalanceSheet,
  calculateComparativeDre,
  calculateGeneralLedger,
  isAccountingDateLocked,
} from './accountingBooks';
import {
  generateExplanatoryNotesPdf,
  generateFormalCashBookPdf,
  generateGeneralLedgerPdf,
  generateJournalBookPdf,
} from './accountingBooksPdf';
import { generateAccountingReportPdf } from './accountingPdf';
import { createSeededState } from './finance';
import { buildBackupJson, normalizeAppState, parseBackupJson } from './storage';
import { BookkeepingEntry, JournalEntry } from '../types/apex';

const buildMultiYearEntries = (clientId: string): JournalEntry[] => [
  // Year 2025: Capital 50,000 + Revenue 20,000 - Expense 6,000 = Profit 14,000 -> Ativo 64,000
  {
    id: 'je-2025-1',
    cli: clientId,
    data: '2025-01-05',
    numero: '0001',
    historico: 'Integralização Capital Social 2025',
    origem: 'abertura',
    criadoEm: '2025-01-05',
    lines: [
      { id: 'l1', accountId: 'acc-1.1.01.02', accountCode: '1.1.01.02', accountName: 'Bancos Conta Movimento', tipo: 'D', valor: 50000 },
      { id: 'l2', accountId: 'acc-2.3.01.01', accountCode: '2.3.01.01', accountName: 'Capital Social Integralizado', tipo: 'C', valor: 50000 },
    ],
  },
  {
    id: 'je-2025-2',
    cli: clientId,
    data: '2025-06-15',
    numero: '0002',
    historico: 'Receita de Serviços 2025',
    origem: 'manual',
    criadoEm: '2025-06-15',
    lines: [
      { id: 'l3', accountId: 'acc-1.1.01.02', accountCode: '1.1.01.02', accountName: 'Bancos Conta Movimento', tipo: 'D', valor: 20000 },
      { id: 'l4', accountId: 'acc-3.1.01.01', accountCode: '3.1.01.01', accountName: 'Receita de Prestação de Serviços', tipo: 'C', valor: 20000 },
    ],
  },
  {
    id: 'je-2025-3',
    cli: clientId,
    data: '2025-11-20',
    numero: '0003',
    historico: 'Despesa Aluguel 2025',
    origem: 'manual',
    criadoEm: '2025-11-20',
    lines: [
      { id: 'l5', accountId: 'acc-5.2.01.01', accountCode: '5.2.01.01', accountName: 'Aluguel, Condomínio e IPTU', tipo: 'D', valor: 6000 },
      { id: 'l6', accountId: 'acc-1.1.01.02', accountCode: '1.1.01.02', accountName: 'Bancos Conta Movimento', tipo: 'C', valor: 6000 },
    ],
  },
  // Year 2026: Revenue 35,000 - Expense 9,000 = Profit 26,000 -> Cumulative Ativo 90,000
  {
    id: 'je-2026-1',
    cli: clientId,
    data: '2026-03-10',
    numero: '0004',
    historico: 'Receita de Serviços 2026',
    origem: 'manual',
    criadoEm: '2026-03-10',
    lines: [
      { id: 'l7', accountId: 'acc-1.1.01.02', accountCode: '1.1.01.02', accountName: 'Bancos Conta Movimento', tipo: 'D', valor: 35000 },
      { id: 'l8', accountId: 'acc-3.1.01.01', accountCode: '3.1.01.01', accountName: 'Receita de Prestação de Serviços', tipo: 'C', valor: 35000 },
    ],
  },
  {
    id: 'je-2026-2',
    cli: clientId,
    data: '2026-04-12',
    numero: '0005',
    historico: 'Despesa Aluguel 2026',
    origem: 'manual',
    criadoEm: '2026-04-12',
    lines: [
      { id: 'l9', accountId: 'acc-5.2.01.01', accountCode: '5.2.01.01', accountName: 'Aluguel, Condomínio e IPTU', tipo: 'D', valor: 9000 },
      { id: 'l10', accountId: 'acc-1.1.01.02', accountCode: '1.1.01.02', accountName: 'Bancos Conta Movimento', tipo: 'C', valor: 9000 },
    ],
  },
];

test('buildJournalBookData sorts chronologically and reconciles total Debitos === Creditos', () => {
  const entries = buildMultiYearEntries('cli-1').reverse(); // intentionally out of order
  const book = buildJournalBookData(entries, 'cli-1', {
    startDate: '2025-01-01',
    endDate: '2025-12-31',
  });

  assert.equal(book.entryCount, 3);
  assert.equal(book.balanced, true);
  assert.equal(book.entries[0].entry.data, '2025-01-05');
  assert.equal(book.entries[2].entry.data, '2025-11-20');
  assert.equal(book.totalDebitos, 76000);
  assert.equal(book.totalCreditos, 76000);
});

test('calculateGeneralLedger computes opening balance and running balance per analytic account', () => {
  const entries = buildMultiYearEntries('cli-1');

  // Ledger for Bancos Conta Movimento (1.1.01.02) in 2026:
  // Opening balance from 2025 = 50000 + 20000 - 6000 = 64000 D
  // Movements in 2026: +35000 D -> 99000 D; -9000 C -> 90000 D
  const ledger = calculateGeneralLedger(DEFAULT_CHART_OF_ACCOUNTS, entries, 'cli-1', {
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    accountId: 'acc-1.1.01.02',
  });

  assert.equal(ledger.accounts.length, 1);
  const bank = ledger.accounts[0];
  assert.equal(bank.saldoAnteriorAbs, 64000);
  assert.equal(bank.naturezaAnterior, 'D');
  assert.equal(bank.movements.length, 2);
  assert.equal(bank.movements[0].saldoAcumuladoAbs, 99000);
  assert.equal(bank.movements[1].saldoAcumuladoAbs, 90000);
  assert.equal(bank.saldoFinalAbs, 90000);
  assert.equal(bank.naturezaFinal, 'D');
});

test('ARE exercise closing zeroes P&L accounts into 2.3.02.01 without breaking Balance Sheet or DRE', () => {
  const entries2025 = buildMultiYearEntries('cli-are').filter((e) => e.data.startsWith('2025'));

  // Pre-ARE checks
  const preBs = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries2025, 'cli-are', '2025-12-31');
  const preDre = calculateAccountingDre(DEFAULT_CHART_OF_ACCOUNTS, entries2025, 'cli-are', {
    startDate: '2025-01-01',
    endDate: '2025-12-31',
  });
  assert.equal(preBs.balanced, true);
  assert.equal(preBs.totalAtivo, 64000);
  assert.equal(preBs.resultadoExercicio, 14000);
  assert.equal(preDre.lucroLiquido, 14000);

  // Execute ARE
  const built = buildAreClosingJournalEntry({
    accounts: DEFAULT_CHART_OF_ACCOUNTS,
    entries: entries2025,
    clientId: 'cli-are',
    closingDate: '2025-12-31',
  });
  assert.ok(built.entry, 'ARE closing entry should be generated');
  assert.equal(built.entry.origem, 'encerramento');
  assert.equal(built.preview.resultadoLiquido, 14000);
  assert.equal(validateJournalEntryLines(built.entry.lines).valid, true);

  const afterEntries = [...entries2025, built.entry];

  // Post-ARE Balance Sheet must stay 100% balanced, transfer 14000 to 2.3.02.01, and have 0 unclosed residual
  const postBs = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, afterEntries, 'cli-are', '2025-12-31');
  assert.equal(postBs.balanced, true);
  assert.equal(postBs.totalAtivo, 64000);
  assert.equal(postBs.totalPassivoEPl, 64000);
  assert.equal(postBs.resultadoExercicio, 0);
  const lucrosAcumulados = postBs.patrimonioLiquido.find((i) => i.codigo === '2.3.02.01');
  assert.equal(lucrosAcumulados?.valor, 14000);

  // Post-ARE DRE must STILL show the real 2025 revenues and net profit (excluding ARE closing entry by default)
  const postDre = calculateAccountingDre(DEFAULT_CHART_OF_ACCOUNTS, afterEntries, 'cli-are', {
    startDate: '2025-01-01',
    endDate: '2025-12-31',
  });
  assert.equal(postDre.receitaBruta, 20000);
  assert.equal(postDre.despesasOperacionais, 6000);
  assert.equal(postDre.lucroLiquido, 14000);

  // Running ARE preview a second time on the same date should report zero open balances (idempotent)
  const secondPreview = calculateAreClosingPreview(
    DEFAULT_CHART_OF_ACCOUNTS,
    afterEntries,
    'cli-are',
    '2025-12-31',
  );
  assert.equal(secondPreview.hasOpenBalances, false);
});

test('calculateComparativeBalanceSheet and calculateComparativeDre compare two exercises accurately', () => {
  const entries = buildMultiYearEntries('cli-comp');

  const compBs = calculateComparativeBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, 'cli-comp', {
    currentAsOfDate: '2026-12-31',
    priorAsOfDate: '2025-12-31',
    currentLabel: '2026',
    priorLabel: '2025',
  });
  assert.equal(compBs.atual.totalAtivo, 90000);
  assert.equal(compBs.anterior.totalAtivo, 64000);
  assert.equal(compBs.variacaoTotalAtivo, 26000);
  assert.equal(compBs.atual.balanced, true);
  assert.equal(compBs.anterior.balanced, true);

  const compDre = calculateComparativeDre(DEFAULT_CHART_OF_ACCOUNTS, entries, 'cli-comp', {
    currentStartDate: '2026-01-01',
    currentEndDate: '2026-12-31',
    priorStartDate: '2025-01-01',
    priorEndDate: '2025-12-31',
    currentLabel: '2026',
    priorLabel: '2025',
  });
  assert.equal(compDre.atual.receitaBruta, 35000);
  assert.equal(compDre.anterior.receitaBruta, 20000);
  assert.equal(compDre.atual.lucroLiquido, 26000);
  assert.equal(compDre.anterior.lucroLiquido, 14000);
  const receitaRow = compDre.rows.find((r) => r.key === 'sub:1');
  assert.equal(receitaRow?.variacaoAbsoluta, 15000);
  assert.equal(receitaRow?.variacaoPct, 75);
});

test('isAccountingDateLocked enforces cutoff lock boundaries strictly', () => {
  assert.equal(isAccountingDateLocked(undefined, '2025-12-31'), false);
  assert.equal(isAccountingDateLocked('2025-12-31', '2025-12-31'), true);
  assert.equal(isAccountingDateLocked('2025-12-31', '2025-06-15'), true);
  assert.equal(isAccountingDateLocked('2025-12-31', '2026-01-01'), false);
});

test('buildFormalCashBookData computes opening balance and running saldo acumulado chronologically', () => {
  const entries: BookkeepingEntry[] = [
    { id: 'b1', cli: 'c1', data: '2025-12-20', tipo: 'entrada', categoria: 'Vendas', descricao: 'Saldo inicial', valor: 5000, forma: 'Pix' },
    { id: 'b2', cli: 'c1', data: '2026-01-15', tipo: 'saida', categoria: 'Aluguel', descricao: 'Aluguel Jan', valor: 1200, forma: 'Transferência bancária' },
    { id: 'b3', cli: 'c1', data: '2026-01-05', tipo: 'entrada', categoria: 'Serviços', descricao: 'NF 101', valor: 3000, documentoRef: 'NF-101', forma: 'Pix' },
  ];

  const report = buildFormalCashBookData(entries, 'c1', {
    startDate: '2026-01-01',
    endDate: '2026-01-31',
  });

  assert.equal(report.saldoAnterior, 5000);
  assert.equal(report.rows.length, 2);
  assert.equal(report.rows[0].data, '2026-01-05');
  assert.equal(report.rows[0].saldoAcumulado, 8000);
  assert.equal(report.rows[1].data, '2026-01-15');
  assert.equal(report.rows[1].saldoAcumulado, 6800);
  assert.equal(report.saldoFinal, 6800);
});

test('Phase 1 PDFs (Diário, Razão, Caixa Formal, Notas, Balanço Comparativo + Notas + Termos) generate valid non-empty blobs', () => {
  const seeded = createSeededState();
  const client = seeded.c.find((c) => c.id === 'modelo-c1')!;
  const entries = buildMultiYearEntries(client.id);

  const journalBook = buildJournalBookData(entries, client.id);
  const journalPdf = generateJournalBookPdf({
    client,
    periodLabel: 'Exercício 2026',
    provider: seeded.config.prest,
    journalBook,
    includeTerms: true,
  });
  assert.ok(journalPdf.blob.size > 1500);
  assert.ok(journalPdf.totalPages >= 3, 'Journal Book with Terms should have >= 3 pages');

  const ledger = calculateGeneralLedger(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id);
  const ledgerPdf = generateGeneralLedgerPdf({
    client,
    periodLabel: 'Exercício 2026',
    provider: seeded.config.prest,
    ledger,
  });
  assert.ok(ledgerPdf.blob.size > 1500);
  assert.ok(ledgerPdf.totalPages >= 1);

  const cashBook = buildFormalCashBookData(seeded.bookkeepingEntries, client.id);
  const cashBookPdf = generateFormalCashBookPdf({
    client,
    periodLabel: 'Exercício 2026',
    provider: seeded.config.prest,
    cashBook,
    includeTerms: true,
  });
  assert.ok(cashBookPdf.blob.size > 1500);
  assert.ok(cashBookPdf.totalPages >= 3, 'Formal Cash Book with Terms should have >= 3 pages');

  const compBs = calculateComparativeBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id, {
    currentAsOfDate: '2026-12-31',
    priorAsOfDate: '2025-12-31',
  });
  const compDre = calculateComparativeDre(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id, {
    currentStartDate: '2026-01-01',
    currentEndDate: '2026-12-31',
    priorStartDate: '2025-01-01',
    priorEndDate: '2025-12-31',
  });

  const notes = buildDefaultExplanatoryNotes(client, seeded.config.prest, {
    exercicio: '2026',
    balanceSheet: compBs.atual,
    dre: compDre.atual,
  });
  assert.ok(notes.itens.length >= 6);
  assert.ok(notes.normaAplicada.includes('ITG 1000') || notes.normaAplicada.includes('NBC TG 1000'));

  const notesPdf = generateExplanatoryNotesPdf({
    client,
    periodLabel: 'Exercício 2026',
    provider: seeded.config.prest,
    notes,
  });
  assert.ok(notesPdf.blob.size > 1500);

  const fullComparativeBookPdf = generateAccountingReportPdf({
    kind: 'balanco',
    client,
    periodLabel: '2026 × 2025',
    provider: seeded.config.prest,
    balanceSheet: compBs.atual,
    dre: compDre.atual,
    comparativeBalanceSheet: compBs,
    comparativeDre: compDre,
    explanatoryNotes: notes,
    includeTerms: true,
    includeDre: true,
    includeNotes: true,
  });
  assert.ok(fullComparativeBookPdf.blob.size > 2000);
  assert.ok(
    fullComparativeBookPdf.totalPages >= 5,
    'Full Balance Book (Terms + Comparative BS + Comparative DRE + Explanatory Notes) should have >= 5 pages',
  );
});

test('normalizeAppState and JSON backup round-trip preserve explanatoryNotesByClient and accountingLockDateByClient', () => {
  const seeded = createSeededState();
  const client = seeded.c[0];
  const notes = buildDefaultExplanatoryNotes(client, seeded.config.prest, { exercicio: '2026' });

  const modified = normalizeAppState({
    ...seeded,
    explanatoryNotesByClient: { [client.id]: notes },
    accountingLockDateByClient: { [client.id]: '2025-12-31' },
  });

  const json = buildBackupJson(modified);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.state.accountingLockDateByClient?.[client.id], '2025-12-31');
    assert.equal(parsed.state.explanatoryNotesByClient?.[client.id]?.exercicio, '2026');
    assert.equal(parsed.state.explanatoryNotesByClient?.[client.id]?.itens.length, notes.itens.length);
  }
});

test('seeded journal entries remain fully compatible after ARE enhancements', () => {
  const entries = createSeededJournalEntries('modelo-c1');
  const bs = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, 'modelo-c1');
  assert.equal(bs.balanced, true);
  assert.equal(bs.totalAtivo, bs.totalPassivoEPl);
});
