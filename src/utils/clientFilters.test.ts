import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, Contract } from '../types/apex';
import { DEFAULT_PERMISSIONS, ClientComputedInfo } from './finance';
import {
  ClientWithComputedMeta,
  computeClientQuickCounts,
  countActiveClientFilters,
  countAdvancedClientFilters,
  DEFAULT_CLIENT_FILTERS,
  detectActiveQuickPreset,
  extractUniqueResponsibles,
  filterAndSortClients,
} from './clientFilters';

const makeInfo = (overrides: Partial<ClientComputedInfo> = {}): ClientComputedInfo => ({
  receivables: [],
  openEntries: [],
  overdueEntries: [],
  oldestOverdueDate: undefined,
  nextDueDate: undefined,
  lastPaidDate: undefined,
  ativo: true,
  acesso: true,
  permissions: { ...DEFAULT_PERMISSIONS },
  punctuality: null,
  sit: 'dia',
  aberto: 0,
  atraso: 0,
  maxOverdueDays: 0,
  ...overrides,
});

const makeItem = (
  client: Client,
  infoOverrides: Partial<ClientComputedInfo> = {},
  kind: 'cnpj' | 'cpf' = 'cnpj',
): ClientWithComputedMeta => ({
  client,
  info: makeInfo(infoOverrides),
  kind,
});

const sampleItems: ClientWithComputedMeta[] = [
  makeItem(
    {
      id: 'c1',
      codigo: 'CLI-0010',
      nome: 'Beta Comércio Ltda',
      doc: '11.222.333/0001-81',
      regime: 'simples_nacional',
      st: 'ativo',
      responsavelContabil: 'Ana Costa',
      driveFolder: { folderId: 'f1', folderName: 'Beta' },
    },
    { sit: 'atraso', aberto: 1200, atraso: 600, acesso: true, nextDueDate: '2026-12-05' },
    'cnpj',
  ),
  makeItem(
    {
      id: 'c2',
      codigo: 'CLI-0002',
      nome: 'Alfa Serviços Ltda',
      doc: '22.333.444/0001-01',
      regime: 'lucro_presumido',
      st: 'em_implantacao',
      responsavelContabil: 'Bruno Silva',
    },
    { sit: 'sem', aberto: 0, atraso: 0, acesso: false },
    'cnpj',
  ),
  makeItem(
    {
      id: 'c3',
      codigo: 'CLI-0001',
      nome: 'Carlos Eduardo',
      doc: '123.456.789-00',
      regime: 'mei',
      st: 'inativo',
    },
    { ativo: false, sit: 'inativo', aberto: 0, atraso: 0, acesso: false },
    'cpf',
  ),
];

const sampleContracts: Contract[] = [
  { id: 'm1', codigo: 'CTR-0001', cli: 'c1', pl: 'plan-pro', desc: 'Mensalidade', valor: 600, dia: 10 },
];

test('filterAndSortClients sorts client codes naturally (CLI-0001, CLI-0002, CLI-0010)', () => {
  const sorted = filterAndSortClients(sampleItems, sampleContracts, {
    ...DEFAULT_CLIENT_FILTERS,
    sortBy: 'codigo',
  });
  assert.deepEqual(
    sorted.map((item) => item.client.codigo),
    ['CLI-0001', 'CLI-0002', 'CLI-0010'],
  );
});

test('filterAndSortClients filters by CLI code, legacy EMP alias, status, responsible, drive, and plan', () => {
  // Code filter with CLI prefix and legacy EMP alias
  assert.equal(
    filterAndSortClients(sampleItems, sampleContracts, {
      ...DEFAULT_CLIENT_FILTERS,
      codeFilter: 'CLI-2',
    }).map((i) => i.client.id)[0],
    'c2',
  );
  assert.equal(
    filterAndSortClients(sampleItems, sampleContracts, {
      ...DEFAULT_CLIENT_FILTERS,
      codeFilter: 'EMP-0010',
    }).map((i) => i.client.id)[0],
    'c1',
  );

  // Registration status filter (em_implantacao)
  assert.deepEqual(
    filterAndSortClients(sampleItems, sampleContracts, {
      ...DEFAULT_CLIENT_FILTERS,
      statusFilter: 'em_implantacao',
    }).map((i) => i.client.id),
    ['c2'],
  );

  // Responsible accountant filter & unassigned filter
  assert.deepEqual(
    filterAndSortClients(sampleItems, sampleContracts, {
      ...DEFAULT_CLIENT_FILTERS,
      responsibleFilter: 'Ana Costa',
    }).map((i) => i.client.id),
    ['c1'],
  );
  assert.deepEqual(
    filterAndSortClients(sampleItems, sampleContracts, {
      ...DEFAULT_CLIENT_FILTERS,
      responsibleFilter: '__none__',
    }).map((i) => i.client.id),
    ['c3'],
  );

  // Drive filter and no-plan filter
  assert.deepEqual(
    filterAndSortClients(sampleItems, sampleContracts, {
      ...DEFAULT_CLIENT_FILTERS,
      driveFilter: '1',
    }).map((i) => i.client.id),
    ['c1'],
  );
  assert.deepEqual(
    filterAndSortClients(sampleItems, sampleContracts, {
      ...DEFAULT_CLIENT_FILTERS,
      planFilter: '__none__',
    }).map((i) => i.client.id),
    ['c3', 'c2'],
  );
});

test('computeClientQuickCounts, active filter counters, and responsible extraction work accurately', () => {
  const counts = computeClientQuickCounts(sampleItems);
  assert.deepEqual(counts, {
    todos: 3,
    ativos: 1,
    atraso: 1,
    implantacao: 1,
    portal: 1,
    inativos: 1,
  });

  assert.equal(countActiveClientFilters(DEFAULT_CLIENT_FILTERS), 0);
  assert.equal(countAdvancedClientFilters(DEFAULT_CLIENT_FILTERS), 0);
  assert.equal(detectActiveQuickPreset(DEFAULT_CLIENT_FILTERS), 'todos');

  const filtered = {
    ...DEFAULT_CLIENT_FILTERS,
    statusFilter: 'em_implantacao' as const,
  };
  assert.equal(countActiveClientFilters(filtered), 1);
  assert.equal(countAdvancedClientFilters(filtered), 1);
  assert.equal(detectActiveQuickPreset(filtered), 'implantacao');

  assert.deepEqual(
    extractUniqueResponsibles(sampleItems.map((i) => i.client)),
    ['Ana Costa', 'Bruno Silva'],
  );
});
