import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  DollarSign,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  formatConversionPercentPtBr,
  type CrmFlowConversionMetrics,
  type CrmFlowConversionScope,
} from '../../utils/crmFlowConversionStats';
import type { FlowCommercialResults } from '../../utils/crmFlowStudioLogic';

interface CrmFlowConversionCardProps {
  metrics: CrmFlowConversionMetrics;
  commercialResults?: FlowCommercialResults;
  selectedFlowName?: string;
  scope: CrmFlowConversionScope;
  onChangeScope: (next: CrmFlowConversionScope) => void;
}

function formatBrlCompact(val: number): string {
  return val.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  });
}

export const CrmFlowConversionCard: React.FC<CrmFlowConversionCardProps> = ({
  metrics,
  commercialResults,
  selectedFlowName,
  scope,
  onChangeScope,
}) => {
  const [collapsed, setCollapsed] = useState(true);

  const rateText = formatConversionPercentPtBr(metrics.conversionRatePct);
  const completedBarWidth =
    metrics.startedLeads > 0
      ? Math.max(0, Math.min(100, metrics.conversionRatePct))
      : 0;
  const inProgressBarWidth =
    metrics.startedLeads > 0
      ? Math.max(
          0,
          Math.min(
            100 - completedBarWidth,
            (metrics.inProgressLeads / metrics.startedLeads) * 100,
          ),
        )
      : 0;

  const tierColorClass =
    metrics.performanceTier === 'alta'
      ? 'text-teal-600 dark:text-teal-400'
      : metrics.performanceTier === 'moderada'
        ? 'text-sky-600 dark:text-sky-400'
        : metrics.performanceTier === 'baixa'
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-slate-600 dark:text-slate-400';

  const wonDealsCount = commercialResults?.wonSalesCount ?? 0;
  const wonDealsValue = commercialResults?.wonSalesValue ?? 0;

  return (
    <section
      className="apex-crm-card rounded-2xl overflow-hidden"
      data-testid="flow-conversion-stats-card"
      aria-label="Resultados comerciais e conversão dos fluxos"
    >
      {/* Header Row */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/95 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Resultados Comerciais &amp; Conversão do Fluxo
            </h3>
            <span aria-hidden="true" className="text-slate-500 dark:text-slate-400 text-xs">
              ·
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-300 truncate max-w-[340px]">
              {scope === 'selected'
                ? selectedFlowName || 'Fluxo selecionado'
                : `${metrics.flowCount} fluxo(s) (${metrics.activeFlowCount} ativo(s))`}
            </span>
            {collapsed && (
              <span className="text-xs font-mono-num tabular-nums text-teal-700 dark:text-teal-300 font-bold">
                · {metrics.startedLeads} leads · {metrics.completedLeads} concluídos ({rateText})
              </span>
            )}
          </div>
          {!collapsed && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Leads iniciados, conclusões finais, vendas fechadas, abandonos e desempenho em tempo real.
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Scope Segmented Control */}
          <div
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1"
            role="group"
            aria-label="Escopo das estatísticas de conversão"
          >
            <button
              type="button"
              onClick={() => onChangeScope('selected')}
              data-testid="flow-conv-scope-selected"
              aria-pressed={scope === 'selected'}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                scope === 'selected'
                  ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                  : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
              }`}
            >
              Fluxo selecionado
            </button>
            <button
              type="button"
              onClick={() => onChangeScope('all')}
              data-testid="flow-conv-scope-all"
              aria-pressed={scope === 'all'}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-gradient-to-r from-[#1D4ED8]/45 to-[#10B981]/35 text-slate-900 dark:text-slate-100 border border-teal-300 dark:border-teal-500/45'
                  : 'text-slate-600 dark:text-slate-300 hover:text-white border border-transparent'
              }`}
            >
              Todos os fluxos
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expandir painel de resultados' : 'Recolher painel de resultados'}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
          >
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* 5-Column Responsive KPI Grid with Hairline Dividers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#1A3B54]/80">
            {/* KPI 1: Started */}
            <div className="px-4 py-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Iniciaram o fluxo</span>
                <Users className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              </div>
              <div
                className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums"
                data-testid="flow-conv-started-count"
              >
                {metrics.startedLeads}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Leads que acionaram o gatilho
              </p>
            </div>

            {/* KPI 2: Completed Final Stages */}
            <div className="px-4 py-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Concluíram etapas finais</span>
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              </div>
              <div
                className="text-2xl font-extrabold text-teal-600 dark:text-teal-400 font-mono-num tabular-nums"
                data-testid="flow-conv-completed-count"
              >
                {metrics.completedLeads}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Qualificados / encaminhados
              </p>
            </div>

            {/* KPI 3: Conversion Rate */}
            <div className="px-4 py-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Taxa de conclusão</span>
                <TrendingUp className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              </div>
              <div
                className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums"
                data-testid="flow-conv-rate"
              >
                {rateText}
              </div>
              <p className={`text-[11px] font-semibold ${tierColorClass}`}>
                {metrics.performanceLabel}
              </p>
            </div>

            {/* KPI 4: Won Sales / Commercial Revenue */}
            <div className="px-4 py-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Vendas fechadas</span>
                <DollarSign className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              </div>
              <div
                className="text-2xl font-extrabold text-teal-700 dark:text-teal-300 font-mono-num tabular-nums"
                data-testid="flow-conv-sales-count"
              >
                {wonDealsCount}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
                {wonDealsValue > 0
                  ? `${formatBrlCompact(wonDealsValue)} fechados`
                  : 'Negócios ganhos no Kanban'}
              </p>
            </div>

            {/* KPI 5: Abandonments & Active */}
            <div className="px-4 py-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>Abandonos / Ativos</span>
                <Clock className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
              </div>
              <div
                className="text-2xl font-extrabold text-slate-800 dark:text-slate-100 font-mono-num tabular-nums"
                data-testid="flow-conv-remaining-count"
              >
                {metrics.inProgressLeads + metrics.dropoffLeads}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
                {metrics.inProgressLeads} ativos · {metrics.dropoffLeads} abandonos
              </p>
            </div>
          </div>

          {/* Comparative Funnel Progress Bar & Final Stage Metadata */}
          <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/60 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-200">
                <span>
                  Iniciaram:{' '}
                  <strong className="font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
                    {metrics.startedLeads}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                  →
                </span>
                <span>
                  Concluíram:{' '}
                  <strong className="font-mono-num tabular-nums text-teal-600 dark:text-teal-400">
                    {metrics.completedLeads}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                  ·
                </span>
                <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                  {rateText} de aproveitamento
                </span>
              </div>

              {metrics.finalStageLabels.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-full">
                  Etapas finais:{' '}
                  <span className="text-slate-700 dark:text-slate-200">
                    {metrics.finalStageLabels.join(' · ')}
                  </span>
                </div>
              )}
            </div>

            {/* Stacked Progress Track */}
            <div
              className="h-2 w-full rounded-full bg-slate-100/90 dark:bg-[#111F36] overflow-hidden flex"
              role="progressbar"
              aria-label="Percentual de leads que concluíram as etapas finais do fluxo"
              aria-valuenow={Math.round(completedBarWidth)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full bg-gradient-to-r from-[#2563EB] to-[#10B981] transition-all duration-300"
                style={{ width: `${completedBarWidth}%` }}
              />
              {inProgressBarWidth > 0 && (
                <div
                  className="h-full bg-[#38BDF8]/45 transition-all duration-300"
                  style={{ width: `${inProgressBarWidth}%` }}
                />
              )}
            </div>

            {/* Multi-flow Comparison Breakdown when "Todos os fluxos" is selected */}
            {scope === 'all' && metrics.perFlowBreakdown.length > 1 && (
              <div
                className="pt-2 border-t border-[#1A3B54]/60 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-1.5"
                data-testid="flow-conv-all-breakdown"
              >
                {metrics.perFlowBreakdown.map((row) => (
                  <div
                    key={row.flowId}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="text-slate-700 dark:text-slate-200 truncate">
                      {row.flowName}
                    </span>
                    <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                      {row.completedLeads}/{row.startedLeads}{' '}
                      <strong className="text-teal-700 dark:text-teal-300">
                        ({formatConversionPercentPtBr(row.conversionRatePct)})
                      </strong>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};

