import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { isSelfOfficeClient } from './selfOfficeClient';
import { buildDashboardClientIndicators } from './dashboardConsolidatedWidgets';

test('buildDashboardClientIndicators consolidates external client financial and DP metrics accurately', () => {
  const state = createSeededState();
  const externalClients = state.c.filter((c) => !isSelfOfficeClient(c));
  assert.ok(externalClients.length >= 1, 'Expected seeded external clients');
  const target = externalClients[0];

  state.hrEmployees = [
    {
      id: 'emp-1',
      cli: target.id,
      nome: 'Ana Paula',
      cpf: '111.222.333-44',
      cargo: 'Assistente',
      tipoContrato: 'clt',
      dataAdmissao: '2025-01-10',
      salario: 2500,
      status: 'ativo',
      documentos: [],
      origem: 'escritorio',
      criadoEm: '2025-01-10',
    },
    {
      id: 'emp-2',
      cli: target.id,
      nome: 'Bruno Silva',
      cpf: '222.333.444-55',
      cargo: 'Analista',
      tipoContrato: 'clt',
      dataAdmissao: '2024-06-01',
      salario: 3500,
      status: 'afastado',
      documentos: [],
      origem: 'escritorio',
      criadoEm: '2024-06-01',
    },
    {
      id: 'emp-3',
      cli: target.id,
      nome: 'Carlos Desligado',
      cpf: '333.444.555-66',
      cargo: 'Auxiliar',
      tipoContrato: 'clt',
      dataAdmissao: '2023-03-01',
      salario: 1800,
      status: 'desligado',
      documentos: [],
      origem: 'escritorio',
      criadoEm: '2023-03-01',
    },
  ];

  state.hrVacations = [
    {
      id: 'vac-1',
      cli: target.id,
      employeeId: 'emp-1',
      funcionarioNome: 'Ana Paula',
      inicioAquisitivo: '2025-01-10',
      fimAquisitivo: '2026-01-09',
      limiteConcessivo: '2026-12-20',
      inicioGozo: '2026-12-01',
      fimGozo: '2026-12-30',
      diasGozo: 30,
      abonoPecuniarioDias: 0,
      adiantar13: false,
      valorFerias: 2500,
      tercoConstitucional: 833.33,
      valorAbono: 0,
      tercoAbono: 0,
      valorAdiantamento13: 0,
      valorInss: 300,
      valorIrrf: 0,
      valorFgts: 266.67,
      valorLiquido: 3033.33,
      status: 'programada',
      criadoEm: '2026-11-01',
      criadoPor: 'Master',
    },
  ];

  state.hrTerminations = [
    {
      id: 'term-1',
      cli: target.id,
      employeeId: 'emp-2',
      funcionarioNome: 'Bruno Silva',
      funcionarioCpf: '222.333.444-55',
      cargo: 'Analista',
      dataAdmissao: '2024-06-01',
      dataAviso: '2026-11-10',
      dataDesligamento: '2026-12-10',
      prazoPagamento: '2026-12-20',
      motivo: 'sem_justa_causa',
      avisoPrevio: 'trabalhado',
      diasAvisoPrevio: 30,
      saldoSalario: 1000,
      avisoPrevioIndenizado: 0,
      decimoTerceiroProporcional: 500,
      feriasVencidasComTerco: 0,
      feriasProporcionaisComTerco: 400,
      multaFgtsPercent: 40,
      saldoFgtsBase: 3000,
      multaFgtsValor: 1200,
      descontoAvisoPrevio: 0,
      valorInss: 150,
      valorIrrf: 0,
      outrosDescontos: 0,
      totalProventos: 3100,
      totalDescontos: 150,
      valorLiquidoTrct: 2950,
      status: 'em_calculo',
      criadoEm: '2026-11-10',
      criadoPor: 'Master',
    },
  ];

  state.hrEsocialEvents = [
    {
      id: 'ev-1',
      cli: target.id,
      empresaNome: target.nome,
      empresaDocumento: target.doc || '',
      codigoEvento: 'S-1200',
      descricaoEvento: 'Remuneração',
      competencia: '2026-11',
      ambiente: 'producao',
      status: 'erro_validacao',
      xmlPayload: '<eSocial/>',
      validacoes: [],
      rejeicoes: ['CPF inválido'],
      tentativas: 1,
      criadoEm: '2026-11-20',
      atualizadoEm: '2026-11-20',
      criadoPor: 'Master',
    },
  ];

  state.hrCharges = [
    {
      id: 'cg-1',
      cli: target.id,
      competencia: '2026-11',
      tipo: 'fgts_digital',
      titulo: 'FGTS Digital 11/2026',
      orgao: 'MTE',
      valor: 480,
      vencimento: '2026-12-20',
      status: 'pendente',
      atualizadoEm: '2026-11-25',
      atualizadoPor: 'Master',
    },
  ];

  state.clientFinancialBills = [
    {
      id: 'bill-rec-1',
      cli: target.id,
      tipo: 'receber',
      descricao: 'Fatura cliente',
      categoria: 'Serviços',
      valor: 4200,
      vencimento: '2026-11-05',
    },
    {
      id: 'bill-pag-1',
      cli: target.id,
      tipo: 'pagar',
      descricao: 'Fornecedor',
      categoria: 'Operacional',
      valor: 1350,
      vencimento: '2026-12-15',
    },
  ];

  const consolidated = buildDashboardClientIndicators(state, null, '2026-11-25');
  assert.equal(consolidated.isSingleCompanyScope, false);
  assert.equal(consolidated.labor.colaboradoresAtivos, 2);
  assert.equal(consolidated.labor.colaboradoresAfastados, 1);
  assert.equal(consolidated.labor.folhaSalarialMensal, 6000);
  assert.equal(consolidated.labor.feriasAVencer60d, 1);
  assert.equal(consolidated.labor.rescisoesEmAndamento, 1);
  assert.equal(consolidated.labor.esocialPendentes, 1);
  assert.equal(consolidated.labor.esocialErros, 1);
  assert.equal(consolidated.labor.guiasTrabalhistasAbertoCount, 1);
  assert.equal(consolidated.labor.guiasTrabalhistasAbertoValor, 480);
  assert.equal(consolidated.financial.clientesReceberAberto, 4200);
  assert.equal(consolidated.financial.clientesPagarAberto, 1350);
  assert.equal(consolidated.financial.clientesVencidosTotal, 4200);

  // Strict single-company scoping must isolate exclusively to the selected company
  const secondClient = externalClients[1];
  if (secondClient) {
    const scopedSecond = buildDashboardClientIndicators(state, secondClient, '2026-11-25');
    assert.equal(scopedSecond.isSingleCompanyScope, true);
    assert.equal(scopedSecond.labor.colaboradoresAtivos, 0);
    assert.equal(scopedSecond.financial.clientesReceberAberto, 0);
    assert.equal(scopedSecond.topCompanies.length, 1);
    assert.equal(scopedSecond.topCompanies[0].clientId, secondClient.id);
  }
});
