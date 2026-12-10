import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ForecastCashFlowPoint, roundCurrency } from '../utils/finance';
import { brl } from '../utils/format';

interface CashFlowForecastBarChartProps {
  data: ForecastCashFlowPoint[];
  includeRecurring: boolean;
  ariaLabel?: string;
}

interface ForecastTooltipPayloadItem {
  dataKey?: string;
  value?: number;
  payload?: ForecastCashFlowPoint;
}

interface ForecastTooltipProps {
  active?: boolean;
  payload?: ForecastTooltipPayloadItem[];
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

function ForecastTooltip({ active, payload }: ForecastTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3.5 py-2.5 shadow-md text-xs space-y-1.5 min-w-[210px]">
      <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] border-b border-[#E0E4EC] dark:border-[#22314D] pb-1">
        Previsão · {point.label}
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span
            className="inline-block h-2 w-2 rounded-sm"
            style={{ backgroundColor: 'var(--chart-income)' }}
          />
          Entradas previstas
        </span>
        <span className="font-bold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
          {brl(point.entradas)}
        </span>
      </div>

      {point.receitasRecorrentes > 0 && (
        <div className="pl-3.5 space-y-0.5 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
          <div className="flex items-center justify-between gap-4">
            <span>Lançamentos</span>
            <span>{brl(point.receitasLancadas)}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span>Contratos ativos</span>
            <span>{brl(point.receitasRecorrentes)}</span>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span
            className="inline-block h-2 w-2 rounded-sm"
            style={{ backgroundColor: 'var(--chart-expense)' }}
          />
          Saídas previstas
        </span>
        <span className="font-bold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
          {brl(point.saidas)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#E0E4EC] dark:border-[#22314D]">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Saldo projetado</span>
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

export function CashFlowForecastBarChart({
  data,
  includeRecurring,
  ariaLabel = 'Gráfico de barras comparando entradas e saídas previstas para os próximos 6 meses',
}: CashFlowForecastBarChartProps) {
  const totalEntradas = roundCurrency(data.reduce((sum, item) => sum + item.entradas, 0));
  const totalSaidas = roundCurrency(data.reduce((sum, item) => sum + item.saidas, 0));
  const totalSaldo = roundCurrency(totalEntradas - totalSaidas);
  const totalRecorrente = roundCurrency(
    data.reduce((sum, item) => sum + item.receitasRecorrentes, 0),
  );
  const hasAnyValue = totalEntradas > 0 || totalSaidas > 0;

  return (
    <div className="space-y-4">
      {hasAnyValue ? (
        <div className="w-full h-[250px] min-w-0" role="img" aria-label={ariaLabel}>
          <ResponsiveContainer width="100%" height={250} minWidth={0}>
            <BarChart
              data={data}
              margin={{ top: 12, right: 16, left: 2, bottom: 4 }}
              barGap={6}
              barCategoryGap="24%"
            >
              <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 600 }}
                dy={6}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                width={66}
                tickFormatter={formatCompactAxis}
                tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
              />
              <Tooltip
                content={<ForecastTooltip />}
                cursor={{ fill: 'var(--chart-grid)', opacity: 0.35 }}
              />
              <Bar
                dataKey="entradas"
                name="Entradas previstas"
                fill="var(--chart-income)"
                radius={[6, 6, 0, 0]}
                maxBarSize={34}
                isAnimationActive={false}
              />
              <Bar
                dataKey="saidas"
                name="Saídas previstas"
                fill="var(--chart-expense)"
                radius={[6, 6, 0, 0]}
                maxBarSize={34}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="h-[220px] flex flex-col items-center justify-center text-center px-4 rounded-lg bg-[#F8FAFD] dark:bg-[#0D192D]/60 border border-dashed border-[#D8E0EC] dark:border-[#22314D]">
          <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Nenhuma entrada ou saída prevista nos próximos 6 meses
          </p>
          <p className="mt-1 text-xs text-[#4B5A73] dark:text-[#B3BFD3] max-w-md">
            Cadastre parcelas em Contas a Receber, Contas a Pagar ou planos mensais recorrentes para
            acompanhar a projeção financeira aqui.
          </p>
        </div>
      )}

      {/* Single-elevation inline summary footer separated by hairline border */}
      <div className="pt-3 border-t border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
              style={{ backgroundColor: 'var(--chart-income)' }}
              aria-hidden="true"
            />
            <span>Entradas (6m):</span>
            <strong className="font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
              {brl(totalEntradas)}
            </strong>
          </span>

          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
              style={{ backgroundColor: 'var(--chart-expense)' }}
              aria-hidden="true"
            />
            <span>Saídas (6m):</span>
            <strong className="font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
              {brl(totalSaidas)}
            </strong>
          </span>

          {includeRecurring && totalRecorrente > 0 && (
            <span className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
              Inclui {brl(totalRecorrente)} em contratos recorrentes ainda não faturados
            </span>
          )}
        </div>

        <div className="text-[#4B5A73] dark:text-[#B3BFD3]">
          Saldo projetado (6m):{' '}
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
