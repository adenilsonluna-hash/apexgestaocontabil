import type { Client } from '../types/apex.js';
import type {
  CrmApexState,
  CrmBroadcastAudienceType,
  CrmBroadcastRecurrence,
  CrmScheduledBroadcast,
} from '../types/crmApex.js';
import { canonicalPhoneMatchKey } from './crmContactsSync.js';
import { normalizeWhatsappPhone } from './crmApexEngine.js';
import { hasContactReceivedOutboundMessage } from './crmMessageButtons.js';

export interface ResolvedBroadcastRecipient {
  contactId?: string;
  name: string;
  company: string;
  phone: string;
  phoneDigits: string;
  whatsappJid?: string;
}

export interface BroadcastSummaryMetrics {
  totalCampaigns: number;
  scheduledActiveCount: number;
  completedCount: number;
  totalMessagesSent: number;
  totalMessagesFailed: number;
  deliverySuccessRatePct: number;
}

export const BROADCAST_RECURRENCE_LABELS: Record<CrmBroadcastRecurrence, string> = {
  unico: 'Disparo único',
  diario: 'Diário',
  semanal: 'Semanal',
  mensal: 'Mensal',
};

export const BROADCAST_AUDIENCE_LABELS: Record<CrmBroadcastAudienceType, string> = {
  lista_importada: 'Lista importada (CSV, Google, WhatsApp ou vCard)',
  nunca_enviei: 'Pessoas que nunca enviei mensagem (1º contato)',
  contatos_selecionados: 'Contatos selecionados manualmente',
  etapa_kanban: 'Leads por etapa do Funil Kanban',
  origem_contato: 'Contatos por origem',
  clientes_erp: 'Empresas clientes cadastradas',
  todos_contatos: 'Toda a base de contatos CRM',
};

export function interpolateBroadcastTemplate(
  template: string,
  recipient: { name: string; company?: string; phone?: string },
  nowDate = new Date(),
): string {
  const fullName = (recipient.name || 'Cliente').trim();
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const company = (recipient.company || 'sua empresa').trim();
  const phone = (recipient.phone || '').trim();
  const formattedDate = nowDate.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  return String(template || '')
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, firstName)
    .replace(/\{\{\s*nome\s*\}\}/gi, fullName)
    .replace(/\{\{\s*empresa\s*\}\}/gi, company)
    .replace(/\{\{\s*telefone\s*\}\}/gi, phone)
    .replace(/\{\{\s*data\s*\}\}/gi, formattedDate);
}

/**
 * Resolves and deduplicates the target audience of a scheduled broadcast
 * across CRM contacts, Kanban funnel stages, or ERP registered companies.
 */
export function resolveBroadcastRecipients(
  broadcast: Pick<
    CrmScheduledBroadcast,
    | 'audienceType'
    | 'targetContactIds'
    | 'targetStageId'
    | 'targetSource'
    | 'importedSourceFilter'
    | 'onlyFirstContact'
  >,
  crmState: Pick<CrmApexState, 'contacts' | 'deals'> & Partial<Pick<CrmApexState, 'conversations'>>,
  erpClients: Client[] = [],
): ResolvedBroadcastRecipient[] {
  const dedup = new Map<string, ResolvedBroadcastRecipient>();
  const conversations = crmState.conversations || [];
  const onlyNeverMessaged =
    broadcast.audienceType === 'nunca_enviei' || Boolean(broadcast.onlyFirstContact);

  const pushCandidate = (candidate: {
    contactId?: string;
    name: string;
    company?: string;
    phone?: string;
    whatsappJid?: string;
    optedOut?: boolean;
  }) => {
    if (candidate.optedOut) return;
    if (
      onlyNeverMessaged &&
      candidate.contactId &&
      hasContactReceivedOutboundMessage(candidate.contactId, conversations)
    ) {
      return;
    }
    const normalized = normalizeWhatsappPhone(candidate.phone || '');
    if (!normalized.digits || normalized.digits.length < 10) return;
    const key = canonicalPhoneMatchKey(normalized.digits) || normalized.digits;
    if (dedup.has(key)) return;
    dedup.set(key, {
      contactId: candidate.contactId,
      name: candidate.name || 'Contato',
      company: candidate.company || '',
      phone: normalized.formatted || candidate.phone || '',
      phoneDigits: normalized.digits,
      whatsappJid: candidate.whatsappJid,
    });
  };

  if (broadcast.audienceType === 'lista_importada') {
    const importedSources = new Set(['csv', 'vcard', 'google', 'whatsapp']);
    const subFilter = broadcast.importedSourceFilter || 'todos_importados';
    const hasExplicitSelection =
      Array.isArray(broadcast.targetContactIds) && broadcast.targetContactIds.length > 0;
    const selectedSet = new Set(broadcast.targetContactIds || []);

    for (const c of crmState.contacts || []) {
      const src = c.source || 'manual';
      const matchesOrigin =
        subFilter === 'todos_importados' ? importedSources.has(src) : src === subFilter;
      if (!matchesOrigin) continue;
      if (hasExplicitSelection && !selectedSet.has(c.id)) continue;
      pushCandidate({
        contactId: c.id,
        name: c.name,
        company: c.company,
        phone: c.phone,
        whatsappJid: c.whatsappJid,
        optedOut: c.optedOut,
      });
    }
  } else if (broadcast.audienceType === 'nunca_enviei') {
    for (const c of crmState.contacts || []) {
      if (c.optedOut) continue;
      if (hasContactReceivedOutboundMessage(c.id, conversations)) continue;
      pushCandidate({
        contactId: c.id,
        name: c.name,
        company: c.company,
        phone: c.phone,
        whatsappJid: c.whatsappJid,
        optedOut: c.optedOut,
      });
    }
  } else if (broadcast.audienceType === 'contatos_selecionados') {
    const idSet = new Set(broadcast.targetContactIds || []);
    for (const c of crmState.contacts || []) {
      if (idSet.has(c.id)) {
        pushCandidate({
          contactId: c.id,
          name: c.name,
          company: c.company,
          phone: c.phone,
          whatsappJid: c.whatsappJid,
          optedOut: c.optedOut,
        });
      }
    }
  } else if (broadcast.audienceType === 'etapa_kanban') {
    const stageId = broadcast.targetStageId;
    const contactIdsInStage = new Set(
      (crmState.deals || [])
        .filter((d) => !stageId || d.stageId === stageId)
        .map((d) => d.contactId),
    );
    for (const c of crmState.contacts || []) {
      if (contactIdsInStage.has(c.id)) {
        pushCandidate({
          contactId: c.id,
          name: c.name,
          company: c.company,
          phone: c.phone,
          whatsappJid: c.whatsappJid,
          optedOut: c.optedOut,
        });
      }
    }
  } else if (broadcast.audienceType === 'origem_contato') {
    const source = broadcast.targetSource;
    for (const c of crmState.contacts || []) {
      const effectiveSource = c.source || 'manual';
      if (!source || effectiveSource === source) {
        pushCandidate({
          contactId: c.id,
          name: c.name,
          company: c.company,
          phone: c.phone,
          whatsappJid: c.whatsappJid,
          optedOut: c.optedOut,
        });
      }
    }
  } else if (broadcast.audienceType === 'clientes_erp') {
    const crmByPhone = new Map(
      (crmState.contacts || [])
        .map((c) => [canonicalPhoneMatchKey(c.phone), c] as const)
        .filter(([k]) => Boolean(k)),
    );
    for (const client of erpClients) {
      const tel = client.tel || '';
      const key = canonicalPhoneMatchKey(tel);
      const matchedCrm = key ? crmByPhone.get(key) : undefined;
      pushCandidate({
        contactId: matchedCrm?.id,
        name: client.nome,
        company: client.nome,
        phone: tel,
        whatsappJid: matchedCrm?.whatsappJid,
        optedOut: matchedCrm?.optedOut,
      });
    }
  } else {
    // todos_contatos
    for (const c of crmState.contacts || []) {
      pushCandidate({
        contactId: c.id,
        name: c.name,
        company: c.company,
        phone: c.phone,
        whatsappJid: c.whatsappJid,
        optedOut: c.optedOut,
      });
    }
  }

  return Array.from(dedup.values());
}

export function computeNextRecurrenceIso(
  currentIso: string,
  recurrence: CrmBroadcastRecurrence,
): string | null {
  if (recurrence === 'unico') return null;
  const base = new Date(currentIso);
  if (Number.isNaN(base.getTime())) return null;

  const next = new Date(base.getTime());
  if (recurrence === 'diario') {
    next.setDate(next.getDate() + 1);
  } else if (recurrence === 'semanal') {
    next.setDate(next.getDate() + 7);
  } else if (recurrence === 'mensal') {
    next.setMonth(next.getMonth() + 1);
  }
  return next.toISOString();
}

export function findDueScheduledBroadcasts(
  broadcasts: CrmScheduledBroadcast[],
  nowMs = Date.now(),
): CrmScheduledBroadcast[] {
  return (broadcasts || []).filter((item) => {
    if (item.status !== 'agendado') return false;
    const dueMs = Date.parse(item.scheduledForIso);
    if (Number.isNaN(dueMs)) return false;
    return dueMs <= nowMs;
  });
}

export function computeBroadcastSummary(
  broadcasts: CrmScheduledBroadcast[],
): BroadcastSummaryMetrics {
  const list = broadcasts || [];
  let scheduledActiveCount = 0;
  let completedCount = 0;
  let totalMessagesSent = 0;
  let totalMessagesFailed = 0;

  for (const item of list) {
    if (item.status === 'agendado' || item.status === 'enviando') {
      scheduledActiveCount += 1;
    }
    if (item.status === 'concluido' || item.status === 'parcial') {
      completedCount += 1;
    }
    totalMessagesSent += Math.max(0, Number(item.sentCount) || 0);
    totalMessagesFailed += Math.max(0, Number(item.failedCount) || 0);
  }

  const totalAttempted = totalMessagesSent + totalMessagesFailed;
  const deliverySuccessRatePct =
    totalAttempted > 0
      ? Math.round((totalMessagesSent / totalAttempted) * 1000) / 10
      : 0;

  return {
    totalCampaigns: list.length,
    scheduledActiveCount,
    completedCount,
    totalMessagesSent,
    totalMessagesFailed,
    deliverySuccessRatePct,
  };
}

export function createSeededScheduledBroadcasts(
  nowMs = Date.now(),
): CrmScheduledBroadcast[] {
  const in2Hours = new Date(nowMs + 2 * 60 * 60_000).toISOString();
  const in1Day = new Date(nowMs + 26 * 60 * 60_000).toISOString();
  const yesterday = new Date(nowMs - 22 * 60 * 60_000).toISOString();

  return [
    {
      id: 'bcast-seed-1',
      title: 'Lembrete Mensal — Guias DAS & Obrigações Fiscais',
      messageTemplate:
        'Olá, {{primeiro_nome}}! Tudo bem?\n\nPassando para avisar que as guias fiscais da {{empresa}} já estão disponíveis no seu Portal do Cliente APEX. Caso precise de 2ª via ou suporte, responda esta mensagem por aqui mesmo.',
      audienceType: 'todos_contatos',
      targetContactIds: [],
      scheduledForIso: in2Hours,
      recurrence: 'mensal',
      intervalSeconds: 4,
      status: 'agendado',
      createdBy: 'Equipe APEX',
      createdAtIso: yesterday,
      updatedAtIso: yesterday,
      totalRecipients: 3,
      sentCount: 0,
      failedCount: 0,
      results: [],
    },
    {
      id: 'bcast-seed-2',
      title: 'Follow-up Propostas Comerciais em Aberto',
      messageTemplate:
        'Olá, {{primeiro_nome}}! Seguimos à disposição sobre a proposta contábil enviada para a {{empresa}}. Podemos agendar 10 minutos hoje para tirar qualquer dúvida sobre escopo ou migração?',
      audienceType: 'etapa_kanban',
      targetContactIds: [],
      targetStageId: 'st-proposta',
      scheduledForIso: in1Day,
      recurrence: 'semanal',
      intervalSeconds: 5,
      status: 'agendado',
      createdBy: 'Equipe APEX',
      createdAtIso: yesterday,
      updatedAtIso: yesterday,
      totalRecipients: 1,
      sentCount: 0,
      failedCount: 0,
      results: [],
    },
    {
      id: 'bcast-seed-3',
      title: 'Boas-vindas e Canal Oficial WhatsApp APEX',
      messageTemplate:
        'Olá, {{primeiro_nome}}! Este é o canal oficial de atendimento da APEX Contabilidade para a {{empresa}}. Por aqui você recebe guias, lembretes e suporte direto com nossa equipe.',
      audienceType: 'contatos_selecionados',
      targetContactIds: ['ct-1', 'ct-2'],
      scheduledForIso: yesterday,
      recurrence: 'unico',
      intervalSeconds: 3,
      status: 'concluido',
      createdBy: 'Equipe APEX',
      createdAtIso: new Date(nowMs - 48 * 60 * 60_000).toISOString(),
      updatedAtIso: yesterday,
      lastRunAtIso: yesterday,
      totalRecipients: 2,
      sentCount: 2,
      failedCount: 0,
      results: [
        {
          contactId: 'ct-1',
          contactName: 'Marina Vasconcelos',
          contactPhone: '+55 (11) 99142-8830',
          status: 'enviado',
          renderedBody:
            'Olá, Marina! Este é o canal oficial de atendimento da APEX Contabilidade para a TechNova Soluções Digitais Ltda. Por aqui você recebe guias, lembretes e suporte direto com nossa equipe.',
          sentAtIso: yesterday,
        },
        {
          contactId: 'ct-2',
          contactName: 'Ricardo Alencar',
          contactPhone: '+55 (11) 97721-5410',
          status: 'enviado',
          renderedBody:
            'Olá, Ricardo! Este é o canal oficial de atendimento da APEX Contabilidade para a Grupo Alencar Logística S/A. Por aqui você recebe guias, lembretes e suporte direto com nossa equipe.',
          sentAtIso: yesterday,
        },
      ],
    },
  ];
}
