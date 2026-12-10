import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance.ts';
import { buildCompanyChecklist } from './companyChecklists.ts';
import { buildOfficeExecutiveOverview } from './officeOverviewMetrics.ts';
import { buildCompanyXray } from './companyXray.ts';
import type { AppState, Client } from '../types/apex.ts';

const buildTestState = (): AppState => {
  const base = createSeededState();
  const meiClient: Client = {
    id: 'cli-mei-1',
    nome: 'João MEI Serviços',
    doc: '22.333.444/0001-11',
    regime: 'mei',
    tel: '(68) 99911-2233',
    email: 'joao@mei.com.br',
    end: 'Rua A, 100',
    st: 'ativo',
    responsavelContabil: 'Ana Contadora',
    pt: { on: true, p: { parc: true, rec: true, doc: true, gui: true, up: true, rh: false } },
  };
  const realClient: Client = {
    id: 'cli-real-1',
    nome: 'Indústria Real S/A',
    doc: '33.444.555/0001-22',
    regime: 'lucro_real',
    cnae: '2511-0/00',
    tel: '(68) 99922-3344',
    email: 'fiscal@real.com.br',
    end: 'Av. Industrial, 500',
    st: 'em_implantacao',
    responsavelContabil: 'Carlos Fiscal',
    pt: { on: true, p: { parc: true, rec: true, doc: true, gui: true, up: true, rh: true } },
  };
  const inactiveClient: Client = {
    id: 'cli-inativa-1',
    nome: 'Antiga Ltda',
    doc: '44.555.666/0001-33',
    regime: 'lucro_presumido',
    st: 'inativo',
  };

  return {
    ...base,
    c: [meiClient, realClient, inactiveClient],
    d: [
      {
        id: 'doc-real-1',
        cli: 'cli-real-1',
        nome: 'ContratoSocial.pdf',
        aid: 'aid-1',
        url: '',
        tam: 1024,
        cat: 'doc',
        tp: 'constituicao',
        dir: 'r',
        vis: true,
        visibilidade: 'compartilhado',
        conferencia: 'conferido',
        origem: 'escritorio',
        data: '2026-05-01',
      },
      {
        id: 'doc-real-2',
        cli: 'cli-real-1',
        nome: 'ExtratoCliente.pdf',
        aid: 'aid-2',
        url: '',
        tam: 2048,
        cat: 'doc',
        tp: 'outros',
        dir: 'r',
        vis: true,
        visibilidade: 'aguardando_aprovacao',
        conferencia: 'pendente_conferencia',
        origem: 'cliente',
        cadastradoPor: 'Indústria Real S/A',
        data: '2026-05-10',
      },
    ],
    clientUploads: [
      {
        id: 'up-mei-1',
        reqId: 'req-1',
        cli: 'cli-mei-1',
        n: 'ComprovanteEndereco.pdf',
        aid: 'aid-up-1',
        u: '',
        t: 512,
        dt: '2026-05-12',
        tp: 'endereco',
        conferencia: 'pendente_conferencia',
      },
    ],
    companyBalances: [
      {
        id: 'bal-real-2026',
        clientId: 'cli-real-1',
        exercicio: '2026',
        status: 'em_elaboracao',
        responsavel: 'Carlos Fiscal',
        visibilidade: 'interno',
        conferencia: 'pendente_conferencia',
      },
    ],
  };
};

describe('companyChecklists, officeOverviewMetrics & companyXray', () => {
  it('applies ONLY obligations compatible with each company tax regime (MEI vs Lucro Real)', () => {
    const state = buildTestState();
    const mei = state.c.find((c) => c.id === 'cli-mei-1')!;
    const real = state.c.find((c) => c.id === 'cli-real-1')!;

    const meiChecklist = buildCompanyChecklist(state, mei, '2026-05-15');
    const realChecklist = buildCompanyChecklist(state, real, '2026-05-15');

    // MEI must have DAS-MEI and DASN-SIMEI, and MUST NOT have LALUR, SPED Fiscal, or Balanço Patrimonial
    assert.ok(meiChecklist.some((r) => r.descricao.includes('DAS-MEI')));
    assert.equal(meiChecklist.some((r) => r.descricao.includes('LALUR')), false);
    assert.equal(meiChecklist.some((r) => r.descricao.includes('SPED Fiscal')), false);
    assert.equal(meiChecklist.some((r) => r.descricao.includes('Balanço Patrimonial')), false);

    // Lucro Real MUST have LALUR, SPED Fiscal, PIS/COFINS Não Cumulativo, and Balanço Patrimonial
    assert.ok(realChecklist.some((r) => r.descricao.includes('LALUR')));
    assert.ok(realChecklist.some((r) => r.descricao.includes('SPED Fiscal')));
    assert.ok(realChecklist.some((r) => r.descricao.includes('Balanço Patrimonial')));
    assert.equal(realChecklist.some((r) => r.descricao.includes('DAS-MEI')), false);
  });

  it('computes real office executive metrics across companies, documents, balances, obligations, financial, and team', () => {
    const state = buildTestState();
    const overview = buildOfficeExecutiveOverview(state, '2026-05-15');

    assert.equal(overview.companies.total, 3);
    assert.equal(overview.companies.ativas, 1);
    assert.equal(overview.companies.emImplantacao, 1);
    assert.equal(overview.companies.inativas, 1);

    // Documents awaiting review: 1 unreviewed client doc + 1 client upload = 2
    assert.equal(overview.documents.aguardandoConferencia, 2);
    assert.equal(overview.documents.completos, 1);
    assert.ok(overview.documents.faltantes > 0);

    // Balance applicable only to non-MEI active/onboarding (cli-real-1 = em_elaboracao)
    assert.equal(overview.balances.totalAplicaveis, 1);
    assert.equal(overview.balances.emElaboracao, 1);

    // Team productivity grouped by responsible
    assert.ok(overview.tasksAndTeam.porResponsavel.some((t) => t.responsavel === 'Ana Contadora'));
    assert.ok(overview.tasksAndTeam.porResponsavel.some((t) => t.responsavel === 'Carlos Fiscal'));
  });

  it('builds unified Company X-Ray separating client-fed vs office-registered data', () => {
    const state = buildTestState();
    const xray = buildCompanyXray(state, 'cli-real-1', '2026-05-15');
    assert.ok(xray);
    assert.equal(xray.client.id, 'cli-real-1');
    assert.equal(xray.fedByClient.length, 1);
    assert.equal(xray.fedByClient[0].titulo, 'ExtratoCliente.pdf');
    assert.equal(xray.registeredByOffice.length, 1);
    assert.equal(xray.registeredByOffice[0].titulo, 'ContratoSocial.pdf');
    assert.equal(xray.accounting.balance.status, 'em_elaboracao');
    assert.ok(xray.obligations.checklist.length > 0);
  });
});
