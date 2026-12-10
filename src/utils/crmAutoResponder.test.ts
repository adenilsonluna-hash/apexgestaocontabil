import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoResponderCopilotPayload,
  computeWhatsappMetrics,
  createDefaultAutoResponderRules,
  matchAutoResponderRule,
  normalizeKeywordText,
  parseKeywordsInput,
  renderFixedAutoReplyTemplate,
} from './crmAutoResponder';
import { createInitialCrmApexState } from './crmApexEngine';

test('normalizeKeywordText strips accents and normalizes spacing', () => {
  assert.equal(normalizeKeywordText('  Certidão  Negativa 2ª Via '), 'certidao negativa 2ª via');
  assert.equal(normalizeKeywordText('IMPOSTOS / DAS'), 'impostos / das');
});

test('parseKeywordsInput splits, trims, and deduplicates accents', () => {
  const result = parseKeywordsInput('boleto, Imposto; certidão\nCERTIDAO, boleto');
  assert.deepEqual(result, ['boleto', 'Imposto', 'certidão']);
});

test('matchAutoResponderRule matches Portuguese keywords including plurals and accents', () => {
  const rules = createDefaultAutoResponderRules('ai-sdr', '2026-11-26T12:00:00.000Z');

  const boletoMatch = matchAutoResponderRule('Oi, pode me mandar a 2ª via do boleto?', rules);
  assert.ok(boletoMatch);
  assert.equal(boletoMatch.rule.id, 'ar-boleto');
  assert.ok(boletoMatch.matchedKeywords.includes('boleto'));

  const impostoMatch = matchAutoResponderRule('Qual o valor dos meus impostos este mês?', rules);
  assert.ok(impostoMatch);
  assert.equal(impostoMatch.rule.id, 'ar-imposto');

  const noMatch = matchAutoResponderRule('Bom dia, tudo bem por aí?', rules);
  assert.equal(noMatch, null);
});

test('matchAutoResponderRule respects disabled rules, matchMode all/exact, and cooldown', () => {
  const nowMs = Date.parse('2026-11-26T15:00:00.000Z');
  const rules = [
    {
      id: 'r-disabled',
      name: 'Desativada',
      enabled: false,
      keywords: ['boleto'],
      matchMode: 'any' as const,
      responseMode: 'ai_persona' as const,
      agentId: 'ai-sdr',
      aiGuidance: '',
      cooldownMinutes: 5,
      triggerCount: 0,
      updatedAtIso: new Date(nowMs).toISOString(),
    },
    {
      id: 'r-all',
      name: 'Todas',
      enabled: true,
      keywords: ['nota', 'fiscal'],
      matchMode: 'all' as const,
      responseMode: 'ai_persona' as const,
      agentId: 'ai-sdr',
      aiGuidance: '',
      cooldownMinutes: 10,
      triggerCount: 0,
      updatedAtIso: new Date(nowMs).toISOString(),
    },
    {
      id: 'r-exact',
      name: 'Exata',
      enabled: true,
      keywords: ['menu'],
      matchMode: 'exact' as const,
      responseMode: 'fixed_template' as const,
      agentId: 'ai-sdr',
      aiGuidance: '',
      fixedReply: 'Menu principal',
      cooldownMinutes: 5,
      triggerCount: 0,
      updatedAtIso: new Date(nowMs).toISOString(),
    },
  ];

  // Disabled rule is skipped
  assert.equal(matchAutoResponderRule('preciso de boleto', rules), null);

  // 'all' requires both words
  assert.equal(matchAutoResponderRule('preciso da nota', rules), null);
  const allMatch = matchAutoResponderRule('preciso emitir uma nota fiscal hoje', rules);
  assert.equal(allMatch?.rule.id, 'r-all');

  // Cooldown blocks repeat trigger within 10 minutes for same contact
  const blocked = matchAutoResponderRule('preciso emitir uma nota fiscal hoje', rules, {
    contactKey: '11999998888',
    lastTriggeredByRuleContact: {
      'r-all::11999998888': nowMs - 3 * 60_000,
    },
    nowMs,
  });
  assert.equal(blocked, null);

  // After cooldown passes, it triggers again
  const allowed = matchAutoResponderRule('preciso emitir uma nota fiscal hoje', rules, {
    contactKey: '11999998888',
    lastTriggeredByRuleContact: {
      'r-all::11999998888': nowMs - 12 * 60_000,
    },
    nowMs,
  });
  assert.equal(allowed?.rule.id, 'r-all');

  // 'exact' matches only exact text
  assert.equal(matchAutoResponderRule('quero ver o menu', rules), null);
  assert.equal(matchAutoResponderRule('  MENU  ', rules)?.rule.id, 'r-exact');
});

test('buildAutoResponderCopilotPayload injects trained agent persona, knowledge base, and rule guidance', () => {
  const state = createInitialCrmApexState(Date.parse('2026-11-26T15:00:00.000Z'));
  const agent = state.aiAgents[0];
  const rule = createDefaultAutoResponderRules(agent.id)[0];

  const payload = buildAutoResponderCopilotPayload({
    rule,
    agent,
    matchedKeywords: ['boleto'],
    incomingMessage: 'Pode enviar meu boleto de novembro?',
    contactName: 'Marina Vasconcelos',
    companyName: 'TechNova Ltda',
  });

  assert.equal(payload.action, 'auto_reply');
  assert.ok(payload.agentPrompt.includes(agent.name));
  assert.ok(payload.knowledgeBase.includes('Tabela de Planos'));
  assert.ok(payload.ruleGuidance.includes('2ª Via de Boleto'));
  assert.deepEqual(payload.matchedKeywords, ['boleto']);
});

test('renderFixedAutoReplyTemplate replaces contact and company placeholders', () => {
  const txt = renderFixedAutoReplyTemplate(
    'Olá {nome}, conferindo dados da {empresa}.',
    'Marina Vasconcelos',
    'TechNova',
  );
  assert.equal(txt, 'Olá Marina, conferindo dados da TechNova.');
});

test('computeWhatsappMetrics counts total sent, received today vs yesterday, and online/offline status', () => {
  const nowMs = new Date(2026, 10, 26, 14, 30, 0).getTime();
  const yesterdayIso = new Date(2026, 10, 25, 16, 0, 0).toISOString();
  const todayIso = new Date(2026, 10, 26, 10, 15, 0).toISOString();

  const state = createInitialCrmApexState(nowMs);
  state.conversations = [
    {
      id: 'c1',
      contactId: 'ct-1',
      status: 'aberta',
      unreadCount: 2,
      lastMessageAtIso: todayIso,
      messages: [
        {
          id: 'm1',
          conversationId: 'c1',
          sender: 'cliente',
          senderName: 'Marina',
          body: 'Mensagem de ontem',
          createdAtIso: yesterdayIso,
        },
        {
          id: 'm2',
          conversationId: 'c1',
          sender: 'cliente',
          senderName: 'Marina',
          body: 'Preciso do boleto hoje',
          createdAtIso: todayIso,
        },
        {
          id: 'm3',
          conversationId: 'c1',
          sender: 'ia',
          senderName: 'Sofia IA',
          body: 'Claro, já vou ajudar com seu boleto.',
          createdAtIso: todayIso,
          whatsappDelivered: true,
        },
        {
          id: 'm4',
          conversationId: 'c1',
          sender: 'humano',
          senderName: 'Equipe APEX',
          body: 'Segue o link.',
          createdAtIso: yesterdayIso,
          whatsappDelivered: true,
        },
        {
          id: 'm5',
          conversationId: 'c1',
          sender: 'nota',
          senderName: 'Equipe APEX',
          body: 'Nota interna não conta como WhatsApp',
          createdAtIso: todayIso,
        },
      ],
    },
  ];

  const metricsOnline = computeWhatsappMetrics(
    state,
    { status: 'connected', phoneNumber: '+55 (11) 99999-0000' },
    nowMs,
  );
  assert.equal(metricsOnline.isOnline, true);
  assert.equal(metricsOnline.statusLabel, 'Online');
  assert.equal(metricsOnline.totalMessagesSent, 2); // 1 humano + 1 ia (nota excluded)
  assert.equal(metricsOnline.sentByHuman, 1);
  assert.equal(metricsOnline.sentByAi, 1);
  assert.equal(metricsOnline.sentToday, 1);
  assert.equal(metricsOnline.receivedToday, 1); // excludes yesterday's message
  assert.equal(metricsOnline.totalReceived, 2);
  assert.equal(metricsOnline.unreadMessages, 2);

  const metricsOffline = computeWhatsappMetrics(state, { status: 'disconnected' }, nowMs);
  assert.equal(metricsOffline.isOnline, false);
  assert.equal(metricsOffline.statusLabel, 'Offline');
});
