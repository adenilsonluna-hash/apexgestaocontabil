import {
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Building2,
  FileSpreadsheet,
  Scale,
  Users,
} from 'lucide-react';
import { AccountingSubView } from '../types/apex';
import { ApexCommandCenterMetrics } from '../utils/apexCommandCenter';
import { brl } from '../utils/format';

interface ApexAccountingIntegratedPanelProps {
  metrics: ApexCommandCenterMetrics;
  officeName: string;
  onNavigateAccounting?: (clientId?: string, subTab?: AccountingSubView) => void;
  onNavigateFiscal?: (clientId?: string) => void;
  onNavigateHr?: (clientId?: string) => void;
  onNavigateReports?: (clientId?: string) => void;
  onOpenSelfClientFicha?: (clientId: string) => void;
}

export function ApexAccountingIntegratedPanel({
  metrics,
  officeName,
  onNavigateAccounting,
  onNavigateFiscal,
  onNavigateHr,
  onNavigateReports,
  onOpenSelfClientFicha,
}: ApexAccountingIntegratedPanelProps) {
  const { accounting, financial } = metrics;
  const selfId = accounting.selfClient?.id;
  const dre = accounting.dreIntegrada;
  const balance = accounting.balancoIntegrado;
  const totalPassivo =
    balance.passivoCirculante.reduce((s, i) => s + i.valor, 0) +
    balance.passivoNaoCirculante.reduce((s, i) => s + i.valor, 0);
  const totalPl = balance.patrimonioLiquido.reduce((s, i) => s + i.valor, 0);

  return (
    <section
      aria-label="Contabilidade Integrada da APEX"
      data-testid="dashboard-apex-accounting-panel"
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFE] dark:bg-[#0A162B]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
            <span className="font-bold text-[#0F766E] dark:text-[#5EEAD4]">
              Origem única integrada
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {accounting.selfClient?.codigo || 'CLI-0001'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {accounting.journalEntriesCount} partida(s) escriturada(s)
              {accounting.pendingAutoSyncCount > 0
                ? ` · ${accounting.pendingAutoSyncCount} lançamento(s) integrado(s) em tempo real`
                : ' · Conciliado sem duplicidade'}
            </span>
          </div>
          <h3 className="mt-0.5 font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            Contabilidade Própria — {officeName}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {selfId && onOpenSelfClientFicha && (
            <button
              type="button"
              data-testid="apex-open-self-ficha-btn"
              onClick={() => onOpenSelfClientFicha(selfId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEF] dark:border-[#243B60] bg-white dark:bg-[#0D1B33] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#0D9488] transition cursor-pointer whitespace-nowrap"
            >
              <Building2 className="h-3.5 w-3.5 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
              Ficha da APEX
            </button>
          )}
          {selfId && onNavigateAccounting && (
            <button
              type="button"
              data-testid="apex-open-dre-balanco-btn"
              onClick={() => onNavigateAccounting(selfId, 'relatorios')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A1D3D] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
            >
              <BookOpenCheck className="h-3.5 w-3.5" aria-hidden="true" />
              DRE &amp; Balanço APEX
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* 4 Unified Accounting Columns with Hairline Dividers */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#E3EAF4] dark:divide-[#1B3050]">
        {/* 1. DRE da APEX (Exercício Atual) */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>DRE Acumulada (Ano)</span>
              <BarChart3 className="h-4 w-4 text-[#0F766E] dark:text-[#5EEAD4]" aria-hidden="true" />
            </div>
            <div
              className={`mt-1.5 font-mono-num tabular-nums text-xl font-extrabold ${
                dre.lucroLiquido < 0
                  ? 'text-[#B9382C] dark:text-[#F87171]'
                  : 'text-[#0E7A54] dark:text-[#34D399]'
              }`}
            >
              {brl(dre.lucroLiquido)}
            </div>
            <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
              Resultado líquido contábil integrado
            </div>
          </div>

          <dl className="space-y-1 text-xs font-mono-num tabular-nums pt-2 border-t border-[#EDF2FA] dark:border-[#192C4A]">
            <div className="flex items-center justify-between gap-2">
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Receita Bruta</dt>
              <dd className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">{brl(dre.receitaBruta)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Deduções/Impostos</dt>
              <dd className="font-semibold text-[#B9382C] dark:text-[#F87171]">
                {brl(dre.deducoes)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Despesas Operac.</dt>
              <dd className="font-semibold text-[#B9382C] dark:text-[#F87171]">
                {brl(dre.despesasOperacionais + dre.custos)}
              </dd>
            </div>
          </dl>
        </div>

        {/* 2. Balanço Patrimonial da APEX */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>Balanço Patrimonial</span>
              <Scale className="h-4 w-4 text-[#14366B] dark:text-[#8BB7F6]" aria-hidden="true" />
            </div>
            <div className="mt-1.5 font-mono-num tabular-nums text-xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {brl(balance.totalAtivo)}
            </div>
            <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
              Ativo total · {balance.balanced ? 'Partidas equilibradas' : 'Em conferência'}
            </div>
          </div>

          <dl className="space-y-1 text-xs font-mono-num tabular-nums pt-2 border-t border-[#EDF2FA] dark:border-[#192C4A]">
            <div className="flex items-center justify-between gap-2">
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Passivo Exigível</dt>
              <dd className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">{brl(totalPassivo)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Patrimônio Líquido</dt>
              <dd className="font-bold text-[#0E7A54] dark:text-[#34D399]">{brl(totalPl)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Livro Caixa APEX</dt>
              <dd className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {accounting.bookkeepingCount} mov.
              </dd>
            </div>
          </dl>
        </div>

        {/* 3. Fiscal & Tributário da APEX */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>Escrita Fiscal APEX</span>
              <FileSpreadsheet className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" aria-hidden="true" />
            </div>
            <div className="mt-1.5 font-mono-num tabular-nums text-xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {accounting.fiscalInvoicesCount} XML(s)
            </div>
            <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
              Notas fiscais vinculadas ao CNPJ da APEX
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-[#EDF2FA] dark:border-[#192C4A] text-xs font-mono-num tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Saídas (Serviços)</span>
              <span className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {brl(accounting.fiscalSaidaTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-sans text-[#5A6D88] dark:text-[#8FA4C2]">Entradas / Compras</span>
              <span className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {brl(accounting.fiscalEntradaTotal)}
              </span>
            </div>
            {selfId && onNavigateFiscal && (
              <button
                type="button"
                onClick={() => onNavigateFiscal(selfId)}
                className="mt-1 inline-flex items-center gap-1 font-sans text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
              >
                Abrir módulo Fiscal APEX
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* 4. Folha de Pagamento, Documentos & Relatórios APEX */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              <span>Folha &amp; Pessoal APEX</span>
              <Users className="h-4 w-4 text-[#14366B] dark:text-[#8BB7F6]" aria-hidden="true" />
            </div>
            <div className="mt-1.5 font-mono-num tabular-nums text-xl font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {brl(accounting.monthlyPayrollTotal)}
            </div>
            <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2] font-mono-num tabular-nums">
              {accounting.employeesActiveCount} colaborador(es) ativo(s) · {accounting.docsCount} doc(s)
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-[#EDF2FA] dark:border-[#192C4A] text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5A6D88] dark:text-[#8FA4C2]">Guias APEX pendentes</span>
              <span className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {accounting.pendingGuidesCount}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
              {onNavigateHr && (
                <button
                  type="button"
                  onClick={() => onNavigateHr(selfId)}
                  className="inline-flex items-center gap-1 font-bold text-[#0F766E] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                >
                  Folha APEX
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              {onNavigateAccounting && selfId && (
                <button
                  type="button"
                  onClick={() => onNavigateAccounting(selfId, 'escrituracao')}
                  className="inline-flex items-center gap-1 font-bold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                >
                  Fluxo de Caixa
                </button>
              )}
              {onNavigateReports && (
                <button
                  type="button"
                  onClick={() => onNavigateReports(selfId)}
                  className="inline-flex items-center gap-1 font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
                >
                  Relatórios
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Single-source reconciliation footer note */}
      <div className="px-5 py-2.5 border-t border-[#E3EAF4] dark:border-[#1B3050] bg-[#FAFBFD] dark:bg-[#091529] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
        <span>
          Base financeira e contábil unificada: receitas de honorários ({brl(financial.honorariosCompetencia)}), outras receitas ({brl(financial.outrasReceitasCompetencia)}) e despesas ({brl(financial.despesasCompetenciaMes)}) sem dupla contagem.
        </span>
        {financial.deduplicatedBookkeepingCount > 0 && (
          <span className="font-mono-num font-semibold text-[#0E7A54] dark:text-[#34D399]">
            {financial.deduplicatedBookkeepingCount} lançamento(s) conciliado(s) entre Financeiro e Livro Caixa
          </span>
        )}
      </div>
    </section>
  );
}
