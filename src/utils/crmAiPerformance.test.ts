import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialCrmApexState } from './crmApexEngine';
import { computeAiPerformanceMetrics } from './crmAiPerformance';

test('computeAiPerformanceMetrics calculates AI vs Human volume and share percentages accurately', () => {
  const nowMs = new Date(2026, 10, 26, 15, 0, 0).getTime();
  const day0 = new Date(2026, 10, 26, 10, 0, 0).toISOString();
  const day1 = new Date(2026, 10, 25, 14, 0, 0).toISOString();
  const day20 = new Date(2026, 10, 5, 11, 0, 0).toISOString();

  const state = createInitialCrmApexState(nowMs);
  state.conversations = [
    {
      id: 'c1',
      contactId: 'ct-1',
      status: 'aberta',
      unreadCount: 0,
      lastMessageAtIso: day0,
      messages: [
        {
          id: 'm1',
          conversationId: 'c1',
          sender: 'cliente',
          senderName: 'Marina',
          body: 'Oi, quero boleto',
          createdAtIso: day0,
        },
        {
          id: 'm2',
          conversationId: 'c1',
          sender: 'ia',
          senderName: state.aiAgents[0].name,
          body: 'Claro, já envio o boleto.',
          createdAtIso: day0,
          whatsappDelivered: true,
        },
        {
          id: 'm3',
          conversationId: 'c1',
          sender: 'ia',
          senderName: state.aiAgents[0].name,
          body: 'Algo mais?',
          createdAtIso: day1,
          whatsappDelivered: true,
        },
        {
          id: 'm4',
          conversationId: 'c1',
          sender: 'humano',
          senderName: 'Equipe APEX',
          body: 'Confirmado!',
          createdAtIso: day1,
          whatsappDelivered: true,
        },
        {
          id: 'm5',
          conversationId: 'c1',
          sender: 'nota',
          senderName: 'Equipe APEX',
          body: 'Nota interna ignorada',
          createdAtIso: day0,
        },
        {
          id: 'm6',
          conversationId: 'c1',
          sender: 'ia',
          senderName: state.aiAgents[0].name,
          body: 'Mensagem fora da janela de 7d',
          createdAtIso: day20,
          whatsappDelivered: true,
        },
      ],
    },
  ];
  state.autoResponderLogs = [];

  const res7d = computeAiPerformanceMetrics(state, { period: '7d', nowMs });
  assert.equal(res7d.summary.totalAiMessages, 2);
  assert.equal(res7d.summary.totalHumanMessages, 1);
  assert.equal(res7d.summary.totalResponses, 3);
  assert.equal(res7d.summary.aiSharePct, 66.7);
  assert.equal(res7d.summary.humanSharePct, 33.3);
  assert.equal(res7d.dailyVolumeSeries.length, 7);

  const res30d = computeAiPerformanceMetrics(state, { period: '30d', nowMs });
  assert.equal(res30d.summary.totalAiMessages, 3);
  assert.equal(res30d.summary.totalHumanMessages, 1);
  assert.equal(res30d.summary.aiSharePct, 75);
  assert.equal(res30d.dailyVolumeSeries.length, 30);
});

test('computeAiPerformanceMetrics calculates Auto-Responder trigger success rates per rule', () => {
  const nowMs = new Date(2026, 10, 26, 15, 0, 0).getTime();
  const iso1 = new Date(2026, 10, 26, 11, 0, 0).toISOString();
  const iso2 = new Date(2026, 10, 25, 16, 0, 0).toISOString();

  const state = createInitialCrmApexState(nowMs);
  state.autoResponderLogs = [
    {
      id: 'l1',
      ruleId: 'ar-boleto',
      ruleName: '2ª Via de Boleto & Cobrança',
      contactName: 'Marina',
      contactPhone: '+55 11 99142-8830',
      matchedKeywords: ['boleto'],
      incomingExcerpt: 'Preciso do boleto',
      replyExcerpt: 'Enviando boleto...',
      agentName: state.aiAgents[0].name,
      deliveredWhatsapp: true,
      createdAtIso: iso1,
    },
    {
      id: 'l2',
      ruleId: 'ar-boleto',
      ruleName: '2ª Via de Boleto & Cobrança',
      contactName: 'Ricardo',
      contactPhone: '+55 11 97721-5410',
      matchedKeywords: ['fatura'],
      incomingExcerpt: 'Minha fatura',
      replyExcerpt: 'Segue fatura...',
      agentName: state.aiAgents[0].name,
      deliveredWhatsapp: true,
      createdAtIso: iso1,
    },
    {
      id: 'l3',
      ruleId: 'ar-boleto',
      ruleName: '2ª Via de Boleto & Cobrança',
      contactName: 'Camila',
      contactPhone: '+55 21 98814-2090',
      matchedKeywords: ['boleto'],
      incomingExcerpt: '2ª via boleto',
      replyExcerpt: 'Registrado localmente',
      agentName: state.aiAgents[0].name,
      deliveredWhatsapp: false,
      createdAtIso: iso2,
    },
    {
      id: 'l4',
      ruleId: 'ar-imposto',
      ruleName: 'Dúvidas sobre Impostos & Guias',
      contactName: 'Marina',
      contactPhone: '+55 11 99142-8830',
      matchedKeywords: ['das'],
      incomingExcerpt: 'Quando vence o DAS?',
      replyExcerpt: 'O DAS vence dia 20.',
      agentName: state.aiAgents[0].name,
      deliveredWhatsapp: true,
      createdAtIso: iso2,
    },
  ];

  const metrics = computeAiPerformanceMetrics(state, { period: '7d', nowMs });
  assert.equal(metrics.summary.totalTriggers, 4);
  assert.equal(metrics.summary.successfulTriggers, 3);
  assert.equal(metrics.summary.fallbackTriggers, 1);
  assert.equal(metrics.summary.triggerSuccessRatePct, 75);

  const boletoRule = metrics.triggerPerformance.find((r) => r.ruleId === 'ar-boleto');
  assert.ok(boletoRule);
  assert.equal(boletoRule.totalExecutions, 3);
  assert.equal(boletoRule.deliveredCount, 2);
  assert.equal(boletoRule.fallbackCount, 1);
  assert.equal(boletoRule.successRatePct, 66.7);

  const impostoRule = metrics.triggerPerformance.find((r) => r.ruleId === 'ar-imposto');
  assert.ok(impostoRule);
  assert.equal(impostoRule.successRatePct, 100);
});

test('computeAiPerformanceMetrics handles empty datasets cleanly without NaN', () => {
  const nowMs = new Date(2026, 10, 26, 15, 0, 0).getTime();
  const state = createInitialCrmApexState(nowMs);
  state.conversations = [];
  state.autoResponderLogs = [];
  state.autoResponderRules = [];

  const metrics = computeAiPerformanceMetrics(state, { period: '7d', nowMs });
  assert.equal(metrics.summary.totalResponses, 0);
  assert.equal(metrics.summary.aiSharePct, 0);
  assert.equal(metrics.summary.humanSharePct, 0);
  assert.equal(metrics.summary.triggerSuccessRatePct, 0);
  assert.equal(metrics.triggerPerformance.length, 0);
  assert.equal(metrics.dailyVolumeSeries.length, 7);
});

test('computeAiPerformanceMetrics seeded state produces rich non-zero AI vs human and trigger metrics', () => {
  const nowMs = new Date(2026, 10, 26, 15, 0, 0).getTime();
  const state = createInitialCrmApexState(nowMs);

  const metrics = computeAiPerformanceMetrics(state, { period: '7d', nowMs });
  assert.ok(metrics.summary.totalAiMessages > 0);
  assert.ok(metrics.summary.totalHumanMessages > 0);
  assert.ok(metrics.summary.totalTriggers > 0);
  assert.ok(metrics.summary.triggerSuccessRatePct > 0 && metrics.summary.triggerSuccessRatePct <= 100);
  assert.ok(metrics.agentPerformance.length >= 1);
  assert.equal(metrics.dailySuccessRate30d.series.length, 30);
  assert.ok(metrics.dailySuccessRate30d.activeDaysCount >= 10);
  assert.ok(metrics.dailySuccessRate30d.avgSuccessRatePct > 0 && metrics.dailySuccessRate30d.avgSuccessRatePct <= 100);
});

test('computeDailyAiSuccessRate30d computes exact daily success rates from unified message history across 30 days', () => {
  const nowMs = new Date(2026, 10, 27, 15, 0, 0).getTime();
  const state = createInitialCrmApexState(nowMs);

  const day0Iso = new Date(2026, 10, 27, 10, 0, 0).toISOString();
  const day0Iso2 = new Date(2026, 10, 27, 11, 0, 0).toISOString();
  const day14Iso = new Date(2026, 10, 13, 14, 0, 0).toISOString();
  const day40Iso = new Date(2026, 9, 18, 10, 0, 0).toISOString(); // outside 30-day window

  state.conversations = [
    {
      id: 'conv-t1',
      contactId: 'ct-1',
      status: 'aberta',
      unreadCount: 0,
      lastMessageAtIso: day0Iso2,
      messages: [
        {
          id: 'm-chat-ok',
          conversationId: 'conv-t1',
          sender: 'ia',
          senderName: state.aiAgents[0].name,
          body: 'Resposta direta IA entregue com sucesso.',
          createdAtIso: day0Iso2,
          whatsappDelivered: true,
        },
      ],
    },
  ];

  state.autoResponderLogs = [
    {
      id: 'l-day0-fail',
      ruleId: 'ar-boleto',
      ruleName: '2ª Via de Boleto & Cobrança',
      contactId: 'ct-1',
      contactName: 'Marina',
      contactPhone: '+55 11 99142-8830',
      matchedKeywords: ['boleto'],
      incomingExcerpt: 'boleto',
      replyExcerpt: 'falha entrega',
      fullReplyBody: 'falha entrega',
      agentName: state.aiAgents[0].name,
      deliveredWhatsapp: false,
      errorMessage: 'Timeout',
      createdAtIso: day0Iso,
    },
    {
      id: 'l-day14-ok',
      ruleId: 'ar-imposto',
      ruleName: 'Dúvidas sobre Impostos & Guias',
      contactId: 'ct-2',
      contactName: 'Ricardo',
      contactPhone: '+55 11 97721-5410',
      matchedKeywords: ['das'],
      incomingExcerpt: 'das',
      replyExcerpt: 'guia ok',
      fullReplyBody: 'guia ok',
      agentName: state.aiAgents[0].name,
      deliveredWhatsapp: true,
      createdAtIso: day14Iso,
    },
    {
      id: 'l-day40-old',
      ruleId: 'ar-imposto',
      ruleName: 'Dúvidas sobre Impostos & Guias',
      contactId: 'ct-2',
      contactName: 'Ricardo',
      contactPhone: '+55 11 97721-5410',
      matchedKeywords: ['das'],
      incomingExcerpt: 'old',
      replyExcerpt: 'old',
      fullReplyBody: 'old',
      agentName: state.aiAgents[0].name,
      deliveredWhatsapp: false,
      createdAtIso: day40Iso,
    },
  ];

  const metrics = computeAiPerformanceMetrics(state, { period: '7d', nowMs });
  const daily30d = metrics.dailySuccessRate30d;

  assert.equal(daily30d.series.length, 30);
  assert.equal(daily30d.totalInteractions, 3);
  assert.equal(daily30d.totalSuccess, 2);
  assert.equal(daily30d.totalFailures, 1);
  assert.equal(daily30d.avgSuccessRatePct, 66.7);
  assert.equal(daily30d.activeDaysCount, 2);

  const todayBucket = daily30d.series[29];
  assert.equal(todayBucket.dateKey, '2026-11-27');
  assert.equal(todayBucket.total, 2);
  assert.equal(todayBucket.successCount, 1);
  assert.equal(todayBucket.failureCount, 1);
  assert.equal(todayBucket.successRatePct, 50);

  const day14Bucket = daily30d.series.find((p) => p.dateKey === '2026-11-13');
  assert.ok(day14Bucket);
  assert.equal(day14Bucket.total, 1);
  assert.equal(day14Bucket.successRatePct, 100);
});
