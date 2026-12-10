import type {
  CrmApexState,
  CrmBusinessNicheId,
  CrmDeal,
  CrmFlowMenuOption,
  CrmFlowSectorRoute,
  CrmFlowSessionState,
  CrmFlowStep,
  CrmFlowStepType,
  CrmLeadFlow,
  CrmWhatsappLine,
} from '../types/crmApex';
import { normalizeKeywordText } from './crmAutoResponder';
import { getNichePreset } from './crmNiches';
import { uid } from './format';
import {
  buildAttendantHandoffSummary,
  buildCustomerHandoffLinkMessage,
  detectHumanHandoffRequest,
  formatWhatsappPhoneDisplay,
  resolveEffectiveFlowRoutingMode,
  resolveEntryWhatsappLine,
  resolveFlowSectorRoute,
  resolveHandoffWhatsappLine,
} from './crmWhatsappMulti';

export interface FlowStepTypeMeta {
  type: CrmFlowStepType;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
}

export const FLOW_STEP_TYPES: FlowStepTypeMeta[] = [
  {
    type: 'mensagem',
    label: 'Mensagem de Texto',
    shortLabel: 'Mensagem',
    description: 'Envia uma mensagem automática imediata com variáveis do cliente e da empresa.',
    accentHex: '#38BDF8',
  },
  {
    type: 'menu_opcoes',
    label: 'Menu de Opções (1, 2, 3)',
    shortLabel: 'Menu',
    description: 'Oferece opções numeradas para o lead escolher e direciona cada ramo automaticamente.',
    accentHex: '#3B82F6',
  },
  {
    type: 'coleta_dados',
    label: 'Pergunta & Coleta de Dados',
    shortLabel: 'Coletar Dado',
    description: 'Faz uma pergunta estratégica e salva a resposta na ficha do lead e no Kanban.',
    accentHex: '#A78BFA',
  },
  {
    type: 'condicao',
    label: 'Condição & Ramificação',
    shortLabel: 'Condição',
    description: 'Avalia uma palavra-chave ou dado coletado e direciona o lead para caminhos diferentes.',
    accentHex: '#F472B6',
  },
  {
    type: 'midia',
    label: 'Mídia, Catálogo ou PDF',
    shortLabel: 'Mídia / PDF',
    description: 'Envia imagem, vídeo, áudio, PDF, catálogo ou link interativo com legenda personalizada.',
    accentHex: '#22D3EE',
  },
  {
    type: 'temporizador',
    label: 'Temporizador & Espera',
    shortLabel: 'Temporizador',
    description: 'Define pausa humanizada entre mensagens ou tempo de espera antes de acionar follow-up.',
    accentHex: '#FBBF24',
  },
  {
    type: 'resposta_ia',
    label: 'Resposta com IA Treinada',
    shortLabel: 'IA Gemini',
    description: 'Usa a persona e o contexto do seu nicho para responder dúvidas abertas do lead.',
    accentHex: '#10B981',
  },
  {
    type: 'acao_crm',
    label: 'Ação no Funil Kanban',
    shortLabel: 'Mover Funil',
    description: 'Cria ou move automaticamente o negócio do lead para uma etapa do Kanban.',
    accentHex: '#F59E0B',
  },
  {
    type: 'transferir_humano',
    label: 'Transferir para Humano',
    shortLabel: 'Humano',
    description: 'Envia despedida de transição, encerra o robô para este lead e alerta a equipe.',
    accentHex: '#34D399',
  },
];

export function getFlowStepTypeMeta(type: CrmFlowStepType): FlowStepTypeMeta {
  return FLOW_STEP_TYPES.find((s) => s.type === type) || FLOW_STEP_TYPES[0];
}

export function interpolateFlowText(
  template: string,
  vars: {
    contactName?: string;
    businessName?: string;
    nicheLabel?: string;
    collectedData?: Record<string, string>;
  },
): string {
  const fullName = (vars.contactName || 'Cliente').trim() || 'Cliente';
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const business = (vars.businessName || 'nossa empresa').trim();
  const niche = (vars.nicheLabel || 'atendimento').trim();

  let output = String(template || '')
    .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, firstName)
    .replace(/\{\{\s*nome\s*\}\}/gi, fullName)
    .replace(/\{\{\s*empresa\s*\}\}/gi, business)
    .replace(/\{\{\s*nicho\s*\}\}/gi, niche)
    .replace(/\{nome\}/gi, firstName)
    .replace(/\{empresa\}/gi, business);

  if (vars.collectedData) {
    for (const [k, v] of Object.entries(vars.collectedData)) {
      const safeKey = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      output = output.replace(new RegExp(`\\{\\{\\s*${safeKey}\\s*\\}\\}`, 'gi'), v);
    }
  }

  return output.trim();
}

export function isOutsideBusinessHours(nowDate = new Date()): boolean {
  const day = nowDate.getDay(); // 0 Sun, 6 Sat
  const hour = nowDate.getHours();
  if (day === 0 || day === 6) return true;
  return hour < 8 || hour >= 18;
}

export function matchFlowTrigger(
  messageText: string,
  flow: CrmLeadFlow,
  nowDate = new Date(),
): boolean {
  if (!flow.enabled) return false;
  if (!flow.steps || flow.steps.length === 0) return false;

  const normMsg = normalizeKeywordText(messageText);
  if (!normMsg) return false;

  if (flow.triggerType === 'qualquer_mensagem') {
    return true;
  }

  if (flow.triggerType === 'fora_horario') {
    return isOutsideBusinessHours(nowDate);
  }

  // 'palavras_chave'
  const cleanKeywords = (flow.triggerKeywords || [])
    .map((k) => normalizeKeywordText(k))
    .filter(Boolean);
  if (cleanKeywords.length === 0) return false;

  if (flow.matchMode === 'exact') {
    return cleanKeywords.some((kw) => normMsg === kw);
  }
  if (flow.matchMode === 'all') {
    return cleanKeywords.every((kw) => normMsg.includes(kw));
  }
  return cleanKeywords.some((kw) => normMsg.includes(kw));
}

export function matchMenuOption(
  messageText: string,
  options: CrmFlowMenuOption[] = [],
): CrmFlowMenuOption | null {
  const norm = normalizeKeywordText(messageText);
  if (!norm || options.length === 0) return null;

  // 1. Exact numeric/key match ("1", "opção 1", "#1", "1 - ...")
  for (const opt of options) {
    const keyNorm = normalizeKeywordText(opt.key);
    if (!keyNorm) continue;
    if (
      norm === keyNorm ||
      norm === `opcao ${keyNorm}` ||
      norm === `numero ${keyNorm}` ||
      norm.startsWith(`${keyNorm} `) ||
      norm.startsWith(`${keyNorm}-`) ||
      norm.startsWith(`${keyNorm}.`)
    ) {
      return opt;
    }
  }

  // 2. Option label or custom keywords match
  for (const opt of options) {
    const labelNorm = normalizeKeywordText(opt.label);
    if (labelNorm && norm.includes(labelNorm)) return opt;
    for (const kw of opt.keywords || []) {
      const kwNorm = normalizeKeywordText(kw);
      if (kwNorm && norm.includes(kwNorm)) return opt;
    }
  }

  return null;
}

export interface FlowEvaluationResult {
  matched: boolean;
  flow?: CrmLeadFlow;
  replies: string[];
  aiStepToInvoke?: {
    step: CrmFlowStep;
    guidance: string;
  };
  nextSession: CrmFlowSessionState | null;
  visitedStepIds: string[];
  collectedUpdates: Record<string, string>;
  crmStageChange?: {
    stageId: string;
    priority?: 'alta' | 'media' | 'baixa';
    serviceTag?: string;
    dealTitlePrefix?: string;
  };
  handoffTriggered: boolean;
  handoffDepartment?: string;
  handoffSectorId?: string;
  handoffTargetLine?: CrmWhatsappLine | null;
  handoffDirectLink?: string;
  handoffAttendantSummary?: string;
  handoffNotifyAttendant?: boolean;
  crmActionsSummary: string[];
  qualified: boolean;
}

function getSequentialNextStep(flow: CrmLeadFlow, currentStep: CrmFlowStep): CrmFlowStep | null {
  if (currentStep.nextStepId) {
    const explicit = flow.steps.find((s) => s.id === currentStep.nextStepId);
    if (explicit) return explicit;
  }
  const idx = flow.steps.findIndex((s) => s.id === currentStep.id);
  if (idx >= 0 && idx + 1 < flow.steps.length) {
    return flow.steps[idx + 1];
  }
  return null;
}

export function evaluateFlowStepCondition(
  step: CrmFlowStep,
  messageText: string,
  collectedData: Record<string, string> = {},
): { matched: boolean; reason: string } {
  const fieldKey = (step.conditionField || 'mensagem').trim();
  const operator = step.conditionOperator || 'contem';
  const expectedRaw = (step.conditionValue || '').trim();
  const actualRaw =
    fieldKey === 'mensagem' || fieldKey === 'ultima_mensagem'
      ? messageText
      : collectedData[fieldKey] ?? '';

  const actualNorm = normalizeKeywordText(actualRaw || '');
  const expectedNorm = normalizeKeywordText(expectedRaw);

  if (operator === 'preenchido') {
    const ok = Boolean(actualRaw && actualRaw.trim().length > 0);
    return {
      matched: ok,
      reason: ok
        ? `Campo "${fieldKey}" está preenchido.`
        : `Campo "${fieldKey}" ainda está vazio.`,
    };
  }

  if (operator === 'maior_que') {
    const actualNum = Number(String(actualRaw || '').replace(/[^\d.,-]/g, '').replace(',', '.'));
    const expectedNum = Number(expectedRaw.replace(/[^\d.,-]/g, '').replace(',', '.'));
    const ok = Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum > expectedNum;
    return {
      matched: ok,
      reason: ok
        ? `Valor (${actualNum}) é maior que ${expectedNum}.`
        : `Valor não superou ${expectedRaw || '0'}.`,
    };
  }

  if (operator === 'igual') {
    const ok = Boolean(expectedNorm) && actualNorm === expectedNorm;
    return {
      matched: ok,
      reason: ok
        ? `"${fieldKey}" corresponde exatamente a "${expectedRaw}".`
        : `"${fieldKey}" não é igual a "${expectedRaw}".`,
    };
  }

  if (operator === 'nao_contem') {
    const ok = !expectedNorm || !actualNorm.includes(expectedNorm);
    return {
      matched: ok,
      reason: ok
        ? `"${fieldKey}" não contém "${expectedRaw}".`
        : `"${fieldKey}" contém "${expectedRaw}".`,
    };
  }

  // Default: 'contem' (supports comma-separated keywords)
  const terms = expectedRaw
    .split(',')
    .map((t) => normalizeKeywordText(t))
    .filter(Boolean);
  if (terms.length === 0) {
    return { matched: true, reason: 'Condição sem termo restritivo (verdadeira por padrão).' };
  }
  const hit = terms.find((t) => actualNorm.includes(t));
  return {
    matched: Boolean(hit),
    reason: hit
      ? `Condição satisfeita: "${hit}" detectado em "${fieldKey}".`
      : `Condição falsa: nenhum termo (${expectedRaw}) encontrado em "${fieldKey}".`,
  };
}

/**
 * Pure deterministic Flow execution state machine.
 * Advances a lead's session or starts a matching enabled flow on an incoming message.
 * Used identically by both the live WhatsApp bridge and the interactive Flow Simulator.
 */
export function evaluateIncomingMessageWithFlows(params: {
  messageText: string;
  flows: CrmLeadFlow[];
  existingSession?: CrmFlowSessionState | null;
  contactName: string;
  contactPhone?: string;
  businessName: string;
  nicheLabel?: string;
  nowIso?: string;
  forcedFlowId?: string;
  scopedEmpresaId?: string;
  scopedNichoId?: string;
  whatsappLines?: CrmWhatsappLine[];
}): FlowEvaluationResult {
  const {
    messageText,
    flows,
    existingSession,
    contactName,
    contactPhone,
    businessName,
    nicheLabel,
    forcedFlowId,
    scopedEmpresaId,
    scopedNichoId,
    whatsappLines = [],
  } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const nowDate = new Date(nowIso);

  // Strict multi-company & multi-niche isolation: never match flows belonging to another company/niche
  const eligibleFlows = flows.filter((f) => {
    if (scopedEmpresaId && f.empresa_id && f.empresa_id !== scopedEmpresaId) {
      return false;
    }
    if (scopedNichoId && f.nicheId && f.nicheId !== scopedNichoId) {
      return false;
    }
    return true;
  });

  const empty: FlowEvaluationResult = {
    matched: false,
    replies: [],
    nextSession: existingSession || null,
    visitedStepIds: [],
    collectedUpdates: {},
    handoffTriggered: false,
    crmActionsSummary: [],
    qualified: false,
  };

  if (!messageText.trim()) return empty;

  let activeFlow: CrmLeadFlow | undefined;
  let session: CrmFlowSessionState | null = existingSession ? { ...existingSession, collectedData: { ...existingSession.collectedData } } : null;
  let startStep: CrmFlowStep | null = null;

  const replies: string[] = [];
  const visitedStepIds: string[] = [];
  const collectedUpdates: Record<string, string> = {};
  const crmActionsSummary: string[] = [];
  let crmStageChange: FlowEvaluationResult['crmStageChange'];
  let aiStepToInvoke: FlowEvaluationResult['aiStepToInvoke'];
  let handoffTriggered = false;
  let handoffDepartment: string | undefined;
  let handoffSectorId: string | undefined;
  let handoffTargetLine: CrmWhatsappLine | null | undefined;
  let handoffDirectLink: string | undefined;
  let handoffAttendantSummary: string | undefined;
  let handoffNotifyAttendant: boolean | undefined;
  let qualified = false;

  const applyMultiWhatsappHandoff = (
    flowForHandoff: CrmLeadFlow,
    handoffStep?: CrmFlowStep | null,
    appendLinkToReplies = true,
    opts?: { sectorRoute?: CrmFlowSectorRoute | null; chosenOption?: CrmFlowMenuOption | null },
  ) => {
    const effectiveMode = resolveEffectiveFlowRoutingMode(flowForHandoff);
    const matchedSector =
      opts?.sectorRoute !== undefined
        ? opts.sectorRoute
        : effectiveMode === 'por_setor' ||
            Boolean(opts?.chosenOption?.targetSectorId) ||
            Boolean(handoffStep?.handoffSectorId)
          ? resolveFlowSectorRoute({
              flow: flowForHandoff,
              messageText,
              step: handoffStep,
              chosenOption: opts?.chosenOption,
            })
          : null;

    const targetLine = resolveHandoffWhatsappLine({
      step: handoffStep,
      flow: flowForHandoff,
      lines: whatsappLines,
      sectorRoute: matchedSector,
      chosenOption: opts?.chosenOption,
    });
    const sourceLine = resolveEntryWhatsappLine(flowForHandoff, whatsappLines);
    const dept =
      matchedSector?.sectorName ||
      handoffStep?.handoffDepartment ||
      targetLine?.department ||
      'Atendimento Humano';

    handoffTriggered = true;
    handoffDepartment = dept;
    handoffSectorId = matchedSector?.id;
    handoffTargetLine = targetLine;
    handoffNotifyAttendant = handoffStep?.handoffNotifyAttendant !== false;

    if (matchedSector?.greetingMessage?.trim()) {
      replies.push(
        interpolateFlowText(matchedSector.greetingMessage, {
          contactName,
          businessName,
          nicheLabel,
          collectedData: session?.collectedData,
        }),
      );
    }

    // Only append a 2nd-WhatsApp wa.me link when a DIFFERENT target WhatsApp line or explicit fallback phone is configured
    const shouldForwardToOtherNumber =
      (Boolean(targetLine) && (!sourceLine || targetLine!.id !== sourceLine.id)) ||
      Boolean(handoffStep?.handoffWhatsappNumber?.trim());

    if (shouldForwardToOtherNumber) {
      const linkData = buildCustomerHandoffLinkMessage({
        contactName,
        targetLine,
        fallbackPhone: handoffStep?.handoffWhatsappNumber,
        department: dept,
        collectedData: session?.collectedData,
      });

      if (linkData.directLink) {
        handoffDirectLink = linkData.directLink;
        if (appendLinkToReplies && handoffStep?.handoffSendDirectLink !== false) {
          replies.push(linkData.customerAppendText);
        }
      }
    }

    handoffAttendantSummary = buildAttendantHandoffSummary({
      contactName,
      contactPhone,
      flowName: flowForHandoff.name,
      department: dept,
      sourceLine,
      targetLine,
      lastMessageText: messageText,
      collectedData: session?.collectedData,
    });

    if (targetLine && (!sourceLine || targetLine.id !== sourceLine.id)) {
      const phoneFmt = formatWhatsappPhoneDisplay(targetLine.phoneNumber);
      crmActionsSummary.push(
        `Direcionado ao setor ${dept} · ${targetLine.label}${phoneFmt ? ` (${phoneFmt})` : ''}`,
      );
    } else if (handoffStep?.handoffWhatsappNumber) {
      crmActionsSummary.push(
        `Encaminhado para WhatsApp ${formatWhatsappPhoneDisplay(handoffStep.handoffWhatsappNumber)}`,
      );
    } else if (matchedSector) {
      crmActionsSummary.push(`Direcionado ao setor ${dept} (mesmo WhatsApp)`);
    } else {
      crmActionsSummary.push(`Atendimento encaminhado para ${dept} (mesmo WhatsApp)`);
    }
  };

  let pendingChosenOption: CrmFlowMenuOption | null = null;

  // Case A: Resume an active waiting session
  if (session) {
    activeFlow = forcedFlowId
      ? eligibleFlows.find((f) => f.id === forcedFlowId)
      : eligibleFlows.find((f) => f.id === session!.flowId && f.enabled);

    if (activeFlow) {
      const currentStep = activeFlow.steps.find((s) => s.id === session!.currentStepId);
      const wantsHumanNow = detectHumanHandoffRequest(
        messageText,
        activeFlow.humanization?.handoffKeywords,
      );
      const flowHandoffStep =
        activeFlow.steps.find((s) => s.type === 'transferir_humano') || null;

      if (currentStep && session.waitingFor === 'menu') {
        const chosen = matchMenuOption(messageText, currentStep.options);
        if (!chosen) {
          const sectorMatchOnFallback =
            resolveEffectiveFlowRoutingMode(activeFlow) === 'por_setor'
              ? resolveFlowSectorRoute({ flow: activeFlow, messageText })
              : null;

          if (sectorMatchOnFallback) {
            visitedStepIds.push(currentStep.id);
            collectedUpdates['setor_destino'] = sectorMatchOnFallback.sectorName;
            session.collectedData['setor_destino'] = sectorMatchOnFallback.sectorName;
            replies.push(
              `Perfeito, ${contactName.split(' ')[0]}! Direcionei seu atendimento para o setor ${sectorMatchOnFallback.sectorName}.`,
            );
            applyMultiWhatsappHandoff(activeFlow, null, true, {
              sectorRoute: sectorMatchOnFallback,
            });
            return {
              matched: true,
              flow: activeFlow,
              replies,
              nextSession: null,
              visitedStepIds,
              collectedUpdates,
              crmStageChange,
              handoffTriggered,
              handoffDepartment,
              handoffSectorId,
              handoffTargetLine,
              handoffDirectLink,
              handoffAttendantSummary,
              handoffNotifyAttendant,
              crmActionsSummary,
              qualified: true,
            };
          } else if (wantsHumanNow) {
            visitedStepIds.push(currentStep.id);
            crmActionsSummary.push('Cliente solicitou falar com atendente');
            if (flowHandoffStep) {
              startStep = flowHandoffStep;
            } else {
              replies.push(
                'Claro! Estou te encaminhando agora mesmo para nossa equipe de atendimento.',
              );
              applyMultiWhatsappHandoff(activeFlow, null, true);
              return {
                matched: true,
                flow: activeFlow,
                replies,
                nextSession: null,
                visitedStepIds,
                collectedUpdates,
                crmStageChange,
                handoffTriggered,
                handoffDepartment,
                handoffSectorId,
                handoffTargetLine,
                handoffDirectLink,
                handoffAttendantSummary,
                handoffNotifyAttendant,
                crmActionsSummary,
                qualified: true,
              };
            }
          } else {
            const validKeys = (currentStep.options || []).map((o) => o.key).join(', ');
            replies.push(
              `Não consegui identificar sua escolha. Por favor, responda com o número da opção desejada (${validKeys || '1, 2, 3'}) ou digite "atendente" para falar com nossa equipe.`,
            );
            return {
              matched: true,
              flow: activeFlow,
              replies,
              nextSession: { ...session, updatedAtIso: nowIso },
              visitedStepIds: [currentStep.id],
              collectedUpdates,
              handoffTriggered: false,
              crmActionsSummary: ['Aguardando escolha válida do menu'],
              qualified: false,
            };
          }
        } else {
          visitedStepIds.push(currentStep.id);
          collectedUpdates['opcao_selecionada'] = chosen.label;
          session.collectedData['opcao_selecionada'] = chosen.label;
          crmActionsSummary.push(`Opção escolhida: ${chosen.key} — ${chosen.label}`);

          if (chosen.replyText?.trim()) {
            replies.push(
              interpolateFlowText(chosen.replyText, {
                contactName,
                businessName,
                nicheLabel,
                collectedData: session.collectedData,
              }),
            );
          }

          if (chosen.targetStageId) {
            crmStageChange = {
              stageId: chosen.targetStageId,
              dealTitlePrefix: chosen.dealTitlePrefix || chosen.label,
            };
            crmActionsSummary.push(`Funil atualizado pela opção "${chosen.label}"`);
          }

          const optionHasSectorOrHandoff =
            Boolean(chosen.targetSectorId) ||
            Boolean(chosen.targetWhatsappLineId) ||
            Boolean(chosen.handoffToHuman);

          if (optionHasSectorOrHandoff && !chosen.nextStepId) {
            if (flowHandoffStep && !chosen.targetSectorId && !chosen.targetWhatsappLineId) {
              startStep = flowHandoffStep;
            } else {
              applyMultiWhatsappHandoff(activeFlow, null, true, { chosenOption: chosen });
              return {
                matched: true,
                flow: activeFlow,
                replies,
                nextSession: null,
                visitedStepIds,
                collectedUpdates,
                crmStageChange,
                handoffTriggered,
                handoffDepartment,
                handoffSectorId,
                handoffTargetLine,
                handoffDirectLink,
                handoffAttendantSummary,
                handoffNotifyAttendant,
                crmActionsSummary,
                qualified: true,
              };
            }
          } else {
            pendingChosenOption = chosen;
            startStep = chosen.nextStepId
              ? activeFlow.steps.find((s) => s.id === chosen.nextStepId) || null
              : getSequentialNextStep(activeFlow, currentStep);
          }
        }
      } else if (currentStep && session.waitingFor === 'input') {
        visitedStepIds.push(currentStep.id);
        if (wantsHumanNow && flowHandoffStep) {
          crmActionsSummary.push('Cliente solicitou falar com atendente durante a triagem');
          startStep = flowHandoffStep;
        } else {
          const fieldKey = (currentStep.collectFieldKey || 'resposta_lead').trim();
          const fieldLabel = (currentStep.collectFieldLabel || fieldKey).trim();
          const cleanedAnswer = messageText.trim();
          collectedUpdates[fieldKey] = cleanedAnswer;
          session.collectedData[fieldKey] = cleanedAnswer;
          crmActionsSummary.push(`Dado salvo (${fieldLabel}): ${cleanedAnswer.slice(0, 60)}`);
          qualified = true;

          startStep = getSequentialNextStep(activeFlow, currentStep);
        }
      } else if (currentStep && session.waitingFor === 'condition') {
        visitedStepIds.push(currentStep.id);
        if (wantsHumanNow && flowHandoffStep) {
          crmActionsSummary.push('Cliente solicitou falar com atendente durante verificação de condição');
          startStep = flowHandoffStep;
        } else {
          // Re-evaluate the condition step on the new message; stay on it if still false without fallback
          startStep = currentStep;
        }
      } else {
        session = null;
      }
    } else {
      session = null;
    }
  }

  // Case B: Start a fresh matching flow if not resuming
  if (!activeFlow) {
    if (forcedFlowId) {
      const forced = eligibleFlows.find((f) => f.id === forcedFlowId);
      if (forced && forced.steps.length > 0) {
        activeFlow = forced;
      }
    } else {
      activeFlow = eligibleFlows.find((f) => matchFlowTrigger(messageText, f, nowDate));
    }

    if (!activeFlow || activeFlow.steps.length === 0) {
      return empty;
    }

    session = {
      flowId: activeFlow.id,
      currentStepId: activeFlow.steps[0].id,
      waitingFor: null,
      collectedData: {},
      startedAtIso: nowIso,
      updatedAtIso: nowIso,
      empresa_id: scopedEmpresaId || activeFlow.empresa_id,
      nicho_id: activeFlow.nicheId,
      fluxo_id: activeFlow.id,
      campanha_id: existingSession?.campanha_id,
      lote_id: existingSession?.lote_id,
      contato_id: existingSession?.contato_id,
      contextKey: existingSession?.contextKey,
    };

    if (activeFlow.autoCreateDeal && activeFlow.initialStageId) {
      crmStageChange = {
        stageId: activeFlow.initialStageId,
        dealTitlePrefix: activeFlow.name,
      };
      crmActionsSummary.push('Lead registrado no Funil Kanban');
    }

    startStep = activeFlow.steps[0];
  }

  // Execute consecutive non-blocking steps (with loop guard of 10 steps)
  let cursor: CrmFlowStep | null = startStep;
  let guard = 0;
  let nextSession: CrmFlowSessionState | null = null;

  while (cursor && guard < 10) {
    guard += 1;
    visitedStepIds.push(cursor.id);

    if (cursor.type === 'mensagem') {
      if (cursor.message?.trim()) {
        replies.push(
          interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: session?.collectedData,
          }),
        );
      }
      cursor = getSequentialNextStep(activeFlow, cursor);
      continue;
    }

    if (cursor.type === 'menu_opcoes') {
      const renderedMsg = cursor.message?.trim()
        ? interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: session?.collectedData,
          })
        : (cursor.options || []).map((o) => `${o.key} - ${o.label}`).join('\n');
      if (renderedMsg) replies.push(renderedMsg);

      nextSession = {
        flowId: activeFlow.id,
        currentStepId: cursor.id,
        waitingFor: 'menu',
        collectedData: session?.collectedData || {},
        startedAtIso: session?.startedAtIso || nowIso,
        updatedAtIso: nowIso,
      };
      break;
    }

    if (cursor.type === 'coleta_dados') {
      if (cursor.message?.trim()) {
        replies.push(
          interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: session?.collectedData,
          }),
        );
      }
      nextSession = {
        flowId: activeFlow.id,
        currentStepId: cursor.id,
        waitingFor: 'input',
        collectedData: session?.collectedData || {},
        startedAtIso: session?.startedAtIso || nowIso,
        updatedAtIso: nowIso,
      };
      break;
    }

    if (cursor.type === 'condicao') {
      const condRes = evaluateFlowStepCondition(
        cursor,
        messageText,
        session?.collectedData || {},
      );
      crmActionsSummary.push(
        `Condição (${cursor.title}): ${condRes.matched ? 'Verdadeiro' : 'Falso'} — ${condRes.reason}`,
      );
      const targetId = condRes.matched
        ? cursor.trueNextStepId || cursor.nextStepId
        : cursor.falseNextStepId;
      if (targetId) {
        const nextTarget = activeFlow.steps.find((s) => s.id === targetId) || null;
        if (nextTarget) {
          cursor = nextTarget;
          continue;
        }
      }
      if (condRes.matched) {
        cursor = getSequentialNextStep(activeFlow, cursor);
        continue;
      }
      // Condition NOT satisfied and no false branch configured: remain strictly on this step
      nextSession = {
        ...session,
        flowId: activeFlow.id,
        currentStepId: cursor.id,
        waitingFor: 'condition',
        collectedData: session?.collectedData || {},
        startedAtIso: session?.startedAtIso || nowIso,
        updatedAtIso: nowIso,
        empresa_id: session?.empresa_id || activeFlow.empresa_id,
        nicho_id: activeFlow.nicheId,
        fluxo_id: activeFlow.id,
      };
      break;
    }

    if (cursor.type === 'midia') {
      const mediaTagMap: Record<string, string> = {
        imagem: 'Imagem',
        video: 'Vídeo',
        audio: 'Áudio',
        pdf: 'Documento PDF',
        catalogo: 'Catálogo',
        link: 'Link',
      };
      const mediaKind = mediaTagMap[cursor.mediaType || 'catalogo'] || 'Mídia';
      const caption = cursor.mediaCaption || cursor.message || '';
      const interpolatedCaption = caption
        ? interpolateFlowText(caption, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: session?.collectedData,
          })
        : '';
      const urlLine = cursor.mediaUrl?.trim() ? `\n🔗 ${cursor.mediaUrl.trim()}` : '';
      const fileLabel = cursor.mediaFileName?.trim()
        ? ` (${cursor.mediaFileName.trim()})`
        : '';
      const renderedMedia = `[${mediaKind}${fileLabel}]${interpolatedCaption ? ` ${interpolatedCaption}` : ''}${urlLine}`.trim();
      if (renderedMedia) {
        replies.push(renderedMedia);
      }
      crmActionsSummary.push(`Mídia enviada: ${mediaKind}${fileLabel}`);
      cursor = getSequentialNextStep(activeFlow, cursor);
      continue;
    }

    if (cursor.type === 'temporizador') {
      const delaySec = cursor.delaySeconds ?? 4;
      const waitMin = cursor.waitTimeoutMinutes ?? 0;
      crmActionsSummary.push(
        waitMin > 0
          ? `Temporizador: pausa ${delaySec}s · espera máx. ${waitMin} min`
          : `Temporizador: pausa humanizada de ${delaySec}s`,
      );
      cursor = getSequentialNextStep(activeFlow, cursor);
      continue;
    }

    if (cursor.type === 'acao_crm') {
      if (cursor.targetStageId) {
        crmStageChange = {
          stageId: cursor.targetStageId,
          priority: cursor.dealPriority || 'alta',
          serviceTag: cursor.serviceTag,
          dealTitlePrefix: crmStageChange?.dealTitlePrefix || cursor.serviceTag || activeFlow.name,
        };
        crmActionsSummary.push(`Etapa Kanban atualizada (${cursor.title})`);
        qualified = true;
      }
      cursor = getSequentialNextStep(activeFlow, cursor);
      continue;
    }

    if (cursor.type === 'resposta_ia') {
      aiStepToInvoke = {
        step: cursor,
        guidance: cursor.aiPromptGuidance || 'Responda o lead usando a persona treinada e conduza ao fechamento.',
      };
      crmActionsSummary.push(`IA acionada (${cursor.title})`);
      // Check if there's a handoff right after AI, otherwise end session cleanly
      const afterAi = getSequentialNextStep(activeFlow, cursor);
      if (afterAi && afterAi.type === 'transferir_humano') {
        applyMultiWhatsappHandoff(activeFlow, afterAi, true);
      }
      nextSession = null;
      break;
    }

    if (cursor.type === 'transferir_humano') {
      if (cursor.message?.trim()) {
        replies.push(
          interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: session?.collectedData,
          }),
        );
      }
      qualified = true;
      applyMultiWhatsappHandoff(activeFlow, cursor, true, {
        chosenOption: pendingChosenOption,
      });
      nextSession = null;
      break;
    }

    break;
  }

  return {
    matched: true,
    flow: activeFlow,
    replies,
    aiStepToInvoke,
    nextSession,
    visitedStepIds,
    collectedUpdates,
    crmStageChange,
    handoffTriggered,
    handoffDepartment,
    handoffSectorId,
    handoffTargetLine,
    handoffDirectLink,
    handoffAttendantSummary,
    handoffNotifyAttendant,
    crmActionsSummary,
    qualified,
  };
}

export function createStepTemplate(type: CrmFlowStepType): CrmFlowStep {
  const id = `step-${uid()}`;
  switch (type) {
    case 'mensagem':
      return {
        id,
        type: 'mensagem',
        title: 'Mensagem de Boas-vindas',
        message: 'Olá {{primeiro_nome}}! Obrigado por entrar em contato com a {{empresa}}.',
      };
    case 'menu_opcoes':
      return {
        id,
        type: 'menu_opcoes',
        title: 'Menu de Triagem',
        message:
          'Como posso ajudar você hoje?\n\n1 - Quero um orçamento\n2 - Agendar atendimento\n3 - Falar com a equipe',
        options: [
          {
            id: `opt-${uid()}`,
            key: '1',
            label: 'Orçamento',
            keywords: ['orçamento', 'preço', 'valor'],
            replyText: 'Ótimo! Vamos preparar seu orçamento.',
            targetStageId: 'st-atendimento',
          },
          {
            id: `opt-${uid()}`,
            key: '2',
            label: 'Agendar atendimento',
            keywords: ['agendar', 'horário', 'reunião'],
            replyText: 'Perfeito! Vamos encontrar o melhor horário.',
            targetStageId: 'st-atendimento',
          },
          {
            id: `opt-${uid()}`,
            key: '3',
            label: 'Falar com equipe',
            keywords: ['atendente', 'humano', 'suporte'],
            replyText: 'Combinado! Estou encaminhando você para nossa equipe.',
            handoffToHuman: true,
          },
        ],
      };
    case 'coleta_dados':
      return {
        id,
        type: 'coleta_dados',
        title: 'Pergunta de Qualificação',
        message: 'Para agilizar seu atendimento, qual é exatamente a sua necessidade hoje?',
        collectFieldKey: 'necessidade_lead',
        collectFieldLabel: 'Necessidade do Lead',
      };
    case 'condicao':
      return {
        id,
        type: 'condicao',
        title: 'Condição de Qualificação',
        salesStage: 'qualificacao',
        conditionField: 'mensagem',
        conditionOperator: 'contem',
        conditionValue: 'orçamento, preço, valor, urgente',
      };
    case 'midia':
      return {
        id,
        type: 'midia',
        title: 'Enviar Catálogo / Portfólio',
        salesStage: 'oferta',
        mediaType: 'catalogo',
        mediaFileName: 'catalogo-produtos.pdf',
        mediaCaption:
          '{{primeiro_nome}}, separei nosso catálogo atualizado com opções e prazos para você escolher com calma:',
        mediaUrl: 'https://catalogo.exemplo.com/apresentacao',
      };
    case 'temporizador':
      return {
        id,
        type: 'temporizador',
        title: 'Pausa Humanizada / Espera',
        salesStage: 'recuperacao',
        delaySeconds: 4,
        waitTimeoutMinutes: 30,
      };
    case 'resposta_ia':
      return {
        id,
        type: 'resposta_ia',
        title: 'Atendimento com IA Treinada',
        aiPromptGuidance:
          'Responda à dúvida do lead usando o contexto do negócio, apresente valor e convide para o próximo passo.',
      };
    case 'acao_crm':
      return {
        id,
        type: 'acao_crm',
        title: 'Mover Lead no Funil Kanban',
        targetStageId: 'st-proposta',
        dealPriority: 'alta',
      };
    case 'transferir_humano':
      return {
        id,
        type: 'transferir_humano',
        title: 'Transferir para Especialista',
        handoffDepartment: 'Atendimento Comercial',
        message:
          'Perfeito, {{primeiro_nome}}! Já encaminhei seu histórico para um especialista continuar com você aqui mesmo.',
      };
  }
}

export function createBlankFlow(
  nicheId: CrmBusinessNicheId,
  agentId = 'ai-sdr',
  nowIso = new Date().toISOString(),
): CrmLeadFlow {
  const preset = getNichePreset(nicheId);
  return {
    id: `flow-${uid().slice(0, 6)}`,
    name: `Novo Fluxo — ${preset.shortLabel}`,
    nicheId,
    description: 'Fluxo personalizado de atendimento e qualificação automática de leads.',
    enabled: false,
    triggerType: 'palavras_chave',
    triggerKeywords: preset.suggestedKeywords.slice(0, 3),
    matchMode: 'any',
    agentId,
    autoCreateDeal: true,
    initialStageId: 'st-novo',
    steps: [
      createStepTemplate('menu_opcoes'),
      createStepTemplate('coleta_dados'),
      createStepTemplate('acao_crm'),
      createStepTemplate('transferir_humano'),
    ],
    executionCount: 0,
    qualifiedCount: 0,
    updatedAtIso: nowIso,
  };
}

export function reorderFlowSteps(
  steps: CrmFlowStep[],
  stepId: string,
  direction: 'up' | 'down',
): CrmFlowStep[] {
  const idx = steps.findIndex((s) => s.id === stepId);
  if (idx < 0) return steps;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= steps.length) return steps;

  const copy = [...steps];
  const [item] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, item);
  return copy;
}

/**
 * Applies a Flow's CRM side effects (creating/updating deal in Kanban and appending collected data to contact notes).
 */
export function applyFlowCrmSideEffects(
  crmState: CrmApexState,
  params: {
    contactId: string;
    contactName: string;
    conversationId?: string;
    stageChange?: FlowEvaluationResult['crmStageChange'];
    collectedUpdates?: Record<string, string>;
    nowIso?: string;
  },
): CrmApexState {
  const { contactId, contactName, conversationId, stageChange, collectedUpdates } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  let next = crmState;

  // 1. Append collected qualification fields to contact notes
  if (collectedUpdates && Object.keys(collectedUpdates).length > 0) {
    const lines = Object.entries(collectedUpdates)
      .map(([k, v]) => `[Fluxo ${k}]: ${v}`)
      .join(' | ');
    next = {
      ...next,
      contacts: next.contacts.map((c) =>
        c.id === contactId
          ? {
              ...c,
              notes: c.notes ? `${c.notes}\n${lines}` : lines,
            }
          : c,
      ),
    };
  }

  // 2. Create or update deal stage in Kanban
  if (stageChange?.stageId) {
    const existingDeal = next.deals.find(
      (d) => d.contactId === contactId && d.stageId !== 'st-ganho' && d.stageId !== 'st-perdido',
    );
    if (existingDeal) {
      next = {
        ...next,
        deals: next.deals.map((d) =>
          d.id === existingDeal.id
            ? {
                ...d,
                stageId: stageChange.stageId,
                priority: stageChange.priority || d.priority || 'alta',
                serviceTag: stageChange.serviceTag || d.serviceTag,
                updatedAtIso: nowIso,
              }
            : d,
        ),
      };
    } else {
      const newDeal: CrmDeal = {
        id: `deal-flow-${uid().slice(0, 6)}`,
        contactId,
        conversationId,
        stageId: stageChange.stageId,
        title: `${stageChange.dealTitlePrefix || 'Lead WhatsApp'} — ${contactName}`,
        value: 0,
        ownerName: 'Fluxo Automático CRM',
        priority: stageChange.priority || 'alta',
        serviceTag: stageChange.serviceTag,
        notes: 'Oportunidade gerada automaticamente pelo Fluxo de Atendimento.',
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };
      next = {
        ...next,
        deals: [newDeal, ...next.deals],
      };
    }
  }

  return next;
}
