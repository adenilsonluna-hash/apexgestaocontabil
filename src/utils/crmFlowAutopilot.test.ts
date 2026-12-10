import assert from 'node:assert/strict';
import test from 'node:test';
import type { CrmLeadFlow } from '../types/crmApex';
import {
  autoOptimizeFlowComplete,
  buildQuickAutoFlowRecipe,
  getAutoSimulatorScriptForFlow,
  QUICK_AUTO_FLOW_RECIPES,
  repairFlowConnections,
} from './crmFlowAutopilot';
import { evaluateIncomingMessageWithFlows } from './crmFlowEngine';
import { validateFlowForPublishing } from './crmFlowStudioLogic';

test('repairFlowConnections clears broken nextStepId and menu links and restores missing trigger keywords', () => {
  const brokenFlow: CrmLeadFlow = {
    id: 'flow-broken',
    name: '',
    nicheId: 'contabilidade',
    description: '',
    enabled: false,
    triggerType: 'palavras_chave',
    triggerKeywords: [],
    matchMode: 'any',
    agentId: 'ai-sdr',
    autoCreateDeal: false,
    initialStageId: 'st-novo',
    executionCount: 0,
    qualifiedCount: 0,
    updatedAtIso: '2026-11-28T12:00:00.000Z',
    steps: [
      {
        id: 's1',
        type: 'mensagem',
        title: 'Boas-vindas',
        message: '',
        nextStepId: 'deleted-step-999',
      },
      {
        id: 's2',
        type: 'menu_opcoes',
        title: 'Menu',
        message: 'Escolha:',
        options: [
          {
            id: 'opt-1',
            key: '1',
            label: 'Orçamento',
            keywords: [],
            replyText: 'Ok',
            nextStepId: 'missing-step',
          },
        ],
      },
    ],
  };

  const { repairedFlow, fixesApplied } = repairFlowConnections(brokenFlow);
  assert.ok(fixesApplied.length >= 2);
  assert.equal(repairedFlow.triggerType, 'qualquer_mensagem');
  assert.equal(repairedFlow.steps[0].nextStepId, undefined);
  assert.ok((repairedFlow.steps[0].message || '').length > 10);
  assert.equal(repairedFlow.steps[1].options?.[0].nextStepId, undefined);
});

test('autoOptimizeFlowComplete brings a bare draft flow to 100% readiness and unique step IDs in 1 click', () => {
  const bareFlow: CrmLeadFlow = {
    id: 'flow-bare',
    name: 'Fluxo Simples',
    nicheId: 'cartonagem_papelaria',
    description: '',
    enabled: false,
    triggerType: 'qualquer_mensagem',
    triggerKeywords: [],
    matchMode: 'any',
    agentId: 'ai-sdr',
    autoCreateDeal: false,
    initialStageId: 'st-novo',
    executionCount: 0,
    qualifiedCount: 0,
    updatedAtIso: '2026-11-28T12:00:00.000Z',
    steps: [
      {
        id: 's-welcome',
        type: 'mensagem',
        title: 'Olá',
        message: 'Oi! Tudo bem?',
      },
    ],
  };

  const res = autoOptimizeFlowComplete(bareFlow, {
    businessName: 'Ateliê Papel Real',
  });

  assert.equal(res.canPublishAfter, true);
  assert.equal(res.readinessAfter, 100);
  assert.ok(res.readinessAfter > res.readinessBefore);
  assert.ok(res.appliedChanges.length >= 4);
  assert.equal(res.nextFlow.autoCreateDeal, true);
  assert.ok(res.nextFlow.timing);
  assert.ok(res.nextFlow.humanization);
  assert.ok(res.nextFlow.followUps?.some((f) => f.enabled));
  assert.ok(res.nextFlow.knowledgeItems?.some((k) => k.active));
  const stepIds = res.nextFlow.steps.map((s) => s.id);
  assert.equal(new Set(stepIds).size, stepIds.length, 'Optimized step IDs must all be unique');
});

test('buildQuickAutoFlowRecipe produces valid 100%-ready active flows with strictly unique IDs for all 3 recipes', () => {
  for (const meta of QUICK_AUTO_FLOW_RECIPES) {
    const flow = buildQuickAutoFlowRecipe(meta.id, {
      nicheId: 'advocacia',
      subniche: 'Direito Trabalhista',
      businessName: 'Silva & Associados',
      agentId: 'ai-sdr',
    });

    const validation = validateFlowForPublishing(flow);
    assert.equal(flow.enabled, true);
    assert.equal(flow.publishStatus, 'publicado');
    assert.equal(validation.canPublish, true, `Recipe ${meta.id} must be publishable`);
    assert.equal(validation.readinessScore, 100, `Recipe ${meta.id} must reach 100% readiness`);
    assert.ok(flow.steps.length >= 4);

    const stepIds = flow.steps.map((s) => s.id);
    assert.equal(
      new Set(stepIds).size,
      stepIds.length,
      `Recipe ${meta.id} must generate strictly unique step IDs`,
    );

    const optionIds = flow.steps.flatMap((s) => (s.options || []).map((o) => o.id));
    assert.equal(
      new Set(optionIds).size,
      optionIds.length,
      `Recipe ${meta.id} must generate strictly unique option IDs`,
    );
  }
});

test('getAutoSimulatorScriptForFlow drives a full multi-turn traversal across all recipe steps', () => {
  const flow = buildQuickAutoFlowRecipe('agendamento', {
    nicheId: 'saude_estetica',
    businessName: 'Clínica Vida Plena',
    agentId: 'ai-sdr',
  });

  const script = getAutoSimulatorScriptForFlow(flow, ['Quero agendar uma avaliação']);
  assert.equal(script[0], 'Quero agendar uma avaliação');
  assert.equal(script[1], '1');
  assert.ok(script[2].toLowerCase().includes('quinta'));

  let session = null;
  const visited = new Set<string>();
  let qualified = false;
  let aiInvoked = false;
  let handoffTriggered = false;
  for (const turnText of script) {
    const res = evaluateIncomingMessageWithFlows({
      messageText: turnText,
      flows: [flow],
      existingSession: session,
      contactName: 'Mariana Costa',
      businessName: 'Clínica Vida Plena',
      forcedFlowId: flow.id,
    });
    assert.equal(res.matched, true);
    for (const id of res.visitedStepIds) visited.add(id);
    if (res.qualified) qualified = true;
    if (res.aiStepToInvoke) aiInvoked = true;
    if (res.handoffTriggered) handoffTriggered = true;
    session = res.nextSession;
    if (!session) break;
  }

  assert.ok(visited.size >= 4, `Expected >= 4 visited steps, got ${visited.size}`);
  assert.equal(qualified, true, 'Auto-script must qualify and move lead in Kanban');
  assert.equal(aiInvoked, true, 'Auto-script must reach the AI response step');
  assert.equal(handoffTriggered, true, 'Auto-script must trigger human handoff');
});
