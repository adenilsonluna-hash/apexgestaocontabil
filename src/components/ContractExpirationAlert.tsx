import { useMemo, useState } from 'react';
import { BellRing, CalendarClock, ChevronDown, ChevronUp, RefreshCw, X } from 'lucide-react';
import { Client, Contract, LedgerEntry, Plan } from '../types/apex';
import { getClientName, getExpiringContractsSummary } from '../utils/finance';
import { brl, formatDate } from '../utils/format';

interface ContractExpirationAlertProps {
  contracts: Contract[];
  entries: LedgerEntry[];
  clients: Client[];
  plans: Plan[];
  today: string;
  onRenewContract: (contract: Contract) => void;
  onSelectContractParcels: (contractId: string) => void;
}

const WINDOW_OPTIONS = [15, 30, 60] as const;

const formatExpirationCountdown = (daysRemaining: number): string => {
  if (daysRemaining < -1) return `Expirado há ${Math.abs(daysRemaining)} dias`;
  if (daysRemaining === -1) return 'Expirou ontem';
  if (daysRemaining === 0) return 'Expira hoje';
  if (daysRemaining === 1) return 'Expira amanhã';
  return `Expira em ${daysRemaining} dias`;
};

export function ContractExpirationAlert({
  contracts,
  entries,
  clients,
  plans,
  today,
  onRenewContract,
  onSelectContractParcels,
}: ContractExpirationAlertProps) {
  const [daysWindow, setDaysWindow] = useState<number>(30);
  const [expanded, setExpanded] = useState(false);
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null);

  const summary = useMemo(
    () => getExpiringContractsSummary(contracts, entries, today, daysWindow),
    [contracts, entries, today, daysWindow],
  );

  const signature = useMemo(
    () =>
      summary.items
        .map((item) => `${item.contract.id}:${item.expirationDate}:${item.openParcels}:${daysWindow}`)
        .join('|'),
    [summary.items, daysWindow],
  );

  if (contracts.length === 0) {
    return null;
  }

  if (dismissedSignature === signature && summary.items.length > 0) {
    return null;
  }

  if (summary.items.length === 0) {
    return (
      <section
        role="region"
        aria-label="Monitoramento de expiração de contratos"
        className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#0E7A4F]/10 dark:bg-[#4CC38A]/15 border border-[#0E7A4F]/20 dark:border-[#4CC38A]/25 flex items-center justify-center shrink-0 text-[#0E7A4F] dark:text-[#4CC38A]">
            <CalendarClock className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Nenhum contrato próximo da expiração nos próximos {daysWindow} dias
            </div>
            <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Monitoramento automático ativo sobre {contracts.length} contrato(s) vigente(s).
            </div>
          </div>
        </div>

        <div
          role="group"
          aria-label="Janela de antecedência para contratos"
          className="inline-flex rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] p-0.5 text-xs shrink-0"
        >
          {WINDOW_OPTIONS.map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setDaysWindow(days)}
              aria-pressed={daysWindow === days}
              className={`px-2.5 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                daysWindow === days
                  ? 'bg-white dark:bg-[#17263F] text-[#0B1F40] dark:text-[#F1F3F8] shadow-xs'
                  : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
              }`}
            >
              {days}d
            </button>
          ))}
        </div>
      </section>
    );
  }

  const visibleLimit = 4;
  const hasMore = summary.items.length > visibleLimit;
  const visibleItems = expanded ? summary.items : summary.items.slice(0, visibleLimit);

  return (
    <section
      role="region"
      aria-label="Notificação automática de contratos próximos da expiração"
      className="rounded-xl border border-[#D97706]/40 dark:border-[#D4A437]/35 bg-[#FFFBEB]/85 dark:bg-[#192334] overflow-hidden"
    >
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#E5CFA0]/60 dark:border-[#26354F]">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#FEF3C7] dark:bg-[#2A261C] border border-[#D97706]/30 dark:border-[#D4A437]/35 flex items-center justify-center shrink-0 text-[#B45309] dark:text-[#FBBF24]">
            <BellRing className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Contratos próximos da expiração ({daysWindow} dias)
            </h2>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
              {summary.items.length}{' '}
              {summary.items.length === 1 ? 'contrato requer atenção' : 'contratos requerem atenção'}
              {summary.expiredCount > 0 && (
                <>
                  {' · '}
                  <span className="font-semibold text-[#B03A2E] dark:text-[#F07B6E]">
                    {summary.expiredCount} expirado(s)
                  </span>
                </>
              )}
              {summary.expiringSoonCount > 0 && (
                <>
                  {' · '}
                  <span className="font-semibold text-[#B45309] dark:text-[#FBBF24]">
                    {summary.expiringSoonCount} a expirar
                  </span>
                </>
              )}
              {' · '}
              Receita mensal envolvida: {brl(summary.totalMonthlyValue)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Janela de antecedência para contratos"
            className="inline-flex rounded-lg border border-[#E5CFA0]/70 dark:border-[#2A3B59] bg-white/80 dark:bg-[#111F36] p-0.5 text-xs"
          >
            {WINDOW_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setDaysWindow(days)}
                aria-pressed={daysWindow === days}
                className={`px-2 py-1 rounded-md font-bold transition cursor-pointer whitespace-nowrap ${
                  daysWindow === days
                    ? 'bg-[#0B1F40] text-white dark:bg-[#D4A437] dark:text-[#1A1305]'
                    : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setDismissedSignature(signature)}
            aria-label="Dispensar alerta de contratos"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white hover:bg-[#F5E6C4]/50 dark:hover:bg-[#22314D] transition cursor-pointer whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" />
            Dispensar
          </button>
        </div>
      </div>

      <div className="divide-y divide-[#E5CFA0]/50 dark:divide-[#26354F]">
        {visibleItems.map(({ contract, expirationDate, daysRemaining, source, openParcels, totalParcels }) => {
          const clientName = getClientName(clients, contract.cli);
          const planName = plans.find((p) => p.id === contract.pl)?.nome || 'Plano personalizado';
          const isExpired = daysRemaining < 0;
          const urgencyTone =
            isExpired || daysRemaining === 0
              ? 'text-[#B03A2E] dark:text-[#F07B6E]'
              : 'text-[#B45309] dark:text-[#FBBF24]';

          return (
            <div
              key={contract.id}
              className="px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-sm hover:bg-white/55 dark:hover:bg-[#1E2B40]/70 transition"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span className={`font-extrabold whitespace-nowrap ${urgencyTone}`}>
                    {formatExpirationCountdown(daysRemaining)}
                  </span>
                  <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                    Expira em {formatDate(expirationDate)}
                  </span>
                  <span className="text-[#4B5A73] dark:text-[#B3BFD3] whitespace-nowrap">
                    · {source === 'vigencia' ? 'Vigência definida' : 'Fim das parcelas geradas'}
                  </span>
                </div>
                <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate mt-0.5">
                  {clientName} — Plano {planName}
                </div>
                <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                  Mensalidade: {brl(contract.valor)} · Dia {contract.dia} · {openParcels} em aberto de {totalParcels} parcela(s)
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 ml-auto">
                <button
                  type="button"
                  onClick={() => onSelectContractParcels(contract.id)}
                  className="rounded-lg border border-[#E0E4EC] dark:border-[#2A3B59] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition cursor-pointer whitespace-nowrap"
                >
                  Ver parcelas
                </button>
                <button
                  type="button"
                  onClick={() => onRenewContract(contract)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Renovar +12 meses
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
                Mostrar todos ({summary.items.length})
                <ChevronDown className="h-3.5 w-3.5" />
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
