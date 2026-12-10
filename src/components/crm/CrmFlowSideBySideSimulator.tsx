import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Clock,
  Edit3,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmFlowSessionState,
  CrmLeadFlow,
} from '../../types/crmApex';
import {
  evaluateIncomingMessageWithFlows,
  getFlowStepTypeMeta,
} from '../../utils/crmFlowEngine';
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
import {
  compileFlowKnowledgeForPrompt,
  createDefaultFollowUpRules,
  createDefaultMultimediaPolicy,
  getSmartTimingForNiche,
} from '../../utils/crmFlowStudioLogic';
import { uid } from '../../utils/format';

interface CrmFlowSideBySideSimulatorProps {
  crmState: CrmApexState;
  flows: CrmLeadFlow[];
  selectedFlow: CrmLeadFlow | null;
  businessName: string;
  onSelectFlow: (flowId: string) => void;
  onUpdateStepMessage: (stepId: string, newMessage: string) => void;
  onOpenVisualPathMap: () => void;
}

interface AiSideMessage {
  id: string;
  stepId?: string;
  stepTitle: string;
  stepTypeLabel: string;
  text: string;
  delayNote?: string;
  crmActions?: string[];
  editable: boolean;
}

interface LeadSideMessage {
  id: string;
  text: string;
  scenarioTag?: string;
  mediaBadge?: 'imagem' | 'audio' | 'pdf';
  timestampLabel: string;
}

const TEST_SCENARIOS = [
  {
    id: 'primeiro_contato',
    label: 'Primeiro contato',
    message: 'Olá! Vi o trabalho de vocês e queria saber como funciona o atendimento.',
  },
  {
    id: 'orcamento',
    label: 'Pedir orçamento',
    message: 'Preciso de um orçamento urgente com prazo e valores, por favor.',
  },
  {
    id: 'objecao_preco',
    label: 'Objeção de preço',
    message: 'Achei um pouco caro, vocês parcelam ou têm alguma condição melhor?',
  },
  {
    id: 'midia_audio',
    label: 'Enviar áudio',
    message: '[Áudio de 24s] Oi! Quero personalizar 30 kits para o mês que vem, consegue me ajudar?',
    mediaBadge: 'audio' as const,
  },
  {
    id: 'midia_imagem',
    label: 'Enviar foto referência',
    message: '[Imagem: referencia-modelo.jpg] Quero nesse estilo da foto, vocês produzem assim?',
    mediaBadge: 'imagem' as const,
  },
];

export const CrmFlowSideBySideSimulator: React.FC<CrmFlowSideBySideSimulatorProps> = ({
  crmState,
  flows,
  selectedFlow,
  businessName,
  onSelectFlow,
  onUpdateStepMessage,
  onOpenVisualPathMap,
}) => {
  const [leadName, setLeadName] = useState('Marina Oliveira');
  const [leadInput, setLeadInput] = useState('');
  const [session, setSession] = useState<CrmFlowSessionState | null>(null);
  const [aiMessages, setAiMessages] = useState<AiSideMessage[]>([]);
  const [leadMessages, setLeadMessages] = useState<LeadSideMessage[]>([]);
  const [collectedData, setCollectedData] = useState<Record<string, string>>({});
  const [aiLoading, setAiLoading] = useState(false);

  // Inline editing directly inside simulation
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');

  const flowNiche = useMemo(
    () => getNichePreset(selectedFlow?.nicheId || crmState.businessProfile?.nicheId || 'contabilidade'),
    [selectedFlow?.nicheId, crmState.businessProfile?.nicheId],
  );

  const activeWaitingMenuStep = useMemo(() => {
    if (!selectedFlow || !session || session.waitingFor !== 'menu') return null;
    return selectedFlow.steps.find((s) => s.id === session.currentStepId) || null;
  }, [selectedFlow, session]);

  const timing = useMemo(
    () => selectedFlow?.timing || getSmartTimingForNiche(selectedFlow?.nicheId || 'personalizado'),
    [selectedFlow?.timing, selectedFlow?.nicheId],
  );

  const multimediaPolicy = useMemo(
    () => selectedFlow?.multimediaPolicy || createDefaultMultimediaPolicy(),
    [selectedFlow?.multimediaPolicy],
  );

  const followUps = useMemo(
    () =>
      selectedFlow?.followUps && selectedFlow.followUps.length > 0
        ? selectedFlow.followUps
        : createDefaultFollowUpRules(),
    [selectedFlow?.followUps],
  );

  const handleReset = () => {
    setSession(null);
    setAiMessages([]);
    setLeadMessages([]);
    setCollectedData({});
    setEditingMsgId(null);
    setLeadInput('');
  };

  const handleSaveInlineEdit = (msg: AiSideMessage) => {
    const clean = editingDraft.trim();
    if (!clean || !msg.stepId) return;
    onUpdateStepMessage(msg.stepId, clean);
    setAiMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, text: clean } : m)),
    );
    setEditingMsgId(null);
    setEditingDraft('');
  };

  const handleTriggerFollowUpPreview = () => {
    const enabledFu = followUps.find((f) => f.enabled) || followUps[0];
    if (!enabledFu) return;
    const firstName = (leadName || 'Cliente').split(' ')[0];
    const rendered = enabledFu.message
      .replace(/\{\{\s*primeiro_nome\s*\}\}/gi, firstName)
      .replace(/\{\{\s*empresa\s*\}\}/gi, businessName);
    setAiMessages((prev) => [
      ...prev,
      {
        id: `ai-fu-${uid()}`,
        stepTitle: `Follow-up Automático (${enabledFu.trigger.replace('_', ' ')})`,
        stepTypeLabel: `Após ${enabledFu.delayMinutes} min`,
        text: rendered,
        delayNote: `Disparo de recuperação · até ${enabledFu.maxAttempts} tentativa(s)`,
        editable: false,
      },
    ]);
  };

  const handleSendLeadTurn = async (
    overrideText?: string,
    opts?: { scenarioTag?: string; mediaBadge?: 'imagem' | 'audio' | 'pdf' },
  ) => {
    if (!selectedFlow) return;
    const textToSend = (overrideText ?? leadInput).trim();
    if (!textToSend) return;

    setLeadInput('');
    const nowTime = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    });

    setLeadMessages((prev) => [
      ...prev,
      {
        id: `lead-${uid()}`,
        text: textToSend,
        scenarioTag: opts?.scenarioTag,
        mediaBadge: opts?.mediaBadge,
        timestampLabel: nowTime,
      },
    ]);

    // Check multimedia interpretation notice
    const mediaHints: string[] = [];
    if (opts?.mediaBadge === 'audio' && multimediaPolicy.autoTranscribeAudio) {
      mediaHints.push('Áudio transcrito automaticamente pela IA');
    }
    if (opts?.mediaBadge === 'imagem' && multimediaPolicy.autoAnalyzeImages) {
      mediaHints.push('Imagem analisada visualmente pela IA');
    }

    const simFlow: CrmLeadFlow = { ...selectedFlow, enabled: true };
    const evalRes = evaluateIncomingMessageWithFlows({
      messageText: textToSend,
      flows: [simFlow],
      existingSession: session,
      contactName: leadName.trim() || 'Lead Teste',
      businessName,
      nicheLabel: flowNiche.segmentLabel,
      forcedFlowId: simFlow.id,
    });

    setSession(evalRes.nextSession);
    if (Object.keys(evalRes.collectedUpdates).length > 0) {
      setCollectedData((prev) => ({ ...prev, ...evalRes.collectedUpdates }));
    }

    // Map replies back to visited steps so each bot message can be edited inline!
    const textProducingSteps = evalRes.visitedStepIds
      .map((id) => selectedFlow.steps.find((s) => s.id === id))
      .filter(
        (s): s is NonNullable<typeof s> =>
          Boolean(
            s &&
              (s.type === 'mensagem' ||
                s.type === 'menu_opcoes' ||
                s.type === 'coleta_dados' ||
                s.type === 'midia' ||
                s.type === 'transferir_humano'),
          ),
      );

    const newAiEntries: AiSideMessage[] = evalRes.replies.map((reply, idx) => {
      const sourceStep = textProducingSteps[idx] || textProducingSteps[textProducingSteps.length - 1];
      const meta = sourceStep ? getFlowStepTypeMeta(sourceStep.type) : null;
      return {
        id: `ai-msg-${uid()}-${idx}`,
        stepId: sourceStep?.id,
        stepTitle: sourceStep?.title || 'Resposta do Fluxo',
        stepTypeLabel: meta?.shortLabel || 'Fluxo',
        text: reply,
        delayNote:
          idx === 0
            ? `Pausa humanizada: ${timing.replyDelaySeconds}s`
            : `Intervalo entre mensagens: ${timing.betweenMessagesSeconds}s`,
        crmActions:
          idx === evalRes.replies.length - 1
            ? [...mediaHints, ...evalRes.crmActionsSummary]
            : undefined,
        editable: Boolean(
          sourceStep &&
            (sourceStep.type === 'mensagem' ||
              sourceStep.type === 'menu_opcoes' ||
              sourceStep.type === 'coleta_dados' ||
              sourceStep.type === 'midia' ||
              sourceStep.type === 'transferir_humano'),
        ),
      };
    });

    if (newAiEntries.length === 0 && (evalRes.crmActionsSummary.length > 0 || mediaHints.length > 0)) {
      newAiEntries.push({
        id: `ai-sys-${uid()}`,
        stepTitle: 'Ação Interna do Fluxo',
        stepTypeLabel: 'CRM',
        text: [...mediaHints, ...evalRes.crmActionsSummary].join(' · '),
        editable: false,
      });
    }

    if (newAiEntries.length > 0) {
      setAiMessages((prev) => [...prev, ...newAiEntries]);
    }

    // If AI step triggered, call real Gemini copilot endpoint with flow knowledge base & humanization
    if (evalRes.aiStepToInvoke) {
      const agent =
        crmState.aiAgents.find((a) => a.id === selectedFlow.agentId) || crmState.aiAgents[0];
      if (!agent) return;
      setAiLoading(true);
      try {
        const sysInstr = normalizeAiSystemInstructions(crmState.aiSystemInstructions);
        const aiParams = normalizeAiGenerationParams(agent);
        const toneMeta = getTonePresetMeta(
          sysInstr.enabled ? sysInstr.toneOfVoice : agent.toneOfVoice,
        );
        const flowKbBlock = compileFlowKnowledgeForPrompt(
          selectedFlow.knowledgeItems || [],
          selectedFlow.strictKnowledgeOnly !== false,
        );
        const humanBlock = selectedFlow.humanization
          ? `[PERSONALIDADE & HUMANIZAÇÃO]\nPersona: ${selectedFlow.humanization.personalityName} | Abordagem: ${selectedFlow.humanization.salesApproach} | Emojis: ${selectedFlow.humanization.emojiLevel} | Tamanho: ${selectedFlow.humanization.messageLength}`
          : '';
        const combinedPrompt = [
          compileDynamicSystemInstructions(sysInstr),
          compileAgentSystemPrompt(agent),
          humanBlock,
          flowKbBlock,
          `[ETAPA DO FLUXO: ${evalRes.aiStepToInvoke.step.title}]\n${evalRes.aiStepToInvoke.guidance}`,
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
            contactName: leadName.trim() || 'Lead Teste',
            companyName: businessName,
            messages: [
              {
                sender: 'cliente',
                senderName: leadName.trim() || 'Lead Teste',
                body: textToSend,
                createdAtIso: new Date().toISOString(),
              },
            ],
            agentPrompt: combinedPrompt,
            toneOfVoice: `${toneMeta.label} — ${toneMeta.directive}`,
            toneInstructions: sysInstr.toneInstructions || agent.toneInstructions || '',
            knowledgeBase: [compileAgentKnowledgeContext(agent), flowKbBlock]
              .filter(Boolean)
              .join('\n\n'),
            model: agent.model,
            temperature: aiParams.temperature,
            maxOutputTokens: aiParams.maxOutputTokens,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; output?: string; error?: string };
        setAiMessages((prev) => [
          ...prev,
          {
            id: `ai-live-${uid()}`,
            stepId: evalRes.aiStepToInvoke?.step.id,
            stepTitle: evalRes.aiStepToInvoke?.step.title || 'Resposta com IA',
            stepTypeLabel: 'IA Gemini',
            text:
              res.ok && data.ok && data.output
                ? data.output.trim()
                : data.error ||
                  'Não foi possível gerar resposta ao vivo pela IA (verifique GEMINI_API_KEY).',
            delayNote: `Pausa humanizada: ${timing.replyDelaySeconds}s`,
            editable: false,
          },
        ]);
      } catch (err) {
        setAiMessages((prev) => [
          ...prev,
          {
            id: `ai-err-${uid()}`,
            stepTitle: evalRes.aiStepToInvoke?.step.title || 'Resposta com IA',
            stepTypeLabel: 'Erro IA',
            text:
              err instanceof Error
                ? err.message
                : 'Erro de comunicação ao consultar a IA.',
            editable: false,
          },
        ]);
      } finally {
        setAiLoading(false);
      }
    }
  };

  if (!selectedFlow) {
    return null;
  }

  return (
    <div className="space-y-4" data-testid="flow-side-by-side-simulator">
      {/* Top Bar */}
      <section className="apex-crm-card rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/35 to-[#10B981]/35 border border-[#38BDF8]/35 text-teal-700 dark:text-teal-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Simulador Lado a Lado (IA × Lead)
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Veja as respostas da IA à esquerda, envie cenários do lead à direita e edite mensagens do fluxo direto na simulação.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={selectedFlow.id}
            onChange={(e) => {
              onSelectFlow(e.target.value);
              handleReset();
            }}
            aria-label="Fluxo simulado"
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-slate-100 cursor-pointer max-w-[230px]"
          >
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenVisualPathMap}
            data-testid="sim-open-visual-map-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] cursor-pointer"
          >
            <Activity className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span>Mapa Visual de Nós</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            data-testid="sim-side-reset-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Reiniciar</span>
          </button>
        </div>
      </section>

      {/* TRUE SIDE-BY-SIDE 2-COLUMN SPLIT: Left = AI & Flow | Right = Lead & Scenarios */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* LEFT COLUMN (6/12): AI / FLOW CONVERSATION WITH INLINE EDIT */}
        <section
          className="lg:col-span-6 apex-crm-card rounded-2xl overflow-hidden flex flex-col"
          data-testid="sim-column-ai"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-[#0E1729] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Atendimento da IA &amp; Fluxo
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
              Pausa: {timing.replyDelaySeconds}s · {selectedFlow.humanization?.personalityName || 'Consultor IA'}
            </span>
          </div>

          <div className="p-4 flex-1 min-h-[380px] max-h-[500px] overflow-y-auto space-y-3 bg-slate-50 dark:bg-[#0B1120]/60">
            {aiMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-2">
                <Bot className="h-7 w-7 text-[#34D399]/60" />
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  As respostas do fluxo aparecerão aqui
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Envie uma mensagem ou clique em um cenário no painel do Lead ao lado. Você poderá editar qualquer mensagem do fluxo aqui mesmo.
                </p>
              </div>
            ) : (
              aiMessages.map((msg) => {
                const isEditing = editingMsgId === msg.id;
                return (
                  <div
                    key={msg.id}
                    data-testid={`sim-ai-bubble-${msg.stepId || msg.id}`}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-[#111F36] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-extrabold text-teal-700 dark:text-teal-300 truncate">
                          {msg.stepTitle}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">·</span>
                        <span className="text-slate-600 dark:text-slate-300 shrink-0">{msg.stepTypeLabel}</span>
                      </div>
                      {msg.editable && !isEditing && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditingDraft(msg.text);
                          }}
                          data-testid={`sim-inline-edit-btn-${msg.stepId}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300 hover:border-[#38BDF8] cursor-pointer shrink-0"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Editar mensagem</span>
                        </button>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={3}
                          value={editingDraft}
                          onChange={(e) => setEditingDraft(e.target.value)}
                          data-testid="sim-inline-edit-textarea"
                          className="w-full rounded-lg border border-teal-500 dark:border-teal-400 bg-slate-50 dark:bg-[#0B1120] p-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingMsgId(null)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                            <span>Cancelar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveInlineEdit(msg)}
                            data-testid="sim-inline-edit-save-btn"
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-50 dark:bg-teal-500/20 border border-teal-300 dark:border-teal-500/50 px-2.5 py-1 text-[11px] font-extrabold text-teal-700 dark:text-teal-300 hover:bg-[#10B981]/30 cursor-pointer"
                          >
                            <Check className="h-3 w-3" />
                            <span>Salvar no fluxo</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                        {msg.text}
                      </p>
                    )}

                    {(msg.delayNote || (msg.crmActions && msg.crmActions.length > 0)) && (
                      <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                        {msg.delayNote && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                            {msg.delayNote}
                          </span>
                        )}
                        {msg.crmActions && msg.crmActions.length > 0 && (
                          <span className="text-teal-700 dark:text-teal-300 font-semibold">
                            ⚡ {msg.crmActions.join(' · ')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            {aiLoading && (
              <div className="flex items-center gap-2 text-xs text-teal-700 dark:text-teal-300 px-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>IA elaborando resposta humanizada...</span>
              </div>
            )}
          </div>

          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/80 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-600 dark:text-slate-300">
              {Object.keys(collectedData).length > 0
                ? `Dados salvos no CRM: ${Object.entries(collectedData)
                    .map(([k, v]) => `${k}=${v}`)
                    .join(' · ')}`
                : 'Ações no Funil Kanban e dados coletados são exibidos em tempo real.'}
            </span>
            <button
              type="button"
              onClick={handleTriggerFollowUpPreview}
              data-testid="sim-trigger-followup-btn"
              className="text-[11px] font-bold text-[#FCD34D] hover:text-[#FDE68A] cursor-pointer whitespace-nowrap"
            >
              + Simular Follow-up de Abandono
            </button>
          </div>
        </section>

        {/* RIGHT COLUMN (6/12): LEAD CONVERSATION & SCENARIO CONTROLS */}
        <section
          className="lg:col-span-6 apex-crm-card rounded-2xl overflow-hidden flex flex-col"
          data-testid="sim-column-lead"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-sky-600 dark:text-sky-400" />
              <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Respostas do Lead &amp; Cenários
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Lead:</span>
              <input
                type="text"
                value={leadName}
                onChange={(e) => setLeadName(e.target.value)}
                aria-label="Nome do lead simulado"
                className="w-36 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Scenario Quick-Launch Bar */}
          <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50 dark:bg-[#0B1120] space-y-2">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {activeWaitingMenuStep
                ? 'Responder opção do menu ativo:'
                : 'Testar cenários reais do cliente:'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {activeWaitingMenuStep?.options ? (
                activeWaitingMenuStep.options.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleSendLeadTurn(opt.key, { scenarioTag: `Menu ${opt.key}` })}
                    data-testid={`sim-side-menu-opt-${opt.key}`}
                    className="rounded-lg border border-teal-300 dark:border-teal-500/50 bg-teal-50/80 dark:bg-[#0D282C] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer"
                  >
                    {opt.key} · {opt.label}
                  </button>
                ))
              ) : (
                TEST_SCENARIOS.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() =>
                      void handleSendLeadTurn(sc.message, {
                        scenarioTag: sc.label,
                        mediaBadge: sc.mediaBadge,
                      })
                    }
                    data-testid={`sim-scenario-${sc.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#38BDF8] hover:text-white cursor-pointer"
                  >
                    {sc.mediaBadge === 'audio' && <Mic className="h-3 w-3 text-sky-600 dark:text-sky-400" />}
                    {sc.mediaBadge === 'imagem' && <ImageIcon className="h-3 w-3 text-[#22D3EE]" />}
                    <span>{sc.label}</span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Lead Sent Messages History */}
          <div className="p-4 flex-1 min-h-[260px] max-h-[380px] overflow-y-auto space-y-2.5 bg-slate-50 dark:bg-[#0B1120]/60">
            {leadMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2">
                <Send className="h-6 w-6 text-[#38BDF8]/65" />
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Envie uma mensagem como {leadName}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Teste o primeiro contato, objeções de preço ou envio de mídia para validar a conversão.
                </p>
              </div>
            ) : (
              leadMessages.map((lm) => (
                <div
                  key={lm.id}
                  className="rounded-xl border border-[#2563EB]/45 bg-[#1D4ED8]/20 p-3 space-y-1"
                >
                  <div className="flex items-center justify-between text-[10px] text-sky-700 dark:text-sky-300">
                    <span className="font-bold inline-flex items-center gap-1">
                      {lm.mediaBadge === 'audio' && <Mic className="h-3 w-3" />}
                      {lm.mediaBadge === 'imagem' && <ImageIcon className="h-3 w-3" />}
                      {lm.mediaBadge === 'pdf' && <FileText className="h-3 w-3" />}
                      {leadName}
                      {lm.scenarioTag ? ` · ${lm.scenarioTag}` : ''}
                    </span>
                    <span className="font-mono-num">{lm.timestampLabel}</span>
                  </div>
                  <p className="text-xs text-slate-900 dark:text-slate-100 whitespace-pre-wrap">{lm.text}</p>
                </div>
              ))
            )}
          </div>

          {/* Lead Message Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendLeadTurn();
            }}
            className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-center gap-2"
          >
            <input
              type="text"
              value={leadInput}
              onChange={(e) => setLeadInput(e.target.value)}
              data-testid="sim-side-lead-input"
              placeholder={
                session?.waitingFor === 'menu'
                  ? 'Digite a opção do menu (ex: 1, 2, 3)...'
                  : 'Digite como o cliente no WhatsApp...'
              }
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!leadInput.trim() || aiLoading}
              data-testid="sim-side-lead-send-btn"
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Enviar</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
