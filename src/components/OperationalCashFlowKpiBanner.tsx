import { useMemo } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Minus,
  Scale,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { BookkeepingEntry, LedgerEntry } from '../types/apex';
import { brl } from '../utils/format';
import {
  buildOperationalCashFlowKpis,
  DeltaSemanticTone,
  formatPercentBr,
} from '../utils/operationalCashFlowKpis';

interface OperationalCashFlowKpiBannerProps {
  bookkeepingEntries?: BookkeepingEntry[];
  ledgerEntries?: LedgerEntry[];
  clientId?: string | null;
  scopeName?: string;
  today: string;
  onOpenCashFlow?: () => void;
}

function getToneClasses(tone: DeltaSemanticTone): string {
  if (tone === 'positive') {
    return 'text-[#0E7A54] dark:text-[#34D399]';
  }
  if (tone === 'negative') {
    return 'text-[#B9382C] dark:text-[#F87171]';
  }
  return 'text-[#4A5E7A] dark:text-[#9DB2CE]';
}

function DeltaIndicator({
  direction,
  tone,
  formatted,
  previousMonthLabel,
  subNote,
}: {
  direction: 'up' | 'down' | 'flat';
  tone: DeltaSemanticTone;
  formatted: string;
  previousMonthLabel: string;
  subNote?: string;
}) {
  const Icon =
    direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : Minus;
  const colorClass = getToneClasses(tone);

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
      <span className={`inline-flex items-center gap-0.5 font-extrabold font-mono-num ${colorClass}`}>
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{formatted}</span>
      </span>
      <span className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
        vs. {previousMonthLabel}
        {subNote ? ` · ${subNote}` : ''}
      </span>
    </div>
  );
}

export function OperationalCashFlowKpiBanner({
  bookkeepingEntries,
  ledgerEntries,
  clientId,
  scopeName,
  today,
  onOpenCashFlow,
}: OperationalCashFlowKpiBannerProps) {
  const kpis = useMemo(
    () =>
      buildOperationalCashFlowKpis({
        bookkeepingEntries,
        ledgerEntries,
        clientId,
        today,
      }),
    [bookkeepingEntries, ledgerEntries, clientId, today],
  );

  const sourceLabel =
    kpis.source === 'livro_caixa'
      ? 'Livro Caixa'
      : kpis.source === 'financeiro'
        ? 'Financeiro realizado'
        : 'Sem lançamentos no período';

  const outflowSharePct =
    kpis.current.entradas + kpis.current.saidas > 0
      ? Math.max(0, 100 - kpis.inflowSharePct)
      : 0;

  return (
    <section
      aria-label="Resumo Executivo do Fluxo de Caixa Operacional"
      data-testid="operational-cashflow-kpi-summary"
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden shadow-[0_10px_26px_-22px_rgba(6,17,36,0.45)]"
    >
      {/* Top Header Strip */}
      <div className="px-4 py-3 sm:px-5 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap items-center justify-between gap-2.5 bg-[#F8FAFE] dark:bg-[#0A162B]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className="font-display text-sm sm:text-[15px] font-extrabold tracking-tight text-[#0A1D3B] dark:text-[#F1F5FB]">
              Fluxo de Caixa Operacional
            </h3>
            {scopeName && (
              <>
                <span aria-hidden="true" className="text-[#94A3B8] dark:text-[#475569]">
                  ·
                </span>
                <span className="text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] truncate max-w-[260px]">
                  {scopeName}
                </span>
              </>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5A6D88] dark:text-[#9DB2CE]">
            <span className="font-semibold text-[#0A1D3B] dark:text-[#DCE7F7]">
              Competência {kpis.current.label}
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#334155]">
              ·
            </span>
            <span>Comparativo mensal vs. {kpis.previous.label}</span>
            <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#334155]">
              ·
            </span>
            <span>{sourceLabel}</span>
            {kpis.current.entryCount > 0 && (
              <>
                <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#334155]">
                  ·
                </span>
                <span className="font-mono-num">
                  {kpis.current.entryCount} lançamento(s) efetivado(s)
                </span>
              </>
            )}
            {kpis.previstoCountCurrent > 0 && (
              <>
                <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#334155]">
                  ·
                </span>
                <span className="font-mono-num text-[#8A6512] dark:text-[#E5BD59] font-semibold">
                  {kpis.previstoCountCurrent} previsto(s)
                </span>
              </>
            )}
          </div>
        </div>

        {onOpenCashFlow && (
          <button
            type="button"
            data-testid="operational-cashflow-open-btn"
            onClick={onOpenCashFlow}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFEF] dark:border-[#243B60] bg-white dark:bg-[#0D1B33] px-3 py-1.5 text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap shrink-0"
          >
            Abrir Fluxo de Caixa
            <ArrowRight className="h-3.5 w-3.5 text-[#B48418] dark:text-[#E5BD59]" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 4 Structured Operational KPI Columns (Single-Elevation, Hairline Dividers) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E3EAF4] dark:divide-[#1B3050]">
        {/* 1. Entradas Operacionais */}
        <div
          data-testid="kpi-operational-entradas"
          className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Entradas ({kpis.current.label})
            </span>
            <TrendingUp
              className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399] shrink-0"
              aria-hidden="true"
            />
          </div>
          <div className="mt-1.5 font-mono-num text-xl sm:text-2xl font-extrabold tracking-tight text-[#0E7A54] dark:text-[#34D399]">
            {brl(kpis.current.entradas)}
          </div>
          <DeltaIndicator
            direction={kpis.entradasDelta.direction}
            tone={kpis.entradasDelta.tone}
            formatted={kpis.entradasDelta.formatted}
            previousMonthLabel={kpis.previous.label}
          />
          <div className="mt-1 text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
            {kpis.previous.label}: {brl(kpis.previous.entradas)}
          </div>
        </div>

        {/* 2. Saídas Operacionais */}
        <div
          data-testid="kpi-operational-saidas"
          className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Saídas ({kpis.current.label})
            </span>
            <TrendingDown
              className="h-4 w-4 text-[#B9382C] dark:text-[#F87171] shrink-0"
              aria-hidden="true"
            />
          </div>
          <div className="mt-1.5 font-mono-num text-xl sm:text-2xl font-extrabold tracking-tight text-[#B9382C] dark:text-[#F87171]">
            {brl(kpis.current.saidas)}
          </div>
          <DeltaIndicator
            direction={kpis.saidasDelta.direction}
            tone={kpis.saidasDelta.tone}
            formatted={kpis.saidasDelta.formatted}
            previousMonthLabel={kpis.previous.label}
            subNote={
              kpis.saidasDelta.pct !== null && kpis.saidasDelta.pct < 0
                ? 'Redução'
                : kpis.saidasDelta.pct !== null && kpis.saidasDelta.pct > 0
                  ? 'Aumento'
                  : undefined
            }
          />
          <div className="mt-1 text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
            {kpis.previous.label}: {brl(kpis.previous.saidas)}
          </div>
        </div>

        {/* 3. Saldo Operacional Líquido */}
        <div
          data-testid="kpi-operational-saldo"
          className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Saldo Operacional
            </span>
            <Scale
              className="h-4 w-4 text-[#14366B] dark:text-[#E5BD59] shrink-0"
              aria-hidden="true"
            />
          </div>
          <div
            className={`mt-1.5 font-mono-num text-xl sm:text-2xl font-extrabold tracking-tight ${
              kpis.current.saldoOperacional < 0
                ? 'text-[#B9382C] dark:text-[#F87171]'
                : 'text-[#0A1D3B] dark:text-[#F1F5FB]'
            }`}
          >
            {brl(kpis.current.saldoOperacional)}
          </div>
          <DeltaIndicator
            direction={kpis.saldoDelta.direction}
            tone={kpis.saldoDelta.tone}
            formatted={kpis.saldoDelta.formatted}
            previousMonthLabel={kpis.previous.label}
          />
          <div className="mt-1 text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
            {kpis.previous.label}: {brl(kpis.previous.saldoOperacional)}
          </div>
        </div>

        {/* 4. Margem Operacional & Proporção Entradas vs Saídas */}
        <div
          data-testid="kpi-operational-margem"
          className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Margem Operacional
            </span>
            <span className="text-[11px] font-mono-num font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              {kpis.inflowSharePct}% / {outflowSharePct}%
            </span>
          </div>

          <div
            className={`mt-1.5 font-mono-num text-xl sm:text-2xl font-extrabold tracking-tight ${
              kpis.current.margemOperacionalPct < 0
                ? 'text-[#B9382C] dark:text-[#F87171]'
                : 'text-[#0A1D3B] dark:text-[#F1F5FB]'
            }`}
          >
            {formatPercentBr(kpis.current.margemOperacionalPct, false)}
          </div>

          <DeltaIndicator
            direction={kpis.margemDelta.direction}
            tone={kpis.margemDelta.tone}
            formatted={kpis.margemDelta.formatted}
            previousMonthLabel={kpis.previous.label}
          />

          <div className="mt-2 space-y-1">
            <div
              className="h-1.5 w-full rounded-full bg-[#EDF2FA] dark:bg-[#142542] overflow-hidden flex"
              role="img"
              aria-label={`Proporção do fluxo operacional: ${kpis.inflowSharePct}% entradas e ${outflowSharePct}% saídas`}
            >
              {kpis.inflowSharePct > 0 && (
                <div
                  className="h-full bg-[#0E7A54] dark:bg-[#34D399] transition-all duration-300"
                  style={{ width: `${kpis.inflowSharePct}%` }}
                />
              )}
              {outflowSharePct > 0 && (
                <div
                  className="h-full bg-[#B9382C] dark:bg-[#F87171] transition-all duration-300"
                  style={{ width: `${outflowSharePct}%` }}
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[10.5px] text-[#5A6D88] dark:text-[#8FA4C2] font-mono-num">
              <span>Entradas {kpis.inflowSharePct}%</span>
              <span>Saídas {outflowSharePct}%</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
