import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, DocumentItem, TaxObligationReminder, TaxObligationTemplate } from '../types/apex';
import { buildBackupJson, normalizeAppState, parseBackupJson } from './storage';
import {
  applyTaxDefaultsToReminders,
  buildClientTaxAlertSummary,
  buildDashboardTaxAlerts,
  businessDaysBetween,
  clampToleranceDays,
  createDefaultClientTaxReminders,
  DEFAULT_TAX_OBLIGATION_TEMPLATES,
  DEFAULT_TAX_TOLERANCE_DAYS,
  evaluateClientTaxReminders,
  formatTaxCountdown,
  resolveLegalTaxDueDate,
  resolveTaxDefaultTemplates,
} from './taxReminders';

test('evaluateClientTaxReminders classifies vencido, vence_hoje, proximo, agendado, and quitado with legal due dates', () => {
  const reminders: TaxObligationReminder[] = [
    {
      id: 't-iss',
      cli: 'c1',
      codigo: 'ISS',
      nome: 'ISS Municipal',
      diaVencimento: 10,
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: [],
    },
    {
      id: 't-icms',
      cli: 'c1',
      codigo: 'ICMS',
      nome: 'ICMS Mensal',
      diaVencimento: 16,
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: [],
    },
    {
      id: 't-das',
      cli: 'c1',
      codigo: 'DAS',
      nome: 'DAS — Simples Nacional',
      diaVencimento: 20, // 2026-11-20 is Consciência Negra holiday -> shifts to 2026-11-23
      antecedenciaDias: 7,
      valorEstimado: 1200,
      ativo: true,
      competenciasPagas: [],
    },
    {
      id: 't-pis',
      cli: 'c1',
      codigo: 'PIS/COFINS',
      nome: 'PIS / COFINS',
      diaVencimento: 25,
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: [],
    },
    {
      id: 't-fgts',
      cli: 'c1',
      codigo: 'FGTS',
      nome: 'FGTS Digital',
      diaVencimento: 20,
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: ['2026-11'],
    },
    {
      id: 't-other',
      cli: 'c2',
      codigo: 'DAS',
      nome: 'DAS Outro Cliente',
      diaVencimento: 20,
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: [],
    },
  ];

  const evaluated = evaluateClientTaxReminders(reminders, 'c1', [], '2026-11-16');
  assert.equal(evaluated.length, 5);

  // Sorted by urgency: vencido -> vence_hoje -> proximo -> agendado -> quitado
  assert.equal(evaluated[0].reminder.codigo, 'ISS');
  assert.equal(evaluated[0].urgency, 'vencido');
  assert.equal(evaluated[0].daysRemaining, -6);
  assert.equal(evaluated[0].isAlert, true);

  assert.equal(evaluated[1].reminder.codigo, 'ICMS');
  assert.equal(evaluated[1].urgency, 'vence_hoje');
  assert.equal(evaluated[1].daysRemaining, 0);
  assert.equal(evaluated[1].isAlert, true);

  assert.equal(evaluated[2].reminder.codigo, 'DAS');
  assert.equal(evaluated[2].urgency, 'proximo');
  assert.equal(evaluated[2].nominalDueDateIso, '2026-11-20');
  assert.equal(evaluated[2].dueDateIso, '2026-11-23');
  assert.equal(evaluated[2].legalAdjusted, true);
  assert.equal(evaluated[2].adjustmentReason, 'prorrogado');
  assert.equal(evaluated[2].daysRemaining, 7);
  assert.equal(evaluated[2].isAlert, true);

  assert.equal(evaluated[3].reminder.codigo, 'PIS/COFINS');
  assert.equal(evaluated[3].urgency, 'agendado');
  assert.equal(evaluated[3].daysRemaining, 9);
  assert.equal(evaluated[3].isAlert, false);

  assert.equal(evaluated[4].reminder.codigo, 'FGTS');
  assert.equal(evaluated[4].urgency, 'quitado');
  assert.equal(evaluated[4].isAlert, false);
});

test('evaluateClientTaxReminders clears alert when matching uploaded guide is marked paid', () => {
  const reminders: TaxObligationReminder[] = [
    {
      id: 't-das',
      cli: 'c1',
      codigo: 'DAS',
      nome: 'DAS — Simples Nacional',
      diaVencimento: 20,
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: [],
    },
  ];

  const paidGuide: DocumentItem = {
    id: 'g1',
    cli: 'c1',
    nome: 'das-nov-2026.pdf',
    aid: 'a1',
    url: '',
    tam: 1024,
    cat: 'guia',
    tp: 'das',
    ref: '2026-11',
    venc: '2026-11-23',
    valor: 980,
    gst: 'g',
    data: '2026-11-15',
  };

  const evaluated = evaluateClientTaxReminders(reminders, 'c1', [paidGuide], '2026-11-16');
  assert.equal(evaluated[0].matchingGuidePaid, true);
  assert.equal(evaluated[0].paidInCompetence, true);
  assert.equal(evaluated[0].urgency, 'quitado');
  assert.equal(evaluated[0].isAlert, false);
});

test('buildClientTaxAlertSummary combines recurring tax alerts and unpaid due-soon guide alerts with tolerance', () => {
  const reminders: TaxObligationReminder[] = [
    {
      id: 't-das',
      cli: 'c1',
      codigo: 'DAS',
      nome: 'DAS — Simples Nacional',
      diaVencimento: 20, // legal due 2026-11-23 -> 7 days from 2026-11-16
      antecedenciaDias: 5, // 5 + 2 tolerance = 7 -> triggers alert!
      valorEstimado: 1500,
      ativo: true,
    },
  ];

  const docs: DocumentItem[] = [
    {
      id: 'g-unpaid',
      cli: 'c1',
      nome: 'darf-pis-cofins.pdf',
      aid: 'a2',
      url: '',
      tam: 2000,
      cat: 'guia',
      tp: 'darf',
      ref: '2026-11',
      venc: '2026-11-22',
      valor: 640.5,
      gst: 'p',
      data: '2026-11-12',
    },
    {
      id: 'g-far',
      cli: 'c1',
      nome: 'iptu-futuro.pdf',
      aid: 'a3',
      url: '',
      tam: 2000,
      cat: 'guia',
      tp: 'iptu',
      ref: '2026-12',
      venc: '2026-12-10',
      valor: 400,
      gst: 'p',
      data: '2026-11-12',
    },
  ];

  const summaryNoTol = buildClientTaxAlertSummary(reminders, 'c1', docs, '2026-11-16', 7, 0);
  assert.equal(summaryNoTol.activeAlerts.length, 0);
  assert.equal(summaryNoTol.guideAlerts.length, 1);

  const summaryWithTol = buildClientTaxAlertSummary(reminders, 'c1', docs, '2026-11-16', 7, 2);
  assert.equal(summaryWithTol.activeAlerts.length, 1);
  assert.equal(summaryWithTol.guideAlerts.length, 1);
  assert.equal(summaryWithTol.totalAlerts, 2);
  assert.equal(summaryWithTol.upcomingCount, 2);
  assert.equal(summaryWithTol.estimatedAlertTotal, 2140.5);
});

test('resolveLegalTaxDueDate handles weekends, national holidays, anticipation, and February clamping accurately', () => {
  // 2026-11-20 is Friday (Dia da Consciência Negra): DAS postpones to Monday 2026-11-23
  const dasNov = resolveLegalTaxDueDate(2026, 10, 20, 'DAS');
  assert.equal(dasNov.nominalDueDateIso, '2026-11-20');
  assert.equal(dasNov.legalDueDateIso, '2026-11-23');
  assert.equal(dasNov.adjusted, true);
  assert.equal(dasNov.adjustmentReason, 'prorrogado');

  // 2026-11-18 (Wed) -> 2026-11-23 (Mon): 5 calendar days, 2 business days (Thu 19 + Mon 23)
  assert.equal(businessDaysBetween('2026-11-18', '2026-11-23'), 2);
  assert.equal(formatTaxCountdown(5, 2), 'Vence em 5 dias (2 dias úteis)');

  // 2026-12-25 is Natal (Friday): PIS/COFINS anticipates to Thursday 2026-12-24
  const pisDec = resolveLegalTaxDueDate(2026, 11, 25, 'PIS/COFINS');
  assert.equal(pisDec.nominalDueDateIso, '2026-12-25');
  assert.equal(pisDec.legalDueDateIso, '2026-12-24');
  assert.equal(pisDec.adjusted, true);
  assert.equal(pisDec.adjustmentReason, 'antecipado');

  // 2026-02-28 is Saturday: IRPJ dia 31 clamps to Feb 28 and anticipates to Friday 2026-02-27
  const existing = createDefaultClientTaxReminders('c1', [], ['DAS']);
  assert.equal(existing.length, 1);
  const added = createDefaultClientTaxReminders('c1', existing, ['DAS', 'PIS/COFINS']);
  assert.equal(added.length, 1);
  assert.equal(added[0].codigo, 'PIS/COFINS');

  const feb31: TaxObligationReminder = {
    id: 'feb',
    cli: 'c1',
    codigo: 'IRPJ',
    nome: 'IRPJ',
    diaVencimento: 31,
    antecedenciaDias: 5,
    ativo: true,
  };
  const evalFeb = evaluateClientTaxReminders([feb31], 'c1', [], '2026-02-26');
  assert.equal(evalFeb[0].nominalDueDateIso, '2026-02-28');
  assert.equal(evalFeb[0].dueDateIso, '2026-02-27');
  assert.equal(evalFeb[0].daysRemaining, 1);
  assert.equal(evalFeb[0].businessDaysRemaining, 1);
  assert.equal(formatTaxCountdown(evalFeb[0].daysRemaining, evalFeb[0].businessDaysRemaining), 'Vence amanhã (1 dia útil)');
});

test('resolveTaxDefaultTemplates and clampToleranceDays normalize custom boundaries', () => {
  assert.equal(clampToleranceDays(undefined), 0);
  assert.equal(clampToleranceDays(-5), 0);
  assert.equal(clampToleranceDays(0), 0);
  assert.equal(clampToleranceDays(7), 7);
  assert.equal(clampToleranceDays(99), 30);

  const fallback = resolveTaxDefaultTemplates(undefined);
  assert.equal(fallback.length, DEFAULT_TAX_OBLIGATION_TEMPLATES.length);

  const empty = resolveTaxDefaultTemplates([]);
  assert.equal(empty.length, 0);

  const custom = resolveTaxDefaultTemplates([
    { codigo: ' das ', nome: 'DAS Ajustado', diaVencimento: 40, antecedenciaDias: 0 },
    { codigo: 'DAS', nome: 'Duplicado', diaVencimento: 10, antecedenciaDias: 2 },
    { codigo: 'csll', nome: 'CSLL Trimestral', diaVencimento: 15, antecedenciaDias: 10, ativo: false },
  ]);
  assert.equal(custom.length, 2);
  assert.equal(custom[0].codigo, 'DAS');
  assert.equal(custom[0].diaVencimento, 31);
  assert.equal(custom[0].antecedenciaDias, 1);
  assert.equal(custom[0].ativo, true);
  assert.equal(custom[1].codigo, 'CSLL');
  assert.equal(custom[1].ativo, false);
});

test('applyTaxDefaultsToReminders syncs matching codes while preserving client payments and custom taxes', () => {
  const templates: TaxObligationTemplate[] = [
    { codigo: 'DAS', nome: 'DAS Novo', diaVencimento: 22, antecedenciaDias: 8, ativo: true },
  ];
  const existing: TaxObligationReminder[] = [
    {
      id: 'r1',
      cli: 'c1',
      codigo: 'DAS',
      nome: 'DAS Antigo',
      diaVencimento: 20,
      antecedenciaDias: 5,
      valorEstimado: 1400,
      ativo: true,
      competenciasPagas: ['2026-10'],
    },
    {
      id: 'r2',
      cli: 'c1',
      codigo: 'ICMS',
      nome: 'ICMS Estadual',
      diaVencimento: 12,
      antecedenciaDias: 4,
      ativo: true,
      competenciasPagas: [],
    },
  ];

  const synced = applyTaxDefaultsToReminders(existing, templates);
  assert.equal(synced[0].nome, 'DAS Novo');
  assert.equal(synced[0].diaVencimento, 22);
  assert.equal(synced[0].antecedenciaDias, 8);
  assert.equal(synced[0].valorEstimado, 1400);
  assert.deepEqual(synced[0].competenciasPagas, ['2026-10']);

  assert.equal(synced[1].codigo, 'ICMS');
  assert.equal(synced[1].diaVencimento, 12);
});

test('buildDashboardTaxAlerts applies Período de Tolerância for early alerts and legal deadlines', () => {
  const clients: Client[] = [
    { id: 'c1', nome: 'Alpha Ltda', st: 'ativo' },
    { id: 'c2', nome: 'Beta S/A', st: 'ativo' },
    { id: 'c3', nome: 'Inativa ME', st: 'inativo' },
  ];

  const taxDefaults: TaxObligationTemplate[] = [
    { codigo: 'ISS', nome: 'ISS Municipal', diaVencimento: 10, antecedenciaDias: 5, ativo: true },
    { codigo: 'DAS', nome: 'DAS — Simples', diaVencimento: 18, antecedenciaDias: 5, ativo: true },
    { codigo: 'PIS/COFINS', nome: 'PIS / COFINS', diaVencimento: 25, antecedenciaDias: 10, ativo: true },
    // FGTS dia 28/11/2026 (Saturday) -> legal due 30/11/2026 (Monday) = 12 days from 2026-11-18
    // Notice 3 + tolerance 0 = 3 -> no alert; Notice 3 + tolerance 10 = 13 -> alerts early!
    { codigo: 'FGTS', nome: 'FGTS Digital', diaVencimento: 28, antecedenciaDias: 3, ativo: true },
    { codigo: 'INSS', nome: 'INSS', diaVencimento: 15, antecedenciaDias: 5, ativo: false },
  ];

  const clientReminders: TaxObligationReminder[] = [
    {
      id: 'r-c1-iss',
      cli: 'c1',
      codigo: 'ISS',
      nome: 'ISS Municipal',
      diaVencimento: 10,
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: ['2026-11'],
    },
    {
      id: 'r-c2-icms',
      cli: 'c2',
      codigo: 'ICMS',
      nome: 'ICMS Substituição',
      diaVencimento: 20, // 2026-11-20 holiday -> legal due 2026-11-23 (5 days from Nov 18)
      antecedenciaDias: 5,
      valorEstimado: 750,
      ativo: true,
      competenciasPagas: [],
    },
  ];

  const docs: DocumentItem[] = [
    {
      id: 'g-c2-das',
      cli: 'c2',
      nome: 'das-beta.pdf',
      aid: 'a-das',
      url: '',
      tam: 1200,
      cat: 'guia',
      tp: 'das',
      ref: '2026-11',
      venc: '2026-11-18',
      gst: 'g',
      data: '2026-11-17',
    },
  ];

  const summaryZeroTol = buildDashboardTaxAlerts(taxDefaults, clientReminders, clients, docs, '2026-11-18', 0);
  assert.equal(summaryZeroTol.totalAlerts, 4);
  assert.equal(summaryZeroTol.alerts.find((a) => a.codigo === 'FGTS'), undefined);

  const summaryWithTol = buildDashboardTaxAlerts(taxDefaults, clientReminders, clients, docs, '2026-11-18', 10);
  assert.equal(summaryWithTol.toleranceDays, 10);
  assert.equal(summaryWithTol.totalAlerts, 5);

  const fgtsAlert = summaryWithTol.alerts.find((a) => a.codigo === 'FGTS');
  assert.ok(fgtsAlert);
  assert.equal(fgtsAlert.dueDateIso, '2026-11-30');
  assert.equal(fgtsAlert.legalAdjusted, true);
  assert.equal(fgtsAlert.adjustmentReason, 'prorrogado');
  assert.equal(fgtsAlert.daysRemaining, 12);
  assert.equal(fgtsAlert.effectiveNoticeDays, 13);
  assert.equal(fgtsAlert.urgency, 'proximo');

  const icmsAlert = summaryWithTol.alerts.find((a) => a.codigo === 'ICMS');
  assert.ok(icmsAlert);
  assert.equal(icmsAlert.dueDateIso, '2026-11-23');
  assert.equal(icmsAlert.daysRemaining, 5);
  assert.equal(icmsAlert.businessDaysRemaining, 2);
});

test('buildDashboardTaxAlerts looks ahead to next month legal due date when current month is paid and tolerance reaches it', () => {
  const clients: Client[] = [{ id: 'c1', nome: 'Alpha Ltda', st: 'ativo' }];
  const taxDefaults: TaxObligationTemplate[] = [
    {
      codigo: 'ISS',
      nome: 'ISS Municipal',
      diaVencimento: 5, // 2026-12-05 is Saturday -> legal due 2026-12-07 (9 days from Nov 28)
      antecedenciaDias: 5,
      ativo: true,
      competenciasPagas: ['2026-11'],
    },
  ];

  const noTol = buildDashboardTaxAlerts(taxDefaults, [], clients, [], '2026-11-28', 0);
  assert.equal(noTol.totalAlerts, 0);

  const withTol = buildDashboardTaxAlerts(taxDefaults, [], clients, [], '2026-11-28', 5);
  assert.equal(withTol.totalAlerts, 1);
  assert.equal(withTol.alerts[0].competence, '2026-12');
  assert.equal(withTol.alerts[0].dueDateIso, '2026-12-07');
  assert.equal(withTol.alerts[0].daysRemaining, 9);
  assert.equal(withTol.alerts[0].urgency, 'proximo');
});

test('normalizeAppState and JSON backup preserve custom config.taxDefaults and config.taxToleranceDays', () => {
  const base = normalizeAppState(undefined);
  assert.equal(base.config.taxToleranceDays, DEFAULT_TAX_TOLERANCE_DAYS);

  const customDefaults: TaxObligationTemplate[] = [
    { codigo: 'DAS', nome: 'DAS Custom', diaVencimento: 19, antecedenciaDias: 6, ativo: true },
  ];
  const updated = normalizeAppState({
    ...base,
    config: {
      ...base.config,
      taxDefaults: customDefaults,
      taxToleranceDays: 0,
    },
  });

  const json = buildBackupJson(updated);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.state.config.taxDefaults?.length, 1);
    assert.equal(parsed.state.config.taxDefaults?.[0].codigo, 'DAS');
    assert.equal(parsed.state.config.taxDefaults?.[0].diaVencimento, 19);
    assert.equal(parsed.state.config.taxDefaults?.[0].antecedenciaDias, 6);
    assert.equal(parsed.state.config.taxToleranceDays, 0);
  }
});
