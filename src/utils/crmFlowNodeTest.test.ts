import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendNodeTestLog,
  buildFlowStepTestMessage,
  createNodeTestAttemptLog,
  validateTestPhoneNumber,
} from './crmFlowNodeTest';
import type { CrmFlowStep, CrmPipelineStage } from '../types/crmApex';

test('validateTestPhoneNumber enforces strict phone rules and formats Brazilian numbers', () => {
  assert.equal(validateTestPhoneNumber('').valid, false);
  assert.equal(validateTestPhoneNumber('11999').valid, false);
  assert.equal(validateTestPhoneNumber('11111111111').valid, false);
  assert.equal(validateTestPhoneNumber('551199999999999999').valid, false);

  const okBr = validateTestPhoneNumber('(11) 99142-8830');
  assert.equal(okBr.valid, true);
  assert.equal(okBr.digits, '5511991428830');
  assert.equal(okBr.formatted, '+55 (11) 99142-8830');

  const okWithCountry = validateTestPhoneNumber('+55 21 98814-2090');
  assert.equal(okWithCountry.valid, true);
  assert.equal(okWithCountry.digits, '5521988142090');
  assert.equal(okWithCountry.formatted, '+55 (21) 98814-2090');
});

test('buildFlowStepTestMessage interpolates variables across all step types', () => {
  const stages = new Map<string, CrmPipelineStage>([
    [
      'st-proposta',
      { id: 'st-proposta', name: 'Proposta Enviada', color: '#F59E0B', position: 2 },
    ],
  ]);

  const msgStep: CrmFlowStep = {
    id: 's-msg',
    type: 'mensagem',
    title: 'Boas-vindas',
    message: 'Olá {{primeiro_nome}}, bem-vindo à {{empresa}} ({{nicho}})!',
  };
  const msgOut = buildFlowStepTestMessage(msgStep, {
    contactName: 'Carla Mendes',
    businessName: 'APEX Contábil',
    nicheLabel: 'Contabilidade',
  });
  assert.equal(msgOut.messageText, 'Olá Carla, bem-vindo à APEX Contábil (Contabilidade)!');
  assert.equal(msgOut.requiresAiGeneration, false);

  const crmStep: CrmFlowStep = {
    id: 's-crm',
    type: 'acao_crm',
    title: 'Qualificar no Funil',
    targetStageId: 'st-proposta',
    dealPriority: 'alta',
    serviceTag: 'Simples Nacional',
  };
  const crmOut = buildFlowStepTestMessage(crmStep, {
    contactName: 'Carla Mendes',
    businessName: 'APEX Contábil',
    stagesById: stages,
  });
  assert.ok(crmOut.messageText.includes('Proposta Enviada'));
  assert.ok(crmOut.messageText.includes('Simples Nacional'));

  const aiStep: CrmFlowStep = {
    id: 's-ai',
    type: 'resposta_ia',
    title: 'Resposta IA',
    aiPromptGuidance: 'Explique os planos e agende reunião.',
  };
  const aiOut = buildFlowStepTestMessage(aiStep, {
    contactName: 'Carla Mendes',
    businessName: 'APEX Contábil',
  });
  assert.equal(aiOut.requiresAiGeneration, true);
  assert.equal(aiOut.aiGuidance, 'Explique os planos e agende reunião.');
});

test('createNodeTestAttemptLog and appendNodeTestLog maintain bounded newest-first history per node', () => {
  const step: CrmFlowStep = {
    id: 'step-1',
    type: 'mensagem',
    title: 'Boas-vindas',
    message: 'Olá!',
  };

  let map = {};
  for (let i = 1; i <= 7; i += 1) {
    const entry = createNodeTestAttemptLog({
      step,
      targetPhoneDigits: '5511991428830',
      targetPhoneFormatted: '+55 (11) 99142-8830',
      renderedMessage: `Mensagem ${i}`,
      actionSummary: 'Mensagem · Texto direto',
      status: i % 2 === 0 ? 'enviado' : 'falha',
      detail: i % 2 === 0 ? 'Entregue com sucesso' : 'WhatsApp desconectado',
      durationMs: 42,
    });
    map = appendNodeTestLog(map, step.id, entry, 5);
  }

  const list = (map as Record<string, ReturnType<typeof createNodeTestAttemptLog>[]>)[step.id];
  assert.equal(list.length, 5);
  assert.equal(list[0].renderedMessage, 'Mensagem 7');
  assert.equal(list[4].renderedMessage, 'Mensagem 3');
  assert.equal(list[0].statusLabel, 'Falha na tentativa de envio');
  assert.equal(list[1].statusLabel, 'Enviado via WhatsApp');
});
