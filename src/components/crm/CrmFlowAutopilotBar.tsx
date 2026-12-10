import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Rocket,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import type {
  CrmBusinessNicheId,
  CrmLeadFlow,
} from '../../types/crmApex';
import {
  CRM_NICHE_PRESETS,
  getNichePreset,
  getSubnichesForNiche,
} from '../../utils/crmNiches';
import { validateFlowForPublishing } from '../../utils/crmFlowStudioLogic';
import {
  QUICK_AUTO_FLOW_RECIPES,
  type QuickAutoFlowRecipeId,
} from '../../utils/crmFlowAutopilot';

interface CrmFlowAutopilotBarProps {
  selectedFlow: CrmLeadFlow | null;
  activeNicheId: CrmBusinessNicheId;
  activeSubniche?: string;
  selectedNicheId: CrmBusinessNicheId;
  selectedSubnicheInput: string;
  businessNameInput: string;
  syncRulesOnApply: boolean;
  syncAiOnApply: boolean;
  validStageIds: string[];
  onChangeSelectedNicheId: (next: CrmBusinessNicheId) => void;
  onChangeSelectedSubnicheInput: (next: string) => void;
  onChangeBusinessNameInput: (next: string) => void;
  onChangeSyncRulesOnApply: (next: boolean) => void;
  onChangeSyncAiOnApply: (next: boolean) => void;
  onApplyNicheKit: () => void;
  onAutoOptimizeFlow: () => void;
  onInstallQuickRecipe: (recipeId: QuickAutoFlowRecipeId) => void;
  onQuickActivateAndPublish: () => void;
  onOpenAutoResponder: () => void;
  onOpenAiAgentSettings: () => void;
}

export const CrmFlowAutopilotBar: React.FC<CrmFlowAutopilotBarProps> = ({
  selectedFlow,
  activeNicheId,
  activeSubniche,
  selectedNicheId,
  selectedSubnicheInput,
  businessNameInput,
  syncRulesOnApply,
  syncAiOnApply,
  validStageIds,
  onChangeSelectedNicheId,
  onChangeSelectedSubnicheInput,
  onChangeBusinessNameInput,
  onChangeSyncRulesOnApply,
  onChangeSyncAiOnApply,
  onApplyNicheKit,
  onAutoOptimizeFlow,
  onInstallQuickRecipe,
  onQuickActivateAndPublish,
  onOpenAutoResponder,
  onOpenAiAgentSettings,
}) => {
  const [openDrawer, setOpenDrawer] = useState<'none' | 'recipes' | 'niche'>('none');

  const activeNiche = getNichePreset(activeNicheId);
  const selectedNichePreview = getNichePreset(selectedNicheId);
  const availableSubniches = useMemo(
    () => getSubnichesForNiche(selectedNicheId),
    [selectedNicheId],
  );

  const validation = useMemo(
    () =>
      selectedFlow
        ? validateFlowForPublishing(selectedFlow, validStageIds)
        : null,
    [selectedFlow, validStageIds],
  );

  const needsAutoOptimization = Boolean(
    validation && (validation.readinessScore < 100 || !validation.canPublish),
  );
  const needsPublishOrActivate = Boolean(
    selectedFlow &&
      (!selectedFlow.enabled || selectedFlow.publishStatus !== 'publicado'),
  );

  return (
    <section
      className="apex-crm-card rounded-2xl overflow-hidden"
      data-testid="crm-flow-autopilot-bar"
    >
      {/* Compact Single-Row Executive Control Strip */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50/95 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/16 border border-teal-200 dark:border-teal-500/35 text-teal-700 dark:text-teal-300">
            <Zap className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold text-slate-900 dark:text-slate-100">
                Piloto Automático · {activeNiche.shortLabel}
              </span>
              {activeSubniche && (
                <>
                  <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-600 dark:text-slate-300 truncate max-w-[240px]">
                    {activeSubniche}
                  </span>
                </>
              )}
              {validation && (
                <>
                  <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span
                    data-testid="flow-autopilot-readiness"
                    className={`font-mono-num font-extrabold ${
                      validation.readinessScore === 100 && validation.canPublish
                        ? 'text-teal-600 dark:text-teal-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    Prontidão {validation.readinessScore}%
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {needsAutoOptimization
                ? 'Clique em "Otimizar Tudo" para ajustar conexões, qualificação, follow-up e tempos automaticamente.'
                : 'Fluxo completo, validado e pronto para atender leads automaticamente no WhatsApp.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {selectedFlow && needsAutoOptimization && (
            <button
              type="button"
              onClick={onAutoOptimizeFlow}
              data-testid="flow-autopilot-optimize-btn"
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Otimizar Tudo (1 Clique)</span>
            </button>
          )}

          {selectedFlow && !needsAutoOptimization && needsPublishOrActivate && (
            <button
              type="button"
              onClick={onQuickActivateAndPublish}
              data-testid="flow-autopilot-quick-publish-btn"
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
            >
              <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ativar e Publicar Agora</span>
            </button>
          )}

          {selectedFlow && !needsAutoOptimization && !needsPublishOrActivate && (
            <span
              data-testid="flow-autopilot-ready-label"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-600 dark:text-teal-400 px-1"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Automação ativa</span>
            </span>
          )}

          <button
            type="button"
            onClick={() =>
              setOpenDrawer((prev) => (prev === 'recipes' ? 'none' : 'recipes'))
            }
            aria-expanded={openDrawer === 'recipes'}
            data-testid="flow-toggle-recipes-btn"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              openDrawer === 'recipes'
                ? 'border-[#10B981]/60 bg-teal-50/60 dark:bg-[#0F242A] text-teal-700 dark:text-teal-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <span>Receitas Prontas</span>
            {openDrawer === 'recipes' ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() =>
              setOpenDrawer((prev) => (prev === 'niche' ? 'none' : 'niche'))
            }
            aria-expanded={openDrawer === 'niche'}
            data-testid="flow-toggle-niche-kit-btn"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              openDrawer === 'niche'
                ? 'border-[#38BDF8]/60 bg-slate-100/90 dark:bg-[#111F36] text-sky-700 dark:text-[#BAE6FD]'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-800 dark:text-slate-100 hover:border-[#38BDF8]'
            }`}
          >
            <Briefcase className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Trocar Nicho</span>
            {openDrawer === 'niche' ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Drawer 1: 1-Click Automatic Flow Recipes */}
      {openDrawer === 'recipes' && (
        <div
          className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/80 space-y-3"
          data-testid="flow-recipes-drawer"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Criar Fluxo Automático em 1 Clique ({activeNiche.shortLabel})
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Já vem configurado com mensagens, tempos inteligentes, follow-up, humanização e Funil Kanban prontos para uso.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {QUICK_AUTO_FLOW_RECIPES.map((recipe) => (
              <button
                key={recipe.id}
                type="button"
                onClick={() => {
                  onInstallQuickRecipe(recipe.id);
                  setOpenDrawer('none');
                }}
                data-testid={`flow-quick-recipe-${recipe.id}`}
                className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] p-3.5 hover:border-teal-500 dark:hover:border-teal-400 hover:bg-[#081D31] transition cursor-pointer flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 group-hover:text-[#6EE7B7] transition">
                      {recipe.title}
                    </span>
                    <span className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
                      {recipe.stepsCountLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    {recipe.subtitle}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-[11px] font-bold text-teal-600 dark:text-teal-400">
                  <span>Instalar e ativar agora</span>
                  <span aria-hidden="true">→</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Collapsible Drawer 2: Quick Niche & Subniche Kit */}
      {openDrawer === 'niche' && (
        <div
          className="p-4 sm:p-5 space-y-3 border-t border-slate-200 dark:border-slate-800"
          data-testid="flow-niche-kit-card"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <label className="md:col-span-3 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Nicho do Negócio
              <select
                value={selectedNicheId}
                data-testid="flow-niche-select"
                onChange={(e) => {
                  const next = e.target.value as CrmBusinessNicheId;
                  onChangeSelectedNicheId(next);
                  onChangeSelectedSubnicheInput(getSubnichesForNiche(next)[0] || '');
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                {CRM_NICHE_PRESETS.map((niche) => (
                  <option key={niche.id} value={niche.id}>
                    {niche.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-3 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Subnicho
              <select
                value={selectedSubnicheInput}
                onChange={(e) => onChangeSelectedSubnicheInput(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                {availableSubniches.map((sub) => (
                  <option key={sub} value={sub}>
                    {sub}
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-3 block text-xs font-semibold text-slate-700 dark:text-slate-200">
              Nome do Negócio
              <input
                type="text"
                value={businessNameInput}
                data-testid="flow-business-name-input"
                onChange={(e) => onChangeBusinessNameInput(e.target.value)}
                placeholder="Ex: Ateliê Bella Arte..."
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <div className="md:col-span-3">
              <button
                type="button"
                onClick={() => {
                  onApplyNicheKit();
                  setOpenDrawer('none');
                }}
                data-testid="flow-apply-niche-btn"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Aplicar Kit</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="truncate">{selectedNichePreview.tagline}</span>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={syncRulesOnApply}
                  onChange={(e) => onChangeSyncRulesOnApply(e.target.checked)}
                  className="accent-[#10B981]"
                />
                <span>Regras Auto-Responder</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={syncAiOnApply}
                  onChange={(e) => onChangeSyncAiOnApply(e.target.checked)}
                  className="accent-[#10B981]"
                />
                <span>Sincronizar IA</span>
              </label>
              <button
                type="button"
                onClick={onOpenAutoResponder}
                className="text-teal-600 dark:text-teal-400 hover:underline cursor-pointer font-semibold"
              >
                Auto-Responder →
              </button>
              <button
                type="button"
                onClick={onOpenAiAgentSettings}
                className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer font-semibold"
              >
                Agente IA →
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
