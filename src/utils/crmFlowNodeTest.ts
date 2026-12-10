import type {
  CrmFlowStep,
  CrmFlowStepType,
  CrmPipelineStage,
} from '../types/crmApex';
import { normalizeWhatsappPhone } from './crmApexEngine';
import { getFlowStepTypeMeta, interpolateFlowText } from './crmFlowEngine';
import { uid } from './format';

export interface TestPhoneValidationResult {
  valid: boolean;
  digits: string;
  formatted: string;
  error?: string;
}

export interface FlowStepTestPayload {
  messageText: string;
  actionSummary: string;
  requiresAiGeneration: boolean;
  aiGuidance?: string;
}

export type CrmFlowNodeTestStatus = 'enviado' | 'falha';

export interface CrmFlowNodeTestLog {
  id: string;
  stepId: string;
  stepTitle: string;
  stepType: CrmFlowStepType;
  targetPhoneDigits: string;
  targetPhoneFormatted: string;
  renderedMessage: string;
  actionSummary: string;
  status: CrmFlowNodeTestStatus;
  statusLabel: string;
  detail: string;
  messageId?: string;
  durationMs: number;
  createdAtIso: string;
}

/**
 * Strictly validates a test WhatsApp phone number (DDD + number, 10 to 15 digits).
 * Never silently substitutes a fake number when empty or invalid.
 */
export function validateTestPhoneNumber(rawPhone: string): TestPhoneValidationResult {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      digits: '',
      formatted: '',
      error: 'Informe um número de teste com DDD (ex: (11) 99999-8888) antes de disparar.',
    };
  }

  const normalized = normalizeWhatsappPhone(trimmed);
  if (!normalized.digits || normalized.digits.length < 10) {
    return {
      valid: false,
      digits: normalized.digits,
      formatted: normalized.formatted,
      error: 'Número incompleto. Digite DDD + número válido (mínimo 10 dígitos).',
    };
  }

  if (normalized.digits.length > 15) {
    return {
      valid: false,
      digits: normalized.digits,
      formatted: normalized.formatted,
      error: 'Número muito longo. Informe apenas código do país (opcional), DDD e telefone.',
    };
  }

  // Guard against trivial repeated-digit strings like 00000000000 or 11111111111
  const localPart = normalized.digits.startsWith('55')
    ? normalized.digits.slice(2)
    : normalized.digits;
  if (/^(\d)\1+$/.test(localPart)) {
    return {
      valid: false,
      digits: normalized.digits,
      formatted: normalized.formatted,
      error: 'Número de teste inválido. Digite um número real com DDD para testar o envio.',
    };
  }

  return {
    valid: true,
    digits: normalized.digits,
    formatted: normalized.formatted,
  };
}

/**
 * Builds the concrete message payload and action summary that a flow action node will
 * dispatch during a "Testar agora" run.
 */
export function buildFlowStepTestMessage(
  step: CrmFlowStep,
  context: {
    contactName?: string;
    businessName?: string;
    nicheLabel?: string;
    stagesById?: Map<string, CrmPipelineStage>;
  },
): FlowStepTestPayload {
  const vars = {
    contactName: context.contactName || 'Lead Teste',
    businessName: context.businessName || 'Minha Empresa',
    nicheLabel: context.nicheLabel || 'Atendimento',
  };
  const stepMeta = getFlowStepTypeMeta(step.type);

  if (step.type === 'mensagem') {
    const text = interpolateFlowText(
      step.message || 'Olá {{primeiro_nome}}! Mensagem de teste do fluxo da {{empresa}}.',
      vars,
    );
    return {
      messageText: text,
      actionSummary: `${stepMeta.shortLabel} · Texto direto interpolado`,
      requiresAiGeneration: false,
    };
  }

  if (step.type === 'menu_opcoes') {
    const fallbackOptions = (step.options || [])
      .map((opt) => `${opt.key} - ${opt.label}`)
      .join('\n');
    const rawTemplate = step.message?.trim()
      ? step.message
      : fallbackOptions || 'Escolha uma opção:\n1 - Atendimento\n2 - Falar com equipe';
    const text = interpolateFlowText(rawTemplate, vars);
    return {
      messageText: text,
      actionSummary: `${stepMeta.shortLabel} · ${(step.options || []).length} opção(ões) configurada(s)`,
      requiresAiGeneration: false,
    };
  }

  if (step.type === 'coleta_dados') {
    const fieldLabel = step.collectFieldLabel || step.collectFieldKey || 'dado do lead';
    const rawTemplate =
      step.message?.trim() ||
      `Olá {{primeiro_nome}}! Para agilizar seu atendimento na {{empresa}}, informe: ${fieldLabel}.`;
    return {
      messageText: interpolateFlowText(rawTemplate, vars),
      actionSummary: `${stepMeta.shortLabel} · Campo "${fieldLabel}"`,
      requiresAiGeneration: false,
    };
  }

  if (step.type === 'transferir_humano') {
    const dept = step.handoffDepartment || 'Equipe Humana';
    const rawTemplate =
      step.message?.trim() ||
      `Perfeito, {{primeiro_nome}}! Estamos transferindo seu atendimento na {{empresa}} para ${dept}.`;
    return {
      messageText: interpolateFlowText(rawTemplate, vars),
      actionSummary: `${stepMeta.shortLabel} · Destino: ${dept}`,
      requiresAiGeneration: false,
    };
  }

  if (step.type === 'condicao') {
    const condDesc = `${step.conditionField || 'mensagem'} ${step.conditionOperator || 'contem'} "${step.conditionValue || ''}"`;
    return {
      messageText: interpolateFlowText(
        `[Teste CRM APEX · {{empresa}}] Condição "${step.title}" avaliada (${condDesc}).`,
        vars,
      ),
      actionSummary: `${stepMeta.shortLabel} · Regra: ${condDesc}`,
      requiresAiGeneration: false,
    };
  }

  if (step.type === 'midia') {
    const mediaLabel = (step.mediaType || 'catalogo').toUpperCase();
    const caption = interpolateFlowText(
      step.mediaCaption ||
        step.message ||
        'Olá {{primeiro_nome}}! Segue o material da {{empresa}} para você conferir.',
      vars,
    );
    const linkPart = step.mediaUrl?.trim() ? `\n${step.mediaUrl.trim()}` : '';
    return {
      messageText: `[${mediaLabel}${step.mediaFileName ? ` · ${step.mediaFileName}` : ''}] ${caption}${linkPart}`.trim(),
      actionSummary: `${stepMeta.shortLabel} · ${mediaLabel}${step.mediaFileName ? ` (${step.mediaFileName})` : ''}`,
      requiresAiGeneration: false,
    };
  }

  if (step.type === 'temporizador') {
    const delaySec = step.delaySeconds ?? 4;
    const waitMin = step.waitTimeoutMinutes ?? 0;
    return {
      messageText: interpolateFlowText(
        `[Teste CRM APEX · {{empresa}}] Temporizador "${step.title}" concluído (pausa ${delaySec}s${waitMin > 0 ? `, espera máx. ${waitMin} min` : ''}).`,
        vars,
      ),
      actionSummary: `${stepMeta.shortLabel} · Pausa ${delaySec}s${waitMin > 0 ? ` · Espera ${waitMin} min` : ''}`,
      requiresAiGeneration: false,
    };
  }

  if (step.type === 'resposta_ia') {
    const guidance =
      step.aiPromptGuidance?.trim() ||
      'Responda ao lead de forma cordial apresentando os serviços da empresa e propondo o próximo passo.';
    const fallbackText = interpolateFlowText(
      `Olá {{primeiro_nome}}! Sou a assistente virtual da {{empresa}}. Como posso ajudar você hoje com ${vars.nicheLabel}?`,
      vars,
    );
    return {
      messageText: fallbackText,
      actionSummary: `${stepMeta.shortLabel} · Geração IA com orientação da etapa`,
      requiresAiGeneration: true,
      aiGuidance: guidance,
    };
  }

  // 'acao_crm'
  const stageName =
    (step.targetStageId && context.stagesById?.get(step.targetStageId)?.name) ||
    step.targetStageId ||
    'Etapa do Funil';
  const details = [
    `Etapa: ${stageName}`,
    step.dealPriority ? `Prioridade: ${step.dealPriority}` : '',
    step.serviceTag ? `Tag: ${step.serviceTag}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const customOrDefaultMsg = step.message?.trim()
    ? interpolateFlowText(step.message, vars)
    : interpolateFlowText(
        `[Teste CRM APEX · {{empresa}}] Ação "${step.title}" acionada para {{primeiro_nome}} (${details}).`,
        vars,
      );

  return {
    messageText: customOrDefaultMsg,
    actionSummary: `${stepMeta.shortLabel} · ${details}`,
    requiresAiGeneration: false,
  };
}

export function createNodeTestAttemptLog(params: {
  step: CrmFlowStep;
  targetPhoneDigits: string;
  targetPhoneFormatted: string;
  renderedMessage: string;
  actionSummary: string;
  status: CrmFlowNodeTestStatus;
  detail: string;
  messageId?: string;
  durationMs: number;
  createdAtIso?: string;
}): CrmFlowNodeTestLog {
  return {
    id: `node-test-${uid().slice(0, 8)}`,
    stepId: params.step.id,
    stepTitle: params.step.title,
    stepType: params.step.type,
    targetPhoneDigits: params.targetPhoneDigits,
    targetPhoneFormatted: params.targetPhoneFormatted,
    renderedMessage: params.renderedMessage,
    actionSummary: params.actionSummary,
    status: params.status,
    statusLabel:
      params.status === 'enviado'
        ? 'Enviado via WhatsApp'
        : 'Falha na tentativa de envio',
    detail: params.detail,
    messageId: params.messageId,
    durationMs: Math.max(0, Math.round(params.durationMs)),
    createdAtIso: params.createdAtIso || new Date().toISOString(),
  };
}

export function appendNodeTestLog(
  currentMap: Record<string, CrmFlowNodeTestLog[]>,
  stepId: string,
  entry: CrmFlowNodeTestLog,
  maxPerStep = 5,
): Record<string, CrmFlowNodeTestLog[]> {
  const existing = currentMap[stepId] || [];
  return {
    ...currentMap,
    [stepId]: [entry, ...existing].slice(0, maxPerStep),
  };
}
