import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNTING_PRIMARY_TABS,
  evaluateAutomatedClosingReadiness,
  resolveAccountingNavigation,
  suggestOfxCounterAccountCode,
  syncAccountingPeriodMonth,
} from './accountingNavigation';

test('ACCOUNTING_PRIMARY_TABS exposes exactly 3 essential tabs without Central or Fechamento Mensal', () => {
  assert.equal(ACCOUNTING_PRIMARY_TABS.length, 3);
  assert.deepEqual(
    ACCOUNTING_PRIMARY_TABS.map((t) => t.id),
    ['lancamentos', 'relatorios', 'livros_encerramento'],
  );
  assert.deepEqual(
    ACCOUNTING_PRIMARY_TABS.map((t) => t.label),
    ['Lançamentos', 'Demonstrações', 'Livros & Encerramento'],
  );
});

test('resolveAccountingNavigation routes every legacy AccountingSubView cleanly into the 3-tab structure', () => {
  assert.deepEqual(resolveAccountingNavigation(undefined), {
    primaryTab: 'lancamentos',
    entriesSection: 'diario',
    closingBooksSection: 'encerramento',
  });

  assert.deepEqual(resolveAccountingNavigation('central'), {
    primaryTab: 'lancamentos',
    entriesSection: 'diario',
    closingBooksSection: 'encerramento',
  });

  assert.deepEqual(resolveAccountingNavigation('lancamentos'), {
    primaryTab: 'lancamentos',
    entriesSection: 'diario',
    closingBooksSection: 'encerramento',
  });

  assert.deepEqual(resolveAccountingNavigation('ofx'), {
    primaryTab: 'lancamentos',
    entriesSection: 'ofx',
    closingBooksSection: 'encerramento',
  });

  assert.deepEqual(resolveAccountingNavigation('plano'), {
    primaryTab: 'lancamentos',
    entriesSection: 'diario',
    closingBooksSection: 'encerramento',
    openChartModal: true,
  });

  assert.deepEqual(resolveAccountingNavigation('relatorios'), {
    primaryTab: 'relatorios',
    entriesSection: 'diario',
    closingBooksSection: 'encerramento',
  });

  assert.deepEqual(resolveAccountingNavigation('livros'), {
    primaryTab: 'livros_encerramento',
    entriesSection: 'diario',
    closingBooksSection: 'diario',
  });

  assert.deepEqual(resolveAccountingNavigation('fechamento'), {
    primaryTab: 'livros_encerramento',
    entriesSection: 'diario',
    closingBooksSection: 'encerramento',
  });
});

test('syncAccountingPeriodMonth synchronizes YYYY-MM and preserves activeCompetencia on acumulado', () => {
  assert.deepEqual(syncAccountingPeriodMonth('2026-11', '2026-10', '2026-12'), {
    periodMonth: '2026-11',
    activeCompetencia: '2026-11',
  });

  assert.deepEqual(syncAccountingPeriodMonth('', '2026-11', '2026-12'), {
    periodMonth: '',
    activeCompetencia: '2026-11',
  });
});

test('evaluateAutomatedClosingReadiness replaces manual checklist with real-time automated checks', () => {
  const ready = evaluateAutomatedClosingReadiness({
    entriesCount: 8,
    isBalanced: true,
    pendingAutoSyncCount: 2,
    hasOpenAreBalances: true,
    isDateLocked: false,
  });

  assert.equal(ready.readyToClose, true);
  assert.equal(ready.needsSyncFirst, true);
  assert.equal(ready.canRunAre, true);
  assert.equal(ready.checks.length, 3);
  assert.equal(ready.checks[0].ok, false);
  assert.equal(ready.checks[1].ok, true);

  const locked = evaluateAutomatedClosingReadiness({
    entriesCount: 8,
    isBalanced: true,
    pendingAutoSyncCount: 0,
    hasOpenAreBalances: false,
    isDateLocked: true,
  });

  assert.equal(locked.readyToClose, false);
  assert.equal(locked.canRunAre, false);
  assert.equal(locked.checks.every((c) => c.ok), true);
});

test('suggestOfxCounterAccountCode classifies common Brazilian bank transactions accurately', () => {
  assert.equal(
    suggestOfxCounterAccountCode({ nome: 'PIX RECEBIDO CLIENTE ABC', memo: '', valor: 2500 }),
    '3.1.01.01',
  );
  assert.equal(
    suggestOfxCounterAccountCode({ nome: 'PAGAMENTO DAS SIMPLES NACIONAL', memo: '', valor: -640 }),
    '3.1.02.01',
  );
  assert.equal(
    suggestOfxCounterAccountCode({ nome: 'TARIFA CESTA BANCARIA', memo: '', valor: -45 }),
    '5.3.01.01',
  );
  assert.equal(
    suggestOfxCounterAccountCode({ nome: 'PAGAMENTO FOLHA SALARIO', memo: '', valor: -4200 }),
    '5.1.01.01',
  );
  assert.equal(
    suggestOfxCounterAccountCode({ nome: 'ALUGUEL SALA COMERCIAL', memo: '', valor: -1800 }),
    '5.2.01.01',
  );
});
