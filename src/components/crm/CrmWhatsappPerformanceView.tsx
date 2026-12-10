import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Clock,
  GitBranch,
  MessageSquare,
  QrCode,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import type { CrmApexState, CrmApexSubView } from '../../types/crmApex';
import type { WhatsappBridgeClientSnapshot } from './CrmWhatsappConnectView';
import { normalizeWhatsappLines } from '../../utils/crmWhatsappMulti';
import { SECTOR_ROUTING_STRATEGY_META } from '../../utils/crmSectorRouting';
import {
  computeWhatsappPerformanceReport,
  formatDurationCompact,
  type CrmWhatsappPerformancePeriod,
} from '../../utils/crmWhatsappPerformance';

interface CrmWhatsappPerformanceViewProps {
  crmState: CrmApexState;
  sessions: WhatsappBridgeClientSnapshot[];
  onRefreshStatus: () => Promise<void> | void;
  onNavigateSubView: (sub: CrmApexSubView) => void;
  onOpenSectorRoutingSettings: () => void;
}

const PERIOD_OPTIONS: Array<{ id: CrmWhatsappPerformancePeriod; label: string }> = [
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'todos', label: 'Todo o período' },
];

const SECTOR_BAR_COLORS = [
  '#0D9488', // teal
  '#0284C7', // sky
  '#D97706', // amber
  '#4F46E5', // indigo
  '#059669', // emerald
  '#64748B', // slate
];

export const CrmWhatsappPerformanceView: React.FC<CrmWhatsappPerformanceViewProps> = ({
  crmState,
  sessions,
  onRefreshStatus,
  onNavigateSubView,
  onOpenSectorRoutingSettings,
}) => {
  const [period, setPeriod] = useState<CrmWhatsappPerformancePeriod>('30d');
  const [selectedLineId, setSelectedLineId] = useState<string>('all');
  const [refreshing, setRefreshing] = useState(false);

  const whatsappLines = useMemo(
    () => normalizeWhatsappLines(crmState.whatsappLines, crmState.connection?.phoneNumber),
    [crmState.whatsappLines, crmState.connection?.phoneNumber],
  );

  const report = useMemo(
    () =>
      computeWhatsappPerformanceReport({
        crmState,
        sessions,
        period,
        selectedLineId,
      }),
    [crmState, sessions, period, selectedLineId],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  const formatAxisLabel = (label: string) => {
    const firstPart = label.split('·')[0]?.trim() || label;
    return firstPart.length > 15 ? `${firstPart.slice(0, 14)}…` : firstPart;
  };

  const numberVolumeChartData = useMemo(
    () =>
      report.messagesByNumber.map((row) => ({
        name: formatAxisLabel(row.label),
        fullName: row.label,
        phone: row.phoneNumber,
        Recebidas: row.received,
        Enviadas: row.sent,
        Total: row.total,
      })),
    [report.messagesByNumber],
  );

  const responseTimeChartData = useMemo(
    () =>
      report.messagesByNumber.map((row) => ({
        name: formatAxisLabel(row.label),
        fullName: row.label,
        phone: row.phoneNumber,
        tempoSegundos: row.avgResponseSeconds,
        withinSla: row.avgResponseSeconds <= report.slaTargetSeconds,
      })),
    [report.messagesByNumber, report.slaTargetSeconds],
  );

  const sectorVolumeChartData = useMemo(
    () =>
      report.attendancesBySector.map((row) => ({
        sector: row.sectorName,
        Atendimentos: row.routedCount,
        sharePercent: row.sharePercent,
        avgResponseSeconds: row.avgResponseSeconds,
      })),
    [report.attendancesBySector],
  );

  return (
    <div className="space-y-4" data-testid="crm-whatsapp-performance-view">
      {/* Header & Filters Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
            Performance WhatsApp
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Volume de mensagens por número conectado, tempo médio de resposta e atendimentos direcionados por setor configurado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5"
            role="group"
            aria-label="Período de análise"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`perf-wa-period-${opt.id}`}
                onClick={() => setPeriod(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  period === opt.id
                    ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filtrar por número de WhatsApp"
            value={selectedLineId}
            onChange={(e) => setSelectedLineId(e.target.value)}
            data-testid="perf-wa-line-filter"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
          >
            <option value="all">Todos os números ({whatsappLines.length})</option>
            {whatsappLines.map((line) => (
              <option key={line.id} value={line.id}>
                {line.label} · {line.phoneNumber}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenSectorRoutingSettings}
            data-testid="perf-wa-open-sector-rules-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <GitBranch className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Regras de Setor</span>
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            data-testid="perf-wa-refresh-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        data-testid="perf-wa-kpi-strip"
      >
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>Volume de Mensagens</span>
            <MessageSquare className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white font-mono-num tabular-nums">
            {report.summary.totalMessages.toLocaleString('pt-BR')}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
            Recebidas {report.summary.totalReceived} · Enviadas {report.summary.totalSent}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>Tempo Médio de Resposta</span>
            <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white font-mono-num tabular-nums">
            {formatDurationCompact(report.summary.avgResponseSeconds)}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
            Meta SLA {formatDurationCompact(report.slaTargetSeconds)} · {report.summary.slaCompliancePercent}% no prazo
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>Atendimentos por Setor</span>
            <GitBranch className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white font-mono-num tabular-nums">
            {report.summary.totalRoutedAttendances.toLocaleString('pt-BR')}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
            {report.summary.activeSectorsCount} setor(es) ativo(s) configurado(s)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
            <span>Números Conectados</span>
            <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white font-mono-num tabular-nums">
            {report.summary.connectedNumbersCount} / {report.summary.totalNumbersCount}
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">
              Sessões ativas no CRM
            </span>
            <button
              type="button"
              onClick={() => onNavigateSubView('whatsapp')}
              className="inline-flex items-center gap-1 font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
            >
              <QrCode className="h-3 w-3" />
              <span>Conectar</span>
            </button>
          </div>
        </div>
      </div>

      {/* Row 1 Charts: Volume per Number + Average Response Time per Number */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Chart 1: Volume de Mensagens por Número */}
        <div
          className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-3"
          data-testid="perf-wa-chart-messages-by-number"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Volume de Mensagens por Número de WhatsApp
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Comparativo de mensagens recebidas e enviadas por cada conta configurada
              </p>
            </div>
            <span className="text-[11px] font-mono-num tabular-nums font-semibold text-slate-500 dark:text-slate-400">
              {report.messagesByNumber.length} número(s)
            </span>
          </div>

          <div className="h-[270px] w-full text-slate-600 dark:text-slate-300">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={numberVolumeChartData}
                margin={{ top: 8, right: 12, left: -8, bottom: 8 }}
                barGap={4}
              >
                <CartesianGrid stroke="#94A3B8" strokeOpacity={0.2} vertical={false} />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tick={{ fill: 'currentColor', fontSize: 11 }}
                  axisLine={{ stroke: '#94A3B8', strokeOpacity: 0.35 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: 'currentColor', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0]?.payload as (typeof numberVolumeChartData)[number];
                    return (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 shadow-md text-xs text-slate-800 dark:text-slate-100 space-y-1">
                        <div className="font-extrabold">{item.fullName}</div>
                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          {item.phone}
                        </div>
                        <div className="pt-1 flex items-center justify-between gap-4 font-mono-num tabular-nums">
                          <span className="text-teal-700 dark:text-teal-300 font-semibold">
                            Recebidas: {item.Recebidas}
                          </span>
                          <span className="text-sky-700 dark:text-sky-300 font-semibold">
                            Enviadas: {item.Enviadas}
                          </span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }}
                />
                <Bar
                  dataKey="Recebidas"
                  fill="#0D9488"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                />
                <Bar
                  dataKey="Enviadas"
                  fill="#0284C7"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={36}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart 2: Tempo Médio de Resposta por Número */}
        <div
          className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-3"
          data-testid="perf-wa-chart-response-time"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Tempo Médio de Resposta por Número
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Segundos entre mensagem do cliente e resposta (linha tracejada = SLA 3 min)
              </p>
            </div>
            <span className="text-[11px] font-mono-num tabular-nums font-bold text-teal-700 dark:text-teal-300">
              Média {formatDurationCompact(report.summary.avgResponseSeconds)}
            </span>
          </div>

          <div className="h-[270px] w-full text-slate-600 dark:text-slate-300">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={responseTimeChartData}
                margin={{ top: 14, right: 12, left: -4, bottom: 8 }}
              >
                <CartesianGrid stroke="#94A3B8" strokeOpacity={0.2} vertical={false} />
                <XAxis
                  dataKey="name"
                  interval={0}
                  tick={{ fill: 'currentColor', fontSize: 11 }}
                  axisLine={{ stroke: '#94A3B8', strokeOpacity: 0.35 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  domain={[
                    0,
                    (dataMax: number) =>
                      Math.max(Math.ceil((dataMax || 0) / 30) * 30 + 30, report.slaTargetSeconds + 30),
                  ]}
                  tickFormatter={(v) => `${v}s`}
                  tick={{ fill: 'currentColor', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <ReferenceLine
                  y={report.slaTargetSeconds}
                  stroke="#D97706"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  label={{
                    value: `SLA ${report.slaTargetSeconds}s`,
                    position: 'insideTopRight',
                    fill: '#D97706',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0]?.payload as (typeof responseTimeChartData)[number];
                    return (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 shadow-md text-xs text-slate-800 dark:text-slate-100 space-y-1">
                        <div className="font-extrabold">{item.fullName}</div>
                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          {item.phone}
                        </div>
                        <div className="pt-0.5 font-mono-num tabular-nums font-bold text-teal-700 dark:text-teal-300">
                          Tempo médio: {formatDurationCompact(item.tempoSegundos)} ({item.tempoSegundos}s)
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="tempoSegundos" radius={[4, 4, 0, 0]} maxBarSize={42}>
                  {responseTimeChartData.map((entry, idx) => (
                    <Cell
                      key={`rt-${idx}`}
                      fill={entry.withinSla ? '#0D9488' : '#D97706'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Volume de Atendimentos Direcionados por Setor + Tabela de Setores */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Chart 3: Horizontal BarChart by Configured Sector */}
        <div
          className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-3"
          data-testid="perf-wa-chart-by-sector"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Atendimentos Direcionados por Setor Configurado
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Distribuição de atendimentos recebidos conforme regras de setor ativas
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenSectorRoutingSettings}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
            >
              <span>Editar setores</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          <div className="h-[250px] w-full text-slate-600 dark:text-slate-300">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={sectorVolumeChartData}
                layout="vertical"
                margin={{ top: 6, right: 20, left: 10, bottom: 6 }}
              >
                <CartesianGrid stroke="#94A3B8" strokeOpacity={0.2} horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fill: 'currentColor', fontSize: 11 }}
                  axisLine={{ stroke: '#94A3B8', strokeOpacity: 0.35 }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="sector"
                  width={110}
                  tick={{ fill: 'currentColor', fontSize: 11, fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const item = payload[0]?.payload as (typeof sectorVolumeChartData)[number];
                    return (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-2 shadow-md text-xs text-slate-800 dark:text-slate-100 space-y-1">
                        <div className="font-extrabold">{item.sector}</div>
                        <div className="font-mono-num tabular-nums">
                          Atendimentos: <strong>{item.Atendimentos}</strong> ({item.sharePercent}%)
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          Tempo médio: {formatDurationCompact(item.avgResponseSeconds)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="Atendimentos" radius={[0, 4, 4, 0]} maxBarSize={28}>
                  {sectorVolumeChartData.map((_, idx) => (
                    <Cell
                      key={`sec-${idx}`}
                      fill={SECTOR_BAR_COLORS[idx % SECTOR_BAR_COLORS.length]}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Sector Breakdown Data Grid */}
        <div
          className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden flex flex-col"
          data-testid="perf-wa-sector-table"
        >
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Detalhamento por Setor
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Volume, participação, tempo médio e WhatsApps vinculados a cada setor
              </p>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-3.5 py-2.5 font-bold">Setor</th>
                  <th className="px-3.5 py-2.5 font-bold text-right">Atend.</th>
                  <th className="px-3.5 py-2.5 font-bold text-right">%</th>
                  <th className="px-3.5 py-2.5 font-bold text-right">Tempo Médio</th>
                  <th className="px-3.5 py-2.5 font-bold">Estratégia / WhatsApps</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {report.attendancesBySector.map((row) => (
                  <tr
                    key={row.sectorId}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition"
                  >
                    <td className="px-3.5 py-2.5 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {row.sectorName}
                      {!row.active && (
                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                          (pausado)
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                      {row.routedCount}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                      {row.sharePercent}%
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums text-slate-700 dark:text-slate-200">
                      {formatDurationCompact(row.avgResponseSeconds)}
                    </td>
                    <td className="px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {SECTOR_ROUTING_STRATEGY_META[row.routingStrategy].shortLabel}
                      </span>
                      {row.linkedWhatsappLabels.length > 0 && (
                        <span> · {row.linkedWhatsappLabels.join(', ')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Per-Number Operational Summary Table */}
      <div
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
        data-testid="perf-wa-numbers-table"
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Desempenho Consolidado por Número de WhatsApp
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Métricas individuais de cada aparelho cadastrado no CRM
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
              <tr>
                <th className="px-3.5 py-2.5 font-bold">Conta / Número</th>
                <th className="px-3.5 py-2.5 font-bold">Departamento</th>
                <th className="px-3.5 py-2.5 font-bold">Status</th>
                <th className="px-3.5 py-2.5 font-bold text-right">Recebidas</th>
                <th className="px-3.5 py-2.5 font-bold text-right">Enviadas</th>
                <th className="px-3.5 py-2.5 font-bold text-right">Total</th>
                <th className="px-3.5 py-2.5 font-bold text-right">Tempo Médio</th>
                <th className="px-3.5 py-2.5 font-bold text-right">Chats Ativos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {report.messagesByNumber.map((row) => (
                <tr
                  key={row.lineId}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition"
                >
                  <td className="px-3.5 py-2.5">
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {row.label}
                    </div>
                    <div className="text-[11px] font-mono-num tabular-nums text-slate-500 dark:text-slate-400">
                      {row.phoneNumber}
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300">
                    {row.department}
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <span
                      className={`text-[11px] font-bold ${
                        row.connected
                          ? 'text-teal-700 dark:text-teal-300'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {row.connected ? 'Conectado' : 'Aguardando QR'}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums text-slate-800 dark:text-slate-200">
                    {row.received}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums text-slate-800 dark:text-slate-200">
                    {row.sent}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-white">
                    {row.total}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums text-slate-700 dark:text-slate-200">
                    {formatDurationCompact(row.avgResponseSeconds)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums text-slate-700 dark:text-slate-200">
                    {row.activeChats}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
