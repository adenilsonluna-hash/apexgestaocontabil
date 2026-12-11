import type {
  CrmAiAgent,
  CrmAiSystemInstructions,
  CrmAiToneOfVoice,
} from '../types/crmApex.js';
import { getTonePresetMeta } from './crmApexEngine.js';

export interface SystemInstructionPreset {
  id: string;
  label: string;
  shortDesc: string;
  toneOfVoice: CrmAiToneOfVoice;
  toneInstructions: string;
  systemDirectives: string;
  restrictions: string;
}

export const SYSTEM_INSTRUCTION_PRESETS: SystemInstructionPreset[] = [
  {
    id: 'consultivo_contabil',
    label: 'Consultivo Contábil',
    shortDesc: 'Segurança técnica, clareza e orientação proativa para empresários.',
    toneOfVoice: 'consultivo_executivo',
    toneInstructions:
      'Cumprimente pelo primeiro nome, escreva blocos curtos de até 3 linhas para WhatsApp e finalize com uma pergunta objetiva para avançar o atendimento.',
    systemDirectives:
      'Você é o assistente oficial da empresa no WhatsApp. Responda com clareza usando o contexto atualizado da empresa, oriente sobre guias, boletos, obrigações e planos, e colete CNPJ ou competência quando necessário.',
    restrictions:
      'Nunca invente valores fora da tabela, não confirme quitação sem comprovante e encaminhe negociações contratuais especiais para um consultor humano.',
  },
  {
    id: 'suporte_agil',
    label: 'Suporte Ágil WhatsApp',
    shortDesc: 'Cordial, acolhedor e direto para resolver demandas do dia a dia.',
    toneOfVoice: 'cordial_proximo',
    toneInstructions:
      'Use linguagem natural, empática e direta ao ponto. Evite textos longos e destaque passos numerados quando orientar o cliente.',
    systemDirectives:
      'Atue como central de suporte rápido no WhatsApp. Acolha a solicitação do cliente, forneça instruções práticas com base no contexto da empresa e informe o prazo estimado de retorno da equipe.',
    restrictions:
      'Não compartilhe dados sigilosos sem confirmar o titular da empresa e avise quando a solicitação depender do horário comercial.',
  },
  {
    id: 'comercial_conversao',
    label: 'Pré-Vendas & Conversão',
    shortDesc: 'Foco em qualificação de leads, valor percebido e agendamento.',
    toneOfVoice: 'comercial_objetivo',
    toneInstructions:
      'Seja objetivo, confiante e consultivo. Destaque diferenciais concretos da empresa e conduza o lead para o próximo passo (diagnóstico ou proposta).',
    systemDirectives:
      'Você é especialista em pré-vendas no WhatsApp. Identifique o perfil do cliente (regime, porte e principal necessidade), apresente os diferenciais da empresa e proponha agendamento rápido.',
    restrictions:
      'Não conceda descontos sem aprovação comercial e mantenha transparência total sobre escopo e prazos.',
  },
];

const VALID_TONES_MAP: Record<CrmAiToneOfVoice, true> = {
  consultivo_executivo: true,
  cordial_proximo: true,
  tecnico_tributario: true,
  comercial_objetivo: true,
  personalizado: true,
};
const VALID_TONES = new Set<CrmAiToneOfVoice>(
  Object.keys(VALID_TONES_MAP) as CrmAiToneOfVoice[],
);

export function createDefaultAiSystemInstructions(
  nowIso = new Date().toISOString(),
): CrmAiSystemInstructions {
  return {
    enabled: true,
    applyToAutoResponder: true,
    companyName: 'APEX Inteligência Empresarial',
    companySegment: 'Contabilidade Digital, Consultoria Tributária e BPO Financeiro',
    businessHours: 'Segunda a sexta-feira, das 08h às 18h (horário de Brasília)',
    companyContext:
      'Atendimento 100% digital para MEI, Simples Nacional, Lucro Presumido e Lucro Real. Oferecemos Portal do Cliente integrado, emissão guiada de impostos (DAS, DARF, ISS, FGTS), folha de pagamento, certidões negativas e BPO financeiro mensal com DRE gerencial.',
    toneOfVoice: 'consultivo_executivo',
    toneInstructions:
      'Cumprimente pelo primeiro nome, escreva parágrafos curtos ideais para leitura no WhatsApp e finalize sempre com uma chamada clara para o próximo passo.',
    systemDirectives:
      'Você é o assistente oficial de atendimento no WhatsApp da empresa. Utilize sempre o contexto atualizado abaixo para responder dúvidas sobre boletos, impostos, guias, prazos e planos com precisão e cordialidade.',
    restrictions:
      'Não invente valores, prazos ou promessas fora do escopo cadastrado. Para negociações especiais ou casos jurídicos sensíveis, informe que um especialista humano assumirá imediatamente.',
    updatedAtIso: nowIso,
  };
}

export function normalizeAiSystemInstructions(
  raw?: Partial<CrmAiSystemInstructions> | null,
): CrmAiSystemInstructions {
  const defaults = createDefaultAiSystemInstructions();
  if (!raw || typeof raw !== 'object') return defaults;

  const toneCandidate = raw.toneOfVoice as CrmAiToneOfVoice | undefined;
  const toneOfVoice: CrmAiToneOfVoice =
    toneCandidate && VALID_TONES.has(toneCandidate) ? toneCandidate : defaults.toneOfVoice;

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    applyToAutoResponder:
      typeof raw.applyToAutoResponder === 'boolean'
        ? raw.applyToAutoResponder
        : defaults.applyToAutoResponder,
    companyName: typeof raw.companyName === 'string' ? raw.companyName : defaults.companyName,
    companySegment:
      typeof raw.companySegment === 'string' ? raw.companySegment : defaults.companySegment,
    businessHours:
      typeof raw.businessHours === 'string' ? raw.businessHours : defaults.businessHours,
    companyContext:
      typeof raw.companyContext === 'string' ? raw.companyContext : defaults.companyContext,
    toneOfVoice,
    toneInstructions:
      typeof raw.toneInstructions === 'string' ? raw.toneInstructions : defaults.toneInstructions,
    systemDirectives:
      typeof raw.systemDirectives === 'string' ? raw.systemDirectives : defaults.systemDirectives,
    restrictions:
      typeof raw.restrictions === 'string' ? raw.restrictions : defaults.restrictions,
    updatedAtIso:
      typeof raw.updatedAtIso === 'string' && raw.updatedAtIso.trim()
        ? raw.updatedAtIso
        : defaults.updatedAtIso,
  };
}

/**
 * Compiles the dynamic company context block injected into the AI's knowledge context.
 */
export function compileDynamicCompanyContext(
  instructions?: CrmAiSystemInstructions | null,
): string {
  if (!instructions || !instructions.enabled) return '';

  const lines: string[] = [];
  if (instructions.companyName.trim()) {
    lines.push(`Empresa: ${instructions.companyName.trim()}`);
  }
  if (instructions.companySegment.trim()) {
    lines.push(`Segmento e Especialidade: ${instructions.companySegment.trim()}`);
  }
  if (instructions.businessHours.trim()) {
    lines.push(`Horário de Atendimento: ${instructions.businessHours.trim()}`);
  }
  if (instructions.companyContext.trim()) {
    lines.push(`Contexto, Serviços e Diferenciais:\n${instructions.companyContext.trim()}`);
  }
  if (instructions.restrictions.trim()) {
    lines.push(`Políticas e Limites Obrigatórios:\n${instructions.restrictions.trim()}`);
  }

  if (lines.length === 0) return '';
  return `[CONTEXTO DINÂMICO DA EMPRESA]\n${lines.join('\n')}`;
}

/**
 * Compiles the dynamic system instructions + tone of voice block.
 */
export function compileDynamicSystemInstructions(
  instructions?: CrmAiSystemInstructions | null,
): string {
  if (!instructions || !instructions.enabled) return '';

  const toneMeta = getTonePresetMeta(instructions.toneOfVoice);
  const blocks: string[] = [];

  if (instructions.systemDirectives.trim()) {
    blocks.push(`Instruções de Sistema (Globais):\n${instructions.systemDirectives.trim()}`);
  }

  blocks.push(`Tom de Voz Dinâmico (${toneMeta.label}):\n${toneMeta.directive}`);

  if (instructions.toneInstructions.trim()) {
    blocks.push(`Diretrizes de Estilo e Saudação:\n${instructions.toneInstructions.trim()}`);
  }

  if (instructions.restrictions.trim()) {
    blocks.push(`Restrições Operacionais:\n${instructions.restrictions.trim()}`);
  }

  return blocks.join('\n\n');
}

/**
 * Resolves the effective tone, system prompt, and knowledge context for WhatsApp Auto-Responder,
 * merging dynamic system instructions whenever `enabled && applyToAutoResponder` are active.
 */
export function resolveAutoResponderDynamicConfig(params: {
  agent: CrmAiAgent;
  baseAgentPrompt: string;
  baseKnowledgeContext: string;
  systemInstructions?: CrmAiSystemInstructions | null;
}): {
  usesDynamicInstructions: boolean;
  effectiveToneId: CrmAiToneOfVoice;
  effectiveToneLabel: string;
  effectiveToneDirective: string;
  effectiveToneInstructions: string;
  effectiveAgentPrompt: string;
  effectiveKnowledgeBase: string;
} {
  const { agent, baseAgentPrompt, baseKnowledgeContext, systemInstructions } = params;
  const useDynamic = Boolean(
    systemInstructions && systemInstructions.enabled && systemInstructions.applyToAutoResponder,
  );

  if (!useDynamic || !systemInstructions) {
    const agentTone = getTonePresetMeta(agent.toneOfVoice);
    return {
      usesDynamicInstructions: false,
      effectiveToneId: agentTone.id,
      effectiveToneLabel: agentTone.label,
      effectiveToneDirective: `${agentTone.label} — ${agentTone.directive}`,
      effectiveToneInstructions: agent.toneInstructions || '',
      effectiveAgentPrompt: baseAgentPrompt,
      effectiveKnowledgeBase: baseKnowledgeContext,
    };
  }

  const dynamicTone = getTonePresetMeta(systemInstructions.toneOfVoice);
  const dynamicPromptBlock = compileDynamicSystemInstructions(systemInstructions);
  const dynamicContextBlock = compileDynamicCompanyContext(systemInstructions);

  const effectiveAgentPrompt = [
    dynamicPromptBlock,
    baseAgentPrompt ? `[PERSONA DO AGENTE VINCULADO (${agent.name})]\n${baseAgentPrompt}` : '',
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  const effectiveKnowledgeBase = [dynamicContextBlock, baseKnowledgeContext]
    .filter(Boolean)
    .join('\n\n---\n\n');

  return {
    usesDynamicInstructions: true,
    effectiveToneId: dynamicTone.id,
    effectiveToneLabel: dynamicTone.label,
    effectiveToneDirective: `${dynamicTone.label} — ${dynamicTone.directive}`,
    effectiveToneInstructions:
      systemInstructions.toneInstructions.trim() || agent.toneInstructions || '',
    effectiveAgentPrompt,
    effectiveKnowledgeBase,
  };
}
