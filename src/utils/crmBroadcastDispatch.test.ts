import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDispatchedContactsRegistry,
  buildInstantBroadcastTitle,
  clearDispatchedRecordForPhone,
  filterBroadcastPickerContacts,
  filterImportedContacts,
  filterRecipientsByResendPolicy,
  getContactDispatchRecord,
  parseQuickImportedBroadcastContacts,
  partitionBroadcastsByMode,
  recordBroadcastDispatchResults,
} from './crmBroadcastDispatch';
import { resolveBroadcastRecipients } from './crmScheduledBroadcasts';
import type { CrmContact, CrmScheduledBroadcast } from '../types/crmApex';

const SAMPLE_CONTACTS: CrmContact[] = [
  {
    id: 'ct-1',
    name: 'Marina Vasconcelos',
    company: 'TechNova',
    phone: '+55 (11) 99142-8830',
    email: 'marina@technova.com.br',
    avatarInitials: 'MV',
    avatarTone: '#10B981',
    notes: '',
    createdAtIso: '2026-12-01T10:00:00Z',
    source: 'manual',
  },
  {
    id: 'ct-imp-1',
    name: 'Bruno Carvalho',
    company: 'Carvalho Engenharia',
    phone: '+55 (11) 98210-4455',
    email: '',
    avatarInitials: 'BC',
    avatarTone: '#0D9488',
    notes: '',
    createdAtIso: '2026-12-01T10:00:00Z',
    source: 'csv',
  },
  {
    id: 'ct-imp-2',
    name: 'Juliana Prado',
    company: 'Studio Prado',
    phone: '+55 (21) 99322-7788',
    email: '',
    avatarInitials: 'JP',
    avatarTone: '#0284C7',
    notes: '',
    createdAtIso: '2026-12-01T10:00:00Z',
    source: 'google',
  },
];

test('filterImportedContacts and resolveBroadcastRecipients support lista_importada with individual selection', () => {
  const importedAll = filterImportedContacts(SAMPLE_CONTACTS, 'todos_importados');
  assert.equal(importedAll.length, 2);

  const importedCsv = filterImportedContacts(SAMPLE_CONTACTS, 'csv');
  assert.equal(importedCsv.length, 1);
  assert.equal(importedCsv[0].id, 'ct-imp-1');

  const resolvedAllImported = resolveBroadcastRecipients(
    {
      audienceType: 'lista_importada',
      targetContactIds: [],
      importedSourceFilter: 'todos_importados',
    },
    { contacts: SAMPLE_CONTACTS, deals: [] },
  );
  assert.equal(resolvedAllImported.length, 2);

  const resolvedPickedOnly = resolveBroadcastRecipients(
    {
      audienceType: 'lista_importada',
      targetContactIds: ['ct-imp-2'],
      importedSourceFilter: 'todos_importados',
    },
    { contacts: SAMPLE_CONTACTS, deals: [] },
  );
  assert.equal(resolvedPickedOnly.length, 1);
  assert.equal(resolvedPickedOnly[0].name, 'Juliana Prado');
});

test('dispatched registry tracks sent numbers and resend policy toggles skipping vs resending', () => {
  const pastCampaign: CrmScheduledBroadcast = {
    id: 'bcast-past',
    title: 'Campanha Boas-Vindas',
    messageTemplate: 'Olá',
    audienceType: 'contatos_selecionados',
    targetContactIds: ['ct-imp-1'],
    scheduledForIso: '2026-12-01T08:00:00Z',
    recurrence: 'unico',
    intervalSeconds: 4,
    status: 'concluido',
    createdBy: 'Admin',
    createdAtIso: '2026-12-01T07:00:00Z',
    updatedAtIso: '2026-12-01T08:01:00Z',
    totalRecipients: 1,
    sentCount: 1,
    failedCount: 0,
    results: [
      {
        contactId: 'ct-imp-1',
        contactName: 'Bruno Carvalho',
        contactPhone: '+55 (11) 98210-4455',
        status: 'enviado',
        renderedBody: 'Olá Bruno',
        sentAtIso: '2026-12-01T08:01:00Z',
      },
    ],
  };

  let registry = buildDispatchedContactsRegistry(undefined, [pastCampaign]);
  const recipients = resolveBroadcastRecipients(
    { audienceType: 'lista_importada', targetContactIds: [] },
    { contacts: SAMPLE_CONTACTS, deals: [] },
  );

  // When allowResendToDispatched is false, Bruno is skipped and Juliana remains eligible
  const protectedMode = filterRecipientsByResendPolicy(recipients, registry, false);
  assert.equal(protectedMode.alreadyDispatchedInAudienceCount, 1);
  assert.equal(protectedMode.skippedAlreadyDispatched.length, 1);
  assert.equal(protectedMode.skippedAlreadyDispatched[0].name, 'Bruno Carvalho');
  assert.equal(protectedMode.eligibleRecipients.length, 1);
  assert.equal(protectedMode.eligibleRecipients[0].name, 'Juliana Prado');

  // When allowResendToDispatched is true, both are included and Bruno is flagged alreadyDispatched=true
  const resendMode = filterRecipientsByResendPolicy(recipients, registry, true);
  assert.equal(resendMode.skippedAlreadyDispatched.length, 0);
  assert.equal(resendMode.eligibleRecipients.length, 2);
  assert.equal(
    resendMode.eligibleRecipients.find((r) => r.name === 'Bruno Carvalho')?.alreadyDispatched,
    true,
  );

  // Recording another dispatch increments dispatchCount to 2
  registry = recordBroadcastDispatchResults(registry, 'bcast-2', 'Reativação', [
    {
      contactId: 'ct-imp-1',
      contactName: 'Bruno Carvalho',
      contactPhone: '(11) 98210-4455',
      status: 'enviado',
      renderedBody: 'Oi novamente!',
      sentAtIso: '2026-12-01T12:00:00Z',
    },
  ]);
  const brunoRec = getContactDispatchRecord('(11) 98210-4455', registry);
  assert.ok(brunoRec);
  assert.equal(brunoRec.dispatchCount, 2);

  // Clearing dispatch mark removes Bruno from registry
  const cleared = clearDispatchedRecordForPhone(registry, '(11) 98210-4455');
  assert.equal(getContactDispatchRecord('(11) 98210-4455', cleared), null);
});

test('parseQuickImportedBroadcastContacts parses CSV and raw lines cleanly and deduplicates numbers', () => {
  const raw = [
    'Nome, Telefone, Empresa',
    'Ana Paula Lima, (11) 99123-4567, Lima Arquitetura',
    'Carlos Souza; 11988776655; Souza Tech',
    'Duplicado, 5511991234567, Outro',
  ].join('\n');

  const parsed = parseQuickImportedBroadcastContacts(raw);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].name, 'Ana Paula Lima');
  assert.equal(parsed[0].company, 'Lima Arquitetura');
  assert.equal(parsed[0].source, 'csv');
  assert.equal(parsed[1].name, 'Carlos Souza');
});

test('buildInstantBroadcastTitle formats a concise Portuguese label with date and count', () => {
  const dt = new Date(2026, 11, 1, 14, 5);
  const title = buildInstantBroadcastTitle('lista_importada', 12, dt);
  assert.equal(title, 'Disparo · Lista Importada (12) · 01/12 14:05');
});

test('partitionBroadcastsByMode separates instant dispatches from scheduled campaigns cleanly', () => {
  const base: Omit<CrmScheduledBroadcast, 'id' | 'dispatchMode' | 'updatedAtIso'> = {
    title: 'Campanha',
    messageTemplate: 'Olá',
    audienceType: 'todos_contatos',
    targetContactIds: [],
    scheduledForIso: '2026-12-01T15:00:00Z',
    recurrence: 'unico',
    intervalSeconds: 4,
    status: 'agendado',
    createdBy: 'Admin',
    createdAtIso: '2026-12-01T12:00:00Z',
    totalRecipients: 1,
    sentCount: 0,
    failedCount: 0,
    results: [],
  };

  const { instant, scheduled } = partitionBroadcastsByMode([
    { ...base, id: 'b-1', dispatchMode: 'imediato', updatedAtIso: '2026-12-01T13:00:00Z' },
    { ...base, id: 'b-2', dispatchMode: 'agendado', updatedAtIso: '2026-12-01T14:00:00Z' },
    { ...base, id: 'b-3', updatedAtIso: '2026-12-01T15:00:00Z' },
  ]);

  assert.equal(instant.length, 1);
  assert.equal(instant[0].id, 'b-1');
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[0].id, 'b-3');
  assert.equal(scheduled[1].id, 'b-2');
});

test('filterBroadcastPickerContacts filters by scope, dispatch status, and search query including phone digits', () => {
  const reg = recordBroadcastDispatchResults({}, 'bcast-1', 'Campanha', [
    {
      contactId: 'ct-imp-1',
      contactName: 'Bruno Carvalho',
      contactPhone: '+55 (11) 98210-4455',
      status: 'enviado',
      renderedBody: 'Oi',
      sentAtIso: '2026-12-01T10:00:00Z',
    },
  ]);

  const onlyNewImported = filterBroadcastPickerContacts({
    contacts: SAMPLE_CONTACTS,
    dispatchedRegistry: reg,
    scope: 'lista_importada',
    importedSourceFilter: 'todos_importados',
    dispatchStatusFilter: 'novos',
  });
  assert.deepEqual(
    onlyNewImported.map((c) => c.id),
    ['ct-imp-2'],
  );

  const onlyDispatched = filterBroadcastPickerContacts({
    contacts: SAMPLE_CONTACTS,
    dispatchedRegistry: reg,
    scope: 'todos_contatos',
    dispatchStatusFilter: 'disparados',
  });
  assert.deepEqual(
    onlyDispatched.map((c) => c.id),
    ['ct-imp-1'],
  );

  const byPhoneDigits = filterBroadcastPickerContacts({
    contacts: SAMPLE_CONTACTS,
    dispatchedRegistry: reg,
    scope: 'todos_contatos',
    search: '982104455',
  });
  assert.deepEqual(
    byPhoneDigits.map((c) => c.id),
    ['ct-imp-1'],
  );
});


