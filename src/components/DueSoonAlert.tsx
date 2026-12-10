import { useMemo, useState } from 'react';
import { ArrowRight, BellRing, ChevronDown, ChevronUp, Settings2, X } from 'lucide-react';
import { Client, FinanceSubView, LedgerEntry } from '../types/apex';
import {
  clampPayableAlertDays,
  clampReceivableAlertDays,
  DEFAULT_PAYABLE_ALERT_DAYS,
  DEFAULT_RECEIVABLE_ALERT_DAYS,
  getClientName,
  getDueSoonSummary,
  getEntryPaidAmount,
} from '../utils/finance';
import { brl, formatDate } from '../utils/format';

interface DueSoonAlertProps {
  entries: LedgerEntry[];
  clients: Client[];
  today: string;
  payableDaysAhead?: number;
  receivableDaysAhead?: number;
  onNavigateFinance: (sub: FinanceSubView) => void;
  onOpenSettings?: () => void;
}

const formatCountdown = (daysRemaining: number): string => {
  if (daysRemaining === 0) return 'Vence hoje';
  if (daysRemaining === 1) return 'Vence amanhã';
  return `Vence em ${daysRemaining} dias`;
};

export function DueSoonAlert({
  entries,
  clients,
  today,
  payableDaysAhead = DEFAULT_PAYABLE_ALERT_DAYS,
  receivableDaysAhead = DEFAULT_RECEIVABLE_ALERT_DAYS,
  onNavigateFinance,
  onOpenSettings,
}: DueSoonAlertProps) {
  const [expanded, setExpanded] = useState(false);
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null);

  const resolvedPayableDays = clampPayableAlertDays(payableDaysAhead);
  const resolvedReceivableDays = clampReceivableAlertDays(receivableDaysAhead);

  const summary = useMemo(
    () => getDueSoonSummary(entries, today, resolvedReceivableDays, resolvedPayableDays),
    [entries, today, resolvedReceivableDays, resolvedPayableDays],
  );

  const signature = useMemo(
    () =>
      `${resolvedPayableDays}|${resolvedReceivableDays}|` +
      summary.items
        .map((item) => `${item.entry.id}:${item.remainingAmount}:${item.entry.venc}`)
        .join('|'),
    [summary.items, resolvedPayableDays, resolvedReceivableDays],
  );

  if (summary.items.length === 0 || dismissedSignature === signature) {
    return null;
  }

  const visibleLimit = 4;
  const hasMore = summary.items.length > visibleLimit;
  const visibleItems = expanded ? summary.items : summary.items.slice(0, visibleLimit);

  const alertHeading =
    resolvedPayableDays === resolvedReceivableDays
      ? `Contas vencendo nos próximos ${resolvedPayableDays} ${resolvedPayableDays === 1 ? 'dia' : 'dias'}`
      : summary.receivableCount === 0
        ? `Contas a pagar vencendo nos próximos ${resolvedPayableDays} ${resolvedPayableDays === 1 ? 'dia' : 'dias'}`
        : summary.payableCount === 0
          ? `Contas a receber vencendo nos próximos ${resolvedReceivableDays} ${resolvedReceivableDays === 1 ? 'dia' : 'dias'}`
          : `Contas vencendo em breve (A pagar: ${resolvedPayableDays}d · A receber: ${resolvedReceivableDays}d)`;

  return (
    <section
      role="region"
      aria-label={alertHeading}
      className="rounded-xl border border-[#D97706]/40 dark:border-[#D4A437]/35 bg-[#FFFBEB]/85 dark:bg-[#192334] overflow-hidden"
    >
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#E5CFA0]/60 dark:border-[#26354F]">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#FEF3C7] dark:bg-[#2A261C] border border-[#D97706]/30 dark:border-[#D4A437]/35 flex items-center justify-center shrink-0 text-[#B45309] dark:text-[#FBBF24]">
            <BellRing className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {alertHeading}
            </h2>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
              {summary.items.length}{' '}
              {summary.items.length === 1 ? 'conta em aberto' : 'contas em aberto'}
              {summary.receivableCount > 0 && (
                <>
                  {' · '}
                  <span className="font-semibold text-[#0E7A4F] dark:text-[#4CC38A]">
                    A receber: {brl(summary.receivableTotal)} ({summary.receivableCount})
                  </span>
                </>
              )}
              {summary.payableCount > 0 && (
                <>
                  {' · '}
                  <span className="font-semibold text-[#B03A2E] dark:text-[#F07B6E]">
                    Contas a pagar: {brl(summary.payableTotal)} ({summary.payableCount})
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {summary.receivableCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigateFinance('receber')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E7A4F]/30 dark:border-[#4CC38A]/35 bg-white/80 dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:bg-white dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
            >
              Ver Contas a Receber
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {summary.payableCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigateFinance('pagar')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#B03A2E]/30 dark:border-[#F07B6E]/35 bg-white/80 dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:bg-white dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
            >
              Ver Contas a Pagar
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#2A3B59] bg-white/80 dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              Ajustar prazo
            </button>
          )}
          <button
            type="button"
            onClick={() => setDismissedSignature(signature)}
            aria-label="Dispensar alerta de vencimentos"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white hover:bg-[#F5E6C4]/50 dark:hover:bg-[#22314D] transition cursor-pointer whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" />
            Dispensar
          </button>
        </div>
      </div>

      <div className="divide-y divide-[#E5CFA0]/50 dark:divide-[#26354F]">
        {visibleItems.map(({ entry, daysRemaining, remainingAmount }) => {
          const isReceivable = entry.tipo === 'r';
          const counterparty = isReceivable
            ? getClientName(clients, entry.cli)
            : entry.forn || 'Fornecedor não informado';
          const paid = getEntryPaidAmount(entry);
          const countdownTone =
            daysRemaining === 0
              ? 'text-[#B03A2E] dark:text-[#F07B6E]'
              : 'text-[#B45309] dark:text-[#FBBF24]';

          return (
            <div
              key={entry.id}
              className="px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-sm hover:bg-white/55 dark:hover:bg-[#1E2B40]/70 transition"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span className={`font-extrabold whitespace-nowrap ${countdownTone}`}>
                    {formatCountdown(daysRemaining)}
                  </span>
                  <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                    {formatDate(entry.venc)}
                  </span>
                  <span
                    className={`font-bold whitespace-nowrap ${
                      isReceivable
                        ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                        : 'text-[#B03A2E] dark:text-[#F07B6E]'
                    }`}
                  >
                    {isReceivable ? 'A receber' : 'A pagar'}
                  </span>
                </div>
                <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8] truncate mt-0.5">
                  {entry.desc}
                </div>
                <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] truncate">
                  {isReceivable ? 'Cliente' : 'Fornecedor'}: {counterparty}
                  {paid > 0 && (
                    <span className="font-mono-num">
                      {' · '}Parcial ({brl(paid)} já {isReceivable ? 'recebido' : 'pago'})
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 ml-auto">
                <div className="text-right">
                  <div className="font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                    {brl(remainingAmount)}
                  </div>
                  {paid > 0 && (
                    <div className="text-[11px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                      de {brl(entry.valor)}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateFinance(isReceivable ? 'receber' : 'pagar')}
                  className="rounded-lg border border-[#E0E4EC] dark:border-[#2A3B59] bg-white dark:bg-[#111F36] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
                >
                  Abrir
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {hasMore && (
        <div className="px-4 py-2 border-t border-[#E5CFA0]/50 dark:border-[#26354F] flex justify-end">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#B45309] dark:text-[#FBBF24] hover:underline cursor-pointer"
          >
            {expanded ? (
              <>
                Mostrar menos
                <ChevronUp className="h-3.5 w-3.5" />
              </>
            ) : (
              <>
                Mostrar todas ({summary.items.length})
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
