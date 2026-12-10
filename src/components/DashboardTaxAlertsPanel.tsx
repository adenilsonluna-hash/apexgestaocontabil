import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Settings2,
  X,
} from 'lucide-react';
import { AppState, ClientAreaSubView } from '../types/apex';
import { brl, formatDate, formatReference } from '../utils/format';
import {
  buildDashboardTaxAlerts,
  DashboardTaxAlertItem,
  DEFAULT_TAX_TOLERANCE_DAYS,
  formatTaxCountdown,
  resolveTaxDefaultTemplates,
} from '../utils/taxReminders';
import { useConfirmAction } from './ConfirmDialogContext';

interface DashboardTaxAlertsPanelProps {
  state: AppState;
  today: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNavigateTaxConfig?: () => void;
  onNavigateClientArea?: (clientId?: string, subTab?: ClientAreaSubView) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function DashboardTaxAlertsPanel({
  state,
  today,
  onUpdateState,
  onNavigateTaxConfig,
  onNavigateClientArea,
  onNotify,
}: DashboardTaxAlertsPanelProps) {
  const { confirmAction } = useConfirmAction();
  const [expanded, setExpanded] = useState(false);
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null);

  const toleranceDays = state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS;

  const summary = useMemo(
    () =>
      buildDashboardTaxAlerts(
        state.config.taxDefaults,
        state.taxReminders || [],
        state.c,
        state.d || [],
        today,
        toleranceDays,
      ),
    [state.config.taxDefaults, toleranceDays, state.taxReminders, state.c, state.d, today],
  );

  const signature = useMemo(
    () =>
      `${summary.toleranceDays}|` +
      summary.alerts
        .map(
          (a) =>
            `${a.id}:${a.competence}:${a.dueDateIso}:${a.urgency}:${a.pendingClients.length}:${a.settledClientsCount}`,
        )
        .join('|'),
    [summary.alerts, summary.toleranceDays],
  );

  if (summary.totalAlerts === 0 || dismissedSignature === signature) {
    return null;
  }

  const visibleLimit = 4;
  const hasMore = summary.alerts.length > visibleLimit;
  const visibleAlerts = expanded ? summary.alerts : summary.alerts.slice(0, visibleLimit);

  const handleMarkPaid = async (item: DashboardTaxAlertItem) => {
    const comp = item.competence || summary.competence;
    const confirmed = await confirmAction({
      title: 'Deseja confirmar a baixa desta obrigação?',
      description: `Deseja confirmar a quitação de ${item.codigo} (${formatReference(comp)})${item.clientName ? ` — ${item.clientName}` : ''}?`,
      amount: item.estimatedTotal > 0 ? item.estimatedTotal : undefined,
      warningNote: 'Nenhuma conta ou guia é baixada sem sua confirmação.',
      confirmLabel: 'Sim, confirmar quitação',
      cancelLabel: 'Cancelar',
      tone: 'warning',
    });
    if (!confirmed) return;
    if (item.source === 'client' && item.reminderId) {
      onUpdateState(
        (prev) => ({
          ...prev,
          taxReminders: (prev.taxReminders || []).map((r) =>
            r.id === item.reminderId
              ? {
                  ...r,
                  competenciasPagas: [...new Set([...(r.competenciasPagas || []), comp])],
                }
              : r,
          ),
        }),
        `Marcou imposto ${item.codigo} (${formatReference(comp)}) como pago para ${item.clientName || 'cliente'}`,
      );
      onNotify(`${item.codigo} (${formatReference(comp)}) marcado como pago.`, true);
      return;
    }

    onUpdateState(
      (prev) => {
        const currentDefaults = resolveTaxDefaultTemplates(prev.config.taxDefaults);
        const nextDefaults = currentDefaults.map((tpl) =>
          tpl.codigo === item.codigo
            ? {
                ...tpl,
                competenciasPagas: [...new Set([...(tpl.competenciasPagas || []), comp])],
              }
            : tpl,
        );
        const pendingClientIds = new Set(item.pendingClients.map((c) => c.id));
        const nextReminders = (prev.taxReminders || []).map((r) =>
          r.codigo.trim().toUpperCase() === item.codigo && pendingClientIds.has(r.cli)
            ? {
                ...r,
                competenciasPagas: [...new Set([...(r.competenciasPagas || []), comp])],
              }
            : r,
        );
        return {
          ...prev,
          config: {
            ...prev.config,
            taxDefaults: nextDefaults,
          },
          taxReminders: nextReminders,
        };
      },
      `Marcou imposto recorrente ${item.codigo} (${formatReference(comp)}) como quitado no painel`,
    );
    onNotify(`${item.codigo} (${formatReference(comp)}) marcado como quitado.`, true);
  };

  const formatShortMonth = (isoDate: string): string => {
    const monthNames = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
    const parts = isoDate.split('-');
    const monthIdx = Number(parts[1] || '1') - 1;
    return monthNames[monthIdx] || 'MÊS';
  };

  return (
    <section
      role="region"
      data-testid="dashboard-tax-obligations-list"
      aria-label="Obrigações tributárias recorrentes"
      className="space-y-3"
    >
      {/* Clean Neutral Summary & Control Strip */}
      <div className="rounded-xl border border-[#E2E8F2] dark:border-[#1E3354] bg-[#F7FAFE] dark:bg-[#091529] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] font-mono-num">
            Comp. {formatReference(summary.competence)}
          </span>
          {summary.overdueCount > 0 && (
            <span className="inline-flex items-center gap-1 font-bold text-[#B03A2E] dark:text-[#F87171] font-mono-num">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {summary.overdueCount} vencida{summary.overdueCount === 1 ? '' : 's'}
            </span>
          )}
          {summary.dueTodayCount > 0 && (
            <span className="inline-flex items-center gap-1 font-bold text-[#B45309] dark:text-[#FBBF24] font-mono-num">
              <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {summary.dueTodayCount} hoje
            </span>
          )}
          {summary.upcomingCount > 0 && (
            <span className="font-semibold text-[#475569] dark:text-[#9DB2CE] font-mono-num">
              {summary.upcomingCount} próxima{summary.upcomingCount === 1 ? '' : 's'}
            </span>
          )}
          {summary.estimatedTotal > 0 && (
            <span className="text-[#475569] dark:text-[#9DB2CE] font-mono-num">
              Estimado:{' '}
              <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                {brl(summary.estimatedTotal)}
              </strong>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0 print:hidden">
          {onNavigateTaxConfig && (
            <button
              type="button"
              onClick={onNavigateTaxConfig}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4F0] dark:border-[#243756] bg-white dark:bg-[#101E35] px-2.5 py-1 text-[11.5px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#0B1F40]/40 dark:hover:border-[#D4A437]/50 transition cursor-pointer whitespace-nowrap"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#8A6310] dark:text-[#F0C85B]" aria-hidden="true" />
              Datas padrão
            </button>
          )}
          <button
            type="button"
            onClick={() => setDismissedSignature(signature)}
            aria-label="Dispensar alertas de impostos recorrentes"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-semibold text-[#64748B] dark:text-[#94A3B8] hover:text-[#0A1D3B] dark:hover:text-white hover:bg-[#E9EFF8] dark:hover:bg-[#192B47] transition cursor-pointer whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            Ocultar
          </button>
        </div>
      </div>

      {/* Structured Obligation Rows */}
      <div className="rounded-xl border border-[#E2E8F2] dark:border-[#1E3354] bg-white dark:bg-[#0D1B33] divide-y divide-[#E8EEF6] dark:divide-[#192C4A] overflow-hidden">
        {visibleAlerts.map((item) => {
          const isOverdue = item.urgency === 'vencido';
          const isDueToday = item.urgency === 'vence_hoje';
          const firstClientId = item.clientId || item.pendingClients[0]?.id;
          const dueDay = item.dueDateIso.split('-')[2] || String(item.diaVencimento).padStart(2, '0');
          const dueMonthShort = formatShortMonth(item.dueDateIso);
          const clientPreview =
            item.source === 'client'
              ? item.clientName
              : item.pendingClients.length > 0
                ? `${item.pendingClients.length} empresa${item.pendingClients.length === 1 ? '' : 's'}: ${item.pendingClients
                    .slice(0, 2)
                    .map((c) => c.nome)
                    .join(', ')}${item.pendingClients.length > 2 ? ` +${item.pendingClients.length - 2}` : ''}`
                : 'Regra padrão do escritório';

          return (
            <div
              key={item.id}
              className="px-3.5 py-3 flex flex-wrap sm:flex-nowrap items-center gap-3 hover:bg-[#F7FAFE] dark:hover:bg-[#132542]/70 transition-colors"
            >
              {/* Calendar Date Tile */}
              <div
                className={`w-11 h-11 rounded-xl border flex flex-col items-center justify-center shrink-0 font-mono-num leading-none ${
                  isOverdue
                    ? 'bg-[#FEF2F2] dark:bg-[#2F1820] border-[#F6C8C8] dark:border-[#5C2935] text-[#B03A2E] dark:text-[#F87171]'
                    : isDueToday
                      ? 'bg-[#FFFBEB] dark:bg-[#2E2410] border-[#F3D89A] dark:border-[#5E481B] text-[#B45309] dark:text-[#FBBF24]'
                      : 'bg-[#F4F7FC] dark:bg-[#11223E] border-[#DCE4F0] dark:border-[#243756] text-[#14366B] dark:text-[#93C5FD]'
                }`}
              >
                <span className="text-sm font-extrabold">{dueDay}</span>
                <span className="text-[9.5px] font-bold tracking-wider mt-0.5 opacity-85">
                  {dueMonthShort}
                </span>
              </div>

              {/* Obligation Info */}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center rounded-md bg-[#EEF3FA] dark:bg-[#172C4D] px-1.5 py-0.5 text-[10.5px] font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F5D374] shrink-0">
                    {item.codigo}
                  </span>
                  <span className="text-[13px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                    {item.nome}
                  </span>
                </div>
                <div className="text-xs text-[#475569] dark:text-[#9DB2CE] truncate mt-0.5">
                  {clientPreview}
                  {item.settledClientsCount > 0 && (
                    <span className="text-[#0E7A54] dark:text-[#34D399] font-semibold">
                      {' · '}
                      {item.settledClientsCount} quitada{item.settledClientsCount === 1 ? '' : 's'}
                    </span>
                  )}
                  <span className="text-[#64748B] dark:text-[#7E95B8] font-mono-num">
                    {' · '}
                    Prazo {formatDate(item.dueDateIso)}
                    {item.legalAdjusted && item.adjustmentReason ? ` (${item.adjustmentReason})` : ''}
                  </span>
                </div>
              </div>

              {/* Status & Value */}
              <div className="text-right shrink-0 min-w-[104px]">
                <div
                  className={`text-xs font-extrabold whitespace-nowrap ${
                    isOverdue
                      ? 'text-[#B03A2E] dark:text-[#F87171]'
                      : isDueToday
                        ? 'text-[#B45309] dark:text-[#FBBF24]'
                        : 'text-[#475569] dark:text-[#9DB2CE]'
                  }`}
                >
                  {formatTaxCountdown(item.daysRemaining, item.businessDaysRemaining)}
                </div>
                {item.estimatedTotal > 0 ? (
                  <div className="text-xs font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB] mt-0.5">
                    {brl(item.estimatedTotal)}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#64748B] dark:text-[#7E95B8] mt-0.5">
                    Sem valor est.
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex items-center gap-1.5 shrink-0 print:hidden">
                {onNavigateClientArea && firstClientId && (
                  <button
                    type="button"
                    onClick={() => onNavigateClientArea(firstClientId, 'guias')}
                    className="rounded-lg border border-[#DCE4F0] dark:border-[#243756] bg-white dark:bg-[#11223E] px-2.5 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#E2EAF7] hover:bg-[#F2F6FC] dark:hover:bg-[#1A2F52] transition cursor-pointer whitespace-nowrap"
                  >
                    Guias
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleMarkPaid(item)}
                  title="Marcar imposto como pago"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A54] hover:bg-[#0B6646] text-white px-2.5 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Quitar
                </button>
              </div>
            </div>
          );
        })}

        {hasMore && (
          <div className="px-4 py-2 bg-[#FAFBFD] dark:bg-[#091529]/60 flex items-center justify-between text-xs">
            <span className="text-[#64748B] dark:text-[#94A3B8] font-mono-num">
              Exibindo {visibleAlerts.length} de {summary.alerts.length} obrigações
            </span>
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="inline-flex items-center gap-1 font-bold text-[#0A1D3B] dark:text-[#F5D374] hover:underline cursor-pointer"
            >
              {expanded ? (
                <>
                  Mostrar menos
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Ver todas ({summary.alerts.length})
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
