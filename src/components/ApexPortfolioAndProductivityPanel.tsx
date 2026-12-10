import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { FinanceSubView, ManagementSubView } from '../types/apex';
import { ApexCommandCenterMetrics } from '../utils/apexCommandCenter';
import { brl } from '../utils/format';
import { ExecutiveDonutRing } from './ExecutiveDashboardWidgets';

interface ApexPortfolioAndProductivityPanelProps {
  metrics: ApexCommandCenterMetrics;
  onNavigateManagement?: (tab?: ManagementSubView) => void;
  onNavigateFinance?: (sub: FinanceSubView, clientId?: string) => void;
  onNavigateHr?: () => void;
  onNavigateClientArea?: () => void;
  onNavigateSupport?: () => void;
  onOpenClientFicha?: (clientId: string) => void;
}

export function ApexPortfolioAndProductivityPanel({
  metrics,
  onNavigateManagement,
  onNavigateFinance,
  onNavigateHr,
  onNavigateClientArea,
  onNavigateSupport,
  onOpenClientFicha,
}: ApexPortfolioAndProductivityPanelProps) {
  const { portfolio, financial, operations } = metrics;
  const maxCumulative = Math.max(
    1,
    ...portfolio.growthSeries.map((p) => p.cumulativeClients),
  );

  const pendencyItems: Array<{
    key: string;
    label: string;
    count: number;
    onClick?: () => void;
  }> = [
    {
      key: 'impostos',
      label: 'Guias e impostos',
      count: operations.pendencies.impostos,
      onClick: onNavigateClientArea,
    },
    {
      key: 'rotinas',
      label: 'Rotinas recorrentes',
      count: operations.pendencies.rotinas,
      onClick: onNavigateManagement ? () => onNavigateManagement('tarefas') : undefined,
    },
    {
      key: 'vencimentos',
      label: 'Vencimentos financeiros',
      count: operations.pendencies.vencimentos,
      onClick: onNavigateFinance ? () => onNavigateFinance('receber') : undefined,
    },
    {
      key: 'pessoal',
      label: 'Departamento pessoal',
      count: operations.pendencies.pessoal,
      onClick: onNavigateHr,
    },
    {
      key: 'documentos',
      label: 'Documentos e guias',
      count: operations.pendencies.documentos,
      onClick: onNavigateClientArea,
    },
    {
      key: 'portal',
      label: 'Solicitações de portal',
      count: operations.pendencies.portalAcessos,
      onClick: onNavigateManagement ? () => onNavigateManagement('acessos') : undefined,
    },
    {
      key: 'suporte',
      label: 'Chamados em aberto',
      count: operations.pendencies.suporte,
      onClick: onNavigateSupport,
    },
  ];

  return (
    <div
      data-testid="dashboard-portfolio-productivity"
      className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch"
    >
      {/* Left: Crescimento da Carteira de Clientes (External Clients Only) */}
      <section
        aria-label="Crescimento da Carteira de Clientes"
        className="xl:col-span-7 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 flex flex-col justify-between gap-4"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] flex items-center gap-2">
                <Users className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                Crescimento da Carteira de Clientes
              </h3>
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                {portfolio.activeExternalClients} ativo(s) de {portfolio.totalExternalClients} cliente(s) externos ·{' '}
                MRR ativo {brl(financial.mrrAtivo)} ({financial.activeContractsCount} contrato(s))
              </p>
            </div>

            {onNavigateManagement && (
              <button
                type="button"
                onClick={() => onNavigateManagement('clientes')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer whitespace-nowrap"
              >
                Abrir Clientes
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* 3 Compact Portfolio Summary Figures */}
          <div className="grid grid-cols-3 gap-3 border-y border-[#E3EAF4] dark:border-[#1B3050] py-3">
            <div>
              <div className="text-[11px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
                Novos no mês
              </div>
              <div className="mt-0.5 font-mono-num tabular-nums text-lg font-extrabold text-[#0E7A54] dark:text-[#34D399]">
                +{portfolio.newClientsCurrentMonth}
              </div>
              <div className="text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                {portfolio.growthPctVsPrevMonth !== null && portfolio.growthPctVsPrevMonth > 0
                  ? `+${portfolio.growthPctVsPrevMonth.toFixed(1).replace('.', ',')}% vs. mês ant.`
                  : 'Base consolidada'}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
                Adimplência
              </div>
              <div className="mt-0.5 font-mono-num tabular-nums text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {portfolio.adimplenciaPct}%
              </div>
              <div className="text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                {portfolio.onTimeExternalClients} em dia · {portfolio.overdueExternalClients} em atraso
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2]">
                Em implantação
              </div>
              <div className="mt-0.5 font-mono-num tabular-nums text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {portfolio.onboardingExternalClients}
              </div>
              <div className="text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                {portfolio.inactiveExternalClients} inativo(s)
              </div>
            </div>
          </div>

          {/* 6-Month Portfolio Evolution Bars + Regime Distribution */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-7 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] inline-flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                  Evolução da carteira (6 meses)
                </span>
                <span className="text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                  Total acumulado
                </span>
              </div>
              <div className="grid grid-cols-6 gap-2 items-end h-24 pt-2">
                {portfolio.growthSeries.map((pt, idx) => {
                  const pct = Math.max(14, Math.round((pt.cumulativeClients / maxCumulative) * 100));
                  const isLast = idx === portfolio.growthSeries.length - 1;
                  return (
                    <div key={pt.month} className="flex flex-col items-center justify-end gap-1 h-full">
                      <span className="text-[10px] font-mono-num font-bold text-[#0A1D3B] dark:text-[#DCE7F7]">
                        {pt.cumulativeClients}
                      </span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-md transition-all ${
                            isLast
                              ? 'bg-[#0F766E] dark:bg-[#34D399]'
                              : 'bg-[#CBD8EC] dark:bg-[#233A5E]'
                          }`}
                          style={{ height: `${pct}%` }}
                          title={`${pt.label}: ${pt.cumulativeClients} cliente(s) · +${pt.newClients} novo(s)`}
                        />
                      </div>
                      <span className="text-[10px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2] truncate max-w-full">
                        {pt.label.split('/')[0]}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="md:col-span-5 space-y-2 md:border-l border-[#E3EAF4] dark:border-[#1B3050] md:pl-4">
              <div className="text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Distribuição por regime
              </div>
              <div className="space-y-1.5">
                {portfolio.regimeBreakdown.map((item) => (
                  <div key={item.regime} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#4A5E7A] dark:text-[#9DB2CE] truncate">{item.label}</span>
                      <span className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        {item.count} ({item.pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#EDF2FA] dark:bg-[#142542] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#14366B] dark:bg-[#D4A437]"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Top Overdue Clients (if any) */}
        {portfolio.topOverdueClients.length > 0 && (
          <div className="pt-3 border-t border-[#E3EAF4] dark:border-[#1B3050] space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#B9382C] dark:text-[#F87171]">
              <span>Maiores inadimplências da carteira</span>
              {onNavigateFinance && (
                <button
                  type="button"
                  onClick={() => onNavigateFinance('receber')}
                  className="hover:underline cursor-pointer"
                >
                  Cobrar em Contas a Receber
                </button>
              )}
            </div>
            <div className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
              {portfolio.topOverdueClients.slice(0, 3).map((item) => (
                <div
                  key={item.clientId}
                  className="flex items-center justify-between gap-2 py-1.5 text-xs"
                >
                  <div className="min-w-0">
                    {onOpenClientFicha ? (
                      <button
                        type="button"
                        onClick={() => onOpenClientFicha(item.clientId)}
                        className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] hover:underline truncate cursor-pointer text-left"
                      >
                        {item.clientName}
                      </button>
                    ) : (
                      <span className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] truncate block">
                        {item.clientName}
                      </span>
                    )}
                    <div className="text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                      {item.count} título(s) vencido(s) · até {item.maxDays}d de atraso
                    </div>
                  </div>
                  <span className="font-mono-num tabular-nums font-bold text-[#B9382C] dark:text-[#F87171] shrink-0">
                    {brl(item.amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Right: Produtividade & Pendências Operacionais */}
      <section
        aria-label="Produtividade e Pendências Operacionais"
        className="xl:col-span-5 rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 flex flex-col justify-between gap-4"
      >
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
                Produtividade &amp; Pendências
              </h3>
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Execução operacional do escritório e fila de entregas
              </p>
            </div>
            {onNavigateManagement && (
              <button
                type="button"
                onClick={() => onNavigateManagement('checklist')}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer whitespace-nowrap"
              >
                Checklist
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center border-y border-[#E3EAF4] dark:border-[#1B3050] py-3">
            <div className="sm:col-span-4 flex items-center justify-center sm:border-r border-[#E3EAF4] dark:border-[#1B3050] sm:pr-3">
              <ExecutiveDonutRing
                percent={operations.overallProductivityPct}
                label="Produtividade"
                sublabel={`${operations.pendencies.total} pendência(s)`}
                size={96}
                strokeColor="#0E7A54"
                secondaryColor="#18427D"
              />
            </div>

            <div className="sm:col-span-8 space-y-2.5">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Checklist de obrigações</span>
                  {operations.checklistTotal > 0 ? (
                    <span className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {operations.checklistPct}% ({operations.checklistDone}/{operations.checklistTotal})
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-[#5A6D88] dark:text-[#8FA4C2]">
                      Sem itens no mês
                    </span>
                  )}
                </div>
                <div className="h-1.5 rounded-full bg-[#EDF2FA] dark:bg-[#142542] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#0E7A54] dark:bg-[#34D399]"
                    style={{ width: `${operations.checklistTotal > 0 ? operations.checklistPct : 0}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Rotinas recorrentes</span>
                  {operations.recurringTotal > 0 ? (
                    <span className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {operations.recurringPct}% ({operations.recurringDone}/{operations.recurringTotal})
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-[#5A6D88] dark:text-[#8FA4C2]">
                      Sem itens no mês
                    </span>
                  )}
                </div>
                <div className="h-1.5 rounded-full bg-[#EDF2FA] dark:bg-[#142542] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#14366B] dark:bg-[#60A5FA]"
                    style={{ width: `${operations.recurringTotal > 0 ? operations.recurringPct : 0}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">Conferências &amp; envios</span>
                  {operations.conferencesTotal > 0 ? (
                    <span className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {operations.conferencesPct}% ({operations.conferencesDone}/{operations.conferencesTotal})
                    </span>
                  ) : (
                    <span className="text-[11px] font-medium text-[#5A6D88] dark:text-[#8FA4C2]">
                      Sem itens no mês
                    </span>
                  )}
                </div>
                <div className="h-1.5 rounded-full bg-[#EDF2FA] dark:bg-[#142542] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#D4A437]"
                    style={{ width: `${operations.conferencesTotal > 0 ? operations.conferencesPct : 0}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Operational Pendencies Matrix */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Pendências operacionais por frente
              </span>
              <span className="font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                {operations.pendencies.total} item(ns)
              </span>
            </div>
            <div className="divide-y divide-[#EDF2FA] dark:divide-[#192C4A]">
              {pendencyItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.onClick}
                  disabled={!item.onClick}
                  className="w-full flex items-center justify-between gap-2 py-1.5 text-xs text-left hover:bg-[#F5F8FD] dark:hover:bg-[#132440] px-1.5 -mx-1.5 rounded-md transition cursor-pointer disabled:cursor-default"
                >
                  <span className="text-[#334155] dark:text-[#CBD5E1]">{item.label}</span>
                  <span
                    className={`font-mono-num tabular-nums font-bold ${
                      item.count > 0
                        ? 'text-[#B9382C] dark:text-[#F87171]'
                        : 'text-[#0E7A54] dark:text-[#34D399]'
                    }`}
                  >
                    {item.count > 0 ? (
                      `${item.count} pendente(s)`
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Em dia
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
