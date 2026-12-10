import type { CrmFlowStep, CrmFlowStepType } from '../types/crmApex';
import { getFlowStepTypeMeta } from './crmFlowEngine';

export type CrmFlowBlockCategoryId = 'mensagem' | 'pergunta' | 'condicao' | 'acao';

export interface CrmFlowBlockCategoryMeta {
  id: CrmFlowBlockCategoryId;
  label: string;
  description: string;
  accentHex: string;
  stepTypes: CrmFlowStepType[];
}

export const FLOW_BLOCK_CATEGORIES: CrmFlowBlockCategoryMeta[] = [
  {
    id: 'mensagem',
    label: 'Mensagem',
    description: 'Textos, catálogos/mídias e respostas com IA treinada.',
    accentHex: '#38BDF8',
    stepTypes: ['mensagem', 'midia', 'resposta_ia'],
  },
  {
    id: 'pergunta',
    label: 'Pergunta',
    description: 'Menus interativos e coleta estruturada de dados do lead.',
    accentHex: '#A78BFA',
    stepTypes: ['menu_opcoes', 'coleta_dados'],
  },
  {
    id: 'condicao',
    label: 'Condição',
    description: 'Ramificações lógicas (Se/Senão) e pausas/temporizadores.',
    accentHex: '#F472B6',
    stepTypes: ['condicao', 'temporizador'],
  },
  {
    id: 'acao',
    label: 'Ação',
    description: 'Movimentação no Funil Kanban e transferência para equipe humana.',
    accentHex: '#34D399',
    stepTypes: ['acao_crm', 'transferir_humano'],
  },
];

export function getFlowBlockCategoryForStepType(
  type: CrmFlowStepType,
): CrmFlowBlockCategoryMeta {
  return (
    FLOW_BLOCK_CATEGORIES.find((cat) => cat.stepTypes.includes(type)) ||
    FLOW_BLOCK_CATEGORIES[0]
  );
}

/**
 * Pure immutable drag-and-drop reorder helper.
 * Moves step at `fromIndex` to `targetInsertionIndex` (0..steps.length).
 * Handles adjustment when moving an item downward cleanly without off-by-one jumps.
 */
export function moveFlowStepByIndex(
  steps: CrmFlowStep[],
  fromIndex: number,
  targetInsertionIndex: number,
): CrmFlowStep[] {
  if (fromIndex < 0 || fromIndex >= steps.length) return steps;
  const clampedTarget = Math.max(0, Math.min(steps.length, targetInsertionIndex));
  // Dropping right before or right after the same item is a no-op
  if (clampedTarget === fromIndex || clampedTarget === fromIndex + 1) {
    return steps;
  }

  const copy = [...steps];
  const [moved] = copy.splice(fromIndex, 1);
  const adjustedIndex = clampedTarget > fromIndex ? clampedTarget - 1 : clampedTarget;
  copy.splice(adjustedIndex, 0, moved);
  return copy;
}

/**
 * Pure immutable insertion helper for dragging a new block from the categorized palette
 * directly onto any drop slot on the canvas.
 */
export function insertFlowStepAtIndex(
  steps: CrmFlowStep[],
  newStep: CrmFlowStep,
  targetIndex: number,
): CrmFlowStep[] {
  const clamped = Math.max(0, Math.min(steps.length, targetIndex));
  const copy = [...steps];
  copy.splice(clamped, 0, newStep);
  return copy;
}

/**
 * Builds a concise minimalist 1-line summary for collapsed canvas nodes.
 */
export function summarizeFlowStepForCanvas(
  step: CrmFlowStep,
  resolveStageName: (stageId: string) => string,
  resolveWhatsappLineLabel?: (lineId?: string, fallbackPhone?: string) => string | undefined,
): { primaryLine: string; metaLine: string } {
  const typeMeta = getFlowStepTypeMeta(step.type);
  const categoryMeta = getFlowBlockCategoryForStepType(step.type);
  const metaLine = `${categoryMeta.label} · ${typeMeta.shortLabel}`;

  if (step.type === 'menu_opcoes') {
    const count = step.options?.length || 0;
    const optPreview = (step.options || [])
      .slice(0, 3)
      .map((o) => `${o.key}. ${o.label}`)
      .join(' · ');
    return {
      primaryLine: optPreview || step.message || `${count} opções de menu configuradas`,
      metaLine: `${metaLine} · ${count} opção(ões)`,
    };
  }

  if (step.type === 'coleta_dados') {
    const field = step.collectFieldLabel || step.collectFieldKey || 'dado_lead';
    return {
      primaryLine: step.message || `Coleta o campo "${field}"`,
      metaLine: `${metaLine} · Campo: ${field}`,
    };
  }

  if (step.type === 'condicao') {
    return {
      primaryLine: `Se ${step.conditionField || 'mensagem'} ${step.conditionOperator || 'contem'} "${step.conditionValue || 'termo'}"`,
      metaLine,
    };
  }

  if (step.type === 'midia') {
    const kind = (step.mediaType || 'catalogo').toUpperCase();
    return {
      primaryLine: step.mediaCaption || step.mediaFileName || `Envio de ${kind}`,
      metaLine: `${metaLine} · ${kind}`,
    };
  }

  if (step.type === 'temporizador') {
    return {
      primaryLine: `Pausa de ${step.delaySeconds ?? 4}s${step.waitTimeoutMinutes ? ` · Espera máx. ${step.waitTimeoutMinutes} min` : ''}`,
      metaLine,
    };
  }

  if (step.type === 'resposta_ia') {
    return {
      primaryLine: step.aiPromptGuidance || 'Resposta contextual via Agente de IA do nicho',
      metaLine,
    };
  }

  if (step.type === 'acao_crm') {
    const stageName = step.targetStageId
      ? resolveStageName(step.targetStageId)
      : 'Etapa Kanban';
    return {
      primaryLine: `Mover negócio para ${stageName}${step.serviceTag ? ` · ${step.serviceTag}` : ''}`,
      metaLine,
    };
  }

  if (step.type === 'transferir_humano') {
    const targetWa = resolveWhatsappLineLabel?.(
      step.handoffWhatsappLineId,
      step.handoffWhatsappNumber,
    );
    return {
      primaryLine:
        targetWa
          ? `Encaminha para ${targetWa}${step.message ? ` — ${step.message}` : ''}`
          : step.message || `Encaminhar para ${step.handoffDepartment || 'Equipe Humana'}`,
      metaLine: targetWa
        ? `${metaLine} · ${targetWa}`
        : `${metaLine} · ${step.handoffDepartment || 'Equipe'}`,
    };
  }

  return {
    primaryLine: step.message || 'Mensagem automática de atendimento',
    metaLine,
  };
}
