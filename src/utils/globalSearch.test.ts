import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeededState } from './finance.ts';
import { searchAcrossApp } from './globalSearch.ts';

test('searchAcrossApp returns empty for short queries', () => {
  const state = createSeededState();
  assert.deepEqual(searchAcrossApp(state, 'a'), []);
  assert.deepEqual(searchAcrossApp(state, '  '), []);
});

test('searchAcrossApp matches client by name and formatted/unformatted CNPJ', () => {
  const state = createSeededState();
  const byName = searchAcrossApp(state, 'Empresa Modelo');
  assert.ok(byName.some((r) => r.category === 'cliente' && r.clientId === 'modelo-c1'));

  const byDigits = searchAcrossApp(state, '123456780001');
  assert.ok(byDigits.some((r) => r.category === 'cliente' && r.clientId === 'modelo-c1'));
});

test('searchAcrossApp matches contract IDs, documents, receipts, and HR employees', () => {
  const state = createSeededState();
  state.d.push({
    id: 'doc-alvara-1',
    cli: 'modelo-c1',
    nome: 'Alvara_Funcionamento_2026.pdf',
    aid: 'aid-1',
    url: 'blob:1',
    tam: 1200,
    cat: 'doc',
    tp: 'alvmun',
    dir: 'r',
    data: '2026-11-10',
  });

  const byContract = searchAcrossApp(state, 'modelo-m1');
  assert.equal(byContract[0]?.category, 'contrato');
  assert.equal(byContract[0]?.targetFinSub, 'planos');

  const byDoc = searchAcrossApp(state, 'Alvara_Funcionamento');
  assert.ok(byDoc.some((r) => r.category === 'documento' && r.targetView === 'area'));

  const byHr = searchAcrossApp(state, 'Ana Paula');
  assert.ok(byHr.some((r) => r.category === 'rh' && r.targetView === 'rh'));
});

test('searchAcrossApp restricts results strictly to scopedClientId when a company is selected', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-alpha',
    nome: 'Alpha Serviços Ltda',
    regime: 'simples_nacional',
    st: 'ativo',
  });
  state.d.push({
    id: 'doc-alpha',
    cli: 'cli-alpha',
    nome: 'Guia_DAS_Alpha.pdf',
    aid: 'aid-alpha',
    url: 'blob:alpha',
    tam: 800,
    cat: 'guia',
    tp: 'das',
    dir: 'e',
    data: '2026-11-12',
  });

  // Searching for "Alpha" while scoped to "modelo-c1" must return 0 results
  assert.deepEqual(searchAcrossApp(state, 'Alpha', 12, 'modelo-c1'), []);

  // Searching for "APEX" while scoped to "modelo-c1" must return 0 results
  assert.deepEqual(searchAcrossApp(state, 'APEX', 12, 'modelo-c1'), []);

  // Searching for "Alpha" while scoped to "cli-alpha" returns only cli-alpha matches
  const scopedAlpha = searchAcrossApp(state, 'Alpha', 12, 'cli-alpha');
  assert.ok(scopedAlpha.length >= 2);
  assert.ok(scopedAlpha.every((r) => r.clientId === 'cli-alpha'));
});

test('searchAcrossApp filters by category (cliente, contrato, documento) and includes generated contracts', () => {
  const state = createSeededState();
  state.d.push({
    id: 'doc-contrato-social',
    cli: 'modelo-c1',
    nome: 'Contrato_Social_Consolidado_Modelo.pdf',
    aid: 'aid-cs',
    url: 'blob:cs',
    tam: 2048,
    cat: 'doc',
    tp: 'cs',
    dir: 'r',
    data: '2026-11-15',
  });
  state.generatedContracts.push({
    id: 'gc-1',
    numero: 'CS-2026-01',
    template: 'constituicao',
    titulo: 'Contrato Social de Constituição Modelo',
    clientId: 'modelo-c1',
    clientName: 'Empresa Modelo Comércio Ltda',
    accountantName: 'Adenilson',
    accountantCrc: 'CRC-AC 001',
    status: 'rascunho',
    createdAt: '2026-11-15',
    formData: {} as never,
    renderedText: 'Contrato...',
  });

  const onlyClients = searchAcrossApp(state, 'Modelo', 12, undefined, 'cliente');
  assert.ok(onlyClients.length >= 1);
  assert.ok(onlyClients.every((r) => r.category === 'cliente'));

  const onlyContracts = searchAcrossApp(state, 'Modelo', 12, undefined, 'contrato');
  assert.ok(onlyContracts.length >= 1);
  assert.ok(onlyContracts.every((r) => r.category === 'contrato'));
  assert.ok(onlyContracts.some((r) => r.id === 'genctr-gc-1' && r.targetView === 'apoio'));

  const onlyDocs = searchAcrossApp(state, 'Modelo', 12, undefined, 'documento');
  assert.ok(onlyDocs.length >= 1);
  assert.ok(onlyDocs.every((r) => r.category === 'documento'));
});

test('searchAcrossApp scopes prefixed USR and CLI code queries cleanly without digit false positives', () => {
  const state = createSeededState();
  state.c[0] = { ...state.c[0], codigo: 'CLI-0001' };
  state.team = [
    {
      id: 'tm-1',
      codigo: 'USR-0001',
      nome: 'Carla Mendes',
      user: 'carla',
      papel: 'financeiro',
      ativo: true,
      ultimoAcesso: 0,
    },
  ];

  const userHits = searchAcrossApp(state, 'USR-0001');
  assert.equal(userHits.length, 1);
  assert.equal(userHits[0]?.category, 'usuario');
  assert.equal(userHits[0]?.badge, 'USR-0001');

  const clientHits = searchAcrossApp(state, 'CLI-0001');
  assert.ok(clientHits.some((r) => r.category === 'cliente' && r.badge === 'CLI-0001'));
  assert.ok(clientHits.every((r) => r.category !== 'usuario'));

  const legacyAliasHits = searchAcrossApp(state, 'EMP-0001');
  assert.ok(legacyAliasHits.some((r) => r.category === 'cliente' && r.badge === 'CLI-0001'));
});


