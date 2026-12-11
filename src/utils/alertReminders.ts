import {
  AlertCategory,
  AlertChannel,
  AlertNotificationStatus,
  AlertRemindersConfig,
  AppState,
  Client,
  ClientNotificationLogItem,
  MonthlyPendingEmailLogItem,
  ProviderConfig,
} from '../types/apex.js';
import { onlyDigits } from './brDocuments.js';
import { brl, formatDate, monthLabel } from './format.js';
import {
  clampToleranceDays,
  DEFAULT_TAX_TOLERANCE_DAYS,
  evaluateClientTaxReminders,
} from './taxReminders.js';

export const MIN_CUSTOM_ALERT_DAYS = 0;
export const MAX_CUSTOM_ALERT_DAYS = 60;
export const TAX_ALERT_PRESET_DAYS = [3, 5, 7, 10, 15] as const;
export const BILL_ALERT_PRESET_DAYS = [1, 3, 5, 7, 10, 15, 30] as const;

export const ALERT_CATEGORY_LABELS: Record<AlertCategory, string> = {
  impostos: 'Impostos e Guias',
  contas_receber: 'Contas a Receber',
  contas_pagar: 'Contas a Pagar',
  resumo_mensal: 'Resumo Mensal',
  documentos: 'Documentos',
};

export const ALERT_CHANNEL_LABELS: Record<AlertChannel, string> = {
  email: 'E-mail',
  portal: 'Portal do Cliente',
  whatsapp: 'WhatsApp',
};

export const ALERT_STATUS_LABELS: Record<AlertNotificationStatus, string> = {
  enviado: 'Enviado',
  agendado: 'Agendado',
  erro: 'Erro no envio',
};

export const DEFAULT_ALERT_REMINDERS_CONFIG: AlertRemindersConfig = {
  taxDaysBefore: 5,
  taxToleranceDays: DEFAULT_TAX_TOLERANCE_DAYS,
  receivableDaysBefore: 5,
  payableDaysBefore: 3,
  sendOnDueDate: true,
  sendOverdueFollowup: true,
  overdueFollowupDays: 2,
  quietWeekendDispatch: true,
  customScheduleDays: [7, 3, 1, 0],
  defaultChannels: {
    email: true,
    portal: true,
    whatsapp: false,
  },
};

export const clampCustomAlertDays = (
  value: unknown,
  fallback: number,
  min = MIN_CUSTOM_ALERT_DAYS,
  max = MAX_CUSTOM_ALERT_DAYS,
): number => {
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
};

export const normalizeCustomScheduleDays = (
  days: unknown,
  fallback: number[] = DEFAULT_ALERT_REMINDERS_CONFIG.customScheduleDays,
): number[] => {
  if (!Array.isArray(days)) return [...fallback];
  const unique = new Set<number>();
  for (const item of days) {
    const parsed = Number(item);
    if (!Number.isFinite(parsed)) continue;
    const clamped = Math.min(
      MAX_CUSTOM_ALERT_DAYS,
      Math.max(MIN_CUSTOM_ALERT_DAYS, Math.round(parsed)),
    );
    unique.add(clamped);
  }
  const sorted = Array.from(unique).sort((a, b) => b - a);
  return sorted.length > 0 ? sorted : [...fallback];
};

export const normalizeAlertRemindersConfig = (
  raw?: Partial<AlertRemindersConfig> | null,
  legacy?: {
    taxToleranceDays?: number;
    receivableAlertDays?: number;
    payableAlertDays?: number;
  },
): AlertRemindersConfig => {
  const taxToleranceFallback =
    legacy?.taxToleranceDays !== undefined
      ? clampToleranceDays(legacy.taxToleranceDays)
      : DEFAULT_ALERT_REMINDERS_CONFIG.taxToleranceDays;
  const receivableFallback =
    legacy?.receivableAlertDays !== undefined
      ? clampCustomAlertDays(legacy.receivableAlertDays, 5, 1, 60)
      : DEFAULT_ALERT_REMINDERS_CONFIG.receivableDaysBefore;
  const payableFallback =
    legacy?.payableAlertDays !== undefined
      ? clampCustomAlertDays(legacy.payableAlertDays, 3, 1, 60)
      : DEFAULT_ALERT_REMINDERS_CONFIG.payableDaysBefore;

  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_ALERT_REMINDERS_CONFIG,
      taxToleranceDays: taxToleranceFallback,
      receivableDaysBefore: receivableFallback,
      payableDaysBefore: payableFallback,
      customScheduleDays: [...DEFAULT_ALERT_REMINDERS_CONFIG.customScheduleDays],
      defaultChannels: { ...DEFAULT_ALERT_REMINDERS_CONFIG.defaultChannels },
    };
  }

  return {
    taxDaysBefore: clampCustomAlertDays(
      raw.taxDaysBefore,
      DEFAULT_ALERT_REMINDERS_CONFIG.taxDaysBefore,
      0,
      30,
    ),
    taxToleranceDays: clampToleranceDays(raw.taxToleranceDays ?? taxToleranceFallback),
    receivableDaysBefore: clampCustomAlertDays(
      raw.receivableDaysBefore,
      receivableFallback,
      1,
      60,
    ),
    payableDaysBefore: clampCustomAlertDays(raw.payableDaysBefore, payableFallback, 1, 60),
    sendOnDueDate:
      typeof raw.sendOnDueDate === 'boolean'
        ? raw.sendOnDueDate
        : DEFAULT_ALERT_REMINDERS_CONFIG.sendOnDueDate,
    sendOverdueFollowup:
      typeof raw.sendOverdueFollowup === 'boolean'
        ? raw.sendOverdueFollowup
        : DEFAULT_ALERT_REMINDERS_CONFIG.sendOverdueFollowup,
    overdueFollowupDays: clampCustomAlertDays(
      raw.overdueFollowupDays,
      DEFAULT_ALERT_REMINDERS_CONFIG.overdueFollowupDays,
      1,
      30,
    ),
    quietWeekendDispatch:
      typeof raw.quietWeekendDispatch === 'boolean'
        ? raw.quietWeekendDispatch
        : DEFAULT_ALERT_REMINDERS_CONFIG.quietWeekendDispatch,
    customScheduleDays: normalizeCustomScheduleDays(raw.customScheduleDays),
    defaultChannels: {
      email:
        typeof raw.defaultChannels?.email === 'boolean'
          ? raw.defaultChannels.email
          : DEFAULT_ALERT_REMINDERS_CONFIG.defaultChannels.email,
      portal:
        typeof raw.defaultChannels?.portal === 'boolean'
          ? raw.defaultChannels.portal
          : DEFAULT_ALERT_REMINDERS_CONFIG.defaultChannels.portal,
      whatsapp:
        typeof raw.defaultChannels?.whatsapp === 'boolean'
          ? raw.defaultChannels.whatsapp
          : DEFAULT_ALERT_REMINDERS_CONFIG.defaultChannels.whatsapp,
    },
  };
};

export interface UpcomingAlertCandidate {
  id: string;
  category: 'impostos' | 'contas_receber' | 'contas_pagar';
  clientId: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  portalEnabled: boolean;
  title: string;
  referenceCode: string;
  dueDate: string;
  daysUntilDue: number;
  amount?: number;
  urgency: 'vencido' | 'hoje' | 'proximo';
  suggestedMessage: string;
}

const daysBetweenIso = (fromIso: string, toIso: string): number => {
  const from = new Date(`${fromIso}T12:00:00Z`).getTime();
  const to = new Date(`${toIso}T12:00:00Z`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / 86400000);
};

export const buildUpcomingAlertCandidates = (
  state: AppState,
  config: AlertRemindersConfig,
  todayIsoStr: string,
): UpcomingAlertCandidate[] => {
  const candidates: UpcomingAlertCandidate[] = [];
  const activeClients = state.c.filter((c) => c.st !== 'inativo');
  const clientById = new Map(activeClients.map((c) => [c.id, c]));
  const taxLeadTotal = Math.max(0, config.taxDaysBefore) + Math.max(0, config.taxToleranceDays);

  // 1. Impostos / Obrigações fiscais por cliente
  for (const client of activeClients) {
    if (client.isSelfOffice) continue;
    const clientReminders = (state.taxReminders || []).filter((r) => r.cli === client.id);
    const clientDocs = (state.d || []).filter((d) => d.cli === client.id);
    const evaluated = evaluateClientTaxReminders(
      clientReminders,
      client.id,
      clientDocs,
      todayIsoStr,
      config.taxToleranceDays,
    );

    for (const item of evaluated) {
      if (item.urgency === 'quitado' || item.urgency === 'inativo') continue;
      const daysUntilDue = item.daysRemaining;
      const inLeadWindow = daysUntilDue >= 0 && daysUntilDue <= taxLeadTotal;
      const inOverdueWindow =
        daysUntilDue < 0 &&
        config.sendOverdueFollowup &&
        Math.abs(daysUntilDue) <= Math.max(30, config.overdueFollowupDays * 10);

      if (!inLeadWindow && !inOverdueWindow) continue;
      if (daysUntilDue === 0 && !config.sendOnDueDate && taxLeadTotal === 0) continue;

      const urgency: UpcomingAlertCandidate['urgency'] =
        daysUntilDue < 0 ? 'vencido' : daysUntilDue === 0 ? 'hoje' : 'proximo';
      const timingPhrase =
        daysUntilDue < 0
          ? `venceu em ${formatDate(item.dueDateIso)} (${Math.abs(daysUntilDue)} dia(s) em atraso)`
          : daysUntilDue === 0
            ? `vence hoje (${formatDate(item.dueDateIso)})`
            : `vence em ${formatDate(item.dueDateIso)} (em ${daysUntilDue} dia(s))`;

      candidates.push({
        id: `tax-${client.id}-${item.reminder.id}-${item.competence}`,
        category: 'impostos',
        clientId: client.id,
        clientName: client.nome,
        clientEmail: client.email,
        clientPhone: client.tel,
        portalEnabled: Boolean(client.pt?.on),
        title: `${item.reminder.codigo} — ${item.reminder.nome}`,
        referenceCode: `${item.reminder.codigo} ${item.competence}`,
        dueDate: item.dueDateIso,
        daysUntilDue,
        amount: item.reminder.valorEstimado,
        urgency,
        suggestedMessage: `Olá, ${client.nome}! Lembramos que a obrigação fiscal ${item.reminder.codigo} (${item.reminder.nome}) ${timingPhrase}. Em caso de dúvida ou para solicitar a 2ª via da guia, responda pelo Portal do Cliente ou fale com o escritório.`,
      });
    }

    // Guias em aberto enviadas (d.cat === 'guia' && d.gst !== 'g')
    const unpaidGuides = clientDocs.filter(
      (doc) => doc.cat === 'guia' && doc.gst !== 'g' && Boolean(doc.venc),
    );
    for (const doc of unpaidGuides) {
      const dueDate = doc.venc!;
      const daysUntilDue = daysBetweenIso(todayIsoStr, dueDate);
      const inLeadWindow = daysUntilDue >= 0 && daysUntilDue <= taxLeadTotal;
      const inOverdueWindow = daysUntilDue < 0 && config.sendOverdueFollowup;
      if (!inLeadWindow && !inOverdueWindow) continue;

      const urgency: UpcomingAlertCandidate['urgency'] =
        daysUntilDue < 0 ? 'vencido' : daysUntilDue === 0 ? 'hoje' : 'proximo';
      const timingPhrase =
        daysUntilDue < 0
          ? `venceu em ${formatDate(dueDate)}`
          : daysUntilDue === 0
            ? `vence hoje (${formatDate(dueDate)})`
            : `vence em ${formatDate(dueDate)} (em ${daysUntilDue} dia(s))`;

      candidates.push({
        id: `guide-${doc.id}`,
        category: 'impostos',
        clientId: client.id,
        clientName: client.nome,
        clientEmail: client.email,
        clientPhone: client.tel,
        portalEnabled: Boolean(client.pt?.on),
        title: `Guia ${doc.nome}`,
        referenceCode: doc.ref || doc.nome,
        dueDate,
        daysUntilDue,
        amount: doc.valor,
        urgency,
        suggestedMessage: `Olá, ${client.nome}! A guia "${doc.nome}"${doc.valor ? ` no valor de ${brl(doc.valor)}` : ''} ${timingPhrase}. O arquivo já está disponível para download no Portal do Cliente.`,
      });
    }
  }

  // 2. Contas a Receber e Contas a Pagar
  for (const entry of state.l || []) {
    if (entry.pago) continue;
    const paidPart = (entry.baixas || []).reduce((acc, b) => acc + (Number(b.valor) || 0), 0);
    const remaining = Math.max(0, Math.round((Number(entry.valor || 0) - paidPart) * 100) / 100);
    if (remaining <= 0) continue;

    const daysUntilDue = daysBetweenIso(todayIsoStr, entry.venc);
    const isReceivable = entry.tipo === 'r';
    const leadDays = isReceivable ? config.receivableDaysBefore : config.payableDaysBefore;
    const inLeadWindow = daysUntilDue >= 0 && daysUntilDue <= leadDays;
    const inOverdueWindow = daysUntilDue < 0 && config.sendOverdueFollowup;

    if (!inLeadWindow && !inOverdueWindow) continue;
    if (daysUntilDue === 0 && !config.sendOnDueDate && leadDays === 0) continue;

    const client = entry.cli ? clientById.get(entry.cli) : undefined;
    const urgency: UpcomingAlertCandidate['urgency'] =
      daysUntilDue < 0 ? 'vencido' : daysUntilDue === 0 ? 'hoje' : 'proximo';
    const timingPhrase =
      daysUntilDue < 0
        ? `venceu em ${formatDate(entry.venc)} (${Math.abs(daysUntilDue)} dia(s) em atraso)`
        : daysUntilDue === 0
          ? `vence hoje (${formatDate(entry.venc)})`
          : `vence em ${formatDate(entry.venc)} (em ${daysUntilDue} dia(s))`;

    const recipientName = client?.nome || entry.avulsoPagador?.nome || entry.forn || 'Escritório (Interno)';

    candidates.push({
      id: `ledger-${entry.id}`,
      category: isReceivable ? 'contas_receber' : 'contas_pagar',
      clientId: client?.id || '__office__',
      clientName: recipientName,
      clientEmail: client?.email || entry.avulsoPagador?.email,
      clientPhone: client?.tel || entry.avulsoPagador?.tel,
      portalEnabled: Boolean(client?.pt?.on),
      title: entry.desc,
      referenceCode: entry.rnum ? `Título ${entry.rnum}` : `${isReceivable ? 'Receber' : 'Pagar'} ${formatDate(entry.venc)}`,
      dueDate: entry.venc,
      daysUntilDue,
      amount: remaining,
      urgency,
      suggestedMessage: isReceivable
        ? `Olá, ${recipientName}! Lembrete referente a "${entry.desc}" no valor de ${brl(remaining)}, que ${timingPhrase}. Caso o pagamento já tenha sido efetuado, desconsidere este aviso.`
        : `Alerta interno de Conta a Pagar: "${entry.desc}" (${recipientName}) no valor de ${brl(remaining)} ${timingPhrase}.`,
    });
  }

  // Sort: overdue first, then due today, then closest due date
  return candidates.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
};

export const escapeHtmlForAlert = (input: string): string =>
  String(input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const buildAlertReminderEmailContent = (
  candidate: UpcomingAlertCandidate,
  provider: ProviderConfig,
): { subject: string; textBody: string; htmlBody: string } => {
  const categoryLabel = ALERT_CATEGORY_LABELS[candidate.category];
  const urgencyPrefix =
    candidate.urgency === 'vencido'
      ? 'Aviso de Vencimento em Atraso'
      : candidate.urgency === 'hoje'
        ? 'Vence Hoje'
        : 'Lembrete de Vencimento';

  const subject = `[${provider.nome}] ${urgencyPrefix}: ${candidate.title} (${formatDate(candidate.dueDate)})`;

  const textLines = [
    `${provider.nome}`,
    `${urgencyPrefix} — ${categoryLabel}`,
    '',
    candidate.suggestedMessage,
    '',
    `Referência: ${candidate.referenceCode}`,
    `Vencimento: ${formatDate(candidate.dueDate)}`,
    ...(candidate.amount !== undefined ? [`Valor: ${brl(candidate.amount)}`] : []),
    '',
    `Atenciosamente,`,
    `${provider.nome}${provider.contador ? ` — ${provider.contador}` : ''}`,
    `${[provider.contato, provider.email].filter(Boolean).join(' · ')}`,
  ];

  const accentColor =
    candidate.urgency === 'vencido'
      ? '#B03A2E'
      : candidate.urgency === 'hoje'
        ? '#B45309'
        : '#0E7A4F';

  const htmlBody = `<!doctype html>
<html lang="pt-BR">
<body style="margin:0;padding:24px;background:#F4F6FA;font-family:Arial,Helvetica,sans-serif;color:#0B1F40;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:14px;border:1px solid #E0E4EC;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#071324 0%,#0E2E47 55%,#0E7A4F 100%);padding:20px 24px;color:#FFFFFF;">
      <div style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;opacity:0.85;">${escapeHtmlForAlert(categoryLabel)}</div>
      <div style="font-size:18px;font-weight:800;margin-top:4px;">${escapeHtmlForAlert(provider.nome)}</div>
    </div>
    <div style="padding:24px;">
      <div style="display:inline-block;padding:4px 10px;border-radius:6px;background:${accentColor}1A;color:${accentColor};font-size:12px;font-weight:700;margin-bottom:12px;">
        ${escapeHtmlForAlert(urgencyPrefix)}
      </div>
      <p style="font-size:14px;line-height:1.6;margin:0 0 18px 0;">${escapeHtmlForAlert(candidate.suggestedMessage)}</p>
      <table style="width:100%;border-collapse:collapse;background:#F8FAFD;border:1px solid #E0E4EC;border-radius:10px;">
        <tr>
          <td style="padding:10px 14px;font-size:12px;color:#4B5A73;font-weight:700;">Referência</td>
          <td style="padding:10px 14px;font-size:13px;color:#0B1F40;font-weight:700;text-align:right;">${escapeHtmlForAlert(candidate.referenceCode)}</td>
        </tr>
        <tr style="border-top:1px solid #E0E4EC;">
          <td style="padding:10px 14px;font-size:12px;color:#4B5A73;font-weight:700;">Vencimento</td>
          <td style="padding:10px 14px;font-size:13px;color:${accentColor};font-weight:800;text-align:right;">${escapeHtmlForAlert(formatDate(candidate.dueDate))}</td>
        </tr>
        ${
          candidate.amount !== undefined
            ? `<tr style="border-top:1px solid #E0E4EC;">
          <td style="padding:10px 14px;font-size:12px;color:#4B5A73;font-weight:700;">Valor</td>
          <td style="padding:10px 14px;font-size:14px;color:#0B1F40;font-weight:800;text-align:right;">${escapeHtmlForAlert(brl(candidate.amount))}</td>
        </tr>`
            : ''
        }
      </table>
      <p style="font-size:12px;color:#4B5A73;margin:18px 0 0 0;">
        ${escapeHtmlForAlert(provider.nome)}${provider.contador ? ` · ${escapeHtmlForAlert(provider.contador)}` : ''}<br/>
        ${escapeHtmlForAlert([provider.contato, provider.email].filter(Boolean).join(' · '))}
      </p>
    </div>
  </div>
</body>
</html>`;

  return {
    subject,
    textBody: textLines.join('\n'),
    htmlBody,
  };
};

export const buildWhatsAppReminderLink = (phone: string | undefined, message: string): string | null => {
  const digits = onlyDigits(phone || '');
  if (digits.length < 10) return null;
  const international = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
};

export const convertMonthlyLogToClientNotification = (
  log: MonthlyPendingEmailLogItem,
): ClientNotificationLogItem => ({
  id: `monthly-${log.id}`,
  sentAtIso: log.sentAtIso,
  clientId: log.clientId,
  clientName: log.clientName,
  recipientContact: log.recipientEmail,
  category: 'resumo_mensal',
  channel: 'email',
  subject: `Resumo mensal de pendências — ${monthLabel(log.competencia)}`,
  summary: `${log.receivablesCount} título(s) em aberto (${brl(log.receivablesTotal)}) · ${log.pendingDocsCount} documento(s) pendente(s)`,
  referenceCode: log.competencia,
  amount: log.receivablesTotal,
  status: log.status === 'enviado' ? 'enviado' : 'erro',
  triggeredBy: 'Resumo Mensal',
  messageId: log.messageId,
  errorMessage: log.errorMessage,
});

export const mergeClientNotificationHistory = (
  state: AppState,
): ClientNotificationLogItem[] => {
  const direct = Array.isArray(state.notificationHistory) ? state.notificationHistory : [];
  const monthlyLogs = Array.isArray(state.config.monthlyPendingEmail?.history)
    ? state.config.monthlyPendingEmail.history.map(convertMonthlyLogToClientNotification)
    : [];

  const seen = new Set<string>();
  const merged: ClientNotificationLogItem[] = [];

  for (const item of [...direct, ...monthlyLogs]) {
    if (!item || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }

  return merged.sort((a, b) => (b.sentAtIso || '').localeCompare(a.sentAtIso || ''));
};

export interface NotificationHistoryFilters {
  query?: string;
  clientId?: string;
  category?: AlertCategory | '';
  channel?: AlertChannel | '';
  status?: AlertNotificationStatus | '';
}

export const filterNotificationHistory = (
  items: ClientNotificationLogItem[],
  filters: NotificationHistoryFilters,
): ClientNotificationLogItem[] => {
  const q = (filters.query || '').trim().toLowerCase();
  return items.filter((item) => {
    if (filters.clientId && item.clientId !== filters.clientId) return false;
    if (filters.category && item.category !== filters.category) return false;
    if (filters.channel && item.channel !== filters.channel) return false;
    if (filters.status && item.status !== filters.status) return false;
    if (q) {
      const hay = `${item.clientName} ${item.recipientContact} ${item.subject} ${item.summary} ${item.referenceCode || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
};

export const computeNotificationHistoryStats = (items: ClientNotificationLogItem[]) => {
  const total = items.length;
  const sent = items.filter((i) => i.status === 'enviado').length;
  const scheduled = items.filter((i) => i.status === 'agendado').length;
  const failed = items.filter((i) => i.status === 'erro').length;
  const taxes = items.filter((i) => i.category === 'impostos').length;
  const bills = items.filter(
    (i) => i.category === 'contas_receber' || i.category === 'contas_pagar',
  ).length;
  const deliveryRate = total > 0 ? Math.round((sent / total) * 100) : 100;
  return { total, sent, scheduled, failed, taxes, bills, deliveryRate };
};

export const buildNotificationHistoryCsv = (items: ClientNotificationLogItem[]): string => {
  const escapeCsv = (val: string | number | undefined) => {
    const str = String(val ?? '');
    if (/[;"\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const header = [
    'Data/Hora',
    'Cliente',
    'Destinatário',
    'Categoria',
    'Canal',
    'Assunto',
    'Referência',
    'Vencimento',
    'Valor',
    'Status',
    'Origem',
  ].join(';');

  const rows = items.map((item) =>
    [
      item.sentAtIso,
      item.clientName,
      item.recipientContact,
      ALERT_CATEGORY_LABELS[item.category],
      ALERT_CHANNEL_LABELS[item.channel],
      item.subject,
      item.referenceCode || '',
      item.dueDate ? formatDate(item.dueDate) : '',
      item.amount !== undefined ? item.amount.toFixed(2).replace('.', ',') : '',
      ALERT_STATUS_LABELS[item.status],
      item.triggeredBy || 'Manual',
    ]
      .map(escapeCsv)
      .join(';'),
  );

  return `\uFEFF${[header, ...rows].join('\r\n')}`;
};

export const createSeedNotificationHistory = (
  clients: Client[],
  todayIsoStr: string,
): ClientNotificationLogItem[] => {
  const demoClient = clients.find((c) => !c.isSelfOffice) || clients[0];
  if (!demoClient) return [];

  const baseMs = new Date(`${todayIsoStr}T14:30:00.000Z`).getTime();
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  const ym = todayIsoStr.slice(0, 7);

  return [
    {
      id: 'seed-notif-1',
      sentAtIso: new Date(safeBase - 1 * 86400000).toISOString(),
      clientId: demoClient.id,
      clientName: demoClient.nome,
      recipientContact: demoClient.email || 'contato@empresamodelo.com.br',
      category: 'impostos',
      channel: 'email',
      subject: `Lembrete de vencimento: DAS (${ym})`,
      summary: `Guia DAS do Simples Nacional programada com antecedência de 5 dias antes do vencimento legal.`,
      referenceCode: `DAS ${ym}`,
      dueDate: `${ym}-20`,
      daysBeforeDue: 5,
      status: 'enviado',
      triggeredBy: 'Automático',
      modelo: true,
    },
    {
      id: 'seed-notif-2',
      sentAtIso: new Date(safeBase - 3 * 86400000).toISOString(),
      clientId: demoClient.id,
      clientName: demoClient.nome,
      recipientContact: 'Portal do Cliente',
      category: 'contas_receber',
      channel: 'portal',
      subject: `Aviso de vencimento: Honorários Contábeis`,
      summary: `Lembrete publicado na Área do Cliente referente aos honorários mensais em aberto.`,
      referenceCode: `HON-${ym}`,
      dueDate: todayIsoStr,
      amount: 650,
      daysBeforeDue: 3,
      status: 'enviado',
      triggeredBy: 'Automático',
      modelo: true,
    },
    {
      id: 'seed-notif-3',
      sentAtIso: new Date(safeBase - 6 * 86400000).toISOString(),
      clientId: demoClient.id,
      clientName: demoClient.nome,
      recipientContact: demoClient.tel || '(68) 99999-0000',
      category: 'impostos',
      channel: 'whatsapp',
      subject: `Guia FGTS Digital disponível para conferência`,
      summary: `Notificação enviada via WhatsApp informando disponibilidade da guia FGTS no portal.`,
      referenceCode: `FGTS ${ym}`,
      dueDate: `${ym}-20`,
      daysBeforeDue: 7,
      status: 'enviado',
      triggeredBy: 'Manual',
      modelo: true,
    },
  ];
};
