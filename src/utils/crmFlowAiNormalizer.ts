import type {
  CrmBusinessNicheId,
  CrmFlowFollowUpRule,
  CrmFlowKnowledgeItem,
  CrmFlowSalesStage,
  CrmFlowStep,
  CrmFlowStepType,
  CrmFlowTriggerType,
  CrmLeadFlow,
} from '../types/crmApex';
import { getNichePreset } from './crmNiches';
import {
  createDefaultFollowUpRules,
  createDefaultHumanizationConfig,
  createDefaultMultimediaPolicy,
  getSmartTimingForNiche,
} from './crmFlowStudioLogic';
import { uid } from './format';

const VALID_GENERATED_STEP_TYPES = new Set<CrmFlowStepType>([
  'mensagem',
  'menu_opcoes',
  'coleta_dados',
  'condicao',
  'midia',
  'temporizador',
  'resposta_ia',
  'acao_crm',
  'transferir_humano',
]);

export interface RawGeneratedAiFlowPayload {
  name?: string;
  description?: string;
  triggerType?: string;
  triggerKeywords?: string[];
  steps?: Array<Record<string, unknown>>;
  humanization?: Record<string, unknown>;
  timing?: Record<string, unknown>;
  knowledgeItems?: Array<Record<string, unknown>>;
  followUps?: Array<Record<string, unknown>>;
}

export interface NormalizeGeneratedFlowOptions {
  nicheId: CrmBusinessNicheId;
  subniche?: string;
  businessName: string;
  defaultAgentId: string;
  nowIso?: string;
}

/**
 * Pure normalizer that converts the structured JSON returned by `/api/crm-apex/flow-ai/generate`
 * into a safe, collision-free `CrmLeadFlow` ready for preview, simulation, and installation.
 */
export function normalizeGeneratedAiFlowResponse(
  raw: RawGeneratedAiFlowPayload,
  options: NormalizeGeneratedFlowOptions,
): CrmLeadFlow {
  const activePreset = getNichePreset(options.nicheId);
  const nowIso = options.nowIso || new Date().toISOString();
  const cleanBusinessName = options.businessName.trim() || 'Minha Empresa';
  const cleanSubniche = options.subniche?.trim() || undefined;
  const baseTiming = getSmartTimingForNiche(options.nicheId, cleanSubniche);
  const baseHumanization = createDefaultHumanizationConfig(cleanBusinessName);

  const normalizedSteps: CrmFlowStep[] = (raw.steps || [])
    .filter((s) => Boolean(s && typeof s === 'object'))
    .map((s, idx) => {
      const rawType = String(s.type || 'mensagem') as CrmFlowStepType;
      const type: CrmFlowStepType = VALID_GENERATED_STEP_TYPES.has(rawType)
        ? rawType
        : 'mensagem';
      const rawOpts = Array.isArray(s.options) ? s.options : undefined;
      return {
        id: `step-ai-${uid()}`,
        type,
        title: String(s.title || `Etapa ${idx + 1}`),
        salesStage: (typeof s.salesStage === 'string'
          ? s.salesStage
          : undefined) as CrmFlowSalesStage | undefined,
        message: typeof s.message === 'string' ? s.message : undefined,
        options:
          type === 'menu_opcoes' && rawOpts
            ? rawOpts.map((o: Record<string, unknown>, oIdx: number) => ({
                id: `opt-ai-${uid()}`,
                key: String(o.key || oIdx + 1),
                label: String(o.label || `Opção ${oIdx + 1}`),
                keywords: Array.isArray(o.keywords) ? o.keywords.map(String) : [],
                replyText: typeof o.replyText === 'string' ? o.replyText : undefined,
                handoffToHuman: Boolean(o.handoffToHuman),
              }))
            : undefined,
        collectFieldKey:
          typeof s.collectFieldKey === 'string' ? s.collectFieldKey : undefined,
        collectFieldLabel:
          typeof s.collectFieldLabel === 'string' ? s.collectFieldLabel : undefined,
        aiPromptGuidance:
          typeof s.aiPromptGuidance === 'string' ? s.aiPromptGuidance : undefined,
        targetStageId:
          type === 'acao_crm'
            ? typeof s.targetStageId === 'string' && s.targetStageId.startsWith('st-')
              ? s.targetStageId
              : 'st-proposta'
            : undefined,
        dealPriority:
          s.dealPriority === 'alta' ||
          s.dealPriority === 'media' ||
          s.dealPriority === 'baixa'
            ? s.dealPriority
            : undefined,
        serviceTag: typeof s.serviceTag === 'string' ? s.serviceTag : undefined,
        handoffDepartment:
          typeof s.handoffDepartment === 'string' ? s.handoffDepartment : undefined,
        mediaType:
          typeof s.mediaType === 'string'
            ? (s.mediaType as CrmFlowStep['mediaType'])
            : undefined,
        mediaCaption: typeof s.mediaCaption === 'string' ? s.mediaCaption : undefined,
        mediaFileName: typeof s.mediaFileName === 'string' ? s.mediaFileName : undefined,
        delaySeconds:
          typeof s.delaySeconds === 'number'
            ? Math.max(0, Math.round(s.delaySeconds))
            : undefined,
        waitTimeoutMinutes:
          typeof s.waitTimeoutMinutes === 'number'
            ? Math.max(0, Math.round(s.waitTimeoutMinutes))
            : undefined,
        conditionField:
          typeof s.conditionField === 'string' ? s.conditionField : undefined,
        conditionOperator:
          typeof s.conditionOperator === 'string'
            ? (s.conditionOperator as CrmFlowStep['conditionOperator'])
            : undefined,
        conditionValue:
          typeof s.conditionValue === 'string' ? s.conditionValue : undefined,
      };
    });

  const normalizedKnowledge: CrmFlowKnowledgeItem[] = Array.isArray(raw.knowledgeItems)
    ? raw.knowledgeItems.map((k) => ({
        id: `kb-ai-${uid()}`,
        category: (typeof k.category === 'string'
          ? k.category
          : 'produto') as CrmFlowKnowledgeItem['category'],
        title: String(k.title || 'Informação do Negócio'),
        details: String(k.details || k.content || ''),
        priceText: typeof k.priceText === 'string' ? k.priceText : undefined,
        turnaroundText:
          typeof k.turnaroundText === 'string' ? k.turnaroundText : undefined,
        active: true,
      }))
    : [];

  const normalizedFollowUps: CrmFlowFollowUpRule[] =
    Array.isArray(raw.followUps) && raw.followUps.length > 0
      ? raw.followUps.map((f, fIdx) => ({
          id: `fu-ai-${uid()}-${fIdx}`,
          trigger:
            f.trigger === 'orcamento_pendente' || f.trigger === 'abandono_compra'
              ? f.trigger
              : 'sem_resposta',
          enabled: true,
          delayMinutes:
            typeof f.delayMinutes === 'number' && f.delayMinutes > 0
              ? Math.round(f.delayMinutes)
              : 120,
          maxAttempts:
            typeof f.maxAttempts === 'number' && f.maxAttempts > 0
              ? Math.min(5, Math.round(f.maxAttempts))
              : 2,
          message: String(f.message || ''),
        }))
      : createDefaultFollowUpRules();

  const triggerType: CrmFlowTriggerType =
    raw.triggerType === 'palavras_chave' || raw.triggerType === 'fora_horario'
      ? raw.triggerType
      : 'qualquer_mensagem';

  return {
    id: `flow-ai-${uid()}`,
    name:
      raw.name?.trim() ||
      `Fluxo Estratégico IA — ${cleanSubniche || activePreset.shortLabel}`,
    nicheId: options.nicheId,
    subniche: cleanSubniche,
    description:
      raw.description?.trim() ||
      `Fluxo gerado por IA para ${cleanBusinessName} (${activePreset.shortLabel}).`,
    enabled: false,
    triggerType,
    triggerKeywords:
      Array.isArray(raw.triggerKeywords) && raw.triggerKeywords.length > 0
        ? raw.triggerKeywords.map(String)
        : activePreset.suggestedKeywords.slice(0, 5),
    matchMode: 'any',
    agentId: options.defaultAgentId,
    autoCreateDeal: true,
    initialStageId: 'st-novo',
    steps: normalizedSteps,
    humanization: {
      ...baseHumanization,
      personalityName:
        typeof raw.humanization?.personaName === 'string'
          ? raw.humanization.personaName
          : baseHumanization.personalityName,
      handoffRules:
        typeof raw.humanization?.handoffRules === 'string'
          ? raw.humanization.handoffRules
          : baseHumanization.handoffRules,
      handoffKeywords: Array.isArray(raw.humanization?.handoffKeywords)
        ? raw.humanization.handoffKeywords.map(String)
        : baseHumanization.handoffKeywords,
    },
    timing: {
      ...baseTiming,
      replyDelaySeconds:
        typeof raw.timing?.replyDelaySeconds === 'number'
          ? raw.timing.replyDelaySeconds
          : baseTiming.replyDelaySeconds,
      betweenMessagesSeconds:
        typeof raw.timing?.betweenMessagesSeconds === 'number'
          ? raw.timing.betweenMessagesSeconds
          : baseTiming.betweenMessagesSeconds,
      waitForLeadMinutes:
        typeof raw.timing?.waitResponseTimeoutMinutes === 'number'
          ? raw.timing.waitResponseTimeoutMinutes
          : baseTiming.waitForLeadMinutes,
      humanEscalationMinutes:
        typeof raw.timing?.humanEscalationMinutes === 'number'
          ? raw.timing.humanEscalationMinutes
          : baseTiming.humanEscalationMinutes,
      businessHoursStart:
        typeof raw.timing?.businessHoursStart === 'string'
          ? raw.timing.businessHoursStart
          : baseTiming.businessHoursStart,
      businessHoursEnd:
        typeof raw.timing?.businessHoursEnd === 'string'
          ? raw.timing.businessHoursEnd
          : baseTiming.businessHoursEnd,
      aiSuggestedNote:
        typeof raw.timing?.aiTimingRationale === 'string'
          ? raw.timing.aiTimingRationale
          : baseTiming.aiSuggestedNote,
    },
    knowledgeItems: normalizedKnowledge,
    strictKnowledgeOnly: true,
    followUps: normalizedFollowUps,
    multimediaPolicy: createDefaultMultimediaPolicy(),
    publishStatus: 'rascunho',
    executionCount: 0,
    qualifiedCount: 0,
    updatedAtIso: nowIso,
  };
}
