import type {
  CrmFlowSessionState,
  CrmFlowStep,
  CrmFlowStepType,
  CrmFlowTriggerType,
  CrmLeadFlow,
} from '../types/crmApex';
import { normalizeKeywordText } from './crmAutoResponder';
import {
  evaluateFlowStepCondition,
  evaluateIncomingMessageWithFlows,
  getFlowStepTypeMeta,
  interpolateFlowText,
  isOutsideBusinessHours,
  matchMenuOption,
  type FlowEvaluationResult,
} from './crmFlowEngine';

export type FlowNodeVisualStatus =
  | 'idle'
  | 'active'
  | 'visited'
  | 'waiting'
  | 'blocked'
  | 'handoff'
  | 'ai_pending';

export type FlowTraceHopStatus =
  | 'passed'
  | 'waiting'
  | 'blocked'
  | 'handoff'
  | 'ai_pending'
  | 'completed';

export interface FlowTraceHop {
  hopIndex: number;
  turnNumber: number;
  nodeId: string; // 'trigger' or CrmFlowStep.id
  nodeType: 'trigger' | CrmFlowStepType;
  nodeTitle: string;
  status: FlowTraceHopStatus;
  decisionLabel: string;
  detail?: string;
  matchedOptionId?: string;
  matchedOptionKey?: string;
  matchedOptionLabel?: string;
  fromNodeId?: string | null;
  nextNodeId?: string | null;
  isJump?: boolean;
  timestampIso: string;
}

export interface FlowTriggerEvaluation {
  nodeId: 'trigger';
  status: 'matched' | 'not_matched' | 'resumed' | 'bypassed';
  triggerType: CrmFlowTriggerType;
  reason: string;
  matchedKeyword?: string;
  flowPausedWarning?: boolean;
}

export interface FlowSimulationTurnResult {
  matched: boolean;
  triggerEvaluation: FlowTriggerEvaluation;
  hops: FlowTraceHop[];
  evaluation: FlowEvaluationResult;
  /** Unique ordered node IDs touched in this turn (including 'trigger' when evaluated). */
  touchedNodeIds: string[];
  /** Pairs of [fromNodeId, toNodeId] edges traversed in this turn. */
  traversedEdges: Array<[string, string]>;
  /** Menu option IDs chosen in this turn. */
  matchedOptionIds: string[];
}

export interface VisualNodeRuntimeState {
  status: FlowNodeVisualStatus;
  visitOrder?: number;
  lastDecisionLabel?: string;
  lastDetail?: string;
  matchedOptionId?: string;
  isCurrentFocus: boolean;
}

export interface SimulationSummaryMetrics {
  totalStepCount: number;
  visitedStepCount: number;
  coveragePercent: number;
  currentStatusLabel: string;
  waitingNodeTitle?: string;
  lastStageId?: string;
  collectedCount: number;
  handoffDepartment?: string;
}

function findMatchedKeyword(
  messageText: string,
  flow: CrmLeadFlow,
): { matched: boolean; matchedKeyword?: string; reason: string } {
  const normMsg = normalizeKeywordText(messageText);
  const cleanKeywords = (flow.triggerKeywords || [])
    .map((raw) => ({ raw: raw.trim(), norm: normalizeKeywordText(raw) }))
    .filter((k) => Boolean(k.norm));

  if (cleanKeywords.length === 0) {
    return {
      matched: false,
      reason: 'Nenhuma palavra-chave configurada no gatilho deste fluxo.',
    };
  }

  if (flow.matchMode === 'exact') {
    const exact = cleanKeywords.find((k) => normMsg === k.norm);
    if (exact) {
      return {
        matched: true,
        matchedKeyword: exact.raw,
        reason: `Correspondência exata com a palavra-chave "${exact.raw}".`,
      };
    }
    return {
      matched: false,
      reason: `Mensagem não corresponde exatamente a nenhuma palavra-chave (${cleanKeywords.map((k) => k.raw).join(', ')}).`,
    };
  }

  if (flow.matchMode === 'all') {
    const missing = cleanKeywords.filter((k) => !normMsg.includes(k.norm));
    if (missing.length === 0) {
      return {
        matched: true,
        matchedKeyword: cleanKeywords.map((k) => k.raw).join(' + '),
        reason: `Todas as palavras-chave encontradas (${cleanKeywords.map((k) => k.raw).join(', ')}).`,
      };
    }
    return {
      matched: false,
      reason: `Faltou conter: ${missing.map((k) => `"${k.raw}"`).join(', ')}.`,
    };
  }

  // 'any'
  const found = cleanKeywords.find((k) => normMsg.includes(k.norm));
  if (found) {
    return {
      matched: true,
      matchedKeyword: found.raw,
      reason: `Palavra-chave "${found.raw}" detectada na mensagem.`,
    };
  }

  return {
    matched: false,
    reason: `Nenhuma palavra-chave encontrada (esperado: ${cleanKeywords.map((k) => `"${k.raw}"`).join(', ')}).`,
  };
}

function evaluateTriggerForSimulation(params: {
  messageText: string;
  flow: CrmLeadFlow;
  existingSession?: CrmFlowSessionState | null;
  nowDate: Date;
  respectTriggerRules: boolean;
}): FlowTriggerEvaluation {
  const { messageText, flow, existingSession, nowDate, respectTriggerRules } = params;
  const flowPausedWarning = !flow.enabled;

  if (existingSession && existingSession.flowId === flow.id) {
    const waitingStep = flow.steps.find((s) => s.id === existingSession.currentStepId);
    return {
      nodeId: 'trigger',
      status: 'resumed',
      triggerType: flow.triggerType,
      reason: waitingStep
        ? `Sessão em andamento retomada diretamente em "${waitingStep.title}".`
        : 'Sessão em andamento retomada.',
      flowPausedWarning,
    };
  }

  if (!respectTriggerRules) {
    return {
      nodeId: 'trigger',
      status: 'bypassed',
      triggerType: flow.triggerType,
      reason: 'Gatilho ignorado no modo de teste livre (entrada direta na 1ª etapa).',
      flowPausedWarning,
    };
  }

  if (flow.triggerType === 'qualquer_mensagem') {
    return {
      nodeId: 'trigger',
      status: 'matched',
      triggerType: flow.triggerType,
      reason: 'Gatilho "Qualquer mensagem recebida" aprovado automaticamente.',
      flowPausedWarning,
    };
  }

  if (flow.triggerType === 'fora_horario') {
    const outside = isOutsideBusinessHours(nowDate);
    const hourStr = `${String(nowDate.getHours()).padStart(2, '0')}:${String(nowDate.getMinutes()).padStart(2, '0')}`;
    if (outside) {
      return {
        nodeId: 'trigger',
        status: 'matched',
        triggerType: flow.triggerType,
        reason: `Horário simulado (${hourStr}) está fora do expediente comercial (08h–18h).`,
        flowPausedWarning,
      };
    }
    return {
      nodeId: 'trigger',
      status: 'not_matched',
      triggerType: flow.triggerType,
      reason: `Horário simulado (${hourStr}) está dentro do expediente comercial. Mude para "Fora do Horário" para disparar.`,
      flowPausedWarning,
    };
  }

  // 'palavras_chave'
  const kwRes = findMatchedKeyword(messageText, flow);
  return {
    nodeId: 'trigger',
    status: kwRes.matched ? 'matched' : 'not_matched',
    triggerType: flow.triggerType,
    reason: kwRes.reason,
    matchedKeyword: kwRes.matchedKeyword,
    flowPausedWarning,
  };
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

/**
 * Pure deterministic Flow Simulation engine that wraps the core flow state machine
 * and emits an ordered node-by-node execution trace for real-time path highlighting.
 */
export function simulateFlowTurn(params: {
  messageText: string;
  flow: CrmLeadFlow;
  existingSession?: CrmFlowSessionState | null;
  contactName: string;
  businessName: string;
  nicheLabel?: string;
  nowIso?: string;
  turnNumber?: number;
  respectTriggerRules?: boolean;
  stageNameLookup?: (stageId: string) => string;
}): FlowSimulationTurnResult {
  const {
    messageText,
    flow,
    existingSession,
    contactName,
    businessName,
    nicheLabel,
    turnNumber = 1,
    respectTriggerRules = true,
    stageNameLookup = (id) => id,
  } = params;

  const nowIso = params.nowIso || new Date().toISOString();
  const nowDate = new Date(nowIso);
  const trimmed = messageText.trim();

  const triggerEvaluation = evaluateTriggerForSimulation({
    messageText: trimmed,
    flow,
    existingSession,
    nowDate,
    respectTriggerRules,
  });

  // If trigger did not match on a fresh turn, return a clean blocked trace on the Trigger node
  if (!trimmed || triggerEvaluation.status === 'not_matched' || flow.steps.length === 0) {
    const blockedHop: FlowTraceHop = {
      hopIndex: 0,
      turnNumber,
      nodeId: 'trigger',
      nodeType: 'trigger',
      nodeTitle: 'Gatilho de Entrada',
      status: 'blocked',
      decisionLabel: 'Fluxo não disparado no gatilho',
      detail:
        flow.steps.length === 0
          ? 'Este fluxo ainda não possui etapas cadastradas.'
          : triggerEvaluation.reason,
      fromNodeId: null,
      nextNodeId: null,
      timestampIso: nowIso,
    };

    return {
      matched: false,
      triggerEvaluation,
      hops: [blockedHop],
      evaluation: {
        matched: false,
        flow,
        replies: [],
        nextSession: existingSession || null,
        visitedStepIds: [],
        collectedUpdates: {},
        handoffTriggered: false,
        crmActionsSummary: [],
        qualified: false,
      },
      touchedNodeIds: ['trigger'],
      traversedEdges: [],
      matchedOptionIds: [],
    };
  }

  // Run the core deterministic state machine (using a simulated enabled copy so drafts can be tested)
  const simFlow: CrmLeadFlow = { ...flow, enabled: true };
  const evaluation = evaluateIncomingMessageWithFlows({
    messageText: trimmed,
    flows: [simFlow],
    existingSession,
    contactName,
    businessName,
    nicheLabel,
    nowIso,
    forcedFlowId: simFlow.id,
  });

  const hops: FlowTraceHop[] = [];
  const traversedEdges: Array<[string, string]> = [];
  const matchedOptionIds: string[] = [];
  const collectedSnapshot: Record<string, string> = {
    ...(existingSession?.collectedData || {}),
    ...evaluation.collectedUpdates,
  };

  let prevNodeId: string | null = null;
  let startCursor: CrmFlowStep | null = null;

  // Step 0: Starting fresh vs resuming an existing waiting session
  if (!existingSession || existingSession.flowId !== flow.id) {
    const firstStep = flow.steps[0] || null;
    const triggerDetailParts = [triggerEvaluation.reason];
    if (flow.autoCreateDeal && flow.initialStageId) {
      triggerDetailParts.push(
        `Card inicial no Kanban: ${stageNameLookup(flow.initialStageId)}.`,
      );
    }

    hops.push({
      hopIndex: hops.length,
      turnNumber,
      nodeId: 'trigger',
      nodeType: 'trigger',
      nodeTitle: 'Gatilho de Entrada',
      status: 'passed',
      decisionLabel:
        triggerEvaluation.status === 'bypassed'
          ? 'Entrada direta (teste livre)'
          : 'Gatilho aprovado',
      detail: triggerDetailParts.join(' '),
      fromNodeId: null,
      nextNodeId: firstStep?.id || null,
      timestampIso: nowIso,
    });

    prevNodeId = 'trigger';
    startCursor = firstStep;
  } else {
    const waitingStep = flow.steps.find((s) => s.id === existingSession.currentStepId) || null;
    if (waitingStep && existingSession.waitingFor === 'menu') {
      const chosen = matchMenuOption(trimmed, waitingStep.options);
      if (!chosen) {
        const validKeys = (waitingStep.options || []).map((o) => o.key).join(', ');
        hops.push({
          hopIndex: hops.length,
          turnNumber,
          nodeId: waitingStep.id,
          nodeType: waitingStep.type,
          nodeTitle: waitingStep.title,
          status: 'waiting',
          decisionLabel: 'Opção não reconhecida · aguardando nova escolha',
          detail: `Mensagem "${trimmed}" não corresponde às opções (${validKeys || '1, 2, 3'}).`,
          fromNodeId: null,
          nextNodeId: null,
          timestampIso: nowIso,
        });
        startCursor = null;
      } else {
        matchedOptionIds.push(chosen.id);
        const targetStep = chosen.nextStepId
          ? flow.steps.find((s) => s.id === chosen.nextStepId) || null
          : chosen.handoffToHuman
            ? null
            : getSequentialNextStep(flow, waitingStep);

        const waitingIdx = flow.steps.findIndex((s) => s.id === waitingStep.id);
        const targetIdx = targetStep
          ? flow.steps.findIndex((s) => s.id === targetStep.id)
          : -1;
        const isJump = Boolean(chosen.nextStepId && targetIdx !== waitingIdx + 1);

        const detailParts: string[] = [];
        if (chosen.replyText?.trim()) {
          detailParts.push(
            interpolateFlowText(chosen.replyText, {
              contactName,
              businessName,
              nicheLabel,
              collectedData: collectedSnapshot,
            }),
          );
        }
        if (chosen.targetStageId) {
          detailParts.push(`Kanban → ${stageNameLookup(chosen.targetStageId)}.`);
        }

        hops.push({
          hopIndex: hops.length,
          turnNumber,
          nodeId: waitingStep.id,
          nodeType: waitingStep.type,
          nodeTitle: waitingStep.title,
          status: chosen.handoffToHuman && !chosen.nextStepId ? 'handoff' : 'passed',
          decisionLabel: `Ramo escolhido: ${chosen.key} · ${chosen.label}`,
          detail: detailParts.join(' '),
          matchedOptionId: chosen.id,
          matchedOptionKey: chosen.key,
          matchedOptionLabel: chosen.label,
          fromNodeId: null,
          nextNodeId: targetStep?.id || null,
          isJump,
          timestampIso: nowIso,
        });

        prevNodeId = waitingStep.id;
        startCursor = targetStep;
      }
    } else if (waitingStep && existingSession.waitingFor === 'input') {
      const nextStep = getSequentialNextStep(flow, waitingStep);
      const fieldLabel = waitingStep.collectFieldLabel || waitingStep.collectFieldKey || 'Dado';
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: waitingStep.id,
        nodeType: waitingStep.type,
        nodeTitle: waitingStep.title,
        status: 'passed',
        decisionLabel: `Dado salvo (${fieldLabel})`,
        detail: `Resposta capturada: "${trimmed}".`,
        fromNodeId: null,
        nextNodeId: nextStep?.id || null,
        timestampIso: nowIso,
      });

      prevNodeId = waitingStep.id;
      startCursor = nextStep;
    }
  }

function isNonAdjacentJump(
  flow: CrmLeadFlow,
  fromStepId: string,
  toStepId: string | null | undefined,
): boolean {
  if (!toStepId) return false;
  const fromIdx = flow.steps.findIndex((s) => s.id === fromStepId);
  const toIdx = flow.steps.findIndex((s) => s.id === toStepId);
  if (fromIdx < 0 || toIdx < 0) return false;
  return toIdx !== fromIdx + 1;
}

  // Trace consecutive automatic steps identically to evaluateIncomingMessageWithFlows
  let cursor: CrmFlowStep | null = startCursor;
  let guard = 0;

  while (cursor && guard < 10) {
    guard += 1;
    if (prevNodeId) {
      traversedEdges.push([prevNodeId, cursor.id]);
    }

    const stepMeta = getFlowStepTypeMeta(cursor.type);

    if (cursor.type === 'mensagem') {
      const nextStep = getSequentialNextStep(flow, cursor);
      const rendered = cursor.message
        ? interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: collectedSnapshot,
          })
        : '';
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: nextStep ? 'passed' : 'completed',
        decisionLabel: 'Mensagem enviada ao lead',
        detail: rendered || stepMeta.shortLabel,
        fromNodeId: prevNodeId,
        nextNodeId: nextStep?.id || null,
        isJump: isNonAdjacentJump(flow, cursor.id, nextStep?.id),
        timestampIso: nowIso,
      });
      prevNodeId = cursor.id;
      cursor = nextStep;
      continue;
    }

    if (cursor.type === 'menu_opcoes') {
      const rendered = cursor.message
        ? interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: collectedSnapshot,
          })
        : (cursor.options || []).map((o) => `${o.key} - ${o.label}`).join('\n');
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: 'waiting',
        decisionLabel: 'Menu enviado · aguardando escolha do lead',
        detail: rendered,
        fromNodeId: prevNodeId,
        nextNodeId: null,
        timestampIso: nowIso,
      });
      break;
    }

    if (cursor.type === 'coleta_dados') {
      const rendered = cursor.message
        ? interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: collectedSnapshot,
          })
        : '';
      const fieldLabel = cursor.collectFieldLabel || cursor.collectFieldKey || 'Informação';
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: 'waiting',
        decisionLabel: `Aguardando resposta (${fieldLabel})`,
        detail: rendered,
        fromNodeId: prevNodeId,
        nextNodeId: null,
        timestampIso: nowIso,
      });
      break;
    }

    if (cursor.type === 'condicao') {
      const condRes = evaluateFlowStepCondition(cursor, trimmed, collectedSnapshot);
      const targetId = condRes.matched
        ? cursor.trueNextStepId || cursor.nextStepId
        : cursor.falseNextStepId;
      const nextStep = targetId
        ? flow.steps.find((s) => s.id === targetId) || null
        : condRes.matched
          ? getSequentialNextStep(flow, cursor)
          : null;
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: nextStep ? 'passed' : 'completed',
        decisionLabel: condRes.matched
          ? 'Condição verdadeira · seguindo ramo SIM'
          : 'Condição falsa · seguindo ramo NÃO',
        detail: condRes.reason,
        fromNodeId: prevNodeId,
        nextNodeId: nextStep?.id || null,
        isJump: isNonAdjacentJump(flow, cursor.id, nextStep?.id),
        timestampIso: nowIso,
      });
      prevNodeId = cursor.id;
      cursor = nextStep;
      continue;
    }

    if (cursor.type === 'midia') {
      const nextStep = getSequentialNextStep(flow, cursor);
      const mediaKind = (cursor.mediaType || 'catalogo').toUpperCase();
      const renderedCaption = cursor.mediaCaption || cursor.message
        ? interpolateFlowText(cursor.mediaCaption || cursor.message || '', {
            contactName,
            businessName,
            nicheLabel,
            collectedData: collectedSnapshot,
          })
        : '';
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: nextStep ? 'passed' : 'completed',
        decisionLabel: `Mídia enviada (${mediaKind})`,
        detail: renderedCaption || cursor.mediaFileName || cursor.mediaUrl || stepMeta.shortLabel,
        fromNodeId: prevNodeId,
        nextNodeId: nextStep?.id || null,
        isJump: isNonAdjacentJump(flow, cursor.id, nextStep?.id),
        timestampIso: nowIso,
      });
      prevNodeId = cursor.id;
      cursor = nextStep;
      continue;
    }

    if (cursor.type === 'temporizador') {
      const nextStep = getSequentialNextStep(flow, cursor);
      const delaySec = cursor.delaySeconds ?? 4;
      const waitMin = cursor.waitTimeoutMinutes ?? 0;
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: nextStep ? 'passed' : 'completed',
        decisionLabel: `Pausa humanizada (${delaySec}s)`,
        detail:
          waitMin > 0
            ? `Intervalo de ${delaySec}s antes do envio · timeout de espera: ${waitMin} min.`
            : `Intervalo natural de ${delaySec}s simulando digitação humana.`,
        fromNodeId: prevNodeId,
        nextNodeId: nextStep?.id || null,
        isJump: isNonAdjacentJump(flow, cursor.id, nextStep?.id),
        timestampIso: nowIso,
      });
      prevNodeId = cursor.id;
      cursor = nextStep;
      continue;
    }

    if (cursor.type === 'acao_crm') {
      const nextStep = getSequentialNextStep(flow, cursor);
      const stageName = cursor.targetStageId
        ? stageNameLookup(cursor.targetStageId)
        : 'Etapa Kanban';
      const detailParts = [`Negócio movido para "${stageName}"`];
      if (cursor.dealPriority) detailParts.push(`Prioridade ${cursor.dealPriority}`);
      if (cursor.serviceTag) detailParts.push(`Tag: ${cursor.serviceTag}`);

      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: nextStep ? 'passed' : 'completed',
        decisionLabel: `Kanban atualizado → ${stageName}`,
        detail: detailParts.join(' · '),
        fromNodeId: prevNodeId,
        nextNodeId: nextStep?.id || null,
        isJump: isNonAdjacentJump(flow, cursor.id, nextStep?.id),
        timestampIso: nowIso,
      });
      prevNodeId = cursor.id;
      cursor = nextStep;
      continue;
    }

    if (cursor.type === 'resposta_ia') {
      const afterAi = getSequentialNextStep(flow, cursor);
      const detail =
        cursor.aiPromptGuidance ||
        'Resposta contextualizada pela persona e instruções da IA.';
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: 'ai_pending',
        decisionLabel: 'IA Gemini acionada para responder o lead',
        detail,
        fromNodeId: prevNodeId,
        nextNodeId: afterAi?.type === 'transferir_humano' ? afterAi.id : null,
        isJump:
          afterAi?.type === 'transferir_humano'
            ? isNonAdjacentJump(flow, cursor.id, afterAi.id)
            : false,
        timestampIso: nowIso,
      });

      if (afterAi && afterAi.type === 'transferir_humano') {
        traversedEdges.push([cursor.id, afterAi.id]);
        hops.push({
          hopIndex: hops.length,
          turnNumber,
          nodeId: afterAi.id,
          nodeType: afterAi.type,
          nodeTitle: afterAi.title,
          status: 'handoff',
          decisionLabel: `Escalonado para ${afterAi.handoffDepartment || 'Equipe Humana'}`,
          detail: 'Atendimento pronto para continuidade humana após resposta da IA.',
          fromNodeId: cursor.id,
          nextNodeId: null,
          timestampIso: nowIso,
        });
      }
      break;
    }

    if (cursor.type === 'transferir_humano') {
      const dept = cursor.handoffDepartment || 'Equipe Humana';
      const rendered = cursor.message
        ? interpolateFlowText(cursor.message, {
            contactName,
            businessName,
            nicheLabel,
            collectedData: collectedSnapshot,
          })
        : '';
      hops.push({
        hopIndex: hops.length,
        turnNumber,
        nodeId: cursor.id,
        nodeType: cursor.type,
        nodeTitle: cursor.title,
        status: 'handoff',
        decisionLabel: `Transferido para ${dept}`,
        detail: rendered || `Lead encaminhado para ${dept}.`,
        fromNodeId: prevNodeId,
        nextNodeId: null,
        timestampIso: nowIso,
      });
      break;
    }

    break;
  }

  const touchedNodeIds = Array.from(new Set(hops.map((h) => h.nodeId)));

  return {
    matched: evaluation.matched,
    triggerEvaluation,
    hops,
    evaluation,
    touchedNodeIds,
    traversedEdges,
    matchedOptionIds,
  };
}

/**
 * Pure helper computing the exact visual status of every node ('trigger' + every step)
 * given the accumulated trace hops revealed so far and whether playback is mid-flight.
 */
export function computeVisualNodeStates(params: {
  flow: CrmLeadFlow;
  revealedHops: FlowTraceHop[];
  isAnimatingPlayback: boolean;
  activeSession: CrmFlowSessionState | null;
}): Record<string, VisualNodeRuntimeState> {
  const { flow, revealedHops, isAnimatingPlayback, activeSession } = params;
  const result: Record<string, VisualNodeRuntimeState> = {};

  // Initialize trigger + all flow steps to idle
  result['trigger'] = { status: 'idle', isCurrentFocus: false };
  for (const step of flow.steps) {
    result[step.id] = { status: 'idle', isCurrentFocus: false };
  }

  if (revealedHops.length === 0) {
    return result;
  }

  let orderCounter = 0;
  const lastHop = revealedHops[revealedHops.length - 1];

  for (let i = 0; i < revealedHops.length; i += 1) {
    const hop = revealedHops[i];
    const isLatestHop = i === revealedHops.length - 1;
    const prev = result[hop.nodeId] || { status: 'idle', isCurrentFocus: false };
    const visitOrder = prev.visitOrder ?? ++orderCounter;

    let status: FlowNodeVisualStatus = 'visited';
    if (isLatestHop && isAnimatingPlayback) {
      status = hop.status === 'blocked' ? 'blocked' : 'active';
    } else if (hop.status === 'blocked') {
      status = 'blocked';
    } else if (hop.status === 'waiting') {
      // Only keep 'waiting' if this node is still the current waiting step (or no later hop passed it)
      status =
        activeSession && activeSession.currentStepId === hop.nodeId
          ? 'waiting'
          : isLatestHop
            ? 'waiting'
            : 'visited';
    } else if (hop.status === 'handoff') {
      status = 'handoff';
    } else if (hop.status === 'ai_pending') {
      status = 'ai_pending';
    } else {
      status = 'visited';
    }

    result[hop.nodeId] = {
      status,
      visitOrder,
      lastDecisionLabel: hop.decisionLabel,
      lastDetail: hop.detail,
      matchedOptionId: hop.matchedOptionId || prev.matchedOptionId,
      isCurrentFocus: isLatestHop && hop.nodeId === lastHop.nodeId,
    };
  }

  return result;
}

/**
 * Computes clean summary telemetry for the Simulation mode header & CRM impact sidebar.
 */
export function buildSimulationSummaryMetrics(params: {
  flow: CrmLeadFlow;
  revealedHops: FlowTraceHop[];
  activeSession: CrmFlowSessionState | null;
  collectedData: Record<string, string>;
  lastStageId?: string;
  handoffDepartment?: string;
  isAnimatingPlayback: boolean;
}): SimulationSummaryMetrics {
  const {
    flow,
    revealedHops,
    activeSession,
    collectedData,
    lastStageId,
    handoffDepartment,
    isAnimatingPlayback,
  } = params;

  const totalStepCount = flow.steps.length;
  const visitedSteps = new Set(
    revealedHops.filter((h) => h.nodeId !== 'trigger').map((h) => h.nodeId),
  );
  const visitedStepCount = visitedSteps.size;
  const coveragePercent =
    totalStepCount > 0 ? Math.round((visitedStepCount / totalStepCount) * 100) : 0;

  const lastHop = revealedHops[revealedHops.length - 1];
  let currentStatusLabel = 'Pronto para testar';
  let waitingNodeTitle: string | undefined;

  if (isAnimatingPlayback && lastHop) {
    currentStatusLabel = `Percorrendo: ${lastHop.nodeTitle}`;
  } else if (lastHop?.status === 'blocked') {
    currentStatusLabel = 'Bloqueado no gatilho de entrada';
  } else if (activeSession?.waitingFor === 'menu') {
    const step = flow.steps.find((s) => s.id === activeSession.currentStepId);
    waitingNodeTitle = step?.title;
    currentStatusLabel = 'Aguardando escolha no menu';
  } else if (activeSession?.waitingFor === 'input') {
    const step = flow.steps.find((s) => s.id === activeSession.currentStepId);
    waitingNodeTitle = step?.title;
    currentStatusLabel = 'Aguardando resposta do lead';
  } else if (handoffDepartment) {
    currentStatusLabel = `Transferido · ${handoffDepartment}`;
  } else if (revealedHops.length > 0) {
    currentStatusLabel = 'Caminho finalizado';
  }

  return {
    totalStepCount,
    visitedStepCount,
    coveragePercent,
    currentStatusLabel,
    waitingNodeTitle,
    lastStageId,
    collectedCount: Object.keys(collectedData).length,
    handoffDepartment,
  };
}
