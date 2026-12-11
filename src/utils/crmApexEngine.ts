import type { Client } from '../types/apex.js';
import {
  CrmAiAgent,
  CrmAiToneOfVoice,
  CrmApexState,
  CrmAutoResponderLog,
  CrmAutoResponderRule,
  CrmBusinessProfile,
  CrmContact,
  CrmConversation,
  CrmDeal,
  CrmDispatchLot,
  CrmFlowExecutionLog,
  CrmFlowSessionState,
  CrmIsolatedAttendanceThread,
  CrmLeadFlow,
  CrmMessage,
  CrmPipelineStage,
  CrmScheduledBroadcast,
} from '../types/crmApex.js';
import { uid } from './format.js';
import { createDefaultWhatsappLines, normalizeWhatsappLines } from './crmWhatsappMulti.js';
import { normalizeSectorRoutingRules } from './crmSectorRouting.js';
import { normalizeCrmAppointments } from './crmAgenda.js';
import {
  createDefaultOverflowRules,
  createSeededOverflowAssignments,
  normalizeOverflowAssignments,
  normalizeOverflowRules,
} from './crmWhatsappOverflow.js';
import {
  clampAiMaxOutputTokens,
  clampAiTemperature,
  DEFAULT_AI_MAX_OUTPUT_TOKENS,
  DEFAULT_AI_TEMPERATURE,
  normalizeAiGenerationParams,
} from './crmAiParams.js';
import {
  createDefaultAiSystemInstructions,
  normalizeAiSystemInstructions,
} from './crmSystemInstructions.js';
import { createSeededScheduledBroadcasts } from './crmScheduledBroadcasts.js';
import { canonicalPhoneMatchKey } from './crmContactsSync.js';
import {
  createDefaultBusinessProfile,
  getNichePreset,
  getSubnichesForNiche,
} from './crmNiches.js';
import {
  createDefaultAutoResponderSchedule,
  normalizeAutoResponderSchedule,
} from './crmAutoResponderSchedule.js';
import { buildDispatchedContactsRegistry } from './crmBroadcastDispatch.js';

export interface CrmAiTonePresetMeta {
  id: CrmAiToneOfVoice;
  label: string;
  shortDesc: string;
  directive: string;
}

export const TONE_OF_VOICE_PRESETS: CrmAiTonePresetMeta[] = [
  {
    id: 'consultivo_executivo',
    label: 'Consultivo Executivo',
    shortDesc: 'Postura sênior, clara e orientada a valor B2B.',
    directive:
      'Use tom consultivo executivo: educado, seguro, claro e focado em gerar confiança corporativa sem excesso de gírias.',
  },
  {
    id: 'cordial_proximo',
    label: 'Cordial & Próximo',
    shortDesc: 'Acolhedor, humano e fluido para WhatsApp.',
    directive:
      'Use tom cordial e próximo: acolhedor, natural para WhatsApp, com empatia e frases curtas de fácil leitura.',
  },
  {
    id: 'tecnico_tributario',
    label: 'Técnico Tributário',
    shortDesc: 'Preciso em regimes fiscais, guias e obrigações.',
    directive:
      'Use tom técnico tributário: preciso em termos fiscais (Simples, Fator R, Lucro Presumido/Real), mas traduzindo o impacto prático para o empresário.',
  },
  {
    id: 'comercial_objetivo',
    label: 'Comercial Objetivo',
    shortDesc: 'Direto ao ponto com chamada clara para ação.',
    directive:
      'Use tom comercial objetivo: respostas enxutas, quebra de objeções com dados e sempre propondo um próximo passo claro (reunião ou proposta).',
  },
  {
    id: 'personalizado',
    label: 'Personalizado',
    shortDesc: 'Segue integralmente as diretrizes customizadas abaixo.',
    directive:
      'Siga rigorosamente o estilo de comunicação descrito nas diretrizes personalizadas de tom de voz.',
  },
];

export const DEFAULT_CRM_PIPELINE_STAGES: CrmPipelineStage[] = [
  {
    id: 'st-novo',
    name: 'Novo Lead',
    color: '#38BDF8',
    position: 0,
    probability: 15,
    description: 'Primeiro contato recebido via WhatsApp ou indicação',
  },
  {
    id: 'st-atendimento',
    name: 'Em Atendimento',
    color: '#3B82F6',
    position: 1,
    probability: 35,
    description: 'Diagnóstico tributário e levantamento de escopo',
  },
  {
    id: 'st-proposta',
    name: 'Proposta Enviada',
    color: '#F59E0B',
    position: 2,
    probability: 65,
    description: 'Proposta formal entregue e em avaliação',
  },
  {
    id: 'st-negociacao',
    name: 'Negociação',
    color: '#14B8A6',
    position: 3,
    probability: 85,
    description: 'Alinhamento final de contrato e transição contábil',
  },
  {
    id: 'st-ganho',
    name: 'Fechado (Ganho)',
    color: '#10B981',
    position: 4,
    probability: 100,
    description: 'Contrato assinado e cliente em onboarding',
    isWon: true,
  },
  {
    id: 'st-perdido',
    name: 'Perdido',
    color: '#F43F5E',
    position: 5,
    probability: 0,
    description: 'Oportunidade encerrada com motivo registrado',
    isLost: true,
  },
];

export function getTonePresetMeta(tone?: CrmAiToneOfVoice): CrmAiTonePresetMeta {
  return (
    TONE_OF_VOICE_PRESETS.find((t) => t.id === tone) || TONE_OF_VOICE_PRESETS[0]
  );
}

export function compileAgentSystemPrompt(agent: CrmAiAgent): string {
  const toneMeta = getTonePresetMeta(agent.toneOfVoice);
  const parts: string[] = [];

  if (agent.systemPrompt?.trim()) {
    parts.push(`Persona e Instruções do Assistente (${agent.name}):\n${agent.systemPrompt.trim()}`);
  }

  parts.push(`Tom de Voz (${toneMeta.label}):\n${toneMeta.directive}`);

  if (agent.toneInstructions?.trim()) {
    parts.push(`Diretrizes adicionais de estilo e tom:\n${agent.toneInstructions.trim()}`);
  }

  if (agent.handoffToHuman) {
    parts.push(
      'Regra de escalonamento: quando o cliente pedir negociação contratual fora da tabela ou questão jurídica/tributária sensível, informe que um consultor humano assumirá o atendimento imediatamente.',
    );
  }

  return parts.join('\n\n');
}

export function compileAgentKnowledgeContext(agent: CrmAiAgent): string {
  const blocks: string[] = [];

  const activeDocs = (agent.knowledgeDocuments || []).filter(
    (doc) => doc.enabled && doc.content.trim().length > 0,
  );

  for (const doc of activeDocs) {
    const header = `[DOCUMENTO: ${doc.title} | Categoria: ${doc.category}${
      doc.fileName ? ` | Arquivo: ${doc.fileName}` : ''
    }]`;
    blocks.push(`${header}\n${doc.content.trim()}`);
  }

  if (agent.knowledgeBase?.trim()) {
    blocks.push(`[NOTAS GERAIS DA BASE DE CONHECIMENTO]\n${agent.knowledgeBase.trim()}`);
  }

  return blocks.join('\n\n---\n\n');
}

export function getActiveChatAutomationAgent(agents: CrmAiAgent[]): CrmAiAgent | null {
  if (!agents.length) return null;
  return (
    agents.find((a) => a.active && a.autoReplyInChat) ||
    agents.find((a) => a.active) ||
    agents[0] ||
    null
  );
}

export interface CrmTestChatMessage {
  id: string;
  sender: 'cliente' | 'ia';
  senderName: string;
  body: string;
  createdAtIso: string;
  toneLabel?: string;
  model?: string;
  tokensEstimate?: number;
}

export function buildTestChatCopilotPayload(
  agent: CrmAiAgent,
  history: CrmTestChatMessage[],
  latestUserMessage: CrmTestChatMessage,
) {
  const toneMeta = getTonePresetMeta(agent.toneOfVoice);
  const fullHistory = [...history, latestUserMessage].slice(-12);
  const aiParams = normalizeAiGenerationParams(agent);

  return {
    action: 'auto_reply' as const,
    contactName: 'Cliente (Chat de Teste)',
    companyName: 'Simulação CRM APEX',
    messages: fullHistory.map((m) => ({
      sender: m.sender,
      senderName: m.senderName,
      body: m.body,
      createdAtIso: m.createdAtIso,
    })),
    agentPrompt: compileAgentSystemPrompt(agent),
    toneOfVoice: `${toneMeta.label} — ${toneMeta.directive}`,
    toneInstructions: agent.toneInstructions || '',
    knowledgeBase: compileAgentKnowledgeContext(agent),
    model: agent.model,
    temperature: aiParams.temperature,
    maxOutputTokens: aiParams.maxOutputTokens,
  };
}

/**
 * Normalizes a phone input into clean digits suitable for WhatsApp JID (e.g. 5511999998888)
 * and a readable display string.
 */
export function normalizeWhatsappPhone(raw: string): { digits: string; formatted: string } {
  const onlyDigits = String(raw || '').replace(/\D/g, '');
  if (!onlyDigits) return { digits: '', formatted: '' };

  let digits = onlyDigits;
  // Add Brazil country code 55 if user typed 10 or 11 digits (DDD + number)
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }

  let formatted = `+${digits}`;
  if (digits.startsWith('55') && digits.length === 13) {
    formatted = `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  } else if (digits.startsWith('55') && digits.length === 12) {
    formatted = `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }

  return { digits, formatted };
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export function moveDealToStage(
  deals: CrmDeal[],
  dealId: string,
  targetStageId: string,
  nowIso: string,
): CrmDeal[] {
  return deals.map((deal) =>
    deal.id === dealId
      ? {
          ...deal,
          stageId: targetStageId,
          updatedAtIso: nowIso,
        }
      : deal,
  );
}

export function ensureContactConversation(
  state: CrmApexState,
  contactId: string,
  nowIso = new Date().toISOString(),
): { nextState: CrmApexState; conversationId: string } {
  const existing = state.conversations.find((c) => c.contactId === contactId);
  if (existing) {
    return { nextState: state, conversationId: existing.id };
  }

  const newConv: CrmConversation = {
    id: `conv-${uid()}`,
    contactId,
    status: 'aberta',
    unreadCount: 0,
    lastMessageAtIso: nowIso,
    messages: [],
  };

  return {
    conversationId: newConv.id,
    nextState: {
      ...state,
      conversations: [newConv, ...state.conversations],
    },
  };
}

/**
 * Ensures an ERP company/client exists as a CRM APEX contact with an active conversation,
 * enabling unified customer support directly inside CRM APEX instead of fragmented company chats.
 */
export function ensureErpClientInCrm(
  state: CrmApexState,
  client: Pick<Client, 'id' | 'nome' | 'tel' | 'email' | 'doc'>,
  nowIso = new Date().toISOString(),
): { nextState: CrmApexState; contactId: string; conversationId: string } {
  const normalizedPhone = normalizeWhatsappPhone(client.tel || '');
  const targetPhoneKey = canonicalPhoneMatchKey(normalizedPhone.digits);
  const targetNameNorm = (client.nome || '').trim().toLowerCase();

  let matchedContact = state.contacts.find((c) => {
    if (targetPhoneKey && canonicalPhoneMatchKey(c.phone) === targetPhoneKey) return true;
    if (
      targetNameNorm &&
      (c.company.trim().toLowerCase() === targetNameNorm ||
        c.name.trim().toLowerCase() === targetNameNorm)
    ) {
      return true;
    }
    return false;
  });

  let nextState = state;
  if (!matchedContact) {
    const newContact: CrmContact = {
      id: `ct-erp-${client.id || uid()}`,
      name: client.nome || 'Empresa Cliente',
      company: client.nome || '',
      phone: normalizedPhone.formatted || client.tel || '',
      email: client.email || '',
      avatarInitials: getInitials(client.nome || 'CL'),
      avatarTone: '#10B981',
      notes: client.doc ? `Cliente ERP integrado · Doc: ${client.doc}` : 'Cliente ERP integrado ao CRM APEX.',
      createdAtIso: nowIso,
      source: 'sistema',
    };
    matchedContact = newContact;
    nextState = {
      ...nextState,
      contacts: [newContact, ...nextState.contacts],
    };
  }

  const ensured = ensureContactConversation(nextState, matchedContact.id, nowIso);
  return {
    nextState: ensured.nextState,
    contactId: matchedContact.id,
    conversationId: ensured.conversationId,
  };
}

export function appendMessageToConversation(
  state: CrmApexState,
  conversationId: string,
  message: CrmMessage,
): CrmApexState {
  return {
    ...state,
    conversations: state.conversations.map((conv) => {
      if (conv.id !== conversationId) return conv;
      const alreadyExists = conv.messages.some((m) => m.id === message.id);
      if (alreadyExists) return conv;
      return {
        ...conv,
        status: message.sender === 'cliente' ? 'aberta' : conv.status,
        unreadCount: message.sender === 'cliente' ? conv.unreadCount + 1 : 0,
        lastMessageAtIso: message.createdAtIso,
        messages: [...conv.messages, message],
      };
    }),
  };
}

function isoOffsetMinutes(nowMs: number, deltaMinutes: number): string {
  return new Date(nowMs + deltaMinutes * 60_000).toISOString();
}

export function createInitialCrmApexState(nowMs = Date.now()): CrmApexState {
  const initialWhatsappLines = createDefaultWhatsappLines();
  const initialOverflowRules = createDefaultOverflowRules(
    initialWhatsappLines,
    new Date(nowMs).toISOString(),
  );

  const initial: CrmApexState = {
    connection: {
      mode: 'baileys',
      status: 'disconnected',
      profileName: '',
      phoneNumber: '',
    },
    whatsappLines: initialWhatsappLines,
    overflowRules: initialOverflowRules,
    contacts: [
      {
        id: 'ct-1',
        name: 'Marina Vasconcelos',
        company: 'TechNova Soluções Digitais Ltda',
        phone: '+55 (11) 99142-8830',
        email: 'marina@technova.com.br',
        avatarInitials: 'MV',
        avatarTone: '#10B981',
        notes: 'Interessada em migração contábil + BPO financeiro mensal.',
        createdAtIso: isoOffsetMinutes(nowMs, -120),
      },
      {
        id: 'ct-2',
        name: 'Ricardo Alencar',
        company: 'Grupo Alencar Logística S/A',
        phone: '+55 (11) 97721-5410',
        email: 'ricardo@alencarlog.com.br',
        avatarInitials: 'RA',
        avatarTone: '#0EA5E9',
        notes: 'Solicitou proposta para Lucro Real com 3 filiais.',
        createdAtIso: isoOffsetMinutes(nowMs, -90),
        source: 'csv',
      },
      {
        id: 'ct-3',
        name: 'Camila Freitas',
        company: 'Clínica Vida Plena Odontologia',
        phone: '+55 (21) 98814-2090',
        email: 'camila@vidaplena.med.br',
        avatarInitials: 'CF',
        avatarTone: '#F59E0B',
        notes: 'Avaliando planejamento de Fator R no Simples Nacional.',
        createdAtIso: isoOffsetMinutes(nowMs, -45),
        source: 'whatsapp',
      },
    ],
    conversations: [
      {
        id: 'conv-1',
        contactId: 'ct-1',
        status: 'aberta',
        unreadCount: 1,
        lastMessageAtIso: isoOffsetMinutes(nowMs, -5),
        messages: [
          {
            id: 'msg-100a',
            conversationId: 'conv-1',
            sender: 'cliente',
            senderName: 'Marina Vasconcelos',
            body: 'Bom dia! Preciso da 2ª via do boleto da mensalidade deste mês.',
            createdAtIso: isoOffsetMinutes(nowMs, -4 * 1440 - 40),
          },
          {
            id: 'msg-100b',
            conversationId: 'conv-1',
            sender: 'ia',
            senderName: 'Sofia IA — Atendimento & Pré-Vendas',
            body: 'Olá, Marina! Com certeza, você também pode baixar a 2ª via no Portal do Cliente APEX. Pode confirmar o CNPJ para agilizar o reenvio?',
            createdAtIso: isoOffsetMinutes(nowMs, -4 * 1440 - 38),
            whatsappDelivered: true,
          },
          {
            id: 'msg-100c',
            conversationId: 'conv-1',
            sender: 'cliente',
            senderName: 'Marina Vasconcelos',
            body: 'Qual o prazo da guia do imposto DAS deste mês?',
            createdAtIso: isoOffsetMinutes(nowMs, -2 * 1440 - 60),
          },
          {
            id: 'msg-100d',
            conversationId: 'conv-1',
            sender: 'ia',
            senderName: 'Sofia IA — Atendimento & Pré-Vendas',
            body: 'Olá, Marina! O vencimento padrão do DAS é todo dia 20 (ou próximo dia útil). Já verifiquei com o fiscal para disponibilizar a guia no portal.',
            createdAtIso: isoOffsetMinutes(nowMs, -2 * 1440 - 58),
            whatsappDelivered: true,
          },
          {
            id: 'msg-100e',
            conversationId: 'conv-1',
            sender: 'humano',
            senderName: 'Equipe APEX',
            body: 'Marina, guia DAS conferida e publicada no seu Portal do Cliente!',
            createdAtIso: isoOffsetMinutes(nowMs, -2 * 1440 - 25),
            whatsappDelivered: true,
          },
          {
            id: 'msg-100f',
            conversationId: 'conv-1',
            sender: 'cliente',
            senderName: 'Marina Vasconcelos',
            body: 'Vocês também fazem plano com BPO financeiro completo?',
            createdAtIso: isoOffsetMinutes(nowMs, -1 * 1440 - 30),
          },
          {
            id: 'msg-100g',
            conversationId: 'conv-1',
            sender: 'ia',
            senderName: 'Sofia IA — Atendimento & Pré-Vendas',
            body: 'Sim, Marina! Nosso Plano Performance + BPO parte de R$ 2.290/mês com conciliação OFX semanal e DRE gerencial. Posso agendar um diagnóstico rápido?',
            createdAtIso: isoOffsetMinutes(nowMs, -1 * 1440 - 29),
            whatsappDelivered: true,
          },
          {
            id: 'msg-101',
            conversationId: 'conv-1',
            sender: 'cliente',
            senderName: 'Marina Vasconcelos',
            body: 'Olá! Gostaria de entender qual plano contábil atende uma empresa de tecnologia no Lucro Presumido com 14 colaboradores.',
            createdAtIso: isoOffsetMinutes(nowMs, -5),
          },
        ],
      },
      {
        id: 'conv-2',
        contactId: 'ct-2',
        status: 'aberta',
        unreadCount: 0,
        lastMessageAtIso: isoOffsetMinutes(nowMs, -20),
        messages: [
          {
            id: 'msg-200a',
            conversationId: 'conv-2',
            sender: 'cliente',
            senderName: 'Ricardo Alencar',
            body: 'Olá, quero saber o valor e os planos para Lucro Real com filiais.',
            createdAtIso: isoOffsetMinutes(nowMs, -5 * 1440 - 20),
          },
          {
            id: 'msg-200b',
            conversationId: 'conv-2',
            sender: 'ia',
            senderName: 'Sofia IA — Atendimento & Pré-Vendas',
            body: 'Olá, Ricardo! Atendemos empresas no Lucro Real com matriz e filiais. Para montar a proposta sob medida, quantas filiais e colaboradores vocês possuem?',
            createdAtIso: isoOffsetMinutes(nowMs, -5 * 1440 - 18),
            whatsappDelivered: true,
          },
          {
            id: 'msg-200c',
            conversationId: 'conv-2',
            sender: 'humano',
            senderName: 'Equipe APEX',
            body: 'Ricardo, encaminhei o escopo técnico de Lucro Real para o seu e-mail.',
            createdAtIso: isoOffsetMinutes(nowMs, -3 * 1440 - 15),
            whatsappDelivered: true,
          },
          {
            id: 'msg-200d',
            conversationId: 'conv-2',
            sender: 'cliente',
            senderName: 'Ricardo Alencar',
            body: 'Preciso confirmar a guia DARF de IRRF das filiais.',
            createdAtIso: isoOffsetMinutes(nowMs, -1 * 1440 - 10),
          },
          {
            id: 'msg-200e',
            conversationId: 'conv-2',
            sender: 'ia',
            senderName: 'Sofia IA — Atendimento & Pré-Vendas',
            body: 'Perfeito, Ricardo! Para consultar o status exato do DARF de IRRF das filiais, informe a competência desejada que já acionamos o setor fiscal.',
            createdAtIso: isoOffsetMinutes(nowMs, -1 * 1440 - 9),
            whatsappDelivered: true,
          },
          {
            id: 'msg-201',
            conversationId: 'conv-2',
            sender: 'cliente',
            senderName: 'Ricardo Alencar',
            body: 'Boa tarde! O valor da proposta de Lucro Real já inclui a escrituração das 3 filiais?',
            createdAtIso: isoOffsetMinutes(nowMs, -25),
          },
          {
            id: 'msg-202',
            conversationId: 'conv-2',
            sender: 'humano',
            senderName: 'Equipe APEX',
            body: 'Boa tarde, Ricardo! Sim, matriz e filiais já estão contempladas na proposta enviada.',
            createdAtIso: isoOffsetMinutes(nowMs, -20),
            whatsappDelivered: true,
          },
          {
            id: 'msg-203',
            conversationId: 'conv-2',
            sender: 'ia',
            senderName: 'Sofia IA — Atendimento & Pré-Vendas',
            body: 'Caso queira, já posso gerar o resumo dos próximos passos para formalizarmos o contrato hoje mesmo.',
            createdAtIso: isoOffsetMinutes(nowMs, -18),
            whatsappDelivered: true,
          },
        ],
      },
      {
        id: 'conv-3',
        contactId: 'ct-3',
        status: 'aberta',
        unreadCount: 0,
        lastMessageAtIso: isoOffsetMinutes(nowMs, -12),
        messages: [],
      },
    ],
    aiAgents: [
      {
        id: 'ai-sdr',
        name: 'Sofia IA — Atendimento & Pré-Vendas',
        specialty: 'Qualificação de Leads e Respostas Comerciais',
        model: 'gemini-4-hydrogen',
        active: true,
        autoQualify: true,
        handoffToHuman: true,
        autoReplyInChat: true,
        responseDelaySeconds: 3,
        temperature: DEFAULT_AI_TEMPERATURE,
        maxOutputTokens: DEFAULT_AI_MAX_OUTPUT_TOKENS,
        toneOfVoice: 'consultivo_executivo',
        toneInstructions:
          'Cumprimente pelo primeiro nome, escreva parágrafos curtos (máx. 3 linhas por bloco), evite jargão excessivo e finalize sempre com uma pergunta objetiva.',
        systemPrompt:
          'Você é Sofia, especialista em atendimento da APEX Inteligência Empresarial. Seja cordial, objetiva e consultiva. Colete regime tributário, faturamento médio e número de colaboradores antes de encaminhar ao consultor.',
        knowledgeBase:
          'Atendimento 100% digital com portal do cliente integrado, emissão guiada de obrigações e BPO financeiro.',
        knowledgeDocuments: [
          {
            id: 'doc-planos-apex',
            title: 'Tabela de Planos & Escopo Comercial 2026',
            category: 'Planos & Preços',
            fileName: 'planos_apex_2026.md',
            enabled: true,
            updatedAtIso: isoOffsetMinutes(nowMs, -180),
            content:
              'Plano Essencial (MEI): R$ 299/mês — DAS, Declaração Anual e suporte WhatsApp.\nPlano Start (Simples Nacional): R$ 650/mês — contabilidade completa, folha até 3 pessoas e Portal do Cliente.\nPlano Crescimento: R$ 1.190/mês — Simples/Presumido, planejamento Fator R e reuniões trimestrais.\nPlano Performance + BPO: a partir de R$ 2.290/mês — Lucro Presumido/Real, conciliação bancária OFX semanal e DRE gerencial.',
          },
          {
            id: 'doc-faq-migracao',
            title: 'FAQ — Migração de Contabilidade',
            category: 'FAQ & Objeções',
            fileName: 'faq_migracao_contabil.txt',
            enabled: true,
            updatedAtIso: isoOffsetMinutes(nowMs, -120),
            content:
              'Troca de contador: pode ser feita em qualquer mês sem multas, nossa equipe solicita balancete e documentação diretamente ao contador anterior.\nHorário comercial: segunda a sexta das 08h às 18h.',
          },
        ],
      },
    ],
    aiSystemInstructions: createDefaultAiSystemInstructions(isoOffsetMinutes(nowMs, -30)),
    autoResponderEnabled: true,
    autoResponderRules: [
      {
        id: 'ar-boleto',
        name: '2ª Via de Boleto & Cobrança',
        enabled: true,
        keywords: ['boleto', 'fatura', '2ª via', 'segunda via', 'pagamento'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId: 'ai-sdr',
        aiGuidance:
          'Acolha o pedido de boleto/fatura, explique que o documento também fica disponível no Portal do Cliente APEX e solicite o CNPJ ou competência desejada para agilizar o envio imediato pelo financeiro.',
        fixedReply:
          'Olá {nome}! Recebemos seu pedido de boleto. Informe o CNPJ ou mês de referência para reenviarmos sua guia atualizada agora mesmo.',
        cooldownMinutes: 10,
        triggerCount: 5,
        lastTriggeredAtIso: isoOffsetMinutes(nowMs, -45),
        updatedAtIso: isoOffsetMinutes(nowMs, -90),
      },
      {
        id: 'ar-imposto',
        name: 'Dúvidas sobre Impostos & Guias',
        enabled: true,
        keywords: ['imposto', 'impostos', 'das', 'darf', 'guia', 'tributo'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId: 'ai-sdr',
        aiGuidance:
          'Esclareça dúvidas gerais sobre guias e tributos (DAS, DARF, Simples Nacional, Fator R, Lucro Presumido/Real) mantendo a persona da empresa e peça o CNPJ/competência para confirmar o status exato da guia.',
        fixedReply:
          'Olá {nome}! Sobre impostos e guias fiscais, nossa equipe fiscal já pode verificar sua competência. Qual o nome da empresa ou CNPJ?',
        cooldownMinutes: 10,
        triggerCount: 4,
        lastTriggeredAtIso: isoOffsetMinutes(nowMs, -130),
        updatedAtIso: isoOffsetMinutes(nowMs, -75),
      },
      {
        id: 'ar-planos',
        name: 'Orçamento & Planos Contábeis',
        enabled: true,
        keywords: ['plano', 'planos', 'preço', 'valor', 'orçamento', 'proposta'],
        matchMode: 'any',
        responseMode: 'ai_persona',
        agentId: 'ai-sdr',
        aiGuidance:
          'Apresente de forma objetiva os planos da tabela na base de conhecimento e pergunte o regime tributário e número de colaboradores para indicar o plano ideal.',
        fixedReply:
          'Olá {nome}! Temos planos sob medida para MEI, Simples Nacional, Lucro Presumido e Real. Qual o regime atual da sua empresa?',
        cooldownMinutes: 15,
        triggerCount: 3,
        lastTriggeredAtIso: isoOffsetMinutes(nowMs, -300),
        updatedAtIso: isoOffsetMinutes(nowMs, -60),
      },
    ],
    autoResponderLogs: [
      {
        id: 'ar-log-seed-1',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['boleto', '2ª via'],
        incomingExcerpt: 'Bom dia! Preciso da 2ª via do boleto da mensalidade deste mês.',
        replyExcerpt:
          'Olá, Marina! Com certeza, você também pode baixar a 2ª via no Portal do Cliente APEX...',
        fullIncomingBody: 'Bom dia! Preciso da 2ª via do boleto da mensalidade deste mês.',
        fullReplyBody:
          'Olá, Marina! Com certeza, você também pode baixar a 2ª via no Portal do Cliente APEX.\n\nPode confirmar o CNPJ ou a competência desejada para agilizar o reenvio imediato pelo financeiro?',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -45),
      },
      {
        id: 'ar-log-seed-2',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['darf', 'guia'],
        incomingExcerpt: 'Preciso confirmar a guia DARF de IRRF das filiais.',
        replyExcerpt:
          'Perfeito, Ricardo! Para consultar o status exato do DARF de IRRF das filiais, informe a competência...',
        fullIncomingBody: 'Preciso confirmar a guia DARF de IRRF das filiais.',
        fullReplyBody:
          'Perfeito, Ricardo! Para consultar o status exato do DARF de IRRF das filiais, informe a competência desejada que já acionamos o setor fiscal da APEX.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -130),
      },
      {
        id: 'ar-log-seed-3',
        ruleId: 'ar-planos',
        ruleName: 'Orçamento & Planos Contábeis',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['plano'],
        incomingExcerpt: 'Vocês também fazem plano com BPO financeiro completo?',
        replyExcerpt:
          'Sim, Marina! Nosso Plano Performance + BPO parte de R$ 2.290/mês com conciliação OFX semanal...',
        fullIncomingBody: 'Vocês também fazem plano com BPO financeiro completo?',
        fullReplyBody:
          'Sim, Marina! Nosso Plano Performance + BPO parte de R$ 2.290/mês com conciliação OFX semanal e DRE gerencial.\n\nPosso agendar um diagnóstico rápido com nosso consultor?',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -300),
      },
      {
        id: 'ar-log-seed-4',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['fatura'],
        incomingExcerpt: 'Conseguem reenviar minha fatura de honorários?',
        replyExcerpt:
          'Olá, Camila! Recebemos sua solicitação de fatura e já sinalizamos o financeiro...',
        fullIncomingBody: 'Conseguem reenviar minha fatura de honorários?',
        fullReplyBody:
          'Olá, Camila! Recebemos sua solicitação de fatura e já sinalizamos o financeiro. Caso prefira, ela também fica disponível 24h no Portal do Cliente APEX.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -1 * 1440 - 90),
      },
      {
        id: 'ar-log-seed-5',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['imposto', 'das', 'guia'],
        incomingExcerpt: 'Qual o prazo da guia do imposto DAS deste mês?',
        replyExcerpt:
          'Olá, Marina! O vencimento padrão do DAS é todo dia 20 (ou próximo dia útil)...',
        fullIncomingBody: 'Qual o prazo da guia do imposto DAS deste mês?',
        fullReplyBody:
          'Olá, Marina! O vencimento padrão do DAS é todo dia 20 (ou próximo dia útil). Já verifiquei com o fiscal para disponibilizar a guia no portal.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -2 * 1440 - 58),
      },
      {
        id: 'ar-log-seed-6',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['imposto'],
        incomingExcerpt: 'Dúvida rápida sobre cálculo de imposto do Fator R.',
        replyExcerpt:
          'Olá, Camila! O Fator R compara a folha dos últimos 12 meses com o faturamento bruto...',
        fullIncomingBody: 'Dúvida rápida sobre cálculo de imposto do Fator R.',
        fullReplyBody:
          'Olá, Camila! O Fator R compara a folha salarial dos últimos 12 meses com o faturamento bruto (acima de 28% enquadra no Anexo III com alíquota reduzida).\n\nDeseja que nossa equipe rode uma simulação com o CNPJ da clínica?',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: false,
        errorMessage: 'Timeout na ponte WhatsApp ao confirmar entrega (salvo apenas no CRM).',
        createdAtIso: isoOffsetMinutes(nowMs, -2 * 1440 - 210),
      },
      {
        id: 'ar-log-seed-7',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['pagamento'],
        incomingExcerpt: 'Enviei o comprovante de pagamento da mensalidade.',
        replyExcerpt:
          'Obrigado pelo envio, Ricardo! Nossa equipe financeira fará a baixa em instantes...',
        fullIncomingBody: 'Enviei o comprovante de pagamento da mensalidade.',
        fullReplyBody:
          'Obrigado pelo envio, Ricardo! Nossa equipe financeira fará a conferência e baixa em instantes e confirmará no seu Portal do Cliente.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -3 * 1440 - 110),
      },
      {
        id: 'ar-log-seed-8',
        ruleId: 'ar-planos',
        ruleName: 'Orçamento & Planos Contábeis',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['valor', 'planos'],
        incomingExcerpt: 'Olá, quero saber o valor e os planos para Lucro Real com filiais.',
        replyExcerpt:
          'Olá, Ricardo! Atendemos empresas no Lucro Real com matriz e filiais...',
        fullIncomingBody: 'Olá, quero saber o valor e os planos para Lucro Real com filiais.',
        fullReplyBody:
          'Olá, Ricardo! Atendemos empresas no Lucro Real com matriz e filiais. Para montar a proposta sob medida, quantas filiais e colaboradores vocês possuem?',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -5 * 1440 - 18),
      },
      {
        id: 'ar-log-seed-9',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['boleto'],
        incomingExcerpt: 'Meu boleto venceu ontem, consigo atualizar?',
        replyExcerpt:
          'Olá, Camila! Claro, informe o CNPJ e a competência para emitirmos o boleto atualizado...',
        fullIncomingBody: 'Meu boleto venceu ontem, consigo atualizar?',
        fullReplyBody:
          'Olá, Camila! Claro, informe o CNPJ e a competência para emitirmos o boleto atualizado com nova data de vencimento.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -4 * 1440 - 180),
      },
      {
        id: 'ar-log-seed-10',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['segunda via'],
        incomingExcerpt: 'Preciso da segunda via da guia de honorários.',
        replyExcerpt:
          'Olá, Marina! Já registramos seu pedido de segunda via de honorários...',
        fullIncomingBody: 'Preciso da segunda via da guia de honorários.',
        fullReplyBody:
          'Olá, Marina! Já registramos seu pedido de segunda via da guia de honorários. Assim que a conexão WhatsApp normalizar, reenviaremos automaticamente.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: false,
        errorMessage: 'Sessão WhatsApp desconectada no momento do disparo (reconecte via QR Code).',
        createdAtIso: isoOffsetMinutes(nowMs, -5 * 1440 - 200),
      },
      {
        id: 'ar-log-seed-11',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['tributo'],
        incomingExcerpt: 'Qual tributo incide sobre serviços de logística interestadual?',
        replyExcerpt:
          'Olá, Ricardo! Na logística interestadual avaliamos ICMS/ISS e créditos de PIS/COFINS no Lucro Real...',
        fullIncomingBody: 'Qual tributo incide sobre serviços de logística interestadual?',
        fullReplyBody:
          'Olá, Ricardo! Na logística interestadual avaliamos ICMS de transporte (CT-e) e créditos de PIS/COFINS no Lucro Real.\n\nPosso conectar você com nosso especialista tributário?',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -6 * 1440 - 80),
      },
      {
        id: 'ar-log-seed-12',
        ruleId: 'ar-planos',
        ruleName: 'Orçamento & Planos Contábeis',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['orçamento', 'proposta'],
        incomingExcerpt: 'Gostaria de um orçamento para clínica odontológica no Simples.',
        replyExcerpt:
          'Olá, Camila! Para clínicas odontológicas no Simples Nacional analisamos o Fator R no Plano Crescimento...',
        fullIncomingBody: 'Gostaria de um orçamento para clínica odontológica no Simples.',
        fullReplyBody:
          'Olá, Camila! Para clínicas odontológicas no Simples Nacional analisamos o Fator R no Plano Crescimento (R$ 1.190/mês) para reduzir sua carga tributária.\n\nQual a faixa de faturamento mensal da clínica?',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -6 * 1440 - 40),
      },
      {
        id: 'ar-log-seed-13',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['boleto'],
        incomingExcerpt: 'Pode reenviar o boleto de honorários deste mês?',
        replyExcerpt: 'Olá, Marina! Já disponibilizamos a 2ª via no Portal do Cliente APEX.',
        fullIncomingBody: 'Pode reenviar o boleto de honorários deste mês?',
        fullReplyBody: 'Olá, Marina! Já disponibilizamos a 2ª via no Portal do Cliente APEX. Caso precise, me informe o CNPJ para reenvio direto.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -8 * 1440 - 95),
      },
      {
        id: 'ar-log-seed-14',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['darf'],
        incomingExcerpt: 'Qual o código de receita do DARF de IRRF?',
        replyExcerpt: 'Olá, Ricardo! O código padrão de IRRF sobre folha é 0561 e para serviços 1708.',
        fullIncomingBody: 'Qual o código de receita do DARF de IRRF?',
        fullReplyBody: 'Olá, Ricardo! O código padrão de IRRF sobre folha é 0561 e para serviços 1708. Nossa equipe fiscal já validou sua guia.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -10 * 1440 - 120),
      },
      {
        id: 'ar-log-seed-15',
        ruleId: 'ar-planos',
        ruleName: 'Orçamento & Planos Contábeis',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['plano'],
        incomingExcerpt: 'O plano Crescimento cobre folha de pagamento?',
        replyExcerpt: 'Sim, Camila! O Plano Crescimento contempla folha e monitoramento do Fator R.',
        fullIncomingBody: 'O plano Crescimento cobre folha de pagamento?',
        fullReplyBody: 'Sim, Camila! O Plano Crescimento contempla folha de pagamento e monitoramento mensal do Fator R.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -12 * 1440 - 70),
      },
      {
        id: 'ar-log-seed-16',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['guia'],
        incomingExcerpt: 'A guia do FGTS Digital já foi emitida?',
        replyExcerpt: 'Olá, Marina! Estamos confirmando o protocolo da guia FGTS Digital.',
        fullIncomingBody: 'A guia do FGTS Digital já foi emitida?',
        fullReplyBody: 'Olá, Marina! Estamos confirmando o protocolo da guia FGTS Digital para publicação imediata no portal.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: false,
        errorMessage: 'Instabilidade momentânea na ponte WhatsApp.',
        createdAtIso: isoOffsetMinutes(nowMs, -12 * 1440 - 210),
      },
      {
        id: 'ar-log-seed-17',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['fatura'],
        incomingExcerpt: 'Recebi a fatura por e-mail, tudo certo!',
        replyExcerpt: 'Excelente, Ricardo! Qualquer dúvida sobre a fatura estamos à disposição.',
        fullIncomingBody: 'Recebi a fatura por e-mail, tudo certo!',
        fullReplyBody: 'Excelente, Ricardo! Qualquer dúvida sobre a fatura estamos à disposição.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -15 * 1440 - 65),
      },
      {
        id: 'ar-log-seed-18',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['das', 'imposto'],
        incomingExcerpt: 'O DAS deste mês teve redução pelo Fator R?',
        replyExcerpt: 'Sim, Camila! Com o enquadramento no Anexo III houve economia tributária neste mês.',
        fullIncomingBody: 'O DAS deste mês teve redução pelo Fator R?',
        fullReplyBody: 'Sim, Camila! Com o enquadramento no Anexo III houve economia tributária expressiva neste mês.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -17 * 1440 - 150),
      },
      {
        id: 'ar-log-seed-19',
        ruleId: 'ar-planos',
        ruleName: 'Orçamento & Planos Contábeis',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['proposta'],
        incomingExcerpt: 'Consegue enviar uma proposta para BPO financeiro?',
        replyExcerpt: 'Olá, Marina! Encaminhamos o comparativo do Plano Performance + BPO.',
        fullIncomingBody: 'Consegue enviar uma proposta para BPO financeiro?',
        fullReplyBody: 'Olá, Marina! Encaminhamos o comparativo do Plano Performance + BPO com conciliação semanal.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -19 * 1440 - 90),
      },
      {
        id: 'ar-log-seed-20',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['pagamento'],
        incomingExcerpt: 'Posso alterar o vencimento do pagamento para dia 15?',
        replyExcerpt: 'Olá, Camila! O financeiro já recebeu seu pedido de ajuste de vencimento.',
        fullIncomingBody: 'Posso alterar o vencimento do pagamento para dia 15?',
        fullReplyBody: 'Olá, Camila! O financeiro já recebeu seu pedido de ajuste de vencimento para o dia 15.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -21 * 1440 - 110),
      },
      {
        id: 'ar-log-seed-21',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['tributo'],
        incomingExcerpt: 'Qual o prazo do PIS/COFINS no Lucro Real?',
        replyExcerpt: 'Olá, Ricardo! O vencimento padrão de PIS/COFINS é dia 25 de cada mês.',
        fullIncomingBody: 'Qual o prazo do PIS/COFINS no Lucro Real?',
        fullReplyBody: 'Olá, Ricardo! O vencimento padrão de PIS/COFINS é dia 25 de cada mês (antecipado se cair em feriado/fim de semana).',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: false,
        errorMessage: 'Sessão WhatsApp expirada durante a madrugada.',
        createdAtIso: isoOffsetMinutes(nowMs, -23 * 1440 - 140),
      },
      {
        id: 'ar-log-seed-22',
        ruleId: 'ar-imposto',
        ruleName: 'Dúvidas sobre Impostos & Guias',
        contactId: 'ct-1',
        contactName: 'Marina Vasconcelos',
        contactPhone: '+55 (11) 99142-8830',
        matchedKeywords: ['imposto'],
        incomingExcerpt: 'Já temos previsão de fechamento do imposto trimestral?',
        replyExcerpt: 'Olá, Marina! A prévia de IRPJ/CSLL trimestral sai até sexta-feira.',
        fullIncomingBody: 'Já temos previsão de fechamento do imposto trimestral?',
        fullReplyBody: 'Olá, Marina! A prévia de IRPJ/CSLL trimestral sai até sexta-feira no seu Portal do Cliente.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -23 * 1440 - 60),
      },
      {
        id: 'ar-log-seed-23',
        ruleId: 'ar-planos',
        ruleName: 'Orçamento & Planos Contábeis',
        contactId: 'ct-2',
        contactName: 'Ricardo Alencar',
        contactPhone: '+55 (11) 97721-5410',
        matchedKeywords: ['orçamento'],
        incomingExcerpt: 'Vocês atendem abertura de filial em outro estado?',
        replyExcerpt: 'Sim, Ricardo! Fazemos abertura e inscrição estadual de filiais em todo o Brasil.',
        fullIncomingBody: 'Vocês atendem abertura de filial em outro estado?',
        fullReplyBody: 'Sim, Ricardo! Fazemos abertura e inscrição estadual de filiais em todo o Brasil.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -26 * 1440 - 80),
      },
      {
        id: 'ar-log-seed-24',
        ruleId: 'ar-boleto',
        ruleName: '2ª Via de Boleto & Cobrança',
        contactId: 'ct-3',
        contactName: 'Camila Freitas',
        contactPhone: '+55 (21) 98814-2090',
        matchedKeywords: ['boleto'],
        incomingExcerpt: 'Consegui pagar o boleto, obrigado!',
        replyExcerpt: 'Obrigado pela confirmação, Camila! Baixa registrada com sucesso.',
        fullIncomingBody: 'Consegui pagar o boleto, obrigado!',
        fullReplyBody: 'Obrigado pela confirmação, Camila! Baixa registrada com sucesso no sistema.',
        agentName: 'Sofia IA — Atendimento & Pré-Vendas',
        deliveredWhatsapp: true,
        createdAtIso: isoOffsetMinutes(nowMs, -28 * 1440 - 45),
      },
    ],
    autoResponderSchedule: createDefaultAutoResponderSchedule(new Date(nowMs).toISOString()),
    scheduledBroadcasts: createSeededScheduledBroadcasts(nowMs),
    dispatchLots: [],
    isolatedAttendanceMemory: {},
    dispatchedRegistry: buildDispatchedContactsRegistry(
      undefined,
      createSeededScheduledBroadcasts(nowMs),
    ),
    businessProfile: createDefaultBusinessProfile(
      'contabilidade',
      'APEX Inteligência Empresarial',
      new Date(nowMs).toISOString(),
    ),
    flows: [
      getNichePreset('contabilidade').buildFlagshipFlow('ai-sdr', new Date(nowMs).toISOString()),
    ],
    flowSessions: {},
    flowLogs: [],
    stages: DEFAULT_CRM_PIPELINE_STAGES,
    deals: [
      {
        id: 'deal-1',
        contactId: 'ct-1',
        conversationId: 'conv-1',
        stageId: 'st-proposta',
        title: 'Plano Performance + BPO TechNova',
        value: 2_290,
        ownerName: 'Equipe APEX',
        priority: 'alta',
        probability: 65,
        serviceTag: 'BPO Financeiro',
        expectedCloseDateIso: new Date(nowMs + 5 * 86_400_000).toISOString().slice(0, 10),
        nextAction: 'Validar conciliação bancária OFX com a diretoria',
        nextActionDateIso: new Date(nowMs).toISOString().slice(0, 10),
        notes: 'Aguardando confirmação sobre conciliação OFX semanal e fechamento da folha.',
        createdAtIso: isoOffsetMinutes(nowMs, -4 * 1440),
        updatedAtIso: isoOffsetMinutes(nowMs, -5),
      },
      {
        id: 'deal-2',
        contactId: 'ct-2',
        conversationId: 'conv-2',
        stageId: 'st-negociacao',
        title: 'Contabilidade Lucro Real — 3 Filiais',
        value: 3_490,
        ownerName: 'Equipe APEX',
        priority: 'alta',
        probability: 85,
        serviceTag: 'Lucro Real',
        expectedCloseDateIso: new Date(nowMs + 2 * 86_400_000).toISOString().slice(0, 10),
        nextAction: 'Enviar minuta contratual e cronograma de migração',
        nextActionDateIso: new Date(nowMs - 86_400_000).toISOString().slice(0, 10),
        notes: 'Escopo matriz + 3 filiais aprovado; falta assinatura digital do contrato.',
        createdAtIso: isoOffsetMinutes(nowMs, -6 * 1440),
        updatedAtIso: isoOffsetMinutes(nowMs, -20),
      },
      {
        id: 'deal-3',
        contactId: 'ct-3',
        stageId: 'st-novo',
        title: 'Planejamento Fator R — Clínica Vida Plena',
        value: 1_190,
        ownerName: 'Equipe APEX',
        priority: 'media',
        probability: 15,
        serviceTag: 'Planejamento Tributário',
        expectedCloseDateIso: new Date(nowMs + 12 * 86_400_000).toISOString().slice(0, 10),
        nextAction: 'Coletar extrato do Simples Nacional (PGDAS) últimos 12 meses',
        nextActionDateIso: new Date(nowMs + 2 * 86_400_000).toISOString().slice(0, 10),
        notes: 'Primeiro contato via WhatsApp interessada em reduzir alíquota para Anexo III.',
        createdAtIso: isoOffsetMinutes(nowMs, -2 * 1440),
        updatedAtIso: isoOffsetMinutes(nowMs, -45),
      },
      {
        id: 'deal-4',
        contactId: 'ct-1',
        conversationId: 'conv-1',
        stageId: 'st-ganho',
        title: 'Migração Societária & Certificado A1',
        value: 1_450,
        ownerName: 'Equipe APEX',
        priority: 'media',
        probability: 100,
        serviceTag: 'Simples Nacional',
        closedAtIso: isoOffsetMinutes(nowMs, -3 * 1440),
        notes: 'Contrato fechado e onboarding concluído com sucesso.',
        createdAtIso: isoOffsetMinutes(nowMs, -12 * 1440),
        updatedAtIso: isoOffsetMinutes(nowMs, -3 * 1440),
      },
    ],
  };

  initial.overflowAssignments = createSeededOverflowAssignments({
    contacts: initial.contacts,
    conversations: initial.conversations,
    lines: initialWhatsappLines,
    rules: initialOverflowRules,
    nowMs,
  });

  return initial;
}

/**
 * Safely normalizes any persisted CrmApexState (including older schema versions)
 * into the clean streamlined structure without crashing.
 */
export function normalizeCrmApexState(raw?: Partial<CrmApexState> | null): CrmApexState {
  const seed = createInitialCrmApexState();
  if (!raw || typeof raw !== 'object') return seed;

  const validStageIds = new Set(DEFAULT_CRM_PIPELINE_STAGES.map((s) => s.id));
  const mapLegacyStage = (stageId?: string): string => {
    if (!stageId) return 'st-novo';
    if (validStageIds.has(stageId)) return stageId;
    if (stageId === 'st-qualificacao') return 'st-atendimento';
    return 'st-novo';
  };

  const contacts: CrmContact[] = Array.isArray(raw.contacts)
    ? raw.contacts.map((c) => ({
        id: c.id || `ct-${uid()}`,
        name: c.name || 'Contato',
        company: c.company || '',
        phone: c.phone || '',
        email: c.email || '',
        avatarInitials: c.avatarInitials || getInitials(c.name || 'Contato'),
        avatarTone: c.avatarTone || '#10B981',
        notes: c.notes || '',
        createdAtIso: c.createdAtIso || new Date().toISOString(),
        source: c.source,
        whatsappJid: c.whatsappJid,
        googleResourceName: c.googleResourceName,
        optedOut: Boolean(c.optedOut),
        optedOutAtIso: c.optedOutAtIso,
      }))
    : seed.contacts;

  const conversations: CrmConversation[] = Array.isArray(raw.conversations)
    ? raw.conversations.map((conv) => {
        const rawStatus = String(conv.status || 'aberta');
        const status: CrmConversation['status'] =
          rawStatus === 'finalizada' ||
          rawStatus === 'finalizado_convertido' ||
          rawStatus === 'finalizado_sem_conversao'
            ? 'finalizada'
            : 'aberta';
        const messages: CrmMessage[] = Array.isArray(conv.messages)
          ? conv.messages.map((m) => ({
              id: m.id || `msg-${uid()}`,
              conversationId: m.conversationId || conv.id,
              sender:
                m.sender === 'cliente' ||
                m.sender === 'humano' ||
                m.sender === 'ia' ||
                m.sender === 'nota'
                  ? m.sender
                  : 'humano',
              senderName: m.senderName || 'Equipe',
              body: m.body || '',
              createdAtIso: m.createdAtIso || new Date().toISOString(),
              whatsappDelivered: Boolean(m.whatsappDelivered),
              whatsappError: m.whatsappError,
              buttons: Array.isArray(m.buttons) && m.buttons.length > 0 ? m.buttons : undefined,
              isFirstContactTemplate: Boolean(m.isFirstContactTemplate) || undefined,
              clickedButtonId: m.clickedButtonId,
              attendanceContext: m.attendanceContext,
              whatsappAccountId: m.whatsappAccountId,
              whatsappAccountLabel: m.whatsappAccountLabel,
            }))
          : [];
        return {
          id: conv.id || `conv-${uid()}`,
          contactId: conv.contactId,
          status,
          unreadCount: Number(conv.unreadCount) || 0,
          lastMessageAtIso: conv.lastMessageAtIso || new Date().toISOString(),
          messages,
          activeAttendanceContext: conv.activeAttendanceContext,
          whatsappAccountId: conv.whatsappAccountId,
          assignedSector: conv.assignedSector,
        };
      })
    : seed.conversations;

  const deals: CrmDeal[] = Array.isArray(raw.deals)
    ? raw.deals.map((d) => ({
        id: d.id || `deal-${uid()}`,
        contactId: d.contactId,
        conversationId: d.conversationId,
        stageId: mapLegacyStage(d.stageId),
        title: d.title || 'Oportunidade',
        value: Math.max(0, Number(d.value) || 0),
        ownerName: d.ownerName || 'Equipe',
        priority:
          d.priority === 'alta' || d.priority === 'media' || d.priority === 'baixa'
            ? d.priority
            : 'media',
        probability:
          typeof d.probability === 'number' && Number.isFinite(d.probability)
            ? Math.max(0, Math.min(100, Math.round(d.probability)))
            : undefined,
        serviceTag: d.serviceTag,
        expectedCloseDateIso: d.expectedCloseDateIso,
        nextAction: d.nextAction,
        nextActionDateIso: d.nextActionDateIso,
        lostReason: d.lostReason,
        notes: d.notes || '',
        createdAtIso: d.createdAtIso,
        closedAtIso: d.closedAtIso,
        updatedAtIso: d.updatedAtIso || new Date().toISOString(),
      }))
    : seed.deals;

  const rawAiAgents =
    Array.isArray(raw.aiAgents) && raw.aiAgents.length > 0 ? raw.aiAgents : seed.aiAgents;
  const aiAgents: CrmAiAgent[] = rawAiAgents.map((agent) => ({
    ...agent,
    temperature: clampAiTemperature(agent.temperature),
    maxOutputTokens: clampAiMaxOutputTokens(agent.maxOutputTokens),
  }));
  const fallbackAgentId = aiAgents[0]?.id || 'ai-sdr';

  const autoResponderEnabled =
    typeof raw.autoResponderEnabled === 'boolean' ? raw.autoResponderEnabled : true;

  const autoResponderRules: CrmAutoResponderRule[] = Array.isArray(raw.autoResponderRules)
    ? raw.autoResponderRules.map((r) => ({
        id: r.id || `ar-${uid()}`,
        name: r.name || 'Regra Auto-Responder',
        enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
        keywords: Array.isArray(r.keywords)
          ? r.keywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          : [],
        matchMode:
          r.matchMode === 'all' || r.matchMode === 'exact' || r.matchMode === 'any'
            ? r.matchMode
            : 'any',
        responseMode: r.responseMode === 'fixed_template' ? 'fixed_template' : 'ai_persona',
        agentId: aiAgents.some((a) => a.id === r.agentId) ? r.agentId : fallbackAgentId,
        aiGuidance: typeof r.aiGuidance === 'string' ? r.aiGuidance : '',
        fixedReply: typeof r.fixedReply === 'string' ? r.fixedReply : '',
        cooldownMinutes: Math.max(0, Math.min(1440, Number(r.cooldownMinutes) || 0)),
        triggerCount: Math.max(0, Number(r.triggerCount) || 0),
        lastTriggeredAtIso: r.lastTriggeredAtIso,
        updatedAtIso: r.updatedAtIso || new Date().toISOString(),
      }))
    : seed.autoResponderRules || [];

  const autoResponderLogs: CrmAutoResponderLog[] = Array.isArray(raw.autoResponderLogs)
    ? raw.autoResponderLogs.slice(0, 50)
    : [];

  const scheduledBroadcasts: CrmScheduledBroadcast[] = Array.isArray(raw.scheduledBroadcasts)
    ? raw.scheduledBroadcasts.map((b) => ({
        id: b.id || `bcast-${uid()}`,
        dispatchMode: b.dispatchMode === 'imediato' ? 'imediato' : 'agendado',
        title: b.title || 'Campanha Agendada',
        empresa_id: b.empresa_id?.trim() || undefined,
        empresaNome: b.empresaNome?.trim() || undefined,
        nicho_id: b.nicho_id ? getNichePreset(b.nicho_id).id : undefined,
        nichoLabel: b.nichoLabel?.trim() || undefined,
        fluxo_id: b.fluxo_id?.trim() || undefined,
        fluxoNome: b.fluxoNome?.trim() || undefined,
        messageTemplate: b.messageTemplate || '',
        audienceType:
          b.audienceType === 'lista_importada' ||
          b.audienceType === 'nunca_enviei' ||
          b.audienceType === 'contatos_selecionados' ||
          b.audienceType === 'etapa_kanban' ||
          b.audienceType === 'origem_contato' ||
          b.audienceType === 'clientes_erp' ||
          b.audienceType === 'todos_contatos'
            ? b.audienceType
            : 'todos_contatos',
        targetContactIds: Array.isArray(b.targetContactIds) ? b.targetContactIds : [],
        targetStageId: b.targetStageId,
        targetSource: b.targetSource,
        importedSourceFilter: b.importedSourceFilter,
        allowResendToDispatched:
          typeof b.allowResendToDispatched === 'boolean' ? b.allowResendToDispatched : false,
        scheduledForIso: b.scheduledForIso || new Date().toISOString(),
        recurrence:
          b.recurrence === 'diario' ||
          b.recurrence === 'semanal' ||
          b.recurrence === 'mensal'
            ? b.recurrence
            : 'unico',
        intervalSeconds: Math.max(1, Math.min(60, Number(b.intervalSeconds) || 3)),
        status:
          b.status === 'agendado' ||
          b.status === 'enviando' ||
          b.status === 'concluido' ||
          b.status === 'parcial' ||
          b.status === 'falha' ||
          b.status === 'pausado' ||
          b.status === 'cancelado'
            ? b.status
            : 'agendado',
        createdBy: b.createdBy || 'Equipe APEX',
        createdAtIso: b.createdAtIso || new Date().toISOString(),
        updatedAtIso: b.updatedAtIso || new Date().toISOString(),
        lastRunAtIso: b.lastRunAtIso,
        totalRecipients: Math.max(0, Number(b.totalRecipients) || 0),
        sentCount: Math.max(0, Number(b.sentCount) || 0),
        failedCount: Math.max(0, Number(b.failedCount) || 0),
        results: Array.isArray(b.results) ? b.results : [],
        buttons: Array.isArray(b.buttons) && b.buttons.length > 0 ? b.buttons : undefined,
        onlyFirstContact: Boolean(b.onlyFirstContact) || undefined,
      }))
    : seed.scheduledBroadcasts || [];

  const rawConn = raw.connection as Partial<CrmApexState['connection']> | undefined;
  const connection: CrmApexState['connection'] = {
    mode: rawConn?.mode === 'evolution' ? 'evolution' : 'baileys',
    // Real status comes from server; never assume fake connected on fresh load
    status: 'disconnected',
    profileName: rawConn?.profileName || '',
    phoneNumber: rawConn?.phoneNumber || '',
    evolutionBaseUrl: rawConn?.evolutionBaseUrl || '',
    evolutionInstance: rawConn?.evolutionInstance || '',
  };

  const aiSystemInstructions = normalizeAiSystemInstructions(raw.aiSystemInstructions);

  const rawProfile = raw.businessProfile as Partial<CrmBusinessProfile> | undefined;
  const nichePreset = getNichePreset(rawProfile?.nicheId || 'contabilidade');
  const businessProfile: CrmBusinessProfile = {
    nicheId: nichePreset.id,
    subniche: rawProfile?.subniche?.trim() || getSubnichesForNiche(nichePreset.id)[0] || '',
    businessName:
      rawProfile?.businessName?.trim() ||
      aiSystemInstructions.companyName ||
      'APEX Inteligência Empresarial',
    segmentLabel: rawProfile?.segmentLabel?.trim() || nichePreset.segmentLabel,
    offerSummary: rawProfile?.offerSummary?.trim() || nichePreset.defaultOfferSummary,
    workingHours: rawProfile?.workingHours?.trim() || nichePreset.defaultWorkingHours,
    updatedAtIso: rawProfile?.updatedAtIso || new Date().toISOString(),
  };

  const flows: CrmLeadFlow[] = Array.isArray(raw.flows)
    ? raw.flows.map((f) => ({
        ...f,
        id: f.id || `flow-${uid()}`,
        name: f.name || 'Fluxo de Atendimento',
        empresa_id: f.empresa_id?.trim() || undefined,
        empresaNome: f.empresaNome?.trim() || undefined,
        companyOfferSummary: f.companyOfferSummary?.trim() || undefined,
        companyRestrictions: f.companyRestrictions?.trim() || undefined,
        nicheId: getNichePreset(f.nicheId || businessProfile.nicheId).id,
        subniche: f.subniche?.trim() || undefined,
        description: f.description || '',
        enabled: typeof f.enabled === 'boolean' ? f.enabled : false,
        triggerType:
          f.triggerType === 'qualquer_mensagem' ||
          f.triggerType === 'palavras_chave' ||
          f.triggerType === 'fora_horario'
            ? f.triggerType
            : 'qualquer_mensagem',
        triggerKeywords: Array.isArray(f.triggerKeywords)
          ? f.triggerKeywords.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          : [],
        matchMode:
          f.matchMode === 'all' || f.matchMode === 'exact' || f.matchMode === 'any'
            ? f.matchMode
            : 'any',
        agentId: aiAgents.some((a) => a.id === f.agentId) ? f.agentId : fallbackAgentId,
        autoCreateDeal: typeof f.autoCreateDeal === 'boolean' ? f.autoCreateDeal : true,
        initialStageId: mapLegacyStage(f.initialStageId),
        steps: Array.isArray(f.steps) ? f.steps : [],
        executionCount: Math.max(0, Number(f.executionCount) || 0),
        qualifiedCount: Math.max(0, Number(f.qualifiedCount) || 0),
        lastTriggeredAtIso: f.lastTriggeredAtIso,
        updatedAtIso: f.updatedAtIso || new Date().toISOString(),
      }))
    : seed.flows || [];

  const flowSessions: Record<string, CrmFlowSessionState> =
    raw.flowSessions && typeof raw.flowSessions === 'object' ? raw.flowSessions : {};

  const flowLogs: CrmFlowExecutionLog[] = Array.isArray(raw.flowLogs)
    ? raw.flowLogs.slice(0, 60)
    : [];

  const dispatchLots: CrmDispatchLot[] = Array.isArray(raw.dispatchLots)
    ? raw.dispatchLots
        .filter((lot): lot is CrmDispatchLot => Boolean(lot && typeof lot === 'object' && lot.id))
        .map((lot) => ({
          ...lot,
          nicho_id: getNichePreset(lot.nicho_id || businessProfile.nicheId).id,
          recipients: Array.isArray(lot.recipients) ? lot.recipients : [],
          history: Array.isArray(lot.history) ? lot.history : [],
          totalContacts: Math.max(0, Number(lot.totalContacts) || 0),
          sentCount: Math.max(0, Number(lot.sentCount) || 0),
          pendingCount: Math.max(0, Number(lot.pendingCount) || 0),
          repliedCount: Math.max(0, Number(lot.repliedCount) || 0),
          failedCount: Math.max(0, Number(lot.failedCount) || 0),
        }))
        .slice(0, 120)
    : [];

  const isolatedAttendanceMemory: Record<string, CrmIsolatedAttendanceThread> =
    raw.isolatedAttendanceMemory && typeof raw.isolatedAttendanceMemory === 'object'
      ? raw.isolatedAttendanceMemory
      : {};

  const whatsappLines = normalizeWhatsappLines(
    raw.whatsappLines,
    connection.phoneNumber,
  );
  const sectorRoutingRules = normalizeSectorRoutingRules(
    raw.sectorRoutingRules,
    whatsappLines,
  );
  const appointments = normalizeCrmAppointments(
    raw.appointments,
    contacts,
    conversations,
  );
  const overflowRules = normalizeOverflowRules(raw.overflowRules, whatsappLines);
  const overflowAssignments = normalizeOverflowAssignments(raw.overflowAssignments, {
    contacts,
    conversations,
    lines: whatsappLines,
    rules: overflowRules,
  });

  const autoResponderSchedule = normalizeAutoResponderSchedule(raw.autoResponderSchedule);
  const dispatchedRegistry = buildDispatchedContactsRegistry(
    raw.dispatchedRegistry,
    scheduledBroadcasts,
  );

  return {
    connection,
    whatsappLines,
    sectorRoutingRules,
    appointments,
    overflowRules,
    overflowAssignments,
    contacts,
    conversations,
    aiAgents,
    aiSystemInstructions,
    autoResponderEnabled,
    autoResponderSchedule,
    autoResponderRules,
    autoResponderLogs,
    scheduledBroadcasts,
    dispatchLots,
    isolatedAttendanceMemory,
    dispatchedRegistry,
    businessProfile,
    flows,
    flowSessions,
    flowLogs,
    stages: DEFAULT_CRM_PIPELINE_STAGES,
    deals,
  };
}
