import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKanbanMetrics,
  filterAndSortKanbanDeals,
  getDealWeightedValue,
  getNextLogicalStage,
  getPreviousLogicalStage,
  transitionDealStage,
} from './crmKanban';
import { DEFAULT_CRM_PIPELINE_STAGES } from './crmApexEngine';
import type { CrmContact, CrmDeal } from '../types/crmApex';

const SAMPLE_CONTACTS: CrmContact[] = [
  {
    id: 'ct-1',
    name: 'Marina Vasconcelos',
    company: 'TechNova Ltda',
    phone: '+55 (11) 99142-8830',
    email: 'marina@technova.com.br',
    avatarInitials: 'MV',
    avatarTone: '#10B981',
    notes: '',
    createdAtIso: '2026-11-20T10:00:00.000Z',
  },
  {
    id: 'ct-2',
    name: 'Ricardo Alencar',
    company: 'Grupo Alencar',
    phone: '+55 (11) 97721-5410',
    email: 'ricardo@alencar.com.br',
    avatarInitials: 'RA',
    avatarTone: '#38BDF8',
    notes: '',
    createdAtIso: '2026-11-21T10:00:00.000Z',
  },
];

const SAMPLE_DEALS: CrmDeal[] = [
  {
    id: 'd1',
    contactId: 'ct-1',
    stageId: 'st-proposta',
    title: 'Plano Performance + BPO',
    value: 2000,
    ownerName: 'Ana',
    priority: 'alta',
    nextAction: 'Enviar revisao de escopo',
    nextActionDateIso: '2026-11-25',
    updatedAtIso: '2026-11-26T10:00:00.000Z',
  },
  {
    id: 'd2',
    contactId: 'ct-2',
    stageId: 'st-ganho',
    title: 'Lucro Real Filiais',
    value: 3500,
    ownerName: 'Carlos',
    priority: 'media',
    updatedAtIso: '2026-11-26T12:00:00.000Z',
  },
  {
    id: 'd3',
    contactId: 'ct-2',
    stageId: 'st-perdido',
    title: 'Consultoria Pontual',
    value: 1200,
    ownerName: 'Carlos',
    priority: 'baixa',
    lostReason: 'Projeto adiado',
    updatedAtIso: '2026-11-24T12:00:00.000Z',
  },
];

test('getNextLogicalStage advances through active funnel and never advances Ganho into Perdido', () => {
  const fromNovo = getNextLogicalStage(DEFAULT_CRM_PIPELINE_STAGES, 'st-novo');
  assert.equal(fromNovo?.id, 'st-atendimento');

  const fromProposta = getNextLogicalStage(DEFAULT_CRM_PIPELINE_STAGES, 'st-proposta');
  assert.equal(fromProposta?.id, 'st-negociacao');

  const fromNegociacao = getNextLogicalStage(DEFAULT_CRM_PIPELINE_STAGES, 'st-negociacao');
  assert.equal(fromNegociacao?.id, 'st-ganho');

  // Critical bug fix: Won deals must NEVER advance into Lost!
  const fromGanho = getNextLogicalStage(DEFAULT_CRM_PIPELINE_STAGES, 'st-ganho');
  assert.equal(fromGanho, null);

  const fromPerdido = getNextLogicalStage(DEFAULT_CRM_PIPELINE_STAGES, 'st-perdido');
  assert.equal(fromPerdido, null);

  const reopenLost = getPreviousLogicalStage(DEFAULT_CRM_PIPELINE_STAGES, 'st-perdido');
  assert.equal(reopenLost?.id, 'st-negociacao');
});

test('transitionDealStage updates probability, closedAtIso, and lostReason cleanly', () => {
  const nowIso = '2026-11-27T10:00:00.000Z';
  const lostDeals = transitionDealStage(
    SAMPLE_DEALS,
    DEFAULT_CRM_PIPELINE_STAGES,
    'd1',
    'st-perdido',
    { nowIso, lostReason: 'Preço fora da faixa' },
  );
  const d1Lost = lostDeals.find((d) => d.id === 'd1')!;
  assert.equal(d1Lost.stageId, 'st-perdido');
  assert.equal(d1Lost.probability, 0);
  assert.equal(d1Lost.lostReason, 'Preço fora da faixa');
  assert.equal(d1Lost.closedAtIso, nowIso);

  // Reopening clears closedAtIso and lostReason and restores stage probability
  const reopened = transitionDealStage(
    lostDeals,
    DEFAULT_CRM_PIPELINE_STAGES,
    'd1',
    'st-negociacao',
    { nowIso: '2026-11-27T11:00:00.000Z' },
  );
  const d1Open = reopened.find((d) => d.id === 'd1')!;
  assert.equal(d1Open.stageId, 'st-negociacao');
  assert.equal(d1Open.probability, 85);
  assert.equal(d1Open.closedAtIso, undefined);
  assert.equal(d1Open.lostReason, undefined);
});

test('computeKanbanMetrics calculates weighted forecast, conversion rate, and overdue follow-ups', () => {
  const now = new Date('2026-11-27T12:00:00.000Z');
  const metrics = computeKanbanMetrics(SAMPLE_DEALS, DEFAULT_CRM_PIPELINE_STAGES, now);

  assert.equal(metrics.openDealsCount, 1);
  assert.equal(metrics.wonDealsCount, 1);
  assert.equal(metrics.lostDealsCount, 1);
  assert.equal(metrics.openValue, 2000);
  assert.equal(metrics.weightedForecastValue, getDealWeightedValue(SAMPLE_DEALS[0], DEFAULT_CRM_PIPELINE_STAGES));
  assert.equal(metrics.weightedForecastValue, 1300); // 65% of 2000
  assert.equal(metrics.wonValue, 3500);
  assert.equal(metrics.annualizedWonValue, 42000);
  assert.equal(metrics.conversionRatePct, 50); // 1 won / (1 won + 1 lost)
  assert.equal(metrics.overdueFollowUpsCount, 1); // d1 due 2026-11-25 < 2026-11-27
});

test('filterAndSortKanbanDeals filters by status, priority, search, and sorts by value', () => {
  const contactsMap = new Map(SAMPLE_CONTACTS.map((c) => [c.id, c]));
  const now = new Date('2026-11-27T12:00:00.000Z');

  const overdueOnly = filterAndSortKanbanDeals(
    SAMPLE_DEALS,
    DEFAULT_CRM_PIPELINE_STAGES,
    contactsMap,
    { status: 'atrasados' },
    now,
  );
  assert.equal(overdueOnly.length, 1);
  assert.equal(overdueOnly[0].id, 'd1');

  const byValue = filterAndSortKanbanDeals(
    SAMPLE_DEALS,
    DEFAULT_CRM_PIPELINE_STAGES,
    contactsMap,
    { sortBy: 'maior_valor' },
    now,
  );
  assert.deepEqual(
    byValue.map((d) => d.id),
    ['d2', 'd1', 'd3'],
  );
});
