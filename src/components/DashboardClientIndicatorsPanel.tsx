import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  FileText,
  Send,
  Users,
  Wallet,
} from 'lucide-react';
import { AppState, Client, ClientAreaSubView, FinanceSubView } from '../types/apex';
import { buildDashboardClientIndicators } from '../utils/dashboardConsolidatedWidgets';
import { brl } from '../utils/format';
import { TAX_REGIME_SHORT_LABELS } from '../utils/regimeObligations';

interface DashboardClientIndicatorsPanelProps {
  state: AppState;
  activeClient?: Client | null;
  today: string;
  onNavigateFinance: (sub: FinanceSubView, clientId?: string) => void;
  onNavigateHr: (clientId?: string) => void;
  onNavigateClientArea?: (clientId?: string, subTab?: ClientAreaSubView) => void;
  onOpenUnifiedReport?: (reportKey: string, clientId?: string) => void;
}

export function DashboardClientIndicatorsPanel({
  state,
  activeClient = null,
  today,
  onNavigateFinance,
  onNavigateHr,
  onNavigateClientArea,
  onOpenUnifiedReport,
}: DashboardClientIndicatorsPanelProps) {
  const data = useMemo(
    () => buildDashboardClientIndicators(state, activeClient, today),
    [state, activeClient, today],
  );

  return (
    <section
      aria-label="Indicadores Financeiros e Trabalhistas das Empresas Clientes"
      data-testid="dashboard-client-indicators-panel"
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
    >
      {/* Header Strip */}
      <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
            <span className="font-extrabold uppercase tracking-wider text-teal-700 dark:text-teal-300">
              Indicadores das Empresas Clientes
            </span>
            <span aria-hidden="true">·</span>
            <span>{data.scopeLabel}</span>
          </div>
          <h3 className="mt-0.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-[#0A1D3B] dark:text-[#F1F5FB]">
            Visão Consolidada Financeira e Trabalhista (DP)
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {onOpenUnifiedReport && (
            <button
              type="button"
              data-testid="dashboard-widgets-pdf-btn"
              onClick={() => onOpenUnifiedReport('ger_consolidado', activeClient?.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 text-[#0369A1] dark:text-[#7DD3FC] px-3 py-1.5 text-xs font-bold hover:brightness-95 transition cursor-pointer whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Relatório PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigateHr(activeClient?.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8E1EE] dark:border-[#243756] bg-white dark:bg-[#111F36] text-[#0A1D3B] dark:text-[#F1F5FB] px-3 py-1.5 text-xs font-bold hover:bg-[#F4F7FC] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
          >
            <Briefcase className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" aria-hidden="true" />
            Abrir DP
          </button>
        </div>
      </div>

      {/* Two Balanced Domains: Financial (Left) & Labor/DP (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-[#E3EAF4] dark:divide-[#1B3050]">
        {/* Financial Indicators of Client Companies */}
        <div className="p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#0A1D3B] dark:text-[#F1F5FB]">
              <Wallet className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399] shrink-0" aria-hidden="true" />
              Financeiro das Empresas Clientes
            </div>
            <button
              type="button"
              onClick={() => onNavigateFinance('receber', activeClient?.id)}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer whitespace-nowrap"
            >
              Financeiro
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                Honorários em Aberto
              </div>
              <div
                data-testid="widget-fin-honorarios-aberto"
                className="mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold text-[#0A1D3B] dark:text-white truncate"
              >
                {brl(data.financial.honorariosAberto)}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                Mês: {brl(data.financial.honorariosRecebidosMes)}
              </div>
            </div>

            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                Inadimplência
              </div>
              <div
                data-testid="widget-fin-inadimplencia"
                className={`mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold truncate ${
                  data.financial.honorariosVencidos > 0
                    ? 'text-[#B03A2E] dark:text-[#F87171]'
                    : 'text-[#0E7A54] dark:text-[#34D399]'
                }`}
              >
                {brl(data.financial.honorariosVencidos)}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                {data.financial.taxaAdimplenciaPct}% em dia · {data.financial.empresasInadimplentes} atraso(s)
              </div>
            </div>

            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                A Receber (Clientes)
              </div>
              <div className="mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold text-[#0E7A54] dark:text-[#34D399] truncate">
                {brl(data.financial.clientesReceberAberto)}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[#4A5E7A] dark:text-[#9DB2CE]">
                Carteira própria ativa
              </div>
            </div>

            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                A Pagar (Clientes)
              </div>
              <div className="mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold text-[#0A1D3B] dark:text-white truncate">
                {brl(data.financial.clientesPagarAberto)}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                Venc.: {brl(data.financial.clientesVencidosTotal)}
              </div>
            </div>
          </div>
        </div>

        {/* Labor / Departamento Pessoal Indicators of Client Companies */}
        <div className="p-4 sm:p-5 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#0A1D3B] dark:text-[#F1F5FB]">
              <Users className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8] shrink-0" aria-hidden="true" />
              Trabalhista e Departamento Pessoal
            </div>
            {onOpenUnifiedReport && (
              <button
                type="button"
                onClick={() => onOpenUnifiedReport('dp_quadro_folha', activeClient?.id)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:underline cursor-pointer whitespace-nowrap"
              >
                PDF Folha/DP
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                Colaboradores Ativos
              </div>
              <div
                data-testid="widget-dp-ativos"
                className="mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold text-[#0A1D3B] dark:text-white truncate"
              >
                {data.labor.colaboradoresAtivos}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                {data.labor.empresasComFolha} empr. · {data.labor.colaboradoresAfastados} afast.
              </div>
            </div>

            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                Folha Base Consolidada
              </div>
              <div
                data-testid="widget-dp-folha"
                className="mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold text-[#0A1D3B] dark:text-white truncate"
              >
                {brl(data.labor.folhaSalarialMensal)}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                Guias: {brl(data.labor.guiasTrabalhistasAbertoValor)}
              </div>
            </div>

            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                <span>Férias / Rescisões</span>
                <CalendarClock className="h-3.5 w-3.5 text-[#B86E00] dark:text-[#F59E0B] shrink-0" aria-hidden="true" />
              </div>
              <div
                data-testid="widget-dp-ferias-rescisoes"
                className="mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold text-[#0A1D3B] dark:text-white truncate"
              >
                {data.labor.feriasAVencer60d} / {data.labor.rescisoesEmAndamento}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[#4A5E7A] dark:text-[#9DB2CE]">
                {data.labor.colaboradoresEmFerias} em gozo · 60d
              </div>
            </div>

            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFC] dark:bg-[#091529] p-3 min-w-0">
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold leading-tight text-[#4A5E7A] dark:text-[#9DB2CE]">
                <span>eSocial e Guias</span>
                <Send className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8] shrink-0" aria-hidden="true" />
              </div>
              <div
                data-testid="widget-dp-esocial"
                className={`mt-1 font-mono-num tabular-nums text-base sm:text-lg font-extrabold truncate ${
                  data.labor.esocialErros > 0
                    ? 'text-[#B03A2E] dark:text-[#F87171]'
                    : 'text-[#0A1D3B] dark:text-white'
                }`}
              >
                {data.labor.esocialPendentes} / {data.labor.guiasTrabalhistasAbertoCount}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[#4A5E7A] dark:text-[#9DB2CE]">
                {data.labor.esocialErros > 0
                  ? `${data.labor.esocialErros} rejeição/erro(s)`
                  : 'Sem rejeições eSocial'}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Responsive Client-Company Consolidated Summary (Stacked Cards on Mobile, Table on Desktop) */}
      {data.topCompanies.length > 0 && (
        <div className="border-t border-[#E3EAF4] dark:border-[#1B3050]">
          <div className="px-4 py-2.5 sm:px-5 flex items-center justify-between gap-2 bg-[#F8FAFC] dark:bg-[#091529]/70">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE] inline-flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-[#8A6512] dark:text-[#E5BD59] shrink-0" aria-hidden="true" />
              Posição por Empresa Cliente (Financeiro e DP)
            </span>
            <span className="text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE] whitespace-nowrap">
              {data.topCompanies.length} exibida(s)
            </span>
          </div>

          {/* Mobile Stacked Cards (Zero clipping on 390px) */}
          <div className="md:hidden divide-y divide-[#EDF2FA] dark:divide-[#172844]">
            {data.topCompanies.map((row) => {
              const totalDpPend = row.esocialPendentes + row.guiasDpAberto + row.rescisoesAbertas;
              return (
                <div key={row.clientId} className="p-3.5 space-y-2.5 bg-white dark:bg-[#0D1B33]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] leading-snug">
                        {row.nome}
                      </div>
                      <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                        {row.codigo} · {TAX_REGIME_SHORT_LABELS[row.regime as keyof typeof TAX_REGIME_SHORT_LABELS] || row.regime}
                      </div>
                    </div>
                    {totalDpPend > 0 ? (
                      <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-bold text-[#B86E00] dark:text-[#F59E0B]">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {totalDpPend} pend.
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 shrink-0 text-[11px] font-semibold text-[#0E7A54] dark:text-[#34D399]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Regular
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] rounded-lg bg-[#F8FAFC] dark:bg-[#091529] border border-[#E3EAF4] dark:border-[#1B3050] px-2.5 py-2">
                    <div className="min-w-0">
                      <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Honorários Aberto</div>
                      <div className="font-mono-num tabular-nums font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        {brl(row.honorariosAberto)}
                      </div>
                      {row.honorariosVencido > 0 && (
                        <div className="font-mono-num font-bold text-[#B03A2E] dark:text-[#F87171]">
                          Venc.: {brl(row.honorariosVencido)}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">Ativos / Folha</div>
                      <div className="font-mono-num tabular-nums font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        {row.colaboradoresAtivos} colab.
                      </div>
                      <div className="font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                        {brl(row.folhaBaseMensal)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onNavigateFinance('receber', row.clientId)}
                      className="flex-1 rounded-md border border-[#D8E1EE] dark:border-[#243756] px-2.5 py-1.5 text-[11px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#EDF2FA] dark:hover:bg-[#192D4E] cursor-pointer"
                    >
                      Financeiro
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateHr(row.clientId)}
                      className="flex-1 rounded-md border border-[#D8E1EE] dark:border-[#243756] px-2.5 py-1.5 text-[11px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#EDF2FA] dark:hover:bg-[#192D4E] cursor-pointer"
                    >
                      Abrir DP
                    </button>
                    {onNavigateClientArea && (
                      <button
                        type="button"
                        onClick={() => onNavigateClientArea(row.clientId, 'espelho')}
                        className="flex-1 rounded-md border border-teal-300 dark:border-teal-500/40 bg-teal-50/70 dark:bg-teal-500/10 px-2.5 py-1.5 text-[11px] font-bold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer"
                      >
                        Portal
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-y border-[#E3EAF4] dark:border-[#1B3050] text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE] bg-white dark:bg-[#0D1B33]">
                  <th className="px-3 sm:px-4 py-2.5">Empresa Cliente</th>
                  <th className="px-2.5 sm:px-3 py-2.5 text-right">Honorários Aberto</th>
                  <th className="px-2.5 sm:px-3 py-2.5 text-right">Ativos / Folha</th>
                  <th className="px-2.5 sm:px-3 py-2.5">Pendências DP</th>
                  <th className="px-3 sm:px-4 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2FA] dark:divide-[#172844]">
                {data.topCompanies.map((row) => {
                  const totalDpPend = row.esocialPendentes + row.guiasDpAberto + row.rescisoesAbertas;
                  return (
                    <tr
                      key={row.clientId}
                      className="hover:bg-[#F7FAFE] dark:hover:bg-[#122441]/60 transition-colors"
                    >
                      <td className="px-3 sm:px-4 py-2.5">
                        <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate max-w-[220px]">
                          {row.nome}
                        </div>
                        <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
                          {row.codigo} · {TAX_REGIME_SHORT_LABELS[row.regime as keyof typeof TAX_REGIME_SHORT_LABELS] || row.regime}
                        </div>
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 text-right font-mono-num tabular-nums">
                        <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                          {brl(row.honorariosAberto)}
                        </div>
                        {row.honorariosVencido > 0 && (
                          <div className="text-[11px] font-bold text-[#B03A2E] dark:text-[#F87171]">
                            Venc.: {brl(row.honorariosVencido)}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 text-right font-mono-num tabular-nums">
                        <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                          {row.colaboradoresAtivos} colab.
                        </div>
                        <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {brl(row.folhaBaseMensal)}
                        </div>
                      </td>
                      <td className="px-2.5 sm:px-3 py-2.5 whitespace-nowrap">
                        {totalDpPend > 0 ? (
                          <span className="inline-flex items-center gap-1 font-bold text-[#B86E00] dark:text-[#F59E0B]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {row.esocialPendentes} eSocial · {row.guiasDpAberto} guias
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#0E7A54] dark:text-[#34D399]">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Regular
                          </span>
                        )}
                      </td>
                      <td className="px-3 sm:px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onNavigateFinance('receber', row.clientId)}
                            className="rounded-md border border-[#D8E1EE] dark:border-[#243756] px-2 py-1 text-[11px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#EDF2FA] dark:hover:bg-[#192D4E] cursor-pointer"
                          >
                            Fin.
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigateHr(row.clientId)}
                            className="rounded-md border border-[#D8E1EE] dark:border-[#243756] px-2 py-1 text-[11px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#EDF2FA] dark:hover:bg-[#192D4E] cursor-pointer"
                          >
                            DP
                          </button>
                          {onNavigateClientArea && (
                            <button
                              type="button"
                              onClick={() => onNavigateClientArea(row.clientId, 'espelho')}
                              className="rounded-md border border-teal-300 dark:border-teal-500/40 bg-teal-50/70 dark:bg-teal-500/10 px-2 py-1 text-[11px] font-bold text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/20 cursor-pointer"
                            >
                              Portal
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
