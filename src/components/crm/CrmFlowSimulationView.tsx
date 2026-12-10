import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  Bot,
  CheckCircle2,
  ClipboardList,
  Clock,
  CornerDownRight,
  GitBranch,
  Headphones,
  Image as ImageIcon,
  KanbanSquare,
  ListOrdered,
  Loader2,
  MessageSquare,
  Play,
  RotateCcw,
  Send,
  Sliders,
  Timer,
  Zap,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmFlowSessionState,
  CrmFlowStepType,
  CrmFlowTriggerType,
  CrmLeadFlow,
} from '../../types/crmApex';
import { getFlowStepTypeMeta } from '../../utils/crmFlowEngine';
import {
  buildSimulationSummaryMetrics,
  computeVisualNodeStates,
  simulateFlowTurn,
  type FlowNodeVisualStatus,
  type FlowTraceHop,
} from '../../utils/crmFlowSimulator';
import {
  compileAgentKnowledgeContext,
  compileAgentSystemPrompt,
  getTonePresetMeta,
} from '../../utils/crmApexEngine';
import { normalizeAiGenerationParams } from '../../utils/crmAiParams';
import {
  compileDynamicSystemInstructions,
  normalizeAiSystemInstructions,
} from '../../utils/crmSystemInstructions';
import { getNichePreset } from '../../utils/crmNiches';
import { uid } from '../../utils/format';

export interface CrmFlowSimulationViewProps {
  crmState: CrmApexState;
  flows: CrmLeadFlow[];
  selectedFlow: CrmLeadFlow | null;
  businessName: string;
  onSelectFlow: (flowId: string) => void;
  onEditFlowStep: (stepId?: string) => void;
}

interface SimChatMessage {
  id: string;
  sender: 'lead' | 'bot' | 'crm' | 'blocked';
  text: string;
  meta?: string;
}

type PlaybackSpeed = 'normal' | 'slow' | 'instant';
type SimulatedClockMode = 'business' | 'after_hours';

const SPEED_DELAY_MS: Record<PlaybackSpeed, number> = {
  instant: 0,
  normal: 380,
  slow: 780,
};

const STEP_ICONS: Record<
  CrmFlowStepType,
  React.FC<{ className?: string; style?: React.CSSProperties }>
> = {
  mensagem: MessageSquare,
  menu_opcoes: ListOrdered,
  coleta_dados: ClipboardList,
  condicao: GitBranch,
  midia: ImageIcon,
  temporizador: Timer,
  resposta_ia: Bot,
  acao_crm: KanbanSquare,
  transferir_humano: Headphones,
};

const TRIGGER_LABELS: Record<CrmFlowTriggerType, string> = {
  qualquer_mensagem: 'Qualquer mensagem recebida',
  palavras_chave: 'Palavras-chave específicas',
  fora_horario: 'Fora do horário comercial',
};

function buildSimulatedNowIso(clockMode: SimulatedClockMode): string {
  // Deterministic weekday timestamp in local time (Friday 14:00 vs Friday 21:30)
  const date =
    clockMode === 'business'
      ? new Date(2026, 10, 27, 14, 0, 0)
      : new Date(2026, 10, 27, 21, 30, 0);
  return date.toISOString();
}

function getNodeStatusDisplay(
  status: FlowNodeVisualStatus,
  visitOrder?: number,
): {
  label: string;
  textClass: string;
  borderClass: string;
  bgClass: string;
} {
  switch (status) {
    case 'active':
      return {
        label: 'Executando agora',
        textClass: 'text-teal-700 dark:text-teal-300',
        borderClass: 'border-teal-500 dark:border-teal-400 shadow-[0_0_0_2px_rgba(16,185,129,0.28)]',
        bgClass: 'bg-teal-50/80 dark:bg-[#0D282C]',
      };
    case 'waiting':
      return {
        label: 'Aguardando resposta do lead',
        textClass: 'text-sky-700 dark:text-sky-300',
        borderClass: 'border-sky-400 dark:border-sky-400 shadow-[0_0_0_2px_rgba(56,189,248,0.26)]',
        bgClass: 'bg-slate-100/90 dark:bg-[#111F36]',
      };
    case 'visited':
      return {
        label: visitOrder ? `Percorrido · #${visitOrder}` : 'Percorrido',
        textClass: 'text-teal-600 dark:text-teal-400',
        borderClass: 'border-[#10B981]/70',
        bgClass: 'bg-teal-50/80 dark:bg-[#0D282C]',
      };
    case 'handoff':
      return {
        label: visitOrder ? `Transferido · #${visitOrder}` : 'Transferido',
        textClass: 'text-teal-700 dark:text-teal-300',
        borderClass: 'border-[#34D399] shadow-[0_0_0_1px_rgba(52,211,153,0.3)]',
        bgClass: 'bg-teal-50/80 dark:bg-[#0D282C]',
      };
    case 'ai_pending':
      return {
        label: visitOrder ? `IA Acionada · #${visitOrder}` : 'IA Acionada',
        textClass: 'text-teal-700 dark:text-teal-300',
        borderClass: 'border-[#10B981]/80',
        bgClass: 'bg-teal-50/80 dark:bg-[#0D282C]',
      };
    case 'blocked':
      return {
        label: 'Bloqueado no gatilho',
        textClass: 'text-[#FCD34D]',
        borderClass: 'border-[#F59E0B]/80 shadow-[0_0_0_2px_rgba(245,158,11,0.2)]',
        bgClass: 'bg-amber-50 dark:bg-[#241B0D]',
      };
    case 'idle':
    default:
      return {
        label: 'Não percorrido',
        textClass: 'text-slate-500 dark:text-slate-400',
        borderClass: 'border-slate-200 dark:border-slate-800',
        bgClass: 'bg-slate-50 dark:bg-[#0E1729]',
      };
  }
}

export const CrmFlowSimulationView: React.FC<CrmFlowSimulationViewProps> = ({
  crmState,
  flows,
  selectedFlow,
  businessName,
  onSelectFlow,
  onEditFlowStep,
}) => {
  const [leadName, setLeadName] = useState('Carla Mendes');
  const [messageInput, setMessageInput] = useState('');
  const [clockMode, setClockMode] = useState<SimulatedClockMode>('business');
  const [respectTriggerRules, setRespectTriggerRules] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>('normal');

  const [session, setSession] = useState<CrmFlowSessionState | null>(null);
  const [turnCounter, setTurnCounter] = useState(0);
  const [revealedHops, setRevealedHops] = useState<FlowTraceHop[]>([]);
  const [traversedEdgeKeys, setTraversedEdgeKeys] = useState<string[]>([]);
  const [activeEdgeKey, setActiveEdgeKey] = useState<string | null>(null);
  const [isAnimating, setIsAnimating] = useState(false);
  const [collectedData, setCollectedData] = useState<Record<string, string>>({});
  const [lastStageId, setLastStageId] = useState<string | undefined>(undefined);
  const [handoffDepartment, setHandoffDepartment] = useState<string | undefined>(undefined);
  const [chatEntries, setChatEntries] = useState<SimChatMessage[]>([]);
  const [aiLoading, setAiLoading] = useState(false);

  const timersRef = useRef<number[]>([]);
  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const traceListRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const clearScheduledTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearScheduledTimers();
  }, []);

  // Reset simulation cleanly whenever the selected flow changes
  useEffect(() => {
    clearScheduledTimers();
    setSession(null);
    setTurnCounter(0);
    setRevealedHops([]);
    setTraversedEdgeKeys([]);
    setActiveEdgeKey(null);
    setIsAnimating(false);
    setCollectedData({});
    setLastStageId(undefined);
    setHandoffDepartment(undefined);
    setChatEntries([]);
    setAiLoading(false);
    setMessageInput('');
    if (selectedFlow?.triggerType === 'fora_horario') {
      setClockMode('after_hours');
    } else {
      setClockMode('business');
    }
  }, [selectedFlow?.id]);

  useEffect(() => {
    if (transcriptRef.current) {
      transcriptRef.current.scrollTop = transcriptRef.current.scrollHeight;
    }
  }, [chatEntries, aiLoading]);

  useEffect(() => {
    if (traceListRef.current) {
      traceListRef.current.scrollTop = traceListRef.current.scrollHeight;
    }
  }, [revealedHops]);

  const stagesById = useMemo(
    () => new Map(crmState.stages.map((s) => [s.id, s])),
    [crmState.stages],
  );

  const flowNiche = useMemo(
    () => getNichePreset(selectedFlow?.nicheId || crmState.businessProfile?.nicheId || 'contabilidade'),
    [selectedFlow?.nicheId, crmState.businessProfile?.nicheId],
  );

  const visualStates = useMemo(() => {
    if (!selectedFlow) return {};
    return computeVisualNodeStates({
      flow: selectedFlow,
      revealedHops,
      isAnimatingPlayback: isAnimating,
      activeSession: session,
    });
  }, [selectedFlow, revealedHops, isAnimating, session]);

  const summary = useMemo(() => {
    if (!selectedFlow) return null;
    return buildSimulationSummaryMetrics({
      flow: selectedFlow,
      revealedHops,
      activeSession: session,
      collectedData,
      lastStageId,
      handoffDepartment,
      isAnimatingPlayback: isAnimating,
    });
  }, [
    selectedFlow,
    revealedHops,
    session,
    collectedData,
    lastStageId,
    handoffDepartment,
    isAnimating,
  ]);

  // Index jump sources so target nodes can display an explicit jump indicator when an intermediate node was skipped
  const jumpIntoNodeMap = useMemo(() => {
    const map = new Map<string, { fromTitle: string; decisionLabel: string }>();
    for (const hop of revealedHops) {
      if (hop.isJump && hop.nextNodeId) {
        map.set(hop.nextNodeId, {
          fromTitle: hop.nodeTitle,
          decisionLabel: hop.decisionLabel,
        });
      }
    }
    return map;
  }, [revealedHops]);

  const activeWaitingMenuStep = useMemo(() => {
    if (!selectedFlow || !session || session.waitingFor !== 'menu') return null;
    return selectedFlow.steps.find((s) => s.id === session.currentStepId) || null;
  }, [selectedFlow, session]);

  const activeWaitingInputStep = useMemo(() => {
    if (!selectedFlow || !session || session.waitingFor !== 'input') return null;
    return selectedFlow.steps.find((s) => s.id === session.currentStepId) || null;
  }, [selectedFlow, session]);

  const handleReset = () => {
    clearScheduledTimers();
    setSession(null);
    setTurnCounter(0);
    setRevealedHops([]);
    setTraversedEdgeKeys([]);
    setActiveEdgeKey(null);
    setIsAnimating(false);
    setCollectedData({});
    setLastStageId(undefined);
    setHandoffDepartment(undefined);
    setChatEntries([]);
    setAiLoading(false);
    setMessageInput('');
  };

  const invokeSimulatedAiStep = async (
    flow: CrmLeadFlow,
    guidance: string,
    stepTitle: string,
    userText: string,
  ) => {
    const agent =
      crmState.aiAgents.find((a) => a.id === flow.agentId) || crmState.aiAgents[0];
    if (!agent) return;
    setAiLoading(true);
    try {
      const sysInstr = normalizeAiSystemInstructions(crmState.aiSystemInstructions);
      const aiParams = normalizeAiGenerationParams(agent);
      const toneMeta = getTonePresetMeta(
        sysInstr.enabled ? sysInstr.toneOfVoice : agent.toneOfVoice,
      );
      const dynamicBlock = compileDynamicSystemInstructions(sysInstr);
      const combinedPrompt = [
        dynamicBlock,
        compileAgentSystemPrompt(agent),
        `[ORIENTAÇÃO DA ETAPA DO FLUXO: ${stepTitle}]\n${guidance}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await fetch('/api/crm-apex/copilot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          action: 'auto_reply',
          contactName: leadName || 'Lead Teste',
          companyName: businessName,
          messages: [
            {
              sender: 'cliente',
              senderName: leadName || 'Lead Teste',
              body: userText,
              createdAtIso: new Date().toISOString(),
            },
          ],
          agentPrompt: combinedPrompt,
          toneOfVoice: `${toneMeta.label} — ${toneMeta.directive}`,
          toneInstructions: sysInstr.toneInstructions || agent.toneInstructions || '',
          knowledgeBase: compileAgentKnowledgeContext(agent),
          model: agent.model,
          temperature: aiParams.temperature,
          maxOutputTokens: aiParams.maxOutputTokens,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; output?: string };
      if (res.ok && data.ok && data.output) {
        setChatEntries((prev) => [
          ...prev,
          {
            id: `sim-ai-${uid()}`,
            sender: 'bot',
            text: data.output!.trim(),
            meta: `IA Gemini · ${agent.name}`,
          },
        ]);
      } else {
        setChatEntries((prev) => [
          ...prev,
          {
            id: `sim-ai-fallback-${uid()}`,
            sender: 'bot',
            text: `Olá ${(leadName || 'Lead').split(' ')[0]}! Recebi sua mensagem sobre "${userText}". Nossa equipe da ${businessName} já está pronta para te ajudar.`,
            meta: `Simulação IA (${agent.name})`,
          },
        ]);
      }
    } catch {
      setChatEntries((prev) => [
        ...prev,
        {
          id: `sim-ai-err-${uid()}`,
          sender: 'bot',
          text: `Olá ${(leadName || 'Lead').split(' ')[0]}! Obrigado pelas informações. Vamos dar sequência ao seu atendimento na ${businessName}.`,
          meta: 'Resposta simulada IA',
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  const handleSendTestMessage = (
    overrideText?: string,
    overrideOptions?: {
      clockMode?: SimulatedClockMode;
      respectTriggerRules?: boolean;
      resetFirst?: boolean;
    },
  ) => {
    if (!selectedFlow) return;
    const textToSend = (overrideText ?? messageInput).trim();
    if (!textToSend) return;

    clearScheduledTimers();
    setMessageInput('');

    const effectiveClock = overrideOptions?.clockMode ?? clockMode;
    const effectiveRespectTrigger =
      overrideOptions?.respectTriggerRules ?? respectTriggerRules;
    const currentSession = overrideOptions?.resetFirst ? null : session;
    const nextTurnNumber = overrideOptions?.resetFirst ? 1 : turnCounter + 1;

    if (overrideOptions?.clockMode) setClockMode(overrideOptions.clockMode);
    if (overrideOptions?.respectTriggerRules !== undefined) {
      setRespectTriggerRules(overrideOptions.respectTriggerRules);
    }
    if (overrideOptions?.resetFirst) {
      setSession(null);
      setRevealedHops([]);
      setTraversedEdgeKeys([]);
      setCollectedData({});
      setLastStageId(undefined);
      setHandoffDepartment(undefined);
      setChatEntries([]);
    }

    setTurnCounter(nextTurnNumber);

    const leadBubble: SimChatMessage = {
      id: `sim-lead-${uid()}`,
      sender: 'lead',
      text: textToSend,
      meta: `Turno ${nextTurnNumber}`,
    };
    setChatEntries((prev) =>
      overrideOptions?.resetFirst ? [leadBubble] : [...prev, leadBubble],
    );

    const turnResult = simulateFlowTurn({
      messageText: textToSend,
      flow: selectedFlow,
      existingSession: currentSession,
      contactName: leadName.trim() || 'Lead Teste',
      businessName,
      nicheLabel: flowNiche.segmentLabel,
      nowIso: buildSimulatedNowIso(effectiveClock),
      turnNumber: nextTurnNumber,
      respectTriggerRules: effectiveRespectTrigger,
      stageNameLookup: (stageId) => stagesById.get(stageId)?.name || stageId,
    });

    const finalizeTurnOutputs = () => {
      setIsAnimating(false);
      setActiveEdgeKey(null);
      setSession(turnResult.evaluation.nextSession);

      if (Object.keys(turnResult.evaluation.collectedUpdates).length > 0) {
        setCollectedData((prev) => ({
          ...prev,
          ...turnResult.evaluation.collectedUpdates,
        }));
      }
      if (turnResult.evaluation.crmStageChange?.stageId) {
        setLastStageId(turnResult.evaluation.crmStageChange.stageId);
      }
      if (turnResult.evaluation.handoffTriggered && turnResult.evaluation.handoffDepartment) {
        setHandoffDepartment(turnResult.evaluation.handoffDepartment);
      }

      const outgoingEntries: SimChatMessage[] = [];
      if (!turnResult.matched) {
        outgoingEntries.push({
          id: `sim-blocked-${uid()}`,
          sender: 'blocked',
          text: turnResult.triggerEvaluation.reason,
          meta: 'Bloqueado no Gatilho de Entrada',
        });
      } else {
        turnResult.evaluation.replies.forEach((reply) => {
          outgoingEntries.push({
            id: `sim-bot-${uid()}`,
            sender: 'bot',
            text: reply,
            meta: 'Resposta do Fluxo',
          });
        });
        if (turnResult.evaluation.crmActionsSummary.length > 0) {
          outgoingEntries.push({
            id: `sim-crm-${uid()}`,
            sender: 'crm',
            text: turnResult.evaluation.crmActionsSummary.join(' · '),
          });
        }
      }

      if (outgoingEntries.length > 0) {
        setChatEntries((prev) => [...prev, ...outgoingEntries]);
      }

      if (turnResult.evaluation.aiStepToInvoke) {
        void invokeSimulatedAiStep(
          selectedFlow,
          turnResult.evaluation.aiStepToInvoke.guidance,
          turnResult.evaluation.aiStepToInvoke.step.title,
          textToSend,
        );
      }
    };

    const delayMs = SPEED_DELAY_MS[playbackSpeed];

    if (delayMs === 0 || turnResult.hops.length <= 1) {
      setRevealedHops((prev) =>
        overrideOptions?.resetFirst ? [...turnResult.hops] : [...prev, ...turnResult.hops],
      );
      if (turnResult.traversedEdges.length > 0) {
        const edgeKeys = turnResult.traversedEdges.map(([from, to]) => `${from}->${to}`);
        setTraversedEdgeKeys((prev) =>
          overrideOptions?.resetFirst
            ? Array.from(new Set(edgeKeys))
            : Array.from(new Set([...prev, ...edgeKeys])),
        );
      }
      finalizeTurnOutputs();
      return;
    }

    // Real-time animated step-by-step node traversal!
    setIsAnimating(true);
    turnResult.hops.forEach((hop, idx) => {
      const timerId = window.setTimeout(() => {
        if (hop.fromNodeId) {
          const edgeKey = `${hop.fromNodeId}->${hop.nodeId}`;
          setActiveEdgeKey(edgeKey);
          setTraversedEdgeKeys((prev) =>
            prev.includes(edgeKey) ? prev : [...prev, edgeKey],
          );
        }
        setRevealedHops((prev) => [...prev, hop]);

        if (idx === turnResult.hops.length - 1) {
          const doneTimer = window.setTimeout(() => {
            finalizeTurnOutputs();
          }, Math.round(delayMs * 0.65));
          timersRef.current.push(doneTimer);
        }
      }, idx * delayMs);
      timersRef.current.push(timerId);
    });
  };

  if (!selectedFlow || !summary) {
    return (
      <section className="apex-crm-card rounded-2xl p-8 text-center space-y-3">
        <GitBranch className="h-7 w-7 text-teal-600 dark:text-teal-400 mx-auto" />
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
          Nenhum fluxo disponível para simulação
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Crie um fluxo no Editor ou importe um modelo pronto da Galeria de Templates.
        </p>
      </section>
    );
  }

  const triggerState = visualStates['trigger'] || {
    status: 'idle' as FlowNodeVisualStatus,
    isCurrentFocus: false,
  };
  const triggerDisplay = getNodeStatusDisplay(triggerState.status, triggerState.visitOrder);
  const hasSimulationStarted = revealedHops.length > 0;
  const firstKeywordSample = selectedFlow.triggerKeywords[0];

  return (
    <div className="space-y-4" data-testid="crm-flow-simulation-view">
      {/* SECTION 1: Simulation Control Bar */}
      <section className="apex-crm-card rounded-2xl px-5 py-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/35 to-[#10B981]/30 border border-[#38BDF8]/35 text-teal-700 dark:text-teal-300">
              <Activity className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Simulação em Tempo Real do Caminho do Fluxo
                </h3>
                <span className="text-xs text-teal-700 dark:text-teal-300 font-semibold">
                  · {summary.currentStatusLabel}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Envie mensagens como um lead e acompanhe cada nó, condição e ramificação percorridos pela lógica.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onEditFlowStep()}
              data-testid="sim-mode-edit-flow-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              <Sliders className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Editar Fluxo</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              data-testid="sim-mode-reset-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Reiniciar Simulação</span>
            </button>
          </div>
        </div>

        {/* Simulation parameters strip — compact single row on desktop */}
        <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span className="shrink-0 font-semibold text-slate-700 dark:text-slate-200">Fluxo:</span>
              <select
                value={selectedFlow.id}
                onChange={(e) => onSelectFlow(e.target.value)}
                data-testid="sim-mode-flow-select"
                aria-label="Selecionar fluxo para simular"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-2.5 pr-6 py-1 text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer max-w-[250px]"
              >
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.enabled ? '● ' : '○ '}
                    {f.name} ({getNichePreset(f.nicheId).shortLabel})
                  </option>
                ))}
              </select>
            </label>

            {/* Simulated Clock Selector */}
            <div
              className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-0.5"
              role="group"
              aria-label="Horário simulado"
            >
              <button
                type="button"
                onClick={() => setClockMode('business')}
                data-testid="sim-clock-business"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  clockMode === 'business'
                    ? 'bg-[#1D4ED8]/40 text-slate-900 dark:text-slate-100 border border-sky-300 dark:border-sky-400/40'
                    : 'text-slate-600 dark:text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <Clock className="h-3 w-3" />
                <span>Comercial 14h</span>
              </button>
              <button
                type="button"
                onClick={() => setClockMode('after_hours')}
                data-testid="sim-clock-after-hours"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  clockMode === 'after_hours'
                    ? 'bg-teal-100/80 dark:bg-teal-500/25 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                    : 'text-slate-600 dark:text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <Clock className="h-3 w-3" />
                <span>Noite 21h30</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={respectTriggerRules}
                onChange={(e) => setRespectTriggerRules(e.target.checked)}
                data-testid="sim-respect-trigger-checkbox"
                className="accent-[#10B981]"
              />
              <span>Validar gatilho</span>
            </label>

            <div
              className="inline-flex items-center gap-0.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-0.5"
              role="group"
              aria-label="Velocidade da simulação"
            >
              {(
                [
                  { id: 'normal', label: 'Normal' },
                  { id: 'slow', label: 'Lento' },
                  { id: 'instant', label: 'Rápido' },
                ] as const
              ).map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setPlaybackSpeed(sp.id)}
                  data-testid={`sim-speed-${sp.id}`}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                    playbackSpeed === sp.id
                      ? 'bg-teal-100/80 dark:bg-teal-500/25 text-teal-700 dark:text-teal-300 border border-teal-300 dark:border-teal-500/45'
                      : 'text-slate-600 dark:text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  {sp.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: Main 2-Column Live Path Map + Test Message Console & Trace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (7/12): Live Interactive Flow Path Visualizer */}
        <section
          className="xl:col-span-7 apex-crm-card rounded-2xl overflow-hidden"
          data-testid="flow-sim-path-canvas"
        >
          {/* Path Map Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold text-slate-900 dark:text-slate-100">
                Mapa Visual do Fluxo
              </span>
              <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                ·
              </span>
              <span className="font-mono-num tabular-nums text-teal-700 dark:text-teal-300 font-semibold">
                {summary.visitedStepCount} / {summary.totalStepCount} etapas percorridas ({summary.coveragePercent}%)
              </span>
            </div>

            {!selectedFlow.enabled && (
              <span className="text-[11px] font-semibold text-[#FCD34D]">
                Fluxo pausado em produção · liberado para simulação
              </span>
            )}
          </div>

          <div className="p-4 sm:p-5 space-y-0">
            {/* NODE 00: ENTRY TRIGGER */}
            <div
              ref={(el) => {
                nodeRefs.current['trigger'] = el;
              }}
              data-testid="sim-node-trigger"
              data-sim-status={triggerState.status}
              className={`rounded-2xl border p-4 transition-all duration-200 ${triggerDisplay.borderClass} ${triggerDisplay.bgClass}`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                      triggerState.status === 'blocked'
                        ? 'border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#FCD34D]'
                        : triggerState.status === 'idle'
                          ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-sky-600 dark:text-sky-400'
                          : 'border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/20 text-teal-700 dark:text-teal-300'
                    }`}
                  >
                    <Zap className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-extrabold font-mono-num text-slate-500 dark:text-slate-400">
                        00
                      </span>
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        Gatilho de Entrada
                      </h4>
                      <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                        ·
                      </span>
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {TRIGGER_LABELS[selectedFlow.triggerType]}
                      </span>
                    </div>

                    {selectedFlow.triggerType === 'palavras_chave' && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        Palavras-chave:{' '}
                        <strong className="text-slate-800 dark:text-slate-100">
                          {selectedFlow.triggerKeywords.length > 0
                            ? selectedFlow.triggerKeywords.join(', ')
                            : 'Nenhuma configurada'}
                        </strong>
                      </p>
                    )}

                    {selectedFlow.autoCreateDeal && (
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Cria card no Kanban em:{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {stagesById.get(selectedFlow.initialStageId)?.name ||
                            selectedFlow.initialStageId}
                        </strong>
                      </p>
                    )}

                    {/* Real-time diagnostic readout on trigger node */}
                    {triggerState.lastDecisionLabel && (
                      <div
                        className={`mt-2.5 rounded-xl border px-3 py-2 text-xs ${
                          triggerState.status === 'blocked'
                            ? 'border-[#F59E0B]/35 bg-amber-50 dark:bg-[#241B0D] text-amber-800 dark:text-amber-200'
                            : 'border-teal-200 dark:border-teal-500/35 bg-teal-50/80 dark:bg-[#0D282C] text-teal-900 dark:text-teal-100'
                        }`}
                      >
                        <div className="font-bold">{triggerState.lastDecisionLabel}</div>
                        {triggerState.lastDetail && (
                          <div className="mt-0.5 text-[11px] opacity-90">
                            {triggerState.lastDetail}
                          </div>
                        )}

                        {triggerState.status === 'blocked' && (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            {selectedFlow.triggerType === 'palavras_chave' && firstKeywordSample && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSendTestMessage(
                                    `Olá, preciso de ajuda com ${firstKeywordSample}`,
                                    { resetFirst: true },
                                  )
                                }
                                className="rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50/60 dark:bg-[#0F242A] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer"
                              >
                                Testar com “{firstKeywordSample}”
                              </button>
                            )}
                            {selectedFlow.triggerType === 'fora_horario' &&
                              clockMode === 'business' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSendTestMessage('Olá, tem alguém disponível agora?', {
                                      clockMode: 'after_hours',
                                      resetFirst: true,
                                    })
                                  }
                                  className="rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50/60 dark:bg-[#0F242A] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer"
                                >
                                  Simular às 21:30 (Fora do Horário)
                                </button>
                              )}
                            <button
                              type="button"
                              onClick={() =>
                                handleSendTestMessage('Olá, quero atendimento', {
                                  respectTriggerRules: false,
                                  resetFirst: true,
                                })
                              }
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] cursor-pointer"
                            >
                              Ignorar gatilho e testar direto
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Explicit status indicator (icon + label, never hue-only) */}
                <div
                  className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold shrink-0 ${triggerDisplay.textClass}`}
                >
                  {triggerState.status === 'active' && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {triggerState.status === 'visited' && (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  {triggerState.status === 'blocked' && (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {triggerState.status === 'idle'
                      ? 'Aguardando mensagem'
                      : triggerDisplay.label}
                  </span>
                </div>
              </div>
            </div>

            {/* STEP NODES + DYNAMIC CONNECTORS */}
            {selectedFlow.steps.map((step, index) => {
              const meta = getFlowStepTypeMeta(step.type);
              const StepIcon = STEP_ICONS[step.type];
              const nodeState = visualStates[step.id] || {
                status: 'idle' as FlowNodeVisualStatus,
                isCurrentFocus: false,
              };
              const nodeDisplay = getNodeStatusDisplay(
                nodeState.status,
                nodeState.visitOrder,
              );

              const prevNodeId = index === 0 ? 'trigger' : selectedFlow.steps[index - 1].id;
              const directEdgeKey = `${prevNodeId}->${step.id}`;
              const isDirectEdgeTraversed = traversedEdgeKeys.includes(directEdgeKey);
              const isDirectEdgeActive = activeEdgeKey === directEdgeKey;
              const jumpInfo = jumpIntoNodeMap.get(step.id);

              const isBypassedOrUnreached =
                hasSimulationStarted && nodeState.status === 'idle';
              const stageName = step.targetStageId
                ? stagesById.get(step.targetStageId)?.name || step.targetStageId
                : null;

              return (
                <React.Fragment key={step.id}>
                  {/* Dynamic Vertical Path Connector */}
                  <div className="flex flex-col items-center py-1" aria-hidden="true">
                    <div
                      className={`w-0.5 h-5 transition-colors duration-200 ${
                        isDirectEdgeActive
                          ? 'bg-teal-500 dark:bg-teal-400'
                          : isDirectEdgeTraversed
                            ? 'bg-gradient-to-b from-[#10B981] to-[#38BDF8]'
                            : 'bg-slate-100/90 dark:bg-[#111F36]'
                      }`}
                    />
                    <ArrowDown
                      className={`h-3.5 w-3.5 -mt-1 transition-colors duration-200 ${
                        isDirectEdgeActive || isDirectEdgeTraversed
                          ? 'text-teal-600 dark:text-teal-400'
                          : 'text-[#284E73]'
                      }`}
                    />
                  </div>

                  {/* Explicit conditional jump indicator if this node was entered via a non-adjacent branch */}
                  {jumpInfo && (
                    <div className="mb-1.5 flex items-center gap-1.5 px-3 py-1 rounded-lg border border-teal-200 dark:border-teal-500/35 bg-teal-50/80 dark:bg-[#0D282C] text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                      <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                      <span className="truncate">
                        Salto condicional vindo de “{jumpInfo.fromTitle}” · {jumpInfo.decisionLabel}
                      </span>
                    </div>
                  )}

                  {/* Step Node Card */}
                  <div
                    ref={(el) => {
                      nodeRefs.current[step.id] = el;
                    }}
                    data-testid={`sim-node-${step.id}`}
                    data-sim-status={nodeState.status}
                    className={`rounded-2xl border p-4 transition-all duration-200 ${nodeDisplay.borderClass} ${nodeDisplay.bgClass} ${
                      isBypassedOrUnreached ? 'opacity-60' : 'opacity-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10"
                          style={{
                            backgroundColor:
                              nodeState.status === 'idle'
                                ? `${meta.accentHex}15`
                                : `${meta.accentHex}28`,
                            color: meta.accentHex,
                          }}
                        >
                          <StepIcon className="h-4 w-4" />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-extrabold font-mono-num text-slate-500 dark:text-slate-400">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <h5 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                              {step.title}
                            </h5>
                            <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                              ·
                            </span>
                            <span
                              className="text-[11px] font-bold"
                              style={{ color: meta.accentHex }}
                            >
                              {meta.shortLabel}
                            </span>
                          </div>

                          {/* Step static preview when idle */}
                          {step.message && nodeState.status === 'idle' && (
                            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2 whitespace-pre-line">
                              {step.message}
                            </p>
                          )}

                          {/* Menu Branches — highlights the exact chosen branch in real time! */}
                          {step.type === 'menu_opcoes' &&
                            step.options &&
                            step.options.length > 0 && (
                              <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {step.options.map((opt) => {
                                  const isChosenBranch =
                                    nodeState.matchedOptionId === opt.id;
                                  const hasAnyChosenBranch = Boolean(
                                    nodeState.matchedOptionId,
                                  );
                                  const destStep = opt.nextStepId
                                    ? selectedFlow.steps.find(
                                        (s) => s.id === opt.nextStepId,
                                      )
                                    : null;

                                  return (
                                    <div
                                      key={opt.id}
                                      data-testid={`sim-menu-opt-${opt.key}`}
                                      data-chosen={isChosenBranch ? 'true' : 'false'}
                                      className={`rounded-xl border px-2.5 py-2 text-[11px] transition ${
                                        isChosenBranch
                                          ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C] text-slate-900 dark:text-slate-100'
                                          : hasAnyChosenBranch
                                            ? 'border-[#163149] bg-slate-50 dark:bg-[#0B1120]/60 text-slate-500 dark:text-slate-400 opacity-55'
                                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-100'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="truncate font-semibold">
                                          <strong className="text-teal-600 dark:text-teal-400 font-mono-num">
                                            {opt.key}
                                          </strong>{' '}
                                          · {opt.label}
                                        </span>
                                        {isChosenBranch && (
                                          <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-teal-700 dark:text-teal-300 shrink-0">
                                            <CheckCircle2 className="h-3 w-3" />
                                            <span>Ramo escolhido</span>
                                          </span>
                                        )}
                                      </div>
                                      {(destStep || opt.targetStageId || opt.handoffToHuman) && (
                                        <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                          {destStep
                                            ? `→ Vai para: ${destStep.title}`
                                            : opt.handoffToHuman
                                              ? '→ Transfere para humano'
                                              : ''}
                                          {opt.targetStageId
                                            ? `${destStep || opt.handoffToHuman ? ' · ' : '→ '}Kanban: ${stagesById.get(opt.targetStageId)?.name || opt.targetStageId}`
                                            : ''}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                          {step.type === 'coleta_dados' && nodeState.status === 'idle' && (
                            <p className="mt-1.5 text-[11px] text-[#A78BFA]">
                              Campo capturado:{' '}
                              <strong className="text-[#EDE9FE]">
                                {step.collectFieldLabel || step.collectFieldKey || 'dado_lead'}
                              </strong>
                            </p>
                          )}

                          {step.type === 'acao_crm' && nodeState.status === 'idle' && (
                            <p className="mt-1.5 text-xs text-[#FCD34D]">
                              Move negócio para{' '}
                              <strong>{stageName || 'Etapa Kanban'}</strong>
                              {step.serviceTag ? ` · Tag: ${step.serviceTag}` : ''}
                            </p>
                          )}

                          {step.type === 'transferir_humano' &&
                            nodeState.status === 'idle' && (
                              <p className="mt-1 text-[11px] text-teal-700 dark:text-teal-300">
                                Destino:{' '}
                                <strong>{step.handoffDepartment || 'Equipe Humana'}</strong>
                              </p>
                            )}

                          {/* Live runtime execution readout inside traversed/active/waiting node */}
                          {nodeState.status !== 'idle' && nodeState.lastDecisionLabel && (
                            <div className="mt-2.5 rounded-xl border border-[#10B981]/25 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs">
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {nodeState.lastDecisionLabel}
                              </div>
                              {nodeState.lastDetail && (
                                <p className="mt-1 text-[11px] leading-relaxed text-[#9CC7DF] whitespace-pre-line line-clamp-3">
                                  {nodeState.lastDetail}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right status + quick edit link */}
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <div
                          className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold whitespace-nowrap ${nodeDisplay.textClass}`}
                        >
                          {nodeState.status === 'active' && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          )}
                          {nodeState.status === 'waiting' && (
                            <Clock className="h-3.5 w-3.5" />
                          )}
                          {(nodeState.status === 'visited' ||
                            nodeState.status === 'handoff' ||
                            nodeState.status === 'ai_pending') && (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          <span>{nodeDisplay.label}</span>
                        </div>

                        <button
                          type="button"
                          onClick={() => onEditFlowStep(step.id)}
                          className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-[#6EE7B7] transition cursor-pointer whitespace-nowrap"
                        >
                          Editar nó →
                        </button>
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
        </section>

        {/* RIGHT COLUMN (5/12): Sticky Test Message Console + Real-Time Execution Path Trace */}
        <aside className="xl:col-span-5 xl:sticky xl:top-4 space-y-4">
          {/* Card 1: Send Test Message & Live WhatsApp Transcript */}
          <div
            className="apex-crm-card rounded-2xl overflow-hidden"
            data-testid="sim-mode-console"
          >
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Play className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  Enviar Mensagem de Teste
                </h4>
              </div>
              <span className="text-[11px] font-mono-num tabular-nums text-slate-500 dark:text-slate-400">
                Turno {turnCounter}
              </span>
            </div>

            <div className="p-4 space-y-3">
              {/* Simulated Lead Name */}
              <div className="flex items-center gap-2 text-xs">
                <label
                  htmlFor="sim-lead-name-input"
                  className="text-slate-600 dark:text-slate-300 shrink-0 font-semibold"
                >
                  Lead teste:
                </label>
                <input
                  id="sim-lead-name-input"
                  type="text"
                  value={leadName}
                  onChange={(e) => setLeadName(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </div>

              {/* Conversation Transcript */}
              <div
                ref={transcriptRef}
                data-testid="sim-mode-transcript"
                className="h-[185px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-2.5"
              >
                {chatEntries.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
                    <MessageSquare className="h-6 w-6 text-[#34D399]/75" />
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Envie uma mensagem para visualizar o caminho
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Cada nó à esquerda será destacado em tempo real conforme a lógica do fluxo “{selectedFlow.name}” for executada.
                    </p>
                  </div>
                ) : (
                  chatEntries.map((entry) => {
                    if (entry.sender === 'blocked') {
                      return (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-[#F59E0B]/40 bg-amber-50 dark:bg-[#241B0D] px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200"
                        >
                          <div className="font-extrabold flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 text-[#F59E0B] shrink-0" />
                            <span>{entry.meta || 'Não disparado'}</span>
                          </div>
                          <p className="mt-1 opacity-90">{entry.text}</p>
                        </div>
                      );
                    }
                    if (entry.sender === 'crm') {
                      return (
                        <div
                          key={entry.id}
                          className="rounded-lg border border-teal-200 dark:border-teal-500/35 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-[11px] text-teal-700 dark:text-teal-300 text-center font-semibold"
                        >
                          {entry.text}
                        </div>
                      );
                    }
                    const isLead = entry.sender === 'lead';
                    return (
                      <div
                        key={entry.id}
                        className={`flex ${isLead ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[88%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                            isLead
                              ? 'bg-[#1D4ED8]/35 border border-[#3B82F6]/45 text-slate-900 dark:text-slate-100'
                              : 'bg-slate-100/90 dark:bg-[#111F36] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {entry.meta && (
                            <div className="text-[10px] font-bold text-teal-600 dark:text-teal-400 mb-0.5">
                              {entry.meta}
                            </div>
                          )}
                          {entry.text}
                        </div>
                      </div>
                    );
                  })
                )}
                {(isAnimating || aiLoading) && (
                  <div className="flex items-center gap-2 text-[11px] text-teal-700 dark:text-teal-300 px-1">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>
                      {aiLoading
                        ? 'IA Gemini elaborando resposta...'
                        : 'Percorrendo nós do fluxo em tempo real...'}
                    </span>
                  </div>
                )}
              </div>

              {/* Contextual Quick Test Buttons */}
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {activeWaitingMenuStep
                    ? 'Escolher ramo do menu:'
                    : activeWaitingInputStep
                      ? `Responder coleta (${activeWaitingInputStep.collectFieldLabel || 'dado'}):`
                      : 'Atalhos de teste rápido:'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {activeWaitingMenuStep?.options ? (
                    <>
                      {activeWaitingMenuStep.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isAnimating}
                          onClick={() => handleSendTestMessage(opt.key)}
                          data-testid={`sim-mode-quick-opt-${opt.key}`}
                          className="rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50/80 dark:bg-[#0D282C] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          {opt.key} · {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={isAnimating}
                        onClick={() => handleSendTestMessage('opção inválida 99')}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:border-[#F59E0B] hover:text-[#FDE68A] disabled:opacity-50 cursor-pointer"
                      >
                        Testar inválida
                      </button>
                    </>
                  ) : activeWaitingInputStep ? (
                    [
                      'Prefiro atendimento no período da tarde',
                      'Preciso de retorno ainda hoje com proposta',
                    ].map((sample, idx) => (
                      <button
                        key={sample}
                        type="button"
                        disabled={isAnimating}
                        onClick={() => handleSendTestMessage(sample)}
                        data-testid={`sim-mode-input-sample-${idx}`}
                        className="text-left rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50/80 dark:bg-[#0D282C] px-2.5 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 disabled:opacity-50 cursor-pointer"
                      >
                        “{sample}”
                      </button>
                    ))
                  ) : (
                    <>
                      {selectedFlow.triggerType === 'palavras_chave' && firstKeywordSample && (
                        <button
                          type="button"
                          disabled={isAnimating}
                          onClick={() =>
                            handleSendTestMessage(
                              `Olá, gostaria de falar sobre ${firstKeywordSample}`,
                            )
                          }
                          data-testid="sim-mode-keyword-match-sample"
                          className="text-left rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50/80 dark:bg-[#0D282C] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 disabled:opacity-50 cursor-pointer"
                        >
                          Com gatilho: “...{firstKeywordSample}”
                        </button>
                      )}
                      {flowNiche.simulatorExamples.slice(0, 2).map((ex, idx) => (
                        <button
                          key={ex}
                          type="button"
                          disabled={isAnimating}
                          onClick={() => handleSendTestMessage(ex)}
                          data-testid={`sim-mode-example-${idx}`}
                          className="text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white disabled:opacity-50 cursor-pointer"
                        >
                          “{ex}”
                        </button>
                      ))}
                      {selectedFlow.triggerType === 'palavras_chave' && (
                        <button
                          type="button"
                          disabled={isAnimating}
                          onClick={() => handleSendTestMessage('Bom dia, tudo certo?')}
                          data-testid="sim-mode-non-trigger-sample"
                          className="text-left rounded-lg border border-[#F59E0B]/40 bg-amber-50 dark:bg-[#241B0D] px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:border-[#F59E0B] disabled:opacity-50 cursor-pointer"
                        >
                          Fora do gatilho (“Bom dia”)
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Message Input Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendTestMessage();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  disabled={isAnimating || aiLoading}
                  data-testid="sim-mode-input"
                  aria-label="Mensagem de teste do lead"
                  placeholder={
                    session?.waitingFor === 'menu'
                      ? 'Digite a opção do menu (ex: 1, 2, 3)...'
                      : session?.waitingFor === 'input'
                        ? 'Digite a resposta solicitada pela etapa...'
                        : 'Digite uma mensagem de teste como lead...'
                  }
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={!messageInput.trim() || isAnimating || aiLoading}
                  data-testid="sim-mode-send-btn"
                  className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Testar</span>
                </button>
              </form>
            </div>
          </div>

          {/* Card 2: Real-Time Execution Path Trace & CRM Side Effects */}
          <div
            className="apex-crm-card rounded-2xl overflow-hidden"
            data-testid="sim-mode-trace-panel"
          >
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Trilha de Nós Percorridos
              </h4>
              <span className="text-[11px] font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
                {revealedHops.length} evento(s)
              </span>
            </div>

            <div
              ref={traceListRef}
              data-testid="sim-mode-trace-list"
              className="max-h-[210px] overflow-y-auto p-4 space-y-2"
            >
              {revealedHops.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  A trilha de execução aparecerá aqui em ordem cronológica assim que você enviar a primeira mensagem de teste.
                </p>
              ) : (
                revealedHops.map((hop, idx) => (
                  <div
                    key={`${hop.turnNumber}-${hop.hopIndex}-${hop.nodeId}-${idx}`}
                    className="flex items-start gap-2.5 text-xs pb-2 border-b border-[#1A3B54]/50 last:border-b-0 last:pb-0"
                  >
                    <span className="font-mono-num tabular-nums text-[11px] font-extrabold text-teal-600 dark:text-teal-400 shrink-0 mt-0.5">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {hop.nodeTitle}
                        </span>
                        <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                          ·
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            hop.status === 'blocked'
                              ? 'text-[#FCD34D]'
                              : hop.status === 'waiting'
                                ? 'text-sky-700 dark:text-sky-300'
                                : 'text-teal-700 dark:text-teal-300'
                          }`}
                        >
                          {hop.decisionLabel}
                        </span>
                      </div>
                      {hop.detail && (
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                          {hop.detail}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Simulated CRM State Impact Footer */}
            {(lastStageId ||
              Object.keys(collectedData).length > 0 ||
              handoffDepartment) && (
              <div
                className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/90 space-y-2"
                data-testid="sim-mode-crm-impact"
              >
                <div className="text-[11px] font-extrabold text-teal-700 dark:text-teal-300">
                  Impacto Simulado no CRM
                </div>

                <div className="space-y-1 text-[11px]">
                  {lastStageId && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">Etapa no Funil Kanban:</span>
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {stagesById.get(lastStageId)?.name || lastStageId}
                      </span>
                    </div>
                  )}
                  {handoffDepartment && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">Escalonamento:</span>
                      <span className="font-bold text-teal-700 dark:text-teal-300">
                        {handoffDepartment}
                      </span>
                    </div>
                  )}
                  {Object.entries(collectedData).map(([k, v]) => (
                    <div
                      key={k}
                      className="flex items-center justify-between gap-2"
                    >
                      <span className="text-slate-600 dark:text-slate-400">{k}:</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100 text-right truncate max-w-[210px]">
                        {v}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
