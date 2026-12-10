import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeededState } from './finance';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import {
  filterLedgerEntriesForCompany,
  isolatePortalAppState,
  requireCompanyScopedLedgerEntries,
  scopeAppStateToClient,
} from './companyScope';

test('scopeAppStateToClient returns original state when clientId is empty', () => {
  const state = createSeededState();
  assert.equal(scopeAppStateToClient(state, ''), state);
  assert.equal(scopeAppStateToClient(state, undefined), state);
});

test('scopeAppStateToClient isolates a single client company strictly without leaking office payables or other clients', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-beta',
    nome: 'Beta Comércio Ltda',
    regime: 'lucro_presumido',
    st: 'ativo',
  });
  state.l.push({
    id: 'r-beta',
    tipo: 'r',
    desc: 'Honorário Beta',
    valor: 900,
    venc: '2026-11-28',
    pago: null,
    cli: 'cli-beta',
  });

  const scoped = scopeAppStateToClient(state, 'modelo-c1');
  assert.deepEqual(
    scoped.c.map((c) => c.id),
    ['modelo-c1'],
  );
  assert.ok(scoped.m.every((m) => m.cli === 'modelo-c1'));
  assert.ok(scoped.l.every((l) => l.cli === 'modelo-c1'));
  assert.equal(
    scoped.l.some((l) => l.id === 'modelo-p1'),
    false,
    'Office internal payables must not leak into a client company scope',
  );
  assert.equal(
    scoped.l.some((l) => l.id === 'r-beta'),
    false,
    'Other clients receivables must not leak into selected client scope',
  );
  assert.ok((scoped.hrEmployees || []).every((e) => e.cli === 'modelo-c1'));
  assert.ok((scoped.journalEntries || []).every((j) => j.cli === 'modelo-c1'));
});

test('scopeAppStateToClient includes office internal payables and client receivables paid to APEX when self-office APEX is selected', () => {
  const state = createSeededState();
  state.l.push({
    id: 'p-client-only',
    tipo: 'p',
    desc: 'Despesa interna exclusiva do cliente',
    forn: 'Fornecedor Cliente',
    valor: 400,
    venc: '2026-11-30',
    pago: null,
    cli: 'modelo-c1',
  });
  const scopedApex = scopeAppStateToClient(state, SELF_OFFICE_CLIENT_ID);
  assert.deepEqual(
    scopedApex.c.map((c) => c.id),
    [SELF_OFFICE_CLIENT_ID],
  );
  assert.equal(
    scopedApex.l.some((l) => l.id === 'modelo-p1'),
    true,
    'Office internal payables should appear under APEX self-office scope',
  );
  assert.equal(
    scopedApex.l.some((l) => l.cli === 'modelo-c1' && l.tipo === 'r'),
    true,
    'Client receivables (honorários/mensalidades paid to APEX) should appear under APEX self-office scope',
  );
  assert.equal(
    scopedApex.l.some((l) => l.id === 'p-client-only'),
    false,
    'Client internal payables must NOT leak into APEX self-office scope',
  );
  assert.equal(scopedApex.m.length, 0);
});

test('filterLedgerEntriesForCompany strictly scopes Contas a Pagar and Contas a Receber per selected company', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-beta',
    nome: 'Beta Comércio Ltda',
    regime: 'lucro_presumido',
    st: 'ativo',
  });
  state.l.push(
    {
      id: 'p-beta',
      tipo: 'p',
      desc: 'Fornecedor de Mercadorias Beta',
      forn: 'Distribuidora Sul',
      valor: 1250,
      venc: '2026-11-30',
      pago: null,
      cli: 'cli-beta',
    },
    {
      id: 'p-modelo-c1',
      tipo: 'p',
      desc: 'Aluguel Loja C1',
      forn: 'Imobiliária Central',
      valor: 2100,
      venc: '2026-11-29',
      pago: null,
      cli: 'modelo-c1',
    },
  );

  const betaPayables = filterLedgerEntriesForCompany(state.l, state.c, 'cli-beta', 'p');
  assert.deepEqual(
    betaPayables.map((e) => e.id),
    ['p-beta'],
  );

  const c1Payables = filterLedgerEntriesForCompany(state.l, state.c, 'modelo-c1', 'p');
  assert.deepEqual(
    c1Payables.map((e) => e.id),
    ['p-modelo-c1'],
  );

  const apexPayables = filterLedgerEntriesForCompany(state.l, state.c, SELF_OFFICE_CLIENT_ID, 'p');
  assert.equal(apexPayables.some((e) => e.id === 'p-beta'), false);
  assert.equal(apexPayables.some((e) => e.id === 'p-modelo-c1'), false);
  assert.equal(apexPayables.some((e) => e.id === 'modelo-p1'), true);
});

test('requireCompanyScopedLedgerEntries fails closed when companyId is empty or unknown', () => {
  const state = createSeededState();
  assert.deepEqual(requireCompanyScopedLedgerEntries(state.l, state.c, '', 'r'), []);
  assert.deepEqual(requireCompanyScopedLedgerEntries(state.l, state.c, null, 'p'), []);
  assert.deepEqual(requireCompanyScopedLedgerEntries(state.l, state.c, 'non-existent-id', 'r'), []);

  const c1Receivables = requireCompanyScopedLedgerEntries(state.l, state.c, 'modelo-c1', 'r');
  assert.ok(c1Receivables.length > 0);
  assert.ok(c1Receivables.every((e) => e.cli === 'modelo-c1' && e.tipo === 'r'));
});

test('isolatePortalAppState prevents cross-company leakage including audit logs and financial bills', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-gamma',
    nome: 'Gamma Serviços Ltda',
    regime: 'simples_nacional',
    st: 'ativo',
  });
  state.clientFinancialBills = [
    ...(state.clientFinancialBills || []),
    {
      id: 'bill-gamma',
      cli: 'cli-gamma',
      tipo: 'pagar',
      categoria: 'Despesas Fixas',
      descricao: 'Energia Gamma',
      valor: 380,
      vencimento: '2026-11-28',
      pagoEm: null,
      origem: 'empresa',
    },
    {
      id: 'bill-c1',
      cli: 'modelo-c1',
      tipo: 'receber',
      categoria: 'Serviços',
      descricao: 'Serviço Modelo C1',
      valor: 750,
      vencimento: '2026-11-28',
      pagoEm: null,
      origem: 'empresa',
    },
  ];

  const isolatedC1 = isolatePortalAppState(state, 'modelo-c1');
  assert.deepEqual(isolatedC1.c.map((c) => c.id), ['modelo-c1']);
  assert.equal(isolatedC1.audit.length, 0, 'Audit log of other companies must not be exposed');
  assert.equal(isolatedC1.clientFinancialBills?.some((b) => b.cli === 'cli-gamma'), false);
  assert.equal(isolatedC1.clientFinancialBills?.some((b) => b.id === 'bill-c1'), true);

  const isolatedUnknown = isolatePortalAppState(state, 'inexistente');
  assert.equal(isolatedUnknown.c.length, 0);
  assert.equal(isolatedUnknown.l.length, 0);
});
