import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Newspaper, SlidersHorizontal } from 'lucide-react';
import { AppState } from '../types/apex';
import {
  RadarNicheConsumptionDatum,
  buildRadarConsumptionReport,
} from '../utils/radarNiches';

type ReportMetricMode = 'leituras' | 'carteira';
type ReportPeriod = 30 | 90 | 'all';

interface RadarNicheConsumptionWidgetProps {
  state: AppState;
  today: string;
  onNavigateRadar?: () => void;
  onNavigateManageNiches?: () => void;
  onNavigateClientArea?: () => void;
}

interface ChartRow {
  id: string;
  label: string;
  shortLabel: string;
  value: number;
  sharePct: number;
  uniqueClients: number;
  subscribedClients: number;
  reads: number;
  color: string;
}

const truncateAxisLabel = (label: string, maxLen = 19): string =>
  label.length > maxLen ? `${label.slice(0, maxLen - 1)}…` : label;

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartRow }>;
  metricMode: ReportMetricMode;
}

function RadarChartTooltip({ active, payload, metricMode }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-xl border border-[#D8E1EE] dark:border-[#243B61] bg-white dark:bg-[#0B172B] px-3 py-2.5 shadow-lg text-xs space-y-1">
      <div className="flex items-center gap-2 font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
        <span
          className="h-2.5 w-2.5 rounded-full shrink-0"
          style={{ backgroundColor: row.color }}
        />
        <span>{row.label}</span>
      </div>
      <div className="text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num tabular-nums space-y-0.5">
        {metricMode === 'leituras' ? (
          <>
            <div>
              Leituras no portal:{' '}
              <strong className="text-[#0A1D3B] dark:text-white">{row.reads}</strong>{' '}
              ({row.sharePct}%)
            </div>
            <div>
              Clientes leitores:{' '}
              <strong className="text-[#0A1D3B] dark:text-white">{row.uniqueClients}</strong>
            </div>
          </>
        ) : (
          <>
            <div>
              Empresas no segmento:{' '}
              <strong className="text-[#0A1D3B] dark:text-white">
                {row.subscribedClients}
              </strong>
            </div>
            <div>
              Leituras registradas:{' '}
              <strong className="text-[#0A1D3B] dark:text-white">{row.reads}</strong>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function RadarNicheConsumptionWidget({
  state,
  today,
  onNavigateRadar,
  onNavigateManageNiches,
  onNavigateClientArea,
}: RadarNicheConsumptionWidgetProps) {
  const [metricMode, setMetricMode] = useState<ReportMetricMode>('leituras');
  const [period, setPeriod] = useState<ReportPeriod>(30);

  const report = useMemo(
    () =>
      buildRadarConsumptionReport({
        logs: state.radarConsumptionLogs,
        clients: state.c,
        niches: state.config.radarNiches,
        nicheTagsByUrl: state.radarNicheTagsByUrl,
        periodDays: period,
        todayIsoStr: today,
      }),
    [state.radarConsumptionLogs, state.c, state.config.radarNiches, state.radarNicheTagsByUrl, period, today],
  );

  const chartRows: ChartRow[] = useMemo(() => {
    const source: RadarNicheConsumptionDatum[] =
      metricMode === 'leituras'
        ? report.itemsByReads.slice(0, 7)
        : report.itemsByPortfolio.filter((item) => item.subscribedClients > 0 || item.reads > 0).slice(0, 7);

    const totalPortfolioClients = source.reduce((acc, item) => acc + item.subscribedClients, 0);

    return source.map((item) => ({
      id: item.id,
      label: item.label,
      shortLabel: truncateAxisLabel(item.label, 19),
      value: metricMode === 'leituras' ? item.reads : item.subscribedClients,
      sharePct:
        metricMode === 'leituras'
          ? item.sharePct
          : totalPortfolioClients > 0
            ? Math.round((item.subscribedClients / totalPortfolioClients) * 100)
            : 0,
      uniqueClients: item.uniqueClients,
      subscribedClients: item.subscribedClients,
      reads: item.reads,
      color: item.color,
    }));
  }, [metricMode, report.itemsByReads, report.itemsByPortfolio]);

  const chartHeight = Math.max(200, Math.min(290, chartRows.length * 38 + 32));

  return (
    <section
      data-testid="dashboard-radar-consumption-widget"
      aria-label="Relatório de Categorias do RADAR Consumidas pelos Clientes"
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4 shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
    >
      {/* Header + Segmented Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            Consumo de Notícias do RADAR por Nicho
          </h3>
          <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
            Principais categorias acessadas pelos clientes na Área do Cliente e distribuição da carteira por setor
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Métrica do relatório RADAR"
            className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              data-testid="radar-widget-mode-leituras"
              aria-selected={metricMode === 'leituras'}
              onClick={() => setMetricMode('leituras')}
              className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                metricMode === 'leituras'
                  ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                  : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
              }`}
            >
              Leituras no Portal
            </button>
            <button
              type="button"
              role="tab"
              data-testid="radar-widget-mode-carteira"
              aria-selected={metricMode === 'carteira'}
              onClick={() => setMetricMode('carteira')}
              className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                metricMode === 'carteira'
                  ? 'bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] shadow-xs'
                  : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white'
              }`}
            >
              Carteira por Setor
            </button>
          </div>

          {metricMode === 'leituras' && (
            <div
              role="group"
              aria-label="Período de leitura no RADAR"
              className="inline-flex rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F2F6FC] dark:bg-[#091529] p-0.5 text-xs"
            >
              {(
                [
                  { id: 30, label: '30d' },
                  { id: 90, label: '90d' },
                  { id: 'all', label: 'Tudo' },
                ] as const
              ).map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  data-testid={`radar-widget-period-${opt.id}`}
                  aria-pressed={period === opt.id}
                  onClick={() => setPeriod(opt.id)}
                  className={`px-2 py-1 rounded-lg font-bold transition cursor-pointer whitespace-nowrap ${
                    period === opt.id
                      ? 'bg-white dark:bg-[#103252] text-[#0A1D3B] dark:text-[#6EE7B7] shadow-2xs'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Compact Tabular KPI Strip (hairline divided, zero nested cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E3EAF4] dark:divide-[#1B3050] border-y border-[#E3EAF4] dark:border-[#1B3050] py-3">
        <div className="pb-2.5 sm:pb-0 sm:pr-4">
          <div className="text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
            Leituras registradas ({period === 'all' ? 'histórico' : `últimos ${period}d`})
          </div>
          <div
            data-testid="radar-widget-total-reads"
            className="mt-0.5 text-lg font-extrabold font-mono-num tabular-nums text-[#0A1D3B] dark:text-[#F1F5FB]"
          >
            {report.totalReads}{' '}
            <span className="text-xs font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
              · {report.uniqueReadersCount} cliente(s)
            </span>
          </div>
        </div>

        <div className="py-2.5 sm:py-0 sm:px-4">
          <div className="text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
            Categoria mais consumida
          </div>
          <div
            data-testid="radar-widget-top-niche"
            className="mt-0.5 text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] truncate"
          >
            {report.topNiche ? (
              <span className="inline-flex items-baseline gap-2">
                <span className="truncate">{report.topNiche.label}</span>
                <span className="text-xs font-mono-num tabular-nums font-bold text-[#0E7A54] dark:text-[#34D399]">
                  {report.topNiche.sharePct}%
                </span>
              </span>
            ) : (
              <span className="text-sm font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
                Sem leituras no período
              </span>
            )}
          </div>
        </div>

        <div className="pt-2.5 sm:pt-0 sm:pl-4">
          <div className="text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
            Taxonomia do RADAR
          </div>
          <div className="mt-0.5 text-lg font-extrabold font-mono-num tabular-nums text-[#0A1D3B] dark:text-[#F1F5FB]">
            {report.activeNichesCount}{' '}
            <span className="text-xs font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
              nichos · {report.enabledClientsCount} portal(is) ativo(s)
            </span>
          </div>
        </div>
      </div>

      {/* Main Content: Recharts Horizontal Bar Chart + Ranked Breakdown */}
      {chartRows.length === 0 ? (
        <div
          data-testid="radar-widget-empty"
          className="py-8 text-center space-y-2.5"
        >
          <Newspaper className="h-7 w-7 mx-auto text-[#7B8BA6]" aria-hidden="true" />
          <p className="text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
            Nenhuma leitura registrada na Área do Cliente neste período
          </p>
          <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] max-w-md mx-auto">
            Assim que os clientes acessarem notícias do RADAR pelo portal, o ranking das categorias mais consumidas será exibido aqui automaticamente.
          </p>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setMetricMode('carteira')}
              className="rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#F4F7FC] dark:hover:bg-[#142542] transition cursor-pointer"
            >
              Ver distribuição da carteira
            </button>
            {onNavigateClientArea && (
              <button
                type="button"
                onClick={onNavigateClientArea}
                className="rounded-lg bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                Abrir Área do Cliente
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Left: Recharts Horizontal Bar Chart */}
          <div
            data-testid="radar-consumption-chart-container"
            className="lg:col-span-7 min-w-0 flex flex-col justify-center text-[#334155] dark:text-[#CBD5E1]"
            style={{ minHeight: `${chartHeight}px` }}
          >
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart
                data={chartRows}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 6, bottom: 4 }}
                barCategoryGap="24%"
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="rgba(148, 163, 184, 0.25)"
                />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11, fill: 'currentColor' }}
                />
                <YAxis
                  type="category"
                  dataKey="shortLabel"
                  width={136}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12, fontWeight: 600, fill: 'currentColor' }}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  content={<RadarChartTooltip metricMode={metricMode} />}
                />
                <Bar
                  dataKey="value"
                  radius={[0, 6, 6, 0]}
                  maxBarSize={24}
                  isAnimationActive={false}
                >
                  {chartRows.map((entry) => (
                    <Cell key={entry.id} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Right: Crisp Ranked Breakdown List */}
          <div className="lg:col-span-5 lg:border-l border-[#E3EAF4] dark:border-[#1B3050] lg:pl-5 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#5A6D88] dark:text-[#8FA4C2] pb-1.5 border-b border-[#E7EEF7] dark:border-[#1B3050]">
                <span>Ranking de categorias</span>
                <span>{metricMode === 'leituras' ? 'Leituras · %' : 'Empresas · %'}</span>
              </div>
              <div className="divide-y divide-[#EEF3FA] dark:divide-[#162742]">
                {chartRows.map((row, idx) => (
                  <div
                    key={row.id}
                    data-testid={`radar-widget-rank-${row.id}`}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono-num tabular-nums text-[11px] font-bold text-[#7B8BA6] w-4 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: row.color }}
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                        {row.label}
                      </span>
                    </div>
                    <div className="font-mono-num tabular-nums text-right shrink-0">
                      <strong className="text-[#0A1D3B] dark:text-white">{row.value}</strong>
                      <span className="text-[#5A6D88] dark:text-[#8FA4C2]"> · {row.sharePct}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2.5 border-t border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap items-center justify-between gap-2 text-xs">
              {onNavigateManageNiches && (
                <button
                  type="button"
                  data-testid="radar-widget-manage-niches-btn"
                  onClick={onNavigateManageNiches}
                  className="inline-flex items-center gap-1.5 font-bold text-[#0A1D3B] dark:text-[#E2E8F0] hover:text-[#0E7A54] dark:hover:text-[#6EE7B7] transition cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  Gerenciar nichos
                </button>
              )}
              {onNavigateRadar && (
                <button
                  type="button"
                  onClick={onNavigateRadar}
                  className="inline-flex items-center gap-1 font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap ml-auto"
                >
                  Abrir RADAR
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
