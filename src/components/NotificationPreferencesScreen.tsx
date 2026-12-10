import React, { useState } from 'react';
import {
  ArrowUpRight,
  BellOff,
  BellRing,
  CheckCircle2,
  ClipboardCheck,
  GitBranch,
  ReceiptText,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  countPrimaryEnabledCategories,
  getBrowserPushCategoryLabel,
  type BrowserPushCategory,
  type BrowserPushHistoryEntry,
  type BrowserPushPermissionState,
  type BrowserPushPreferences,
  type BrowserPushTargetView,
} from '../utils/browserPushNotifications';

export interface NotificationPreferencesScreenProps {
  permission: BrowserPushPermissionState;
  swReady: boolean;
  prefs: BrowserPushPreferences;
  history: BrowserPushHistoryEntry[];
  statusMessage?: string | null;
  onToggleEnable: () => void;
  onUpdatePrefs: (patch: Partial<BrowserPushPreferences>) => void;
  onResetPrefs: () => void;
  onSaveConfirm: () => void;
  onSendTest: (category?: BrowserPushCategory) => void;
  onClearHistory: () => void;
  onNavigateTarget: (target: BrowserPushTargetView) => void;
}

const LEAD_DAYS_OPTIONS = [
  { value: 0, label: 'No dia do vencimento' },
  { value: 1, label: '1 dia antes' },
  { value: 2, label: '2 dias antes' },
  { value: 3, label: '3 dias antes' },
  { value: 5, label: '5 dias antes' },
  { value: 7, label: '7 dias antes' },
  { value: 10, label: '10 dias antes' },
];

function formatDateTimeBr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--/-- --:--';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDeliveryMethod(method: BrowserPushHistoryEntry['deliveryMethod']): string {
  if (method === 'service_worker') return 'Service Worker';
  if (method === 'window_notification') return 'Push do navegador';
  return 'Registro local';
}

interface SwitchControlProps {
  id: string;
  checked: boolean;
  label: string;
  testId: string;
  onChange: (next: boolean) => void;
}

const SwitchControl: React.FC<SwitchControlProps> = ({
  id,
  checked,
  label,
  testId,
  onChange,
}) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    data-testid={testId}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B1F40] dark:focus-visible:outline-[#D4A437] ${
      checked
        ? 'border-[#0E7A4F] bg-[#0E7A4F] dark:border-[#10B981] dark:bg-[#10B981]'
        : 'border-[#CBD5E1] bg-[#E2E8F0] dark:border-[#334155] dark:bg-[#1E293B]'
    }`}
  >
    <span
      className={`pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
        checked ? 'translate-x-5.5' : 'translate-x-1'
      }`}
    />
  </button>
);

export const NotificationPreferencesScreen: React.FC<NotificationPreferencesScreenProps> = ({
  permission,
  swReady,
  prefs,
  history,
  statusMessage,
  onToggleEnable,
  onUpdatePrefs,
  onResetPrefs,
  onSaveConfirm,
  onSendTest,
  onClearHistory,
  onNavigateTarget,
}) => {
  const [savedFeedbackAt, setSavedFeedbackAt] = useState<string | null>(null);

  const isActive = permission === 'granted' && prefs.enabled;
  const activePrimaryCount = countPrimaryEnabledCategories(prefs);
  const canTogglePush = permission === 'default' || permission === 'granted';

  const permissionSummary =
    permission === 'unsupported'
      ? {
          label: 'Indisponível neste navegador',
          toneClass: 'text-[#64748B] dark:text-[#94A3B8]',
          icon: <BellOff className="h-4 w-4 shrink-0" aria-hidden="true" />,
        }
      : permission === 'denied'
        ? {
            label: 'Bloqueadas nas configurações do navegador',
            toneClass: 'text-[#B03A2E] dark:text-[#F87171]',
            icon: <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />,
          }
        : isActive
          ? {
              label: swReady
                ? 'Ativas no navegador e em segundo plano'
                : 'Ativas no navegador',
              toneClass: 'text-[#0E7A4F] dark:text-[#34D399]',
              icon: <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
            }
          : permission === 'granted'
            ? {
                label: 'Pausadas pelo usuário',
                toneClass: 'text-[#8C6A12] dark:text-[#FBBF24]',
                icon: <BellOff className="h-4 w-4 shrink-0" aria-hidden="true" />,
              }
            : {
                label: 'Aguardando permissão do navegador',
                toneClass: 'text-[#1D4ED8] dark:text-[#38BDF8]',
                icon: <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />,
              };

  const primaryActionLabel =
    permission === 'granted'
      ? prefs.enabled
        ? 'Pausar push'
        : 'Retomar push'
      : permission === 'denied'
        ? 'Permissão bloqueada'
        : permission === 'unsupported'
          ? 'Navegador incompatível'
          : 'Ativar push no navegador';

  const handleSaveClick = () => {
    onSaveConfirm();
    setSavedFeedbackAt(
      new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    );
  };

  return (
    <div className="space-y-5" data-testid="notification-preferences-screen">
      {/* Header & Browser Push Permission Bar */}
      <section className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3.5">
          <div className="space-y-1 flex-1 min-w-0">
            <h3 className="text-base font-extrabold tracking-tight text-[#0B1F40] dark:text-[#F1F3F8]">
              Preferências de Notificação
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
              Escolha quais eventos do escritório devem disparar notificações push nativas no seu navegador. As alterações são salvas automaticamente neste dispositivo.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!canTogglePush}
              onClick={onToggleEnable}
              data-testid="notif-pref-master-toggle-btn"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-extrabold whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                isActive
                  ? 'border border-[#CBD5E1] dark:border-[#244063] bg-[#F8FAFD] dark:bg-[#111F36] text-[#0B1F40] dark:text-[#E2EEFC] hover:bg-[#EDF2FA] dark:hover:bg-[#17263F]'
                  : 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1F40] hover:brightness-110'
              }`}
            >
              <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{primaryActionLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => onSendTest('test')}
              data-testid="notif-pref-test-general-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE3EE] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#E2EEFC] hover:bg-[#F5F8FD] dark:hover:bg-[#162844] whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Send className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#34D399]" aria-hidden="true" />
              <span>Testar push</span>
            </button>

            <button
              type="button"
              onClick={handleSaveClick}
              data-testid="notif-pref-save-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E7A4F]/30 dark:border-[#10B981]/40 bg-[#0E7A4F]/10 dark:bg-[#10B981]/15 px-3 py-1.5 text-xs font-bold text-[#0E7A4F] dark:text-[#34D399] hover:bg-[#0E7A4F]/15 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Salvar preferências</span>
            </button>
          </div>
        </div>

        {/* Clean metadata summary bar (zero pills — plain text separated by ·) */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-3 border-t border-[#E6ECF5] dark:border-[#1B2B44] text-xs">
          <span
            className={`inline-flex items-center gap-1.5 font-bold ${permissionSummary.toneClass}`}
            data-testid="notif-pref-permission-status"
          >
            {permissionSummary.icon}
            <span>{permissionSummary.label}</span>
          </span>
          <span className="text-[#CBD5E1] dark:text-[#334155]" aria-hidden="true">·</span>
          <span className="font-semibold text-[#0B1F40] dark:text-[#E2EEFC] font-mono-num tabular-nums" data-testid="notif-pref-active-summary">
            {activePrimaryCount} de 3 eventos essenciais ativos
          </span>
          <span className="text-[#CBD5E1] dark:text-[#334155]" aria-hidden="true">·</span>
          <span className="text-[#4B5A73] dark:text-[#94A3B8]">
            {swReady ? 'Service Worker ativo' : 'Canal direto do navegador'}
          </span>
          {savedFeedbackAt && (
            <>
              <span className="text-[#CBD5E1] dark:text-[#334155]" aria-hidden="true">·</span>
              <span className="font-semibold text-[#0E7A4F] dark:text-[#34D399] font-mono-num tabular-nums" data-testid="notif-pref-saved-indicator">
                Confirmado às {savedFeedbackAt}
              </span>
            </>
          )}
        </div>

        {statusMessage && (
          <div
            className="rounded-lg border border-[#DCE3EE] dark:border-[#223656] bg-[#F5F8FD] dark:bg-[#112038] px-3 py-2 text-xs font-medium text-[#1E3A5F] dark:text-[#BAE6FD]"
            data-testid="notif-pref-feedback"
          >
            {statusMessage}
          </div>
        )}

        {permission === 'denied' && (
          <div className="rounded-lg border border-[#F5C2C0] dark:border-[#5C2424] bg-[#FEF2F2] dark:bg-[#2A1418] px-3 py-2 text-xs text-[#991B1B] dark:text-[#FCA5A5] leading-relaxed">
            As notificações push estão bloqueadas neste navegador. Clique no ícone de cadeado ao lado do endereço do site, libere Notificações e recarregue a página.
          </div>
        )}
      </section>

      {/* Primary Event Types (3 core requested categories) */}
      <section className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-[#E6ECF5] dark:border-[#1B2B44]">
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
              Eventos Monitorados por Notificação Push
            </h4>
            <p className="text-[11px] text-[#4B5A73] dark:text-[#94A3B8] mt-0.5">
              Ative ou desative cada categoria de evento de acordo com sua rotina no escritório.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs font-semibold">
            <button
              type="button"
              onClick={() =>
                onUpdatePrefs({
                  notifyUrgentTaxes: true,
                  notifyCashFlow: true,
                  notifyAccountingProcesses: true,
                })
              }
              data-testid="notif-pref-select-all-btn"
              className="text-[#0B1F40] dark:text-[#D4A437] hover:underline whitespace-nowrap cursor-pointer"
            >
              Ativar todos
            </button>
            <span className="text-[#CBD5E1] dark:text-[#334155]" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() =>
                onUpdatePrefs({
                  notifyUrgentTaxes: false,
                  notifyCashFlow: false,
                  notifyAccountingProcesses: false,
                })
              }
              data-testid="notif-pref-deselect-all-btn"
              className="text-[#4B5A73] dark:text-[#94A3B8] hover:text-[#0B1F40] dark:hover:text-white whitespace-nowrap cursor-pointer"
            >
              Desativar todos
            </button>
            <span className="text-[#CBD5E1] dark:text-[#334155]" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onResetPrefs}
              data-testid="notif-pref-reset-btn"
              className="inline-flex items-center gap-1 text-[#4B5A73] dark:text-[#94A3B8] hover:text-[#0B1F40] dark:hover:text-white whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Restaurar padrão</span>
            </button>
          </div>
        </div>

        <div className="divide-y divide-[#E6ECF5] dark:divide-[#1B2B44]">
          {/* Event 1: Vencimentos de impostos */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] dark:bg-[#2A1519] text-[#B03A2E] dark:text-[#F87171]">
                <ReceiptText className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="switch-notif-taxes"
                  className="block text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
                >
                  Vencimentos de impostos
                </label>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5 leading-relaxed">
                  Avisa sobre guias fiscais (DAS, DARF, FGTS, INSS e obrigações personalizadas) vencidas, com vencimento hoje ou próximas do prazo.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-[#4B5A73] dark:text-[#94A3B8]">
                    <span>Antecedência:</span>
                    <select
                      aria-label="Antecedência para vencimentos de impostos"
                      value={prefs.urgentTaxDaysThreshold}
                      disabled={!prefs.notifyUrgentTaxes}
                      onChange={(e) =>
                        onUpdatePrefs({ urgentTaxDaysThreshold: Number(e.target.value) })
                      }
                      data-testid="notif-pref-tax-days-select"
                      className="rounded-lg border border-[#DCE3EE] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#111F36] px-2.5 py-1 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] disabled:opacity-50"
                    >
                      {LEAD_DAYS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    onClick={() => onSendTest('urgent_tax')}
                    data-testid="notif-pref-test-tax-btn"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B1F40] dark:text-[#D4A437] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    <Send className="h-3 w-3" aria-hidden="true" />
                    <span>Testar alerta fiscal</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              <span className="text-xs font-semibold text-[#4B5A73] dark:text-[#94A3B8]">
                {prefs.notifyUrgentTaxes ? 'Ativo' : 'Desativado'}
              </span>
              <SwitchControl
                id="switch-notif-taxes"
                checked={prefs.notifyUrgentTaxes}
                label="Receber notificações push sobre vencimentos de impostos"
                testId="notif-pref-switch-taxes"
                onChange={(next) => onUpdatePrefs({ notifyUrgentTaxes: next })}
              />
            </div>
          </div>

          {/* Event 2: Fluxo de caixa */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF9EC] dark:bg-[#2A2212] text-[#8C6A12] dark:text-[#FBBF24]">
                <Wallet className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="switch-notif-cashflow"
                  className="block text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
                >
                  Fluxo de caixa
                </label>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5 leading-relaxed">
                  Monitora contas a pagar e contas a receber em aberto, alertando sobre títulos em atraso ou próximos do vencimento financeiro.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-[#4B5A73] dark:text-[#94A3B8]">
                    <span>Antecedência:</span>
                    <select
                      aria-label="Antecedência para fluxo de caixa"
                      value={prefs.cashFlowDaysThreshold}
                      disabled={!prefs.notifyCashFlow}
                      onChange={(e) =>
                        onUpdatePrefs({ cashFlowDaysThreshold: Number(e.target.value) })
                      }
                      data-testid="notif-pref-cashflow-days-select"
                      className="rounded-lg border border-[#DCE3EE] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#111F36] px-2.5 py-1 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] disabled:opacity-50"
                    >
                      {LEAD_DAYS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type="button"
                    onClick={() => onSendTest('cash_flow')}
                    data-testid="notif-pref-test-cashflow-btn"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B1F40] dark:text-[#D4A437] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    <Send className="h-3 w-3" aria-hidden="true" />
                    <span>Testar alerta de caixa</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              <span className="text-xs font-semibold text-[#4B5A73] dark:text-[#94A3B8]">
                {prefs.notifyCashFlow ? 'Ativo' : 'Desativado'}
              </span>
              <SwitchControl
                id="switch-notif-cashflow"
                checked={prefs.notifyCashFlow}
                label="Receber notificações push sobre fluxo de caixa"
                testId="notif-pref-switch-cashflow"
                onChange={(next) => onUpdatePrefs({ notifyCashFlow: next })}
              />
            </div>
          </div>

          {/* Event 3: Conclusão de processos contábeis */}
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#ECFDF5] dark:bg-[#0D2820] text-[#0E7A4F] dark:text-[#34D399]">
                <ClipboardCheck className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="switch-notif-accounting"
                  className="block text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
                >
                  Conclusão de processos contábeis
                </label>
                <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5 leading-relaxed">
                  Dispara aviso imediato quando lançamentos da fila contábil são aprovados ou processados e quando um fechamento mensal é encerrado.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSendTest('accounting_completed')}
                    data-testid="notif-pref-test-accounting-btn"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B1F40] dark:text-[#D4A437] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    <Send className="h-3 w-3" aria-hidden="true" />
                    <span>Testar alerta contábil</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
              <span className="text-xs font-semibold text-[#4B5A73] dark:text-[#94A3B8]">
                {prefs.notifyAccountingProcesses ? 'Ativo' : 'Desativado'}
              </span>
              <SwitchControl
                id="switch-notif-accounting"
                checked={prefs.notifyAccountingProcesses}
                label="Receber notificações push sobre conclusão de processos contábeis"
                testId="notif-pref-switch-accounting"
                onChange={(next) => onUpdatePrefs({ notifyAccountingProcesses: next })}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Delivery behavior & optional CRM alerts */}
      <section className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6ECF5] dark:border-[#1B2B44]">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
            Comportamento de Entrega e Eventos Adicionais
          </h4>
        </div>

        <div className="divide-y divide-[#E6ECF5] dark:divide-[#1B2B44]">
          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <label
                htmlFor="switch-notif-background-only"
                className="block text-sm font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
              >
                Disparar apenas com a aba em segundo plano
              </label>
              <p className="text-xs text-[#4B5A73] dark:text-[#94A3B8] mt-0.5">
                Evita pop-ups do navegador enquanto você já está trabalhando ativamente na aba do APEX.
              </p>
            </div>
            <SwitchControl
              id="switch-notif-background-only"
              checked={prefs.backgroundOnly}
              label="Disparar notificações push apenas com a aba em segundo plano"
              testId="notif-pref-switch-background"
              onChange={(next) => onUpdatePrefs({ backgroundOnly: next })}
            />
          </div>

          <div className="px-5 py-3.5 flex items-center justify-between gap-4">
            <div className="flex items-start gap-2.5 min-w-0">
              <GitBranch
                className="mt-0.5 h-4 w-4 shrink-0 text-[#4B5A73] dark:text-[#94A3B8]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <label
                  htmlFor="switch-notif-crm-flows"
                  className="block text-sm font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
                >
                  Fluxos comerciais finalizados (CRM APEX)
                </label>
                <p className="text-xs text-[#4B5A73] dark:text-[#94A3B8] mt-0.5">
                  Receba aviso quando novos leads concluírem etapas de qualificação nos fluxos do CRM.
                </p>
              </div>
            </div>
            <SwitchControl
              id="switch-notif-crm-flows"
              checked={prefs.notifyCompletedFlows}
              label="Receber notificações push sobre fluxos comerciais finalizados no CRM"
              testId="notif-pref-switch-crm"
              onChange={(next) => onUpdatePrefs({ notifyCompletedFlows: next })}
            />
          </div>
        </div>
      </section>

      {/* Dispatched push history */}
      <section className="rounded-xl border border-[#DCE3EE] dark:border-[#1E2E4A] bg-white dark:bg-[#0D192D] overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E6ECF5] dark:border-[#1B2B44]">
          <div>
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#F1F3F8]">
              Histórico de Notificações Push
            </h4>
            <p className="text-[11px] text-[#4B5A73] dark:text-[#94A3B8] mt-0.5 font-mono-num tabular-nums">
              {history.length} registro(s) recente(s) neste navegador
            </p>
          </div>

          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              data-testid="notif-pref-clear-history-btn"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B03A2E] dark:text-[#F87171] hover:underline whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpar histórico</span>
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div
            className="px-5 py-8 text-center space-y-2"
            data-testid="notif-pref-history-empty"
          >
            <p className="text-xs font-semibold text-[#0B1F40] dark:text-[#E2EEFC]">
              Nenhuma notificação push registrada ainda.
            </p>
            <p className="text-xs text-[#4B5A73] dark:text-[#94A3B8]">
              Use os botões de teste acima ou aguarde novos vencimentos fiscais, alertas de caixa ou conclusões contábeis.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E6ECF5] dark:divide-[#1B2B44]" data-testid="notif-pref-history-list">
            {history.slice(0, 8).map((entry) => (
              <div
                key={entry.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F8FAFD] dark:hover:bg-[#111F36] transition"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#4B5A73] dark:text-[#94A3B8]">
                    <span className="font-bold text-[#0B1F40] dark:text-[#D4A437]">
                      {getBrowserPushCategoryLabel(entry.category)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDeliveryMethod(entry.deliveryMethod)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num tabular-nums">
                      {formatDateTimeBr(entry.dispatchedAtIso)}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                    {entry.title}
                  </div>
                  <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] truncate">
                    {entry.body}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigateTarget(entry.targetView)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DCE3EE] dark:border-[#243656] px-2.5 py-1.5 text-[11px] font-bold text-[#0B1F40] dark:text-[#E2EEFC] hover:bg-white dark:hover:bg-[#162844] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Abrir módulo</span>
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
