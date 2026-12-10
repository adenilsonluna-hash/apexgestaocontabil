import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Search,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  CrmBusinessNicheId,
  CrmFlowFollowUpRule,
  CrmFlowKnowledgeItem,
  CrmFlowSalesStage,
  CrmFlowStep,
  CrmFlowStepType,
  CrmFlowTriggerType,
  CrmLeadFlow,
} from '../../types/crmApex';
import {
  CRM_NICHE_PRESETS,
  getNichePreset,
  getSubnichesForNiche,
} from '../../utils/crmNiches';
import {
  createDefaultFollowUpRules,
  createDefaultHumanizationConfig,
  createDefaultMultimediaPolicy,
  FLOW_SALES_STAGE_META,
  getSmartTimingForNiche,
} from '../../utils/crmFlowStudioLogic';
import { getFlowStepTypeMeta } from '../../utils/crmFlowEngine';
import { uid } from '../../utils/format';

interface CrmFlowAiGeneratorPanelProps {
  initialNicheId: CrmBusinessNicheId;
  initialSubniche?: string;
  businessName: string;
  defaultAgentId: string;
  onChangeBusinessName: (name: string) => void;
  onApplyGeneratedFlow: (
    flow: CrmLeadFlow,
    options: { openSimulatorAfter: boolean; syncNicheProfile: boolean },
  ) => void;
  onApplyQuickNicheKit: (nicheId: CrmBusinessNicheId, subniche?: string) => void;
}

const VALID_GENERATED_STEP_TYPES = new Set<CrmFlowStepType>([
  'mensagem',
  'menu_opcoes',
  'coleta_dados',
  'condicao',
  'midia',
  'temporizador',
  'resposta_ia',
  'acao_crm',
  'transferir_humano',
]);

const COMMERCIAL_GOALS = [
  'Qualificar leads e fechar vendas pelo WhatsApp',
  'Gerar orçamentos rápidos e enviar catálogo',
  'Agendar consultas, visitas ou reuniões',
  'Atender dúvidas, contornar objeções e encaminhar para fechamento',
];

const TONE_OPTIONS = [
  'Humanizado e consultivo (equilíbrio ideal)',
  'Acolhedor, próximo e criativo',
  'Direto, comercial e focado em fechamento',
  'Sofisticado e premium',
];

const QUICK_ROUTINE_EXAMPLES: Partial<Record<CrmBusinessNicheId, string>> = {
  cartonagem_papelaria:
    'Faço caixas cartonadas sob medida, kits de papelaria personalizada para festas, casamentos e brindes corporativos. Preciso perguntar o tipo de evento, data, quantidade de peças, enviar nosso catálogo e passar para orçamento final com prazo de produção.',
  sublimacao_brindes:
    'Trabalhamos com canecas, camisetas, squeezes e kits de brindes personalizados em sublimação e DTF. Quero descobrir se o pedido é varejo ou atacado, quantidade, se o cliente já tem arte pronta e encaminhar para orçamento rápido.',
  arte_design:
    'Sou designer gráfico e crio identidade visual, logotipos, embalagens e artes para redes sociais. Quero qualificar o tipo de projeto, prazo desejado, enviar portfólio em PDF e conduzir para proposta comercial.',
  saude_estetica:
    'Clínica com consultas particulares e convênios. Quero entender a especialidade desejada, se prefere manhã ou tarde, tirar dúvidas sobre preparo e agendar com a recepção.',
  imobiliaria:
    'Imobiliária especializada em venda e locação. Quero saber se busca comprar ou alugar, bairro preferido, faixa de valor e agendar visita com o corretor.',
  alimentacao_gastronomia:
    'Restaurante e delivery artesanal com cardápio digital e encomendas para eventos. Quero enviar cardápio, qualificar se é pedido imediato ou encomenda e encaminhar para fechamento.',
};

export const CrmFlowAiGeneratorPanel: React.FC<CrmFlowAiGeneratorPanelProps> = ({
  initialNicheId,
  initialSubniche,
  businessName,
  defaultAgentId,
  onChangeBusinessName,
  onApplyGeneratedFlow,
  onApplyQuickNicheKit,
}) => {
  const [nicheId, setNicheId] = useState<CrmBusinessNicheId>(initialNicheId);
  const [nicheSearch, setNicheSearch] = useState('');
  const [subniche, setSubniche] = useState<string>(
    initialSubniche || getSubnichesForNiche(initialNicheId)[0] || '',
  );
  const [routineDescription, setRoutineDescription] = useState<string>(
    QUICK_ROUTINE_EXAMPLES[initialNicheId] || '',
  );
  const [productsOrPrices, setProductsOrPrices] = useState<string>('');
  const [commercialGoal, setCommercialGoal] = useState<string>(COMMERCIAL_GOALS[0]);
  const [tonePreference, setTonePreference] = useState<string>(TONE_OPTIONS[0]);
  const [showAdvancedBrief, setShowAdvancedBrief] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedPreview, setGeneratedPreview] = useState<CrmLeadFlow | null>(null);

  const filteredNiches = useMemo(() => {
    const q = nicheSearch.trim().toLowerCase();
    if (!q) return CRM_NICHE_PRESETS;
    return CRM_NICHE_PRESETS.filter((preset) => {
      const subs = getSubnichesForNiche(preset.id).join(' ').toLowerCase();
      return (
        preset.label.toLowerCase().includes(q) ||
        preset.shortLabel.toLowerCase().includes(q) ||
        preset.tagline.toLowerCase().includes(q) ||
        subs.includes(q)
      );
    });
  }, [nicheSearch]);

  const activePreset = getNichePreset(nicheId);
  const availableSubniches = useMemo(() => getSubnichesForNiche(nicheId), [nicheId]);

  const handleSelectNiche = (nextNiche: CrmBusinessNicheId) => {
    setNicheId(nextNiche);
    const nextSubs = getSubnichesForNiche(nextNiche);
    setSubniche(nextSubs[0] || '');
    setErrorMsg(null);
  };

  const handleGenerateWithAi = async () => {
    const cleanRoutine = routineDescription.trim();
    if (cleanRoutine.length < 10) {
      setErrorMsg(
        'Descreva brevemente o que você vende e como atende seus clientes (mínimo 10 caracteres).',
      );
      return;
    }

    setGenerating(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/crm-apex/flow-ai/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          businessName: businessName.trim() || 'Minha Empresa',
          nicheId,
          nicheLabel: activePreset.label,
          subniche: subniche.trim() || undefined,
          routineDescription: cleanRoutine,
          productsOrPrices: productsOrPrices.trim() || undefined,
          commercialGoal,
          tonePreference,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        flow?: {
          name?: string;
          description?: string;
          triggerType?: string;
          triggerKeywords?: string[];
          steps?: Array<Record<string, unknown>>;
          humanization?: Record<string, unknown>;
          timing?: Record<string, unknown>;
          knowledgeItems?: Array<Record<string, unknown>>;
          followUps?: Array<Record<string, unknown>>;
        };
      };

      if (!res.ok || !data.ok || !data.flow) {
        setErrorMsg(
          data.error ||
            'Não foi possível gerar o fluxo com a IA neste momento. Tente novamente ou aplique o Kit do Nicho.',
        );
        return;
      }

      const raw = data.flow;
      const nowIso = new Date().toISOString();
      const baseTiming = getSmartTimingForNiche(nicheId);
      const baseHumanization = createDefaultHumanizationConfig(businessName);

      const normalizedSteps: CrmFlowStep[] = (raw.steps || [])
        .filter((s) => Boolean(s && typeof s === 'object'))
        .map((s, idx) => {
          const rawType = String(s.type || 'mensagem') as CrmFlowStepType;
          const type: CrmFlowStepType = VALID_GENERATED_STEP_TYPES.has(rawType)
            ? rawType
            : 'mensagem';
          const rawOpts = Array.isArray(s.options) ? s.options : undefined;
          return {
            id: `step-ai-${uid()}`,
            type,
            title: String(s.title || `Etapa ${idx + 1}`),
            salesStage: (typeof s.salesStage === 'string'
              ? s.salesStage
              : undefined) as CrmFlowSalesStage | undefined,
            message: typeof s.message === 'string' ? s.message : undefined,
            options:
              type === 'menu_opcoes' && rawOpts
                ? rawOpts.map((o: Record<string, unknown>, oIdx: number) => ({
                    id: `opt-ai-${uid()}`,
                    key: String(o.key || oIdx + 1),
                    label: String(o.label || `Opção ${oIdx + 1}`),
                    keywords: Array.isArray(o.keywords)
                      ? o.keywords.map(String)
                      : [],
                    replyText: typeof o.replyText === 'string' ? o.replyText : undefined,
                    handoffToHuman: Boolean(o.handoffToHuman),
                  }))
                : undefined,
            collectFieldKey:
              typeof s.collectFieldKey === 'string' ? s.collectFieldKey : undefined,
            collectFieldLabel:
              typeof s.collectFieldLabel === 'string' ? s.collectFieldLabel : undefined,
            aiPromptGuidance:
              typeof s.aiPromptGuidance === 'string' ? s.aiPromptGuidance : undefined,
            targetStageId:
              type === 'acao_crm'
                ? typeof s.targetStageId === 'string' && s.targetStageId.startsWith('st-')
                  ? s.targetStageId
                  : 'st-proposta'
                : undefined,
            dealPriority:
              s.dealPriority === 'alta' || s.dealPriority === 'media' || s.dealPriority === 'baixa'
                ? s.dealPriority
                : undefined,
            serviceTag: typeof s.serviceTag === 'string' ? s.serviceTag : undefined,
            handoffDepartment:
              typeof s.handoffDepartment === 'string' ? s.handoffDepartment : undefined,
            mediaType:
              typeof s.mediaType === 'string'
                ? (s.mediaType as CrmFlowStep['mediaType'])
                : undefined,
            mediaCaption: typeof s.mediaCaption === 'string' ? s.mediaCaption : undefined,
            mediaFileName: typeof s.mediaFileName === 'string' ? s.mediaFileName : undefined,
            delaySeconds:
              typeof s.delaySeconds === 'number' ? Math.max(0, Math.round(s.delaySeconds)) : undefined,
            waitTimeoutMinutes:
              typeof s.waitTimeoutMinutes === 'number'
                ? Math.max(0, Math.round(s.waitTimeoutMinutes))
                : undefined,
            conditionField:
              typeof s.conditionField === 'string' ? s.conditionField : undefined,
            conditionOperator:
              typeof s.conditionOperator === 'string'
                ? (s.conditionOperator as CrmFlowStep['conditionOperator'])
                : undefined,
            conditionValue:
              typeof s.conditionValue === 'string' ? s.conditionValue : undefined,
          };
        });

      const normalizedKnowledge: CrmFlowKnowledgeItem[] = Array.isArray(raw.knowledgeItems)
        ? raw.knowledgeItems.map((k) => ({
            id: `kb-ai-${uid()}`,
            category:
              (typeof k.category === 'string'
                ? k.category
                : 'produto') as CrmFlowKnowledgeItem['category'],
            title: String(k.title || 'Informação do Negócio'),
            details: String(k.details || k.content || ''),
            priceText: typeof k.priceText === 'string' ? k.priceText : undefined,
            turnaroundText:
              typeof k.turnaroundText === 'string' ? k.turnaroundText : undefined,
            active: true,
          }))
        : [];

      const normalizedFollowUps: CrmFlowFollowUpRule[] =
        Array.isArray(raw.followUps) && raw.followUps.length > 0
          ? raw.followUps.map((f, fIdx) => ({
              id: `fu-ai-${uid()}-${fIdx}`,
              trigger:
                f.trigger === 'orcamento_pendente' || f.trigger === 'abandono_compra'
                  ? f.trigger
                  : 'sem_resposta',
              enabled: true,
              delayMinutes:
                typeof f.delayMinutes === 'number' && f.delayMinutes > 0
                  ? Math.round(f.delayMinutes)
                  : 120,
              maxAttempts:
                typeof f.maxAttempts === 'number' && f.maxAttempts > 0
                  ? Math.min(5, Math.round(f.maxAttempts))
                  : 2,
              message: String(f.message || ''),
            }))
          : createDefaultFollowUpRules();

      const triggerType: CrmFlowTriggerType =
        raw.triggerType === 'palavras_chave' || raw.triggerType === 'fora_horario'
          ? raw.triggerType
          : 'qualquer_mensagem';

      const builtFlow: CrmLeadFlow = {
        id: `flow-ai-${uid()}`,
        name:
          raw.name?.trim() ||
          `Fluxo Estratégico IA — ${subniche || activePreset.shortLabel}`,
        nicheId,
        subniche: subniche.trim() || undefined,
        description:
          raw.description?.trim() ||
          `Fluxo criado por IA para ${businessName || activePreset.shortLabel}.`,
        enabled: false,
        triggerType,
        triggerKeywords:
          Array.isArray(raw.triggerKeywords) && raw.triggerKeywords.length > 0
            ? raw.triggerKeywords.map(String)
            : activePreset.suggestedKeywords.slice(0, 5),
        matchMode: 'any',
        agentId: defaultAgentId,
        autoCreateDeal: true,
        initialStageId: 'st-novo',
        steps: normalizedSteps,
        humanization: {
          ...baseHumanization,
          personalityName:
            typeof raw.humanization?.personaName === 'string'
              ? raw.humanization.personaName
              : baseHumanization.personalityName,
          handoffRules:
            typeof raw.humanization?.handoffRules === 'string'
              ? raw.humanization.handoffRules
              : baseHumanization.handoffRules,
          handoffKeywords: Array.isArray(raw.humanization?.handoffKeywords)
            ? raw.humanization.handoffKeywords.map(String)
            : baseHumanization.handoffKeywords,
        },
        timing: {
          ...baseTiming,
          replyDelaySeconds:
            typeof raw.timing?.replyDelaySeconds === 'number'
              ? raw.timing.replyDelaySeconds
              : baseTiming.replyDelaySeconds,
          betweenMessagesSeconds:
            typeof raw.timing?.betweenMessagesSeconds === 'number'
              ? raw.timing.betweenMessagesSeconds
              : baseTiming.betweenMessagesSeconds,
          waitForLeadMinutes:
            typeof raw.timing?.waitResponseTimeoutMinutes === 'number'
              ? raw.timing.waitResponseTimeoutMinutes
              : baseTiming.waitForLeadMinutes,
          humanEscalationMinutes:
            typeof raw.timing?.humanEscalationMinutes === 'number'
              ? raw.timing.humanEscalationMinutes
              : baseTiming.humanEscalationMinutes,
          businessHoursStart:
            typeof raw.timing?.businessHoursStart === 'string'
              ? raw.timing.businessHoursStart
              : baseTiming.businessHoursStart,
          businessHoursEnd:
            typeof raw.timing?.businessHoursEnd === 'string'
              ? raw.timing.businessHoursEnd
              : baseTiming.businessHoursEnd,
          aiSuggestedNote:
            typeof raw.timing?.aiTimingRationale === 'string'
              ? raw.timing.aiTimingRationale
              : baseTiming.aiSuggestedNote,
        },
        knowledgeItems: normalizedKnowledge,
        strictKnowledgeOnly: true,
        followUps: normalizedFollowUps,
        multimediaPolicy: createDefaultMultimediaPolicy(),
        publishStatus: 'rascunho',
        executionCount: 0,
        qualifiedCount: 0,
        updatedAtIso: nowIso,
      };

      setGeneratedPreview(builtFlow);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro de comunicação ao gerar o fluxo com a IA.',
      );
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="flow-ai-generator-panel">
      {/* Main 2-column Wizard: Niche & Routine Brief (Left) + Generated Strategic Preview (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <section className="xl:col-span-7 apex-crm-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/35 to-[#10B981]/35 border border-[#38BDF8]/35 text-teal-700 dark:text-teal-300">
                <Wand2 className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Criar Fluxo Estratégico com IA
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Escolha seu nicho, descreva sua rotina em linguagem natural e receba o fluxo pronto para simular e publicar.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {/* Step 1: Niche & Subniche Selection */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  1. Escolha o Nicho e Subnicho ({CRM_NICHE_PRESETS.length} segmentos)
                </span>
                <div className="relative w-full sm:w-56">
                  <Search className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={nicheSearch}
                    onChange={(e) => setNicheSearch(e.target.value)}
                    placeholder="Buscar nicho (ex: cartonagem)..."
                    data-testid="flow-ai-niche-search"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-2.5 py-1.5 text-[11px] text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[196px] overflow-y-auto pr-1">
                {filteredNiches.map((preset) => {
                  const selected = preset.id === nicheId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectNiche(preset.id)}
                      data-testid={`flow-ai-niche-card-${preset.id}`}
                      className={`rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                        selected
                          ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C] text-slate-900 dark:text-slate-100'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-700 dark:text-slate-200 hover:border-[#2C5B85]'
                      }`}
                    >
                      <div className="text-xs font-extrabold truncate">{preset.shortLabel}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{preset.segmentLabel}</div>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Subnicho / Especialidade
                  <select
                    value={availableSubniches.includes(subniche) ? subniche : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') setSubniche(e.target.value);
                    }}
                    data-testid="flow-ai-subniche-select"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                  >
                    {availableSubniches.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Nome do Negócio
                  <input
                    type="text"
                    value={businessName}
                    onChange={(e) => onChangeBusinessName(e.target.value)}
                    placeholder="Ex: Ateliê Papel & Arte"
                    data-testid="flow-ai-business-name"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* Step 2: Business Routine Description */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="flow-ai-routine-textarea"
                  className="text-xs font-extrabold text-slate-900 dark:text-slate-100"
                >
                  2. Descreva como você atende e vende hoje
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setRoutineDescription(
                      QUICK_ROUTINE_EXAMPLES[nicheId] ||
                        `Atuamos em ${activePreset.label} (${subniche || activePreset.shortLabel}). Quero acolher novos leads no WhatsApp, descobrir o que precisam, enviar catálogo ou proposta, contornar dúvidas comuns e encaminhar leads quentes para fechamento.`,
                    )
                  }
                  className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:text-[#6EE7B7] cursor-pointer"
                >
                  Preencher exemplo do nicho
                </button>
              </div>
              <textarea
                id="flow-ai-routine-textarea"
                rows={4}
                value={routineDescription}
                onChange={(e) => setRoutineDescription(e.target.value)}
                data-testid="flow-ai-routine-input"
                placeholder="Ex: Produzimos caixas cartonadas e papelaria personalizada. Quero perguntar o tema, quantidade e data do evento, enviar nosso catálogo em PDF e encaminhar para fechamento..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </div>

            {/* Collapsible Advanced Brief (Products, Prices, Goal, Tone) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/75 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowAdvancedBrief((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-white cursor-pointer"
              >
                <span>Opções avançadas (produtos, preços, objetivo e tom de voz)</span>
                {showAdvancedBrief ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                )}
              </button>

              {showAdvancedBrief && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-slate-200/80 dark:border-slate-800/80">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Produtos, serviços, preços e prazos reais (a IA nunca inventará dados fora daqui)
                    <textarea
                      rows={3}
                      value={productsOrPrices}
                      onChange={(e) => setProductsOrPrices(e.target.value)}
                      placeholder="Ex: Caixa cartonada 20x20 a partir de R$ 28 (mín. 10 unid.), prazo de produção 10 dias úteis, entrega via Motoboy ou Correios."
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-2.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Objetivo Comercial
                      <select
                        value={commercialGoal}
                        onChange={(e) => setCommercialGoal(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                      >
                        {COMMERCIAL_GOALS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Estilo de Atendimento
                      <select
                        value={tonePreference}
                        onChange={(e) => setTonePreference(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 cursor-pointer"
                      >
                        {TONE_OPTIONS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {errorMsg && (
              <div
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2"
                role="alert"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-300" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onApplyQuickNicheKit(nicheId, subniche)}
                data-testid="flow-ai-apply-kit-fallback-btn"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] hover:text-white transition cursor-pointer"
              >
                <Briefcase className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Aplicar Kit Pronto ({activePreset.shortLabel})</span>
              </button>

              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerateWithAi()}
                data-testid="flow-ai-generate-btn"
                className="inline-flex items-center gap-2 rounded-xl apex-btn-primary px-5 py-2.5 text-xs font-extrabold disabled:opacity-55 transition cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Criando fluxo estratégico...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Gerar Fluxo Estratégico com IA</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (5/12): Live Preview of Generated Strategic Flow */}
        <aside className="xl:col-span-5 apex-crm-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-[#0E1729] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Prévia do Fluxo Gerado pela IA
              </h4>
            </div>
            {generatedPreview && (
              <span className="text-[11px] font-bold text-teal-700 dark:text-teal-300 font-mono-num">
                {generatedPreview.steps.length} etapas
              </span>
            )}
          </div>

          {!generatedPreview ? (
            <div className="p-6 text-center space-y-3">
              <Sparkles className="h-7 w-7 text-[#34D399]/70 mx-auto" />
              <div className="space-y-1">
                <p className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  Jornada completa de vendas em segundos
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  A IA monta acolhimento humanizado, qualificação de necessidades, envio de catálogo/mídia, quebra de objeções, follow-up automático e transferência segura para fechamento.
                </p>
              </div>
              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 grid grid-cols-2 gap-2 text-left text-[11px] text-slate-700 dark:text-slate-200">
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Personalidade humanizada</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Tempos sugeridos p/ nicho</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Follow-up de recuperação</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Trava anti-alucinação</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-4">
              <div className="space-y-1">
                <h5 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {generatedPreview.name}
                </h5>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {generatedPreview.description}
                </p>
              </div>

              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {generatedPreview.steps.map((st, idx) => {
                  const meta = getFlowStepTypeMeta(st.type);
                  const stageMeta = st.salesStage
                    ? FLOW_SALES_STAGE_META[st.salesStage]
                    : null;
                  return (
                    <div
                      key={st.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                          <span className="font-mono-num text-slate-500 dark:text-slate-400 mr-1.5">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {st.title}
                        </span>
                        <span className="font-bold shrink-0" style={{ color: meta.accentHex }}>
                          {stageMeta ? stageMeta.label : meta.shortLabel}
                        </span>
                      </div>
                      {(st.message || st.mediaCaption || st.aiPromptGuidance) && (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                          {st.message || st.mediaCaption || st.aiPromptGuidance}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onApplyGeneratedFlow(generatedPreview, {
                      openSimulatorAfter: false,
                      syncNicheProfile: true,
                    })
                  }
                  data-testid="flow-ai-apply-editor-btn"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] cursor-pointer"
                >
                  <span>Abrir no Editor Visual</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onApplyGeneratedFlow(generatedPreview, {
                      openSimulatorAfter: true,
                      syncNicheProfile: true,
                    })
                  }
                  data-testid="flow-ai-apply-sim-btn"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl apex-btn-primary px-3 py-2 text-xs font-extrabold cursor-pointer"
                >
                  <span>Aplicar e Simular</span>
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
