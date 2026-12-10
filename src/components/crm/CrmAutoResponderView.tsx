import React, { useMemo, useState } from 'react';
import {
  Bot,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileCode2,
  GitBranch,
  Loader2,
  Play,
  Plus,
  Power,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  CrmAiSystemInstructions,
  CrmAiToneOfVoice,
  CrmApexState,
  CrmAutoResponderMatchMode,
  CrmAutoResponderResponseMode,
  CrmAutoResponderRule,
  CrmBusinessNicheId,
} from '../../types/crmApex';
import { getTonePresetMeta, TONE_OF_VOICE_PRESETS } from '../../utils/crmApexEngine';
import { normalizeAiGenerationParams } from '../../utils/crmAiParams';
import { normalizeAiSystemInstructions } from '../../utils/crmSystemInstructions';
import {
  buildAutoResponderCopilotPayload,
  matchAutoResponderRule,
  parseKeywordsInput,
  renderFixedAutoReplyTemplate,
} from '../../utils/crmAutoResponder';
import {
  applyNichePackToCrmState,
  CRM_NICHE_PRESETS,
  getNichePreset,
} from '../../utils/crmNiches';
import { uid } from '../../utils/format';
import { CrmAiParamsControl } from './CrmAiParamsControl';
import { CrmAutoResponderSchedulePanel } from './CrmAutoResponderSchedulePanel';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmAutoResponderViewProps {
  crmState: CrmApexState;
  whatsappConnected: boolean;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenAiAgentSettings: () => void;
  onOpenSystemInstructions?: () => void;
  onOpenFlowBuilder?: () => void;
  onOpenWhatsappConnect: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const MATCH_MODE_LABELS: Record<CrmAutoResponderMatchMode, string> = {
  any: 'Qualquer palavra-chave',
  all: 'Todas as palavras-chave',
  exact: 'Mensagem exata',
};

function formatTimeHm(iso?: string): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

interface RuleFormState {
  id: string | null;
  name: string;
  keywordsRaw: string;
  matchMode: CrmAutoResponderMatchMode;
  responseMode: CrmAutoResponderResponseMode;
  agentId: string;
  aiGuidance: string;
  fixedReply: string;
  cooldownMinutes: number;
  enabled: boolean;
}

export const CrmAutoResponderView: React.FC<CrmAutoResponderViewProps> = ({
  crmState,
  whatsappConnected,
  onUpdateCrmState,
  onOpenAiAgentSettings,
  onOpenSystemInstructions,
  onOpenFlowBuilder,
  onOpenWhatsappConnect,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const defaultAgentId = crmState.aiAgents[0]?.id || 'ai-sdr';
  const rules = crmState.autoResponderRules || [];
  const logs = crmState.autoResponderLogs || [];
  const masterEnabled = crmState.autoResponderEnabled !== false;
  const activeNiche = useMemo(
    () => getNichePreset(crmState.businessProfile?.nicheId),
    [crmState.businessProfile?.nicheId],
  );
  const [nicheSelection, setNicheSelection] = useState<CrmBusinessNicheId>(activeNiche.id);
  const systemInstructions = useMemo(
    () => normalizeAiSystemInstructions(crmState.aiSystemInstructions),
    [crmState.aiSystemInstructions],
  );
  const dynamicInstructionsActive =
    systemInstructions.enabled && systemInstructions.applyToAutoResponder;
  const dynamicToneMeta = getTonePresetMeta(systemInstructions.toneOfVoice);
  const [quickInstructionsOpen, setQuickInstructionsOpen] = useState(false);

  const handleLoadNicheRules = (targetNicheId: CrmBusinessNicheId) => {
    const preset = getNichePreset(targetNicheId);
    onUpdateCrmState((prev) => {
      const applied = applyNichePackToCrmState(prev, targetNicheId, {
        replaceAutoResponderRules: true,
        syncSystemInstructions: true,
        installNicheFlow: false,
      });
      return applied.nextState;
    });
    setSimMessage(preset.simulatorExamples[0] || '');
    setSimReply(null);
    setSimError(null);
    onNotify(
      `Auto-Responder e Contexto da IA atualizados para o nicho "${preset.label}"!`,
    );
  };

  const updateSystemInstructions = (patch: Partial<CrmAiSystemInstructions>) => {
    const nowIso = new Date().toISOString();
    onUpdateCrmState((prev) => {
      const current = normalizeAiSystemInstructions(prev.aiSystemInstructions);
      return {
        ...prev,
        aiSystemInstructions: {
          ...current,
          ...patch,
          updatedAtIso: nowIso,
        },
      };
    });
  };

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<RuleFormState>({
    id: null,
    name: '',
    keywordsRaw: '',
    matchMode: 'any',
    responseMode: 'ai_persona',
    agentId: defaultAgentId,
    aiGuidance: '',
    fixedReply: '',
    cooldownMinutes: 10,
    enabled: true,
  });

  const [selectedParamsAgentId, setSelectedParamsAgentId] = useState<string>(defaultAgentId);

  // Interactive Trigger & AI Persona Simulator
  const [simMessage, setSimMessage] = useState(
    activeNiche.simulatorExamples[0] || 'Olá, gostaria de mais informações.',
  );
  const [simLoading, setSimLoading] = useState(false);
  const [simReply, setSimReply] = useState<{
    ruleName: string;
    matchedKeywords: string[];
    agentName: string;
    toneLabel: string;
    mode: CrmAutoResponderResponseMode;
    replyText: string;
    appliedTemperature?: number;
    appliedMaxOutputTokens?: number;
    usedDynamicInstructions?: boolean;
  } | null>(null);
  const [simError, setSimError] = useState<string | null>(null);

  const agentById = useMemo(
    () => new Map(crmState.aiAgents.map((a) => [a.id, a])),
    [crmState.aiAgents],
  );

  const activeParamsAgent = useMemo(
    () => agentById.get(selectedParamsAgentId) || crmState.aiAgents[0] || null,
    [agentById, selectedParamsAgentId, crmState.aiAgents],
  );

  const handleUpdateAiParams = (next: { temperature: number; maxOutputTokens: number }) => {
    if (!activeParamsAgent) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      aiAgents: prev.aiAgents.map((a) =>
        a.id === activeParamsAgent.id
          ? {
              ...a,
              temperature: next.temperature,
              maxOutputTokens: next.maxOutputTokens,
            }
          : a,
      ),
    }));
  };

  const parsedFormKeywords = useMemo(
    () => parseKeywordsInput(form.keywordsRaw),
    [form.keywordsRaw],
  );

  const liveMatchPreview = useMemo(() => {
    if (!simMessage.trim()) return null;
    return matchAutoResponderRule(simMessage, rules);
  }, [simMessage, rules]);

  const activeRulesCount = rules.filter((r) => r.enabled).length;
  const totalTriggers = rules.reduce((sum, r) => sum + (Number(r.triggerCount) || 0), 0);

  const openCreateForm = () => {
    setForm({
      id: null,
      name: '',
      keywordsRaw: '',
      matchMode: 'any',
      responseMode: 'ai_persona',
      agentId: defaultAgentId,
      aiGuidance: '',
      fixedReply: '',
      cooldownMinutes: 10,
      enabled: true,
    });
    setFormOpen(true);
  };

  const openEditForm = (rule: CrmAutoResponderRule) => {
    setForm({
      id: rule.id,
      name: rule.name,
      keywordsRaw: rule.keywords.join(', '),
      matchMode: rule.matchMode,
      responseMode: rule.responseMode,
      agentId: agentById.has(rule.agentId) ? rule.agentId : defaultAgentId,
      aiGuidance: rule.aiGuidance || '',
      fixedReply: rule.fixedReply || '',
      cooldownMinutes: rule.cooldownMinutes,
      enabled: rule.enabled,
    });
    setFormOpen(true);
  };

  const handleToggleMaster = () => {
    const nextEnabled = !masterEnabled;
    onUpdateCrmState((prev) => ({
      ...prev,
      autoResponderEnabled: nextEnabled,
    }));
    onNotify(
      nextEnabled
        ? 'Auto-Responder WhatsApp ativado para novas mensagens.'
        : 'Auto-Responder WhatsApp pausado.',
    );
  };

  const handleToggleRule = (ruleId: string) => {
    onUpdateCrmState((prev) => ({
      ...prev,
      autoResponderRules: (prev.autoResponderRules || []).map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled, updatedAtIso: new Date().toISOString() } : r,
      ),
    }));
  };

  const handleDeleteRule = async (rule: CrmAutoResponderRule) => {
    const ok = await confirmDelete({
      entityLabel: 'regra de auto-responder',
      itemName: rule.name,
    });
    if (!ok) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      autoResponderRules: (prev.autoResponderRules || []).filter((r) => r.id !== rule.id),
    }));
    if (form.id === rule.id) setFormOpen(false);
    onNotify(`Regra "${rule.name}" removida.`);
  };

  const handleAppendSuggestedKeyword = (kw: string) => {
    const existing = parseKeywordsInput(form.keywordsRaw);
    if (existing.some((k) => k.toLowerCase() === kw.toLowerCase())) return;
    setForm((prev) => ({
      ...prev,
      keywordsRaw: [...existing, kw].join(', '),
    }));
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    const keywords = parseKeywordsInput(form.keywordsRaw);
    if (!cleanName) {
      onNotify('Informe um nome para a regra de Auto-Responder.', false);
      return;
    }
    if (keywords.length === 0) {
      onNotify('Informe pelo menos uma palavra-chave gatilho (ex: boleto, imposto).', false);
      return;
    }
    if (form.responseMode === 'fixed_template' && !form.fixedReply.trim()) {
      onNotify('Informe o texto da mensagem fixa ou alterne para IA com Persona Treinada.', false);
      return;
    }

    const nowIso = new Date().toISOString();
    if (form.id) {
      onUpdateCrmState((prev) => ({
        ...prev,
        autoResponderRules: (prev.autoResponderRules || []).map((r) =>
          r.id === form.id
            ? {
                ...r,
                name: cleanName,
                keywords,
                matchMode: form.matchMode,
                responseMode: form.responseMode,
                agentId: form.agentId || defaultAgentId,
                aiGuidance: form.aiGuidance.trim(),
                fixedReply: form.fixedReply.trim(),
                cooldownMinutes: Math.max(0, Math.min(1440, Number(form.cooldownMinutes) || 0)),
                enabled: form.enabled,
                updatedAtIso: nowIso,
              }
            : r,
        ),
      }));
      onNotify(`Regra "${cleanName}" atualizada.`);
    } else {
      const newRule: CrmAutoResponderRule = {
        id: `ar-${uid()}`,
        name: cleanName,
        enabled: form.enabled,
        keywords,
        matchMode: form.matchMode,
        responseMode: form.responseMode,
        agentId: form.agentId || defaultAgentId,
        aiGuidance: form.aiGuidance.trim(),
        fixedReply: form.fixedReply.trim(),
        cooldownMinutes: Math.max(0, Math.min(1440, Number(form.cooldownMinutes) || 0)),
        triggerCount: 0,
        updatedAtIso: nowIso,
      };
      onUpdateCrmState((prev) => ({
        ...prev,
        autoResponderRules: [newRule, ...(prev.autoResponderRules || [])],
      }));
      onNotify(`Regra "${cleanName}" criada com ${keywords.length} palavra(s)-chave.`);
    }

    setFormOpen(false);
  };

  const handleRunSimulation = async (overrideMsg?: string) => {
    const sampleText = (overrideMsg !== undefined ? overrideMsg : simMessage).trim();
    if (!sampleText) return;
    if (overrideMsg !== undefined) setSimMessage(sampleText);

    setSimError(null);
    setSimReply(null);

    const matched = matchAutoResponderRule(sampleText, rules);
    if (!matched) {
      setSimError(
        'Nenhuma regra ativa correspondeu às palavras desta mensagem. Crie uma regra ou ative um gatilho correspondente.',
      );
      return;
    }

    const agent = agentById.get(matched.rule.agentId) || crmState.aiAgents[0];
    const toneMeta = getTonePresetMeta(agent?.toneOfVoice);

    if (matched.rule.responseMode === 'fixed_template') {
      const replyText = renderFixedAutoReplyTemplate(
        matched.rule.fixedReply || '',
        'Cliente Simulado',
        'Empresa Demo',
      );
      setSimReply({
        ruleName: matched.rule.name,
        matchedKeywords: matched.matchedKeywords,
        agentName: 'Mensagem Fixa',
        toneLabel: 'Modelo Direto',
        mode: 'fixed_template',
        replyText: replyText || '(Mensagem fixa vazia)',
      });
      return;
    }

    if (!agent) {
      setSimError('Nenhum Agente de IA configurado. Cadastre uma persona na aba Agente de IA.');
      return;
    }

    setSimLoading(true);
    try {
      const payload = buildAutoResponderCopilotPayload({
        rule: matched.rule,
        agent,
        matchedKeywords: matched.matchedKeywords,
        incomingMessage: sampleText,
        contactName: 'Cliente WhatsApp',
        companyName: dynamicInstructionsActive
          ? systemInstructions.companyName || 'Simulação Auto-Responder'
          : 'Simulação Auto-Responder',
        systemInstructions,
      });

      const res = await fetch('/api/crm-apex/copilot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        output?: string;
        appliedTemperature?: number;
        appliedMaxOutputTokens?: number;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.output) {
        throw new Error(data.error || 'Não foi possível gerar a resposta automática com a IA.');
      }

      const fallbackParams = normalizeAiGenerationParams(agent);
      const effectiveToneLabel = dynamicInstructionsActive
        ? dynamicToneMeta.label
        : toneMeta.label;

      setSimReply({
        ruleName: matched.rule.name,
        matchedKeywords: matched.matchedKeywords,
        agentName: agent.name,
        toneLabel: effectiveToneLabel,
        mode: 'ai_persona',
        replyText: data.output,
        appliedTemperature:
          typeof data.appliedTemperature === 'number'
            ? data.appliedTemperature
            : fallbackParams.temperature,
        appliedMaxOutputTokens:
          typeof data.appliedMaxOutputTokens === 'number'
            ? data.appliedMaxOutputTokens
            : fallbackParams.maxOutputTokens,
        usedDynamicInstructions: dynamicInstructionsActive,
      });
    } catch (err) {
      setSimError(
        err instanceof Error ? err.message : 'Erro ao simular a resposta automática com IA.',
      );
    } finally {
      setSimLoading(false);
    }
  };

  const selectedFormAgent = agentById.get(form.agentId) || crmState.aiAgents[0];

  return (
    <div className="space-y-4" data-testid="crm-auto-responder-view">
      {/* Top Control Header */}
      <section className="apex-crm-card rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Zap className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Regras de Auto-Responder WhatsApp
            </h3>
            <span className="text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              · {activeRulesCount} de {rules.length} ativas · {totalTriggers} disparo(s)
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            {whatsappConnected
              ? 'WhatsApp Online: mensagens recebidas que contenham as palavras-chave abaixo serão respondidas automaticamente.'
              : 'Configure seus gatilhos agora e conecte o WhatsApp via QR Code para disparar respostas reais automaticamente.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleMaster}
            data-testid="ar-master-toggle"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              masterEnabled
                ? 'border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/16 text-teal-700 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>{masterEnabled ? 'Auto-Responder Ativo' : 'Auto-Responder Pausado'}</span>
          </button>

          {!whatsappConnected && (
            <button
              type="button"
              onClick={onOpenWhatsappConnect}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              <span>Conectar WhatsApp</span>
            </button>
          )}

          <button
            type="button"
            onClick={openCreateForm}
            data-testid="ar-new-rule-btn"
            className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nova Regra</span>
          </button>
        </div>
      </section>

      {/* Wait Intervals Between Messages & Business-Hours Schedule Editor */}
      <CrmAutoResponderSchedulePanel
        scheduleConfig={crmState.autoResponderSchedule}
        onChange={(nextSchedule) =>
          onUpdateCrmState((prev) => ({
            ...prev,
            autoResponderSchedule: nextSchedule,
          }))
        }
        onNotify={onNotify}
      />

      {/* Multi-Niche Quick Kit Bar */}
      <section
        className="apex-crm-card rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
        data-testid="ar-niche-kit-bar"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/30 to-[#10B981]/30 border border-[#38BDF8]/35 text-teal-700 dark:text-teal-300">
            <Briefcase className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Estrutura Multi-Nicho
              </h3>
              <span className="text-xs font-semibold text-teal-700 dark:text-teal-300" data-testid="ar-active-niche-label">
                · Nicho ativo: {activeNiche.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
              Carregue gatilhos prontos e contexto da IA para qualquer segmento em 1 clique.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={nicheSelection}
            data-testid="ar-niche-select"
            onChange={(e) => setNicheSelection(e.target.value as CrmBusinessNicheId)}
            aria-label="Escolher nicho de negócio para o Auto-Responder"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
          >
            {CRM_NICHE_PRESETS.map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => handleLoadNicheRules(nicheSelection)}
            data-testid="ar-apply-niche-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/16 px-3 py-1.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Carregar Regras do Nicho</span>
          </button>
          {onOpenFlowBuilder && (
            <button
              type="button"
              onClick={onOpenFlowBuilder}
              data-testid="ar-open-flows-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              <GitBranch className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Abrir Fluxos →</span>
            </button>
          )}
        </div>
      </section>

      {/* Dynamic AI System Instructions & Company Context Strip */}
      <section
        className="apex-crm-card rounded-2xl overflow-hidden"
        data-testid="ar-dynamic-instructions-card"
      >
        <div className="px-5 py-3.5 bg-slate-50/90 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/30 to-[#10B981]/30 border border-[#38BDF8]/35 text-teal-700 dark:text-teal-300">
              <FileCode2 className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  Instruções de Sistema &amp; Contexto da Empresa
                </h3>
                <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                  · {dynamicInstructionsActive ? 'Sincronizado dinamicamente' : 'Usando apenas persona do agente'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                Empresa: <strong className="text-slate-800 dark:text-slate-100">{systemInstructions.companyName || 'Não informada'}</strong> · Tom ativo:{' '}
                <strong className="text-teal-700 dark:text-teal-300">{dynamicToneMeta.label}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setQuickInstructionsOpen((v) => !v)}
              data-testid="ar-toggle-quick-instructions-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              {quickInstructionsOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              <span>{quickInstructionsOpen ? 'Recolher ajuste rápido' : 'Ajustar tom e contexto'}</span>
            </button>
            {onOpenSystemInstructions && (
              <button
                type="button"
                onClick={onOpenSystemInstructions}
                data-testid="ar-open-full-instructions-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/16 px-3 py-1.5 text-[11px] font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer whitespace-nowrap"
              >
                <span>Gerenciador completo →</span>
              </button>
            )}
          </div>
        </div>

        {quickInstructionsOpen && (
          <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Tom de Voz Dinâmico
                <select
                  value={systemInstructions.toneOfVoice}
                  data-testid="ar-quick-tone-select"
                  onChange={(e) =>
                    updateSystemInstructions({
                      toneOfVoice: e.target.value as CrmAiToneOfVoice,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                >
                  {TONE_OF_VOICE_PRESETS.map((tone) => (
                    <option key={tone.id} value={tone.id}>
                      {tone.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Nome da Empresa
                <input
                  type="text"
                  value={systemInstructions.companyName}
                  data-testid="ar-quick-company-input"
                  onChange={(e) => updateSystemInstructions({ companyName: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>

              <div className="flex items-end">
                <label className="w-full flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dynamicInstructionsActive}
                    onChange={(e) =>
                      updateSystemInstructions({
                        enabled: true,
                        applyToAutoResponder: e.target.checked,
                      })
                    }
                    className="accent-[#10B981]"
                  />
                  <span>Aplicar ao Auto-Responder</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span className="inline-flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Contexto da Empresa</span>
                </span>
                <textarea
                  rows={2}
                  value={systemInstructions.companyContext}
                  data-testid="ar-quick-context-input"
                  onChange={(e) => updateSystemInstructions({ companyContext: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-2.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Instruções de Sistema (System Prompt)
                <textarea
                  rows={2}
                  value={systemInstructions.systemDirectives}
                  data-testid="ar-quick-directives-input"
                  onChange={(e) => updateSystemInstructions({ systemDirectives: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-2.5 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>
            </div>
          </div>
        )}
      </section>

      {/* AI Creativity & Max Tokens Control for WhatsApp Auto-Replies */}
      {activeParamsAgent && (
        <CrmAiParamsControl
          temperature={activeParamsAgent.temperature}
          maxOutputTokens={activeParamsAgent.maxOutputTokens}
          model={activeParamsAgent.model}
          agentName={activeParamsAgent.name}
          agents={crmState.aiAgents}
          selectedAgentId={activeParamsAgent.id}
          onSelectAgent={setSelectedParamsAgentId}
          onChange={handleUpdateAiParams}
          testIdPrefix="ai-param"
        />
      )}

      {/* Main 2-Column Layout: Rules & Form (7/12) + Live Trigger Simulator (5/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Column: Rule Editor + Rules List + Recent Logs */}
        <section className="xl:col-span-7 space-y-4">
          {formOpen && (
            <form
              onSubmit={handleSaveRule}
              data-testid="ar-rule-form"
              className="rounded-2xl border border-teal-300 dark:border-teal-500/50 bg-white dark:bg-[#111A2E] overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-teal-700 dark:text-teal-300">
                  {form.id ? 'Editar Regra de Auto-Responder' : 'Nova Regra de Auto-Responder'}
                </span>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label="Fechar formulário de regra"
                  className="text-slate-600 dark:text-slate-300 hover:text-[#ECFDF5] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Nome da Regra
                    <input
                      type="text"
                      required
                      value={form.name}
                      data-testid="ar-rule-name-input"
                      onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="Ex: Solicitação de Certidão Negativa"
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Modo de Correspondência
                    <select
                      value={form.matchMode}
                      data-testid="ar-rule-matchmode-select"
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          matchMode: e.target.value as CrmAutoResponderMatchMode,
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                    >
                      <option value="any">Qualquer palavra-chave (recomendado)</option>
                      <option value="all">Todas as palavras-chave</option>
                      <option value="exact">Mensagem exata</option>
                    </select>
                  </label>
                </div>

                <div>
                  <label
                    htmlFor="ar-keywords-input"
                    className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Palavras-chave Gatilho (separadas por vírgula)
                  </label>
                  <input
                    id="ar-keywords-input"
                    type="text"
                    required
                    value={form.keywordsRaw}
                    data-testid="ar-rule-keywords-input"
                    onChange={(e) => setForm((p) => ({ ...p, keywordsRaw: e.target.value }))}
                    placeholder="Ex: boleto, imposto, das, segunda via"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Sugestões ({activeNiche.shortLabel}):
                    </span>
                    {activeNiche.suggestedKeywords.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => handleAppendSuggestedKeyword(kw)}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7] transition cursor-pointer"
                      >
                        + {kw}
                      </button>
                    ))}
                  </div>
                  {parsedFormKeywords.length > 0 && (
                    <p className="mt-1.5 text-[11px] text-teal-700 dark:text-teal-300">
                      Gatilhos detectados ({parsedFormKeywords.length}):{' '}
                      <span className="text-teal-900 dark:text-teal-100">{parsedFormKeywords.join(' · ')}</span>
                    </p>
                  )}
                </div>

                {/* Response Mode Selector */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Tipo de Resposta Automática
                    <select
                      value={form.responseMode}
                      data-testid="ar-rule-responsemode-select"
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          responseMode: e.target.value as CrmAutoResponderResponseMode,
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                    >
                      <option value="ai_persona">IA com Persona Treinada (Gemini)</option>
                      <option value="fixed_template">Mensagem Fixa Personalizada</option>
                    </select>
                  </label>

                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Intervalo anti-repetição (minutos por contato)
                    <input
                      type="number"
                      min={0}
                      max={1440}
                      value={form.cooldownMinutes}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, cooldownMinutes: Number(e.target.value) || 0 }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num tabular-nums text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                    />
                  </label>
                </div>

                {form.responseMode === 'ai_persona' ? (
                  <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="ar-agent-select"
                        className="text-xs font-semibold text-slate-600 dark:text-slate-300"
                      >
                        Agente de IA / Persona Treinada
                      </label>
                      <button
                        type="button"
                        onClick={onOpenAiAgentSettings}
                        className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:text-[#6EE7B7] cursor-pointer"
                      >
                        Editar Persona &amp; Base de Conhecimento →
                      </button>
                    </div>
                    <select
                      id="ar-agent-select"
                      value={form.agentId}
                      data-testid="ar-rule-agent-select"
                      onChange={(e) => setForm((p) => ({ ...p, agentId: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                    >
                      {crmState.aiAgents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name} ({getTonePresetMeta(agent.toneOfVoice).label})
                        </option>
                      ))}
                    </select>

                    {selectedFormAgent && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        Tom ativo:{' '}
                        <strong className="text-teal-900 dark:text-teal-100">
                          {getTonePresetMeta(selectedFormAgent.toneOfVoice).label}
                        </strong>{' '}
                        ·{' '}
                        {(selectedFormAgent.knowledgeDocuments || []).filter((d) => d.enabled)
                          .length}{' '}
                        documento(s) de conhecimento anexados.
                      </p>
                    )}

                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Diretriz específica para a IA quando este gatilho disparar
                      <textarea
                        rows={3}
                        value={form.aiGuidance}
                        data-testid="ar-rule-guidance-input"
                        onChange={(e) => setForm((p) => ({ ...p, aiGuidance: e.target.value }))}
                        placeholder="Ex: Oriente o cliente a informar o CNPJ e a competência para agilizar a emissão da certidão negativa ou boleto."
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                      />
                    </label>
                  </div>
                ) : (
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Mensagem Fixa de Resposta (use {'{nome}'} ou {'{empresa}'})
                    <textarea
                      rows={3}
                      required
                      value={form.fixedReply}
                      data-testid="ar-rule-fixed-input"
                      onChange={(e) => setForm((p) => ({ ...p, fixedReply: e.target.value }))}
                      placeholder="Olá {nome}! Recebemos sua mensagem e nossa equipe já está providenciando o documento."
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                    />
                  </label>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#ECFDF5] cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    data-testid="ar-rule-submit-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{form.id ? 'Salvar Alterações' : 'Criar Regra'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Rules List */}
          <div className="apex-crm-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Gatilhos Configurados ({rules.length})
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Avaliados de cima para baixo a cada nova mensagem recebida no WhatsApp
                </p>
              </div>
            </div>

            {rules.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Nenhuma regra de Auto-Responder configurada ainda.
                </p>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Criar Primeira Regra</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#1A3B54]/70">
                {rules.map((rule) => {
                  const agent = agentById.get(rule.agentId) || crmState.aiAgents[0];
                  const toneLabel = dynamicInstructionsActive
                    ? `${dynamicToneMeta.label} · Dinâmico`
                    : getTonePresetMeta(agent?.toneOfVoice).label;

                  return (
                    <div
                      key={rule.id}
                      data-testid={`ar-rule-item-${rule.id}`}
                      className="p-4 sm:p-5 space-y-2.5 hover:bg-[#071528]/60 transition"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h5 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">{rule.name}</h5>
                            <span className="text-xs text-slate-500 dark:text-slate-400">·</span>
                            <span
                              className={`text-xs font-bold ${
                                rule.enabled ? 'text-teal-600 dark:text-teal-400' : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {rule.enabled ? 'Ativa' : 'Pausada'}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">·</span>
                            <span className="text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
                              {rule.triggerCount} disparo(s)
                            </span>
                          </div>

                          <div className="mt-1.5 text-xs text-slate-700 dark:text-slate-200">
                            <span className="text-slate-600 dark:text-slate-400">Palavras-chave: </span>
                            <span className="font-semibold text-sky-800 dark:text-[#E0F2FE]">
                              {rule.keywords.join(', ')}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400"> · </span>
                            <span className="text-slate-600 dark:text-slate-300">
                              {MATCH_MODE_LABELS[rule.matchMode]}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleRule(rule.id)}
                            data-testid={`ar-toggle-rule-${rule.id}`}
                            aria-label={`${rule.enabled ? 'Pausar' : 'Ativar'} regra ${rule.name}`}
                            className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                              rule.enabled
                                ? 'border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/16 text-teal-700 dark:text-teal-300'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {rule.enabled ? 'Pausar' : 'Ativar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditForm(rule)}
                            aria-label={`Editar regra ${rule.name}`}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-1.5 text-slate-700 dark:text-slate-200 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#F0F9FF] cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(rule)}
                            aria-label={`Excluir regra ${rule.name}`}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-1.5 text-slate-700 dark:text-slate-200 hover:border-rose-500/50 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {rule.responseMode === 'ai_persona' ? (
                          <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
                            <Bot className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              IA: <strong>{agent?.name || 'Agente Padrão'}</strong> ({toneLabel})
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-800 dark:text-slate-100">Resposta Fixa Personalizada</span>
                        )}
                        {rule.responseMode === 'ai_persona' && agent && (
                          <>
                            <span>·</span>
                            <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                              Temp {normalizeAiGenerationParams(agent).temperature.toFixed(1)} · Máx{' '}
                              {normalizeAiGenerationParams(agent).maxOutputTokens} tok
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span className="font-mono-num tabular-nums">
                          Cooldown: {rule.cooldownMinutes} min
                        </span>
                      </div>

                      {rule.responseMode === 'ai_persona' && rule.aiGuidance && (
                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0B1120] rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
                          {rule.aiGuidance}
                        </p>
                      )}
                      {rule.responseMode === 'fixed_template' && rule.fixedReply && (
                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#0B1120] rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2">
                          “{rule.fixedReply}”
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Execution Log */}
          {logs.length > 0 && (
            <div className="apex-crm-card rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729]">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Histórico de Disparos Automáticos ({logs.length})
                </h4>
              </div>
              <div className="divide-y divide-[#1A3B54]/70">
                {logs.slice(0, 6).map((log) => (
                  <div key={log.id} className="px-5 py-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {log.contactName}{' '}
                        <span className="font-normal text-slate-600 dark:text-slate-300">
                          · Regra: {log.ruleName} ({log.matchedKeywords.join(', ')})
                        </span>
                      </span>
                      <span className="text-[11px] font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                        {formatTimeHm(log.createdAtIso)} ·{' '}
                        {log.deliveredWhatsapp ? 'Enviado WhatsApp' : 'Registrado no CRM'}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 truncate">Cliente: “{log.incomingExcerpt}”</p>
                    <p className="text-teal-700 dark:text-teal-300 truncate">
                      {log.agentName}: “{log.replyExcerpt}”
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Live Keyword Trigger & AI Persona Simulator */}
        <aside
          className="xl:col-span-5 xl:sticky xl:top-4 apex-crm-card rounded-2xl overflow-hidden"
          data-testid="ar-simulator-panel"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Simulador de Gatilho &amp; Resposta IA
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Teste uma mensagem de cliente e veja qual regra e persona respondem
              </p>
            </div>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="ar-sim-input"
                className="block text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Mensagem simulada recebida no WhatsApp
              </label>
              <textarea
                id="ar-sim-input"
                rows={3}
                value={simMessage}
                data-testid="ar-sim-input"
                onChange={(e) => setSimMessage(e.target.value)}
                placeholder={`Digite como um lead do segmento ${activeNiche.shortLabel}...`}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
              <div className="space-y-1.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Testes rápidos ({activeNiche.shortLabel}):
                </span>
                <div className="flex flex-col gap-1.5">
                  {activeNiche.simulatorExamples.map((example, idx) => (
                    <button
                      key={example}
                      type="button"
                      data-testid={`ar-sim-example-${idx}`}
                      onClick={() => void handleRunSimulation(example)}
                      className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-[11px] text-teal-900 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
                    >
                      “{example}”
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Instant Rule Detection Banner */}
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                liveMatchPreview
                  ? 'border-teal-300 dark:border-teal-500/40 bg-teal-50/80 dark:bg-[#0D282C] text-teal-900 dark:text-teal-100'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
              }`}
              data-testid="ar-sim-match-status"
            >
              {liveMatchPreview ? (
                <div className="space-y-1">
                  <div className="font-extrabold text-teal-700 dark:text-teal-300">
                    Gatilho detectado: {liveMatchPreview.rule.name}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Palavra(s)-chave:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {liveMatchPreview.matchedKeywords.join(', ')}
                    </strong>{' '}
                    · Modo:{' '}
                    {liveMatchPreview.rule.responseMode === 'ai_persona'
                      ? `IA (${agentById.get(liveMatchPreview.rule.agentId)?.name || 'Agente'})`
                      : 'Mensagem Fixa'}
                  </div>
                </div>
              ) : (
                <span>Nenhuma regra ativa correspondeu às palavras digitadas acima.</span>
              )}
            </div>

            <button
              type="button"
              disabled={simLoading || !simMessage.trim()}
              onClick={() => void handleRunSimulation()}
              data-testid="ar-sim-run-btn"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl apex-btn-primary px-4 py-2.5 text-xs font-extrabold disabled:opacity-50 transition cursor-pointer"
            >
              {simLoading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Gerando resposta com persona treinada...</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Simular Resposta Automática</span>
                </>
              )}
            </button>

            {simError && (
              <div
                data-testid="ar-sim-error"
                className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {simError}
              </div>
            )}

            {simReply && (
              <div
                data-testid="ar-sim-result"
                className="rounded-xl border border-teal-300 dark:border-teal-500/40 bg-slate-50 dark:bg-[#0B1120] p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 pb-2">
                  <span className="font-extrabold text-teal-700 dark:text-teal-300">{simReply.agentName}</span>
                  <span className="font-mono-num tabular-nums">
                    {simReply.toneLabel}
                    {simReply.usedDynamicInstructions ? ' · Instruções Dinâmicas' : ''} · Gatilho:{' '}
                    {simReply.matchedKeywords.join(', ')}
                    {typeof simReply.appliedTemperature === 'number' &&
                    typeof simReply.appliedMaxOutputTokens === 'number'
                      ? ` · Temp ${simReply.appliedTemperature.toFixed(1)} · Máx ${simReply.appliedMaxOutputTokens} tokens`
                      : ''}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                  {simReply.replyText}
                </p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
