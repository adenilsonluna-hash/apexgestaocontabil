import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Contact2,
  GitBranch,
  Headphones,
  KanbanSquare,
  MessageSquare,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AppState } from '../types/apex';
import {
  CrmApexState,
  CrmApexSubView,
  CrmAttendanceContextIds,
  CrmAutoResponderLog,
  CrmBroadcastRecipientResult,
  CrmBroadcastStatus,
  CrmContact,
  CrmDispatchLot,
  CrmFlowExecutionLog,
  CrmMessage,
  CrmScheduledBroadcast,
  CrmWhatsappLine,
} from '../types/crmApex';
import {
  appendMessageToConversation,
  ensureContactConversation,
  getInitials,
  normalizeCrmApexState,
  normalizeWhatsappPhone,
} from '../utils/crmApexEngine';
import {
  canonicalPhoneMatchKey,
  mergeContactsWithSync,
} from '../utils/crmContactsSync';
import {
  buildAutoResponderCopilotPayload,
  matchAutoResponderRule,
  renderFixedAutoReplyTemplate,
} from '../utils/crmAutoResponder';
import {
  applyFlowCrmSideEffects,
  evaluateIncomingMessageWithFlows,
} from '../utils/crmFlowEngine';
import {
  normalizeBrazilianWhatsappDigits,
  normalizeWhatsappLines,
} from '../utils/crmWhatsappMulti';
import {
  detectOverflowFlowStatusFromMessage,
  evaluateOverflowRule,
  normalizeOverflowAssignments,
  normalizeOverflowRules,
} from '../utils/crmWhatsappOverflow';
import {
  evaluateSectorRoutingRule,
  normalizeSectorRoutingRules,
} from '../utils/crmSectorRouting';
import { getNichePreset } from '../utils/crmNiches';
import { normalizeAiGenerationParams } from '../utils/crmAiParams';
import {
  computeNextRecurrenceIso,
  findDueScheduledBroadcasts,
  resolveBroadcastRecipients,
} from '../utils/crmScheduledBroadcasts';
import {
  formatMessageWithButtonsForWhatsapp,
  normalizeMessageButtons,
} from '../utils/crmMessageButtons';
import {
  evaluateAutoResponderScheduleGate,
  normalizeAutoResponderSchedule,
} from '../utils/crmAutoResponderSchedule';
import {
  buildDispatchedContactsRegistry,
  filterRecipientsByResendPolicy,
  recordBroadcastDispatchResults,
} from '../utils/crmBroadcastDispatch';
import {
  appendIsolatedAttendanceMessage,
  buildAttendanceContextKey,
  buildCrmCompanyOptions,
  buildStrictlyIsolatedFlowAiContext,
  createIndependentDispatchLot,
  finalizeLotIfFinished,
  getIsolatedAttendanceHistory,
  markLotExecutionStarted,
  markLotRecipientReplied,
  OFFICE_FALLBACK_COMPANY_ID,
  pauseDispatchLot,
  recordLotRecipientDelivery,
  resolveActiveAttendanceContextForIncomingPhone,
  resumeDispatchLot,
  terminateDispatchLot,
  validatePreDispatchConfiguration,
} from '../utils/crmDispatchLots';
import { CrmInboxView } from '../components/crm/CrmInboxView';
import { CrmKanbanView } from '../components/crm/CrmKanbanView';
import { CrmScheduledBroadcastsView } from '../components/crm/CrmScheduledBroadcastsView';
import { CrmContactsView } from '../components/crm/CrmContactsView';
import { CrmImportSyncView } from '../components/crm/CrmImportSyncView';
import { IA_Agent_Settings } from '../components/crm/IA_Agent_Settings';
import { CrmAiSystemInstructionsManager } from '../components/crm/CrmAiSystemInstructionsManager';
import { CrmAiPerformancePanel } from '../components/crm/CrmAiPerformancePanel';
import { CrmAiMessageHistoryPanel } from '../components/crm/CrmAiMessageHistoryPanel';
import { CrmWhatsappMetricsPanel } from '../components/crm/CrmWhatsappMetricsPanel';
import { CrmWhatsappMonitoringPanel } from '../components/crm/CrmWhatsappMonitoringPanel';
import { CrmServicePerformanceReport } from '../components/crm/CrmServicePerformanceReport';
import { CrmWhatsappRoutingConfigPanel } from '../components/crm/CrmWhatsappRoutingConfigPanel';
import { CrmSimplifiedKeywordRoutingPanel } from '../components/crm/CrmSimplifiedKeywordRoutingPanel';
import { CrmSectorRoutingSettingsPanel } from '../components/crm/CrmSectorRoutingSettingsPanel';
import { CrmWhatsappPerformanceView } from '../components/crm/CrmWhatsappPerformanceView';
import type { CrmAgendaDraftSeed } from '../components/crm/CrmAgendaView';
import { CrmAutoResponderView } from '../components/crm/CrmAutoResponderView';
import { CrmFlowBuilderView } from '../components/crm/CrmFlowBuilderView';
import { CrmNicheConfigPanel } from '../components/crm/CrmNicheConfigPanel';
import {
  CrmWhatsappConnectView,
  resolveWhatsappSessionAccountId,
  type WhatsappBridgeClientSnapshot,
} from '../components/crm/CrmWhatsappConnectView';
import { CrmQuickLeadModal } from '../components/crm/CrmQuickLeadModal';
import { CrmCommandPalette } from '../components/crm/CrmCommandPalette';
import { CrmOverviewStrip } from '../components/crm/CrmOverviewStrip';
import {
  CRM_PRIMARY_HUBS,
  CrmPrimaryHubId,
  computeCrmCommandSummary,
  resolveCrmHubRoute,
} from '../utils/crmHubNavigation';
import { uid } from '../utils/format';

interface CrmApexViewProps {
  state: AppState;
  subView: CrmApexSubView;
  actorName: string;
  initialTargetConversationId?: string | null;
  onChangeSubView: (sub: CrmApexSubView) => void;
  onScheduleFromConversation?: (draft: CrmAgendaDraftSeed) => void;
  onUpdateState: (updater: (prev: AppState) => AppState) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const EMPTY_BRIDGE: WhatsappBridgeClientSnapshot = {
  mode: 'baileys',
  status: 'disconnected',
  qrDataUrl: null,
  qrUpdatedAtIso: null,
  profileName: '',
  phoneNumber: '',
  connectedAtIso: null,
  lastError: null,
  evolutionBaseUrl: '',
  evolutionInstance: '',
  contactsCount: 0,
  serverSentCount: 0,
  serverReceivedTodayCount: 0,
  lastCheckedAtIso: null,
};

interface IncomingBridgeMsg {
  id: string;
  accountId?: string;
  phoneDigits: string;
  jid?: string;
  senderName: string;
  body: string;
  fromMe?: boolean;
  createdAtIso: string;
}

interface DiscoveredBridgeContact {
  jid: string;
  phoneDigits: string;
  formattedPhone: string;
  name: string;
  pushName?: string;
  lastMessagePreview?: string;
}

export const CrmApexView: React.FC<CrmApexViewProps> = ({
  state,
  subView,
  actorName,
  initialTargetConversationId,
  onChangeSubView,
  onScheduleFromConversation,
  onUpdateState,
  onNotify,
}) => {
  const [targetConvId, setTargetConvId] = useState<string | null>(
    initialTargetConversationId || null,
  );
  const [runningBroadcastId, setRunningBroadcastId] = useState<string | null>(null);
  const [runningLotId, setRunningLotId] = useState<string | null>(null);
  const [broadcastStageDraft, setBroadcastStageDraft] = useState<string | null>(null);
  const [pendingFlowId, setPendingFlowId] = useState<string | null>(null);
  const [showAdvancedRouting, setShowAdvancedRouting] = useState(false);
  const [settingsLocalTab, setSettingsLocalTab] = useState<
    'roteamento_setores' | 'transbordo' | 'nicho'
  >('roteamento_setores');
  const [quickLeadOpen, setQuickLeadOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [bridge, setBridge] = useState<WhatsappBridgeClientSnapshot>(EMPTY_BRIDGE);
  const [whatsappSessions, setWhatsappSessions] = useState<WhatsappBridgeClientSnapshot[]>([]);
  const syncedIncomingIdsRef = useRef<Set<string>>(new Set());
  const autoRepliedIdsRef = useRef<Set<string>>(new Set());
  const autoCooldownRef = useRef<Record<string, number>>({});
  const lastAutoReplyByContactRef = useRef<Record<string, number>>({});
  const outOfHoursNoticedRef = useRef<Record<string, number>>({});
  const runningBroadcastRef = useRef<string | null>(null);
  const lotControlRef = useRef<Record<string, 'running' | 'paused' | 'ended'>>({});

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  useEffect(() => {
    if (initialTargetConversationId) {
      setTargetConvId(initialTargetConversationId);
    }
  }, [initialTargetConversationId]);

  const crmState: CrmApexState = useMemo(
    () => normalizeCrmApexState(state.crmApex),
    [state.crmApex],
  );
  const crmStateRef = useRef<CrmApexState>(crmState);
  crmStateRef.current = crmState;

  const updateCrmState = useCallback(
    (updater: (prev: CrmApexState) => CrmApexState) => {
      onUpdateState((prev) => ({
        ...prev,
        crmApex: updater(normalizeCrmApexState(prev.crmApex)),
      }));
    },
    [onUpdateState],
  );

  const notifyCrm = useCallback(
    (msg: string, isOk = true) => {
      onNotify(msg, isOk);
    },
    [onNotify],
  );

  const executeFlowForMessage = useCallback(
    async (msg: IncomingBridgeMsg): Promise<boolean> => {
      if (msg.fromMe || autoRepliedIdsRef.current.has(msg.id)) return false;
      const msgTimeMs = Date.parse(msg.createdAtIso);
      if (!Number.isNaN(msgTimeMs) && Date.now() - msgTimeMs > 10 * 60_000) return false;

      const current = crmStateRef.current;
      const flows = current.flows || [];
      if (flows.length === 0) return false;

      const normalized = normalizeWhatsappPhone(msg.phoneDigits);
      const phoneKey = canonicalPhoneMatchKey(normalized.digits) || msg.phoneDigits;
      const contact = current.contacts.find(
        (c) => canonicalPhoneMatchKey(c.phone) === phoneKey,
      );
      const contactId = contact?.id || `ct-phone-${normalized.digits || msg.phoneDigits}`;
      const contactName = contact?.name || msg.senderName || normalized.formatted || 'Lead';

      // Resolve strict isolated context (empresa_id, nicho_id, fluxo_id, campanha_id, lote_id, contato_id)
      const resolvedCtx = resolveActiveAttendanceContextForIncomingPhone({
        crmState: current,
        phoneKey,
        contactId,
      });

      const companyOptions = buildCrmCompanyOptions(
        state.c || [],
        state.config.prest,
        current.businessProfile?.businessName,
      );
      const boundEmpresa = resolvedCtx.context?.empresa_id
        ? companyOptions.find((c) => c.id === resolvedCtx.context!.empresa_id)
        : undefined;
      const scopedFlow = resolvedCtx.boundFlow;
      const activeNiche = getNichePreset(
        resolvedCtx.context?.nicho_id ||
          scopedFlow?.nicheId ||
          current.businessProfile?.nicheId,
      );
      const businessName =
        resolvedCtx.context?.empresaNome ||
        scopedFlow?.empresaNome ||
        boundEmpresa?.name ||
        current.businessProfile?.businessName ||
        'APEX';

      const whatsappLines = normalizeWhatsappLines(
        current.whatsappLines,
        current.connection.phoneNumber,
      );

      const evalResult = evaluateIncomingMessageWithFlows({
        messageText: msg.body,
        flows,
        existingSession: resolvedCtx.existingSession,
        contactName,
        contactPhone: contact?.phone || msg.phoneDigits,
        businessName,
        nicheLabel: activeNiche.segmentLabel,
        scopedEmpresaId: resolvedCtx.context?.empresa_id,
        scopedNichoId: resolvedCtx.context?.nicho_id,
        forcedFlowId: scopedFlow && scopedFlow.enabled ? scopedFlow.id : undefined,
        whatsappLines,
      });

      if (!evalResult.matched || !evalResult.flow) return false;

      autoRepliedIdsRef.current.add(msg.id);
      const matchedFlow = evalResult.flow;
      const matchedNiche = getNichePreset(matchedFlow.nicheId);
      const matchedEmpresaId =
        resolvedCtx.context?.empresa_id ||
        matchedFlow.empresa_id ||
        companyOptions[0]?.id ||
        OFFICE_FALLBACK_COMPANY_ID;
      const matchedEmpresaNome =
        resolvedCtx.context?.empresaNome ||
        matchedFlow.empresaNome ||
        companyOptions.find((c) => c.id === matchedEmpresaId)?.name ||
        businessName;
      const campanhaId = resolvedCtx.context?.campanha_id || 'organico';
      const loteId = resolvedCtx.context?.lote_id || 'organico';
      const contextKey =
        resolvedCtx.context?.contextKey ||
        buildAttendanceContextKey({
          empresa_id: matchedEmpresaId,
          nicho_id: matchedFlow.nicheId,
          fluxo_id: matchedFlow.id,
          campanha_id: campanhaId,
          lote_id: loteId,
          contato_id: contactId,
        });

      const attendanceContext: CrmAttendanceContextIds = {
        empresa_id: matchedEmpresaId,
        nicho_id: matchedFlow.nicheId,
        fluxo_id: matchedFlow.id,
        campanha_id: campanhaId,
        lote_id: loteId,
        contato_id: contactId,
        contextKey,
        empresaNome: matchedEmpresaNome,
        nichoLabel: matchedNiche.shortLabel,
        fluxoNome: matchedFlow.name,
        campanhaTitulo: resolvedCtx.context?.campanhaTitulo,
        loteCodigo: resolvedCtx.context?.loteCodigo,
      };

      // Isolated per-attendance memory: append incoming customer message strictly to this contextKey
      const memoryWithIncoming = appendIsolatedAttendanceMessage(
        current.isolatedAttendanceMemory,
        attendanceContext,
        phoneKey,
        {
          id: msg.id,
          sender: 'cliente',
          senderName: contactName,
          body: msg.body,
          createdAtIso: msg.createdAtIso,
        },
      );
      const isolatedHistory = getIsolatedAttendanceHistory(memoryWithIncoming, contextKey);

      const repliesToSend = [...evalResult.replies];
      const flowAgent =
        current.aiAgents.find((a) => a.id === matchedFlow.agentId) ||
        current.aiAgents[0];

      if (evalResult.aiStepToInvoke && flowAgent) {
        try {
          const aiParams = normalizeAiGenerationParams(flowAgent);
          // STRICT ISOLATION: never merge global aiSystemInstructions or another company's agent knowledge!
          const isolatedAi = buildStrictlyIsolatedFlowAiContext({
            flow: matchedFlow,
            companyName: matchedEmpresaNome,
            nicheLabel: matchedNiche.segmentLabel,
            attendanceContext,
            stepTitle: evalResult.aiStepToInvoke.step.title,
            stepGuidance: evalResult.aiStepToInvoke.guidance,
            collectedData: {
              ...(resolvedCtx.existingSession?.collectedData || {}),
              ...evalResult.collectedUpdates,
            },
            isolatedHistory,
          });

          const res = await fetch('/api/crm-apex/copilot', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
            body: JSON.stringify({
              action: 'auto_reply',
              contactName,
              companyName: isolatedAi.companyName,
              messages: isolatedAi.messages,
              agentPrompt: isolatedAi.agentPrompt,
              toneOfVoice: isolatedAi.toneOfVoice,
              toneInstructions: isolatedAi.toneInstructions,
              knowledgeBase: isolatedAi.knowledgeBase,
              model: flowAgent.model,
              temperature: aiParams.temperature,
              maxOutputTokens: aiParams.maxOutputTokens,
            }),
          });
          const data = (await res.json()) as { ok?: boolean; output?: string };
          if (res.ok && data.ok && data.output) {
            repliesToSend.push(data.output.trim());
          }
        } catch {
          // Keep flow resilient if AI endpoint fails momentarily
        }
      }

      const fullReplyText = repliesToSend.filter(Boolean).join('\n\n');
      let deliveredWhatsapp = false;
      let sendError: string | undefined;

      const entryLine = matchedFlow.entryWhatsappLineId
        ? whatsappLines.find((l) => l.id === matchedFlow.entryWhatsappLineId)
        : undefined;
      const outboundAccountId =
        msg.accountId ||
        (entryLine ? resolveWhatsappSessionAccountId(entryLine) : undefined);

      if (fullReplyText) {
        try {
          const sendRes = await fetch('/api/crm-apex/whatsapp/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
            body: JSON.stringify({
              phone: normalized.digits || msg.phoneDigits,
              jid: msg.jid || contact?.whatsappJid,
              text: fullReplyText,
              accountId: outboundAccountId,
            }),
          });
          const sendData = (await sendRes.json()) as {
            ok?: boolean;
            delivered?: boolean;
            error?: string;
          };
          deliveredWhatsapp = Boolean(sendRes.ok && sendData.ok && sendData.delivered);
          if (!deliveredWhatsapp) {
            sendError = sendData.error || 'Falha ao entregar mensagem do fluxo via WhatsApp.';
          }
        } catch (err) {
          deliveredWhatsapp = false;
          sendError =
            err instanceof Error && err.message
              ? err.message
              : 'Erro de rede ao enviar resposta do fluxo.';
        }
      }

      // If human handoff explicitly targeted a DIFFERENT 2nd company WhatsApp number, forward the lead summary automatically (optional, never mandatory)
      if (
        evalResult.handoffTriggered &&
        evalResult.handoffNotifyAttendant !== false &&
        evalResult.handoffAttendantSummary &&
        evalResult.handoffTargetLine?.phoneNumber &&
        evalResult.handoffTargetLine.id !== matchedFlow.entryWhatsappLineId
      ) {
        const attendantDigits = normalizeBrazilianWhatsappDigits(
          evalResult.handoffTargetLine.phoneNumber,
        );
        if (attendantDigits && attendantDigits !== (normalized.digits || msg.phoneDigits)) {
          fetch('/api/crm-apex/whatsapp/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
            body: JSON.stringify({
              phone: attendantDigits,
              text: evalResult.handoffAttendantSummary,
              accountId: outboundAccountId,
            }),
          }).catch(() => {
            // Non-blocking best-effort attendant notification
          });
        }
      }

      const nowIso = new Date().toISOString();
      updateCrmState((prev) => {
        let next = prev;
        const targetContact = next.contacts.find(
          (c) => canonicalPhoneMatchKey(c.phone) === phoneKey,
        );
        let conversationId: string | undefined;

        // Persist isolated memory (incoming + outgoing reply strictly under contextKey)
        let nextMemory = appendIsolatedAttendanceMessage(
          next.isolatedAttendanceMemory,
          attendanceContext,
          phoneKey,
          {
            id: msg.id,
            sender: 'cliente',
            senderName: contactName,
            body: msg.body,
            createdAtIso: msg.createdAtIso,
          },
        );
        if (fullReplyText) {
          nextMemory = appendIsolatedAttendanceMessage(
            nextMemory,
            attendanceContext,
            phoneKey,
            {
              sender: 'ia',
              senderName: `${matchedEmpresaNome} · ${matchedFlow.name}`,
              body: fullReplyText,
              createdAtIso: nowIso,
            },
          );
        }

        // Update lot reply counter if this contact answered a dispatch lot
        const replyLotResult = markLotRecipientReplied(next.dispatchLots || [], {
          phoneKey,
          contactId: targetContact?.id || contactId,
          replyBody: msg.body,
          preferredLotId: loteId !== 'organico' ? loteId : undefined,
          nowIso,
        });

        if (targetContact) {
          const ensured = ensureContactConversation(next, targetContact.id, nowIso);
          next = ensured.nextState;
          conversationId = ensured.conversationId;

          if (fullReplyText) {
            const flowMsg: CrmMessage = {
              id: `flow-msg-${uid()}`,
              conversationId: ensured.conversationId,
              sender: 'ia',
              senderName: `${matchedEmpresaNome} · ${matchedFlow.name}`,
              body: fullReplyText,
              createdAtIso: nowIso,
              whatsappDelivered: deliveredWhatsapp,
              whatsappError: sendError,
              whatsappAccountId: outboundAccountId,
              attendanceContext,
            };
            next = appendMessageToConversation(next, ensured.conversationId, flowMsg);
          }

          next = {
            ...next,
            conversations: next.conversations.map((conv) =>
              conv.id === ensured.conversationId
                ? {
                    ...conv,
                    activeAttendanceContext: attendanceContext,
                    whatsappAccountId: outboundAccountId || conv.whatsappAccountId,
                    assignedSector:
                      evalResult.handoffTriggered && evalResult.handoffDepartment
                        ? evalResult.handoffDepartment
                        : conv.assignedSector,
                  }
                : conv,
            ),
          };

          next = applyFlowCrmSideEffects(next, {
            contactId: targetContact.id,
            contactName: targetContact.name,
            conversationId,
            stageChange: evalResult.crmStageChange,
            collectedUpdates: evalResult.collectedUpdates,
            nowIso,
          });
        }

        const nextSessions = { ...(next.flowSessions || {}) };
        if (resolvedCtx.sessionKey && resolvedCtx.sessionKey !== contextKey) {
          delete nextSessions[resolvedCtx.sessionKey];
        }
        if (evalResult.nextSession) {
          nextSessions[contextKey] = {
            ...evalResult.nextSession,
            empresa_id: attendanceContext.empresa_id,
            nicho_id: attendanceContext.nicho_id,
            fluxo_id: attendanceContext.fluxo_id,
            campanha_id: attendanceContext.campanha_id,
            lote_id: attendanceContext.lote_id,
            contato_id: attendanceContext.contato_id,
            contextKey,
          };
        } else {
          delete nextSessions[contextKey];
        }

        const lastVisitedStepId =
          evalResult.visitedStepIds[evalResult.visitedStepIds.length - 1];
        const lastVisitedStep = matchedFlow.steps.find((s) => s.id === lastVisitedStepId);

        const logEntry: CrmFlowExecutionLog = {
          id: `flow-log-${uid()}`,
          flowId: matchedFlow.id,
          flowName: matchedFlow.name,
          stepTitle: lastVisitedStep?.title || matchedFlow.name,
          contactId: targetContact?.id || contact?.id,
          contactName,
          contactPhone: normalized.formatted || msg.phoneDigits,
          incomingText: msg.body.slice(0, 240),
          replyText: fullReplyText.slice(0, 320),
          crmActions: evalResult.crmActionsSummary,
          deliveredWhatsapp,
          createdAtIso: nowIso,
          empresa_id: attendanceContext.empresa_id,
          empresaNome: attendanceContext.empresaNome,
          nicho_id: attendanceContext.nicho_id,
          campanha_id: attendanceContext.campanha_id,
          lote_id: attendanceContext.lote_id,
          contextKey,
        };

        // Automatically register live overflow assignment according to flow status & configured rules
        const currentLines = normalizeWhatsappLines(
          next.whatsappLines,
          next.connection.phoneNumber,
        );
        const currentRules = normalizeOverflowRules(next.overflowRules, currentLines);
        const currentAssignments = normalizeOverflowAssignments(next.overflowAssignments, {
          contacts: next.contacts,
          conversations: next.conversations,
          lines: currentLines,
          rules: currentRules,
        });

        let nextOverflowAssignments = currentAssignments;
        const detectedFlowStatus = detectOverflowFlowStatusFromMessage({
          messageText: msg.body,
          handoffTriggered: evalResult.handoffTriggered,
          flowCompleted: !evalResult.nextSession,
        });
        if (
          evalResult.handoffTriggered ||
          detectedFlowStatus === 'duvida_financeira'
        ) {
          const decision = evaluateOverflowRule({
            flowStatus: detectedFlowStatus,
            messageText: msg.body,
            lines: currentLines,
            rules: currentRules,
            assignments: currentAssignments,
            excludeLineId: matchedFlow.entryWhatsappLineId,
          });
          const resolvedTargetLine = decision.targetLine || evalResult.handoffTargetLine;
          if (resolvedTargetLine) {
            nextOverflowAssignments = [
              {
                id: `ov-asg-${uid()}`,
                conversationId,
                contactId: targetContact?.id || contact?.id,
                contactName,
                contactPhone: normalized.formatted || msg.phoneDigits,
                sourceLineId: matchedFlow.entryWhatsappLineId,
                targetLineId: resolvedTargetLine.id,
                targetCategory: decision.targetCategory,
                attendantName:
                  decision.attendantName ||
                  resolvedTargetLine.attendantName ||
                  resolvedTargetLine.label,
                flowId: matchedFlow.id,
                flowName: matchedFlow.name,
                flowStatus: detectedFlowStatus,
                detectedIntent: decision.detectedIntent || undefined,
                matchedBy: decision.matchedBy || undefined,
                ruleId: decision.matchedRule?.id,
                ruleName: decision.matchedRule?.name || 'Transbordo Automático do Fluxo',
                status: 'em_atendimento' as const,
                firstResponseSeconds: 45,
                summary: msg.body.slice(0, 180),
                transferredAtIso: nowIso,
                updatedAtIso: nowIso,
              },
              ...currentAssignments,
            ].slice(0, 100);
          }
        }

        return {
          ...next,
          dispatchLots: replyLotResult.updatedLots,
          isolatedAttendanceMemory: nextMemory,
          overflowAssignments: nextOverflowAssignments,
          flowSessions: nextSessions,
          flows: (next.flows || []).map((f) =>
            f.id === matchedFlow.id
              ? {
                  ...f,
                  executionCount: (f.executionCount || 0) + 1,
                  qualifiedCount:
                    (f.qualifiedCount || 0) + (evalResult.qualified ? 1 : 0),
                  lastTriggeredAtIso: nowIso,
                }
              : f,
          ),
          flowLogs: [logEntry, ...(next.flowLogs || [])].slice(0, 60),
        };
      });

      return true;
    },
    [state.c, state.config.prest, updateCrmState],
  );

  const executeAutoResponderForMessage = useCallback(
    async (msg: IncomingBridgeMsg) => {
      if (msg.fromMe || autoRepliedIdsRef.current.has(msg.id)) return;
      // Only auto-reply to live recent messages (within 10 minutes) to avoid replying to old synced history
      const msgTimeMs = Date.parse(msg.createdAtIso);
      if (!Number.isNaN(msgTimeMs) && Date.now() - msgTimeMs > 10 * 60_000) return;

      const current = crmStateRef.current;
      if (current.autoResponderEnabled === false) return;
      const rules = current.autoResponderRules || [];
      if (rules.length === 0) return;

      const normalized = normalizeWhatsappPhone(msg.phoneDigits);
      const phoneKey = canonicalPhoneMatchKey(normalized.digits);
      const contactKey = phoneKey || msg.phoneDigits;

      // Enforce Business Hours & Minimum Wait Interval between automated messages
      const scheduleConfig = normalizeAutoResponderSchedule(current.autoResponderSchedule);
      const scheduleGate = evaluateAutoResponderScheduleGate(scheduleConfig, {
        nowDate: new Date(),
        lastAutoReplyToContactMs: lastAutoReplyByContactRef.current[contactKey],
      });

      if (!scheduleGate.canRespondNow) {
        if (
          scheduleGate.status === 'fora_do_expediente' &&
          scheduleGate.shouldSendOutOfHoursNotice &&
          scheduleConfig.outOfHoursMessage.trim()
        ) {
          const lastNoticeMs = outOfHoursNoticedRef.current[contactKey] || 0;
          if (Date.now() - lastNoticeMs > 4 * 60 * 60_000) {
            outOfHoursNoticedRef.current[contactKey] = Date.now();
            autoRepliedIdsRef.current.add(msg.id);
            const noticeText = scheduleConfig.outOfHoursMessage.trim();
            const targetCt = current.contacts.find(
              (c) => canonicalPhoneMatchKey(c.phone) === phoneKey,
            );
            try {
              const sendRes = await fetch('/api/crm-apex/whatsapp/send', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Requested-With': 'apex-ui',
                },
                body: JSON.stringify({
                  phone: normalized.digits || msg.phoneDigits,
                  jid: msg.jid || targetCt?.whatsappJid,
                  text: noticeText,
                  accountId: msg.accountId,
                }),
              });
              const sendData = (await sendRes.json()) as { ok?: boolean; delivered?: boolean };
              const deliveredNotice = Boolean(sendRes.ok && sendData.ok && sendData.delivered);
              if (targetCt) {
                const nowIso = new Date().toISOString();
                updateCrmState((prev) => {
                  const ensured = ensureContactConversation(prev, targetCt.id, nowIso);
                  return appendMessageToConversation(ensured.nextState, ensured.conversationId, {
                    id: `ar-ooh-${uid()}`,
                    conversationId: ensured.conversationId,
                    sender: 'ia',
                    senderName: 'Auto-Responder · Fora do Expediente',
                    body: noticeText,
                    createdAtIso: nowIso,
                    whatsappDelivered: deliveredNotice,
                  });
                });
              }
            } catch {
              // Keep silent if out-of-hours notice fails
            }
          }
        }
        return;
      }

      const matched = matchAutoResponderRule(msg.body, rules, {
        contactKey,
        lastTriggeredByRuleContact: autoCooldownRef.current,
        nowMs: Date.now(),
      });
      if (!matched) return;

      autoRepliedIdsRef.current.add(msg.id);
      const cooldownKey = `${matched.rule.id}::${contactKey}`;
      autoCooldownRef.current[cooldownKey] = Date.now();

      const contact = current.contacts.find(
        (c) => canonicalPhoneMatchKey(c.phone) === phoneKey,
      );
      const contactName = contact?.name || msg.senderName || normalized.formatted || 'Cliente';
      const agent =
        current.aiAgents.find((a) => a.id === matched.rule.agentId) || current.aiAgents[0];

      let replyText = '';
      let responderLabel = agent?.name || 'Auto-Responder IA';

      try {
        if (matched.rule.responseMode === 'fixed_template') {
          replyText = renderFixedAutoReplyTemplate(
            matched.rule.fixedReply || '',
            contactName,
            contact?.company,
          );
          responderLabel = `Auto-Responder (${matched.rule.name})`;
        } else if (agent) {
          const existingConv = contact
            ? current.conversations.find((c) => c.contactId === contact.id)
            : undefined;
          const payload = buildAutoResponderCopilotPayload({
            rule: matched.rule,
            agent,
            matchedKeywords: matched.matchedKeywords,
            incomingMessage: msg.body,
            contactName,
            companyName: contact?.company,
            systemInstructions: current.aiSystemInstructions,
            history: existingConv?.messages.slice(-6).map((m) => ({
              sender: m.sender,
              senderName: m.senderName,
              body: m.body,
              createdAtIso: m.createdAtIso,
            })),
          });
          const res = await fetch('/api/crm-apex/copilot', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
            body: JSON.stringify(payload),
          });
          const data = (await res.json()) as { ok?: boolean; output?: string };
          if (res.ok && data.ok && data.output) {
            replyText = data.output.trim();
          }
        }
      } catch {
        // Keep CRM stable if AI endpoint temporarily fails
      }

      if (!replyText) return;

      // Respect configured pre-send wait interval (typing delay + jitter)
      if (scheduleGate.recommendedDelayMs > 0) {
        await new Promise((resolve) =>
          window.setTimeout(resolve, Math.min(scheduleGate.recommendedDelayMs, 60_000)),
        );
      }

      let deliveredWhatsapp = false;
      let sendError: string | undefined;
      try {
        const sendRes = await fetch('/api/crm-apex/whatsapp/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'apex-ui',
          },
          body: JSON.stringify({
            phone: normalized.digits || msg.phoneDigits,
            jid: msg.jid || contact?.whatsappJid,
            text: replyText,
            accountId: msg.accountId,
          }),
        });
        const sendData = (await sendRes.json()) as {
          ok?: boolean;
          delivered?: boolean;
          error?: string;
        };
        deliveredWhatsapp = Boolean(sendRes.ok && sendData.ok && sendData.delivered);
        if (!deliveredWhatsapp) {
          sendError =
            sendData.error ||
            'Falha ao entregar resposta automática via ponte WhatsApp.';
        }
      } catch (err) {
        deliveredWhatsapp = false;
        sendError =
          err instanceof Error && err.message
            ? err.message
            : 'Erro de rede ao enviar resposta automática para o WhatsApp.';
      }

      lastAutoReplyByContactRef.current[contactKey] = Date.now();
      const nowIso = new Date().toISOString();
      updateCrmState((prev) => {
        let next = prev;
        const targetContact = next.contacts.find(
          (c) => canonicalPhoneMatchKey(c.phone) === phoneKey,
        );
        if (targetContact) {
          const ensured = ensureContactConversation(next, targetContact.id, nowIso);
          next = ensured.nextState;
          const aiMsg: CrmMessage = {
            id: `ar-msg-${uid()}`,
            conversationId: ensured.conversationId,
            sender: 'ia',
            senderName: responderLabel,
            body: replyText,
            createdAtIso: nowIso,
            whatsappDelivered: deliveredWhatsapp,
            whatsappError: sendError,
          };
          next = appendMessageToConversation(next, ensured.conversationId, aiMsg);
        }

        const logEntry: CrmAutoResponderLog = {
          id: `ar-log-${uid()}`,
          ruleId: matched.rule.id,
          ruleName: matched.rule.name,
          contactId: targetContact?.id || contact?.id,
          contactName,
          contactPhone: normalized.formatted || msg.phoneDigits,
          matchedKeywords: matched.matchedKeywords,
          incomingExcerpt: msg.body.slice(0, 140),
          fullIncomingBody: msg.body,
          replyExcerpt: replyText.slice(0, 180),
          fullReplyBody: replyText,
          agentName: responderLabel,
          deliveredWhatsapp,
          errorMessage: sendError,
          createdAtIso: nowIso,
        };

        return {
          ...next,
          autoResponderRules: (next.autoResponderRules || []).map((r) =>
            r.id === matched.rule.id
              ? {
                  ...r,
                  triggerCount: (r.triggerCount || 0) + 1,
                  lastTriggeredAtIso: nowIso,
                }
              : r,
          ),
          autoResponderLogs: [logEntry, ...(next.autoResponderLogs || [])].slice(0, 50),
        };
      });
    },
    [updateCrmState],
  );

  const syncIncomingWhatsappMessages = useCallback(
    (incomingList: IncomingBridgeMsg[]) => {
      const fresh = incomingList.filter((m) => !syncedIncomingIdsRef.current.has(m.id));
      if (fresh.length === 0) return;

      fresh.forEach((m) => syncedIncomingIdsRef.current.add(m.id));

      updateCrmState((prev) => {
        let next = prev;
        for (const msg of fresh) {
          const normalized = normalizeWhatsappPhone(msg.phoneDigits);
          const phoneKey = canonicalPhoneMatchKey(normalized.digits);
          let contact = next.contacts.find(
            (c) => canonicalPhoneMatchKey(c.phone) === phoneKey,
          );
          if (!contact) {
            const newContact: CrmContact = {
              id: `ct-${uid()}`,
              name: msg.fromMe
                ? normalized.formatted || `+${msg.phoneDigits}`
                : msg.senderName || normalized.formatted || 'Contato WhatsApp',
              company: '',
              phone: normalized.formatted || `+${msg.phoneDigits}`,
              email: '',
              avatarInitials: getInitials(msg.fromMe ? 'WA' : msg.senderName || 'WA'),
              avatarTone: '#10B981',
              notes: 'Contato sincronizado automaticamente via WhatsApp.',
              createdAtIso: msg.createdAtIso,
              source: 'whatsapp',
              whatsappJid: msg.jid,
            };
            contact = newContact;
            next = {
              ...next,
              contacts: [newContact, ...next.contacts],
            };
          } else if (msg.jid && !contact.whatsappJid) {
            const updatedContact = { ...contact, whatsappJid: msg.jid };
            contact = updatedContact;
            next = {
              ...next,
              contacts: next.contacts.map((c) => (c.id === updatedContact.id ? updatedContact : c)),
            };
          }

          const ensured = ensureContactConversation(next, contact.id, msg.createdAtIso);
          next = ensured.nextState;
          const crmMsg: CrmMessage = {
            id: msg.id,
            conversationId: ensured.conversationId,
            sender: msg.fromMe ? 'humano' : 'cliente',
            senderName: msg.fromMe ? actorName : contact.name,
            body: msg.body,
            createdAtIso: msg.createdAtIso,
            whatsappDelivered: true,
            whatsappAccountId: msg.accountId,
          };
          next = appendMessageToConversation(next, ensured.conversationId, crmMsg);
          const convNow = next.conversations.find((c) => c.id === ensured.conversationId);
          let autoAssignedSector: string | undefined;
          if (!msg.fromMe && convNow && !convNow.assignedSector) {
            const linesNow = normalizeWhatsappLines(
              next.whatsappLines,
              next.connection?.phoneNumber,
            );
            const rulesNow = normalizeSectorRoutingRules(
              next.sectorRoutingRules,
              linesNow,
            );
            const incomingLine = linesNow.find(
              (l) =>
                l.id === msg.accountId ||
                resolveWhatsappSessionAccountId(l) === (msg.accountId || 'default'),
            );
            const scheduleGate = evaluateAutoResponderScheduleGate(
              normalizeAutoResponderSchedule(next.autoResponderSchedule),
              { nowDate: new Date() },
            );
            const loads: Record<string, number> = {};
            next.conversations.forEach((c) => {
              if (c.status !== 'finalizada' && c.whatsappAccountId) {
                loads[c.whatsappAccountId] = (loads[c.whatsappAccountId] || 0) + 1;
              }
            });
            const sectorDecision = evaluateSectorRoutingRule({
              messageText: msg.body,
              rules: rulesNow,
              lines: linesNow,
              incomingLineId: incomingLine?.id,
              isBusinessHours: scheduleGate.isWithinBusinessHours,
              currentLoadsByLineId: loads,
            });
            if (sectorDecision.matched && sectorDecision.sectorName) {
              autoAssignedSector = sectorDecision.sectorName;
            }
          }
          if (msg.accountId || autoAssignedSector) {
            next = {
              ...next,
              conversations: next.conversations.map((conv) =>
                conv.id === ensured.conversationId
                  ? {
                      ...conv,
                      ...(msg.accountId ? { whatsappAccountId: msg.accountId } : {}),
                      ...(autoAssignedSector ? { assignedSector: autoAssignedSector } : {}),
                    }
                  : conv,
              ),
            };
          }
        }
        return next;
      });

      // Evaluate active Lead Flows first; fall back to keyword Auto-Responder if no flow handled the message
      fresh.forEach((msg) => {
        if (!msg.fromMe) {
          void (async () => {
            const handledByFlow = await executeFlowForMessage(msg);
            if (!handledByFlow) {
              await executeAutoResponderForMessage(msg);
            }
          })();
        }
      });
    },
    [actorName, executeAutoResponderForMessage, executeFlowForMessage, updateCrmState],
  );

  const syncSessionsIntoState = useCallback(
    (sessionsList: WhatsappBridgeClientSnapshot[]) => {
      if (!Array.isArray(sessionsList) || sessionsList.length === 0) return;
      setWhatsappSessions(sessionsList);

      const sessionMap = new Map<string, WhatsappBridgeClientSnapshot>();
      sessionsList.forEach((s) => {
        sessionMap.set(s.accountId || 'default', s);
      });

      updateCrmState((prev) => {
        const currentLines = normalizeWhatsappLines(
          prev.whatsappLines,
          prev.connection.phoneNumber,
        );
        let changed = false;
        const nextLines = currentLines.map((line) => {
          const accId = resolveWhatsappSessionAccountId(line);
          const snap = sessionMap.get(accId);
          if (!snap) return line;
          const nextStatus: CrmWhatsappLine['connectionStatus'] =
            snap.status === 'error'
              ? 'disconnected'
              : snap.status === 'qr_ready'
                ? 'connecting'
                : snap.status;
          const nextPhone = snap.phoneNumber || line.phoneNumber;
          const nextProfile = snap.profileName || line.profileName;
          const nextConnectedAt = snap.connectedAtIso || line.connectedAtIso;
          if (
            line.connectionStatus !== nextStatus ||
            line.phoneNumber !== nextPhone ||
            line.profileName !== nextProfile ||
            line.connectedAtIso !== nextConnectedAt ||
            line.mode !== snap.mode
          ) {
            changed = true;
            return {
              ...line,
              connectionStatus: nextStatus,
              phoneNumber: nextPhone,
              profileName: nextProfile,
              connectedAtIso: nextConnectedAt,
              mode: snap.mode,
              evolutionBaseUrl: snap.evolutionBaseUrl || line.evolutionBaseUrl,
              evolutionInstance: snap.evolutionInstance || line.evolutionInstance,
            };
          }
          return line;
        });

        if (!changed) return prev;
        return {
          ...prev,
          whatsappLines: nextLines,
        };
      });
    },
    [updateCrmState],
  );

  const refreshWhatsappStatus = useCallback(
    async (accountId?: string): Promise<boolean> => {
      try {
        const query = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
        const res = await fetch(`/api/crm-apex/whatsapp/status${query}`);
        if (!res.ok) return false;
        const data = await res.json();
        if (data?.ok && data?.whatsapp) {
          const wa = data.whatsapp as WhatsappBridgeClientSnapshot & {
            incomingMessages?: IncomingBridgeMsg[];
          };
          if (!accountId || accountId === 'default') {
            setBridge({
              accountId: wa.accountId || 'default',
              mode: wa.mode,
              status: wa.status,
              qrDataUrl: wa.qrDataUrl,
              qrUpdatedAtIso: wa.qrUpdatedAtIso,
              profileName: wa.profileName,
              phoneNumber: wa.phoneNumber,
              connectedAtIso: wa.connectedAtIso,
              lastError: wa.lastError,
              evolutionBaseUrl: wa.evolutionBaseUrl,
              evolutionInstance: wa.evolutionInstance,
              contactsCount: wa.contactsCount || 0,
              serverSentCount: wa.serverSentCount || 0,
              serverReceivedTodayCount: wa.serverReceivedTodayCount || 0,
              lastCheckedAtIso: wa.lastCheckedAtIso || new Date().toISOString(),
            });
          }
          const allSessions: WhatsappBridgeClientSnapshot[] = Array.isArray(data.sessions)
            ? data.sessions
            : [];
          if (allSessions.length > 0) {
            syncSessionsIntoState(allSessions);
          }
          if (Array.isArray(wa.incomingMessages) && wa.incomingMessages.length > 0) {
            syncIncomingWhatsappMessages(wa.incomingMessages);
          }
          return (
            wa.status === 'connected' ||
            allSessions.some((s) => s.status === 'connected')
          );
        }
      } catch {
        // Keep UI responsive if server status fetch fails momentarily
      }
      return false;
    },
    [syncIncomingWhatsappMessages, syncSessionsIntoState],
  );

  // Fetch initial real WhatsApp bridge status once on mount
  useEffect(() => {
    void refreshWhatsappStatus();
  }, [refreshWhatsappStatus]);

  const anySessionPairing = useMemo(
    () =>
      bridge.status === 'connecting' ||
      bridge.status === 'qr_ready' ||
      whatsappSessions.some((s) => s.status === 'connecting' || s.status === 'qr_ready'),
    [bridge.status, whatsappSessions],
  );

  const anySessionConnected = useMemo(
    () =>
      bridge.status === 'connected' ||
      whatsappSessions.some((s) => s.status === 'connected'),
    [bridge.status, whatsappSessions],
  );

  // Keep polling across CRM tabs: 2.5s while any session is pairing, 5s while connected OR on Painel/WhatsApp
  useEffect(() => {
    if (anySessionPairing) {
      const timer = window.setInterval(() => {
        void refreshWhatsappStatus();
      }, 2500);
      return () => window.clearInterval(timer);
    }
    if (anySessionConnected || subView === 'painel' || subView === 'whatsapp') {
      const timer = window.setInterval(() => {
        void refreshWhatsappStatus();
      }, 5000);
      return () => window.clearInterval(timer);
    }
  }, [anySessionPairing, anySessionConnected, subView, refreshWhatsappStatus]);

  const handleSyncWhatsappContacts = useCallback(
    async (accountId?: string): Promise<DiscoveredBridgeContact[]> => {
      try {
        const query = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
        const res = await fetch(`/api/crm-apex/whatsapp/contacts${query}`);
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          notifyCrm('Não foi possível consultar os contatos do WhatsApp.', false);
          return [];
        }
        const list: DiscoveredBridgeContact[] = Array.isArray(data.contacts)
          ? data.contacts
          : [];
        if (data.whatsapp && (!accountId || accountId === 'default')) {
          setBridge((prev) => ({
            ...prev,
            ...data.whatsapp,
            contactsCount: list.length,
          }));
        }
        if (Array.isArray(data.sessions) && data.sessions.length > 0) {
          syncSessionsIntoState(data.sessions);
        }

        if (list.length === 0) {
          notifyCrm(
            'Nenhum contato do WhatsApp foi sincronizado ainda. Envie ou receba uma mensagem no celular ou aguarde alguns segundos após o pareamento.',
            false,
          );
          return [];
        }

        let added = 0;
        let updated = 0;
        onUpdateState((prev) => {
          const normalizedCrm = normalizeCrmApexState(prev.crmApex);
          const merged = mergeContactsWithSync(
            normalizedCrm.contacts,
            list.map((wc) => ({
              name: wc.name || wc.pushName || wc.formattedPhone,
              phone: wc.formattedPhone || wc.phoneDigits,
              source: 'whatsapp',
              whatsappJid: wc.jid,
            })),
            { defaultSource: 'whatsapp' },
          );
          added = merged.addedCount;
          updated = merged.updatedCount;
          return {
            ...prev,
            crmApex: {
              ...normalizedCrm,
              contacts: merged.contacts,
            },
          };
        });

        notifyCrm(
          `WhatsApp sincronizado: ${added} contato(s) novo(s) e ${updated} atualizado(s) (${list.length} no total).`,
        );
        return list;
      } catch {
        notifyCrm('Erro ao sincronizar contatos do WhatsApp.', false);
        return [];
      }
    },
    [notifyCrm, onUpdateState, syncSessionsIntoState],
  );

  const handleOpenContactChat = (contactId: string) => {
    let convId = '';
    updateCrmState((prev) => {
      const ensured = ensureContactConversation(prev, contactId);
      convId = ensured.conversationId;
      return ensured.nextState;
    });
    if (convId) setTargetConvId(convId);
    onChangeSubView('conversas');
  };

  const runDispatchLot = useCallback(
    async (
      lotId: string,
      options?: {
        initialLot?: CrmDispatchLot;
        broadcastId?: string;
        recurrence?: CrmScheduledBroadcast['recurrence'];
        skippedCount?: number;
        onlyFirstContact?: boolean;
      },
    ) => {
      const lotSnapshot =
        options?.initialLot ||
        (crmStateRef.current.dispatchLots || []).find((l) => l.id === lotId);
      if (!lotSnapshot) return;

      const pendingRecipients = lotSnapshot.recipients.filter((r) => r.status === 'pendente');
      if (pendingRecipients.length === 0) {
        updateCrmState((prev) => ({
          ...prev,
          dispatchLots: (prev.dispatchLots || []).map((l) =>
            l.id === lotId ? finalizeLotIfFinished(l) : l,
          ),
        }));
        return;
      }

      lotControlRef.current[lotId] = 'running';
      setRunningLotId(lotId);
      if (options?.broadcastId) {
        runningBroadcastRef.current = options.broadcastId;
        setRunningBroadcastId(options.broadcastId);
      }

      const startIso = new Date().toISOString();
      updateCrmState((prev) => ({
        ...prev,
        dispatchLots: (prev.dispatchLots || []).map((l) =>
          l.id === lotId ? markLotExecutionStarted(l, startIso) : l,
        ),
      }));

      const results: CrmBroadcastRecipientResult[] = [];
      let sentCount = 0;
      let failedCount = 0;
      let interruptedBy: 'paused' | 'ended' | null = null;
      const isPreview = Boolean(lotSnapshot.isPreviewRun);
      const normalizedBtns = normalizeMessageButtons(lotSnapshot.buttons);

      const readLotControl = (): 'running' | 'paused' | 'ended' | undefined =>
        lotControlRef.current[lotId];

      for (let i = 0; i < pendingRecipients.length; i += 1) {
        const control = readLotControl();
        if (control === 'paused') {
          interruptedBy = 'paused';
          break;
        }
        if (control === 'ended') {
          interruptedBy = 'ended';
          break;
        }

        const rec = pendingRecipients[i];
        const renderedBody = rec.renderedBody || lotSnapshot.messageTemplate;
        const whatsappText = formatMessageWithButtonsForWhatsapp(renderedBody, normalizedBtns);
        const sentAtIso = new Date().toISOString();
        let delivered = false;
        let errorMessage: string | undefined;

        if (isPreview) {
          delivered = true;
        } else {
          try {
            const sendRes = await fetch('/api/crm-apex/whatsapp/send', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'apex-ui',
              },
              body: JSON.stringify({
                phone: rec.phoneDigits,
                jid: rec.whatsappJid,
                text: whatsappText,
                buttons: normalizedBtns.length > 0 ? normalizedBtns : undefined,
              }),
            });
            const sendData = (await sendRes.json()) as {
              ok?: boolean;
              delivered?: boolean;
              error?: string;
            };
            delivered = Boolean(sendRes.ok && sendData.ok && sendData.delivered);
            if (!delivered) {
              errorMessage =
                sendData.error ||
                'WhatsApp desconectado ou indisponível no momento do disparo.';
            }
          } catch (err) {
            delivered = false;
            errorMessage =
              err instanceof Error && err.message
                ? err.message
                : 'Erro de conexão ao tentar enviar via ponte WhatsApp.';
          }
        }

        if (delivered) sentCount += 1;
        else failedCount += 1;

        results.push({
          contactId: rec.contato_id,
          contactName: rec.contactName,
          contactPhone: rec.contactPhone,
          status: delivered ? 'enviado' : 'falha',
          renderedBody,
          errorMessage,
          sentAtIso,
        });

        const attendanceContext: CrmAttendanceContextIds = {
          empresa_id: lotSnapshot.empresa_id,
          nicho_id: lotSnapshot.nicho_id,
          fluxo_id: lotSnapshot.fluxo_id,
          campanha_id: lotSnapshot.campanha_id,
          lote_id: lotSnapshot.id,
          contato_id: rec.contato_id,
          contextKey: rec.contextKey,
          empresaNome: lotSnapshot.empresaNome,
          nichoLabel: lotSnapshot.nichoLabel,
          fluxoNome: lotSnapshot.fluxoNome,
          campanhaTitulo: lotSnapshot.campanhaTitulo,
          loteCodigo: lotSnapshot.codigo,
        };

        updateCrmState((prev) => {
          let next: CrmApexState = {
            ...prev,
            dispatchLots: (prev.dispatchLots || []).map((l) =>
              l.id === lotId
                ? recordLotRecipientDelivery(l, rec.contato_id, {
                    delivered,
                    renderedBody,
                    errorMessage,
                    nowIso: sentAtIso,
                  })
                : l,
            ),
            isolatedAttendanceMemory: delivered
              ? appendIsolatedAttendanceMessage(
                  prev.isolatedAttendanceMemory,
                  attendanceContext,
                  rec.phoneKey,
                  {
                    sender: 'humano',
                    senderName: `${lotSnapshot.empresaNome} · Lote ${lotSnapshot.codigo}`,
                    body: renderedBody,
                    createdAtIso: sentAtIso,
                  },
                )
              : prev.isolatedAttendanceMemory,
          };

          const existingContact = next.contacts.find((c) => c.id === rec.contato_id);
          if (existingContact) {
            const ensured = ensureContactConversation(next, existingContact.id, sentAtIso);
            const msg: CrmMessage = {
              id: `bcast-msg-${uid()}`,
              conversationId: ensured.conversationId,
              sender: 'humano',
              senderName: isPreview
                ? `${lotSnapshot.empresaNome} · Lote ${lotSnapshot.codigo} (Prévia)`
                : `${lotSnapshot.empresaNome} · Lote ${lotSnapshot.codigo}`,
              body: renderedBody,
              createdAtIso: sentAtIso,
              whatsappDelivered: delivered,
              whatsappError: errorMessage,
              buttons: normalizedBtns.length > 0 ? normalizedBtns : undefined,
              isFirstContactTemplate: Boolean(options?.onlyFirstContact),
              attendanceContext,
            };
            next = appendMessageToConversation(ensured.nextState, ensured.conversationId, msg);
            next = {
              ...next,
              conversations: next.conversations.map((conv) =>
                conv.id === ensured.conversationId
                  ? { ...conv, activeAttendanceContext: attendanceContext }
                  : conv,
              ),
            };
          }
          return next;
        });

        // Wait configured interval in live mode, checking pause/end every 250ms
        if (!isPreview && i + 1 < pendingRecipients.length) {
          const totalWaitMs = Math.max(1000, (lotSnapshot.intervalSeconds || 4) * 1000);
          let elapsed = 0;
          while (elapsed < totalWaitMs) {
            const ctrl = readLotControl();
            if (ctrl === 'paused' || ctrl === 'ended') break;
            await new Promise((resolve) => window.setTimeout(resolve, 250));
            elapsed += 250;
          }
        }
      }

      const finishedIso = new Date().toISOString();
      updateCrmState((prev) => {
        const nextLots = (prev.dispatchLots || []).map((l) => {
          if (l.id !== lotId) return l;
          if (interruptedBy === 'paused') return pauseDispatchLot(l, finishedIso);
          if (interruptedBy === 'ended') return terminateDispatchLot(l, finishedIso);
          return finalizeLotIfFinished(l, finishedIso);
        });

        const nextRegistry =
          results.length > 0
            ? recordBroadcastDispatchResults(
                prev.dispatchedRegistry,
                lotSnapshot.campanha_id,
                `${lotSnapshot.campanhaTitulo} (${lotSnapshot.codigo})`,
                results,
              )
            : prev.dispatchedRegistry;

        const nextBroadcasts = options?.broadcastId
          ? (prev.scheduledBroadcasts || []).map((b) => {
              if (b.id !== options.broadcastId) return b;
              const nextRecurringIso =
                !isPreview && !interruptedBy && b.recurrence !== 'unico'
                  ? computeNextRecurrenceIso(finishedIso, b.recurrence)
                  : null;
              const finalStatus: CrmBroadcastStatus =
                interruptedBy === 'paused'
                  ? 'pausado'
                  : interruptedBy === 'ended'
                    ? 'cancelado'
                    : nextRecurringIso && sentCount > 0
                      ? 'agendado'
                      : failedCount === 0
                        ? 'concluido'
                        : sentCount > 0
                          ? 'parcial'
                          : 'falha';
              return {
                ...b,
                status: finalStatus,
                scheduledForIso: nextRecurringIso || b.scheduledForIso,
                lastRunAtIso: finishedIso,
                updatedAtIso: finishedIso,
                totalRecipients: lotSnapshot.totalContacts,
                sentCount,
                failedCount,
                results,
              };
            })
          : prev.scheduledBroadcasts;

        return {
          ...prev,
          dispatchLots: nextLots,
          dispatchedRegistry: nextRegistry,
          scheduledBroadcasts: nextBroadcasts,
        };
      });

      if (lotControlRef.current[lotId] === 'running') {
        delete lotControlRef.current[lotId];
      }
      setRunningLotId((cur) => (cur === lotId ? null : cur));
      if (options?.broadcastId && runningBroadcastRef.current === options.broadcastId) {
        runningBroadcastRef.current = null;
        setRunningBroadcastId(null);
      }

      const skippedSuffix =
        options?.skippedCount && options.skippedCount > 0
          ? ` (${options.skippedCount} já disparado(s) pulados)`
          : '';

      if (interruptedBy === 'paused') {
        notifyCrm(`Lote ${lotSnapshot.codigo} pausado (${sentCount} enviada(s) até o momento).`);
      } else if (interruptedBy === 'ended') {
        notifyCrm(`Lote ${lotSnapshot.codigo} encerrado (${sentCount} enviada(s)).`);
      } else if (isPreview) {
        notifyCrm(
          `Lote ${lotSnapshot.codigo} concluído em modo prévia (${lotSnapshot.empresaNome}): ${sentCount} contato(s) registrados${skippedSuffix}.`,
        );
      } else if (failedCount === 0) {
        notifyCrm(
          `Lote ${lotSnapshot.codigo} concluído (${lotSnapshot.empresaNome}): ${sentCount} mensagem(ns) entregue(s)${skippedSuffix}.`,
        );
      } else if (sentCount > 0) {
        notifyCrm(
          `Lote ${lotSnapshot.codigo} finalizado parcialmente: ${sentCount} enviada(s) e ${failedCount} falha(s)${skippedSuffix}.`,
          false,
        );
      } else {
        notifyCrm(
          `Lote ${lotSnapshot.codigo} finalizado com ${failedCount} falha(s). Conecte o WhatsApp para entregar ao celular.`,
          false,
        );
      }
    },
    [notifyCrm, updateCrmState],
  );

  const handlePauseLot = useCallback(
    (lotId: string) => {
      lotControlRef.current[lotId] = 'paused';
      const nowIso = new Date().toISOString();
      updateCrmState((prev) => ({
        ...prev,
        dispatchLots: (prev.dispatchLots || []).map((l) =>
          l.id === lotId ? pauseDispatchLot(l, nowIso) : l,
        ),
      }));
      notifyCrm('Lote pausado. Você pode retomar o envio dos contatos pendentes quando quiser.');
    },
    [notifyCrm, updateCrmState],
  );

  const handleResumeLot = useCallback(
    async (lotId: string) => {
      const target = (crmStateRef.current.dispatchLots || []).find((l) => l.id === lotId);
      if (!target || target.status !== 'pausado') return;
      const resumed = resumeDispatchLot(target, new Date().toISOString());
      updateCrmState((prev) => ({
        ...prev,
        dispatchLots: (prev.dispatchLots || []).map((l) => (l.id === lotId ? resumed : l)),
      }));
      if (resumed.pendingCount > 0) {
        await runDispatchLot(lotId, { initialLot: resumed });
      } else {
        notifyCrm(`Lote ${target.codigo} não possui mais contatos pendentes.`);
      }
    },
    [notifyCrm, runDispatchLot, updateCrmState],
  );

  const handleTerminateLot = useCallback(
    (lotId: string) => {
      lotControlRef.current[lotId] = 'ended';
      const nowIso = new Date().toISOString();
      updateCrmState((prev) => {
        const nextMemory = { ...(prev.isolatedAttendanceMemory || {}) };
        for (const [key, thread] of Object.entries(nextMemory)) {
          if (thread.lote_id === lotId) {
            nextMemory[key] = { ...thread, status: 'encerrado', updatedAtIso: nowIso };
          }
        }
        return {
          ...prev,
          isolatedAttendanceMemory: nextMemory,
          dispatchLots: (prev.dispatchLots || []).map((l) =>
            l.id === lotId ? terminateDispatchLot(l, nowIso) : l,
          ),
        };
      });
      notifyCrm('Lote encerrado definitivamente. Contatos pendentes foram cancelados e o histórico foi preservado.');
    },
    [notifyCrm, updateCrmState],
  );

  const executeScheduledBroadcast = useCallback(
    async (
      broadcastId: string,
      options?: {
        simulatePreview?: boolean;
        inlineBroadcast?: CrmScheduledBroadcast;
      },
    ) => {
      if (runningBroadcastRef.current) return;
      const current = crmStateRef.current;
      const target =
        options?.inlineBroadcast ||
        (current.scheduledBroadcasts || []).find((b) => b.id === broadcastId);
      if (!target) return;

      const allRecipients = resolveBroadcastRecipients(target, current, state.c || []);
      const dispatchedRegistry = buildDispatchedContactsRegistry(
        current.dispatchedRegistry,
        current.scheduledBroadcasts || [],
      );
      const policyResult = filterRecipientsByResendPolicy(
        allRecipients,
        dispatchedRegistry,
        Boolean(target.allowResendToDispatched),
      );
      const recipients = policyResult.eligibleRecipients;
      const skippedCount = policyResult.skippedAlreadyDispatched.length;

      if (allRecipients.length > 0 && recipients.length === 0) {
        notifyCrm(
          `Todos os ${allRecipients.length} contato(s) deste público já receberam disparo. Ative "Disparar novamente" para reenviar aos mesmos números.`,
          false,
        );
        return;
      }

      // Resolve company, niche and flow for strict pre-dispatch validation
      const companyOptions = buildCrmCompanyOptions(
        state.c || [],
        state.config.prest,
        current.businessProfile?.businessName,
      );
      const resolvedCompany = target.empresa_id
        ? companyOptions.find((c) => c.id === target.empresa_id) || null
        : companyOptions.find((c) => c.active) || null;
      const resolvedFlow = target.fluxo_id
        ? (current.flows || []).find((f) => f.id === target.fluxo_id) || null
        : (current.flows || []).find(
            (f) =>
              f.enabled &&
              (!resolvedCompany || !f.empresa_id || f.empresa_id === resolvedCompany.id) &&
              (!target.nicho_id || f.nicheId === target.nicho_id),
          ) || null;
      const resolvedNicheId =
        target.nicho_id ||
        resolvedFlow?.nicheId ||
        current.businessProfile?.nicheId ||
        'contabilidade';

      const validation = validatePreDispatchConfiguration({
        company: resolvedCompany,
        nicheId: resolvedNicheId,
        flow: resolvedFlow,
        messageTemplate: target.messageTemplate,
        recipients,
        intervalSeconds: target.intervalSeconds || 4,
        dispatchMode: target.dispatchMode === 'imediato' ? 'imediato' : 'agendado',
        scheduledForIso: target.scheduledForIso,
      });

      if (!validation.valid || !resolvedCompany || !resolvedFlow) {
        const firstIssue =
          validation.errors[0]?.message ||
          'Corrija as inconsistências de empresa, nicho, fluxo ou contatos antes de iniciar o disparo.';
        notifyCrm(`Disparo bloqueado pela validação: ${firstIssue}`, false);
        return;
      }

      const isPreview = Boolean(options?.simulatePreview);
      const nichePreset = getNichePreset(resolvedNicheId);
      const nowIso = new Date().toISOString();

      // ALWAYS generate a brand-new independent Dispatch Lot (lote_id)
      const newLot = createIndependentDispatchLot({
        campanha_id: target.id,
        campanhaTitulo: target.title,
        empresa_id: resolvedCompany.id,
        empresaNome: resolvedCompany.name,
        nicho_id: resolvedNicheId,
        nichoLabel: nichePreset.shortLabel,
        fluxo_id: resolvedFlow.id,
        fluxoNome: resolvedFlow.name,
        dispatchMode: target.dispatchMode === 'imediato' ? 'imediato' : 'agendado',
        isPreviewRun: isPreview,
        createdBy: target.createdBy || actorName || 'Equipe APEX',
        intervalSeconds: target.intervalSeconds || 4,
        messageTemplate: target.messageTemplate,
        buttons: target.buttons,
        recipients,
        nowIso,
      });

      const enrichedBroadcast: CrmScheduledBroadcast = {
        ...target,
        empresa_id: resolvedCompany.id,
        empresaNome: resolvedCompany.name,
        nicho_id: resolvedNicheId,
        nichoLabel: nichePreset.shortLabel,
        fluxo_id: resolvedFlow.id,
        fluxoNome: resolvedFlow.name,
        status: 'enviando',
        totalRecipients: recipients.length,
        updatedAtIso: nowIso,
      };

      updateCrmState((prev) => {
        const list = prev.scheduledBroadcasts || [];
        const exists = list.some((b) => b.id === target.id);
        const nextBroadcasts = exists
          ? list.map((b) => (b.id === target.id ? enrichedBroadcast : b))
          : [enrichedBroadcast, ...list];
        return {
          ...prev,
          scheduledBroadcasts: nextBroadcasts,
          dispatchLots: [newLot, ...(prev.dispatchLots || [])].slice(0, 120),
        };
      });

      await runDispatchLot(newLot.id, {
        initialLot: newLot,
        broadcastId: target.id,
        recurrence: target.recurrence,
        skippedCount,
        onlyFirstContact: target.audienceType === 'nunca_enviei',
      });
    },
    [actorName, notifyCrm, runDispatchLot, state.c, state.config.prest, updateCrmState],
  );

  // Automatic scheduler: executes due broadcasts every 15s when any WhatsApp is connected
  useEffect(() => {
    if (!anySessionConnected) return;
    const timer = window.setInterval(() => {
      if (runningBroadcastRef.current) return;
      const due = findDueScheduledBroadcasts(crmStateRef.current.scheduledBroadcasts || []);
      if (due.length > 0) {
        void executeScheduledBroadcast(due[0].id);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [anySessionConnected, executeScheduledBroadcast]);

  const resolvedRoute = useMemo(() => resolveCrmHubRoute(subView), [subView]);
  const commandSummary = useMemo(() => computeCrmCommandSummary(crmState), [crmState]);
  const normalizedWhatsappLines = useMemo(
    () => normalizeWhatsappLines(crmState.whatsappLines, bridge.phoneNumber),
    [crmState.whatsappLines, bridge.phoneNumber],
  );
  const connectedSessionsCount = useMemo(() => {
    const count = whatsappSessions.filter((s) => s.status === 'connected').length;
    if (count > 0) return count;
    return bridge.status === 'connected' ? 1 : 0;
  }, [whatsappSessions, bridge.status]);
  const whatsappConnected = anySessionConnected;
  const activeSettingsTab =
    resolvedRoute.settingsTab === 'whatsapp' ? 'whatsapp' : settingsLocalTab;

  const HUB_ICONS: Record<CrmPrimaryHubId, React.ComponentType<{ className?: string }>> = {
    painel: Activity,
    conversas: MessageSquare,
    kanban: KanbanSquare,
    disparos_agendados: CalendarClock,
    contatos: Contact2,
    auto_responder: Zap,
    configuracoes_crm: Settings,
  };

  const getHubCount = (hubId: CrmPrimaryHubId): number | null => {
    if (hubId === 'conversas') return commandSummary.unreadConversationsCount || null;
    if (hubId === 'kanban') return commandSummary.openDealsCount || null;
    if (hubId === 'disparos_agendados')
      return commandSummary.scheduledBroadcastsPendingCount || null;
    if (hubId === 'contatos') return commandSummary.contactsCount || null;
    return null;
  };

  const segBtnClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
      active
        ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40] shadow-xs'
        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
    }`;

  return (
    <div
      className="min-h-[calc(100vh-58px)] w-full apex-crm-canvas text-slate-900 dark:text-slate-100 flex flex-col"
      data-testid="crm-apex-root"
    >
      {/* Slim Contextual Top Command Strip */}
      <div className="border-b border-slate-200 dark:border-slate-800 apex-crm-header px-5 pt-3.5 pb-0">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
              {resolvedRoute.hub.title}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
              {resolvedRoute.hub.subtitle}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              data-testid="crm-quick-search-btn"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1B33] px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-900 dark:hover:text-white transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Buscar no CRM</span>
              <span className="hidden sm:inline text-[10px] font-mono text-slate-400 dark:text-slate-500">
                Alt K
              </span>
            </button>

            <button
              type="button"
              onClick={() => setQuickLeadOpen(true)}
              data-testid="crm-quick-lead-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40] px-3 py-1.5 text-xs font-bold hover:opacity-95 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Novo Lead</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeSubView('whatsapp')}
              data-testid="crm-whatsapp-status-btn"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                whatsappConnected
                  ? 'border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/16 text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#111A2E] text-slate-700 dark:text-slate-200 hover:border-teal-400 dark:hover:border-teal-500'
              }`}
            >
              {whatsappConnected ? (
                <>
                  <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                  <span>
                    {connectedSessionsCount > 1
                      ? `${connectedSessionsCount} WhatsApps ativos`
                      : `WhatsApp ativo${bridge.phoneNumber ? ` · ${bridge.phoneNumber}` : ''}`}
                  </span>
                </>
              ) : (
                <>
                  <QrCode className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                  <span>Conectar WhatsApp</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Direct 7-Hub Horizontal Navigation Bar (1-click switching across the whole CRM) */}
        <div
          role="tablist"
          aria-label="Módulos do CRM APEX"
          data-testid="crm-hub-tabs"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar -mb-px"
        >
          {CRM_PRIMARY_HUBS.map((hub) => {
            const Icon = HUB_ICONS[hub.id];
            const active = resolvedRoute.hubId === hub.id;
            const count = getHubCount(hub.id);
            return (
              <button
                key={hub.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`crm-hub-tab-${hub.id}`}
                onClick={() => onChangeSubView(hub.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#0B1F40] dark:border-[#E8C15A] text-[#0B1F40] dark:text-[#E8C15A]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{hub.shortLabel}</span>
                {count !== null && (
                  <span
                    className={`text-[11px] font-mono-num tabular-nums ${
                      hub.id === 'conversas'
                        ? 'text-teal-700 dark:text-teal-300 font-extrabold'
                        : 'text-slate-400 dark:text-slate-500 font-semibold'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Hub Workspace */}
      <div className="flex-1 p-4 sm:p-5 overflow-x-hidden">
        {/* 1. VISÃO GERAL HUB (Resumo + Monitoramento + Performance/Histórico IA) */}
        {resolvedRoute.hubId === 'painel' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33] overflow-x-auto"
                data-testid="crm-overview-subtabs"
              >
                <button
                  type="button"
                  data-testid="crm-subtab-resumo"
                  onClick={() => onChangeSubView('painel')}
                  className={segBtnClass(resolvedRoute.overviewTab === 'resumo')}
                >
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Resumo & Métricas</span>
                </button>
                <button
                  type="button"
                  data-testid="crm-subtab-monitoramento"
                  onClick={() => onChangeSubView('monitoramento_whatsapp')}
                  className={segBtnClass(resolvedRoute.overviewTab === 'monitoramento')}
                >
                  <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Monitoramento & Transbordos</span>
                  {commandSummary.waitingOverflowCount > 0 && (
                    <span className="font-mono-num tabular-nums opacity-85">
                      ({commandSummary.waitingOverflowCount})
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  data-testid="crm-subtab-performance-whatsapp"
                  onClick={() => onChangeSubView('performance_whatsapp')}
                  className={segBtnClass(resolvedRoute.overviewTab === 'performance_whatsapp')}
                >
                  <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Performance WhatsApp</span>
                </button>
                <button
                  type="button"
                  data-testid="crm-subtab-ia-relatorios"
                  onClick={() => onChangeSubView('performance_ia')}
                  className={segBtnClass(resolvedRoute.overviewTab === 'ia_relatorios')}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Performance & Logs IA</span>
                </button>
              </div>

              {resolvedRoute.overviewTab === 'ia_relatorios' && (
                <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33]">
                  <button
                    type="button"
                    data-testid="crm-ai-mode-performance"
                    onClick={() => onChangeSubView('performance_ia')}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      resolvedRoute.aiReportMode === 'performance'
                        ? 'bg-slate-900 dark:bg-slate-700 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Indicadores & SLA
                  </button>
                  <button
                    type="button"
                    data-testid="crm-ai-mode-historico"
                    onClick={() => onChangeSubView('historico_ia')}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      resolvedRoute.aiReportMode === 'historico'
                        ? 'bg-slate-900 dark:bg-slate-700 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Histórico de Mensagens
                  </button>
                </div>
              )}
            </div>

            {resolvedRoute.overviewTab === 'resumo' && (
              <div className="space-y-4">
                <CrmOverviewStrip
                  summary={commandSummary}
                  whatsappConnected={whatsappConnected}
                  onNavigateSubView={onChangeSubView}
                  onOpenQuickLead={() => setQuickLeadOpen(true)}
                />
                <CrmWhatsappMetricsPanel
                  crmState={crmState}
                  bridge={bridge}
                  compactMode
                  onRefreshStatus={refreshWhatsappStatus}
                  onNavigateSubView={onChangeSubView}
                  onOpenContactChat={handleOpenContactChat}
                />
              </div>
            )}

            {resolvedRoute.overviewTab === 'monitoramento' && (
              <CrmWhatsappMonitoringPanel
                crmState={crmState}
                bridge={bridge}
                onRefreshStatus={refreshWhatsappStatus}
                onUpdateCrmState={updateCrmState}
                onNavigateSubView={onChangeSubView}
                onOpenContactChat={handleOpenContactChat}
                onNotify={notifyCrm}
              />
            )}

            {resolvedRoute.overviewTab === 'performance_whatsapp' && (
              <CrmWhatsappPerformanceView
                crmState={crmState}
                sessions={whatsappSessions}
                onRefreshStatus={async () => {
                  await refreshWhatsappStatus();
                }}
                onNavigateSubView={onChangeSubView}
                onOpenSectorRoutingSettings={() => {
                  setSettingsLocalTab('roteamento_setores');
                  onChangeSubView('configuracoes_crm');
                }}
              />
            )}

            {resolvedRoute.overviewTab === 'ia_relatorios' &&
              resolvedRoute.aiReportMode === 'performance' && (
                <div className="space-y-4">
                  <CrmServicePerformanceReport
                    crmState={crmState}
                    onUpdateCrmState={updateCrmState}
                    onNotify={notifyCrm}
                  />
                  <CrmAiPerformancePanel
                    crmState={crmState}
                    onNavigateSubView={onChangeSubView}
                  />
                </div>
              )}

            {resolvedRoute.overviewTab === 'ia_relatorios' &&
              resolvedRoute.aiReportMode === 'historico' && (
                <CrmAiMessageHistoryPanel
                  crmState={crmState}
                  onOpenContactChat={handleOpenContactChat}
                  onNavigateSubView={onChangeSubView}
                  onNotify={notifyCrm}
                />
              )}
          </div>
        )}

        {/* 2. CONVERSAS HUB */}
        {resolvedRoute.hubId === 'conversas' && (
          <CrmInboxView
            key={targetConvId || 'inbox-default'}
            crmState={crmState}
            actorName={actorName}
            whatsappConnected={whatsappConnected}
            whatsappSessions={whatsappSessions}
            whatsappLines={normalizedWhatsappLines}
            initialConversationId={targetConvId}
            onUpdateCrmState={updateCrmState}
            onOpenWhatsappConnect={() => onChangeSubView('whatsapp')}
            onScheduleFromConversation={
              onScheduleFromConversation
                ? (draft) =>
                    onScheduleFromConversation({
                      ...draft,
                      source: 'conversa',
                    })
                : undefined
            }
            onRefreshWhatsappStatus={refreshWhatsappStatus}
            onNotify={notifyCrm}
          />
        )}

        {/* 3. FUNIL KANBAN HUB */}
        {resolvedRoute.hubId === 'kanban' && (
          <CrmKanbanView
            crmState={crmState}
            actorName={actorName}
            onUpdateCrmState={updateCrmState}
            onOpenContactChat={handleOpenContactChat}
            onScheduleBroadcastForStage={(stageId) => {
              setBroadcastStageDraft(stageId);
              onChangeSubView('disparos_agendados');
            }}
            onNotify={notifyCrm}
          />
        )}

        {/* 4. DISPAROS HUB */}
        {resolvedRoute.hubId === 'disparos_agendados' && (
          <CrmScheduledBroadcastsView
            crmState={crmState}
            erpClients={state.c || []}
            officeProfile={state.config.prest}
            actorName={actorName}
            whatsappConnected={whatsappConnected}
            runningBroadcastId={runningBroadcastId}
            runningLotId={runningLotId}
            initialStageFilter={broadcastStageDraft}
            onConsumeInitialStage={() => setBroadcastStageDraft(null)}
            onUpdateCrmState={updateCrmState}
            onExecuteBroadcast={executeScheduledBroadcast}
            onPauseLot={handlePauseLot}
            onResumeLot={handleResumeLot}
            onTerminateLot={handleTerminateLot}
            onOpenFlowBuilder={(flowId) => {
              if (flowId) setPendingFlowId(flowId);
              onChangeSubView('fluxos');
            }}
            onOpenContactChat={handleOpenContactChat}
            onOpenWhatsappConnect={() => onChangeSubView('whatsapp')}
            onNotify={notifyCrm}
          />
        )}

        {/* 5. CONTATOS HUB (Base + Exportação + Importação/Sync reunidos) */}
        {resolvedRoute.hubId === 'contatos' && (
          <div className="space-y-4">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33]"
              data-testid="crm-contacts-subtabs"
            >
              <button
                type="button"
                data-testid="crm-subtab-contatos-base"
                onClick={() => onChangeSubView('contatos')}
                className={segBtnClass(resolvedRoute.contactsTab === 'base')}
              >
                <Contact2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Base & Exportação</span>
              </button>
              <button
                type="button"
                data-testid="crm-subtab-contatos-importacao"
                onClick={() => onChangeSubView('importacao_sync')}
                className={segBtnClass(resolvedRoute.contactsTab === 'importacao')}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Importação & Sincronização</span>
              </button>
            </div>

            {resolvedRoute.contactsTab === 'base' ? (
              <CrmContactsView
                crmState={crmState}
                erpClients={state.c || []}
                whatsappBridge={bridge}
                onUpdateCrmState={updateCrmState}
                onSyncWhatsappContacts={handleSyncWhatsappContacts}
                onOpenContactChat={handleOpenContactChat}
                onOpenWhatsappConnect={() => onChangeSubView('whatsapp')}
                onNotify={notifyCrm}
              />
            ) : (
              <CrmImportSyncView
                crmState={crmState}
                whatsappBridge={bridge}
                onUpdateCrmState={updateCrmState}
                onSyncWhatsappContacts={handleSyncWhatsappContacts}
                onOpenContactsList={() => onChangeSubView('contatos')}
                onOpenWhatsappConnect={() => onChangeSubView('whatsapp')}
                onNotify={notifyCrm}
              />
            )}
          </div>
        )}

        {/* 6. AUTOMAÇÃO & IA HUB (Auto-Responder + Fluxos + Agente IA + Instruções) */}
        {resolvedRoute.hubId === 'auto_responder' && (
          <div className="space-y-4">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33] overflow-x-auto max-w-full"
              data-testid="crm-automation-subtabs"
            >
              <button
                type="button"
                data-testid="crm-subtab-auto-responder"
                onClick={() => onChangeSubView('auto_responder')}
                className={segBtnClass(resolvedRoute.automationTab === 'auto_responder')}
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Auto-Responder</span>
              </button>
              <button
                type="button"
                data-testid="crm-subtab-fluxos"
                onClick={() => onChangeSubView('fluxos')}
                className={segBtnClass(resolvedRoute.automationTab === 'fluxos')}
              >
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Fluxos</span>
              </button>
              <button
                type="button"
                data-testid="crm-subtab-agente-ia"
                onClick={() => onChangeSubView('agentes_ia')}
                className={segBtnClass(resolvedRoute.automationTab === 'agente_ia')}
              >
                <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Agente de IA</span>
              </button>
              <button
                type="button"
                data-testid="crm-subtab-instrucoes-ia"
                onClick={() => onChangeSubView('instrucoes_ia')}
                className={segBtnClass(resolvedRoute.automationTab === 'instrucoes_ia')}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Instruções & Tom</span>
              </button>
            </div>

            {resolvedRoute.automationTab === 'auto_responder' && (
              <CrmAutoResponderView
                crmState={crmState}
                whatsappConnected={whatsappConnected}
                onUpdateCrmState={updateCrmState}
                onOpenAiAgentSettings={() => onChangeSubView('agentes_ia')}
                onOpenSystemInstructions={() => onChangeSubView('instrucoes_ia')}
                onOpenFlowBuilder={() => onChangeSubView('fluxos')}
                onOpenWhatsappConnect={() => onChangeSubView('whatsapp')}
                onNotify={notifyCrm}
              />
            )}

            {resolvedRoute.automationTab === 'fluxos' && (
              <CrmFlowBuilderView
                crmState={crmState}
                erpClients={state.c || []}
                officeProfile={state.config.prest}
                whatsappConnected={whatsappConnected}
                initialSelectedFlowId={pendingFlowId}
                onConsumeInitialFlowId={() => setPendingFlowId(null)}
                onUpdateCrmState={updateCrmState}
                onOpenAutoResponder={() => onChangeSubView('auto_responder')}
                onOpenAiAgentSettings={() => onChangeSubView('agentes_ia')}
                onOpenWhatsappConnect={() => onChangeSubView('whatsapp')}
                onNotify={notifyCrm}
              />
            )}

            {resolvedRoute.automationTab === 'agente_ia' && (
              <IA_Agent_Settings
                crmState={crmState}
                onUpdateCrmState={updateCrmState}
                onNotify={notifyCrm}
              />
            )}

            {resolvedRoute.automationTab === 'instrucoes_ia' && (
              <CrmAiSystemInstructionsManager
                crmState={crmState}
                officeProfile={state.config.prest}
                onUpdateCrmState={updateCrmState}
                onOpenAutoResponder={() => onChangeSubView('auto_responder')}
                onNotify={notifyCrm}
              />
            )}
          </div>
        )}

        {/* 7. CONFIGURAÇÕES HUB (WhatsApp QR Code + Transbordo + Nicho) */}
        {resolvedRoute.hubId === 'configuracoes_crm' && (
          <div className="space-y-4">
            <div
              className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33] overflow-x-auto max-w-full"
              data-testid="crm-settings-subtabs"
            >
              <button
                type="button"
                data-testid="crm-subtab-whatsapp"
                onClick={() => onChangeSubView('whatsapp')}
                className={segBtnClass(activeSettingsTab === 'whatsapp')}
              >
                <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                <span>WhatsApp & QR Code</span>
              </button>
              <button
                type="button"
                data-testid="crm-subtab-roteamento-setores"
                onClick={() => {
                  setSettingsLocalTab('roteamento_setores');
                  if (subView !== 'configuracoes_crm') onChangeSubView('configuracoes_crm');
                }}
                className={segBtnClass(activeSettingsTab === 'roteamento_setores')}
              >
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Regras por Setor</span>
              </button>
              <button
                type="button"
                data-testid="crm-subtab-transbordo"
                onClick={() => {
                  setSettingsLocalTab('transbordo');
                  if (subView !== 'configuracoes_crm') onChangeSubView('configuracoes_crm');
                }}
                className={segBtnClass(activeSettingsTab === 'transbordo')}
              >
                <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Transbordo & Palavras-chave</span>
              </button>
              <button
                type="button"
                data-testid="crm-subtab-nicho"
                onClick={() => {
                  setSettingsLocalTab('nicho');
                  if (subView !== 'configuracoes_crm') onChangeSubView('configuracoes_crm');
                }}
                className={segBtnClass(activeSettingsTab === 'nicho')}
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Nicho & Base IA</span>
              </button>
            </div>

            {activeSettingsTab === 'roteamento_setores' && (
              <CrmSectorRoutingSettingsPanel
                crmState={crmState}
                onUpdateCrmState={updateCrmState}
                onOpenWhatsappConnect={() => onChangeSubView('whatsapp')}
                onOpenPerformanceWhatsapp={() => onChangeSubView('performance_whatsapp')}
                onNotify={notifyCrm}
              />
            )}

            {activeSettingsTab === 'whatsapp' && (
              <CrmWhatsappConnectView
                bridge={bridge}
                sessions={whatsappSessions}
                lines={normalizedWhatsappLines}
                onUpdateLines={(updater) =>
                  updateCrmState((prev) => ({
                    ...prev,
                    whatsappLines: updater(
                      normalizeWhatsappLines(prev.whatsappLines, bridge.phoneNumber),
                    ),
                  }))
                }
                onRefreshStatus={async (accountId) => {
                  await refreshWhatsappStatus(accountId);
                }}
                onBridgeUpdated={(snapshot, allSessions) => {
                  if (!snapshot.accountId || snapshot.accountId === 'default') {
                    setBridge(snapshot);
                  }
                  if (Array.isArray(allSessions) && allSessions.length > 0) {
                    syncSessionsIntoState(allSessions);
                  }
                }}
                onSyncWhatsappContacts={async (accountId) => {
                  await handleSyncWhatsappContacts(accountId);
                }}
                onOpenConversations={() => onChangeSubView('conversas')}
                onNotify={notifyCrm}
              />
            )}

            {activeSettingsTab === 'transbordo' && (
              <div className="space-y-4">
                <CrmSimplifiedKeywordRoutingPanel
                  crmState={crmState}
                  onUpdateCrmState={updateCrmState}
                  onOpenMonitoringPanel={() => onChangeSubView('monitoramento_whatsapp')}
                  onNotify={notifyCrm}
                />

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedRouting((v) => !v)}
                    data-testid="crm-toggle-advanced-routing"
                    aria-expanded={showAdvancedRouting}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        Configurações avançadas de WhatsApp, Intenção por IA e SLA
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Gerenciar presença de atendentes, limites simultâneos, fallback e regras híbridas por status do fluxo
                      </div>
                    </div>
                    {showAdvancedRouting ? (
                      <ChevronUp className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                    )}
                  </button>

                  {showAdvancedRouting && (
                    <div className="p-4 border-t border-slate-200 dark:border-slate-800">
                      <CrmWhatsappRoutingConfigPanel
                        crmState={crmState}
                        onUpdateCrmState={updateCrmState}
                        onOpenMonitoringPanel={() => onChangeSubView('monitoramento_whatsapp')}
                        onNotify={notifyCrm}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeSettingsTab === 'nicho' && (
              <CrmNicheConfigPanel
                crmState={crmState}
                onUpdateCrmState={updateCrmState}
                onOpenFlowBuilder={(flowId) => {
                  if (flowId) setPendingFlowId(flowId);
                  onChangeSubView('fluxos');
                }}
                onOpenAiAgentSettings={() => onChangeSubView('agentes_ia')}
                onOpenSystemInstructions={() => onChangeSubView('instrucoes_ia')}
                onNotify={notifyCrm}
              />
            )}
          </div>
        )}
      </div>

      {/* Global CRM Modals */}
      <CrmQuickLeadModal
        open={quickLeadOpen}
        crmState={crmState}
        actorName={actorName}
        onClose={() => setQuickLeadOpen(false)}
        onUpdateCrmState={updateCrmState}
        onOpenContactChat={handleOpenContactChat}
        onOpenKanban={() => onChangeSubView('kanban')}
        onNotify={notifyCrm}
      />

      <CrmCommandPalette
        open={commandOpen}
        crmState={crmState}
        onClose={() => setCommandOpen(false)}
        onSelectSubView={onChangeSubView}
        onOpenContactChat={handleOpenContactChat}
        onOpenQuickLead={() => setQuickLeadOpen(true)}
      />
    </div>
  );
};

