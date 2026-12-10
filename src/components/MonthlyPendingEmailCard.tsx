import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Eye,
  History,
  Mail,
  Send,
  Settings2,
  Users,
} from 'lucide-react';
import { AppState, MonthlyPendingEmailLogItem } from '../types/apex';
import { formatDate, monthLabel, todayIso, uid } from '../utils/format';
import { brl } from '../utils/format';
import { sendGmailMessage } from '../utils/gmailClient';
import {
  DriveAuthExpiredError,
  getGoogleDriveAccessToken,
  GoogleDriveUser,
} from '../utils/googleDrive';
import {
  appendMonthlyPendingEmailHistory,
  buildMonthlyPendingClientSummaries,
  buildMonthlyPendingEmailContent,
  ClientMonthlyPendingSummary,
  isMonthlyPendingDispatchDue,
  normalizeMonthlyPendingEmailConfig,
} from '../utils/monthlyPendingSummary';
import { formatIsoDateTimePtBr } from '../utils/scheduledDriveBackup';
import { GoogleSignInButton } from './GoogleSignInButton';
import { Modal } from './Modal';

interface MonthlyPendingEmailCardProps {
  state: AppState;
  driveUser?: GoogleDriveUser | null;
  hasDriveToken?: boolean;
  onDriveSignIn?: (loginHint?: string) => Promise<string | null>;
  onDriveTokenExpired?: () => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNavigateClients?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const buildMonthOptions = (todayIsoStr: string): string[] => {
  const baseDate = new Date(`${todayIsoStr}T12:00:00`);
  const list: string[] = [];
  for (let offset = -2; offset <= 1; offset++) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth() + offset, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    list.push(ym);
  }
  return list;
};

export function MonthlyPendingEmailCard({
  state,
  driveUser,
  hasDriveToken = false,
  onDriveSignIn,
  onDriveTokenExpired,
  onUpdateState,
  onNavigateClients,
  onNotify,
}: MonthlyPendingEmailCardProps) {
  const today = todayIso();
  const currentMonth = today.slice(0, 7);
  const [competencia, setCompetencia] = useState<string>(currentMonth);
  const [showScheduleConfig, setShowScheduleConfig] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  const savedConfig = useMemo(
    () => normalizeMonthlyPendingEmailConfig(state.config.monthlyPendingEmail),
    [state.config.monthlyPendingEmail],
  );

  const [autoEnabled, setAutoEnabled] = useState<boolean>(savedConfig.enabled);
  const [dayOfMonth, setDayOfMonth] = useState<number>(savedConfig.dayOfMonth);
  const [includeNoPending, setIncludeNoPending] = useState<boolean>(
    Boolean(savedConfig.includeClientsWithoutPending),
  );

  useEffect(() => {
    setAutoEnabled(savedConfig.enabled);
    setDayOfMonth(savedConfig.dayOfMonth);
    setIncludeNoPending(Boolean(savedConfig.includeClientsWithoutPending));
  }, [savedConfig]);

  const monthOptions = useMemo(() => buildMonthOptions(today), [today]);

  const allSummaries = useMemo(
    () => buildMonthlyPendingClientSummaries(state, competencia, today),
    [state, competencia, today],
  );

  const visibleSummaries = useMemo(
    () =>
      savedConfig.includeClientsWithoutPending
        ? allSummaries
        : allSummaries.filter((s) => s.hasPending),
    [allSummaries, savedConfig.includeClientsWithoutPending],
  );

  const eligibleSummaries = useMemo(
    () => visibleSummaries.filter((s) => s.hasValidEmail),
    [visibleSummaries],
  );

  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);

  useEffect(() => {
    setSelectedClientIds(
      eligibleSummaries.filter((s) => !s.alreadySentForMonth).map((s) => s.clientId),
    );
  }, [competencia, eligibleSummaries]);

  const [previewClientId, setPreviewClientId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'visual' | 'texto'>('visual');
  const [confirmSendIds, setConfirmSendIds] = useState<string[] | null>(null);
  const [sending, setSending] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [sendProgress, setSendProgress] = useState<{ sent: number; total: number } | null>(null);

  const previewSummary = useMemo(
    () => allSummaries.find((s) => s.clientId === previewClientId) || null,
    [allSummaries, previewClientId],
  );

  const previewEmail = useMemo(
    () =>
      previewSummary
        ? buildMonthlyPendingEmailContent(previewSummary, state.config.prest, competencia)
        : null,
    [previewSummary, state.config.prest, competencia],
  );

  const confirmRecipients: ClientMonthlyPendingSummary[] = useMemo(() => {
    if (!confirmSendIds) return [];
    const setIds = new Set(confirmSendIds);
    return allSummaries.filter((s) => setIds.has(s.clientId) && s.hasValidEmail);
  }, [confirmSendIds, allSummaries]);

  const totalPendingClients = allSummaries.filter((s) => s.hasPending).length;
  const totalOpenReceivables = allSummaries.reduce((acc, s) => acc + s.receivablesTotal, 0);
  const totalPendingDocs = allSummaries.reduce((acc, s) => acc + s.pendingDocsCount, 0);
  const missingEmailCount = visibleSummaries.filter((s) => !s.hasValidEmail).length;
  const dispatchDue =
    competencia === currentMonth &&
    isMonthlyPendingDispatchDue(savedConfig, today) &&
    eligibleSummaries.length > 0;

  const toggleSelectClient = (clientId: string) => {
    setSelectedClientIds((prev) =>
      prev.includes(clientId) ? prev.filter((id) => id !== clientId) : [...prev, clientId],
    );
  };

  const handleSelectAllEligible = () => {
    const allIds = eligibleSummaries.map((s) => s.clientId);
    setSelectedClientIds((prev) => (prev.length === allIds.length ? [] : allIds));
  };

  const handleSaveSchedule = () => {
    const clampedDay = Math.max(1, Math.min(28, Math.round(Number(dayOfMonth) || 5)));
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          monthlyPendingEmail: {
            ...normalizeMonthlyPendingEmailConfig(prev.config.monthlyPendingEmail),
            enabled: autoEnabled,
            dayOfMonth: clampedDay,
            includeClientsWithoutPending: includeNoPending,
          },
        },
      }),
      autoEnabled
        ? `Configurou resumo mensal automático de pendências por e-mail (todo dia ${clampedDay})`
        : 'Desativou agendamento automático de resumo mensal de pendências por e-mail',
    );
    onNotify(
      autoEnabled
        ? `Agenda salva: resumo mensal programado para todo dia ${clampedDay}.`
        : 'Agendamento mensal desativado.',
      true,
    );
    setShowScheduleConfig(false);
  };

  const handleConnectGoogle = async () => {
    if (!onDriveSignIn) return;
    setSigningIn(true);
    try {
      await onDriveSignIn(state.config.prest.email || undefined);
    } finally {
      setSigningIn(false);
    }
  };

  const handleOpenBatchConfirm = () => {
    if (selectedClientIds.length === 0) {
      onNotify('Selecione ao menos um cliente com e-mail válido para enviar o resumo.');
      return;
    }
    setConfirmSendIds(selectedClientIds);
  };

  const handleConfirmSendEmails = async () => {
    if (!confirmRecipients.length) return;
    const token = getGoogleDriveAccessToken();
    if (!token) {
      onNotify('Conecte sua conta Google (Gmail) antes de enviar os e-mails.');
      return;
    }

    setSending(true);
    setSendProgress({ sent: 0, total: confirmRecipients.length });

    const logs: MonthlyPendingEmailLogItem[] = [];
    let successCount = 0;
    let errorCount = 0;
    let authExpired = false;

    for (let i = 0; i < confirmRecipients.length; i++) {
      const recipient = confirmRecipients[i];
      const emailPayload = buildMonthlyPendingEmailContent(
        recipient,
        state.config.prest,
        competencia,
      );
      try {
        const res = await sendGmailMessage(token, {
          to: recipient.clientEmail,
          subject: emailPayload.subject,
          textBody: emailPayload.textBody,
          htmlBody: emailPayload.htmlBody,
          replyTo: state.config.prest.email || undefined,
        });
        successCount += 1;
        logs.push({
          id: uid(),
          competencia,
          sentAtIso: new Date().toISOString(),
          clientId: recipient.clientId,
          clientName: recipient.clientName,
          recipientEmail: recipient.clientEmail,
          receivablesCount: recipient.receivables.length,
          receivablesTotal: recipient.receivablesTotal,
          pendingDocsCount: recipient.pendingDocsCount,
          status: 'enviado',
          messageId: res.id,
        });
      } catch (err) {
        errorCount += 1;
        const msg = err instanceof Error ? err.message : 'Erro ao enviar e-mail via Gmail.';
        logs.push({
          id: uid(),
          competencia,
          sentAtIso: new Date().toISOString(),
          clientId: recipient.clientId,
          clientName: recipient.clientName,
          recipientEmail: recipient.clientEmail,
          receivablesCount: recipient.receivables.length,
          receivablesTotal: recipient.receivablesTotal,
          pendingDocsCount: recipient.pendingDocsCount,
          status: 'erro',
          errorMessage: msg,
        });
        if (err instanceof DriveAuthExpiredError) {
          authExpired = true;
          onDriveTokenExpired?.();
          onNotify(msg);
          break;
        }
      } finally {
        setSendProgress({ sent: i + 1, total: confirmRecipients.length });
      }
    }

    if (logs.length > 0) {
      onUpdateState(
        (prev) => ({
          ...prev,
          config: {
            ...prev.config,
            monthlyPendingEmail: appendMonthlyPendingEmailHistory(
              prev.config.monthlyPendingEmail,
              logs,
              competencia,
            ),
          },
        }),
        `Enviou resumo mensal de pendências (${monthLabel(competencia)}) para ${successCount} cliente(s)${errorCount > 0 ? ` (${errorCount} erro(s))` : ''}`,
      );
    }

    setSending(false);
    setSendProgress(null);
    setConfirmSendIds(null);

    if (!authExpired) {
      if (successCount > 0 && errorCount === 0) {
        onNotify(
          `Resumo mensal enviado por e-mail para ${successCount} cliente(s) com sucesso!`,
          true,
        );
      } else if (successCount > 0 && errorCount > 0) {
        onNotify(
          `${successCount} e-mail(s) enviado(s) e ${errorCount} com erro. Verifique o histórico de envios.`,
        );
      } else {
        onNotify(
          logs[0]?.errorMessage || 'Não foi possível enviar os e-mails pelo Gmail.',
        );
      }
    }
  };

  const history = savedConfig.history || [];

  return (
    <section
      aria-label="Resumo Mensal Automático de Pendências por E-mail"
      className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#09233B] to-[#0D7B7B] text-[#6EE7B7] flex items-center justify-center shrink-0">
            <Mail className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-[#071B2C] dark:text-[#EDF4F8]">
              Resumo Mensal Automático de Pendências por E-mail
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#A5C3D4]">
              Consolida contas a receber em aberto/vencidas e documentos pendentes de cada cliente para envio mensal via Gmail.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#A5C3D4]">
            <span>Competência:</span>
            <select
              aria-label="Competência do resumo mensal por e-mail"
              value={competencia}
              onChange={(e) => setCompetencia(e.target.value)}
              className="rounded-lg border border-[#D4DFE9] dark:border-[#1E3B4F] bg-[#F4F8FB] dark:bg-[#081726] px-2.5 py-1.5 text-xs font-bold text-[#071B2C] dark:text-[#EDF4F8]"
            >
              {monthOptions.map((ym) => (
                <option key={ym} value={ym}>
                  {monthLabel(ym)}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => setShowScheduleConfig((v) => !v)}
            aria-expanded={showScheduleConfig}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFE9] dark:border-[#1E3B4F] bg-[#F4F8FB] dark:bg-[#081726] px-3 py-1.5 text-xs font-bold text-[#071B2C] dark:text-[#EDF4F8] hover:border-[#0D7B7B] cursor-pointer whitespace-nowrap"
          >
            <Settings2 className="h-3.5 w-3.5 text-[#0D7B7B] dark:text-[#5EEAD4]" aria-hidden="true" />
            {savedConfig.enabled ? `Automático · Dia ${savedConfig.dayOfMonth}` : 'Configurar agenda'}
          </button>

          {history.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DFE9] dark:border-[#1E3B4F] bg-[#F4F8FB] dark:bg-[#081726] px-2.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#A5C3D4] hover:text-[#071B2C] dark:hover:text-white cursor-pointer whitespace-nowrap"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              Histórico ({history.length})
            </button>
          )}
        </div>
      </div>

      {/* Automatic Dispatch Due Callout */}
      {dispatchDue && (
        <div className="rounded-xl border border-[#0D7B7B]/40 bg-[#F0FDF9] dark:bg-[#08292B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#065F46] dark:text-[#6EE7B7] font-bold">
            <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Resumo mensal de {monthLabel(competencia)} liberado (programado para o dia{' '}
              {savedConfig.dayOfMonth}): {eligibleSummaries.length} cliente(s) prontos para envio.
            </span>
          </div>
          <button
            type="button"
            onClick={handleOpenBatchConfirm}
            className="rounded-lg bg-[#0D7B7B] text-white px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
          >
            Revisar e enviar agora
          </button>
        </div>
      )}

      {/* Collapsible Monthly Auto-Schedule Settings */}
      {showScheduleConfig && (
        <div className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-[#F7FAFC] dark:bg-[#081726] p-4 space-y-3">
          <div className="text-xs font-extrabold text-[#071B2C] dark:text-[#EDF4F8]">
            Configuração do envio automático mensal
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <label className="sm:col-span-5 inline-flex items-center gap-2 text-xs font-bold text-[#071B2C] dark:text-[#EDF4F8] cursor-pointer">
              <input
                type="checkbox"
                checked={autoEnabled}
                onChange={(e) => setAutoEnabled(e.target.checked)}
                className="h-4 w-4 rounded accent-[#0D7B7B]"
              />
              <span>Ativar rotina mensal automática de resumo</span>
            </label>

            <label className="sm:col-span-3 block text-xs font-bold text-[#4B5A73] dark:text-[#A5C3D4]">
              Dia do mês (1–28)
              <input
                type="number"
                min={1}
                max={28}
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(Number(e.target.value || 5))}
                className="mt-1 w-full rounded-lg border border-[#D4DFE9] dark:border-[#1E3B4F] bg-white dark:bg-[#0D1E31] px-2.5 py-1.5 text-xs font-mono-num text-[#071B2C] dark:text-[#EDF4F8]"
              />
            </label>

            <label className="sm:col-span-4 inline-flex items-center gap-2 text-xs font-semibold text-[#4B5A73] dark:text-[#A5C3D4] cursor-pointer">
              <input
                type="checkbox"
                checked={includeNoPending}
                onChange={(e) => setIncludeNoPending(e.target.checked)}
                className="h-4 w-4 rounded accent-[#0D7B7B]"
              />
              <span>Listar também clientes sem pendências</span>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowScheduleConfig(false)}
              className="rounded-lg border border-[#D4DFE9] dark:border-[#1E3B4F] px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSaveSchedule}
              className="rounded-lg bg-[#09233B] dark:bg-[#0F766E] text-white px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              Salvar agenda mensal
            </button>
          </div>
        </div>
      )}

      {/* Compact 4-metric strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#081726] border border-[#E2EAF2] dark:border-[#173044] px-3.5 py-2.5">
          <div className="text-[#4B5A73] dark:text-[#9AB7C9] font-semibold">Clientes c/ pendências</div>
          <div className="mt-0.5 text-lg font-extrabold font-mono-num text-[#071B2C] dark:text-[#EDF4F8]">
            {totalPendingClients}{' '}
            <span className="text-xs font-normal text-[#4B5A73] dark:text-[#9AB7C9]">
              / {allSummaries.length}
            </span>
          </div>
        </div>
        <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#081726] border border-[#E2EAF2] dark:border-[#173044] px-3.5 py-2.5">
          <div className="text-[#4B5A73] dark:text-[#9AB7C9] font-semibold">Contas a receber abertas</div>
          <div className="mt-0.5 text-lg font-extrabold font-mono-num text-[#B03A2E] dark:text-[#F07B6E]">
            {brl(totalOpenReceivables)}
          </div>
        </div>
        <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#081726] border border-[#E2EAF2] dark:border-[#173044] px-3.5 py-2.5">
          <div className="text-[#4B5A73] dark:text-[#9AB7C9] font-semibold">Documentos pendentes</div>
          <div className="mt-0.5 text-lg font-extrabold font-mono-num text-[#8C6A12] dark:text-[#E5BD59]">
            {totalPendingDocs}
          </div>
        </div>
        <div className="rounded-xl bg-[#F4F8FB] dark:bg-[#081726] border border-[#E2EAF2] dark:border-[#173044] px-3.5 py-2.5">
          <div className="text-[#4B5A73] dark:text-[#9AB7C9] font-semibold">Prontos p/ envio Gmail</div>
          <div className="mt-0.5 text-lg font-extrabold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]">
            {eligibleSummaries.length}
            {missingEmailCount > 0 && (
              <span className="ml-1.5 text-[11px] font-bold text-[#B86E00] dark:text-[#FBBF24]">
                ({missingEmailCount} sem e-mail)
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Recipient List & Action Bar */}
      {visibleSummaries.length === 0 ? (
        <div className="py-6 text-center text-xs text-[#4B5A73] dark:text-[#9AB7C9] flex items-center justify-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-[#0E7A4F] dark:text-[#4CC38A]" aria-hidden="true" />
          <span>
            Nenhum cliente possui contas a receber em aberto ou documentos pendentes para{' '}
            {monthLabel(competencia)}.
          </span>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleSelectAllEligible}
                className="font-bold text-[#0D7B7B] dark:text-[#5EEAD4] hover:underline cursor-pointer"
              >
                {selectedClientIds.length === eligibleSummaries.length && eligibleSummaries.length > 0
                  ? 'Desmarcar todos'
                  : `Selecionar todos com e-mail (${eligibleSummaries.length})`}
              </button>
              <span className="text-[#4B5A73] dark:text-[#9AB7C9] font-mono-num">
                {selectedClientIds.length} selecionado(s)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!hasDriveToken && onDriveSignIn && (
                <GoogleSignInButton
                  label={signingIn ? 'Conectando...' : 'Sign in with Google'}
                  disabled={signingIn}
                  onClick={() => void handleConnectGoogle()}
                />
              )}
              <button
                type="button"
                disabled={selectedClientIds.length === 0}
                onClick={handleOpenBatchConfirm}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#09233B] to-[#0D7B7B] text-white px-4 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                Enviar resumo por e-mail ({selectedClientIds.length})
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2EAF2] dark:border-[#173044] divide-y divide-[#E6EDF4] dark:divide-[#173044] max-h-72 overflow-y-auto">
            {visibleSummaries.map((item) => {
              const checked = selectedClientIds.includes(item.clientId);
              return (
                <div
                  key={item.clientId}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F7FAFC] dark:hover:bg-[#10253A]/70 transition"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${item.clientName} para envio de resumo mensal`}
                      checked={checked}
                      disabled={!item.hasValidEmail}
                      onChange={() => toggleSelectClient(item.clientId)}
                      className="mt-0.5 h-4 w-4 rounded accent-[#0D7B7B] disabled:opacity-40 cursor-pointer"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-[#071B2C] dark:text-[#EDF4F8] truncate">
                          {item.clientName}
                        </span>
                        {item.alreadySentForMonth && (
                          <span className="rounded bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A] px-1.5 py-0.5 text-[10px] font-extrabold">
                            Enviado em {monthLabel(competencia)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB7C9] truncate">
                        {item.hasValidEmail ? (
                          <span>{item.clientEmail}</span>
                        ) : (
                          <span className="text-[#B86E00] dark:text-[#FBBF24] font-semibold inline-flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            Sem e-mail cadastrado
                            {onNavigateClients && (
                              <button
                                type="button"
                                onClick={onNavigateClients}
                                className="underline ml-1 cursor-pointer"
                              >
                                Cadastrar
                              </button>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <div className="text-right font-mono-num">
                      <div className="font-bold text-[#071B2C] dark:text-[#EDF4F8]">
                        {item.receivables.length > 0
                          ? `${item.receivables.length} a receber · ${brl(item.receivablesTotal)}`
                          : 'Sem títulos abertos'}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB7C9]">
                        {item.overdueReceivablesCount > 0 && (
                          <>
                            <span className="text-[#B03A2E] dark:text-[#F07B6E] font-bold">
                              {item.overdueReceivablesCount} vencida(s)
                            </span>
                            <span className="mx-1.5 opacity-60" aria-hidden="true">
                              ·
                            </span>
                          </>
                        )}
                        {item.pendingDocsCount} doc(s)/guia(s) pendente(s)
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setPreviewClientId(item.clientId);
                        setPreviewMode('visual');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4DFE9] dark:border-[#1E3B4F] bg-white dark:bg-[#081726] px-2.5 py-1.5 text-[11px] font-bold text-[#071B2C] dark:text-[#EDF4F8] hover:border-[#0D7B7B] cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#0D7B7B] dark:text-[#5EEAD4]" aria-hidden="true" />
                      Prévia do e-mail
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Dispatch History */}
      {showHistory && history.length > 0 && (
        <div className="pt-3 border-t border-[#E2EAF2] dark:border-[#173044] space-y-2">
          <div className="text-xs font-extrabold text-[#071B2C] dark:text-[#EDF4F8]">
            Histórico de envios de resumo mensal
          </div>
          <div className="rounded-xl border border-[#E2EAF2] dark:border-[#173044] divide-y divide-[#E6EDF4] dark:divide-[#173044] max-h-48 overflow-y-auto">
            {history.slice(0, 12).map((log) => (
              <div key={log.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0">
                  <span
                    className={`inline-block rounded px-1.5 py-0.5 font-extrabold uppercase mr-2 ${
                      log.status === 'enviado'
                        ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                        : 'bg-[#B03A2E]/15 text-[#B03A2E] dark:text-[#F07B6E]'
                    }`}
                  >
                    {log.status === 'enviado' ? 'Enviado' : 'Erro'}
                  </span>
                  <strong className="text-[#071B2C] dark:text-[#EDF4F8]">{log.clientName}</strong>{' '}
                  <span className="text-[#4B5A73] dark:text-[#9AB7C9]">
                    ({log.recipientEmail}) · {monthLabel(log.competencia)}
                  </span>
                  {log.errorMessage && (
                    <div className="text-[#B03A2E] dark:text-[#F07B6E] mt-0.5">
                      {log.errorMessage}
                    </div>
                  )}
                </div>
                <span className="font-mono-num text-[#4B5A73] dark:text-[#9AB7C9] shrink-0">
                  {formatIsoDateTimePtBr(log.sentAtIso)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Email Preview Modal */}
      <Modal
        open={Boolean(previewSummary && previewEmail)}
        title={previewSummary ? `Prévia do Resumo Mensal — ${previewSummary.clientName}` : ''}
        onClose={() => setPreviewClientId(null)}
        maxWidthClass="max-w-2xl"
      >
        {previewSummary && previewEmail && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-[#F7FAFC] dark:bg-[#081726] p-3 text-xs space-y-1">
              <div>
                <span className="font-bold text-[#4B5A73] dark:text-[#9AB7C9]">Para:</span>{' '}
                <strong className="text-[#071B2C] dark:text-[#EDF4F8]">
                  {previewSummary.clientEmail || 'Sem e-mail cadastrado'}
                </strong>
              </div>
              <div>
                <span className="font-bold text-[#4B5A73] dark:text-[#9AB7C9]">Assunto:</span>{' '}
                <strong className="text-[#071B2C] dark:text-[#EDF4F8]">{previewEmail.subject}</strong>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-[#D4DFE9] dark:border-[#1E3B4F] bg-[#F4F8FB] dark:bg-[#081726] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPreviewMode('visual')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                    previewMode === 'visual'
                      ? 'bg-white dark:bg-[#132B42] text-[#071B2C] dark:text-white'
                      : 'text-[#4B5A73] dark:text-[#9AB7C9]'
                  }`}
                >
                  Visual estruturado
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('texto')}
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                    previewMode === 'texto'
                      ? 'bg-white dark:bg-[#132B42] text-[#071B2C] dark:text-white'
                      : 'text-[#4B5A73] dark:text-[#9AB7C9]'
                  }`}
                >
                  Texto simples
                </button>
              </div>
            </div>

            {previewMode === 'visual' ? (
              <div className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-white dark:bg-[#0A1A2B] p-4 space-y-4 text-xs max-h-[52vh] overflow-y-auto">
                <div className="rounded-xl bg-gradient-to-r from-[#050C14] via-[#09233B] to-[#0B4A4A] text-white p-4">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#6EE7B7]">
                    Resumo Mensal de Pendências
                  </div>
                  <div className="text-base font-extrabold mt-0.5">
                    {state.config.prest.nome || 'APEX Inteligência Empresarial'}
                  </div>
                  <div className="text-[11px] text-[#C5D3E8] mt-1">
                    Competência: <strong>{monthLabel(competencia)}</strong> · Cliente:{' '}
                    <strong>{previewSummary.clientName}</strong>
                  </div>
                </div>

                {previewSummary.receivables.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-extrabold text-[#071B2C] dark:text-[#EDF4F8]">
                      Contas a Receber em Aberto ({previewSummary.receivables.length}) — Total:{' '}
                      <span className="font-mono-num">{brl(previewSummary.receivablesTotal)}</span>
                    </div>
                    <div className="rounded-lg border border-[#E2EAF2] dark:border-[#173044] divide-y divide-[#E6EDF4] dark:divide-[#173044]">
                      {previewSummary.receivables.map((r) => (
                        <div key={r.entryId} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-[#071B2C] dark:text-[#EDF4F8] truncate">
                              {r.desc}
                            </div>
                            <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB7C9] font-mono-num">
                              Vencimento: {formatDate(r.venc)} ·{' '}
                              <span
                                className={
                                  r.isOverdue
                                    ? 'text-[#B03A2E] dark:text-[#F07B6E] font-bold'
                                    : 'text-[#8C6A12] dark:text-[#E5BD59] font-bold'
                                }
                              >
                                {r.isOverdue ? 'Vencido' : r.isPartial ? 'Parcial' : 'Em aberto'}
                              </span>
                            </div>
                          </div>
                          <span className="font-extrabold font-mono-num text-[#071B2C] dark:text-[#EDF4F8] shrink-0">
                            {brl(r.remainingAmount)}
                          </span>
                        </div>
                      ))}
                    </div>
                    {state.config.prest.pixChave && (
                      <div className="rounded-lg bg-[#ECFDF5] dark:bg-[#082B24] border border-[#A7F3D0] dark:border-[#0F766E]/50 px-3 py-2 text-[11px] text-[#065F46] dark:text-[#6EE7B7]">
                        <strong>PIX ({state.config.prest.pixTipo || 'Chave'}):</strong>{' '}
                        {state.config.prest.pixChave} ·{' '}
                        {state.config.prest.pixNome || state.config.prest.contador}
                      </div>
                    )}
                  </div>
                )}

                {previewSummary.pendingDocuments.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-extrabold text-[#071B2C] dark:text-[#EDF4F8]">
                      Documentos e Guias Pendentes ({previewSummary.pendingDocuments.length})
                    </div>
                    <ul className="list-disc pl-5 space-y-1 text-[#071B2C] dark:text-[#DCE8F2]">
                      {previewSummary.pendingDocuments.map((d) => (
                        <li key={d.id}>
                          <strong>{d.label}</strong>
                          {d.amount ? ` (${brl(d.amount)})` : ''}{' '}
                          <span className="text-[#4B5A73] dark:text-[#9AB7C9]">— {d.detail}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {!previewSummary.hasPending && (
                  <div className="rounded-lg bg-[#ECFDF5] dark:bg-[#082B24] p-3 text-[#065F46] dark:text-[#6EE7B7] font-bold">
                    Nenhuma pendência financeira ou documental identificada para esta competência.
                  </div>
                )}
              </div>
            ) : (
              <pre className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-[#F7FAFC] dark:bg-[#081726] p-3.5 text-xs whitespace-pre-wrap font-mono max-h-[52vh] overflow-y-auto text-[#071B2C] dark:text-[#EDF4F8]">
                {previewEmail.textBody}
              </pre>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E2EAF2] dark:border-[#173044]">
              <button
                type="button"
                onClick={() => setPreviewClientId(null)}
                className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] px-3.5 py-2 text-xs font-bold cursor-pointer"
              >
                Fechar
              </button>
              {previewSummary.hasValidEmail && (
                <button
                  type="button"
                  onClick={() => {
                    const cid = previewSummary.clientId;
                    setPreviewClientId(null);
                    setConfirmSendIds([cid]);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#09233B] to-[#0D7B7B] text-white px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Enviar este resumo por e-mail
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Explicit Confirmation Modal Before Sending via Gmail API */}
      <Modal
        open={Boolean(confirmSendIds && confirmRecipients.length > 0)}
        title="Confirmar envio de Resumo Mensal via Gmail"
        onClose={() => !sending && setConfirmSendIds(null)}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-[#0D7B7B]/40 bg-[#F4FAF9] dark:bg-[#08222B] p-3.5 text-xs space-y-1.5">
            <div className="font-extrabold text-[#071B2C] dark:text-[#EDF4F8] flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[#0D7B7B] dark:text-[#5EEAD4]" aria-hidden="true" />
              <span>
                Você está prestes a enviar {confirmRecipients.length} e-mail(s) referente à
                competência {monthLabel(competencia)}.
              </span>
            </div>
            <p className="text-[#4B5A73] dark:text-[#A5C3D4]">
              {hasDriveToken && driveUser?.email
                ? `Os e-mails serão disparados a partir da conta Gmail conectada: ${driveUser.email}.`
                : 'Para disparar os e-mails reais pelo Gmail, conecte sua conta Google abaixo antes de confirmar.'}
            </p>
          </div>

          <div className="rounded-xl border border-[#E2EAF2] dark:border-[#173044] divide-y divide-[#E6EDF4] dark:divide-[#173044] max-h-52 overflow-y-auto text-xs">
            {confirmRecipients.map((r) => (
              <div key={r.clientId} className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-[#071B2C] dark:text-[#EDF4F8] truncate">
                    {r.clientName}
                  </div>
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB7C9] truncate">
                    {r.clientEmail}
                  </div>
                </div>
                <div className="text-right font-mono-num text-[11px] text-[#4B5A73] dark:text-[#9AB7C9] shrink-0">
                  {r.receivables.length} fin. · {r.pendingDocsCount} doc.
                </div>
              </div>
            ))}
          </div>

          {sendProgress && (
            <div className="text-xs font-bold text-[#0D7B7B] dark:text-[#5EEAD4] font-mono-num">
              Enviando e-mails: {sendProgress.sent} de {sendProgress.total}...
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E2EAF2] dark:border-[#173044]">
            <button
              type="button"
              disabled={sending}
              onClick={() => setConfirmSendIds(null)}
              className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] px-3.5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            {hasDriveToken ? (
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleConfirmSendEmails()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-4 py-2 text-xs font-extrabold hover:brightness-110 cursor-pointer disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {sending ? 'Enviando via Gmail...' : 'Confirmar e enviar e-mails'}
              </button>
            ) : (
              onDriveSignIn && (
                <GoogleSignInButton
                  label={signingIn ? 'Conectando...' : 'Sign in with Google'}
                  disabled={signingIn}
                  onClick={() => void handleConnectGoogle()}
                />
              )
            )}
          </div>
        </div>
      </Modal>
    </section>
  );
}
