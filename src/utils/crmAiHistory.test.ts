import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialCrmApexState } from './crmApexEngine';
import {
  buildAiInteractionLogs,
  computeAiHistorySummary,
  exportAiHistoryToCsv,
  filterAiInteractionLogs,
  getContactFilterKey,
} from './crmAiHistory';

test('buildAiInteractionLogs unifies Auto-Responder logs and conversation AI messages without duplicates', () => {
  const nowMs = new Date(2026, 10, 26, 15, 30, 0).getTime();
  const state = createInitialCrmApexState(nowMs);

  const logs = buildAiInteractionLogs(state);
  assert.ok(logs.length >= 12);

  // Check newest-first ordering
  for (let i = 1; i < logs.length; i += 1) {
    assert.ok(logs[i - 1].createdAtIso >= logs[i].createdAtIso);
  }

  // Verify raw message body is preserved in full (no truncation on merged conversation replies)
  const dasEntry = logs.find((l) => l.id === 'ar-log-seed-5');
  assert.ok(dasEntry);
  assert.equal(dasEntry.deliveryStatus, 'sucesso');
  assert.ok(dasEntry.rawReplyBody.includes('disponibilizar a guia no portal'));
  assert.ok(dasEntry.charCount > 40);
  assert.ok(dasEntry.wordCount > 5);
});

test('buildAiInteractionLogs accurately classifies success vs failure including whatsappError', () => {
  const nowMs = new Date(2026, 10, 26, 15, 30, 0).getTime();
  const state = createInitialCrmApexState(nowMs);
  state.autoResponderLogs = [
    {
      id: 'log-ok',
      ruleId: 'ar-boleto',
      ruleName: '2ª Via de Boleto',
      contactId: 'ct-1',
      contactName: 'Marina Vasconcelos',
      contactPhone: '+55 (11) 99142-8830',
      matchedKeywords: ['boleto'],
      incomingExcerpt: 'Preciso do boleto',
      replyExcerpt: 'Enviando boleto',
      fullIncomingBody: 'Oi, preciso do boleto completo de novembro.',
      fullReplyBody: 'Olá Marina!\nSegue sua 2ª via do boleto de novembro no Portal APEX.',
      agentName: 'Sofia IA',
      deliveredWhatsapp: true,
      createdAtIso: new Date(nowMs - 60_000).toISOString(),
    },
    {
      id: 'log-fail',
      ruleId: 'ar-imposto',
      ruleName: 'Impostos',
      contactId: 'ct-2',
      contactName: 'Ricardo Alencar',
      contactPhone: '+55 (11) 97721-5410',
      matchedKeywords: ['das'],
      incomingExcerpt: 'Dúvida DAS',
      replyExcerpt: 'Erro envio',
      fullReplyBody: 'Olá Ricardo, o vencimento do DAS é dia 20.',
      agentName: 'Sofia IA',
      deliveredWhatsapp: false,
      errorMessage: 'Sessão WhatsApp desconectada (HTTP 503).',
      createdAtIso: new Date(nowMs - 120_000).toISOString(),
    },
  ];
  state.conversations = [
    {
      id: 'conv-test',
      contactId: 'ct-3',
      status: 'aberta',
      unreadCount: 0,
      lastMessageAtIso: new Date(nowMs).toISOString(),
      messages: [
        {
          id: 'm-client',
          conversationId: 'conv-test',
          sender: 'cliente',
          senderName: 'Camila Freitas',
          body: 'Olá, atendem clínicas?',
          createdAtIso: new Date(nowMs - 30_000).toISOString(),
        },
        {
          id: 'm-ai-err',
          conversationId: 'conv-test',
          sender: 'ia',
          senderName: 'Sofia IA',
          body: 'Sim, Camila! Somos especialistas em clínicas médicas e odontológicas.',
          createdAtIso: new Date(nowMs - 10_000).toISOString(),
          whatsappDelivered: false,
          whatsappError: 'Número sem conta WhatsApp ativa.',
        },
      ],
    },
  ];

  const logs = buildAiInteractionLogs(state);
  assert.equal(logs.length, 3);

  const summary = computeAiHistorySummary(logs);
  assert.equal(summary.totalInteractions, 3);
  assert.equal(summary.successCount, 1);
  assert.equal(summary.failureCount, 2);
  assert.equal(summary.uniqueContactsCount, 3);

  const chatFail = logs.find((l) => l.id === 'chat-m-ai-err');
  assert.ok(chatFail);
  assert.equal(chatFail.deliveryStatus, 'falha');
  assert.equal(chatFail.errorMessage, 'Número sem conta WhatsApp ativa.');
  assert.equal(chatFail.incomingMessage, 'Olá, atendem clínicas?');
  assert.equal(chatFail.origin, 'chat_ia');

  const okLog = logs.find((l) => l.id === 'log-ok');
  assert.ok(okLog);
  assert.equal(okLog.lineCount, 2);
});

test('filterAiInteractionLogs filters by status, origin, contact, and accent-insensitive text', () => {
  const nowMs = new Date(2026, 10, 26, 15, 30, 0).getTime();
  const state = createInitialCrmApexState(nowMs);
  const logs = buildAiInteractionLogs(state);

  const onlyFailures = filterAiInteractionLogs(logs, { status: 'falha' });
  assert.ok(onlyFailures.length >= 2);
  assert.ok(onlyFailures.every((l) => l.deliveryStatus === 'falha'));

  const onlySuccess = filterAiInteractionLogs(logs, { status: 'sucesso' });
  assert.ok(onlySuccess.length >= 1);
  assert.ok(onlySuccess.every((l) => l.deliveryStatus === 'sucesso'));

  const searchOrcamento = filterAiInteractionLogs(logs, { search: 'orcamento' });
  assert.ok(searchOrcamento.length >= 1);

  const contactKey = getContactFilterKey(logs[0]);
  const byContact = filterAiInteractionLogs(logs, { contactKey });
  assert.ok(byContact.length >= 1);
  assert.ok(byContact.every((l) => getContactFilterKey(l) === contactKey));
});

test('exportAiHistoryToCsv outputs UTF-8 BOM and properly escaped raw message rows', () => {
  const nowMs = new Date(2026, 10, 26, 15, 30, 0).getTime();
  const state = createInitialCrmApexState(nowMs);
  const logs = buildAiInteractionLogs(state).slice(0, 2);

  const csv = exportAiHistoryToCsv(logs);
  assert.ok(csv.startsWith('\uFEFFID,Data/Hora,Status de Envio'));
  assert.ok(csv.includes(logs[0].contactName));
});
