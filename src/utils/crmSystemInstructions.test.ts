import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileDynamicCompanyContext,
  compileDynamicSystemInstructions,
  createDefaultAiSystemInstructions,
  normalizeAiSystemInstructions,
} from './crmSystemInstructions';
import { buildAutoResponderCopilotPayload } from './crmAutoResponder';
import { createInitialCrmApexState, normalizeCrmApexState } from './crmApexEngine';

test('normalizeAiSystemInstructions returns clean defaults for missing or malformed input', () => {
  const normalized = normalizeAiSystemInstructions(null);
  assert.equal(normalized.enabled, true);
  assert.equal(normalized.applyToAutoResponder, true);
  assert.equal(normalized.toneOfVoice, 'consultivo_executivo');
  assert.ok(normalized.companyContext.length > 20);

  const withInvalidTone = normalizeAiSystemInstructions({
    companyName: 'Contábil Alfa',
    toneOfVoice: 'invalid_tone' as unknown as 'consultivo_executivo',
  });
  assert.equal(withInvalidTone.companyName, 'Contábil Alfa');
  assert.equal(withInvalidTone.toneOfVoice, 'consultivo_executivo');
});

test('compileDynamicCompanyContext and compileDynamicSystemInstructions embed company data, tone, and directives', () => {
  const cfg = createDefaultAiSystemInstructions('2026-11-26T12:00:00.000Z');
  cfg.companyName = 'Escritório Horizonte';
  cfg.companySegment = 'Consultoria Fiscal Premium';
  cfg.businessHours = '09h às 19h';
  cfg.companyContext = 'Atendimento VIP com entrega de certidões em 2 horas.';
  cfg.toneOfVoice = 'comercial_objetivo';
  cfg.systemDirectives = 'Foque em qualificação rápida e agendamento.';
  cfg.restrictions = 'Não informar preços customizados sem diagnóstico.';

  const ctx = compileDynamicCompanyContext(cfg);
  assert.ok(ctx.includes('Escritório Horizonte'));
  assert.ok(ctx.includes('Consultoria Fiscal Premium'));
  assert.ok(ctx.includes('09h às 19h'));
  assert.ok(ctx.includes('entrega de certidões em 2 horas'));
  assert.ok(ctx.includes('Não informar preços customizados'));

  const prompt = compileDynamicSystemInstructions(cfg);
  assert.ok(prompt.includes('Comercial Objetivo'));
  assert.ok(prompt.includes('Foque em qualificação rápida'));
  assert.ok(prompt.includes('Não informar preços customizados'));
});

test('buildAutoResponderCopilotPayload applies dynamic system instructions when enabled and synced', () => {
  const state = createInitialCrmApexState();
  const agent = state.aiAgents[0];
  const rule = state.autoResponderRules![0];
  const dynamic = createDefaultAiSystemInstructions();
  dynamic.companyName = 'APEX Nova Matriz';
  dynamic.companyContext = 'Contexto dinâmico atualizado: parcelamento em 12x disponível.';
  dynamic.toneOfVoice = 'cordial_proximo';
  dynamic.systemDirectives = 'Use sempre saudação calorosa personalizada.';

  const payloadWithDynamic = buildAutoResponderCopilotPayload({
    rule,
    agent,
    matchedKeywords: ['boleto'],
    incomingMessage: 'Preciso da 2a via do boleto',
    contactName: 'Lucas',
    systemInstructions: dynamic,
  });

  assert.ok(payloadWithDynamic.toneOfVoice.includes('Cordial & Próximo'));
  assert.ok(payloadWithDynamic.agentPrompt.includes('saudação calorosa personalizada'));
  assert.ok(payloadWithDynamic.knowledgeBase.includes('parcelamento em 12x disponível'));
  assert.ok(payloadWithDynamic.knowledgeBase.includes('APEX Nova Matriz'));

  // When sync is toggled off, falls back cleanly to the individual agent's tone and knowledge
  const payloadWithoutDynamic = buildAutoResponderCopilotPayload({
    rule,
    agent,
    matchedKeywords: ['boleto'],
    incomingMessage: 'Preciso da 2a via do boleto',
    contactName: 'Lucas',
    systemInstructions: { ...dynamic, applyToAutoResponder: false },
  });

  assert.ok(payloadWithoutDynamic.toneOfVoice.includes('Consultivo Executivo'));
  assert.ok(!payloadWithoutDynamic.knowledgeBase.includes('parcelamento em 12x disponível'));
});

test('normalizeCrmApexState preserves and normalizes aiSystemInstructions', () => {
  const normalized = normalizeCrmApexState({
    aiSystemInstructions: {
      ...createDefaultAiSystemInstructions(),
      companyName: 'Grupo Delta',
      toneOfVoice: 'tecnico_tributario',
    },
  });
  assert.equal(normalized.aiSystemInstructions?.companyName, 'Grupo Delta');
  assert.equal(normalized.aiSystemInstructions?.toneOfVoice, 'tecnico_tributario');
});
