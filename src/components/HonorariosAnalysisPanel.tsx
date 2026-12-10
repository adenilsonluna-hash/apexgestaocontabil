import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AppState } from '../types/apex';
import {
  buildHonorariosAnalysisReport,
  buildHorizonMonths,
  HonorariosMonthRow,
  HonorariosPlanRow,
} from '../utils/extendedReports';
import { brl, formatDate } from '../utils/format';
import { KpiCard, StatusLabel } from './StatusBadge';

interface HonorariosAnalysisPanelProps {
  state: AppState;
  baseMonths: string[];
  personFilter: string;
  planFilter: string;
  methodFilter: string;
  today: string;
}

type HorizonMode = 'filtro' | '6m' | '12m' | 'ano_atual';
type ChartCompositionMode = 'total' | 'detalhado';

const formatCompactBrl = (value: number): string => {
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

interface MonthlyTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: HonorariosMonthRow }>;
}

function HonorariosMonthlyTooltip({ active, payload }: MonthlyTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] px-3.5 py-2.5 shadow-lg text-xs space-y-1.5 min-w-[235px]">
      <div className="font-extrabold text-[#0B1F40] dark:text-[#EDF4F8] border-b border-[#E0E4EC] dark:border-[#1E3B4F] pb-1 flex items-center justify-between gap-4">
        <span>{row.fullLabel}</span>
        <span className="text-[11px] font-semibold text-[#0D7B7B] dark:text-[#5EEAD4]">
          {row.activeContractsCount} contrato(s)
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span className="inline-block h-2 w-2 rounded-xs bg-[#0B4A6F]" />
          Projetado total
        </span>
        <span className="font-bold font-mono-num text-[#0B1F40] dark:text-[#EDF4F8]">
          {brl(row.projetadoTotal)}
        </span>
      </div>

      <div className="pl-3.5 space-y-0.5 text-[11px] text-[#4B5A73] dark:text-[#9AB2C4] font-mono-num">
        <div className="flex items-center justify-between gap-4">
          <span>Contratos / planos</span>
          <span>{brl(row.projetadoContratos)}</span>
        </div>
        {row.faturadoAvulso > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span>Serviços avulsos</span>
            <span>{brl(row.faturadoAvulso)}</span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
          <span className="inline-block h-2 w-2 rounded-xs bg-[#0E7A4F]" />
          Realizado (recebido)
        </span>
        <span className="font-bold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
          {brl(row.realizadoTotal)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#E0E4EC] dark:border-[#1E3B4F]">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Diferença (Gap)</span>
        <span
          className={`font-extrabold font-mono-num ${
            row.variacao < 0
              ? 'text-[#B03A2E] dark:text-[#F07B6E]'
              : 'text-[#0E7A4F] dark:text-[#4CC38A]'
          }`}
        >
          {row.variacao >= 0 ? '+' : ''}
          {brl(row.variacao)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Taxa de realização</span>
        <span className="font-extrabold font-mono-num text-[#B86E00] dark:text-[#FBBF24]">
          {row.taxaRealizacaoPct !== null
            ? `${row.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%`
            : '—'}
        </span>
      </div>
    </div>
  );
}

interface PlanTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: HonorariosPlanRow }>;
}

function HonorariosPlanTooltip({ active, payload }: PlanTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  return (
    <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] px-3.5 py-2.5 shadow-lg text-xs space-y-1.5 min-w-[220px]">
      <div className="font-extrabold text-[#0B1F40] dark:text-[#EDF4F8] border-b border-[#E0E4EC] dark:border-[#1E3B4F] pb-1">
        {row.planName}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Contratos ativos</span>
        <span className="font-bold font-mono-num">{row.activeContracts}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Projetado no período</span>
        <span className="font-bold font-mono-num">{brl(row.projetadoPeriodo)}</span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Realizado no período</span>
        <span className="font-bold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
          {brl(row.realizadoPeriodo)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#E0E4EC] dark:border-[#1E3B4F]">
        <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Aderência</span>
        <span className="font-extrabold font-mono-num text-[#0D7B7B] dark:text-[#5EEAD4]">
          {row.taxaRealizacaoPct !== null
            ? `${row.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%`
            : '—'}
        </span>
      </div>
    </div>
  );
}

export function HonorariosAnalysisPanel({
  state,
  baseMonths,
  personFilter,
  planFilter,
  methodFilter,
  today,
}: HonorariosAnalysisPanelProps) {
  const [horizon, setHorizon] = useState<HorizonMode>(() =>
    baseMonths.length >= 3 ? 'filtro' : '6m',
  );
  const [compositionMode, setCompositionMode] = useState<ChartCompositionMode>('total');

  const activeMonths = useMemo(
    () => buildHorizonMonths(baseMonths, horizon, today),
    [baseMonths, horizon, today],
  );

  const report = useMemo(
    () =>
      buildHonorariosAnalysisReport(
        state,
        {
          months: activeMonths,
          personFilter,
          planFilter,
          methodFilter,
        },
        today,
      ),
    [state, activeMonths, personFilter, planFilter, methodFilter, today],
  );

  const hasChartData = report.monthlyRows.some(
    (r) => r.projetadoTotal > 0 || r.realizadoTotal > 0,
  );
  const planChartHeight = Math.max(220, Math.min(420, report.byPlan.length * 52 + 40));

  return (
    <div className="space-y-4">
      {/* Executive KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="MRR contratos ativos"
          value={brl(report.mrrAtivo)}
          subtitle={`${report.contratosAtivos} contrato(s) · ARR ${brl(report.arrProjetado)}`}
          accentColor="#0D7B7B"
        />
        <KpiCard
          title="Faturamento projetado"
          value={brl(report.totalProjetadoPeriodo)}
          subtitle={`Contratos ${brl(report.totalProjetadoContratos)} · Avulsos ${brl(report.totalFaturadoAvulso)}`}
          accentColor="#0B4A6F"
        />
        <KpiCard
          title="Faturamento realizado"
          value={brl(report.totalRealizadoPeriodo)}
          subtitle={`Ticket médio ${brl(report.ticketMedioContrato)} · Em aberto ${brl(report.totalEmAbertoPeriodo)}`}
          accentColor="#0E7A4F"
        />
        <KpiCard
          title="Taxa de realização"
          value={
            report.taxaRealizacaoGeralPct !== null
              ? `${report.taxaRealizacaoGeralPct.toFixed(1).replace('.', ',')}%`
              : '—'
          }
          subtitle={
            report.variacaoTotal >= 0
              ? `Superávit de +${brl(report.variacaoTotal)} vs. projetado`
              : `Gap de ${brl(report.variacaoTotal)} vs. projetado`
          }
          accentColor={report.variacaoTotal >= 0 ? '#0E7A4F' : '#D4A437'}
        />
      </div>

      {/* Main Recharts ComposedChart: Projected vs Realized Monthly */}
      <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
              Faturamento Mensal de Honorários: Projetado × Realizado
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#9AB2C4] mt-0.5">
              Comparativo entre receita recorrente projetada de planos/contratos ativos (mais avulsos)
              e valores efetivamente recebidos por mês ({formatDate(report.lo)} a {formatDate(report.hi)}).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div
              className="inline-flex rounded-lg border border-[#D4E2EA] dark:border-[#1E3B4F] bg-[#F1F5F8] dark:bg-[#081524] p-0.5"
              role="group"
              aria-label="Horizonte da análise de honorários"
            >
              {(
                [
                  ['filtro', 'Período'],
                  ['6m', '6 meses'],
                  ['12m', '12 meses'],
                  ['ano_atual', 'Ano atual'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setHorizon(mode)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                    horizon === mode
                      ? 'bg-[#09233B] dark:bg-[#0D7B7B] text-white'
                      : 'text-[#4B5A73] dark:text-[#9AB2C4] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              className="inline-flex rounded-lg border border-[#D4E2EA] dark:border-[#1E3B4F] bg-[#F1F5F8] dark:bg-[#081524] p-0.5"
              role="group"
              aria-label="Modo de visualização do gráfico de honorários"
            >
              <button
                type="button"
                onClick={() => setCompositionMode('total')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  compositionMode === 'total'
                    ? 'bg-white dark:bg-[#132A40] text-[#0B1F40] dark:text-white shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#9AB2C4]'
                }`}
              >
                Projetado × Realizado
              </button>
              <button
                type="button"
                onClick={() => setCompositionMode('detalhado')}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                  compositionMode === 'detalhado'
                    ? 'bg-white dark:bg-[#132A40] text-[#0B1F40] dark:text-white shadow-xs'
                    : 'text-[#4B5A73] dark:text-[#9AB2C4]'
                }`}
              >
                Contratos + Avulsos
              </button>
            </div>
          </div>
        </div>

        {hasChartData ? (
          <div
            className="w-full h-[320px] min-w-0"
            role="img"
            aria-label="Gráfico comparativo mensal de honorários projetados versus realizados"
            data-testid="honorarios-recharts-monthly"
          >
            <ResponsiveContainer width="100%" height={320} minWidth={0}>
              <ComposedChart
                data={report.monthlyRows}
                margin={{ top: 14, right: 16, left: 4, bottom: 6 }}
                barGap={6}
                barCategoryGap="22%"
              >
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="shortLabel"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 600 }}
                  dy={6}
                />
                <YAxis
                  yAxisId="left"
                  axisLine={false}
                  tickLine={false}
                  width={68}
                  tickFormatter={formatCompactBrl}
                  tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  domain={[0, 120]}
                  tickFormatter={(v: number) => `${v}%`}
                  tick={{ fill: '#D4A437', fontSize: 11, fontWeight: 600 }}
                />
                <Tooltip
                  content={<HonorariosMonthlyTooltip />}
                  cursor={{ fill: 'var(--chart-grid)', opacity: 0.3 }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
                  iconType="square"
                />

                {compositionMode === 'total' ? (
                  <>
                    <Bar
                      yAxisId="left"
                      dataKey="projetadoTotal"
                      name="Projetado (Planos/Contratos)"
                      fill="#0B4A6F"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="realizadoTotal"
                      name="Realizado (Recebido)"
                      fill="#0E7A4F"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                  </>
                ) : (
                  <>
                    <Bar
                      yAxisId="left"
                      dataKey="projetadoContratos"
                      name="Projetado Contratos"
                      stackId="proj"
                      fill="#0B4A6F"
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="faturadoAvulso"
                      name="Avulsos Faturados"
                      stackId="proj"
                      fill="#0D7B7B"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="realizadoContratos"
                      name="Realizado Contratos"
                      stackId="real"
                      fill="#0E7A4F"
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="realizadoAvulso"
                      name="Realizado Avulsos"
                      stackId="real"
                      fill="#34B884"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={32}
                      isAnimationActive={false}
                    />
                  </>
                )}

                <Line
                  yAxisId="right"
                  type="linear"
                  dataKey="taxaRealizacaoPct"
                  name="Taxa de realização (%)"
                  stroke="#D4A437"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#D4A437', stroke: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5.5 }}
                  connectNulls
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-[220px] flex flex-col items-center justify-center text-center px-4 rounded-lg bg-[#F5F9FB] dark:bg-[#081524] border border-dashed border-[#D4E2EA] dark:border-[#1E3B4F]">
            <p className="text-sm font-bold text-[#0B1F40] dark:text-[#EDF4F8]">
              Sem contratos ou recebimentos para projetar neste período
            </p>
            <p className="mt-1 text-xs text-[#4B5A73] dark:text-[#9AB2C4] max-w-md">
              Cadastre planos e contratos ativos em Clientes → Plano e Contratos para visualizar
              automaticamente a projeção mensal versus faturamento realizado.
            </p>
          </div>
        )}

        {/* Executive Highlights strip */}
        {(report.melhorMes || report.menorAderenciaMes) && (
          <div className="pt-3 border-t border-[#E0E4EC] dark:border-[#1E3B4F] flex flex-wrap items-center justify-between gap-3 text-xs text-[#4B5A73] dark:text-[#9AB2C4]">
            {report.melhorMes && (
              <span>
                Melhor realização mensal:{' '}
                <strong className="text-[#0E7A4F] dark:text-[#4CC38A] font-mono-num">
                  {report.melhorMes.fullLabel} ({brl(report.melhorMes.realizadoTotal)})
                </strong>
              </span>
            )}
            {report.menorAderenciaMes && (
              <span>
                Menor aderência ao projetado:{' '}
                <strong className="text-[#B86E00] dark:text-[#FBBF24] font-mono-num">
                  {report.menorAderenciaMes.fullLabel} (
                  {report.menorAderenciaMes.taxaRealizacaoPct?.toFixed(1).replace('.', ',')}%)
                </strong>
              </span>
            )}
          </div>
        )}
      </section>

      {/* Secondary Recharts BarChart + Table: Breakdown by Plan */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
              Projetado × Realizado por Plano de Honorários
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#9AB2C4]">
              Comparação acumulada no período por plano contratado e serviços avulsos.
            </p>
          </div>

          {report.byPlan.length > 0 ? (
            <div
              className="w-full min-w-0"
              style={{ height: planChartHeight }}
              role="img"
              aria-label="Gráfico de barras horizontais de honorários projetados versus realizados por plano"
              data-testid="honorarios-recharts-by-plan"
            >
              <ResponsiveContainer width="100%" height={planChartHeight} minWidth={0}>
                <BarChart
                  data={report.byPlan}
                  layout="vertical"
                  margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
                  barGap={4}
                >
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" horizontal={false} />
                  <XAxis
                    type="number"
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatCompactBrl}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="planName"
                    axisLine={false}
                    tickLine={false}
                    width={96}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 11, fontWeight: 600 }}
                  />
                  <Tooltip
                    content={<HonorariosPlanTooltip />}
                    cursor={{ fill: 'var(--chart-grid)', opacity: 0.3 }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar
                    dataKey="projetadoPeriodo"
                    name="Projetado"
                    fill="#0B4A6F"
                    radius={[0, 5, 5, 0]}
                    barSize={14}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="realizadoPeriodo"
                    name="Realizado"
                    fill="#0E7A4F"
                    radius={[0, 5, 5, 0]}
                    barSize={14}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
              Nenhum plano com movimentação no período.
            </div>
          )}
        </section>

        <section className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#1E3B4F]">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
              Desempenho por Plano e Carteira
            </h3>
          </div>
          <div className="overflow-x-auto flex-1">
            {report.byPlan.length > 0 ? (
              <table className="w-full text-xs sm:text-sm border-collapse min-w-[520px]">
                <thead>
                  <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                    <th className="px-3.5 py-2.5">Plano</th>
                    <th className="px-3 py-2.5 text-right">Ativos</th>
                    <th className="px-3 py-2.5 text-right">MRR</th>
                    <th className="px-3 py-2.5 text-right">Projetado</th>
                    <th className="px-3 py-2.5 text-right">Realizado</th>
                    <th className="px-3.5 py-2.5 text-right">Aderência</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
                  {report.byPlan.map((p) => (
                    <tr key={p.planId}>
                      <td className="px-3.5 py-2.5 font-semibold">{p.planName}</td>
                      <td className="px-3 py-2.5 text-right font-mono-num">{p.activeContracts}</td>
                      <td className="px-3 py-2.5 text-right font-mono-num">{brl(p.mrrProjetado)}</td>
                      <td className="px-3 py-2.5 text-right font-mono-num">
                        {brl(p.projetadoPeriodo)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                        {brl(p.realizadoPeriodo)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono-num font-bold">
                        {p.taxaRealizacaoPct !== null
                          ? `${p.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
                Sem dados de planos para exibir.
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Monthly Detailed Table */}
      <section className="space-y-2">
        <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
          Demonstrativo Mensal de Honorários (Projetado × Realizado)
        </h3>
        <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-x-auto">
          <table className="w-full text-sm border-collapse min-w-[780px]">
            <thead>
              <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                <th className="px-4 py-2.5">Competência</th>
                <th className="px-3 py-2.5 text-right">Contratos</th>
                <th className="px-3 py-2.5 text-right">Proj. Contratos</th>
                <th className="px-3 py-2.5 text-right">Avulsos</th>
                <th className="px-3 py-2.5 text-right">Total Projetado</th>
                <th className="px-3 py-2.5 text-right">Realizado</th>
                <th className="px-3 py-2.5 text-right">Diferença</th>
                <th className="px-4 py-2.5 text-right">Realização</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
              {report.monthlyRows.map((r) => (
                <tr key={r.month}>
                  <td className="px-4 py-2.5 font-semibold">{r.fullLabel}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num">{r.activeContractsCount}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num">
                    {brl(r.projetadoContratos)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-num">{brl(r.faturadoAvulso)}</td>
                  <td className="px-3 py-2.5 text-right font-mono-num font-bold">
                    {brl(r.projetadoTotal)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                    {brl(r.realizadoTotal)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono-num font-bold ${
                      r.variacao < 0
                        ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                        : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                    }`}
                  >
                    {r.variacao >= 0 ? '+' : ''}
                    {brl(r.variacao)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono-num">
                    {r.taxaRealizacaoPct !== null ? (
                      <StatusLabel
                        tone={
                          r.taxaRealizacaoPct >= 95
                            ? 'success'
                            : r.taxaRealizacaoPct >= 75
                              ? 'warning'
                              : 'danger'
                        }
                        label={`${r.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%`}
                      />
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-[#D4E2EA] dark:border-[#1E3B4F] bg-[#F1F5F8]/70 dark:bg-[#11263C]/70 font-bold">
                <td className="px-4 py-2.5">Total do período</td>
                <td className="px-3 py-2.5 text-right font-mono-num">{report.contratosAtivos}</td>
                <td className="px-3 py-2.5 text-right font-mono-num">
                  {brl(report.totalProjetadoContratos)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono-num">
                  {brl(report.totalFaturadoAvulso)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono-num">
                  {brl(report.totalProjetadoPeriodo)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                  {brl(report.totalRealizadoPeriodo)}
                </td>
                <td
                  className={`px-3 py-2.5 text-right font-mono-num ${
                    report.variacaoTotal < 0
                      ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                      : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                  }`}
                >
                  {report.variacaoTotal >= 0 ? '+' : ''}
                  {brl(report.variacaoTotal)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono-num">
                  {report.taxaRealizacaoGeralPct !== null
                    ? `${report.taxaRealizacaoGeralPct.toFixed(1).replace('.', ',')}%`
                    : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Contract-by-Contract Adherence Table */}
      <section className="space-y-2">
        <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#EDF4F8]">
          Aderência de Honorários por Contrato / Cliente
        </h3>
        <div className="rounded-xl border border-[#D4E2EA] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] overflow-x-auto">
          {report.byContract.length > 0 ? (
            <table className="w-full text-sm border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#F1F5F8] dark:bg-[#11263C] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB2C4]">
                  <th className="px-4 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5">Plano</th>
                  <th className="px-3 py-2.5 text-right">Mensalidade</th>
                  <th className="px-3 py-2.5 text-right">Meses ativos</th>
                  <th className="px-3 py-2.5 text-right">Projetado</th>
                  <th className="px-3 py-2.5 text-right">Realizado</th>
                  <th className="px-3 py-2.5 text-right">Em aberto</th>
                  <th className="px-4 py-2.5 text-right">Aderência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B4F]">
                {report.byContract.map((c) => (
                  <tr key={c.contractId}>
                    <td className="px-4 py-2.5 font-semibold">{c.clientName}</td>
                    <td className="px-3 py-2.5">{c.planName}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num">{brl(c.valorMensal)}</td>
                    <td className="px-3 py-2.5 text-right font-mono-num">
                      {c.mesesAtivosNoPeriodo}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-semibold">
                      {brl(c.projetadoPeriodo)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                      {brl(c.realizadoPeriodo)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                      {brl(c.emAberto)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {c.taxaRealizacaoPct !== null ? (
                        <StatusLabel
                          tone={
                            c.taxaRealizacaoPct >= 95
                              ? 'success'
                              : c.taxaRealizacaoPct >= 70
                                ? 'warning'
                                : 'danger'
                          }
                          label={`${c.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%`}
                        />
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-6 text-center text-sm text-[#4B5A73] dark:text-[#9AB2C4]">
              Nenhum contrato encontrado para os filtros aplicados.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
