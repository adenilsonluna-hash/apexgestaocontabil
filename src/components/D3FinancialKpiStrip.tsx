import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { ArrowUpRight, BarChart3, Scale, TrendingDown, TrendingUp } from 'lucide-react';
import { FinanceSubView } from '../types/apex';
import { CashFlowBasis } from '../utils/finance';
import {
  buildFinancialKpiSummary,
  ChartBounds,
  computeDivergingBarLayout,
  computeGroupedBarLayout,
  computeSingleBarLayout,
  MonthlyKpiPoint,
} from '../utils/d3FinancialKpis';
import { brl } from '../utils/format';
import { useFirstLoadKpiTween } from '../hooks/useFirstLoadTween';

interface D3FinancialKpiStripProps {
  points: MonthlyKpiPoint[];
  basis: CashFlowBasis;
  onChangeBasis: (basis: CashFlowBasis) => void;
  onNavigateFinance: (sub: FinanceSubView) => void;
  onNavigateReports?: () => void;
}

const CHART_BOUNDS: ChartBounds = {
  width: 264,
  height: 84,
  marginTop: 8,
  marginRight: 4,
  marginBottom: 20,
  marginLeft: 4,
};

interface GroupedD3MiniChartProps {
  points: MonthlyKpiPoint[];
  activeYm: string | null;
  onHoverYm: (ym: string | null) => void;
}

function GroupedD3MiniChart({ points, activeYm, onHoverYm }: GroupedD3MiniChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const layout = useMemo(() => computeGroupedBarLayout(points, CHART_BOUNDS), [points]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    // Hairline baseline
    svg
      .append('line')
      .attr('x1', CHART_BOUNDS.marginLeft)
      .attr('x2', CHART_BOUNDS.width - CHART_BOUNDS.marginRight)
      .attr('y1', layout.baselineY)
      .attr('y2', layout.baselineY)
      .attr('stroke', 'currentColor')
      .attr('stroke-opacity', 0.14)
      .attr('stroke-width', 1);

    const groups = svg
      .selectAll<SVGGElement, (typeof layout.items)[number]>('g.kpi-month-group')
      .data(layout.items, (d) => d.ym)
      .enter()
      .append('g')
      .attr('class', 'kpi-month-group')
      .style('cursor', 'pointer')
      .on('mouseenter', (_event, d) => onHoverYm(d.ym))
      .on('mouseleave', () => onHoverYm(null));

    // Subtle hover highlight column
    groups
      .append('rect')
      .attr('x', (d) => d.groupX - 3)
      .attr('y', CHART_BOUNDS.marginTop - 4)
      .attr('width', (d) => d.groupWidth + 6)
      .attr('height', layout.baselineY - CHART_BOUNDS.marginTop + 6)
      .attr('rx', 6)
      .attr('fill', 'currentColor')
      .attr('fill-opacity', (d) => (activeYm === d.ym ? 0.06 : 0));

    // Receitas bar (Emerald)
    groups
      .append('rect')
      .attr('class', (d) =>
        d.receitaBar.value > 0
          ? 'd3-bar-receita fill-[#0E7A54] dark:fill-[#34D399]'
          : 'd3-bar-receita fill-[#94A3B8] dark:fill-[#64748B]',
      )
      .attr('x', (d) => d.receitaBar.x)
      .attr('y', (d) => d.receitaBar.y)
      .attr('width', (d) => d.receitaBar.width)
      .attr('height', (d) => d.receitaBar.height)
      .attr('rx', 2.5)
      .attr('fill-opacity', (d) =>
        d.receitaBar.value <= 0 ? 0.25 : activeYm && activeYm !== d.ym ? 0.5 : 0.96,
      );

    // Despesas bar (Warm Amber-Gold)
    groups
      .append('rect')
      .attr('class', (d) =>
        d.despesaBar.value > 0
          ? 'd3-bar-despesa fill-[#D49424] dark:fill-[#E5BD59]'
          : 'd3-bar-despesa fill-[#94A3B8] dark:fill-[#64748B]',
      )
      .attr('x', (d) => d.despesaBar.x)
      .attr('y', (d) => d.despesaBar.y)
      .attr('width', (d) => d.despesaBar.width)
      .attr('height', (d) => d.despesaBar.height)
      .attr('rx', 2.5)
      .attr('fill-opacity', (d) =>
        d.despesaBar.value <= 0 ? 0.25 : activeYm && activeYm !== d.ym ? 0.5 : 0.96,
      );

    // Month tick labels
    groups
      .append('text')
      .attr('x', (d) => d.groupX + d.groupWidth / 2)
      .attr('y', CHART_BOUNDS.height - 4)
      .attr('text-anchor', 'middle')
      .attr('font-size', 10)
      .attr('font-weight', (d) => (activeYm === d.ym ? 700 : 600))
      .attr('fill', 'currentColor')
      .attr('fill-opacity', (d) => (activeYm === d.ym ? 0.95 : 0.58))
      .text((d) => d.shortLabel);
  }, [layout, activeYm, onHoverYm]);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${CHART_BOUNDS.width} ${CHART_BOUNDS.height}`}
      role="img"
      aria-label="Gráfico de barras simplificado D3 comparando evolução mensal de receitas e despesas"
      className="w-full h-[84px] text-[#0A1D3B] dark:text-[#E2ECF9] overflow-visible select-none"
      data-testid="d3-kpi-grouped-bars"
    />
  );
}

interface SingleD3MiniChartProps {
  points: MonthlyKpiPoint[];
  mode: 'receitas' | 'despesas' | 'saldo';
  activeYm: string | null;
  onHoverYm: (ym: string | null) => void;
  ariaLabel: string;
  testId: string;
}

function SingleD3MiniChart({
  points,
  mode,
  activeYm,
  onHoverYm,
  ariaLabel,
  testId,
}: SingleD3MiniChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const layout = useMemo(() => {
    if (mode === 'saldo') {
      return computeDivergingBarLayout(points, CHART_BOUNDS);
    }
    return computeSingleBarLayout(
      points,
      mode === 'receitas' ? (p) => p.receitas : (p) => p.despesas,
      CHART_BOUNDS,
    );
  }, [points, mode]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    // Baseline (zero line)
    svg
      .append('line')
      .attr('x1', CHART_BOUNDS.marginLeft)
      .attr('x2', CHART_BOUNDS.width - CHART_BOUNDS.marginRight)
      .attr('y1', layout.baselineY)
      .attr('y2', layout.baselineY)
      .attr('stroke', 'currentColor')
      .attr('stroke-opacity', mode === 'saldo' ? 0.24 : 0.14)
      .attr('stroke-dasharray', mode === 'saldo' ? '2,2' : null)
      .attr('stroke-width', 1);

    const groups = svg
      .selectAll<SVGGElement, (typeof layout.items)[number]>('g.kpi-single-group')
      .data(layout.items, (d) => d.ym)
      .enter()
      .append('g')
      .attr('class', 'kpi-single-group')
      .style('cursor', 'pointer')
      .on('mouseenter', (_event, d) => onHoverYm(d.ym))
      .on('mouseleave', () => onHoverYm(null));

    // Invisible hit area across full vertical band for effortless hovering
    groups
      .append('rect')
      .attr('x', (d) => d.x - 4)
      .attr('y', CHART_BOUNDS.marginTop - 4)
      .attr('width', (d) => d.width + 8)
      .attr('height', CHART_BOUNDS.height - CHART_BOUNDS.marginBottom - CHART_BOUNDS.marginTop + 6)
      .attr('rx', 6)
      .attr('fill', 'currentColor')
      .attr('fill-opacity', (d) => (activeYm === d.ym ? 0.06 : 0));

    const resolveFillClass = (d: (typeof layout.items)[number]) => {
      if (d.value === 0) return 'd3-bar-item fill-[#94A3B8] dark:fill-[#64748B]';
      if (mode === 'receitas') return 'd3-bar-item fill-[#0E7A54] dark:fill-[#34D399]';
      if (mode === 'despesas') return 'd3-bar-item fill-[#D49424] dark:fill-[#E5BD59]';
      return d.isPositive
        ? 'd3-bar-item fill-[#18427D] dark:fill-[#60A5FA]'
        : 'd3-bar-item fill-[#C0392B] dark:fill-[#F87171]';
    };

    groups
      .append('rect')
      .attr('class', resolveFillClass)
      .attr('x', (d) => d.x)
      .attr('y', (d) => d.y)
      .attr('width', (d) => d.width)
      .attr('height', (d) => d.height)
      .attr('rx', 3)
      .attr('fill-opacity', (d) =>
        d.value === 0 ? 0.25 : activeYm && activeYm !== d.ym ? 0.48 : 0.96,
      );

    groups
      .append('text')
      .attr('x', (d) => d.x + d.width / 2)
      .attr('y', CHART_BOUNDS.height - 4)
      .attr('text-anchor', 'middle')
      .attr('font-size', 10)
      .attr('font-weight', (d) => (activeYm === d.ym ? 700 : 600))
      .attr('fill', 'currentColor')
      .attr('fill-opacity', (d) => (activeYm === d.ym ? 0.95 : 0.58))
      .text((d) => d.shortLabel);
  }, [layout, mode, activeYm, onHoverYm]);

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${CHART_BOUNDS.width} ${CHART_BOUNDS.height}`}
      role="img"
      aria-label={ariaLabel}
      className="w-full h-[84px] text-[#0A1D3B] dark:text-[#E2ECF9] overflow-visible select-none"
      data-testid={testId}
    />
  );
}

export function D3FinancialKpiStrip({
  points,
  basis,
  onChangeBasis,
  onNavigateFinance,
  onNavigateReports,
}: D3FinancialKpiStripProps) {
  const [hoveredYm, setHoveredYm] = useState<string | null>(null);
  const summary = useMemo(() => buildFinancialKpiSummary(points), [points]);
  const kpiTween = useFirstLoadKpiTween({
    scopeKey: 'dashboard-d3-financial-kpis',
    durationMs: 920,
    staggerMs: 75,
    maxSlots: 4,
  });

  const activePoint = useMemo(() => {
    if (!hoveredYm) return null;
    return points.find((p) => p.ym === hoveredYm) || null;
  }, [hoveredYm, points]);

  const periodRangeLabel =
    points.length > 1
      ? `${points[0].label} – ${points[points.length - 1].label}`
      : points[0]?.label || '6 meses';

  const displaySaldoCard1 = activePoint
    ? null
    : kpiTween.getValue(summary.totalSaldo, 0);
  const displayExpenseRatioPct = kpiTween.getRounded(summary.expenseRatioPct, 0);
  const displayReceitasTotal = activePoint
    ? activePoint.receitas
    : kpiTween.getValue(summary.totalReceitas, 1);
  const displayAvgReceitas = kpiTween.getValue(summary.avgReceitas, 1);
  const displayDespesasTotal = activePoint
    ? activePoint.despesas
    : kpiTween.getValue(summary.totalDespesas, 2);
  const displayAvgDespesas = kpiTween.getValue(summary.avgDespesas, 2);
  const displaySaldoCard4 = activePoint
    ? activePoint.saldo
    : kpiTween.getValue(summary.totalSaldo, 3);
  const displayMarginPct = kpiTween.getRounded(summary.marginPct, 3);

  return (
    <section
      aria-label="Indicadores Financeiros — Evolução Mensal de Receitas vs. Despesas"
      data-testid="d3-financial-kpi-strip"
      data-tween-state={kpiTween.isAnimating ? 'animating' : 'done'}
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] flex items-center gap-2">
            <BarChart3
              className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59] shrink-0"
              aria-hidden="true"
            />
            <span>Indicadores Financeiros — Evolução Mensal ({points.length} meses)</span>
          </h3>
          <span className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
            {periodRangeLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden sm:flex items-center gap-3 text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-[2px] bg-[#0E7A54]" aria-hidden="true" />
              Receitas
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-[2px] bg-[#D49424]" aria-hidden="true" />
              Despesas
            </span>
          </div>

          <div
            role="group"
            aria-label="Critério dos indicadores financeiros"
            className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#EEF3FA] dark:bg-[#091529] p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => onChangeBasis('previsto')}
              aria-pressed={basis === 'previsto'}
              className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                basis === 'previsto'
                  ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                  : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
              }`}
            >
              Previsto
            </button>
            <button
              type="button"
              onClick={() => onChangeBasis('realizado')}
              aria-pressed={basis === 'realizado'}
              className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                basis === 'realizado'
                  ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                  : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
              }`}
            >
              Realizado
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Grouped Bar Chart — Receitas vs. Despesas */}
        <article className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-2.5 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center gap-1.5">
                <Scale className="h-3.5 w-3.5 text-[#14366B] dark:text-[#E5BD59] shrink-0" aria-hidden="true" />
                <span className="truncate">Receitas vs. Despesas</span>
              </div>
              <div
                data-testid="kpi-value-comparativo"
                className="mt-1 text-lg font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB] truncate"
              >
                {activePoint
                  ? `${brl(activePoint.receitas)} / ${brl(activePoint.despesas)}`
                  : brl(displaySaldoCard1 ?? summary.totalSaldo)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => (onNavigateReports ? onNavigateReports() : onNavigateFinance('receber'))}
              aria-label="Abrir comparativo financeiro"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] text-[#4A5E7A] dark:text-[#9DB2CE] hover:border-[#D4A437] hover:text-[#0A1D3B] dark:hover:text-white transition cursor-pointer shrink-0"
            >
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <GroupedD3MiniChart
            points={points}
            activeYm={hoveredYm}
            onHoverYm={setHoveredYm}
          />

          <div className="pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
            {activePoint ? (
              <>
                <span className="font-bold text-[#0A1D3B] dark:text-white">{activePoint.label}</span>
                <span>
                  Saldo:{' '}
                  <strong
                    className={
                      activePoint.saldo < 0
                        ? 'text-[#B4232C] dark:text-[#F88B94]'
                        : 'text-[#0E7A54] dark:text-[#34D399]'
                    }
                  >
                    {brl(activePoint.saldo)}
                  </strong>
                </span>
              </>
            ) : (
              <>
                <span>Índice desp./rec.</span>
                <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {summary.totalReceitas > 0 ? `${displayExpenseRatioPct}%` : 'Sem base'}
                </strong>
              </>
            )}
          </div>
        </article>

        {/* Card 2: Receitas Mensais (6m) */}
        <article className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-2.5 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {activePoint ? `Receitas (${activePoint.label})` : 'Receitas Acumuladas (6m)'}
                </span>
              </div>
              <div
                data-testid="kpi-value-receitas"
                className="mt-1 text-lg font-extrabold font-mono-num text-[#0E7A54] dark:text-[#34D399] truncate"
              >
                {brl(displayReceitasTotal)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateFinance('receber')}
              aria-label="Abrir contas a receber"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] text-[#4A5E7A] dark:text-[#9DB2CE] hover:border-[#0E7A54] hover:text-[#0E7A54] dark:hover:text-[#34D399] transition cursor-pointer shrink-0"
            >
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <SingleD3MiniChart
            points={points}
            mode="receitas"
            activeYm={hoveredYm}
            onHoverYm={setHoveredYm}
            ariaLabel="Gráfico de barras D3 com evolução mensal de receitas"
            testId="d3-kpi-receitas-bars"
          />

          <div className="pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
            <span>Média: {brl(displayAvgReceitas)}/mês</span>
            <span className="truncate">
              {summary.peakReceitaMonth ? `Pico: ${summary.peakReceitaMonth.shortLabel}` : 'Sem entradas'}
            </span>
          </div>
        </article>

        {/* Card 3: Despesas Mensais (6m) */}
        <article className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-2.5 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center gap-1.5">
                <TrendingDown className="h-3.5 w-3.5 text-[#9A6700] dark:text-[#F4CA64] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {activePoint ? `Despesas (${activePoint.label})` : 'Despesas Acumuladas (6m)'}
                </span>
              </div>
              <div
                data-testid="kpi-value-despesas"
                className="mt-1 text-lg font-extrabold font-mono-num text-[#9A6700] dark:text-[#F4CA64] truncate"
              >
                {brl(displayDespesasTotal)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateFinance('pagar')}
              aria-label="Abrir contas a pagar"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] text-[#4A5E7A] dark:text-[#9DB2CE] hover:border-[#D4A437] hover:text-[#9A6700] dark:hover:text-[#F4CA64] transition cursor-pointer shrink-0"
            >
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <SingleD3MiniChart
            points={points}
            mode="despesas"
            activeYm={hoveredYm}
            onHoverYm={setHoveredYm}
            ariaLabel="Gráfico de barras D3 com evolução mensal de despesas"
            testId="d3-kpi-despesas-bars"
          />

          <div className="pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
            <span>Média: {brl(displayAvgDespesas)}/mês</span>
            <span className="truncate">
              {summary.peakDespesaMonth ? `Pico: ${summary.peakDespesaMonth.shortLabel}` : 'Sem saídas'}
            </span>
          </div>
        </article>

        {/* Card 4: Resultado Líquido Mensal (Diverging Bar Chart) */}
        <article className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-2.5 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-[#14366B] dark:text-[#8BB7F6] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {activePoint ? `Resultado (${activePoint.label})` : 'Resultado Líquido (6m)'}
                </span>
              </div>
              <div
                data-testid="kpi-value-resultado"
                className={`mt-1 text-lg font-extrabold font-mono-num truncate ${
                  (activePoint ? activePoint.saldo : summary.totalSaldo) < 0
                    ? 'text-[#B4232C] dark:text-[#F88B94]'
                    : 'text-[#0A1D3B] dark:text-[#F1F5FB]'
                }`}
              >
                {brl(displaySaldoCard4)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateFinance('planos')}
              aria-label="Abrir planos e contratos"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] text-[#4A5E7A] dark:text-[#9DB2CE] hover:border-[#D4A437] hover:text-[#0A1D3B] dark:hover:text-white transition cursor-pointer shrink-0"
            >
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <SingleD3MiniChart
            points={points}
            mode="saldo"
            activeYm={hoveredYm}
            onHoverYm={setHoveredYm}
            ariaLabel="Gráfico de barras D3 divergente com resultado líquido mensal"
            testId="d3-kpi-saldo-bars"
          />

          <div className="pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
            <span>Margem líquida</span>
            <strong
              className={
                summary.marginPct < 0
                  ? 'text-[#B4232C] dark:text-[#F88B94]'
                  : 'text-[#0E7A54] dark:text-[#34D399]'
              }
            >
              {summary.totalReceitas > 0 ? `${displayMarginPct}%` : '—'}
            </strong>
          </div>
        </article>
      </div>
    </section>
  );
}
