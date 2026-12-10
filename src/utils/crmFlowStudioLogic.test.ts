import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CrmLeadFlow } from '../types/crmApex';
import {
  analyzeFlowForOptimization,
  applyOptimizationSuggestion,
  compileFlowKnowledgeForPrompt,
  computeFlowCommercialResults,
  computeFlowOptimizationScore,
  duplicateFlowStep,
  getSmartTimingForNiche,
  validateFlowForPublishing,
} from './crmFlowStudioLogic';

function makeFlow(overrides: Partial<CrmLeadFlow> = {}): CrmLeadFlow {
  return {
    id: 'flow-test',
    name: 'Fluxo de Vendas Cartonagem',
    nicheId: 'cartonagem_papelaria',
    subniche: 'Cartonagem de Luxo & Caixas Rígidas',
    description: 'Fluxo de teste',
    enabled: true,
    triggerType: 'qualquer_mensagem',
    triggerKeywords: [],
    matchMode: 'any',
    agentId: 'ai-sdr',
    autoCreateDeal: true,
    initialStageId: 'st-novo',
    executionCount: 20,
    qualifiedCount: 12,
    updatedAtIso: '2026-11-27T12:00:00.000Z',
    steps: [
      {
        id: 'st-1',
        type: 'mensagem',
        title: 'Boas-vindas',
        message: 'Olá {{primeiro_nome}}!',
      },
    ],
    ...overrides,
  };
}

describe('crmFlowStudioLogic', () => {
  it('duplicates a step immediately after the source with unique IDs across all options', () => {
    const flow = makeFlow({
      steps: [
        {
          id: 'st-1',
          type: 'menu_opcoes',
          title: 'Triagem',
          message: 'Escolha',
          options: [
            { id: 'opt-1', key: '1', label: 'Orçamento', keywords: ['preço'] },
            { id: 'opt-2', key: '2', label: 'Catálogo', keywords: ['catalogo'] },
            { id: 'opt-3', key: '3', label: 'Humano', keywords: ['humano'] },
          ],
        },
        { id: 'st-2', type: 'transferir_humano', title: 'Humano', message: 'Aguarde' },
      ],
    });

    const res = duplicateFlowStep(flow.steps, 'st-1');
    assert.equal(res.steps.length, 3);
    assert.ok(res.duplicatedStep);
    assert.notEqual(res.duplicatedStep.id, 'st-1');
    assert.equal(res.steps[1].id, res.duplicatedStep.id);
    assert.equal(res.steps[1].title, 'Triagem (Cópia)');
    const dupOptionIds = (res.steps[1].options || []).map((o) => o.id);
    assert.equal(new Set(dupOptionIds).size, 3);
    assert.ok(!dupOptionIds.includes('opt-1'));
  });

  it('validates flow structural integrity and blocks publishing on broken links or empty steps', () => {
    const brokenFlow = makeFlow({
      name: '',
      triggerType: 'palavras_chave',
      triggerKeywords: [],
      steps: [
        {
          id: 'st-1',
          type: 'condicao',
          title: 'Verificar orçamento',
          conditionField: '',
          trueNextStepId: 'non-existent-step',
        },
      ],
    });

    const validation = validateFlowForPublishing(brokenFlow, ['st-novo', 'st-proposta']);
    assert.equal(validation.canPublish, false);
    assert.ok(validation.errors.length >= 3);

    const healthyFlow = makeFlow({
      steps: [
        { id: 'st-1', type: 'coleta_dados', title: 'Qualificação', message: 'Qual produto?', collectFieldKey: 'prod' },
        { id: 'st-2', type: 'transferir_humano', title: 'Consultor', message: 'Encaminhando!' },
      ],
    });
    const okValidation = validateFlowForPublishing(healthyFlow, ['st-novo', 'st-proposta']);
    assert.equal(okValidation.canPublish, true);
    assert.equal(okValidation.errors.length, 0);
  });

  it('analyzes missing conversion elements, scores them, and applies 1-click optimizations cleanly', () => {
    const minimalFlow = makeFlow();
    const suggestions = analyzeFlowForOptimization(minimalFlow);
    const initialScore = computeFlowOptimizationScore(suggestions);
    assert.ok(initialScore < 80);
    assert.ok(suggestions.some((s) => s.actionType === 'add_qualification_step'));
    assert.ok(suggestions.some((s) => s.actionType === 'add_objection_ai_step'));
    assert.ok(suggestions.some((s) => s.actionType === 'enable_default_followups'));

    let improved = minimalFlow;
    for (const s of suggestions) {
      improved = applyOptimizationSuggestion(improved, s);
    }

    const remaining = analyzeFlowForOptimization(improved);
    assert.equal(remaining.length, 0);
    assert.equal(computeFlowOptimizationScore(remaining), 100);
    assert.ok(improved.steps.some((s) => s.type === 'coleta_dados'));
    assert.ok(improved.steps.some((s) => s.type === 'resposta_ia'));
    assert.ok(improved.steps.some((s) => s.type === 'midia'));
    assert.ok(improved.steps.some((s) => s.type === 'transferir_humano'));
    assert.ok((improved.followUps || []).some((f) => f.enabled));
    assert.ok(improved.timing);
  });

  it('computes niche-aware smart timing, knowledge prompt guardrails, and commercial results', () => {
    const fastTiming = getSmartTimingForNiche('alimentacao_gastronomia', 'Delivery');
    const customTiming = getSmartTimingForNiche('cartonagem_papelaria', 'Caixas Rígidas');
    assert.ok(fastTiming.replyDelaySeconds < customTiming.replyDelaySeconds);

    const kbPrompt = compileFlowKnowledgeForPrompt(
      [
        {
          id: 'k1',
          category: 'produto',
          title: 'Caixa Rígida 20x20',
          details: 'Papelão 2mm com laço de cetim',
          priceText: 'R$ 38,00/un (mín. 10 un)',
          turnaroundText: '10 dias úteis',
          active: true,
        },
      ],
      true,
    );
    assert.ok(kbPrompt.includes('Caixa Rígida 20x20'));
    assert.ok(kbPrompt.includes('Nunca invente valores'));

    const flow = makeFlow({ executionCount: 25, qualifiedCount: 15, salesCount: 6 });
    const results = computeFlowCommercialResults({
      flow,
      allFlows: [flow],
      deals: [
        {
          id: 'd1',
          contactId: 'c1',
          stageId: 'st-ganho',
          title: 'Pedido Caixas',
          value: 2400,
          ownerName: 'Ana',
          updatedAtIso: '2026-11-27T12:00:00.000Z',
        },
      ],
      flowSessions: {},
      scope: 'selected',
    });
    assert.equal(results.totalLeads, 25);
    assert.equal(results.qualifiedLeads, 15);
    assert.equal(results.wonSalesCount, 6);
    assert.equal(results.wonSalesValue, 2400);
    assert.equal(results.abandonedLeads, 10);
    assert.equal(results.conversionPct, 60);
  });
});
