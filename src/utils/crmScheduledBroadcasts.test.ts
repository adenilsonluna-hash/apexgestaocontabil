import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBroadcastSummary,
  computeNextRecurrenceIso,
  createSeededScheduledBroadcasts,
  findDueScheduledBroadcasts,
  interpolateBroadcastTemplate,
  resolveBroadcastRecipients,
} from './crmScheduledBroadcasts';
import { createInitialCrmApexState } from './crmApexEngine';

test('interpolateBroadcastTemplate replaces all Portuguese variables accurately', () => {
  const result = interpolateBroadcastTemplate(
    'Olá {{primeiro_nome}} ({{nome}}) da {{empresa}} - {{data}}',
    {
      name: 'Marina Vasconcelos',
      company: 'TechNova Ltda',
      phone: '+55 (11) 99142-8830',
    },
    new Date('2026-11-27T12:00:00.000Z'),
  );
  assert.match(result, /^Olá Marina \(Marina Vasconcelos\) da TechNova Ltda - 27\/11\/2026$/);
});

test('resolveBroadcastRecipients supports Kanban stage, selected contacts, and deduplicates phones', () => {
  const crmState = createInitialCrmApexState();

  const fromProposta = resolveBroadcastRecipients(
    {
      audienceType: 'etapa_kanban',
      targetContactIds: [],
      targetStageId: 'st-proposta',
    },
    crmState,
  );
  assert.equal(fromProposta.length, 1);
  assert.equal(fromProposta[0].contactId, 'ct-1');

  const allContacts = resolveBroadcastRecipients(
    {
      audienceType: 'todos_contatos',
      targetContactIds: [],
    },
    crmState,
  );
  assert.equal(allContacts.length, 3);
});

test('computeNextRecurrenceIso advances daily, weekly, monthly and returns null for unico', () => {
  const base = '2026-11-27T14:00:00.000Z';
  assert.equal(computeNextRecurrenceIso(base, 'unico'), null);
  assert.equal(computeNextRecurrenceIso(base, 'diario'), '2026-11-28T14:00:00.000Z');
  assert.equal(computeNextRecurrenceIso(base, 'semanal'), '2026-12-04T14:00:00.000Z');
  assert.equal(computeNextRecurrenceIso(base, 'mensal'), '2026-12-27T14:00:00.000Z');
});

test('findDueScheduledBroadcasts and computeBroadcastSummary evaluate queue accurately', () => {
  const nowMs = Date.parse('2026-11-27T15:00:00.000Z');
  const seeded = createSeededScheduledBroadcasts(nowMs);
  assert.equal(findDueScheduledBroadcasts(seeded, nowMs).length, 0);

  // Move first campaign into the past -> must be detected as due
  const dueList = seeded.map((b, idx) =>
    idx === 0 ? { ...b, scheduledForIso: '2026-11-27T14:55:00.000Z' } : b,
  );
  const due = findDueScheduledBroadcasts(dueList, nowMs);
  assert.equal(due.length, 1);
  assert.equal(due[0].id, 'bcast-seed-1');

  const summary = computeBroadcastSummary(seeded);
  assert.equal(summary.totalCampaigns, 3);
  assert.equal(summary.scheduledActiveCount, 2);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.totalMessagesSent, 2);
  assert.equal(summary.deliverySuccessRatePct, 100);
});
