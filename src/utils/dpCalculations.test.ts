import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompanyChargesFromBatch,
  buildDpOfficeOverview,
  buildEsocialEventPayload,
  calculateTerminationValues,
  calculateVacationValues,
  checkEmployeeCpfConflict,
  computeCompanyPayrollBatch,
  computeEmployeePayrollLine,
  evaluateEmployeeVacationAlert,
  generateNextMatricula,
  maskCpfLgpd,
  validatePisNis,
} from './dpCalculations';
import { createSeededState } from './finance';
import { isolatePortalAppState } from './companyScope';
import { Client, HrEmployee, HrTimeRecord } from '../types/apex';

const clientA: Client = {
  id: 'cli-a',
  codigo: 'CLI-0010',
  nome: 'Alpha Comércio Ltda',
  doc: '11.222.333/0001-81',
  regime: 'simples_nacional',
  email: 'alpha@teste.com',
  tel: '(68) 99999-1111',
  end: 'Rua A, 10',
  obs: '',
};

const clientB: Client = {
  id: 'cli-b',
  codigo: 'CLI-0011',
  nome: 'Beta Serviços S/A',
  doc: '33.000.167/0001-01',
  regime: 'lucro_presumido',
  email: 'beta@teste.com',
  tel: '(68) 99999-2222',
  end: 'Rua B, 20',
  obs: '',
};

const empA1: HrEmployee = {
  id: 'emp-a1',
  cli: 'cli-a',
  matricula: 'MAT-0001',
  nome: 'Carlos Eduardo',
  cpf: '529.982.247-25',
  pis: '120.12345.67-9',
  cargo: 'Analista Comercial',
  cbo: '4110-10',
  tipoContrato: 'clt',
  dataAdmissao: '2024-01-10',
  salario: 3000,
  cargaHorariaMensal: 220,
  valeTransporte: true,
  status: 'ativo',
  documentos: [],
  origem: 'escritorio',
  criadoEm: '2024-01-10',
};

const empB1: HrEmployee = {
  id: 'emp-b1',
  cli: 'cli-b',
  matricula: 'MAT-0001',
  nome: 'Fernanda Lima',
  cpf: '111.444.777-35',
  cargo: 'Coordenadora Financeira',
  cbo: '1421-05',
  tipoContrato: 'clt',
  dataAdmissao: '2023-03-01',
  salario: 5000,
  cargaHorariaMensal: 220,
  periculosidade: true,
  status: 'ativo',
  documentos: [],
  origem: 'escritorio',
  criadoEm: '2023-03-01',
};

test('duplicate CPF guard blocks same-company duplicate and flags distinct-company legitimate bond', () => {
  const sameCompany = checkEmployeeCpfConflict([empA1, empB1], [clientA, clientB], '52998224725', 'cli-a');
  assert.equal(sameCompany.hasSameCompanyDuplicate, true);
  assert.equal(sameCompany.sameCompanyEmployee?.id, 'emp-a1');

  const otherCompany = checkEmployeeCpfConflict([empA1, empB1], [clientA, clientB], '52998224725', 'cli-b');
  assert.equal(otherCompany.hasSameCompanyDuplicate, false);
  assert.equal(otherCompany.otherCompanyBonds.length, 1);
  assert.equal(otherCompany.otherCompanyBonds[0].clientId, 'cli-a');

  // Editing the same employee must not self-conflict
  const editingSelf = checkEmployeeCpfConflict([empA1], [clientA], '52998224725', 'cli-a', 'emp-a1');
  assert.equal(editingSelf.hasSameCompanyDuplicate, false);
});

test('multi-company collective payroll strictly isolates companies and computes overtime, DSR, INSS, IRRF, FGTS, and employer charges', () => {
  const timeRecords: HrTimeRecord[] = [
    {
      id: 'tr-1',
      cli: 'cli-a',
      employeeId: 'emp-a1',
      competencia: '2026-12',
      horasNormais: 220,
      horasExtras50: 10,
      horasExtras100: 0,
      adicionalNoturnoHoras: 0,
      faltasDias: 0,
      atrasosMinutos: 0,
      comissoesValor: 300,
      outrosAdicionaisValor: 0,
      adiantamentoValor: 0,
      outrosDescontosValor: 0,
      bancoHorasSaldoAnterior: 0,
      bancoHorasCredito: 4,
      bancoHorasDebito: 1,
      bancoHorasSaldoAtual: 3,
      atualizadoEm: '2026-12-07',
      atualizadoPor: 'Auditor',
    },
  ];

  // Process only Client A (Simples Nacional: employer INSS patronal = 0)
  const batchA = computeCompanyPayrollBatch({
    client: clientA,
    employees: [empA1, empB1],
    timeRecords,
    competencia: '2026-12',
    tipo: 'mensal',
    createdBy: 'Auditor',
    today: '2026-12-07',
  });

  assert.equal(batchA.cli, 'cli-a');
  assert.equal(batchA.linhas.length, 1);
  assert.equal(batchA.linhas[0].employeeId, 'emp-a1');
  assert.ok(batchA.linhas[0].horasExtras50Valor > 0);
  assert.ok(batchA.linhas[0].dsrValor > 0);
  assert.equal(batchA.linhas[0].valeTransporteDesconto, 180);
  assert.equal(batchA.totalInssPatronal, 0);
  assert.ok(batchA.totalFgts > 0);

  // Process Client B (Lucro Presumido: 20% patronal + RAT + Terceiros, plus 30% periculosidade)
  const batchB = computeCompanyPayrollBatch({
    client: clientB,
    employees: [empA1, empB1],
    timeRecords,
    competencia: '2026-12',
    tipo: 'mensal',
    createdBy: 'Auditor',
    today: '2026-12-07',
  });

  assert.equal(batchB.cli, 'cli-b');
  assert.equal(batchB.linhas.length, 1);
  assert.equal(batchB.linhas[0].employeeId, 'emp-b1');
  assert.equal(batchB.linhas[0].periculosidadeValor, 1500);
  assert.ok(batchB.totalInssPatronal > 0);
  assert.ok(batchB.totalRatTerceiros > 0);

  const guidesB = buildCompanyChargesFromBatch(batchB, clientB, 'Auditor', '2026-12-07');
  assert.ok(guidesB.some((g) => g.tipo === 'fgts_digital' && g.valor === batchB.totalFgts));
  assert.ok(guidesB.some((g) => g.tipo === 'dctfweb_inss' && g.valor > batchB.totalInssSegurados));
  assert.ok(guidesB.some((g) => g.tipo === 'esocial_fechamento'));
});

test('vacation + abono pecuniario calculation keeps abono tax-exempt and detects overdue vacation windows', () => {
  const vac = calculateVacationValues({
    salario: 3000,
    diasGozo: 20,
    abonoPecuniarioDias: 10,
    adiantar13: true,
    dependentes: 0,
    tipoContrato: 'clt',
  });

  assert.equal(vac.valorFerias, 2000);
  assert.equal(vac.tercoConstitucional, 666.67);
  assert.equal(vac.valorAbono, 1000);
  assert.equal(vac.tercoAbono, 333.33);
  assert.equal(vac.valorAdiantamento13, 1500);
  // FGTS only over taxable vacation + 1/3 (2666.67 * 8% = 213.33), not abono
  assert.equal(vac.valorFgts, 213.33);
  assert.ok(vac.valorLiquido > 4000);

  const alert = evaluateEmployeeVacationAlert(empA1, [], '2026-12-07');
  assert.ok(alert);
  assert.equal(alert?.situacao, 'vencida');
});

test('TRCT termination calculates Lei 12.506 notice days, 40% / 20% FGTS fine, and 10-day Art. 477 deadline', () => {
  const semJusta = calculateTerminationValues({
    employee: empB1,
    motivo: 'sem_justa_causa',
    avisoPrevio: 'indenizado',
    dataAviso: '2026-12-07',
    dataDesligamento: '2026-12-07',
    saldoFgtsBase: 10000,
  });
  // Admitted 2023-03-01 -> 3 full years -> 30 + 9 = 39 days notice
  assert.equal(semJusta.diasAvisoPrevio, 39);
  assert.equal(semJusta.multaFgtsPercent, 40);
  assert.equal(semJusta.multaFgtsValor, 4000);
  assert.equal(semJusta.prazoPagamento, '2026-12-17');
  assert.ok(semJusta.valorLiquidoTrct > 0);

  const acordo = calculateTerminationValues({
    employee: empB1,
    motivo: 'acordo',
    avisoPrevio: 'indenizado',
    dataAviso: '2026-12-07',
    dataDesligamento: '2026-12-07',
    saldoFgtsBase: 10000,
  });
  assert.equal(acordo.multaFgtsPercent, 20);
  assert.equal(acordo.multaFgtsValor, 2000);
  assert.equal(acordo.avisoPrevioIndenizado, Math.round((semJusta.avisoPrevioIndenizado / 2) * 100) / 100);
});

test('eSocial S-1.3 XML generator enforces validation and never fabricates transmitted/accepted status', () => {
  const validEvent = buildEsocialEventPayload({
    code: 'S-2200',
    client: clientA,
    employee: empA1,
    competencia: '2026-12',
    ambiente: 'producao',
    procuracaoInfo: 'Procuração e-CAC APEX',
    createdBy: 'Auditor',
    today: '2026-12-07',
  });
  assert.equal(validEvent.status, 'validado_pronto');
  assert.equal(validEvent.protocolo, undefined);
  assert.ok(validEvent.xmlPayload.includes('evtAdmissao/v_S_01_03_00'));
  assert.ok(validEvent.xmlPayload.includes('<cpfTrab>52998224725</cpfTrab>'));

  // Missing certificate/procuracao and cross-company employee must fail validation
  const invalidEvent = buildEsocialEventPayload({
    code: 'S-2200',
    client: clientA,
    employee: empB1,
    competencia: '2026-12',
    ambiente: 'producao',
    createdBy: 'Auditor',
    today: '2026-12-07',
  });
  assert.equal(invalidEvent.status, 'erro_validacao');
  assert.ok(invalidEvent.rejeicoes.length >= 2);
});

test('office overview aggregates portfolio metrics accurately and Client Area isolation strips internal DP collections', () => {
  const state = createSeededState();
  state.c = [clientA, clientB];
  state.hrEmployees = [empA1, empB1];
  const batchA = computeCompanyPayrollBatch({
    client: clientA,
    employees: state.hrEmployees,
    timeRecords: [],
    competencia: '2026-12',
    tipo: 'mensal',
    createdBy: 'Auditor',
    today: '2026-12-07',
  });
  state.hrPayrollBatches = [batchA];
  state.hrCharges = buildCompanyChargesFromBatch(batchA, clientA, 'Auditor', '2026-12-07');
  state.hrEsocialEvents = [
    buildEsocialEventPayload({
      code: 'S-1299',
      client: clientA,
      batch: batchA,
      competencia: '2026-12',
      ambiente: 'producao',
      procuracaoInfo: 'Procuração APEX',
      createdBy: 'Auditor',
      today: '2026-12-07',
    }),
  ];

  const overview = buildDpOfficeOverview(state, '2026-12-07', '2026-12');
  assert.equal(overview.totalCompaniesServed, 2);
  assert.equal(overview.totalActiveEmployees, 2);
  assert.equal(overview.payrollsInProcessingCount, 1);
  assert.equal(overview.pendingOrRejectedEsocialCount, 1);
  assert.ok(overview.pendingGuidesCount >= 3);

  // Client Area isolation MUST strip all internal DP data
  const portalState = isolatePortalAppState(state, 'cli-a');
  assert.equal(portalState.hrPayrollBatches?.length, 0);
  assert.equal(portalState.hrEsocialEvents?.length, 0);
  assert.equal(portalState.hrCharges?.length, 0);
  assert.equal(portalState.hrTerminations?.length, 0);
  assert.equal(portalState.hrVacations?.length, 0);
  assert.equal(portalState.hrLeaves?.length, 0);
  assert.equal(portalState.hrAuditLogs?.length, 0);
});

test('LGPD CPF mask, matricula generator, and PIS validator work deterministically', () => {
  assert.equal(maskCpfLgpd('529.982.247-25'), '***.982.247-**');
  assert.equal(generateNextMatricula([empA1], 'cli-a'), 'MAT-0002');
  assert.equal(generateNextMatricula([empA1], 'cli-b'), 'MAT-0001');
  assert.equal(validatePisNis('120.79325.49-5'), true);
  assert.equal(validatePisNis('120.79325.49-4'), false);
  assert.equal(validatePisNis('111.11111.11-1'), false);

  const lowSalaryAlert = computeEmployeePayrollLine({
    employee: { ...empA1, salario: 1000, cbo: '' },
    regime: 'simples_nacional',
    kind: 'mensal',
  });
  assert.ok(lowSalaryAlert.alertasLegais.length >= 2);
});
