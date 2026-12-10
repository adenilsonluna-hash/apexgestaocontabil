import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyNichePackToCrmState,
  CRM_NICHE_PRESETS,
  getNichePreset,
} from './crmNiches';
import { createInitialCrmApexState } from './crmApexEngine';

test('CRM_NICHE_PRESETS provides complete multi-niche presets with rules, flows, keywords, and tags', () => {
  assert.ok(CRM_NICHE_PRESETS.length >= 9);
  for (const preset of CRM_NICHE_PRESETS) {
    assert.ok(preset.label.length > 3);
    assert.ok(preset.suggestedKeywords.length >= 4);
    assert.ok(preset.simulatorExamples.length >= 2);
    assert.ok(preset.serviceTags.length >= 4);

    const rules = preset.buildAutoResponderRules('ai-sdr', '2026-11-27T12:00:00.000Z');
    assert.ok(rules.length >= 1, `Niche ${preset.id} should have at least 1 default rule`);
    assert.ok(rules[0].keywords.length >= 2);

    const flow = preset.buildFlagshipFlow('ai-sdr', '2026-11-27T12:00:00.000Z');
    assert.equal(flow.nicheId, preset.id);
    assert.ok(flow.steps.length >= 3, `Niche ${preset.id} flow should have at least 3 steps`);
  }
});

test('applyNichePackToCrmState reconfigures profile, system instructions, rules, and flow for Saúde & Estética in 1 click', () => {
  const initial = createInitialCrmApexState();
  const { nextState, installedFlowId } = applyNichePackToCrmState(initial, 'saude_estetica', {
    businessName: 'Clínica Lumina Estética',
    replaceAutoResponderRules: true,
    syncSystemInstructions: true,
    installNicheFlow: true,
    activateInstalledFlow: true,
    nowIso: '2026-11-27T12:00:00.000Z',
  });

  assert.equal(nextState.businessProfile?.nicheId, 'saude_estetica');
  assert.equal(nextState.businessProfile?.businessName, 'Clínica Lumina Estética');
  assert.equal(nextState.aiSystemInstructions?.companyName, 'Clínica Lumina Estética');
  assert.equal(
    nextState.aiSystemInstructions?.companySegment,
    getNichePreset('saude_estetica').segmentLabel,
  );
  assert.ok((nextState.autoResponderRules || []).some((r) => r.keywords.includes('agendar')));
  assert.ok(installedFlowId);
  const installed = (nextState.flows || []).find((f) => f.id === installedFlowId);
  assert.ok(installed);
  assert.equal(installed.enabled, true);
  assert.equal(installed.nicheId, 'saude_estetica');
  // Contacts and deals must be preserved when switching niche
  assert.equal(nextState.contacts.length, initial.contacts.length);
  assert.equal(nextState.deals.length, initial.deals.length);
});

test('applyNichePackToCrmState preserves existing Auto-Responder rules when replaceAutoResponderRules is false', () => {
  const initial = createInitialCrmApexState();
  const prevRuleCount = (initial.autoResponderRules || []).length;
  const { nextState } = applyNichePackToCrmState(initial, 'imobiliaria', {
    replaceAutoResponderRules: false,
    installNicheFlow: true,
  });

  assert.equal(nextState.businessProfile?.nicheId, 'imobiliaria');
  assert.equal((nextState.autoResponderRules || []).length, prevRuleCount);
  assert.ok((nextState.flows || []).some((f) => f.nicheId === 'imobiliaria'));
});
