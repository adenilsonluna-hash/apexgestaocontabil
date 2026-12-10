import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bot,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Download,
  GitBranch,
  Headphones,
  Image as ImageIcon,
  KanbanSquare,
  LayoutGrid,
  ListOrdered,
  Loader2,
  MessageSquare,
  Play,
  Plus,
  Power,
  Rocket,
  RotateCcw,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Timer,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react';
import type { Client, ProviderConfig } from '../../types/apex';
import type {
  CrmApexState,
  CrmAutoResponderMatchMode,
  CrmBusinessNicheId,
  CrmDealPriority,
  CrmFlowConditionOperator,
  CrmFlowMediaType,
  CrmFlowMenuOption,
  CrmFlowSalesStage,
  CrmFlowSessionState,
  CrmFlowStep,
  CrmFlowStepType,
  CrmFlowTriggerType,
  CrmLeadFlow,
} from '../../types/crmApex';
import {
  buildAttendanceContextKey,
  buildCrmCompanyOptions,
  buildStrictlyIsolatedFlowAiContext,
  OFFICE_FALLBACK_COMPANY_ID,
} from '../../utils/crmDispatchLots';
import { CrmFlowIsolationPanel } from './CrmFlowIsolationPanel';
import {
  applyNichePackToCrmState,
  CRM_NICHE_PRESETS,
  getNichePreset,
  getSubnichesForNiche,
} from '../../utils/crmNiches';
import {
  createBlankFlow,
  createStepTemplate,
  evaluateIncomingMessageWithFlows,
  FLOW_STEP_TYPES,
  getFlowStepTypeMeta,
  reorderFlowSteps,
} from '../../utils/crmFlowEngine';
import { normalizeAiGenerationParams } from '../../utils/crmAiParams';
import { parseKeywordsInput } from '../../utils/crmAutoResponder';
import {
  CRM_FLOW_TEMPLATES,
  importFlowTemplateIntoState,
  type CrmFlowTemplate,
} from '../../utils/crmFlowTemplates';
import { uid } from '../../utils/format';
import {
  buildFlowExportFilename,
  mergeImportedFlowIntoState,
  serializeFlowToJson,
} from '../../utils/crmFlowPortability';
import {
  computeFlowConversionMetrics,
  type CrmFlowConversionScope,
} from '../../utils/crmFlowConversionStats';
import {
  appendNodeTestLog,
  buildFlowStepTestMessage,
  createNodeTestAttemptLog,
  validateTestPhoneNumber,
  type CrmFlowNodeTestLog,
} from '../../utils/crmFlowNodeTest';
import {
  computeFlowCommercialResults,
  duplicateFlowStep,
  FLOW_SALES_STAGE_META,
} from '../../utils/crmFlowStudioLogic';
import { CrmFlowTemplatesGallery } from './CrmFlowTemplatesGallery';
import { CrmFlowSimulationView } from './CrmFlowSimulationView';
import { CrmFlowImportModal } from './CrmFlowImportModal';
import { CrmFlowConversionCard } from './CrmFlowConversionCard';
import { CrmFlowNodeTestPanel } from './CrmFlowNodeTestPanel';
import { CrmFlowAiGeneratorPanel } from './CrmFlowAiGeneratorPanel';
import { CrmFlowSideBySideSimulator } from './CrmFlowSideBySideSimulator';
import { CrmFlowStrategySettingsPanel } from './CrmFlowStrategySettingsPanel';
import { CrmFlowPublishModal } from './CrmFlowPublishModal';
import { CrmFlowGenerateAiModal } from './CrmFlowGenerateAiModal';
import { CrmFlowCanvasWorkspace } from './CrmFlowCanvasWorkspace';
import { CrmFlowAutopilotBar } from './CrmFlowAutopilotBar';
import { CrmFlowMultiWhatsappPanel } from './CrmFlowMultiWhatsappPanel';
import {
  formatWhatsappPhoneDisplay,
  normalizeWhatsappLines,
  resolveEntryWhatsappLine,
  resolveHandoffWhatsappLine,
} from '../../utils/crmWhatsappMulti';
import { insertFlowStepAtIndex, moveFlowStepByIndex } from '../../utils/crmFlowCanvas';
import {
  autoOptimizeFlowComplete,
  buildQuickAutoFlowRecipe,
  getAutoSimulatorScriptForFlow,
  type QuickAutoFlowRecipeId,
} from '../../utils/crmFlowAutopilot';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmFlowBuilderViewProps {
  crmState: CrmApexState;
  erpClients?: Client[];
  officeProfile?: Partial<ProviderConfig>;
  whatsappConnected: boolean;
  initialSelectedFlowId?: string | null;
  onConsumeInitialFlowId?: () => void;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenAutoResponder: () => void;
  onOpenAiAgentSettings: () => void;
  onOpenWhatsappConnect: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

interface SimChatEntry {
  id: string;
  sender: 'lead' | 'bot' | 'crm';
  text: string;
  meta?: string;
}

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

const TRIGGER_META: Record<
  CrmFlowTriggerType,
  { label: string; shortDesc: string }
> = {
  qualquer_mensagem: {
    label: 'Qualquer mensagem recebida',
    shortDesc: 'Atende automaticamente todo lead novo assim que enviar a 1ª mensagem.',
  },
  palavras_chave: {
    label: 'Palavras-chave específicas',
    shortDesc: 'Dispara apenas quando a mensagem contiver termos configurados.',
  },
  fora_horario: {
    label: 'Fora do horário comercial',
    shortDesc: 'Assume o atendimento à noite e nos finais de semana.',
  },
};

const QUICK_VARIABLES = [
  { token: '{{primeiro_nome}}', label: 'Primeiro nome' },
  { token: '{{empresa}}', label: 'Nome da empresa' },
  { token: '{{nicho}}', label: 'Segmento' },
];

export const CrmFlowBuilderView: React.FC<CrmFlowBuilderViewProps> = ({
  crmState,
  erpClients = [],
  officeProfile,
  whatsappConnected,
  initialSelectedFlowId,
  onConsumeInitialFlowId,
  onUpdateCrmState,
  onOpenAutoResponder,
  onOpenAiAgentSettings,
  onOpenWhatsappConnect,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const flows = crmState.flows || [];
  const activeProfile = crmState.businessProfile;
  const activeNiche = getNichePreset(activeProfile?.nicheId || 'contabilidade');
  const defaultAgentId = crmState.aiAgents[0]?.id || 'ai-sdr';
  const companyOptions = useMemo(
    () => buildCrmCompanyOptions(erpClients, officeProfile, activeProfile?.businessName),
    [erpClients, officeProfile, activeProfile?.businessName],
  );

  // Quick 1-click Niche Kit state
  const [selectedNicheId, setSelectedNicheId] = useState<CrmBusinessNicheId>(
    activeNiche.id,
  );
  const [businessNameInput, setBusinessNameInput] = useState<string>(
    activeProfile?.businessName || crmState.aiSystemInstructions?.companyName || 'Minha Empresa',
  );
  const [syncRulesOnApply, setSyncRulesOnApply] = useState<boolean>(true);
  const [syncAiOnApply, setSyncAiOnApply] = useState<boolean>(true);

  // Selected flow & step state
  const [selectedFlowId, setSelectedFlowId] = useState<string>(
    initialSelectedFlowId || flows[0]?.id || '',
  );
  const selectedFlow: CrmLeadFlow | null = useMemo(
    () => flows.find((f) => f.id === selectedFlowId) || flows[0] || null,
    [flows, selectedFlowId],
  );

  const [selectedStepId, setSelectedStepId] = useState<string>(
    selectedFlow?.steps[0]?.id || '',
  );
  const selectedStep: CrmFlowStep | null = useMemo(() => {
    if (!selectedFlow) return null;
    return (
      selectedFlow.steps.find((s) => s.id === selectedStepId) ||
      selectedFlow.steps[0] ||
      null
    );
  }, [selectedFlow, selectedStepId]);

  useEffect(() => {
    if (!initialSelectedFlowId) return;
    const found = flows.find((f) => f.id === initialSelectedFlowId);
    if (found) {
      setSelectedFlowId(found.id);
      setSelectedStepId(found.steps[0]?.id || '');
      setWorkspaceMode('builder');
      onConsumeInitialFlowId?.();
    }
  }, [initialSelectedFlowId, flows, onConsumeInitialFlowId]);

  // Top workspace mode: clean 5-tab Flow Studio + visual path submode
  const [workspaceMode, setWorkspaceMode] = useState<
    'builder' | 'ai_create' | 'simulation' | 'visual_map' | 'strategy' | 'gallery'
  >('builder');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [aiGenerateModalOpen, setAiGenerateModalOpen] = useState(false);
  const [stepAdvancedOpen, setStepAdvancedOpen] = useState(false);
  const [simAutoRunning, setSimAutoRunning] = useState(false);
  const [lastAutoSaveTime, setLastAutoSaveTime] = useState<string>(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
  );
  const [selectedSubnicheInput, setSelectedSubnicheInput] = useState<string>(
    activeProfile?.subniche || getSubnichesForNiche(activeNiche.id)[0] || '',
  );

  // Top conversion stats scope ('selected' flow vs 'all' flows)
  const [conversionScope, setConversionScope] = useState<CrmFlowConversionScope>('selected');

  // Per-node "Testar agora" dispatch state & logs
  const [nodeTestPhone, setNodeTestPhone] = useState<string>(
    crmState.connection?.phoneNumber || '',
  );
  const [nodeTestOpenStepId, setNodeTestOpenStepId] = useState<string | null>(null);
  const [nodeTestSendingStepId, setNodeTestSendingStepId] = useState<string | null>(null);
  const [nodeTestErrorByStepId, setNodeTestErrorByStepId] = useState<Record<string, string>>({});
  const [nodeTestLogsByStepId, setNodeTestLogsByStepId] = useState<
    Record<string, CrmFlowNodeTestLog[]>
  >({});

  // Right inspector tab: 'simulador' (live test) or 'editor' (edit selected step)
  const [rightTab, setRightTab] = useState<'simulador' | 'editor'>('editor');

  // Interactive Live Lead Simulator state
  const [simLeadName, setSimLeadName] = useState('Carla Mendes');
  const [simInput, setSimInput] = useState('');
  const [simSession, setSimSession] = useState<CrmFlowSessionState | null>(null);
  const [simVisitedIds, setSimVisitedIds] = useState<string[]>([]);
  const [simCollected, setSimCollected] = useState<Record<string, string>>({});
  const [simEntries, setSimEntries] = useState<SimChatEntry[]>([]);
  const [simAiLoading, setSimAiLoading] = useState(false);
  const simTranscriptRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (simTranscriptRef.current) {
      simTranscriptRef.current.scrollTop = simTranscriptRef.current.scrollHeight;
    }
  }, [simEntries, simAiLoading]);

  const flowNichePreset = getNichePreset(selectedFlow?.nicheId || activeNiche.id);

  const stagesById = useMemo(
    () => new Map(crmState.stages.map((s) => [s.id, s])),
    [crmState.stages],
  );
  const validStageIds = useMemo(
    () => crmState.stages.map((s) => s.id),
    [crmState.stages],
  );

  const conversionMetrics = useMemo(
    () =>
      computeFlowConversionMetrics({
        flows,
        selectedFlowId: selectedFlow?.id,
        flowSessions: crmState.flowSessions,
        flowLogs: crmState.flowLogs,
        scope: conversionScope,
      }),
    [flows, selectedFlow?.id, crmState.flowSessions, crmState.flowLogs, conversionScope],
  );

  const commercialResults = useMemo(
    () =>
      computeFlowCommercialResults({
        flow: selectedFlow,
        allFlows: flows,
        deals: crmState.deals,
        flowSessions: crmState.flowSessions || {},
        scope: conversionScope,
      }),
    [selectedFlow, flows, crmState.deals, crmState.flowSessions, conversionScope],
  );

  const handleTestStepNow = async (step: CrmFlowStep, overridePhone?: string) => {
    const rawPhone = overridePhone !== undefined ? overridePhone : nodeTestPhone;
    const phoneCheck = validateTestPhoneNumber(rawPhone);
    if (!phoneCheck.valid) {
      setNodeTestOpenStepId(step.id);
      setNodeTestErrorByStepId((prev) => ({
        ...prev,
        [step.id]: phoneCheck.error || 'Informe um número de teste válido com DDD.',
      }));
      return;
    }

    setNodeTestErrorByStepId((prev) => {
      if (!prev[step.id]) return prev;
      const next = { ...prev };
      delete next[step.id];
      return next;
    });
    setNodeTestSendingStepId(step.id);
    const startedMs = Date.now();

    try {
      const payload = buildFlowStepTestMessage(step, {
        contactName: simLeadName || 'Lead Teste',
        businessName:
          businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa',
        nicheLabel: flowNichePreset.segmentLabel,
        stagesById,
      });

      let finalMessage = payload.messageText;

      // For AI nodes, attempt live Gemini reply generation with strict flow/company/niche isolation
      if (payload.requiresAiGeneration && selectedFlow) {
        const agent =
          crmState.aiAgents.find((a) => a.id === selectedFlow.agentId) ||
          crmState.aiAgents[0];
        if (agent) {
          try {
            const aiParams = normalizeAiGenerationParams(agent);
            const flowCompanyId = selectedFlow.empresa_id || OFFICE_FALLBACK_COMPANY_ID;
            const flowCompanyName =
              selectedFlow.empresaNome ||
              businessNameInput.trim() ||
              activeProfile?.businessName ||
              'Minha Empresa';
            const stepTestCtx = {
              empresa_id: flowCompanyId,
              empresaNome: flowCompanyName,
              nicho_id: selectedFlow.nicheId,
              nichoLabel: flowNichePreset.label,
              fluxo_id: selectedFlow.id,
              fluxoNome: selectedFlow.name,
              campanha_id: `step_test_${selectedFlow.id}`,
              lote_id: `step_test_lote_${step.id}`,
              loteCodigo: 'TESTE-ETAPA',
              contato_id: `step_test_${phoneCheck.digits}`,
              contextKey: buildAttendanceContextKey({
                empresa_id: flowCompanyId,
                nicho_id: selectedFlow.nicheId,
                fluxo_id: selectedFlow.id,
                campanha_id: `step_test_${selectedFlow.id}`,
                lote_id: `step_test_lote_${step.id}`,
                contato_id: `step_test_${phoneCheck.digits}`,
              }),
            };
            const isolatedAi = buildStrictlyIsolatedFlowAiContext({
              flow: selectedFlow,
              companyName: flowCompanyName,
              nicheLabel: flowNichePreset.label,
              attendanceContext: stepTestCtx,
              stepTitle: step.title,
              stepGuidance: `[TESTE DIRETO DO NÓ DO FLUXO: ${step.title}]\n${payload.aiGuidance || ''}`,
              isolatedHistory: [
                {
                  id: 'step-test-msg-1',
                  sender: 'cliente',
                  senderName: simLeadName || 'Lead Teste',
                  body: 'Olá! Gostaria de mais informações sobre o atendimento.',
                  createdAtIso: new Date().toISOString(),
                },
              ],
            });

            const aiRes = await fetch('/api/crm-apex/copilot', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'apex-ui',
              },
              body: JSON.stringify({
                action: 'auto_reply',
                contactName: simLeadName || 'Lead Teste',
                companyName: isolatedAi.companyName,
                messages: isolatedAi.messages,
                agentPrompt: isolatedAi.agentPrompt,
                toneOfVoice: isolatedAi.toneOfVoice,
                toneInstructions: isolatedAi.toneInstructions,
                knowledgeBase: isolatedAi.knowledgeBase,
                model: agent.model,
                temperature: aiParams.temperature,
                maxOutputTokens: aiParams.maxOutputTokens,
              }),
            });
            const aiData = (await aiRes.json()) as { ok?: boolean; output?: string };
            if (aiRes.ok && aiData.ok && aiData.output?.trim()) {
              finalMessage = aiData.output.trim();
            }
          } catch {
            // Keep deterministic fallback preview if AI endpoint is unavailable
          }
        }
      }

      let status: 'enviado' | 'falha' = 'falha';
      let detail = '';
      let messageId: string | undefined;

      if (whatsappConnected) {
        try {
          const sendRes = await fetch('/api/crm-apex/whatsapp/send', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
            body: JSON.stringify({
              phone: phoneCheck.digits,
              text: finalMessage,
            }),
          });
          const sendData = (await sendRes.json()) as {
            ok?: boolean;
            delivered?: boolean;
            messageId?: string;
            error?: string;
          };
          if (sendRes.ok && sendData.ok && sendData.delivered) {
            status = 'enviado';
            messageId = sendData.messageId;
            detail = `${payload.actionSummary} · Mensagem entregue no WhatsApp de teste.`;
          } else {
            status = 'falha';
            detail =
              sendData.error ||
              'Falha ao entregar a mensagem de teste pelo servidor WhatsApp.';
          }
        } catch (err) {
          status = 'falha';
          detail =
            err instanceof Error && err.message
              ? `Erro de rede ao tentar enviar: ${err.message}`
              : 'Erro de comunicação com o servidor WhatsApp.';
        }
      } else {
        status = 'falha';
        detail = `${payload.actionSummary} · WhatsApp desconectado no servidor (conecte via QR Code para entrega real).`;
      }

      const logEntry = createNodeTestAttemptLog({
        step,
        targetPhoneDigits: phoneCheck.digits,
        targetPhoneFormatted: phoneCheck.formatted,
        renderedMessage: finalMessage,
        actionSummary: payload.actionSummary,
        status,
        detail,
        messageId,
        durationMs: Date.now() - startedMs,
      });

      setNodeTestLogsByStepId((prev) => appendNodeTestLog(prev, step.id, logEntry));
      if (status === 'enviado') {
        setNodeTestOpenStepId(null);
        onNotify(`Teste da etapa "${step.title}" enviado para ${phoneCheck.formatted}.`);
      } else {
        onNotify(
          `Tentativa de teste registrada abaixo da etapa "${step.title}" (${whatsappConnected ? 'falha no disparo' : 'WhatsApp desconectado'}).`,
          false,
        );
      }
    } finally {
      setNodeTestSendingStepId(null);
    }
  };

  const updateSelectedFlow = (updater: (flow: CrmLeadFlow) => CrmLeadFlow) => {
    if (!selectedFlow) return;
    const nowIso = new Date().toISOString();
    onUpdateCrmState((prev) => ({
      ...prev,
      flows: (prev.flows || []).map((f) => {
        if (f.id !== selectedFlow.id) return f;
        const updated = updater(f);
        return {
          ...updated,
          publishStatus:
            updated.publishStatus === 'publicado' && f.publishStatus === 'publicado'
              ? 'rascunho'
              : updated.publishStatus,
          updatedAtIso: nowIso,
        };
      }),
    }));
    setLastAutoSaveTime(
      new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    );
  };

  const handleConfirmPublishFlow = (activateImmediately: boolean) => {
    if (!selectedFlow) return;
    const nowIso = new Date().toISOString();
    const nextVersion = (selectedFlow.publishedVersion || 0) + 1;
    onUpdateCrmState((prev) => ({
      ...prev,
      flows: (prev.flows || []).map((f) =>
        f.id === selectedFlow.id
          ? {
              ...f,
              enabled: activateImmediately ? true : f.enabled,
              publishStatus: 'publicado',
              publishedAtIso: nowIso,
              publishedVersion: nextVersion,
              updatedAtIso: nowIso,
            }
          : f,
      ),
    }));
    setPublishModalOpen(false);
    setLastAutoSaveTime(
      new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    );
    onNotify(
      `Fluxo "${selectedFlow.name}" publicado com segurança (v${nextVersion})${
        activateImmediately ? ' e ativado em produção!' : '.'
      }`,
    );
  };

  const handleAutoOptimizeFlow = () => {
    if (!selectedFlow) return;
    const result = autoOptimizeFlowComplete(selectedFlow, {
      businessName:
        businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa',
      nicheLabel: activeProfile?.subniche || activeNiche.segmentLabel,
      validStageIds,
    });

    updateSelectedFlow(() => result.nextFlow);
    if (result.nextFlow.steps[0]?.id) {
      setSelectedStepId(result.nextFlow.steps[0].id);
    }
    onNotify(
      result.appliedChanges.length > 0
        ? `Piloto Automático concluído (${result.readinessAfter}% pronto): ${result.appliedChanges.slice(0, 3).join(' · ')}.`
        : 'Seu fluxo já está 100% otimizado e pronto para rodar!',
    );
  };

  const whatsappLines = useMemo(
    () => normalizeWhatsappLines(crmState.whatsappLines, crmState.connection.phoneNumber),
    [crmState.whatsappLines, crmState.connection.phoneNumber],
  );

  const handleInstallQuickRecipe = (recipeId: QuickAutoFlowRecipeId) => {
    const cleanName =
      businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa';
    const entryLine = resolveEntryWhatsappLine(selectedFlow, whatsappLines);
    const handoffLine = resolveHandoffWhatsappLine({
      flow: selectedFlow,
      lines: whatsappLines,
    });
    const createdFlow = buildQuickAutoFlowRecipe(recipeId, {
      nicheId: activeNiche.id,
      subniche: activeProfile?.subniche || selectedSubnicheInput,
      businessName: cleanName,
      agentId: defaultAgentId,
      entryWhatsappLineId: entryLine?.id,
      defaultHandoffWhatsappLineId: handoffLine?.id,
    });

    onUpdateCrmState((prev) => ({
      ...prev,
      flows: [createdFlow, ...(prev.flows || [])],
    }));
    setSelectedFlowId(createdFlow.id);
    setSelectedStepId(createdFlow.steps[0]?.id || '');
    resetSimulation();
    setWorkspaceMode('builder');
    setRightTab('simulador');
    onNotify(
      `Fluxo "${createdFlow.name}" instalado e ativado em 1 clique! Clique em "Testar Automático" ou simule pedir um atendente.`,
    );
  };

  const handleQuickActivateAndPublish = () => {
    handleConfirmPublishFlow(true);
  };

  const handleApplyAiGeneratedFlow = (
    generatedFlow: CrmLeadFlow,
    options: { openSimulatorAfter: boolean; syncNicheProfile: boolean },
  ) => {
    const cleanBusinessName =
      businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa';
    const nichePresetForProfile = getNichePreset(generatedFlow.nicheId);
    onUpdateCrmState((prev) => ({
      ...prev,
      businessProfile: options.syncNicheProfile
        ? {
            nicheId: generatedFlow.nicheId,
            subniche: generatedFlow.subniche,
            businessName: cleanBusinessName,
            segmentLabel: generatedFlow.subniche || nichePresetForProfile.segmentLabel,
            offerSummary: generatedFlow.description || nichePresetForProfile.defaultOfferSummary,
            workingHours:
              prev.businessProfile?.workingHours || nichePresetForProfile.defaultWorkingHours,
            updatedAtIso: new Date().toISOString(),
          }
        : prev.businessProfile,
      flows: [generatedFlow, ...(prev.flows || [])],
    }));
    setSelectedFlowId(generatedFlow.id);
    setSelectedStepId(generatedFlow.steps[0]?.id || '');
    setSelectedNicheId(generatedFlow.nicheId);
    if (generatedFlow.subniche) setSelectedSubnicheInput(generatedFlow.subniche);
    resetSimulation();
    setWorkspaceMode(options.openSimulatorAfter ? 'simulation' : 'builder');
    onNotify(
      `Fluxo "${generatedFlow.name}" criado pela IA com ${generatedFlow.steps.length} etapas! Revise, simule e publique quando estiver pronto.`,
    );
  };

  const handleDuplicateStep = (stepId: string) => {
    if (!selectedFlow) return;
    const { steps: nextSteps, duplicatedStep } = duplicateFlowStep(
      selectedFlow.steps,
      stepId,
    );
    if (!duplicatedStep) return;
    updateSelectedFlow((f) => ({ ...f, steps: nextSteps }));
    setSelectedStepId(duplicatedStep.id);
    setRightTab('editor');
    onNotify(`Etapa duplicada como "${duplicatedStep.title}".`);
  };

  const handleInlineUpdateStepMessage = (stepId: string, newMessage: string) => {
    updateSelectedFlow((f) => ({
      ...f,
      steps: f.steps.map((s) =>
        s.id === stepId
          ? s.type === 'midia'
            ? { ...s, mediaCaption: newMessage }
            : { ...s, message: newMessage }
          : s,
      ),
    }));
    onNotify('Mensagem da etapa atualizada diretamente pela simulação!');
  };

  const resetSimulation = () => {
    setSimSession(null);
    setSimVisitedIds([]);
    setSimCollected({});
    setSimEntries([]);
    setSimInput('');
  };

  const handleApplyNicheKit = (
    overrideNicheId?: CrmBusinessNicheId,
    overrideSubniche?: string,
  ) => {
    const targetNicheId = overrideNicheId || selectedNicheId;
    const targetSubniche = overrideSubniche ?? selectedSubnicheInput;
    const preset = getNichePreset(targetNicheId);
    const cleanName = businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa';
    let createdFlowId: string | undefined;

    onUpdateCrmState((prev) => {
      const applied = applyNichePackToCrmState(prev, targetNicheId, {
        businessName: cleanName,
        replaceAutoResponderRules: syncRulesOnApply,
        syncSystemInstructions: syncAiOnApply,
        installNicheFlow: true,
        activateInstalledFlow: true,
      });
      createdFlowId = applied.installedFlowId;
      return {
        ...applied.nextState,
        businessProfile: applied.nextState.businessProfile
          ? { ...applied.nextState.businessProfile, subniche: targetSubniche || undefined }
          : applied.nextState.businessProfile,
        flows: (applied.nextState.flows || []).map((fl) =>
          fl.id === createdFlowId ? { ...fl, subniche: targetSubniche || undefined } : fl,
        ),
      };
    });

    if (createdFlowId) {
      setSelectedFlowId(createdFlowId);
    }
    setSelectedNicheId(targetNicheId);
    if (targetSubniche) setSelectedSubnicheInput(targetSubniche);
    setWorkspaceMode('builder');
    resetSimulation();
    onNotify(
      `Kit "${preset.label}" aplicado em 1 clique! Fluxo pronto para personalizar, simular e publicar.`,
    );
  };

  const handleImportTemplate = (
    template: CrmFlowTemplate,
    options: {
      activateImmediately: boolean;
      syncBusinessProfile: boolean;
      replaceAutoResponderRules: boolean;
    },
  ) => {
    const cleanName = businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa';
    let importedFlowId = '';
    let firstStepId = '';

    onUpdateCrmState((prev) => {
      const result = importFlowTemplateIntoState(prev, template.id, {
        activateImmediately: options.activateImmediately,
        syncBusinessProfile: options.syncBusinessProfile,
        replaceAutoResponderRules: options.replaceAutoResponderRules,
        businessName: cleanName,
      });
      if (!result) return prev;
      importedFlowId = result.importedFlow.id;
      firstStepId = result.importedFlow.steps[0]?.id || '';
      return result.nextState;
    });

    if (importedFlowId) {
      setSelectedFlowId(importedFlowId);
      setSelectedStepId(firstStepId);
      if (options.syncBusinessProfile && template.nicheId !== 'personalizado') {
        setSelectedNicheId(template.nicheId);
      }
      resetSimulation();
      setWorkspaceMode('builder');
      setRightTab('simulador');
      onNotify(
        `Template "${template.title}" (${template.nicheShortLabel}) importado! Customização e simulador prontos.`,
      );
    }
  };

  const handleExportSelectedFlow = () => {
    if (!selectedFlow) {
      onNotify('Selecione um fluxo antes de exportar.', false);
      return;
    }
    const jsonContent = serializeFlowToJson(selectedFlow);
    const filename = buildFlowExportFilename(selectedFlow);
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`Fluxo "${selectedFlow.name}" exportado em JSON (${filename}).`);
  };

  const handleConfirmImportJsonFlow = (
    parsedFlow: CrmLeadFlow,
    options: { activateImmediately: boolean },
  ) => {
    let installedId = '';
    let firstStepId = '';

    onUpdateCrmState((prev) => {
      const merged = mergeImportedFlowIntoState(prev, parsedFlow, {
        activateImmediately: options.activateImmediately,
      });
      installedId = merged.importedFlow.id;
      firstStepId = merged.importedFlow.steps[0]?.id || '';
      return merged.nextState;
    });

    setImportModalOpen(false);
    if (installedId) {
      setSelectedFlowId(installedId);
      setSelectedStepId(firstStepId);
      resetSimulation();
      setWorkspaceMode('builder');
      onNotify(
        `Fluxo "${parsedFlow.name}" importado via JSON com sucesso (${parsedFlow.steps.length} etapas)!`,
      );
    }
  };

  const handleCreateBlankFlow = () => {
    const created = createBlankFlow(activeNiche.id, defaultAgentId);
    onUpdateCrmState((prev) => ({
      ...prev,
      flows: [created, ...(prev.flows || [])],
    }));
    setSelectedFlowId(created.id);
    setSelectedStepId(created.steps[0]?.id || '');
    setRightTab('editor');
    resetSimulation();
    onNotify(`Novo fluxo "${created.name}" criado. Personalize e ative quando desejar.`);
  };

  const handleDuplicateFlow = () => {
    if (!selectedFlow) return;
    const nowIso = new Date().toISOString();
    const copy: CrmLeadFlow = {
      ...selectedFlow,
      id: `flow-${uid().slice(0, 6)}`,
      name: `${selectedFlow.name} (Cópia)`,
      enabled: false,
      executionCount: 0,
      qualifiedCount: 0,
      updatedAtIso: nowIso,
      steps: selectedFlow.steps.map((s) => ({
        ...s,
        options: s.options ? s.options.map((o) => ({ ...o })) : undefined,
      })),
    };
    onUpdateCrmState((prev) => ({
      ...prev,
      flows: [copy, ...(prev.flows || [])],
    }));
    setSelectedFlowId(copy.id);
    resetSimulation();
    onNotify(`Fluxo duplicado como "${copy.name}".`);
  };

  const handleDeleteFlow = async () => {
    if (!selectedFlow) return;
    if (flows.length <= 1) {
      onNotify('Mantenha pelo menos 1 fluxo cadastrado (você pode pausá-lo se preferir).', false);
      return;
    }
    const ok = await confirmDelete({
      entityLabel: 'fluxo de atendimento',
      itemName: selectedFlow.name,
    });
    if (!ok) return;
    const remaining = flows.filter((f) => f.id !== selectedFlow.id);
    onUpdateCrmState((prev) => ({
      ...prev,
      flows: (prev.flows || []).filter((f) => f.id !== selectedFlow.id),
    }));
    setSelectedFlowId(remaining[0]?.id || '');
    setSelectedStepId(remaining[0]?.steps[0]?.id || '');
    resetSimulation();
    onNotify(`Fluxo "${selectedFlow.name}" removido.`);
  };

  const handleToggleFlowEnabled = () => {
    if (!selectedFlow) return;
    const nextEnabled = !selectedFlow.enabled;
    updateSelectedFlow((f) => ({ ...f, enabled: nextEnabled }));
    onNotify(
      nextEnabled
        ? `Fluxo "${selectedFlow.name}" ATIVADO para novos leads no WhatsApp.`
        : `Fluxo "${selectedFlow.name}" pausado.`,
    );
  };

  const handleAddStep = (type: CrmFlowStepType, insertAtIndex?: number) => {
    if (!selectedFlow) return;
    const newStep = createStepTemplate(type);
    updateSelectedFlow((f) => ({
      ...f,
      steps:
        typeof insertAtIndex === 'number'
          ? insertFlowStepAtIndex(f.steps, newStep, insertAtIndex)
          : [...f.steps, newStep],
    }));
    setSelectedStepId(newStep.id);
    setRightTab('editor');
    onNotify(`Etapa "${newStep.title}" adicionada ao fluxo.`);
  };

  const handleMoveStepByDrag = (
    fromIndex: number,
    targetInsertionIndex: number,
  ) => {
    updateSelectedFlow((f) => ({
      ...f,
      steps: moveFlowStepByIndex(f.steps, fromIndex, targetInsertionIndex),
    }));
  };

  const handleReorderStep = (stepId: string, direction: 'up' | 'down') => {
    updateSelectedFlow((f) => ({
      ...f,
      steps: reorderFlowSteps(f.steps, stepId, direction),
    }));
  };

  const handleDeleteStep = async (stepId: string) => {
    if (!selectedFlow) return;
    if (selectedFlow.steps.length <= 1) {
      onNotify('O fluxo precisa de pelo menos 1 etapa.', false);
      return;
    }
    const step = selectedFlow.steps.find((s) => s.id === stepId);
    const ok = await confirmDelete({
      entityLabel: 'etapa do fluxo',
      itemName: step?.title || 'etapa selecionada',
    });
    if (!ok) return;
    const nextSteps = selectedFlow.steps.filter((s) => s.id !== stepId);
    updateSelectedFlow((f) => ({
      ...f,
      steps: nextSteps,
    }));
    if (selectedStep?.id === stepId) {
      setSelectedStepId(nextSteps[0]?.id || '');
    }
  };

  const updateSelectedStep = (patch: Partial<CrmFlowStep>) => {
    if (!selectedStep) return;
    updateSelectedFlow((f) => ({
      ...f,
      steps: f.steps.map((s) => (s.id === selectedStep.id ? { ...s, ...patch } : s)),
    }));
  };

  const handleUpdateMenuOption = (
    optionId: string,
    patch: Partial<CrmFlowMenuOption>,
  ) => {
    if (!selectedStep) return;
    const nextOpts = (selectedStep.options || []).map((o) =>
      o.id === optionId ? { ...o, ...patch } : o,
    );
    updateSelectedStep({ options: nextOpts });
  };

  const handleAddMenuOption = () => {
    if (!selectedStep) return;
    const currentOpts = selectedStep.options || [];
    const nextKey = String(currentOpts.length + 1);
    const newOpt: CrmFlowMenuOption = {
      id: `opt-${uid().slice(0, 5)}`,
      key: nextKey,
      label: `Nova opção ${nextKey}`,
      keywords: [],
      replyText: 'Perfeito! Vamos seguir com essa opção.',
      targetStageId: 'st-atendimento',
    };
    updateSelectedStep({ options: [...currentOpts, newOpt] });
  };

  const handleRemoveMenuOption = (optionId: string) => {
    if (!selectedStep) return;
    const nextOpts = (selectedStep.options || []).filter((o) => o.id !== optionId);
    updateSelectedStep({ options: nextOpts });
  };

  const handleInsertVariable = (token: string) => {
    if (!selectedStep) return;
    const currentMsg = selectedStep.message || '';
    updateSelectedStep({
      message: currentMsg ? `${currentMsg} ${token}` : token,
    });
  };

  // Run interactive simulator step
  const handleRunSimulatorMessage = async (overrideText?: string) => {
    if (!selectedFlow) return;
    const textToSend = (overrideText ?? simInput).trim();
    if (!textToSend) return;

    setSimInput('');
    const leadEntry: SimChatEntry = {
      id: `sim-lead-${uid()}`,
      sender: 'lead',
      text: textToSend,
    };

    const evalRes = evaluateIncomingMessageWithFlows({
      messageText: textToSend,
      flows: [selectedFlow],
      existingSession: simSession,
      contactName: simLeadName || 'Lead Teste',
      contactPhone: nodeTestPhone || '(11) 99999-8888',
      businessName: businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa',
      nicheLabel: flowNichePreset.segmentLabel,
      forcedFlowId: selectedFlow.id,
      whatsappLines,
    });

    const batchEntries: SimChatEntry[] = [leadEntry];

    if (!evalRes.matched) {
      batchEntries.push({
        id: `sim-nomatch-${uid()}`,
        sender: 'crm',
        text: 'Nenhuma etapa disparada (verifique o gatilho ou clique em Reiniciar Simulação).',
      });
      setSimEntries((prev) => [...prev, ...batchEntries]);
      return;
    }

    const activeEntryLine = resolveEntryWhatsappLine(selectedFlow, whatsappLines);
    evalRes.replies.forEach((reply) => {
      batchEntries.push({
        id: `sim-bot-${uid()}`,
        sender: 'bot',
        text: reply,
        meta: activeEntryLine
          ? `${activeEntryLine.label} · Automático`
          : 'Fluxo Automático',
      });
    });

    if (evalRes.handoffTriggered && evalRes.handoffAttendantSummary) {
      const targetName = evalRes.handoffTargetLine
        ? `${evalRes.handoffTargetLine.label} (${formatWhatsappPhoneDisplay(evalRes.handoffTargetLine.phoneNumber)})`
        : evalRes.handoffDepartment || 'WhatsApp da Equipe';
      batchEntries.push({
        id: `sim-handoff-${uid()}`,
        sender: 'crm',
        text: `Resumo enviado para ${targetName}:\n${evalRes.handoffAttendantSummary}`,
      });
    }

    if (evalRes.crmActionsSummary.length > 0) {
      batchEntries.push({
        id: `sim-crm-${uid()}`,
        sender: 'crm',
        text: evalRes.crmActionsSummary.join(' · '),
      });
    }

    setSimEntries((prev) => [...prev, ...batchEntries]);
    setSimSession(evalRes.nextSession);
    setSimVisitedIds((prev) =>
      Array.from(new Set([...prev, ...evalRes.visitedStepIds])),
    );
    if (Object.keys(evalRes.collectedUpdates).length > 0) {
      setSimCollected((prev) => ({ ...prev, ...evalRes.collectedUpdates }));
    }

    // If flow hit an AI step, invoke Gemini copilot endpoint live (or clean graceful fallback)
    if (evalRes.aiStepToInvoke) {
      const agent =
        crmState.aiAgents.find((a) => a.id === selectedFlow.agentId) ||
        crmState.aiAgents[0];
      if (agent) {
        setSimAiLoading(true);
        try {
          const aiParams = normalizeAiGenerationParams(agent);
          const simCompanyId = selectedFlow.empresa_id || companyOptions[0]?.id || OFFICE_FALLBACK_COMPANY_ID;
          const simCompanyName =
            selectedFlow.empresaNome ||
            companyOptions.find((c) => c.id === simCompanyId)?.name ||
            businessNameInput.trim() ||
            activeProfile?.businessName ||
            'Empresa Vinculada';
          const simContextKey = buildAttendanceContextKey({
            empresa_id: simCompanyId,
            nicho_id: selectedFlow.nicheId,
            fluxo_id: selectedFlow.id,
            campanha_id: 'simulador',
            lote_id: 'simulador',
            contato_id: 'lead-sim',
          });
          const isolatedSimAi = buildStrictlyIsolatedFlowAiContext({
            flow: selectedFlow,
            companyName: simCompanyName,
            nicheLabel: flowNichePreset.segmentLabel,
            attendanceContext: {
              empresa_id: simCompanyId,
              nicho_id: selectedFlow.nicheId,
              fluxo_id: selectedFlow.id,
              campanha_id: 'simulador',
              lote_id: 'simulador',
              contato_id: 'lead-sim',
              contextKey: simContextKey,
              empresaNome: simCompanyName,
              nichoLabel: flowNichePreset.shortLabel,
              fluxoNome: selectedFlow.name,
            },
            stepTitle: evalRes.aiStepToInvoke.step.title,
            stepGuidance: evalRes.aiStepToInvoke.guidance,
            collectedData: { ...simCollected, ...evalRes.collectedUpdates },
            isolatedHistory: [
              ...simEntries
                .filter((en) => en.sender === 'lead' || en.sender === 'bot')
                .map((en) => ({
                  id: en.id,
                  sender: (en.sender === 'lead' ? 'cliente' : 'ia') as 'cliente' | 'ia',
                  senderName: en.sender === 'lead' ? simLeadName || 'Lead Teste' : simCompanyName,
                  body: en.text,
                  createdAtIso: new Date().toISOString(),
                })),
              {
                id: `sim-cur-${uid()}`,
                sender: 'cliente',
                senderName: simLeadName || 'Lead Teste',
                body: textToSend,
                createdAtIso: new Date().toISOString(),
              },
            ],
          });

          const res = await fetch('/api/crm-apex/copilot', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
            body: JSON.stringify({
              action: 'auto_reply',
              contactName: simLeadName || 'Lead Teste',
              companyName: isolatedSimAi.companyName,
              messages: isolatedSimAi.messages,
              agentPrompt: isolatedSimAi.agentPrompt,
              toneOfVoice: isolatedSimAi.toneOfVoice,
              toneInstructions: isolatedSimAi.toneInstructions,
              knowledgeBase: isolatedSimAi.knowledgeBase,
              model: agent.model,
              temperature: aiParams.temperature,
              maxOutputTokens: aiParams.maxOutputTokens,
            }),
          });
          const data = (await res.json()) as { ok?: boolean; output?: string };
          if (res.ok && data.ok && data.output) {
            setSimEntries((prev) => [
              ...prev,
              {
                id: `sim-ai-${uid()}`,
                sender: 'bot',
                text: data.output!.trim(),
                meta: `IA Gemini · ${agent.name}`,
              },
            ]);
          } else {
            setSimEntries((prev) => [
              ...prev,
              {
                id: `sim-ai-fallback-${uid()}`,
                sender: 'bot',
                text: `Olá ${simLeadName.split(' ')[0]}! Recebi sua mensagem sobre "${textToSend}". Nossa equipe já está analisando os detalhes para te atender com agilidade.`,
                meta: `Simulação IA (${agent.name})`,
              },
            ]);
          }
        } catch {
          setSimEntries((prev) => [
            ...prev,
            {
              id: `sim-ai-err-${uid()}`,
              sender: 'bot',
              text: `Olá ${simLeadName.split(' ')[0]}! Obrigado pelas informações. Vamos dar sequência ao seu atendimento na ${businessNameInput || 'nossa empresa'}.`,
              meta: 'Resposta simulada',
            },
          ]);
        } finally {
          setSimAiLoading(false);
        }
      }
    }
  };

  // 1-Click Automatic Multi-Turn Simulation (runs realistic lead turns automatically)
  const handleAutoPlaySimulation = () => {
    if (!selectedFlow) return;
    setSimAutoRunning(true);
    const script = getAutoSimulatorScriptForFlow(
      selectedFlow,
      flowNichePreset.simulatorExamples,
    );

    let runningSession: CrmFlowSessionState | null = null;
    const allEntries: SimChatEntry[] = [];
    const visited = new Set<string>();
    const collected: Record<string, string> = {};

    for (const leadMsg of script) {
      allEntries.push({
        id: `sim-auto-lead-${uid()}`,
        sender: 'lead',
        text: leadMsg,
      });

      const evalRes = evaluateIncomingMessageWithFlows({
        messageText: leadMsg,
        flows: [selectedFlow],
        existingSession: runningSession,
        contactName: simLeadName || 'Lead Teste',
        contactPhone: nodeTestPhone || '(11) 99999-8888',
        businessName:
          businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa',
        nicheLabel: flowNichePreset.segmentLabel,
        forcedFlowId: selectedFlow.id,
        whatsappLines,
      });

      if (!evalRes.matched) break;

      evalRes.replies.forEach((reply) => {
        allEntries.push({
          id: `sim-auto-bot-${uid()}`,
          sender: 'bot',
          text: reply,
          meta: 'Fluxo Automático',
        });
      });

      if (evalRes.aiStepToInvoke) {
        allEntries.push({
          id: `sim-auto-ai-${uid()}`,
          sender: 'bot',
          text: `Perfeito, ${(simLeadName || 'Lead').split(' ')[0]}! Já considerei o que você informou sobre ${flowNichePreset.shortLabel} e nossa base oficial na ${businessNameInput.trim() || activeProfile?.businessName || 'empresa'} para preparar sua proposta.`,
          meta: 'IA Consultiva (Simulação)',
        });
      }

      if (evalRes.handoffTriggered && evalRes.handoffAttendantSummary) {
        const targetName = evalRes.handoffTargetLine
          ? `${evalRes.handoffTargetLine.label} (${formatWhatsappPhoneDisplay(evalRes.handoffTargetLine.phoneNumber)})`
          : evalRes.handoffDepartment || 'WhatsApp da Equipe';
        allEntries.push({
          id: `sim-auto-handoff-${uid()}`,
          sender: 'crm',
          text: `Resumo enviado para ${targetName}`,
        });
      }

      if (evalRes.crmActionsSummary.length > 0) {
        allEntries.push({
          id: `sim-auto-crm-${uid()}`,
          sender: 'crm',
          text: evalRes.crmActionsSummary.join(' · '),
        });
      }

      runningSession = evalRes.nextSession;
      evalRes.visitedStepIds.forEach((id) => visited.add(id));
      Object.assign(collected, evalRes.collectedUpdates);

      if (!runningSession) break;
    }

    setSimEntries(allEntries);
    setSimSession(runningSession);
    setSimVisitedIds(Array.from(visited));
    setSimCollected(collected);
    setSimAutoRunning(false);
    onNotify(
      `Teste automático concluído: ${visited.size} etapa(s) executada(s) e destacadas no canvas.`,
    );
  };

  // Context-aware quick simulator buttons (shows menu numbers when waiting on a menu, else niche examples)
  const activeWaitingMenuStep = useMemo(() => {
    if (!selectedFlow || !simSession || simSession.waitingFor !== 'menu') return null;
    return selectedFlow.steps.find((s) => s.id === simSession.currentStepId) || null;
  }, [selectedFlow, simSession]);

  return (
    <div className="space-y-4" data-testid="crm-flow-builder-view">
      {/* Top Workspace Mode Bar: Clean 5-Mode Navigation + Import/Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] p-1"
          role="tablist"
          aria-label="Modo do construtor de fluxos"
        >
          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'builder'}
            onClick={() => setWorkspaceMode('builder')}
            data-testid="flow-mode-builder"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              workspaceMode === 'builder'
                ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <GitBranch className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Editor Visual</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'ai_create'}
            onClick={() => setWorkspaceMode('ai_create')}
            data-testid="flow-mode-ai-create"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              workspaceMode === 'ai_create'
                ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5 text-teal-700 dark:text-teal-300" />
            <span>Criar com IA</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'simulation' || workspaceMode === 'visual_map'}
            onClick={() => setWorkspaceMode('simulation')}
            data-testid="flow-mode-simulation"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              workspaceMode === 'simulation' || workspaceMode === 'visual_map'
                ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Activity className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Simulador</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'strategy'}
            onClick={() => setWorkspaceMode('strategy')}
            data-testid="flow-mode-strategy"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              workspaceMode === 'strategy'
                ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Sliders className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>IA &amp; Regras</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceMode === 'gallery'}
            onClick={() => setWorkspaceMode('gallery')}
            data-testid="flow-mode-gallery"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              workspaceMode === 'gallery'
                ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Templates ({CRM_FLOW_TEMPLATES.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="hidden xl:inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 mr-1 font-mono-num"
            data-testid="flow-total-count"
          >
            <span>{activeNiche.shortLabel}</span>
            <span className="text-slate-500 dark:text-slate-400">·</span>
            <span>{flows.length} fluxo(s)</span>
          </span>

          <button
            type="button"
            onClick={() => setAiGenerateModalOpen(true)}
            data-testid="flow-open-ai-modal-btn"
            className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Gerar Fluxo com IA</span>
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            data-testid="flow-import-json-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] hover:text-white transition cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Importar Fluxo</span>
          </button>

          <button
            type="button"
            disabled={!selectedFlow}
            onClick={handleExportSelectedFlow}
            data-testid="flow-export-json-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 dark:border-teal-500/45 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-2 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 disabled:opacity-45 transition cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar Fluxo</span>
          </button>
        </div>
      </div>

      {/* Top Commercial Results & Conversion Card (collapsible for clean editing) */}
      <CrmFlowConversionCard
        metrics={conversionMetrics}
        commercialResults={commercialResults}
        selectedFlowName={selectedFlow?.name}
        scope={conversionScope}
        onChangeScope={setConversionScope}
      />

      {workspaceMode === 'ai_create' ? (
        <CrmFlowAiGeneratorPanel
          initialNicheId={selectedNicheId}
          initialSubniche={selectedSubnicheInput}
          businessName={businessNameInput}
          defaultAgentId={defaultAgentId}
          onChangeBusinessName={setBusinessNameInput}
          onApplyGeneratedFlow={handleApplyAiGeneratedFlow}
          onApplyQuickNicheKit={(nId, sub) => handleApplyNicheKit(nId, sub)}
        />
      ) : workspaceMode === 'gallery' ? (
        <CrmFlowTemplatesGallery
          activeNicheId={activeNiche.id}
          businessName={businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa'}
          onImportTemplate={handleImportTemplate}
          onBackToBuilder={() => setWorkspaceMode('builder')}
        />
      ) : workspaceMode === 'simulation' ? (
        <CrmFlowSideBySideSimulator
          crmState={crmState}
          flows={flows}
          selectedFlow={selectedFlow}
          businessName={businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa'}
          onSelectFlow={(nextId) => {
            setSelectedFlowId(nextId);
            const found = flows.find((f) => f.id === nextId);
            setSelectedStepId(found?.steps[0]?.id || '');
            resetSimulation();
          }}
          onUpdateStepMessage={handleInlineUpdateStepMessage}
          onOpenVisualPathMap={() => setWorkspaceMode('visual_map')}
        />
      ) : workspaceMode === 'visual_map' ? (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setWorkspaceMode('simulation')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 dark:border-teal-500/45 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer"
            >
              <span>← Voltar ao Simulador Lado a Lado</span>
            </button>
          </div>
          <CrmFlowSimulationView
            crmState={crmState}
            flows={flows}
            selectedFlow={selectedFlow}
            businessName={businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa'}
            onSelectFlow={(nextId) => {
              setSelectedFlowId(nextId);
              const found = flows.find((f) => f.id === nextId);
              setSelectedStepId(found?.steps[0]?.id || '');
              resetSimulation();
            }}
            onEditFlowStep={(stepId) => {
              if (stepId) {
                setSelectedStepId(stepId);
                setRightTab('editor');
              }
              setWorkspaceMode('builder');
            }}
          />
        </div>
      ) : workspaceMode === 'strategy' && selectedFlow ? (
        <CrmFlowStrategySettingsPanel
          flow={selectedFlow}
          businessName={businessNameInput.trim() || activeProfile?.businessName || 'Minha Empresa'}
          onUpdateFlow={updateSelectedFlow}
          onNotify={onNotify}
        />
      ) : (
        <>
          {/* SECTION 1: Flows Overview & Exclusive Company/Niche Binding */}
          <CrmFlowIsolationPanel
            flows={flows}
            selectedFlow={selectedFlow}
            companyOptions={companyOptions}
            onSelectFlow={(nextId) => {
              setSelectedFlowId(nextId);
              const found = flows.find((f) => f.id === nextId);
              setSelectedStepId(found?.steps[0]?.id || '');
              resetSimulation();
            }}
            onToggleFlowEnabledById={(flowId) => {
              const target = flows.find((f) => f.id === flowId);
              if (!target) return;
              const nextEnabled = !target.enabled;
              onUpdateCrmState((prev) => ({
                ...prev,
                flows: (prev.flows || []).map((f) =>
                  f.id === flowId
                    ? { ...f, enabled: nextEnabled, updatedAtIso: new Date().toISOString() }
                    : f,
                ),
              }));
              onNotify(
                nextEnabled
                  ? `Fluxo "${target.name}" ativado.`
                  : `Fluxo "${target.name}" pausado.`,
              );
            }}
            onUpdateSelectedFlow={updateSelectedFlow}
          />

          {/* SECTION 1.5: 1-Click Autopilot, Quick Recipes & Collapsible Niche Kit */}
          <CrmFlowAutopilotBar
            selectedFlow={selectedFlow}
            activeNicheId={activeNiche.id}
            activeSubniche={activeProfile?.subniche}
            selectedNicheId={selectedNicheId}
            selectedSubnicheInput={selectedSubnicheInput}
            businessNameInput={businessNameInput}
            syncRulesOnApply={syncRulesOnApply}
            syncAiOnApply={syncAiOnApply}
            validStageIds={validStageIds}
            onChangeSelectedNicheId={setSelectedNicheId}
            onChangeSelectedSubnicheInput={setSelectedSubnicheInput}
            onChangeBusinessNameInput={setBusinessNameInput}
            onChangeSyncRulesOnApply={setSyncRulesOnApply}
            onChangeSyncAiOnApply={setSyncAiOnApply}
            onApplyNicheKit={() => handleApplyNicheKit()}
            onAutoOptimizeFlow={handleAutoOptimizeFlow}
            onInstallQuickRecipe={handleInstallQuickRecipe}
            onQuickActivateAndPublish={handleQuickActivateAndPublish}
            onOpenAutoResponder={onOpenAutoResponder}
            onOpenAiAgentSettings={onOpenAiAgentSettings}
          />

          {/* SECTION 1.8: Optional Multi-WhatsApp & Sector Routing (non-mandatory) */}
          <CrmFlowMultiWhatsappPanel
            lines={whatsappLines}
            selectedFlow={selectedFlow}
            onUpdateLines={(updater) =>
              onUpdateCrmState((prev) => ({
                ...prev,
                whatsappLines: updater(
                  normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber),
                ),
              }))
            }
            onUpdateFlowRouting={(patch) => {
              updateSelectedFlow((flow) => ({
                ...flow,
                ...patch,
                steps:
                  patch.defaultHandoffWhatsappLineId &&
                  patch.routingMode !== 'sem_direcionamento'
                    ? flow.steps.map((st) =>
                        st.type === 'transferir_humano' && !st.handoffWhatsappLineId
                          ? {
                              ...st,
                              handoffWhatsappLineId: patch.defaultHandoffWhatsappLineId,
                            }
                          : st,
                      )
                    : flow.steps,
              }));
            }}
            onInstallMultiWhatsappRecipe={() =>
              handleInstallQuickRecipe('triagem_multi_whatsapp')
            }
            onOpenWhatsappConnect={onOpenWhatsappConnect}
            onNotify={onNotify}
          />

      {/* SECTION 2: Minimalist Drag-and-Drop Canvas + Sticky Focused Inspector */}
      {selectedFlow && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <section className="xl:col-span-7">
            <CrmFlowCanvasWorkspace
              crmState={crmState}
              flows={flows}
              selectedFlow={selectedFlow}
              selectedStep={selectedStep}
              whatsappConnected={whatsappConnected}
              lastAutoSaveTime={lastAutoSaveTime}
              simVisitedIds={simVisitedIds}
              stagesById={stagesById}
              nodeTestPhone={nodeTestPhone}
              nodeTestOpenStepId={nodeTestOpenStepId}
              nodeTestSendingStepId={nodeTestSendingStepId}
              nodeTestErrorByStepId={nodeTestErrorByStepId}
              nodeTestLogsByStepId={nodeTestLogsByStepId}
              onSelectFlow={(nextId) => {
                setSelectedFlowId(nextId);
                const found = flows.find((f) => f.id === nextId);
                setSelectedStepId(found?.steps[0]?.id || '');
                resetSimulation();
              }}
              onSelectStep={(stepId) => {
                setSelectedStepId(stepId);
                setRightTab('editor');
              }}
              onUpdateSelectedFlow={updateSelectedFlow}
              onAddStep={handleAddStep}
              onMoveStepByDrag={handleMoveStepByDrag}
              onReorderStep={handleReorderStep}
              onDuplicateStep={handleDuplicateStep}
              onDeleteStep={handleDeleteStep}
              onToggleFlowEnabled={handleToggleFlowEnabled}
              onCreateBlankFlow={handleCreateBlankFlow}
              onDuplicateFlow={handleDuplicateFlow}
              onDeleteFlow={handleDeleteFlow}
              onOpenPublishModal={() => setPublishModalOpen(true)}
              onOpenSimulator={() => setWorkspaceMode('simulation')}
              onOpenWhatsappConnect={onOpenWhatsappConnect}
              onChangeNodeTestPhone={setNodeTestPhone}
              onClearNodeTestError={(stepId) => {
                if (!stepId) {
                  setNodeTestErrorByStepId({});
                  return;
                }
                setNodeTestErrorByStepId((prev) => {
                  if (!prev[stepId]) return prev;
                  const next = { ...prev };
                  delete next[stepId];
                  return next;
                });
              }}
              onTestStepNow={(step, overridePhone) =>
                void handleTestStepNow(step, overridePhone)
              }
              onCloseNodeTestComposer={() => setNodeTestOpenStepId(null)}
              onClearNodeTestLogs={(stepId) =>
                setNodeTestLogsByStepId((prev) => {
                  const next = { ...prev };
                  delete next[stepId];
                  return next;
                })
              }
            />
          </section>

          {/* RIGHT COLUMN (5/12): Sticky Dual-Mode Panel (Simulador ao Vivo | Editar Etapa) */}
          <aside className="xl:col-span-5 xl:sticky xl:top-4 apex-crm-card rounded-2xl overflow-hidden">
            {/* Mode Switcher Tabs */}
            <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729]">
              <button
                type="button"
                onClick={() => setRightTab('simulador')}
                data-testid="flow-tab-simulator"
                className={`flex items-center justify-center gap-2 py-3 text-xs font-extrabold transition cursor-pointer border-b-2 ${
                  rightTab === 'simulador'
                    ? 'border-teal-500 dark:border-teal-400 text-teal-700 dark:text-teal-300 bg-slate-100/90 dark:bg-[#111F36]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-[#F0F9FF]'
                }`}
              >
                <Play className="h-3.5 w-3.5" />
                <span>Simulador ao Vivo</span>
              </button>
              <button
                type="button"
                onClick={() => setRightTab('editor')}
                data-testid="flow-tab-editor"
                className={`flex items-center justify-center gap-2 py-3 text-xs font-extrabold transition cursor-pointer border-b-2 ${
                  rightTab === 'editor'
                    ? 'border-sky-400 dark:border-sky-400 text-sky-700 dark:text-sky-300 bg-slate-100/90 dark:bg-[#111F36]'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-[#F0F9FF]'
                }`}
              >
                <Sliders className="h-3.5 w-3.5" />
                <span>Editar Etapa</span>
              </button>
            </div>

            {/* TAB 1: LIVE WHATSAPP LEAD SIMULATOR */}
            {rightTab === 'simulador' && (
              <div className="p-4 sm:p-5 space-y-3.5" data-testid="flow-simulator-panel">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                      Teste como um Lead no WhatsApp
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Valide mensagens, menu 1-2-3, coleta e ações no Kanban em tempo real.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={simAutoRunning}
                      onClick={handleAutoPlaySimulation}
                      data-testid="flow-sim-autoplay-btn"
                      className="inline-flex items-center gap-1 rounded-lg border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-2.5 py-1 text-[11px] font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 disabled:opacity-50 transition cursor-pointer whitespace-nowrap"
                    >
                      <Zap className="h-3 w-3" aria-hidden="true" />
                      <span>Testar Automático</span>
                    </button>
                    <button
                      type="button"
                      onClick={resetSimulation}
                      data-testid="flow-sim-reset"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reiniciar</span>
                    </button>
                  </div>
                </div>

                {/* Lead Name field */}
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-300 shrink-0">Lead simulado:</span>
                  <input
                    type="text"
                    value={simLeadName}
                    onChange={(e) => setSimLeadName(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>

                {/* Chat transcript */}
                <div
                  ref={simTranscriptRef}
                  className="h-[290px] overflow-y-auto overflow-x-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-2.5"
                  data-testid="flow-sim-transcript"
                >
                  {simEntries.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
                      <MessageSquare className="h-6 w-6 text-[#34D399]/70" />
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        Simule a primeira mensagem de um lead
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Clique em um dos atalhos abaixo ou digite qualquer mensagem para testar o fluxo “{selectedFlow.name}”.
                      </p>
                    </div>
                  ) : (
                    simEntries.map((entry) => {
                      if (entry.sender === 'crm') {
                        return (
                          <div
                            key={entry.id}
                            className="rounded-lg border border-teal-200 dark:border-teal-500/35 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-[11px] text-teal-700 dark:text-teal-300 text-center font-semibold break-words [overflow-wrap:anywhere]"
                          >
                            ⚡ {entry.text}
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
                            className={`max-w-[88%] rounded-xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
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
                  {simAiLoading && (
                    <div className="flex items-center gap-2 text-[11px] text-teal-700 dark:text-teal-300 px-1">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>IA Gemini elaborando resposta...</span>
                    </div>
                  )}
                </div>

                {/* Contextual Quick-Click Replies */}
                <div className="space-y-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {activeWaitingMenuStep
                      ? 'Responder opção do menu:'
                      : 'Mensagens rápidas para testar:'}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {activeWaitingMenuStep?.options ? (
                      activeWaitingMenuStep.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void handleRunSimulatorMessage(opt.key)}
                          data-testid={`flow-sim-quick-opt-${opt.key}`}
                          className="rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50/80 dark:bg-[#0D282C] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer"
                        >
                          {opt.key} · {opt.label}
                        </button>
                      ))
                    ) : (
                      flowNichePreset.simulatorExamples.map((ex, idx) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => void handleRunSimulatorMessage(ex)}
                          data-testid={`flow-sim-example-${idx}`}
                          className="text-left rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white cursor-pointer"
                        >
                          “{ex}”
                        </button>
                      ))
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleRunSimulatorMessage('Quero falar com um atendente')
                      }
                      data-testid="flow-sim-quick-human-btn"
                      className="rounded-lg border border-[#38BDF8]/50 bg-slate-100/90 dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-[#BAE6FD] hover:bg-[#123352] cursor-pointer"
                    >
                      Falar com um atendente → Outro WhatsApp
                    </button>
                  </div>
                </div>

                {/* Input bar */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRunSimulatorMessage();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={simInput}
                    data-testid="flow-sim-input"
                    onChange={(e) => setSimInput(e.target.value)}
                    placeholder={
                      simSession?.waitingFor === 'menu'
                        ? 'Digite o número da opção (ex: 1, 2, 3)...'
                        : 'Digite como o lead no WhatsApp...'
                    }
                    className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!simInput.trim() || simAiLoading}
                    data-testid="flow-sim-send-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Enviar</span>
                  </button>
                </form>

                {/* Collected Data Live Summary */}
                {Object.keys(simCollected).length > 0 && (
                  <div
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-1.5"
                    data-testid="flow-sim-collected"
                  >
                    <div className="text-[11px] font-extrabold text-teal-700 dark:text-teal-300">
                      Dados capturados para o CRM:
                    </div>
                    <div className="space-y-1">
                      {Object.entries(simCollected).map(([k, v]) => (
                        <div
                          key={k}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="text-slate-600 dark:text-slate-400">{k}:</span>
                          <span className="font-semibold text-slate-900 dark:text-slate-100 text-right truncate">
                            {v}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: SELECTED STEP EDITOR */}
            {rightTab === 'editor' && selectedStep && (
              <div className="p-4 sm:p-5 space-y-3.5" data-testid="flow-step-editor">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                      Editando Etapa · {getFlowStepTypeMeta(selectedStep.type).label}
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      {getFlowStepTypeMeta(selectedStep.type).description}
                    </p>
                  </div>
                </div>

                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Título da Etapa
                  <input
                    type="text"
                    value={selectedStep.title}
                    data-testid="flow-step-title-input"
                    onChange={(e) => updateSelectedStep({ title: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>

                {(selectedStep.type === 'mensagem' ||
                  selectedStep.type === 'menu_opcoes' ||
                  selectedStep.type === 'coleta_dados' ||
                  selectedStep.type === 'transferir_humano') && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Mensagem enviada ao Lead
                      <textarea
                        rows={4}
                        value={selectedStep.message || ''}
                        data-testid="flow-step-message-input"
                        onChange={(e) => updateSelectedStep({ message: e.target.value })}
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-2.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">Inserir variável:</span>
                      {QUICK_VARIABLES.map((v) => (
                        <button
                          key={v.token}
                          type="button"
                          onClick={() => handleInsertVariable(v.token)}
                          className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:text-teal-300 hover:border-teal-500 dark:hover:border-teal-400 cursor-pointer"
                        >
                          + {v.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {selectedStep.type === 'menu_opcoes' && (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        Opções do Menu ({selectedStep.options?.length || 0})
                      </span>
                      <button
                        type="button"
                        onClick={handleAddMenuOption}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/16 px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Opção</span>
                      </button>
                    </div>

                    <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                      {(selectedStep.options || []).map((opt) => (
                        <div
                          key={opt.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={opt.key}
                              onChange={(e) =>
                                handleUpdateMenuOption(opt.id, { key: e.target.value })
                              }
                              aria-label="Número da opção"
                              className="w-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2 py-1 text-center text-xs font-bold font-mono-num text-teal-700 dark:text-teal-300"
                            />
                            <input
                              type="text"
                              value={opt.label}
                              onChange={(e) =>
                                handleUpdateMenuOption(opt.id, { label: e.target.value })
                              }
                              placeholder="Título da opção"
                              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() => handleRemoveMenuOption(opt.id)}
                              aria-label="Remover opção"
                              className="text-slate-600 dark:text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <input
                            type="text"
                            value={opt.replyText || ''}
                            onChange={(e) =>
                              handleUpdateMenuOption(opt.id, { replyText: e.target.value })
                            }
                            placeholder="Resposta imediata ao escolher esta opção..."
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-200"
                          />

                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={opt.targetStageId || ''}
                              onChange={(e) =>
                                handleUpdateMenuOption(opt.id, {
                                  targetStageId: e.target.value || undefined,
                                })
                              }
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2 py-1 text-[11px] text-slate-800 dark:text-slate-100"
                            >
                              <option value="">Sem mover Kanban</option>
                              {crmState.stages.map((st) => (
                                <option key={st.id} value={st.id}>
                                  Kanban → {st.name}
                                </option>
                              ))}
                            </select>

                            <select
                              value={opt.nextStepId || ''}
                              onChange={(e) =>
                                handleUpdateMenuOption(opt.id, {
                                  nextStepId: e.target.value || undefined,
                                })
                              }
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2 py-1 text-[11px] text-slate-800 dark:text-slate-100"
                            >
                              <option value="">Próxima etapa normal</option>
                              {selectedFlow.steps
                                .filter((s) => s.id !== selectedStep.id)
                                .map((s) => (
                                  <option key={s.id} value={s.id}>
                                    Ir p/: {s.title}
                                  </option>
                                ))}
                            </select>
                          </div>

                          {(selectedFlow.sectorRoutes || []).length > 0 && (
                            <select
                              value={opt.targetSectorId || ''}
                              data-testid={`flow-menu-opt-sector-${opt.id}`}
                              onChange={(e) => {
                                const nextSectorId = e.target.value || undefined;
                                const matchedSector = (selectedFlow.sectorRoutes || []).find(
                                  (sec) => sec.id === nextSectorId,
                                );
                                handleUpdateMenuOption(opt.id, {
                                  targetSectorId: nextSectorId,
                                  targetWhatsappLineId: matchedSector?.targetWhatsappLineId || undefined,
                                });
                              }}
                              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2 py-1 text-[11px] text-slate-800 dark:text-slate-100"
                            >
                              <option value="">
                                Setor (opcional): manter no fluxo atual
                              </option>
                              {(selectedFlow.sectorRoutes || []).map((sec) => (
                                <option key={sec.id} value={sec.id}>
                                  Direcionar para setor: {sec.sectorName}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedStep.type === 'coleta_dados' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Nome do Dado (ex: Serviço Desejado)
                      <input
                        type="text"
                        value={selectedStep.collectFieldLabel || ''}
                        onChange={(e) =>
                          updateSelectedStep({ collectFieldLabel: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Chave interna (sem espaços)
                      <input
                        type="text"
                        value={selectedStep.collectFieldKey || ''}
                        onChange={(e) =>
                          updateSelectedStep({
                            collectFieldKey: e.target.value
                              .toLowerCase()
                              .replace(/[^a-z0-9_]/g, '_'),
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                )}

                {selectedStep.type === 'resposta_ia' && (
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Orientação para o Agente de IA nesta etapa
                    <textarea
                      rows={4}
                      value={selectedStep.aiPromptGuidance || ''}
                      onChange={(e) =>
                        updateSelectedStep({ aiPromptGuidance: e.target.value })
                      }
                      placeholder="Ex: Responda dúvidas de preço e convide o lead para agendar uma demonstração..."
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-2.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100"
                    />
                  </label>
                )}

                {selectedStep.type === 'acao_crm' && (
                  <div className="space-y-3">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Mover negócio para etapa do Kanban
                      <select
                        value={selectedStep.targetStageId || 'st-atendimento'}
                        onChange={(e) =>
                          updateSelectedStep({ targetStageId: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                      >
                        {crmState.stages.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Prioridade
                        <select
                          value={selectedStep.dealPriority || 'alta'}
                          onChange={(e) =>
                            updateSelectedStep({
                              dealPriority: e.target.value as CrmDealPriority,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="alta">Alta</option>
                          <option value="media">Média</option>
                          <option value="baixa">Baixa</option>
                        </select>
                      </label>

                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Tag de Serviço
                        <select
                          value={selectedStep.serviceTag || flowNichePreset.serviceTags[0] || ''}
                          onChange={(e) =>
                            updateSelectedStep({ serviceTag: e.target.value })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          {flowNichePreset.serviceTags.map((tag) => (
                            <option key={tag} value={tag}>
                              {tag}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                )}

                {selectedStep.type === 'condicao' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Campo avaliado
                        <input
                          type="text"
                          value={selectedStep.conditionField || 'mensagem'}
                          onChange={(e) =>
                            updateSelectedStep({ conditionField: e.target.value })
                          }
                          placeholder="mensagem ou chave coletada"
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Operador
                        <select
                          value={selectedStep.conditionOperator || 'contem'}
                          onChange={(e) =>
                            updateSelectedStep({
                              conditionOperator: e.target.value as CrmFlowConditionOperator,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="contem">Contém termo(s)</option>
                          <option value="nao_contem">Não contém</option>
                          <option value="igual">Igual a</option>
                          <option value="maior_que">Maior que (número)</option>
                          <option value="preenchido">Está preenchido</option>
                        </select>
                      </label>
                    </div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Valor / Palavras-chave (separadas por vírgula)
                      <input
                        type="text"
                        value={selectedStep.conditionValue || ''}
                        onChange={(e) =>
                          updateSelectedStep({ conditionValue: e.target.value })
                        }
                        placeholder="Ex: orçamento, urgente, atacado"
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Se VERDADEIRO (SIM), ir para:
                        <select
                          value={selectedStep.trueNextStepId || ''}
                          onChange={(e) =>
                            updateSelectedStep({
                              trueNextStepId: e.target.value || undefined,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="">Próxima etapa normal</option>
                          {selectedFlow.steps
                            .filter((s) => s.id !== selectedStep.id)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.title}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Se FALSO (NÃO), ir para:
                        <select
                          value={selectedStep.falseNextStepId || ''}
                          onChange={(e) =>
                            updateSelectedStep({
                              falseNextStepId: e.target.value || undefined,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="">Encerrar ramo</option>
                          {selectedFlow.steps
                            .filter((s) => s.id !== selectedStep.id)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.title}
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                  </div>
                )}

                {selectedStep.type === 'midia' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Tipo de Mídia
                        <select
                          value={selectedStep.mediaType || 'catalogo'}
                          onChange={(e) =>
                            updateSelectedStep({
                              mediaType: e.target.value as CrmFlowMediaType,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="catalogo">Catálogo / Portfólio</option>
                          <option value="pdf">Documento PDF</option>
                          <option value="imagem">Imagem / Foto</option>
                          <option value="video">Vídeo</option>
                          <option value="audio">Áudio</option>
                          <option value="link">Link interativo</option>
                        </select>
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Nome do Arquivo
                        <input
                          type="text"
                          value={selectedStep.mediaFileName || ''}
                          onChange={(e) =>
                            updateSelectedStep({ mediaFileName: e.target.value })
                          }
                          placeholder="Ex: catalogo-2026.pdf"
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                        />
                      </label>
                    </div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Link / URL da Mídia ou Catálogo
                      <input
                        type="url"
                        value={selectedStep.mediaUrl || ''}
                        onChange={(e) => updateSelectedStep({ mediaUrl: e.target.value })}
                        placeholder="https://..."
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Legenda enviada junto com a mídia
                      <textarea
                        rows={3}
                        value={selectedStep.mediaCaption || ''}
                        onChange={(e) =>
                          updateSelectedStep({ mediaCaption: e.target.value })
                        }
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-2.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                )}

                {selectedStep.type === 'temporizador' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Pausa antes de enviar (segundos)
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={selectedStep.delaySeconds ?? 4}
                          onChange={(e) =>
                            updateSelectedStep({
                              delaySeconds: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                        />
                      </label>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Espera máxima por resposta (minutos)
                        <input
                          type="number"
                          min={0}
                          max={1440}
                          value={selectedStep.waitTimeoutMinutes ?? 30}
                          onChange={(e) =>
                            updateSelectedStep({
                              waitTimeoutMinutes: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                        />
                      </label>
                    </div>
                  </div>
                )}

                {selectedStep.type === 'transferir_humano' && (
                  <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/70 p-3">
                    {(selectedFlow.sectorRoutes || []).length > 0 && (
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Setor de destino (opcional)
                        <select
                          value={selectedStep.handoffSectorId || ''}
                          data-testid="flow-step-handoff-sector-select"
                          onChange={(e) => {
                            const nextSectorId = e.target.value || undefined;
                            const matchedSector = (selectedFlow.sectorRoutes || []).find(
                              (s) => s.id === nextSectorId,
                            );
                            updateSelectedStep({
                              handoffSectorId: nextSectorId,
                              handoffDepartment:
                                matchedSector?.sectorName || selectedStep.handoffDepartment,
                              handoffWhatsappLineId:
                                matchedSector !== undefined
                                  ? matchedSector.targetWhatsappLineId || undefined
                                  : selectedStep.handoffWhatsappLineId,
                            });
                          }}
                          className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                        >
                          <option value="">
                            Sem setor fixo (atendimento geral)
                          </option>
                          {(selectedFlow.sectorRoutes || []).map((sec) => (
                            <option key={sec.id} value={sec.id}>
                              {sec.sectorName}
                              {sec.targetWhatsappLineId ? ' · WhatsApp dedicado' : ' · Mesmo WhatsApp'}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Encaminhar para outro WhatsApp (opcional)
                      <select
                        value={selectedStep.handoffWhatsappLineId || ''}
                        data-testid="flow-step-handoff-wa-select"
                        onChange={(e) => {
                          const nextId = e.target.value || undefined;
                          const matchedLine = whatsappLines.find((l) => l.id === nextId);
                          updateSelectedStep({
                            handoffWhatsappLineId: nextId,
                            handoffDepartment:
                              matchedLine?.department || selectedStep.handoffDepartment,
                          });
                        }}
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                      >
                        <option value="">
                          Manter no mesmo WhatsApp / Padrão do fluxo (opcional)
                        </option>
                        {whatsappLines.map((line) => (
                          <option key={line.id} value={line.id}>
                            {line.label} ({formatWhatsappPhoneDisplay(line.phoneNumber) || 'Sem número'})
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Departamento / Setor de Destino (opcional)
                      <input
                        type="text"
                        value={selectedStep.handoffDepartment || ''}
                        onChange={(e) =>
                          updateSelectedStep({ handoffDepartment: e.target.value })
                        }
                        placeholder="Ex: Equipe Comercial, Fiscal, Financeiro..."
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </label>

                    <div className="space-y-1.5 pt-1 text-[11px] text-slate-700 dark:text-slate-200">
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedStep.handoffSendDirectLink !== false}
                          onChange={(e) =>
                            updateSelectedStep({ handoffSendDirectLink: e.target.checked })
                          }
                          className="mt-0.5 accent-[#10B981]"
                        />
                        <span>
                          Quando outro WhatsApp for selecionado, enviar link direto (wa.me) com o resumo da conversa
                        </span>
                      </label>
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedStep.handoffNotifyAttendant !== false}
                          onChange={(e) =>
                            updateSelectedStep({ handoffNotifyAttendant: e.target.checked })
                          }
                          className="mt-0.5 accent-[#10B981]"
                        />
                        <span>
                          Quando outro WhatsApp for selecionado, avisar a equipe de destino com o resumo da triagem
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Collapsible Advanced Step Settings (Sales Funnel Stage + Custom Next Connection) */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/75 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setStepAdvancedOpen((v) => !v)}
                    className="w-full px-3.5 py-2 flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                  >
                    <span>Opções avançadas da etapa (funil de vendas e conexão)</span>
                    {stepAdvancedOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {stepAdvancedOpen && (
                    <div className="px-3.5 pb-3 pt-1 border-t border-slate-200/80 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        Etapa da Conversão de Vendas
                        <select
                          value={selectedStep.salesStage || ''}
                          onChange={(e) =>
                            updateSelectedStep({
                              salesStage: (e.target.value || undefined) as CrmFlowSalesStage | undefined,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="">Automático</option>
                          {(Object.keys(FLOW_SALES_STAGE_META) as CrmFlowSalesStage[]).map(
                            (stKey) => (
                              <option key={stKey} value={stKey}>
                                {FLOW_SALES_STAGE_META[stKey].label}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        Conectar próxima etapa
                        <select
                          value={selectedStep.nextStepId || ''}
                          onChange={(e) =>
                            updateSelectedStep({
                              nextStepId: e.target.value || undefined,
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          <option value="">Seguir ordem visual</option>
                          {selectedFlow.steps
                            .filter((s) => s.id !== selectedStep.id)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                Ir para: {s.title}
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('strategy')}
                    className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#6EE7B7] cursor-pointer"
                  >
                    Configurar Humanização &amp; Tempos →
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('simulador')}
                    className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Testar no Simulador</span>
                  </button>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
        </>
      )}

      <CrmFlowImportModal
        open={importModalOpen}
        validStageIds={crmState.stages.map((s) => s.id)}
        existingFlowNames={flows.map((f) => f.name)}
        defaultAgentId={defaultAgentId}
        onClose={() => setImportModalOpen(false)}
        onConfirmImport={handleConfirmImportJsonFlow}
      />

      <CrmFlowPublishModal
        open={publishModalOpen}
        flow={selectedFlow}
        onClose={() => setPublishModalOpen(false)}
        onConfirmPublish={handleConfirmPublishFlow}
        onOpenSimulator={() => setWorkspaceMode('simulation')}
      />

      <CrmFlowGenerateAiModal
        open={aiGenerateModalOpen}
        initialNicheId={selectedNicheId}
        initialSubniche={selectedSubnicheInput}
        businessName={businessNameInput}
        defaultAgentId={defaultAgentId}
        onClose={() => setAiGenerateModalOpen(false)}
        onApplyGeneratedFlow={handleApplyAiGeneratedFlow}
      />
    </div>
  );
};
