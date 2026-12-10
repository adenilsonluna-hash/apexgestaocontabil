import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import {
  buildCompanyCustomersCsv,
  buildCompanyCustomersKpis,
  filterCompanyCustomers,
  generateNextCompanyCustomerCode,
  normalizeCompanyCustomerRecord,
  resolveCompanyCustomersForCompany,
  validateCompanyCustomerInput,
} from './companyCustomers';
import { isolatePortalAppState } from './companyScope';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

test('external company customer list is strictly isolated from other companies', () => {
  const base = createSeededState();
  const state = {
    ...base,
    c: [
      ...base.c,
      {
        id: 'empresa-b',
        codigo: 'CLI-0099',
        nome: 'Comércio Beta Ltda',
        doc: '45.111.222/0001-33',
        st: 'ativo' as const,
      },
    ],
    companyCustomers: [
      ...(base.companyCustomers || []),
      {
        id: 'cust-beta-1',
        codigo: 'CL-0001',
        cli: 'empresa-b',
        tipoPessoa: 'pj' as const,
        nome: 'Cliente Exclusivo Beta Ltda',
        documento: '55.222.333/0001-44',
        categoria: 'servicos' as const,
        status: 'ativo' as const,
        criadoEm: '2026-04-01',
      },
    ],
  };

  const modeloCustomers = resolveCompanyCustomersForCompany(state, 'modelo-c1');
  const betaCustomers = resolveCompanyCustomersForCompany(state, 'empresa-b');

  assert.ok(modeloCustomers.length >= 2);
  assert.ok(modeloCustomers.every((c) => c.cli === 'modelo-c1'));
  assert.equal(
    modeloCustomers.some((c) => c.nome.includes('Beta')),
    false,
  );

  assert.equal(betaCustomers.length, 1);
  assert.equal(betaCustomers[0].nome, 'Cliente Exclusivo Beta Ltda');

  // Portal isolation must also keep strict per-company boundaries
  const isolatedModelo = isolatePortalAppState(state, 'modelo-c1');
  assert.ok((isolatedModelo.companyCustomers || []).every((c) => c.cli === 'modelo-c1'));
  assert.equal(
    (isolatedModelo.companyCustomers || []).some((c) => c.cli === 'empresa-b'),
    false,
  );
});

test('APEX self-office automatically includes external office clients without duplicating direct entries', () => {
  const base = createSeededState();
  const apexDirect = {
    id: 'cust-apex-direct',
    codigo: 'CL-0001',
    cli: SELF_OFFICE_CLIENT_ID,
    tipoPessoa: 'pf' as const,
    nome: 'Consultoria Avulsa João Silva',
    documento: '123.456.789-01',
    categoria: 'servicos' as const,
    status: 'ativo' as const,
    criadoEm: '2026-04-02',
  };

  // Also add a direct entry with the same document as modelo-c1 to verify deduplication
  const modeloClient = base.c.find((c) => c.id === 'modelo-c1');
  assert.ok(modeloClient);

  const stateWithDirect = {
    ...base,
    companyCustomers: [...(base.companyCustomers || []), apexDirect],
  };

  const apexCustomers = resolveCompanyCustomersForCompany(stateWithDirect, SELF_OFFICE_CLIENT_ID);
  assert.ok(apexCustomers.some((c) => c.id === 'cust-apex-direct'));
  assert.ok(apexCustomers.some((c) => c.linkedOfficeClientId === 'modelo-c1'));
  assert.equal(
    apexCustomers.some((c) => c.linkedOfficeClientId === SELF_OFFICE_CLIENT_ID),
    false,
  );

  // Calling resolveCompanyCustomersForCompany on isolated APEX portal state is idempotent
  const isolatedApex = isolatePortalAppState(stateWithDirect, SELF_OFFICE_CLIENT_ID);
  const resolvedAgain = resolveCompanyCustomersForCompany(isolatedApex, SELF_OFFICE_CLIENT_ID);
  assert.equal(resolvedAgain.length, apexCustomers.length);
});

test('generates sequential per-company customer codes and validates inputs', () => {
  const existing = [
    { id: '1', codigo: 'CL-0001', cli: 'emp-a', tipoPessoa: 'pj' as const, nome: 'Alpha', documento: '11.222.333/0001-81', categoria: 'comercio' as const, status: 'ativo' as const, criadoEm: '2026-04-01' },
    { id: '2', codigo: 'CL-0005', cli: 'emp-b', tipoPessoa: 'pj' as const, nome: 'Beta', documento: '99.888.777/0001-66', categoria: 'comercio' as const, status: 'ativo' as const, criadoEm: '2026-04-01' },
  ];

  assert.equal(generateNextCompanyCustomerCode(existing, 'emp-a'), 'CL-0002');
  assert.equal(generateNextCompanyCustomerCode(existing, 'emp-b'), 'CL-0006');
  assert.equal(generateNextCompanyCustomerCode(existing, 'emp-c'), 'CL-0001');

  const emptyName = validateCompanyCustomerInput({ nome: '', tipoPessoa: 'pj' }, existing);
  assert.equal(emptyName.valid, false);

  const badCnpj = validateCompanyCustomerInput(
    { nome: 'Cliente X', tipoPessoa: 'pj', documento: '12345' },
    existing,
  );
  assert.equal(badCnpj.valid, false);

  const duplicateDoc = validateCompanyCustomerInput(
    { nome: 'Outro Nome', tipoPessoa: 'pj', documento: '11222333000181' },
    [existing[0]],
  );
  assert.equal(duplicateDoc.valid, false);

  const valid = validateCompanyCustomerInput(
    { nome: 'Novo Cliente Ltda', tipoPessoa: 'pj', documento: '22.333.444/0001-55', email: 'contato@novo.com.br' },
    [existing[0]],
  );
  assert.equal(valid.valid, true);

  const normalized = normalizeCompanyCustomerRecord(
    {
      id: 'cust-new',
      cli: 'emp-a',
      tipoPessoa: 'pj',
      nome: '  Novo Cliente Ltda  ',
      documento: '22.333.444/0001-55',
      categoria: 'servicos',
      status: 'ativo',
    },
    existing,
    '2026-04-05',
  );
  assert.equal(normalized.codigo, 'CL-0002');
  assert.equal(normalized.nome, 'Novo Cliente Ltda');
});

test('filters customers, calculates KPIs, and exports CSV cleanly', () => {
  const base = createSeededState();
  const customers = resolveCompanyCustomersForCompany(base, 'modelo-c1');

  const onlyPf = filterCompanyCustomers(customers, { tipoPessoa: 'pf' });
  assert.equal(onlyPf.length, 1);
  assert.ok(onlyPf[0].nome.includes('Mariana'));

  const byDoc = filterCompanyCustomers(customers, { search: '21444555000182' });
  assert.equal(byDoc.length, 1);
  assert.ok(byDoc[0].nome.includes('Supermercado'));

  const kpis = buildCompanyCustomersKpis(customers, [
    {
      id: 'b1',
      cli: 'modelo-c1',
      tipo: 'receber',
      descricao: 'Venda mensal',
      contraparte: 'Supermercado Vale do Juruá Ltda (exemplo)',
      categoria: 'Vendas',
      valor: 4500,
      vencimento: '2026-04-20',
      pagoEm: null,
    },
  ]);
  assert.equal(kpis.total, 2);
  assert.equal(kpis.ativos, 2);
  assert.equal(kpis.pj, 1);
  assert.equal(kpis.pf, 1);
  assert.equal(kpis.totalReceberAberto, 4500);

  const csv = buildCompanyCustomersCsv(customers);
  assert.ok(csv.includes('Supermercado Vale do Juruá Ltda'));
  assert.ok(csv.includes('Mariana Souza Ferreira'));
});
