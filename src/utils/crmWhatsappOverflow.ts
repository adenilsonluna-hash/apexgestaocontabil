import type {
  CrmContact,
  CrmConversation,
  CrmOverflowAiIntent,
  CrmOverflowAssignment,
  CrmOverflowAssignmentStatus,
  CrmOverflowFlowStatus,
  CrmOverflowTriggerMode,
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  CrmWhatsappLineConnectionStatus,
  CrmWhatsappOverflowRule,
} from '../types/crmApex.js';
import {
  formatWhatsappPhoneDisplay,
  inferWhatsappLineCategory,
  WHATSAPP_LINE_CATEGORY_LABELS,
} from './crmWhatsappMulti.js';
import { uid } from './format.js';

export const OVERFLOW_FLOW_STATUS_META: Record<
  CrmOverflowFlowStatus,
  { label: string; shortLabel: string; description: string }
> = {
  aguardando_humano: {
    label: 'Cliente pediu atendente',
    shortLabel: 'Pediu Atendente',
    description: 'Quando o lead solicita atendimento humano ou escolhe a opção de falar com a equipe.',
  },
  duvida_financeira: {
    label: 'Dúvida financeira / Suporte',
    shortLabel: 'Suporte / Financeiro',
    description: 'Quando o fluxo identifica boletos, 2ª via, notas fiscais, guias ou suporte técnico.',
  },
  em_triagem: {
    label: 'Em triagem automática',
    shortLabel: 'Em Triagem',
    description: 'Conversas ainda na etapa de qualificação inicial que precisam de apoio humano.',
  },
  sem_resposta_atendente: {
    label: 'Atendente ocupado / SLA excedido',
    shortLabel: 'SLA / Ocupado',
    description: 'Transbordo automático quando o atendente principal está ocupado ou excedeu o tempo de resposta.',
  },
  fora_horario: {
    label: 'Fora do horário comercial',
    shortLabel: 'Fora do Horário',
    description: 'Encaminhamento para plantão ou fila priorizada do próximo expediente.',
  },
  fluxo_finalizado: {
    label: 'Fluxo concluído (pronto para fechamento)',
    shortLabel: 'Fluxo Concluído',
    description: 'Quando o lead concluiu todas as etapas de qualificação e está pronto para proposta.',
  },
};

export const OVERFLOW_TRIGGER_MODE_META: Record<
  CrmOverflowTriggerMode,
  { label: string; shortLabel: string; description: string }
> = {
  intencao_ia: {
    label: 'Intenção identificada pela IA',
    shortLabel: 'Intenção IA',
    description: 'Aciona o transbordo quando a IA classifica a intenção da mensagem acima da confiança mínima.',
  },
  palavras_chave: {
    label: 'Gatilho por palavras-chave',
    shortLabel: 'Palavras-chave',
    description: 'Aciona quando o cliente envia um dos termos configurados na regra.',
  },
  status_fluxo: {
    label: 'Status do fluxo de atendimento',
    shortLabel: 'Status do Fluxo',
    description: 'Aciona automaticamente ao atingir determinada etapa ou status do fluxo.',
  },
  hibrido: {
    label: 'Combinado (IA + Palavras-chave + Status)',
    shortLabel: 'Híbrido (IA + Termos)',
    description: 'Combina classificação de intenção da IA, palavras-chave e status do fluxo para máxima cobertura.',
  },
};

export interface OverflowAiIntentDescriptor {
  label: string;
  shortLabel: string;
  description: string;
  recommendedCategory: CrmWhatsappLineCategory;
  recommendedFlowStatus: CrmOverflowFlowStatus;
  signals: Array<{ term: string; weight: number }>;
}

export const OVERFLOW_AI_INTENT_META: Record<
  CrmOverflowAiIntent,
  OverflowAiIntentDescriptor
> = {
  cobranca_boleto: {
    label: 'Cobrança, Boleto ou Pagamento',
    shortLabel: 'Cobrança / Boleto',
    description: 'Solicitações de 2ª via, boleto vencido, fatura, chave PIX ou negociação financeira.',
    recommendedCategory: 'suporte_financeiro',
    recommendedFlowStatus: 'duvida_financeira',
    signals: [
      { term: 'boleto', weight: 45 },
      { term: 'segunda via', weight: 42 },
      { term: '2a via', weight: 42 },
      { term: '2ª via', weight: 42 },
      { term: 'fatura', weight: 38 },
      { term: 'cobranca', weight: 36 },
      { term: 'pagamento', weight: 32 },
      { term: 'pix', weight: 30 },
      { term: 'vencido', weight: 32 },
      { term: 'vencimento', weight: 28 },
      { term: 'mensalidade', weight: 34 },
      { term: 'financeiro', weight: 35 },
      { term: 'reembolso', weight: 34 },
    ],
  },
  suporte_tecnico: {
    label: 'Suporte Técnico ou Acesso',
    shortLabel: 'Suporte Técnico',
    description: 'Erros no portal, senha, login, sistema indisponível ou dúvidas operacionais.',
    recommendedCategory: 'suporte_financeiro',
    recommendedFlowStatus: 'duvida_financeira',
    signals: [
      { term: 'suporte', weight: 40 },
      { term: 'erro', weight: 36 },
      { term: 'nao consigo acessar', weight: 45 },
      { term: 'acesso', weight: 30 },
      { term: 'senha', weight: 36 },
      { term: 'login', weight: 34 },
      { term: 'portal', weight: 30 },
      { term: 'bug', weight: 38 },
      { term: 'travou', weight: 34 },
      { term: 'sistema', weight: 24 },
      { term: 'ajuda tecnica', weight: 44 },
    ],
  },
  duvida_fiscal: {
    label: 'Dúvida Fiscal, Impostos ou Guias',
    shortLabel: 'Fiscal / Guias',
    description: 'Questões sobre DAS, DARF, NFS-e, CNPJ, declarações e obrigações tributárias.',
    recommendedCategory: 'suporte_financeiro',
    recommendedFlowStatus: 'duvida_financeira',
    signals: [
      { term: 'das', weight: 38 },
      { term: 'darf', weight: 42 },
      { term: 'imposto', weight: 38 },
      { term: 'nota fiscal', weight: 42 },
      { term: 'nfse', weight: 44 },
      { term: 'nfe', weight: 40 },
      { term: 'guia', weight: 32 },
      { term: 'tribut', weight: 34 },
      { term: 'declaracao', weight: 32 },
      { term: 'certidao', weight: 34 },
      { term: 'simples nacional', weight: 36 },
    ],
  },
  orcamento_vendas: {
    label: 'Orçamento, Planos ou Proposta Comercial',
    shortLabel: 'Orçamento / Vendas',
    description: 'Interesse em contratar, trocar de plano, solicitar proposta ou negociar valores.',
    recommendedCategory: 'atendimento',
    recommendedFlowStatus: 'aguardando_humano',
    signals: [
      { term: 'orcamento', weight: 45 },
      { term: 'proposta', weight: 42 },
      { term: 'preco', weight: 36 },
      { term: 'valor', weight: 28 },
      { term: 'quanto custa', weight: 45 },
      { term: 'contratar', weight: 42 },
      { term: 'plano', weight: 32 },
      { term: 'abrir empresa', weight: 42 },
      { term: 'trocar de contador', weight: 46 },
      { term: 'fechar', weight: 26 },
      { term: 'comercial', weight: 32 },
    ],
  },
  falar_com_humano: {
    label: 'Solicitação Direta de Atendente Humano',
    shortLabel: 'Falar com Humano',
    description: 'Cliente pede explicitamente para conversar com uma pessoa da equipe.',
    recommendedCategory: 'atendimento',
    recommendedFlowStatus: 'aguardando_humano',
    signals: [
      { term: 'atendente', weight: 48 },
      { term: 'humano', weight: 48 },
      { term: 'pessoa', weight: 34 },
      { term: 'falar com alguem', weight: 48 },
      { term: 'especialista', weight: 38 },
      { term: 'consultor', weight: 36 },
      { term: 'gerente', weight: 36 },
      { term: 'transferir', weight: 38 },
      { term: 'encaminhar', weight: 34 },
    ],
  },
  agendamento_reuniao: {
    label: 'Agendamento de Reunião ou Visita',
    shortLabel: 'Agendamento',
    description: 'Pedido para marcar reunião, ligação, diagnóstico ou demonstração.',
    recommendedCategory: 'atendimento',
    recommendedFlowStatus: 'aguardando_humano',
    signals: [
      { term: 'agendar', weight: 46 },
      { term: 'reuniao', weight: 44 },
      { term: 'horario', weight: 32 },
      { term: 'marcar', weight: 34 },
      { term: 'ligacao', weight: 34 },
      { term: 'agenda', weight: 32 },
      { term: 'call', weight: 32 },
      { term: 'diagnostico', weight: 34 },
    ],
  },
  cancelamento_reclamacao: {
    label: 'Cancelamento ou Reclamação Urgente',
    shortLabel: 'Cancelamento / Crise',
    description: 'Insatisfação, pedido de cancelamento ou urgência crítica que requer retenção imediata.',
    recommendedCategory: 'suporte_financeiro',
    recommendedFlowStatus: 'aguardando_humano',
    signals: [
      { term: 'cancelar', weight: 48 },
      { term: 'cancelamento', weight: 48 },
      { term: 'reclamacao', weight: 45 },
      { term: 'insatisfeito', weight: 44 },
      { term: 'absurdo', weight: 38 },
      { term: 'procon', weight: 48 },
      { term: 'urgente', weight: 30 },
      { term: 'encerrar contrato', weight: 48 },
    ],
  },
};

export const OVERFLOW_ASSIGNMENT_STATUS_META: Record<
  CrmOverflowAssignmentStatus,
  { label: string; textClass: string }
> = {
  aguardando: { label: 'Aguardando atendente', textClass: 'text-amber-300' },
  em_atendimento: { label: 'Em atendimento', textClass: 'text-[#34D399]' },
  resolvida: { label: 'Resolvida', textClass: 'text-[#94A3B8]' },
};

function normalizeText(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export interface AiIntentClassificationResult {
  intent: CrmOverflowAiIntent | null;
  label: string;
  confidence: number;
  matchedSignals: string[];
  recommendedCategory: CrmWhatsappLineCategory;
}

/**
 * Deterministic AI intent classifier (NLP lexical/weighted scorer) for WhatsApp messages.
 * Classifies customer intent and outputs a calibrated 0-99% confidence score.
 */
export function classifyMessageAiIntent(messageText: string): AiIntentClassificationResult {
  const norm = normalizeText(messageText);
  if (!norm) {
    return {
      intent: null,
      label: 'Sem intenção definida',
      confidence: 0,
      matchedSignals: [],
      recommendedCategory: 'atendimento',
    };
  }

  let bestIntent: CrmOverflowAiIntent | null = null;
  let bestScore = 0;
  let bestSignals: string[] = [];

  for (const intentKey of Object.keys(OVERFLOW_AI_INTENT_META) as CrmOverflowAiIntent[]) {
    const desc = OVERFLOW_AI_INTENT_META[intentKey];
    let score = 0;
    const hits: string[] = [];

    for (const sig of desc.signals) {
      const cleanTerm = normalizeText(sig.term);
      if (cleanTerm && norm.includes(cleanTerm)) {
        score += sig.weight;
        hits.push(sig.term);
      }
    }

    if (hits.length > 1) {
      score += Math.min(18, (hits.length - 1) * 9);
    }

    if (score > bestScore) {
      bestScore = score;
      bestIntent = intentKey;
      bestSignals = hits;
    }
  }

  if (!bestIntent || bestScore <= 0) {
    return {
      intent: null,
      label: 'Triagem geral',
      confidence: 25,
      matchedSignals: [],
      recommendedCategory: 'atendimento',
    };
  }

  // Calibrate raw weighted score into 52%..98% confidence band
  const confidence = Math.min(98, Math.max(52, Math.round(42 + bestScore * 0.72)));
  const descriptor = OVERFLOW_AI_INTENT_META[bestIntent];

  return {
    intent: bestIntent,
    label: descriptor.label,
    confidence,
    matchedSignals: bestSignals,
    recommendedCategory: descriptor.recommendedCategory,
  };
}

const FINANCIAL_SUPPORT_KEYWORDS = [
  'boleto',
  '2a via',
  '2ª via',
  'segunda via',
  'fatura',
  'pagamento',
  'pix',
  'nota fiscal',
  'nfse',
  'das',
  'darf',
  'imposto',
  'financeiro',
  'cobranca',
  'cobrança',
  'suporte',
  'erro',
  'acesso',
  'portal',
];

export function detectOverflowFlowStatusFromMessage(params: {
  messageText: string;
  handoffTriggered?: boolean;
  flowCompleted?: boolean;
  outsideHours?: boolean;
}): CrmOverflowFlowStatus {
  const norm = normalizeText(params.messageText);

  if (FINANCIAL_SUPPORT_KEYWORDS.some((kw) => norm.includes(normalizeText(kw)))) {
    return 'duvida_financeira';
  }
  const intentResult = classifyMessageAiIntent(params.messageText);
  if (
    intentResult.intent &&
    intentResult.confidence >= 68 &&
    OVERFLOW_AI_INTENT_META[intentResult.intent].recommendedCategory === 'suporte_financeiro'
  ) {
    return 'duvida_financeira';
  }
  if (params.outsideHours) return 'fora_horario';
  if (params.handoffTriggered) return 'aguardando_humano';
  if (params.flowCompleted) return 'fluxo_finalizado';
  return 'em_triagem';
}

export function createDefaultOverflowRules(
  lines: CrmWhatsappLine[],
  nowIso = new Date().toISOString(),
): CrmWhatsappOverflowRule[] {
  const atendimentoHumanLine =
    lines.find(
      (l) =>
        inferWhatsappLineCategory(l) === 'atendimento' &&
        l.role !== 'triagem_automatica',
    ) || lines.find((l) => inferWhatsappLineCategory(l) === 'atendimento');

  const suporteFinLine =
    lines.find((l) => inferWhatsappLineCategory(l) === 'suporte_financeiro') ||
    lines[lines.length - 1];

  return [
    {
      id: 'ov-rule-atendimento',
      name: 'Transbordo Comercial · Pedido de Atendente / Orçamento',
      enabled: true,
      triggerMode: 'hibrido',
      flowStatus: 'aguardando_humano',
      aiIntent: 'falar_com_humano',
      minAiConfidence: 65,
      triggerKeywords: ['atendente', 'humano', 'proposta', 'orçamento'],
      targetCategory: 'atendimento',
      targetLineId: atendimentoHumanLine?.id,
      fallbackLineId: suporteFinLine?.id,
      autoOverflowWhenBusy: true,
      maxWaitMinutes: 5,
      priority: 1,
      updatedAtIso: nowIso,
    },
    {
      id: 'ov-rule-suporte-fin',
      name: 'Transbordo Suporte/Financeiro · Boletos & Guias (IA + Termos)',
      enabled: true,
      triggerMode: 'hibrido',
      flowStatus: 'duvida_financeira',
      aiIntent: 'cobranca_boleto',
      minAiConfidence: 65,
      triggerKeywords: ['boleto', '2ª via', 'das', 'imposto', 'financeiro', 'suporte'],
      targetCategory: 'suporte_financeiro',
      targetLineId: suporteFinLine?.id,
      fallbackLineId: atendimentoHumanLine?.id,
      autoOverflowWhenBusy: true,
      maxWaitMinutes: 4,
      priority: 2,
      updatedAtIso: nowIso,
    },
    {
      id: 'ov-rule-ia-suporte',
      name: 'Intenção IA · Suporte Técnico e Acesso ao Portal',
      enabled: true,
      triggerMode: 'intencao_ia',
      flowStatus: 'duvida_financeira',
      aiIntent: 'suporte_tecnico',
      minAiConfidence: 65,
      triggerKeywords: ['erro', 'senha', 'acesso', 'portal'],
      targetCategory: 'suporte_financeiro',
      targetLineId: suporteFinLine?.id,
      fallbackLineId: atendimentoHumanLine?.id,
      autoOverflowWhenBusy: true,
      maxWaitMinutes: 4,
      priority: 3,
      updatedAtIso: nowIso,
    },
    {
      id: 'ov-rule-sla-ocupado',
      name: 'Redistribuição Automática · Atendente Ocupado',
      enabled: true,
      triggerMode: 'status_fluxo',
      flowStatus: 'sem_resposta_atendente',
      triggerKeywords: [],
      targetCategory: 'atendimento',
      targetLineId: atendimentoHumanLine?.id,
      fallbackLineId: suporteFinLine?.id,
      autoOverflowWhenBusy: true,
      maxWaitMinutes: 3,
      priority: 4,
      updatedAtIso: nowIso,
    },
    {
      id: 'ov-rule-fechamento',
      name: 'Encaminhar Lead Qualificado · Fluxo Concluído',
      enabled: true,
      triggerMode: 'status_fluxo',
      flowStatus: 'fluxo_finalizado',
      triggerKeywords: [],
      targetCategory: 'atendimento',
      targetLineId: atendimentoHumanLine?.id,
      fallbackLineId: suporteFinLine?.id,
      autoOverflowWhenBusy: true,
      maxWaitMinutes: 10,
      priority: 5,
      updatedAtIso: nowIso,
    },
  ];
}

export function normalizeOverflowRules(
  raw: CrmWhatsappOverflowRule[] | undefined | null,
  lines: CrmWhatsappLine[],
): CrmWhatsappOverflowRule[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return createDefaultOverflowRules(lines);
  }
  const seen = new Set<string>();
  const validStatuses = new Set<CrmOverflowFlowStatus>(
    Object.keys(OVERFLOW_FLOW_STATUS_META) as CrmOverflowFlowStatus[],
  );
  const validModes = new Set<CrmOverflowTriggerMode>(
    Object.keys(OVERFLOW_TRIGGER_MODE_META) as CrmOverflowTriggerMode[],
  );
  const validIntents = new Set<CrmOverflowAiIntent>(
    Object.keys(OVERFLOW_AI_INTENT_META) as CrmOverflowAiIntent[],
  );

  const normalized: CrmWhatsappOverflowRule[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const rawId = typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `ov-rule-${uid()}`;
    const id = seen.has(rawId) ? `ov-rule-${uid()}` : rawId;
    seen.add(id);

    const flowStatus: CrmOverflowFlowStatus = validStatuses.has(r.flowStatus)
      ? r.flowStatus
      : 'aguardando_humano';
    const targetCategory: CrmWhatsappLineCategory =
      r.targetCategory === 'suporte_financeiro' ? 'suporte_financeiro' : 'atendimento';

    const keywords = Array.isArray(r.triggerKeywords)
      ? r.triggerKeywords.map((k) => String(k || '').trim()).filter(Boolean)
      : [];

    const triggerMode: CrmOverflowTriggerMode =
      r.triggerMode && validModes.has(r.triggerMode)
        ? r.triggerMode
        : keywords.length > 0
          ? 'hibrido'
          : 'status_fluxo';

    const aiIntent: CrmOverflowAiIntent | undefined =
      r.aiIntent && validIntents.has(r.aiIntent) ? r.aiIntent : undefined;

    normalized.push({
      id,
      name: (r.name || '').trim() || `Regra de transbordo ${normalized.length + 1}`,
      enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
      triggerMode,
      flowStatus,
      aiIntent,
      minAiConfidence: Math.max(40, Math.min(98, Number(r.minAiConfidence) || 65)),
      triggerKeywords: keywords,
      targetCategory,
      targetLineId: r.targetLineId?.trim() || undefined,
      fallbackLineId: r.fallbackLineId?.trim() || undefined,
      autoOverflowWhenBusy:
        typeof r.autoOverflowWhenBusy === 'boolean' ? r.autoOverflowWhenBusy : true,
      maxWaitMinutes: Math.max(1, Math.min(120, Number(r.maxWaitMinutes) || 5)),
      priority: Math.max(1, Number(r.priority) || normalized.length + 1),
      updatedAtIso: r.updatedAtIso || new Date().toISOString(),
    });
  }

  return normalized.length > 0
    ? normalized.sort((a, b) => a.priority - b.priority)
    : createDefaultOverflowRules(lines);
}

export function createSeededOverflowAssignments(params: {
  contacts: CrmContact[];
  conversations: CrmConversation[];
  lines: CrmWhatsappLine[];
  rules: CrmWhatsappOverflowRule[];
  nowMs?: number;
}): CrmOverflowAssignment[] {
  const nowMs = params.nowMs ?? Date.now();
  const triagemLine =
    params.lines.find((l) => l.role === 'triagem_automatica') || params.lines[0];
  const atendimentoLine =
    params.lines.find(
      (l) =>
        inferWhatsappLineCategory(l) === 'atendimento' &&
        l.id !== triagemLine?.id,
    ) || params.lines[1] || params.lines[0];
  const suporteFinLine =
    params.lines.find((l) => inferWhatsappLineCategory(l) === 'suporte_financeiro') ||
    params.lines[params.lines.length - 1];

  const c1 = params.contacts[0];
  const c2 = params.contacts[1];
  const c3 = params.contacts[2];
  const c4 = params.contacts[3];
  const conv1 = params.conversations.find((c) => c.contactId === c1?.id);
  const conv2 = params.conversations.find((c) => c.contactId === c2?.id);
  const conv3 = params.conversations.find((c) => c.contactId === c3?.id);
  const conv4 = params.conversations.find((c) => c.contactId === c4?.id);

  const ruleAtend = params.rules.find((r) => r.targetCategory === 'atendimento');
  const ruleFin = params.rules.find((r) => r.targetCategory === 'suporte_financeiro');

  const seeded: CrmOverflowAssignment[] = [];

  if (c1 && suporteFinLine) {
    seeded.push({
      id: 'ov-asg-1',
      conversationId: conv1?.id,
      contactId: c1.id,
      contactName: c1.name,
      contactPhone: c1.phone,
      sourceLineId: triagemLine?.id,
      targetLineId: suporteFinLine.id,
      targetCategory: 'suporte_financeiro',
      attendantName: suporteFinLine.attendantName || 'Carlos Eduardo',
      flowName: '1º Atendimento + Outro WhatsApp',
      flowStatus: 'duvida_financeira',
      detectedIntent: 'cobranca_boleto',
      matchedBy: 'hibrido',
      ruleId: ruleFin?.id,
      ruleName: ruleFin?.name || 'Transbordo Suporte/Financeiro · Boletos & Guias',
      status: 'em_atendimento',
      firstResponseSeconds: 95,
      summary: 'Solicitou 2ª via do boleto mensal e prazo da guia DAS.',
      transferredAtIso: new Date(nowMs - 8 * 60_000).toISOString(),
      updatedAtIso: new Date(nowMs - 3 * 60_000).toISOString(),
    });
  }

  if (c2 && atendimentoLine) {
    seeded.push({
      id: 'ov-asg-2',
      conversationId: conv2?.id,
      contactId: c2.id,
      contactName: c2.name,
      contactPhone: c2.phone,
      sourceLineId: triagemLine?.id,
      targetLineId: atendimentoLine.id,
      targetCategory: 'atendimento',
      attendantName: atendimentoLine.attendantName || 'Marina Alves',
      flowName: 'Qualificação Contábil & Troca de Contador',
      flowStatus: 'aguardando_humano',
      detectedIntent: 'orcamento_vendas',
      matchedBy: 'intencao_ia',
      ruleId: ruleAtend?.id,
      ruleName: ruleAtend?.name || 'Transbordo Comercial · Pedido de Atendente',
      status: 'em_atendimento',
      firstResponseSeconds: 132,
      summary: 'Pediu falar com especialista sobre proposta de Lucro Real (3 filiais).',
      transferredAtIso: new Date(nowMs - 14 * 60_000).toISOString(),
      updatedAtIso: new Date(nowMs - 5 * 60_000).toISOString(),
    });
  }

  if (c3 && atendimentoLine) {
    seeded.push({
      id: 'ov-asg-3',
      conversationId: conv3?.id,
      contactId: c3.id,
      contactName: c3.name,
      contactPhone: c3.phone,
      sourceLineId: triagemLine?.id,
      targetLineId: atendimentoLine.id,
      targetCategory: 'atendimento',
      attendantName: atendimentoLine.attendantName || 'Marina Alves',
      flowName: 'Qualificação Contábil & Troca de Contador',
      flowStatus: 'fluxo_finalizado',
      detectedIntent: 'falar_com_humano',
      matchedBy: 'status_fluxo',
      ruleId: ruleAtend?.id,
      ruleName: 'Encaminhar Lead Qualificado · Fluxo Concluído',
      status: 'aguardando',
      summary: 'Triagem de Fator R no Simples Nacional finalizada; aguardando retorno comercial.',
      transferredAtIso: new Date(nowMs - 12 * 60_000).toISOString(),
      updatedAtIso: new Date(nowMs - 12 * 60_000).toISOString(),
    });
  }

  // Resolved historical overflow records (only seeded when >= 3 contacts exist, keeping 2-contact unit tests deterministic)
  if (params.contacts.length >= 3 && atendimentoLine && suporteFinLine) {
    seeded.push({
      id: 'ov-asg-4',
      conversationId: conv4?.id,
      contactId: c4?.id,
      contactName: c4?.name || 'Ricardo Nogueira',
      contactPhone: c4?.phone || '(11) 97410-8832',
      sourceLineId: triagemLine?.id,
      targetLineId: suporteFinLine.id,
      targetCategory: 'suporte_financeiro',
      attendantName: suporteFinLine.attendantName || 'Carlos Eduardo',
      flowName: '1º Atendimento + Outro WhatsApp',
      flowStatus: 'duvida_financeira',
      detectedIntent: 'duvida_fiscal',
      matchedBy: 'palavras_chave',
      ruleId: ruleFin?.id,
      ruleName: ruleFin?.name || 'Transbordo Suporte/Financeiro · Boletos & Guias',
      status: 'resolvida',
      firstResponseSeconds: 78,
      resolvedAtIso: new Date(nowMs - 42 * 60_000).toISOString(),
      summary: 'Guia DAS reemitida com sucesso e enviada no WhatsApp Financeiro.',
      transferredAtIso: new Date(nowMs - 58 * 60_000).toISOString(),
      updatedAtIso: new Date(nowMs - 42 * 60_000).toISOString(),
    });

    seeded.push({
      id: 'ov-asg-5',
      contactName: 'Patrícia Campos',
      contactPhone: '(11) 98211-5049',
      sourceLineId: triagemLine?.id,
      targetLineId: atendimentoLine.id,
      targetCategory: 'atendimento',
      attendantName: atendimentoLine.attendantName || 'Marina Alves',
      flowName: 'Qualificação Contábil & Troca de Contador',
      flowStatus: 'aguardando_humano',
      detectedIntent: 'agendamento_reuniao',
      matchedBy: 'intencao_ia',
      ruleId: ruleAtend?.id,
      ruleName: ruleAtend?.name || 'Transbordo Comercial · Pedido de Atendente',
      status: 'resolvida',
      firstResponseSeconds: 112,
      resolvedAtIso: new Date(nowMs - 95 * 60_000).toISOString(),
      summary: 'Reunião de diagnóstico tributário agendada e proposta aprovada.',
      transferredAtIso: new Date(nowMs - 120 * 60_000).toISOString(),
      updatedAtIso: new Date(nowMs - 95 * 60_000).toISOString(),
    });

    seeded.push({
      id: 'ov-asg-6',
      contactName: 'Eduardo Vasconcelos',
      contactPhone: '(21) 99640-1928',
      sourceLineId: triagemLine?.id,
      targetLineId: suporteFinLine.id,
      targetCategory: 'suporte_financeiro',
      attendantName: suporteFinLine.attendantName || 'Carlos Eduardo',
      flowName: '1º Atendimento + Outro WhatsApp',
      flowStatus: 'duvida_financeira',
      detectedIntent: 'suporte_tecnico',
      matchedBy: 'intencao_ia',
      ruleId: 'ov-rule-ia-suporte',
      ruleName: 'Intenção IA · Suporte Técnico e Acesso ao Portal',
      status: 'resolvida',
      firstResponseSeconds: 64,
      resolvedAtIso: new Date(nowMs - 150 * 60_000).toISOString(),
      summary: 'Acesso ao portal fiscal desbloqueado e certificado validado.',
      transferredAtIso: new Date(nowMs - 175 * 60_000).toISOString(),
      updatedAtIso: new Date(nowMs - 150 * 60_000).toISOString(),
    });
  }

  return seeded;
}

export function normalizeOverflowAssignments(
  raw: CrmOverflowAssignment[] | undefined | null,
  fallbackContext: {
    contacts: CrmContact[];
    conversations: CrmConversation[];
    lines: CrmWhatsappLine[];
    rules: CrmWhatsappOverflowRule[];
  },
): CrmOverflowAssignment[] {
  if (!Array.isArray(raw)) {
    return createSeededOverflowAssignments(fallbackContext);
  }
  return raw
    .filter((item): item is CrmOverflowAssignment => Boolean(item && typeof item === 'object' && item.id))
    .slice(0, 120);
}

export interface OverflowEvaluationInput {
  flowStatus: CrmOverflowFlowStatus;
  messageText?: string;
  lines: CrmWhatsappLine[];
  rules: CrmWhatsappOverflowRule[];
  assignments?: CrmOverflowAssignment[];
  excludeLineId?: string;
}

export interface OverflowEvaluationResult {
  matched: boolean;
  matchedRule: CrmWhatsappOverflowRule | null;
  matchedBy: CrmOverflowTriggerMode | null;
  matchedKeywords: string[];
  detectedIntent: CrmOverflowAiIntent | null;
  intentLabel: string;
  intentConfidence: number;
  targetLine: CrmWhatsappLine | null;
  targetCategory: CrmWhatsappLineCategory;
  attendantName: string;
  usedFallback: boolean;
  reason: string;
}

function activeLoadForLine(lineId: string, assignments: CrmOverflowAssignment[]): number {
  return assignments.filter(
    (a) => a.targetLineId === lineId && a.status !== 'resolvida',
  ).length;
}

function isLineEligibleForRouting(
  line: CrmWhatsappLine | undefined,
  assignments: CrmOverflowAssignment[],
  allowBusy: boolean,
): boolean {
  if (!line || !line.active) return false;
  if (line.connectionStatus === 'disconnected') return false;
  if (line.attendantStatus === 'ausente') return false;
  if (!allowBusy) {
    if (line.attendantStatus === 'ocupado') return false;
    const maxCap = Math.max(1, line.maxConcurrentChats || 6);
    if (activeLoadForLine(line.id, assignments) >= maxCap) return false;
  }
  return true;
}

function findMatchedRuleKeywords(rule: CrmWhatsappOverflowRule, normMsg: string): string[] {
  if (!normMsg || !Array.isArray(rule.triggerKeywords) || rule.triggerKeywords.length === 0) {
    return [];
  }
  const hits: string[] = [];
  for (const kw of rule.triggerKeywords) {
    const clean = normalizeText(kw);
    if (clean.length >= 2 && normMsg.includes(clean)) {
      hits.push(kw);
    }
  }
  return hits;
}

/**
 * Pure rule evaluator that maps AI-detected intent, keywords, and/or flow status
 * to the right WhatsApp channel ('Atendimento' or 'Suporte/Financeiro')
 * and human attendant, spilling over automatically if the primary attendant is busy/offline.
 */
export function evaluateOverflowRule(
  input: OverflowEvaluationInput,
): OverflowEvaluationResult {
  const assignments = input.assignments || [];
  const enabledRules = [...input.rules]
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);

  const normMsg = normalizeText(input.messageText || '');
  const aiClassification = classifyMessageAiIntent(input.messageText || '');

  let matchedRule: CrmWhatsappOverflowRule | null = null;
  let matchedBy: CrmOverflowTriggerMode | null = null;
  let matchedKeywords: string[] = [];

  // Score every enabled rule respecting its explicit triggerMode
  let bestScore = 0;
  for (const rule of enabledRules) {
    const mode: CrmOverflowTriggerMode = rule.triggerMode || 'hibrido';
    const kwHits = findMatchedRuleKeywords(rule, normMsg);
    const minConf = Math.max(40, Math.min(98, Number(rule.minAiConfidence) || 65));
    const intentMatches = Boolean(
      rule.aiIntent &&
        aiClassification.intent === rule.aiIntent &&
        aiClassification.confidence >= minConf,
    );
    const statusMatches = rule.flowStatus === input.flowStatus;

    let ruleScore = 0;
    let ruleMatchedBy: CrmOverflowTriggerMode | null = null;

    if (mode === 'palavras_chave') {
      if (kwHits.length > 0) {
        ruleScore = 155 + kwHits.length * 10;
        ruleMatchedBy = 'palavras_chave';
      }
    } else if (mode === 'intencao_ia') {
      if (intentMatches) {
        ruleScore = 110 + Math.round(aiClassification.confidence / 5);
        ruleMatchedBy = 'intencao_ia';
      }
    } else if (mode === 'status_fluxo') {
      if (statusMatches) {
        ruleScore = 70;
        ruleMatchedBy = 'status_fluxo';
      }
    } else {
      // 'hibrido': combine AI intent + keywords + flowStatus
      if (intentMatches && kwHits.length > 0) {
        ruleScore = 140 + kwHits.length * 8 + (statusMatches ? 12 : 0);
        ruleMatchedBy = 'hibrido';
      } else if (intentMatches) {
        ruleScore = 105 + (statusMatches ? 15 : 0);
        ruleMatchedBy = 'intencao_ia';
      } else if (kwHits.length > 0) {
        ruleScore = 95 + kwHits.length * 8 + (statusMatches ? 15 : 0);
        ruleMatchedBy = 'palavras_chave';
      } else if (statusMatches) {
        ruleScore = 65;
        ruleMatchedBy = 'status_fluxo';
      }
    }

    if (ruleScore > bestScore && ruleMatchedBy) {
      bestScore = ruleScore;
      matchedRule = rule;
      matchedBy = ruleMatchedBy;
      matchedKeywords = kwHits;
    }
  }

  const targetCategory: CrmWhatsappLineCategory =
    matchedRule?.targetCategory ||
    (aiClassification.intent && aiClassification.confidence >= 65
      ? aiClassification.recommendedCategory
      : input.flowStatus === 'duvida_financeira'
        ? 'suporte_financeiro'
        : 'atendimento');

  const candidatePool = input.lines.filter((l) => l.id !== input.excludeLineId);
  const categoryCandidates = candidatePool
    .filter((l) => inferWhatsappLineCategory(l) === targetCategory)
    .sort(
      (a, b) =>
        activeLoadForLine(a.id, assignments) - activeLoadForLine(b.id, assignments),
    );

  const matchSuffix = matchedBy
    ? ` (${OVERFLOW_TRIGGER_MODE_META[matchedBy].shortLabel}${
        matchedBy === 'intencao_ia' && aiClassification.intent
          ? `: ${aiClassification.label} ${aiClassification.confidence}%`
          : matchedKeywords.length > 0
            ? `: ${matchedKeywords.join(', ')}`
            : ''
      })`
    : '';

  const baseMeta = {
    matched: Boolean(matchedRule),
    matchedRule,
    matchedBy,
    matchedKeywords,
    detectedIntent: aiClassification.intent,
    intentLabel: aiClassification.label,
    intentConfidence: aiClassification.confidence,
  };

  // 2. Try explicit rule targetLineId if available
  const preferredLine = matchedRule?.targetLineId
    ? input.lines.find((l) => l.id === matchedRule!.targetLineId)
    : undefined;

  if (preferredLine && isLineEligibleForRouting(preferredLine, assignments, false)) {
    return {
      ...baseMeta,
      targetLine: preferredLine,
      targetCategory: inferWhatsappLineCategory(preferredLine),
      attendantName: preferredLine.attendantName || preferredLine.label,
      usedFallback: false,
      reason: `Direcionado para ${preferredLine.label} (${WHATSAPP_LINE_CATEGORY_LABELS[inferWhatsappLineCategory(preferredLine)].label}) conforme regra "${matchedRule?.name || 'Padrão'}"${matchSuffix}.`,
    };
  }

  // 3. If preferred line is busy/offline and autoOverflowWhenBusy is true, try another available line in same category
  const shouldSpillover = matchedRule ? matchedRule.autoOverflowWhenBusy : true;
  if (shouldSpillover) {
    const sameCatAvailable = categoryCandidates.find(
      (l) => l.id !== preferredLine?.id && isLineEligibleForRouting(l, assignments, false),
    );
    if (sameCatAvailable) {
      return {
        ...baseMeta,
        targetLine: sameCatAvailable,
        targetCategory: inferWhatsappLineCategory(sameCatAvailable),
        attendantName: sameCatAvailable.attendantName || sameCatAvailable.label,
        usedFallback: Boolean(preferredLine),
        reason: preferredLine
          ? `Transbordo automático${matchSuffix}: ${preferredLine.attendantName || preferredLine.label} indisponível/ocupado → assumido por ${sameCatAvailable.attendantName || sameCatAvailable.label}.`
          : `Roteado para ${sameCatAvailable.label} com menor fila na categoria ${WHATSAPP_LINE_CATEGORY_LABELS[targetCategory].label}${matchSuffix}.`,
      };
    }

    // 4. Try explicit rule fallbackLineId
    const fallbackLine = matchedRule?.fallbackLineId
      ? input.lines.find((l) => l.id === matchedRule!.fallbackLineId)
      : undefined;
    if (fallbackLine && isLineEligibleForRouting(fallbackLine, assignments, false)) {
      return {
        ...baseMeta,
        targetLine: fallbackLine,
        targetCategory: inferWhatsappLineCategory(fallbackLine),
        attendantName: fallbackLine.attendantName || fallbackLine.label,
        usedFallback: true,
        reason: `Transbordo automático de contingência${matchSuffix} para ${fallbackLine.label} (${fallbackLine.attendantName || 'Equipe'}).`,
      };
    }

    // 5. Any other available active & connected human/mixed line
    const anyAvailable = candidatePool
      .filter((l) => l.role !== 'triagem_automatica' && isLineEligibleForRouting(l, assignments, false))
      .sort((a, b) => activeLoadForLine(a.id, assignments) - activeLoadForLine(b.id, assignments))[0];
    if (anyAvailable) {
      return {
        ...baseMeta,
        targetLine: anyAvailable,
        targetCategory: inferWhatsappLineCategory(anyAvailable),
        attendantName: anyAvailable.attendantName || anyAvailable.label,
        usedFallback: true,
        reason: `Transbordo automático por disponibilidade${matchSuffix} para ${anyAvailable.attendantName || anyAvailable.label}.`,
      };
    }
  }

  // 6. Graceful fallback even if busy
  const finalFallback =
    (isLineEligibleForRouting(preferredLine, assignments, true) ? preferredLine : null) ||
    categoryCandidates.find((l) => isLineEligibleForRouting(l, assignments, true)) ||
    candidatePool.find((l) => l.active) ||
    input.lines[0] ||
    null;

  return {
    ...baseMeta,
    targetLine: finalFallback,
    targetCategory: finalFallback ? inferWhatsappLineCategory(finalFallback) : targetCategory,
    attendantName: finalFallback?.attendantName || finalFallback?.label || 'Equipe de Plantão',
    usedFallback: Boolean(preferredLine && finalFallback && finalFallback.id !== preferredLine.id),
    reason: finalFallback
      ? `Encaminhado para fila de ${finalFallback.label} (todos os atendentes com carga alta)${matchSuffix}.`
      : 'Nenhum WhatsApp ativo disponível para transbordo.',
  };
}

export function getSlaLimitMinutesForAssignment(
  assignment: CrmOverflowAssignment,
  rules: CrmWhatsappOverflowRule[],
): number {
  const rule =
    rules.find((r) => r.id === assignment.ruleId) ||
    rules.find((r) => r.targetCategory === assignment.targetCategory);
  return Math.max(1, Number(rule?.maxWaitMinutes) || 5);
}

export function isAssignmentSlaBreached(
  assignment: CrmOverflowAssignment,
  rules: CrmWhatsappOverflowRule[],
  nowMs = Date.now(),
): boolean {
  const limitSeconds = getSlaLimitMinutesForAssignment(assignment, rules) * 60;
  if (assignment.status === 'aguardando') {
    const startTs = Date.parse(assignment.transferredAtIso);
    if (Number.isNaN(startTs)) return false;
    return Math.max(0, (nowMs - startTs) / 1000) > limitSeconds;
  }
  if (typeof assignment.firstResponseSeconds === 'number') {
    return assignment.firstResponseSeconds > limitSeconds;
  }
  return false;
}

export interface QueueRebalanceResult {
  assignments: CrmOverflowAssignment[];
  rebalancedCount: number;
  summary: string;
}

/**
 * Smart SLA Queue Rebalancer: automatically reassigns waiting overflowed chats
 * (prioritizing SLA-breached items) to the least-loaded available WhatsApp attendant.
 */
export function rebalanceWaitingOverflows(params: {
  assignments: CrmOverflowAssignment[];
  lines: CrmWhatsappLine[];
  rules: CrmWhatsappOverflowRule[];
  nowMs?: number;
}): QueueRebalanceResult {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const working = params.assignments.map((a) => ({ ...a }));
  const eligibleLines = params.lines.filter(
    (l) =>
      l.active &&
      l.role !== 'triagem_automatica' &&
      l.connectionStatus !== 'disconnected' &&
      l.attendantStatus !== 'ausente' &&
      l.attendantStatus !== 'ocupado',
  );

  if (eligibleLines.length === 0) {
    return {
      assignments: working,
      rebalancedCount: 0,
      summary: 'Nenhum atendente disponível no momento para redistribuir a fila.',
    };
  }

  let rebalancedCount = 0;

  for (let i = 0; i < working.length; i += 1) {
    const item = working[i];
    if (item.status !== 'aguardando') continue;

    // Prefer least-loaded available line in the same category, then any available line
    const sameCat = eligibleLines
      .filter((l) => inferWhatsappLineCategory(l) === item.targetCategory)
      .sort((a, b) => activeLoadForLine(a.id, working) - activeLoadForLine(b.id, working));
    const anyCat = [...eligibleLines].sort(
      (a, b) => activeLoadForLine(a.id, working) - activeLoadForLine(b.id, working),
    );
    const chosen = sameCat[0] || anyCat[0];
    if (!chosen) continue;

    const startTs = Date.parse(item.transferredAtIso);
    const waitedSeconds = Number.isNaN(startTs)
      ? 60
      : Math.max(15, Math.min(3600, Math.round((nowMs - startTs) / 1000)));

    working[i] = {
      ...item,
      targetLineId: chosen.id,
      targetCategory: inferWhatsappLineCategory(chosen),
      attendantName: chosen.attendantName || chosen.label,
      status: 'em_atendimento',
      firstResponseSeconds: item.firstResponseSeconds ?? waitedSeconds,
      updatedAtIso: nowIso,
    };
    rebalancedCount += 1;
  }

  return {
    assignments: working,
    rebalancedCount,
    summary:
      rebalancedCount > 0
        ? `${rebalancedCount} conversa(s) da fila foram redistribuídas automaticamente para atendentes disponíveis.`
        : 'Nenhuma conversa aguardando na fila para redistribuir.',
  };
}

export interface WhatsappLineMonitorItem {
  line: CrmWhatsappLine;
  category: CrmWhatsappLineCategory;
  categoryLabel: string;
  effectiveConnectionStatus: CrmWhatsappLineConnectionStatus;
  phoneDisplay: string;
  attendantName: string;
  activeChatsCount: number;
  waitingChatsCount: number;
  resolvedChatsCount: number;
  maxConcurrentChats: number;
  loadPercent: number;
  isOverloaded: boolean;
}

export interface WhatsappMonitoringSnapshot {
  totalLines: number;
  connectedLines: number;
  disconnectedLines: number;
  atendimentoLines: number;
  suporteFinanceiroLines: number;
  activeOverflowChats: number;
  waitingOverflowChats: number;
  resolvedOverflowChats: number;
  linesStatus: WhatsappLineMonitorItem[];
}

export function computeWhatsappMonitoringSnapshot(params: {
  lines: CrmWhatsappLine[];
  assignments: CrmOverflowAssignment[];
  primaryBridgeStatus?: 'disconnected' | 'connecting' | 'qr_ready' | 'connected' | 'error';
  primaryBridgePhone?: string;
}): WhatsappMonitoringSnapshot {
  const linesStatus: WhatsappLineMonitorItem[] = params.lines.map((line) => {
    const category = inferWhatsappLineCategory(line);
    let effectiveConnectionStatus: CrmWhatsappLineConnectionStatus =
      line.connectionStatus || (line.active ? 'connected' : 'disconnected');

    if (!line.active) {
      effectiveConnectionStatus = 'disconnected';
    } else if (line.isPrimary && params.primaryBridgeStatus) {
      if (params.primaryBridgeStatus === 'connected') {
        effectiveConnectionStatus = 'connected';
      } else if (
        params.primaryBridgeStatus === 'connecting' ||
        params.primaryBridgeStatus === 'qr_ready'
      ) {
        effectiveConnectionStatus = 'connecting';
      }
    }

    const lineAssignments = params.assignments.filter((a) => a.targetLineId === line.id);
    const activeChatsCount = lineAssignments.filter((a) => a.status === 'em_atendimento').length;
    const waitingChatsCount = lineAssignments.filter((a) => a.status === 'aguardando').length;
    const resolvedChatsCount = lineAssignments.filter((a) => a.status === 'resolvida').length;
    const maxConcurrentChats = Math.max(1, line.maxConcurrentChats || 6);
    const currentOpen = activeChatsCount + waitingChatsCount;
    const loadPercent = Math.min(100, Math.round((currentOpen / maxConcurrentChats) * 100));

    const effectivePhone =
      line.isPrimary && params.primaryBridgeStatus === 'connected' && params.primaryBridgePhone
        ? params.primaryBridgePhone
        : line.phoneNumber;

    return {
      line,
      category,
      categoryLabel: WHATSAPP_LINE_CATEGORY_LABELS[category].label,
      effectiveConnectionStatus,
      phoneDisplay: formatWhatsappPhoneDisplay(effectivePhone) || 'Sem número',
      attendantName: line.attendantName || 'Equipe Disponível',
      activeChatsCount,
      waitingChatsCount,
      resolvedChatsCount,
      maxConcurrentChats,
      loadPercent,
      isOverloaded: currentOpen >= maxConcurrentChats,
    };
  });

  return {
    totalLines: linesStatus.length,
    connectedLines: linesStatus.filter((i) => i.effectiveConnectionStatus === 'connected').length,
    disconnectedLines: linesStatus.filter((i) => i.effectiveConnectionStatus === 'disconnected')
      .length,
    atendimentoLines: linesStatus.filter((i) => i.category === 'atendimento').length,
    suporteFinanceiroLines: linesStatus.filter((i) => i.category === 'suporte_financeiro').length,
    activeOverflowChats: params.assignments.filter((a) => a.status === 'em_atendimento').length,
    waitingOverflowChats: params.assignments.filter((a) => a.status === 'aguardando').length,
    resolvedOverflowChats: params.assignments.filter((a) => a.status === 'resolvida').length,
    linesStatus,
  };
}

export function reassignOverflowConversation(
  assignments: CrmOverflowAssignment[],
  assignmentId: string,
  targetLine: CrmWhatsappLine,
  overrideAttendantName?: string,
  nowIso = new Date().toISOString(),
): CrmOverflowAssignment[] {
  const nextCategory = inferWhatsappLineCategory(targetLine);
  const nextAttendant =
    overrideAttendantName?.trim() || targetLine.attendantName || targetLine.label;

  return assignments.map((item) =>
    item.id === assignmentId
      ? {
          ...item,
          targetLineId: targetLine.id,
          targetCategory: nextCategory,
          attendantName: nextAttendant,
          status: item.status === 'resolvida' ? 'em_atendimento' : item.status,
          updatedAtIso: nowIso,
        }
      : item,
  );
}

export function updateOverflowAssignmentStatus(
  assignments: CrmOverflowAssignment[],
  assignmentId: string,
  nextStatus: CrmOverflowAssignmentStatus,
  nowIso = new Date().toISOString(),
): CrmOverflowAssignment[] {
  const nowTs = Date.parse(nowIso);
  return assignments.map((item) => {
    if (item.id !== assignmentId) return item;
    const startTs = Date.parse(item.transferredAtIso);
    const elapsedSec =
      !Number.isNaN(nowTs) && !Number.isNaN(startTs)
        ? Math.max(15, Math.min(3600, Math.round((nowTs - startTs) / 1000)))
        : 90;

    return {
      ...item,
      status: nextStatus,
      firstResponseSeconds:
        nextStatus !== 'aguardando'
          ? item.firstResponseSeconds ?? elapsedSec
          : item.firstResponseSeconds,
      resolvedAtIso: nextStatus === 'resolvida' ? nowIso : undefined,
      updatedAtIso: nowIso,
    };
  });
}
