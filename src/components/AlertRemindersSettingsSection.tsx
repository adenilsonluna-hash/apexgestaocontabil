import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  History,
  Landmark,
  Lock,
  Mail,
  MessageCircle,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  AlertCategory,
  AlertChannel,
  AlertNotificationStatus,
  AlertRemindersConfig,
  AppState,
  ClientNotificationLogItem,
} from '../types/apex';
import {
  ALERT_CATEGORY_LABELS,
  ALERT_CHANNEL_LABELS,
  ALERT_STATUS_LABELS,
  BILL_ALERT_PRESET_DAYS,
  buildAlertReminderEmailContent,
  buildNotificationHistoryCsv,
  buildUpcomingAlertCandidates,
  buildWhatsAppReminderLink,
  clampCustomAlertDays,
  computeNotificationHistoryStats,
  DEFAULT_ALERT_REMINDERS_CONFIG,
  filterNotificationHistory,
  MAX_CUSTOM_ALERT_DAYS,
  mergeClientNotificationHistory,
  MIN_CUSTOM_ALERT_DAYS,
  normalizeAlertRemindersConfig,
  normalizeCustomScheduleDays,
  TAX_ALERT_PRESET_DAYS,
  UpcomingAlertCandidate,
} from '../utils/alertReminders';
import { brl, formatDate, uid } from '../utils/format';
import { sendGmailMessage } from '../utils/gmailClient';
import {
  DriveAuthExpiredError,
  getGoogleDriveAccessToken,
  GoogleDriveUser,
} from '../utils/googleDrive';
import { formatIsoDateTimePtBr } from '../utils/scheduledDriveBackup';
import { triggerDownload } from '../utils/storage';
import { GoogleSignInButton } from './GoogleSignInButton';
import { Modal } from './Modal';

const MIN_TOLERANCE_DAYS = 0;
const MAX_TOLERANCE_DAYS = 15;

interface AlertRemindersSettingsSectionProps {
  state: AppState;
  today: string;
  canConfigure: boolean;
  driveUser: GoogleDriveUser | null;
  hasDriveToken: boolean;
  onDriveSignIn: (loginHint?: string) => Promise<string | null>;
  onDriveTokenExpired: () => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const CATEGORY_BADGE_CLASSES: Record<AlertCategory, string> = {
  impostos:
    'bg-[#8C6A12]/12 text-[#8C6A12] dark:bg-[#D4A437]/15 dark:text-[#F4CA64]',
  contas_receber:
    'bg-[#0E7A4F]/12 text-[#0E7A4F] dark:bg-[#10B981]/15 dark:text-[#4CC38A]',
  contas_pagar:
    'bg-[#B03A2E]/12 text-[#B03A2E] dark:bg-[#F07B6E]/15 dark:text-[#F07B6E]',
  resumo_mensal:
    'bg-[#1D4ED8]/12 text-[#1D4ED8] dark:bg-[#60A5FA]/15 dark:text-[#93C5FD]',
  documentos:
    'bg-[#4B5A73]/12 text-[#4B5A73] dark:bg-[#94A3B8]/15 dark:text-[#CBD5E1]',
};

const STATUS_BADGE_CLASSES: Record<AlertNotificationStatus, string> = {
  enviado:
    'bg-[#0E7A4F]/12 text-[#0E7A4F] dark:bg-[#10B981]/15 dark:text-[#4CC38A]',
  agendado:
    'bg-[#B45309]/12 text-[#B45309] dark:bg-[#FBBF24]/15 dark:text-[#FBBF24]',
  erro: 'bg-[#B03A2E]/12 text-[#B03A2E] dark:bg-[#F07B6E]/15 dark:text-[#F07B6E]',
};

const formatScheduleMilestoneLabel = (days: number): string => {
  if (days === 0) return 'No vencimento (0d)';
  if (days === 1) return '1 dia antes';
  return `${days} dias antes`;
};

export function AlertRemindersSettingsSection({
  state,
  today,
  canConfigure,
  driveUser,
  hasDriveToken,
  onDriveSignIn,
  onDriveTokenExpired,
  onUpdateState,
  onNotify,
}: AlertRemindersSettingsSectionProps) {
  const savedConfig = useMemo(
    () =>
      normalizeAlertRemindersConfig(state.config.alertReminders, {
        taxToleranceDays: state.config.taxToleranceDays,
        receivableAlertDays: state.config.receivableAlertDays,
        payableAlertDays: state.config.payableAlertDays,
      }),
    [
      state.config.alertReminders,
      state.config.taxToleranceDays,
      state.config.receivableAlertDays,
      state.config.payableAlertDays,
    ],
  );

  const [draft, setDraft] = useState<AlertRemindersConfig>(savedConfig);
  const [newMilestoneInput, setNewMilestoneInput] = useState<string>('');
  const [queueFilter, setQueueFilter] = useState<'' | 'impostos' | 'contas_receber' | 'contas_pagar'>('');
  const [sendingCandidateId, setSendingCandidateId] = useState<string | null>(null);
  const [signingInGoogle, setSigningInGoogle] = useState(false);

  // History filters
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyClientId, setHistoryClientId] = useState('');
  const [historyCategory, setHistoryCategory] = useState<AlertCategory | ''>('');
  const [historyChannel, setHistoryChannel] = useState<AlertChannel | ''>('');
  const [historyStatus, setHistoryStatus] = useState<AlertNotificationStatus | ''>('');
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<ClientNotificationLogItem | null>(
    null,
  );

  useEffect(() => {
    setDraft(savedConfig);
  }, [savedConfig]);

  const isDirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(savedConfig), [draft, savedConfig]);

  const upcomingCandidates = useMemo(
    () => buildUpcomingAlertCandidates(state, draft, today),
    [state, draft, today],
  );

  const filteredCandidates = useMemo(
    () =>
      queueFilter
        ? upcomingCandidates.filter((c) => c.category === queueFilter)
        : upcomingCandidates,
    [upcomingCandidates, queueFilter],
  );

  const mergedHistory = useMemo(() => mergeClientNotificationHistory(state), [state]);
  const historyStats = useMemo(() => computeNotificationHistoryStats(mergedHistory), [mergedHistory]);
  const filteredHistory = useMemo(
    () =>
      filterNotificationHistory(mergedHistory, {
        query: historyQuery,
        clientId: historyClientId,
        category: historyCategory,
        channel: historyChannel,
        status: historyStatus,
      }),
    [mergedHistory, historyQuery, historyClientId, historyCategory, historyChannel, historyStatus],
  );

  const handleAddMilestone = () => {
    if (!canConfigure) return;
    const raw = Number(newMilestoneInput);
    if (!Number.isFinite(raw) || raw < MIN_CUSTOM_ALERT_DAYS || raw > MAX_CUSTOM_ALERT_DAYS) {
      onNotify(`Informe um prazo entre ${MIN_CUSTOM_ALERT_DAYS} e ${MAX_CUSTOM_ALERT_DAYS} dias.`);
      return;
    }
    const day = Math.round(raw);
    if (draft.customScheduleDays.includes(day)) {
      onNotify(`O prazo de ${formatScheduleMilestoneLabel(day)} já está na régua de avisos.`);
      return;
    }
    setDraft((prev) => ({
      ...prev,
      customScheduleDays: normalizeCustomScheduleDays([...prev.customScheduleDays, day]),
    }));
    setNewMilestoneInput('');
  };

  const handleRemoveMilestone = (day: number) => {
    if (!canConfigure) return;
    if (draft.customScheduleDays.length <= 1) {
      onNotify('Mantenha ao menos um marco de antecedência na régua de avisos.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      customScheduleDays: prev.customScheduleDays.filter((d) => d !== day),
    }));
  };

  const handleRestoreDefaults = () => {
    if (!canConfigure) return;
    setDraft({
      ...DEFAULT_ALERT_REMINDERS_CONFIG,
      customScheduleDays: [...DEFAULT_ALERT_REMINDERS_CONFIG.customScheduleDays],
      defaultChannels: { ...DEFAULT_ALERT_REMINDERS_CONFIG.defaultChannels },
    });
  };

  const handleSaveAlertConfig = (e: FormEvent) => {
    e.preventDefault();
    if (!canConfigure) {
      onNotify('Você não tem permissão para alterar as configurações de alertas.');
      return;
    }
    const normalized = normalizeAlertRemindersConfig(draft);
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          taxToleranceDays: normalized.taxToleranceDays,
          receivableAlertDays: normalized.receivableDaysBefore,
          payableAlertDays: normalized.payableDaysBefore,
          alertReminders: normalized,
        },
      }),
      `Atualizou prazos de alertas e lembretes (Impostos: ${normalized.taxDaysBefore}d + ${normalized.taxToleranceDays}d tolerância · A receber: ${normalized.receivableDaysBefore}d · A pagar: ${normalized.payableDaysBefore}d)`,
    );
    onNotify(
      `Prazos de alertas salvos! Impostos (${normalized.taxDaysBefore}d), A receber (${normalized.receivableDaysBefore}d) e A pagar (${normalized.payableDaysBefore}d).`,
      true,
    );
  };

  const appendNotificationLog = (
    item: ClientNotificationLogItem,
    alsoPostPortalMessage?: { clientId: string; refLabel: string; text: string },
    auditLabel?: string,
  ) => {
    onUpdateState(
      (prev) => ({
        ...prev,
        notificationHistory: [item, ...(prev.notificationHistory || [])].slice(0, 300),
        ...(alsoPostPortalMessage
          ? {
              clientMessages: [
                {
                  id: uid(),
                  cli: alsoPostPortalMessage.clientId,
                  senderRole: 'contador' as const,
                  senderName: prev.config.prest.nome || 'Escritório',
                  topic: 'geral' as const,
                  refLabel: alsoPostPortalMessage.refLabel,
                  text: alsoPostPortalMessage.text,
                  createdAt: Date.now(),
                },
                ...(prev.clientMessages || []),
              ],
            }
          : {}),
      }),
      auditLabel || `Enviou aviso (${ALERT_CHANNEL_LABELS[item.channel]}) para ${item.clientName}: ${item.subject}`,
    );
  };

  const handleSendPortalAlert = (candidate: UpcomingAlertCandidate) => {
    if (candidate.clientId === '__office__') {
      onNotify('Contas internas do escritório não possuem Portal do Cliente vinculado.');
      return;
    }
    const logItem: ClientNotificationLogItem = {
      id: uid(),
      sentAtIso: new Date().toISOString(),
      clientId: candidate.clientId,
      clientName: candidate.clientName,
      recipientContact: 'Portal do Cliente',
      category: candidate.category,
      channel: 'portal',
      subject: `Lembrete de vencimento: ${candidate.title}`,
      summary: candidate.suggestedMessage,
      referenceCode: candidate.referenceCode,
      dueDate: candidate.dueDate,
      amount: candidate.amount,
      daysBeforeDue: candidate.daysUntilDue,
      status: 'enviado',
      triggeredBy: 'Manual',
    };

    appendNotificationLog(
      logItem,
      {
        clientId: candidate.clientId,
        refLabel: `${ALERT_CATEGORY_LABELS[candidate.category]} · Venc. ${formatDate(candidate.dueDate)}`,
        text: candidate.suggestedMessage,
      },
      `Enviou lembrete no Portal do Cliente para ${candidate.clientName} (${candidate.referenceCode})`,
    );
    onNotify(`Aviso publicado no Portal de ${candidate.clientName} e registrado no histórico.`, true);
  };

  const handleSendEmailAlert = async (candidate: UpcomingAlertCandidate) => {
    if (!candidate.clientEmail) {
      onNotify(`Cadastre um e-mail válido para ${candidate.clientName} antes de enviar por e-mail.`);
      return;
    }
    const token = getGoogleDriveAccessToken();
    if (!token) {
      onNotify('Conecte sua conta Google (Gmail) para disparar avisos diretamente por e-mail.');
      return;
    }

    setSendingCandidateId(candidate.id);
    const content = buildAlertReminderEmailContent(candidate, state.config.prest);
    try {
      const res = await sendGmailMessage(token, {
        to: candidate.clientEmail,
        subject: content.subject,
        textBody: content.textBody,
        htmlBody: content.htmlBody,
        replyTo: state.config.prest.email || undefined,
      });

      appendNotificationLog({
        id: uid(),
        sentAtIso: new Date().toISOString(),
        clientId: candidate.clientId,
        clientName: candidate.clientName,
        recipientContact: candidate.clientEmail,
        category: candidate.category,
        channel: 'email',
        subject: content.subject,
        summary: candidate.suggestedMessage,
        referenceCode: candidate.referenceCode,
        dueDate: candidate.dueDate,
        amount: candidate.amount,
        daysBeforeDue: candidate.daysUntilDue,
        status: 'enviado',
        triggeredBy: 'Manual',
        messageId: res.id,
      });
      onNotify(`E-mail de aviso enviado para ${candidate.clientName} (${candidate.clientEmail}).`, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar e-mail via Gmail.';
      appendNotificationLog({
        id: uid(),
        sentAtIso: new Date().toISOString(),
        clientId: candidate.clientId,
        clientName: candidate.clientName,
        recipientContact: candidate.clientEmail,
        category: candidate.category,
        channel: 'email',
        subject: content.subject,
        summary: candidate.suggestedMessage,
        referenceCode: candidate.referenceCode,
        dueDate: candidate.dueDate,
        amount: candidate.amount,
        daysBeforeDue: candidate.daysUntilDue,
        status: 'erro',
        triggeredBy: 'Manual',
        errorMessage: msg,
      });
      if (err instanceof DriveAuthExpiredError) {
        onDriveTokenExpired();
      }
      onNotify(msg);
    } finally {
      setSendingCandidateId(null);
    }
  };

  const handleRecordWhatsAppDispatch = (candidate: UpcomingAlertCandidate) => {
    appendNotificationLog({
      id: uid(),
      sentAtIso: new Date().toISOString(),
      clientId: candidate.clientId,
      clientName: candidate.clientName,
      recipientContact: candidate.clientPhone || 'WhatsApp',
      category: candidate.category,
      channel: 'whatsapp',
      subject: `Aviso WhatsApp: ${candidate.title}`,
      summary: candidate.suggestedMessage,
      referenceCode: candidate.referenceCode,
      dueDate: candidate.dueDate,
      amount: candidate.amount,
      daysBeforeDue: candidate.daysUntilDue,
      status: 'enviado',
      triggeredBy: 'Manual',
    });
    onNotify(`Aviso via WhatsApp registrado no histórico de ${candidate.clientName}.`, true);
  };

  const handleBatchSendPortal = () => {
    const clientTargets = filteredCandidates.filter((c) => c.clientId !== '__office__');
    if (clientTargets.length === 0) {
      onNotify('Não há avisos de clientes na fila atual para envio ao Portal.');
      return;
    }
    const nowIso = new Date().toISOString();
    const nowTs = Date.now();
    const newLogs: ClientNotificationLogItem[] = clientTargets.map((candidate) => ({
      id: uid(),
      sentAtIso: nowIso,
      clientId: candidate.clientId,
      clientName: candidate.clientName,
      recipientContact: 'Portal do Cliente',
      category: candidate.category,
      channel: 'portal',
      subject: `Lembrete de vencimento: ${candidate.title}`,
      summary: candidate.suggestedMessage,
      referenceCode: candidate.referenceCode,
      dueDate: candidate.dueDate,
      amount: candidate.amount,
      daysBeforeDue: candidate.daysUntilDue,
      status: 'enviado',
      triggeredBy: 'Envio em lote',
    }));

    onUpdateState(
      (prev) => ({
        ...prev,
        notificationHistory: [...newLogs, ...(prev.notificationHistory || [])].slice(0, 300),
        clientMessages: [
          ...clientTargets.map((candidate, idx) => ({
            id: uid(),
            cli: candidate.clientId,
            senderRole: 'contador' as const,
            senderName: prev.config.prest.nome || 'Escritório',
            topic: 'geral' as const,
            refLabel: `${ALERT_CATEGORY_LABELS[candidate.category]} · Venc. ${formatDate(candidate.dueDate)}`,
            text: candidate.suggestedMessage,
            createdAt: nowTs - idx,
          })),
          ...(prev.clientMessages || []),
        ],
      }),
      `Enviou ${clientTargets.length} aviso(s) de vencimento em lote para o Portal do Cliente`,
    );
    onNotify(`${clientTargets.length} aviso(s) publicado(s) no Portal do Cliente e salvo(s) no histórico!`, true);
  };

  const handleExportCsv = () => {
    if (filteredHistory.length === 0) {
      onNotify('Nenhum registro de notificação encontrado para exportar.');
      return;
    }
    const csv = buildNotificationHistoryCsv(filteredHistory);
    triggerDownload(
      `apex-historico-notificacoes-${today}.csv`,
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    );
    onNotify(`Histórico exportado (${filteredHistory.length} registro(s)).`, true);
  };

  const handleConnectGoogle = async () => {
    setSigningInGoogle(true);
    try {
      await onDriveSignIn(state.config.prest.email || undefined);
    } finally {
      setSigningInGoogle(false);
    }
  };

  const activeClientsList = useMemo(
    () => state.c.filter((c) => !c.isSelfOffice).sort((a, b) => a.nome.localeCompare(b.nome)),
    [state.c],
  );

  return (
    <div className="space-y-4">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB0CC]">
              Impostos e Guias
            </div>
            <div className="mt-1 text-xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
              {draft.taxDaysBefore} dias
            </div>
            <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
              +{draft.taxToleranceDays}d tolerância fiscal
            </div>
          </div>
          <div className="h-9 w-9 rounded-xl bg-[#8C6A12]/12 dark:bg-[#D4A437]/15 text-[#8C6A12] dark:text-[#F4CA64] flex items-center justify-center shrink-0">
            <Landmark className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB0CC]">
              Contas (Receber / Pagar)
            </div>
            <div className="mt-1 text-xl font-extrabold font-mono-num text-[#0E7A4F] dark:text-[#34D399]">
              {draft.receivableDaysBefore}d · {draft.payableDaysBefore}d
            </div>
            <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
              {draft.customScheduleDays.length} marco(s) na régua
            </div>
          </div>
          <div className="h-9 w-9 rounded-xl bg-[#0E7A4F]/12 dark:bg-[#10B981]/15 text-[#0E7A4F] dark:text-[#34D399] flex items-center justify-center shrink-0">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB0CC]">
              Fila de Avisos Hoje
            </div>
            <div className="mt-1 text-xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
              {upcomingCandidates.length}
            </div>
            <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
              {upcomingCandidates.filter((c) => c.urgency === 'vencido').length} vencido(s) ·{' '}
              {upcomingCandidates.filter((c) => c.urgency !== 'vencido').length} a vencer
            </div>
          </div>
          <div className="h-9 w-9 rounded-xl bg-[#B45309]/12 dark:bg-[#FBBF24]/15 text-[#B45309] dark:text-[#FBBF24] flex items-center justify-center shrink-0">
            <BellRing className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>

        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB0CC]">
              Notificações Enviadas
            </div>
            <div className="mt-1 text-xl font-extrabold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
              {historyStats.sent}
              <span className="text-xs font-bold text-[#0E7A4F] dark:text-[#34D399] ml-1.5">
                ({historyStats.deliveryRate}%)
              </span>
            </div>
            <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
              {historyStats.taxes} imposto(s) · {historyStats.bills} conta(s)
            </div>
          </div>
          <div className="h-9 w-9 rounded-xl bg-[#0B1F40] dark:bg-[#133A54] text-white flex items-center justify-center shrink-0">
            <History className="h-4 w-4" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* SECTION 1: Prazos Personalizados de Avisos */}
      <form
        onSubmit={handleSaveAlertConfig}
        className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-5 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#1E354D] pb-3.5">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#071324] via-[#0E2E47] to-[#0E7A4F] text-white flex items-center justify-center shrink-0 shadow-xs">
              <BellRing className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Prazos Personalizados de Avisos de Vencimento
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#9AB0CC] mt-0.5">
                Configure quantos dias antes do vencimento o escritório deve preparar e enviar lembretes de impostos, guias, contas a receber e contas a pagar.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!canConfigure && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#9AB0CC]">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Somente administradores
              </span>
            )}
            {canConfigure && (
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white transition cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Restaurar padrão
              </button>
            )}
          </div>
        </div>

        {/* 3-Column Custom Lead Time Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Card 1: Impostos e Guias */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F8FAFD] dark:bg-[#0A1526] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-lg bg-[#8C6A12]/12 dark:bg-[#D4A437]/15 text-[#8C6A12] dark:text-[#F4CA64] flex items-center justify-center shrink-0">
                <Landmark className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Impostos e Guias Fiscais
                </h4>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC]">
                  DAS, DARF, FGTS, ISS, INSS e certidões
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Atalhos de antecedência para Impostos"
              className="flex flex-wrap gap-1.5"
            >
              {TAX_ALERT_PRESET_DAYS.map((preset) => {
                const active = draft.taxDaysBefore === preset;
                return (
                  <button
                    key={`tax-${preset}`}
                    type="button"
                    disabled={!canConfigure}
                    aria-pressed={active}
                    onClick={() => setDraft((prev) => ({ ...prev, taxDaysBefore: preset }))}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-[#8C6A12] dark:border-[#D4A437] bg-[#8C6A12] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                        : 'border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] text-[#0B1F40] dark:text-[#F1F3F8]'
                    }`}
                  >
                    {preset}d
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Antecedência (dias)
                <input
                  type="number"
                  min={0}
                  max={30}
                  disabled={!canConfigure}
                  value={draft.taxDaysBefore}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      taxDaysBefore: clampCustomAlertDays(e.target.value, prev.taxDaysBefore, 0, 30),
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] px-3 py-2 text-sm font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Tolerância extra (dias)
                <input
                  type="number"
                  min={MIN_TOLERANCE_DAYS}
                  max={MAX_TOLERANCE_DAYS}
                  disabled={!canConfigure}
                  value={draft.taxToleranceDays}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      taxToleranceDays: clampCustomAlertDays(
                        e.target.value,
                        prev.taxToleranceDays,
                        MIN_TOLERANCE_DAYS,
                        MAX_TOLERANCE_DAYS,
                      ),
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] px-3 py-2 text-sm font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>
            </div>

            <label className="flex items-start gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3] pt-1 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canConfigure}
                checked={draft.quietWeekendDispatch}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, quietWeekendDispatch: e.target.checked }))
                }
                className="mt-0.5 rounded border-[#CBD5E1] text-[#0E7A4F]"
              />
              <span>Antecipar avisos de fim de semana para o último dia útil anterior</span>
            </label>
          </div>

          {/* Card 2: Contas a Receber */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F8FAFD] dark:bg-[#0A1526] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-lg bg-[#0E7A4F]/12 dark:bg-[#10B981]/15 text-[#0E7A4F] dark:text-[#34D399] flex items-center justify-center shrink-0">
                <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Contas a Receber (Clientes)
                </h4>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC]">
                  Honorários mensais e cobranças avulsas
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Atalhos de antecedência para Contas a Receber"
              className="flex flex-wrap gap-1.5"
            >
              {BILL_ALERT_PRESET_DAYS.map((preset) => {
                const active = draft.receivableDaysBefore === preset;
                return (
                  <button
                    key={`rec-${preset}`}
                    type="button"
                    disabled={!canConfigure}
                    aria-pressed={active}
                    onClick={() => setDraft((prev) => ({ ...prev, receivableDaysBefore: preset }))}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-[#0E7A4F] dark:border-[#10B981] bg-[#0E7A4F] dark:bg-[#10B981] text-white dark:text-[#041A13]'
                        : 'border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] text-[#0B1F40] dark:text-[#F1F3F8]'
                    }`}
                  >
                    {preset}d
                  </button>
                );
              })}
            </div>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Antecedência — Contas a Receber (dias)
              <input
                type="number"
                min={1}
                max={60}
                disabled={!canConfigure}
                value={draft.receivableDaysBefore}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    receivableDaysBefore: clampCustomAlertDays(
                      e.target.value,
                      prev.receivableDaysBefore,
                      1,
                      60,
                    ),
                  }))
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] px-3 py-2 text-sm font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>

            <label className="flex items-start gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3] pt-1 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canConfigure}
                checked={draft.sendOnDueDate}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, sendOnDueDate: e.target.checked }))
                }
                className="mt-0.5 rounded border-[#CBD5E1] text-[#0E7A4F]"
              />
              <span>Incluir lembrete reforço na data exata do vencimento (0 dias)</span>
            </label>
          </div>

          {/* Card 3: Contas a Pagar & Reaviso */}
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F8FAFD] dark:bg-[#0A1526] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <span className="h-8 w-8 rounded-lg bg-[#B03A2E]/12 dark:bg-[#F07B6E]/15 text-[#B03A2E] dark:text-[#F07B6E] flex items-center justify-center shrink-0">
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Contas a Pagar e Reaviso
                </h4>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC]">
                  Fornecedores, despesas e pós-vencimento
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Atalhos de antecedência para Contas a Pagar"
              className="flex flex-wrap gap-1.5"
            >
              {BILL_ALERT_PRESET_DAYS.map((preset) => {
                const active = draft.payableDaysBefore === preset;
                return (
                  <button
                    key={`pay-${preset}`}
                    type="button"
                    disabled={!canConfigure}
                    aria-pressed={active}
                    onClick={() => setDraft((prev) => ({ ...prev, payableDaysBefore: preset }))}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-[#0B1F40] dark:border-[#F07B6E] bg-[#0B1F40] dark:bg-[#F07B6E] text-white dark:text-[#210A08]'
                        : 'border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] text-[#0B1F40] dark:text-[#F1F3F8]'
                    }`}
                  >
                    {preset}d
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Antecedência (dias)
                <input
                  type="number"
                  min={1}
                  max={60}
                  disabled={!canConfigure}
                  value={draft.payableDaysBefore}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      payableDaysBefore: clampCustomAlertDays(
                        e.target.value,
                        prev.payableDaysBefore,
                        1,
                        60,
                      ),
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] px-3 py-2 text-sm font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>

              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Reaviso após venc.
                <input
                  type="number"
                  min={1}
                  max={30}
                  disabled={!canConfigure || !draft.sendOverdueFollowup}
                  value={draft.overdueFollowupDays}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      overdueFollowupDays: clampCustomAlertDays(
                        e.target.value,
                        prev.overdueFollowupDays,
                        1,
                        30,
                      ),
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] px-3 py-2 text-sm font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] disabled:opacity-50"
                />
              </label>
            </div>

            <label className="flex items-start gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3] pt-1 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canConfigure}
                checked={draft.sendOverdueFollowup}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, sendOverdueFollowup: e.target.checked }))
                }
                className="mt-0.5 rounded border-[#CBD5E1] text-[#0E7A4F]"
              />
              <span>Manter itens vencidos na fila de reaviso pós-vencimento</span>
            </label>
          </div>
        </div>

        {/* Custom Schedule Milestones & Default Channels */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Régua de Disparos */}
          <div className="lg:col-span-7 rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F8FAFD] dark:bg-[#0A1526] p-4 space-y-3">
            <div>
              <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Régua de Marcos Personalizados (Dias Antes do Vencimento)
              </h4>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC] mt-0.5">
                Defina os marcos escalonados em que os avisos aos clientes devem ser reforçados (ex.: 10 dias, 5 dias, 1 dia e no vencimento).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {draft.customScheduleDays.map((day) => (
                <span
                  key={day}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E7A4F]/30 dark:border-[#10B981]/35 bg-[#0E7A4F]/10 dark:bg-[#10B981]/15 px-2.5 py-1 text-xs font-bold font-mono-num text-[#0E7A4F] dark:text-[#4CC38A]"
                >
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {formatScheduleMilestoneLabel(day)}
                  {canConfigure && (
                    <button
                      type="button"
                      aria-label={`Remover marco ${formatScheduleMilestoneLabel(day)}`}
                      onClick={() => handleRemoveMilestone(day)}
                      className="ml-0.5 rounded hover:bg-[#0E7A4F]/20 p-0.5 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>

            {canConfigure && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="number"
                  min={MIN_CUSTOM_ALERT_DAYS}
                  max={MAX_CUSTOM_ALERT_DAYS}
                  aria-label="Novo prazo personalizado em dias"
                  placeholder="Ex.: 15"
                  value={newMilestoneInput}
                  onChange={(e) => setNewMilestoneInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddMilestone();
                    }
                  }}
                  className="w-28 rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] px-3 py-1.5 text-xs font-semibold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                />
                <button
                  type="button"
                  onClick={handleAddMilestone}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/20 dark:border-[#10B981]/35 bg-white dark:bg-[#0D1A2B] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#4CC38A] hover:bg-[#0B1F40]/5 dark:hover:bg-[#10B981]/10 transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Adicionar prazo
                </button>
              </div>
            )}
          </div>

          {/* Canais Padrão */}
          <div className="lg:col-span-5 rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F8FAFD] dark:bg-[#0A1526] p-4 space-y-3">
            <div>
              <h4 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Canais Padrão de Notificação ao Cliente
              </h4>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC] mt-0.5">
                Escolha os canais habilitados para comunicação de vencimentos.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'email', label: 'E-mail', Icon: Mail },
                  { id: 'portal', label: 'Portal', Icon: MessageSquare },
                  { id: 'whatsapp', label: 'WhatsApp', Icon: MessageCircle },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = draft.defaultChannels[id];
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={!canConfigure}
                    aria-pressed={active}
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        defaultChannels: {
                          ...prev.defaultChannels,
                          [id]: !prev.defaultChannels[id],
                        },
                      }))
                    }
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border p-2.5 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-[#0E7A4F] dark:border-[#10B981] bg-[#0E7A4F]/10 dark:bg-[#10B981]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                        : 'border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] text-[#4B5A73] dark:text-[#9AB0CC]'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
            {isDirty ? (
              <span className="font-bold text-[#B45309] dark:text-[#FBBF24]">
                Alterações pendentes — clique em salvar para aplicar em todo o sistema.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#0E7A4F] dark:text-[#4CC38A] font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Prazos sincronizados com Painel Geral, Financeiro e Módulo Fiscal.
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={!canConfigure}
            className="rounded-xl bg-gradient-to-r from-[#071324] via-[#0E2E47] to-[#0E7A4F] text-white px-5 py-2.5 text-xs sm:text-sm font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            Salvar prazos de alertas
          </button>
        </div>
      </form>

      {/* SECTION 2: Fila de Avisos Previstos (Envio Rápido aos Clientes) */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#1E354D] pb-3.5">
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Fila de Avisos Dentro dos Prazos Configurados
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#9AB0CC] mt-0.5">
              Simulação em tempo real dos impostos e contas que atingiram os prazos configurados acima, prontos para notificação aos clientes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar fila de avisos por categoria"
              value={queueFilter}
              onChange={(e) =>
                setQueueFilter(
                  e.target.value as '' | 'impostos' | 'contas_receber' | 'contas_pagar',
                )
              }
              className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1526] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              <option value="">Todas categorias ({upcomingCandidates.length})</option>
              <option value="impostos">Impostos e Guias</option>
              <option value="contas_receber">Contas a Receber</option>
              <option value="contas_pagar">Contas a Pagar</option>
            </select>

            {(!driveUser || !hasDriveToken) && (
              <GoogleSignInButton
                onClick={handleConnectGoogle}
                disabled={signingInGoogle}
                label={signingInGoogle ? 'Conectando...' : 'Conectar Gmail'}
                className="px-3 py-1.5 text-xs"
              />
            )}

            <button
              type="button"
              onClick={handleBatchSendPortal}
              disabled={filteredCandidates.filter((c) => c.clientId !== '__office__').length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-1.5 text-xs font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-45"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Notificar fila no Portal
            </button>
          </div>
        </div>

        {filteredCandidates.length > 0 ? (
          <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#1E354D]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F4F6FA] dark:bg-[#0A1526] text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB0CC]">
                <tr>
                  <th className="px-3.5 py-2.5">Cliente / Destinatário</th>
                  <th className="px-3.5 py-2.5">Categoria</th>
                  <th className="px-3.5 py-2.5">Obrigação / Conta</th>
                  <th className="px-3.5 py-2.5">Vencimento</th>
                  <th className="px-3.5 py-2.5 text-right">Valor</th>
                  <th className="px-3.5 py-2.5 text-right">Enviar aviso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E354D]">
                {filteredCandidates.slice(0, 12).map((cand) => {
                  const waHref = buildWhatsAppReminderLink(cand.clientPhone, cand.suggestedMessage);
                  const isClientItem = cand.clientId !== '__office__';
                  return (
                    <tr
                      key={cand.id}
                      className="hover:bg-[#F8FAFD] dark:hover:bg-[#102136]/70 transition"
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {cand.clientName}
                        </div>
                        <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC]">
                          {cand.clientEmail || cand.clientPhone || 'Sem contato externo cadastrado'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-lg px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${CATEGORY_BADGE_CLASSES[cand.category]}`}
                        >
                          {ALERT_CATEGORY_LABELS[cand.category]}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {cand.title}
                        </div>
                        <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC] font-mono-num">
                          {cand.referenceCode}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <div className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                          {formatDate(cand.dueDate)}
                        </div>
                        <div
                          className={`text-[11px] font-bold ${
                            cand.urgency === 'vencido'
                              ? 'text-[#B03A2E] dark:text-[#F07B6E]'
                              : cand.urgency === 'hoje'
                                ? 'text-[#B45309] dark:text-[#FBBF24]'
                                : 'text-[#0E7A4F] dark:text-[#4CC38A]'
                          }`}
                        >
                          {cand.daysUntilDue < 0
                            ? `${Math.abs(cand.daysUntilDue)}d em atraso`
                            : cand.daysUntilDue === 0
                              ? 'Vence hoje'
                              : `Em ${cand.daysUntilDue}d`}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8] whitespace-nowrap">
                        {cand.amount !== undefined ? brl(cand.amount) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isClientItem && (
                            <button
                              type="button"
                              aria-label={`Enviar aviso no Portal para ${cand.clientName} (${cand.title})`}
                              onClick={() => handleSendPortalAlert(cand)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#0E7A4F]/30 dark:border-[#10B981]/35 bg-[#0E7A4F]/10 dark:bg-[#10B981]/15 px-2.5 py-1 text-[11px] font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:brightness-105 cursor-pointer"
                            >
                              <MessageSquare className="h-3 w-3" aria-hidden="true" />
                              Portal
                            </button>
                          )}
                          {cand.clientEmail && (
                            <button
                              type="button"
                              disabled={sendingCandidateId === cand.id}
                              aria-label={`Enviar aviso por E-mail para ${cand.clientName} (${cand.title})`}
                              onClick={() => void handleSendEmailAlert(cand)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#1D4ED8]/30 dark:border-[#60A5FA]/35 bg-[#1D4ED8]/10 dark:bg-[#60A5FA]/15 px-2.5 py-1 text-[11px] font-bold text-[#1D4ED8] dark:text-[#93C5FD] hover:brightness-105 cursor-pointer disabled:opacity-50"
                            >
                              <Mail className="h-3 w-3" aria-hidden="true" />
                              {sendingCandidateId === cand.id ? 'Enviando...' : 'E-mail'}
                            </button>
                          )}
                          {waHref && (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Enviar aviso via WhatsApp para ${cand.clientName} (${cand.title})`}
                              onClick={() => handleRecordWhatsAppDispatch(cand)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#15803D]/30 dark:border-[#34D399]/35 bg-[#15803D]/10 dark:bg-[#34D399]/15 px-2.5 py-1 text-[11px] font-bold text-[#15803D] dark:text-[#34D399] hover:brightness-105"
                            >
                              <MessageCircle className="h-3 w-3" aria-hidden="true" />
                              WhatsApp
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#1E354D] p-6 text-center text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
            Nenhum imposto ou conta em aberto vence dentro das janelas configuradas ({draft.taxDaysBefore}d para impostos · {draft.receivableDaysBefore}d para contas a receber · {draft.payableDaysBefore}d para contas a pagar).
          </div>
        )}
      </section>

      {/* SECTION 3: Histórico de Notificações Enviadas aos Clientes */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#1E354D] pb-3.5">
          <div className="flex items-start gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#0B1F40] dark:bg-[#133A54] text-white flex items-center justify-center shrink-0">
              <History className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Histórico de Notificações Enviadas aos Clientes
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#9AB0CC] mt-0.5">
                Registro completo de lembretes de impostos, cobranças, avisos no Portal, WhatsApp e resumos mensais enviados por e-mail.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1526] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0E7A4F] transition cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Exportar CSV
          </button>
        </div>

        {/* History Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#4B5A73] dark:text-[#9AB0CC]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Buscar no histórico de notificações"
              placeholder="Buscar cliente, assunto..."
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
              className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1526] pl-8 pr-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </div>

          <select
            aria-label="Filtrar histórico por cliente"
            value={historyClientId}
            onChange={(e) => setHistoryClientId(e.target.value)}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1526] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            <option value="">Todos os clientes</option>
            {activeClientsList.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar histórico por categoria"
            value={historyCategory}
            onChange={(e) => setHistoryCategory(e.target.value as AlertCategory | '')}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1526] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            <option value="">Todas categorias</option>
            {(Object.keys(ALERT_CATEGORY_LABELS) as AlertCategory[]).map((cat) => (
              <option key={cat} value={cat}>
                {ALERT_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar histórico por canal"
            value={historyChannel}
            onChange={(e) => setHistoryChannel(e.target.value as AlertChannel | '')}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1526] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            <option value="">Todos os canais</option>
            {(Object.keys(ALERT_CHANNEL_LABELS) as AlertChannel[]).map((ch) => (
              <option key={ch} value={ch}>
                {ALERT_CHANNEL_LABELS[ch]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar histórico por status"
            value={historyStatus}
            onChange={(e) => setHistoryStatus(e.target.value as AlertNotificationStatus | '')}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F4F6FA] dark:bg-[#0A1526] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            <option value="">Todos os status</option>
            {(Object.keys(ALERT_STATUS_LABELS) as AlertNotificationStatus[]).map((st) => (
              <option key={st} value={st}>
                {ALERT_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>

        {/* History Table */}
        {filteredHistory.length > 0 ? (
          <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#1E354D]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F4F6FA] dark:bg-[#0A1526] text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#9AB0CC]">
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">Data / Hora</th>
                  <th className="px-3 py-2.5">Cliente</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Categoria / Canal</th>
                  <th className="px-3 py-2.5">Assunto / Referência</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                  <th className="px-3 py-2.5 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#1E354D]">
                {filteredHistory.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-[#F8FAFD] dark:hover:bg-[#102136]/70 transition"
                  >
                    <td className="px-3 py-2.5 font-mono-num whitespace-nowrap text-[#4B5A73] dark:text-[#9AB0CC]">
                      <div>{formatIsoDateTimePtBr(item.sentAtIso)}</div>
                      {item.triggeredBy && (
                        <div className="text-[10px] opacity-80">{item.triggeredBy}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 max-w-[190px]">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                        {item.clientName}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC] truncate">
                        {item.recipientContact}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-lg px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${CATEGORY_BADGE_CLASSES[item.category]}`}
                      >
                        {ALERT_CATEGORY_LABELS[item.category]}
                      </span>
                      <div className="mt-0.5 text-[11px] font-semibold text-[#4B5A73] dark:text-[#9AB0CC]">
                        {ALERT_CHANNEL_LABELS[item.channel]}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 max-w-[260px]">
                      <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                        {item.subject}
                      </div>
                      <div className="text-[11px] text-[#4B5A73] dark:text-[#9AB0CC] truncate">
                        {item.dueDate ? `Venc. ${formatDate(item.dueDate)}` : ''}
                        {item.dueDate && item.amount !== undefined ? ' · ' : ''}
                        {item.amount !== undefined ? brl(item.amount) : ''}
                        {!item.dueDate && item.amount === undefined ? item.summary : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold ${STATUS_BADGE_CLASSES[item.status]}`}
                      >
                        {item.status === 'enviado' && <CheckCircle2 className="h-3 w-3" />}
                        {item.status === 'erro' && <AlertTriangle className="h-3 w-3" />}
                        {item.status === 'agendado' && <Clock className="h-3 w-3" />}
                        {ALERT_STATUS_LABELS[item.status]}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        aria-label={`Ver detalhes da notificação ${item.subject}`}
                        onClick={() => setSelectedHistoryItem(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#1E354D] px-2.5 py-1 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0E7A4F] cursor-pointer"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        Detalhes
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#1E354D] p-6 text-center text-xs text-[#4B5A73] dark:text-[#9AB0CC]">
            Nenhuma notificação encontrada com os filtros selecionados.
          </div>
        )}
      </section>

      {/* Notification Details Modal */}
      <Modal
        open={Boolean(selectedHistoryItem)}
        title="Detalhes da Notificação Enviada"
        onClose={() => setSelectedHistoryItem(null)}
        maxWidthClass="max-w-lg"
      >
        {selectedHistoryItem && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className={`inline-flex rounded-lg px-2.5 py-1 font-bold ${CATEGORY_BADGE_CLASSES[selectedHistoryItem.category]}`}
              >
                {ALERT_CATEGORY_LABELS[selectedHistoryItem.category]}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold ${STATUS_BADGE_CLASSES[selectedHistoryItem.status]}`}
              >
                {ALERT_STATUS_LABELS[selectedHistoryItem.status]}
              </span>
            </div>

            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-[#F8FAFD] dark:bg-[#0A1526] p-3.5 space-y-2">
              <div className="flex justify-between gap-2">
                <span className="font-bold text-[#4B5A73] dark:text-[#9AB0CC]">Cliente</span>
                <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] text-right">
                  {selectedHistoryItem.clientName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-bold text-[#4B5A73] dark:text-[#9AB0CC]">Destinatário</span>
                <span className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] text-right">
                  {selectedHistoryItem.recipientContact}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-bold text-[#4B5A73] dark:text-[#9AB0CC]">Canal / Origem</span>
                <span className="text-[#0B1F40] dark:text-[#F1F3F8] text-right">
                  {ALERT_CHANNEL_LABELS[selectedHistoryItem.channel]} ·{' '}
                  {selectedHistoryItem.triggeredBy || 'Manual'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-bold text-[#4B5A73] dark:text-[#9AB0CC]">Enviado em</span>
                <span className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8] text-right">
                  {formatIsoDateTimePtBr(selectedHistoryItem.sentAtIso)}
                </span>
              </div>
              {selectedHistoryItem.dueDate && (
                <div className="flex justify-between gap-2">
                  <span className="font-bold text-[#4B5A73] dark:text-[#9AB0CC]">Vencimento</span>
                  <span className="font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                    {formatDate(selectedHistoryItem.dueDate)}
                  </span>
                </div>
              )}
              {selectedHistoryItem.amount !== undefined && (
                <div className="flex justify-between gap-2">
                  <span className="font-bold text-[#4B5A73] dark:text-[#9AB0CC]">Valor</span>
                  <span className="font-mono-num font-bold text-[#0E7A4F] dark:text-[#34D399]">
                    {brl(selectedHistoryItem.amount)}
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                {selectedHistoryItem.subject}
              </div>
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0D1A2B] p-3 text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed whitespace-pre-wrap">
                {selectedHistoryItem.summary}
              </div>
            </div>

            {selectedHistoryItem.errorMessage && (
              <div className="rounded-xl border border-[#B03A2E]/30 bg-[#B03A2E]/10 p-3 text-[#B03A2E] dark:text-[#F07B6E] font-semibold">
                Motivo da falha: {selectedHistoryItem.errorMessage}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setSelectedHistoryItem(null)}
                className="rounded-xl bg-[#0B1F40] dark:bg-[#10B981] text-white dark:text-[#041A13] px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
