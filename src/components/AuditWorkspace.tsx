import React, { useMemo, useState } from 'react';
import { Building2, Download, RotateCcw, Search, ShieldCheck } from 'lucide-react';
import { AuditLogItem, Client } from '../types/apex';
import {
  AUDIT_CATEGORY_META,
  AuditCategoryFilter,
  buildAuditStats,
  filterAuditLogs,
  getAuditCompanySummaries,
  getAuditUserSummaries,
} from '../utils/audit';
import { offsetIso, todayIso } from '../utils/format';

interface AuditWorkspaceProps {
  logs: AuditLogItem[];
  clients: Client[];
  officeName: string;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const formatDateTime = (ts: number): string => {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const escapeCsv = (value: string): string => {
  const safe = String(value || '').replace(/"/g, '""');
  return `"${safe}"`;
};

export const AuditWorkspace: React.FC<AuditWorkspaceProps> = ({
  logs,
  clients,
  officeName,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [selectedUser, setSelectedUser] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<AuditCategoryFilter>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const userSummaries = useMemo(() => getAuditUserSummaries(logs), [logs]);
  const companySummaries = useMemo(
    () => getAuditCompanySummaries(logs, clients, officeName),
    [logs, clients, officeName],
  );

  const filteredLogs = useMemo(
    () =>
      filterAuditLogs(logs, {
        search,
        companyId: selectedCompanyId,
        user: selectedUser,
        category: selectedCategory,
        fromDate,
        toDate,
        clients,
        providerName: officeName,
      }),
    [
      logs,
      search,
      selectedCompanyId,
      selectedUser,
      selectedCategory,
      fromDate,
      toDate,
      clients,
      officeName,
    ],
  );

  const stats = useMemo(() => buildAuditStats(filteredLogs), [filteredLogs]);

  const hasFilters = Boolean(
    search || selectedCompanyId || selectedUser || selectedCategory || fromDate || toDate,
  );

  const applyPeriod = (days: 'today' | 7 | 30 | 'all') => {
    const today = todayIso();
    if (days === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    if (days === 'today') {
      setFromDate(today);
      setToDate(today);
      return;
    }
    setFromDate(offsetIso(-days));
    setToDate(today);
  };

  const resetFilters = () => {
    setSearch('');
    setSelectedCompanyId('');
    setSelectedUser('');
    setSelectedCategory('');
    setFromDate('');
    setToDate('');
  };

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) {
      onNotify('Não há registros no filtro atual para exportar.');
      return;
    }
    const header = ['Data/Hora', 'Usuário', 'Empresa', 'Área', 'Ação registrada'];
    const rows = filteredLogs.map((item) => [
      escapeCsv(formatDateTime(item.t)),
      escapeCsv(item.q || 'Sistema'),
      escapeCsv(item.resolvedEmpresaNome),
      escapeCsv(AUDIT_CATEGORY_META[item.category].label),
      escapeCsv(item.a),
    ]);
    const csv = '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditoria-apex-${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Trilha de auditoria exportada (${filteredLogs.length} registros).`, true);
  };

  return (
    <div className="space-y-4">
      {/* Compact 4-KPI hairline strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Registros no filtro
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
            {stats.total}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Segurança e acessos
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-teal-700 dark:text-teal-400">
            {stats.securityCount}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Usuários rastreados
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
            {stats.uniqueUsersCount}
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Empresas rastreadas
          </div>
          <div className="mt-0.5 text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white">
            {stats.uniqueCompaniesCount}
          </div>
        </div>
      </div>

      {/* Unified filter bar + audit table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="audit-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por ação, usuário, código ou empresa..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 pl-8 pr-3 py-1.5 text-xs font-medium focus:border-teal-500"
              />
            </div>

            <select
              aria-label="Filtrar auditoria por empresa"
              data-testid="audit-company-filter"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold max-w-[230px] truncate"
            >
              <option value="">Todas as empresas ({companySummaries.length})</option>
              {companySummaries.map((c) => (
                <option key={c.empresaId} value={c.empresaId}>
                  {c.empresaNome} ({c.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar auditoria por usuário"
              data-testid="audit-user-filter"
              value={selectedUser}
              onChange={(e) => setSelectedUser(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold max-w-[210px] truncate"
            >
              <option value="">Todos os usuários ({userSummaries.length})</option>
              {userSummaries.map((u) => (
                <option key={u.nome} value={u.nome}>
                  {u.nome} ({u.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar auditoria por área"
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as AuditCategoryFilter)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="">Todas as áreas</option>
              <option value="sistema">Segurança / Equipe</option>
              <option value="financeiro">Financeiro</option>
              <option value="contratos">Contratos / Planos</option>
              <option value="clientes">Clientes / Portal</option>
              <option value="documentos">Guias / Docs</option>
              <option value="rh">Pessoal / Folha</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-slate-500 dark:text-slate-400">Período:</span>
              <button
                type="button"
                onClick={() => applyPeriod('today')}
                className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={() => applyPeriod(7)}
                className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                7 dias
              </button>
              <button
                type="button"
                onClick={() => applyPeriod(30)}
                className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                30 dias
              </button>
              <button
                type="button"
                onClick={() => applyPeriod('all')}
                className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Tudo
              </button>
              <input
                type="date"
                aria-label="Data inicial"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono-num"
              />
              <span className="text-slate-400">até</span>
              <input
                type="date"
                aria-label="Data final"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-mono-num"
              />
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Limpar</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exportar CSV</span>
            </button>
          </div>
        </div>

        {/* Crisp 5-column audit table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 whitespace-nowrap">Data e hora</th>
                <th className="py-2.5 px-3">Usuário</th>
                <th className="py-2.5 px-3">Empresa</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Área</th>
                <th className="py-2.5 px-4">Ação registrada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="py-10 px-4 text-center text-slate-500 dark:text-slate-400"
                  >
                    Nenhum evento de auditoria encontrado para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((item) => {
                  const meta = AUDIT_CATEGORY_META[item.category];
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                    >
                      <td className="py-2.5 px-4 align-top font-mono-num tabular-nums text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTime(item.t)}
                      </td>
                      <td className="py-2.5 px-3 align-top font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {item.q || 'Sistema'}
                      </td>
                      <td className="py-2.5 px-3 align-top">
                        <div className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
                          <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span
                            className="truncate max-w-[200px]"
                            title={item.resolvedEmpresaNome}
                          >
                            {item.resolvedEmpresaNome}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 align-top whitespace-nowrap">
                        <span
                          className={`text-[11px] font-bold ${
                            item.category === 'sistema'
                              ? 'text-teal-700 dark:text-teal-400'
                              : item.category === 'financeiro'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : item.category === 'contratos'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 align-top text-slate-700 dark:text-slate-200 leading-snug">
                        {item.a}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>Trilha contínua de acessos, alterações de permissões e operações por empresa.</span>
          </span>
          <span className="font-mono-num tabular-nums">
            {filteredLogs.length} de {logs.length} eventos
          </span>
        </div>
      </div>
    </div>
  );
};
