import type {
  CrmBusinessNicheId,
  CrmDeal,
  CrmFlowFollowUpRule,
  CrmFlowHumanizationConfig,
  CrmFlowKnowledgeItem,
  CrmFlowMultimediaPolicy,
  CrmFlowSalesStage,
  CrmFlowSessionState,
  CrmFlowStep,
  CrmFlowTimingConfig,
  CrmLeadFlow,
} from '../types/crmApex';
import { uid } from './format';

export const FLOW_SALES_STAGE_META: Record<
  CrmFlowSalesStage,
  { label: string; shortLabel: string; colorHex: string }
> = {
  acolhimento: { label: 'Acolhimento', shortLabel: 'Acolhimento', colorHex: '#38BDF8' },
  qualificacao: { label: 'Qualificação de Lead', shortLabel: 'Qualificação', colorHex: '#A78BFA' },
  oferta: { label: 'Apresentação de Oferta', shortLabel: 'Oferta', colorHex: '#34D399' },
  objecoes: { label: 'Tratamento de Objeções', shortLabel: 'Objeções', colorHex: '#FBBF24' },
  negociacao: { label: 'Negociação', shortLabel: 'Negociação', colorHex: '#60A5FA' },
  fechamento: { label: 'Fechamento', shortLabel: 'Fechamento', colorHex: '#10B981' },
  recuperacao: { label: 'Recuperação / Follow-up', shortLabel: 'Recuperação', colorHex: '#F97316' },
};

export function createDefaultHumanizationConfig(
  businessName = 'Minha Empresa',
): CrmFlowHumanizationConfig {
  return {
    personalityName: `Consultora ${businessName.split(' ')[0] || 'APEX'}`,
    toneStyle: 'acolhedor',
    languageStyle: 'equilibrada',
    emojiLevel: 'moderado',
    messageLength: 'media',
    salesApproach: 'consultiva',
    handoffRules:
      'Transferir imediatamente se o lead pedir atendimento humano, enviar comprovante de pagamento ou solicitar condição comercial fora da tabela.',
    handoffKeywords: ['atendente', 'humano', 'falar com pessoa', 'reclamação', 'comprovante'],
  };
}

export function getSmartTimingForNiche(
  nicheId: CrmBusinessNicheId,
  subniche?: string,
): CrmFlowTimingConfig {
  const fastRetail =
    nicheId === 'alimentacao_gastronomia' ||
    nicheId === 'ecommerce_varejo' ||
    nicheId === 'beleza_estetica';
  const creativeCustom =
    nicheId === 'arte_design' ||
    nicheId === 'cartonagem_papelaria' ||
    nicheId === 'sublimacao_brindes';

  if (fastRetail) {
    return {
      replyDelaySeconds: 2,
      betweenMessagesSeconds: 2,
      waitForLeadMinutes: 15,
      humanEscalationMinutes: 10,
      businessHoursStart: '09:00',
      businessHoursEnd: '21:00',
      businessDays: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
      afterHoursBehavior: 'atender_e_agendar',
      aiSuggestedNote: `Ritmo ágil recomendado para ${subniche || 'varejo/atendimento rápido'}: resposta quase imediata reduz desistência no impulso de compra.`,
    };
  }

  if (creativeCustom) {
    return {
      replyDelaySeconds: 4,
      betweenMessagesSeconds: 3,
      waitForLeadMinutes: 45,
      humanEscalationMinutes: 20,
      businessHoursStart: '09:00',
      businessHoursEnd: '18:30',
      businessDays: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
      afterHoursBehavior: 'atender_e_agendar',
      aiSuggestedNote: `Ritmo consultivo-humanizado para ${subniche || 'personalizados e projetos sob medida'}: pequena pausa natural de 4s transmite atendimento artesanal e dá tempo para o cliente enviar referências.`,
    };
  }

  return {
    replyDelaySeconds: 4,
    betweenMessagesSeconds: 3,
    waitForLeadMinutes: 30,
    humanEscalationMinutes: 15,
    businessHoursStart: '08:00',
    businessHoursEnd: '18:00',
    businessDays: ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'],
    afterHoursBehavior: 'atender_e_agendar',
    aiSuggestedNote: `Equilíbrio ideal para ${subniche || 'serviços consultivos'}: resposta em 4s mantém atenção alta sem parecer robótico.`,
  };
}

export function createDefaultFollowUpRules(): CrmFlowFollowUpRule[] {
  return [
    {
      id: `fu-${uid()}`,
      enabled: true,
      trigger: 'sem_resposta',
      delayMinutes: 120,
      maxAttempts: 2,
      message:
        'Oi {{primeiro_nome}}! Passando rapidinho para saber se conseguiu ver nossa última mensagem. Se tiver qualquer dúvida, é só me chamar por aqui.',
    },
    {
      id: `fu-${uid()}`,
      enabled: true,
      trigger: 'orcamento_pendente',
      delayMinutes: 1440,
      maxAttempts: 2,
      message:
        'Olá {{primeiro_nome}}! Tudo bem? Gostaria de saber o que achou da proposta da {{empresa}}. Posso ajustar algum detalhe ou reservar sua vaga na agenda?',
    },
    {
      id: `fu-${uid()}`,
      enabled: false,
      trigger: 'abandono_compra',
      delayMinutes: 2880,
      maxAttempts: 1,
      message:
        'Oi {{primeiro_nome}}! Vi que ainda não finalizamos seu pedido. Caso queira retomar de onde paramos, estou à disposição para facilitar o fechamento.',
    },
  ];
}

export function createDefaultMultimediaPolicy(): CrmFlowMultimediaPolicy {
  return {
    acceptImages: true,
    acceptAudio: true,
    acceptPdfDocs: true,
    acceptVideo: false,
    autoTranscribeAudio: true,
    autoAnalyzeImages: true,
    allowSendCatalogsAndLinks: true,
  };
}

export function duplicateFlowStep(steps: CrmFlowStep[], stepId: string): {
  steps: CrmFlowStep[];
  duplicatedStep: CrmFlowStep | null;
} {
  const idx = steps.findIndex((s) => s.id === stepId);
  if (idx < 0) return { steps, duplicatedStep: null };

  const source = steps[idx];
  const duplicatedStep: CrmFlowStep = {
    ...source,
    id: `step-${uid()}`,
    title: `${source.title} (Cópia)`,
    options: source.options
      ? source.options.map((opt) => ({
          ...opt,
          id: `opt-${uid()}`,
          keywords: [...(opt.keywords || [])],
        }))
      : undefined,
  };

  const next = [...steps];
  next.splice(idx + 1, 0, duplicatedStep);
  return { steps: next, duplicatedStep };
}

export interface FlowValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  stepId?: string;
  title: string;
  detail: string;
}

export interface FlowPublishValidationResult {
  canPublish: boolean;
  readinessScore: number;
  errors: FlowValidationIssue[];
  warnings: FlowValidationIssue[];
  checklist: Array<{ label: string; passed: boolean }>;
}

/**
 * Validates a flow before safe publishing: blocks structural errors while clearly listing
 * optional conversion warnings so the user confirms with confidence.
 */
export function validateFlowForPublishing(
  flow: CrmLeadFlow,
  validStageIds?: string[],
): FlowPublishValidationResult {
  const errors: FlowValidationIssue[] = [];
  const warnings: FlowValidationIssue[] = [];
  const stepIds = new Set((flow.steps || []).map((s) => s.id));
  const stageSet = validStageIds && validStageIds.length > 0 ? new Set(validStageIds) : null;

  if (!flow.name?.trim()) {
    errors.push({
      id: 'err-flow-name',
      severity: 'error',
      title: 'Nome do fluxo vazio',
      detail: 'Defina um nome claro para identificar o fluxo antes de publicar.',
    });
  }

  if (!flow.steps || flow.steps.length === 0) {
    errors.push({
      id: 'err-no-steps',
      severity: 'error',
      title: 'Nenhuma etapa cadastrada',
      detail: 'Adicione pelo menos 1 bloco ao fluxo antes de publicar.',
    });
  }

  if (flow.triggerType === 'palavras_chave' && (flow.triggerKeywords || []).length === 0) {
    errors.push({
      id: 'err-trigger-kw',
      severity: 'error',
      title: 'Gatilho sem palavras-chave',
      detail: 'Adicione pelo menos uma palavra-chave ou mude o gatilho para "Qualquer mensagem".',
    });
  }

  for (const step of flow.steps || []) {
    if (!step.title?.trim()) {
      errors.push({
        id: `err-title-${step.id}`,
        severity: 'error',
        stepId: step.id,
        title: 'Bloco sem título',
        detail: 'Todo bloco precisa de um título identificador.',
      });
    }

    if (step.type === 'mensagem' && !step.message?.trim()) {
      errors.push({
        id: `err-msg-${step.id}`,
        severity: 'error',
        stepId: step.id,
        title: `Mensagem vazia em "${step.title}"`,
        detail: 'Preencha o texto que será enviado ao lead.',
      });
    }

    if (step.type === 'menu_opcoes') {
      if (!step.options || step.options.length === 0) {
        errors.push({
          id: `err-menu-opts-${step.id}`,
          severity: 'error',
          stepId: step.id,
          title: `Menu sem opções em "${step.title}"`,
          detail: 'Adicione ao menos uma opção clicável/numerada.',
        });
      } else {
        for (const opt of step.options) {
          if (opt.nextStepId && !stepIds.has(opt.nextStepId)) {
            errors.push({
              id: `err-opt-link-${opt.id}`,
              severity: 'error',
              stepId: step.id,
              title: `Conexão quebrada na opção "${opt.label}"`,
              detail: 'O bloco de destino configurado nesta opção foi removido.',
            });
          }
        }
      }
    }

    if (step.type === 'condicao') {
      if (!step.conditionField?.trim()) {
        errors.push({
          id: `err-cond-field-${step.id}`,
          severity: 'error',
          stepId: step.id,
          title: `Condição sem campo em "${step.title}"`,
          detail: 'Defina qual dado coletado ou mensagem a condição deve avaliar.',
        });
      }
      if (step.trueNextStepId && !stepIds.has(step.trueNextStepId)) {
        errors.push({
          id: `err-cond-true-${step.id}`,
          severity: 'error',
          stepId: step.id,
          title: `Destino "Se Verdadeiro" quebrado em "${step.title}"`,
          detail: 'Reconecte o caminho verdadeiro a uma etapa válida.',
        });
      }
      if (step.falseNextStepId && !stepIds.has(step.falseNextStepId)) {
        errors.push({
          id: `err-cond-false-${step.id}`,
          severity: 'error',
          stepId: step.id,
          title: `Destino "Se Falso" quebrado em "${step.title}"`,
          detail: 'Reconecte o caminho falso a uma etapa válida.',
        });
      }
    }

    if (step.type === 'midia' && !step.mediaTitle?.trim() && !step.mediaUrl?.trim() && !step.mediaCaption?.trim()) {
      warnings.push({
        id: `warn-media-${step.id}`,
        severity: 'warning',
        stepId: step.id,
        title: `Bloco de mídia incompleto em "${step.title}"`,
        detail: 'Informe o link/arquivo ou legenda da mídia para enriquecer o atendimento.',
      });
    }

    if (step.nextStepId && !stepIds.has(step.nextStepId)) {
      errors.push({
        id: `err-next-${step.id}`,
        severity: 'error',
        stepId: step.id,
        title: `Próxima etapa inválida em "${step.title}"`,
        detail: 'A etapa conectada não existe mais neste fluxo.',
      });
    }

    if (stageSet && step.targetStageId && !stageSet.has(step.targetStageId)) {
      warnings.push({
        id: `warn-stage-${step.id}`,
        severity: 'warning',
        stepId: step.id,
        title: `Etapa Kanban desconhecida em "${step.title}"`,
        detail: 'Verifique se a etapa de destino existe no Funil Kanban atual.',
      });
    }
  }

  const hasQualification = (flow.steps || []).some(
    (s) => s.type === 'coleta_dados' || s.type === 'menu_opcoes' || s.salesStage === 'qualificacao',
  );
  const hasHandoffOrCrm = (flow.steps || []).some(
    (s) => s.type === 'transferir_humano' || s.type === 'acao_crm',
  );
  const hasActiveFollowUp = (flow.followUps || []).some((f) => f.enabled);
  const hasKnowledge = (flow.knowledgeItems || []).some((k) => k.active);

  if (!hasQualification) {
    warnings.push({
      id: 'warn-no-qualification',
      severity: 'warning',
      title: 'Sem etapa explícita de qualificação',
      detail: 'Adicionar uma pergunta ou menu de triagem aumenta a conversão comercial.',
    });
  }
  if (!hasHandoffOrCrm) {
    warnings.push({
      id: 'warn-no-closing',
      severity: 'warning',
      title: 'Sem encerramento no Kanban ou transferência humana',
      detail: 'Inclua uma ação no Funil Kanban ou encaminhamento humano para não perder leads quentes.',
    });
  }
  if (!hasActiveFollowUp) {
    warnings.push({
      id: 'warn-no-followup',
      severity: 'warning',
      title: 'Follow-up automático desativado',
      detail: 'Ativar pelo menos 1 follow-up ajuda a recuperar leads que param de responder.',
    });
  }

  const checklist = [
    { label: 'Nome e gatilho configurados', passed: Boolean(flow.name?.trim()) && (flow.triggerType !== 'palavras_chave' || (flow.triggerKeywords || []).length > 0) },
    { label: 'Conexões e blocos sem erros', passed: errors.length === 0 },
    { label: 'Qualificação de lead incluída', passed: hasQualification },
    { label: 'Fechamento / Encaminhamento definido', passed: hasHandoffOrCrm },
    { label: 'Base de conhecimento preenchida', passed: hasKnowledge },
    { label: 'Follow-up de recuperação ativo', passed: hasActiveFollowUp },
  ];

  const passedCount = checklist.filter((c) => c.passed).length;
  const readinessScore = Math.round((passedCount / checklist.length) * 100);

  return {
    canPublish: errors.length === 0,
    readinessScore,
    errors,
    warnings,
    checklist,
  };
}

export type FlowOptimizationActionType =
  | 'add_qualification_step'
  | 'add_objection_ai_step'
  | 'add_media_catalog_step'
  | 'add_crm_closing_step'
  | 'enable_default_followups'
  | 'add_human_handoff'
  | 'apply_smart_timing'
  | 'update_step_message';

export interface FlowOptimizationSuggestion {
  id: string;
  category: 'conversao' | 'abandono' | 'humanizacao' | 'velocidade' | 'estrutura';
  impact: 'alto' | 'medio';
  title: string;
  diagnosis: string;
  recommendation: string;
  actionType: FlowOptimizationActionType;
  actionLabel: string;
  targetStepId?: string;
  suggestedText?: string;
}

/**
 * Deterministic conversion & drop-off audit engine that produces 1-click applicable
 * improvements (also merged seamlessly with server-side Gemini AI optimization output).
 */
export function analyzeFlowForOptimization(flow: CrmLeadFlow): FlowOptimizationSuggestion[] {
  const suggestions: FlowOptimizationSuggestion[] = [];
  const steps = flow.steps || [];

  const hasQualification = steps.some(
    (s) => s.type === 'coleta_dados' || s.salesStage === 'qualificacao',
  );
  if (!hasQualification) {
    suggestions.push({
      id: 'opt-add-qualif',
      category: 'conversao',
      impact: 'alto',
      title: 'Falta qualificação de necessidade antes da oferta',
      diagnosis: 'O fluxo não coleta dados essenciais do lead (produto, quantidade, prazo ou orçamento).',
      recommendation: 'Adicione uma pergunta rápida de qualificação para personalizar a proposta e elevar o fechamento.',
      actionType: 'add_qualification_step',
      actionLabel: 'Adicionar etapa de qualificação',
    });
  }

  const hasObjectionOrAi = steps.some(
    (s) => s.type === 'resposta_ia' || s.salesStage === 'objecoes',
  );
  if (!hasObjectionOrAi) {
    suggestions.push({
      id: 'opt-add-objections',
      category: 'conversao',
      impact: 'alto',
      title: 'Sem tratamento inteligente de objeções e dúvidas',
      diagnosis: 'Leads com dúvidas de preço, prazo ou frete podem abandonar se não houver uma etapa de negociação com IA.',
      recommendation: 'Insira um bloco de IA consultiva usando a Base de Conhecimento para quebrar objeções sem inventar dados.',
      actionType: 'add_objection_ai_step',
      actionLabel: 'Inserir etapa de objeções (IA)',
    });
  }

  const hasMedia = steps.some((s) => s.type === 'midia');
  if (!hasMedia) {
    suggestions.push({
      id: 'opt-add-media',
      category: 'conversao',
      impact: 'medio',
      title: 'Oportunidade de enviar catálogo ou prova visual',
      diagnosis: 'Fluxos apenas em texto convertem menos em nichos visuais e comerciais.',
      recommendation: 'Inclua um bloco Multimídia Inteligente para enviar catálogo, PDF ou foto de exemplos e aceitar referências do cliente.',
      actionType: 'add_media_catalog_step',
      actionLabel: 'Adicionar bloco de catálogo/mídia',
    });
  }

  const hasFollowUp = (flow.followUps || []).some((f) => f.enabled);
  if (!hasFollowUp) {
    suggestions.push({
      id: 'opt-enable-followup',
      category: 'abandono',
      impact: 'alto',
      title: 'Leads sem resposta não estão sendo recuperados',
      diagnosis: 'Nenhum follow-up automático está ativo para resgatar orçamentos pendentes ou abandonos.',
      recommendation: 'Ative uma sequência humanizada de follow-up (2h sem resposta e 24h pós-orçamento).',
      actionType: 'enable_default_followups',
      actionLabel: 'Ativar follow-ups automáticos',
    });
  }

  const hasHandoff = steps.some((s) => s.type === 'transferir_humano');
  if (!hasHandoff) {
    suggestions.push({
      id: 'opt-add-handoff',
      category: 'humanizacao',
      impact: 'medio',
      title: 'Ausência de rota clara para atendimento humano',
      diagnosis: 'Leads prontos para fechar ou com pedidos complexos precisam de transição suave para um especialista.',
      recommendation: 'Adicione um bloco de transferência humana ao final da qualificação.',
      actionType: 'add_human_handoff',
      actionLabel: 'Adicionar encaminhamento humano',
    });
  }

  if (!flow.timing) {
    suggestions.push({
      id: 'opt-smart-timing',
      category: 'velocidade',
      impact: 'medio',
      title: 'Tempos de resposta e intervalos ainda no padrão genérico',
      diagnosis: 'Respostas instantâneas demais parecem robóticas; atrasos grandes aumentam abandono.',
      recommendation: 'Aplique o ritmo inteligente recomendado para o seu nicho com pausas naturais entre mensagens.',
      actionType: 'apply_smart_timing',
      actionLabel: 'Aplicar tempos inteligentes',
    });
  }

  // Detect overly long messages (> 420 chars) that cause drop-off on WhatsApp
  const longStep = steps.find(
    (s) => (s.type === 'mensagem' || s.type === 'menu_opcoes') && (s.message || '').length > 420,
  );
  if (longStep) {
    suggestions.push({
      id: `opt-shorten-${longStep.id}`,
      category: 'abandono',
      impact: 'medio',
      title: `Mensagem longa demais em "${longStep.title}"`,
      diagnosis: `O texto tem ${(longStep.message || '').length} caracteres — blocos extensos no WhatsApp elevam o abandono.`,
      recommendation: 'Encurte a mensagem para leitura rápida em até 3 parágrafos objetivos.',
      actionType: 'update_step_message',
      actionLabel: 'Resumir mensagem automaticamente',
      targetStepId: longStep.id,
      suggestedText: `${(longStep.message || '').slice(0, 260).trimEnd()}...\n\nComo prefere seguir agora?`,
    });
  }

  return suggestions;
}

export function computeFlowOptimizationScore(
  suggestions: FlowOptimizationSuggestion[],
): number {
  const penalty = suggestions.reduce(
    (acc, s) => acc + (s.impact === 'alto' ? 12 : 7),
    0,
  );
  return Math.max(40, Math.min(100, 100 - penalty));
}

/**
 * Pure transformer that applies a chosen FlowOptimizationSuggestion directly to a CrmLeadFlow.
 */
export function applyOptimizationSuggestion(
  flow: CrmLeadFlow,
  suggestion: FlowOptimizationSuggestion,
): CrmLeadFlow {
  const steps = [...(flow.steps || [])];

  switch (suggestion.actionType) {
    case 'add_qualification_step': {
      const qualStep: CrmFlowStep = {
        id: `step-${uid()}`,
        type: 'coleta_dados',
        salesStage: 'qualificacao',
        title: 'Qualificação de Necessidade e Prazo',
        message:
          'Para preparar a melhor opção para você, {{primeiro_nome}}, me diga: qual produto/serviço procura, quantidade estimada e prazo ideal?',
        collectFieldKey: 'necessidade_qualificada',
        collectFieldLabel: 'Necessidade e Prazo',
      };
      const insertAt = Math.min(1, steps.length);
      steps.splice(insertAt, 0, qualStep);
      return { ...flow, steps, hasUnpublishedChanges: true };
    }

    case 'add_objection_ai_step': {
      const aiStep: CrmFlowStep = {
        id: `step-${uid()}`,
        type: 'resposta_ia',
        salesStage: 'objecoes',
        title: 'Oferta & Quebra de Objeções (IA)',
        aiPromptGuidance:
          'Apresente os diferenciais e condições usando exclusivamente a Base de Conhecimento (nunca invente valores ou prazos). Trate objeções de preço/prazo com empatia e convide para o fechamento.',
      };
      const handoffIdx = steps.findIndex((s) => s.type === 'transferir_humano');
      const insertAt = handoffIdx >= 0 ? handoffIdx : steps.length;
      steps.splice(insertAt, 0, aiStep);
      return { ...flow, steps, hasUnpublishedChanges: true };
    }

    case 'add_media_catalog_step': {
      const mediaStep: CrmFlowStep = {
        id: `step-${uid()}`,
        type: 'midia',
        salesStage: 'oferta',
        title: 'Envio de Catálogo & Portfólio',
        mediaType: 'catalogo',
        mediaTitle: 'Catálogo Oficial de Ofertas',
        mediaUrl: 'https://catalogo.exemplo.com/catalogo.pdf',
        mediaCaption:
          'Separei nosso catálogo atualizado para você visualizar os modelos e condições. Se quiser mandar uma foto de referência, pode enviar aqui!',
        acceptLeadMedia: true,
      };
      const insertAt = Math.min(2, steps.length);
      steps.splice(insertAt, 0, mediaStep);
      return { ...flow, steps, hasUnpublishedChanges: true };
    }

    case 'add_crm_closing_step': {
      const crmStep: CrmFlowStep = {
        id: `step-${uid()}`,
        type: 'acao_crm',
        salesStage: 'fechamento',
        title: 'Registrar Proposta no Funil',
        targetStageId: 'st-proposta',
        dealPriority: 'alta',
      };
      steps.push(crmStep);
      return { ...flow, steps, hasUnpublishedChanges: true };
    }

    case 'enable_default_followups': {
      const current = flow.followUps && flow.followUps.length > 0
        ? flow.followUps.map((f, idx) => (idx < 2 ? { ...f, enabled: true } : f))
        : createDefaultFollowUpRules();
      return { ...flow, followUps: current, hasUnpublishedChanges: true };
    }

    case 'add_human_handoff': {
      const handoffStep: CrmFlowStep = {
        id: `step-${uid()}`,
        type: 'transferir_humano',
        salesStage: 'fechamento',
        title: 'Transferir para Especialista',
        handoffDepartment: 'Atendimento Comercial',
        message:
          'Perfeito, {{primeiro_nome}}! Já deixei seu histórico pronto e estou chamando um especialista para concluir seu atendimento.',
      };
      steps.push(handoffStep);
      return { ...flow, steps, hasUnpublishedChanges: true };
    }

    case 'apply_smart_timing': {
      return {
        ...flow,
        timing: getSmartTimingForNiche(flow.nicheId, flow.subniche),
        hasUnpublishedChanges: true,
      };
    }

    case 'update_step_message': {
      if (!suggestion.targetStepId || !suggestion.suggestedText) return flow;
      return {
        ...flow,
        steps: steps.map((s) =>
          s.id === suggestion.targetStepId ? { ...s, message: suggestion.suggestedText } : s,
        ),
        hasUnpublishedChanges: true,
      };
    }

    default:
      return flow;
  }
}

export interface FlowCommercialResults {
  totalLeads: number;
  qualifiedLeads: number;
  wonSalesCount: number;
  wonSalesValue: number;
  abandonedLeads: number;
  activeInProgress: number;
  conversionPct: number;
  abandonmentPct: number;
}

export function computeFlowCommercialResults(params: {
  flow: CrmLeadFlow | null;
  allFlows: CrmLeadFlow[];
  deals: CrmDeal[];
  flowSessions: Record<string, CrmFlowSessionState>;
  scope: 'selected' | 'all';
}): FlowCommercialResults {
  const targetFlows =
    params.scope === 'selected'
      ? params.flow
        ? [params.flow]
        : []
      : params.allFlows || [];

  const sessions = Object.values(params.flowSessions || {});
  let totalLeads = 0;
  let qualifiedLeads = 0;
  let activeInProgress = 0;
  let explicitSales = 0;

  for (const f of targetFlows) {
    const activeForFlow = sessions.filter((s) => s.flowId === f.id).length;
    const started = Math.max(0, Math.round(f.executionCount || 0), Math.round(f.qualifiedCount || 0), activeForFlow);
    const qualified = Math.min(started, Math.max(0, Math.round(f.qualifiedCount || 0)));
    totalLeads += started;
    qualifiedLeads += qualified;
    activeInProgress += Math.min(activeForFlow, Math.max(0, started - qualified));
    explicitSales += Math.max(0, Math.round(f.salesCount || 0));
  }

  const wonDeals = (params.deals || []).filter((d) => d.stageId === 'st-ganho');
  const wonSalesCount = Math.max(explicitSales, wonDeals.length);
  const wonSalesValue = wonDeals.reduce((acc, d) => acc + (Number(d.value) || 0), 0);
  const abandonedLeads = Math.max(0, totalLeads - qualifiedLeads - activeInProgress);

  const conversionPct =
    totalLeads > 0 ? Math.round((qualifiedLeads / totalLeads) * 1000) / 10 : 0;
  const abandonmentPct =
    totalLeads > 0 ? Math.round((abandonedLeads / totalLeads) * 1000) / 10 : 0;

  return {
    totalLeads,
    qualifiedLeads,
    wonSalesCount,
    wonSalesValue,
    abandonedLeads,
    activeInProgress,
    conversionPct,
    abandonmentPct,
  };
}

export function compileFlowKnowledgeForPrompt(
  items: CrmFlowKnowledgeItem[] = [],
  strictOnly = true,
): string {
  const active = items.filter((item) => item.active && (item.title.trim() || item.details.trim()));
  if (active.length === 0) return '';

  const lines = active.map((item) => {
    const parts = [
      `[${item.category.toUpperCase()}] ${item.title}`,
      item.priceText ? `Preço: ${item.priceText}` : '',
      item.turnaroundText ? `Prazo: ${item.turnaroundText}` : '',
      item.details ? `Detalhes: ${item.details}` : '',
      item.linkUrl ? `Link/Catálogo: ${item.linkUrl}` : '',
    ].filter(Boolean);
    return `- ${parts.join(' | ')}`;
  });

  const guard = strictOnly
    ? '\nREGRA ESTRITA: Use SOMENTE as informações acima para preços, prazos, produtos e condições. Nunca invente valores ou promessas fora desta base.'
    : '';

  return `BASE DE CONHECIMENTO DO FLUXO:\n${lines.join('\n')}${guard}`;
}
