import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileCheck2,
  FileWarning,
  Scale,
  Users,
  Wallet,
} from 'lucide-react';
import {
  AppState,
  BalanceStatus,
  ClientAreaSubView,
  FinanceSubView,
  ManagementSubView,
} from '../types/apex';
import { buildOfficeExecutiveOverview } from '../utils/officeOverviewMetrics';
import { brl, todayIso } from '../utils/format';

interface AdminOfficeCommandPanelProps {
  state: AppState;
  onNavigateManagement?: (tab?: ManagementSubView) => void;
  onNavigateClientArea?: (clientId?: string, subTab?: ClientAreaSubView) => void;
  onNavigateFinance: (sub: FinanceSubView) => void;
  onNavigateAccounting?: (clientId?: string) => void;
  onNavigateFiscal?: (clientId?: string) => void;
  onNavigateHr: () => void;
}

const BALANCE_STATUS_LABEL: Record<BalanceStatus, string> = {
  pendente: 'Pendente',
  em_elaboracao: 'Em elaboração',
  concluido: 'Concluído',
  entregue: 'Entregue',
};

const BALANCE_STATUS_COLOR: Record<BalanceStatus, string> = {
  pendente: 'text-[#B03A2E] dark:text-[#FCA5A5]',
  em_elaboracao: 'text-[#9A5B04] dark:text-[#FCD34D]',
  concluido: 'text-[#14366B] dark:text-[#8BB7F6]',
  entregue: 'text-[#0E7A54] dark:text-[#34D399]',
};

export function AdminOfficeCommandPanel({
  state,
  onNavigateManagement,
  onNavigateClientArea,
  onNavigateFinance,
  onNavigateAccounting,
  onNavigateFiscal,
  onNavigateHr,
}: AdminOfficeCommandPanelProps) {
  const today = todayIso();
  const [companyFilter, setCompanyFilter] = useState<'todas' | 'pendencias' | 'regulares'>('todas');

  const exec = useMemo(() => buildOfficeExecutiveOverview(state, today), [state, today]);

  const filteredSummaries = useMemo(() => {
    if (companyFilter === 'pendencias') {
      return exec.companySummaries.filter((c) => c.status !== 'inativo' && !c.regular);
    }
    if (companyFilter === 'regulares') {
      return exec.companySummaries.filter((c) => c.status !== 'inativo' && c.regular);
    }
    return exec.companySummaries;
  }, [exec.companySummaries, companyFilter]);

  return (
    <section
      aria-label="Painel Administrativo — Visão Geral do Escritório"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            Visão Geral do Escritório &amp; Carteira de Clientes
          </h3>
          <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
            Indicadores reais consolidados de todas as empresas, documentos, obrigações, balanços e equipe
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onNavigateManagement && (
            <button
              type="button"
              onClick={() => onNavigateManagement('checklist')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer"
            >
              <ClipboardList className="h-3.5 w-3.5 text-[#8A6512] dark:text-[#E5BD59]" />
              Checklist &amp; Pendências ({exec.pendingsByArea.totalAbertas})
            </button>
          )}
          {onNavigateClientArea && state.c[0] && (
            <button
              type="button"
              onClick={() => onNavigateClientArea(state.c[0].id, 'espelho')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-extrabold hover:brightness-110 transition cursor-pointer"
            >
              Abrir Raio-X da Empresa
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Row 1: 4 Real-Data Executive Governance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* 1. Empresas & Regularidade */}
        <button
          type="button"
          onClick={() => onNavigateManagement?.('clientes')}
          className="text-left rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 hover:border-[#D4A437] transition cursor-pointer space-y-2.5 shadow-[0_8px_22px_-20px_rgba(6,17,36,0.45)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              Empresas na Carteira
            </span>
            <Building2 className="h-4 w-4 text-[#14366B] dark:text-[#E5BD59]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono-num text-2xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {exec.companies.total}
            </span>
            <span className="text-xs font-bold text-[#0E7A54] dark:text-[#34D399]">
              {exec.companies.regulares} regular(es)
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] text-[11px]">
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Ativas</div>
              <div className="font-mono-num font-extrabold text-[#0E7A54] dark:text-[#34D399]">
                {exec.companies.ativas}
              </div>
            </div>
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Implantação</div>
              <div className="font-mono-num font-extrabold text-[#9A5B04] dark:text-[#FCD34D]">
                {exec.companies.emImplantacao}
              </div>
            </div>
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Inativas</div>
              <div className="font-mono-num font-extrabold text-[#64748B] dark:text-[#94A3B8]">
                {exec.companies.inativas}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
            Com pendências:{' '}
            <strong className={exec.companies.comPendencias > 0 ? 'text-[#B03A2E] dark:text-[#FCA5A5]' : 'text-[#0E7A54]'}>
              {exec.companies.comPendencias} empresa(s)
            </strong>
          </div>
        </button>

        {/* 2. Documentos & Conferência */}
        <button
          type="button"
          onClick={() => onNavigateClientArea?.(state.c[0]?.id, 'docs')}
          className="text-left rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 hover:border-[#D4A437] transition cursor-pointer space-y-2.5 shadow-[0_8px_22px_-20px_rgba(6,17,36,0.45)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              Documentos &amp; Conferência
            </span>
            <FileCheck2 className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono-num text-2xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {exec.documents.completos}
            </span>
            <span className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              conferidos
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] text-[11px]">
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Faltantes</div>
              <div className="font-mono-num font-extrabold text-[#B03A2E] dark:text-[#FCA5A5]">
                {exec.documents.faltantes}
              </div>
            </div>
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Aguard. conferência</div>
              <div className="font-mono-num font-extrabold text-[#9A5B04] dark:text-[#FCD34D]">
                {exec.documents.aguardandoConferencia}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
            Total na base:{' '}
            <strong className="font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
              {exec.documents.totalArquivos} arquivo(s)
            </strong>
          </div>
        </button>

        {/* 3. Pendências Fiscais, Contábeis e Trabalhistas */}
        <button
          type="button"
          onClick={() => onNavigateManagement?.('checklist')}
          className="text-left rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 hover:border-[#D4A437] transition cursor-pointer space-y-2.5 shadow-[0_8px_22px_-20px_rgba(6,17,36,0.45)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              Pendências por Departamento
            </span>
            <FileWarning className="h-4 w-4 text-[#B03A2E] dark:text-[#FCA5A5]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono-num text-2xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {exec.pendingsByArea.totalAbertas}
            </span>
            <span className="text-xs font-bold text-[#9A5B04] dark:text-[#FCD34D]">
              {exec.pendingsByArea.aguardandoCliente} aguard. cliente
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] text-[11px]">
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Fiscal</div>
              <div className="font-mono-num font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {exec.pendingsByArea.fiscal}
              </div>
            </div>
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Contábil</div>
              <div className="font-mono-num font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {exec.pendingsByArea.contabil}
              </div>
            </div>
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Trabalhista</div>
              <div className="font-mono-num font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {exec.pendingsByArea.trabalhista}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
            Cadastro &amp; Docs:{' '}
            <strong className="font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
              {exec.pendingsByArea.cadastroEDocs}
            </strong>
          </div>
        </button>

        {/* 4. Obrigações & Prazos */}
        <button
          type="button"
          onClick={() => onNavigateFiscal?.()}
          className="text-left rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 hover:border-[#D4A437] transition cursor-pointer space-y-2.5 shadow-[0_8px_22px_-20px_rgba(6,17,36,0.45)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              Obrigações &amp; Prazos
            </span>
            <Clock className="h-4 w-4 text-[#9A5B04] dark:text-[#FCD34D]" />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={`font-mono-num text-2xl font-extrabold ${
                exec.obligations.vencidas > 0
                  ? 'text-[#B03A2E] dark:text-[#FCA5A5]'
                  : 'text-[#0E7A54] dark:text-[#34D399]'
              }`}
            >
              {exec.obligations.vencidas}
            </span>
            <span className="text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              vencida(s)
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E7EEF7] dark:border-[#192C4A] text-[11px]">
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Próx. 15 dias</div>
              <div className="font-mono-num font-extrabold text-[#9A5B04] dark:text-[#FCD34D]">
                {exec.obligations.proximasVencimento}
              </div>
            </div>
            <div>
              <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Cumpridas</div>
              <div className="font-mono-num font-extrabold text-[#0E7A54] dark:text-[#34D399]">
                {exec.obligations.cumpridas}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
            Somente obrigações aplicáveis ao regime de cada empresa
          </div>
        </button>
      </div>

      {/* Row 2: Balanços + Faturamento/Honorários/Inadimplência + Produtividade da Equipe */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 5. Balanços Patrimoniais */}
        <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" />
              <div>
                <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  Balanços — Exercício {exec.currentYear}
                </h4>
                <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {exec.balances.totalAplicaveis} empresa(s) obrigada(s) ao balanço
                </p>
              </div>
            </div>
            {onNavigateAccounting && (
              <button
                type="button"
                onClick={() => onNavigateAccounting()}
                className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
              >
                Contábil
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">Pendentes</div>
              <div className="mt-0.5 font-mono-num text-lg font-extrabold text-[#B03A2E] dark:text-[#FCA5A5]">
                {exec.balances.pendente}
              </div>
            </div>
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">Em elaboração</div>
              <div className="mt-0.5 font-mono-num text-lg font-extrabold text-[#9A5B04] dark:text-[#FCD34D]">
                {exec.balances.emElaboracao}
              </div>
            </div>
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">Concluídos</div>
              <div className="mt-0.5 font-mono-num text-lg font-extrabold text-[#14366B] dark:text-[#8BB7F6]">
                {exec.balances.concluido}
              </div>
            </div>
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">Entregues</div>
              <div className="mt-0.5 font-mono-num text-lg font-extrabold text-[#0E7A54] dark:text-[#34D399]">
                {exec.balances.entregue}
              </div>
            </div>
          </div>
        </div>

        {/* 6. Faturamento, Honorários, Recebimentos e Inadimplência */}
        <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" />
              <div>
                <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  Faturamento &amp; Honorários
                </h4>
                <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Competência {exec.currentMonth} · dados reais do financeiro
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateFinance('receber')}
              className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
            >
              Receber
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">Faturamento mês</div>
              <div className="mt-0.5 font-mono-num text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {brl(exec.financial.faturamentoMes)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">Honorários (MRR)</div>
              <div className="mt-0.5 font-mono-num text-sm font-extrabold text-[#14366B] dark:text-[#8BB7F6]">
                {brl(exec.financial.honorariosMrr)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">Recebimentos mês</div>
              <div className="mt-0.5 font-mono-num text-sm font-extrabold text-[#0E7A54] dark:text-[#34D399]">
                {brl(exec.financial.recebimentosMes)}
              </div>
            </div>
            <div className="rounded-xl bg-[#F6F9FD] dark:bg-[#0A162B] border border-[#E3EAF4] dark:border-[#1B3050] p-2.5">
              <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                Inadimplência ({exec.financial.inadimplenciaPct}%)
              </div>
              <div
                className={`mt-0.5 font-mono-num text-sm font-extrabold ${
                  exec.financial.inadimplenciaValor > 0
                    ? 'text-[#B03A2E] dark:text-[#FCA5A5]'
                    : 'text-[#0E7A54] dark:text-[#34D399]'
                }`}
              >
                {brl(exec.financial.inadimplenciaValor)}
              </div>
            </div>
          </div>
        </div>

        {/* 7. Tarefas Pendentes & Produtividade da Equipe */}
        <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#14366B] dark:text-[#8BB7F6]" />
              <div>
                <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  Produtividade da Equipe
                </h4>
                <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {exec.tasksAndTeam.pendentes} pendente(s) · {exec.tasksAndTeam.concluidas} concluída(s) ·{' '}
                  <strong className="font-mono-num">{exec.tasksAndTeam.produtividadeGeralPct}%</strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onNavigateHr}
              className="text-xs font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
            >
              DP
            </button>
          </div>

          <div className="space-y-2 max-h-[150px] overflow-y-auto pr-1">
            {exec.tasksAndTeam.porResponsavel.length > 0 ? (
              exec.tasksAndTeam.porResponsavel.slice(0, 4).map((member) => (
                <div key={member.responsavel} className="space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                      {member.responsavel}
                    </span>
                    <span className="font-mono-num text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] shrink-0">
                      {member.concluidas}/{member.total} ({member.produtividadePct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-[#E3EAF4] dark:bg-[#192C4A] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0E7A54] dark:bg-[#34D399]"
                      style={{ width: `${member.produtividadePct}%` }}
                    />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Nenhuma tarefa atribuída no momento.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Row 3: Quick Portfolio Compliance Table with 1-Click Raio-X Drill-Down */}
      <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Situação Consolidada por Empresa (Acesso Direto ao Raio-X)
            </h4>
            <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Clique em qualquer empresa para abrir seu Raio-X completo, documentos, balanço e pendências
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-[#F1F3F9] dark:bg-[#132542] p-1 border border-[#DCE5F2] dark:border-[#1B3050] text-xs">
            {(
              [
                ['todas', `Todas (${exec.companySummaries.length})`],
                ['pendencias', `Com pendências (${exec.companies.comPendencias})`],
                ['regulares', `Regulares (${exec.companies.regulares})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCompanyFilter(key)}
                className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                  companyFilter === key
                    ? 'bg-white dark:bg-[#0D1B33] text-[#0A1D3B] dark:text-[#F1F5FB] shadow-xs'
                    : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="bg-[#F6F9FD] dark:bg-[#11223E] text-left font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                <th className="px-4 py-2.5">Empresa</th>
                <th className="px-4 py-2.5">Situação</th>
                <th className="px-4 py-2.5 text-center">Pendências</th>
                <th className="px-4 py-2.5 text-center">Docs Faltantes</th>
                <th className="px-4 py-2.5 text-center">Conferência</th>
                <th className="px-4 py-2.5">Balanço {exec.currentYear}</th>
                <th className="px-4 py-2.5 text-right">Acesso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A]">
              {filteredSummaries.slice(0, 8).map((row) => (
                <tr
                  key={row.clientId}
                  className="hover:bg-[#F6F9FD] dark:hover:bg-[#132542]/60 transition"
                >
                  <td className="px-4 py-2.5 font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    <div>{row.clientName}</div>
                    <div className="text-[11px] font-medium text-[#4A5E7A] dark:text-[#9DB2CE]">
                      {row.status === 'em_implantacao'
                        ? 'Em implantação'
                        : row.status === 'inativo'
                          ? 'Inativa'
                          : 'Ativa'}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    {row.regular ? (
                      <span className="inline-flex items-center gap-1 font-bold text-[#0E7A54] dark:text-[#34D399]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Regular
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-bold text-[#B03A2E] dark:text-[#FCA5A5]">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Com pendências
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono-num font-bold">
                    <span
                      className={
                        row.atrasadasCount > 0
                          ? 'text-[#B03A2E] dark:text-[#FCA5A5]'
                          : 'text-[#0A1D3B] dark:text-[#F1F5FB]'
                      }
                    >
                      {row.pendenciasCount}
                    </span>
                    {row.atrasadasCount > 0 && (
                      <span className="block text-[10px] text-[#B03A2E] dark:text-[#FCA5A5]">
                        {row.atrasadasCount} atras.
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono-num font-bold">
                    {row.documentosFaltantes}
                  </td>
                  <td className="px-4 py-2.5 text-center font-mono-num font-bold">
                    <span
                      className={
                        row.aguardandoConferencia > 0
                          ? 'text-[#9A5B04] dark:text-[#FCD34D]'
                          : 'text-[#0E7A54] dark:text-[#34D399]'
                      }
                    >
                      {row.aguardandoConferencia}
                    </span>
                  </td>
                  <td className={`px-4 py-2.5 font-bold ${BALANCE_STATUS_COLOR[row.balanceStatus]}`}>
                    {BALANCE_STATUS_LABEL[row.balanceStatus]}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {onNavigateClientArea && (
                      <button
                        type="button"
                        onClick={() => onNavigateClientArea(row.clientId, 'espelho')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#243B5E] px-2.5 py-1 text-[11px] font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] cursor-pointer"
                      >
                        Raio-X
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {filteredSummaries.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]"
                  >
                    Nenhuma empresa corresponde ao filtro selecionado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
