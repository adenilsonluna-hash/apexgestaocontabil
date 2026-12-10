import React from 'react';
import {
  BellOff,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  ReceiptText,
  Send,
  Settings2,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import type {
  BrowserPushHistoryEntry,
  BrowserPushPermissionState,
  BrowserPushPreferences,
  BrowserPushTargetView,
} from '../utils/browserPushNotifications';

export interface BrowserPushNotificationsPanelProps {
  permission: BrowserPushPermissionState;
  swReady: boolean;
  prefs: BrowserPushPreferences;
  history: BrowserPushHistoryEntry[];
  statusMessage?: string | null;
  onToggleEnable: () => void;
  onUpdatePrefs: (patch: Partial<BrowserPushPreferences>) => void;
  onSendTest: () => void;
  onClearHistory: () => void;
  onNavigateTarget: (target: BrowserPushTargetView) => void;
  onOpenPreferences?: () => void;
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const BrowserPushNotificationsPanel: React.FC<BrowserPushNotificationsPanelProps> = ({
  permission,
  swReady,
  prefs,
  history,
  statusMessage,
  onToggleEnable,
  onUpdatePrefs,
  onSendTest,
  onClearHistory,
  onNavigateTarget,
  onOpenPreferences,
}) => {
  const isActive = permission === 'granted' && prefs.enabled;

  const statusMeta =
    permission === 'unsupported'
      ? {
          label: 'Indisponível neste navegador',
          toneClass: 'text-[#64748B] dark:text-[#94A3B8]',
          icon: <BellOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
        }
      : permission === 'denied'
        ? {
            label: 'Bloqueadas pelo navegador',
            toneClass: 'text-[#B03A2E] dark:text-[#F87171]',
            icon: <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
          }
        : isActive
          ? {
              label: swReady ? 'Ativas em segundo plano' : 'Ativas no navegador',
              toneClass: 'text-[#0E7A4F] dark:text-[#34D399]',
              icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
            }
          : permission === 'granted'
            ? {
                label: 'Pausadas pelo usuário',
                toneClass: 'text-[#8C6A12] dark:text-[#FBBF24]',
                icon: <BellOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
              }
            : {
                label: 'Permissão pendente',
                toneClass: 'text-[#1D4ED8] dark:text-[#38BDF8]',
                icon: <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
              };

  const primaryButtonLabel =
    permission === 'granted'
      ? prefs.enabled
        ? 'Pausar Push'
        : 'Retomar Push'
      : permission === 'denied'
        ? 'Bloqueado'
        : permission === 'unsupported'
          ? 'Indisponível'
          : 'Ativar Push';

  const canTogglePush = permission === 'default' || permission === 'granted';

  return (
    <section
      className="rounded-xl border border-[#D8E1EE] dark:border-[#1E3A5F] bg-[#F5F8FD] dark:bg-[#081326] p-3 space-y-2.5"
      data-testid="browser-push-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#E2EEFC]">
            <BellRing className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#34D399] shrink-0" aria-hidden="true" />
            <span>Notificações Push do Navegador</span>
          </div>
          <div
            className={`mt-1 inline-flex items-center gap-1 text-[11px] font-bold ${statusMeta.toneClass}`}
            data-testid="browser-push-status"
          >
            {statusMeta.icon}
            <span>{statusMeta.label}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={!canTogglePush}
          onClick={onToggleEnable}
          data-testid="browser-push-toggle-btn"
          className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold whitespace-nowrap transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            isActive
              ? 'border border-[#CBD5E1] dark:border-[#244063] bg-white dark:bg-[#0E1E36] text-[#0B1F40] dark:text-[#E2EEFC] hover:bg-[#EDF2FA] dark:hover:bg-[#162C4D]'
              : 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1F40] hover:brightness-110'
          }`}
        >
          {primaryButtonLabel}
        </button>
      </div>

      {/* Quick toggles synchronized with Preferências de Notificação */}
      <div className="space-y-1.5 pt-1.5 border-t border-[#E0E7F1] dark:border-[#1B3352] text-[11px]">
        <label className="flex items-center justify-between gap-2 cursor-pointer select-none py-0.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F40] dark:text-[#E2EEFC]">
            <ReceiptText className="h-3.5 w-3.5 text-[#B03A2E] dark:text-[#F87171] shrink-0" aria-hidden="true" />
            Vencimentos de impostos
          </span>
          <input
            type="checkbox"
            checked={prefs.notifyUrgentTaxes}
            onChange={(e) => onUpdatePrefs({ notifyUrgentTaxes: e.target.checked })}
            data-testid="browser-push-opt-taxes"
            className="h-3.5 w-3.5 rounded accent-[#0E7A4F] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-2 cursor-pointer select-none py-0.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F40] dark:text-[#E2EEFC]">
            <Wallet className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#FBBF24] shrink-0" aria-hidden="true" />
            Fluxo de caixa
          </span>
          <input
            type="checkbox"
            checked={prefs.notifyCashFlow}
            onChange={(e) => onUpdatePrefs({ notifyCashFlow: e.target.checked })}
            data-testid="browser-push-opt-cashflow"
            className="h-3.5 w-3.5 rounded accent-[#0E7A4F] cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-2 cursor-pointer select-none py-0.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F40] dark:text-[#E2EEFC]">
            <ClipboardCheck className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#34D399] shrink-0" aria-hidden="true" />
            Conclusão de processos contábeis
          </span>
          <input
            type="checkbox"
            checked={prefs.notifyAccountingProcesses}
            onChange={(e) => onUpdatePrefs({ notifyAccountingProcesses: e.target.checked })}
            data-testid="browser-push-opt-accounting"
            className="h-3.5 w-3.5 rounded accent-[#0E7A4F] cursor-pointer"
          />
        </label>
      </div>

      {/* Action row: Open full Preferences screen + Test */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E0E7F1] dark:border-[#1B3352]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSendTest}
            data-testid="browser-push-test-btn"
            className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] dark:border-[#244063] bg-white dark:bg-[#0E1E36] px-2.5 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2EEFC] hover:bg-[#EDF2FA] dark:hover:bg-[#162C4D] whitespace-nowrap transition cursor-pointer"
          >
            <Send className="h-3 w-3 text-[#0E7A4F] dark:text-[#34D399]" aria-hidden="true" />
            <span>Testar</span>
          </button>

          {onOpenPreferences && (
            <button
              type="button"
              onClick={onOpenPreferences}
              data-testid="browser-push-open-prefs-btn"
              className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] dark:border-[#244063] bg-white dark:bg-[#0E1E36] px-2.5 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#D4A437] hover:bg-[#EDF2FA] dark:hover:bg-[#162C4D] whitespace-nowrap transition cursor-pointer"
            >
              <Settings2 className="h-3 w-3" aria-hidden="true" />
              <span>Preferências</span>
            </button>
          )}
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9AB8D3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer"
          >
            Limpar ({history.length})
          </button>
        )}
      </div>

      {statusMessage && (
        <div
          className="rounded-lg border border-[#D8E1EE] dark:border-[#1E3A5F] bg-white/80 dark:bg-[#0D1E36] px-2.5 py-1.5 text-[11px] font-medium text-[#1E3A5F] dark:text-[#BAE6FD]"
          data-testid="browser-push-feedback"
        >
          {statusMessage}
        </div>
      )}

      {permission === 'denied' && (
        <div className="text-[11px] text-[#B03A2E] dark:text-[#FCA5A5] leading-snug">
          Libere a permissão de notificações no ícone de cadeado da barra de endereços para receber alertas em segundo plano.
        </div>
      )}

      {history.length > 0 && (
        <div
          className="space-y-1 pt-1.5 border-t border-[#E0E7F1] dark:border-[#1B3352]"
          data-testid="browser-push-history"
        >
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB8D3]">
            Últimos avisos Push ({history.length})
          </div>
          {history.slice(0, 3).map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => onNavigateTarget(entry.targetView)}
              className="w-full text-left rounded-lg border border-[#E0E7F1] dark:border-[#1B3352] bg-white dark:bg-[#0C1A30] px-2.5 py-1.5 hover:bg-[#EDF2FA] dark:hover:bg-[#132645] transition cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                  {entry.title}
                </span>
                <span className="font-mono-num tabular-nums text-[10px] text-[#4B5A73] dark:text-[#9AB8D3] shrink-0">
                  {formatShortTime(entry.dispatchedAtIso)}
                </span>
              </div>
              <div className="text-[10px] text-[#4B5A73] dark:text-[#9AB8D3] truncate mt-0.5">
                {entry.body}
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
