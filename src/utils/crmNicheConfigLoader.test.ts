import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialCrmApexState } from './crmApexEngine';
import { CRM_NICHE_PRESETS } from './crmNiches';
import {
  applyNicheConfigurationToCrmState,
  getNicheKnowledgeBaseDocuments,
  getSuggestedFlowsForNiche,
  installSuggestedNicheFlow,
  NICHE_KB_DOC_PREFIX,
} from './crmNicheConfigLoader';
import { normalizeGeneratedAiFlowResponse } from './crmFlowAiNormalizer';

describe('crmNicheConfigLoader', () => {
  it('provides rich knowledge base documents and optimized flow suggestions for every niche including Advocacia', () => {
    const advDocs = getNicheKnowledgeBaseDocuments('advocacia', 'Silva & Associados');
    assert.ok(advDocs.length >= 3);
    assert.ok(advDocs.some((d) => /OAB|Jurídic/i.test(d.title + d.content)));

    const advFlows = getSuggestedFlowsForNiche('advocacia');
    assert.ok(advFlows.length >= 2);
    assert.ok(advFlows.some((f) => /Triagem Jurídica/i.test(f.title)));

    // Verify all 16 niches return at least 2 KB docs and at least 1 optimized flow suggestion
    for (const preset of CRM_NICHE_PRESETS) {
      const docs = getNicheKnowledgeBaseDocuments(preset.id, 'Empresa Teste');
      const flows = getSuggestedFlowsForNiche(preset.id);
      assert.ok(docs.length >= 2, `Expected KB docs for ${preset.id}`);
      assert.ok(flows.length >= 1, `Expected suggested flows for ${preset.id}`);
    }
  });

  it('auto-loads niche knowledge base into AI agent while preserving user-authored custom documents', () => {
    const initial = createInitialCrmApexState();
    const customDoc = {
      id: 'custom-user-doc-1',
      title: 'Tabela Interna Exclusiva',
      category: 'Planos & Preços' as const,
      content: 'Condições internas personalizadas do escritório.',
      enabled: true,
      updatedAtIso: '2026-11-27T12:00:00.000Z',
    };
    initial.aiAgents[0].knowledgeDocuments = [customDoc];

    const resAdv = applyNicheConfigurationToCrmState(initial, 'advocacia', {
      businessName: 'Advocacia Modelo',
    });

    assert.equal(resAdv.nextState.businessProfile?.nicheId, 'advocacia');
    assert.ok(resAdv.loadedDocuments.length >= 3);
    const agentDocsAdv = resAdv.nextState.aiAgents[0].knowledgeDocuments || [];
    assert.ok(agentDocsAdv.some((d) => d.id === 'custom-user-doc-1'));
    assert.ok(agentDocsAdv.some((d) => d.id.startsWith(`${NICHE_KB_DOC_PREFIX}advocacia-`)));

    // Switching niche to imobiliaria replaces previous auto-loaded advocacia docs while keeping customDoc
    const resImob = applyNicheConfigurationToCrmState(resAdv.nextState, 'imobiliaria', {
      businessName: 'Imobiliária Modelo',
    });
    const agentDocsImob = resImob.nextState.aiAgents[0].knowledgeDocuments || [];
    assert.ok(agentDocsImob.some((d) => d.id === 'custom-user-doc-1'));
    assert.ok(!agentDocsImob.some((d) => d.id.startsWith(`${NICHE_KB_DOC_PREFIX}advocacia-`)));
    assert.ok(agentDocsImob.some((d) => d.id.startsWith(`${NICHE_KB_DOC_PREFIX}imobiliaria-`)));
  });

  it('installs a suggested niche flow into CRM state enriched with niche knowledge items', () => {
    const initial = createInitialCrmApexState();
    const advFlows = getSuggestedFlowsForNiche('advocacia');
    const chosen = advFlows[0];

    const installed = installSuggestedNicheFlow(initial, chosen, 'advocacia', {
      activateImmediately: true,
    });
    const found = (installed.nextState.flows || []).find(
      (f) => f.id === installed.installedFlowId,
    );
    assert.ok(found);
    assert.equal(found.enabled, true);
    assert.equal(found.nicheId, 'advocacia');
    assert.ok((found.knowledgeItems || []).length >= 2);
    assert.equal(found.strictKnowledgeOnly, true);
  });
});

describe('normalizeGeneratedAiFlowResponse', () => {
  it('normalizes raw Gemini JSON into a valid CrmLeadFlow with collision-free step and option IDs', () => {
    const normalized = normalizeGeneratedAiFlowResponse(
      {
        name: 'Fluxo Contabilidade PME',
        description: 'Captação e diagnóstico contábil para pequenas empresas.',
        triggerType: 'qualquer_mensagem',
        triggerKeywords: ['contabilidade', 'cnpj', 'simples'],
        steps: [
          {
            type: 'menu_opcoes',
            title: 'Boas-vindas PME',
            salesStage: 'acolhimento',
            message: 'Olá {{primeiro_nome}}! Como podemos ajudar sua empresa?',
            options: [
              { key: '1', label: 'Abrir CNPJ', keywords: ['abrir', 'cnpj'] },
              { key: '2', label: 'Trocar de contador', keywords: ['trocar', 'contador'] },
            ],
          },
          {
            type: 'coleta_dados',
            title: 'Qualificação Faturamento',
            salesStage: 'qualificacao',
            message: 'Qual o faturamento mensal estimado?',
            collectFieldKey: 'faturamento',
          },
          {
            type: 'transferir_humano',
            title: 'Especialista Contábil',
            salesStage: 'fechamento',
            handoffDepartment: 'Comercial PME',
            message: 'Encaminhando você agora!',
          },
        ],
        knowledgeItems: [
          {
            category: 'servico',
            title: 'Contabilidade Simples Nacional',
            content: 'Atendimento consultivo mensal completo para PMEs.',
          },
        ],
      },
      {
        nicheId: 'contabilidade',
        businessName: 'APEX Contábil',
        defaultAgentId: 'ai-sdr',
      },
    );

    assert.equal(normalized.name, 'Fluxo Contabilidade PME');
    assert.equal(normalized.steps.length, 3);
    const stepIds = normalized.steps.map((s) => s.id);
    assert.equal(new Set(stepIds).size, 3);
    const optIds = (normalized.steps[0].options || []).map((o) => o.id);
    assert.equal(new Set(optIds).size, 2);
    assert.equal(normalized.knowledgeItems?.[0]?.details, 'Atendimento consultivo mensal completo para PMEs.');
  });
});
