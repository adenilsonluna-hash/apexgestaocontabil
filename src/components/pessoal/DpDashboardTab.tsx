import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  ClipboardList,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileWarning,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { AppState, HrOfficeTaskItem, PessoalSubView } from '../../types/apex';
import { buildDpOfficeOverview, DpCompanySummaryRow } from '../../utils/dpCalculations';
import {
  exportDpManagementReportExcel,
  exportDpManagementReportPdf,
  runDpComplianceAudit,
} from '../../utils/dpIntelligence';
import { brl, formatDate, monthLabel, todayIso, uid } from '../../utils/format';
import { TAX_REGIME_SHORT_LABELS } from '../../utils/regimeObligations';
import { triggerDownload } from '../../utils/storage';
import { SectionGuideBanner } from './DpFieldHelp';

interface DpDashboardTabProps {
  state: AppState;
  selectedClientId: string;
  competencia: string;
  actorName?: string;
  canEdit?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onSelectCompany: (clientId: string, targetTab?: PessoalSubView) => void;
  onNavigateTab: (tab: PessoalSubView) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

const PAYROLL_STATUS_LABEL: Record<
  DpCompanySummaryRow['payrollStatus'],
  { text: string; tone: string }
> = {
  fechada: { text: 'Fechada', tone: 'text-emerald-700 dark:text-emerald-400' },
  em_processamento: { text: 'Em processamento', tone: 'text-amber-700 dark:text-amber-400' },
  pendente: { text: 'Não processada', tone: 'text-slate-500 dark:text-slate-400' },
};

export function DpDashboardTab({
  state,
  selectedClientId,
  competencia,
  actorName = 'Equipe APEX',
  canEdit = true,
  onUpdateState,
  onSelectCompany,
  onNavigateTab,
  onNotify,
}: DpDashboardTabProps) {
  const today = todayIso();
  const [companyQuery, setCompanyQuery] = useState('');
  const [onlyWithStaff, setOnlyWithStaff] = useState(false);

  // APEX Team Task Checklist quick form
  const [taskTitulo, setTaskTitulo] = useState('');
  const [taskVencimento, setTaskVencimento] = useState(today);
  const [taskPrioridade, setTaskPrioridade] = useState<HrOfficeTaskItem['prioridade']>('media');
  const [taskCategoria, setTaskCategoria] = useState<HrOfficeTaskItem['categoria']>('folha');

  const overview = useMemo(
    () => buildDpOfficeOverview(state, today, competencia),
    [state, today, competencia],
  );

  const complianceSummary = useMemo(() => {
    const findings = runDpComplianceAudit(
      state,
      selectedClientId || undefined,
      competencia,
      today,
    );
    return {
      total: findings.length,
      criticos: findings.filter((f) => f.severidade === 'alta').length,
      altos: findings.filter((f) => f.severidade === 'media').length,
      top: findings.slice(0, 3),
    };
  }, [state, selectedClientId, competencia, today]);

  const scopedTasks = useMemo(() => {
    return (state.hrOfficeTasks || [])
      .filter((t) => !selectedClientId || !t.cli || t.cli === selectedClientId)
      .sort((a, b) => {
        if (a.status === 'concluida' && b.status !== 'concluida') return 1;
        if (a.status !== 'concluida' && b.status === 'concluida') return -1;
        return (a.vencimento || a.prazo || '').localeCompare(b.vencimento || b.prazo || '');
      });
  }, [state.hrOfficeTasks, selectedClientId]);

  const filteredCompanies = useMemo(() => {
    const q = companyQuery.trim().toLowerCase();
    return overview.companiesBreakdown.filter((row) => {
      if (selectedClientId && row.client.id !== selectedClientId) return false;
      if (onlyWithStaff && row.totalEmployees === 0) return false;
      if (!q) return true;
      return (
        row.client.nome.toLowerCase().includes(q) ||
        (row.client.doc || '').toLowerCase().includes(q) ||
        (row.client.codigo || '').toLowerCase().includes(q)
      );
    });
  }, [overview.companiesBreakdown, selectedClientId, onlyWithStaff, companyQuery]);

  const scopedVacations = useMemo(
    () =>
      overview.vacationAlerts.filter(
        (v) => !selectedClientId || v.employee.cli === selectedClientId,
      ),
    [overview.vacationAlerts, selectedClientId],
  );

  const scopedSummary = useMemo(() => {
    if (!selectedClientId) return overview;
    const row = overview.companiesBreakdown.find((c) => c.client.id === selectedClientId);
    if (!row) return overview;
    return {
      ...overview,
      totalCompaniesServed: 1,
      totalActiveEmployees: row.activeEmployees,
      pendingAdmissionsCount: row.pendingAdmissions,
      payrollsInProcessingCount: row.payrollStatus === 'em_processamento' ? 1 : 0,
      terminationsInProgressCount: row.openTerminations,
      vacationsDueOrOverdueCount: row.vacationsAlertCount,
      activeLeavesCount: row.activeLeaves,
      pendingOrRejectedEsocialCount: row.pendingEsocialCount,
      pendingGuidesCount: row.pendingGuidesCount,
      totalPayrollMonthlyNet: row.payrollNetTotal,
    };
  }, [overview, selectedClientId]);

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateState || !taskTitulo.trim()) return;
    const item: HrOfficeTaskItem = {
      id: uid(),
      cli: selectedClientId || undefined,
      titulo: taskTitulo.trim(),
      categoria: taskCategoria,
      responsavel: actorName,
      vencimento: taskVencimento || today,
      prioridade: taskPrioridade,
      status: 'pendente',
      criadoEm: today,
    };
    onUpdateState(
      (prev) => ({ ...prev, hrOfficeTasks: [item, ...(prev.hrOfficeTasks || [])] }),
      `Criou tarefa DP: ${item.titulo}`,
    );
    setTaskTitulo('');
    onNotify?.('Tarefa adicionada ao checklist da equipe DP.', true);
  };

  const handleToggleTask = (task: HrOfficeTaskItem) => {
    if (!onUpdateState) return;
    const nextStatus: HrOfficeTaskItem['status'] =
      task.status === 'concluida' ? 'pendente' : 'concluida';
    onUpdateState((prev) => ({
      ...prev,
      hrOfficeTasks: (prev.hrOfficeTasks || []).map((t) =>
        t.id === task.id
          ? { ...t, status: nextStatus, concluidaEm: nextStatus === 'concluida' ? today : undefined }
          : t,
      ),
    }));
  };

  const handleDeleteTask = (taskId: string) => {
    if (!onUpdateState) return;
    onUpdateState((prev) => ({
      ...prev,
      hrOfficeTasks: (prev.hrOfficeTasks || []).filter((t) => t.id !== taskId),
    }));
  };

  const handleExportExcel = async () => {
    const out = exportDpManagementReportExcel(
      state,
      selectedClientId || undefined,
      competencia,
    );
    await triggerDownload(out.filename, out.blob);
    onNotify?.(`Relatório Gerencial Excel (${monthLabel(competencia)}) baixado.`, true);
  };

  const handleExportPdf = async () => {
    const out = exportDpManagementReportPdf(
      state,
      selectedClientId || undefined,
      competencia,
      state.config.prest,
    );
    await triggerDownload(out.filename, out.blob);
    onNotify?.(`Relatório Executivo PDF (${monthLabel(competencia)}) baixado.`, true);
  };

  const primaryKpis = [
    {
      label: selectedClientId ? 'Empresa Selecionada' : 'Empresas Atendidas',
      value: String(scopedSummary.totalCompaniesServed),
      sub: selectedClientId ? 'Ambiente trabalhista isolado' : 'Carteira integrada de Clientes',
      icon: Building2,
      tone: 'text-slate-900 dark:text-white',
      onClick: undefined,
    },
    {
      label: 'Funcionários Ativos',
      value: String(scopedSummary.totalActiveEmployees),
      sub: `Folha líquida (${monthLabel(competencia)}): ${brl(scopedSummary.totalPayrollMonthlyNet)}`,
      icon: Users,
      tone: 'text-teal-700 dark:text-teal-300',
      onClick: () => onNavigateTab('funcionarios'),
    },
    {
      label: 'Admissões Pendentes',
      value: String(scopedSummary.pendingAdmissionsCount),
      sub: 'Aguardando checklist e S-2200',
      icon: UserPlus,
      tone: scopedSummary.pendingAdmissionsCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white',
      onClick: () => onNavigateTab('admissoes_contratos'),
    },
    {
      label: 'Folhas em Processamento',
      value: String(scopedSummary.payrollsInProcessingCount),
      sub: `Competência ${monthLabel(competencia)}`,
      icon: FileCheck2,
      tone: 'text-slate-900 dark:text-white',
      onClick: () => onNavigateTab('folha'),
    },
  ];

  const operationalKpis = [
    {
      label: 'Rescisões em Andamento',
      value: scopedSummary.terminationsInProgressCount,
      icon: UserMinus,
      alert: scopedSummary.terminationsInProgressCount > 0,
      tab: 'rescisoes_afastamentos' as PessoalSubView,
    },
    {
      label: 'Férias Próximas / Vencidas',
      value: scopedSummary.vacationsDueOrOverdueCount,
      icon: CalendarClock,
      alert: scopedSummary.vacationsDueOrOverdueCount > 0,
      tab: 'ferias_decimo' as PessoalSubView,
    },
    {
      label: 'Afastamentos Ativos',
      value: scopedSummary.activeLeavesCount,
      icon: UserCheck,
      alert: false,
      tab: 'rescisoes_afastamentos' as PessoalSubView,
    },
    {
      label: 'eSocial Pendente / Rejeitado',
      value: scopedSummary.pendingOrRejectedEsocialCount,
      icon: Send,
      alert: scopedSummary.pendingOrRejectedEsocialCount > 0,
      tab: 'esocial' as PessoalSubView,
    },
    {
      label: 'Guias e Encargos Pendentes',
      value: scopedSummary.pendingGuidesCount,
      icon: FileWarning,
      alert: scopedSummary.pendingGuidesCount > 0,
      tab: 'encargos' as PessoalSubView,
    },
    {
      label: 'Alertas da Auditoria DP',
      value: complianceSummary.total,
      icon: ShieldAlert,
      alert: complianceSummary.criticos > 0 || complianceSummary.altos > 0,
      tab: 'auditoria' as PessoalSubView,
    },
  ];

  return (
    <div className="space-y-5" data-testid="dp-dashboard-panel">
      <SectionGuideBanner
        title="Painel Gerencial do Departamento Pessoal — Visão Rápida"
        description="Acompanhe todas as empresas da carteira APEX, pendências trabalhistas, checklist interno da equipe e exporte relatórios executivos em Excel ou PDF."
        tip="Clique em qualquer indicador abaixo ou em 'Abrir DP' em uma empresa para trabalhar no ambiente isolado dela."
      />

      {/* Management Report Quick Export Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3">
        <div className="text-xs text-slate-600 dark:text-slate-300 flex-1 min-w-[240px]">
          <strong className="text-slate-900 dark:text-white">Relatórios Gerenciais ({monthLabel(competencia)}):</strong>{' '}
          Exporte custos de folha, encargos, férias, SST e alertas de conformidade da empresa ou de toda a carteira.
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="dp-export-mgmt-excel-btn"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exportar Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            data-testid="dp-export-mgmt-pdf-btn"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-teal-700 text-xs font-semibold text-white hover:bg-slate-800 dark:hover:bg-teal-800 whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Relatório Executivo PDF</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {primaryKpis.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              disabled={!item.onClick}
              className={`text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 transition ${
                item.onClick ? 'hover:border-teal-500/60 cursor-pointer' : 'cursor-default'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span>{item.label}</span>
                <Icon className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              </div>
              <div className={`mt-1.5 text-2xl font-extrabold font-mono tabular-nums ${item.tone}`}>
                {item.value}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {item.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* Operational Indicators Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {operationalKpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigateTab(kpi.tab)}
              className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 hover:border-teal-500/60 transition cursor-pointer flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </div>
                <div
                  className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                    kpi.alert
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {kpi.value}
                </div>
              </div>
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  kpi.alert ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                }`}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>

      {/* Preventative Audit Alerts Preview */}
      {complianceSummary.total > 0 && (
        <section className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-900 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Auditoria Preventiva DP: {complianceSummary.total} ponto(s) de atenção (
                {complianceSummary.criticos} crítico(s) · {complianceSummary.altos} alto(s))
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('auditoria')}
              className="text-xs font-semibold text-rose-800 dark:text-rose-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              Abrir Auditor Completo →
            </button>
          </div>
          <div className="divide-y divide-rose-200/60 dark:divide-rose-900/40">
            {complianceSummary.top.map((item) => (
              <div key={item.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 dark:text-white">{item.titulo}</span>
                  <span className="text-slate-600 dark:text-slate-400"> · {item.empresaNome} — {item.sugestao}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab(item.targetTab)}
                  className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline whitespace-nowrap cursor-pointer"
                >
                  Corrigir
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Multi-Company Portfolio Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Carteira Multiempresas — Funcionários e Obrigações por Empresa
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clique em &ldquo;Abrir DP&rdquo; para isolar todas as 12 áreas na empresa escolhida ({monthLabel(competencia)})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="relative">
              <Search
                className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={companyQuery}
                onChange={(e) => setCompanyQuery(e.target.value)}
                placeholder="Buscar empresa ou CNPJ..."
                aria-label="Buscar empresa ou CNPJ"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 w-52 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyWithStaff}
                onChange={(e) => setOnlyWithStaff(e.target.checked)}
                className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span>Somente com funcionários</span>
            </label>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs" data-testid="dp-companies-table">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Empresa Cliente</th>
                <th className="py-2.5 px-3 text-right">Ativos</th>
                <th className="py-2.5 px-3 text-right">Admissões</th>
                <th className="py-2.5 px-3 text-right">Férias / Afast.</th>
                <th className="py-2.5 px-3">Folha ({monthLabel(competencia)})</th>
                <th className="py-2.5 px-3 text-right">eSocial Pend.</th>
                <th className="py-2.5 px-3 text-right">Guias Pend.</th>
                <th className="py-2.5 px-4 text-right">Ambiente DP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredCompanies.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    Nenhuma empresa encontrada com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filteredCompanies.map((row) => {
                  const statusMeta = PAYROLL_STATUS_LABEL[row.payrollStatus];
                  return (
                    <tr
                      key={row.client.id}
                      data-testid={`dp-company-row-${row.client.id}`}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {row.client.nome}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 font-mono tabular-nums">
                          <span>{row.client.codigo || 'CLI'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{row.client.doc || 'Sem CNPJ'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">
                            {TAX_REGIME_SHORT_LABELS[row.client.regime || 'simples_nacional']}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {row.activeEmployees}
                        {row.totalEmployees > row.activeEmployees && (
                          <span className="text-[10px] font-normal text-slate-400 ml-1">
                            / {row.totalEmployees}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            row.pendingAdmissions > 0
                              ? 'font-bold text-amber-700 dark:text-amber-400'
                              : 'text-slate-500'
                          }
                        >
                          {row.pendingAdmissions}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.vacationsAlertCount} / {row.activeLeaves}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className={`font-semibold ${statusMeta.tone}`}>{statusMeta.text}</div>
                        {row.payrollNetTotal > 0 && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            Líq. {brl(row.payrollNetTotal)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <span
                          className={
                            row.pendingEsocialCount > 0
                              ? 'font-bold text-amber-700 dark:text-amber-400'
                              : 'text-slate-500'
                          }
                        >
                          {row.pendingEsocialCount}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div
                          className={
                            row.pendingGuidesCount > 0
                              ? 'font-bold text-rose-700 dark:text-rose-400'
                              : 'text-slate-500'
                          }
                        >
                          {row.pendingGuidesCount}
                        </div>
                        {row.pendingGuidesTotal > 0 && (
                          <div className="text-[10px] text-slate-500">{brl(row.pendingGuidesTotal)}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectCompany(row.client.id, 'funcionarios')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                          >
                            <span>Abrir DP</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* APEX Internal DP Team Tasks & Checklist */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ClipboardList className="h-4 w-4 text-teal-600" aria-hidden="true" />
              <span>Checklist e Tarefas da Equipe DP ({scopedTasks.filter((t) => t.status !== 'concluida').length} pendente(s))</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Dica: anote tarefas operacionais (ex.: cobrar ASO, conferir ponto, enviar DCTFWeb) para não perder nenhum prazo da carteira.
            </p>
          </div>
        </div>

        {canEdit && onUpdateState && (
          <form onSubmit={handleAddTask} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={taskTitulo}
              onChange={(e) => setTaskTitulo(e.target.value)}
              placeholder="Nova tarefa DP (ex.: Conferir certidão Salário-Família)"
              aria-label="Título da nova tarefa DP"
              className="sm:col-span-5 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <select
              value={taskCategoria}
              onChange={(e) => setTaskCategoria(e.target.value as HrOfficeTaskItem['categoria'])}
              aria-label="Categoria da tarefa"
              className="sm:col-span-2 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="folha">Folha</option>
              <option value="admissao">Admissão</option>
              <option value="ferias">Férias</option>
              <option value="rescisao">Rescisão</option>
              <option value="esocial">eSocial</option>
              <option value="sst">SST</option>
              <option value="geral">Geral</option>
            </select>
            <input
              type="date"
              value={taskVencimento}
              onChange={(e) => setTaskVencimento(e.target.value)}
              aria-label="Data limite da tarefa"
              className="sm:col-span-2 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <select
              value={taskPrioridade}
              onChange={(e) => setTaskPrioridade(e.target.value as HrOfficeTaskItem['prioridade'])}
              aria-label="Prioridade da tarefa"
              className="sm:col-span-1 px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="alta">Alta</option>
              <option value="media">Média</option>
              <option value="baixa">Baixa</option>
            </select>
            <button
              type="submit"
              disabled={!taskTitulo.trim()}
              className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" /> Incluir
            </button>
          </form>
        )}

        {scopedTasks.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">
            Nenhuma tarefa interna lançada ainda. Use o campo acima para organizar o dia a dia da equipe DP.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {scopedTasks.slice(0, 8).map((task) => {
              const cliName = task.cli ? state.c.find((c) => c.id === task.cli)?.nome : 'Carteira Geral';
              const done = task.status === 'concluida';
              return (
                <div key={task.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={done}
                      onChange={() => handleToggleTask(task)}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span className={done ? 'line-through text-slate-400' : 'font-medium text-slate-900 dark:text-white'}>
                      {task.titulo}
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">
                      · {cliName} · Prazo {formatDate(task.vencimento)}
                    </span>
                  </label>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[10px] font-semibold uppercase ${
                        done
                          ? 'text-emerald-600'
                          : task.prioridade === 'alta'
                            ? 'text-rose-600'
                            : 'text-slate-500'
                      }`}
                    >
                      {done ? 'Concluída' : task.prioridade}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(task.id)}
                        aria-label={`Excluir tarefa ${task.titulo}`}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Vacation Alerts (Overdue / Approaching Concessive Limit) */}
      {scopedVacations.length > 0 && (
        <section className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300">
              <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Alertas de Férias Vencidas ou Próximas do Limite Concessivo (Art. 137 CLT)</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('ferias_decimo')}
              className="text-xs font-semibold text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              Programar Férias
            </button>
          </div>
          <div className="divide-y divide-amber-200/70 dark:divide-amber-900/40">
            {scopedVacations.slice(0, 6).map((alert) => {
              const companyName =
                state.c.find((c) => c.id === alert.employee.cli)?.nome || 'Empresa';
              return (
                <div
                  key={alert.employee.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {alert.employee.nome}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {' '}
                      · {companyName} · Período aquisitivo {formatDate(alert.inicioAquisitivo)} a{' '}
                      {formatDate(alert.fimAquisitivo)}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums font-semibold">
                    {alert.situacao === 'vencida' ? (
                      <span className="text-rose-700 dark:text-rose-400">
                        Vencida há {Math.abs(alert.diasAteLimite)} dia(s) · Limite{' '}
                        {formatDate(alert.limiteConcessivo)}
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-400">
                        Vence em {alert.diasAteLimite} dia(s) · Limite{' '}
                        {formatDate(alert.limiteConcessivo)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

