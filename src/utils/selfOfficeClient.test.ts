import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeededState, DEFAULT_PROVIDER } from './finance';
import {
  buildSelfOfficeClientFromProvider,
  ensureSelfOfficeClient,
  ensureSelfOfficeClientInState,
  findSelfOfficeClient,
  isSelfOfficeClient,
  SELF_OFFICE_CLIENT_ID,
  syncSelfOfficeClientWithProvider,
} from './selfOfficeClient';

test('createSeededState includes APEX as a self-office client with initial balanced accounting entries', () => {
  const state = createSeededState();
  const apexClient = findSelfOfficeClient(state.c);

  assert.ok(apexClient, 'Expected APEX self-office client to be seeded');
  assert.equal(apexClient.id, SELF_OFFICE_CLIENT_ID);
  assert.equal(apexClient.isSelfOffice, true);
  assert.equal(apexClient.nome, DEFAULT_PROVIDER.nome);
  assert.equal(apexClient.cnae, '6920-6/01');

  const apexJournal = (state.journalEntries || []).filter((j) => j.cli === SELF_OFFICE_CLIENT_ID);
  assert.ok(apexJournal.length >= 2);
  for (const entry of apexJournal) {
    const d = entry.lines.filter((l) => l.tipo === 'D').reduce((s, l) => s + l.valor, 0);
    const c = entry.lines.filter((l) => l.tipo === 'C').reduce((s, l) => s + l.valor, 0);
    assert.equal(d, c);
  }
});

test('ensureSelfOfficeClient prepends APEX when missing and avoids duplicating when present', () => {
  const existing = [{ id: 'c1', nome: 'Cliente Alfa', st: 'ativo' as const }];
  const withSelf = ensureSelfOfficeClient(existing, DEFAULT_PROVIDER);

  assert.equal(withSelf.length, 2);
  assert.equal(isSelfOfficeClient(withSelf[0]), true);
  assert.equal(withSelf[1].id, 'c1');

  const idempotent = ensureSelfOfficeClient(withSelf, DEFAULT_PROVIDER);
  assert.equal(idempotent.length, 2);
  assert.equal(idempotent, withSelf);
});

test('syncSelfOfficeClientWithProvider updates APEX client data while preserving custom regime and CNAE', () => {
  const baseSelf = buildSelfOfficeClientFromProvider(DEFAULT_PROVIDER);
  const customized = {
    ...baseSelf,
    regime: 'lucro_presumido' as const,
    cnae: '6920-6/02',
  };

  const synced = syncSelfOfficeClientWithProvider([customized], {
    ...DEFAULT_PROVIDER,
    nome: 'APEX Contabilidade & Consultoria Ltda',
    contato: '(68) 99999-1234',
    email: 'novo@apex.com.br',
  });

  assert.equal(synced.length, 1);
  assert.equal(synced[0].nome, 'APEX Contabilidade & Consultoria Ltda');
  assert.equal(synced[0].tel, '(68) 99999-1234');
  assert.equal(synced[0].email, 'novo@apex.com.br');
  assert.equal(synced[0].regime, 'lucro_presumido');
  assert.equal(synced[0].cnae, '6920-6/02');
});

test('ensureSelfOfficeClientInState injects APEX client into legacy loaded states without mutating existing clients', () => {
  const base = createSeededState();
  const withoutSelf = {
    ...base,
    c: base.c.filter((c) => !isSelfOfficeClient(c)),
  };
  assert.equal(findSelfOfficeClient(withoutSelf.c), undefined);

  const restored = ensureSelfOfficeClientInState(withoutSelf);
  const found = findSelfOfficeClient(restored.c);
  assert.ok(found);
  assert.equal(restored.c.length, withoutSelf.c.length + 1);
});
