import React, { useMemo, useState } from 'react';
import {
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  HeartPulse,
  Layers,
  Search,
  Sparkles,
  Store,
  Tractor,
} from 'lucide-react';
import type { CrmBusinessNicheId } from '../../types/crmApex';
import {
  CRM_NICHE_PRESETS,
  getNichePreset,
  getSubnichesForNiche,
} from '../../utils/crmNiches';
import {
  buildBusinessContextMetadataDocument,
  CRM_BROAD_CATEGORIES,
  getBroadCategoryById,
  getBroadCategoryForNiche,
  type CrmBroadCategoryId,
} from '../../utils/crmNicheTaxonomy';

interface CrmMultiLevelNicheSelectorProps {
  activeNicheId: CrmBusinessNicheId;
  activeSubniche: string;
  businessName: string;
  workingHours: string;
  syncAutoResponder: boolean;
  onToggleSyncAutoResponder: (checked: boolean) => void;
  onSelectHierarchy: (selection: {
    categoryId: CrmBroadCategoryId;
    nicheId: CrmBusinessNicheId;
    subniche: string;
  }) => void;
}

const CATEGORY_ICONS: Record<CrmBroadCategoryId, React.FC<{ className?: string }>> = {
  servicos: Briefcase,
  comercio: Store,
  saude: HeartPulse,
  agro: Tractor,
};

export const CrmMultiLevelNicheSelector: React.FC<CrmMultiLevelNicheSelectorProps> = ({
  activeNicheId,
  activeSubniche,
  businessName,
  workingHours,
  syncAutoResponder,
  onToggleSyncAutoResponder,
  onSelectHierarchy,
}) => {
  const activeBroadCategory = useMemo(
    () => getBroadCategoryForNiche(activeNicheId),
    [activeNicheId],
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<CrmBroadCategoryId>(
    activeBroadCategory.id,
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [metadataExpanded, setMetadataExpanded] = useState<boolean>(false);

  const activeCategoryDef = getBroadCategoryById(selectedCategoryId);
  const activePreset = getNichePreset(activeNicheId);
  const subnichesForActiveNiche = useMemo(
    () => getSubnichesForNiche(activeNicheId),
    [activeNicheId],
  );
  const resolvedSubniche =
    activeSubniche && subnichesForActiveNiche.includes(activeSubniche)
      ? activeSubniche
      : subnichesForActiveNiche[0] || activePreset.shortLabel;

  // Filtered niches for Level 2 (either across all categories when searching, or inside selected broad category)
  const visibleNiches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return CRM_NICHE_PRESETS.filter((preset) => {
        const cat = getBroadCategoryForNiche(preset.id);
        const subs = getSubnichesForNiche(preset.id);
        return (
          preset.label.toLowerCase().includes(q) ||
          preset.shortLabel.toLowerCase().includes(q) ||
          preset.tagline.toLowerCase().includes(q) ||
          cat.label.toLowerCase().includes(q) ||
          subs.some((s) => s.toLowerCase().includes(q))
        );
      });
    }
    return activeCategoryDef.nicheIds
      .map((id) => CRM_NICHE_PRESETS.find((p) => p.id === id))
      .filter((p): p is (typeof CRM_NICHE_PRESETS)[number] => Boolean(p));
  }, [searchQuery, activeCategoryDef]);

  const contextPreview = useMemo(
    () =>
      buildBusinessContextMetadataDocument({
        categoryId: activeBroadCategory.id,
        nicheId: activeNicheId,
        subniche: resolvedSubniche,
        businessName,
        workingHours,
      }),
    [activeBroadCategory.id, activeNicheId, resolvedSubniche, businessName, workingHours],
  );

  const handleCategoryTabClick = (categoryId: CrmBroadCategoryId) => {
    setSelectedCategoryId(categoryId);
    setSearchQuery('');
  };

  const handleNicheCardClick = (nicheId: CrmBusinessNicheId) => {
    const cat = getBroadCategoryForNiche(nicheId);
    setSelectedCategoryId(cat.id);
    const firstSub = getSubnichesForNiche(nicheId)[0] || getNichePreset(nicheId).shortLabel;
    onSelectHierarchy({
      categoryId: cat.id,
      nicheId,
      subniche: firstSub,
    });
  };

  const handleSubnicheClick = (subniche: string) => {
    onSelectHierarchy({
      categoryId: activeBroadCategory.id,
      nicheId: activeNicheId,
      subniche,
    });
  };

  return (
    <div className="space-y-4" data-testid="crm-multilevel-niche-selector">
      {/* Header + Search + Breadcrumb */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              Selector de Nicho Multinível
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400" aria-hidden="true">
              ·
            </span>
            <span
              className="text-xs font-semibold text-teal-700 dark:text-teal-300"
              data-testid="niche-selector-breadcrumb"
            >
              {activeBroadCategory.shortLabel} › {activePreset.shortLabel} › {resolvedSubniche}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Escolha a categoria ampla, o nicho e o subnicho específico para injetar automaticamente o contexto de negócio na base de conhecimento da IA.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6E8FAE]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar categoria, nicho ou subnicho..."
              data-testid="niche-config-search"
              className="w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={syncAutoResponder}
              onChange={(e) => onToggleSyncAutoResponder(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] accent-[#10B981]"
            />
            <span>Atualizar regras do Auto-Responder</span>
          </label>
        </div>
      </div>

      {/* LEVEL 1: Broad Macro Categories */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
          <span>01. Categoria Ampla</span>
          <span className="font-mono-num">{CRM_BROAD_CATEGORIES.length} macro-setores</span>
        </div>

        <div
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5"
          role="tablist"
          aria-label="Categorias amplas de negócio"
        >
          {CRM_BROAD_CATEGORIES.map((category) => {
            const Icon = CATEGORY_ICONS[category.id];
            const isTabActive =
              !searchQuery.trim() && selectedCategoryId === category.id;
            const containsActiveNiche = activeBroadCategory.id === category.id;

            return (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={isTabActive}
                onClick={() => handleCategoryTabClick(category.id)}
                data-testid={`niche-cat-${category.id}`}
                className={`text-left rounded-xl border p-3 transition cursor-pointer flex items-start gap-2.5 ${
                  isTabActive
                    ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C] text-slate-900 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-100 hover:border-[#38BDF8]/65 hover:bg-[#071629]'
                }`}
              >
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                    isTabActive
                      ? 'border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/20 text-teal-600 dark:text-teal-400'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-sky-700 dark:text-sky-300'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-extrabold truncate">
                      {category.shortLabel}
                    </span>
                    <span className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 shrink-0">
                      {category.nicheIds.length}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-1">
                    {containsActiveNiche
                      ? `Ativo: ${activePreset.shortLabel}`
                      : category.label}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* LEVEL 2: Specific Niches inside selected broad category */}
      <div className="space-y-2 pt-1 border-t border-[#132B42]">
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
          <span>
            02. Segmento / Nicho{' '}
            {searchQuery.trim()
              ? `· Resultado da busca`
              : `· ${activeCategoryDef.label}`}
          </span>
          <span className="font-mono-num">{visibleNiches.length} opção(ões)</span>
        </div>

        {visibleNiches.length > 0 ? (
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
            role="radiogroup"
            aria-label="Selecionar segmento de atuação"
          >
            {visibleNiches.map((preset) => {
              const isSelected = preset.id === activeNicheId;
              const subCount = getSubnichesForNiche(preset.id).length;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleNicheCardClick(preset.id)}
                  data-testid={`niche-config-card-${preset.id}`}
                  className={`text-left rounded-xl border p-3 transition cursor-pointer flex flex-col justify-between gap-1.5 ${
                    isSelected
                      ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C] text-slate-900 dark:text-slate-100'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-100 hover:border-[#38BDF8]/65 hover:bg-[#071629]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-extrabold leading-snug">
                      {preset.shortLabel}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                        {subCount} subnichos
                      </span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                      )}
                    </div>
                  </div>
                  <p
                    className={`text-[11px] leading-relaxed line-clamp-2 ${
                      isSelected ? 'text-teal-800 dark:text-teal-200' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {preset.tagline}
                  </p>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-4 py-5 text-center text-xs text-slate-600 dark:text-slate-300">
            Nenhum nicho ou subnicho encontrado para "{searchQuery}".
          </div>
        )}
      </div>

      {/* LEVEL 3: Specific Subniches for the selected niche */}
      <div className="space-y-2 pt-1 border-t border-[#132B42]">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
          <span>
            03. Subnicho Específico ·{' '}
            <strong className="text-slate-800 dark:text-slate-100">{activePreset.label}</strong>
          </span>
          <span className="text-teal-700 dark:text-teal-300">
            Clique para refinar o contexto da IA automaticamente
          </span>
        </div>

        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2"
          role="radiogroup"
          aria-label="Selecionar subnicho específico"
        >
          {subnichesForActiveNiche.map((sub, idx) => {
            const isSubSelected = sub === resolvedSubniche;
            return (
              <button
                key={sub}
                type="button"
                role="radio"
                aria-checked={isSubSelected}
                onClick={() => handleSubnicheClick(sub)}
                data-testid={`niche-subniche-btn-${idx}`}
                className={`text-left rounded-xl border px-3 py-2.5 text-xs font-semibold transition cursor-pointer flex items-center justify-between gap-2 ${
                  isSubSelected
                    ? 'border-teal-500 dark:border-teal-400 bg-teal-50/60 dark:bg-[#0F242A] text-slate-900 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-slate-700 dark:text-slate-200 hover:border-[#38BDF8]/65 hover:text-white'
                }`}
              >
                <span className="truncate">{sub}</span>
                {isSubSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Auto-Injected Business Context Metadata Readout */}
      <div
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] overflow-hidden"
        data-testid="niche-context-metadata-preview"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <Layers className="h-3.5 w-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
            <span className="font-extrabold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Metadados de Contexto de Negócio
            </span>
            <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-600 dark:text-slate-300 truncate">
              Tom {contextPreview.toneLabel} · {contextPreview.keywords.slice(0, 4).join(', ')}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setMetadataExpanded((v) => !v)}
            aria-expanded={metadataExpanded}
            data-testid="niche-toggle-context-metadata-btn"
            className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:text-white cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="h-3 w-3 text-teal-600 dark:text-teal-400" />
            <span>{metadataExpanded ? 'Ocultar metadados' : 'Ver metadados injetados na IA'}</span>
            {metadataExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {metadataExpanded && (
          <div className="border-t border-[#132B42] px-3.5 py-3 bg-slate-50 dark:bg-[#0B1120]/70 space-y-2 text-[11px] text-[#B5C8E4]">
            <p className="text-slate-600 dark:text-slate-300">
              Estes metadados são injetados automaticamente no topo da Base de Conhecimento do Agente de IA para refinar sugestões de resposta no WhatsApp:
            </p>
            <pre className="whitespace-pre-wrap font-mono-num text-[11px] leading-relaxed text-slate-800 dark:text-slate-100 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3">
              {contextPreview.document.content}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
