import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download, Info, TrendingDown, TrendingUp } from 'lucide-react';
import {
  AnnualBasis,
  ProfitabilityComparisonReport,
  ProfitabilityGroupBy,
  ProfitabilityRow,
} from '../utils/reports';
import { brl, formatDate } from '../utils/format';

interface ProfitabilityComparisonChartProps {
  report: ProfitabilityComparisonReport;
  groupBy: ProfitabilityGroupBy;
  basis: AnnualBasis;
  allocateOverhead: boolean;
  onChangeGroupBy: (next: ProfitabilityGroupBy) => void;
  onChangeBasis: (next: AnnualBasis) => void;
  onToggleAllocateOverhead: (next: boolean) => void;
  onExportCsv: () => void;
}

interface TooltipPayloadItem {
  payload?: ProfitabilityRow;
}

interface ProfitabilityTooltipProps {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  allocateOverhead: boolean;
}

const MAX_DEFAULT_BARS = 8;

const formatCompactCurrency = (value: number): string => {
  if (value === 0) return 'R$ 0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const rounded = Math.round((abs / 1_000_000) * 10) / 10;
    const formatted = Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(1).replace('.', ',');
    return `${sign}R$ ${formatted}M`;
  }
  if (abs >= 1000) {
    const rounded = Math.round((abs / 1000) * 10) / 10;
    const formatted = Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(1).replace('.', ',');
    return `${sign}R$ ${formatted}k`;
  }
  return `${sign}R$ ${Math.round(abs)}`;
};

const formatPercent = (value: number | null): string => {
  if (value === null) return '—';
  return `${value.toFixed(1).replace('.', ',')}%`;
};

const formatTickLabel = (value: string, maxChars: number): string => {
  const clean = String(value || '').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
};

function ProfitabilityTooltip({
  active,
  payload,
  allocateOverhead,
}: ProfitabilityTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3.5 py-2.5 shadow-lg text-xs space-y-1.5 min-w-[220px] max-w-[290px]">
      <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] border-b border-[#E0E4EC] dark:border-[#22314D] pb-1.5 leading-snug">
        {row.label}
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#0E7A4F]" />
          Receita
        </span>
        <span className="font-bold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
          {brl(row.receita)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#B03A2E]" />
          {allocateOverhead ? 'Custos + rateio' : 'Custos diretos'}
        </span>
        <span className="font-bold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
          {brl(row.custosTotais)}
        </span>
      </div>

      {(row.custosDiretos > 0 || row.rateioDespesas > 0) && (
        <div className="pl-3.5 space-y-0.5 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
          <div className="flex items-center justify-between gap-3">
            <span>Custos diretos</span>
            <span className="font-mono-num">{brl(row.custosDiretos)}</span>
          </div>
          {allocateOverhead && (
            <div className="flex items-center justify-between gap-3">
              <span>Rateio geral</span>
              <span className="font-mono-num">{brl(row.rateioDespesas)}</span>
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-[#E0E4EC] dark:border-[#22314D]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: row.lucro < 0 ? '#DC2626' : '#C9A23A' }}
          />
          Lucro líquido
        </span>
        <span
          className={`font-extrabold font-mono-num ${
            row.lucro < 0
              ? 'text-[#B03A2E] dark:text-[#F07B6E]'
              : 'text-[#0E7A4F] dark:text-[#4CC38A]'
          }`}
        >
          {brl(row.lucro)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
        <span>Margem líquida</span>
        <span className="font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
          {formatPercent(row.margemPct)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
        <span>Participação na receita</span>
        <span className="font-mono-num">{formatPercent(row.participacaoReceitaPct)}</span>
      </div>
    </div>
  );
}

export function ProfitabilityComparisonChart({
  report,
  groupBy,
  basis,
  allocateOverhead,
  onChangeGroupBy,
  onChangeBasis,
  onToggleAllocateOverhead,
  onExportCsv,
}: ProfitabilityComparisonChartProps) {
  const [showAllBars, setShowAllBars] = useState(false);
  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(800);

  useEffect(() => {
    const node = chartContainerRef.current;
    if (!node) return;
    const updateWidth = () => {
      const w = node.getBoundingClientRect().width;
      if (w > 0) setChartWidth(w);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, [report.rows.length]);

  const visibleChartRows = useMemo(() => {
    if (showAllBars || report.rows.length <= MAX_DEFAULT_BARS) {
      return report.rows;
    }
    return report.rows.slice(0, MAX_DEFAULT_BARS);
  }, [report.rows, showAllBars]);

  const isCompactChart = chartWidth < 600;
  const shouldAngleAxis = isCompactChart || visibleChartRows.length > 5;
  const maxTickChars = isCompactChart ? 13 : 18;

  const entityLabel = groupBy === 'cliente' ? 'Cliente' : 'Tipo de contrato';
  const entityLabelPlural = groupBy === 'cliente' ? 'clientes' : 'tipos de contrato';
  const basisLabel = basis === 'realizado' ? 'Realizado no período' : 'Previsto por vencimento';

  const hasNegativeLucro = visibleChartRows.some((r) => r.lucro < 0);

  return (
    <section
      aria-labelledby="profitability-comparison-heading"
      data-testid="profitability-comparison-section"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-4"
    >
      {/* Header & Interactive Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#C9A23A] shrink-0" aria-hidden="true" />
            <h3
              id="profitability-comparison-heading"
              className="text-sm font-extrabold tracking-tight text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              Comparativo de lucratividade
            </h3>
          </div>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Receita, custos e lucro líquido por{' '}
            <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{entityLabel.toLowerCase()}</strong> ·{' '}
            {basisLabel} ({formatDate(report.lo)} a {formatDate(report.hi)})
          </p>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 xl:shrink-0 print:hidden">
          <div
            role="group"
            aria-label="Agrupamento da lucratividade"
            className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-0.5"
          >
            <button
              type="button"
              aria-pressed={groupBy === 'cliente'}
              onClick={() => onChangeGroupBy('cliente')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                groupBy === 'cliente'
                  ? 'bg-white dark:bg-[#0B1F40] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              Por cliente
            </button>
            <button
              type="button"
              aria-pressed={groupBy === 'contrato'}
              onClick={() => onChangeGroupBy('contrato')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                groupBy === 'contrato'
                  ? 'bg-white dark:bg-[#0B1F40] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              Por tipo de contrato
            </button>
          </div>

          <div
            role="group"
            aria-label="Base de cálculo da lucratividade"
            className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] p-0.5"
          >
            <button
              type="button"
              aria-pressed={basis === 'realizado'}
              onClick={() => onChangeBasis('realizado')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                basis === 'realizado'
                  ? 'bg-white dark:bg-[#0B1F40] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              Realizado
            </button>
            <button
              type="button"
              aria-pressed={basis === 'previsto'}
              onClick={() => onChangeBasis('previsto')}
              className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                basis === 'previsto'
                  ? 'bg-white dark:bg-[#0B1F40] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              Previsto
            </button>
          </div>

          <button
            type="button"
            onClick={onExportCsv}
            disabled={report.rows.length === 0}
            aria-label="Exportar comparativo de lucratividade em CSV"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#17263F] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#1E3152] transition cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            CSV
          </button>
        </div>
      </div>

      {/* Allocation Switch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E0E4EC]/80 dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D1A2E] px-3 py-2 text-xs">
        <label className="inline-flex items-center gap-2 cursor-pointer select-none font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
          <input
            type="checkbox"
            checked={allocateOverhead}
            onChange={(e) => onToggleAllocateOverhead(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
          />
          Ratear despesas gerais do escritório proporcionalmente à receita
        </label>

        <span className="inline-flex items-center gap-1 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
          <Info className="h-3.5 w-3.5 shrink-0 text-[#C9A23A]" aria-hidden="true" />
          {allocateOverhead
            ? `Despesas gerais no período: ${brl(report.totalDespesasGerais)} (rateio aplicado: ${brl(report.totalRateioAplicado)})`
            : report.totalDespesasGerais > 0
              ? `Exibindo apenas custos diretos · ${brl(report.totalDespesasGerais)} em despesas gerais não rateadas`
              : 'Exibindo custos diretos vinculados a clientes/contratos'}
        </span>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D1A2E] p-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
            Lucro líquido consolidado
          </div>
          <div
            className={`mt-1 text-lg font-extrabold font-mono-num ${
              report.totalLucro < 0
                ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                : 'text-[#0E7A4F] dark:text-[#4CC38A]'
            }`}
          >
            {brl(report.totalLucro)}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
            Margem geral: <strong className="font-mono-num">{formatPercent(report.margemGeralPct)}</strong>
          </div>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D1A2E] p-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
            Receita × Custos totais
          </div>
          <div className="mt-1 text-lg font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
            {brl(report.totalReceita)}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
            Custos: <strong className="font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">{brl(report.totalCustos)}</strong> ·{' '}
            {report.rows.length} {report.rows.length === 1 ? entityLabel.toLowerCase() : entityLabelPlural}
          </div>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D1A2E] p-3">
          <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#0E7A4F] dark:text-[#4CC38A]">
            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            Maior lucratividade
          </div>
          <div
            className="mt-1 text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate"
            title={report.topProfitable?.label || '—'}
          >
            {report.topProfitable ? report.topProfitable.label : '—'}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5 font-mono-num">
            {report.topProfitable
              ? `${brl(report.topProfitable.lucro)} (${formatPercent(report.topProfitable.margemPct)})`
              : 'Sem dados no período'}
          </div>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D1A2E] p-3">
          <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-[#B86E00] dark:text-[#FBBF24]">
            <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
            Menor margem / atenção
          </div>
          <div
            className="mt-1 text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate"
            title={report.lowestMargin?.label || '—'}
          >
            {report.lowestMargin ? report.lowestMargin.label : '—'}
          </div>
          <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5 font-mono-num">
            {report.lowestMargin
              ? `${brl(report.lowestMargin.lucro)} (${formatPercent(report.lowestMargin.margemPct)})`
              : 'Sem dados no período'}
          </div>
        </div>
      </div>

      {/* Comparative Bar Chart */}
      {report.rows.length > 0 ? (
        <div className="space-y-3">
          <div
            ref={chartContainerRef}
            className="w-full h-[300px] min-w-0"
            role="img"
            aria-label={`Gráfico de barras comparativo de lucratividade por ${entityLabel.toLowerCase()}`}
            data-testid="profitability-bar-chart"
          >
            <ResponsiveContainer width="100%" height={300} minWidth={0}>
              <BarChart
                data={visibleChartRows}
                margin={{
                  top: 12,
                  right: isCompactChart ? 8 : 16,
                  left: isCompactChart ? 0 : 4,
                  bottom: shouldAngleAxis ? 24 : 12,
                }}
                barGap={isCompactChart ? 2 : 4}
                barCategoryGap={isCompactChart ? '18%' : '22%'}
              >
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  angle={shouldAngleAxis ? -26 : 0}
                  textAnchor={shouldAngleAxis ? 'end' : 'middle'}
                  height={shouldAngleAxis ? 64 : 34}
                  tickFormatter={(value: string) => formatTickLabel(value, maxTickChars)}
                  tick={{
                    fill: 'var(--chart-axis)',
                    fontSize: isCompactChart ? 10 : 11,
                    fontWeight: 600,
                  }}
                  dy={shouldAngleAxis ? 8 : 6}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={isCompactChart ? 54 : 68}
                  tickFormatter={formatCompactCurrency}
                  tick={{ fill: 'var(--chart-axis)', fontSize: isCompactChart ? 10 : 11 }}
                />
                <Tooltip
                  content={<ProfitabilityTooltip allocateOverhead={allocateOverhead} />}
                  cursor={{ fill: 'rgba(11, 31, 64, 0.06)' }}
                />
                {hasNegativeLucro && (
                  <ReferenceLine y={0} stroke="var(--chart-axis)" strokeOpacity={0.55} />
                )}
                <Bar
                  dataKey="receita"
                  name="Receita"
                  fill="#0E7A4F"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="custosTotais"
                  name={allocateOverhead ? 'Custos + rateio' : 'Custos diretos'}
                  fill="#B03A2E"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="lucro"
                  name="Lucro líquido"
                  fill="#C9A23A"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                >
                  {visibleChartRows.map((entry) => (
                    <Cell
                      key={entry.key}
                      fill={entry.lucro < 0 ? '#DC2626' : '#C9A23A'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Chart Legend & Optional Show-All Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D] text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#0E7A4F]" />
                Receita
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#B03A2E]" />
                {allocateOverhead ? 'Custos + rateio' : 'Custos diretos'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#C9A23A]" />
                Lucro líquido (positivo)
              </span>
              {hasNegativeLucro && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#DC2626]" />
                  Prejuízo
                </span>
              )}
            </div>

            {report.rows.length > MAX_DEFAULT_BARS && (
              <button
                type="button"
                onClick={() => setShowAllBars((prev) => !prev)}
                className="text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] hover:underline cursor-pointer"
              >
                {showAllBars
                  ? `Exibir top ${MAX_DEFAULT_BARS} no gráfico`
                  : `Exibir todos (${report.rows.length}) no gráfico`}
              </button>
            )}
          </div>

          {/* Detailed Comparative Table */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] overflow-x-auto">
            <table
              className="w-full text-sm border-collapse min-w-[700px]"
              data-testid="profitability-comparison-table"
            >
              <thead>
                <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                  <th className="px-3.5 py-2.5">{entityLabel}</th>
                  <th className="px-3.5 py-2.5 text-right">Contratos</th>
                  <th className="px-3.5 py-2.5 text-right">Receita</th>
                  <th className="px-3.5 py-2.5 text-right">Custos diretos</th>
                  <th className="px-3.5 py-2.5 text-right">Rateio geral</th>
                  <th className="px-3.5 py-2.5 text-right">Lucro líquido</th>
                  <th className="px-3.5 py-2.5 text-right">Margem</th>
                  <th className="px-3.5 py-2.5 text-right">Partic.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                {report.rows.map((row) => (
                  <tr
                    key={row.key}
                    className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40 transition-colors"
                  >
                    <td className="px-3.5 py-2.5 font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                      <div>{row.label}</div>
                      <div className="text-[11px] font-normal text-[#4B5A73] dark:text-[#B3BFD3]">
                        {row.entriesCount} lançamento(s)
                        {row.mrr > 0 ? ` · MRR ${brl(row.mrr)}` : ''}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num">
                      {row.contractsCount}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num text-[#0E7A4F] dark:text-[#4CC38A] font-semibold">
                      {brl(row.receita)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num">
                      {brl(row.custosDiretos)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                      {brl(row.rateioDespesas)}
                    </td>
                    <td
                      className={`px-3.5 py-2.5 text-right font-mono-num font-bold ${
                        row.lucro < 0
                          ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                          : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                      }`}
                    >
                      {brl(row.lucro)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num font-semibold">
                      {formatPercent(row.margemPct)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                      {formatPercent(row.participacaoReceitaPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9]/60 dark:bg-[#17263F]/60 font-bold">
                  <td className="px-3.5 py-2.5">Total consolidado</td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num">
                    {report.rows.reduce((sum, r) => sum + r.contractsCount, 0)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(report.totalReceita)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num">
                    {brl(report.totalCustosDiretos)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num">
                    {brl(report.totalRateioAplicado)}
                  </td>
                  <td
                    className={`px-3.5 py-2.5 text-right font-mono-num ${
                      report.totalLucro < 0
                        ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                        : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                    }`}
                  >
                    {brl(report.totalLucro)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num">
                    {formatPercent(report.margemGeralPct)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num">
                    {report.totalReceita > 0 ? '100,0%' : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
        <div
          className="rounded-xl border border-dashed border-[#E0E4EC] dark:border-[#22314D] p-8 text-center space-y-1.5"
          data-testid="profitability-empty-state"
        >
          <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Sem lançamentos financeiros para comparar no período selecionado.
          </p>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Ajuste o período, limpe os filtros acima ou alterne entre <strong>Realizado</strong> e{' '}
            <strong>Previsto</strong> para visualizar a lucratividade por {entityLabel.toLowerCase()}.
          </p>
        </div>
      )}
    </section>
  );
}
