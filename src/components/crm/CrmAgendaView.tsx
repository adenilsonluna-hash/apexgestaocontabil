import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  List,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { AppState } from '../../types/apex';
import type {
  CrmApexState,
  CrmAppointment,
  CrmAppointmentStatus,
} from '../../types/crmApex';
import {
  APPOINTMENT_STATUS_META,
  buildMonthCalendarGrid,
  formatDateShortPtBr,
  formatWeekdayPtBr,
  formatYearMonthPtBr,
  generateIcsCalendarFile,
  getBrazilianNationalHolidays,
  getHolidayForDate,
  getHolidaysForYearMonth,
  isSundayIso,
  normalizeCrmAppointments,
  shiftYearMonth,
} from '../../utils/crmAgenda';
import { todayIso, uid } from '../../utils/format';
import { formatBrPhone, detectPhoneKind } from '../../utils/brDocuments';
import { VoiceFormButton } from '../VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../../types/voiceForm';
import { buildClientEntityRecords } from '../../utils/voiceFormEngine';
import { useConfirmAction } from '../ConfirmDialogContext';

export interface CrmAgendaDraftSeed {
  contactId?: string;
  contactName?: string;
  contactPhone?: string;
  conversationId?: string;
  sector?: string;
  title?: string;
  description?: string;
  source?: 'manual' | 'conversa' | 'fluxo';
  sourceExcerpt?: string;
  dateIso?: string;
  startTime?: string;
}

interface CrmAgendaViewProps {
  crmState: CrmApexState;
  appState: AppState;
  actorName: string;
  initialDraft?: CrmAgendaDraftSeed | null;
  onConsumeInitialDraft?: () => void;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onUpdateAppState?: (updater: (prev: AppState) => AppState) => void;
  onOpenContactChat: (contactId: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

interface SimpleAgendaFormState {
  id: string | null;
  title: string;
  dateIso: string;
  startTime: string;
  clientName: string;
  clientPhone: string;
  notes: string;
  status: CrmAppointmentStatus;
  contactId: string;
  conversationId: string;
  source: 'manual' | 'conversa' | 'fluxo';
}

function buildEmptyForm(selectedDateIso: string): SimpleAgendaFormState {
  return {
    id: null,
    title: '',
    dateIso: selectedDateIso,
    startTime: '09:00',
    clientName: '',
    clientPhone: '',
    notes: '',
    status: 'agendado',
    contactId: '',
    conversationId: '',
    source: 'manual',
  };
}

export const CrmAgendaView: React.FC<CrmAgendaViewProps> = ({
  crmState,
  appState,
  actorName,
  initialDraft,
  onConsumeInitialDraft,
  onUpdateCrmState,
  onOpenContactChat,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const refToday = todayIso();
  const [activeTab, setActiveTab] = useState<'agenda' | 'calendario'>('agenda');
  const [yearMonth, setYearMonth] = useState<string>(refToday.slice(0, 7));
  const [selectedDateIso, setSelectedDateIso] = useState<string>(refToday);
  const [statusFilter, setStatusFilter] = useState<'todos' | 'abertos' | 'concluidos'>('todos');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [formError, setFormError] = useState('');
  const [form, setForm] = useState<SimpleAgendaFormState>(() =>
    buildEmptyForm(refToday),
  );

  const appointments = useMemo(
    () =>
      normalizeCrmAppointments(
        crmState.appointments,
        crmState.contacts || [],
        crmState.conversations || [],
        refToday,
      ),
    [crmState.appointments, crmState.contacts, crmState.conversations, refToday],
  );

  // Pre-fill form when arriving from a WhatsApp conversation
  useEffect(() => {
    if (!initialDraft) return;
    const targetDate = initialDraft.dateIso || refToday;
    setActiveTab('agenda');
    setSelectedDateIso(targetDate);
    setYearMonth(targetDate.slice(0, 7));
    setForm({
      id: null,
      title:
        initialDraft.title ||
        `Atendimento com ${initialDraft.contactName || 'cliente'}`,
      dateIso: targetDate,
      startTime: initialDraft.startTime || '10:00',
      clientName: initialDraft.contactName || '',
      clientPhone: initialDraft.contactPhone || '',
      notes:
        initialDraft.description ||
        (initialDraft.sourceExcerpt
          ? `Contexto da conversa: "${initialDraft.sourceExcerpt}"`
          : ''),
      status: 'agendado',
      contactId: initialDraft.contactId || '',
      conversationId: initialDraft.conversationId || '',
      source: initialDraft.source || 'conversa',
    });
    setFormError('');
    onConsumeInitialDraft?.();
  }, [initialDraft, refToday, onConsumeInitialDraft]);

  const agendaVoiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'agenda',
      moduleTitle: 'Agendamentos',
      operationLabel: form.id ? 'Edição de agendamento' : 'Novo agendamento',
      purpose: 'Agendar ou editar compromissos com assunto, cliente, telefone, data, horário e observações.',
      todayIso: refToday,
      fields: [
        {
          key: 'title',
          label: 'Assunto / Título do compromisso',
          type: 'text',
          required: true,
        },
        {
          key: 'clientName',
          label: 'Nome do cliente (campo livre)',
          type: 'text',
          required: true,
          description:
            'Preencha com o nome dito pelo usuário; se o cliente existir em entities.clients, aproveite também o telefone cadastrado quando não for informado na fala.',
        },
        {
          key: 'clientPhone',
          label: 'Telefone / WhatsApp do cliente',
          type: 'phone',
        },
        {
          key: 'dateIso',
          label: 'Data do agendamento',
          type: 'date',
          required: true,
        },
        {
          key: 'startTime',
          label: 'Horário (HH:MM)',
          type: 'time',
          required: true,
        },
        {
          key: 'notes',
          label: 'Observações',
          type: 'textarea',
        },
      ],
      currentValues: {
        title: form.title,
        clientName: form.clientName,
        clientPhone: form.clientPhone,
        dateIso: form.dateIso,
        startTime: form.startTime,
        notes: form.notes,
      },
      entities: {
        clients: buildClientEntityRecords(appState.c || []),
      },
      rules: [
        'O campo de cliente na Agenda é livre: preencha clientName mesmo que o cliente não esteja cadastrado.',
        'Se ele corresponder a um registro em entities.clients e o usuário não ditou telefone, use o telefone cadastrado.',
      ],
    }),
    [form, refToday, appState.c],
  );

  const handleApplyAgendaVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);
    setForm((prev) => {
      const next = { ...prev };
      if (applied.has('title')) next.title = String(v.title || '');
      if (applied.has('clientName')) next.clientName = String(v.clientName || '');
      if (applied.has('clientPhone')) {
        const tel = String(v.clientPhone || '');
        if (tel) {
          const pk = detectPhoneKind(tel);
          next.clientPhone = formatBrPhone(tel, pk);
        } else {
          next.clientPhone = '';
        }
      }
      if (applied.has('dateIso') && v.dateIso) {
        const iso = String(v.dateIso);
        next.dateIso = iso;
        setSelectedDateIso(iso);
        setYearMonth(iso.slice(0, 7));
      }
      if (applied.has('startTime') && v.startTime) {
        next.startTime = String(v.startTime);
      }
      if (applied.has('notes')) next.notes = String(v.notes || '');
      return next;
    });
    setFormError('');
  };

  // Pure calendar grid: ONLY Sundays & Brazilian holidays
  const monthCells = useMemo(
    () => buildMonthCalendarGrid(yearMonth, [], refToday),
    [yearMonth, refToday],
  );

  const displayedYear = Number(yearMonth.slice(0, 4)) || new Date().getFullYear();
  const monthHolidays = useMemo(() => getHolidaysForYearMonth(yearMonth), [yearMonth]);
  const yearHolidays = useMemo(
    () => getBrazilianNationalHolidays(displayedYear),
    [displayedYear],
  );

  const selectedDayHoliday = useMemo(
    () => getHolidayForDate(selectedDateIso),
    [selectedDateIso],
  );
  const selectedDayIsSunday = useMemo(
    () => isSundayIso(selectedDateIso),
    [selectedDateIso],
  );

  const monthAppointmentsAll = useMemo(
    () =>
      appointments.filter(
        (a) => a.dateIso.startsWith(yearMonth) && a.status !== 'cancelado',
      ),
    [appointments, yearMonth],
  );

  const monthAppointments = useMemo(() => {
    const q = searchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return monthAppointmentsAll
      .filter((a) => {
        if (statusFilter === 'abertos' && a.status === 'concluido') return false;
        if (statusFilter === 'concluidos' && a.status !== 'concluido') return false;
        if (!q) return true;
        const hay = `${a.title} ${a.contactName || ''} ${a.contactPhone || ''} ${a.description || ''}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        return hay.includes(q);
      })
      .sort(
        (a, b) =>
          a.dateIso.localeCompare(b.dateIso) ||
          a.startTime.localeCompare(b.startTime) ||
          a.title.localeCompare(b.title),
      );
  }, [monthAppointmentsAll, statusFilter, searchQuery]);

  const groupedAppointments = useMemo(() => {
    const map = new Map<string, CrmAppointment[]>();
    monthAppointments.forEach((appt) => {
      const list = map.get(appt.dateIso) || [];
      list.push(appt);
      map.set(appt.dateIso, list);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [monthAppointments]);

  const updateAppointments = (
    updater: (prev: CrmAppointment[]) => CrmAppointment[],
  ) => {
    onUpdateCrmState((prev) => {
      const current = normalizeCrmAppointments(
        prev.appointments,
        prev.contacts || [],
        prev.conversations || [],
        refToday,
      );
      return {
        ...prev,
        appointments: updater(current),
      };
    });
  };

  const handleResetForm = (dateIso = selectedDateIso) => {
    setForm(buildEmptyForm(dateIso));
    setFormError('');
  };

  const handleEditAppointment = (appt: CrmAppointment) => {
    setActiveTab('agenda');
    setSelectedDateIso(appt.dateIso);
    setYearMonth(appt.dateIso.slice(0, 7));
    setForm({
      id: appt.id,
      title: appt.title,
      dateIso: appt.dateIso,
      startTime: appt.startTime,
      clientName: appt.contactName === 'Compromisso Interno' ? '' : appt.contactName || '',
      clientPhone: appt.contactPhone || '',
      notes: appt.description || '',
      status: appt.status,
      contactId: appt.contactId || '',
      conversationId: appt.conversationId || '',
      source: appt.source,
    });
    setFormError('');
  };

  const handleSaveAppointment = (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!title) {
      setFormError('Informe o assunto ou compromisso.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dateIso)) {
      setFormError('Selecione uma data válida.');
      return;
    }

    const nowIso = new Date().toISOString();
    const saved: CrmAppointment = {
      id: form.id || `appt-${uid()}`,
      title,
      description: form.notes.trim(),
      type: 'atendimento',
      status: form.status,
      dateIso: form.dateIso,
      startTime: form.startTime || '09:00',
      durationMinutes: 30,
      contactId: form.contactId || undefined,
      contactName: form.clientName.trim() || 'Sem cliente informado',
      contactPhone: form.clientPhone.trim() || undefined,
      conversationId: form.conversationId || undefined,
      assignedTo: actorName || 'Equipe',
      source: form.source,
      syncWithSystemCalendar: true,
      reminderMinutesBefore: 30,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    updateAppointments((prev) => {
      const rest = prev.filter((a) => a.id !== saved.id);
      return [...rest, saved].sort(
        (a, b) => a.dateIso.localeCompare(b.dateIso) || a.startTime.localeCompare(b.startTime),
      );
    });

    setSelectedDateIso(saved.dateIso);
    setYearMonth(saved.dateIso.slice(0, 7));
    setForm(buildEmptyForm(saved.dateIso));
    setFormError('');
    onNotify(
      form.id
        ? `Agendamento "${saved.title}" atualizado.`
        : `Agendamento "${saved.title}" salvo para ${formatDateShortPtBr(saved.dateIso)} às ${saved.startTime}.`,
      true,
    );
  };

  const handleSetAppointmentStatus = (
    apptId: string,
    status: CrmAppointmentStatus,
  ) => {
    updateAppointments((prev) =>
      prev.map((a) =>
        a.id === apptId
          ? { ...a, status, updatedAtIso: new Date().toISOString() }
          : a,
      ),
    );
    onNotify(`Status atualizado para "${APPOINTMENT_STATUS_META[status].label}".`, true);
  };

  const handleDeleteAppointment = async (appt: CrmAppointment) => {
    const ok = await confirmDelete({
      entityLabel: 'agendamento',
      itemName: `${appt.title} (${formatDateShortPtBr(appt.dateIso)} às ${appt.startTime})`,
    });
    if (!ok) return;
    updateAppointments((prev) => prev.filter((a) => a.id !== appt.id));
    if (form.id === appt.id) {
      handleResetForm(selectedDateIso);
    }
    onNotify(`Agendamento "${appt.title}" removido.`, true);
  };

  const handleExportIcs = () => {
    const activeList = appointments.filter((a) => a.status !== 'cancelado');
    if (activeList.length === 0) {
      onNotify('Adicione pelo menos um agendamento antes de exportar.');
      return;
    }
    const ics = generateIcsCalendarFile(activeList);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `agendamentos-${yearMonth}.ics`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onNotify(`Arquivo .ics exportado com ${activeList.length} agendamento(s).`, true);
  };

  const handleScheduleDateFromCalendar = (dateIso: string) => {
    setSelectedDateIso(dateIso);
    setYearMonth(dateIso.slice(0, 7));
    setForm(buildEmptyForm(dateIso));
    setFormError('');
    setActiveTab('agenda');
  };

  const openCount = monthAppointmentsAll.filter((a) => a.status !== 'concluido').length;
  const doneCount = monthAppointmentsAll.filter((a) => a.status === 'concluido').length;

  return (
    <div className="space-y-4" data-testid="crm-agenda-view">
      {/* Top Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                Agendamentos
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Agenda simples para preencher compromissos e calendário marcado apenas com domingos e feriados.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Switcher: Agenda vs Calendário */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5">
              <button
                type="button"
                data-testid="agenda-mode-agenda"
                onClick={() => setActiveTab('agenda')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeTab === 'agenda'
                    ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>Agenda</span>
                {monthAppointmentsAll.length > 0 && (
                  <span className="font-mono-num tabular-nums opacity-85">
                    ({monthAppointmentsAll.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                data-testid="agenda-mode-calendario"
                onClick={() => setActiveTab('calendario')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeTab === 'calendario'
                    ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                <span>Calendário</span>
              </button>
            </div>

            {/* Month navigator */}
            <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5">
              <button
                type="button"
                onClick={() => setYearMonth((ym) => shiftYearMonth(ym, -1))}
                aria-label="Mês anterior"
                data-testid="agenda-prev-month-btn"
                className="rounded-md p-1.5 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span
                data-testid="agenda-month-label"
                className="px-2.5 text-xs font-extrabold text-slate-900 dark:text-slate-100 min-w-[118px] text-center whitespace-nowrap"
              >
                {formatYearMonthPtBr(yearMonth)}
              </span>
              <button
                type="button"
                onClick={() => setYearMonth((ym) => shiftYearMonth(ym, 1))}
                aria-label="Próximo mês"
                data-testid="agenda-next-month-btn"
                className="rounded-md p-1.5 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setYearMonth(refToday.slice(0, 7));
                setSelectedDateIso(refToday);
              }}
              data-testid="agenda-today-btn"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              Hoje
            </button>

            <button
              type="button"
              onClick={handleExportIcs}
              data-testid="agenda-export-ics-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Exportar .ics</span>
            </button>
          </div>
        </div>
      </div>

      {/* TAB 1: AGENDA SIMPLES E LIMPA */}
      {activeTab === 'agenda' && (
        <div
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
          data-testid="agenda-clean-view"
        >
          {/* Left 7 cols: Clean Agenda List */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Agendamentos de {formatYearMonthPtBr(yearMonth)}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {monthAppointmentsAll.length === 0
                    ? 'Agenda limpa e pronta para preenchimento.'
                    : `${openCount} em aberto · ${doneCount} concluído(s)`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5 text-[11px] font-bold">
                  {(
                    [
                      ['todos', 'Todos'],
                      ['abertos', 'Em aberto'],
                      ['concluidos', 'Concluídos'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setStatusFilter(key)}
                      className={`rounded-md px-2 py-1 transition cursor-pointer whitespace-nowrap ${
                        statusFilter === key
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative w-44 sm:w-52">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    data-testid="agenda-search-input"
                    placeholder="Buscar nome, telefone..."
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-7 py-1 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpar busca"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div
              className="divide-y divide-slate-200 dark:divide-slate-800"
              data-testid="agenda-list-view"
            >
              {groupedAppointments.length === 0 ? (
                <div
                  className="px-6 py-14 text-center space-y-2.5"
                  data-testid="agenda-empty-state"
                >
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-500 dark:text-slate-400">
                    <CalendarDays className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    Nenhum agendamento em {formatYearMonthPtBr(yearMonth)}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto leading-relaxed">
                    Preencha o formulário ao lado com assunto, data, horário, nome e telefone do cliente.
                  </p>
                </div>
              ) : (
                groupedAppointments.map(([dateIso, items]) => {
                  const holiday = getHolidayForDate(dateIso);
                  const sunday = isSundayIso(dateIso);
                  return (
                    <div key={dateIso} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold font-mono-num text-slate-900 dark:text-slate-100">
                            {formatDateShortPtBr(dateIso)}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              sunday
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {formatWeekdayPtBr(dateIso)}
                          </span>
                          {dateIso === refToday && (
                            <span className="text-[11px] font-extrabold text-teal-700 dark:text-teal-400">
                              · Hoje
                            </span>
                          )}
                          {holiday && (
                            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                              · {holiday.name}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          {items.length} agendamento(s)
                        </span>
                      </div>

                      <div className="space-y-2">
                        {items.map((appt) => {
                          const statusMeta = APPOINTMENT_STATUS_META[appt.status];
                          const showClient =
                            appt.contactName &&
                            appt.contactName !== 'Sem cliente informado' &&
                            appt.contactName !== 'Compromisso Interno';

                          return (
                            <div
                              key={appt.id}
                              data-testid={`agenda-item-${appt.id}`}
                              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3 space-y-2"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                    <span className="inline-flex items-center gap-1 font-mono-num font-extrabold text-teal-700 dark:text-teal-400">
                                      <Clock className="h-3 w-3" />
                                      {appt.startTime}
                                    </span>
                                    <span className="text-slate-300 dark:text-slate-700">·</span>
                                    <span className={`font-bold ${statusMeta.toneClass}`}>
                                      {statusMeta.label}
                                    </span>
                                  </div>

                                  <div
                                    className={`text-sm font-extrabold text-slate-900 dark:text-slate-100 ${
                                      appt.status === 'concluido' ? 'line-through opacity-70' : ''
                                    }`}
                                  >
                                    {appt.title}
                                  </div>

                                  {(showClient || appt.contactPhone) && (
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
                                      {showClient && (
                                        <span className="inline-flex items-center gap-1.5 font-semibold">
                                          <User className="h-3.5 w-3.5 text-slate-400" />
                                          {appt.contactName}
                                        </span>
                                      )}
                                      {appt.contactPhone && (
                                        <span className="inline-flex items-center gap-1.5 font-mono-num text-slate-600 dark:text-slate-400">
                                          <Phone className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                                          {appt.contactPhone}
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {appt.description && (
                                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                                      {appt.description}
                                    </p>
                                  )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleEditAppointment(appt)}
                                    aria-label="Editar agendamento"
                                    className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-1.5 text-slate-600 dark:text-slate-300 hover:border-teal-400 transition cursor-pointer"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAppointment(appt)}
                                    aria-label="Remover agendamento"
                                    className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-1.5 text-rose-600 dark:text-rose-400 hover:border-rose-400 transition cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                                {appt.status === 'agendado' && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetAppointmentStatus(appt.id, 'confirmado')}
                                    className="rounded-md border border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 dark:text-teal-300 hover:opacity-90 transition cursor-pointer"
                                  >
                                    Confirmar
                                  </button>
                                )}
                                {appt.status !== 'concluido' && (
                                  <button
                                    type="button"
                                    onClick={() => handleSetAppointmentStatus(appt.id, 'concluido')}
                                    className="rounded-md border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:opacity-90 transition cursor-pointer"
                                  >
                                    Concluir
                                  </button>
                                )}
                                {appt.contactId && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenContactChat(appt.contactId!)}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer"
                                  >
                                    <MessageSquare className="h-3 w-3" />
                                    <span>Abrir Conversa</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right 5 cols: Simple & Fast Free-Fill Form */}
          <form
            onSubmit={handleSaveAppointment}
            data-testid="agenda-appointment-form"
            className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {form.id ? 'Editar Agendamento' : 'Novo Agendamento'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Preencha os dados do cliente ou dite por voz.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <VoiceFormButton
                  context={agendaVoiceContext}
                  onApplyValues={handleApplyAgendaVoice}
                  sessionKey={form.id || 'novo-agendamento'}
                  compact
                  onNotify={onNotify}
                  exampleHint="Agende reunião de fechamento fiscal com Carlos Mendes, telefone 11 99887-6655, amanhã às 14 horas."
                />
                {form.id && (
                  <button
                    type="button"
                    onClick={() => handleResetForm(selectedDateIso)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </div>

            {formError && (
              <div className="rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {formError}
              </div>
            )}

            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Assunto / Compromisso *
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                data-testid="agenda-form-title"
                placeholder="Ex.: Reunião, atendimento, entrega de documentos..."
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Data *
                <input
                  type="date"
                  value={form.dateIso}
                  onChange={(e) => setForm((p) => ({ ...p, dateIso: e.target.value }))}
                  data-testid="agenda-form-date"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 font-mono-num text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>

              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Horário *
                <input
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm((p) => ({ ...p, startTime: e.target.value }))}
                  data-testid="agenda-form-time"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 font-mono-num text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Nome do Cliente
                <input
                  type="text"
                  value={form.clientName}
                  onChange={(e) => setForm((p) => ({ ...p, clientName: e.target.value }))}
                  data-testid="agenda-form-contact-name"
                  placeholder="Digite o nome do cliente"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
                />
              </label>

              <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Telefone / WhatsApp
                <input
                  type="tel"
                  value={form.clientPhone}
                  onChange={(e) => setForm((p) => ({ ...p, clientPhone: e.target.value }))}
                  data-testid="agenda-form-contact-phone"
                  placeholder="(00) 90000-0000"
                  className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 font-mono-num text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
                />
              </label>
            </div>

            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Observações
              <textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                data-testid="agenda-form-description"
                placeholder="Anotações rápidas (opcional)..."
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleResetForm(selectedDateIso)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Limpar
              </button>
              <button
                type="submit"
                data-testid="agenda-form-save-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40] px-4 py-2 text-xs font-extrabold hover:opacity-95 transition cursor-pointer"
              >
                {form.id ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                <span>{form.id ? 'Salvar Alterações' : 'Salvar Agendamento'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 2: CALENDÁRIO APENAS MARCADO COM DOMINGOS E FERIADOS */}
      {activeTab === 'calendario' && (
        <div
          className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
          data-testid="calendar-holidays-view"
        >
          {/* Left 8 cols: Pure Monthly Calendar (Sundays & Holidays ONLY) */}
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
            <div
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120]/70"
              data-testid="calendar-legend"
            >
              <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                {formatYearMonthPtBr(yearMonth)}
              </span>
              <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  <span>Domingo</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-500" />
                  <span>Feriado Nacional</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-indigo-500" />
                  <span>Ponto Facultativo</span>
                </span>
              </div>
            </div>

            <div data-testid="agenda-month-grid">
              <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]">
                {WEEKDAY_SHORT.map((day, idx) => (
                  <div
                    key={day}
                    className={`py-2 text-center text-[11px] font-extrabold uppercase tracking-wider ${
                      idx === 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {monthCells.map((cell) => {
                  const isSelected = cell.dateIso === selectedDateIso;
                  const isNationalHoliday = cell.holiday?.kind === 'nacional';
                  const isOptionalHoliday = cell.holiday?.kind === 'ponto_facultativo';

                  const cellBg = !cell.inCurrentMonth
                    ? 'bg-slate-50/50 dark:bg-[#0B1120]/40'
                    : isNationalHoliday
                      ? 'bg-amber-50/60 dark:bg-amber-500/[0.08]'
                      : cell.isSunday
                        ? 'bg-rose-50/55 dark:bg-rose-500/[0.06]'
                        : 'bg-white dark:bg-[#111A2E]';

                  const dayNumberColor = !cell.inCurrentMonth
                    ? 'text-slate-400 dark:text-slate-600'
                    : cell.isToday
                      ? 'bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40]'
                      : cell.isSunday || isNationalHoliday
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-800 dark:text-slate-200';

                  return (
                    <button
                      key={cell.dateIso}
                      type="button"
                      onClick={() => {
                        setSelectedDateIso(cell.dateIso);
                        if (!cell.inCurrentMonth) {
                          setYearMonth(cell.dateIso.slice(0, 7));
                        }
                      }}
                      data-testid={`agenda-day-cell-${cell.dateIso}`}
                      className={`min-h-[88px] p-2 text-left flex flex-col justify-between transition cursor-pointer ${cellBg} ${
                        isSelected
                          ? 'ring-2 ring-inset ring-teal-500 dark:ring-teal-400'
                          : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-md text-xs font-extrabold font-mono-num ${dayNumberColor}`}
                        >
                          {cell.dayNumber}
                        </span>
                        {cell.inCurrentMonth && cell.isSunday && !cell.holiday && (
                          <span className="text-[10px] font-bold text-rose-500 dark:text-rose-400">
                            Dom
                          </span>
                        )}
                      </div>

                      {cell.holiday && cell.inCurrentMonth && (
                        <div
                          className={`mt-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold leading-tight truncate border ${
                            isOptionalHoliday
                              ? 'bg-indigo-50/90 dark:bg-indigo-500/15 text-indigo-800 dark:text-indigo-200 border-indigo-200/80 dark:border-indigo-500/30'
                              : 'bg-amber-100/80 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-300/80 dark:border-amber-500/35'
                          }`}
                          title={cell.holiday.name}
                        >
                          {cell.holiday.name}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 4 cols: Selected Day + Holidays Reference */}
          <div className="lg:col-span-4 space-y-4">
            <div
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-3"
              data-testid="calendar-selected-day-card"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold font-mono-num text-slate-900 dark:text-slate-100">
                    {formatDateShortPtBr(selectedDateIso)}
                  </span>
                  {selectedDateIso === refToday && (
                    <span className="text-[11px] font-extrabold text-teal-700 dark:text-teal-400">
                      · Hoje
                    </span>
                  )}
                </div>
                <div
                  className={`text-xs font-semibold ${
                    selectedDayIsSunday
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {formatWeekdayPtBr(selectedDateIso)}
                </div>
              </div>

              {selectedDayHoliday ? (
                <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3 space-y-0.5">
                  <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                    {selectedDayHoliday.kind === 'nacional'
                      ? 'Feriado Nacional'
                      : 'Ponto Facultativo'}
                  </div>
                  <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                    {selectedDayHoliday.name}
                  </div>
                </div>
              ) : selectedDayIsSunday ? (
                <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  Domingo — descanso semanal.
                </div>
              ) : (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Dia útil sem feriado nacional.
                </div>
              )}

              <button
                type="button"
                data-testid="calendar-fill-day-btn"
                onClick={() => handleScheduleDateFromCalendar(selectedDateIso)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/15 px-3 py-2 text-xs font-extrabold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Agendar neste dia</span>
              </button>
            </div>

            <div
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-2.5"
              data-testid="calendar-month-holidays-card"
            >
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Feriados de {formatYearMonthPtBr(yearMonth)}
              </h4>
              {monthHolidays.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Nenhum feriado nacional neste mês.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {monthHolidays.map((h) => (
                    <button
                      key={`${h.dateIso}-${h.name}`}
                      type="button"
                      onClick={() => setSelectedDateIso(h.dateIso)}
                      className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] px-3 py-2 text-left hover:border-amber-400 transition cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                          {h.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatWeekdayPtBr(h.dateIso)} ·{' '}
                          {h.kind === 'nacional' ? 'Feriado Nacional' : 'Ponto Facultativo'}
                        </div>
                      </div>
                      <span className="text-xs font-extrabold font-mono-num text-amber-700 dark:text-amber-300 shrink-0">
                        {formatDateShortPtBr(h.dateIso).slice(0, 5)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-2.5"
              data-testid="calendar-year-holidays-card"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                  Feriados de {displayedYear}
                </h4>
                <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  {yearHolidays.length} datas
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70 pr-1">
                {yearHolidays.map((h) => (
                  <button
                    key={`${h.dateIso}-${h.name}`}
                    type="button"
                    onClick={() => {
                      setYearMonth(h.dateIso.slice(0, 7));
                      setSelectedDateIso(h.dateIso);
                    }}
                    className="w-full flex items-center justify-between gap-2 py-1.5 text-left hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer"
                  >
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 truncate">
                      {h.name}
                    </span>
                    <span className="text-[11px] font-mono-num font-bold text-slate-500 dark:text-slate-400 shrink-0">
                      {formatDateShortPtBr(h.dateIso).slice(0, 5)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
