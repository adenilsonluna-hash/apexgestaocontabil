import type {
  CrmBusinessNicheId,
  CrmFlowStep,
  CrmLeadFlow,
} from '../types/crmApex';
import { getNichePreset } from './crmNiches';
import { uid } from './format';
import {
  analyzeFlowForOptimization,
  applyOptimizationSuggestion,
  createDefaultFollowUpRules,
  createDefaultHumanizationConfig,
  createDefaultMultimediaPolicy,
  getSmartTimingForNiche,
  validateFlowForPublishing,
} from './crmFlowStudioLogic';

export type QuickAutoFlowRecipeId =
  | 'triagem_multi_whatsapp'
  | 'vendas_orcamento'
  | 'agendamento'
  | 'recuperacao_leads';

export interface QuickAutoFlowRecipeMeta {
  id: QuickAutoFlowRecipeId;
  title: string;
  subtitle: string;
  stepsCountLabel: string;
  goalSummary: string;
}

export const QUICK_AUTO_FLOW_RECIPES: QuickAutoFlowRecipeMeta[] = [
  {
    id: 'triagem_multi_whatsapp',
    title: '1º Atendimento + Outro WhatsApp',
    subtitle: 'Atende automaticamente no WhatsApp 1 e encaminha para o WhatsApp 2 da empresa quando o cliente pede atendente.',
    stepsCountLabel: '4 etapas',
    goalSummary: 'Ideal para usar 2 ou mais WhatsApps ao mesmo tempo com transferência direta.',
  },
  {
    id: 'vendas_orcamento',
    title: 'Vendas & Orçamento Automático',
    subtitle: 'Recebe o lead, qualifica, quebra objeções com IA e cria card no Kanban.',
    stepsCountLabel: '5 etapas',
    goalSummary: 'Ideal para transformar mensagens iniciais em orçamentos qualificados.',
  },
  {
    id: 'agendamento',
    title: 'Qualificação & Agendamento',
    subtitle: 'Triagem por menu 1-2-3, coleta de melhor dia/horário e encaminhamento.',
    stepsCountLabel: '5 etapas',
    goalSummary: 'Ideal para clínicas, escritórios, consultorias e atendimentos com hora marcada.',
  },
  {
    id: 'recuperacao_leads',
    title: 'Recuperação & Follow-up',
    subtitle: 'Retoma leads interessados, tira dúvidas de preço/prazo e recupera vendas.',
    stepsCountLabel: '4 etapas',
    goalSummary: 'Ideal para resgatar orçamentos pendentes e evitar perda de oportunidades.',
  },
];

/**
 * Automatically repairs broken step references (nextStepId, menu options, condition branches)
 * and fills missing basic fields so the flow stays structurally valid without manual debugging.
 */
export function repairFlowConnections(flow: CrmLeadFlow): {
  repairedFlow: CrmLeadFlow;
  fixesApplied: string[];
} {
  const fixesApplied: string[] = [];
  const rawSteps = Array.isArray(flow.steps) ? flow.steps : [];
  const validStepIds = new Set(rawSteps.map((s) => s.id));

  let fixedLinksCount = 0;
  let fixedEmptyMessagesCount = 0;

  const seenStepIds = new Set<string>();
  const steps: CrmFlowStep[] = rawSteps.map((step, idx) => {
    let nextStep: CrmFlowStep = { ...step };

    if (!nextStep.id || seenStepIds.has(nextStep.id)) {
      nextStep = { ...nextStep, id: `step-${uid()}` };
      fixedLinksCount += 1;
    }
    seenStepIds.add(nextStep.id);

    if (!nextStep.title?.trim()) {
      nextStep = { ...nextStep, title: `Etapa ${idx + 1}` };
    }

    if (nextStep.nextStepId && !validStepIds.has(nextStep.nextStepId)) {
      nextStep = { ...nextStep, nextStepId: undefined };
      fixedLinksCount += 1;
    }

    if (nextStep.type === 'mensagem' && !nextStep.message?.trim()) {
      nextStep = {
        ...nextStep,
        message:
          'Olá {{primeiro_nome}}! Seja bem-vindo(a) à {{empresa}}. Como posso ajudar você hoje?',
      };
      fixedEmptyMessagesCount += 1;
    }

    if (nextStep.type === 'menu_opcoes') {
      const opts = Array.isArray(nextStep.options) ? nextStep.options : [];
      if (opts.length === 0) {
        nextStep = {
          ...nextStep,
          options: [
            {
              id: `opt-${uid()}`,
              key: '1',
              label: 'Solicitar orçamento / informações',
              keywords: ['orçamento', 'preço', 'valor'],
              replyText: 'Perfeito! Vou coletar alguns detalhes para montar sua proposta.',
              targetStageId: 'st-atendimento',
            },
            {
              id: `opt-${uid()}`,
              key: '2',
              label: 'Falar com um especialista',
              keywords: ['humano', 'atendente', 'especialista'],
              replyText: 'Certo! Já estou chamando um especialista da equipe.',
              targetStageId: 'st-atendimento',
            },
          ],
        };
        fixedLinksCount += 1;
      } else {
        nextStep = {
          ...nextStep,
          options: opts.map((opt) => {
            if (opt.nextStepId && !validStepIds.has(opt.nextStepId)) {
              fixedLinksCount += 1;
              return { ...opt, nextStepId: undefined };
            }
            return opt;
          }),
        };
      }
    }

    if (nextStep.type === 'condicao') {
      if (!nextStep.conditionField?.trim()) {
        nextStep = { ...nextStep, conditionField: 'ultima_mensagem' };
        fixedLinksCount += 1;
      }
      if (nextStep.trueNextStepId && !validStepIds.has(nextStep.trueNextStepId)) {
        nextStep = { ...nextStep, trueNextStepId: undefined };
        fixedLinksCount += 1;
      }
      if (nextStep.falseNextStepId && !validStepIds.has(nextStep.falseNextStepId)) {
        nextStep = { ...nextStep, falseNextStepId: undefined };
        fixedLinksCount += 1;
      }
    }

    return nextStep;
  });

  if (fixedLinksCount > 0) {
    fixesApplied.push(`${fixedLinksCount} conexão(ões) ajustada(s) automaticamente`);
  }
  if (fixedEmptyMessagesCount > 0) {
    fixesApplied.push(`${fixedEmptyMessagesCount} mensagem(ns) vazia(s) preenchida(s)`);
  }

  let triggerType = flow.triggerType;
  let triggerKeywords = flow.triggerKeywords || [];
  if (triggerType === 'palavras_chave' && triggerKeywords.length === 0) {
    triggerType = 'qualquer_mensagem';
    fixesApplied.push('Gatilho ajustado para atender qualquer nova mensagem');
  }

  const repairedFlow: CrmLeadFlow = {
    ...flow,
    name: flow.name?.trim() || 'Fluxo Automático de Atendimento',
    triggerType,
    triggerKeywords,
    steps,
  };

  return { repairedFlow, fixesApplied };
}

export interface FlowAutopilotResult {
  nextFlow: CrmLeadFlow;
  appliedChanges: string[];
  readinessBefore: number;
  readinessAfter: number;
  canPublishAfter: boolean;
}

/**
 * 1-Click Automatic Flow Optimizer: repairs structural issues, completes missing conversion
 * blocks (qualification, AI objection handling, closing/handoff), activates smart timing,
 * humanization, follow-ups, multimedia policy, and baseline knowledge so the flow reaches
 * 100% production readiness automatically.
 */
export function autoOptimizeFlowComplete(
  flow: CrmLeadFlow,
  context: {
    businessName: string;
    nicheLabel?: string;
    validStageIds?: string[];
  },
): FlowAutopilotResult {
  const beforeValidation = validateFlowForPublishing(flow, context.validStageIds);
  const { repairedFlow, fixesApplied } = repairFlowConnections(flow);
  const appliedChanges = [...fixesApplied];
  const preset = getNichePreset(repairedFlow.nicheId);
  const cleanBusinessName = context.businessName.trim() || 'Minha Empresa';

  let working: CrmLeadFlow = {
    ...repairedFlow,
    autoCreateDeal: true,
    initialStageId: repairedFlow.initialStageId || 'st-novo',
  };

  if (working.steps.length === 0) {
    working = {
      ...working,
      steps: [
        {
          id: `step-${uid()}`,
          type: 'mensagem',
          salesStage: 'acolhimento',
          title: 'Boas-vindas Automáticas',
          message: `Olá {{primeiro_nome}}! Seja bem-vindo(a) à ${cleanBusinessName}. Como posso ajudar você hoje?`,
        },
      ],
    };
    appliedChanges.push('Etapa inicial de boas-vindas criada');
  }

  // Apply high-impact deterministic conversion suggestions automatically
  const suggestions = analyzeFlowForOptimization(working);
  for (const sug of suggestions) {
    // Keep media optional so we don't inject placeholder catalog URLs unexpectedly
    if (sug.actionType === 'add_media_catalog_step') continue;
    working = applyOptimizationSuggestion(working, sug);
    appliedChanges.push(sug.actionLabel);
  }

  if (!working.humanization) {
    working = {
      ...working,
      humanization: createDefaultHumanizationConfig(cleanBusinessName),
    };
    appliedChanges.push('Atendimento humanizado configurado');
  }

  if (!working.timing) {
    working = {
      ...working,
      timing: getSmartTimingForNiche(working.nicheId, working.subniche),
    };
    appliedChanges.push('Tempos inteligentes do nicho aplicados');
  }

  if (!working.multimediaPolicy) {
    working = {
      ...working,
      multimediaPolicy: createDefaultMultimediaPolicy(),
    };
    appliedChanges.push('Recebimento inteligente de áudio/imagens ativado');
  }

  if (!working.followUps || !working.followUps.some((f) => f.enabled)) {
    working = {
      ...working,
      followUps: createDefaultFollowUpRules(),
    };
    appliedChanges.push('Follow-up automático de recuperação ativado');
  }

  if (!working.knowledgeItems || !working.knowledgeItems.some((k) => k.active)) {
    working = {
      ...working,
      strictKnowledgeOnly: true,
      knowledgeItems: [
        {
          id: `kb-auto-${uid()}`,
          category: 'servico',
          title: `${context.nicheLabel || preset.segmentLabel} — ${cleanBusinessName}`,
          details: preset.defaultOfferSummary,
          turnaroundText: preset.defaultWorkingHours,
          active: true,
        },
      ],
    };
    appliedChanges.push('Base de conhecimento inicial sincronizada');
  }

  // Ensure a Kanban CRM action exists before handoff if neither is present
  const hasCrmOrHandoff = working.steps.some(
    (s) => s.type === 'acao_crm' || s.type === 'transferir_humano',
  );
  if (!hasCrmOrHandoff) {
    working = {
      ...working,
      steps: [
        ...working.steps,
        {
          id: `step-${uid()}`,
          type: 'acao_crm',
          salesStage: 'fechamento',
          title: 'Registrar Lead no Funil Kanban',
          targetStageId: 'st-atendimento',
          dealPriority: 'alta',
        },
      ],
    };
    appliedChanges.push('Registro automático no Funil Kanban adicionado');
  }

  const afterValidation = validateFlowForPublishing(working, context.validStageIds);
  const nowIso = new Date().toISOString();

  return {
    nextFlow: {
      ...working,
      updatedAtIso: nowIso,
    },
    appliedChanges: Array.from(new Set(appliedChanges)),
    readinessBefore: beforeValidation.readinessScore,
    readinessAfter: afterValidation.readinessScore,
    canPublishAfter: afterValidation.canPublish,
  };
}

/**
 * Generates a complete, ready-to-run automatic flow tailored to the user's business & niche
 * in 1 click (pre-configured with timing, humanization, follow-ups, Kanban, and knowledge).
 */
export function buildQuickAutoFlowRecipe(
  recipeId: QuickAutoFlowRecipeId,
  params: {
    nicheId: CrmBusinessNicheId;
    subniche?: string;
    businessName: string;
    agentId: string;
    entryWhatsappLineId?: string;
    defaultHandoffWhatsappLineId?: string;
  },
): CrmLeadFlow {
  const preset = getNichePreset(params.nicheId);
  const businessName = params.businessName.trim() || 'Minha Empresa';
  const segment = params.subniche?.trim() || preset.segmentLabel;
  const nowIso = new Date().toISOString();

  const baseCommon = {
    id: `flow-auto-${uid()}`,
    nicheId: preset.id,
    subniche: params.subniche?.trim() || undefined,
    enabled: true,
    triggerType: 'qualquer_mensagem' as const,
    triggerKeywords: (preset.suggestedKeywords || []).slice(0, 6),
    matchMode: 'any' as const,
    agentId: params.agentId,
    autoCreateDeal: true,
    initialStageId: 'st-novo',
    executionCount: 0,
    qualifiedCount: 0,
    entryWhatsappLineId: params.entryWhatsappLineId,
    defaultHandoffWhatsappLineId: params.defaultHandoffWhatsappLineId,
    humanization: createDefaultHumanizationConfig(businessName),
    timing: getSmartTimingForNiche(preset.id, params.subniche),
    followUps: createDefaultFollowUpRules(),
    multimediaPolicy: createDefaultMultimediaPolicy(),
    strictKnowledgeOnly: true,
    knowledgeItems: [
      {
        id: `kb-${uid()}`,
        category: 'servico' as const,
        title: `${segment} — ${businessName}`,
        details: preset.defaultOfferSummary,
        turnaroundText: preset.defaultWorkingHours,
        active: true,
      },
    ],
    publishStatus: 'publicado' as const,
    publishedVersion: 1,
    publishedAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  if (recipeId === 'triagem_multi_whatsapp') {
    const handoffStepId = `step-${uid()}`;
    return {
      ...baseCommon,
      name: `1º Atendimento + Outro WhatsApp · ${preset.shortLabel}`,
      description: `Faz o 1º atendimento automático de ${segment} no WhatsApp principal e encaminha imediatamente para o WhatsApp da equipe quando o cliente pede atendente.`,
      steps: [
        {
          id: `step-${uid()}`,
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: '1º Atendimento Automático (WhatsApp 1)',
          message: `Olá {{primeiro_nome}}! Bem-vindo(a) à ${businessName}.\nComo posso ajudar você agora?\n\n1️⃣ Tirar dúvidas ou pedir orçamento automático\n2️⃣ Falar com um Atendente agora`,
          options: [
            {
              id: `opt-${uid()}`,
              key: '1',
              label: 'Dúvidas ou orçamento automático',
              keywords: ['dúvida', 'orçamento', 'preço', 'valor', 'serviço'],
              replyText: 'Perfeito! Me diga rapidinho o que você precisa para eu já te responder.',
              targetStageId: 'st-atendimento',
            },
            {
              id: `opt-${uid()}`,
              key: '2',
              label: 'Falar com um atendente',
              keywords: ['atendente', 'humano', 'equipe', 'falar', 'consultor'],
              replyText: 'Claro! Estou encaminhando você agora para o WhatsApp da nossa equipe.',
              nextStepId: handoffStepId,
              handoffToHuman: true,
              targetStageId: 'st-atendimento',
            },
          ],
        },
        {
          id: `step-${uid()}`,
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Entender o Pedido do Cliente',
          message:
            'Pode me contar em uma frase o que você precisa hoje? (Ou digite "atendente" a qualquer momento para falar com nossa equipe)',
          collectFieldKey: 'assunto_cliente',
          collectFieldLabel: 'Assunto / Pedido',
        },
        {
          id: `step-${uid()}`,
          type: 'resposta_ia',
          salesStage: 'oferta',
          title: 'Resposta Automática Rápida (IA)',
          aiPromptGuidance: `Responda com clareza e simpatia sobre ${segment} na ${businessName} usando apenas a Base de Conhecimento, e avise que se precisar de atendimento humano já vamos direcionar para o WhatsApp da equipe.`,
        },
        {
          id: handoffStepId,
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Encaminhar para Outro WhatsApp da Empresa',
          handoffDepartment: 'Atendimento Comercial',
          handoffWhatsappLineId: params.defaultHandoffWhatsappLineId,
          handoffSendDirectLink: true,
          handoffNotifyAttendant: true,
          message:
            'Perfeito, {{primeiro_nome}}! Já deixei seu resumo separado e estou te direcionando para o WhatsApp do nosso atendente.',
        },
      ],
    };
  }

  if (recipeId === 'agendamento') {
    return {
      ...baseCommon,
      name: `Agendamento Automático · ${preset.shortLabel}`,
      description: `Recebe leads de ${segment}, qualifica o objetivo e coleta melhor dia/horário automaticamente.`,
      steps: [
        {
          id: `step-${uid()}`,
          type: 'menu_opcoes',
          salesStage: 'acolhimento',
          title: 'Boas-vindas & Triagem',
          message: `Olá {{primeiro_nome}}! Que bom falar com você na ${businessName}. Como podemos ajudar hoje?\n\n1️⃣ Agendar atendimento / reunião\n2️⃣ Saber valores e condições\n3️⃣ Falar com um especialista`,
          options: [
            {
              id: `opt-${uid()}`,
              key: '1',
              label: 'Agendar atendimento',
              keywords: ['agendar', 'horário', 'reunião', 'consulta'],
              replyText: 'Perfeito! Vamos reservar o melhor horário para você.',
              targetStageId: 'st-atendimento',
            },
            {
              id: `opt-${uid()}`,
              key: '2',
              label: 'Valores e condições',
              keywords: ['valor', 'preço', 'orçamento'],
              replyText: 'Ótimo! Vou coletar só um detalhe rápido para te passar as melhores condições.',
              targetStageId: 'st-proposta',
            },
            {
              id: `opt-${uid()}`,
              key: '3',
              label: 'Especialista humano',
              keywords: ['humano', 'atendente', 'especialista'],
              replyText: 'Combinado! Vou deixar seus dados prontos para nossa equipe.',
              targetStageId: 'st-atendimento',
            },
          ],
        },
        {
          id: `step-${uid()}`,
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Coletar Melhor Dia e Horário',
          message:
            'Qual o melhor dia da semana e período (manhã ou tarde) para o seu atendimento, {{primeiro_nome}}?',
          collectFieldKey: 'preferencia_horario',
          collectFieldLabel: 'Preferência de Agendamento',
        },
        {
          id: `step-${uid()}`,
          type: 'acao_crm',
          salesStage: 'qualificacao',
          title: 'Registrar no Funil Kanban',
          targetStageId: 'st-atendimento',
          dealPriority: 'alta',
        },
        {
          id: `step-${uid()}`,
          type: 'resposta_ia',
          salesStage: 'oferta',
          title: 'Confirmação Consultiva (IA)',
          aiPromptGuidance: `Confirme com cordialidade o interesse em ${segment} na ${businessName}, responda eventuais dúvidas usando apenas a Base de Conhecimento e prepare o encaminhamento para confirmação da agenda.`,
        },
        {
          id: `step-${uid()}`,
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Confirmar Agenda com Equipe',
          handoffDepartment: 'Agendamento & Atendimento',
          message:
            'Tudo anotado, {{primeiro_nome}}! Já encaminhei sua preferência para nossa equipe confirmar o horário com você em instantes.',
        },
      ],
    };
  }

  if (recipeId === 'recuperacao_leads') {
    return {
      ...baseCommon,
      name: `Recuperação de Leads · ${preset.shortLabel}`,
      description: `Reengaja leads interessados em ${segment}, trata objeções com IA e acelera o fechamento.`,
      steps: [
        {
          id: `step-${uid()}`,
          type: 'mensagem',
          salesStage: 'recuperacao',
          title: 'Retomada Cordial',
          message: `Oi {{primeiro_nome}}! Aqui é da ${businessName}. Vi que você demonstrou interesse em ${segment} e passei para saber se ficou alguma dúvida sobre valores ou prazos.`,
        },
        {
          id: `step-${uid()}`,
          type: 'coleta_dados',
          salesStage: 'qualificacao',
          title: 'Identificar Objeção ou Necessidade',
          message:
            'O que faria mais sentido ajustarmos agora para você conseguir avançar: prazo, escopo ou condição de pagamento?',
          collectFieldKey: 'principal_objecao',
          collectFieldLabel: 'Ponto de Decisão',
        },
        {
          id: `step-${uid()}`,
          type: 'resposta_ia',
          salesStage: 'objecoes',
          title: 'Quebra de Objeções (IA)',
          aiPromptGuidance: `Responda com empatia à objeção do lead sobre ${segment} usando exclusivamente a Base de Conhecimento da ${businessName}, destacando benefícios e propondo um próximo passo simples.`,
        },
        {
          id: `step-${uid()}`,
          type: 'transferir_humano',
          salesStage: 'fechamento',
          title: 'Encaminhar para Fechamento',
          handoffDepartment: 'Comercial / Fechamento',
          message:
            'Perfeito, {{primeiro_nome}}! Já acionei nosso consultor comercial com o seu resumo para finalizarmos com agilidade.',
        },
      ],
    };
  }

  // Default: vendas_orcamento
  return {
    ...baseCommon,
    name: `Vendas & Orçamento · ${preset.shortLabel}`,
    description: `Atendimento automático completo para ${segment}: acolhe, qualifica, apresenta oferta e move no Funil Kanban.`,
    steps: [
      {
        id: `step-${uid()}`,
        type: 'menu_opcoes',
        salesStage: 'acolhimento',
        title: 'Boas-vindas & Opções Rápidas',
        message: `Olá {{primeiro_nome}}! Bem-vindo(a) à ${businessName}. Como posso te ajudar hoje?\n\n1️⃣ Solicitar orçamento personalizado\n2️⃣ Tirar dúvidas sobre serviços/produtos\n3️⃣ Falar com um consultor`,
        options: [
          {
            id: `opt-${uid()}`,
            key: '1',
            label: 'Solicitar orçamento',
            keywords: ['orçamento', 'preço', 'valor', 'proposta'],
            replyText: 'Excelente! Vou te fazer só uma pergunta rápida para preparar a melhor proposta.',
            targetStageId: 'st-proposta',
          },
          {
            id: `opt-${uid()}`,
            key: '2',
            label: 'Tirar dúvidas',
            keywords: ['dúvida', 'como funciona', 'prazo'],
            replyText: 'Claro! Me conte sua dúvida que já te explico tudo certinho.',
            targetStageId: 'st-atendimento',
          },
          {
            id: `opt-${uid()}`,
            key: '3',
            label: 'Falar com consultor',
            keywords: ['consultor', 'humano', 'atendente'],
            replyText: 'Certo! Vou adiantar um resumo para nosso consultor te atender mais rápido.',
            targetStageId: 'st-atendimento',
          },
        ],
      },
      {
        id: `step-${uid()}`,
        type: 'coleta_dados',
        salesStage: 'qualificacao',
        title: 'Qualificação Rápida do Pedido',
        message: `Para montar uma proposta sob medida em ${segment}, me conte brevemente o que você precisa e para quando deseja:`,
        collectFieldKey: 'demanda_lead',
        collectFieldLabel: 'Demanda & Prazo',
      },
      {
        id: `step-${uid()}`,
        type: 'acao_crm',
        salesStage: 'negociacao',
        title: 'Mover Lead para Proposta no Kanban',
        targetStageId: 'st-proposta',
        dealPriority: 'alta',
      },
      {
        id: `step-${uid()}`,
        type: 'resposta_ia',
        salesStage: 'oferta',
        title: 'Apresentação de Oferta & Objeções (IA)',
        aiPromptGuidance: `Com base no que o lead informou, apresente uma resposta consultiva e humanizada da ${businessName} usando apenas a Base de Conhecimento, reforce diferenciais e conduza ao fechamento.`,
      },
      {
        id: `step-${uid()}`,
        type: 'transferir_humano',
        salesStage: 'fechamento',
        title: 'Encaminhar Lead Qualificado',
        handoffDepartment: 'Comercial',
        message:
          'Obrigado pelas informações, {{primeiro_nome}}! Já organizei tudo no seu cadastro e um consultor está assumindo para finalizar sua proposta.',
      },
    ],
  };
}

/**
 * Generates an automatic multi-turn test script matching the flow's trigger, menu, and questions
 * so the user can test the entire flow end-to-end with 1 click.
 */
export function getAutoSimulatorScriptForFlow(
  flow: CrmLeadFlow,
  nicheExamples: string[] = [],
): string[] {
  const script: string[] = [];

  // Turn 1: Opening message guaranteed to satisfy trigger
  if (flow.triggerType === 'palavras_chave' && flow.triggerKeywords.length > 0) {
    script.push(`Olá! Gostaria de saber sobre ${flow.triggerKeywords[0]}.`);
  } else if (nicheExamples.length > 0) {
    script.push(nicheExamples[0]);
  } else {
    script.push('Olá! Gostaria de receber um orçamento e entender como funciona.');
  }

  // Subsequent turns based on interactive waiting steps (menu & data collection)
  for (const step of flow.steps || []) {
    if (step.type === 'menu_opcoes' && step.options && step.options.length > 0) {
      script.push(step.options[0].key || '1');
    } else if (step.type === 'coleta_dados') {
      const key = (step.collectFieldKey || '').toLowerCase();
      if (key.includes('horario') || key.includes('agenda')) {
        script.push('Prefiro na quinta-feira à tarde, por volta das 15h.');
      } else if (key.includes('email')) {
        script.push('contato@empresaexemplo.com.br');
      } else {
        script.push('Preciso iniciar ainda este mês com atendimento completo.');
      }
    }
    if (script.length >= 4) break;
  }

  return script;
}
