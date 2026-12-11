import type { AppState } from '../types/apex.js';
import type {
  CrmApexState,
  CrmAppointment,
  CrmAppointmentStatus,
  CrmAppointmentType,
  CrmContact,
  CrmConversation,
} from '../types/crmApex.js';
import { buildMonthlyTaxAgenda } from './solutionsHub.js';
import { getTaskCycleDueDate } from './recurringTasks.js';
import { todayIso } from './format.js';

export type UnifiedCalendarSource =
  | 'crm_atendimento'
  | 'agenda_tributaria'
  | 'rotina_sistema'
  | 'vencimento_financeiro'
  | 'disparo_crm';

export interface UnifiedCalendarEvent {
  id: string;
  source: UnifiedCalendarSource;
  dateIso: string; // YYYY-MM-DD
  timeLabel?: string; // HH:mm
  title: string;
  subtitle?: string;
  statusLabel: string;
  completed: boolean;
  cancelled?: boolean;
  sector?: string;
  contactName?: string;
  contactPhone?: string;
  conversationId?: string;
  appointmentId?: string;
  taxAgendaKey?: string;
}

export interface ConversationScheduleSuggestion {
  id: string;
  conversationId: string;
  contactId: string;
  contactName: string;
  contactPhone: string;
  sector?: string;
  suggestedTitle: string;
  suggestedDateIso: string;
  suggestedTime: string;
  excerpt: string;
  matchedCue: string;
}

export interface BrazilianHoliday {
  dateIso: string; // YYYY-MM-DD
  name: string;
  kind: 'nacional' | 'ponto_facultativo';
}

export interface CalendarMonthCell {
  dateIso: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSunday: boolean;
  holiday: BrazilianHoliday | null;
  events: UnifiedCalendarEvent[];
}

export const APPOINTMENT_TYPE_META: Record<
  CrmAppointmentType,
  { label: string; shortLabel: string }
> = {
  atendimento: { label: 'Atendimento Agendado', shortLabel: 'Atendimento' },
  reuniao: { label: 'Reunião / Diagnóstico', shortLabel: 'Reunião' },
  retorno: { label: 'Retorno / Follow-up', shortLabel: 'Retorno' },
  demonstracao: { label: 'Apresentação de Proposta', shortLabel: 'Proposta' },
  entrega_documentos: { label: 'Entrega de Documentos', shortLabel: 'Documentos' },
};

export const APPOINTMENT_STATUS_META: Record<
  CrmAppointmentStatus,
  { label: string; toneClass: string }
> = {
  agendado: {
    label: 'Agendado',
    toneClass: 'text-sky-700 dark:text-sky-300',
  },
  confirmado: {
    label: 'Confirmado',
    toneClass: 'text-teal-700 dark:text-teal-300',
  },
  concluido: {
    label: 'Concluído',
    toneClass: 'text-emerald-700 dark:text-emerald-300',
  },
  cancelado: {
    label: 'Cancelado',
    toneClass: 'text-slate-500 dark:text-slate-400 line-through',
  },
};

export const CALENDAR_SOURCE_META: Record<
  UnifiedCalendarSource,
  { label: string; shortLabel: string; dotClass: string; rowAccentClass: string }
> = {
  crm_atendimento: {
    label: 'Atendimentos CRM',
    shortLabel: 'CRM',
    dotClass: 'bg-teal-600 dark:bg-teal-400',
    rowAccentClass:
      'bg-teal-50/90 dark:bg-teal-500/15 text-teal-900 dark:text-teal-200 border-teal-200/80 dark:border-teal-500/30',
  },
  agenda_tributaria: {
    label: 'Agenda Tributária',
    shortLabel: 'Fiscal',
    dotClass: 'bg-amber-600 dark:bg-amber-400',
    rowAccentClass:
      'bg-amber-50/90 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 border-amber-200/80 dark:border-amber-500/30',
  },
  rotina_sistema: {
    label: 'Rotinas do Escritório',
    shortLabel: 'Rotina',
    dotClass: 'bg-indigo-600 dark:bg-indigo-400',
    rowAccentClass:
      'bg-indigo-50/90 dark:bg-indigo-500/15 text-indigo-900 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-500/30',
  },
  vencimento_financeiro: {
    label: 'Vencimentos Financeiros',
    shortLabel: 'Financeiro',
    dotClass: 'bg-rose-600 dark:bg-rose-400',
    rowAccentClass:
      'bg-rose-50/90 dark:bg-rose-500/15 text-rose-900 dark:text-rose-200 border-rose-200/80 dark:border-rose-500/30',
  },
  disparo_crm: {
    label: 'Disparos Agendados',
    shortLabel: 'Disparo',
    dotClass: 'bg-sky-600 dark:bg-sky-400',
    rowAccentClass:
      'bg-sky-50/90 dark:bg-sky-500/15 text-sky-900 dark:text-sky-200 border-sky-200/80 dark:border-sky-500/30',
  },
};

export function addDaysToIso(baseIso: string, deltaDays: number): string {
  const parts = String(baseIso || '').slice(0, 10).split('-').map(Number);
  const d =
    parts.length === 3 && !parts.some(Number.isNaN)
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      : new Date();
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [yRaw, mRaw] = String(yearMonth || '').split('-').map(Number);
  const y = Number.isFinite(yRaw) && yRaw >= 2000 ? yRaw : new Date().getFullYear();
  const m = Number.isFinite(mRaw) && mRaw >= 1 && mRaw <= 12 ? mRaw : new Date().getMonth() + 1;
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatYearMonthPtBr(yearMonth: string): string {
  const [yRaw, mRaw] = String(yearMonth || '').split('-').map(Number);
  const months = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];
  const label = months[(mRaw || 1) - 1] || 'Janeiro';
  return `${label} ${yRaw || new Date().getFullYear()}`;
}

export function formatDateShortPtBr(dateIso: string): string {
  const parts = String(dateIso || '').slice(0, 10).split('-');
  if (parts.length !== 3) return dateIso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatWeekdayPtBr(dateIso: string): string {
  const parts = String(dateIso || '').slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const names = [
    'Domingo',
    'Segunda-feira',
    'Terça-feira',
    'Quarta-feira',
    'Quinta-feira',
    'Sexta-feira',
    'Sábado',
  ];
  return names[d.getUTCDay()] || '';
}

export function isSundayIso(dateIso: string): boolean {
  const parts = String(dateIso || '').slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return false;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay() === 0;
}

/**
 * Anonymous Gregorian algorithm (Meeus/Jones/Butcher) for Easter Sunday.
 */
export function computeEasterSundayIso(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getBrazilianNationalHolidays(year: number): BrazilianHoliday[] {
  const y = Number.isFinite(year) && year >= 1900 && year <= 2200 ? Math.trunc(year) : 2026;
  const easterIso = computeEasterSundayIso(y);

  const list: BrazilianHoliday[] = [
    { dateIso: `${y}-01-01`, name: 'Confraternização Universal', kind: 'nacional' },
    { dateIso: addDaysToIso(easterIso, -48), name: 'Carnaval', kind: 'ponto_facultativo' },
    { dateIso: addDaysToIso(easterIso, -47), name: 'Carnaval', kind: 'ponto_facultativo' },
    { dateIso: addDaysToIso(easterIso, -2), name: 'Sexta-Feira Santa', kind: 'nacional' },
    { dateIso: easterIso, name: 'Páscoa', kind: 'nacional' },
    { dateIso: `${y}-04-21`, name: 'Tiradentes', kind: 'nacional' },
    { dateIso: `${y}-05-01`, name: 'Dia do Trabalho', kind: 'nacional' },
    { dateIso: addDaysToIso(easterIso, 60), name: 'Corpus Christi', kind: 'ponto_facultativo' },
    { dateIso: `${y}-09-07`, name: 'Independência do Brasil', kind: 'nacional' },
    { dateIso: `${y}-10-12`, name: 'Nossa Senhora Aparecida', kind: 'nacional' },
    { dateIso: `${y}-11-02`, name: 'Finados', kind: 'nacional' },
    { dateIso: `${y}-11-15`, name: 'Proclamação da República', kind: 'nacional' },
    { dateIso: `${y}-11-20`, name: 'Dia da Consciência Negra', kind: 'nacional' },
    { dateIso: `${y}-12-25`, name: 'Natal', kind: 'nacional' },
  ];

  return list.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
}

export function getHolidaysForYearMonth(yearMonth: string): BrazilianHoliday[] {
  const year = Number(String(yearMonth || '').slice(0, 4));
  if (!Number.isFinite(year)) return [];
  return getBrazilianNationalHolidays(year).filter((h) => h.dateIso.startsWith(yearMonth));
}

export function getHolidayForDate(dateIso: string): BrazilianHoliday | null {
  const clean = String(dateIso || '').slice(0, 10);
  const year = Number(clean.slice(0, 4));
  if (!Number.isFinite(year) || clean.length !== 10) return null;
  return getBrazilianNationalHolidays(year).find((h) => h.dateIso === clean) || null;
}

export function createSeededCrmAppointments(
  contacts: CrmContact[],
  conversations: CrmConversation[],
  refToday = todayIso(),
): CrmAppointment[] {
  const nowIso = new Date().toISOString();
  const c0 = contacts[0];
  const c1 = contacts[1] || contacts[0];
  const c2 = contacts[2] || contacts[0];
  const conv0 = conversations.find((c) => c.contactId === c0?.id) || conversations[0];
  const conv1 = conversations.find((c) => c.contactId === c1?.id) || conversations[1];

  return [
    {
      id: 'appt-seed-1',
      title: 'Diagnóstico tributário e revisão de enquadramento',
      description:
        'Atendimento agendado a partir da conversa no WhatsApp para revisar planejamento do Simples Nacional.',
      type: 'reuniao',
      status: 'confirmado',
      dateIso: refToday,
      startTime: '14:30',
      durationMinutes: 45,
      contactId: c0?.id,
      contactName: c0?.name || 'Carlos Eduardo Mendes',
      contactPhone: c0?.phone || '(11) 98765-4321',
      conversationId: conv0?.id,
      sector: 'Fiscal',
      assignedTo: 'Equipe Fiscal',
      source: 'conversa',
      sourceExcerpt: 'Cliente solicitou conversa para revisar anexo do Simples Nacional e Fator R.',
      syncWithSystemCalendar: true,
      reminderMinutesBefore: 30,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
    {
      id: 'appt-seed-2',
      title: 'Retorno de proposta comercial e honorários',
      description:
        'Follow-up agendado para validar plano mensal e envio do contrato digital.',
      type: 'retorno',
      status: 'agendado',
      dateIso: addDaysToIso(refToday, 1),
      startTime: '10:00',
      durationMinutes: 30,
      contactId: c1?.id,
      contactName: c1?.name || 'Marina Oliveira',
      contactPhone: c1?.phone || '(11) 99123-7788',
      conversationId: conv1?.id,
      sector: 'Atendimento',
      assignedTo: 'Consultor Comercial',
      source: 'conversa',
      sourceExcerpt: 'Cliente pediu retorno amanhã às 10h para confirmar contratação.',
      syncWithSystemCalendar: true,
      reminderMinutesBefore: 15,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
    {
      id: 'appt-seed-3',
      title: 'Conferência de boletos e negociação de parcela',
      description: 'Atendimento agendado pelo setor Financeiro com conferência de extrato.',
      type: 'atendimento',
      status: 'agendado',
      dateIso: addDaysToIso(refToday, 3),
      startTime: '16:00',
      durationMinutes: 30,
      contactId: c2?.id,
      contactName: c2?.name || 'Rafael Costa',
      contactPhone: c2?.phone || '(11) 97654-3210',
      sector: 'Financeiro',
      assignedTo: 'Equipe Financeira',
      source: 'manual',
      syncWithSystemCalendar: true,
      reminderMinutesBefore: 30,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    },
  ];
}

const LEGACY_SEEDED_APPOINTMENT_IDS = new Set([
  'appt-seed-1',
  'appt-seed-2',
  'appt-seed-3',
]);

export function normalizeCrmAppointments(
  raw: CrmAppointment[] | undefined,
  _contacts: CrmContact[],
  _conversations: CrmConversation[],
  _refToday = todayIso(),
): CrmAppointment[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  const out: CrmAppointment[] = [];

  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    if (item.id && LEGACY_SEEDED_APPOINTMENT_IDS.has(String(item.id))) return;
    const title = String(item.title || '').trim();
    const dateIso = String(item.dateIso || '').slice(0, 10);
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return;
    const id = item.id && !seen.has(item.id) ? String(item.id) : `appt-${idx + 1}`;
    seen.add(id);

    const startTime = /^\d{2}:\d{2}$/.test(String(item.startTime || ''))
      ? String(item.startTime)
      : '09:00';

    const type: CrmAppointmentType =
      item.type === 'reuniao' ||
      item.type === 'retorno' ||
      item.type === 'demonstracao' ||
      item.type === 'entrega_documentos' ||
      item.type === 'atendimento'
        ? item.type
        : 'atendimento';

    const status: CrmAppointmentStatus =
      item.status === 'confirmado' ||
      item.status === 'concluido' ||
      item.status === 'cancelado' ||
      item.status === 'agendado'
        ? item.status
        : 'agendado';

    const source: CrmAppointment['source'] =
      item.source === 'conversa' || item.source === 'fluxo' ? item.source : 'manual';

    out.push({
      id,
      title,
      description: item.description ? String(item.description).trim() : '',
      type,
      status,
      dateIso,
      startTime,
      durationMinutes: Math.max(10, Math.min(480, Math.round(Number(item.durationMinutes) || 30))),
      contactId: item.contactId || undefined,
      contactName: String(item.contactName || 'Contato CRM').trim(),
      contactPhone: item.contactPhone ? String(item.contactPhone).trim() : undefined,
      conversationId: item.conversationId || undefined,
      dealId: item.dealId || undefined,
      sector: item.sector ? String(item.sector).trim() : undefined,
      assignedTo: String(item.assignedTo || 'Equipe CRM').trim(),
      source,
      sourceExcerpt: item.sourceExcerpt ? String(item.sourceExcerpt).trim() : undefined,
      syncWithSystemCalendar: item.syncWithSystemCalendar !== false,
      reminderMinutesBefore: Math.max(0, Math.min(1440, Number(item.reminderMinutesBefore) || 30)),
      createdAtIso: item.createdAtIso || nowIso,
      updatedAtIso: item.updatedAtIso || nowIso,
    });
  });

  return out.sort(
    (a, b) => a.dateIso.localeCompare(b.dateIso) || a.startTime.localeCompare(b.startTime),
  );
}

const SCHEDULING_CUES: Array<{ pattern: RegExp; cueLabel: string; defaultTitle: string }> = [
  {
    pattern: /\b(agendar|agendamento|marcar|horario|agenda)\b/i,
    cueLabel: 'Pedido de agendamento',
    defaultTitle: 'Atendimento agendado via WhatsApp',
  },
  {
    pattern: /\b(reuniao|reunião|chamada|videochamada|meet|diagnostico|diagnóstico)\b/i,
    cueLabel: 'Solicitação de reunião',
    defaultTitle: 'Reunião solicitada na conversa',
  },
  {
    pattern: /\b(amanha|amanhã|semana que vem|segunda|terca|terça|quarta|quinta|sexta|retorno)\b/i,
    cueLabel: 'Previsão de retorno',
    defaultTitle: 'Retorno combinado na conversa',
  },
];

function extractSuggestedTimeFromText(text: string): string {
  const m = text.match(/\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?\b/i);
  if (!m) return '10:00';
  const hh = String(Number(m[1])).padStart(2, '0');
  const mm = m[2] ? m[2] : '00';
  return `${hh}:${mm}`;
}

export function detectConversationSchedulingSuggestions(params: {
  conversations: CrmConversation[];
  contacts: CrmContact[];
  existingAppointments: CrmAppointment[];
  refToday?: string;
}): ConversationScheduleSuggestion[] {
  const { conversations, contacts, existingAppointments, refToday = todayIso() } = params;
  const contactById = new Map(contacts.map((c) => [c.id, c]));
  const scheduledConvIds = new Set(
    existingAppointments
      .filter((a) => a.status !== 'cancelado' && a.conversationId)
      .map((a) => a.conversationId!),
  );

  const suggestions: ConversationScheduleSuggestion[] = [];

  for (const conv of conversations) {
    if (conv.status === 'finalizada') continue;
    if (scheduledConvIds.has(conv.id)) continue;

    const contact = contactById.get(conv.contactId);
    if (!contact) continue;

    const recentMessages = [...(conv.messages || [])].reverse().slice(0, 6);
    for (const msg of recentMessages) {
      const normalized = String(msg.body || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const cue = SCHEDULING_CUES.find((c) => c.pattern.test(normalized));
      if (cue) {
        const isTomorrow = /\bamanha\b/i.test(normalized);
        suggestions.push({
          id: `sug-${conv.id}`,
          conversationId: conv.id,
          contactId: contact.id,
          contactName: contact.name,
          contactPhone: contact.phone,
          sector: conv.assignedSector,
          suggestedTitle: `${cue.defaultTitle} — ${contact.name}`,
          suggestedDateIso: addDaysToIso(refToday, isTomorrow ? 1 : 2),
          suggestedTime: extractSuggestedTimeFromText(msg.body),
          excerpt: msg.body.slice(0, 140),
          matchedCue: cue.cueLabel,
        });
        break;
      }
    }
  }

  return suggestions.slice(0, 6);
}

export function buildUnifiedCalendarEvents(params: {
  yearMonth: string; // YYYY-MM
  todayIso?: string;
  crmState: CrmApexState;
  appState?: Pick<AppState, 'recurringTasks' | 'l' | 'c' | 'completedAgendaKeys'>;
  enabledSources?: Partial<Record<UnifiedCalendarSource, boolean>>;
}): UnifiedCalendarEvent[] {
  const {
    yearMonth,
    todayIso: refToday = todayIso(),
    crmState,
    appState,
    enabledSources,
  } = params;

  const isSourceEnabled = (s: UnifiedCalendarSource) =>
    enabledSources?.[s] !== false;

  const events: UnifiedCalendarEvent[] = [];

  // 1. CRM Appointments
  if (isSourceEnabled('crm_atendimento')) {
    const appointments = normalizeCrmAppointments(
      crmState.appointments,
      crmState.contacts || [],
      crmState.conversations || [],
      refToday,
    );
    appointments.forEach((appt) => {
      if (!appt.dateIso.startsWith(yearMonth)) return;
      events.push({
        id: `ev-crm-${appt.id}`,
        source: 'crm_atendimento',
        dateIso: appt.dateIso,
        timeLabel: appt.startTime,
        title: appt.title,
        subtitle: [
          appt.contactName,
          appt.sector ? `Setor ${appt.sector}` : '',
          APPOINTMENT_TYPE_META[appt.type].shortLabel,
        ]
          .filter(Boolean)
          .join(' · '),
        statusLabel: APPOINTMENT_STATUS_META[appt.status].label,
        completed: appt.status === 'concluido',
        cancelled: appt.status === 'cancelado',
        sector: appt.sector,
        contactName: appt.contactName,
        contactPhone: appt.contactPhone,
        conversationId: appt.conversationId,
        appointmentId: appt.id,
      });
    });
  }

  // 2. System Tax Agenda (Agenda Tributária do sistema)
  if (isSourceEnabled('agenda_tributaria')) {
    const completedSet = new Set(appState?.completedAgendaKeys || []);
    const taxItems = buildMonthlyTaxAgenda({
      yearMonth,
      todayIso: refToday,
    });
    taxItems.forEach((item) => {
      const agendaKey = `${yearMonth}:${item.id}`;
      const done = completedSet.has(agendaKey);
      events.push({
        id: `ev-tax-${item.id}`,
        source: 'agenda_tributaria',
        dateIso: item.dueIso,
        title: `${item.sigla} — ${item.titulo}`,
        subtitle: `${item.area} · ${item.orgao}`,
        statusLabel: done
          ? 'Concluída'
          : item.status === 'vencida'
            ? 'Vencida'
            : item.status === 'hoje'
              ? 'Vence hoje'
              : 'Programada',
        completed: done,
        sector: item.area,
        taxAgendaKey: agendaKey,
      });
    });
  }

  // 3. System Recurring Tasks (Rotinas Recorrentes)
  if (isSourceEnabled('rotina_sistema') && appState?.recurringTasks) {
    const clientMap = new Map((appState.c || []).map((c) => [c.id, c.nome]));
    const refForMonth = `${yearMonth}-15`;
    appState.recurringTasks.forEach((task) => {
      if (!task.ativo) return;
      const due = getTaskCycleDueDate(task, refForMonth);
      if (!due.startsWith(yearMonth)) return;
      const clientName = task.cli ? clientMap.get(task.cli) : 'Escritório';
      events.push({
        id: `ev-task-${task.id}`,
        source: 'rotina_sistema',
        dateIso: due,
        title: task.titulo,
        subtitle: [clientName, task.responsavel ? `Resp.: ${task.responsavel}` : '']
          .filter(Boolean)
          .join(' · '),
        statusLabel: 'Rotina ativa',
        completed: false,
        sector: task.categoria,
      });
    });
  }

  // 4. Financial Due Dates (Contas a Receber / Pagar abertas do mês)
  if (isSourceEnabled('vencimento_financeiro') && appState?.l) {
    const clientMap = new Map((appState.c || []).map((c) => [c.id, c.nome]));
    appState.l.forEach((entry) => {
      if (entry.pago) return;
      const due = String(entry.venc || '').slice(0, 10);
      if (!due.startsWith(yearMonth)) return;
      const isRec = entry.tipo === 'r';
      const clientLabel = entry.cli ? clientMap.get(entry.cli) : entry.forn || '';
      const valFormatted = Number(entry.valor || 0).toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
      });
      events.push({
        id: `ev-fin-${entry.id}`,
        source: 'vencimento_financeiro',
        dateIso: due,
        title: `${isRec ? 'Receber' : 'Pagar'}: ${entry.desc}`,
        subtitle: [clientLabel, valFormatted].filter(Boolean).join(' · '),
        statusLabel: isRec ? 'A receber' : 'A pagar',
        completed: false,
        sector: 'Financeiro',
      });
    });
  }

  // 5. CRM Scheduled Broadcasts (Disparos Agendados)
  if (isSourceEnabled('disparo_crm')) {
    (crmState.scheduledBroadcasts || []).forEach((b) => {
      if (b.status === 'cancelado') return;
      const dateIso = String(b.scheduledForIso || '').slice(0, 10);
      if (!dateIso.startsWith(yearMonth)) return;
      const timeLabel = String(b.scheduledForIso || '').slice(11, 16) || '09:00';
      events.push({
        id: `ev-bcast-${b.id}`,
        source: 'disparo_crm',
        dateIso,
        timeLabel,
        title: `Disparo: ${b.title}`,
        subtitle: `${b.totalRecipients || 0} contato(s)${b.empresaNome ? ` · ${b.empresaNome}` : ''}`,
        statusLabel: b.status === 'concluido' ? 'Enviado' : 'Agendado',
        completed: b.status === 'concluido',
      });
    });
  }

  return events.sort(
    (a, b) =>
      a.dateIso.localeCompare(b.dateIso) ||
      (a.timeLabel || '23:59').localeCompare(b.timeLabel || '23:59') ||
      a.title.localeCompare(b.title),
  );
}

export function buildMonthCalendarGrid(
  yearMonth: string,
  events: UnifiedCalendarEvent[],
  refToday = todayIso(),
): CalendarMonthCell[] {
  const [yRaw, mRaw] = String(yearMonth || '').split('-').map(Number);
  const year = yRaw >= 2000 && yRaw <= 2100 ? yRaw : Number(refToday.slice(0, 4)) || 2026;
  const month = mRaw >= 1 && mRaw <= 12 ? mRaw : Number(refToday.slice(5, 7)) || 1;

  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const startWeekday = firstDay.getUTCDay(); // 0 = Sunday
  const gridStart = new Date(Date.UTC(year, month - 1, 1 - startWeekday));

  const eventsByDate = new Map<string, UnifiedCalendarEvent[]>();
  events.forEach((ev) => {
    const arr = eventsByDate.get(ev.dateIso) || [];
    arr.push(ev);
    eventsByDate.set(ev.dateIso, arr);
  });

  const holidayMap = new Map<string, BrazilianHoliday>();
  [year - 1, year, year + 1].forEach((y) => {
    getBrazilianNationalHolidays(y).forEach((h) => {
      holidayMap.set(h.dateIso, h);
    });
  });

  const cells: CalendarMonthCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart.getTime() + i * 24 * 60 * 60 * 1000);
    const dateIso = d.toISOString().slice(0, 10);
    const inCurrentMonth = d.getUTCFullYear() === year && d.getUTCMonth() === month - 1;
    cells.push({
      dateIso,
      dayNumber: d.getUTCDate(),
      inCurrentMonth,
      isToday: dateIso === refToday,
      isSunday: d.getUTCDay() === 0,
      holiday: holidayMap.get(dateIso) || null,
      events: eventsByDate.get(dateIso) || [],
    });
  }

  return cells;
}

function escapeIcsText(text: string): string {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function generateIcsCalendarFile(appointments: CrmAppointment[]): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//APEX Gestao Contabil//CRM Agenda//PT-BR',
    'CALSCALE:GREGORIAN',
  ];

  appointments
    .filter((a) => a.status !== 'cancelado')
    .forEach((a) => {
      const [y, m, d] = a.dateIso.split('-').map(Number);
      const [hh, mm] = a.startTime.split(':').map(Number);
      const start = new Date(Date.UTC(y, (m || 1) - 1, d || 1, hh || 9, mm || 0, 0));
      const end = new Date(start.getTime() + (a.durationMinutes || 30) * 60 * 1000);
      const fmt = (dt: Date) =>
        `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(dt.getUTCDate()).padStart(2, '0')}T${String(dt.getUTCHours()).padStart(2, '0')}${String(dt.getUTCMinutes()).padStart(2, '0')}00`;

      const descParts = [
        `Contato: ${a.contactName}${a.contactPhone ? ` (${a.contactPhone})` : ''}`,
        a.sector ? `Setor: ${a.sector}` : '',
        `Responsável: ${a.assignedTo}`,
        a.description || '',
      ].filter(Boolean);

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${a.id}@apex-crm.local`);
      lines.push(`DTSTART:${fmt(start)}`);
      lines.push(`DTEND:${fmt(end)}`);
      lines.push(`SUMMARY:${escapeIcsText(a.title)}`);
      lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
      lines.push('END:VEVENT');
    });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
