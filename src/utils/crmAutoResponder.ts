import type {
  CrmAiAgent,
  CrmAiSystemInstructions,
  CrmApexState,
  CrmAutoResponderRule,
  CrmMessageSender,
  WhatsappConnectionStatus,
} from '../types/crmApex';
import {
  compileAgentKnowledgeContext,
  compileAgentSystemPrompt,
} from './crmApexEngine';
import { normalizeAiGenerationParams } from './crmAiParams';
import { resolveAutoResponderDynamicConfig } from './crmSystemInstructions';

export interface AutoResponderMatchResult {
  rule: CrmAutoResponderRule;
  matchedKeywords: string[];
}

export interface WhatsappBridgeMetricsInput {
  status: WhatsappConnectionStatus;
  mode?: 'baileys' | 'evolution';
  phoneNumber?: string;
  profileName?: string;
  connectedAtIso?: string | null;
  contactsCount?: number;
  serverSentCount?: number;
  serverReceivedTodayCount?: number;
  lastCheckedAtIso?: string | null;
}

export interface WhatsappHourlyBucket {
  hourLabel: string;
  hour: number;
  enviadas: number;
  recebidas: number;
}

export interface WhatsappRecentMessageItem {
  id: string;
  conversationId: string;
  contactId: string;
  contactName: string;
  contactPhone: string;
  sender: CrmMessageSender;
  body: string;
  createdAtIso: string;
  whatsappDelivered?: boolean;
}

export interface WhatsappDashboardMetrics {
  isOnline: boolean;
  statusLabel: 'Online' | 'Offline' | 'Conectando' | 'Aguardando QR Code' | 'Erro';
  rawStatus: WhatsappConnectionStatus;
  totalMessagesSent: number;
  sentByHuman: number;
  sentByAi: number;
  sentToday: number;
  receivedToday: number;
  totalReceived: number;
  openConversations: number;
  unreadMessages: number;
  totalContacts: number;
  activeAutoResponderRules: number;
  totalAutoResponderRules: number;
  totalAutoRepliesTriggered: number;
  hourlyToday: WhatsappHourlyBucket[];
  recentActivity: WhatsappRecentMessageItem[];
}

/**
 * Strips accents/diacritics, normalizes whitespace, and lowercases text
 * for reliable Portuguese keyword matching (e.g. "impostos", "2ª via", "certidão").
 */
export function normalizeKeywordText(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a comma/semicolon/newline separated string into clean deduplicated keywords.
 */
export function parseKeywordsInput(raw: string): string[] {
  const parts = String(raw || '')
    .split(/[,;\n]+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0);

  const seen = new Set<string>();
  const result: string[] = [];
  for (const kw of parts) {
    const norm = normalizeKeywordText(kw);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    result.push(kw);
  }
  return result;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function messageContainsKeyword(normalizedMsg: string, normalizedKeyword: string): boolean {
  if (!normalizedKeyword) return false;
  // Multi-word phrase or special characters: direct substring check
  if (normalizedKeyword.includes(' ') || /[^a-z0-9]/i.test(normalizedKeyword)) {
    return normalizedMsg.includes(normalizedKeyword);
  }
  // Single word: match whole word or plural stem (e.g. "imposto" matches "impostos", "boleto" matches "boletos")
  const regex = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(normalizedKeyword)}(?:s|es)?(?:$|[^a-z0-9])`, 'i');
  return regex.test(normalizedMsg);
}

/**
 * Evaluates enabled Auto-Responder rules in order and returns the first match
 * that is not currently inside per-contact cooldown.
 */
export function matchAutoResponderRule(
  messageText: string,
  rules: CrmAutoResponderRule[],
  options?: {
    contactKey?: string;
    lastTriggeredByRuleContact?: Record<string, number>;
    nowMs?: number;
  },
): AutoResponderMatchResult | null {
  const normalizedMsg = normalizeKeywordText(messageText);
  if (!normalizedMsg) return null;

  const nowMs = options?.nowMs ?? Date.now();
  const contactKey = options?.contactKey;
  const lastMap = options?.lastTriggeredByRuleContact;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const cleanKeywords = (rule.keywords || []).filter((k) => normalizeKeywordText(k).length > 0);
    if (cleanKeywords.length === 0) continue;

    if (contactKey && lastMap && rule.cooldownMinutes > 0) {
      const key = `${rule.id}::${contactKey}`;
      const lastMs = lastMap[key];
      if (typeof lastMs === 'number' && nowMs - lastMs < rule.cooldownMinutes * 60_000) {
        continue;
      }
    }

    const matched: string[] = [];
    if (rule.matchMode === 'exact') {
      for (const kw of cleanKeywords) {
        if (normalizedMsg === normalizeKeywordText(kw)) {
          matched.push(kw);
        }
      }
      if (matched.length > 0) {
        return { rule, matchedKeywords: matched };
      }
    } else if (rule.matchMode === 'all') {
      let allMatched = true;
      for (const kw of cleanKeywords) {
        if (messageContainsKeyword(normalizedMsg, normalizeKeywordText(kw))) {
          matched.push(kw);
        } else {
          allMatched = false;
          break;
        }
      }
      if (allMatched && matched.length > 0) {
        return { rule, matchedKeywords: matched };
      }
    } else {
      // 'any'
      for (const kw of cleanKeywords) {
        if (messageContainsKeyword(normalizedMsg, normalizeKeywordText(kw))) {
          matched.push(kw);
        }
      }
      if (matched.length > 0) {
        return { rule, matchedKeywords: matched };
      }
    }
  }

  return null;
}

export function renderFixedAutoReplyTemplate(
  template: string,
  contactName: string,
  companyName?: string,
): string {
  const firstName = (contactName || 'Cliente').trim().split(/\s+/)[0] || 'Cliente';
  return String(template || '')
    .replace(/\{nome\}/gi, firstName)
    .replace(/\{nome_completo\}/gi, contactName || 'Cliente')
    .replace(/\{empresa\}/gi, companyName || 'sua empresa')
    .trim();
}

export function buildAutoResponderCopilotPayload(params: {
  rule: CrmAutoResponderRule;
  agent: CrmAiAgent;
  matchedKeywords: string[];
  incomingMessage: string;
  contactName: string;
  companyName?: string;
  systemInstructions?: CrmAiSystemInstructions | null;
  history?: Array<{
    sender: string;
    senderName: string;
    body: string;
    createdAtIso?: string;
  }>;
}) {
  const {
    rule,
    agent,
    matchedKeywords,
    incomingMessage,
    contactName,
    companyName,
    systemInstructions,
    history,
  } = params;
  const prior = (history || []).slice(-8);
  const messages = [
    ...prior,
    {
      sender: 'cliente',
      senderName: contactName || 'Cliente',
      body: incomingMessage,
      createdAtIso: new Date().toISOString(),
    },
  ];

  const guidanceParts = [
    `Regra de Auto-Responder acionada: "${rule.name}".`,
    matchedKeywords.length > 0
      ? `Palavras-chave detectadas na mensagem do cliente: ${matchedKeywords.join(', ')}.`
      : '',
    rule.aiGuidance?.trim()
      ? `Instrução específica para esta resposta automática:\n${rule.aiGuidance.trim()}`
      : '',
  ].filter(Boolean);

  const aiParams = normalizeAiGenerationParams(agent);
  const resolved = resolveAutoResponderDynamicConfig({
    agent,
    baseAgentPrompt: compileAgentSystemPrompt(agent),
    baseKnowledgeContext: compileAgentKnowledgeContext(agent),
    systemInstructions,
  });

  return {
    action: 'auto_reply' as const,
    contactName: contactName || 'Cliente',
    companyName:
      companyName ||
      (resolved.usesDynamicInstructions && systemInstructions?.companyName?.trim()
        ? systemInstructions.companyName.trim()
        : 'Cliente WhatsApp'),
    messages,
    agentPrompt: resolved.effectiveAgentPrompt,
    toneOfVoice: resolved.effectiveToneDirective,
    toneInstructions: resolved.effectiveToneInstructions,
    knowledgeBase: resolved.effectiveKnowledgeBase,
    ruleGuidance: guidanceParts.join('\n'),
    matchedKeywords,
    model: agent.model || 'gemini-4-hydrogen',
    temperature: aiParams.temperature,
    maxOutputTokens: aiParams.maxOutputTokens,
  };
}

export function createDefaultAutoResponderRules(
  defaultAgentId = 'ai-sdr',
  nowIso = new Date().toISOString(),
): CrmAutoResponderRule[] {
  return [
    {
      id: 'ar-boleto',
      name: '2ª Via de Boleto & Cobrança',
      enabled: true,
      keywords: ['boleto', 'fatura', '2ª via', 'segunda via', 'pagamento'],
      matchMode: 'any',
      responseMode: 'ai_persona',
      agentId: defaultAgentId,
      aiGuidance:
        'Acolha o pedido de boleto/fatura, explique que o documento também fica disponível no Portal do Cliente APEX e solicite o CNPJ ou competência desejada para agilizar o envio imediato pelo financeiro.',
      fixedReply:
        'Olá {nome}! Recebemos seu pedido de boleto. Informe o CNPJ ou mês de referência para reenviarmos sua guia atualizada agora mesmo.',
      cooldownMinutes: 10,
      triggerCount: 0,
      updatedAtIso: nowIso,
    },
    {
      id: 'ar-imposto',
      name: 'Dúvidas sobre Impostos & Guias',
      enabled: true,
      keywords: ['imposto', 'impostos', 'das', 'darf', 'guia', 'tributo'],
      matchMode: 'any',
      responseMode: 'ai_persona',
      agentId: defaultAgentId,
      aiGuidance:
        'Esclareça dúvidas gerais sobre guias e tributos (DAS, DARF, Simples Nacional, Fator R, Lucro Presumido/Real) mantendo a persona da empresa e peça o CNPJ/competência para confirmar o status exato da guia.',
      fixedReply:
        'Olá {nome}! Sobre impostos e guias fiscais, nossa equipe fiscal já pode verificar sua competência. Qual o nome da empresa ou CNPJ?',
      cooldownMinutes: 10,
      triggerCount: 0,
      updatedAtIso: nowIso,
    },
    {
      id: 'ar-planos',
      name: 'Orçamento & Planos Contábeis',
      enabled: true,
      keywords: ['plano', 'planos', 'preço', 'valor', 'orçamento', 'proposta'],
      matchMode: 'any',
      responseMode: 'ai_persona',
      agentId: defaultAgentId,
      aiGuidance:
        'Apresente de forma objetiva os planos da tabela na base de conhecimento e pergunte o regime tributário e número de colaboradores para indicar o plano ideal.',
      fixedReply:
        'Olá {nome}! Temos planos sob medida para MEI, Simples Nacional, Lucro Presumido e Real. Qual o regime atual da sua empresa?',
      cooldownMinutes: 15,
      triggerCount: 0,
      updatedAtIso: nowIso,
    },
  ];
}

function isSameLocalCalendarDay(iso: string, refDate: Date): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === refDate.getFullYear() &&
    d.getMonth() === refDate.getMonth() &&
    d.getDate() === refDate.getDate()
  );
}

/**
 * Aggregates real-time WhatsApp connection telemetry and message metrics
 * from CRM state + live server bridge snapshot.
 */
export function computeWhatsappMetrics(
  crmState: CrmApexState,
  bridge: WhatsappBridgeMetricsInput,
  nowMs = Date.now(),
): WhatsappDashboardMetrics {
  const nowDate = new Date(nowMs);
  const contactById = new Map(crmState.contacts.map((c) => [c.id, c]));

  let sentByHuman = 0;
  let sentByAi = 0;
  let sentToday = 0;
  let receivedToday = 0;
  let totalReceived = 0;
  let openConversations = 0;
  let unreadMessages = 0;

  const hourlyMap = new Map<number, { enviadas: number; recebidas: number }>();
  for (let h = 0; h < 24; h++) {
    hourlyMap.set(h, { enviadas: 0, recebidas: 0 });
  }

  const allActivities: WhatsappRecentMessageItem[] = [];

  for (const conv of crmState.conversations) {
    if (conv.status === 'aberta') openConversations += 1;
    unreadMessages += Math.max(0, Number(conv.unreadCount) || 0);
    const contact = contactById.get(conv.contactId);

    for (const msg of conv.messages) {
      if (msg.sender === 'nota') continue;

      const isToday = isSameLocalCalendarDay(msg.createdAtIso, nowDate);
      const msgDate = new Date(msg.createdAtIso);
      const hour = Number.isNaN(msgDate.getTime()) ? nowDate.getHours() : msgDate.getHours();

      if (msg.sender === 'cliente') {
        totalReceived += 1;
        if (isToday) {
          receivedToday += 1;
          const bucket = hourlyMap.get(hour);
          if (bucket) bucket.recebidas += 1;
        }
      } else if (msg.sender === 'humano' || msg.sender === 'ia') {
        if (msg.sender === 'humano') sentByHuman += 1;
        else sentByAi += 1;

        if (isToday) {
          sentToday += 1;
          const bucket = hourlyMap.get(hour);
          if (bucket) bucket.enviadas += 1;
        }
      }

      allActivities.push({
        id: msg.id,
        conversationId: conv.id,
        contactId: conv.contactId,
        contactName: contact?.name || msg.senderName || 'Contato WhatsApp',
        contactPhone: contact?.phone || '',
        sender: msg.sender,
        body: msg.body,
        createdAtIso: msg.createdAtIso,
        whatsappDelivered: msg.whatsappDelivered,
      });
    }
  }

  const crmTotalSent = sentByHuman + sentByAi;
  const totalMessagesSent = Math.max(crmTotalSent, Number(bridge.serverSentCount) || 0);
  const effectiveReceivedToday = Math.max(
    receivedToday,
    Number(bridge.serverReceivedTodayCount) || 0,
  );

  // Build compact 2-hour or full business-day hourly series covering 07h..22h + any active outside hour
  const currentHour = nowDate.getHours();
  const minHour = Math.min(8, currentHour);
  const maxHour = Math.max(20, currentHour);
  const hourlyToday: WhatsappHourlyBucket[] = [];
  for (let h = minHour; h <= maxHour; h++) {
    const b = hourlyMap.get(h) || { enviadas: 0, recebidas: 0 };
    hourlyToday.push({
      hour: h,
      hourLabel: `${String(h).padStart(2, '0')}h`,
      enviadas: b.enviadas,
      recebidas: b.recebidas,
    });
  }

  allActivities.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

  const rules = crmState.autoResponderRules || [];
  const activeAutoResponderRules = crmState.autoResponderEnabled === false
    ? 0
    : rules.filter((r) => r.enabled).length;
  const totalAutoRepliesTriggered = rules.reduce(
    (sum, r) => sum + (Number(r.triggerCount) || 0),
    0,
  );

  const isOnline = bridge.status === 'connected';
  const statusLabel: WhatsappDashboardMetrics['statusLabel'] =
    bridge.status === 'connected'
      ? 'Online'
      : bridge.status === 'connecting'
        ? 'Conectando'
        : bridge.status === 'qr_ready'
          ? 'Aguardando QR Code'
          : bridge.status === 'error'
            ? 'Erro'
            : 'Offline';

  return {
    isOnline,
    statusLabel,
    rawStatus: bridge.status,
    totalMessagesSent,
    sentByHuman,
    sentByAi,
    sentToday,
    receivedToday: effectiveReceivedToday,
    totalReceived,
    openConversations,
    unreadMessages,
    totalContacts: Math.max(crmState.contacts.length, Number(bridge.contactsCount) || 0),
    activeAutoResponderRules,
    totalAutoResponderRules: rules.length,
    totalAutoRepliesTriggered,
    hourlyToday,
    recentActivity: allActivities.slice(0, 8),
  };
}
