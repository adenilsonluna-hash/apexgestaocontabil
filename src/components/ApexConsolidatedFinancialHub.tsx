import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Landmark,
  Search,
  Wallet,
} from 'lucide-react';
import {
  AppState,
  ClientAreaSubView,
  FinanceSubView,
} from '../types/apex';
import {
  buildApexConsolidatedFinancials,
  buildConsolidatedStatementCsv,
  ConsolidationPeriodPreset,
} from '../utils/apexFinancialConsolidation';
import { brl, formatDate, todayIso } from '../utils/format';
import { triggerDownload } from '../utils/storage';
import { StatusLabel } from './StatusBadge';

type HubTab = 'resumo' | 'empresas' | 'extrato';

interface ApexConsolidatedFinancialHubProps {
  state: AppState;
  today?: string;
  compact?: boolean;
  defaultTab?: HubTab;
  onNavigateFinance?: (sub: FinanceSubView, clientId?: string) => void;
  onNavigateClientArea?: (clientId?: string, subTab?: ClientAreaSubView) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

const PERIOD_OPTIONS: ReadonlyArray<{ id: ConsolidationPeriodPreset; label: string }> = [
  { id: 'mes', label: 'Mês atual' },
  { id: 'trimestre', label: 'Trimestre' },
  { id: 'ano', label: 'Ano' },
  { id: 'tudo', label: 'Tudo' },
];

export function ApexConsolidatedFinancialHub({
  state,
  today: propToday,
  compact = false,
  defaultTab = 'resumo',
  onNavigateFinance,
  onNavigateClientArea,
  onNotify,
}: ApexConsolidatedFinancialHubProps) {
  const today = propToday || todayIso();
  const [period, setPeriod] = useState<ConsolidationPeriodPreset>('mes');
  const [activeTab, setActiveTab] = useState<HubTab>(defaultTab);
  const [statementClientId, setStatementClientId] = useState<string>('');
  const [statementType, setStatementType] = useState<'todos' | 'receita' | 'despesa'>('todos');
  const [statementStatus, setStatementStatus] = useState<
    'todos' | 'realizado' | 'aberto' | 'vencido'
  >('todos');
  const [statementSearch, setStatementSearch] = useState<string>('');
  const [includeInternal, setIncludeInternal] = useState<boolean>(false);

  const consolidated = useMemo(
    () =>
      buildApexConsolidatedFinancials(state, {
        period,
        clientId: activeTab === 'extrato' ? statementClientId : '',
        includeIntercompanyInStatement: includeInternal,
        refToday: today,
      }),
    [state, period, activeTab, statementClientId, includeInternal, today],
  );

  const filteredStatement = useMemo(() => {
    const q = statementSearch.trim().toLowerCase();
    return consolidated.extrato.filter((row) => {
      if (statementType !== 'todos' && row.tipo !== statementType) return false;
      if (statementStatus === 'realizado' && row.status !== 'realizado') return false;
      if (statementStatus === 'aberto' && row.status !== 'aberto' && row.status !== 'parcial') {
        return false;
      }
      if (statementStatus === 'vencido' && row.status !== 'vencido') return false;
      if (q) {
        const hay = `${row.empresaCodigo} ${row.empresaNome} ${row.descricao} ${row.categoria} ${row.origem} ${row.forma}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [consolidated.extrato, statementType, statementStatus, statementSearch]);

  const selfClient = consolidated.selfOfficeClient;
  const maxFlowBar = Math.max(
    consolidated.caixa.entradasPeriodo,
    consolidated.caixa.saidasPeriodo,
    1,
  );
  const inBarPct = Math.round((consolidated.caixa.entradasPeriodo / maxFlowBar) * 100);
  const outBarPct = Math.round((consolidated.caixa.saidasPeriodo / maxFlowBar) * 100);

  const handleExportStatementCsv = async () => {
    try {
      const csv = buildConsolidatedStatementCsv(filteredStatement, consolidated);
      const filename = `extrato-consolidado-apex-${period}-${today}.csv`;
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      await triggerDownload(filename, blob);
      onNotify?.(`Extrato consolidado exportado (${filename}).`, true);
    } catch {
      onNotify?.('Não foi possível exportar o extrato consolidado em CSV.');
    }
  };

  const handleOpenCompanyStatement = (clientId: string) => {
    setStatementClientId(clientId);
    setActiveTab('extrato');
  };

  return (
    <section
      aria-label="Central Financeira Consolidada APEX"
      data-testid="apex-consolidated-financial-hub"
      className="rounded-2xl border border-slate-200 dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden"
    >
      {/* Top Bar: Identity, Period Controls & Direct Navigation */}
      <div className="px-3.5 py-3.5 sm:px-5 sm:py-4 border-b border-slate-200/80 dark:border-[#1B3050] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <span className="font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
              Central Financeira Consolidada
            </span>
            <span aria-hidden="true">·</span>
            <span>{consolidated.periodLabel}</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">Fonte única sem duplicidade</span>
          </div>
          <h3 className="mt-0.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
            {selfClient?.nome || 'APEX Inteligência Empresarial Ltda.'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          <div
            role="group"
            aria-label="Período de consolidação financeira"
            className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#091529] p-0.5 text-xs"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`consolidated-period-${opt.id}`}
                aria-pressed={period === opt.id}
                onClick={() => setPeriod(opt.id)}
                className={`px-2 sm:px-2.5 py-1 rounded-md font-semibold transition cursor-pointer whitespace-nowrap ${
                  period === opt.id
                    ? 'bg-slate-900 dark:bg-teal-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {selfClient && onNavigateClientArea && (
            <button
              type="button"
              data-testid="open-apex-own-portal-btn"
              onClick={() => onNavigateClientArea(selfClient.id, 'espelho')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 dark:border-teal-500/35 bg-teal-50/80 dark:bg-teal-500/10 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Portal APEX
            </button>
          )}
        </div>
      </div>

      {/* Primary Executive Numbers: 5-col Liquidity Focal Block + 7-col Operational 2x2 Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 border-b border-slate-200/80 dark:border-[#1B3050]">
        {/* Left Focal Liquidity & Result Column */}
        <div className="xl:col-span-5 p-4 sm:p-6 flex flex-col justify-between gap-4 sm:gap-5 xl:border-r border-b xl:border-b-0 border-slate-200/80 dark:border-[#1B3050] bg-slate-50/60 dark:bg-[#0A162B]/70 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Saldo Disponível (Caixa Consolidado)
              </span>
              <Wallet className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
            </div>
            <div
              data-testid="consolidated-saldo-disponivel"
              className={`mt-2 font-display text-2xl sm:text-[34px] font-extrabold tracking-tight font-mono-num tabular-nums leading-none truncate ${
                consolidated.caixa.saldoDisponivel >= 0
                  ? 'text-slate-900 dark:text-white'
                  : 'text-rose-700 dark:text-rose-400'
              }`}
            >
              {brl(consolidated.caixa.saldoDisponivel)}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Recebido acum.: {brl(consolidated.contasAReceber.recebidoAcumulado + consolidated.caixa.entradasLivroCaixaExtrasAcumulado)}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                <ArrowDownRight className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                Pago acum.: {brl(consolidated.contasAPagar.pagoAcumulado + consolidated.caixa.saidasLivroCaixaExtrasAcumulado)}
              </span>
            </div>
          </div>

          <div className="pt-3.5 sm:pt-4 border-t border-slate-200/80 dark:border-[#1B3050] grid grid-cols-2 gap-3 sm:gap-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Saldo Projetado
              </div>
              <div
                data-testid="consolidated-saldo-projetado"
                className={`mt-1 text-lg font-extrabold font-mono-num tabular-nums ${
                  consolidated.caixa.saldoProjetado >= 0
                    ? 'text-teal-700 dark:text-teal-300'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {brl(consolidated.caixa.saldoProjetado)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Caixa + A Receber − A Pagar
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Resultado ({consolidated.periodLabel.split(' ')[0]})
              </div>
              <div
                data-testid="consolidated-resultado-periodo"
                className={`mt-1 text-lg font-extrabold font-mono-num tabular-nums ${
                  consolidated.caixa.resultadoPeriodo >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {brl(consolidated.caixa.resultadoPeriodo)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
                Margem líquida {consolidated.caixa.margemPeriodoPct.toFixed(1).replace('.', ',')}%
              </div>
            </div>
          </div>
        </div>

        {/* Right 2x2 Operational KPI Matrix (hairline dividers, zero nested cards) */}
        <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 divide-slate-200/80 dark:divide-[#1B3050]">
          {/* Cell 1: Contas a Receber (Clientes) */}
          <div className="p-5 sm:border-r sm:border-b border-slate-200/80 dark:border-[#1B3050] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Contas a Receber (Clientes)
              </span>
              {onNavigateFinance && (
                <button
                  type="button"
                  onClick={() => onNavigateFinance('receber')}
                  className="text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  Abrir <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
            <div
              data-testid="consolidated-contas-receber"
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white"
            >
              {brl(consolidated.contasAReceber.emAberto)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
              <span>
                Recebido período:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {brl(consolidated.caixa.entradasPeriodo)}
                </strong>
              </span>
              <span>{consolidated.contasAReceber.titulosAbertosCount} em aberto</span>
            </div>
          </div>

          {/* Cell 2: Contas a Pagar (APEX) */}
          <div className="p-5 sm:border-b border-slate-200/80 dark:border-[#1B3050] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Contas a Pagar (APEX)
              </span>
              {onNavigateFinance && (
                <button
                  type="button"
                  onClick={() => onNavigateFinance('pagar', selfClient?.id)}
                  className="text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                >
                  Abrir <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
            <div
              data-testid="consolidated-contas-pagar"
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-white"
            >
              {brl(consolidated.contasAPagar.emAberto)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
              <span>
                Pago período:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {brl(consolidated.caixa.saidasPeriodo)}
                </strong>
              </span>
              <span>{consolidated.contasAPagar.titulosAbertosCount} em aberto</span>
            </div>
          </div>

          {/* Cell 3: Inadimplência dos Clientes */}
          <div className="p-5 sm:border-r border-slate-200/80 dark:border-[#1B3050] flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Inadimplência dos Clientes
              </span>
              <span
                className={`text-[11px] font-bold font-mono-num tabular-nums ${
                  consolidated.inadimplencia.total > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {consolidated.inadimplencia.total > 0
                  ? `${consolidated.inadimplencia.taxaPct.toFixed(1).replace('.', ',')}%`
                  : 'Em dia'}
              </span>
            </div>
            <div
              data-testid="consolidated-inadimplencia"
              className={`text-2xl font-extrabold font-mono-num tabular-nums ${
                consolidated.inadimplencia.total > 0
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {brl(consolidated.inadimplencia.total)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
              {consolidated.inadimplencia.clientesCount} cliente(s) ·{' '}
              {consolidated.inadimplencia.titulosCount} título(s) vencido(s)
            </div>
          </div>

          {/* Cell 4: Recebido vs. Pago (Visual Efficiency Meter) */}
          <div className="p-5 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Entradas vs. Saídas ({consolidated.periodLabel.split(' ')[0]})
              </span>
              <Landmark className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            </div>
            <div className="space-y-2">
              <div>
                <div className="flex items-center justify-between text-[11px] font-mono-num tabular-nums mb-1">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">Recebido</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    {brl(consolidated.caixa.entradasPeriodo)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400 transition-all duration-300"
                    style={{ width: `${inBarPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px] font-mono-num tabular-nums mb-1">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">Pago</span>
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    {brl(consolidated.caixa.saidasPeriodo)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-slate-500 dark:bg-sky-400 transition-all duration-300"
                    style={{ width: `${outBarPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Navigation Tabs: Consolidated Breakdown | Per-Company Balances | Detailed Statement */}
      {!compact && (
        <>
          <div className="px-5 pt-3 border-b border-slate-200/80 dark:border-[#1B3050] flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Visões financeiras consolidadas" className="flex items-center gap-5">
              {(
                [
                  { id: 'resumo', label: 'Resumo & Inadimplência' },
                  {
                    id: 'empresas',
                    label: `Posição por Empresa (${consolidated.porEmpresa.length})`,
                  },
                  {
                    id: 'extrato',
                    label: `Extrato Detalhado (${consolidated.extrato.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  data-testid={`consolidated-tab-${tab.id}`}
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`pb-2.5 text-xs font-bold border-b-2 transition cursor-pointer whitespace-nowrap ${
                    activeTab === tab.id
                      ? 'border-teal-600 dark:border-teal-400 text-slate-900 dark:text-white'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="consolidated-export-csv-btn"
              onClick={handleExportStatementCsv}
              className="mb-2 inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              Exportar Extrato CSV
            </button>
          </div>

          <div className="p-5">
            {activeTab === 'resumo' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Transparency of Consolidated Sources */}
                <div className="lg:col-span-6 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Composição Centralizada do Financeiro APEX
                  </div>
                  <dl className="divide-y divide-slate-100 dark:divide-[#162744] text-xs">
                    <div className="py-2 flex items-center justify-between gap-3">
                      <dt className="text-slate-600 dark:text-slate-300">
                        Honorários e serviços recebidos de clientes
                      </dt>
                      <dd className="font-bold font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                        {brl(consolidated.contasAReceber.recebidoPeriodo)}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <dt className="text-slate-600 dark:text-slate-300">
                        Entradas diretas no Livro Caixa / Portal APEX
                      </dt>
                      <dd className="font-bold font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                        {brl(consolidated.caixa.entradasLivroCaixaExtrasPeriodo)}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <dt className="text-slate-600 dark:text-slate-300">
                        Despesas pagas vinculadas à APEX (Financeiro + Portal)
                      </dt>
                      <dd className="font-bold font-mono-num tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
                        − {brl(consolidated.contasAPagar.pagoPeriodo)}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <dt className="text-slate-600 dark:text-slate-300">
                        Saídas diretas no Livro Caixa / Portal APEX
                      </dt>
                      <dd className="font-bold font-mono-num tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
                        − {brl(consolidated.caixa.saidasLivroCaixaExtrasPeriodo)}
                      </dd>
                    </div>
                    <div className="py-2 flex items-center justify-between gap-3">
                      <dt className="text-slate-600 dark:text-slate-300">
                        Operação interna APEX ↔ Escritório (eliminada no consolidado)
                      </dt>
                      <dd className="font-mono-num tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                        {brl(consolidated.contasAReceber.intercompanyAberto)} aberto ·{' '}
                        {brl(consolidated.contasAReceber.intercompanyRecebidoPeriodo)} quitado
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Right: Delinquent Clients Focus */}
                <div className="lg:col-span-6 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Clientes em Atraso com o Escritório
                    </span>
                    {onNavigateFinance && (
                      <button
                        type="button"
                        onClick={() => onNavigateFinance('receber')}
                        className="text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                      >
                        Ver cobranças
                      </button>
                    )}
                  </div>

                  {consolidated.inadimplencia.rankingClientes.length > 0 ? (
                    <div className="divide-y divide-slate-100 dark:divide-[#162744]">
                      {consolidated.inadimplencia.rankingClientes.slice(0, 5).map((item) => (
                        <div
                          key={item.clientId}
                          className="py-2 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {item.codigo ? `${item.codigo} · ` : ''}
                              {item.nome}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                              {item.titulosCount} título(s) · até {item.maiorAtrasoDias} dia(s) de atraso
                            </div>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="font-bold font-mono-num tabular-nums text-rose-700 dark:text-rose-400">
                              {brl(item.valorVencido)}
                            </span>
                            {item.clientId !== '__avulso__' && (
                              <button
                                type="button"
                                onClick={() => handleOpenCompanyStatement(item.clientId)}
                                className="text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 cursor-pointer"
                              >
                                Extrato
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                      <CheckCircle2
                        className="h-4 w-4 mx-auto mb-1.5 text-emerald-600 dark:text-emerald-400"
                        aria-hidden="true"
                      />
                      Nenhuma inadimplência registrada. Todos os clientes estão em dia com o escritório.
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'empresas' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Separação individual por empresa: cada cliente visualiza apenas seus próprios dados no Portal; a administração APEX acompanha os saldos individuais e o consolidado.
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#1B3050] text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 pr-4 font-bold">Empresa</th>
                        <th className="py-2.5 px-3 text-right font-bold">Honorários/mês</th>
                        <th className="py-2.5 px-3 text-right font-bold">Recebido APEX</th>
                        <th className="py-2.5 px-3 text-right font-bold">A Receber / Atraso</th>
                        <th className="py-2.5 px-3 text-right font-bold">Saldo Próprio (Período)</th>
                        <th className="py-2.5 pl-3 text-right font-bold">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#162744]">
                      {consolidated.porEmpresa.map((emp) => (
                        <tr
                          key={emp.clientId}
                          data-testid={`company-position-row-${emp.clientId}`}
                          className="hover:bg-slate-50/80 dark:hover:bg-[#132544]/50 transition-colors"
                        >
                          <td className="py-2.5 pr-4">
                            <div className="flex items-center gap-2 min-w-0">
                              <Building2
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  emp.isSelfOffice
                                    ? 'text-teal-600 dark:text-teal-400'
                                    : 'text-slate-400'
                                }`}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 dark:text-white truncate">
                                  {emp.nome}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                                  {emp.codigo || '—'}
                                  {emp.isSelfOffice
                                    ? ' · Escritório Proprietário & Cliente'
                                    : ''}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-slate-700 dark:text-slate-200">
                            {emp.honorariosMensais > 0 ? brl(emp.honorariosMensais) : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                            {brl(emp.recebidoPeloEscritorio)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {brl(emp.aReceberEmAberto)}
                            </div>
                            {emp.emAtraso > 0 && (
                              <div className="text-[11px] font-bold text-rose-700 dark:text-rose-400">
                                {brl(emp.emAtraso)} vencido
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums">
                            <div
                              className={`font-bold ${
                                emp.saldoProprio >= 0
                                  ? 'text-slate-900 dark:text-white'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {brl(emp.saldoProprio)}
                            </div>
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              +{brl(emp.entradasProprias)} / −{brl(emp.saidasProprias)}
                            </div>
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-3">
                            <button
                              type="button"
                              onClick={() => handleOpenCompanyStatement(emp.clientId)}
                              className="text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-teal-700 dark:hover:text-teal-300 cursor-pointer"
                            >
                              Extrato
                            </button>
                            {onNavigateClientArea && (
                              <button
                                type="button"
                                onClick={() => onNavigateClientArea(emp.clientId, 'espelho')}
                                className="text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                              >
                                Portal
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'extrato' && (
              <div className="space-y-3" data-testid="consolidated-statement-panel">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      aria-label="Buscar no extrato consolidado"
                      placeholder="Buscar descrição, empresa, categoria ou origem..."
                      value={statementSearch}
                      onChange={(e) => setStatementSearch(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#091529] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <select
                    aria-label="Filtrar extrato por empresa"
                    data-testid="statement-client-filter"
                    value={statementClientId}
                    onChange={(e) => setStatementClientId(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#091529] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="">Todas as empresas (Consolidado)</option>
                    {consolidated.porEmpresa.map((emp) => (
                      <option key={emp.clientId} value={emp.clientId}>
                        {emp.codigo ? `${emp.codigo} · ` : ''}
                        {emp.nome}
                        {emp.isSelfOffice ? ' (APEX)' : ''}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filtrar extrato por tipo"
                    value={statementType}
                    onChange={(e) =>
                      setStatementType(e.target.value as 'todos' | 'receita' | 'despesa')
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#091529] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="todos">Receitas e Despesas</option>
                    <option value="receita">Somente Receitas</option>
                    <option value="despesa">Somente Despesas</option>
                  </select>
                  <select
                    aria-label="Filtrar extrato por status"
                    value={statementStatus}
                    onChange={(e) =>
                      setStatementStatus(
                        e.target.value as 'todos' | 'realizado' | 'aberto' | 'vencido',
                      )
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#091529] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    <option value="todos">Todos os status</option>
                    <option value="realizado">Realizado (Pago/Recebido)</option>
                    <option value="aberto">Em aberto</option>
                    <option value="vencido">Vencido</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none pl-1">
                    <input
                      type="checkbox"
                      checked={includeInternal}
                      onChange={(e) => setIncludeInternal(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    Incluir op. internas APEX
                  </label>
                </div>

                {filteredStatement.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-[#1B3050] text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-3 font-bold">Data</th>
                          <th className="py-2 px-3 font-bold">Empresa / Contraparte</th>
                          <th className="py-2 px-3 font-bold">Descrição</th>
                          <th className="py-2 px-3 font-bold">Origem</th>
                          <th className="py-2 px-3 font-bold">Status</th>
                          <th className="py-2 px-3 text-right font-bold">Valor</th>
                          <th className="py-2 pl-3 text-right font-bold">Saldo Realizado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#162744]">
                        {filteredStatement.slice(0, 40).map((row) => {
                          const tone =
                            row.status === 'realizado'
                              ? 'success'
                              : row.status === 'vencido'
                                ? 'danger'
                                : 'warning';
                          const statusText =
                            row.status === 'realizado'
                              ? row.tipo === 'receita'
                                ? 'Recebido'
                                : 'Pago'
                              : row.status === 'parcial'
                                ? 'Parcial'
                                : row.status === 'vencido'
                                  ? 'Vencido'
                                  : 'Em aberto';
                          return (
                            <tr
                              key={row.id}
                              className="hover:bg-slate-50/80 dark:hover:bg-[#132544]/50 transition-colors"
                            >
                              <td className="py-2 pr-3 font-mono-num tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-200">
                                <div>{formatDate(row.data)}</div>
                                {row.dataPagamento && row.dataPagamento !== row.vencimento && (
                                  <div className="text-[10.5px] text-slate-400">
                                    Venc. {formatDate(row.vencimento)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 max-w-[200px]">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                  {row.empresaNome}
                                </div>
                                {row.empresaCodigo && (
                                  <div className="text-[10.5px] font-mono-num text-slate-500 dark:text-slate-400">
                                    {row.empresaCodigo}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 max-w-[260px]">
                                <div className="font-medium text-slate-900 dark:text-white truncate">
                                  {row.descricao}
                                </div>
                                <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                                  {row.categoria} · {row.forma}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {row.origem}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <StatusLabel
                                  tone={tone}
                                  label={statusText}
                                  showCheck={row.status === 'realizado'}
                                />
                              </td>
                              <td
                                className={`py-2 px-3 text-right font-mono-num tabular-nums font-bold whitespace-nowrap ${
                                  row.operacaoInterna
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : row.tipo === 'receita'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-rose-700 dark:text-rose-400'
                                }`}
                              >
                                {row.tipo === 'receita' ? '+' : '−'} {brl(row.valorTotal)}
                              </td>
                              <td className="py-2 pl-3 text-right font-mono-num tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                {row.operacaoInterna ? 'Interna' : brl(row.saldoAcumulado)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {filteredStatement.length > 40 && (
                      <div className="pt-2.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Exibindo os 40 lançamentos mais recentes de {filteredStatement.length} registros.
                        </span>
                        <button
                          type="button"
                          onClick={handleExportStatementCsv}
                          className="inline-flex items-center gap-1 font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                        >
                          <Download className="h-3 w-3" aria-hidden="true" />
                          Baixar todos em CSV
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                    Nenhuma movimentação encontrada para os filtros selecionados.
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
