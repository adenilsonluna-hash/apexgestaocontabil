import type {
  CrmApexState,
  CrmAutoResponderMatchMode,
  CrmBusinessNicheId,
  CrmDealPriority,
  CrmFlowConditionOperator,
  CrmFlowFollowUpRule,
  CrmFlowHumanizationConfig,
  CrmFlowKnowledgeItem,
  CrmFlowMediaType,
  CrmFlowMenuOption,
  CrmFlowMultimediaPolicy,
  CrmFlowSalesStage,
  CrmFlowStep,
  CrmFlowStepType,
  CrmFlowTimingConfig,
  CrmFlowTriggerType,
  CrmLeadFlow,
} from '../types/crmApex';
import { CRM_NICHE_PRESETS } from './crmNiches';
import { uid } from './format';

export const CRM_FLOW_EXPORT_SCHEMA = 'apex-crm-flow/v1' as const;

export interface CrmFlowExportEnvelope {
  schema: typeof CRM_FLOW_EXPORT_SCHEMA;
  exportedAtIso: string;
  appName: string;
  flow: CrmLeadFlow;
}

export interface ParsedImportedFlowSuccess {
  ok: true;
  flow: CrmLeadFlow;
  warnings: string[];
  sourceSchema: string;
}

export interface ParsedImportedFlowError {
  ok: false;
  error: string;
}

export type ParsedImportedFlowResult =
  | ParsedImportedFlowSuccess
  | ParsedImportedFlowError;

const VALID_STEP_TYPES = new Set<CrmFlowStepType>([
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

const EXTERNAL_STEP_TYPE_ALIASES: Record<string, CrmFlowStepType> = {
  text: 'mensagem',
  message: 'mensagem',
  send_message: 'mensagem',
  menu: 'menu_opcoes',
  options: 'menu_opcoes',
  choice: 'menu_opcoes',
  question: 'coleta_dados',
  input: 'coleta_dados',
  capture: 'coleta_dados',
  condition: 'condicao',
  branch: 'condicao',
  if: 'condicao',
  media: 'midia',
  image: 'midia',
  video: 'midia',
  audio: 'midia',
  document: 'midia',
  pdf: 'midia',
  catalog: 'midia',
  delay: 'temporizador',
  wait: 'temporizador',
  timer: 'temporizador',
  ai: 'resposta_ia',
  ai_reply: 'resposta_ia',
  crm: 'acao_crm',
  kanban: 'acao_crm',
  handoff: 'transferir_humano',
  human: 'transferir_humano',
};

const VALID_SALES_STAGES = new Set<CrmFlowSalesStage>([
  'acolhimento',
  'qualificacao',
  'oferta',
  'objecoes',
  'negociacao',
  'fechamento',
  'recuperacao',
]);

const VALID_MEDIA_TYPES = new Set<CrmFlowMediaType>([
  'imagem',
  'video',
  'audio',
  'pdf',
  'catalogo',
  'link',
]);

const VALID_CONDITION_OPERATORS = new Set<CrmFlowConditionOperator>([
  'contem',
  'nao_contem',
  'igual',
  'maior_que',
  'preenchido',
]);

const VALID_TRIGGER_TYPES = new Set<CrmFlowTriggerType>([
  'qualquer_mensagem',
  'palavras_chave',
  'fora_horario',
]);

const VALID_MATCH_MODES = new Set<CrmAutoResponderMatchMode>([
  'any',
  'all',
  'exact',
]);

const VALID_PRIORITIES = new Set<CrmDealPriority>(['alta', 'media', 'baixa']);

const VALID_NICHE_IDS = new Set<CrmBusinessNicheId>(
  CRM_NICHE_PRESETS.map((n) => n.id),
);

/**
 * Generates a clean, filesystem-safe JSON filename for a flow backup.
 */
export function buildFlowExportFilename(
  flow: Pick<CrmLeadFlow, 'name'>,
  nowDate = new Date(),
): string {
  const slug = String(flow.name || 'fluxo-atendimento')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const yyyy = nowDate.getFullYear();
  const mm = String(nowDate.getMonth() + 1).padStart(2, '0');
  const dd = String(nowDate.getDate()).padStart(2, '0');

  return `fluxo-${slug || 'atendimento'}-${yyyy}-${mm}-${dd}.json`;
}

/**
 * Serializes a single CrmLeadFlow into a portable, versioned JSON envelope
 * safe for sharing across instances or storing as a local backup.
 */
export function serializeFlowToJson(
  flow: CrmLeadFlow,
  nowIso = new Date().toISOString(),
): string {
  const cleanFlow: CrmLeadFlow = {
    ...flow,
    steps: (flow.steps || []).map((step) => ({
      ...step,
      options: step.options ? step.options.map((opt) => ({ ...opt })) : undefined,
    })),
  };

  const envelope: CrmFlowExportEnvelope = {
    schema: CRM_FLOW_EXPORT_SCHEMA,
    exportedAtIso: nowIso,
    appName: 'CRM APEX',
    flow: cleanFlow,
  };

  return JSON.stringify(envelope, null, 2);
}

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

/**
 * Parses, strictly validates, sanitizes, and remaps IDs for an imported JSON flow.
 * Supports both versioned `apex-crm-flow/v1` envelopes and raw CrmLeadFlow JSON objects.
 */
export function parseAndValidateImportedFlowJson(
  rawJson: string,
  options: {
    validStageIds?: string[];
    existingFlowNames?: string[];
    defaultAgentId?: string;
    nowIso?: string;
  } = {},
): ParsedImportedFlowResult {
  const trimmed = String(rawJson || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Selecione um arquivo .json ou cole o conteúdo JSON do fluxo antes de importar.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      error: 'O conteúdo informado não é um JSON válido. Verifique vírgulas, aspas ou chaves.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Formato inválido: o arquivo JSON precisa conter um objeto de fluxo exportado.',
    };
  }

  const record = parsed as Record<string, unknown>;
  const warnings: string[] = [];
  let sourceSchema = 'raw-flow-json';
  let rawFlowObj: Record<string, unknown> | null = null;

  if (record.flow && typeof record.flow === 'object' && !Array.isArray(record.flow)) {
    rawFlowObj = record.flow as Record<string, unknown>;
    sourceSchema = asTrimmedString(record.schema) || CRM_FLOW_EXPORT_SCHEMA;
  } else if (
    Array.isArray(record.flows) &&
    record.flows.length > 0 &&
    typeof record.flows[0] === 'object' &&
    record.flows[0] !== null
  ) {
    rawFlowObj = record.flows[0] as Record<string, unknown>;
    sourceSchema = asTrimmedString(record.schema) || 'flow-bundle';
    if (record.flows.length > 1) {
      warnings.push(
        `O arquivo contém ${record.flows.length} fluxos; será importado o primeiro fluxo do pacote.`,
      );
    }
  } else if (Array.isArray(record.steps) || Array.isArray(record.nodes) || Array.isArray(record.blocks)) {
    rawFlowObj = record;
    if (!Array.isArray(record.steps) && (Array.isArray(record.nodes) || Array.isArray(record.blocks))) {
      sourceSchema = 'external-flow-json';
      warnings.push('Estrutura externa detectada (nodes/blocks) e convertida automaticamente para etapas do CRM APEX.');
    }
  }

  if (!rawFlowObj) {
    return {
      ok: false,
      error: 'Estrutura não reconhecida: o JSON não contém um objeto "flow" nem uma lista de etapas ("steps").',
    };
  }

  const rawName = asTrimmedString(rawFlowObj.name) || asTrimmedString(rawFlowObj.title);
  if (!rawName) {
    return {
      ok: false,
      error: 'O fluxo no JSON precisa ter um campo "name" (nome do fluxo) preenchido.',
    };
  }

  const rawStepsSource = Array.isArray(rawFlowObj.steps)
    ? rawFlowObj.steps
    : Array.isArray(rawFlowObj.nodes)
      ? rawFlowObj.nodes
      : Array.isArray(rawFlowObj.blocks)
        ? rawFlowObj.blocks
        : null;

  if (!rawStepsSource || rawStepsSource.length === 0) {
    return {
      ok: false,
      error: 'O fluxo no JSON precisa conter pelo menos 1 etapa válida no campo "steps".',
    };
  }

  const validStageSet =
    options.validStageIds && options.validStageIds.length > 0
      ? new Set(options.validStageIds)
      : null;
  const fallbackInitialStage = options.validStageIds?.[0] || 'st-novo';

  const normalizeStageId = (
    stageIdRaw: unknown,
    fallback?: string,
  ): string | undefined => {
    const cleaned = asTrimmedString(stageIdRaw);
    if (!cleaned) return fallback;
    if (!validStageSet || validStageSet.has(cleaned)) return cleaned;
    warnings.push(
      `Etapa Kanban "${cleaned}" não existe nesta instância e foi ajustada automaticamente.`,
    );
    return fallback || fallbackInitialStage;
  };

  // Validate and build ID mapping table first so internal nextStepId jumps stay intact!
  const rawSteps = rawStepsSource;
  const stepIdMap = new Map<string, string>();
  const validatedRawSteps: Array<{
    oldId: string;
    newId: string;
    raw: Record<string, unknown>;
    type: CrmFlowStepType;
  }> = [];

  for (let i = 0; i < rawSteps.length; i += 1) {
    const item = rawSteps[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return {
        ok: false,
        error: `A etapa #${i + 1} no JSON possui formato inválido.`,
      };
    }
    const stepObj = item as Record<string, unknown>;
    const rawStepType = asTrimmedString(stepObj.type);
    const mappedExternal = EXTERNAL_STEP_TYPE_ALIASES[rawStepType.toLowerCase()];
    const stepType = (VALID_STEP_TYPES.has(rawStepType as CrmFlowStepType)
      ? rawStepType
      : mappedExternal) as CrmFlowStepType | undefined;

    if (!stepType || !VALID_STEP_TYPES.has(stepType)) {
      return {
        ok: false,
        error: `A etapa #${i + 1} usa um tipo não suportado ("${rawStepType || 'vazio'}").`,
      };
    }
    if (mappedExternal && rawStepType !== mappedExternal) {
      warnings.push(`Tipo externo "${rawStepType}" na etapa #${i + 1} foi convertido para "${mappedExternal}".`);
    }

    const oldId = asTrimmedString(stepObj.id) || `imported-step-${i + 1}`;
    const newId = `step-${uid()}`;
    stepIdMap.set(oldId, newId);
    validatedRawSteps.push({ oldId, newId, raw: stepObj, type: stepType });
  }

  const remappedSteps: CrmFlowStep[] = validatedRawSteps.map(
    ({ newId, raw, type }, index) => {
      const title = asTrimmedString(raw.title) || asTrimmedString(raw.name) || `Etapa ${index + 1}`;
      const rawNextStepId = asTrimmedString(raw.nextStepId);
      const nextStepId = rawNextStepId ? stepIdMap.get(rawNextStepId) : undefined;
      const rawTrueNext = asTrimmedString(raw.trueNextStepId);
      const rawFalseNext = asTrimmedString(raw.falseNextStepId);
      const rawTimeoutNext = asTrimmedString(raw.timeoutNextStepId);

      let optionsList: CrmFlowMenuOption[] | undefined;
      if (type === 'menu_opcoes') {
        const rawOpts = Array.isArray(raw.options) ? raw.options : [];
        optionsList = rawOpts
          .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
          .map((opt, optIdx) => {
            const rawOptNext = asTrimmedString(opt.nextStepId);
            return {
              id: `opt-${uid()}`,
              key: asTrimmedString(opt.key) || String(optIdx + 1),
              label: asTrimmedString(opt.label) || `Opção ${optIdx + 1}`,
              keywords: asStringArray(opt.keywords),
              replyText: asTrimmedString(opt.replyText) || undefined,
              nextStepId: rawOptNext ? stepIdMap.get(rawOptNext) : undefined,
              targetStageId: normalizeStageId(opt.targetStageId, undefined),
              dealTitlePrefix: asTrimmedString(opt.dealTitlePrefix) || undefined,
              handoffToHuman: Boolean(opt.handoffToHuman),
            };
          });
      }

      const rawPriority = asTrimmedString(raw.dealPriority) as CrmDealPriority;
      const dealPriority = VALID_PRIORITIES.has(rawPriority) ? rawPriority : undefined;
      const rawSalesStage = asTrimmedString(raw.salesStage) as CrmFlowSalesStage;
      const salesStage = VALID_SALES_STAGES.has(rawSalesStage) ? rawSalesStage : undefined;
      const rawMediaType = asTrimmedString(raw.mediaType) as CrmFlowMediaType;
      const mediaType = VALID_MEDIA_TYPES.has(rawMediaType) ? rawMediaType : undefined;
      const rawCondOp = asTrimmedString(raw.conditionOperator) as CrmFlowConditionOperator;
      const conditionOperator = VALID_CONDITION_OPERATORS.has(rawCondOp) ? rawCondOp : undefined;

      const parsedDelay = typeof raw.delaySeconds === 'number' && Number.isFinite(raw.delaySeconds)
        ? Math.max(0, Math.round(raw.delaySeconds))
        : undefined;
      const parsedWait = typeof raw.waitTimeoutMinutes === 'number' && Number.isFinite(raw.waitTimeoutMinutes)
        ? Math.max(0, Math.round(raw.waitTimeoutMinutes))
        : undefined;

      return {
        id: newId,
        type,
        title,
        salesStage,
        message: asTrimmedString(raw.message) || asTrimmedString(raw.text) || undefined,
        options: optionsList,
        collectFieldKey: asTrimmedString(raw.collectFieldKey) || undefined,
        collectFieldLabel: asTrimmedString(raw.collectFieldLabel) || undefined,
        aiPromptGuidance: asTrimmedString(raw.aiPromptGuidance) || undefined,
        targetStageId:
          type === 'acao_crm'
            ? normalizeStageId(raw.targetStageId, 'st-atendimento')
            : normalizeStageId(raw.targetStageId, undefined),
        dealPriority,
        serviceTag: asTrimmedString(raw.serviceTag) || undefined,
        handoffDepartment: asTrimmedString(raw.handoffDepartment) || undefined,
        nextStepId,
        conditionField: asTrimmedString(raw.conditionField) || undefined,
        conditionOperator,
        conditionValue: asTrimmedString(raw.conditionValue) || undefined,
        trueNextStepId: rawTrueNext ? stepIdMap.get(rawTrueNext) : undefined,
        falseNextStepId: rawFalseNext ? stepIdMap.get(rawFalseNext) : undefined,
        mediaType,
        mediaUrl: asTrimmedString(raw.mediaUrl) || undefined,
        mediaCaption: asTrimmedString(raw.mediaCaption) || undefined,
        mediaFileName: asTrimmedString(raw.mediaFileName) || undefined,
        delaySeconds: parsedDelay,
        waitTimeoutMinutes: parsedWait,
        timeoutNextStepId: rawTimeoutNext ? stepIdMap.get(rawTimeoutNext) : undefined,
      };
    },
  );

  // Niche & trigger validation with clean fallbacks
  const rawNiche = asTrimmedString(rawFlowObj.nicheId) as CrmBusinessNicheId;
  let nicheId: CrmBusinessNicheId = 'personalizado';
  if (VALID_NICHE_IDS.has(rawNiche)) {
    nicheId = rawNiche;
  } else if (rawNiche) {
    warnings.push(
      `Nicho "${rawNiche}" não reconhecido; ajustado para "Personalizado".`,
    );
  }

  const rawTrigger = asTrimmedString(rawFlowObj.triggerType) as CrmFlowTriggerType;
  const triggerType: CrmFlowTriggerType = VALID_TRIGGER_TYPES.has(rawTrigger)
    ? rawTrigger
    : 'qualquer_mensagem';

  const rawMatchMode = asTrimmedString(rawFlowObj.matchMode) as CrmAutoResponderMatchMode;
  const matchMode: CrmAutoResponderMatchMode = VALID_MATCH_MODES.has(rawMatchMode)
    ? rawMatchMode
    : 'any';

  // Deduplicate name cleanly if another flow with the exact same name already exists
  const existingNamesLower = new Set(
    (options.existingFlowNames || []).map((n) => n.trim().toLowerCase()),
  );
  const finalName = existingNamesLower.has(rawName.toLowerCase())
    ? `${rawName} (Importado)`
    : rawName;

  const nowIso = options.nowIso || new Date().toISOString();

  const importedFlow: CrmLeadFlow = {
    id: `flow-imp-${uid()}`,
    name: finalName,
    nicheId,
    subniche: asTrimmedString(rawFlowObj.subniche) || undefined,
    description:
      asTrimmedString(rawFlowObj.description) ||
      'Fluxo importado via backup/compartilhamento JSON.',
    enabled: Boolean(rawFlowObj.enabled),
    triggerType,
    triggerKeywords: asStringArray(rawFlowObj.triggerKeywords),
    matchMode,
    agentId: asTrimmedString(rawFlowObj.agentId) || options.defaultAgentId || 'ai-sdr',
    autoCreateDeal:
      rawFlowObj.autoCreateDeal === undefined ? true : Boolean(rawFlowObj.autoCreateDeal),
    initialStageId:
      normalizeStageId(rawFlowObj.initialStageId, fallbackInitialStage) ||
      fallbackInitialStage,
    steps: remappedSteps,
    humanization:
      rawFlowObj.humanization && typeof rawFlowObj.humanization === 'object'
        ? (rawFlowObj.humanization as CrmFlowHumanizationConfig)
        : undefined,
    timing:
      rawFlowObj.timing && typeof rawFlowObj.timing === 'object'
        ? (rawFlowObj.timing as CrmFlowTimingConfig)
        : undefined,
    knowledgeItems: Array.isArray(rawFlowObj.knowledgeItems)
      ? (rawFlowObj.knowledgeItems as CrmFlowKnowledgeItem[]).map((item) => ({
          ...item,
          id: `kb-${uid()}`,
        }))
      : undefined,
    strictKnowledgeOnly:
      rawFlowObj.strictKnowledgeOnly === undefined
        ? undefined
        : Boolean(rawFlowObj.strictKnowledgeOnly),
    followUps: Array.isArray(rawFlowObj.followUps)
      ? (rawFlowObj.followUps as CrmFlowFollowUpRule[]).map((fu) => ({
          ...fu,
          id: `fu-${uid()}`,
        }))
      : undefined,
    multimediaPolicy:
      rawFlowObj.multimediaPolicy && typeof rawFlowObj.multimediaPolicy === 'object'
        ? (rawFlowObj.multimediaPolicy as CrmFlowMultimediaPolicy)
        : undefined,
    publishStatus: 'rascunho',
    executionCount: 0,
    qualifiedCount: 0,
    updatedAtIso: nowIso,
  };

  return {
    ok: true,
    flow: importedFlow,
    warnings: Array.from(new Set(warnings)),
    sourceSchema,
  };
}

/**
 * Pure state merger that installs a validated imported JSON flow into CrmApexState
 * without touching existing contacts, deals, or conversations.
 */
export function mergeImportedFlowIntoState(
  prev: CrmApexState,
  parsedFlow: CrmLeadFlow,
  options: {
    activateImmediately?: boolean;
    nowIso?: string;
  } = {},
): { nextState: CrmApexState; importedFlow: CrmLeadFlow } {
  const nowIso = options.nowIso || new Date().toISOString();
  const activate = options.activateImmediately ?? true;

  // Ensure agentId matches an existing agent in this CRM instance
  const validAgentIds = new Set((prev.aiAgents || []).map((a) => a.id));
  const resolvedAgentId = validAgentIds.has(parsedFlow.agentId)
    ? parsedFlow.agentId
    : prev.aiAgents[0]?.id || 'ai-sdr';

  const installedFlow: CrmLeadFlow = {
    ...parsedFlow,
    agentId: resolvedAgentId,
    enabled: activate,
    updatedAtIso: nowIso,
  };

  const existingFlows = (prev.flows || []).map((f) => {
    if (
      activate &&
      installedFlow.triggerType === 'qualquer_mensagem' &&
      f.triggerType === 'qualquer_mensagem' &&
      f.enabled
    ) {
      return { ...f, enabled: false };
    }
    return f;
  });

  return {
    nextState: {
      ...prev,
      flows: [installedFlow, ...existingFlows],
    },
    importedFlow: installedFlow,
  };
}
