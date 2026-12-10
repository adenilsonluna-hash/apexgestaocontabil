import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Briefcase,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Gift,
  GraduationCap,
  HeartPulse,
  LayoutGrid,
  Palette,
  Plane,
  Scale,
  Scissors,
  Search,
  ShoppingBag,
  Sparkles,
  Sprout,
  Stethoscope,
  Utensils,
  X,
} from 'lucide-react';
import type { CrmBusinessNicheId, CrmFlowStep } from '../../types/crmApex';
import {
  CRM_FLOW_TEMPLATES,
  filterFlowTemplates,
  FLOW_TEMPLATE_CATEGORY_LABELS,
  summarizeTemplateSteps,
  type CrmFlowTemplate,
  type CrmFlowTemplateCategory,
} from '../../utils/crmFlowTemplates';
import { getFlowStepTypeMeta } from '../../utils/crmFlowEngine';

interface CrmFlowTemplatesGalleryProps {
  activeNicheId: CrmBusinessNicheId;
  businessName: string;
  onImportTemplate: (
    template: CrmFlowTemplate,
    options: {
      activateImmediately: boolean;
      syncBusinessProfile: boolean;
      replaceAutoResponderRules: boolean;
    },
  ) => void;
  onBackToBuilder: () => void;
}

const NICHE_FILTER_OPTIONS: Array<{
  id: CrmBusinessNicheId | 'todos';
  label: string;
}> = [
  { id: 'todos', label: 'Todos os Nichos' },
  { id: 'advocacia', label: 'Advocacia' },
  { id: 'contabilidade', label: 'Contabilidade' },
  { id: 'imobiliaria', label: 'Imobiliária' },
  { id: 'saude_estetica', label: 'Saúde & Estética' },
  { id: 'ecommerce_varejo', label: 'E-commerce' },
  { id: 'educacao', label: 'Educação' },
  { id: 'automotivo', label: 'Automotivo' },
  { id: 'servicos_agencia', label: 'Agências & B2B' },
  { id: 'personalizado', label: 'Plantão 24h' },
];

const NICHE_ICONS: Record<CrmBusinessNicheId, React.FC<{ className?: string }>> = {
  advocacia: Scale,
  contabilidade: Briefcase,
  imobiliaria: Building2,
  saude_estetica: Stethoscope,
  beleza_estetica: HeartPulse,
  ecommerce_varejo: ShoppingBag,
  educacao: GraduationCap,
  automotivo: Car,
  servicos_agencia: Sparkles,
  arte_design: Palette,
  cartonagem_papelaria: Scissors,
  sublimacao_brindes: Gift,
  turismo_viagens: Plane,
  alimentacao_gastronomia: Utensils,
  agronegocio: Sprout,
  personalizado: Clock,
};

export const CrmFlowTemplatesGallery: React.FC<CrmFlowTemplatesGalleryProps> = ({
  activeNicheId,
  businessName,
  onImportTemplate,
  onBackToBuilder,
}) => {
  const [nicheFilter, setNicheFilter] = useState<CrmBusinessNicheId | 'todos'>('todos');
  const [categoryFilter, setCategoryFilter] = useState<CrmFlowTemplateCategory | 'todas'>('todas');
  const [searchQuery, setSearchQuery] = useState('');

  // Preview Modal state
  const [previewTemplate, setPreviewTemplate] = useState<CrmFlowTemplate | null>(null);
  const [previewActivate, setPreviewActivate] = useState(true);
  const [previewSyncProfile, setPreviewSyncProfile] = useState(true);
  const [previewReplaceRules, setPreviewReplaceRules] = useState(false);

  const filteredTemplates = useMemo(
    () =>
      filterFlowTemplates(CRM_FLOW_TEMPLATES, {
        nicheId: nicheFilter,
        category: categoryFilter,
        search: searchQuery,
      }),
    [nicheFilter, categoryFilter, searchQuery],
  );

  const previewSteps: CrmFlowStep[] = useMemo(() => {
    if (!previewTemplate) return [];
    return previewTemplate.buildFlow('ai-sdr', new Date().toISOString()).steps;
  }, [previewTemplate]);

  const handleQuickImport = (tpl: CrmFlowTemplate) => {
    onImportTemplate(tpl, {
      activateImmediately: true,
      syncBusinessProfile: tpl.nicheId !== 'personalizado',
      replaceAutoResponderRules: false,
    });
  };

  const handleConfirmPreviewImport = () => {
    if (!previewTemplate) return;
    onImportTemplate(previewTemplate, {
      activateImmediately: previewActivate,
      syncBusinessProfile: previewSyncProfile,
      replaceAutoResponderRules: previewReplaceRules,
    });
    setPreviewTemplate(null);
  };

  const hasActiveFilters =
    nicheFilter !== 'todos' || categoryFilter !== 'todas' || searchQuery.trim().length > 0;

  return (
    <div className="space-y-4" data-testid="crm-flow-templates-gallery">
      {/* Top Gallery Header & Search / Filter Toolbar */}
      <section className="apex-crm-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                Galeria de Templates de Fluxo
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">·</span>
              <span className="text-xs font-mono-num tabular-nums text-teal-700 dark:text-teal-300 font-semibold">
                {filteredTemplates.length} de {CRM_FLOW_TEMPLATES.length} modelos
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Escolha um fluxo validado para o seu nicho, importe com um clique e personalize textos, menus e etapas do Kanban.
            </p>
          </div>

          <button
            type="button"
            onClick={onBackToBuilder}
            data-testid="flow-gallery-back-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 hover:text-white transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Voltar ao Editor de Fluxo</span>
          </button>
        </div>

        {/* Search + Objective Filter */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-8 relative">
            <Search className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              data-testid="flow-gallery-search"
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por nicho ou objetivo (ex: Advocacia, Contabilidade, Imobiliária, visita, boleto)..."
              aria-label="Buscar templates de fluxo"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-[#6D8EAD] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <select
              value={categoryFilter}
              data-testid="flow-gallery-category-select"
              onChange={(e) =>
                setCategoryFilter(e.target.value as CrmFlowTemplateCategory | 'todas')
              }
              aria-label="Filtrar templates por objetivo"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
            >
              <option value="todas">Todos os Objetivos</option>
              {(Object.keys(FLOW_TEMPLATE_CATEGORY_LABELS) as CrmFlowTemplateCategory[]).map(
                (cat) => (
                  <option key={cat} value={cat}>
                    {FLOW_TEMPLATE_CATEGORY_LABELS[cat]}
                  </option>
                ),
              )}
            </select>
          </div>
        </div>

        {/* Interactive Niche Filter Bar */}
        <div
          className="flex flex-wrap items-center gap-1.5 pt-1"
          role="group"
          aria-label="Filtrar templates por nicho"
        >
          {NICHE_FILTER_OPTIONS.map((opt) => {
            const active = nicheFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setNicheFilter(opt.id)}
                data-testid={`flow-gallery-niche-${opt.id}`}
                aria-pressed={active}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-[#10B981]/55'
                    : 'bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-[#2C5B85] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Gallery Grid or Empty State */}
      {filteredTemplates.length === 0 ? (
        <section
          className="apex-crm-card rounded-2xl p-10 text-center space-y-3"
          data-testid="flow-gallery-empty"
        >
          <p className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
            Nenhum template encontrado para este filtro
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Tente outro termo de busca ou visualize todos os nichos disponíveis.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setNicheFilter('todos');
                setCategoryFilter('todas');
                setSearchQuery('');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
            >
              <span>Limpar Filtros</span>
            </button>
          )}
        </section>
      ) : (
        <div
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
          data-testid="flow-gallery-grid"
        >
          {filteredTemplates.map((tpl) => {
            const NicheIcon = NICHE_ICONS[tpl.nicheId] || HeartPulse;
            const summary = summarizeTemplateSteps(tpl);
            const isCurrentNiche = tpl.nicheId === activeNicheId;

            return (
              <article
                key={tpl.id}
                data-testid={`flow-tpl-card-${tpl.id}`}
                className="apex-crm-card rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-[#2C5B85] transition"
              >
                <div className="space-y-3">
                  {/* Top clean unboxed metadata kicker (zero pills) */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/30 to-[#10B981]/25 border border-[#38BDF8]/30 text-teal-700 dark:text-teal-300">
                        <NicheIcon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                          <span>{tpl.nicheShortLabel}</span>
                          <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                            ·
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">{tpl.categoryLabel}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
                          {summary.stepCount} etapas
                          {isCurrentNiche ? ' · Seu nicho ativo' : ''}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Title & Objective */}
                  <div className="space-y-1.5">
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-snug">
                      {tpl.title}
                    </h4>
                    <p className="text-xs leading-relaxed text-[#B6D0E8]">
                      {tpl.objective}
                    </p>
                  </div>

                  {/* Compact Flow Architecture Chain */}
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
                    <div className="text-[11px] text-slate-600 dark:text-slate-400">
                      <span className="text-slate-500 dark:text-slate-400">Gatilho: </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-100">{tpl.triggerLabel}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-700 dark:text-slate-200">
                      {summary.stepLabels.map((lbl, idx) => (
                        <React.Fragment key={`${tpl.id}-st-${idx}`}>
                          <span className="font-semibold text-sky-800 dark:text-[#E0F2FE]">{lbl}</span>
                          {idx < summary.stepLabels.length - 1 && (
                            <ArrowRight className="h-3 w-3 text-[#34D399]/75 shrink-0" />
                          )}
                        </React.Fragment>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                      {tpl.highlights.map((hl) => (
                        <span key={hl} className="inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3 text-teal-600 dark:text-teal-400 shrink-0" />
                          <span>{hl}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Actions: Secondary Preview + Single Primary 1-Click Import */}
                <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewTemplate(tpl);
                      setPreviewActivate(true);
                      setPreviewSyncProfile(tpl.nicheId !== 'personalizado');
                      setPreviewReplaceRules(false);
                    }}
                    data-testid={`flow-tpl-preview-${tpl.id}`}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] hover:text-white transition cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Ver Etapas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleQuickImport(tpl)}
                    data-testid={`flow-tpl-import-${tpl.id}`}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Importar em 1 Clique</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Template Step-by-Step Preview Modal */}
      {previewTemplate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Prévia do template ${previewTemplate.title}`}
          data-testid="flow-tpl-preview-modal"
        >
          <div className="w-full max-w-2xl apex-crm-card rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-2xl max-h-[88vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                  {previewTemplate.nicheLabel} · {previewTemplate.categoryLabel} ·{' '}
                  {previewSteps.length} etapas
                </div>
                <h3 className="mt-0.5 text-base font-extrabold text-slate-900 dark:text-slate-100">
                  {previewTemplate.title}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{previewTemplate.objective}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                aria-label="Fechar prévia do template"
                className="rounded-lg p-1 text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {previewSteps.map((step, idx) => {
                const meta = getFlowStepTypeMeta(step.type);
                return (
                  <div
                    key={step.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-num font-extrabold text-slate-500 dark:text-slate-400">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="font-extrabold text-slate-900 dark:text-slate-100">{step.title}</span>
                      <span className="text-slate-500 dark:text-slate-400">·</span>
                      <span className="font-bold text-[11px]" style={{ color: meta.accentHex }}>
                        {meta.label}
                      </span>
                    </div>

                    {step.message && (
                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line">
                        {step.message.replace(/\{\{\s*empresa\s*\}\}/gi, businessName || 'Sua Empresa')}
                      </p>
                    )}

                    {step.type === 'resposta_ia' && (
                      <p className="text-xs text-teal-700 dark:text-teal-300 inline-flex items-center gap-1.5">
                        <Bot className="h-3.5 w-3.5 shrink-0" />
                        <span>{step.aiPromptGuidance}</span>
                      </p>
                    )}

                    {step.type === 'acao_crm' && (
                      <p className="text-xs text-[#FCD34D]">
                        Atualiza negócio no Funil Kanban ({step.serviceTag || 'Lead qualificado'})
                      </p>
                    )}

                    {step.type === 'transferir_humano' && step.handoffDepartment && (
                      <p className="text-[11px] text-teal-700 dark:text-teal-300">
                        Encaminha para: <strong>{step.handoffDepartment}</strong>
                      </p>
                    )}
                  </div>
                );
              })}

              {/* Import preferences */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs text-slate-700 dark:text-slate-200">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={previewActivate}
                    onChange={(e) => setPreviewActivate(e.target.checked)}
                    className="accent-[#10B981]"
                  />
                  <span>Ativar fluxo imediatamente para novas mensagens recebidas</span>
                </label>
                {previewTemplate.nicheId !== 'personalizado' && (
                  <>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={previewSyncProfile}
                        onChange={(e) => setPreviewSyncProfile(e.target.checked)}
                        className="accent-[#10B981]"
                      />
                      <span>
                        Ajustar nicho e contexto da IA para{' '}
                        <strong className="text-teal-700 dark:text-teal-300">{previewTemplate.nicheLabel}</strong>
                      </span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={previewReplaceRules}
                        onChange={(e) => setPreviewReplaceRules(e.target.checked)}
                        className="accent-[#10B981]"
                      />
                      <span>Carregar também os gatilhos de Auto-Responder deste nicho</span>
                    </label>
                  </>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmPreviewImport}
                data-testid="flow-tpl-preview-import-btn"
                className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Importar e Customizar Agora</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
