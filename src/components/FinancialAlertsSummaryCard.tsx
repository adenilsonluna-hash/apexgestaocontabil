import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  CheckCircle2,
  Clock,
  SlidersHorizontal,
} from 'lucide-react';
import {
  buildFinancialAlertsSummary,
  DashboardOverview,
  FinancialAlertStatusLevel,
} from '../utils/dashboardMetrics';
import { brl } from '../utils/format';

interface FinancialAlertsSummaryCardProps {
  overview: DashboardOverview;
  onOpenPayables: () => void;
  onOpenReceivables: () => void;
  onFocusDueSoonQueue: () => void;
  onOpenSettings?: () => void;
}

const STATUS_STYLE: Record<
  FinancialAlertStatusLevel,
  {
    textClass: string;
    dotClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  em_dia: {
    textClass: 'text-[#0E7A4F] dark:text-[#4CC38A]',
    dotClass: 'bg-[#0E7A4F] dark:bg-[#4CC38A]',
    Icon: CheckCircle2,
  },
  atencao: {
    textClass: 'text-[#B45309] dark:text-[#FBBF24]',
    dotClass: 'bg-[#D97706] dark:bg-[#FBBF24]',
    Icon: Clock,
  },
  critico: {
    textClass: 'text-[#B03A2E] dark:text-[#F07B6E]',
    dotClass: 'bg-[#B03A2E] dark:bg-[#F07B6E]',
    Icon: AlertTriangle,
  },
};

export function FinancialAlertsSummaryCard({
  overview,
  onOpenPayables,
  onOpenReceivables,
  onFocusDueSoonQueue,
  onOpenSettings,
}: FinancialAlertsSummaryCardProps) {
  const summary = buildFinancialAlertsSummary(overview);
  const statusMeta = STATUS_STYLE[summary.level];
  const StatusIcon = statusMeta.Icon;

  const hasDueSoon = summary.totalDueSoonCount > 0;
  const payablesBarWidth =
    summary.payable.dueSoonCount > 0 ? Math.max(8, summary.payable.alertSharePct) : 0;
  const receivablesBarWidth =
    summary.receivable.dueSoonCount > 0 ? Math.max(8, summary.receivable.alertSharePct) : 0;

  return (
    <section
      aria-label="Resumo Visual dos Alertas Financeiros"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden"
    >
      {/* Header row */}
      <div className="px-5 py-4 border-b border-[#E8ECF4] dark:border-[#1E2E4A] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="text-sm sm:text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
              <BellRing
                className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0"
                aria-hidden="true"
              />
              <span>Status dos alertas financeiros</span>
            </h3>
            <span aria-hidden="true" className="text-[#CBD4E1] dark:text-[#2D4063]">
              ·
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-bold ${statusMeta.textClass}`}
            >
              <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{summary.statusLabel}</span>
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">{summary.headline}</p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <span className="text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
            Janelas: Pagar{' '}
            <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
              {summary.payable.alertDays}d
            </strong>{' '}
            · Receber{' '}
            <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
              {summary.receivable.alertDays}d
            </strong>
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onFocusDueSoonQueue}
              className="inline-flex items-center gap-1 font-bold text-[#0B1F40] dark:text-[#7FA6EB] hover:underline cursor-pointer whitespace-nowrap"
            >
              Ver fila
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="inline-flex items-center gap-1 font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Ajustar prazos
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3-column single-elevation visual breakdown separated by hairline dividers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#E8ECF4] dark:divide-[#1E2E4A]">
        {/* Col 1: Overall Alert Panorama */}
        <div className="lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
              Itens no intervalo de alerta
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                {summary.totalDueSoonCount}
              </span>
              <span className="text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                {summary.totalDueSoonCount === 1 ? 'título próximo' : 'títulos próximos'}
              </span>
            </div>
            <div className="mt-1 text-xs font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
              Volume somado:{' '}
              <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">
                {brl(summary.totalDueSoonAmount)}
              </strong>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
              <span>Composição dos alertas</span>
              <span className="font-mono-num">
                {hasDueSoon
                  ? `Pagar ${summary.payableVolumeSharePct}% · Receber ${summary.receivableVolumeSharePct}%`
                  : 'Sem itens no intervalo'}
              </span>
            </div>
            <div
              className="h-2.5 w-full rounded-full bg-[#EDF1F7] dark:bg-[#1B2B45] overflow-hidden flex"
              role="img"
              aria-label={
                hasDueSoon
                  ? `Composição dos alertas: ${summary.payableVolumeSharePct}% contas a pagar e ${summary.receivableVolumeSharePct}% contas a receber`
                  : 'Nenhum item no intervalo configurado de alertas financeiros'
              }
            >
              {hasDueSoon ? (
                <>
                  {summary.payableVolumeSharePct > 0 && (
                    <div
                      className="h-full bg-[#D97706] dark:bg-[#F59E0B] transition-all duration-300"
                      style={{ width: `${summary.payableVolumeSharePct}%` }}
                    />
                  )}
                  {summary.receivableVolumeSharePct > 0 && (
                    <div
                      className="h-full bg-[#0E7A4F] dark:bg-[#4CC38A] transition-all duration-300"
                      style={{ width: `${summary.receivableVolumeSharePct}%` }}
                    />
                  )}
                </>
              ) : (
                <div className="h-full w-full bg-[#0E7A4F]/25 dark:bg-[#4CC38A]/25" />
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] pt-0.5">
              <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
                <span
                  className="h-2 w-2 rounded-full bg-[#D97706] dark:bg-[#F59E0B]"
                  aria-hidden="true"
                />
                A pagar ({summary.payable.dueSoonCount})
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#4B5A73] dark:text-[#B3BFD3]">
                <span
                  className="h-2 w-2 rounded-full bg-[#0E7A4F] dark:bg-[#4CC38A]"
                  aria-hidden="true"
                />
                A receber ({summary.receivable.dueSoonCount})
              </span>
            </div>
          </div>
        </div>

        {/* Col 2: Contas a Pagar in configured interval */}
        <div className="lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#B45309] dark:text-[#FBBF24]">
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Contas a Pagar
              </span>
              <span className="text-[11px] font-semibold font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                Próximos {summary.payable.alertDays}d
              </span>
            </div>

            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {summary.payable.dueSoonCount}
                </span>
                <span className="text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                  {summary.payable.dueSoonCount === 1 ? 'item vencendo' : 'itens vencendo'}
                </span>
              </div>
              <span className="text-sm font-extrabold font-mono-num text-[#B45309] dark:text-[#FBBF24]">
                {brl(summary.payable.dueSoonTotal)}
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                <span>
                  {summary.payable.dueSoonCount} de {summary.payable.openCount} em aberto
                </span>
                <span>{summary.payable.alertSharePct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EDF1F7] dark:bg-[#1B2B45] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#D97706] dark:bg-[#F59E0B] transition-all duration-300"
                  style={{ width: `${payablesBarWidth}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs pt-1">
            {summary.payable.overdueCount > 0 ? (
              <span className="font-semibold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                {summary.payable.overdueCount} vencido(s) · {brl(summary.payable.overdueTotal)}
              </span>
            ) : (
              <span className="text-[#0E7A4F] dark:text-[#4CC38A] font-semibold">
                Sem títulos vencidos
              </span>
            )}
            <button
              type="button"
              onClick={onOpenPayables}
              className="inline-flex items-center gap-1 font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer whitespace-nowrap"
            >
              Abrir Contas a Pagar
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Col 3: Contas a Receber in configured interval */}
        <div className="lg:col-span-4 p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0E7A4F] dark:text-[#4CC38A]">
                <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Contas a Receber
              </span>
              <span className="text-[11px] font-semibold font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                Próximos {summary.receivable.alertDays}d
              </span>
            </div>

            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {summary.receivable.dueSoonCount}
                </span>
                <span className="text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                  {summary.receivable.dueSoonCount === 1 ? 'item vencendo' : 'itens vencendo'}
                </span>
              </div>
              <span className="text-sm font-extrabold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
                {brl(summary.receivable.dueSoonTotal)}
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                <span>
                  {summary.receivable.dueSoonCount} de {summary.receivable.openCount} em aberto
                </span>
                <span>{summary.receivable.alertSharePct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#EDF1F7] dark:bg-[#1B2B45] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0E7A4F] dark:bg-[#4CC38A] transition-all duration-300"
                  style={{ width: `${receivablesBarWidth}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs pt-1">
            {summary.receivable.overdueCount > 0 ? (
              <span className="font-semibold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
                {summary.receivable.overdueCount} vencido(s) · {brl(summary.receivable.overdueTotal)}
              </span>
            ) : (
              <span className="text-[#0E7A4F] dark:text-[#4CC38A] font-semibold">
                Sem títulos vencidos
              </span>
            )}
            <button
              type="button"
              onClick={onOpenReceivables}
              className="inline-flex items-center gap-1 font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer whitespace-nowrap"
            >
              Abrir Contas a Receber
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
