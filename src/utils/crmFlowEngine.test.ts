import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFlowCrmSideEffects,
  createBlankFlow,
  evaluateIncomingMessageWithFlows,
  interpolateFlowText,
  matchMenuOption,
  reorderFlowSteps,
} from './crmFlowEngine';
import { getNichePreset } from './crmNiches';
import { createInitialCrmApexState } from './crmApexEngine';

test('interpolateFlowText replaces lead, company, and collected variables accurately', () => {
  const text = interpolateFlowText(
    'Olá {{primeiro_nome}}! Bem-vindo à {{empresa}} ({{nicho}}). Interesse: {{perfil_imovel}}.',
    {
      contactName: 'Carlos Eduardo Silva',
      businessName: 'Imobiliária Horizonte',
      nicheLabel: 'Imobiliária',
      collectedData: { perfil_imovel: 'Apartamento 3 quartos' },
    },
  );
  assert.equal(
    text,
    'Olá Carlos! Bem-vindo à Imobiliária Horizonte (Imobiliária). Interesse: Apartamento 3 quartos.',
  );
});

test('matchMenuOption matches numbers, option labels, and accent-insensitive keywords', () => {
  const flow = getNichePreset('imobiliaria').buildFlagshipFlow('ai-sdr', '2026-11-27T12:00:00.000Z');
  const menuStep = flow.steps[0];
  assert.equal(matchMenuOption('1', menuStep.options)?.key, '1');
  assert.equal(matchMenuOption('opção 2', menuStep.options)?.key, '2');
  assert.equal(matchMenuOption('Quero alugar uma casa', menuStep.options)?.key, '2');
  assert.equal(matchMenuOption('falar com corretor', menuStep.options)?.key, '3');
  assert.equal(matchMenuOption('banana azul', menuStep.options), null);
});

test('evaluateIncomingMessageWithFlows executes full multi-turn qualification flow and CRM actions', () => {
  const clinicFlow = getNichePreset('saude_estetica').buildFlagshipFlow(
    'ai-sdr',
    '2026-11-27T12:00:00.000Z',
  );

  // Turn 1: Initial greeting triggers menu
  const turn1 = evaluateIncomingMessageWithFlows({
    messageText: 'Oi, quero agendar uma consulta',
    flows: [clinicFlow],
    contactName: 'Juliana Mendes',
    businessName: 'Clínica Vida',
    nicheLabel: 'Saúde & Estética',
    nowIso: '2026-11-27T14:00:00.000Z',
  });

  assert.equal(turn1.matched, true);
  assert.equal(turn1.nextSession?.waitingFor, 'menu');
  assert.ok(turn1.replies[0].includes('Juliana'));
  assert.ok(turn1.replies[0].includes('Clínica Vida'));
  assert.equal(turn1.crmStageChange?.stageId, 'st-novo');

  // Turn 2: Lead picks option "1" -> advances to data collection step
  const turn2 = evaluateIncomingMessageWithFlows({
    messageText: '1',
    flows: [clinicFlow],
    existingSession: turn1.nextSession,
    contactName: 'Juliana Mendes',
    businessName: 'Clínica Vida',
    nowIso: '2026-11-27T14:01:00.000Z',
  });

  assert.equal(turn2.matched, true);
  assert.equal(turn2.nextSession?.waitingFor, 'input');
  assert.equal(turn2.collectedUpdates['opcao_selecionada'], 'Agendar consulta / avaliação');
  assert.equal(turn2.crmStageChange?.stageId, 'st-atendimento');
  assert.ok(turn2.replies.length >= 1);

  // Turn 3: Lead answers qualification question -> triggers CRM Kanban action + handoff
  const turn3 = evaluateIncomingMessageWithFlows({
    messageText: 'Harmonização facial, prefiro período da tarde',
    flows: [clinicFlow],
    existingSession: turn2.nextSession,
    contactName: 'Juliana Mendes',
    businessName: 'Clínica Vida',
    nowIso: '2026-11-27T14:02:00.000Z',
  });

  assert.equal(turn3.matched, true);
  assert.equal(turn3.nextSession, null);
  assert.equal(
    turn3.collectedUpdates['preferencia_agenda'],
    'Harmonização facial, prefiro período da tarde',
  );
  assert.equal(turn3.crmStageChange?.stageId, 'st-proposta');
  assert.equal(turn3.handoffTriggered, true);
  assert.equal(turn3.qualified, true);
});

test('evaluateIncomingMessageWithFlows handles invalid menu choice gracefully and keeps waiting session', () => {
  const flow = getNichePreset('ecommerce_varejo').buildFlagshipFlow(
    'ai-sdr',
    '2026-11-27T12:00:00.000Z',
  );
  const t1 = evaluateIncomingMessageWithFlows({
    messageText: 'Olá',
    flows: [flow],
    contactName: 'Lucas',
    businessName: 'Loja Prime',
  });
  const t2 = evaluateIncomingMessageWithFlows({
    messageText: 'xyz 999',
    flows: [flow],
    existingSession: t1.nextSession,
    contactName: 'Lucas',
    businessName: 'Loja Prime',
  });
  assert.equal(t2.matched, true);
  assert.equal(t2.nextSession?.waitingFor, 'menu');
  assert.ok(t2.replies[0].includes('1, 2, 3'));
});

test('reorderFlowSteps and applyFlowCrmSideEffects update steps, notes, and Kanban deals accurately', () => {
  const blank = createBlankFlow('servicos_agencia');
  const firstId = blank.steps[0].id;
  const secondId = blank.steps[1].id;
  const reordered = reorderFlowSteps(blank.steps, firstId, 'down');
  assert.equal(reordered[0].id, secondId);
  assert.equal(reordered[1].id, firstId);

  const state = createInitialCrmApexState();
  const targetContact = state.contacts[0];
  const updated = applyFlowCrmSideEffects(state, {
    contactId: targetContact.id,
    contactName: targetContact.name,
    stageChange: {
      stageId: 'st-negociacao',
      priority: 'alta',
      serviceTag: 'Fee Mensal (MRR)',
    },
    collectedUpdates: { escopo_b2b: 'Tráfego pago e CRM' },
  });

  const updatedContact = updated.contacts.find((c) => c.id === targetContact.id);
  assert.ok(updatedContact?.notes.includes('Tráfego pago e CRM'));
  const updatedDeal = updated.deals.find(
    (d) => d.contactId === targetContact.id && d.stageId === 'st-negociacao',
  );
  assert.ok(updatedDeal);
});
