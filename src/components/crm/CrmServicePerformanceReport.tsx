import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Download,
  Search,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CrmApexState, CrmWhatsappLineCategory } from '../../types/crmApex';
import {
  ATTENDANT_PRESENCE_LABELS,
  normalizeWhatsappLines,
} from '../../utils/crmWhatsappMulti';
import {
  normalizeOverflowAssignments,
  normalizeOverflowRules,
  rebalanceWaitingOverflows,
} from '../../utils/crmWhatsappOverflow';
import {
  buildAttendanceReportCsv,
  computeAttendancePerformanceReport,
} from '../../utils/crmAttendanceReport';

interface CrmServicePerformanceReportProps {
  crmState: CrmApexState;
  onUpdateCrmState?: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const CrmServicePerformanceReport: React.FC<CrmServicePerformanceReportProps> = ({
  crmState,
  onUpdateCrmState,
  onNotify,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | CrmWhatsappLineCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const whatsappLines = useMemo(
    () => normalizeWhatsappLines(crmState.whatsappLines, crmState.connection.phoneNumber),
    [crmState.whatsappLines, crmState.connection.phoneNumber],
  );

  const overflowRules = useMemo(
    () => normalizeOverflowRules(crmState.overflowRules, whatsappLines),
    [crmState.overflowRules, whatsappLines],
  );

  const assignments = useMemo(
    () =>
      normalizeOverflowAssignments(crmState.overflowAssignments, {
        contacts: crmState.contacts,
        conversations: crmState.conversations,
        lines: whatsappLines,
        rules: overflowRules,
      }),
    [
      crmState.overflowAssignments,
      crmState.contacts,
      crmState.conversations,
      whatsappLines,
      overflowRules,
    ],
  );

  const report = useMemo(
    () =>
      computeAttendancePerformanceReport({
        lines: whatsappLines,
        assignments,
        conversations: crmState.conversations,
        rules: overflowRules,
        categoryFilter,
      }),
    [whatsappLines, assignments, crmState.conversations, overflowRules, categoryFilter],
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return report.rows;
    return report.rows.filter((r) =>
      `${r.attendantName} ${r.lineLabel} ${r.phoneDisplay} ${r.categoryLabel}`
        .toLowerCase()
        .includes(q),
    );
  }, [report.rows, searchQuery]);

  const handleExportCsv = () => {
    const csv = buildAttendanceReportCsv(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-performance-atendimento-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('Relatório de performance exportado em CSV.', true);
  };

  const handleAutoRebalanceQueue = () => {
    if (!onUpdateCrmState) return;
    let summaryMsg = '';
    let count = 0;
    onUpdateCrmState((prev) => {
      const currentLines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      const currentRules = normalizeOverflowRules(prev.overflowRules, currentLines);
      const currentAssignments = normalizeOverflowAssignments(prev.overflowAssignments, {
        contacts: prev.contacts,
        conversations: prev.conversations,
        lines: currentLines,
        rules: currentRules,
      });
      const result = rebalanceWaitingOverflows({
        assignments: currentAssignments,
        lines: currentLines,
        rules: currentRules,
      });
      summaryMsg = result.summary;
      count = result.rebalancedCount;
      return {
        ...prev,
        overflowAssignments: result.assignments,
      };
    });
    onNotify(summaryMsg, count > 0);
  };

  return (
    <div className="space-y-4" data-testid="crm-service-performance-report">
      {/* Header & Controls */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <h3 className="font-extrabold text-slate-900 dark:text-slate-100">
              Relatório de Performance de Atendimento
            </h3>
            <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-num tabular-nums text-xs font-bold text-teal-700 dark:text-teal-300">
              {report.rows.length} canal(is) monitorado(s)
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Tempo médio de resposta, volume de conversas transbordadas, taxa de resolução e SLA por atendente e número de WhatsApp
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Category Segmented Filter */}
          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800"
            role="group"
            aria-label="Filtrar relatório por categoria de WhatsApp"
          >
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'atendimento', label: 'Atendimento' },
                { id: 'suporte_financeiro', label: 'Suporte/Financeiro' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                data-testid={`perf-report-cat-${tab.id}`}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                  categoryFilter === tab.id
                    ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#ECFDF5]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {onUpdateCrmState && report.waitingVolume > 0 && (
            <button
              type="button"
              onClick={handleAutoRebalanceQueue}
              data-testid="perf-report-rebalance-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-xs font-extrabold text-amber-200 hover:bg-amber-500/25 transition cursor-pointer whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Redistribuir Fila ({report.waitingVolume})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            data-testid="perf-report-export-csv-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-3.5 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </section>

      {/* 4 KPI Cards */}
      <section
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        aria-label="Métricas principais de atendimento"
      >
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Tempo Médio de Resposta</span>
            <Clock className="h-4 w-4 text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100"
              data-testid="perf-kpi-avg-response"
            >
              {report.avgResponseLabel}
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
            Da entrada no transbordo até a 1ª resposta
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Volume de Transbordos</span>
            <ArrowRightLeft className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100"
              data-testid="perf-kpi-overflow-volume"
            >
              {report.totalOverflowVolume}
            </span>
            <span className="text-xs text-teal-700 dark:text-teal-300 font-mono-num tabular-nums">
              {report.activeVolume} ativa(s) · {report.waitingVolume} fila
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            {report.resolvedVolume} concluída(s) no período
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Taxa de Resolução</span>
            <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-teal-600 dark:text-teal-400"
              data-testid="perf-kpi-resolution-rate"
            >
              {report.overallResolutionRatePct}%
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              ({report.resolvedVolume}/{report.totalOverflowVolume})
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
            Percentual de transbordos finalizados
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Cumprimento de SLA</span>
            {report.slaBreachedCount > 0 ? (
              <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            )}
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className={`text-2xl font-extrabold font-mono-num tabular-nums ${
                report.slaComplianceRatePct >= 80 ? 'text-teal-600 dark:text-teal-400' : 'text-amber-300'
              }`}
              data-testid="perf-kpi-sla-rate"
            >
              {report.slaComplianceRatePct}%
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            {report.slaBreachedCount > 0
              ? `${report.slaBreachedCount} atendimento(s) acima do SLA`
              : 'Todos os canais dentro do SLA'}
          </div>
        </div>
      </section>

      {/* Recharts Visualizations */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div
          className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4"
          data-testid="perf-chart-volume"
        >
          <div className="mb-3">
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
              Volume de Transbordos vs. Resolvidas por Atendente / WhatsApp
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Comparativo direto entre demanda encaminhada e conversas encerradas
            </p>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={report.chartData}
                margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#163436" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#9AB8D3', fontSize: 11 }}
                  axisLine={{ stroke: '#1A3B54' }}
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
                    backgroundColor: '#040D1A',
                    border: '1px solid #1A3B54',
                    borderRadius: 12,
                    fontSize: 12,
                    color: '#ECFDF5',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11, color: '#9AB8D3' }} />
                <Bar
                  dataKey="transbordadas"
                  name="Transbordadas"
                  fill="#38BDF8"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="resolvidas"
                  name="Resolvidas"
                  fill="#10B981"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div
          className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4"
          data-testid="perf-chart-resolution"
        >
          <div className="mb-3">
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
              Taxa de Resolução (%) & Tempo Médio (min)
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              Eficiência de fechamento e agilidade de resposta por canal
            </p>
          </div>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={report.chartData}
                margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#163436" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#9AB8D3', fontSize: 11 }}
                  axisLine={{ stroke: '#1A3B54' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#9AB8D3', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#040D1A',
                    border: '1px solid #1A3B54',
                    borderRadius: 12,
                    fontSize: 12,
                    color: '#ECFDF5',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11, color: '#9AB8D3' }} />
                <Bar
                  dataKey="taxaResolucaoPct"
                  name="Resolução (%)"
                  fill="#34D399"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="tempoMedioMin"
                  name="Tempo Médio (min)"
                  fill="#F59E0B"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={36}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Breakdown Table by Attendant / WhatsApp */}
      <section
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
        data-testid="perf-breakdown-table"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Desempenho Detalhado por Atendente & WhatsApp
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Acompanhe volume transbordado, tempo médio de resposta e taxa de resolução individual
            </p>
          </div>

          <div className="relative">
            <Search
              className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="perf-table-search"
              placeholder="Filtrar atendente ou WhatsApp..."
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-[#6C8EAE] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none w-56"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] text-[11px] font-bold text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-3">Atendente & WhatsApp</th>
                <th className="py-2.5 px-3">Categoria</th>
                <th className="py-2.5 px-3 text-right">Transbordadas</th>
                <th className="py-2.5 px-3 text-right">Ativas / Fila</th>
                <th className="py-2.5 px-3 text-right">Resolvidas</th>
                <th className="py-2.5 px-3">Taxa de Resolução</th>
                <th className="py-2.5 px-3 text-right">Tempo Médio</th>
                <th className="py-2.5 px-3 text-right">SLA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#163436] text-xs">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-600 dark:text-slate-400">
                    Nenhum canal encontrado para o filtro aplicado.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const presenceMeta = ATTENDANT_PRESENCE_LABELS[row.attendantStatus];
                  return (
                    <tr
                      key={row.lineId}
                      data-testid={`perf-row-${row.lineId}`}
                      className="hover:bg-[#061120]/70 transition"
                    >
                      <td className="py-3 px-3">
                        <div className="font-extrabold text-slate-900 dark:text-slate-100">{row.attendantName}</div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-1.5">
                          <span>{row.lineLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
                            {row.phoneDisplay}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={presenceMeta.toneClass}>{presenceMeta.label}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-800 dark:text-slate-100 font-semibold whitespace-nowrap">
                        {row.categoryLabel}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                        {row.overflowCount}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                        {row.activeCount} /{' '}
                        <span className={row.waitingCount > 0 ? 'text-amber-300 font-bold' : ''}>
                          {row.waitingCount}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums font-bold text-teal-600 dark:text-teal-400">
                        {row.resolvedCount}
                      </td>
                      <td className="py-3 px-3 min-w-[140px]">
                        <div className="flex items-center justify-between text-[11px] font-mono-num tabular-nums mb-1">
                          <span className="font-bold text-slate-900 dark:text-slate-100">{row.resolutionRatePct}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-50 dark:bg-[#0B1120] overflow-hidden">
                          <div
                            className="h-full bg-teal-600 dark:bg-teal-500 transition-all"
                            style={{ width: `${Math.max(row.overflowCount > 0 ? 6 : 0, row.resolutionRatePct)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {row.avgResponseLabel}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num tabular-nums whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            row.slaBreachedCount > 0 ? 'text-amber-300' : 'text-teal-600 dark:text-teal-400'
                          }`}
                        >
                          {row.slaCompliancePct}%
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
