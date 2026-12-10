import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  HeartHandshake,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CrmFlowFollowUpRule,
  CrmFlowFollowUpTrigger,
  CrmFlowHumanizationConfig,
  CrmFlowKnowledgeItem,
  CrmFlowMultimediaPolicy,
  CrmFlowTimingConfig,
  CrmLeadFlow,
} from '../../types/crmApex';
import { getNichePreset } from '../../utils/crmNiches';
import {
  analyzeFlowForOptimization,
  applyOptimizationSuggestion,
  computeFlowOptimizationScore,
  createDefaultFollowUpRules,
  createDefaultHumanizationConfig,
  createDefaultMultimediaPolicy,
  getSmartTimingForNiche,
  type FlowOptimizationSuggestion,
} from '../../utils/crmFlowStudioLogic';
import { uid } from '../../utils/format';

interface CrmFlowStrategySettingsPanelProps {
  flow: CrmLeadFlow;
  businessName: string;
  onUpdateFlow: (updater: (flow: CrmLeadFlow) => CrmLeadFlow) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type SettingsSubTab =
  | 'humanizacao'
  | 'tempos'
  | 'conhecimento'
  | 'followup'
  | 'multimidia'
  | 'otimizacao';

const FOLLOWUP_LABELS: Record<CrmFlowFollowUpTrigger, string> = {
  sem_resposta: 'Lead não respondeu',
  orcamento_pendente: 'Solicitou orçamento e parou',
  abandono_compra: 'Abandonou o fechamento',
};

const KB_CATEGORIES: Array<{ id: CrmFlowKnowledgeItem['category']; label: string }> = [
  { id: 'produto', label: 'Produto' },
  { id: 'servico', label: 'Serviço' },
  { id: 'preco', label: 'Preço / Tabela' },
  { id: 'prazo', label: 'Prazo / Entrega' },
  { id: 'condicao', label: 'Condição / Pagamento' },
  { id: 'catalogo', label: 'Catálogo / Link' },
  { id: 'faq', label: 'Dúvida Frequente' },
];

export const CrmFlowStrategySettingsPanel: React.FC<CrmFlowStrategySettingsPanelProps> = ({
  flow,
  businessName,
  onUpdateFlow,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<SettingsSubTab>('humanizacao');

  // Knowledge item quick form
  const [kbCategory, setKbCategory] = useState<CrmFlowKnowledgeItem['category']>('produto');
  const [kbTitle, setKbTitle] = useState('');
  const [kbContent, setKbContent] = useState('');
  const [kbPrice, setKbPrice] = useState('');
  const [kbTurnaround, setKbTurnaround] = useState('');

  // Gemini AI timing & optimization states
  const [timingAiLoading, setTimingAiLoading] = useState(false);
  const [timingAiError, setTimingAiError] = useState<string | null>(null);

  const [optAiLoading, setOptAiLoading] = useState(false);
  const [optAiError, setOptAiError] = useState<string | null>(null);
  const [aiAuditResult, setAiAuditResult] = useState<{
    score: number;
    summary: string;
    suggestions: Array<{
      id: string;
      severity: string;
      title: string;
      description: string;
      impactLabel: string;
      recommendedAction: string;
    }>;
  } | null>(null);

  const nichePreset = getNichePreset(flow.nicheId);

  const humanization: CrmFlowHumanizationConfig = useMemo(
    () => flow.humanization || createDefaultHumanizationConfig(businessName),
    [flow.humanization, businessName],
  );

  const timing: CrmFlowTimingConfig = useMemo(
    () => flow.timing || getSmartTimingForNiche(flow.nicheId),
    [flow.timing, flow.nicheId],
  );

  const knowledgeItems: CrmFlowKnowledgeItem[] = flow.knowledgeItems || [];
  const strictKnowledgeOnly = flow.strictKnowledgeOnly !== false;

  const followUps: CrmFlowFollowUpRule[] = useMemo(
    () => (flow.followUps && flow.followUps.length > 0 ? flow.followUps : createDefaultFollowUpRules()),
    [flow.followUps],
  );

  const multimediaPolicy: CrmFlowMultimediaPolicy = useMemo(
    () => flow.multimediaPolicy || createDefaultMultimediaPolicy(),
    [flow.multimediaPolicy],
  );

  const localSuggestions = useMemo(() => analyzeFlowForOptimization(flow), [flow]);
  const localScore = useMemo(
    () => computeFlowOptimizationScore(localSuggestions),
    [localSuggestions],
  );
  const localSummary =
    localSuggestions.length === 0
      ? 'Fluxo completo com qualificação, objeções, follow-up e fechamento ativos.'
      : `${localSuggestions.length} oportunidade(s) prática(s) encontrada(s) para aumentar a conversão e reduzir abandonos.`;

  const updateHumanization = (patch: Partial<CrmFlowHumanizationConfig>) => {
    onUpdateFlow((f) => ({
      ...f,
      humanization: {
        ...(f.humanization || createDefaultHumanizationConfig(businessName)),
        ...patch,
      },
    }));
  };

  const updateTiming = (patch: Partial<CrmFlowTimingConfig>) => {
    onUpdateFlow((f) => ({
      ...f,
      timing: {
        ...(f.timing || getSmartTimingForNiche(f.nicheId)),
        ...patch,
      },
    }));
  };

  const updateMultimedia = (patch: Partial<CrmFlowMultimediaPolicy>) => {
    onUpdateFlow((f) => ({
      ...f,
      multimediaPolicy: {
        ...(f.multimediaPolicy || createDefaultMultimediaPolicy()),
        ...patch,
      },
    }));
  };

  const handleAddKnowledgeItem = () => {
    if (!kbTitle.trim() || !kbContent.trim()) {
      onNotify('Preencha o título e os detalhes do item de conhecimento.', false);
      return;
    }
    const newItem: CrmFlowKnowledgeItem = {
      id: `kb-${uid()}`,
      category: kbCategory,
      title: kbTitle.trim(),
      details: kbContent.trim(),
      priceText: kbPrice.trim() || undefined,
      turnaroundText: kbTurnaround.trim() || undefined,
      active: true,
    };
    onUpdateFlow((f) => ({
      ...f,
      knowledgeItems: [newItem, ...(f.knowledgeItems || [])],
    }));
    setKbTitle('');
    setKbContent('');
    setKbPrice('');
    setKbTurnaround('');
    onNotify(`Item "${newItem.title}" salvo na base de conhecimento do fluxo.`);
  };

  const handleRemoveKnowledgeItem = (id: string) => {
    onUpdateFlow((f) => ({
      ...f,
      knowledgeItems: (f.knowledgeItems || []).filter((item) => item.id !== id),
    }));
  };

  const handleUpdateFollowUp = (id: string, patch: Partial<CrmFlowFollowUpRule>) => {
    onUpdateFlow((f) => {
      const current =
        f.followUps && f.followUps.length > 0 ? f.followUps : createDefaultFollowUpRules();
      return {
        ...f,
        followUps: current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      };
    });
  };

  const handleSuggestTimingWithAi = async () => {
    setTimingAiLoading(true);
    setTimingAiError(null);
    try {
      const res = await fetch('/api/crm-apex/flow-ai/suggest-timing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          businessName,
          nicheLabel: nichePreset.label,
          subniche: flow.subniche,
          routineDescription: flow.description,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        timing?: {
          replyDelaySeconds: number;
          betweenMessagesSeconds: number;
          waitResponseTimeoutMinutes: number;
          humanEscalationMinutes: number;
          businessHoursStart: string;
          businessHoursEnd: string;
          rationale: string;
        };
      };
      if (!res.ok || !data.ok || !data.timing) {
        setTimingAiError(data.error || 'Não foi possível consultar a IA para tempos.');
        return;
      }
      updateTiming({
        replyDelaySeconds: data.timing.replyDelaySeconds,
        betweenMessagesSeconds: data.timing.betweenMessagesSeconds,
        waitForLeadMinutes: data.timing.waitResponseTimeoutMinutes,
        humanEscalationMinutes: data.timing.humanEscalationMinutes,
        businessHoursStart: data.timing.businessHoursStart,
        businessHoursEnd: data.timing.businessHoursEnd,
        aiSuggestedNote: data.timing.rationale,
      });
      onNotify('Tempos inteligentes sugeridos pela IA aplicados ao fluxo!');
    } catch (err) {
      setTimingAiError(
        err instanceof Error ? err.message : 'Erro ao consultar sugestão de tempos da IA.',
      );
    } finally {
      setTimingAiLoading(false);
    }
  };

  const handleRunDeepAiAudit = async () => {
    setOptAiLoading(true);
    setOptAiError(null);
    try {
      const compactSummary = JSON.stringify({
        name: flow.name,
        niche: nichePreset.label,
        subniche: flow.subniche,
        triggerType: flow.triggerType,
        steps: flow.steps.map((s) => ({
          type: s.type,
          title: s.title,
          salesStage: s.salesStage,
          message: s.message?.slice(0, 220),
          optionsCount: s.options?.length || 0,
        })),
        hasHumanization: Boolean(flow.humanization),
        knowledgeItemsCount: (flow.knowledgeItems || []).length,
        followUpsEnabled: (flow.followUps || []).filter((fu) => fu.enabled).length,
      });

      const res = await fetch('/api/crm-apex/flow-ai/optimize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          businessName,
          nicheLabel: nichePreset.label,
          subniche: flow.subniche,
          flowSummaryJson: compactSummary,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        score?: number;
        summary?: string;
        suggestions?: Array<{
          id: string;
          severity: string;
          title: string;
          description: string;
          impactLabel: string;
          recommendedAction: string;
        }>;
      };
      if (!res.ok || !data.ok) {
        setOptAiError(data.error || 'Não foi possível concluir a auditoria da IA.');
        return;
      }
      setAiAuditResult({
        score: data.score || localScore,
        summary: data.summary || 'Auditoria concluída.',
        suggestions: data.suggestions || [],
      });
      onNotify('Auditoria estratégica da IA concluída!');
    } catch (err) {
      setOptAiError(
        err instanceof Error ? err.message : 'Erro de comunicação ao executar auditoria da IA.',
      );
    } finally {
      setOptAiLoading(false);
    }
  };

  const handleApplyLocalSuggestion = (suggestion: FlowOptimizationSuggestion) => {
    onUpdateFlow((prev) => applyOptimizationSuggestion(prev, suggestion));
    onNotify(`Melhoria "${suggestion.title}" aplicada automaticamente ao fluxo!`);
  };

  const TABS: Array<{ id: SettingsSubTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'humanizacao', label: 'Humanização', icon: HeartHandshake },
    { id: 'tempos', label: 'Tempos & Horários', icon: Clock },
    { id: 'conhecimento', label: `Base de Conhecimento (${knowledgeItems.length})`, icon: BookOpen },
    { id: 'followup', label: 'Follow-up Automático', icon: RefreshCw },
    { id: 'multimidia', label: 'Multimídia', icon: ImageIcon },
    { id: 'otimizacao', label: `Otimização IA (${localScore})`, icon: Sparkles },
  ];

  return (
    <div className="space-y-4" data-testid="flow-strategy-settings-panel">
      {/* Sub-tabs bar */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] p-1.5">
        {TABS.map((t) => {
          const IconComp = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              data-testid={`flow-settings-tab-${t.id}`}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                  : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
              }`}
            >
              <IconComp className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ATENDIMENTO HUMANIZADO */}
      {subTab === 'humanizacao' && (
        <section className="apex-crm-card rounded-2xl p-5 space-y-4" data-testid="flow-humanization-section">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Atendimento Humanizado &amp; Personalidade
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Defina como a IA conversa com seus leads, abordagem de vendas e quando transferir para atendimento humano.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Nome da Persona
              <input
                type="text"
                value={humanization.personalityName}
                onChange={(e) => updateHumanization({ personalityName: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Tom de Voz
              <select
                value={humanization.toneStyle}
                onChange={(e) =>
                  updateHumanization({
                    toneStyle: e.target.value as CrmFlowHumanizationConfig['toneStyle'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="acolhedor">Acolhedor &amp; Próximo</option>
                <option value="consultivo">Consultivo &amp; Profissional</option>
                <option value="objetivo">Objetivo &amp; Ágil</option>
                <option value="persuasivo">Persuasivo &amp; Comercial</option>
                <option value="sofisticado">Sofisticado &amp; Premium</option>
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Abordagem Comercial
              <select
                value={humanization.salesApproach}
                onChange={(e) =>
                  updateHumanization({
                    salesApproach: e.target.value as CrmFlowHumanizationConfig['salesApproach'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="consultiva">Consultiva (entende antes de ofertar)</option>
                <option value="direta">Direta (foco rápido em orçamento/fechamento)</option>
                <option value="educativa">Educativa (gera valor e autoridade)</option>
                <option value="recuperacao">Recuperação (reengaja e quebra objeções)</option>
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Estilo de Linguagem
              <select
                value={humanization.languageStyle}
                onChange={(e) =>
                  updateHumanization({
                    languageStyle: e.target.value as CrmFlowHumanizationConfig['languageStyle'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="equilibrada">Natural Equilibrada (WhatsApp real)</option>
                <option value="descontraida">Descontraída &amp; Criativa</option>
                <option value="formal">Formal &amp; Corporativa</option>
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Uso de Emojis
              <select
                value={humanization.emojiLevel}
                onChange={(e) =>
                  updateHumanization({
                    emojiLevel: e.target.value as CrmFlowHumanizationConfig['emojiLevel'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="nenhum">Nenhum emoji</option>
                <option value="moderado">Moderado (equilibrado)</option>
                <option value="expressivo">Expressivo (mais caloroso)</option>
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Tamanho das Mensagens
              <select
                value={humanization.messageLength}
                onChange={(e) =>
                  updateHumanization({
                    messageLength: e.target.value as CrmFlowHumanizationConfig['messageLength'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="curta">Curtas e diretas (estilo chat)</option>
                <option value="media">Equilibradas (2 a 4 linhas)</option>
                <option value="detalhada">Detalhadas (explicativas)</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Regras de Transferência para Humano
              <textarea
                rows={2}
                value={humanization.handoffRules}
                onChange={(e) => updateHumanization({ handoffRules: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-2.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Palavras-chave que acionam transferência imediata (separadas por vírgula)
              <input
                type="text"
                value={(humanization.handoffKeywords || []).join(', ')}
                onChange={(e) =>
                  updateHumanization({
                    handoffKeywords: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>
        </section>
      )}

      {/* TAB 2: TEMPOS & HORÁRIOS */}
      {subTab === 'tempos' && (
        <section className="apex-crm-card rounded-2xl p-5 space-y-4" data-testid="flow-timing-section">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Configurador de Tempos &amp; Horários de Atendimento
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Controle a cadência humanizada das respostas, espera por retorno, expediente e encaminhamento humano.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  updateTiming(getSmartTimingForNiche(flow.nicheId));
                  onNotify(`Cadência padrão para ${nichePreset.shortLabel} aplicada.`);
                }}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] cursor-pointer"
              >
                Padrão do Nicho
              </button>
              <button
                type="button"
                disabled={timingAiLoading}
                onClick={() => void handleSuggestTimingWithAi()}
                data-testid="flow-timing-ai-btn"
                className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold disabled:opacity-55 cursor-pointer"
              >
                {timingAiLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Sugerir Tempos com IA</span>
              </button>
            </div>
          </div>

          {timing.aiSuggestedNote && (
            <div className="rounded-xl border border-teal-200 dark:border-teal-500/35 bg-teal-50/60 dark:bg-[#0F242A] px-3.5 py-2.5 text-xs text-teal-800 dark:text-teal-200">
              <strong>Recomendação inteligente:</strong> {timing.aiSuggestedNote}
            </div>
          )}

          {timingAiError && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
              {timingAiError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Tempo de resposta inicial (seg)
              <input
                type="number"
                min={0}
                max={60}
                value={timing.replyDelaySeconds}
                onChange={(e) =>
                  updateTiming({ replyDelaySeconds: Math.max(0, Number(e.target.value) || 0) })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Intervalo entre mensagens (seg)
              <input
                type="number"
                min={0}
                max={30}
                value={timing.betweenMessagesSeconds}
                onChange={(e) =>
                  updateTiming({
                    betweenMessagesSeconds: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Espera por resposta (min)
              <input
                type="number"
                min={5}
                max={1440}
                value={timing.waitForLeadMinutes}
                onChange={(e) =>
                  updateTiming({
                    waitForLeadMinutes: Math.max(5, Number(e.target.value) || 30),
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Encaminhar humano após (min)
              <input
                type="number"
                min={1}
                max={240}
                value={timing.humanEscalationMinutes}
                onChange={(e) =>
                  updateTiming({
                    humanEscalationMinutes: Math.max(1, Number(e.target.value) || 15),
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Início do expediente
              <input
                type="time"
                value={timing.businessHoursStart}
                onChange={(e) => updateTiming({ businessHoursStart: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Fim do expediente
              <input
                type="time"
                value={timing.businessHoursEnd}
                onChange={(e) => updateTiming({ businessHoursEnd: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Fora do horário comercial
              <select
                value={timing.afterHoursBehavior || 'atender_e_agendar'}
                onChange={(e) =>
                  updateTiming({
                    afterHoursBehavior: e.target.value as CrmFlowTimingConfig['afterHoursBehavior'],
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                <option value="atender_e_agendar">Qualificar e agendar retorno</option>
                <option value="coletar_e_avisar">Coletar dados e avisar horário</option>
                <option value="pausar">Pausar automação fora do expediente</option>
              </select>
            </label>
          </div>
        </section>
      )}

      {/* TAB 3: BASE DE CONHECIMENTO */}
      {subTab === 'conhecimento' && (
        <section className="apex-crm-card rounded-2xl p-5 space-y-4" data-testid="flow-knowledge-section">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Base de Conhecimento do Negócio
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Cadastre produtos, serviços, preços, prazos, condições e catálogos para a IA responder com precisão sem inventar dados.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-xl border border-teal-300 dark:border-teal-500/40 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-2 text-xs font-bold text-teal-700 dark:text-teal-300 cursor-pointer">
              <input
                type="checkbox"
                checked={strictKnowledgeOnly}
                onChange={(e) =>
                  onUpdateFlow((f) => ({ ...f, strictKnowledgeOnly: e.target.checked }))
                }
                className="accent-[#10B981]"
              />
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Nunca inventar preços ou prazos fora desta base</span>
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <select
                value={kbCategory}
                onChange={(e) =>
                  setKbCategory(e.target.value as CrmFlowKnowledgeItem['category'])
                }
                aria-label="Categoria do conhecimento"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
              >
                {KB_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={kbTitle}
                onChange={(e) => setKbTitle(e.target.value)}
                placeholder="Título (ex: Caixa Cartonada 20x20)"
                data-testid="flow-kb-title-input"
                className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={kbPrice}
                onChange={(e) => setKbPrice(e.target.value)}
                placeholder="Preço (ex: R$ 28/un)"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                value={kbContent}
                onChange={(e) => setKbContent(e.target.value)}
                placeholder="Detalhes, condições, mínimo ou link do catálogo..."
                data-testid="flow-kb-content-input"
                className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={kbTurnaround}
                onChange={(e) => setKbTurnaround(e.target.value)}
                placeholder="Prazo (ex: 10 dias úteis)"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handleAddKnowledgeItem}
                data-testid="flow-kb-add-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl apex-btn-primary px-3 py-2 text-xs font-extrabold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Adicionar Item</span>
              </button>
            </div>
          </div>

          {knowledgeItems.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
              Nenhum item cadastrado ainda. Adicione seus produtos, valores e prazos reais acima.
            </p>
          ) : (
            <div className="divide-y divide-[#1A3B54]/70 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/75 overflow-hidden">
              {knowledgeItems.map((item) => (
                <div
                  key={item.id}
                  className="px-4 py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-extrabold text-slate-900 dark:text-slate-100">{item.title}</span>
                      <span className="text-slate-500 dark:text-slate-400">·</span>
                      <span className="text-sky-600 dark:text-sky-400 font-semibold uppercase text-[10px]">
                        {item.category}
                      </span>
                      {item.priceText && (
                        <>
                          <span className="text-slate-500 dark:text-slate-400">·</span>
                          <span className="text-teal-600 dark:text-teal-400 font-mono-num font-bold">
                            {item.priceText}
                          </span>
                        </>
                      )}
                      {item.turnaroundText && (
                        <>
                          <span className="text-slate-500 dark:text-slate-400">·</span>
                          <span className="text-slate-600 dark:text-slate-300">{item.turnaroundText}</span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{item.details}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveKnowledgeItem(item.id)}
                    aria-label={`Remover ${item.title}`}
                    className="text-slate-500 dark:text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: FOLLOW-UP AUTOMÁTICO */}
      {subTab === 'followup' && (
        <section className="apex-crm-card rounded-2xl p-5 space-y-4" data-testid="flow-followup-section">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Follow-up Automático de Recuperação
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Recupere leads que ficaram em silêncio, pediram orçamento ou abandonaram a compra com mensagens personalizadas.
            </p>
          </div>

          <div className="space-y-3">
            {followUps.map((fu) => (
              <div
                key={fu.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-slate-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fu.enabled}
                      onChange={(e) =>
                        handleUpdateFollowUp(fu.id, { enabled: e.target.checked })
                      }
                      className="accent-[#10B981]"
                    />
                    <span>{FOLLOWUP_LABELS[fu.trigger]}</span>
                  </label>
                  <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1.5">
                      <span>Aguardar (min):</span>
                      <input
                        type="number"
                        min={5}
                        max={10080}
                        value={fu.delayMinutes}
                        onChange={(e) =>
                          handleUpdateFollowUp(fu.id, {
                            delayMinutes: Math.max(5, Number(e.target.value) || 60),
                          })
                        }
                        className="w-20 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2 py-1 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <span>Tentativas:</span>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={fu.maxAttempts}
                        onChange={(e) =>
                          handleUpdateFollowUp(fu.id, {
                            maxAttempts: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                          })
                        }
                        className="w-14 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2 py-1 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                      />
                    </label>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={fu.message}
                  onChange={(e) => handleUpdateFollowUp(fu.id, { message: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-2.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB 5: MULTIMÍDIA INTELIGENTE */}
      {subTab === 'multimidia' && (
        <section className="apex-crm-card rounded-2xl p-5 space-y-4" data-testid="flow-multimedia-section">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Multimídia Inteligente (Recebimento &amp; Envio)
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Configure como o fluxo interpreta arquivos enviados pelo lead (áudios, fotos, PDFs) e quais mídias pode disparar.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(
              [
                ['acceptImages', 'Receber imagens e referências visuais'],
                ['acceptAudio', 'Receber áudios de voz do lead'],
                ['acceptVideo', 'Receber vídeos curtos'],
                ['acceptPdfDocs', 'Receber PDFs, briefings e documentos'],
                ['autoTranscribeAudio', 'Transcrever áudios com IA automaticamente'],
                ['autoAnalyzeImages', 'Interpretar imagens com visão IA'],
                ['allowSendCatalogsAndLinks', 'Enviar catálogos, PDFs, fotos e links'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3.5 py-3 text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer hover:border-[#2C5B85]"
              >
                <input
                  type="checkbox"
                  checked={Boolean(multimediaPolicy[key])}
                  onChange={(e) => updateMultimedia({ [key]: e.target.checked })}
                  className="accent-[#10B981]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      {/* TAB 6: OTIMIZAÇÃO COM IA */}
      {subTab === 'otimizacao' && (
        <section className="apex-crm-card rounded-2xl p-5 space-y-4" data-testid="flow-optimization-section">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Otimização &amp; Diagnóstico de Conversão
                </h3>
                <span className="text-xs font-extrabold font-mono-num text-teal-600 dark:text-teal-400">
                  Nota {localScore}/100
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                {localSummary}
              </p>
            </div>
            <button
              type="button"
              disabled={optAiLoading}
              onClick={() => void handleRunDeepAiAudit()}
              data-testid="flow-opt-deep-ai-btn"
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold disabled:opacity-55 cursor-pointer"
            >
              {optAiLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>Analisar Fluxo com IA Gemini</span>
            </button>
          </div>

          {/* Deterministic Actionable Suggestions with 1-Click Apply */}
          <div className="space-y-2.5">
            {localSuggestions.length === 0 ? (
              <div className="rounded-xl border border-teal-300 dark:border-teal-500/40 bg-teal-50/60 dark:bg-[#0F242A] p-4 flex items-center gap-2.5 text-xs text-teal-800 dark:text-teal-200">
                <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>
                  Excelente! Todas as melhores práticas estruturais de qualificação, objeções, follow-up e fechamento já estão ativas neste fluxo.
                </span>
              </div>
            ) : (
              localSuggestions.map((sug) => (
                <div
                  key={sug.id}
                  data-testid={`flow-opt-suggestion-${sug.id}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-extrabold uppercase text-[10px] ${
                          sug.impact === 'alto' ? 'text-amber-300' : 'text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        Impacto {sug.impact}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">·</span>
                      <span className="font-extrabold text-slate-900 dark:text-slate-100">{sug.title}</span>
                      <span className="text-slate-500 dark:text-slate-400">·</span>
                      <span className="text-teal-600 dark:text-teal-400 font-semibold uppercase text-[10px]">
                        {sug.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{sug.diagnosis}</p>
                    <p className="text-[11px] text-sky-700 dark:text-sky-300">{sug.recommendation}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleApplyLocalSuggestion(sug)}
                    data-testid={`flow-opt-apply-${sug.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer shrink-0"
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>{sug.actionLabel || 'Aplicar melhoria'}</span>
                  </button>
                </div>
              ))
            )}
          </div>

          {optAiError && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
              <span>{optAiError}</span>
            </div>
          )}

          {aiAuditResult && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-extrabold text-teal-700 dark:text-teal-300">
                  Diagnóstico Profundo Gemini IA
                </span>
                <span className="font-mono-num font-bold text-slate-900 dark:text-slate-100">
                  Score IA: {aiAuditResult.score}/100
                </span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-200">{aiAuditResult.summary}</p>
              <div className="space-y-2">
                {aiAuditResult.suggestions.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 dark:text-slate-100">{s.title}</span>
                      <span className="text-[11px] text-teal-600 dark:text-teal-400 font-semibold">
                        {s.impactLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">{s.description}</p>
                    <p className="text-[11px] text-sky-700 dark:text-sky-300">
                      Ação recomendada: {s.recommendedAction}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
