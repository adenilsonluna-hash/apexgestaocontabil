import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  AnnualBasis,
  AnnualComparisonSummary,
  AnnualMonthPoint,
  MultiYearBarPoint,
} from '../utils/reports';
import { brl } from '../utils/format';

interface D3AnnualComparisonChartProps {
  summary: AnnualComparisonSummary;
  selectedYear: number;
  basis: AnnualBasis;
  onChangeYear: (year: number) => void;
  onChangeBasis: (basis: AnnualBasis) => void;
}

type ViewMode = 'mensal' | 'entre_anos';

interface ChartDatum {
  key: string;
  label: string;
  fullLabel: string;
  receitas: number;
  despesas: number;
  saldo: number;
  margemPct: number | null;
  prevYearReceitas?: number;
  prevYearDespesas?: number;
  yoyReceitasPct?: number | null;
  yoyDespesasPct?: number | null;
}

const formatCompactAxis = (value: number): string => {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs === 0) return 'R$ 0';
  if (abs >= 1_000_000) {
    return `${sign}R$ ${(abs / 1_000_000).toFixed(1).replace('.', ',')}M`;
  }
  if (abs >= 1000) {
    const k = abs / 1000;
    const formatted = k >= 10 ? Math.round(k).toString() : k.toFixed(1).replace('.', ',');
    return `${sign}R$ ${formatted.replace(',0', '')}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
};

const formatSignedPct = (pct: number | null | undefined): string | null => {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return null;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${String(pct).replace('.', ',')}%`;
};

export function D3AnnualComparisonChart({
  summary,
  selectedYear,
  basis,
  onChangeYear,
  onChangeBasis,
}: D3AnnualComparisonChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [viewMode, setViewMode] = useState<ViewMode>('mensal');
  const [showReceitas, setShowReceitas] = useState(true);
  const [showDespesas, setShowDespesas] = useState(true);
  const [showSaldoLine, setShowSaldoLine] = useState(true);
  const [containerWidth, setContainerWidth] = useState(860);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const next = Math.max(320, Math.round(el.clientWidth || 860));
      setContainerWidth(next);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const chartData: ChartDatum[] = useMemo(() => {
    if (viewMode === 'entre_anos') {
      return summary.yearlyPoints.map((y: MultiYearBarPoint) => ({
        key: `y-${y.year}`,
        label: y.label,
        fullLabel: `Ano ${y.label}`,
        receitas: y.receitas,
        despesas: y.despesas,
        saldo: y.saldo,
        margemPct: y.margemPct,
      }));
    }
    return summary.monthlyPoints.map((m: AnnualMonthPoint) => ({
      key: m.monthKey,
      label: m.shortLabel,
      fullLabel: m.fullLabel,
      receitas: m.receitas,
      despesas: m.despesas,
      saldo: m.saldo,
      margemPct: m.receitas > 0 ? Math.round((m.saldo / m.receitas) * 1000) / 10 : null,
      prevYearReceitas: m.prevYearReceitas,
      prevYearDespesas: m.prevYearDespesas,
      yoyReceitasPct: m.yoyReceitasPct,
      yoyDespesasPct: m.yoyDespesasPct,
    }));
  }, [viewMode, summary]);

  const activeDatum = useMemo(() => {
    const targetKey = hoveredKey ?? pinnedKey;
    if (!targetKey) return null;
    return chartData.find((d) => d.key === targetKey) ?? null;
  }, [chartData, hoveredKey, pinnedKey]);

  const pinnedDatum = useMemo(
    () => (pinnedKey ? chartData.find((d) => d.key === pinnedKey) ?? null : null),
    [chartData, pinnedKey],
  );

  useEffect(() => {
    setHoveredKey(null);
    setPinnedKey(null);
    setTooltipPos(null);
  }, [viewMode, selectedYear, basis]);

  const pinnedKeyRef = useRef<string | null>(null);
  pinnedKeyRef.current = pinnedKey;

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const width = containerWidth;
    const height = width < 560 ? 270 : 310;
    const margin = {
      top: 20,
      right: 18,
      bottom: 34,
      left: width < 520 ? 54 : 68,
    };
    const innerW = Math.max(120, width - margin.left - margin.right);
    const innerH = Math.max(100, height - margin.top - margin.bottom);

    const activeBarKeys: Array<'receitas' | 'despesas'> = [];
    if (showReceitas) activeBarKeys.push('receitas');
    if (showDespesas) activeBarKeys.push('despesas');

    const valuesToScale: number[] = [0];
    chartData.forEach((d) => {
      if (showReceitas) valuesToScale.push(d.receitas);
      if (showDespesas) valuesToScale.push(d.despesas);
      if (showSaldoLine) valuesToScale.push(d.saldo);
    });

    const minVal = Math.min(0, d3.min(valuesToScale) ?? 0);
    const rawMax = Math.max(100, d3.max(valuesToScale) ?? 100);
    const padTop = rawMax * 0.12;
    const padBottom = minVal < 0 ? Math.abs(minVal) * 0.12 : 0;

    const x0 = d3
      .scaleBand<string>()
      .domain(chartData.map((d) => d.key))
      .range([0, innerW])
      .paddingInner(chartData.length <= 4 ? 0.3 : 0.24)
      .paddingOuter(chartData.length === 1 ? 0.34 : chartData.length <= 3 ? 0.22 : 0.14);

    const x1 = d3
      .scaleBand<'receitas' | 'despesas'>()
      .domain(activeBarKeys)
      .range([0, x0.bandwidth()])
      .padding(chartData.length <= 2 ? 0.22 : 0.14);

    const y = d3
      .scaleLinear()
      .domain([minVal - padBottom, rawMax + padTop])
      .nice(5)
      .range([innerH, 0]);

    const yZero = y(0);
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const fadeDuration = reduceMotion ? 0 : 280;
    const barDuration = reduceMotion ? 0 : 540;
    const lineDuration = reduceMotion ? 0 : 620;
    const hoverDuration = reduceMotion ? 0 : 160;

    const svg = d3
      .select(svgEl)
      .attr('viewBox', `0 0 ${width} ${height}`)
      .attr('width', '100%')
      .attr('height', height);

    svg.selectAll('*').interrupt();
    svg.selectAll('*').remove();

    const g = svg
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`)
      .attr('opacity', reduceMotion ? 1 : 0);

    g.transition('chart-fade')
      .duration(fadeDuration)
      .ease(d3.easeCubicOut)
      .attr('opacity', 1);

    // Subtle horizontal gridlines with smooth fade-in
    const yTicks = y.ticks(5);
    const gridLines = g
      .append('g')
      .attr('class', 'd3-grid')
      .selectAll('line')
      .data(yTicks)
      .join('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => y(d))
      .attr('y2', (d) => y(d))
      .attr('stroke', 'currentColor')
      .attr('stroke-opacity', reduceMotion ? (d) => (d === 0 ? 0.28 : 0.12) : 0)
      .attr('stroke-dasharray', (d) => (d === 0 ? 'none' : '3 3'));

    if (!reduceMotion) {
      gridLines
        .transition('grid-fade')
        .duration(fadeDuration)
        .ease(d3.easeCubicOut)
        .attr('stroke-opacity', (d) => (d === 0 ? 0.28 : 0.12));
    }

    // Y Axis
    const yAxisGroup = g
      .append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickSize(0)
          .tickPadding(8)
          .tickFormat((d) => formatCompactAxis(Number(d))),
      );
    yAxisGroup.select('.domain').remove();
    yAxisGroup
      .selectAll('text')
      .attr('fill', 'currentColor')
      .attr('opacity', reduceMotion ? 0.72 : 0)
      .style('font-size', '11px')
      .style('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace');
    if (!reduceMotion) {
      yAxisGroup
        .selectAll('text')
        .transition('axis-fade')
        .duration(fadeDuration)
        .ease(d3.easeCubicOut)
        .attr('opacity', 0.72);
    }

    // X Axis
    const xAxisGroup = g
      .append('g')
      .attr('transform', `translate(0,${innerH})`)
      .call(
        d3
          .axisBottom(x0)
          .tickSize(0)
          .tickPadding(10)
          .tickFormat((key) => chartData.find((d) => d.key === key)?.label ?? key),
      );
    xAxisGroup.select('.domain').remove();
    xAxisGroup
      .selectAll('text')
      .attr('fill', 'currentColor')
      .attr('opacity', reduceMotion ? 0.85 : 0)
      .style('font-size', '11.5px')
      .style('font-weight', '600');
    if (!reduceMotion) {
      xAxisGroup
        .selectAll('text')
        .transition('axis-fade')
        .duration(fadeDuration)
        .ease(d3.easeCubicOut)
        .attr('opacity', 0.85);
    }

    // Period column groups
    const groups = g
      .selectAll<SVGGElement, ChartDatum>('g.period-group')
      .data(chartData, (d) => d.key)
      .join('g')
      .attr('class', 'period-group')
      .attr('transform', (d) => `translate(${x0(d.key) ?? 0},0)`)
      .attr('opacity', 1)
      .attr('tabindex', 0)
      .attr('role', 'button')
      .attr('aria-label', (d) =>
        `${d.fullLabel}: Receitas ${brl(d.receitas)}, Despesas ${brl(d.despesas)}, Saldo ${brl(d.saldo)}`,
      )
      .style('cursor', 'pointer')
      .style('outline', 'none');

    // Hover highlight backdrop column
    groups
      .append('rect')
      .attr('class', 'period-hit')
      .attr('x', -4)
      .attr('y', 0)
      .attr('width', x0.bandwidth() + 8)
      .attr('height', innerH)
      .attr('rx', 6)
      .attr('fill', 'currentColor')
      .attr('fill-opacity', (d) => (pinnedKeyRef.current === d.key ? 0.07 : 0));

    // Bars (Receitas & Despesas) with staggered D3 fade-in + height growth
    const barColors: Record<'receitas' | 'despesas', string> = {
      receitas: '#0E7A4F',
      despesas: '#B03A2E',
    };

    groups.each(function (datum, groupIndex) {
      const groupSel = d3.select(this);
      const barsData = activeBarKeys.map((k) => ({
        key: k,
        value: datum[k],
      }));

      const barW = Math.min(38, Math.max(6, x1.bandwidth()));
      const offsetX = (x1.bandwidth() - barW) / 2;

      const rects = groupSel
        .selectAll<SVGRectElement, { key: 'receitas' | 'despesas'; value: number }>('rect.d3-bar')
        .data(barsData, (b) => b.key)
        .join('rect')
        .attr('class', (b) => `d3-bar d3-bar-${b.key}`)
        .attr('x', (b) => (x1(b.key) ?? 0) + offsetX)
        .attr('width', barW)
        .attr('rx', 4)
        .attr('fill', (b) => barColors[b.key])
        .attr('opacity', reduceMotion ? 1 : 0)
        .attr('y', yZero)
        .attr('height', 0);

      rects
        .transition('enter')
        .delay((_b, barIndex) =>
          reduceMotion ? 0 : Math.min(groupIndex * 28 + barIndex * 45, 340),
        )
        .duration(barDuration)
        .ease(d3.easeCubicOut)
        .attr('opacity', 1)
        .attr('y', (b) => (b.value >= 0 ? y(b.value) : yZero))
        .attr('height', (b) => Math.max(b.value > 0 ? 2 : 0, Math.abs(yZero - y(b.value))));
    });

    // Optional Saldo net trend line & staggered nodes
    if (showSaldoLine && chartData.length >= 2) {
      const lineGenerator = d3
        .line<ChartDatum>()
        .x((d) => (x0(d.key) ?? 0) + x0.bandwidth() / 2)
        .y((d) => y(d.saldo))
        .curve(d3.curveMonotoneX);

      const linePath = g
        .append('path')
        .datum(chartData)
        .attr('fill', 'none')
        .attr('stroke', '#C9A23A')
        .attr('stroke-width', 2.25)
        .attr('opacity', reduceMotion ? 1 : 0)
        .attr('d', lineGenerator);

      const pathNode = linePath.node();
      if (pathNode && lineDuration > 0) {
        const totalLength = pathNode.getTotalLength();
        linePath
          .attr('stroke-dasharray', `${totalLength} ${totalLength}`)
          .attr('stroke-dashoffset', totalLength)
          .transition('line-enter')
          .delay(110)
          .duration(lineDuration)
          .ease(d3.easeCubicOut)
          .attr('opacity', 1)
          .attr('stroke-dashoffset', 0)
          .on('end', () => {
            linePath.attr('stroke-dasharray', null);
          });
      }

      const nodes = g
        .selectAll<SVGCircleElement, ChartDatum>('circle.saldo-node')
        .data(chartData, (d) => d.key)
        .join('circle')
        .attr('class', 'saldo-node')
        .attr('cx', (d) => (x0(d.key) ?? 0) + x0.bandwidth() / 2)
        .attr('cy', (d) => y(d.saldo))
        .attr('r', reduceMotion ? 4 : 0)
        .attr('opacity', reduceMotion ? 1 : 0)
        .attr('fill', '#C9A23A')
        .attr('stroke', '#FFFFFF')
        .attr('stroke-width', 1.5)
        .style('pointer-events', 'none');

      if (!reduceMotion) {
        nodes
          .transition('node-enter')
          .delay((_d, idx) => 160 + Math.min(idx * 28, 320))
          .duration(340)
          .ease(d3.easeBackOut.overshoot(1.4))
          .attr('r', 4)
          .attr('opacity', 1);
      }
    }

    // Wire smooth hover/focus transitions (uses dedicated 'hover' transition name so entrance isn't disrupted)
    const updateHighlight = (targetKey: string | null) => {
      groups
        .select<SVGRectElement>('rect.period-hit')
        .transition('hover')
        .duration(hoverDuration)
        .ease(d3.easeCubicOut)
        .attr('fill-opacity', (d) => {
          if (d.key === targetKey) return 0.08;
          if (d.key === pinnedKeyRef.current) return 0.07;
          return 0;
        });

      groups
        .transition('hover')
        .duration(hoverDuration)
        .ease(d3.easeCubicOut)
        .attr('opacity', (d) => (!targetKey || d.key === targetKey ? 1 : 0.42));
    };

    const computeTooltipCoords = (datum: ChartDatum) => {
      const centerX = margin.left + (x0(datum.key) ?? 0) + x0.bandwidth() / 2;
      const topBarY = margin.top + y(Math.max(datum.receitas, datum.despesas, datum.saldo, 0));
      return { x: centerX, y: Math.max(12, topBarY - 8) };
    };

    groups
      .on('mouseenter', (_event, d) => {
        setHoveredKey(d.key);
        setTooltipPos(computeTooltipCoords(d));
        updateHighlight(d.key);
      })
      .on('mouseleave', () => {
        setHoveredKey(null);
        setTooltipPos(null);
        updateHighlight(null);
      })
      .on('focus', (_event, d) => {
        setHoveredKey(d.key);
        setTooltipPos(computeTooltipCoords(d));
        updateHighlight(d.key);
      })
      .on('blur', () => {
        setHoveredKey(null);
        setTooltipPos(null);
        updateHighlight(null);
      })
      .on('click', (_event, d) => {
        setPinnedKey((prev) => (prev === d.key ? null : d.key));
      })
      .on('keydown', (event: KeyboardEvent, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setPinnedKey((prev) => (prev === d.key ? null : d.key));
        }
      });

    return () => {
      svg.selectAll('*').interrupt();
    };
  }, [
    chartData,
    containerWidth,
    showReceitas,
    showDespesas,
    showSaldoLine,
  ]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    d3.select(svgEl)
      .selectAll<SVGGElement, ChartDatum>('g.period-group')
      .select<SVGRectElement>('rect.period-hit')
      .transition('hover')
      .duration(reduceMotion ? 0 : 160)
      .ease(d3.easeCubicOut)
      .attr('fill-opacity', (d) => {
        if (d.key === hoveredKey) return 0.08;
        if (d.key === pinnedKey) return 0.07;
        return 0;
      });
  }, [hoveredKey, pinnedKey]);

  const yoyRecStr = formatSignedPct(summary.yoyReceitaPct);
  const yoyDespStr = formatSignedPct(summary.yoyDespesaPct);

  return (
    <section
      aria-label="Comparação anual de receitas e despesas"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 sm:p-5 space-y-4"
    >
      {/* Header & Managerial Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
            Comparação anual — Receitas × Despesas
          </h3>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
            {viewMode === 'mensal'
              ? `Visão dos 12 meses de ${summary.selectedYear} (${basis === 'realizado' ? 'baixas realizadas no caixa' : 'vencimentos previstos'}) · passe o cursor ou clique em um mês para detalhar`
              : `Evolução consolidada entre anos (${basis === 'realizado' ? 'baixas realizadas' : 'vencimentos previstos'}) · clique em um ano para fixar o comparativo`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <div
            role="group"
            aria-label="Modo de comparação anual"
            className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => setViewMode('mensal')}
              aria-pressed={viewMode === 'mensal'}
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                viewMode === 'mensal'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Jan–Dez ({summary.selectedYear})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('entre_anos')}
              aria-pressed={viewMode === 'entre_anos'}
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                viewMode === 'entre_anos'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Entre anos ({summary.yearlyPoints.length})
            </button>
          </div>

          {viewMode === 'mensal' && (
            <select
              aria-label="Ano de comparação"
              value={summary.selectedYear}
              onChange={(e) => onChangeYear(Number(e.target.value))}
              className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              {summary.availableYears.map((y) => (
                <option key={y} value={y}>
                  Ano {y}
                </option>
              ))}
            </select>
          )}

          <div
            role="group"
            aria-label="Base de apuração anual"
            className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => onChangeBasis('realizado')}
              aria-pressed={basis === 'realizado'}
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                basis === 'realizado'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Realizado
            </button>
            <button
              type="button"
              onClick={() => onChangeBasis('previsto')}
              aria-pressed={basis === 'previsto'}
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer ${
                basis === 'previsto'
                  ? 'bg-white dark:bg-[#111F36] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              Previsto
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Series Filter Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setShowReceitas((v) => !v)}
            aria-pressed={showReceitas}
            className={`inline-flex items-center gap-1.5 font-semibold cursor-pointer transition ${
              showReceitas
                ? 'text-[#0B1F40] dark:text-[#F1F3F8]'
                : 'text-[#4B5A73]/50 dark:text-[#B3BFD3]/40 line-through'
            }`}
          >
            <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#0E7A4F]" />
            Receitas
          </button>

          <button
            type="button"
            onClick={() => setShowDespesas((v) => !v)}
            aria-pressed={showDespesas}
            className={`inline-flex items-center gap-1.5 font-semibold cursor-pointer transition ${
              showDespesas
                ? 'text-[#0B1F40] dark:text-[#F1F3F8]'
                : 'text-[#4B5A73]/50 dark:text-[#B3BFD3]/40 line-through'
            }`}
          >
            <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#B03A2E]" />
            Despesas
          </button>

          <button
            type="button"
            onClick={() => setShowSaldoLine((v) => !v)}
            aria-pressed={showSaldoLine}
            className={`inline-flex items-center gap-1.5 font-semibold cursor-pointer transition ${
              showSaldoLine
                ? 'text-[#0B1F40] dark:text-[#F1F3F8]'
                : 'text-[#4B5A73]/50 dark:text-[#B3BFD3]/40 line-through'
            }`}
          >
            <span className="inline-block h-0.5 w-3.5 bg-[#C9A23A]" />
            Saldo líquido
          </button>
        </div>

        {pinnedDatum && (
          <div className="flex items-center gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            <span>
              Fixado: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{pinnedDatum.fullLabel}</strong>
            </span>
            <button
              type="button"
              onClick={() => setPinnedKey(null)}
              className="font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
            >
              Limpar seleção
            </button>
          </div>
        )}
      </div>

      {/* D3 SVG Canvas + Floating Tooltip */}
      <div ref={containerRef} className="relative w-full text-[#0B1F40] dark:text-[#E2E8F0]">
        <svg
          ref={svgRef}
          role="img"
          aria-label={`Gráfico de barras D3.js: Comparação anual de receitas e despesas (${summary.selectedYear})`}
          className="w-full block select-none overflow-visible"
        />

        {activeDatum && tooltipPos && hoveredKey && (() => {
          const nearTop = tooltipPos.y < 120;
          const onRightHalf = tooltipPos.x > containerWidth * 0.52;
          const styleObj = nearTop
            ? {
                left: `${
                  onRightHalf
                    ? Math.max(72, tooltipPos.x - 245)
                    : Math.min(Math.max(72, containerWidth - 225), tooltipPos.x + 28)
                }px`,
                top: `${Math.max(12, Math.min(110, tooltipPos.y + 8))}px`,
                transform: 'translate(0, 0)',
              }
            : {
                left: `${Math.min(Math.max(tooltipPos.x, 115), Math.max(125, containerWidth - 115))}px`,
                top: `${tooltipPos.y}px`,
                transform: 'translate(-50%, -100%)',
              };
          return (
            <div
              role="status"
              style={styleObj}
              className="pointer-events-none absolute z-20 min-w-[215px] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white/95 dark:bg-[#0A1424]/95 backdrop-blur-xs px-3 py-2.5 shadow-lg text-xs"
            >
            <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] border-b border-[#E0E4EC] dark:border-[#22314D] pb-1 mb-1.5 flex items-center justify-between gap-2">
              <span>{activeDatum.fullLabel}</span>
              {activeDatum.margemPct !== null && (
                <span className="font-mono-num tabular-nums text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Margem {String(activeDatum.margemPct).replace('.', ',')}%
                </span>
              )}
            </div>

            <div className="space-y-1 font-mono-num tabular-nums">
              <div className="flex items-center justify-between gap-4">
                <span className="font-sans text-[#4B5A73] dark:text-[#B3BFD3]">Receitas</span>
                <span className="font-bold text-[#0E7A4F] dark:text-[#34D399]">
                  {brl(activeDatum.receitas)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="font-sans text-[#4B5A73] dark:text-[#B3BFD3]">Despesas</span>
                <span className="font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                  {brl(activeDatum.despesas)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#E0E4EC] dark:border-[#22314D]">
                <span className="font-sans font-bold text-[#0B1F40] dark:text-[#F1F3F8]">Saldo</span>
                <span
                  className={`font-extrabold ${
                    activeDatum.saldo >= 0
                      ? 'text-[#0E7A4F] dark:text-[#34D399]'
                      : 'text-[#B03A2E] dark:text-[#F07B6E]'
                  }`}
                >
                  {brl(activeDatum.saldo)}
                </span>
              </div>
            </div>

            {viewMode === 'mensal' &&
              (activeDatum.prevYearReceitas || activeDatum.prevYearDespesas) ? (
                <div className="mt-1.5 pt-1 border-t border-[#E0E4EC] dark:border-[#22314D] text-[10px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num tabular-nums">
                  vs {summary.selectedYear - 1}: Rec.{' '}
                  {formatSignedPct(activeDatum.yoyReceitasPct) ?? '—'} · Desp.{' '}
                  {formatSignedPct(activeDatum.yoyDespesasPct) ?? '—'}
                </div>
              ) : null}
            </div>
          );
        })()}
      </div>

      {/* Pinned Period Detail Banner (if user clicked a bar group) */}
      {pinnedDatum && (
        <div className="border-t border-[#E0E4EC] dark:border-[#22314D] pt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Detalhamento — {pinnedDatum.fullLabel}
            </span>
            <span className="text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num tabular-nums">
              Receitas: <strong className="text-[#0E7A4F] dark:text-[#34D399]">{brl(pinnedDatum.receitas)}</strong>
              {' · '}
              Despesas: <strong className="text-[#B03A2E] dark:text-[#F07B6E]">{brl(pinnedDatum.despesas)}</strong>
              {' · '}
              Resultado:{' '}
              <strong
                className={
                  pinnedDatum.saldo >= 0
                    ? 'text-[#0E7A4F] dark:text-[#34D399]'
                    : 'text-[#B03A2E] dark:text-[#F07B6E]'
                }
              >
                {brl(pinnedDatum.saldo)}
              </strong>
            </span>
          </div>
          {viewMode === 'mensal' && (
            <span className="text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num tabular-nums">
              Média anual/mês: Rec. {brl(summary.avgMonthlyReceitas)} · Desp.{' '}
              {brl(summary.avgMonthlyDespesas)}
            </span>
          )}
        </div>
      )}

      {/* Managerial Summary Footer Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#E0E4EC] dark:border-[#22314D] text-xs">
        <div>
          <div className="text-[#4B5A73] dark:text-[#B3BFD3]">Receitas ({summary.selectedYear})</div>
          <div className="mt-0.5 text-base font-extrabold font-mono-num tabular-nums text-[#0E7A4F] dark:text-[#34D399]">
            {brl(summary.totalReceitas)}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num tabular-nums">
            Média {brl(summary.avgMonthlyReceitas)}/mês
            {yoyRecStr ? ` · ${yoyRecStr} vs ${summary.selectedYear - 1}` : ''}
          </div>
        </div>

        <div>
          <div className="text-[#4B5A73] dark:text-[#B3BFD3]">Despesas ({summary.selectedYear})</div>
          <div className="mt-0.5 text-base font-extrabold font-mono-num tabular-nums text-[#B03A2E] dark:text-[#F07B6E]">
            {brl(summary.totalDespesas)}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num tabular-nums">
            Média {brl(summary.avgMonthlyDespesas)}/mês
            {yoyDespStr ? ` · ${yoyDespStr} vs ${summary.selectedYear - 1}` : ''}
          </div>
        </div>

        <div>
          <div className="text-[#4B5A73] dark:text-[#B3BFD3]">Resultado líquido anual</div>
          <div
            className={`mt-0.5 text-base font-extrabold font-mono-num tabular-nums ${
              summary.saldoAnual >= 0
                ? 'text-[#0B1F40] dark:text-[#F1F3F8]'
                : 'text-[#B03A2E] dark:text-[#F07B6E]'
            }`}
          >
            {brl(summary.saldoAnual)}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num tabular-nums">
            Margem líquida:{' '}
            {summary.margemPct !== null ? `${String(summary.margemPct).replace('.', ',')}%` : '—'}
          </div>
        </div>

        <div>
          <div className="text-[#4B5A73] dark:text-[#B3BFD3]">Destaques do exercício</div>
          <div className="mt-0.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] font-mono-num tabular-nums">
            {summary.bestMonth
              ? `Melhor: ${summary.bestMonth.shortLabel} (${brl(summary.bestMonth.saldo)})`
              : 'Sem movimentação no ano'}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num tabular-nums">
            {summary.worstMonth
              ? `Menor saldo: ${summary.worstMonth.shortLabel} (${brl(summary.worstMonth.saldo)})`
              : '—'}
          </div>
        </div>
      </div>
    </section>
  );
}
