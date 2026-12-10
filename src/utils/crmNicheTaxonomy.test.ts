import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialCrmApexState,
  normalizeCrmApexState,
} from './crmApexEngine';
import { CRM_NICHE_PRESETS, getSubnichesForNiche } from './crmNiches';
import {
  applyMultiLevelNicheSelectionToCrmState,
  BUSINESS_CONTEXT_DOC_ID,
  CRM_BROAD_CATEGORIES,
  getBroadCategoryForNiche,
} from './crmNicheTaxonomy';

describe('crmNicheTaxonomy (multi-level niche selector & AI business context injection)', () => {
  it('maps every single niche preset to one of the broad categories (Comércio, Serviços, Saúde, Agronegócio)', () => {
    const categoryIds = CRM_BROAD_CATEGORIES.map((c) => c.id);
    assert.ok(categoryIds.includes('comercio'));
    assert.ok(categoryIds.includes('servicos'));
    assert.ok(categoryIds.includes('saude'));
    assert.ok(categoryIds.includes('agro'));

    for (const preset of CRM_NICHE_PRESETS) {
      const cat = getBroadCategoryForNiche(preset.id);
      assert.ok(
        cat.nicheIds.includes(preset.id),
        `Niche ${preset.id} must belong to its resolved broad category`,
      );
      assert.ok(getSubnichesForNiche(preset.id).length >= 2);
    }
  });

  it('injects structured business context metadata into AI knowledge base on category -> niche -> subniche selection while preserving custom docs', () => {
    const initial = createInitialCrmApexState();
    initial.aiAgents[0].knowledgeDocuments = [
      {
        id: 'custom-owner-doc',
        title: 'Política Interna Exclusiva',
        category: 'Política Comercial',
        content: 'Documento próprio do cliente que não deve ser apagado.',
        enabled: true,
        updatedAtIso: '2026-11-27T12:00:00.000Z',
      },
    ];

    const subniches = getSubnichesForNiche('cartonagem_papelaria');
    const chosenSubniche = subniches[1] || subniches[0];

    const res = applyMultiLevelNicheSelectionToCrmState(initial, {
      categoryId: 'comercio',
      nicheId: 'cartonagem_papelaria',
      subniche: chosenSubniche,
      businessName: 'Ateliê Papel Real',
    });

    assert.equal(res.nextState.businessProfile?.nicheId, 'cartonagem_papelaria');
    assert.equal(res.nextState.businessProfile?.subniche, chosenSubniche);

    // Ensure normalizeCrmApexState preserves the chosen subniche across re-renders/persistence
    const normalized = normalizeCrmApexState(res.nextState);
    assert.equal(normalized.businessProfile?.nicheId, 'cartonagem_papelaria');
    assert.equal(normalized.businessProfile?.subniche, chosenSubniche);

    const agentDocs = normalized.aiAgents[0].knowledgeDocuments || [];
    const contextDoc = agentDocs.find((d) => d.id === BUSINESS_CONTEXT_DOC_ID);
    assert.ok(contextDoc, 'Must inject dedicated business context metadata doc');
    assert.equal(contextDoc.enabled, true);
    assert.ok(contextDoc.content.includes('Comércio, Loja & Personalizados'));
    assert.ok(contextDoc.content.includes(chosenSubniche));
    assert.ok(contextDoc.content.includes('Ateliê Papel Real'));

    // User custom doc preserved
    assert.ok(agentDocs.some((d) => d.id === 'custom-owner-doc'));

    // Switching to Saúde -> Saúde & Estética replaces the context doc cleanly (no duplicates)
    const resSaude = applyMultiLevelNicheSelectionToCrmState(res.nextState, {
      categoryId: 'saude',
      nicheId: 'saude_estetica',
      subniche: getSubnichesForNiche('saude_estetica')[0],
      businessName: 'Clínica Vida Plena',
    });
    const saudeDocs = resSaude.nextState.aiAgents[0].knowledgeDocuments || [];
    const contextDocsCount = saudeDocs.filter((d) => d.id === BUSINESS_CONTEXT_DOC_ID).length;
    assert.equal(contextDocsCount, 1);
    assert.ok(
      saudeDocs[0].content.includes('Saúde, Clínicas & Beleza'),
      'Updated context doc should reflect Saúde category',
    );
    assert.ok(saudeDocs.some((d) => d.id === 'custom-owner-doc'));
  });
});
