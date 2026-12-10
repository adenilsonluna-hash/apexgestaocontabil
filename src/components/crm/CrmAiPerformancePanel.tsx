import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  CheckCircle2,
  History,
  MessageSquare,
  SlidersHorizontal,
  TrendingUp,
  UserCheck,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CrmApexState, CrmApexSubView } from '../../types/crmApex';
import {
  type AiPerformancePeriod,
  computeAiPerformanceMetrics,
} from '../../utils/crmAiPerformance';

export interface CrmAiPerformancePanelProps {
  crmState: CrmApexState;
  onNavigateSubView: (sub: CrmApexSubView) => void;
}

const PERIOD_OPTIONS: Array<{ id: AiPerformancePeriod; label: string }> = [
  { id: '7d', label: '7 dias' },
  { id: '14d', label: '14 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'all', label: 'Tudo' },
];

function formatPct(value: number): string {
  return `${value.toLocaleString('pt-BR', {
    minimumFractionDigits: value % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  })}%`;
}

function formatDateTimeShort(iso?: string): string {
  if (!iso) return '--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getSuccessBarColor(rate: number): string {
  if (rate >= 85) return '#10B981';
  if (rate >= 60) return '#38BDF8';
  return '#F59E0B';
}

export const CrmAiPerformancePanel: React.FC<CrmAiPerformancePanelProps> = ({
  crmState,
  onNavigateSubView,
}) => {
  const [period, setPeriod] = useState<AiPerformancePeriod>('7d');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [volumeChartMode, setVolumeChartMode] = useState<'bar' | 'area'>('bar');

  const analytics = useMemo(
    () => computeAiPerformanceMetrics(crmState, { period, agentFilter }),
    [crmState, period, agentFilter],
  );

  const {
    summary,
    dailyVolumeSeries,
    dailySuccessRate30d,
    shareBreakdown,
    triggerPerformance,
    agentPerformance,
  } = analytics;

  const hasVolumeData = summary.totalResponses > 0;
  const hasTriggerData = triggerPerformance.some((r) => r.totalExecutions > 0);
  const hasDaily30dData = dailySuccessRate30d.totalInteractions > 0;
  const activePeriodLabel =
    PERIOD_OPTIONS.find((p) => p.id === period)?.label || '7 dias';

  return (
    <div className="space-y-4" data-testid="crm-ai-performance-panel">
      {/* Top Filter & Control Strip */}
      <section className="apex-crm-card rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <BarChart3 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Painel de Performance dos Agentes de IA
            </h3>
            <span className="text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              · {activePeriodLabel} · {summary.activeAgentsCount}/{summary.totalAgentsCount}{' '}
              agente(s) ativo(s) · {summary.activeRulesCount}/{summary.totalRulesCount} gatilho(s)
              ativo(s)
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Comparativo de respostas automáticas por IA vs. equipe humana e taxa de entrega dos
            gatilhos do Auto-Responder no WhatsApp
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Period Segmented Buttons */}
          <div
            role="group"
            aria-label="Período de análise"
            className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1 gap-0.5"
          >
            {PERIOD_OPTIONS.map((opt) => {
              const active = period === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`perf-period-${opt.id}`}
                  onClick={() => setPeriod(opt.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-r from-[#1D4ED8] to-[#10B981] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#F0F9FF]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Agent Filter */}
          <label className="sr-only" htmlFor="perf-agent-filter-select">
            Filtrar por agente de IA
          </label>
          <select
            id="perf-agent-filter-select"
            value={agentFilter}
            data-testid="perf-agent-filter"
            onChange={(e) => setAgentFilter(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
          >
            <option value="all">Todos os Agentes</option>
            {crmState.aiAgents.map((ag) => (
              <option key={ag.id} value={ag.id}>
                {ag.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onNavigateSubView('auto_responder')}
            data-testid="perf-open-autoresponder-btn"
            className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Configurar Gatilhos</span>
          </button>
        </div>
      </section>

      {/* 4 Core Performance KPI Cards */}
      <section
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        aria-label="Indicadores de performance da IA"
      >
        {/* KPI 1: Mensagens por IA */}
        <div
          className="apex-crm-card rounded-2xl p-4 flex flex-col justify-between"
          data-testid="perf-kpi-ai-volume"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Mensagens Respondidas por IA</span>
            <Bot className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
              {summary.totalAiMessages.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs font-bold font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
              {formatPct(summary.aiSharePct)} das respostas
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            Automação ativa · {summary.activeAgentsCount} agente(s) operando
          </div>
        </div>

        {/* KPI 2: Mensagens Humanas */}
        <div
          className="apex-crm-card rounded-2xl p-4 flex flex-col justify-between"
          data-testid="perf-kpi-human-volume"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Respostas da Equipe Humana</span>
            <UserCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
              {summary.totalHumanMessages.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs font-bold font-mono-num tabular-nums text-sky-700 dark:text-sky-300">
              {formatPct(summary.humanSharePct)} das respostas
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            Atendimento consultivo direto nas conversas
          </div>
        </div>

        {/* KPI 3: Taxa de Sucesso dos Gatilhos */}
        <div
          className="apex-crm-card rounded-2xl p-4 flex flex-col justify-between"
          data-testid="perf-kpi-trigger-success"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Taxa de Sucesso (Auto-Responder)
            </span>
            <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-2xl font-extrabold font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
              {formatPct(summary.triggerSuccessRatePct)}
            </span>
            <span className="text-xs font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
              {summary.successfulTriggers}/{summary.totalTriggers} entregues
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            {summary.fallbackTriggers === 0
              ? '100% entregues no WhatsApp sem falhas'
              : `${summary.fallbackTriggers} registro(s) local(is) sem envio WhatsApp`}
          </div>
        </div>

        {/* KPI 4: Volume Total de Atendimento */}
        <div
          className="apex-crm-card rounded-2xl p-4 flex flex-col justify-between"
          data-testid="perf-kpi-total-responses"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Total de Respostas Enviadas</span>
            <Activity className="h-4 w-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2.5">
            <span className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
              {summary.totalResponses.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
              {summary.totalClientMessages} recebida(s)
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
            <span>Janela: {activePeriodLabel}</span>
            <button
              type="button"
              onClick={() => onNavigateSubView('conversas')}
              className="font-bold text-teal-600 dark:text-teal-400 hover:text-[#6EE7B7] cursor-pointer whitespace-nowrap"
            >
              Ver conversas →
            </button>
          </div>
        </div>
      </section>

      {/* Primary Charts Row: Volume IA vs. Humano (8/12) + Donut Share (4/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left: AI vs Human Volume Over Time */}
        <section
          className="xl:col-span-8 apex-crm-card rounded-2xl overflow-hidden flex flex-col"
          data-testid="perf-chart-ai-vs-human"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Volume de Mensagens: IA vs. Humano
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Evolução diária de respostas enviadas pelos agentes de IA comparadas ao atendimento
                humano
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <div className="flex items-center gap-3 text-[11px] text-slate-700 dark:text-slate-200">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-teal-600 dark:bg-teal-500" aria-hidden="true" />
                  Agentes de IA
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#3B82F6]" aria-hidden="true" />
                  Equipe Humana
                </span>
              </div>

              <div
                role="group"
                aria-label="Tipo de gráfico"
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={volumeChartMode === 'bar'}
                  data-testid="perf-chart-mode-bar"
                  onClick={() => setVolumeChartMode('bar')}
                  className={`rounded-md px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                    volumeChartMode === 'bar'
                      ? 'bg-[#1D4ED8]/45 text-sky-800 dark:text-[#E0F2FE]'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#F0F9FF]'
                  }`}
                >
                  Barras
                </button>
                <button
                  type="button"
                  aria-pressed={volumeChartMode === 'area'}
                  data-testid="perf-chart-mode-area"
                  onClick={() => setVolumeChartMode('area')}
                  className={`rounded-md px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                    volumeChartMode === 'area'
                      ? 'bg-[#10B981]/35 text-teal-700 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-400 hover:text-[#F0F9FF]'
                  }`}
                >
                  Tendência
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-center">
            {!hasVolumeData ? (
              <div className="h-[260px] flex flex-col items-center justify-center text-center gap-3">
                <MessageSquare className="h-7 w-7 text-[#60A5FA]/60" aria-hidden="true" />
                <div className="space-y-1 max-w-sm">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Sem respostas registradas neste período
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Envie mensagens nas conversas ou ative o Auto-Responder para visualizar o
                    comparativo diário entre IA e equipe humana.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSubView('conversas')}
                  className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold cursor-pointer"
                >
                  <span>Abrir Conversas</span>
                </button>
              </div>
            ) : (
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {volumeChartMode === 'bar' ? (
                    <BarChart
                      data={dailyVolumeSeries}
                      margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
                    >
                      <CartesianGrid stroke="#17324F" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: '#9AB8D3', fontSize: 11 }}
                        axisLine={{ stroke: '#1E3F5E' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: '#9AB8D3', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#061120',
                          border: '1px solid #1E3F5E',
                          borderRadius: '12px',
                          color: '#F0F9FF',
                          fontSize: '12px',
                        }}
                        cursor={{ fill: 'rgba(56, 189, 248, 0.08)' }}
                      />
                      <Bar
                        dataKey="ia"
                        name="Agentes de IA"
                        fill="#10B981"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={32}
                        animationDuration={180}
                      />
                      <Bar
                        dataKey="humano"
                        name="Equipe Humana"
                        fill="#3B82F6"
                        radius={[5, 5, 0, 0]}
                        maxBarSize={32}
                        animationDuration={180}
                      />
                    </BarChart>
                  ) : (
                    <AreaChart
                      data={dailyVolumeSeries}
                      margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="apexAiGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10B981" stopOpacity={0.45} />
                          <stop offset="95%" stopColor="#10B981" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="apexHumanGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.45} />
                          <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#17324F" strokeDasharray="3 3" vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: '#9AB8D3', fontSize: 11 }}
                        axisLine={{ stroke: '#1E3F5E' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: '#9AB8D3', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#061120',
                          border: '1px solid #1E3F5E',
                          borderRadius: '12px',
                          color: '#F0F9FF',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="ia"
                        name="Agentes de IA"
                        stroke="#10B981"
                        strokeWidth={2.5}
                        fill="url(#apexAiGrad)"
                        animationDuration={180}
                      />
                      <Area
                        type="monotone"
                        dataKey="humano"
                        name="Equipe Humana"
                        stroke="#3B82F6"
                        strokeWidth={2.5}
                        fill="url(#apexHumanGrad)"
                        animationDuration={180}
                      />
                    </AreaChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </section>

        {/* Right: Share Donut IA vs Humano */}
        <section
          className="xl:col-span-4 apex-crm-card rounded-2xl overflow-hidden flex flex-col"
          data-testid="perf-chart-share-donut"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729]">
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Proporção IA vs. Atendimento Humano
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Taxa de automação sobre o total de mensagens respondidas
            </p>
          </div>

          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
            <div className="relative h-[190px] w-full flex items-center justify-center">
              {hasVolumeData ? (
                <>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={shareBreakdown}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={82}
                        paddingAngle={3}
                        stroke="none"
                        animationDuration={180}
                      >
                        {shareBreakdown.map((slice) => (
                          <Cell key={slice.id} fill={slice.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: unknown, name: unknown) => [
                          `${Number(value || 0)} resposta(s)`,
                          String(name || ''),
                        ]}
                        contentStyle={{
                          backgroundColor: '#061120',
                          border: '1px solid #1E3F5E',
                          borderRadius: '10px',
                          color: '#F0F9FF',
                          fontSize: '12px',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-2xl font-extrabold font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
                      {formatPct(summary.aiSharePct)}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Automação IA</span>
                  </div>
                </>
              ) : (
                <div className="text-center text-xs text-slate-600 dark:text-slate-300">
                  Sem volume suficiente para calcular proporção.
                </div>
              )}
            </div>

            <div className="divide-y divide-[#1A3B54]/70 border-t border-slate-200/80 dark:border-slate-800/80 text-xs">
              {shareBreakdown.map((slice) => (
                <div key={slice.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: slice.color }}
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-sky-800 dark:text-[#E0F2FE] truncate">{slice.name}</span>
                  </div>
                  <div className="flex items-center gap-2 font-mono-num tabular-nums shrink-0">
                    <span className="font-extrabold text-slate-900 dark:text-slate-100">
                      {slice.value.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">·</span>
                    <span
                      className={
                        slice.id === 'ia'
                          ? 'font-bold text-teal-700 dark:text-teal-300'
                          : 'font-bold text-sky-700 dark:text-sky-300'
                      }
                    >
                      {formatPct(slice.pct)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Dedicated 30-Day Daily AI Attendance Success Rate Bar Chart (from Message History) */}
      <section
        className="apex-crm-card rounded-2xl overflow-hidden flex flex-col"
        data-testid="perf-chart-daily-success-30d"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Taxa de Sucesso de Atendimento da IA — Últimos 30 Dias
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Percentual diário de entregas bem-sucedidas extraído do histórico unificado de mensagens da IA
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            <div className="flex items-center gap-4 font-mono-num tabular-nums">
              <div>
                <span className="text-slate-600 dark:text-slate-300 mr-1.5">Média 30d</span>
                <strong className="text-teal-700 dark:text-teal-300">
                  {formatPct(dailySuccessRate30d.avgSuccessRatePct)}
                </strong>
              </div>
              <div>
                <span className="text-slate-600 dark:text-slate-300 mr-1.5">Entregues</span>
                <strong className="text-slate-900 dark:text-slate-100">
                  {dailySuccessRate30d.totalSuccess}/{dailySuccessRate30d.totalInteractions}
                </strong>
              </div>
              <div>
                <span className="text-slate-600 dark:text-slate-300 mr-1.5">Dias ativos</span>
                <strong className="text-sky-700 dark:text-sky-300">
                  {dailySuccessRate30d.activeDaysCount}/30
                </strong>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateSubView('historico_ia')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:border-[#38BDF8]/60 hover:text-white transition cursor-pointer"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Histórico da IA</span>
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          {!hasDaily30dData ? (
            <div className="h-[220px] flex flex-col items-center justify-center text-center gap-3">
              <BarChart3 className="h-7 w-7 text-[#34D399]/60" aria-hidden="true" />
              <div className="space-y-1 max-w-md">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Nenhum atendimento de IA registrado nos últimos 30 dias
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Assim que a IA responder clientes no chat ou via Auto-Responder, a taxa de sucesso diária será exibida aqui.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-xs bg-teal-600 dark:bg-teal-500" aria-hidden="true" />
                    ≥ 85% sucesso
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-xs bg-[#38BDF8]" aria-hidden="true" />
                    60–84% sucesso
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-xs bg-[#F59E0B]" aria-hidden="true" />
                    &lt; 60% sucesso
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-xs bg-slate-100/90 dark:bg-[#111F36]" aria-hidden="true" />
                    Sem atividade
                  </span>
                </div>
                <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                  {dailySuccessRate30d.totalFailures} falha(s) no período
                </span>
              </div>

              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dailySuccessRate30d.series}
                    margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid stroke="#17324F" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      interval={2}
                      tick={{ fill: '#9AB8D3', fontSize: 10 }}
                      axisLine={{ stroke: '#1E3F5E' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fill: '#9AB8D3', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(56, 189, 248, 0.08)' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const point = payload[0]?.payload as
                          | (typeof dailySuccessRate30d.series)[number]
                          | undefined;
                        if (!point) return null;
                        return (
                          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 shadow-xl space-y-1">
                            <div className="font-extrabold text-sky-800 dark:text-[#E0F2FE]">
                              Dia {point.label}
                            </div>
                            {point.hasData ? (
                              <>
                                <div className="font-mono-num tabular-nums font-extrabold text-teal-700 dark:text-teal-300">
                                  Taxa de sucesso: {formatPct(point.successRatePct)}
                                </div>
                                <div className="font-mono-num tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                                  {point.successCount} sucesso(s) · {point.failureCount} falha(s) · {point.total} total
                                </div>
                              </>
                            ) : (
                              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                Nenhum atendimento da IA registrado neste dia.
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="successRatePct"
                      name="Taxa de sucesso"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={20}
                      background={{ fill: 'rgba(23, 50, 79, 0.25)', radius: 4 }}
                      animationDuration={180}
                    >
                      {dailySuccessRate30d.series.map((entry) => (
                        <Cell
                          key={entry.dateKey}
                          fill={
                            entry.hasData ? getSuccessBarColor(entry.successRatePct) : '#17324F'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Secondary Row: Auto-Responder Trigger Success Rate (7/12) + Agents & Recent Triggers (5/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left: Auto-Responder Trigger Success Rate BarChart + Breakdown */}
        <section
          className="xl:col-span-7 apex-crm-card rounded-2xl overflow-hidden flex flex-col"
          data-testid="perf-chart-trigger-success"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Taxa de Sucesso dos Gatilhos do Auto-Responder
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Percentual de disparos respondidos e entregues com sucesso no WhatsApp por regra
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-xs bg-teal-600 dark:bg-teal-500" aria-hidden="true" />
                ≥ 85%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-xs bg-[#38BDF8]" aria-hidden="true" />
                60–84%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-xs bg-[#F59E0B]" aria-hidden="true" />
                &lt; 60%
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex-1 flex flex-col gap-4">
            {!hasTriggerData ? (
              <div className="h-[220px] flex flex-col items-center justify-center text-center gap-3">
                <Zap className="h-7 w-7 text-[#34D399]/60" aria-hidden="true" />
                <div className="space-y-1 max-w-sm">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Nenhum disparo do Auto-Responder neste período
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Quando mensagens de clientes acionarem suas palavras-chave, a taxa de sucesso
                    por regra será exibida automaticamente aqui.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSubView('auto_responder')}
                  className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-3.5 py-2 text-xs font-extrabold cursor-pointer"
                >
                  <span>Abrir Auto-Responder</span>
                </button>
              </div>
            ) : (
              <>
                <div className="h-[210px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={triggerPerformance}
                      layout="vertical"
                      margin={{ top: 4, right: 24, left: 10, bottom: 4 }}
                    >
                      <CartesianGrid stroke="#17324F" strokeDasharray="3 3" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        unit="%"
                        tick={{ fill: '#9AB8D3', fontSize: 11 }}
                        axisLine={{ stroke: '#1E3F5E' }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="shortName"
                        width={150}
                        tick={{ fill: '#E0F2FE', fontSize: 11, fontWeight: 600 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value: unknown, _name: unknown, props: { payload?: { deliveredCount?: number; totalExecutions?: number; fallbackCount?: number } }) => {
                          const row = props?.payload;
                          const delivered = row?.deliveredCount ?? 0;
                          const total = row?.totalExecutions ?? 0;
                          return [
                            `${formatPct(Number(value || 0))} (${delivered}/${total} entregues)`,
                            'Taxa de Sucesso',
                          ];
                        }}
                        contentStyle={{
                          backgroundColor: '#061120',
                          border: '1px solid #1E3F5E',
                          borderRadius: '12px',
                          color: '#F0F9FF',
                          fontSize: '12px',
                        }}
                        cursor={{ fill: 'rgba(16, 185, 129, 0.08)' }}
                      />
                      <Bar
                        dataKey="successRatePct"
                        name="Taxa de Sucesso"
                        radius={[0, 6, 6, 0]}
                        barSize={22}
                        animationDuration={180}
                      >
                        {triggerPerformance.map((entry) => (
                          <Cell
                            key={entry.ruleId}
                            fill={getSuccessBarColor(entry.successRatePct)}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                {/* High-Density Rule Performance Breakdown */}
                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="text-[11px] text-slate-600 dark:text-slate-400 border-b border-slate-200/80 dark:border-slate-800/80">
                        <th className="py-2 pr-3 font-semibold">Regra de Gatilho</th>
                        <th className="py-2 px-2 font-semibold">Status</th>
                        <th className="py-2 px-2 font-semibold text-right">Disparos</th>
                        <th className="py-2 px-2 font-semibold text-right">Entregues</th>
                        <th className="py-2 pl-2 font-semibold text-right">Sucesso</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1A3B54]/50">
                      {triggerPerformance.map((rule) => (
                        <tr
                          key={rule.ruleId}
                          data-testid={`perf-rule-row-${rule.ruleId}`}
                          className="hover:bg-[#071528]/60 transition"
                        >
                          <td className="py-2.5 pr-3">
                            <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[230px]">
                              {rule.ruleName}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-[230px]">
                              {rule.agentName}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span
                              className={`text-[11px] font-bold ${
                                rule.enabled ? 'text-teal-600 dark:text-teal-400' : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {rule.enabled ? 'Ativa' : 'Pausada'}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-num tabular-nums text-sky-800 dark:text-[#E0F2FE]">
                            {rule.totalExecutions}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                            {rule.deliveredCount}
                          </td>
                          <td className="py-2.5 pl-2 text-right font-mono-num tabular-nums font-extrabold">
                            <span
                              style={{ color: getSuccessBarColor(rule.successRatePct) }}
                            >
                              {formatPct(rule.successRatePct)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Right: Per-Agent Performance & Recent Auto-Responder Logs */}
        <section
          className="xl:col-span-5 apex-crm-card rounded-2xl overflow-hidden flex flex-col"
          data-testid="perf-agents-table"
        >
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0E1729] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                Desempenho por Agente de IA
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                Clique em um agente para filtrar os gráficos ou ajustar sua persona
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSubView('agentes_ia')}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:text-[#6EE7B7] cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
              <span>Agentes</span>
            </button>
          </div>

          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-5">
            {/* Agents List */}
            <div className="divide-y divide-[#1A3B54]/70">
              {agentPerformance.map((ag) => {
                const selected = agentFilter === ag.agentId;
                return (
                  <button
                    key={ag.agentId}
                    type="button"
                    data-testid={`perf-agent-row-${ag.agentId}`}
                    onClick={() => setAgentFilter(selected ? 'all' : ag.agentId)}
                    className={`w-full text-left py-3 px-2.5 -mx-2.5 rounded-xl transition cursor-pointer ${
                      selected
                        ? 'bg-gradient-to-r from-[#1D4ED8]/25 to-[#10B981]/20'
                        : 'hover:bg-[#071528]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                            {ag.agentName}
                          </span>
                          <span
                            className={`text-[10px] font-bold ${
                              ag.active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            · {ag.active ? 'Ativo' : 'Pausado'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {ag.toneLabel} · <span className="font-mono-num">{ag.model}</span> · Temp{' '}
                          <span className="font-mono-num tabular-nums">
                            {ag.temperature.toFixed(1)}
                          </span>{' '}
                          · {ag.maxOutputTokens} tok
                        </div>
                      </div>
                      <span className="text-xs font-extrabold font-mono-num tabular-nums text-teal-700 dark:text-teal-300 shrink-0">
                        {formatPct(ag.successRatePct)}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-700 dark:text-slate-200 font-mono-num tabular-nums">
                      <span>{ag.aiMessagesCount} msg(s) IA</span>
                      <span>
                        {ag.deliveredExecutions}/{ag.autoResponderExecutions} gatilho(s) entregues
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Latest Trigger Executions */}
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>Últimos Disparos Registrados</span>
                </span>
                <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono-num tabular-nums">
                  {analytics.recentTriggerLogs.length} recente(s)
                </span>
              </div>

              {analytics.recentTriggerLogs.length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Nenhum disparo registrado nesta seleção.
                </p>
              ) : (
                <div className="divide-y divide-[#1A3B54]/50">
                  {analytics.recentTriggerLogs.slice(0, 5).map((log) => (
                    <div key={log.id} className="py-2 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sky-800 dark:text-[#E0F2FE] truncate">
                          {log.ruleName}
                        </span>
                        <span
                          className={`text-[11px] font-bold whitespace-nowrap shrink-0 ${
                            log.deliveredWhatsapp ? 'text-teal-600 dark:text-teal-400' : 'text-amber-300'
                          }`}
                        >
                          {log.deliveredWhatsapp ? 'Entregue WhatsApp' : 'Registrado CRM'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                        <span className="truncate">
                          {log.contactName} · gatilho: {log.matchedKeywords.join(', ')}
                        </span>
                        <span className="font-mono-num tabular-nums shrink-0">
                          {formatDateTimeShort(log.createdAtIso)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
