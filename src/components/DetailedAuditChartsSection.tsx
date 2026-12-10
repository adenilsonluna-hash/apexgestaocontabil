import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  Download,
  FileWarning,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { AuditLogItem } from '../types/apex';
import {
  AUDIT_CATEGORY_META,
  AuditCriticalCategory,
  buildDetailedAuditAnalytics,
  buildDetailedAuditCsv,
} from '../utils/auditAnalytics';
import { todayIso } from '../utils/format';
import { triggerDownload } from '../utils/storage';

interface DetailedAuditChartsSectionProps {
  audit: AuditLogItem[];
  onNotify: (msg: string, isOk?: boolean) => void;
}

const PERIOD_OPTIONS: Array<{ value: number | 'todos'; label: string }> = [
  { value: 7, label: 'Últimos 7 dias' },
  { value: 30, label: 'Últimos 30 dias' },
  { value: 90, label: 'Últimos 90 dias' },
  { value: 'todos', label: 'Todo o histórico' },
];

const CATEGORY_OPTIONS: Array<{ value: AuditCriticalCategory | ''; label: string }> = [
  { value: '', label: 'Todas as categorias' },
  { value: 'exclusoes', label: 'Exclusões' },
  { value: 'alteracoes_contratos', label: 'Alterações de Contratos' },
  { value: 'permissoes_perfis', label: 'Permissões e Perfis' },
  { value: 'financeiro_sensivel', label: 'Financeiro / Estornos' },
  { value: 'configuracoes_sistema', label: 'Configurações e Backup' },
  { value: 'operacional', label: 'Operacional' },
];

const formatDateTimeBr = (ts: number): string => {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export function DetailedAuditChartsSection({
  audit,
  onNotify,
}: DetailedAuditChartsSectionProps) {
  const [periodDays, setPeriodDays] = useState<number | 'todos'>(30);
  const [userFilter, setUserFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<AuditCriticalCategory | ''>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showOnlyCriticalEvents, setShowOnlyCriticalEvents] = useState(true);

  const uniqueUsersList = useMemo(() => {
    const set = new Set<string>();
    for (const item of audit || []) {
      const name = (item.q || 'Sistema').trim() || 'Sistema';
      set.add(name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [audit]);

  const analytics = useMemo(
    () =>
      buildDetailedAuditAnalytics(audit, {
        periodDays,
        userFilter: userFilter || undefined,
        categoryFilter: categoryFilter || undefined,
        searchQuery: searchQuery.trim() || undefined,
      }),
    [audit, periodDays, userFilter, categoryFilter, searchQuery],
  );

  const userBarChartData = useMemo(() => {
    const withCritical = analytics.byUser.filter((u) => u.totalCritical > 0);
    const source = withCritical.length > 0 ? withCritical : analytics.byUser;
    return source.slice(0, 10).map((u) => ({
      name: u.shortUser,
      fullName: u.user,
      Exclusões: u.exclusoes,
      'Alterações de Contratos': u.alteracoes_contratos,
      'Permissões e Perfis': u.permissoes_perfis,
      'Financeiro / Estornos': u.financeiro_sensivel,
      Configurações: u.configuracoes_sistema,
      totalCritical: u.totalCritical,
    }));
  }, [analytics.byUser]);

  const eventsToDisplay = showOnlyCriticalEvents
    ? analytics.criticalEvents
    : analytics.allFilteredEvents;

  const hasFilters = Boolean(
    periodDays !== 30 || userFilter || categoryFilter || searchQuery.trim(),
  );

  const handleResetFilters = () => {
    setPeriodDays(30);
    setUserFilter('');
    setCategoryFilter('');
    setSearchQuery('');
  };

  const handleExportCsv = async () => {
    if (!eventsToDisplay.length) {
      onNotify('Não há eventos filtrados para exportar.');
      return;
    }
    const csv = buildDetailedAuditCsv(eventsToDisplay);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    await triggerDownload(`Auditoria-Detalhada-${todayIso()}.csv`, blob);
    onNotify(`Relatório de auditoria detalhada exportado (${eventsToDisplay.length} evento(s)).`, true);
  };

  return (
    <div className="space-y-4">
      {/* Header banner */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#071B2D] via-[#0A383E] to-[#0E7A5C] text-[#D4A437] flex items-center justify-center shrink-0">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Auditoria Detalhada — Monitoramento de Ações Críticas por Usuário
            </h2>
            <p className="text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
              Visualize a frequência de exclusões, alterações contratuais, mudanças de permissões e estornos financeiros por usuário do sistema.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-[#F4F6FA] dark:bg-[#081521] px-3 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpar filtros
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar CSV ({eventsToDisplay.length})
          </button>
        </div>
      </section>

      {/* Filter controls */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] p-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#A9C2CC]">
            Período analisado
            <select
              aria-label="Período analisado"
              value={String(periodDays)}
              onChange={(e) =>
                setPeriodDays(e.target.value === 'todos' ? 'todos' : Number(e.target.value))
              }
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#1E3B46] bg-[#F4F6FA] dark:bg-[#071520] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={String(opt.value)} value={String(opt.value)}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#A9C2CC]">
            Usuário do sistema
            <select
              aria-label="Filtrar por usuário"
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#1E3B46] bg-[#F4F6FA] dark:bg-[#071520] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              <option value="">Todos os usuários ({uniqueUsersList.length})</option>
              {uniqueUsersList.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#A9C2CC]">
            Tipo de ação crítica
            <select
              aria-label="Filtrar por tipo de ação crítica"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as AuditCriticalCategory | '')}
              className="mt-1 w-full rounded-lg border border-[#E0E4EC] dark:border-[#1E3B46] bg-[#F4F6FA] dark:bg-[#071520] px-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#A9C2CC]">
            Buscar na descrição
            <div className="relative mt-1">
              <Search className="h-3.5 w-3.5 text-[#7D8B9F] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ex.: contrato, excluiu, perfil..."
                className="w-full rounded-lg border border-[#E0E4EC] dark:border-[#1E3B46] bg-[#F4F6FA] dark:bg-[#071520] pl-8 pr-3 py-1.5 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>
          </label>
        </div>
      </section>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#A9C2CC]">
            <span>Ações Críticas</span>
            <AlertTriangle className="h-4 w-4 text-[#D97706]" />
          </div>
          <div className="mt-2 text-2xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
            {analytics.summary.totalCritical}
          </div>
          <div className="mt-1 text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
            {analytics.summary.criticalRate}% de {analytics.summary.totalEvents} evento(s) no período
          </div>
        </div>

        <div className="rounded-xl border border-[#DC2626]/25 dark:border-[#DC2626]/40 bg-white dark:bg-[#0D1E2B] p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#B91C1C] dark:text-[#F87171]">
            <span>Exclusões</span>
            <Trash2 className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-extrabold font-mono-num text-[#B91C1C] dark:text-[#F87171]">
            {analytics.summary.exclusoesCount}
          </div>
          <div className="mt-1 text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
            Remoções de lançamentos, docs e cadastros
          </div>
        </div>

        <div className="rounded-xl border border-[#D97706]/30 dark:border-[#D97706]/45 bg-white dark:bg-[#0D1E2B] p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#B45309] dark:text-[#FBBF24]">
            <span>Alterações de Contratos</span>
            <FileWarning className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-extrabold font-mono-num text-[#B45309] dark:text-[#FBBF24]">
            {analytics.summary.contratosCount}
          </div>
          <div className="mt-1 text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
            Aditivos, honorários, distratos e alterações
          </div>
        </div>

        <div className="rounded-xl border border-[#0E7A5C]/30 dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] p-4">
          <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[#0E7A5C] dark:text-[#34D399]">
            <span>Maior Incidência</span>
            <UserCheck className="h-4 w-4" />
          </div>
          <div
            className="mt-2 text-lg font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate"
            title={analytics.summary.topCriticalUser?.user || 'Sem ações críticas'}
          >
            {analytics.summary.topCriticalUser?.user || 'Nenhum'}
          </div>
          <div className="mt-1 text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
            {analytics.summary.topCriticalUser
              ? `${analytics.summary.topCriticalUser.count} ação(ões) crítica(s) registrada(s)`
              : `${analytics.summary.uniqueUsers} usuário(s) monitorado(s)`}
          </div>
        </div>
      </div>

      {/* Primary Chart: Frequency of critical actions per user (Recharts Stacked BarChart) */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Frequência de Ações Críticas por Usuário
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
              Comparativo empilhado de exclusões, alterações contratuais, permissões, estornos financeiros e configurações por operador.
            </p>
          </div>
          <span className="text-[11px] font-bold text-[#4B5A73] dark:text-[#A9C2CC] font-mono-num">
            {userBarChartData.length} usuário(s) no gráfico
          </span>
        </div>

        {userBarChartData.length > 0 ? (
          <div className="w-full h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={userBarChartData}
                maxBarSize={76}
                margin={{ top: 12, right: 20, left: 0, bottom: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.25} />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  axisLine={{ stroke: '#475569', strokeOpacity: 0.4 }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#94A3B8' }}
                  axisLine={{ stroke: '#475569', strokeOpacity: 0.4 }}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(14, 122, 92, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0A1926',
                    border: '1px solid #1E3B46',
                    borderRadius: '10px',
                    color: '#F1F5F9',
                    fontSize: '12px',
                  }}
                  labelFormatter={(_, payload) =>
                    (payload?.[0]?.payload?.fullName as string) || ''
                  }
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  dataKey="Exclusões"
                  stackId="crit"
                  fill={AUDIT_CATEGORY_META.exclusoes.color}
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="Alterações de Contratos"
                  stackId="crit"
                  fill={AUDIT_CATEGORY_META.alteracoes_contratos.color}
                />
                <Bar
                  dataKey="Permissões e Perfis"
                  stackId="crit"
                  fill={AUDIT_CATEGORY_META.permissoes_perfis.color}
                />
                <Bar
                  dataKey="Financeiro / Estornos"
                  stackId="crit"
                  fill={AUDIT_CATEGORY_META.financeiro_sensivel.color}
                />
                <Bar
                  dataKey="Configurações"
                  stackId="crit"
                  fill={AUDIT_CATEGORY_META.configuracoes_sistema.color}
                  radius={[5, 5, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-[220px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#A9C2CC]">
            Nenhum evento encontrado para os filtros aplicados.
          </div>
        )}
      </section>

      {/* Secondary Row: Timeline AreaChart + Category Distribution PieChart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-7 rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Evolução Temporal de Eventos Críticos
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
                Volume diário de exclusões, alterações contratuais e demais eventos sensíveis.
              </p>
            </div>
            <Activity className="h-4 w-4 text-[#0E7A5C] shrink-0" />
          </div>

          {analytics.timeline.length > 0 ? (
            <div className="w-full h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={analytics.timeline}
                  margin={{ top: 10, right: 16, left: -6, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id="auditGradDel" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#DC2626" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#DC2626" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="auditGradContract" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D97706" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#D97706" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="auditGradOther" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0284C7" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#0284C7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.25} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0A1926',
                      border: '1px solid #1E3B46',
                      borderRadius: '10px',
                      color: '#F1F5F9',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Area
                    type="monotone"
                    dataKey="exclusoes"
                    name="Exclusões"
                    stroke="#DC2626"
                    strokeWidth={2}
                    fill="url(#auditGradDel)"
                  />
                  <Area
                    type="monotone"
                    dataKey="alteracoes_contratos"
                    name="Alterações de Contratos"
                    stroke="#D97706"
                    strokeWidth={2}
                    fill="url(#auditGradContract)"
                  />
                  <Area
                    type="monotone"
                    dataKey="outrasCriticas"
                    name="Outras Críticas"
                    stroke="#0284C7"
                    strokeWidth={2}
                    fill="url(#auditGradOther)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-[220px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#A9C2CC]">
              Sem eventos no período selecionado.
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Distribuição por Criticidade
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
              Proporção entre os tipos de ações sensíveis registradas.
            </p>
          </div>

          {analytics.byCategory.length > 0 ? (
            <div className="space-y-3">
              <div className="w-full h-[175px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={analytics.byCategory}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={72}
                      paddingAngle={3}
                    >
                      {analytics.byCategory.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0A1926',
                        border: '1px solid #1E3B46',
                        borderRadius: '10px',
                        color: '#F1F5F9',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {analytics.byCategory.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() =>
                      setCategoryFilter((prev) => (prev === row.key ? '' : row.key))
                    }
                    className={`w-full flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                      categoryFilter === row.key
                        ? 'border-[#D4A437] bg-[#FDF8EC] dark:bg-[#192836]'
                        : 'border-[#E0E4EC] dark:border-[#1E3B46] bg-[#F8FAFD] dark:bg-[#081521] hover:border-[#0E7A5C]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {row.label}
                      </span>
                    </span>
                    <span className="font-mono-num font-bold text-[#4B5A73] dark:text-[#A9C2CC] shrink-0">
                      {row.count} ({row.percent}%)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-[220px] flex items-center justify-center text-sm text-[#4B5A73] dark:text-[#A9C2CC]">
              Nenhuma ação crítica registrada no período.
            </div>
          )}
        </section>
      </div>

      {/* User Risk Ranking Table */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#1E3B46] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Ranking de Frequência Crítica por Usuário
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
              Clique em um usuário para isolar seus gráficos e eventos críticos.
            </p>
          </div>
          {userFilter && (
            <button
              type="button"
              onClick={() => setUserFilter('')}
              className="text-xs font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
            >
              Mostrar todos os usuários
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#F1F3F9] dark:bg-[#102736] text-left uppercase tracking-wider text-[#4B5A73] dark:text-[#A9C2CC]">
                <th className="px-4 py-2.5">Usuário</th>
                <th className="px-3 py-2.5 text-right">Exclusões</th>
                <th className="px-3 py-2.5 text-right">Contratos</th>
                <th className="px-3 py-2.5 text-right">Permissões</th>
                <th className="px-3 py-2.5 text-right">Financ./Config.</th>
                <th className="px-3 py-2.5 text-right">Total Críticas</th>
                <th className="px-4 py-2.5 text-right">Última Ação Crítica</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B46]">
              {analytics.byUser.map((row) => {
                const isSelected = userFilter === row.user;
                return (
                  <tr
                    key={row.user}
                    onClick={() => setUserFilter(isSelected ? '' : row.user)}
                    className={`cursor-pointer transition ${
                      isSelected
                        ? 'bg-[#FDF8EC] dark:bg-[#192D3B]'
                        : 'hover:bg-[#F4F6FA] dark:hover:bg-[#112636]'
                    }`}
                  >
                    <td className="px-4 py-2.5 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {row.user}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#B91C1C] dark:text-[#F87171]">
                      {row.exclusoes}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#B45309] dark:text-[#FBBF24]">
                      {row.alteracoes_contratos}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-[#6D28D9] dark:text-[#C4B5FD]">
                      {row.permissoes_perfis}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num text-[#0369A1] dark:text-[#7DD3FC]">
                      {row.financeiro_sensivel + row.configuracoes_sistema}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {row.totalCritical}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#4B5A73] dark:text-[#A9C2CC]">
                      {row.lastCriticalAt ? formatDateTimeBr(row.lastCriticalAt) : '—'}
                    </td>
                  </tr>
                );
              })}
              {analytics.byUser.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-[#4B5A73] dark:text-[#A9C2CC]"
                  >
                    Nenhum usuário com atividade no filtro atual.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Critical Events Detailed Table */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#1E3B46] bg-white dark:bg-[#0D1E2B] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E0E4EC] dark:border-[#1E3B46] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Registro Detalhado de Eventos ({eventsToDisplay.length})
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#A9C2CC]">
              Trilha cronológica com classificação automática de criticidade.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showOnlyCriticalEvents}
              onChange={(e) => setShowOnlyCriticalEvents(e.target.checked)}
              className="h-4 w-4 rounded accent-[#0E7A5C] cursor-pointer"
            />
            <span>Exibir apenas ações críticas e sensíveis</span>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#F1F3F9] dark:bg-[#102736] text-left uppercase tracking-wider text-[#4B5A73] dark:text-[#A9C2CC]">
                <th className="px-4 py-2.5">Data / Hora</th>
                <th className="px-3 py-2.5">Usuário</th>
                <th className="px-3 py-2.5">Categoria</th>
                <th className="px-4 py-2.5">Ação Registrada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E3B46]">
              {eventsToDisplay.slice(0, 50).map((ev) => {
                const meta = AUDIT_CATEGORY_META[ev.category];
                return (
                  <tr
                    key={ev.item.id}
                    className="hover:bg-[#F4F6FA] dark:hover:bg-[#112636] transition"
                  >
                    <td className="px-4 py-2.5 font-mono-num whitespace-nowrap text-[#4B5A73] dark:text-[#A9C2CC]">
                      {formatDateTimeBr(ev.item.t)}
                    </td>
                    <td className="px-3 py-2.5 font-bold whitespace-nowrap text-[#0B1F40] dark:text-[#F1F3F8]">
                      {ev.user}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold"
                        style={{
                          borderColor: `${meta.color}55`,
                          color: meta.color,
                          backgroundColor: `${meta.color}14`,
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-sm"
                          style={{ backgroundColor: meta.color }}
                        />
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-[#0B1F40] dark:text-[#E2EDF2]">
                      {ev.item.a}
                    </td>
                  </tr>
                );
              })}
              {eventsToDisplay.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-6 text-center text-[#4B5A73] dark:text-[#A9C2CC]"
                  >
                    Nenhum evento corresponde aos filtros selecionados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
