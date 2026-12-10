import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultWhatsappLines } from './crmWhatsappMulti';
import {
  classifyMessageAiIntent,
  computeWhatsappMonitoringSnapshot,
  createDefaultOverflowRules,
  createSeededOverflowAssignments,
  detectOverflowFlowStatusFromMessage,
  evaluateOverflowRule,
  isAssignmentSlaBreached,
  rebalanceWaitingOverflows,
  reassignOverflowConversation,
  updateOverflowAssignmentStatus,
} from './crmWhatsappOverflow';
import type { CrmContact, CrmConversation, CrmWhatsappOverflowRule } from '../types/crmApex';

test('createDefaultOverflowRules creates enabled rules for Atendimento and Suporte/Financeiro', () => {
  const lines = createDefaultWhatsappLines();
  const rules = createDefaultOverflowRules(lines);

  assert.ok(rules.length >= 3);
  const atendimentoRule = rules.find((r) => r.targetCategory === 'atendimento');
  const suporteFinRule = rules.find((r) => r.targetCategory === 'suporte_financeiro');

  assert.ok(atendimentoRule);
  assert.ok(suporteFinRule);
  assert.equal(atendimentoRule.flowStatus, 'aguardando_humano');
  assert.equal(suporteFinRule.flowStatus, 'duvida_financeira');
});

test('evaluateOverflowRule routes financial/support flow status to Suporte/Financeiro WhatsApp and attendant', () => {
  const lines = createDefaultWhatsappLines();
  const rules = createDefaultOverflowRules(lines);

  const flowStatus = detectOverflowFlowStatusFromMessage({
    messageText: 'Preciso da 2ª via do meu boleto e guia DAS',
    handoffTriggered: true,
  });
  assert.equal(flowStatus, 'duvida_financeira');

  const decision = evaluateOverflowRule({
    flowStatus,
    messageText: 'Preciso da 2ª via do meu boleto e guia DAS',
    lines,
    rules,
    assignments: [],
    excludeLineId: 'wa-line-triagem',
  });

  assert.equal(decision.matched, true);
  assert.equal(decision.targetCategory, 'suporte_financeiro');
  assert.equal(decision.targetLine?.id, 'wa-line-suporte-fin');
  assert.equal(decision.attendantName, 'Carlos Eduardo');
  assert.equal(decision.usedFallback, false);
  assert.equal(decision.detectedIntent, 'cobranca_boleto');
  assert.ok(decision.intentConfidence >= 65);
});

test('classifyMessageAiIntent detects billing, technical support, and sales quote intents accurately', () => {
  const billing = classifyMessageAiIntent('Preciso da segunda via do boleto vencido');
  assert.equal(billing.intent, 'cobranca_boleto');
  assert.equal(billing.recommendedCategory, 'suporte_financeiro');
  assert.ok(billing.confidence >= 70);

  const tech = classifyMessageAiIntent('Estou com erro na senha e nao consigo acessar o portal');
  assert.equal(tech.intent, 'suporte_tecnico');
  assert.equal(tech.recommendedCategory, 'suporte_financeiro');
  assert.ok(tech.confidence >= 70);

  const sales = classifyMessageAiIntent('Quero um orcamento e proposta para abrir empresa');
  assert.equal(sales.intent, 'orcamento_vendas');
  assert.equal(sales.recommendedCategory, 'atendimento');
  assert.ok(sales.confidence >= 70);
});

test('evaluateOverflowRule respects explicit intencao_ia and palavras_chave trigger modes', () => {
  const lines = createDefaultWhatsappLines();
  const customRules: CrmWhatsappOverflowRule[] = [
    {
      id: 'rule-ai-cancel',
      name: 'Retenção IA · Cancelamento',
      enabled: true,
      triggerMode: 'intencao_ia',
      flowStatus: 'aguardando_humano',
      aiIntent: 'cancelamento_reclamacao',
      minAiConfidence: 65,
      triggerKeywords: [],
      targetCategory: 'suporte_financeiro',
      targetLineId: 'wa-line-suporte-fin',
      autoOverflowWhenBusy: true,
      maxWaitMinutes: 3,
      priority: 1,
      updatedAtIso: new Date().toISOString(),
    },
    {
      id: 'rule-kw-vip',
      name: 'Palavra-chave VIP',
      enabled: true,
      triggerMode: 'palavras_chave',
      flowStatus: 'em_triagem',
      triggerKeywords: ['holding', 'lucro real'],
      targetCategory: 'atendimento',
      targetLineId: 'wa-line-atendente',
      autoOverflowWhenBusy: true,
      maxWaitMinutes: 5,
      priority: 2,
      updatedAtIso: new Date().toISOString(),
    },
  ];

  const aiDecision = evaluateOverflowRule({
    flowStatus: 'em_triagem',
    messageText: 'Quero cancelar meu contrato, estou muito insatisfeito',
    lines,
    rules: customRules,
    assignments: [],
    excludeLineId: 'wa-line-triagem',
  });
  assert.equal(aiDecision.matchedRule?.id, 'rule-ai-cancel');
  assert.equal(aiDecision.matchedBy, 'intencao_ia');
  assert.equal(aiDecision.targetCategory, 'suporte_financeiro');

  const kwDecision = evaluateOverflowRule({
    flowStatus: 'em_triagem',
    messageText: 'Temos interesse em migrar para lucro real e abrir holding',
    lines,
    rules: customRules,
    assignments: [],
    excludeLineId: 'wa-line-triagem',
  });
  assert.equal(kwDecision.matchedRule?.id, 'rule-kw-vip');
  assert.equal(kwDecision.matchedBy, 'palavras_chave');
  assert.equal(kwDecision.targetCategory, 'atendimento');
  assert.ok(kwDecision.matchedKeywords.includes('lucro real'));
});

test('evaluateOverflowRule automatically spills over to fallback attendant when primary attendant is ocupado or disconnected', () => {
  const lines = createDefaultWhatsappLines();
  lines[1] = { ...lines[1], attendantStatus: 'ocupado' };
  const rules = createDefaultOverflowRules(lines);

  const decision = evaluateOverflowRule({
    flowStatus: 'aguardando_humano',
    messageText: 'Quero falar com um atendente agora',
    lines,
    rules,
    assignments: [],
    excludeLineId: 'wa-line-triagem',
  });

  assert.equal(decision.matched, true);
  assert.equal(decision.usedFallback, true);
  assert.equal(decision.targetLine?.id, 'wa-line-suporte-fin');
  assert.equal(decision.attendantName, 'Carlos Eduardo');
});

test('computeWhatsappMonitoringSnapshot computes connected counts, category counts, and per-line active chats', () => {
  const lines = createDefaultWhatsappLines();
  lines[2] = { ...lines[2], active: false, connectionStatus: 'disconnected' };
  const rules = createDefaultOverflowRules(lines);

  const contacts: CrmContact[] = [
    {
      id: 'ct-1',
      name: 'Ana Paula',
      company: 'Alfa',
      phone: '(11) 99111-2222',
      email: 'ana@alfa.com',
      avatarInitials: 'AP',
      avatarTone: '#10B981',
      notes: '',
      createdAtIso: new Date().toISOString(),
    },
    {
      id: 'ct-2',
      name: 'Bruno Lima',
      company: 'Beta',
      phone: '(11) 99333-4444',
      email: 'bruno@beta.com',
      avatarInitials: 'BL',
      avatarTone: '#38BDF8',
      notes: '',
      createdAtIso: new Date().toISOString(),
    },
  ];
  const conversations: CrmConversation[] = [];
  const assignments = createSeededOverflowAssignments({ contacts, conversations, lines, rules });

  const snapshot = computeWhatsappMonitoringSnapshot({ lines, assignments });
  assert.equal(snapshot.totalLines, 3);
  assert.equal(snapshot.connectedLines, 2);
  assert.equal(snapshot.disconnectedLines, 1);
  assert.equal(snapshot.atendimentoLines, 2);
  assert.equal(snapshot.suporteFinanceiroLines, 1);
  assert.equal(snapshot.activeOverflowChats, 2);
});

test('rebalanceWaitingOverflows detects SLA breaches and redistributes waiting chats to available attendants', () => {
  const nowMs = Date.UTC(2026, 11, 1, 12, 0, 0);
  const lines = createDefaultWhatsappLines();
  const rules = createDefaultOverflowRules(lines);
  const contacts: CrmContact[] = [
    {
      id: 'ct-1',
      name: 'Ana Paula',
      company: 'Alfa',
      phone: '(11) 99111-2222',
      email: 'ana@alfa.com',
      avatarInitials: 'AP',
      avatarTone: '#10B981',
      notes: '',
      createdAtIso: new Date(nowMs).toISOString(),
    },
    {
      id: 'ct-2',
      name: 'Bruno Lima',
      company: 'Beta',
      phone: '(11) 99333-4444',
      email: 'bruno@beta.com',
      avatarInitials: 'BL',
      avatarTone: '#38BDF8',
      notes: '',
      createdAtIso: new Date(nowMs).toISOString(),
    },
    {
      id: 'ct-3',
      name: 'Carla Dias',
      company: 'Gama',
      phone: '(11) 99555-6666',
      email: 'carla@gama.com',
      avatarInitials: 'CD',
      avatarTone: '#F59E0B',
      notes: '',
      createdAtIso: new Date(nowMs).toISOString(),
    },
  ];
  const assignments = createSeededOverflowAssignments({
    contacts,
    conversations: [],
    lines,
    rules,
    nowMs,
  });

  const waitingItem = assignments.find((a) => a.status === 'aguardando');
  assert.ok(waitingItem);
  assert.equal(isAssignmentSlaBreached(waitingItem, rules, nowMs), true);

  const rebalanced = rebalanceWaitingOverflows({ assignments, lines, rules, nowMs });
  assert.equal(rebalanced.rebalancedCount, 1);
  assert.equal(
    rebalanced.assignments.filter((a) => a.status === 'aguardando').length,
    0,
  );
});

test('reassignOverflowConversation and updateOverflowAssignmentStatus update attendant, target line, and status immutably', () => {
  const lines = createDefaultWhatsappLines();
  const rules = createDefaultOverflowRules(lines);
  const contacts: CrmContact[] = [
    {
      id: 'ct-1',
      name: 'Ana Paula',
      company: 'Alfa',
      phone: '(11) 99111-2222',
      email: 'ana@alfa.com',
      avatarInitials: 'AP',
      avatarTone: '#10B981',
      notes: '',
      createdAtIso: new Date().toISOString(),
    },
  ];
  const assignments = createSeededOverflowAssignments({
    contacts,
    conversations: [],
    lines,
    rules,
  });
  const targetId = assignments[0].id;

  const reassigned = reassignOverflowConversation(assignments, targetId, lines[1]);
  assert.equal(reassigned[0].targetLineId, 'wa-line-atendente');
  assert.equal(reassigned[0].attendantName, 'Marina Alves');
  assert.equal(reassigned[0].targetCategory, 'atendimento');

  const resolved = updateOverflowAssignmentStatus(reassigned, targetId, 'resolvida');
  assert.equal(resolved[0].status, 'resolvida');
  assert.ok(resolved[0].resolvedAtIso);
});

