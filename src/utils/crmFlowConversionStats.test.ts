import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFlowConversionMetrics,
  formatConversionPercentPtBr,
  getFinalAttendanceStepLabels,
} from './crmFlowConversionStats';
import { getNichePreset } from './crmNiches';
import type { CrmFlowSessionState, CrmLeadFlow } from '../types/crmApex';

const NOW = '2026-11-27T13:00:00.000Z';

test('computeFlowConversionMetrics calculates selected flow started vs completed accurately', () => {
  const flow = getNichePreset('contabilidade').buildFlagshipFlow('ai-sdr', NOW);
  // Seeded flagship flow has executionCount: 14, qualifiedCount: 9
  const sessions: Record<string, CrmFlowSessionState> = {
    '5511999991111': {
      flowId: flow.id,
      currentStepId: flow.steps[0].id,
      waitingFor: 'menu',
      collectedData: {},
      startedAtIso: NOW,
      updatedAtIso: NOW,
    },
    '5511999992222': {
      flowId: flow.id,
      currentStepId: flow.steps[1].id,
      waitingFor: 'input',
      collectedData: {},
      startedAtIso: NOW,
      updatedAtIso: NOW,
    },
  };

  const metrics = computeFlowConversionMetrics({
    flows: [flow],
    selectedFlowId: flow.id,
    flowSessions: sessions,
    scope: 'selected',
  });

  assert.equal(metrics.startedLeads, 14);
  assert.equal(metrics.completedLeads, 9);
  assert.equal(metrics.inProgressLeads, 2);
  assert.equal(metrics.dropoffLeads, 3);
  assert.equal(metrics.conversionRatePct, 64.3);
  assert.equal(formatConversionPercentPtBr(metrics.conversionRatePct), '64,3%');
  assert.equal(metrics.performanceTier, 'alta');
  assert.ok(metrics.finalStageLabels.length >= 1);
});

test('computeFlowConversionMetrics aggregates across all flows when scope is all', () => {
  const f1: CrmLeadFlow = {
    ...getNichePreset('contabilidade').buildFlagshipFlow('ai-sdr', NOW),
    id: 'flow-a',
    executionCount: 20,
    qualifiedCount: 8,
  };
  const f2: CrmLeadFlow = {
    ...getNichePreset('advocacia').buildFlagshipFlow('ai-sdr', NOW),
    id: 'flow-b',
    enabled: false,
    executionCount: 10,
    qualifiedCount: 4,
  };

  const allMetrics = computeFlowConversionMetrics({
    flows: [f1, f2],
    selectedFlowId: 'flow-a',
    scope: 'all',
  });

  assert.equal(allMetrics.flowCount, 2);
  assert.equal(allMetrics.activeFlowCount, 1);
  assert.equal(allMetrics.startedLeads, 30);
  assert.equal(allMetrics.completedLeads, 12);
  assert.equal(allMetrics.conversionRatePct, 40);
  assert.equal(allMetrics.performanceTier, 'moderada');
  assert.equal(allMetrics.perFlowBreakdown.length, 2);
});

test('computeFlowConversionMetrics handles zero executions without NaN and clamps invalid counts', () => {
  const zeroFlow: CrmLeadFlow = {
    ...getNichePreset('imobiliaria').buildFlagshipFlow('ai-sdr', NOW),
    id: 'flow-zero',
    executionCount: 0,
    qualifiedCount: 0,
  };

  const zeroMetrics = computeFlowConversionMetrics({
    flows: [zeroFlow],
    selectedFlowId: zeroFlow.id,
    scope: 'selected',
  });

  assert.equal(zeroMetrics.startedLeads, 0);
  assert.equal(zeroMetrics.completedLeads, 0);
  assert.equal(zeroMetrics.conversionRatePct, 0);
  assert.equal(zeroMetrics.performanceTier, 'sem_dados');
  assert.equal(formatConversionPercentPtBr(zeroMetrics.conversionRatePct), '0,0%');

  const corruptedFlow: CrmLeadFlow = {
    ...zeroFlow,
    id: 'flow-corrupt',
    executionCount: 3,
    qualifiedCount: 7,
  };
  const clamped = computeFlowConversionMetrics({
    flows: [corruptedFlow],
    selectedFlowId: corruptedFlow.id,
    scope: 'selected',
  });
  assert.equal(clamped.startedLeads, 7);
  assert.equal(clamped.completedLeads, 7);
  assert.equal(clamped.conversionRatePct, 100);
});

test('getFinalAttendanceStepLabels returns final stage names or falls back to terminal step', () => {
  const flow = getNichePreset('contabilidade').buildFlagshipFlow('ai-sdr', NOW);
  const labels = getFinalAttendanceStepLabels(flow);
  assert.ok(labels.length > 0);
  assert.ok(labels.some((l) => /kanban|especialista|ia|transfer/i.test(l)));

  const messageOnlyFlow: CrmLeadFlow = {
    ...flow,
    steps: [
      { id: 's1', type: 'mensagem', title: 'Saudação Inicial', message: 'Oi' },
      { id: 's2', type: 'mensagem', title: 'Encerramento Final', message: 'Até logo' },
    ],
  };
  assert.deepEqual(getFinalAttendanceStepLabels(messageOnlyFlow), ['Encerramento Final']);
});
