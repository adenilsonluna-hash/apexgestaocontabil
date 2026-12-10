import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDetailedAuditAnalytics,
  buildDetailedAuditCsv,
  classifyAuditAction,
  createSeedAuditEvents,
} from './auditAnalytics';

test('classifyAuditAction categorizes deletions, contract changes, permissions, financial, config, and operational events', () => {
  assert.equal(classifyAuditAction('Excluiu cliente Empresa X').category, 'exclusoes');
  assert.equal(classifyAuditAction('Removeu lançamento duplicado').isCritical, true);
  assert.equal(
    classifyAuditAction('Alterou contrato societário da Empresa Y').category,
    'alteracoes_contratos',
  );
  assert.equal(
    classifyAuditAction('Gerou alteração contratual consolidada').category,
    'alteracoes_contratos',
  );
  assert.equal(
    classifyAuditAction('Alterou perfil padrão de João para Contador').category,
    'permissoes_perfis',
  );
  assert.equal(
    classifyAuditAction('Desfez baixa do título 01/2026').category,
    'financeiro_sensivel',
  );
  assert.equal(
    classifyAuditAction('Atualizou impostos padrão e tolerância (+3 dia(s))').category,
    'configuracoes_sistema',
  );
  assert.equal(classifyAuditAction('Consultou balancete mensal').category, 'operacional');
  assert.equal(classifyAuditAction('Consultou balancete mensal').isCritical, false);
});

test('buildDetailedAuditAnalytics aggregates critical frequency per user, category distribution, and timeline', () => {
  const now = new Date('2026-11-22T12:00:00Z').getTime();
  const events = createSeedAuditEvents(now);
  const analytics = buildDetailedAuditAnalytics(events, { periodDays: 30, nowMs: now });

  assert.equal(analytics.summary.totalEvents, events.length);
  assert.equal(analytics.summary.exclusoesCount, 3);
  assert.equal(analytics.summary.contratosCount, 3);
  assert.equal(analytics.summary.totalCritical >= 8, true);
  assert.equal(analytics.byUser.length >= 4, true);
  assert.equal(analytics.timeline.length >= 5, true);
  assert.equal(analytics.byCategory.some((c) => c.key === 'exclusoes' && c.count === 3), true);
  assert.equal(
    analytics.byCategory.some((c) => c.key === 'alteracoes_contratos' && c.count === 3),
    true,
  );
});

test('buildDetailedAuditAnalytics respects category, user, and period filters', () => {
  const now = new Date('2026-11-22T12:00:00Z').getTime();
  const events = createSeedAuditEvents(now);

  const onlyDeletions = buildDetailedAuditAnalytics(events, {
    periodDays: 30,
    categoryFilter: 'exclusoes',
    nowMs: now,
  });
  assert.equal(onlyDeletions.summary.totalCritical, 3);
  assert.equal(onlyDeletions.criticalEvents.every((e) => e.category === 'exclusoes'), true);

  const onlyCarla = buildDetailedAuditAnalytics(events, {
    periodDays: 30,
    userFilter: 'Carla Mendes (Financeiro)',
    nowMs: now,
  });
  assert.equal(onlyCarla.byUser.length, 1);
  assert.equal(onlyCarla.byUser[0].alteracoes_contratos, 1);
  assert.equal(onlyCarla.byUser[0].financeiro_sensivel, 1);

  const csv = buildDetailedAuditCsv(onlyDeletions.criticalEvents);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.match(csv, /Exclusões/);
});
