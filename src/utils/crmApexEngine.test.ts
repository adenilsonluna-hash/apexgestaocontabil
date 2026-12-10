import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendMessageToConversation,
  buildTestChatCopilotPayload,
  compileAgentKnowledgeContext,
  compileAgentSystemPrompt,
  createInitialCrmApexState,
  ensureContactConversation,
  moveDealToStage,
  normalizeCrmApexState,
  normalizeWhatsappPhone,
} from './crmApexEngine';

test('normalizeWhatsappPhone formats Brazilian numbers and strips punctuation', () => {
  const res11 = normalizeWhatsappPhone('(11) 99142-8830');
  assert.equal(res11.digits, '5511991428830');
  assert.equal(res11.formatted, '+55 (11) 99142-8830');

  const resFull = normalizeWhatsappPhone('+55 21 98814-2090');
  assert.equal(resFull.digits, '5521988142090');
  assert.equal(resFull.formatted, '+55 (21) 98814-2090');
});

test('ensureContactConversation reuses existing chat or creates a new one cleanly', () => {
  const state = createInitialCrmApexState();
  const reused = ensureContactConversation(state, 'ct-1');
  assert.equal(reused.conversationId, 'conv-1');
  assert.equal(reused.nextState.conversations.length, state.conversations.length);

  const created = ensureContactConversation(state, 'ct-new-first-contact', '2026-11-26T12:00:00.000Z');
  assert.equal(created.nextState.conversations.length, state.conversations.length + 1);
  assert.equal(created.nextState.conversations[0].contactId, 'ct-new-first-contact');
  assert.equal(created.nextState.conversations[0].id, created.conversationId);
});

test('appendMessageToConversation adds unique messages and updates status/unread', () => {
  const state = createInitialCrmApexState();
  const updated = appendMessageToConversation(state, 'conv-2', {
    id: 'msg-new-1',
    conversationId: 'conv-2',
    sender: 'cliente',
    senderName: 'Ricardo Alencar',
    body: 'Perfeito, vamos fechar hoje!',
    createdAtIso: '2026-11-26T14:00:00.000Z',
  });
  const conv = updated.conversations.find((c) => c.id === 'conv-2');
  assert.ok(conv);
  assert.equal(conv.unreadCount, 1);
  assert.equal(conv.messages[conv.messages.length - 1].body, 'Perfeito, vamos fechar hoje!');

  // Deduplication check
  const deduped = appendMessageToConversation(updated, 'conv-2', {
    id: 'msg-new-1',
    conversationId: 'conv-2',
    sender: 'cliente',
    senderName: 'Ricardo Alencar',
    body: 'Perfeito, vamos fechar hoje!',
    createdAtIso: '2026-11-26T14:00:00.000Z',
  });
  assert.equal(
    deduped.conversations.find((c) => c.id === 'conv-2')?.messages.length,
    conv.messages.length,
  );
});

test('moveDealToStage moves Kanban card and updates timestamp cleanly', () => {
  const state = createInitialCrmApexState();
  const nowIso = '2026-11-26T15:00:00.000Z';
  const moved = moveDealToStage(state.deals, 'deal-1', 'st-ganho', nowIso);
  const target = moved.find((d) => d.id === 'deal-1');
  assert.ok(target);
  assert.equal(target.stageId, 'st-ganho');
  assert.equal(target.updatedAtIso, nowIso);
});

test('normalizeCrmApexState safely migrates legacy states to streamlined 6-stage schema', () => {
  const migrated = normalizeCrmApexState({
    deals: [
      {
        id: 'd-legacy',
        contactId: 'ct-1',
        stageId: 'st-qualificacao',
        title: 'Legacy Deal',
        value: 990,
        ownerName: 'Gestor',
        updatedAtIso: '2026-11-26T10:00:00.000Z',
      },
    ],
  });
  assert.equal(migrated.connection.status, 'disconnected');
  assert.equal(migrated.stages.length, 6);
  assert.equal(migrated.deals[0].stageId, 'st-atendimento');
});

test('IA_Agent_Settings prompt compiler and buildTestChatCopilotPayload include persona, tone, and active docs only', () => {
  const state = createInitialCrmApexState();
  const agent = {
    ...state.aiAgents[0],
    toneOfVoice: 'cordial_proximo' as const,
    toneInstructions: 'Use linguagem simples e encerre com convite.',
    knowledgeDocuments: [
      {
        id: 'doc-on',
        title: 'Política de Descontos',
        category: 'Política Comercial' as const,
        content: 'Desconto anual de 10% no Plano Start.',
        enabled: true,
        updatedAtIso: '2026-11-26T10:00:00.000Z',
      },
      {
        id: 'doc-off',
        title: 'Rascunho Interno',
        category: 'Manual Técnico' as const,
        content: 'INFORMAÇÃO CONFIDENCIAL INATIVA',
        enabled: false,
        updatedAtIso: '2026-11-26T10:00:00.000Z',
      },
    ],
  };

  const compiledPrompt = compileAgentSystemPrompt(agent);
  assert.match(compiledPrompt, /Cordial & Próximo/);
  assert.match(compiledPrompt, /Use linguagem simples/);

  const knowledge = compileAgentKnowledgeContext(agent);
  assert.match(knowledge, /Desconto anual de 10%/);
  assert.ok(!knowledge.includes('INFORMAÇÃO CONFIDENCIAL INATIVA'));

  const payload = buildTestChatCopilotPayload(
    agent,
    [],
    {
      id: 't1',
      sender: 'cliente',
      senderName: 'Você (Teste)',
      body: 'Tem desconto anual?',
      createdAtIso: '2026-11-26T10:01:00.000Z',
    },
  );
  assert.equal(payload.action, 'auto_reply');
  assert.equal(payload.messages.length, 1);
  assert.match(payload.knowledgeBase, /Desconto anual de 10%/);
});
