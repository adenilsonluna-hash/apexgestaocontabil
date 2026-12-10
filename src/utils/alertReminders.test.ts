import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlertReminderEmailContent,
  buildNotificationHistoryCsv,
  buildUpcomingAlertCandidates,
  buildWhatsAppReminderLink,
  computeNotificationHistoryStats,
  DEFAULT_ALERT_REMINDERS_CONFIG,
  filterNotificationHistory,
  mergeClientNotificationHistory,
  normalizeAlertRemindersConfig,
  normalizeCustomScheduleDays,
} from './alertReminders';
import { createSeededState, DEFAULT_PROVIDER } from './finance';
import { normalizeAppState } from './storage';

test('normalizeCustomScheduleDays deduplicates, clamps, and sorts descending', () => {
  assert.deepEqual(normalizeCustomScheduleDays([1, 7, 3, 7, -2, 99, 0]), [60, 7, 3, 1, 0]);
  assert.deepEqual(normalizeCustomScheduleDays([]), DEFAULT_ALERT_REMINDERS_CONFIG.customScheduleDays);
});

test('normalizeAlertRemindersConfig preserves legacy fallback days and clamps bounds', () => {
  const fromLegacy = normalizeAlertRemindersConfig(undefined, {
    taxToleranceDays: 4,
    receivableAlertDays: 10,
    payableAlertDays: 7,
  });
  assert.equal(fromLegacy.taxToleranceDays, 4);
  assert.equal(fromLegacy.receivableDaysBefore, 10);
  assert.equal(fromLegacy.payableDaysBefore, 7);

  const clamped = normalizeAlertRemindersConfig({
    taxDaysBefore: 99,
    receivableDaysBefore: 0,
    payableDaysBefore: 120,
    overdueFollowupDays: 50,
    customScheduleDays: [15, 5, 1],
    defaultChannels: { email: true, portal: false, whatsapp: true },
  });
  assert.equal(clamped.taxDaysBefore, 30);
  assert.equal(clamped.receivableDaysBefore, 1);
  assert.equal(clamped.payableDaysBefore, 60);
  assert.equal(clamped.overdueFollowupDays, 30);
  assert.deepEqual(clamped.customScheduleDays, [15, 5, 1]);
  assert.equal(clamped.defaultChannels.portal, false);
  assert.equal(clamped.defaultChannels.whatsapp, true);
});

test('buildUpcomingAlertCandidates respects custom lead days for taxes, receivables, and payables', () => {
  const base = createSeededState();
  const today = '2026-11-12';
  base.l = [
    {
      id: 'rec-soon',
      tipo: 'r',
      desc: 'Honorários Novembro',
      valor: 850,
      venc: '2026-11-18', // 6 days ahead
      pago: null,
      cli: 'modelo-c1',
    },
    {
      id: 'pay-soon',
      tipo: 'p',
      desc: 'Software Contábil',
      valor: 420,
      venc: '2026-11-16', // 4 days ahead
      pago: null,
      forn: 'Tech Fiscal',
    },
    {
      id: 'rec-far',
      tipo: 'r',
      desc: 'Honorários Dezembro',
      valor: 850,
      venc: '2026-12-20', // 40 days ahead
      pago: null,
      cli: 'modelo-c1',
    },
  ];
  base.taxReminders = [
    {
      id: 'tr-das',
      cli: 'modelo-c1',
      codigo: 'DAS',
      nome: 'Simples Nacional',
      diaVencimento: 20, // 10 days ahead
      antecedenciaDias: 3,
      ativo: true,
    },
  ];

  const narrowConfig = normalizeAlertRemindersConfig({
    taxDaysBefore: 2,
    taxToleranceDays: 0,
    receivableDaysBefore: 3,
    payableDaysBefore: 2,
    sendOverdueFollowup: false,
  });
  const narrow = buildUpcomingAlertCandidates(base, narrowConfig, today);
  assert.equal(narrow.length, 0);

  const wideConfig = normalizeAlertRemindersConfig({
    taxDaysBefore: 10,
    taxToleranceDays: 2,
    receivableDaysBefore: 7,
    payableDaysBefore: 5,
    sendOverdueFollowup: true,
  });
  const wide = buildUpcomingAlertCandidates(base, wideConfig, today);
  assert.equal(wide.some((c) => c.id === 'ledger-rec-soon' && c.category === 'contas_receber'), true);
  assert.equal(wide.some((c) => c.id === 'ledger-pay-soon' && c.category === 'contas_pagar'), true);
  assert.equal(wide.some((c) => c.category === 'impostos' && c.referenceCode.includes('DAS')), true);
  assert.equal(wide.some((c) => c.id === 'ledger-rec-far'), false);
});

test('mergeClientNotificationHistory combines direct notifications and monthly summaries sorted newest first', () => {
  const base = createSeededState();
  base.notificationHistory = [
    {
      id: 'n-1',
      sentAtIso: '2026-11-20T12:00:00.000Z',
      clientId: 'modelo-c1',
      clientName: 'Empresa Modelo Ltda',
      recipientContact: 'contato@empresamodelo.com.br',
      category: 'impostos',
      channel: 'email',
      subject: 'Aviso DAS',
      summary: 'Vence em breve',
      status: 'enviado',
    },
  ];
  base.config.monthlyPendingEmail = {
    enabled: true,
    dayOfMonth: 5,
    history: [
      {
        id: 'm-1',
        competencia: '2026-11',
        sentAtIso: '2026-11-21T09:00:00.000Z',
        clientId: 'modelo-c1',
        clientName: 'Empresa Modelo Ltda',
        recipientEmail: 'contato@empresamodelo.com.br',
        receivablesCount: 2,
        receivablesTotal: 1300,
        pendingDocsCount: 1,
        status: 'enviado',
      },
    ],
  };

  const merged = mergeClientNotificationHistory(base);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'monthly-m-1');
  assert.equal(merged[0].category, 'resumo_mensal');
  assert.equal(merged[1].id, 'n-1');

  const onlyTaxes = filterNotificationHistory(merged, { category: 'impostos' });
  assert.equal(onlyTaxes.length, 1);
  assert.equal(onlyTaxes[0].id, 'n-1');

  const stats = computeNotificationHistoryStats(merged);
  assert.equal(stats.total, 2);
  assert.equal(stats.sent, 2);
  assert.equal(stats.deliveryRate, 100);
});

test('buildAlertReminderEmailContent escapes HTML and buildWhatsAppReminderLink formats BR phone', () => {
  const email = buildAlertReminderEmailContent(
    {
      id: 'x',
      category: 'impostos',
      clientId: 'c1',
      clientName: 'Empresa <script>alert(1)</script>',
      portalEnabled: true,
      title: 'DAS 11/2026',
      referenceCode: 'DAS 2026-11',
      dueDate: '2026-11-20',
      daysUntilDue: 3,
      amount: 350.5,
      urgency: 'proximo',
      suggestedMessage: 'Mensagem de teste <tag>',
    },
    DEFAULT_PROVIDER,
  );
  assert.equal(email.htmlBody.includes('<script>'), false);
  assert.equal(email.htmlBody.includes('&lt;tag&gt;'), true);
  assert.match(email.subject, /DAS 11\/2026/);

  const wa = buildWhatsAppReminderLink('(68) 99957-0092', 'Olá teste');
  assert.equal(wa, 'https://wa.me/5568999570092?text=Ol%C3%A1%20teste');
  assert.equal(buildWhatsAppReminderLink('123', 'Oi'), null);
});

test('buildNotificationHistoryCsv includes UTF-8 BOM and normalizeAppState preserves alertReminders', () => {
  const csv = buildNotificationHistoryCsv([
    {
      id: 'csv-1',
      sentAtIso: '2026-11-22T10:00:00.000Z',
      clientId: 'c1',
      clientName: 'Alpha; Ltda',
      recipientContact: 'a@b.com',
      category: 'contas_receber',
      channel: 'email',
      subject: 'Cobrança',
      summary: 'Resumo',
      dueDate: '2026-11-25',
      amount: 500,
      status: 'enviado',
    },
  ]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes('"Alpha; Ltda"'), true);

  const raw = createSeededState();
  raw.config.alertReminders = {
    ...DEFAULT_ALERT_REMINDERS_CONFIG,
    taxDaysBefore: 12,
    receivableDaysBefore: 9,
    payableDaysBefore: 6,
    customScheduleDays: [15, 7, 1],
  };
  const normalized = normalizeAppState(raw);
  assert.equal(normalized.config.alertReminders?.taxDaysBefore, 12);
  assert.equal(normalized.config.alertReminders?.receivableDaysBefore, 9);
  assert.deepEqual(normalized.config.alertReminders?.customScheduleDays, [15, 7, 1]);
  assert.equal(Array.isArray(normalized.notificationHistory), true);
  assert.equal((normalized.notificationHistory?.length || 0) >= 3, true);
});
