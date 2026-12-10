import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Minus,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BookkeepingEntry, LedgerEntry } from '../types/apex';
import {
  buildCashFlowComparisonTrend,
  CashFlowComparisonPoint,
} from '../utils/cashFlowTrend';
import { brl } from '../utils/format';

interface CashFlowTrendMiniChartProps {
  bookkeepingEntries?: BookkeepingEntry[];
  ledgerEntries?: LedgerEntry[];
  clientId?: string | null;
  today: string;
  windowMonths?: 6 | 12;
  onWindowMonthsChange?: (next: 6 | 12) => void;
  onOpenCashFlow?: () => void;
}

interface MiniTooltipPayloadItem {
  payload?: CashFlowComparisonPoint;
}

function MiniTrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: MiniTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  return (
    <div className="rounded-xl border border-[#D8E1EE] dark:border-[#243756] bg-white dark:bg-[#0D1B33] px-3 py-2 shadow-md text-xs space-y-1 min-w-[164px]">
      <div className="font-extrabold text-[#0A1D3B] dark:text-[#F4F7FB] border-b border-[#E6ECF5] dark:border-[#1E2E4A] pb-1">
        {pt.label}
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[#475569] dark:text-[#9DB2CE]">
          <span className="h-2 w-2 rounded-full bg-[#0E7A54]" />
          Entrada
        </span>
        <span className="font-bold font-mono-num text-[#0E7A54] dark:text-[#34D399]">
          {brl(pt.entrada)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-[#475569] dark:text-[#9DB2CE]">
          <span className="h-2 w-2 rounded-full bg-[#C53030]" />
          Saída
        </span>
        <span className="font-bold font-mono-num text-[#B03A2E] dark:text-[#F87171]">
          {brl(pt.saida)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#E6ECF5] dark:border-[#1E2E4A]">
        <span className="text-[#475569] dark:text-[#9DB2CE]">Saldo</span>
        <span
          className={`font-extrabold font-mono-num ${
            pt.saldo < 0
              ? 'text-[#B03A2E] dark:text-[#F87171]'
              : 'text-[#0E7A54] dark:text-[#34D399]'
          }`}
        >
          {brl(pt.saldo)}
        </span>
      </div>
    </div>
  );
}

const formatMiniAxis = (value: number): string => {
  if (value === 0) return '0';
  if (Math.abs(value) >= 1000) {
    const k = Math.round((value / 1000) * 10) / 10;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace('.', ',')}k`;
  }
  return String(Math.round(value));
};

export function CashFlowTrendMiniChart({
  bookkeepingEntries,
  ledgerEntries,
  clientId,
  today,
  windowMonths: controlledWindowMonths,
  onWindowMonthsChange,
  onOpenCashFlow,
}: CashFlowTrendMiniChartProps) {
  const [internalWindowMonths, setInternalWindowMonths] = useState<6 | 12>(6);
  const windowMonths = controlledWindowMonths ?? internalWindowMonths;
  const setWindowMonths = (next: 6 | 12) => {
    setInternalWindowMonths(next);
    onWindowMonthsChange?.(next);
  };

  const summary = useMemo(
    () =>
      buildCashFlowComparisonTrend({
        bookkeepingEntries,
        ledgerEntries,
        clientId,
        today,
        monthsCount: windowMonths,
      }),
    [bookkeepingEntries, ledgerEntries, clientId, today, windowMonths],
  );

  const healthColorClass =
    summary.healthStatus === 'saudavel'
      ? 'text-[#0E7A54] dark:text-[#34D399]'
      : summary.healthStatus === 'atencao'
        ? 'text-[#B03A2E] dark:text-[#F87171]'
        : 'text-[#8A6310] dark:text-[#F0C85B]';

  const TrendIcon =
    summary.trendDirection === 'alta'
      ? ArrowUpRight
      : summary.trendDirection === 'queda'
        ? ArrowDownRight
        : Minus;

  return (
    <section
      data-testid="dashboard-cashflow-trend-mini"
      aria-label="Tendência do Fluxo de Caixa (Entrada vs Saída)"
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 space-y-3 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Fluxo de Caixa · Entrada vs. Saída
            </h3>
            <span className={`inline-flex items-center gap-0.5 text-[11px] font-extrabold ${healthColorClass}`}>
              <TrendIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {summary.healthLabel}
            </span>
          </div>
          <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
            {summary.source === 'livro_caixa'
              ? `Tendência dos últimos ${windowMonths} meses no Livro Caixa`
              : summary.source === 'financeiro'
                ? `Tendência dos últimos ${windowMonths} meses no financeiro`
                : `Comparativo dos últimos ${windowMonths} meses`}
          </p>
        </div>

        <div
          role="group"
          aria-label="Período do mini-gráfico de fluxo de caixa"
          className="inline-flex rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-[11px] shrink-0"
        >
          {([6, 12] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWindowMonths(w)}
              aria-pressed={windowMonths === w}
              className={`px-2 py-0.5 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                windowMonths === w
                  ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-2xs'
                  : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
              }`}
            >
              {w}m
            </button>
          ))}
        </div>
      </div>

      {/* Compact 3-Metric Readout */}
      <div className="grid grid-cols-3 gap-2 pt-0.5">
        <div className="rounded-xl bg-[#F4F9F7] dark:bg-[#0E2621]/75 border border-[#D8EEE5] dark:border-[#194036] px-2.5 py-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#3C6656] dark:text-[#8CD9BC]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0E7A54] shrink-0" />
            Entradas
          </div>
          <div className="mt-0.5 text-xs font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
            {brl(summary.totalEntradas)}
          </div>
        </div>

        <div className="rounded-xl bg-[#FDF5F5] dark:bg-[#2B171D]/70 border border-[#F3D8D8] dark:border-[#4D2530] px-2.5 py-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#8C3630] dark:text-[#F5A39D]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#C53030] shrink-0" />
            Saídas
          </div>
          <div className="mt-0.5 text-xs font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
            {brl(summary.totalSaidas)}
          </div>
        </div>

        <div className="rounded-xl bg-[#F4F7FC] dark:bg-[#11223E] border border-[#DCE5F2] dark:border-[#1E3458] px-2.5 py-1.5 min-w-0">
          <div className="text-[10.5px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
            Saldo ({summary.marginPct >= 0 ? `+${summary.marginPct}%` : `${summary.marginPct}%`})
          </div>
          <div
            className={`mt-0.5 text-xs font-extrabold font-mono-num truncate ${
              summary.netSaldo < 0
                ? 'text-[#B03A2E] dark:text-[#F87171]'
                : 'text-[#0E7A54] dark:text-[#34D399]'
            }`}
          >
            {brl(summary.netSaldo)}
          </div>
        </div>
      </div>

      {/* Comparative Mini Line Chart */}
      <div
        className="w-full h-[126px] min-w-0"
        role="img"
        aria-label={`Mini-gráfico comparativo de entradas e saídas do fluxo de caixa nos últimos ${windowMonths} meses`}
      >
        <ResponsiveContainer width="100%" height={126} minWidth={0}>
          <LineChart data={summary.points} margin={{ top: 8, right: 20, left: -12, bottom: 0 }}>
            <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              padding={{ left: 6, right: 8 }}
              interval={windowMonths === 12 ? 1 : 0}
              tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 500 }}
              dy={4}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={44}
              tickCount={3}
              tickFormatter={formatMiniAxis}
              tick={{ fill: 'var(--chart-axis)', fontSize: 10 }}
            />
            <Tooltip
              content={<MiniTrendTooltip />}
              cursor={{ stroke: 'var(--chart-grid)', strokeWidth: 1 }}
            />
            <Line
              type="monotone"
              dataKey="entrada"
              name="Entrada"
              stroke="#0E7A54"
              strokeWidth={2.25}
              dot={{ r: 2.5, strokeWidth: 1.5, fill: '#0E7A54' }}
              activeDot={{ r: 4.5, strokeWidth: 0, fill: '#0E7A54' }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="saida"
              name="Saída"
              stroke="#C53030"
              strokeWidth={2}
              strokeDasharray="4 2"
              dot={{ r: 2.5, strokeWidth: 1.5, fill: '#C53030' }}
              activeDot={{ r: 4.5, strokeWidth: 0, fill: '#C53030' }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="pt-2 border-t border-[#E3EAF4] dark:border-[#1B3050] flex items-center justify-between gap-2 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
        <span>{summary.trendLabel}</span>
        {onOpenCashFlow && (
          <button
            type="button"
            onClick={onOpenCashFlow}
            className="inline-flex items-center gap-1 font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap"
          >
            Fluxo de Caixa
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
