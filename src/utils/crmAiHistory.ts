import type { CrmApexState, CrmAutoResponderLog, CrmContact } from '../types/crmApex';
import { canonicalPhoneMatchKey } from './crmContactsSync';

export type AiHistoryDeliveryStatus = 'sucesso' | 'falha';
export type AiHistoryOrigin = 'auto_responder' | 'chat_ia';

export interface AiInteractionLogEntry {
  id: string;
  origin: AiHistoryOrigin;
  deliveryStatus: AiHistoryDeliveryStatus;
  contactId?: string;
  contactName: string;
  contactCompany: string;
  contactPhone: string;
  agentName: string;
  ruleId?: string;
  ruleName?: string;
  matchedKeywords: string[];
  incomingMessage: string;
  rawReplyBody: string;
  errorMessage?: string;
  createdAtIso: string;
  charCount: number;
  wordCount: number;
  lineCount: number;
  estimatedTokens: number;
}

export interface AiHistoryFilterOptions {
  search?: string;
  status?: 'todos' | AiHistoryDeliveryStatus;
  origin?: 'todos' | AiHistoryOrigin;
  contactKey?: 'todos' | string;
}

export interface AiHistorySummary {
  totalInteractions: number;
  successCount: number;
  failureCount: number;
  successRatePct: number;
  uniqueContactsCount: number;
  autoResponderCount: number;
  directChatCount: number;
}

function normalizeSearch(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function computeRawStats(raw: string): {
  charCount: number;
  wordCount: number;
  lineCount: number;
  estimatedTokens: number;
} {
  const text = String(raw || '');
  const charCount = text.length;
  const trimmed = text.trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;
  const lineCount = text ? text.split(/\r?\n/).length : 0;
  const estimatedTokens = charCount > 0 ? Math.max(1, Math.ceil(charCount / 4)) : 0;
  return { charCount, wordCount, lineCount, estimatedTokens };
}

function resolveContact(
  contacts: CrmContact[],
  contactId?: string,
  phone?: string,
  name?: string,
): CrmContact | undefined {
  if (contactId) {
    const byId = contacts.find((c) => c.id === contactId);
    if (byId) return byId;
  }
  const phoneKey = canonicalPhoneMatchKey(phone || '');
  if (phoneKey) {
    const byPhone = contacts.find((c) => canonicalPhoneMatchKey(c.phone) === phoneKey);
    if (byPhone) return byPhone;
  }
  if (name?.trim()) {
    const normName = normalizeSearch(name);
    const byName = contacts.find((c) => normalizeSearch(c.name) === normName);
    if (byName) return byName;
  }
  return undefined;
}

function isSameInteraction(
  autoLog: AiInteractionLogEntry,
  chatMsgCreatedAtIso: string,
  chatMsgContactId: string,
  chatMsgBody: string,
): boolean {
  const logMs = Date.parse(autoLog.createdAtIso);
  const msgMs = Date.parse(chatMsgCreatedAtIso);
  if (Number.isNaN(logMs) || Number.isNaN(msgMs)) return false;
  if (Math.abs(logMs - msgMs) > 120_000) return false;
  if (autoLog.contactId && autoLog.contactId !== chatMsgContactId) return false;

  const cleanLog = normalizeSearch(autoLog.rawReplyBody).replace(/\.{3}$/, '').slice(0, 48);
  const cleanMsg = normalizeSearch(chatMsgBody).slice(0, 48);
  if (!cleanLog || !cleanMsg) return false;
  return cleanMsg.startsWith(cleanLog) || cleanLog.startsWith(cleanMsg);
}

/**
 * Unifies all AI interaction logs from both Auto-Responder executions and direct AI chat
 * messages in conversations, deduplicating overlaps while preserving full raw message bodies
 * and explicit delivery status (sucesso/falha).
 */
export function buildAiInteractionLogs(crmState: CrmApexState): AiInteractionLogEntry[] {
  const contacts = crmState.contacts || [];
  const autoLogs: CrmAutoResponderLog[] = crmState.autoResponderLogs || [];
  const entries: AiInteractionLogEntry[] = [];

  for (const log of autoLogs) {
    const matchedContact = resolveContact(contacts, log.contactId, log.contactPhone, log.contactName);
    const rawReplyBody = (log.fullReplyBody || log.replyExcerpt || '').trim();
    const incomingMessage = (log.fullIncomingBody || log.incomingExcerpt || '').trim();
    const hasError = Boolean(log.errorMessage?.trim());
    const deliveryStatus: AiHistoryDeliveryStatus =
      log.deliveredWhatsapp && !hasError ? 'sucesso' : 'falha';
    const errorMessage =
      deliveryStatus === 'falha'
        ? log.errorMessage?.trim() ||
          'WhatsApp indisponível ou não conectado no momento do envio (salvo apenas no CRM).'
        : undefined;

    entries.push({
      id: log.id,
      origin: 'auto_responder',
      deliveryStatus,
      contactId: matchedContact?.id || log.contactId,
      contactName: matchedContact?.name || log.contactName || 'Contato WhatsApp',
      contactCompany: matchedContact?.company || '',
      contactPhone: matchedContact?.phone || log.contactPhone || '',
      agentName: log.agentName || 'Auto-Responder IA',
      ruleId: log.ruleId,
      ruleName: log.ruleName,
      matchedKeywords: Array.isArray(log.matchedKeywords) ? log.matchedKeywords : [],
      incomingMessage,
      rawReplyBody,
      errorMessage,
      createdAtIso: log.createdAtIso,
      ...computeRawStats(rawReplyBody),
    });
  }

  for (const conv of crmState.conversations || []) {
    const contact = contacts.find((c) => c.id === conv.contactId);
    const sortedMsgs = [...(conv.messages || [])].sort((a, b) =>
      a.createdAtIso.localeCompare(b.createdAtIso),
    );

    for (let i = 0; i < sortedMsgs.length; i += 1) {
      const msg = sortedMsgs[i];
      if (msg.sender !== 'ia') continue;

      // Find the most recent preceding client message in the same conversation
      let incomingMessage = '';
      for (let j = i - 1; j >= 0; j -= 1) {
        if (sortedMsgs[j].sender === 'cliente') {
          incomingMessage = sortedMsgs[j].body;
          break;
        }
      }

      // Check if this conversation message corresponds to an existing Auto-Responder log entry
      const existingIdx = entries.findIndex(
        (e) =>
          e.origin === 'auto_responder' &&
          isSameInteraction(e, msg.createdAtIso, conv.contactId, msg.body),
      );

      if (existingIdx >= 0) {
        const existing = entries[existingIdx];
        const richerReply =
          msg.body.length > existing.rawReplyBody.length ? msg.body : existing.rawReplyBody;
        const richerIncoming =
          incomingMessage.length > existing.incomingMessage.length
            ? incomingMessage
            : existing.incomingMessage;
        entries[existingIdx] = {
          ...existing,
          contactId: existing.contactId || conv.contactId,
          rawReplyBody: richerReply,
          incomingMessage: richerIncoming,
          errorMessage: existing.errorMessage || msg.whatsappError,
          ...computeRawStats(richerReply),
        };
        continue;
      }

      const hasError = Boolean(msg.whatsappError?.trim());
      const deliveryStatus: AiHistoryDeliveryStatus =
        msg.whatsappDelivered && !hasError ? 'sucesso' : 'falha';
      const errorMessage =
        deliveryStatus === 'falha'
          ? msg.whatsappError?.trim() ||
            'Mensagem gerada pela IA sem confirmação de entrega no WhatsApp.'
          : undefined;

      entries.push({
        id: `chat-${msg.id}`,
        origin: 'chat_ia',
        deliveryStatus,
        contactId: contact?.id || conv.contactId,
        contactName: contact?.name || 'Contato WhatsApp',
        contactCompany: contact?.company || '',
        contactPhone: contact?.phone || '',
        agentName: msg.senderName || 'Agente IA',
        matchedKeywords: [],
        incomingMessage,
        rawReplyBody: msg.body,
        errorMessage,
        createdAtIso: msg.createdAtIso,
        ...computeRawStats(msg.body),
      });
    }
  }

  return entries.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export function getContactFilterKey(entry: AiInteractionLogEntry): string {
  if (entry.contactId) return entry.contactId;
  const phoneKey = canonicalPhoneMatchKey(entry.contactPhone);
  if (phoneKey) return `phone:${phoneKey}`;
  return `name:${normalizeSearch(entry.contactName)}`;
}

export function filterAiInteractionLogs(
  logs: AiInteractionLogEntry[],
  filters?: AiHistoryFilterOptions,
): AiInteractionLogEntry[] {
  const status = filters?.status || 'todos';
  const origin = filters?.origin || 'todos';
  const contactKey = filters?.contactKey || 'todos';
  const q = normalizeSearch(filters?.search || '');

  return logs.filter((entry) => {
    if (status !== 'todos' && entry.deliveryStatus !== status) return false;
    if (origin !== 'todos' && entry.origin !== origin) return false;
    if (contactKey !== 'todos' && getContactFilterKey(entry) !== contactKey) return false;

    if (q) {
      const haystack = normalizeSearch(
        [
          entry.contactName,
          entry.contactCompany,
          entry.contactPhone,
          entry.agentName,
          entry.ruleName || '',
          entry.matchedKeywords.join(' '),
          entry.incomingMessage,
          entry.rawReplyBody,
          entry.errorMessage || '',
        ].join(' '),
      );
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

export function computeAiHistorySummary(logs: AiInteractionLogEntry[]): AiHistorySummary {
  const totalInteractions = logs.length;
  let successCount = 0;
  let failureCount = 0;
  let autoResponderCount = 0;
  let directChatCount = 0;
  const uniqueContacts = new Set<string>();

  for (const item of logs) {
    if (item.deliveryStatus === 'sucesso') successCount += 1;
    else failureCount += 1;

    if (item.origin === 'auto_responder') autoResponderCount += 1;
    else directChatCount += 1;

    uniqueContacts.add(getContactFilterKey(item));
  }

  const successRatePct =
    totalInteractions > 0
      ? Math.round((successCount / totalInteractions) * 1000) / 10
      : 0;

  return {
    totalInteractions,
    successCount,
    failureCount,
    successRatePct,
    uniqueContactsCount: uniqueContacts.size,
    autoResponderCount,
    directChatCount,
  };
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAiHistoryToCsv(logs: AiInteractionLogEntry[]): string {
  const headers = [
    'ID',
    'Data/Hora',
    'Status de Envio',
    'Origem',
    'Contato',
    'Telefone',
    'Agente de IA',
    'Regra / Gatilho',
    'Mensagem Recebida',
    'Mensagem Bruta Enviada',
    'Detalhe do Erro',
  ];

  const rows = logs.map((entry) => [
    entry.id,
    entry.createdAtIso,
    entry.deliveryStatus === 'sucesso' ? 'Sucesso' : 'Falha',
    entry.origin === 'auto_responder' ? 'Auto-Responder' : 'Chat IA',
    entry.contactName,
    entry.contactPhone,
    entry.agentName,
    entry.ruleName || '',
    entry.incomingMessage,
    entry.rawReplyBody,
    entry.errorMessage || '',
  ]);

  const lines = [headers, ...rows].map((cols) => cols.map(escapeCsvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}`;
}
