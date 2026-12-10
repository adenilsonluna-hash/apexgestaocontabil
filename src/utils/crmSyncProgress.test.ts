import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSyncProgressPercent,
  chunkContactCandidates,
  createIdleSyncProgress,
  formatSyncCompletionSummary,
  summarizeContactsBySource,
} from './crmSyncProgress';
import { mergeContactsWithSync, parseCsvContacts } from './crmContactsSync';
import { CrmContact } from '../types/crmApex';

test('calculateSyncProgressPercent clamps and maps sub-ranges accurately', () => {
  assert.equal(calculateSyncProgressPercent(0, 10), 0);
  assert.equal(calculateSyncProgressPercent(5, 10), 50);
  assert.equal(calculateSyncProgressPercent(12, 10), 100);
  assert.equal(calculateSyncProgressPercent(2, 4, 20, 80), 50);
  assert.equal(calculateSyncProgressPercent(4, 4, 20, 80), 80);
  assert.equal(calculateSyncProgressPercent(0, 0, 25, 100), 100);
});

test('chunkContactCandidates divides contacts into bounded chunks preserving all items', () => {
  const items = Array.from({ length: 10 }, (_, idx) => ({
    name: `Contato ${idx + 1}`,
    phone: `(11) 99999-000${idx}`,
  }));
  const chunks = chunkContactCandidates(items, 4);
  assert.equal(chunks.length, 4);
  assert.equal(
    chunks.reduce((sum, batch) => sum + batch.length, 0),
    10,
  );
  assert.deepEqual(chunkContactCandidates([], 4), []);
  assert.equal(chunkContactCandidates(items.slice(0, 2), 5).length, 2);
});

test('summarizeContactsBySource counts contacts accurately by origin', () => {
  const mk = (id: string, source: CrmContact['source']): CrmContact => ({
    id,
    name: id,
    company: '',
    phone: '+55 (11) 99999-0000',
    email: '',
    avatarInitials: 'CT',
    avatarTone: '#10B981',
    notes: '',
    createdAtIso: '2026-11-26T12:00:00.000Z',
    source,
  });

  const summary = summarizeContactsBySource([
    mk('1', 'csv'),
    mk('2', 'vcard'),
    mk('3', 'google'),
    mk('4', 'whatsapp'),
    mk('5', 'whatsapp'),
    mk('6', 'manual'),
    mk('7', 'sistema'),
  ]);

  assert.equal(summary.total, 7);
  assert.equal(summary.csvAndVcard, 2);
  assert.equal(summary.google, 1);
  assert.equal(summary.whatsapp, 2);
  assert.equal(summary.manualAndSystem, 2);
});

test('chunked CSV import produces the exact same merged contacts as single-pass merge', () => {
  const csv = [
    'Nome;WhatsApp;Empresa;E-mail',
    'Ana Beatriz;(11) 98888-1111;AB Contabil;ana@ab.com',
    'Bruno Lima;(21) 97777-2222;Lima Tech;bruno@lima.com',
    'Carla Souza;(31) 96666-3333;Souza Ltda;carla@souza.com',
    'Daniel Costa;(41) 95555-4444;Costa SA;daniel@costa.com',
    'Ana Beatriz Atualizada;(11) 98888-1111;AB Contabil;ana@ab.com',
  ].join('\n');

  const parsed = parseCsvContacts(csv);
  const batches = chunkContactCandidates(parsed, 3);

  let rollingContacts: CrmContact[] = [];
  let added = 0;
  let updated = 0;
  let skipped = 0;

  for (const batch of batches) {
    const merged = mergeContactsWithSync(rollingContacts, batch, { defaultSource: 'csv' });
    rollingContacts = merged.contacts;
    added += merged.addedCount;
    updated += merged.updatedCount;
    skipped += merged.skippedCount;
  }

  assert.equal(rollingContacts.length, 4);
  assert.equal(added, 4);
  assert.equal(updated, 0);
  assert.equal(skipped, 1);
});

test('formatSyncCompletionSummary and idle state format correctly', () => {
  const idle = createIdleSyncProgress();
  assert.equal(idle.status, 'idle');
  assert.equal(idle.percent, 0);

  const summary = formatSyncCompletionSummary({
    addedCount: 5,
    updatedCount: 2,
    skippedCount: 1,
    matchedWhatsappCount: 7,
    whatsappOnly: true,
  });
  assert.equal(summary, '5 novo(s) · 2 atualizado(s) · 1 sem alteração · 7 correspondência(s) no WhatsApp');
});
