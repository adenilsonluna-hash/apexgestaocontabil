import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClientHealthMetrics,
  buildClientSatisfactionSummary,
  calculateMarginAndBreakEven,
  ENTREPRENEUR_QUIZ_QUESTIONS,
  getGreetingByHour,
} from './clientEngagement';
import { createSeededState } from './finance';

test('getGreetingByHour returns appropriate pt-BR greeting across day periods', () => {
  assert.equal(getGreetingByHour(9), 'Bom dia');
  assert.equal(getGreetingByHour(14), 'Boa tarde');
  assert.equal(getGreetingByHour(21), 'Boa noite');
});

test('calculateMarginAndBreakEven computes ideal price, unit profit, markup, and break-even accurately', () => {
  const res = calculateMarginAndBreakEven(60, 40, 4000);
  // 60 / (1 - 0.4) = 100; unit profit = 40; breakEvenUnits = 4000 / 40 = 100; revenue = 10000
  assert.equal(res.sellingPrice, 100);
  assert.equal(res.unitProfit, 40);
  assert.equal(res.markupPct, 66.67);
  assert.equal(res.breakEvenUnits, 100);
  assert.equal(res.breakEvenRevenue, 10000);
});

test('buildClientHealthMetrics evaluates milestones and reflects emitRec/emitOrc assignment', () => {
  const state = createSeededState();
  const modelo = state.c.find((c) => c.id === 'modelo-c1')!;
  const before = buildClientHealthMetrics(modelo, state, '2026-05-15');
  assert.equal(before.milestones.find((m) => m.id === 'emissor-digital')?.achieved, false);

  const updatedClient = {
    ...modelo,
    pt: {
      on: true,
      p: { ...state.config.padrao, emitRec: true, emitOrc: true },
    },
  };
  const after = buildClientHealthMetrics(updatedClient, state, '2026-05-15');
  assert.equal(after.milestones.find((m) => m.id === 'emissor-digital')?.achieved, true);
  assert.ok(after.score >= 0 && after.score <= 100);
});

test('buildClientSatisfactionSummary averages client ratings and quiz has valid options', () => {
  const summary = buildClientSatisfactionSummary(
    [
      { id: '1', cli: 'c1', nota: 5, categoria: 'atendimento', comentario: 'Ótimo', criadoEm: 200 },
      { id: '2', cli: 'c1', nota: 4, categoria: 'sistema', criadoEm: 100 },
      { id: '3', cli: 'c2', nota: 2, categoria: 'geral', criadoEm: 300 },
    ],
    'c1',
  );
  assert.equal(summary.total, 2);
  assert.equal(summary.average, 4.5);
  assert.equal(summary.latest?.id, '1');
  assert.ok(ENTREPRENEUR_QUIZ_QUESTIONS.length >= 5);
  for (const q of ENTREPRENEUR_QUIZ_QUESTIONS) {
    assert.ok(q.correctIndex >= 0 && q.correctIndex < q.options.length);
  }
});
