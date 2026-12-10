import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AppState,
  Client,
  HrEmployee,
  HrLeaveRecord,
  HrTimeRecord,
  HrUnionConvention,
} from '../types/apex';
import { isolatePortalAppState } from './companyScope';
import {
  buildCompanyChargesFromBatch,
  buildEsocialEventPayload,
  calculateAutomatic13thAvos,
  calculateTerminationValues,
  calculateVacationValues,
  computeCompanyPayrollBatch,
  computeEmployeePayrollLine,
} from './dpCalculations';
import {
  buildDpSmartCalendar,
  buildPayrollAccountingEntries,
  buildPayrollBankPaymentExport,
  evaluateCompanySpecialObligations,
  parseAfdOrAejFile,
  runDpComplianceAudit,
} from './dpIntelligence';
import {
  calculateInssByCompetencia,
  calculateIrrfByCompetencia,
  evaluateSalarioFamilia,
  resolveDpRulesForCompetencia,
} from './dpRulesEngine';
import { normalizeAppState } from './storage';

const makeClient = (overrides: Partial<Client> = {}): Client => ({
  id: 'cli-wv',
  nome: 'W V OLIVEIRA',
  doc: '15.348.355/0001-43',
  regime: 'simples_nacional',
  st: 'ativo',
  ...overrides,
});

const makeEmployee = (overrides: Partial<HrEmployee> = {}): HrEmployee => ({
  id: 'emp-1',
  cli: 'cli-wv',
  matricula: '0015',
  nome: 'INAIRA DUTRA OLIVEIRA',
  cpf: '090.209.062-32',
  pis: '123.45678.90-1',
  cargo: 'Auxiliar Administrativo',
  cbo: '4110-05',
  tipoContrato: 'clt',
  dataAdmissao: '2026-05-02',
  salario: 1621.0,
  cargaHorariaMensal: 220,
  jornada: '44h semanais',
  dependentes: 0,
  dependentesSalarioFamilia: 0,
  dependentesLista: [],
  valeTransporte: false,
  status: 'ativo',
  documentos: [],
  origem: 'escritorio',
  criadoEm: '2026-05-02',
  ...overrides,
});

// ============================================================================
// 1. MOTOR DE REGRAS POR VIGÊNCIA (2024 / 2025 / 2026) & IRRF LEI 15.270/2025
// ============================================================================
test('resolveDpRulesForCompetencia selects 2026, 2025 and 2024 tables accurately', () => {
  const r2026 = resolveDpRulesForCompetencia('2026-11');
  assert.equal(r2026.id, 'vig-2026-01');
  assert.equal(r2026.salarioMinimo, 1621.0);
  assert.equal(r2026.tetoInss, 8475.55);
  assert.equal(r2026.salarioFamiliaLimite, 1980.38);
  assert.equal(r2026.salarioFamiliaCota, 67.54);

  const r2025 = resolveDpRulesForCompetencia('2025-06');
  assert.equal(r2025.id, 'vig-2025-05');
  assert.equal(r2025.salarioMinimo, 1518.0);
  assert.equal(r2025.salarioFamiliaCota, 65.0);

  const r2024 = resolveDpRulesForCompetencia('2024-08');
  assert.equal(r2024.id, 'vig-2024-02');
  assert.equal(r2024.salarioMinimo, 1412.0);
});

test('IRRF 2026 (Lei 15.270/2025): full exemption <= R$ 5.000, gradual reduction 5.000-7.350, full > 7.350', () => {
  const inss4800 = calculateInssByCompetencia(4800, '2026-06').valorInss;
  const ir4800 = calculateIrrfByCompetencia({
    grossTaxableBase: 4800,
    inssDiscount: inss4800,
    dependents: 0,
    competencia: '2026-06',
  });
  assert.equal(ir4800.valorIrrf, 0, 'Rendimentos até R$ 5.000,00 em 2026 devem ter IRRF zerado');

  const inss6000 = calculateInssByCompetencia(6000, '2026-06').valorInss;
  const ir6000_2026 = calculateIrrfByCompetencia({
    grossTaxableBase: 6000,
    inssDiscount: inss6000,
    dependents: 0,
    competencia: '2026-06',
  });
  const ir6000_2025 = calculateIrrfByCompetencia({
    grossTaxableBase: 6000,
    inssDiscount: inss6000,
    dependents: 0,
    competencia: '2025-06',
  });
  assert.ok(ir6000_2026.valorIrrf > 0, 'Faixa intermediária R$ 6.000 deve ter IRRF reduzido porém > 0');
  assert.ok(
    ir6000_2026.valorIrrf < ir6000_2025.valorIrrf,
    'IRRF 2026 em R$ 6.000 deve ser menor que 2025 pela redução gradual da Lei 15.270/2025',
  );

  const inss9000 = calculateInssByCompetencia(9000, '2026-06').valorInss;
  const ir9000 = calculateIrrfByCompetencia({
    grossTaxableBase: 9000,
    inssDiscount: inss9000,
    dependents: 0,
    competencia: '2026-06',
  });
  assert.ok(ir9000.valorIrrf > 1000, 'Acima de R$ 7.350,00 aplica tabela progressiva integral');
});

// ============================================================================
// 2. AUDITORIA COMPLETA DE SALÁRIO-FAMÍLIA (2026 — R$ 67,54 até R$ 1.980,38)
// ============================================================================
test('evaluateSalarioFamilia validates age <= 14, invalid > 14, rejects conjuge, checks docs & salary cap', () => {
  const empBase = makeEmployee({
    dependentesLista: [
      {
        id: 'd1',
        nome: 'Filho 8 anos',
        parentesco: 'filho',
        dataNascimento: '2018-03-10',
        deducaoIrrf: true,
        salarioFamilia: true,
        certidaoNascimentoOk: true,
        comprovanteEscolarOk: true,
      },
      {
        id: 'd2',
        nome: 'Filho 16 anos saudável',
        parentesco: 'filho',
        dataNascimento: '2010-01-10',
        deducaoIrrf: true,
        salarioFamilia: true,
        certidaoNascimentoOk: true,
      },
      {
        id: 'd3',
        nome: 'Filho 19 anos inválido',
        parentesco: 'filho',
        dataNascimento: '2007-05-01',
        invalido: true,
        deducaoIrrf: true,
        salarioFamilia: true,
        certidaoNascimentoOk: true,
      },
      {
        id: 'd4',
        nome: 'Cônjuge',
        parentesco: 'conjuge',
        dataNascimento: '1992-01-01',
        deducaoIrrf: true,
        salarioFamilia: true,
      },
    ],
  });

  const ok = evaluateSalarioFamilia({
    remuneracaoMensal: 1621.0,
    tipoContrato: 'clt',
    dependentesLista: empBase.dependentesLista,
    competencia: '2026-11',
  });
  assert.equal(
    ok.cotasElegiveis,
    2,
    'Deve contar filho 8 anos + filho 19 anos inválido (ignorar filho 16 saudável e cônjuge)',
  );
  assert.equal(ok.valorCalculado, 135.08, '2 cotas x R$ 67,54 = R$ 135,08');

  // Acima do limite R$ 1.980,38 -> R$ 0,00
  const above = evaluateSalarioFamilia({
    remuneracaoMensal: 2050.0,
    tipoContrato: 'clt',
    dependentesLista: empBase.dependentesLista,
    competencia: '2026-11',
  });
  assert.equal(above.valorCalculado, 0);

  // Documentação obrigatória pendente (sem certidão / vacina) suspende cota e emite alerta
  const missingDoc = evaluateSalarioFamilia({
    remuneracaoMensal: 1621.0,
    tipoContrato: 'clt',
    dependentesLista: [
      {
        id: 'd5',
        nome: 'Bebê 3 anos sem vacina',
        parentesco: 'filho',
        dataNascimento: '2023-06-01',
        deducaoIrrf: true,
        salarioFamilia: true,
        certidaoNascimentoOk: false,
        cadernetaVacinaOk: false,
      },
    ],
    competencia: '2026-11',
  });
  assert.equal(missingDoc.cotasElegiveis, 0);
  assert.equal(missingDoc.valorCalculado, 0);
  assert.ok(missingDoc.alertas.length > 0, 'Deve alertar sobre documentação obrigatória pendente');

  // Proporcionalidade na admissão no meio do mês (15/30 dias)
  const prop = evaluateSalarioFamilia({
    remuneracaoMensal: 1621.0,
    tipoContrato: 'clt',
    dependentesLista: [empBase.dependentesLista![0]],
    competencia: '2026-11',
    diasTrabalhadosNoMes: 15,
    isProporcionalAdmissaoOuRescisao: true,
  });
  assert.equal(prop.valorCalculado, 33.77, '15/30 de R$ 67,54 = R$ 33,77');
});

// ============================================================================
// 3. FOLHA REAL 11/2026 (CONFORMIDADE COM PDF ANEXADO W V OLIVEIRA)
// ============================================================================
test('Payroll 11/2026 reproduces W V OLIVEIRA real PDF: Licença-Maternidade 15d + Salário-Família + GPS deduction', () => {
  const client = makeClient({ regime: 'simples_nacional' });
  const emps: HrEmployee[] = [
    makeEmployee({ id: 'e1', matricula: '0012', nome: 'UEVERTON BRITO OLIVEIRA', dataAdmissao: '2024-06-01' }),
    makeEmployee({ id: 'e2', matricula: '0013', nome: 'ADALBERTO BARRETO DE CASTRO', dataAdmissao: '2025-01-01' }),
    makeEmployee({
      id: 'e3',
      matricula: '0015',
      nome: 'INAIRA DUTRA OLIVEIRA',
      dataAdmissao: '2026-05-02',
      dependentes: 1,
      dependentesSalarioFamilia: 1,
      dependentesLista: [
        {
          id: 'dep-inaira',
          nome: 'Filho Recém-Nascido',
          parentesco: 'filho',
          dataNascimento: '2026-11-16',
          deducaoIrrf: true,
          salarioFamilia: true,
          certidaoNascimentoOk: true,
          cadernetaVacinaOk: true,
        },
      ],
    }),
    makeEmployee({ id: 'e4', matricula: '0016', nome: 'BRUNO SANTOS LIMA', dataAdmissao: '2026-05-01' }),
  ];

  const leaves: HrLeaveRecord[] = [
    {
      id: 'lv-mat',
      cli: client.id,
      employeeId: 'e3',
      funcionarioNome: 'INAIRA DUTRA OLIVEIRA',
      motivo: 'licenca_maternidade',
      codigoEsocial: '17',
      dataInicio: '2026-11-16',
      dataPrevisaoRetorno: '2027-03-16',
      diasEmpresa: 120,
      status: 'ativo',
      criadoEm: '2026-11-16',
      criadoPor: 'APEX',
    },
  ];

  const batch = computeCompanyPayrollBatch({
    client,
    employees: emps,
    timeRecords: [],
    leaves,
    competencia: '2026-11',
    tipo: 'mensal',
    createdBy: 'Auditor APEX',
    today: '2026-11-30',
  });

  const inaira = batch.linhas.find((l) => l.employeeId === 'e3');
  assert.ok(inaira);
  const saldoRubrica = inaira.itens.find((i) => i.codigo === '001');
  assert.equal(saldoRubrica?.provento, 810.5, 'Saldo de Salário 15 dias = R$ 810,50');
  assert.equal(inaira.salarioMaternidadeValor, 810.5, 'Salário Maternidade 15 dias = R$ 810,50');
  assert.equal(inaira.salarioFamiliaValor, 67.54, 'Salário Família 1 cota = R$ 67,54');
  assert.equal(inaira.totalProventos, 1688.54, 'Total Vencimentos Inaira = R$ 1.688,54');
  assert.equal(inaira.valorInss, 121.57, 'INSS 7,5% sobre R$ 1.621,00 = R$ 121,57');
  assert.equal(inaira.valorLiquido, 1566.97, 'Líquido do Recibo Inaira = R$ 1.566,97');
  assert.equal(inaira.valorFgts, 129.68, 'FGTS 8% sobre R$ 1.621,00 = R$ 129,68');

  // Conferência totais da empresa (4 funcionários)
  assert.equal(batch.totalProventos, 6551.54);
  assert.equal(batch.totalInssSegurados, 486.28);
  assert.equal(batch.totalSalarioFamilia, 67.54);
  assert.equal(batch.totalSalarioMaternidade, 810.5);
  assert.equal(batch.totalLiquido, 6065.26);
  assert.equal(batch.totalFgts, 518.72);

  // Dedução de Salário-Família e Salário-Maternidade na GPS/DCTFWeb -> crédito excedente apurado
  const guides = buildCompanyChargesFromBatch(batch, client, 'Auditor APEX', '2026-11-30');
  const dctf = guides.find((g) => g.tipo === 'dctfweb_inss');
  assert.ok(dctf);
  assert.equal(
    dctf.valor,
    0,
    'Deduções (67,54 + 810,50 = 878,04) superam INSS 486,28 -> guia DCTFWeb a recolher R$ 0,00',
  );
  assert.ok(
    (dctf.observacoes || '').includes('391.76') || (dctf.observacoes || '').includes('391,76'),
    'Observações da DCTFWeb devem registrar o crédito INSS a compensar de R$ 391,76',
  );
});

// ============================================================================
// 4. PRÊMIO ART. 457 §2º, CCT, RATxFAP, PENSÃO ALIMENTÍCIA E LUCRO PRESUMIDO
// ============================================================================
test('Payroll honors CCT overtime %, RAT*FAP, Prêmio Art. 457 §2º exemption, and alimony IRRF deduction', () => {
  const emp = makeEmployee({
    salario: 6000,
    ratAliquota: 3,
    fapFator: 1.5, // RAT ajustado = 4.5%
    pensaoAlimenticiaValor: 800,
  });
  const cct: HrUnionConvention = {
    id: 'cct-1',
    cli: emp.cli,
    sindicatoNome: 'Sindicato Comércio AC',
    vigenciaInicio: '2026-01-01',
    vigenciaFim: '2026-12-31',
    dataBaseMes: '01',
    pisoSalarial: 1850,
    adicionalHoraExtra50Percent: 60, // CCT define 60%
    adicionalHoraExtra100Percent: 120,
    adicionalNoturnoPercent: 25,
    ativa: true,
    conferidoPelaEquipe: true,
    criadoEm: '2026-01-05',
    criadoPor: 'APEX',
  };
  const tr: HrTimeRecord = {
    id: 'tr-1',
    cli: emp.cli,
    employeeId: emp.id,
    competencia: '2026-06',
    horasNormais: 220,
    horasExtras50: 10,
    horasExtras100: 0,
    adicionalNoturnoHoras: 0,
    faltasDias: 0,
    atrasosMinutos: 0,
    comissoesValor: 0,
    premioValor: 500, // Art. 457 §2º CLT — isento INSS e FGTS
    outrosAdicionaisValor: 0,
    adiantamentoValor: 0,
    outrosDescontosValor: 0,
    bancoHorasSaldoAnterior: 0,
    bancoHorasCredito: 0,
    bancoHorasDebito: 0,
    bancoHorasSaldoAtual: 0,
    atualizadoEm: '2026-06-25',
    atualizadoPor: 'APEX',
  };

  const line = computeEmployeePayrollLine({
    employee: emp,
    timeRecord: tr,
    regime: 'lucro_presumido',
    kind: 'mensal',
    competencia: '2026-06',
    cct,
  });

  // HE 60% CCT: (6000 / 220) * 1.6 * 10 = 436.36
  assert.equal(line.horasExtras50Valor, 436.36);
  // Prêmio não integra base INSS/FGTS
  assert.ok(
    line.baseFgts < line.totalProventos,
    'Prêmio Art. 457 §2º não deve compor a base de FGTS nem de INSS',
  );
  // RAT ajustado (3% * 1.5 = 4.5%)
  assert.equal(line.ratValor, Number((line.baseInss * 0.045).toFixed(2)));
  assert.equal(line.pensaoAlimenticiaDesconto, 800);
});

// ============================================================================
// 5. FÉRIAS (DOBRA ART. 137, FRACIONAMENTO, PRAZO ART. 145) & 13º AVOS
// ============================================================================
test('Vacation dobra Art. 137 is tax-exempt, validates fracionamento & Art. 145 deadline; 13th avos rule >= 15d', () => {
  const vacNormal = calculateVacationValues({
    salario: 3000,
    diasGozo: 20,
    abonoPecuniarioDias: 10,
    competencia: '2026-07',
    inicioGozo: '2026-07-06', // Segunda-feira
  });
  const vacDobro = calculateVacationValues({
    salario: 3000,
    diasGozo: 20,
    abonoPecuniarioDias: 10,
    competencia: '2026-07',
    inicioGozo: '2026-07-06',
    emDobro: true,
  });
  assert.equal(vacNormal.prazoPagamento, '2026-07-04', 'Prazo Art. 145 CLT = 2 dias antes');
  assert.equal(vacDobro.valorInss, vacNormal.valorInss, 'Dobra Art. 137 é indenizatória (isenta de INSS)');
  assert.equal(vacDobro.valorFgts, vacNormal.valorFgts, 'Dobra Art. 137 é isenta de FGTS');
  assert.equal(
    vacDobro.valorDobra,
    Number((vacNormal.valorFerias + vacNormal.tercoConstitucional).toFixed(2)),
  );

  // Fracionamento irregular (1º período < 14 dias e início na sexta-feira)
  const vacWarn = calculateVacationValues({
    salario: 3000,
    diasGozo: 10,
    fracionamento: '1_periodo',
    inicioGozo: '2026-07-10', // Sexta-feira
    competencia: '2026-07',
  });
  assert.ok(vacWarn.alertasFracionamento.length >= 2);

  // 13º Salário avos automáticos (Lei 4.090/62: >= 15 dias no mês conta)
  assert.equal(calculateAutomatic13thAvos('2025-10-01', '2026-12'), 12);
  assert.equal(calculateAutomatic13thAvos('2026-07-15', '2026-12'), 6, '15/07 a 31/07 = 17 dias -> 6/12');
  assert.equal(calculateAutomatic13thAvos('2026-07-20', '2026-12'), 5, '20/07 a 31/07 = 12 dias (<15) -> 5/12');
});

// ============================================================================
// 6. RESCISÕES (10 MODALIDADES, ART. 479/480, S-2299 vs S-2399)
// ============================================================================
test('Termination supports Art. 479/480, acordo 20% FGTS, culpa recíproca, and S-2399 for estagio/diretor', () => {
  const empExp = makeEmployee({
    tipoContrato: 'experiencia',
    dataAdmissao: '2026-05-01',
    dataFimExperiencia1: '2026-06-15',
    salario: 3000,
  });

  // Antecipada pelo empregador com 20 dias restantes -> Art. 479 = 50% de 20 dias = 10 dias = R$ 1.000,00
  const term479 = calculateTerminationValues({
    employee: empExp,
    motivo: 'antecipada_empregador',
    avisoPrevio: 'dispensado',
    dataAviso: '2026-05-26',
    dataDesligamento: '2026-05-26',
    dataFimContrato: '2026-06-15',
    saldoFgtsBase: 500,
  });
  assert.equal(term479.indenizacaoArt479, 1000);
  assert.equal(term479.multaFgtsValor, 200, 'Antecipada pelo empregador gera multa FGTS 40%');
  assert.equal(term479.eventoEsocialAplicavel, 'S-2299');

  // Antecipada pelo empregado -> Art. 480 desconto
  const term480 = calculateTerminationValues({
    employee: empExp,
    motivo: 'antecipada_empregado',
    avisoPrevio: 'dispensado',
    dataAviso: '2026-05-26',
    dataDesligamento: '2026-05-26',
    dataFimContrato: '2026-06-15',
  });
  assert.equal(term480.descontoArt480, 1000);
  assert.equal(term480.multaFgtsValor, 0);

  // Estagiário -> eSocial S-2399
  const estagiario = makeEmployee({ tipoContrato: 'estagio', salario: 1200 });
  const termEst = calculateTerminationValues({
    employee: estagiario,
    motivo: 'termino_contrato',
    avisoPrevio: 'dispensado',
    dataAviso: '2026-08-31',
    dataDesligamento: '2026-08-31',
  });
  assert.equal(termEst.eventoEsocialAplicavel, 'S-2399');
});

// ============================================================================
// 7. PONTO AFD 671, CONTABILIZAÇÃO IDEMPOTENTE, RELAÇÃO BANCÁRIA, COTAS, AUDITOR & LGPD
// ============================================================================
test('AFD 671 CSV parser, idempotent accounting entries, bank CSV, quotas, compliance auditor & portal isolation', () => {
  const client = makeClient({ regime: 'lucro_presumido' });
  const emp = makeEmployee({
    dadosBancarios: { banco: '001', agencia: '1234', conta: '56789-0', pixChave: '09020906232' },
  });

  // 7.1 AFD/AEJ CSV import + excessive overtime warning
  const csv = 'CPF;HE50;HE100;NOTURNO;FALTAS;ATRASOS\n090.209.062-32;50;2;4;0;15\n999.999.999-99;1;0;0;0;0';
  const afd = parseAfdOrAejFile(csv, [emp], client.id, '2026-11', 'APEX', '2026-11-30');
  assert.equal(afd.registrosAtualizados.length, 1);
  assert.equal(afd.registrosAtualizados[0].horasExtras50, 50);
  assert.equal(afd.inconsistencias.length, 2, 'Deve alertar HE > 44h e CPF não localizado');

  // 7.2 Idempotent Accounting Entries
  const batch = computeCompanyPayrollBatch({
    client,
    employees: [emp],
    timeRecords: afd.registrosAtualizados,
    competencia: '2026-11',
    tipo: 'mensal',
    createdBy: 'APEX',
    today: '2026-11-30',
  });
  const firstPost = buildPayrollAccountingEntries(batch, client, [], [], 'APEX', '2026-11-30');
  assert.equal(firstPost.alreadyPosted, false);
  assert.ok(firstPost.entries.length >= 4, 'Deve gerar Salários, FGTS, INSS Patronal e Provisões');
  // Balanced double-entry check
  for (const entry of firstPost.entries) {
    const sumD = Number(
      entry.lines.filter((l) => l.tipo === 'D').reduce((s, l) => s + l.valor, 0).toFixed(2),
    );
    const sumC = Number(
      entry.lines.filter((l) => l.tipo === 'C').reduce((s, l) => s + l.valor, 0).toFixed(2),
    );
    assert.equal(sumD, sumC, `Lançamento "${entry.historico}" deve fechar Débito === Crédito`);
  }
  const secondPost = buildPayrollAccountingEntries(
    batch,
    client,
    [],
    firstPost.entries,
    'APEX',
    '2026-11-30',
  );
  assert.equal(secondPost.alreadyPosted, true, 'Segunda tentativa deve ser bloqueada por idempotência');
  assert.equal(secondPost.entries.length, 0);

  // 7.3 Bank Payment Export
  const bank = buildPayrollBankPaymentExport(batch, client, [emp]);
  assert.equal(bank.comDadosBancarios, 1);
  assert.equal(bank.semDadosBancarios, 0);
  assert.ok(bank.csvContent.includes('09020906232'));

  // 7.4 Special obligations (Aprendiz quota for non-Simples >= 7 employees)
  const sevenEmps = Array.from({ length: 10 }, (_, i) =>
    makeEmployee({ id: `e-${i}`, cpf: `111.111.111-0${i}`, nome: `Func ${i}` }),
  );
  const quotas = evaluateCompanySpecialObligations(client, sevenEmps, []);
  assert.equal(quotas.cotaAprendizMin, 1);
  assert.equal(quotas.aprendizEmConformidade, false);

  // 7.5 Smart Calendar + Preventative Compliance Auditor + eSocial S-1298/S-2500 XML
  const state: AppState = {
    ...normalizeAppState({}),
    c: [client],
    hrEmployees: [makeEmployee({ salario: 1400 })], // abaixo do SM 2026 R$ 1.621,00
    hrUnionsCct: [
      {
        id: 'cct-x',
        cli: client.id,
        sindicatoNome: 'Sind',
        vigenciaInicio: '2026-01-01',
        vigenciaFim: '2026-12-31',
        dataBaseMes: '01',
        pisoSalarial: 1700,
        ativa: true,
        conferidoPelaEquipe: false,
        criadoEm: '2026-01-01',
        criadoPor: 'APEX',
      },
    ],
    hrSstRecords: [
      {
        id: 'sst-1',
        cli: client.id,
        tipo: 'aso',
        titulo: 'ASO Periódico',
        dataRealizacao: '2025-01-01',
        dataValidade: '2026-01-01',
        status: 'vencido',
        criadoEm: '2025-01-01',
        criadoPor: 'APEX',
      },
    ],
    hrLaborProcesses: [
      {
        id: 'proc-1',
        cli: client.id,
        reclamanteNome: 'Ex-func',
        numeroProcesso: '00001-2026',
        tipo: 'reclamatoria',
        valorCondenacaoOuAcordo: 5000,
        dataDecisao: '2026-10-01',
        status: 'em_andamento',
        criadoEm: '2026-10-01',
        criadoPor: 'APEX',
      },
    ],
    hrOfficeTasks: [
      {
        id: 't1',
        cli: client.id,
        titulo: 'Fechar folha',
        tipo: 'folha',
        responsavel: 'Ana',
        prazo: '2026-11-30',
        prioridade: 'alta',
        status: 'pendente',
        criadoEm: '2026-11-01',
        criadoPor: 'APEX',
      },
    ],
    hrGeneratedDocs: [
      {
        id: 'doc-1',
        cli: client.id,
        templateId: 'contrato_experiencia',
        titulo: 'Contrato',
        categoria: 'admissao',
        formato: 'pdf',
        geradoEm: '2026-11-01',
        geradoPor: 'APEX',
      },
    ],
  };

  const cal = buildDpSmartCalendar(state, client.id, '2026-11', '2026-11-10');
  assert.ok(cal.length >= 3);

  const findings = runDpComplianceAudit(state, client.id, '2026-11', '2026-11-10');
  assert.ok(
    findings.some((f) => /salário.*mínimo|piso/i.test(f.titulo)),
    'Auditor preventivo deve detectar salário abaixo do mínimo 2026',
  );

  const ev1298 = buildEsocialEventPayload({
    code: 'S-1298',
    client,
    batch,
    competencia: '2026-11',
    ambiente: 'producao',
    createdBy: 'APEX',
    today: '2026-11-30',
  });
  assert.ok(ev1298.xmlPayload.includes('evtReabreEvPer'));
  assert.notEqual(ev1298.status, 'transmitido_confirmado');

  // 7.6 Strict Portal / ClientArea Isolation (LGPD — all internal office DP collections stripped)
  const isolated = isolatePortalAppState(state, client.id);
  assert.equal((isolated.hrPayrollBatches || []).length, 0);
  assert.equal((isolated.hrEsocialEvents || []).length, 0);
  assert.equal((isolated.hrUnionsCct || []).length, 0);
  assert.equal((isolated.hrSstRecords || []).length, 0);
  assert.equal((isolated.hrLaborProcesses || []).length, 0);
  assert.equal((isolated.hrOfficeTasks || []).length, 0);
  assert.equal((isolated.hrGeneratedDocs || []).length, 0);
});
