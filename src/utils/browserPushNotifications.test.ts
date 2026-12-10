import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BROWSER_PUSH_PREFERENCES,
  buildAccountingProcessSnapshot,
  buildCategoryTestCandidate,
  countPrimaryEnabledCategories,
  extractAccountingProcessCompletionCandidates,
  extractCashFlowPushCandidates,
  extractUrgentTaxPushCandidates,
  filterUndispatchedPushCandidates,
  isCategoryEnabledInPreferences,
  normalizeBrowserPushPreferences,
  shouldDispatchPushCandidate,
  type BrowserPushPreferences,
} from './browserPushNotifications';
import type { AccountingIntakeRecord, LedgerEntry, MonthlyClosingRecord } from '../types/apex';
import type { DashboardTaxAlertItem } from './taxReminders';

describe('normalizeBrowserPushPreferences', () => {
  it('returns default values and migrates legacy preferences missing new categories', () => {
    const legacy = normalizeBrowserPushPreferences({
      enabled: true,
      notifyUrgentTaxes: false,
      notifyCompletedFlows: true,
      backgroundOnly: true,
      urgentTaxDaysThreshold: 22,
    });

    assert.equal(legacy.enabled, true);
    assert.equal(legacy.notifyUrgentTaxes, false);
    assert.equal(legacy.notifyCashFlow, true);
    assert.equal(legacy.notifyAccountingProcesses, true);
    assert.equal(legacy.notifyCompletedFlows, true);
    assert.equal(legacy.backgroundOnly, true);
    assert.equal(legacy.urgentTaxDaysThreshold, 15);
    assert.equal(legacy.cashFlowDaysThreshold, DEFAULT_BROWSER_PUSH_PREFERENCES.cashFlowDaysThreshold);
  });

  it('clamps negative thresholds to zero', () => {
    const normalized = normalizeBrowserPushPreferences({
      urgentTaxDaysThreshold: -4,
      cashFlowDaysThreshold: -2,
    });
    assert.equal(normalized.urgentTaxDaysThreshold, 0);
    assert.equal(normalized.cashFlowDaysThreshold, 0);
  });
});

describe('category gating & shouldDispatchPushCandidate', () => {
  const basePrefs: BrowserPushPreferences = {
    enabled: true,
    notifyUrgentTaxes: true,
    notifyCashFlow: false,
    notifyAccountingProcesses: true,
    notifyCompletedFlows: false,
    backgroundOnly: false,
    urgentTaxDaysThreshold: 3,
    cashFlowDaysThreshold: 2,
  };

  it('checks individual category toggles and counts active primary categories', () => {
    assert.equal(isCategoryEnabledInPreferences(basePrefs, 'urgent_tax'), true);
    assert.equal(isCategoryEnabledInPreferences(basePrefs, 'cash_flow'), false);
    assert.equal(isCategoryEnabledInPreferences(basePrefs, 'accounting_completed'), true);
    assert.equal(isCategoryEnabledInPreferences(basePrefs, 'flow_completed'), false);
    assert.equal(countPrimaryEnabledCategories(basePrefs), 2);
  });

  it('enforces permission, enabled state, category toggle, and background-only rule', () => {
    assert.equal(shouldDispatchPushCandidate(basePrefs, 'urgent_tax', 'granted', 'visible'), true);
    assert.equal(shouldDispatchPushCandidate(basePrefs, 'cash_flow', 'granted', 'visible'), false);
    assert.equal(
      shouldDispatchPushCandidate(basePrefs, 'accounting_completed', 'denied', 'hidden'),
      false,
    );
    assert.equal(
      shouldDispatchPushCandidate({ ...basePrefs, enabled: false }, 'urgent_tax', 'granted', 'hidden'),
      false,
    );
    assert.equal(
      shouldDispatchPushCandidate(
        { ...basePrefs, backgroundOnly: true },
        'urgent_tax',
        'granted',
        'visible',
      ),
      false,
    );
    assert.equal(
      shouldDispatchPushCandidate(
        { ...basePrefs, backgroundOnly: true },
        'urgent_tax',
        'granted',
        'hidden',
      ),
      true,
    );
  });
});

describe('extractUrgentTaxPushCandidates', () => {
  it('selects overdue, due today, and within-threshold taxes only', () => {
    const alerts: DashboardTaxAlertItem[] = [
      {
        id: 't1',
        source: 'client',
        codigo: 'DAS',
        nome: 'Simples Nacional',
        diaVencimento: 20,
        antecedenciaDias: 5,
        toleranceDays: 2,
        effectiveNoticeDays: 5,
        competence: '2026-04',
        nominalDueDateIso: '2026-05-20',
        dueDateIso: '2026-05-20',
        legalAdjusted: false,
        daysRemaining: 0,
        businessDaysRemaining: 0,
        urgency: 'vence_hoje',
        clientId: 'c1',
        clientName: 'Alpha Comércio Ltda',
        pendingClients: [],
        settledClientsCount: 0,
        estimatedTotal: 1500,
      },
      {
        id: 't2',
        source: 'default',
        codigo: 'FGTS',
        nome: 'FGTS Digital',
        diaVencimento: 28,
        antecedenciaDias: 5,
        toleranceDays: 2,
        effectiveNoticeDays: 5,
        competence: '2026-04',
        nominalDueDateIso: '2026-05-28',
        dueDateIso: '2026-05-28',
        legalAdjusted: false,
        daysRemaining: 8,
        businessDaysRemaining: 6,
        urgency: 'proximo',
        pendingClients: [],
        settledClientsCount: 0,
        estimatedTotal: 900,
      },
    ];

    const candidates = extractUrgentTaxPushCandidates(alerts, 3, '2026-05-20', '2026-05-20T10:00:00Z');
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].category, 'urgent_tax');
    assert.equal(candidates[0].targetView, 'painel_impostos');
    assert.equal(candidates[0].requireInteraction, true);
  });
});

describe('extractCashFlowPushCandidates', () => {
  it('emits unpaid overdue and upcoming cash flow entries within threshold', () => {
    const clients = [{ id: 'c1', nome: 'Beta Serviços ME' }];
    const entries: LedgerEntry[] = [
      {
        id: 'l1',
        tipo: 'p',
        desc: 'Aluguel escritório',
        valor: 3200,
        venc: '2026-05-19',
        pago: null,
        forn: 'Imobiliária Central',
      },
      {
        id: 'l2',
        tipo: 'r',
        desc: 'Honorários mensais',
        valor: 1800,
        venc: '2026-05-22',
        pago: null,
        cli: 'c1',
      },
      {
        id: 'l3',
        tipo: 'r',
        desc: 'Já recebido',
        valor: 900,
        venc: '2026-05-20',
        pago: '2026-05-20',
        cli: 'c1',
      },
      {
        id: 'l4',
        tipo: 'p',
        desc: 'Fora da janela',
        valor: 500,
        venc: '2026-05-30',
        pago: null,
        forn: 'Fornecedor X',
      },
    ];

    const candidates = extractCashFlowPushCandidates(
      entries,
      clients,
      2,
      '2026-05-20',
      '2026-05-20T11:00:00Z',
    );

    assert.equal(candidates.length, 2);
    assert.equal(candidates[0].category, 'cash_flow');
    assert.equal(candidates[0].targetView, 'financeiro_fluxo');
    assert.match(candidates[0].title, /Conta a pagar/);
    assert.match(candidates[0].body, /Em atraso há 1 dia/);
    assert.equal(candidates[0].requireInteraction, true);

    assert.match(candidates[1].title, /Conta a receber/);
    assert.match(candidates[1].body, /Beta Serviços ME/);
    assert.match(candidates[1].body, /Vence em 2 dia\(s\)/);
    assert.equal(candidates[1].requireInteraction, false);
  });
});

describe('extractAccountingProcessCompletionCandidates', () => {
  const clients = [{ id: 'c1', nome: 'Gamma Indústria Ltda' }];

  it('does not alert on already-completed items in initial snapshot, and alerts on newly completed ones', () => {
    const initialIntakes: AccountingIntakeRecord[] = [
      {
        id: 'i1',
        cli: 'c1',
        competencia: '2026-04',
        dataEvento: '2026-04-15',
        categoria: 'despesa',
        areaDestino: 'contabil',
        titulo: 'Energia elétrica',
        descricao: 'Fatura abril',
        valor: 650,
        origemAtor: 'cliente',
        enviadoPor: 'Cliente',
        enviadoEm: '2026-04-16T09:00:00Z',
        status: 'processada',
        historico: [],
      },
      {
        id: 'i2',
        cli: 'c1',
        competencia: '2026-05',
        dataEvento: '2026-05-10',
        categoria: 'venda',
        areaDestino: 'fiscal',
        titulo: 'NF-e 402',
        descricao: 'Venda de mercadorias',
        valor: 12000,
        origemAtor: 'cliente',
        enviadoPor: 'Cliente',
        enviadoEm: '2026-05-11T09:00:00Z',
        status: 'em_conferencia',
        historico: [],
      },
    ];

    const initialClosings: MonthlyClosingRecord[] = [
      {
        id: 'c1::2026-05',
        cli: 'c1',
        competencia: '2026-05',
        status: 'em_fechamento',
        steps: [],
        atualizadoEm: '2026-05-20T09:00:00Z',
      },
    ];

    const snap = buildAccountingProcessSnapshot(initialIntakes, initialClosings);
    const noChange = extractAccountingProcessCompletionCandidates(
      initialIntakes,
      initialClosings,
      clients,
      snap,
      '2026-05-20T10:00:00Z',
    );
    assert.equal(noChange.candidates.length, 0);

    const updatedIntakes: AccountingIntakeRecord[] = [
      initialIntakes[0],
      {
        ...initialIntakes[1],
        status: 'processada',
        processadoEm: '2026-05-20T12:00:00Z',
      },
    ];
    const updatedClosings: MonthlyClosingRecord[] = [
      {
        ...initialClosings[0],
        status: 'fechado',
        fechadoPor: 'Contador Chefe',
        fechadoEm: '2026-05-20T12:05:00Z',
      },
    ];

    const completed = extractAccountingProcessCompletionCandidates(
      updatedIntakes,
      updatedClosings,
      clients,
      noChange.nextSnapshot,
      '2026-05-20T12:06:00Z',
    );

    assert.equal(completed.candidates.length, 2);
    assert.equal(completed.candidates[0].category, 'accounting_completed');
    assert.equal(completed.candidates[0].targetView, 'contabil_processos');
    assert.match(completed.candidates[0].body, /NF-e 402/);

    assert.equal(completed.candidates[1].category, 'accounting_completed');
    assert.match(completed.candidates[1].title, /Fechamento contábil encerrado/);
    assert.match(completed.candidates[1].body, /Contador Chefe/);
  });
});

describe('filterUndispatchedPushCandidates & test candidate builder', () => {
  it('deduplicates keys and builds category-specific test payloads', () => {
    const taxTest = buildCategoryTestCandidate('urgent_tax', '2026-05-20T12:00:00Z');
    const cashTest = buildCategoryTestCandidate('cash_flow', '2026-05-20T12:00:00Z');
    const accTest = buildCategoryTestCandidate('accounting_completed', '2026-05-20T12:00:00Z');

    assert.equal(taxTest.targetView, 'painel_impostos');
    assert.equal(cashTest.targetView, 'financeiro_fluxo');
    assert.equal(accTest.targetView, 'contabil_processos');

    const filtered = filterUndispatchedPushCandidates(
      [taxTest, taxTest, cashTest],
      new Set([cashTest.dedupeKey]),
    );
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].dedupeKey, taxTest.dedupeKey);
  });
});
