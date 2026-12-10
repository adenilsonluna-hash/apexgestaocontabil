import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CashFlowPoint, roundCurrency } from '../utils/finance';
import { brl } from '../utils/format';

interface CashFlowLineChartProps {
  data: CashFlowPoint[];
  ariaLabel?: string;
  summaryLabel?: string;
  periodTag?: string;
}

interface CustomTooltipPayloadItem {
  dataKey?: string;
  value?: number;
  payload?: CashFlowPoint;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}

const formatCompactAxis = (value: number): string => {
  if (value === 0) return 'R$ 0';
  if (Math.abs(value) >= 1000) {
    const rounded = Math.round((value / 1000) * 10) / 10;
    const formatted = Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(1).replace('.', ',');
    return `R$ ${formatted}k`;
  }
  return `R$ ${Math.round(value)}`;
};

function CashFlowTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2.5 shadow-md text-xs space-y-1.5 min-w-[180px]">
      <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] border-b border-[#E0E4EC] dark:border-[#22314D] pb-1">
        {point.label}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: 'var(--chart-income)' }}
          />
          Receitas
        </span>
        <span className="font-bold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
          {brl(point.receitas)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: 'var(--chart-expense)' }}
          />
          Despesas
        </span>
        <span className="font-bold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
          {brl(point.despesas)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#E0E4EC] dark:border-[#22314D]">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Saldo do mês</span>
        <span
          className={`font-extrabold font-mono-num ${
            point.saldo < 0
              ? 'text-[#B03A2E] dark:text-[#F07B6E]'
              : 'text-[#0E7A4F] dark:text-[#4CC38A]'
          }`}
        >
          {brl(point.saldo)}
        </span>
      </div>
    </div>
  );
}

export function CashFlowLineChart({
  data,
  ariaLabel = 'Evolução do fluxo de caixa nos últimos 6 meses',
  summaryLabel = 'Saldo (6m):',
  periodTag,
}: CashFlowLineChartProps) {
  const totalReceitas = roundCurrency(data.reduce((sum, item) => sum + item.receitas, 0));
  const totalDespesas = roundCurrency(data.reduce((sum, item) => sum + item.despesas, 0));
  const totalSaldo = roundCurrency(totalReceitas - totalDespesas);

  return (
    <div className="space-y-3">
      <div className="w-full h-[220px] min-w-0" role="img" aria-label={ariaLabel}>
        <ResponsiveContainer width="100%" height={220} minWidth={0}>
          <LineChart data={data} margin={{ top: 14, right: 18, left: 2, bottom: 4 }}>
            <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              padding={{ left: 8, right: 8 }}
              tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 500 }}
              dy={6}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={64}
              tickFormatter={formatCompactAxis}
              tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
            />
            <Tooltip
              content={<CashFlowTooltip />}
              cursor={{ stroke: 'var(--chart-grid)', strokeWidth: 1 }}
            />
            <Line
              type="monotone"
              dataKey="receitas"
              name="Receitas"
              stroke="var(--chart-income)"
              strokeWidth={2.5}
              dot={{ r: 3.5, strokeWidth: 2, fill: 'var(--chart-income)' }}
              activeDot={{ r: 5.5, strokeWidth: 0, fill: 'var(--chart-income)' }}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="despesas"
              name="Despesas"
              stroke="var(--chart-expense)"
              strokeWidth={2.5}
              dot={{ r: 3.5, strokeWidth: 2, fill: 'var(--chart-expense)' }}
              activeDot={{ r: 5.5, strokeWidth: 0, fill: 'var(--chart-expense)' }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="pt-2 border-t border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: 'var(--chart-income)' }}
            />
            {periodTag ? `Receitas (${periodTag}):` : 'Receitas:'}{' '}
            <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
              {brl(totalReceitas)}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: 'var(--chart-expense)' }}
            />
            {periodTag ? `Despesas (${periodTag}):` : 'Despesas:'}{' '}
            <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
              {brl(totalDespesas)}
            </strong>
          </span>
        </div>

        <div className="text-[#4B5A73] dark:text-[#B3BFD3]">
          {summaryLabel}{' '}
          <strong
            className={`font-mono-num ${
              totalSaldo < 0
                ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                : 'text-[#0E7A4F] dark:text-[#4CC38A]'
            }`}
          >
            {brl(totalSaldo)}
          </strong>
        </div>
      </div>
    </div>
  );
}
