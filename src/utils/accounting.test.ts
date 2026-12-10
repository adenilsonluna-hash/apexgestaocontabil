import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutomaticJournalEntriesForClient,
  buildDefaultBalanceBookTerms,
  buildOpeningBalanceJournalEntry,
  calculateAccountingDre,
  calculateBalanceSheet,
  calculateOpeningBalanceSheet,
  calculateTrialBalance,
  createSeededJournalEntries,
  DEFAULT_CHART_OF_ACCOUNTS,
  generateClosingTermText,
  generateOpeningTermText,
  validateJournalEntryLines,
} from './accounting';
import { generateAccountingReportPdf } from './accountingPdf';
import { createSeededState } from './finance';

test('validateJournalEntryLines enforces strict double-entry debit === credit balance lock', () => {
  const unbalanced = validateJournalEntryLines([
    { accountId: 'acc-1.1.01.02', tipo: 'D', valor: 1000 },
    { accountId: 'acc-3.1.01.01', tipo: 'C', valor: 999.99 },
  ]);
  assert.equal(unbalanced.valid, false);
  assert.equal(unbalanced.diferenca, 0.01);

  const singleSide = validateJournalEntryLines([
    { accountId: 'acc-1.1.01.02', tipo: 'D', valor: 500 },
    { accountId: 'acc-1.1.01.01', tipo: 'D', valor: 500 },
  ]);
  assert.equal(singleSide.valid, false);

  const balanced = validateJournalEntryLines([
    { accountId: 'acc-5.2.01.01', tipo: 'D', valor: 2400 },
    { accountId: 'acc-5.2.01.02', tipo: 'D', valor: 680 },
    { accountId: 'acc-1.1.01.02', tipo: 'C', valor: 3080 },
  ]);
  assert.equal(balanced.valid, true);
  assert.equal(balanced.totalDebitos, 3080);
  assert.equal(balanced.totalCreditos, 3080);
  assert.equal(balanced.diferenca, 0);
});

test('calculateTrialBalance, calculateAccountingDre, and calculateBalanceSheet reconcile Ativo === Passivo + PL', () => {
  const entries = createSeededJournalEntries('modelo-c1');

  const trial = calculateTrialBalance(DEFAULT_CHART_OF_ACCOUNTS, entries, 'modelo-c1');
  assert.equal(trial.balanced, true);
  assert.equal(trial.totalDebitos, trial.totalCreditos);
  assert.equal(trial.totalSaldoDevedor, trial.totalSaldoCredor);

  const dre = calculateAccountingDre(DEFAULT_CHART_OF_ACCOUNTS, entries, 'modelo-c1');
  assert.equal(dre.receitaBruta, 18500);
  assert.equal(dre.deducoes, 1110);
  assert.equal(dre.receitaLiquida, 17390);
  assert.equal(dre.despesasOperacionais, 3080);
  assert.equal(dre.lucroLiquido, 14310);

  const bs = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, 'modelo-c1');
  assert.equal(bs.balanced, true);
  assert.equal(bs.totalAtivo, 65420); // 50000 + 18500 - 3080
  assert.equal(bs.totalPassivoEPl, 65420); // 1110 DAS + 50000 Capital + 14310 Lucro
});

test('calculateOpeningBalanceSheet and buildOpeningBalanceJournalEntry auto-balance Ativo vs Passivo + PL', () => {
  const built = buildOpeningBalanceJournalEntry({
    clientId: 'cli-open',
    data: '2026-01-01',
    chartAccounts: DEFAULT_CHART_OF_ACCOUNTS,
    balances: [
      { accountId: 'acc-1.1.01.01', valor: 5000 }, // Caixa
      { accountId: 'acc-1.1.01.02', valor: 45000 }, // Bancos
      { accountId: 'acc-1.2.01.01', valor: 20000 }, // Imobilizado
      { accountId: 'acc-2.1.01.01', valor: 10000 }, // Fornecedores
    ],
  });

  assert.ok(built.entry, 'should build a balanced opening journal entry');
  assert.equal(built.entry.origem, 'abertura');
  assert.equal(built.totalAtivo, 70000);
  assert.equal(built.totalPassivoEPl, 70000);
  assert.equal(built.autoBalancedAmount, 60000);
  assert.equal(validateJournalEntryLines(built.entry.lines).valid, true);

  const openingReport = calculateOpeningBalanceSheet(
    DEFAULT_CHART_OF_ACCOUNTS,
    [built.entry],
    'cli-open',
  );
  assert.equal(openingReport.hasExplicitOpening, true);
  assert.equal(openingReport.balanced, true);
  assert.equal(openingReport.totalAtivo, 70000);
  assert.equal(openingReport.totalPassivoEPl, 70000);
  assert.equal(openingReport.openingDate, '2026-01-01');
});

test('buildAutomaticJournalEntriesForClient converts operational records cleanly and is idempotent', () => {
  const seeded = createSeededState();
  const targetClientId = 'modelo-c1';

  const firstPass = buildAutomaticJournalEntriesForClient(seeded, targetClientId, {
    referenceMonth: '2026-05',
  });
  assert.ok(firstPass.summary.total > 0, 'should detect unsynced automatic entries');
  for (const entry of firstPass.entries) {
    assert.equal(
      validateJournalEntryLines(entry.lines).valid,
      true,
      `automatic entry ${entry.historico} must be double-entry balanced`,
    );
    assert.ok(entry.autoSourceKey, 'must stamp deterministic autoSourceKey');
  }

  // Applying synced entries back into state should yield 0 pending entries on second pass
  const syncedState = {
    ...seeded,
    journalEntries: [...firstPass.entries, ...(seeded.journalEntries || [])],
  };
  const secondPass = buildAutomaticJournalEntriesForClient(syncedState, targetClientId, {
    referenceMonth: '2026-05',
  });
  assert.equal(secondPass.summary.total, 0);

  // Resulting Balance Sheet after syncing automatic entries must remain 100% balanced!
  const bs = calculateBalanceSheet(
    syncedState.chartAccounts,
    syncedState.journalEntries,
    targetClientId,
  );
  assert.equal(bs.balanced, true);
  assert.equal(bs.totalAtivo, bs.totalPassivoEPl);

  // APEX self-office must NOT duplicate bookkeeping entries whose documentoRef already exists in journalEntries
  const apexAuto = buildAutomaticJournalEntriesForClient(seeded, 'apex-office-self', {
    referenceMonth: '2026-12',
  });
  const apexDocRefs = apexAuto.entries.map((e) => (e.documentoRef || '').trim().toUpperCase());
  assert.equal(apexDocRefs.includes('REC 0001'), false, 'must not duplicate existing REC 0001');
  assert.equal(apexDocRefs.includes('NF 312'), false, 'must not duplicate existing NF 312');
});

test('buildDefaultBalanceBookTerms and generateAccountingReportPdf produce complete print-ready Balance Book with Terms', () => {
  const seeded = createSeededState();
  const client = seeded.c.find((c) => c.id === 'modelo-c1')!;
  const entries = createSeededJournalEntries(client.id);
  const bs = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id);
  const dre = calculateAccountingDre(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id);
  const openingBs = calculateOpeningBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id);

  const terms = buildDefaultBalanceBookTerms(client, seeded.config.prest, undefined, {
    bookType: 'balanco',
  });
  assert.ok(terms.textoAbertura.includes(client.nome));
  assert.ok(terms.textoEncerramento.includes(client.nome));
  assert.ok(generateOpeningTermText(terms, client, 4).includes('4 folha(s)'));
  assert.ok(generateClosingTermText(terms, client, 4).includes('4 folha(s)'));

  const fullBookPdf = generateAccountingReportPdf({
    kind: 'balanco',
    client,
    periodLabel: 'Exercício 2026',
    provider: seeded.config.prest,
    balanceSheet: bs,
    dre,
    terms,
    includeTerms: true,
    includeDre: true,
  });
  assert.ok(fullBookPdf.blob.size > 1500, 'full balance book PDF should be non-empty');
  assert.ok(
    fullBookPdf.totalPages >= 4,
    'expected Opening Term + Balance Sheet + DRE + Closing Term (>= 4 pages)',
  );

  const openingPdf = generateAccountingReportPdf({
    kind: 'balanco_abertura',
    client,
    periodLabel: 'Abertura 2026',
    provider: seeded.config.prest,
    balanceSheet: openingBs,
    terms,
    includeTerms: true,
  });
  assert.ok(openingPdf.blob.size > 1500, 'opening balance PDF should be non-empty');
  assert.ok(
    openingPdf.totalPages >= 3,
    'expected Opening Term + Opening Balance Sheet + Closing Term (>= 3 pages)',
  );
});
