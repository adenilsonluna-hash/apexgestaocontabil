import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSimulationSummaryMetrics,
  computeVisualNodeStates,
  simulateFlowTurn,
} from './crmFlowSimulator';
import { getNichePreset } from './crmNiches';
import { CRM_FLOW_TEMPLATES } from './crmFlowTemplates';
import type { CrmLeadFlow } from '../types/crmApex';

test('simulateFlowTurn traces full multi-turn path with trigger, menu branch, data collection, Kanban, and handoff', () => {
  const clinicFlow = getNichePreset('saude_estetica').buildFlagshipFlow(
    'ai-sdr',
    '2026-11-27T12:00:00.000Z',
  );

  // Turn 1: Initial greeting passes Trigger -> stops waiting at Menu step
  const turn1 = simulateFlowTurn({
    messageText: 'Olá, quero agendar uma avaliação',
    flow: clinicFlow,
    contactName: 'Juliana Mendes',
    businessName: 'Clínica Vida',
    nicheLabel: 'Saúde & Estética',
    nowIso: '2026-11-27T14:00:00.000Z',
    turnNumber: 1,
    stageNameLookup: (id) => (id === 'st-novo' ? 'Novo Lead' : id),
  });

  assert.equal(turn1.matched, true);
  assert.equal(turn1.triggerEvaluation.status, 'matched');
  assert.equal(turn1.hops.length, 2);
  assert.equal(turn1.hops[0].nodeId, 'trigger');
  assert.equal(turn1.hops[0].status, 'passed');
  assert.equal(turn1.hops[1].nodeId, clinicFlow.steps[0].id);
  assert.equal(turn1.hops[1].status, 'waiting');
  assert.deepEqual(turn1.traversedEdges, [['trigger', clinicFlow.steps[0].id]]);

  // Turn 2: Lead picks option "1" -> highlights matched option & advances to Coleta step
  const turn2 = simulateFlowTurn({
    messageText: '1',
    flow: clinicFlow,
    existingSession: turn1.evaluation.nextSession,
    contactName: 'Juliana Mendes',
    businessName: 'Clínica Vida',
    nowIso: '2026-11-27T14:01:00.000Z',
    turnNumber: 2,
    stageNameLookup: (id) => (id === 'st-atendimento' ? 'Em Atendimento' : id),
  });

  assert.equal(turn2.matched, true);
  assert.equal(turn2.triggerEvaluation.status, 'resumed');
  assert.equal(turn2.matchedOptionIds.length, 1);
  assert.equal(turn2.hops[0].nodeId, clinicFlow.steps[0].id);
  assert.equal(turn2.hops[0].matchedOptionKey, '1');
  assert.equal(turn2.hops[1].nodeId, clinicFlow.steps[1].id);
  assert.equal(turn2.hops[1].status, 'waiting');
  assert.deepEqual(turn2.traversedEdges, [[clinicFlow.steps[0].id, clinicFlow.steps[1].id]]);

  // Turn 3: Lead answers question -> traverses Coleta -> Ação CRM -> Transferir Humano
  const turn3 = simulateFlowTurn({
    messageText: 'Limpeza de pele, período da manhã',
    flow: clinicFlow,
    existingSession: turn2.evaluation.nextSession,
    contactName: 'Juliana Mendes',
    businessName: 'Clínica Vida',
    nowIso: '2026-11-27T14:02:00.000Z',
    turnNumber: 3,
    stageNameLookup: (id) => (id === 'st-proposta' ? 'Proposta' : id),
  });

  assert.equal(turn3.matched, true);
  assert.equal(turn3.hops.length, 3);
  assert.equal(turn3.hops[0].nodeType, 'coleta_dados');
  assert.equal(turn3.hops[1].nodeType, 'acao_crm');
  assert.equal(turn3.hops[2].nodeType, 'transferir_humano');
  assert.equal(turn3.hops[2].status, 'handoff');

  // Verify visual state calculation across the entire revealed trace
  const allHops = [...turn1.hops, ...turn2.hops, ...turn3.hops];
  const visualFinal = computeVisualNodeStates({
    flow: clinicFlow,
    revealedHops: allHops,
    isAnimatingPlayback: false,
    activeSession: turn3.evaluation.nextSession,
  });

  assert.equal(visualFinal['trigger'].status, 'visited');
  assert.equal(visualFinal[clinicFlow.steps[0].id].status, 'visited');
  assert.equal(
    visualFinal[clinicFlow.steps[0].id].matchedOptionId,
    clinicFlow.steps[0].options?.[0].id,
  );
  assert.equal(visualFinal[clinicFlow.steps[1].id].status, 'visited');
  assert.equal(visualFinal[clinicFlow.steps[2].id].status, 'visited');
  // steps[3] is the alternate AI branch (Option 2), so Option 1 correctly jumps over it!
  assert.equal(visualFinal[clinicFlow.steps[3].id].status, 'idle');
  assert.equal(visualFinal[clinicFlow.steps[4].id].status, 'handoff');
  assert.equal(visualFinal[clinicFlow.steps[4].id].isCurrentFocus, true);
  assert.equal(turn3.hops[1].isJump, true);

  const metrics = buildSimulationSummaryMetrics({
    flow: clinicFlow,
    revealedHops: allHops,
    activeSession: null,
    collectedData: {
      ...turn2.evaluation.collectedUpdates,
      ...turn3.evaluation.collectedUpdates,
    },
    lastStageId: turn3.evaluation.crmStageChange?.stageId,
    handoffDepartment: turn3.evaluation.handoffDepartment,
    isAnimatingPlayback: false,
  });

  assert.equal(metrics.visitedStepCount, 4);
  assert.equal(metrics.totalStepCount, 5);
  assert.equal(metrics.coveragePercent, 80);
  assert.ok(metrics.currentStatusLabel.includes('Transferido'));
});

test('simulateFlowTurn blocks at Trigger node when keyword trigger does not match, and passes when keyword matches', () => {
  const baseFlow = getNichePreset('contabilidade').buildFlagshipFlow(
    'ai-sdr',
    '2026-11-27T12:00:00.000Z',
  );
  const kwFlow: CrmLeadFlow = {
    ...baseFlow,
    triggerType: 'palavras_chave',
    triggerKeywords: ['boleto', 'imposto', 'abrir empresa'],
    matchMode: 'any',
  };

  // Non-matching message -> blocked at trigger
  const blocked = simulateFlowTurn({
    messageText: 'Bom dia, tudo bem?',
    flow: kwFlow,
    contactName: 'Rafael',
    businessName: 'Apex Contábil',
    respectTriggerRules: true,
  });

  assert.equal(blocked.matched, false);
  assert.equal(blocked.triggerEvaluation.status, 'not_matched');
  assert.equal(blocked.hops.length, 1);
  assert.equal(blocked.hops[0].nodeId, 'trigger');
  assert.equal(blocked.hops[0].status, 'blocked');

  const blockedStates = computeVisualNodeStates({
    flow: kwFlow,
    revealedHops: blocked.hops,
    isAnimatingPlayback: false,
    activeSession: null,
  });
  assert.equal(blockedStates['trigger'].status, 'blocked');
  assert.equal(blockedStates[kwFlow.steps[0].id].status, 'idle');

  // Matching keyword message -> passes trigger & records matchedKeyword
  const matched = simulateFlowTurn({
    messageText: 'Preciso de ajuda para calcular meu imposto mensal',
    flow: kwFlow,
    contactName: 'Rafael',
    businessName: 'Apex Contábil',
    respectTriggerRules: true,
  });

  assert.equal(matched.matched, true);
  assert.equal(matched.triggerEvaluation.status, 'matched');
  assert.equal(matched.triggerEvaluation.matchedKeyword, 'imposto');
  assert.ok(matched.hops.length >= 2);
});

test('simulateFlowTurn respects business hours vs after-hours clock for fora_horario flows', () => {
  const afterHoursTpl = CRM_FLOW_TEMPLATES.find((t) => t.category === 'plantao');
  assert.ok(afterHoursTpl, 'Expected a plantao (fora_horario) template in catalog');

  const builtAfterHours = afterHoursTpl!.buildFlow('ai-sdr', '2026-11-27T12:00:00.000Z');
  assert.equal(builtAfterHours.triggerType, 'fora_horario');

  const afterHoursFlow: CrmLeadFlow = {
    ...builtAfterHours,
    enabled: false, // Even paused drafts can be simulated!
  };

  // Weekday at 14:00 local -> blocked
  const daytimeDate = new Date(2026, 10, 27, 14, 0, 0).toISOString(); // Friday 14:00 local
  const blockedDay = simulateFlowTurn({
    messageText: 'Olá, alguém online?',
    flow: afterHoursFlow,
    contactName: 'Marina',
    businessName: 'Escritório Silva',
    nowIso: daytimeDate,
    respectTriggerRules: true,
  });
  assert.equal(blockedDay.matched, false);
  assert.equal(blockedDay.triggerEvaluation.status, 'not_matched');
  assert.equal(blockedDay.triggerEvaluation.flowPausedWarning, true);

  // Weekday at 21:30 local -> matched!
  const nightDate = new Date(2026, 10, 27, 21, 30, 0).toISOString(); // Friday 21:30 local
  const matchedNight = simulateFlowTurn({
    messageText: 'Olá, alguém online?',
    flow: afterHoursFlow,
    contactName: 'Marina',
    businessName: 'Escritório Silva',
    nowIso: nightDate,
    respectTriggerRules: true,
  });
  assert.equal(matchedNight.matched, true);
  assert.equal(matchedNight.triggerEvaluation.status, 'matched');
  assert.ok(matchedNight.hops.length >= 2);
});

test('computeVisualNodeStates highlights active hop during step-by-step playback animation', () => {
  const flow = getNichePreset('imobiliaria').buildFlagshipFlow(
    'ai-sdr',
    '2026-11-27T12:00:00.000Z',
  );
  const turn1 = simulateFlowTurn({
    messageText: 'Quero comprar um apartamento',
    flow,
    contactName: 'Diego',
    businessName: 'Horizonte Imóveis',
  });

  // Mid-playback at hop 0 (only trigger revealed so far)
  const midPlayback = computeVisualNodeStates({
    flow,
    revealedHops: turn1.hops.slice(0, 1),
    isAnimatingPlayback: true,
    activeSession: null,
  });
  assert.equal(midPlayback['trigger'].status, 'active');
  assert.equal(midPlayback['trigger'].isCurrentFocus, true);
  assert.equal(midPlayback[flow.steps[0].id].status, 'idle');

  // Playback completed (trigger + menu revealed)
  const donePlayback = computeVisualNodeStates({
    flow,
    revealedHops: turn1.hops,
    isAnimatingPlayback: false,
    activeSession: turn1.evaluation.nextSession,
  });
  assert.equal(donePlayback['trigger'].status, 'visited');
  assert.equal(donePlayback[flow.steps[0].id].status, 'waiting');
  assert.equal(donePlayback[flow.steps[0].id].isCurrentFocus, true);
});
