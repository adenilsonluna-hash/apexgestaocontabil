import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRM_FLOW_TEMPLATES,
  filterFlowTemplates,
  importFlowTemplateIntoState,
  summarizeTemplateSteps,
} from './crmFlowTemplates';
import { createInitialCrmApexState } from './crmApexEngine';
import { evaluateIncomingMessageWithFlows } from './crmFlowEngine';

test('CRM_FLOW_TEMPLATES includes Advocacia, Contabilidade, Imobiliária and builds valid flows', () => {
  assert.ok(CRM_FLOW_TEMPLATES.length >= 10);

  const niches = new Set(CRM_FLOW_TEMPLATES.map((t) => t.nicheId));
  assert.ok(niches.has('advocacia'));
  assert.ok(niches.has('contabilidade'));
  assert.ok(niches.has('imobiliaria'));
  assert.ok(niches.has('saude_estetica'));

  for (const tpl of CRM_FLOW_TEMPLATES) {
    const flow = tpl.buildFlow('ai-sdr', '2026-11-27T12:00:00.000Z');
    assert.ok(flow.name.length > 0, `Template ${tpl.id} must have a flow name`);
    assert.ok(flow.steps.length >= 3, `Template ${tpl.id} must have at least 3 steps`);
    const summary = summarizeTemplateSteps(tpl);
    assert.equal(summary.stepCount, flow.steps.length);
  }
});

test('filterFlowTemplates filters accurately by niche, category, and accent-insensitive search', () => {
  const onlyLaw = filterFlowTemplates(CRM_FLOW_TEMPLATES, { nicheId: 'advocacia' });
  assert.ok(onlyLaw.length >= 2);
  assert.ok(onlyLaw.every((t) => t.nicheId === 'advocacia'));

  const byKeyword = filterFlowTemplates(CRM_FLOW_TEMPLATES, { search: 'imobiliaria' });
  assert.ok(byKeyword.length >= 2);
  assert.ok(byKeyword.every((t) => t.nicheId === 'imobiliaria'));

  const byAccentFree = filterFlowTemplates(CRM_FLOW_TEMPLATES, { search: 'juridica' });
  assert.ok(byAccentFree.some((t) => t.id === 'tpl-advocacia-triagem'));

  const byCategory = filterFlowTemplates(CRM_FLOW_TEMPLATES, { category: 'plantao' });
  assert.equal(byCategory.length, 1);
  assert.equal(byCategory[0].id, 'tpl-plantao-fora-horario');
});

test('importFlowTemplateIntoState imports with unique IDs, preserves contacts/deals, and activates cleanly', () => {
  const initial = createInitialCrmApexState();
  const initialContacts = initial.contacts.length;
  const initialDeals = initial.deals.length;

  const res1 = importFlowTemplateIntoState(initial, 'tpl-advocacia-triagem', {
    activateImmediately: true,
    syncBusinessProfile: true,
    businessName: 'Silva & Associados Advocacia',
  });
  assert.ok(res1);
  assert.equal(res1.importedFlow.enabled, true);
  assert.equal(res1.importedFlow.nicheId, 'advocacia');
  assert.equal(res1.nextState.businessProfile?.nicheId, 'advocacia');
  assert.equal(res1.nextState.businessProfile?.businessName, 'Silva & Associados Advocacia');
  assert.equal(res1.nextState.contacts.length, initialContacts);
  assert.equal(res1.nextState.deals.length, initialDeals);

  // Importing the same template a second time must produce distinct flow and step IDs
  const res2 = importFlowTemplateIntoState(res1.nextState, 'tpl-advocacia-triagem', {
    activateImmediately: false,
    customFlowName: 'Triagem Trabalhista VIP',
  });
  assert.ok(res2);
  assert.notEqual(res2.importedFlow.id, res1.importedFlow.id);
  assert.notEqual(res2.importedFlow.steps[0].id, res1.importedFlow.steps[0].id);
  assert.equal(res2.importedFlow.name, 'Triagem Trabalhista VIP');
  assert.equal(res2.importedFlow.enabled, false);

  // Verify the imported flow executes immediately in the deterministic flow engine
  const sim = evaluateIncomingMessageWithFlows({
    messageText: 'Olá, preciso de um advogado trabalhista',
    flows: res1.nextState.flows || [],
    contactName: 'Roberto Alves',
    businessName: 'Silva & Associados Advocacia',
  });
  assert.equal(sim.matched, true);
  assert.equal(sim.flow?.id, res1.importedFlow.id);
  assert.ok(sim.replies[0].includes('Roberto'));
  assert.ok(sim.replies[0].includes('Silva & Associados Advocacia'));
});
