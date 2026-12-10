import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAdmissionRecord,
  createTerminationRequest,
  filterMonthlyPayrolls,
  getHrDashboardStats,
  groupAttachmentsByCategory,
  transitionHrRequest,
} from './hr';
import { HrAttachment, HrMonthlyPayroll } from '../types/apex';

test('createAdmissionRecord creates employee in em_admissao and pending request with attachments', () => {
  const { employee, request } = createAdmissionRecord({
    cli: 'cli-1',
    nome: 'Carlos Eduardo Lima',
    cpf: '123.456.789-00',
    cargo: 'Analista Fiscal',
    tipoContrato: 'clt',
    dataAdmissao: '2026-12-01',
    salario: 3200,
    documentos: [
      {
        id: 'att-1',
        nome: 'rg-cpf-carlos.pdf',
        categoria: 'RG / CPF',
        aid: 'blob-1',
        url: 'blob:1',
        tam: 102400,
        enviadoPor: 'empresa',
        data: '2026-11-15',
      },
    ],
    ator: 'empresa',
    solicitanteNome: 'Maria Silva',
    today: '2026-11-15',
  });

  assert.equal(employee.status, 'em_admissao');
  assert.equal(employee.origem, 'empresa');
  assert.equal(employee.documentos.length, 1);

  assert.equal(request.tipo, 'admissao');
  assert.equal(request.status, 'pendente');
  assert.equal(request.employeeId, employee.id);
  assert.equal(request.anexos.length, 1);
  assert.equal(request.solicitadoPor, 'empresa');
});

test('transitionHrRequest concludes admission and activates employee, then handles termination lifecycle', () => {
  const { employee, request: admReq } = createAdmissionRecord({
    cli: 'cli-1',
    nome: 'Fernanda Alves',
    cpf: '987.654.321-11',
    cargo: 'Auxiliar Contábil',
    tipoContrato: 'clt',
    dataAdmissao: '2026-11-20',
    salario: 2200,
    documentos: [],
    ator: 'empresa',
    today: '2026-11-15',
  });

  // Office concludes admission with returned eSocial receipt attachment
  const concludedAdm = transitionHrRequest([employee], [admReq], {
    requestId: admReq.id,
    status: 'concluido',
    retornoEscritorio: 'Cadastro efetivado no eSocial S-2200.',
    responsavelEscritorio: 'Administrador Demo',
    novosAnexos: [
      {
        id: 'att-esocial',
        nome: 'recibo-s2200.pdf',
        categoria: 'Guias / eSocial',
        aid: 'blob-2',
        url: 'blob:2',
        tam: 42000,
        enviadoPor: 'escritorio',
        data: '2026-11-16',
      },
    ],
    today: '2026-11-16',
  });

  assert.equal(concludedAdm.employees[0].status, 'ativo');
  assert.equal(concludedAdm.employees[0].documentos.length, 1);
  assert.equal(concludedAdm.requests[0].status, 'concluido');

  // Company requests termination
  const termCreated = createTerminationRequest(concludedAdm.employees, {
    cli: 'cli-1',
    employeeId: employee.id,
    funcionarioNome: employee.nome,
    dataPrevista: '2026-12-10',
    motivoRescisao: 'sem_justa_causa',
    avisoPrevio: 'indenizado',
    observacoes: 'Enviar TRCT e guia GRRF.',
    anexos: [],
    ator: 'empresa',
    today: '2026-12-01',
  });

  assert.equal(termCreated.employees[0].status, 'em_rescisao');
  assert.equal(termCreated.request.tipo, 'rescisao');
  assert.equal(termCreated.request.status, 'pendente');

  // Cancel termination -> restores employee to ativo
  const cancelledTerm = transitionHrRequest(
    termCreated.employees,
    [...concludedAdm.requests, termCreated.request],
    {
      requestId: termCreated.request.id,
      status: 'cancelado',
      retornoEscritorio: 'Empresa desistiu do desligamento.',
      today: '2026-12-02',
    },
  );
  assert.equal(cancelledTerm.employees[0].status, 'ativo');
  assert.equal(cancelledTerm.employees[0].dataDesligamento, undefined);

  // Re-open & conclude termination -> marks employee desligado with dismissal date
  const concludedTerm = transitionHrRequest(cancelledTerm.employees, cancelledTerm.requests, {
    requestId: termCreated.request.id,
    status: 'concluido',
    retornoEscritorio: 'TRCT e guias emitidas.',
    today: '2026-12-10',
  });
  assert.equal(concludedTerm.employees[0].status, 'desligado');
  assert.equal(concludedTerm.employees[0].dataDesligamento, '2026-12-10');
});

test('getHrDashboardStats computes global and client-scoped counts accurately', () => {
  const adm1 = createAdmissionRecord({
    cli: 'cli-1',
    nome: 'João',
    cpf: '111',
    cargo: 'Vendedor',
    tipoContrato: 'clt',
    dataAdmissao: '2026-11-20',
    salario: 2000,
    documentos: [],
    ator: 'empresa',
    today: '2026-11-15',
  });
  const adm2 = createAdmissionRecord({
    cli: 'cli-2',
    nome: 'Paula',
    cpf: '222',
    cargo: 'Gerente',
    tipoContrato: 'clt',
    dataAdmissao: '2026-11-10',
    salario: 5000,
    documentos: [],
    ator: 'escritorio',
    ativarImediatamente: true,
    today: '2026-11-15',
  });

  const employees = [adm1.employee, adm2.employee];
  const requests = [adm1.request, adm2.request];

  const globalStats = getHrDashboardStats(employees, requests);
  assert.equal(globalStats.totalEmployees, 2);
  assert.equal(globalStats.activeCount, 1);
  assert.equal(globalStats.onboardingCount, 1);
  assert.equal(globalStats.openRequestsCount, 1);
  assert.equal(globalStats.completedRequestsCount, 1);

  const cli1Stats = getHrDashboardStats(employees, requests, 'cli-1');
  assert.equal(cli1Stats.totalEmployees, 1);
  assert.equal(cli1Stats.onboardingCount, 1);
  assert.equal(cli1Stats.openRequestsCount, 1);
});

test('filterMonthlyPayrolls sorts by competence descending and respects client and portal filters', () => {
  const payrolls: HrMonthlyPayroll[] = [
    {
      id: 'p1',
      cli: 'cli-1',
      competencia: '2026-10',
      titulo: 'Folha Mensal Regular',
      nome: 'folha-10.pdf',
      aid: 'a1',
      url: 'u1',
      tam: 100,
      enviadoPor: 'escritorio',
      data: '2026-10-30',
      vis: true,
    },
    {
      id: 'p2',
      cli: 'cli-1',
      competencia: '2026-11',
      titulo: '13º Salário — 1ª Parcela',
      nome: 'folha-11-13o.pdf',
      aid: 'a2',
      url: 'u2',
      tam: 200,
      enviadoPor: 'escritorio',
      data: '2026-11-15',
      vis: false,
    },
    {
      id: 'p3',
      cli: 'cli-2',
      competencia: '2026-11',
      titulo: 'Folha Mensal Regular',
      nome: 'folha-cli2.pdf',
      aid: 'a3',
      url: 'u3',
      tam: 300,
      enviadoPor: 'empresa',
      data: '2026-11-16',
      vis: true,
    },
  ];

  const allCli1 = filterMonthlyPayrolls(payrolls, { clientId: 'cli-1' });
  assert.deepEqual(
    allCli1.map((p) => p.id),
    ['p2', 'p1'],
  );

  const portalCli1 = filterMonthlyPayrolls(payrolls, { clientId: 'cli-1', portalOnly: true });
  assert.deepEqual(
    portalCli1.map((p) => p.id),
    ['p1'],
  );

  const stats = getHrDashboardStats([], [], 'cli-1', payrolls);
  assert.equal(stats.payrollsCount, 2);
});

test('groupAttachmentsByCategory groups files by category, orders canonical types first, and sorts items by date desc', () => {
  const attachments: HrAttachment[] = [
    {
      id: '1',
      nome: 'rg-frente.pdf',
      categoria: 'RG / CPF',
      aid: 'a1',
      url: 'u1',
      tam: 100,
      enviadoPor: 'empresa',
      data: '2026-11-01',
    },
    {
      id: '2',
      nome: 'holerite-out.pdf',
      categoria: 'Holerite',
      referencia: '10/2026',
      aid: 'a2',
      url: 'u2',
      tam: 200,
      enviadoPor: 'escritorio',
      data: '2026-11-05',
    },
    {
      id: '3',
      nome: 'holerite-nov.pdf',
      categoria: 'Holerite',
      referencia: '11/2026',
      aid: 'a3',
      url: 'u3',
      tam: 250,
      enviadoPor: 'escritorio',
      data: '2026-11-18',
    },
    {
      id: '4',
      nome: 'extrato-fgts.pdf',
      categoria: 'FGTS',
      aid: 'a4',
      url: 'u4',
      tam: 300,
      enviadoPor: 'escritorio',
      data: '2026-11-12',
    },
    {
      id: '5',
      nome: 'arquivo-legado.pdf',
      categoria: 'Categoria Personalizada',
      aid: 'a5',
      url: 'u5',
      tam: 150,
      enviadoPor: 'empresa',
      data: '2026-11-10',
    },
    {
      id: '6',
      nome: 'contrato-clt.pdf',
      categoria: 'Contrato',
      aid: 'a6',
      url: 'u6',
      tam: 500,
      enviadoPor: 'escritorio',
      data: '2026-11-02',
    },
  ];

  const groups = groupAttachmentsByCategory(attachments);
  assert.deepEqual(
    groups.map((g) => g.categoria),
    ['Holerite', 'Contrato', 'FGTS', 'RG / CPF', 'Categoria Personalizada'],
  );
  assert.deepEqual(
    groups[0].items.map((i) => i.id),
    ['3', '2'],
  );
  assert.equal(groups[0].items[0].referencia, '11/2026');
  assert.deepEqual(groupAttachmentsByCategory([]), []);
});


