import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GitBranch,
  RefreshCw,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { CrmApexState, CrmBusinessNicheId } from '../../types/crmApex';
import { getNichePreset, getSubnichesForNiche } from '../../utils/crmNiches';
import { getTonePresetMeta } from '../../utils/crmApexEngine';
import {
  getNicheKnowledgeBaseDocuments,
  getSuggestedFlowsForNiche,
  installSuggestedNicheFlow,
  NICHE_KB_DOC_PREFIX,
  type NicheSuggestedFlowCard,
} from '../../utils/crmNicheConfigLoader';
import {
  applyMultiLevelNicheSelectionToCrmState,
  BUSINESS_CONTEXT_DOC_ID,
  getBroadCategoryById,
  getBroadCategoryForNiche,
  type CrmBroadCategoryId,
} from '../../utils/crmNicheTaxonomy';
import { CrmMultiLevelNicheSelector } from './CrmMultiLevelNicheSelector';

interface CrmNicheConfigPanelProps {
  crmState: CrmApexState;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenFlowBuilder: (selectedFlowId?: string) => void;
  onOpenAiAgentSettings: () => void;
  onOpenSystemInstructions: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const CrmNicheConfigPanel: React.FC<CrmNicheConfigPanelProps> = ({
  crmState,
  onUpdateCrmState,
  onOpenFlowBuilder,
  onOpenAiAgentSettings,
  onOpenSystemInstructions,
  onNotify,
}) => {
  const activeNicheId: CrmBusinessNicheId =
    crmState.businessProfile?.nicheId || 'contabilidade';
  const activePreset = getNichePreset(activeNicheId);
  const activeBroadCategory = getBroadCategoryForNiche(activeNicheId);
  const defaultAgent = crmState.aiAgents[0];
  const defaultAgentId = defaultAgent?.id || 'ai-sdr';

  const [businessNameDraft, setBusinessNameDraft] = useState<string>(
    crmState.businessProfile?.businessName ||
      crmState.aiSystemInstructions?.companyName ||
      'Minha Empresa',
  );
  const [workingHoursDraft, setWorkingHoursDraft] = useState<string>(
    crmState.businessProfile?.workingHours || activePreset.defaultWorkingHours,
  );
  const [syncAutoResponderOnSwitch, setSyncAutoResponderOnSwitch] =
    useState<boolean>(false);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [lastLoadedBanner, setLastLoadedBanner] = useState<{
    categoryLabel: string;
    nicheLabel: string;
    subniche: string;
    docsCount: number;
    suggestionsCount: number;
  } | null>(null);

  const activeSubniches = useMemo(
    () => getSubnichesForNiche(activeNicheId),
    [activeNicheId],
  );
  const activeSubniche =
    crmState.businessProfile?.subniche ||
    activeSubniches[0] ||
    activePreset.shortLabel;

  const loadedNicheDocs = useMemo(() => {
    const agentDocs = defaultAgent?.knowledgeDocuments || [];
    const fromAgent = agentDocs.filter(
      (doc) =>
        doc.id === BUSINESS_CONTEXT_DOC_ID ||
        doc.id.startsWith(NICHE_KB_DOC_PREFIX),
    );
    if (fromAgent.length > 0) return fromAgent;
    return getNicheKnowledgeBaseDocuments(
      activeNicheId,
      businessNameDraft.trim() || activePreset.shortLabel,
    );
  }, [
    defaultAgent?.knowledgeDocuments,
    activeNicheId,
    businessNameDraft,
    activePreset.shortLabel,
  ]);

  const preservedCustomDocsCount = useMemo(() => {
    const agentDocs = defaultAgent?.knowledgeDocuments || [];
    return agentDocs.filter(
      (doc) =>
        doc.id !== BUSINESS_CONTEXT_DOC_ID &&
        !doc.id.startsWith(NICHE_KB_DOC_PREFIX),
    ).length;
  }, [defaultAgent?.knowledgeDocuments]);

  const suggestedFlows = useMemo(
    () => getSuggestedFlowsForNiche(activeNicheId, defaultAgentId),
    [activeNicheId, defaultAgentId],
  );

  const handleSelectHierarchy = (
    selection: {
      categoryId?: CrmBroadCategoryId;
      nicheId: CrmBusinessNicheId;
      subniche?: string;
    },
    options?: { forceReload?: boolean },
  ) => {
    const targetPreset = getNichePreset(selection.nicheId);
    const targetCategory = selection.categoryId
      ? getBroadCategoryById(selection.categoryId)
      : getBroadCategoryForNiche(selection.nicheId);
    const targetSubniche =
      selection.subniche ||
      getSubnichesForNiche(selection.nicheId)[0] ||
      targetPreset.shortLabel;
    const cleanBusinessName =
      businessNameDraft.trim() ||
      crmState.businessProfile?.businessName ||
      'Minha Empresa';
    const nextWorkingHours =
      selection.nicheId !== activeNicheId
        ? targetPreset.defaultWorkingHours
        : workingHoursDraft.trim() || targetPreset.defaultWorkingHours;

    let loadedDocsCount = 0;

    onUpdateCrmState((prev) => {
      const result = applyMultiLevelNicheSelectionToCrmState(prev, {
        categoryId: targetCategory.id,
        nicheId: selection.nicheId,
        subniche: targetSubniche,
        businessName: cleanBusinessName,
        workingHours: nextWorkingHours,
        replaceAutoResponderRules: syncAutoResponderOnSwitch,
        installFlagshipFlow: false,
      });
      loadedDocsCount = result.loadedDocuments.length + 1; // +1 for injected business context metadata doc
      return result.nextState;
    });

    if (selection.nicheId !== activeNicheId) {
      setWorkingHoursDraft(nextWorkingHours);
    }

    const suggestionsForTarget = getSuggestedFlowsForNiche(
      selection.nicheId,
      defaultAgentId,
    );
    setExpandedDocId(null);
    setLastLoadedBanner({
      categoryLabel: targetCategory.shortLabel,
      nicheLabel: targetPreset.shortLabel,
      subniche: targetSubniche,
      docsCount:
        loadedDocsCount ||
        getNicheKnowledgeBaseDocuments(selection.nicheId, cleanBusinessName).length + 1,
      suggestionsCount: suggestionsForTarget.length,
    });

    onNotify(
      options?.forceReload
        ? `Base de conhecimento e contexto de negócio de ${targetPreset.shortLabel} recarregados na IA.`
        : `Contexto "${targetCategory.shortLabel} › ${targetPreset.shortLabel} (${targetSubniche})" injetado automaticamente na Base de Conhecimento da IA.`,
    );
  };

  const handleSaveIdentity = () => {
    const cleanName = businessNameDraft.trim() || 'Minha Empresa';
    const cleanHours = workingHoursDraft.trim() || activePreset.defaultWorkingHours;

    onUpdateCrmState((prev) => {
      const refreshed = applyMultiLevelNicheSelectionToCrmState(prev, {
        categoryId: activeBroadCategory.id,
        nicheId: activeNicheId,
        subniche: activeSubniche,
        businessName: cleanName,
        workingHours: cleanHours,
        replaceAutoResponderRules: false,
        installFlagshipFlow: false,
      });
      return refreshed.nextState;
    });

    onNotify(
      'Identidade do negócio e metadados de contexto atualizados na Base de Conhecimento da IA.',
    );
  };

  const handleInstallSuggestedFlow = (suggestion: NicheSuggestedFlowCard) => {
    let installedId = '';

    onUpdateCrmState((prev) => {
      const installed = installSuggestedNicheFlow(prev, suggestion, activeNicheId, {
        activateImmediately: true,
      });
      installedId = installed.installedFlowId;
      return installed.nextState;
    });

    onNotify(
      `Fluxo otimizado "${suggestion.title}" instalado com a base de conhecimento de ${activePreset.shortLabel}!`,
    );
    onOpenFlowBuilder(installedId || undefined);
  };

  return (
    <div className="space-y-5" data-testid="crm-niche-config-panel">
      {/* Top Business Identity Strip */}
      <section className="apex-crm-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-teal-200 dark:border-teal-500/35 bg-teal-50 dark:bg-teal-500/16 text-teal-600 dark:text-teal-400">
              <Briefcase className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Perfil Comercial do CRM
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Usado automaticamente nas variáveis dos fluxos, respostas da IA e base de conhecimento do segmento.
              </p>
            </div>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300 font-mono-num">
            Nicho ativo:{' '}
            <span
              className="font-extrabold text-teal-700 dark:text-teal-300"
              data-testid="niche-config-active-label"
            >
              {activePreset.label}
            </span>
          </div>
        </div>

        <div className="mt-3.5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <label className="md:col-span-4 block">
            <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Nome do Negócio / Escritório
            </span>
            <input
              type="text"
              value={businessNameDraft}
              onChange={(e) => setBusinessNameDraft(e.target.value)}
              placeholder="Ex: Silva & Associados Advocacia"
              data-testid="niche-config-business-name"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
          </label>

          <label className="md:col-span-4 block">
            <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              Subnicho / Especialidade Principal
            </span>
            <select
              value={activeSubniche}
              onChange={(e) =>
                handleSelectHierarchy({
                  categoryId: activeBroadCategory.id,
                  nicheId: activeNicheId,
                  subniche: e.target.value,
                })
              }
              data-testid="niche-config-subniche"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
            >
              {activeSubniches.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </label>

          <label className="md:col-span-2 block">
            <span className="flex items-center gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
              <Clock className="h-3 w-3 text-sky-600 dark:text-sky-400" />
              <span>Horário</span>
            </span>
            <input
              type="text"
              value={workingHoursDraft}
              onChange={(e) => setWorkingHoursDraft(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
          </label>

          <div className="md:col-span-2">
            <button
              type="button"
              onClick={handleSaveIdentity}
              data-testid="niche-config-save-profile-btn"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs font-extrabold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              Salvar Perfil
            </button>
          </div>
        </div>
      </section>

      {/* Main Section: Selector de Nicho Multinível */}
      <section className="apex-crm-card rounded-2xl p-4 sm:p-5 space-y-4">
        <CrmMultiLevelNicheSelector
          activeNicheId={activeNicheId}
          activeSubniche={activeSubniche}
          businessName={businessNameDraft}
          workingHours={workingHoursDraft}
          syncAutoResponder={syncAutoResponderOnSwitch}
          onToggleSyncAutoResponder={setSyncAutoResponderOnSwitch}
          onSelectHierarchy={(sel) => handleSelectHierarchy(sel)}
        />

        {lastLoadedBanner && (
          <div
            role="status"
            data-testid="niche-config-feedback"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-300 dark:border-teal-500/40 bg-teal-50/60 dark:bg-[#0F242A] px-3.5 py-2.5 text-xs text-teal-800 dark:text-teal-200"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
              <span>
                Contexto de negócio{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {lastLoadedBanner.categoryLabel} › {lastLoadedBanner.nicheLabel} ({lastLoadedBanner.subniche})
                </strong>{' '}
                injetado na Base de Conhecimento da IA ({lastLoadedBanner.docsCount} documentos ativos) com{' '}
                {lastLoadedBanner.suggestionsCount} sugestão(ões) de fluxo.
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenAiAgentSettings}
              className="text-[11px] font-extrabold text-teal-700 dark:text-teal-300 hover:text-white underline underline-offset-2 cursor-pointer whitespace-nowrap"
            >
              Ver no Agente de IA →
            </button>
          </div>
        )}
      </section>

      {/* Two-Column Auto-Loaded Output: Knowledge Base + Suggested Flows */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Column: Auto-loaded Knowledge Base */}
        <section
          className="xl:col-span-6 apex-crm-card rounded-2xl overflow-hidden"
          data-testid="niche-kb-loaded-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-4 py-3.5">
            <div className="flex items-center gap-2 min-w-0">
              <BookOpen className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <div className="min-w-0">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  Base de Conhecimento · {activePreset.shortLabel}
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 font-mono-num">
                  {loadedNicheDocs.length} documento(s) do nicho ativo
                  {preservedCustomDocsCount > 0
                    ? ` · ${preservedCustomDocsCount} personalizado(s) preservado(s)`
                    : ' · sincronizada com o Agente de IA'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleSelectHierarchy(
                    {
                      categoryId: activeBroadCategory.id,
                      nicheId: activeNicheId,
                      subniche: activeSubniche,
                    },
                    { forceReload: true },
                  )
                }
                title="Recarregar base padrão e contexto do nicho"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-[#38BDF8] hover:text-white transition cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" />
                <span>Recarregar</span>
              </button>
              <button
                type="button"
                onClick={onOpenAiAgentSettings}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-300 dark:border-teal-500/40 bg-teal-50/60 dark:bg-[#0F242A] px-2.5 py-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer whitespace-nowrap"
              >
                <Bot className="h-3 w-3" />
                <span>Agente de IA</span>
              </button>
            </div>
          </div>

          <ul className="divide-y divide-[#132B42]">
            {loadedNicheDocs.map((doc) => {
              const isExpanded = expandedDocId === doc.id;
              return (
                <li
                  key={doc.id}
                  data-testid="niche-kb-doc-item"
                  className="px-4 py-3 hover:bg-[#071525]/60 transition"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedDocId(isExpanded ? null : doc.id)}
                    className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        {doc.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                        {doc.category} · {doc.content.length} caracteres · ativo no contexto da IA
                      </div>
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400 mt-0.5" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400 mt-0.5" />
                    )}
                  </button>

                  {isExpanded ? (
                    <p className="mt-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs text-[#C5D8EC] leading-relaxed whitespace-pre-line">
                      {doc.content}
                    </p>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                      {doc.content}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-4 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
            <span>
              Tom de voz sugerido:{' '}
              <strong className="text-slate-800 dark:text-slate-100">
                {getTonePresetMeta(activePreset.defaultToneOfVoice).label}
              </strong>
            </span>
            <button
              type="button"
              onClick={onOpenSystemInstructions}
              className="font-bold text-sky-700 dark:text-sky-300 hover:text-white cursor-pointer"
            >
              Editar Instruções de Sistema →
            </button>
          </div>
        </section>

        {/* Right Column: Optimized Flow Suggestions for the Selected Niche */}
        <section
          className="xl:col-span-6 apex-crm-card rounded-2xl overflow-hidden"
          data-testid="niche-suggested-flows-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-4 py-3.5">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
              <div className="min-w-0">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  Sugestões de Fluxos Otimizados · {activePreset.shortLabel}
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 font-mono-num">
                  {suggestedFlows.length} fluxo(s) estruturado(s) para alta conversão neste segmento
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenFlowBuilder()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-[#38BDF8] hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              <GitBranch className="h-3 w-3 text-teal-600 dark:text-teal-400" />
              <span>Abrir Fluxos</span>
            </button>
          </div>

          <div className="divide-y divide-[#132B42]">
            {suggestedFlows.map((suggestion) => (
              <div
                key={suggestion.id}
                data-testid={`niche-suggested-flow-card-${suggestion.id}`}
                className="p-4 space-y-2.5 hover:bg-[#071525]/50 transition"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h5 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                        {suggestion.title}
                      </h5>
                    </div>
                    <p className="mt-0.5 text-[11px] text-sky-700 dark:text-sky-300 font-mono-num">
                      {suggestion.stepCount} etapas · {suggestion.categoryLabel} · Gatilho: {suggestion.triggerLabel}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleInstallSuggestedFlow(suggestion)}
                    data-testid={`niche-install-flow-${suggestion.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>Instalar e Abrir Fluxo</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <p className="text-xs text-[#B5C8E4] leading-relaxed">
                  {suggestion.objective}
                </p>

                {suggestion.highlights.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                    <Zap className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" />
                    <span>{suggestion.highlights.join(' · ')}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
