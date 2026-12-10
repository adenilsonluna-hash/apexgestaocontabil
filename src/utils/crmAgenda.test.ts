import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIso,
  buildMonthCalendarGrid,
  buildUnifiedCalendarEvents,
  computeEasterSundayIso,
  createSeededCrmAppointments,
  detectConversationSchedulingSuggestions,
  generateIcsCalendarFile,
  getBrazilianNationalHolidays,
  getHolidayForDate,
  getHolidaysForYearMonth,
  isSundayIso,
  normalizeCrmAppointments,
  shiftYearMonth,
} from './crmAgenda';
import { normalizeCrmApexState } from './crmApexEngine';

test('shiftYearMonth and addDaysToIso handle month and year boundaries accurately', () => {
  assert.equal(shiftYearMonth('2026-12', 1), '2027-01');
  assert.equal(shiftYearMonth('2026-01', -1), '2025-12');
  assert.equal(addDaysToIso('2026-05-31', 1), '2026-06-01');
});

test('normalizeCrmAppointments defaults to clean empty agenda and filters legacy seeded placeholders while preserving user entries', () => {
  const base = normalizeCrmApexState(undefined);
  assert.deepEqual(
    normalizeCrmAppointments(undefined, base.contacts, base.conversations, '2026-12-03'),
    [],
  );

  const seeded = createSeededCrmAppointments(base.contacts, base.conversations, '2026-12-03');
  const userEntry = {
    ...seeded[0],
    id: 'appt-user-1',
    title: 'Reunião com cliente real',
  };

  const normalized = normalizeCrmAppointments(
    [...seeded, userEntry],
    base.contacts,
    base.conversations,
    '2026-12-03',
  );
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].id, 'appt-user-1');
  assert.equal(normalized[0].title, 'Reunião com cliente real');
});

test('Brazilian holiday engine accurately computes fixed and Easter-based movable holidays across years', () => {
  // Known Easter Sunday dates: 2025-04-20, 2026-04-05, 2027-03-28
  assert.equal(computeEasterSundayIso(2025), '2025-04-20');
  assert.equal(computeEasterSundayIso(2026), '2026-04-05');
  assert.equal(computeEasterSundayIso(2027), '2027-03-28');

  const h2026 = getBrazilianNationalHolidays(2026);
  const byDate = new Map(h2026.map((h) => [h.dateIso, h]));

  assert.equal(byDate.get('2026-01-01')?.name, 'Confraternização Universal');
  assert.equal(byDate.get('2026-02-17')?.name, 'Carnaval');
  assert.equal(byDate.get('2026-04-03')?.name, 'Sexta-Feira Santa');
  assert.equal(byDate.get('2026-04-05')?.name, 'Páscoa');
  assert.equal(byDate.get('2026-04-21')?.name, 'Tiradentes');
  assert.equal(byDate.get('2026-05-01')?.name, 'Dia do Trabalho');
  assert.equal(byDate.get('2026-06-04')?.name, 'Corpus Christi');
  assert.equal(byDate.get('2026-09-07')?.name, 'Independência do Brasil');
  assert.equal(byDate.get('2026-10-12')?.name, 'Nossa Senhora Aparecida');
  assert.equal(byDate.get('2026-11-02')?.name, 'Finados');
  assert.equal(byDate.get('2026-11-15')?.name, 'Proclamação da República');
  assert.equal(byDate.get('2026-11-20')?.name, 'Dia da Consciência Negra');
  assert.equal(byDate.get('2026-12-25')?.name, 'Natal');

  assert.equal(getHolidaysForYearMonth('2026-12').length, 1);
  assert.equal(getHolidayForDate('2026-12-25')?.name, 'Natal');
  assert.equal(isSundayIso('2026-12-06'), true);
  assert.equal(isSundayIso('2026-12-07'), false);
});

test('buildMonthCalendarGrid marks Sundays and holidays cleanly without injecting extraneous events', () => {
  const grid = buildMonthCalendarGrid('2026-12', [], '2026-12-03');
  assert.equal(grid.length, 42);

  // Every 7th cell starting at index 0 is Sunday
  for (let i = 0; i < 42; i += 1) {
    assert.equal(grid[i].isSunday, i % 7 === 0);
    assert.equal(grid[i].events.length, 0);
  }

  const christmas = grid.find((c) => c.dateIso === '2026-12-25');
  assert.equal(christmas?.holiday?.name, 'Natal');
  assert.equal(christmas?.holiday?.kind, 'nacional');

  // Adjacent month cell 2027-01-01 inside Dec 2026 grid also resolves its holiday accurately
  const newYear = grid.find((c) => c.dateIso === '2027-01-01');
  assert.equal(newYear?.holiday?.name, 'Confraternização Universal');
});

test('detectConversationSchedulingSuggestions extracts scheduling cues from open chats not yet scheduled', () => {
  const base = normalizeCrmApexState(undefined);
  const contact = base.contacts[0];
  const suggestions = detectConversationSchedulingSuggestions({
    contacts: [contact],
    conversations: [
      {
        id: 'conv-sug-1',
        contactId: contact.id,
        status: 'aberta',
        unreadCount: 1,
        lastMessageAtIso: '2026-06-10T10:00:00.000Z',
        assignedSector: 'Fiscal',
        messages: [
          {
            id: 'msg-1',
            conversationId: 'conv-sug-1',
            sender: 'cliente',
            senderName: contact.name,
            body: 'Podemos agendar uma reunião amanhã às 15h30 para ver o imposto?',
            createdAtIso: '2026-06-10T10:00:00.000Z',
          },
        ],
      },
    ],
    existingAppointments: [],
    refToday: '2026-06-10',
  });

  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].conversationId, 'conv-sug-1');
  assert.equal(suggestions[0].suggestedDateIso, '2026-06-11');
  assert.equal(suggestions[0].suggestedTime, '15:30');
  assert.equal(suggestions[0].sector, 'Fiscal');
});

test('buildUnifiedCalendarEvents still merges sources when requested and generateIcsCalendarFile outputs RFC 5545 VCALENDAR', () => {
  const base = normalizeCrmApexState(undefined);
  const seeded = createSeededCrmAppointments(base.contacts, base.conversations, '2026-06-10');
  const userAppts = seeded.map((a, idx) => ({ ...a, id: `user-appt-${idx + 1}` }));
  const crmState = {
    ...base,
    appointments: userAppts,
  };

  const events = buildUnifiedCalendarEvents({
    yearMonth: '2026-06',
    todayIso: '2026-06-10',
    crmState,
    appState: {
      completedAgendaKeys: [],
      c: [],
      l: [
        {
          id: 'fin-1',
          tipo: 'r',
          desc: 'Honorários Alfa',
          valor: 1500,
          venc: '2026-06-10',
          pago: null,
          categoria: 'Honorários',
        },
      ],
      recurringTasks: [
        {
          id: 'rt-1',
          cli: '',
          titulo: 'Fechamento de Folha',
          categoria: 'folha',
          frequencia: 'mensal',
          diaVencimento: 25,
          antecedenciaDias: 3,
          ativo: true,
          concluidos: [],
          criadoEm: '2026-06-01',
        },
      ],
    },
  });

  const sourcesPresent = new Set(events.map((e) => e.source));
  assert.ok(sourcesPresent.has('crm_atendimento'));
  assert.ok(sourcesPresent.has('agenda_tributaria'));

  userAppts[2].status = 'cancelado';
  const ics = generateIcsCalendarFile(userAppts);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('END:VCALENDAR'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.ok(ics.includes('DTSTART:20260610T143000'));
});
