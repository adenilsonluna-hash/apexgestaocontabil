import {
  AppState,
  Client,
  DpPayrollBatchKind,
  EsocialEventCode,
  HrChargeGuide,
  HrEmployee,
  HrEsocialEvent,
  HrLeaveReason,
  HrLeaveRecord,
  HrNoticeType,
  HrPayrollBatch,
  HrPayrollEmployeeLine,
  HrPayrollRubricLine,
  HrTerminationReason,
  HrTerminationRecord,
  HrTimeRecord,
  HrUnionConvention,
  HrVacationRecord,
  TaxRegime,
} from '../types/apex';
import { formatCpf, onlyDigits, validateCnpj, validateCpf } from './brDocuments';
import {
  calculateInssByCompetencia,
  calculateIrrfByCompetencia,
  evaluateSalarioFamilia,
  resolveDpRulesForCompetencia,
} from './dpRulesEngine';
import { roundCurrency } from './finance';
import { monthLabel, todayIso, uid } from './format';

const DEFAULT_2026_RULES = resolveDpRulesForCompetencia('2026-01');

export const DP_MINIMUM_WAGE = DEFAULT_2026_RULES.salarioMinimo; // R$ 1.621,00 (2026)
export const DP_SALARIO_FAMILIA_LIMIT = DEFAULT_2026_RULES.salarioFamiliaLimite; // R$ 1.980,38 (2026)
export const DP_SALARIO_FAMILIA_QUOTA = DEFAULT_2026_RULES.salarioFamiliaCota; // R$ 67,54 (2026)

export const DP_OFFICIAL_PORTALS = {
  esocialWeb: 'https://login.esocial.gov.br/',
  qualificacaoCadastral: 'https://consultacadastral.inss.gov.br/Esocial/pages/index.xhtml',
  fgtsDigital: 'https://fgtsdigital.sistema.gov.br/portal/login',
  dctfWebEcac: 'https://cav.receita.fazenda.gov.br/',
  rfbCpf: 'https://servicos.receita.fazenda.gov.br/servicos/cpf/consultasituacao/consultapublica.asp',
  empregadorWeb: 'https://sd.maisemprego.mte.gov.br/sdweb/empregadorweb/index.jsf',
  ctpsDigital: 'https://www.gov.br/pt-br/servicos/obter-a-carteira-de-trabalho',
} as const;

export const DP_PAYROLL_BATCH_KIND_LABELS: Record<DpPayrollBatchKind, string> = {
  mensal: 'Folha Mensal Regular',
  adiantamento: 'Adiantamento Salarial',
  decimo_terceiro_1: '13º Salário — 1ª Parcela',
  decimo_terceiro_2: '13º Salário — 2ª Parcela',
  ferias: 'Folha de Férias',
  pro_labore: 'Pró-Labore / Sócios',
  complementar: 'Folha Complementar / Diferenças',
};

export const DP_LEAVE_REASONS: Record<
  HrLeaveReason,
  { label: string; codigoEsocial: string; empresaDiasPadrao: number }
> = {
  auxilio_doenca: {
    label: 'Auxílio-Doença Previdenciário',
    codigoEsocial: '03',
    empresaDiasPadrao: 15,
  },
  acidente_trabalho: {
    label: 'Acidente / Doença do Trabalho',
    codigoEsocial: '01',
    empresaDiasPadrao: 15,
  },
  licenca_maternidade: {
    label: 'Licença-Maternidade (120 dias)',
    codigoEsocial: '17',
    empresaDiasPadrao: 120,
  },
  licenca_paternidade: {
    label: 'Licença-Paternidade (5 dias)',
    codigoEsocial: '19',
    empresaDiasPadrao: 5,
  },
  servico_militar: {
    label: 'Serviço Militar Obrigatório',
    codigoEsocial: '29',
    empresaDiasPadrao: 0,
  },
  licenca_sem_vencimento: {
    label: 'Licença / Afastamento sem Remuneração',
    codigoEsocial: '21',
    empresaDiasPadrao: 0,
  },
  outros: {
    label: 'Outro Afastamento Temporário',
    codigoEsocial: '37',
    empresaDiasPadrao: 0,
  },
};

export const ESOCIAL_EVENT_CATALOG: Record<
  EsocialEventCode,
  {
    titulo: string;
    grupo: 'Tabelas' | 'Não Periódicos' | 'Periódicos' | 'SST' | 'Processos Trabalhistas';
    schema: string;
  }
> = {
  'S-1000': {
    titulo: 'Informações do Empregador / Contribuinte',
    grupo: 'Tabelas',
    schema: 'evtInfoEmpregador/v_S_01_03_00',
  },
  'S-1005': {
    titulo: 'Tabela de Estabelecimentos e Obras',
    grupo: 'Tabelas',
    schema: 'evtTabEstab/v_S_01_03_00',
  },
  'S-1010': {
    titulo: 'Tabela de Rubricas da Folha',
    grupo: 'Tabelas',
    schema: 'evtTabRubrica/v_S_01_03_00',
  },
  'S-1020': {
    titulo: 'Tabela de Lotações Tributárias',
    grupo: 'Tabelas',
    schema: 'evtTabLotacao/v_S_01_03_00',
  },
  'S-2190': {
    titulo: 'Registro Preliminar de Trabalhador (Admissão Prévia)',
    grupo: 'Não Periódicos',
    schema: 'evtAdmPrelim/v_S_01_03_00',
  },
  'S-2200': {
    titulo: 'Cadastramento Inicial e Admissão de Trabalhador',
    grupo: 'Não Periódicos',
    schema: 'evtAdmissao/v_S_01_03_00',
  },
  'S-2205': {
    titulo: 'Alteração de Dados Cadastrais do Trabalhador',
    grupo: 'Não Periódicos',
    schema: 'evtAltCadastral/v_S_01_03_00',
  },
  'S-2206': {
    titulo: 'Alteração de Contrato de Trabalho',
    grupo: 'Não Periódicos',
    schema: 'evtAltContratual/v_S_01_03_00',
  },
  'S-2210': {
    titulo: 'Comunicação de Acidente de Trabalho (CAT)',
    grupo: 'SST',
    schema: 'evtCAT/v_S_01_03_00',
  },
  'S-2220': {
    titulo: 'Monitoramento da Saúde do Trabalhador (ASO)',
    grupo: 'SST',
    schema: 'evtMonit/v_S_01_03_00',
  },
  'S-2230': {
    titulo: 'Afastamento Temporário (Férias / Licenças)',
    grupo: 'Não Periódicos',
    schema: 'evtAfastTemp/v_S_01_03_00',
  },
  'S-2240': {
    titulo: 'Condições Ambientais do Trabalho — Agentes Nocivos (PPP)',
    grupo: 'SST',
    schema: 'evtExpRisco/v_S_01_03_00',
  },
  'S-2298': {
    titulo: 'Reintegração / Outros Provimentos',
    grupo: 'Não Periódicos',
    schema: 'evtReintegr/v_S_01_03_00',
  },
  'S-2299': {
    titulo: 'Desligamento / Rescisão Contratual (Empregado)',
    grupo: 'Não Periódicos',
    schema: 'evtDeslig/v_S_01_03_00',
  },
  'S-2300': {
    titulo: 'Trabalhador Sem Vínculo de Emprego (TSVE) — Início',
    grupo: 'Não Periódicos',
    schema: 'evtTSVInicio/v_S_01_03_00',
  },
  'S-2399': {
    titulo: 'Trabalhador Sem Vínculo de Emprego (TSVE) — Término',
    grupo: 'Não Periódicos',
    schema: 'evtTSVTermino/v_S_01_03_00',
  },
  'S-1200': {
    titulo: 'Remuneração de Trabalhador (RGPS)',
    grupo: 'Periódicos',
    schema: 'evtRemun/v_S_01_03_00',
  },
  'S-1202': {
    titulo: 'Remuneração de Servidor (RPPS)',
    grupo: 'Periódicos',
    schema: 'evtRmnRPPS/v_S_01_03_00',
  },
  'S-1210': {
    titulo: 'Pagamentos de Rendimentos do Trabalho',
    grupo: 'Periódicos',
    schema: 'evtPgtos/v_S_01_03_00',
  },
  'S-1298': {
    titulo: 'Reabertura dos Eventos Periódicos',
    grupo: 'Periódicos',
    schema: 'evtReabreEvPer/v_S_01_03_00',
  },
  'S-1299': {
    titulo: 'Fechamento dos Eventos Periódicos',
    grupo: 'Periódicos',
    schema: 'evtFechaEvPer/v_S_01_03_00',
  },
  'S-3000': {
    titulo: 'Exclusão de Eventos',
    grupo: 'Periódicos',
    schema: 'evtExclusao/v_S_01_03_00',
  },
  'S-2500': {
    titulo: 'Processo Trabalhista (Sentença / Acordo Judicial)',
    grupo: 'Processos Trabalhistas',
    schema: 'evtProcTrab/v_S_01_03_00',
  },
  'S-2501': {
    titulo: 'Informações de Tributos Decorrentes de Processo Trabalhista',
    grupo: 'Processos Trabalhistas',
    schema: 'evtContProc/v_S_01_03_00',
  },
};

export const COMMON_CBO_SUGGESTIONS: Array<{ codigo: string; titulo: string }> = [
  { codigo: '4110-05', titulo: 'Auxiliar de Escritório' },
  { codigo: '4110-10', titulo: 'Assistente Administrativo' },
  { codigo: '2522-10', titulo: 'Contador' },
  { codigo: '4131-10', titulo: 'Auxiliar de Contabilidade' },
  { codigo: '4131-15', titulo: 'Auxiliar de Faturamento' },
  { codigo: '2524-05', titulo: 'Analista de Recursos Humanos' },
  { codigo: '5211-10', titulo: 'Vendedor de Comércio Varejista' },
  { codigo: '4211-25', titulo: 'Operador de Caixa' },
  { codigo: '1421-05', titulo: 'Gerente Administrativo' },
  { codigo: '7823-05', titulo: 'Motorista de Carro de Passeio / Entregas' },
  { codigo: '5143-20', titulo: 'Faxineiro / Auxiliar de Serviços Gerais' },
  { codigo: '4141-05', titulo: 'Almoxarife / Estoquista' },
  { codigo: '7242-15', titulo: 'Soldador' },
  { codigo: '5199-05', titulo: 'Adesivador / Operador de Acabamento' },
];

export const ESOCIAL_CATEGORIES = [
  { codigo: '101', label: '101 — Empregado Geral (CLT / Experiência / Determinado)' },
  { codigo: '103', label: '103 — Empregado Aprendiz' },
  { codigo: '105', label: '105 — Empregado Contrato Prazo Determinado (Lei 9.601)' },
  { codigo: '106', label: '106 — Trabalhador Temporário (Lei 6.019/74)' },
  { codigo: '111', label: '111 — Empregado Contrato Intermitente' },
  { codigo: '722', label: '722 — Contribuinte Individual / Diretor / Pró-Labore' },
  { codigo: '901', label: '901 — Estagiário (Lei 11.788/08)' },
];

export const maskCpfLgpd = (cpf: string): string => {
  const digits = onlyDigits(cpf);
  if (digits.length !== 11) return cpf || '—';
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
};

export const validatePisNis = (raw: string): boolean => {
  const digits = onlyDigits(raw);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const weights = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * weights[i];
  }
  const rem = 11 - (sum % 11);
  const check = rem === 10 || rem === 11 ? 0 : rem;
  return check === Number(digits[10]);
};

export const generateNextMatricula = (
  employees: readonly HrEmployee[],
  clientId: string,
): string => {
  const companyEmps = employees.filter((e) => e.cli === clientId);
  let maxNum = 0;
  for (const emp of companyEmps) {
    const match = String(emp.matricula || '').match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const next = Math.max(maxNum + 1, companyEmps.length + 1);
  return `MAT-${String(next).padStart(4, '0')}`;
};

export interface EmployeeCpfConflictResult {
  hasSameCompanyDuplicate: boolean;
  sameCompanyEmployee?: HrEmployee;
  otherCompanyBonds: Array<{
    employeeId: string;
    employeeName: string;
    clientId: string;
    clientName: string;
    status: HrEmployee['status'];
    cargo: string;
  }>;
}

export const checkEmployeeCpfConflict = (
  employees: readonly HrEmployee[],
  clients: readonly Client[],
  cpf: string,
  targetClientId: string,
  excludeEmployeeId?: string,
): EmployeeCpfConflictResult => {
  const cleanCpf = onlyDigits(cpf);
  if (cleanCpf.length !== 11) {
    return { hasSameCompanyDuplicate: false, otherCompanyBonds: [] };
  }

  const clientsMap = new Map(clients.map((c) => [c.id, c.nome]));
  let sameCompanyEmployee: HrEmployee | undefined;
  const otherCompanyBonds: EmployeeCpfConflictResult['otherCompanyBonds'] = [];

  for (const emp of employees) {
    if (excludeEmployeeId && emp.id === excludeEmployeeId) continue;
    if (onlyDigits(emp.cpf) !== cleanCpf) continue;

    if (emp.cli === targetClientId && emp.status !== 'desligado') {
      sameCompanyEmployee = emp;
    } else if (emp.cli !== targetClientId && emp.status !== 'desligado') {
      otherCompanyBonds.push({
        employeeId: emp.id,
        employeeName: emp.nome,
        clientId: emp.cli,
        clientName: clientsMap.get(emp.cli) || 'Outra empresa cliente',
        status: emp.status,
        cargo: emp.cargo,
      });
    }
  }

  return {
    hasSameCompanyDuplicate: Boolean(sameCompanyEmployee),
    sameCompanyEmployee,
    otherCompanyBonds,
  };
};

export const addDaysIso = (isoDate: string, days: number): string => {
  const base = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
};

export const diffDaysIso = (startIso: string, endIso: string): number => {
  const a = new Date(`${startIso.slice(0, 10)}T12:00:00Z`).getTime();
  const b = new Date(`${endIso.slice(0, 10)}T12:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
};

const nextMonthDueDate = (competencia: string, day: number): string => {
  const [yStr, mStr] = competencia.split('-');
  let y = Number(yStr) || Number(todayIso().slice(0, 4));
  let m = (Number(mStr) || 1) + 1;
  if (m > 12) {
    m = 1;
    y += 1;
  }
  const safeDay = Math.min(28, Math.max(1, day));
  return `${y}-${String(m).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
};

const getCompetenciaBounds = (competencia: string): { start: string; end: string; daysInMonth: number } => {
  const [yStr, mStr] = competencia.split('-');
  const y = Number(yStr) || 2026;
  const m = Number(mStr) || 1;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${y}-${String(m).padStart(2, '0')}-01`,
    end: `${y}-${String(m).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
};

/**
 * Calcula automaticamente os avos de 13º Salário (1 a 12) conforme Lei 4.090/62:
 * fração igual ou superior a 15 dias trabalhados no mês conta como mês integral.
 */
export const calculateAutomatic13thAvos = (
  dataAdmissao: string,
  competencia = `${todayIso().slice(0, 4)}-12`,
): number => {
  const year = Number(competencia.slice(0, 4)) || Number(todayIso().slice(0, 4));
  if (!dataAdmissao || dataAdmissao.length < 10) return 12;
  const admYear = Number(dataAdmissao.slice(0, 4));
  const admMonth = Number(dataAdmissao.slice(5, 7));
  const admDay = Number(dataAdmissao.slice(8, 10));
  if (admYear < year) return 12;
  if (admYear > year) return 0;
  const daysInAdmMonth = new Date(Date.UTC(admYear, admMonth, 0)).getUTCDate();
  const workedFirstMonth = daysInAdmMonth - admDay + 1;
  const firstMonthCounts = workedFirstMonth >= 15 ? 1 : 0;
  const remainingFullMonths = Math.max(0, 12 - admMonth);
  return Math.max(0, Math.min(12, firstMonthCounts + remainingFullMonths));
};

const isContractEmployeeWithFgts = (contrato: HrEmployee['tipoContrato']): boolean =>
  contrato !== 'estagio' && contrato !== 'pj';

export const computeEmployeePayrollLine = (params: {
  employee: HrEmployee;
  timeRecord?: HrTimeRecord;
  regime: TaxRegime;
  kind: DpPayrollBatchKind;
  competencia?: string;
  meses13?: number;
  leaves?: readonly HrLeaveRecord[];
  cct?: HrUnionConvention;
}): HrPayrollEmployeeLine => {
  const { employee, timeRecord, regime, kind, cct } = params;
  const comp =
    params.competencia && /^\d{4}-\d{2}$/.test(params.competencia)
      ? params.competencia
      : timeRecord?.competencia && /^\d{4}-\d{2}$/.test(timeRecord.competencia)
        ? timeRecord.competencia
        : '2026-01';
  const rules = resolveDpRulesForCompetencia(comp);

  const salario = Math.max(0, roundCurrency(Number(employee.salario) || 0));
  const cargaHoraria = Math.max(1, Number(employee.cargaHorariaMensal) || 220);
  const valorHora = salario / cargaHoraria;
  const valorDia = salario / 30;
  const contrato = employee.tipoContrato;
  const depsIrrf =
    employee.dependentesLista && employee.dependentesLista.length > 0
      ? employee.dependentesLista.filter((d) => d.deducaoIrrf).length
      : Math.max(0, Math.floor(Number(employee.dependentes) || 0));

  const alertasLegais: string[] = [];
  const memoriaCalculo: string[] = [
    `Vigência aplicada: ${rules.label} (${rules.id}) · Competência ${comp} · Regime ${regime}.`,
  ];

  if (!validateCpf(employee.cpf)) {
    alertasLegais.push('CPF inválido ou incompleto para envio ao eSocial.');
  }
  if (
    isContractEmployeeWithFgts(contrato) &&
    contrato !== 'aprendiz' &&
    contrato !== 'tempo_parcial' &&
    contrato !== 'intermitente' &&
    salario > 0 &&
    salario < rules.salarioMinimo
  ) {
    alertasLegais.push(
      `Salário abaixo do mínimo nacional vigente em ${comp} (R$ ${rules.salarioMinimo.toFixed(2).replace('.', ',')}).`,
    );
  }
  if (cct && cct.pisoSalarial > 0 && isContractEmployeeWithFgts(contrato) && salario < cct.pisoSalarial) {
    alertasLegais.push(
      `Salário (R$ ${salario.toFixed(2).replace('.', ',')}) abaixo do piso da CCT "${cct.sindicatoNome}" (R$ ${cct.pisoSalarial.toFixed(2).replace('.', ',')}).`,
    );
  }
  if (contrato !== 'pj' && !employee.cbo) {
    alertasLegais.push('CBO não informado no cadastro contratual.');
  }
  if (contrato === 'clt' && employee.pis && !validatePisNis(employee.pis)) {
    alertasLegais.push('Número de PIS/NIS com dígito verificador inválido.');
  }

  const itens: HrPayrollRubricLine[] = [];
  let horasExtras50Valor = 0;
  let horasExtras100Valor = 0;
  let dsrValor = 0;
  let adicionalNoturnoValor = 0;
  let comissoesValor = 0;
  let insalubridadeValor = 0;
  let periculosidadeValor = 0;
  let sobreavisoValor = 0;
  let quebraCaixaValor = 0;
  let premioIsentoValor = 0;
  let auxilioCrecheValor = 0;
  let salarioFamiliaValor = 0;
  let salarioFamiliaCotas = 0;
  let salarioMaternidadeValor = 0;
  let outrosAdicionaisValor = 0;

  let faltasDesconto = 0;
  let dsrFaltasDesconto = 0;
  let atrasosDesconto = 0;
  let adiantamentoDesconto = 0;
  let valeTransporteDesconto = 0;
  let valeAlimentacaoDesconto = 0;
  let planoSaudeDesconto = 0;
  let pensaoAlimenticiaDesconto = 0;
  let consignadoDesconto = 0;
  let outrosDescontos = 0;
  let diasTrabalhados = 30;

  let baseInss = 0;
  let valorInss = 0;
  let baseIrrf = 0;
  let valorIrrf = 0;
  let faixaIrrf = 'Isento';
  let baseFgts = 0;
  let valorFgts = 0;

  const fgtsRate =
    contrato === 'aprendiz'
      ? rules.fgtsAliquotaAprendiz
      : contrato === 'estagio' || contrato === 'pj'
        ? 0
        : rules.fgtsAliquotaPadrao;

  if (kind === 'adiantamento') {
    const adiantamentoBruto =
      timeRecord && timeRecord.adiantamentoValor > 0
        ? roundCurrency(timeRecord.adiantamentoValor)
        : roundCurrency(salario * 0.4);
    itens.push({
      codigo: '040',
      descricao: 'Adiantamento Salarial (Quinzena)',
      referencia: '40%',
      provento: adiantamentoBruto,
      desconto: 0,
    });
    memoriaCalculo.push(`Adiantamento salarial sem incidência imediata de INSS/FGTS: R$ ${adiantamentoBruto.toFixed(2)}.`);
  } else if (kind === 'decimo_terceiro_1') {
    const avos = Math.max(
      1,
      Math.min(12, Math.floor(params.meses13 ?? calculateAutomatic13thAvos(employee.dataAdmissao, comp))),
    );
    const parc1 = roundCurrency(((salario / 12) * avos) / 2);
    itens.push({
      codigo: '030',
      descricao: '13º Salário — 1ª Parcela',
      referencia: `${avos}/12`,
      provento: parc1,
      desconto: 0,
    });
    baseFgts = parc1;
    valorFgts = roundCurrency(baseFgts * fgtsRate);
    faixaIrrf = 'Sem retenção 1ª parc.';
    memoriaCalculo.push(
      `13º Salário 1ª Parcela (${avos}/12 avos ÷ 2) = R$ ${parc1.toFixed(2)} · FGTS (${(fgtsRate * 100).toFixed(0)}%) = R$ ${valorFgts.toFixed(2)}.`,
    );
  } else if (kind === 'decimo_terceiro_2') {
    const avos = Math.max(
      1,
      Math.min(12, Math.floor(params.meses13 ?? calculateAutomatic13thAvos(employee.dataAdmissao, comp))),
    );
    const integral = roundCurrency((salario / 12) * avos);
    const parc1 = roundCurrency(integral / 2);
    itens.push(
      {
        codigo: '031',
        descricao: '13º Salário Integral',
        referencia: `${avos}/12`,
        provento: integral,
        desconto: 0,
      },
      {
        codigo: '230',
        descricao: 'Adiantamento 1ª Parcela 13º',
        referencia: 'Parc. 1',
        provento: 0,
        desconto: parc1,
      },
    );
    baseInss = integral;
    const inssDetail =
      contrato === 'estagio' || contrato === 'pj'
        ? { valorInss: 0, memoria: ['Sem retenção de INSS.'] }
        : calculateInssByCompetencia(baseInss, comp, false);
    valorInss = inssDetail.valorInss;
    memoriaCalculo.push(...inssDetail.memoria);
    if (valorInss > 0) {
      itens.push({
        codigo: '301',
        descricao: 'INSS sobre 13º Salário',
        referencia: 'Prog.',
        provento: 0,
        desconto: valorInss,
      });
    }
    if (employee.pensaoAlimenticiaPercent && employee.pensaoAlimenticiaPercent > 0) {
      pensaoAlimenticiaDesconto = roundCurrency(
        Math.max(0, integral - valorInss) * (employee.pensaoAlimenticiaPercent / 100),
      );
    } else if (employee.pensaoAlimenticiaValor && employee.pensaoAlimenticiaValor > 0) {
      pensaoAlimenticiaDesconto = roundCurrency(employee.pensaoAlimenticiaValor);
    }
    const ir =
      contrato === 'pj'
        ? { baseCalculo: 0, valorIrrf: 0, faixa: 'Isento', memoria: [] }
        : calculateIrrfByCompetencia({
            grossTaxableBase: integral,
            inssDiscount: valorInss,
            dependents: depsIrrf,
            pensaoAlimenticia: pensaoAlimenticiaDesconto,
            competencia: comp,
          });
    baseIrrf = ir.baseCalculo;
    valorIrrf = ir.valorIrrf;
    faixaIrrf = ir.faixa;
    memoriaCalculo.push(...ir.memoria);
    if (valorIrrf > 0) {
      itens.push({
        codigo: '302',
        descricao: 'IRRF sobre 13º Salário',
        referencia: faixaIrrf,
        provento: 0,
        desconto: valorIrrf,
      });
    }
    if (pensaoAlimenticiaDesconto > 0) {
      itens.push({
        codigo: '308',
        descricao: 'Pensão Alimentícia sobre 13º',
        referencia: 'Ofício',
        provento: 0,
        desconto: pensaoAlimenticiaDesconto,
      });
    }
    baseFgts = Math.max(0, roundCurrency(integral - parc1));
    valorFgts = roundCurrency(baseFgts * fgtsRate);
  } else if (kind === 'pro_labore') {
    itens.push({
      codigo: '002',
      descricao: 'Retirada Pró-Labore',
      referencia: 'Mês',
      provento: salario,
      desconto: 0,
    });
    baseInss = salario;
    const inssDetail = calculateInssByCompetencia(baseInss, comp, true);
    valorInss = inssDetail.valorInss;
    memoriaCalculo.push(...inssDetail.memoria);
    if (valorInss > 0) {
      itens.push({
        codigo: '301',
        descricao: 'INSS Contribuinte Individual',
        referencia: '11%',
        provento: 0,
        desconto: valorInss,
      });
    }
    const ir = calculateIrrfByCompetencia({
      grossTaxableBase: salario,
      inssDiscount: valorInss,
      dependents: depsIrrf,
      competencia: comp,
    });
    baseIrrf = ir.baseCalculo;
    valorIrrf = ir.valorIrrf;
    faixaIrrf = ir.faixa;
    memoriaCalculo.push(...ir.memoria);
    if (valorIrrf > 0) {
      itens.push({
        codigo: '302',
        descricao: 'IRRF sobre Pró-Labore',
        referencia: faixaIrrf,
        provento: 0,
        desconto: valorIrrf,
      });
    }
  } else if (kind === 'ferias') {
    const feriasVal = salario;
    const terco = roundCurrency(feriasVal / 3);
    itens.push(
      { codigo: '020', descricao: 'Férias Gozadas', referencia: '30d', provento: feriasVal, desconto: 0 },
      { codigo: '021', descricao: '1/3 Constitucional de Férias', referencia: '33,33%', provento: terco, desconto: 0 },
    );
    const bruto = roundCurrency(feriasVal + terco);
    baseInss = bruto;
    const inssDetail =
      contrato === 'estagio' || contrato === 'pj'
        ? { valorInss: 0, memoria: ['Sem INSS para vínculo.'] }
        : calculateInssByCompetencia(baseInss, comp, false);
    valorInss = inssDetail.valorInss;
    memoriaCalculo.push(...inssDetail.memoria);
    if (valorInss > 0) {
      itens.push({ codigo: '301', descricao: 'INSS sobre Férias', referencia: 'Prog.', provento: 0, desconto: valorInss });
    }
    const ir =
      contrato === 'pj'
        ? { baseCalculo: 0, valorIrrf: 0, faixa: 'Isento', memoria: [] }
        : calculateIrrfByCompetencia({
            grossTaxableBase: bruto,
            inssDiscount: valorInss,
            dependents: depsIrrf,
            competencia: comp,
          });
    baseIrrf = ir.baseCalculo;
    valorIrrf = ir.valorIrrf;
    faixaIrrf = ir.faixa;
    memoriaCalculo.push(...ir.memoria);
    if (valorIrrf > 0) {
      itens.push({ codigo: '302', descricao: 'IRRF sobre Férias', referencia: faixaIrrf, provento: 0, desconto: valorIrrf });
    }
    baseFgts = bruto;
    valorFgts = roundCurrency(baseFgts * fgtsRate);
  } else {
    // Folha Mensal Regular ou Complementar
    const bounds = getCompetenciaBounds(comp);
    let isProporcionalAdmissaoOuRescisao = false;
    let diasSalarioEmpresa = 30;
    let diasMaternidade = 0;
    let afastadoSemOnusEmpresa = false;

    if (kind === 'mensal') {
      // Proporcionalidade automática para admissão durante a competência
      if (
        employee.dataAdmissao &&
        employee.dataAdmissao.slice(0, 7) === comp &&
        Number(employee.dataAdmissao.slice(8, 10)) > 1
      ) {
        const admDay = Number(employee.dataAdmissao.slice(8, 10));
        diasSalarioEmpresa = Math.max(1, Math.min(30, 30 - admDay + 1));
        isProporcionalAdmissaoOuRescisao = true;
        memoriaCalculo.push(
          `Admissão em ${employee.dataAdmissao}: salário proporcional a ${diasSalarioEmpresa}/30 dias.`,
        );
      }

      // Afastamentos ativos sobrepostos à competência
      const empLeaves = (params.leaves || []).filter(
        (l) =>
          l.employeeId === employee.id &&
          l.cli === employee.cli &&
          l.dataInicio <= bounds.end &&
          (!l.dataRetornoEfetivo || l.dataRetornoEfetivo >= bounds.start) &&
          (!l.dataPrevisaoRetorno || l.dataPrevisaoRetorno >= bounds.start || l.status === 'ativo'),
      );

      for (const lv of empLeaves) {
        const overlapStart = lv.dataInicio > bounds.start ? lv.dataInicio : bounds.start;
        const lvEnd = lv.dataRetornoEfetivo || lv.dataPrevisaoRetorno || bounds.end;
        const overlapEnd = lvEnd < bounds.end ? lvEnd : bounds.end;
        const overlapDays = Math.min(30, Math.max(0, diffDaysIso(overlapStart, overlapEnd) + 1));
        if (overlapDays <= 0) continue;

        if (lv.motivo === 'licenca_maternidade') {
          diasMaternidade = Math.min(diasSalarioEmpresa, overlapDays);
          diasSalarioEmpresa = Math.max(0, diasSalarioEmpresa - diasMaternidade);
          memoriaCalculo.push(
            `Licença-Maternidade ativa (${overlapStart} a ${overlapEnd}): ${diasMaternidade}d pagos pela empresa e compensáveis no INSS/DCTFWeb.`,
          );
        } else if (lv.motivo === 'auxilio_doenca' || lv.motivo === 'acidente_trabalho') {
          const daysBeforeComp = Math.max(0, diffDaysIso(lv.dataInicio, bounds.start));
          const remainingCompanyDays = Math.max(0, (lv.diasEmpresa || 15) - daysBeforeComp);
          const inssPaidDays = Math.max(0, overlapDays - remainingCompanyDays);
          if (inssPaidDays > 0) {
            diasSalarioEmpresa = Math.max(0, diasSalarioEmpresa - inssPaidDays);
            if (diasSalarioEmpresa === 0) afastadoSemOnusEmpresa = true;
            memoriaCalculo.push(
              `Afastamento previdenciário (${DP_LEAVE_REASONS[lv.motivo].label}): ${inssPaidDays}d a cargo do INSS.`,
            );
          }
        } else if (lv.motivo === 'licenca_sem_vencimento' || lv.motivo === 'servico_militar') {
          diasSalarioEmpresa = Math.max(0, diasSalarioEmpresa - overlapDays);
          if (diasSalarioEmpresa === 0) afastadoSemOnusEmpresa = true;
          memoriaCalculo.push(
            `Afastamento sem ônus salarial (${DP_LEAVE_REASONS[lv.motivo].label}): ${overlapDays}d deduzidos.`,
          );
        }
      }
    }

    diasTrabalhados = Math.max(0, Math.min(30, diasSalarioEmpresa + diasMaternidade));
    const salarioProporcional =
      diasSalarioEmpresa === 30 ? salario : roundCurrency((salario / 30) * diasSalarioEmpresa);

    if (salarioProporcional > 0) {
      itens.push({
        codigo: '001',
        descricao: diasSalarioEmpresa < 30 ? 'Saldo de Salário' : 'Salário Base Mensal',
        referencia: `${diasSalarioEmpresa}d`,
        provento: salarioProporcional,
        desconto: 0,
      });
    }

    if (diasMaternidade > 0) {
      salarioMaternidadeValor =
        diasMaternidade === 30 ? salario : roundCurrency((salario / 30) * diasMaternidade);
      itens.push({
        codigo: '004',
        descricao: 'Salário-Maternidade (Compensável INSS)',
        referencia: `${diasMaternidade}d`,
        provento: salarioMaternidadeValor,
        desconto: 0,
      });
    }

    const he50Factor = 1 + ((cct?.adicionalHoraExtra50Percent ?? 50) / 100);
    const he100Factor = 1 + ((cct?.adicionalHoraExtra100Percent ?? 100) / 100);
    const noturnoRate = (cct?.adicionalNoturnoPercent ?? 20) / 100;

    const he50h = Math.max(0, Number(timeRecord?.horasExtras50) || 0);
    const he100h = Math.max(0, Number(timeRecord?.horasExtras100) || 0);
    const notH = Math.max(0, Number(timeRecord?.adicionalNoturnoHoras) || 0);
    const sobreavisoH = Math.max(0, Number(timeRecord?.sobreavisoHoras) || 0);
    comissoesValor = Math.max(0, roundCurrency(Number(timeRecord?.comissoesValor) || 0));
    quebraCaixaValor = Math.max(0, roundCurrency(Number(timeRecord?.quebraCaixaValor) || 0));
    premioIsentoValor = Math.max(0, roundCurrency(Number(timeRecord?.premioValor) || 0));
    outrosAdicionaisValor = Math.max(0, roundCurrency(Number(timeRecord?.outrosAdicionaisValor) || 0));

    if (he50h > 0) {
      horasExtras50Valor = roundCurrency(he50h * valorHora * he50Factor);
      itens.push({
        codigo: '010',
        descricao: `Horas Extras ${Math.round((he50Factor - 1) * 100)}%`,
        referencia: `${he50h}h`,
        provento: horasExtras50Valor,
        desconto: 0,
      });
    }
    if (he100h > 0) {
      horasExtras100Valor = roundCurrency(he100h * valorHora * he100Factor);
      itens.push({
        codigo: '011',
        descricao: `Horas Extras ${Math.round((he100Factor - 1) * 100)}% (Dom/Fer)`,
        referencia: `${he100h}h`,
        provento: horasExtras100Valor,
        desconto: 0,
      });
    }
    if (notH > 0) {
      adicionalNoturnoValor = roundCurrency(notH * valorHora * noturnoRate * (60 / 52.5));
      itens.push({
        codigo: '012',
        descricao: `Adicional Noturno (${Math.round(noturnoRate * 100)}% + Hora Reduzida)`,
        referencia: `${notH}h`,
        provento: adicionalNoturnoValor,
        desconto: 0,
      });
    }
    if (sobreavisoH > 0) {
      // Art. 244 §2º CLT: 1/3 da hora normal
      sobreavisoValor = roundCurrency(sobreavisoH * (valorHora / 3));
      itens.push({
        codigo: '018',
        descricao: 'Adicional de Sobreaviso (1/3 Hora)',
        referencia: `${sobreavisoH}h`,
        provento: sobreavisoValor,
        desconto: 0,
      });
    }
    if (comissoesValor > 0) {
      itens.push({
        codigo: '013',
        descricao: 'Comissões sobre Vendas',
        referencia: 'Mês',
        provento: comissoesValor,
        desconto: 0,
      });
    }
    if (quebraCaixaValor > 0) {
      itens.push({
        codigo: '022',
        descricao: 'Adicional Quebra de Caixa',
        referencia: 'Mês',
        provento: quebraCaixaValor,
        desconto: 0,
      });
    }

    const baseDsr = horasExtras50Valor + horasExtras100Valor + comissoesValor + adicionalNoturnoValor;
    if (baseDsr > 0) {
      dsrValor = roundCurrency(baseDsr / 6);
      itens.push({
        codigo: '014',
        descricao: 'DSR sobre Variáveis / Horas Extras',
        referencia: '1/6',
        provento: dsrValor,
        desconto: 0,
      });
    }

    if (employee.periculosidade && diasTrabalhados > 0) {
      periculosidadeValor = roundCurrency((salarioProporcional + salarioMaternidadeValor) * 0.3);
      itens.push({
        codigo: '016',
        descricao: 'Adicional de Periculosidade (30%)',
        referencia: '30%',
        provento: periculosidadeValor,
        desconto: 0,
      });
    } else if (employee.insalubridadeGrau && employee.insalubridadeGrau !== 'nenhum' && diasTrabalhados > 0) {
      const rate =
        employee.insalubridadeGrau === 'maximo'
          ? 0.4
          : employee.insalubridadeGrau === 'medio'
            ? 0.2
            : 0.1;
      insalubridadeValor = roundCurrency((rules.salarioMinimo * rate * diasTrabalhados) / 30);
      itens.push({
        codigo: '017',
        descricao: `Adicional de Insalubridade (${Math.round(rate * 100)}% SM)`,
        referencia: `${Math.round(rate * 100)}%`,
        provento: insalubridadeValor,
        desconto: 0,
      });
    }

    if (outrosAdicionaisValor > 0) {
      itens.push({
        codigo: '019',
        descricao: 'Outros Adicionais / Gratificações',
        referencia: 'Mês',
        provento: outrosAdicionaisValor,
        desconto: 0,
      });
    }

    // Prêmio Art. 457 §2º CLT — natureza indenizatória (não integra base de INSS nem FGTS)
    if (premioIsentoValor > 0) {
      itens.push({
        codigo: '024',
        descricao: 'Prêmio por Desempenho (Art. 457 §2º CLT)',
        referencia: 'Isento',
        provento: premioIsentoValor,
        desconto: 0,
      });
      memoriaCalculo.push(
        `Prêmio Art. 457 §2º CLT (R$ ${premioIsentoValor.toFixed(2)}): sem incidência de INSS e FGTS.`,
      );
    }

    // Auxílio-Creche (indenizatório — isento INSS/FGTS/IRRF)
    auxilioCrecheValor = Math.max(0, roundCurrency(Number(employee.beneficios?.auxilioCrecheValor) || 0));
    if (auxilioCrecheValor > 0) {
      itens.push({
        codigo: '026',
        descricao: 'Auxílio-Creche / Reembolso (Isento)',
        referencia: 'Benef.',
        provento: auxilioCrecheValor,
        desconto: 0,
      });
    }

    // Descontos de ponto (faltas, DSR sobre faltas e atrasos)
    const faltasDias = Math.max(0, Number(timeRecord?.faltasDias) || 0);
    const atrasosMin = Math.max(0, Number(timeRecord?.atrasosMinutos) || 0);
    if (faltasDias > 0) {
      faltasDesconto = roundCurrency(faltasDias * valorDia);
      itens.push({
        codigo: '205',
        descricao: 'Faltas Injustificadas',
        referencia: `${faltasDias}d`,
        provento: 0,
        desconto: faltasDesconto,
      });
      if (timeRecord?.descontarDsrFaltas) {
        const dsrDiasPerdidos = Math.min(4, Math.max(1, Math.ceil(faltasDias / 5)));
        dsrFaltasDesconto = roundCurrency(dsrDiasPerdidos * valorDia);
        itens.push({
          codigo: '207',
          descricao: 'Desconto DSR por Falta Injustificada (Lei 605/49)',
          referencia: `${dsrDiasPerdidos}d`,
          provento: 0,
          desconto: dsrFaltasDesconto,
        });
      }
    }
    if (atrasosMin > 0) {
      atrasosDesconto = roundCurrency((atrasosMin / 60) * valorHora);
      itens.push({
        codigo: '206',
        descricao: 'Atrasos / Saídas Antecipadas',
        referencia: `${atrasosMin}min`,
        provento: 0,
        desconto: atrasosDesconto,
      });
    }

    const remProvisoria =
      salarioProporcional +
      salarioMaternidadeValor +
      horasExtras50Valor +
      horasExtras100Valor +
      dsrValor +
      adicionalNoturnoValor +
      sobreavisoValor +
      comissoesValor +
      quebraCaixaValor +
      insalubridadeValor +
      periculosidadeValor +
      outrosAdicionaisValor;

    const remTributavel = Math.max(
      0,
      roundCurrency(remProvisoria - faltasDesconto - dsrFaltasDesconto - atrasosDesconto),
    );

    // SALÁRIO-FAMÍLIA AUDITADO (verifica contrato, idade ≤ 14 ou invalidez, parentesco, documentação, limite da competência e proporcionalidade)
    const sfEval = evaluateSalarioFamilia({
      tipoContrato: contrato,
      dependentesLista: employee.dependentesLista,
      remuneracaoMensal: remTributavel,
      competencia: comp,
      diasTrabalhadosNoMes: diasTrabalhados,
      isProporcionalAdmissaoOuRescisao,
      afastadoSemOnusEmpresa,
    });
    salarioFamiliaCotas = sfEval.cotasElegiveis;
    salarioFamiliaValor = sfEval.valorCalculado;
    if (sfEval.alertas.length > 0) {
      alertasLegais.push(...sfEval.alertas);
    }
    if (employee.dependentesLista && employee.dependentesLista.length > 0) {
      memoriaCalculo.push(sfEval.memoria);
    }
    if (salarioFamiliaValor > 0) {
      itens.push({
        codigo: '002',
        descricao: 'Salário-Família (Cota Previdenciária)',
        referencia: `${salarioFamiliaCotas} cota(s)`,
        provento: salarioFamiliaValor,
        desconto: 0,
      });
    }

    // INSS sobre remuneração tributável (prêmio Art. 457 §2º e Salário-Família NÃO integram base)
    baseInss = remTributavel;
    const inssDetail =
      contrato === 'estagio' || contrato === 'pj'
        ? { valorInss: 0, memoria: ['Vínculo sem retenção de INSS em folha.'] }
        : calculateInssByCompetencia(baseInss, comp, employee.tipoSalario === 'pro_labore');
    valorInss = inssDetail.valorInss;
    memoriaCalculo.push(...inssDetail.memoria);
    if (valorInss > 0) {
      itens.push({
        codigo: '301',
        descricao: 'INSS sobre Remuneração',
        referencia: employee.tipoSalario === 'pro_labore' ? '11%' : 'Prog.',
        provento: 0,
        desconto: valorInss,
      });
    }

    // Pensão Alimentícia (dedutível da base do IRRF)
    if (employee.pensaoAlimenticiaPercent && employee.pensaoAlimenticiaPercent > 0) {
      pensaoAlimenticiaDesconto = roundCurrency(
        Math.max(0, remTributavel - valorInss) * (employee.pensaoAlimenticiaPercent / 100),
      );
    } else if (employee.pensaoAlimenticiaValor && employee.pensaoAlimenticiaValor > 0) {
      pensaoAlimenticiaDesconto = roundCurrency(employee.pensaoAlimenticiaValor);
    }

    // IRRF (Prêmio Art. 457 §2º sofre IRRF na fonte conforme RFB; Salário-Família é isento)
    const irBaseBruta = roundCurrency(remTributavel + premioIsentoValor);
    const ir =
      contrato === 'pj'
        ? { baseCalculo: 0, valorIrrf: 0, faixa: 'Isento', memoria: ['Contrato PJ sem IRRF salarial.'] }
        : calculateIrrfByCompetencia({
            grossTaxableBase: irBaseBruta,
            inssDiscount: valorInss,
            dependents: depsIrrf,
            pensaoAlimenticia: pensaoAlimenticiaDesconto,
            competencia: comp,
          });
    baseIrrf = ir.baseCalculo;
    valorIrrf = ir.valorIrrf;
    faixaIrrf = ir.faixa;
    memoriaCalculo.push(...ir.memoria);
    if (valorIrrf > 0) {
      itens.push({
        codigo: '302',
        descricao: 'IRRF Retido na Fonte',
        referencia: faixaIrrf,
        provento: 0,
        desconto: valorIrrf,
      });
    }

    if (pensaoAlimenticiaDesconto > 0) {
      itens.push({
        codigo: '308',
        descricao: 'Pensão Alimentícia Judicial',
        referencia: employee.pensaoAlimenticiaPercent ? `${employee.pensaoAlimenticiaPercent}%` : 'Fixo',
        provento: 0,
        desconto: pensaoAlimenticiaDesconto,
      });
    }

    const hasVt = Boolean(employee.beneficios?.valeTransporte ?? employee.valeTransporte);
    if (hasVt && contrato !== 'pj' && salarioProporcional > 0) {
      const vtLimit = roundCurrency(salarioProporcional * (rules.vtLimitePercent / 100));
      const vtProvided = Number(employee.beneficios?.vtValorMensal) || 0;
      valeTransporteDesconto = vtProvided > 0 ? Math.min(vtLimit, roundCurrency(vtProvided)) : vtLimit;
      if (valeTransporteDesconto > 0) {
        itens.push({
          codigo: '310',
          descricao: 'Vale-Transporte (Lei 7.418/85)',
          referencia: `${rules.vtLimitePercent}%`,
          provento: 0,
          desconto: valeTransporteDesconto,
        });
      }
    }

    const vaDesc = Math.max(0, roundCurrency(Number(employee.beneficios?.vaDescontoMensal) || 0));
    const vrDesc = Math.max(0, roundCurrency(Number(employee.beneficios?.vrDescontoMensal) || 0));
    valeAlimentacaoDesconto = roundCurrency(vaDesc + vrDesc);
    if (valeAlimentacaoDesconto > 0) {
      itens.push({
        codigo: '311',
        descricao: 'Vale-Alimentação / Refeição (PAT)',
        referencia: 'PAT',
        provento: 0,
        desconto: valeAlimentacaoDesconto,
      });
    }

    const saudeDesc = Math.max(0, roundCurrency(Number(employee.beneficios?.planoSaudeDesconto) || 0));
    const odontoDesc = Math.max(0, roundCurrency(Number(employee.beneficios?.planoOdontoDesconto) || 0));
    const seguroDesc = Math.max(0, roundCurrency(Number(employee.beneficios?.seguroVidaDesconto) || 0));
    planoSaudeDesconto = roundCurrency(saudeDesc + odontoDesc + seguroDesc);
    if (planoSaudeDesconto > 0) {
      itens.push({
        codigo: '312',
        descricao: 'Plano Saúde / Odonto / Seguro Vida',
        referencia: 'Conv.',
        provento: 0,
        desconto: planoSaudeDesconto,
      });
    }

    consignadoDesconto = Math.max(
      0,
      roundCurrency(Number(employee.emprestimoConsignadoParcela) || 0),
    );
    if (consignadoDesconto > 0) {
      itens.push({
        codigo: '318',
        descricao: 'Empréstimo Consignado / eConsignado',
        referencia: 'Parc.',
        provento: 0,
        desconto: consignadoDesconto,
      });
    }

    adiantamentoDesconto = Math.max(0, roundCurrency(Number(timeRecord?.adiantamentoValor) || 0));
    if (adiantamentoDesconto > 0) {
      itens.push({
        codigo: '320',
        descricao: 'Desconto de Adiantamento Salarial',
        referencia: 'Quinz.',
        provento: 0,
        desconto: adiantamentoDesconto,
      });
    }

    outrosDescontos = Math.max(0, roundCurrency(Number(timeRecord?.outrosDescontosValor) || 0));
    if (outrosDescontos > 0) {
      itens.push({
        codigo: '399',
        descricao: 'Outros Descontos',
        referencia: 'Div.',
        provento: 0,
        desconto: outrosDescontos,
      });
    }

    baseFgts = remTributavel;
    valorFgts = roundCurrency(baseFgts * fgtsRate);
    memoriaCalculo.push(
      `FGTS (${(fgtsRate * 100).toFixed(0)}% sobre base R$ ${baseFgts.toFixed(2)}) = R$ ${valorFgts.toFixed(2)}.`,
    );
  }

  // Encargos Patronais conforme Regime Tributário da Empresa Empregadora + RAT × FAP
  const hasEmployerInss =
    contrato !== 'estagio' &&
    contrato !== 'pj' &&
    baseInss > 0 &&
    (regime === 'lucro_presumido' || regime === 'lucro_real' || regime === 'mei');
  const inssPatronal = hasEmployerInss
    ? roundCurrency(
        baseInss * (regime === 'mei' ? rules.inssPatronalMei : rules.inssPatronalPadrao),
      )
    : 0;
  const ratAliquota = (employee.ratAliquota ?? 2) / 100;
  const fapFator = employee.fapFator ?? 1;
  const ratAjustadoRate = ratAliquota * fapFator;
  const ratValor =
    hasEmployerInss && regime !== 'mei' ? roundCurrency(baseInss * ratAjustadoRate) : 0;
  const terceirosValor =
    hasEmployerInss && regime !== 'mei' ? roundCurrency(baseInss * rules.terceirosPadrao) : 0;

  if (hasEmployerInss) {
    memoriaCalculo.push(
      `Encargos Patronais (${regime}): INSS Patronal R$ ${inssPatronal.toFixed(2)} · RAT Ajustado (${(ratAjustadoRate * 100).toFixed(2)}%) R$ ${ratValor.toFixed(2)} · Terceiros R$ ${terceirosValor.toFixed(2)}.`,
    );
  }

  const totalProventos = roundCurrency(itens.reduce((acc, i) => acc + i.provento, 0));
  const totalDescontos = roundCurrency(itens.reduce((acc, i) => acc + i.desconto, 0));
  const valorLiquido = roundCurrency(totalProventos - totalDescontos);

  if (valorLiquido < 0) {
    alertasLegais.push('Valor líquido negativo: revisar descontos aplicados (limite legal CLT).');
  }

  return {
    employeeId: employee.id,
    matricula: employee.matricula,
    nome: employee.nome,
    cpf: employee.cpf,
    cargo: employee.cargo,
    tipoContrato: employee.tipoContrato,
    salarioBase: salario,
    diasTrabalhados,
    horasExtras50Valor,
    horasExtras100Valor,
    dsrValor,
    adicionalNoturnoValor,
    comissoesValor,
    insalubridadeValor,
    periculosidadeValor,
    sobreavisoValor,
    quebraCaixaValor,
    premioIsentoValor,
    auxilioCrecheValor,
    salarioFamiliaValor,
    salarioFamiliaCotas,
    salarioMaternidadeValor,
    outrosAdicionaisValor,
    faltasDesconto,
    dsrFaltasDesconto,
    atrasosDesconto,
    adiantamentoDesconto,
    valeTransporteDesconto,
    valeAlimentacaoDesconto,
    planoSaudeDesconto,
    pensaoAlimenticiaDesconto,
    consignadoDesconto,
    outrosDescontos,
    totalProventos,
    totalDescontos,
    valorLiquido,
    baseInss,
    valorInss,
    baseIrrf,
    valorIrrf,
    faixaIrrf,
    baseFgts,
    valorFgts,
    inssPatronal,
    ratValor,
    terceirosValor,
    itens,
    alertasLegais,
    memoriaCalculo,
  };
};

export const computeCompanyPayrollBatch = (params: {
  client: Client;
  employees: readonly HrEmployee[];
  timeRecords: readonly HrTimeRecord[];
  competencia: string;
  tipo: DpPayrollBatchKind;
  createdBy: string;
  existingBatchId?: string;
  today?: string;
  meses13?: number;
  leaves?: readonly HrLeaveRecord[];
  unionsCct?: readonly HrUnionConvention[];
}): HrPayrollBatch => {
  const refToday = params.today || todayIso();
  const regime: TaxRegime = params.client.regime || 'simples_nacional';
  const rules = resolveDpRulesForCompetencia(params.competencia);

  // Strict single-company filter: never mix employees from another company
  const eligible = params.employees.filter((e) => {
    if (e.cli !== params.client.id) return false;
    const activeForPayroll =
      e.status === 'ativo' ||
      e.status === 'ferias' ||
      e.status === 'em_rescisao' ||
      e.status === 'afastado';
    if (!activeForPayroll) return false;
    if (params.tipo === 'pro_labore') {
      return (
        e.tipoSalario === 'pro_labore' ||
        e.tipoContrato === 'pj' ||
        e.categoriaEsocial === '722'
      );
    }
    return true;
  });

  const timeByEmp = new Map<string, HrTimeRecord>();
  for (const tr of params.timeRecords) {
    if (tr.cli === params.client.id && tr.competencia === params.competencia) {
      timeByEmp.set(tr.employeeId, tr);
    }
  }

  const cctById = new Map((params.unionsCct || []).map((u) => [u.id, u]));
  const defaultCompanyCct = (params.unionsCct || []).find(
    (u) => u.cli === params.client.id && u.ativa && u.conferidoPelaEquipe,
  );

  const linhas = eligible.map((employee) =>
    computeEmployeePayrollLine({
      employee,
      timeRecord: timeByEmp.get(employee.id),
      regime,
      kind: params.tipo,
      competencia: params.competencia,
      meses13: params.meses13,
      leaves: params.leaves,
      cct: (employee.cctId ? cctById.get(employee.cctId) : undefined) || defaultCompanyCct,
    }),
  );

  const totalProventos = roundCurrency(linhas.reduce((a, l) => a + l.totalProventos, 0));
  const totalDescontos = roundCurrency(linhas.reduce((a, l) => a + l.totalDescontos, 0));
  const totalLiquido = roundCurrency(linhas.reduce((a, l) => a + l.valorLiquido, 0));
  const totalInssSegurados = roundCurrency(linhas.reduce((a, l) => a + l.valorInss, 0));
  const totalInssPatronal = roundCurrency(linhas.reduce((a, l) => a + l.inssPatronal, 0));
  const totalRatTerceiros = roundCurrency(
    linhas.reduce((a, l) => a + l.ratValor + l.terceirosValor, 0),
  );
  const totalIrrf = roundCurrency(linhas.reduce((a, l) => a + l.valorIrrf, 0));
  const totalFgts = roundCurrency(linhas.reduce((a, l) => a + l.valorFgts, 0));
  const totalSalarioFamilia = roundCurrency(
    linhas.reduce((a, l) => a + (l.salarioFamiliaValor || 0), 0),
  );
  const totalSalarioMaternidade = roundCurrency(
    linhas.reduce((a, l) => a + (l.salarioMaternidadeValor || 0), 0),
  );
  // Salário-família e salário-maternidade são deduzidos do INSS/DCTFWeb (não são custo líquido da empresa)
  const custoTotalEmpresa = roundCurrency(
    Math.max(
      0,
      totalProventos -
        totalSalarioFamilia -
        totalSalarioMaternidade +
        totalFgts +
        totalInssPatronal +
        totalRatTerceiros,
    ),
  );

  const alertasLegais: string[] = [];
  if (!params.client.doc || (!validateCnpj(params.client.doc) && !validateCpf(params.client.doc))) {
    alertasLegais.push('CNPJ/CPF da empresa empregadora inválido ou ausente no cadastro de Clientes.');
  }
  if (linhas.length === 0) {
    alertasLegais.push(
      params.tipo === 'pro_labore'
        ? 'Nenhum sócio/diretor com tipo Pró-Labore ou categoria 722 encontrado para esta empresa.'
        : 'Nenhum funcionário ativo elegível encontrado para esta empresa.',
    );
  }
  const empWithAlerts = linhas.filter((l) => l.alertasLegais.length > 0);
  if (empWithAlerts.length > 0) {
    alertasLegais.push(
      `${empWithAlerts.length} funcionário(s) com alerta(s) cadastrais/legais para conferência antes do fechamento.`,
    );
  }

  return {
    id: params.existingBatchId || uid(),
    cli: params.client.id,
    competencia: params.competencia,
    tipo: params.tipo,
    status: 'previa',
    pagamentoStatus: 'calculada',
    regimeTributario: regime,
    vigenciaAplicada: rules.id,
    linhas,
    totalProventos,
    totalDescontos,
    totalLiquido,
    totalInssSegurados,
    totalInssPatronal,
    totalRatTerceiros,
    totalIrrf,
    totalFgts,
    totalSalarioFamilia,
    totalSalarioMaternidade,
    custoTotalEmpresa,
    alertasLegais,
    criadoPor: params.createdBy,
    criadoEm: refToday,
    atualizadoEm: refToday,
  };
};

export interface VacationCalcResult {
  valorFerias: number;
  tercoConstitucional: number;
  valorDobra: number;
  mediaVariaveis: number;
  valorAbono: number;
  tercoAbono: number;
  valorAdiantamento13: number;
  valorInss: number;
  valorIrrf: number;
  valorFgts: number;
  valorLiquido: number;
  prazoPagamento?: string;
  alertasFracionamento: string[];
  memoriaCalculo: string[];
}

export const calculateVacationValues = (params: {
  salario: number;
  diasGozo: number;
  abonoPecuniarioDias?: number;
  adiantar13?: boolean;
  dependentes?: number;
  tipoContrato?: HrEmployee['tipoContrato'];
  competencia?: string;
  emDobro?: boolean;
  mediaVariaveis?: number;
  inicioGozo?: string;
  fracionamento?: 'integral' | '1_periodo' | '2_periodo' | '3_periodo';
  coletiva?: boolean;
}): VacationCalcResult => {
  const comp = params.competencia && /^\d{4}-\d{2}$/.test(params.competencia) ? params.competencia : '2026-01';
  const rules = resolveDpRulesForCompetencia(comp);
  const salario = Math.max(0, roundCurrency(params.salario));
  const mediaVariaveis = Math.max(0, roundCurrency(params.mediaVariaveis || 0));
  const remuneracaoFerias = roundCurrency(salario + mediaVariaveis);
  const abonoDias = Math.max(0, Math.min(10, Math.floor(params.abonoPecuniarioDias || 0)));
  const maxGozo = 30 - abonoDias;
  const diasGozo = Math.max(5, Math.min(maxGozo, Math.floor(params.diasGozo || 30)));
  const deps = Math.max(0, Math.floor(params.dependentes || 0));
  const contrato = params.tipoContrato || 'clt';

  const alertasFracionamento: string[] = [];
  if (params.fracionamento && params.fracionamento !== 'integral') {
    if (diasGozo < 5) {
      alertasFracionamento.push('Art. 134 §1º CLT: nenhum período fracionado pode ser inferior a 5 dias corridos.');
    }
    if (params.fracionamento === '1_periodo' && diasGozo < 14) {
      alertasFracionamento.push(
        'Art. 134 §1º CLT: ao menos um dos períodos fracionados deve ter no mínimo 14 dias corridos.',
      );
    }
  }
  if (params.inicioGozo && params.inicioGozo.length >= 10) {
    const dt = new Date(`${params.inicioGozo.slice(0, 10)}T12:00:00Z`);
    const dow = dt.getUTCDay(); // 0=Dom, 5=Sex, 6=Sab
    if (dow === 5 || dow === 6) {
      alertasFracionamento.push(
        'Art. 134 §3º CLT: vedado início das férias no período de 2 dias que antecede feriado ou DSR (sexta/sábado).',
      );
    }
  }

  const valorFerias = roundCurrency((remuneracaoFerias / 30) * diasGozo);
  const tercoConstitucional = roundCurrency(valorFerias / 3);
  // Art. 137 CLT: dobra das férias vencidas + 1/3 tem natureza indenizatória (isenta de INSS, IRRF e FGTS)
  const valorDobra = params.emDobro ? roundCurrency(valorFerias + tercoConstitucional) : 0;
  const valorAbono = abonoDias > 0 ? roundCurrency((remuneracaoFerias / 30) * abonoDias) : 0;
  const tercoAbono = valorAbono > 0 ? roundCurrency(valorAbono / 3) : 0;
  const valorAdiantamento13 = params.adiantar13 ? roundCurrency(remuneracaoFerias / 2) : 0;

  // Abono pecuniário + 1/3 abono + dobra Art. 137 são indenizatórios (isentos de INSS, IRRF e FGTS)
  const baseTributavel = roundCurrency(valorFerias + tercoConstitucional);
  const inssDetail =
    contrato === 'estagio' || contrato === 'pj'
      ? { valorInss: 0, memoria: [] }
      : calculateInssByCompetencia(baseTributavel, comp, false);
  const valorInss = inssDetail.valorInss;
  const irDetail =
    contrato === 'pj'
      ? { valorIrrf: 0, memoria: [] }
      : calculateIrrfByCompetencia({
          grossTaxableBase: baseTributavel,
          inssDiscount: valorInss,
          dependents: deps,
          competencia: comp,
        });
  const valorIrrf = irDetail.valorIrrf;
  const fgtsRate =
    contrato === 'aprendiz'
      ? rules.fgtsAliquotaAprendiz
      : contrato === 'estagio' || contrato === 'pj'
        ? 0
        : rules.fgtsAliquotaPadrao;
  const valorFgts = roundCurrency(baseTributavel * fgtsRate);

  const valorLiquido = roundCurrency(
    valorFerias +
      tercoConstitucional +
      valorDobra +
      valorAbono +
      tercoAbono +
      valorAdiantamento13 -
      valorInss -
      valorIrrf,
  );

  // Art. 145 CLT: pagamento até 2 dias antes do início do respectivo período
  const prazoPagamento = params.inicioGozo ? addDaysIso(params.inicioGozo, -2) : undefined;

  const memoriaCalculo: string[] = [
    `Base Férias (${rules.id}): Salário R$ ${salario.toFixed(2)}${mediaVariaveis > 0 ? ` + Médias R$ ${mediaVariaveis.toFixed(2)}` : ''} = R$ ${remuneracaoFerias.toFixed(2)}.`,
    `Férias (${diasGozo}d) R$ ${valorFerias.toFixed(2)} + 1/3 Constitucional R$ ${tercoConstitucional.toFixed(2)} = Base Tributável R$ ${baseTributavel.toFixed(2)}.`,
    ...(valorDobra > 0
      ? [`Dobra Art. 137 CLT (indenizatória / isenta INSS, IRRF e FGTS): R$ ${valorDobra.toFixed(2)}.`]
      : []),
    ...(valorAbono > 0
      ? [`Abono Pecuniário (${abonoDias}d) R$ ${valorAbono.toFixed(2)} + 1/3 Abono R$ ${tercoAbono.toFixed(2)} (isentos).`]
      : []),
    ...inssDetail.memoria,
    ...irDetail.memoria,
    `FGTS (${(fgtsRate * 100).toFixed(0)}% sobre base tributável) = R$ ${valorFgts.toFixed(2)}.`,
    ...(prazoPagamento ? [`Prazo legal de pagamento (Art. 145 CLT — 2 dias antes): ${prazoPagamento}.`] : []),
  ];

  return {
    valorFerias,
    tercoConstitucional,
    valorDobra,
    mediaVariaveis,
    valorAbono,
    tercoAbono,
    valorAdiantamento13,
    valorInss,
    valorIrrf,
    valorFgts,
    valorLiquido,
    prazoPagamento,
    alertasFracionamento,
    memoriaCalculo,
  };
};

export interface EmployeeVacationAlert {
  employee: HrEmployee;
  inicioAquisitivo: string;
  fimAquisitivo: string;
  limiteConcessivo: string;
  diasAteLimite: number;
  situacao: 'vencida' | 'proxima' | 'em_dia';
}

export const evaluateEmployeeVacationAlert = (
  employee: HrEmployee,
  existingVacations: readonly HrVacationRecord[],
  refToday = todayIso(),
): EmployeeVacationAlert | null => {
  if (employee.status === 'desligado' || employee.tipoContrato === 'pj') return null;
  const adm = employee.dataAdmissao;
  if (!adm || adm.length < 10) return null;

  const empCompleted = existingVacations
    .filter((v) => v.employeeId === employee.id && v.cli === employee.cli && v.status !== 'cancelada')
    .sort((a, b) => b.fimAquisitivo.localeCompare(a.fimAquisitivo));

  const lastEnd = empCompleted[0]?.fimAquisitivo;
  const inicioAquisitivo = lastEnd ? addDaysIso(lastEnd, 1) : adm;
  const fimAquisitivo = addDaysIso(inicioAquisitivo, 364);
  const limiteConcessivo = addDaysIso(fimAquisitivo, 365);
  const diasAteLimite = diffDaysIso(refToday, limiteConcessivo);

  let situacao: 'vencida' | 'proxima' | 'em_dia' = 'em_dia';
  if (diasAteLimite < 0) situacao = 'vencida';
  else if (diasAteLimite <= 60) situacao = 'proxima';

  return {
    employee,
    inicioAquisitivo,
    fimAquisitivo,
    limiteConcessivo,
    diasAteLimite,
    situacao,
  };
};

export const calculateTerminationValues = (params: {
  employee: HrEmployee;
  motivo: HrTerminationReason;
  avisoPrevio: HrNoticeType;
  dataAviso: string;
  dataDesligamento: string;
  dataFimContrato?: string;
  feriasVencidasDias?: number;
  saldoFgtsBase?: number;
  mediaVariaveis?: number;
  outrosDescontos?: number;
}): Omit<HrTerminationRecord, 'id' | 'status' | 'observacoes' | 'criadoEm' | 'criadoPor'> => {
  const { employee, motivo, avisoPrevio, dataAviso, dataDesligamento } = params;
  const comp = dataDesligamento.slice(0, 7);
  const rules = resolveDpRulesForCompetencia(comp);
  const salario = Math.max(0, roundCurrency(employee.salario));
  const mediaVariaveis = Math.max(0, roundCurrency(params.mediaVariaveis || 0));
  const remuneracaoBase = roundCurrency(salario + mediaVariaveis);
  const deps =
    employee.dependentesLista?.filter((d) => d.deducaoIrrf).length ??
    Math.max(0, Math.floor(employee.dependentes || 0));

  const diasEmpresa = Math.max(0, diffDaysIso(employee.dataAdmissao, dataDesligamento));
  const anosCompletos = Math.floor(diasEmpresa / 365);

  const motivosSemAviso: HrTerminationReason[] = [
    'justa_causa',
    'termino_contrato',
    'antecipada_empregador',
    'antecipada_empregado',
    'morte_empregado',
  ];

  // Lei 12.506/2011: 30 dias + 3 dias por ano completo de serviço (máximo 90 dias)
  const diasAvisoPrevio =
    avisoPrevio === 'dispensado' || motivosSemAviso.includes(motivo)
      ? 0
      : Math.min(90, 30 + anosCompletos * 3);

  const diaDeslig = Math.max(1, Math.min(30, Number(dataDesligamento.slice(8, 10)) || 1));
  const saldoSalario = roundCurrency((salario / 30) * diaDeslig);

  let avisoPrevioIndenizado = 0;
  let descontoAvisoPrevio = 0;
  let projetaAviso = false;

  if (avisoPrevio === 'indenizado' && diasAvisoPrevio > 0) {
    if (motivo === 'sem_justa_causa' || motivo === 'rescisao_indireta') {
      avisoPrevioIndenizado = roundCurrency((remuneracaoBase / 30) * diasAvisoPrevio);
      projetaAviso = true;
    } else if (motivo === 'acordo' || motivo === 'culpa_reciproca') {
      // Art. 484-A / Art. 484 CLT (Súmula 14 TST): metade do aviso prévio indenizado
      avisoPrevioIndenizado = roundCurrency(((remuneracaoBase / 30) * diasAvisoPrevio) / 2);
      projetaAviso = true;
    } else if (motivo === 'pedido_demissao') {
      descontoAvisoPrevio = roundCurrency(salario);
    }
  }

  // Indenização Art. 479 CLT (rescisão antecipada de contrato a prazo pelo empregador = 50% dos dias restantes)
  // Desconto Art. 480 CLT (rescisão antecipada pelo empregado = até 50% dos dias restantes)
  let indenizacaoArt479 = 0;
  let descontoArt480 = 0;
  const fimContrato =
    params.dataFimContrato ||
    employee.dataFimExperiencia2 ||
    employee.dataFimExperiencia1;
  if (fimContrato && fimContrato > dataDesligamento) {
    const diasRestantes = Math.max(0, diffDaysIso(dataDesligamento, fimContrato));
    const metadeRestante = roundCurrency(((salario / 30) * diasRestantes) / 2);
    if (motivo === 'antecipada_empregador') {
      indenizacaoArt479 = metadeRestante;
    } else if (motivo === 'antecipada_empregado') {
      descontoArt480 = Math.min(metadeRestante, saldoSalario);
    }
  }

  // Projeção do aviso prévio indenizado (OJ 82 SDI-1 TST)
  const dataProjetadaAviso = projetaAviso
    ? addDaysIso(dataDesligamento, diasAvisoPrevio)
    : dataDesligamento;
  const mesRefProj = Math.max(1, Math.min(12, Number(dataProjetadaAviso.slice(5, 7)) || 1));
  const diaRefProj = Math.max(1, Math.min(31, Number(dataProjetadaAviso.slice(8, 10)) || 1));
  const anoDeslig = Number(dataDesligamento.slice(0, 4)) || 2026;
  const anoProj = Number(dataProjetadaAviso.slice(0, 4)) || anoDeslig;
  const anoAdm = Number(employee.dataAdmissao.slice(0, 4)) || anoDeslig;
  const mesAdm = Number(employee.dataAdmissao.slice(5, 7)) || 1;

  // 13º proporcional (regra dos 15 dias trabalhados no mês; sem direito em justa causa; 50% em culpa recíproca)
  let avos13 = 0;
  if (motivo !== 'justa_causa') {
    const startMonth = anoAdm === anoProj ? mesAdm : 1;
    const rawAvos = Math.max(0, mesRefProj - startMonth + (diaRefProj >= 15 ? 1 : 0));
    avos13 = Math.min(12, rawAvos);
  }
  const factorCulpa = motivo === 'culpa_reciproca' ? 0.5 : 1;
  const decimoTerceiroProporcional = roundCurrency(((remuneracaoBase / 12) * avos13) * factorCulpa);

  // Férias vencidas + 1/3 (sempre devidas, inclusive na justa causa — Art. 146 CLT)
  const feriasVencidasDias = Math.max(0, Math.min(60, Number(params.feriasVencidasDias) || 0));
  const feriasVencidasBase = roundCurrency((remuneracaoBase / 30) * feriasVencidasDias);
  const feriasVencidasComTerco =
    feriasVencidasBase > 0 ? roundCurrency(feriasVencidasBase + feriasVencidasBase / 3) : 0;

  // Férias proporcionais + 1/3 (sem direito em justa causa; 50% em culpa recíproca; inclui projeção aviso)
  const diasEmpresaProjetados = Math.max(0, diffDaysIso(employee.dataAdmissao, dataProjetadaAviso));
  const restoDiasAquisitivo = diasEmpresaProjetados % 365;
  const mesesAquisitivo = Math.min(
    12,
    Math.floor(restoDiasAquisitivo / 30) + (restoDiasAquisitivo % 30 >= 15 ? 1 : 0),
  );
  const feriasPropBase =
    motivo === 'justa_causa'
      ? 0
      : roundCurrency(((remuneracaoBase / 12) * mesesAquisitivo) * factorCulpa);
  const feriasProporcionaisComTerco =
    feriasPropBase > 0 ? roundCurrency(feriasPropBase + feriasPropBase / 3) : 0;

  // Multa FGTS (40% sem justa causa / indireta / antecipada empregador; 20% acordo / culpa recíproca)
  const multaFgtsPercent =
    motivo === 'sem_justa_causa' ||
    motivo === 'rescisao_indireta' ||
    motivo === 'antecipada_empregador'
      ? 40
      : motivo === 'acordo' || motivo === 'culpa_reciproca'
        ? 20
        : 0;
  const fgtsRate =
    employee.tipoContrato === 'aprendiz'
      ? rules.fgtsAliquotaAprendiz
      : employee.tipoContrato === 'estagio' || employee.tipoContrato === 'pj'
        ? 0
        : rules.fgtsAliquotaPadrao;
  const fgtsRescisorioMes = roundCurrency(
    (saldoSalario + avisoPrevioIndenizado + decimoTerceiroProporcional) * fgtsRate,
  );
  const estimatedFgts = roundCurrency(
    salario * fgtsRate * Math.max(1, Math.round(diasEmpresa / 30)),
  );
  const saldoFgtsBase =
    params.saldoFgtsBase !== undefined && params.saldoFgtsBase >= 0
      ? roundCurrency(params.saldoFgtsBase)
      : estimatedFgts;
  const multaFgtsValor = roundCurrency(saldoFgtsBase * (multaFgtsPercent / 100));

  const inssSalario =
    employee.tipoContrato === 'pj' || employee.tipoContrato === 'estagio'
      ? 0
      : calculateInssByCompetencia(saldoSalario, comp, false).valorInss;
  const inss13 =
    employee.tipoContrato === 'pj' || employee.tipoContrato === 'estagio'
      ? 0
      : calculateInssByCompetencia(decimoTerceiroProporcional, comp, false).valorInss;
  const valorInss = roundCurrency(inssSalario + inss13);

  const irSalario = calculateIrrfByCompetencia({
    grossTaxableBase: saldoSalario,
    inssDiscount: inssSalario,
    dependents: deps,
    competencia: comp,
  }).valorIrrf;
  const ir13 = calculateIrrfByCompetencia({
    grossTaxableBase: decimoTerceiroProporcional,
    inssDiscount: inss13,
    dependents: deps,
    competencia: comp,
  }).valorIrrf;
  const valorIrrf = roundCurrency(irSalario + ir13);

  const outrosDescontos = Math.max(0, roundCurrency(Number(params.outrosDescontos) || 0));

  const totalProventos = roundCurrency(
    saldoSalario +
      avisoPrevioIndenizado +
      indenizacaoArt479 +
      decimoTerceiroProporcional +
      feriasVencidasComTerco +
      feriasProporcionaisComTerco,
  );
  const totalDescontos = roundCurrency(
    descontoAvisoPrevio + descontoArt480 + valorInss + valorIrrf + outrosDescontos,
  );
  const valorLiquidoTrct = Math.max(0, roundCurrency(totalProventos - totalDescontos));

  // Art. 477 §6º CLT: prazo legal de 10 dias corridos contados a partir do término do contrato
  const prazoPagamento = addDaysIso(dataDesligamento, 10);
  const eventoEsocialAplicavel: 'S-2299' | 'S-2399' =
    employee.tipoContrato === 'estagio' ||
    employee.tipoContrato === 'pj' ||
    employee.categoriaEsocial === '722' ||
    employee.categoriaEsocial === '901'
      ? 'S-2399'
      : 'S-2299';
  const direitoSeguroDesemprego =
    (motivo === 'sem_justa_causa' || motivo === 'rescisao_indireta') &&
    eventoEsocialAplicavel === 'S-2299';

  const memoriaCalculo: string[] = [
    `Vigência ${rules.id} · Evento eSocial aplicável: ${eventoEsocialAplicavel} · Prazo legal Art. 477 §6º CLT: ${prazoPagamento}.`,
    `Saldo de Salário (${diaDeslig}/30 dias): R$ ${saldoSalario.toFixed(2)}.`,
    ...(diasAvisoPrevio > 0
      ? [
          `Aviso Prévio Lei 12.506/11 (${anosCompletos} ano(s) completo(s) → ${diasAvisoPrevio} dias${projetaAviso ? ` · projeção até ${dataProjetadaAviso}` : ''}): Indenizado R$ ${avisoPrevioIndenizado.toFixed(2)}${descontoAvisoPrevio > 0 ? ` / Desconto R$ ${descontoAvisoPrevio.toFixed(2)}` : ''}.`,
        ]
      : []),
    ...(indenizacaoArt479 > 0
      ? [`Indenização Art. 479 CLT (50% dias restantes até ${fimContrato}): R$ ${indenizacaoArt479.toFixed(2)}.`]
      : []),
    ...(descontoArt480 > 0
      ? [`Desconto Art. 480 CLT (rescisão antecipada empregado): R$ ${descontoArt480.toFixed(2)}.`]
      : []),
    `13º Proporcional (${avos13}/12 avos${factorCulpa < 1 ? ' × 50% culpa recíproca' : ''}): R$ ${decimoTerceiroProporcional.toFixed(2)}.`,
    `Férias Proporcionais + 1/3 (${mesesAquisitivo}/12 avos): R$ ${feriasProporcionaisComTerco.toFixed(2)}${feriasVencidasComTerco > 0 ? ` | Vencidas + 1/3: R$ ${feriasVencidasComTerco.toFixed(2)}` : ''}.`,
    `INSS Rescisório R$ ${valorInss.toFixed(2)} · IRRF Rescisório R$ ${valorIrrf.toFixed(2)} · FGTS Mês R$ ${fgtsRescisorioMes.toFixed(2)} · Multa FGTS (${multaFgtsPercent}%) R$ ${multaFgtsValor.toFixed(2)}.`,
  ];

  return {
    cli: employee.cli,
    employeeId: employee.id,
    funcionarioNome: employee.nome,
    funcionarioCpf: employee.cpf,
    cargo: employee.cargo,
    dataAdmissao: employee.dataAdmissao,
    dataAviso,
    dataDesligamento,
    dataProjetadaAviso,
    prazoPagamento,
    motivo,
    avisoPrevio,
    diasAvisoPrevio,
    saldoSalario,
    avisoPrevioIndenizado,
    indenizacaoArt479,
    descontoArt480,
    decimoTerceiroProporcional,
    feriasVencidasComTerco,
    feriasProporcionaisComTerco,
    mediaVariaveis,
    multaFgtsPercent,
    saldoFgtsBase,
    multaFgtsValor,
    fgtsRescisorioMes,
    descontoAvisoPrevio,
    valorInss,
    valorIrrf,
    outrosDescontos,
    totalProventos,
    totalDescontos,
    valorLiquidoTrct,
    eventoEsocialAplicavel,
    direitoSeguroDesemprego,
    memoriaCalculo,
  };
};

const xmlEsc = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const buildEsocialEventPayload = (params: {
  code: EsocialEventCode;
  client: Client;
  employee?: HrEmployee;
  batch?: HrPayrollBatch;
  leave?: HrLeaveRecord;
  termination?: HrTerminationRecord;
  competencia: string;
  ambiente: 'producao' | 'producao_restrita';
  certificadoId?: string;
  certificadoTitular?: string;
  procuracaoInfo?: string;
  createdBy: string;
  today?: string;
}): HrEsocialEvent => {
  const refToday = params.today || todayIso();
  const meta = ESOCIAL_EVENT_CATALOG[params.code];
  const empDocDigits = onlyDigits(params.client.doc || '');
  const tpInsc = empDocDigits.length === 14 ? '1' : '2';
  const nrInsc = empDocDigits.length === 14 ? empDocDigits.slice(0, 8) : empDocDigits;
  const tpAmb = params.ambiente === 'producao' ? '1' : '2';
  const eventId = `ID${tpInsc}${empDocDigits.padEnd(14, '0').slice(0, 14)}${refToday.replace(/-/g, '')}000001${String(Math.floor(Math.random() * 90000) + 10000)}`;

  const validacoes: string[] = [];
  const rejeicoes: string[] = [];

  if (
    !empDocDigits ||
    (empDocDigits.length === 14 && !validateCnpj(empDocDigits)) ||
    (empDocDigits.length === 11 && !validateCpf(empDocDigits)) ||
    (empDocDigits.length !== 11 && empDocDigits.length !== 14)
  ) {
    rejeicoes.push('CNPJ/CPF do empregador inválido ou ausente no cadastro da empresa.');
  } else {
    validacoes.push(`Empregador validado (${params.client.nome} · ${params.client.doc}).`);
  }

  if (!params.certificadoId && !params.procuracaoInfo) {
    rejeicoes.push('Nenhum certificado digital (A1/A3) ou procuração eletrônica vinculada para assinatura do lote.');
  } else {
    validacoes.push(
      params.certificadoTitular
        ? `Certificado vinculado: ${params.certificadoTitular}.`
        : `Procuração eletrônica vinculada: ${params.procuracaoInfo}.`,
    );
  }

  const requiresEmployee: EsocialEventCode[] = [
    'S-2190',
    'S-2200',
    'S-2205',
    'S-2206',
    'S-2210',
    'S-2220',
    'S-2230',
    'S-2240',
    'S-2298',
    'S-2299',
    'S-2300',
    'S-2399',
    'S-1200',
    'S-1202',
    'S-1210',
    'S-2500',
  ];
  const emp = params.employee;
  if (requiresEmployee.includes(params.code)) {
    if (!emp) {
      rejeicoes.push(`Evento ${params.code} exige vínculo com um funcionário da empresa.`);
    } else {
      if (emp.cli !== params.client.id) {
        rejeicoes.push('Violação de isolamento: funcionário não pertence à empresa empregadora selecionada.');
      }
      if (!validateCpf(emp.cpf)) {
        rejeicoes.push(`CPF do trabalhador (${emp.cpf || 'vazio'}) inválido.`);
      } else {
        validacoes.push(`CPF do trabalhador validado (${formatCpf(emp.cpf)}).`);
      }
      if (!emp.dataAdmissao) {
        rejeicoes.push('Data de admissão obrigatória ausente.');
      }
      if (params.code === 'S-2200' && !emp.cbo) {
        rejeicoes.push('CBO obrigatório para evento de admissão S-2200.');
      }
      if (params.code === 'S-2200' && emp.tipoContrato === 'clt' && !emp.matricula) {
        rejeicoes.push('Matrícula do trabalhador obrigatória para S-2200.');
      }
    }
  }

  let bodyXml = '';
  if ((params.code === 'S-2200' || params.code === 'S-2190' || params.code === 'S-2300') && emp) {
    bodyXml = `
    <trabalhador>
      <cpfTrab>${xmlEsc(onlyDigits(emp.cpf))}</cpfTrab>
      <nmTrab>${xmlEsc(emp.nome)}</nmTrab>
      <dtNascto>${xmlEsc(emp.dataNascimento || '')}</dtNascto>
    </trabalhador>
    <vinculo>
      <matricula>${xmlEsc(emp.matricula || emp.id)}</matricula>
      <codCateg>${xmlEsc(emp.categoriaEsocial || (emp.tipoContrato === 'estagio' ? '901' : emp.tipoContrato === 'aprendiz' ? '103' : '101'))}</codCateg>
      <infoContrato>
        <nmCargo>${xmlEsc(emp.cargo)}</nmCargo>
        <CBOCargo>${xmlEsc(onlyDigits(emp.cbo || ''))}</CBOCargo>
        <vrSalFx>${emp.salario.toFixed(2)}</vrSalFx>
        <dtAdm>${xmlEsc(emp.dataAdmissao)}</dtAdm>
      </infoContrato>
    </vinculo>`;
  } else if (params.code === 'S-2230' && emp) {
    bodyXml = `
    <ideVinculo>
      <cpfTrab>${xmlEsc(onlyDigits(emp.cpf))}</cpfTrab>
      <matricula>${xmlEsc(emp.matricula || emp.id)}</matricula>
    </ideVinculo>
    <infoAfastamento>
      <iniAfastamento>
        <dtIniAfast>${xmlEsc(params.leave?.dataInicio || refToday)}</dtIniAfast>
        <codMotAfast>${xmlEsc(params.leave?.codigoEsocial || '15')}</codMotAfast>
      </iniAfastamento>
    </infoAfastamento>`;
  } else if ((params.code === 'S-2299' || params.code === 'S-2399') && emp) {
    const motivoCodeMap: Record<HrTerminationReason, string> = {
      justa_causa: '01',
      sem_justa_causa: '02',
      antecipada_empregador: '03',
      antecipada_empregado: '04',
      rescisao_antecipada_empregador: '03',
      rescisao_antecipada_empregado: '04',
      culpa_reciproca: '05',
      termino_contrato: '06',
      pedido_demissao: '07',
      morte_empregado: '10',
      rescisao_indireta: '02',
      acordo: '33',
    };
    const mtvCode = params.termination ? motivoCodeMap[params.termination.motivo] || '02' : '02';
    bodyXml = `
    <ideVinculo>
      <cpfTrab>${xmlEsc(onlyDigits(emp.cpf))}</cpfTrab>
      <matricula>${xmlEsc(emp.matricula || emp.id)}</matricula>
    </ideVinculo>
    <infoDeslig>
      <dtDeslig>${xmlEsc(params.termination?.dataDesligamento || emp.dataDesligamento || refToday)}</dtDeslig>
      <mtvDeslig>${mtvCode}</mtvDeslig>
      <vrLiqTRCT>${(params.termination?.valorLiquidoTrct || 0).toFixed(2)}</vrLiqTRCT>
    </infoDeslig>`;
  } else if ((params.code === 'S-2210' || params.code === 'S-2220' || params.code === 'S-2240') && emp) {
    bodyXml = `
    <ideVinculo>
      <cpfTrab>${xmlEsc(onlyDigits(emp.cpf))}</cpfTrab>
      <matricula>${xmlEsc(emp.matricula || emp.id)}</matricula>
    </ideVinculo>
    <infoSST>
      <dtRef>${xmlEsc(refToday)}</dtRef>
      <cargo>${xmlEsc(emp.cargo)}</cargo>
      <cbo>${xmlEsc(onlyDigits(emp.cbo || ''))}</cbo>
    </infoSST>`;
  } else if ((params.code === 'S-1200' || params.code === 'S-1202' || params.code === 'S-1210') && emp) {
    const line = params.batch?.linhas.find((l) => l.employeeId === emp.id);
    bodyXml = `
    <ideEvento>
      <perApur>${xmlEsc(params.competencia)}</perApur>
      <tpAmb>${tpAmb}</tpAmb>
    </ideEvento>
    <ideTrabalhador>
      <cpfTrab>${xmlEsc(onlyDigits(emp.cpf))}</cpfTrab>
    </ideTrabalhador>
    <dmDev>
      <vrTotProv>${(line?.totalProventos ?? emp.salario).toFixed(2)}</vrTotProv>
      <vrTotDesc>${(line?.totalDescontos ?? 0).toFixed(2)}</vrTotDesc>
      <vrLiq>${(line?.valorLiquido ?? emp.salario).toFixed(2)}</vrLiq>
    </dmDev>`;
  } else {
    bodyXml = `
    <ideEvento>
      <perApur>${xmlEsc(params.competencia)}</perApur>
      <tpAmb>${tpAmb}</tpAmb>
    </ideEvento>
    <infoComplementar>
      <nmRazao>${xmlEsc(params.client.nome)}</nmRazao>
      <qtdTrabalhadores>${params.batch?.linhas.length ?? 0}</qtdTrabalhadores>
    </infoComplementar>`;
  }

  const xmlPayload = `<?xml version="1.0" encoding="UTF-8"?>
<eSocial xmlns="http://www.esocial.gov.br/schema/evt/${meta.schema}">
  <evtEvento Id="${xmlEsc(eventId)}" codigo="${xmlEsc(params.code)}">
    <ideEmpregador>
      <tpInsc>${tpInsc}</tpInsc>
      <nrInsc>${xmlEsc(nrInsc)}</nrInsc>
    </ideEmpregador>${bodyXml}
  </evtEvento>
</eSocial>`;

  const hasErrors = rejeicoes.length > 0;
  return {
    id: uid(),
    cli: params.client.id,
    empresaNome: params.client.nome,
    empresaDocumento: params.client.doc || 'Não informado',
    codigoEvento: params.code,
    descricaoEvento: meta.titulo,
    employeeId: emp?.id,
    funcionarioNome: emp?.nome,
    funcionarioCpf: emp?.cpf,
    competencia: params.competencia,
    ambiente: params.ambiente,
    certificadoId: params.certificadoId,
    certificadoTitular: params.certificadoTitular,
    procuracaoInfo: params.procuracaoInfo,
    status: hasErrors ? 'erro_validacao' : 'validado_pronto',
    xmlPayload,
    validacoes,
    rejeicoes,
    mensagemRetorno: hasErrors
      ? 'Corrija as inconsistências apontadas antes de transmitir ao ambiente oficial do eSocial.'
      : 'XML S-1.3 validado estruturalmente. Pronto para transmissão oficial com certificado digital.',
    tentativas: 0,
    criadoEm: refToday,
    atualizadoEm: refToday,
    criadoPor: params.createdBy,
  };
};

export const buildCompanyChargesFromBatch = (
  batch: HrPayrollBatch,
  client: Client,
  actorName: string,
  today = todayIso(),
): HrChargeGuide[] => {
  const vencDia20 = nextMonthDueDate(batch.competencia, 20);
  const vencDia15 = nextMonthDueDate(batch.competencia, 15);
  const inssBruto = roundCurrency(
    batch.totalInssSegurados + batch.totalInssPatronal + batch.totalRatTerceiros,
  );
  const deducoesPrev = roundCurrency(
    (batch.totalSalarioFamilia || 0) + (batch.totalSalarioMaternidade || 0),
  );
  const totalInssDctf = Math.max(0, roundCurrency(inssBruto - deducoesPrev));
  const creditoInss = Math.max(0, roundCurrency(deducoesPrev - inssBruto));
  const labelComp = monthLabel(batch.competencia);

  const inssObsParts = [
    `Segurados R$ ${batch.totalInssSegurados.toFixed(2)} + Patronal/RAT/Terc. R$ ${(batch.totalInssPatronal + batch.totalRatTerceiros).toFixed(2)}`,
  ];
  if (deducoesPrev > 0) {
    inssObsParts.push(
      `(-) Deduções Sal. Família R$ ${(batch.totalSalarioFamilia || 0).toFixed(2)} / Maternidade R$ ${(batch.totalSalarioMaternidade || 0).toFixed(2)}`,
    );
  }
  if (creditoInss > 0) {
    inssObsParts.push(`Crédito INSS a compensar/PERDCOMP: R$ ${creditoInss.toFixed(2)}`);
  }

  const guides: HrChargeGuide[] = [
    {
      id: `chg-fgts-${client.id}-${batch.competencia}`,
      cli: client.id,
      competencia: batch.competencia,
      tipo: 'fgts_digital',
      titulo: `Guia FGTS Digital (GFD) — ${labelComp}`,
      orgao: 'FGTS Digital / MTE',
      valor: batch.totalFgts,
      vencimento: vencDia20,
      status: vencDia20 < today ? 'vencida' : 'calculada',
      portalUrl: DP_OFFICIAL_PORTALS.fgtsDigital,
      payrollBatchId: batch.id,
      observacoes: `Base FGTS de ${batch.linhas.length} trabalhador(es) — ${DP_PAYROLL_BATCH_KIND_LABELS[batch.tipo]}.`,
      atualizadoEm: today,
      atualizadoPor: actorName,
    },
    {
      id: `chg-dctf-${client.id}-${batch.competencia}`,
      cli: client.id,
      competencia: batch.competencia,
      tipo: 'dctfweb_inss',
      titulo: `DCTFWeb / DARF Previdenciário (INSS) — ${labelComp}`,
      orgao: 'Receita Federal / e-CAC',
      valor: totalInssDctf,
      vencimento: vencDia20,
      status: vencDia20 < today ? 'vencida' : 'calculada',
      portalUrl: DP_OFFICIAL_PORTALS.dctfWebEcac,
      payrollBatchId: batch.id,
      observacoes: inssObsParts.join(' · ') + '.',
      atualizadoEm: today,
      atualizadoPor: actorName,
    },
    {
      id: `chg-esocial-${client.id}-${batch.competencia}`,
      cli: client.id,
      competencia: batch.competencia,
      tipo: 'esocial_fechamento',
      titulo: `Fechamento eSocial (S-1299) — ${labelComp}`,
      orgao: 'eSocial Brasil',
      valor: 0,
      vencimento: vencDia15,
      status: vencDia15 < today ? 'vencida' : 'pendente',
      portalUrl: DP_OFFICIAL_PORTALS.esocialWeb,
      payrollBatchId: batch.id,
      observacoes: `Obrigação acessória mensal da folha (${batch.linhas.length} vínculo(s)).`,
      atualizadoEm: today,
      atualizadoPor: actorName,
    },
  ];

  if (batch.totalIrrf > 0) {
    guides.push({
      id: `chg-irrf-${client.id}-${batch.competencia}`,
      cli: client.id,
      competencia: batch.competencia,
      tipo: 'irrf_folha',
      titulo: `DARF IRRF sobre Folha (0561) — ${labelComp}`,
      orgao: 'Receita Federal / DCTFWeb',
      valor: batch.totalIrrf,
      vencimento: vencDia20,
      status: vencDia20 < today ? 'vencida' : 'calculada',
      portalUrl: DP_OFFICIAL_PORTALS.dctfWebEcac,
      payrollBatchId: batch.id,
      observacoes: `Retenção de IRRF apurada na folha ${labelComp}.`,
      atualizadoEm: today,
      atualizadoPor: actorName,
    });
  }

  return guides;
};

export interface DpCompanySummaryRow {
  client: Client;
  totalEmployees: number;
  activeEmployees: number;
  pendingAdmissions: number;
  activeLeaves: number;
  openTerminations: number;
  vacationsAlertCount: number;
  payrollStatus: 'fechada' | 'em_processamento' | 'pendente';
  payrollNetTotal: number;
  pendingEsocialCount: number;
  pendingGuidesCount: number;
  pendingGuidesTotal: number;
}

export interface DpOfficeOverview {
  totalCompaniesServed: number;
  totalActiveEmployees: number;
  pendingAdmissionsCount: number;
  payrollsInProcessingCount: number;
  terminationsInProgressCount: number;
  vacationsDueOrOverdueCount: number;
  activeLeavesCount: number;
  pendingOrRejectedEsocialCount: number;
  pendingGuidesCount: number;
  upcomingObligationsCount: number;
  totalPayrollMonthlyNet: number;
  companiesBreakdown: DpCompanySummaryRow[];
  vacationAlerts: EmployeeVacationAlert[];
}

const isGuidePending = (status: HrChargeGuide['status']): boolean =>
  status === 'calculada' ||
  status === 'declarada' ||
  status === 'pendente' ||
  status === 'gerada' ||
  status === 'vencida';

export const buildDpOfficeOverview = (
  state: AppState,
  refToday = todayIso(),
  competencia = refToday.slice(0, 7),
): DpOfficeOverview => {
  const clients = state.c || [];
  const employees = state.hrEmployees || [];
  const requests = state.hrRequests || [];
  const batches = state.hrPayrollBatches || [];
  const vacations = state.hrVacations || [];
  const leaves = state.hrLeaves || [];
  const terminations = state.hrTerminations || [];
  const esocialEvents = state.hrEsocialEvents || [];
  const charges = state.hrCharges || [];

  const vacationAlerts: EmployeeVacationAlert[] = [];
  for (const emp of employees) {
    const alert = evaluateEmployeeVacationAlert(emp, vacations, refToday);
    if (alert && (alert.situacao === 'vencida' || alert.situacao === 'proxima')) {
      vacationAlerts.push(alert);
    }
  }

  const companiesBreakdown: DpCompanySummaryRow[] = clients.map((client) => {
    const cEmps = employees.filter((e) => e.cli === client.id);
    const activeEmployees = cEmps.filter(
      (e) => e.status === 'ativo' || e.status === 'ferias' || e.status === 'afastado',
    ).length;
    const pendingAdmissions =
      cEmps.filter((e) => e.status === 'em_admissao').length +
      requests.filter(
        (r) =>
          r.cli === client.id &&
          r.tipo === 'admissao' &&
          (r.status === 'pendente' || r.status === 'em_analise') &&
          !cEmps.some((e) => e.id === r.employeeId && e.status === 'em_admissao'),
      ).length;
    const activeLeaves = leaves.filter((l) => l.cli === client.id && l.status === 'ativo').length;
    const openTerminations =
      terminations.filter(
        (t) =>
          t.cli === client.id &&
          (t.status === 'em_calculo' || t.status === 'conferida'),
      ).length +
      requests.filter(
        (r) =>
          r.cli === client.id &&
          r.tipo === 'rescisao' &&
          (r.status === 'pendente' || r.status === 'em_analise'),
      ).length;

    const cVacAlerts = vacationAlerts.filter((v) => v.employee.cli === client.id).length;
    const cBatches = batches.filter(
      (b) => b.cli === client.id && b.competencia === competencia,
    );
    const hasClosed = cBatches.some((b) => b.status === 'fechada');
    const hasOpen = cBatches.some((b) => b.status !== 'fechada');
    const payrollStatus: DpCompanySummaryRow['payrollStatus'] = hasClosed
      ? 'fechada'
      : hasOpen
        ? 'em_processamento'
        : 'pendente';
    const payrollNetTotal = roundCurrency(
      cBatches.reduce((acc, b) => acc + b.totalLiquido, 0),
    );

    const pendingEsocialCount = esocialEvents.filter(
      (e) =>
        e.cli === client.id &&
        e.status !== 'transmitido_confirmado' &&
        e.status !== 'retificado',
    ).length;

    const cPendingGuides = charges.filter((g) => g.cli === client.id && isGuidePending(g.status));
    const pendingGuidesTotal = roundCurrency(
      cPendingGuides.reduce((acc, g) => acc + g.valor, 0),
    );

    return {
      client,
      totalEmployees: cEmps.length,
      activeEmployees,
      pendingAdmissions,
      activeLeaves,
      openTerminations,
      vacationsAlertCount: cVacAlerts,
      payrollStatus,
      payrollNetTotal,
      pendingEsocialCount,
      pendingGuidesCount: cPendingGuides.length,
      pendingGuidesTotal,
    };
  });

  const upcomingLimitIso = addDaysIso(refToday, 10);
  const upcomingObligationsCount = charges.filter(
    (g) => isGuidePending(g.status) && g.vencimento <= upcomingLimitIso,
  ).length;

  return {
    totalCompaniesServed: clients.length,
    totalActiveEmployees: companiesBreakdown.reduce((acc, c) => acc + c.activeEmployees, 0),
    pendingAdmissionsCount: companiesBreakdown.reduce((acc, c) => acc + c.pendingAdmissions, 0),
    payrollsInProcessingCount: batches.filter((b) => b.status !== 'fechada').length,
    terminationsInProgressCount: companiesBreakdown.reduce((acc, c) => acc + c.openTerminations, 0),
    vacationsDueOrOverdueCount: vacationAlerts.length,
    activeLeavesCount: leaves.filter((l) => l.status === 'ativo').length,
    pendingOrRejectedEsocialCount: esocialEvents.filter(
      (e) => e.status !== 'transmitido_confirmado' && e.status !== 'retificado',
    ).length,
    pendingGuidesCount: charges.filter((g) => isGuidePending(g.status)).length,
    upcomingObligationsCount,
    totalPayrollMonthlyNet: roundCurrency(
      companiesBreakdown.reduce((acc, c) => acc + c.payrollNetTotal, 0),
    ),
    companiesBreakdown,
    vacationAlerts,
  };
};

export const DP_LEGISLATION_TABLES_REFERENCE = {
  vigencia: DEFAULT_2026_RULES.label,
  salarioMinimo: DEFAULT_2026_RULES.salarioMinimo,
  tetoInss: DEFAULT_2026_RULES.tetoInss,
  salarioFamiliaLimite: DEFAULT_2026_RULES.salarioFamiliaLimite,
  salarioFamiliaCota: DEFAULT_2026_RULES.salarioFamiliaCota,
  faixasInss: [
    { faixa: 'Até R$ 1.621,00', aliquota: '7,5%' },
    { faixa: 'De R$ 1.621,01 até R$ 2.902,84', aliquota: '9,0%' },
    { faixa: 'De R$ 2.902,85 até R$ 4.354,27', aliquota: '12,0%' },
    { faixa: 'De R$ 4.354,28 até R$ 8.475,55', aliquota: '14,0%' },
  ],
  faixasIrrf: [
    { faixa: 'Até R$ 2.428,80 (e isenção Lei 15.270/2025 até R$ 5.000,00)', aliquota: 'Isento', deducao: 'R$ 0,00' },
    { faixa: 'De R$ 2.428,81 até R$ 2.826,65', aliquota: '7,5%', deducao: 'R$ 182,16' },
    { faixa: 'De R$ 2.826,66 até R$ 3.751,05', aliquota: '15,0%', deducao: 'R$ 394,16' },
    { faixa: 'De R$ 3.751,06 até R$ 4.664,68', aliquota: '22,5%', deducao: 'R$ 675,49' },
    { faixa: 'Acima de R$ 4.664,68 (redução gradual até R$ 7.350,00)', aliquota: '27,5%', deducao: 'R$ 908,73' },
  ],
  deducaoDependenteIrrf: DEFAULT_2026_RULES.irrfDeducaoDependente,
  descontoSimplificadoMensal: DEFAULT_2026_RULES.irrfDescontoSimplificado,
  prazosMensais: [
    { obrigacao: 'eSocial Fechamento Periódico (S-1200 / S-1210 / S-1299)', prazo: 'Até o dia 15 do mês seguinte' },
    { obrigacao: 'FGTS Digital — Guia GFD (Lei 14.438/2022)', prazo: 'Até o dia 20 do mês seguinte' },
    { obrigacao: 'DCTFWeb — DARF Previdenciário (INSS) + IRRF Folha', prazo: 'Até o dia 20 do mês seguinte' },
    { obrigacao: 'Pagamento Salário Mensal (Art. 459 CLT)', prazo: 'Até o 5º dia útil do mês seguinte' },
    { obrigacao: 'Pagamento Férias (Art. 145 CLT)', prazo: 'Até 2 dias antes do início do gozo' },
    { obrigacao: 'Pagamento Verbas Rescisórias (Art. 477 §6º CLT)', prazo: 'Até 10 dias corridos após o desligamento' },
    { obrigacao: 'Admissão eSocial (S-2200 / S-2190)', prazo: 'Até o dia imediatamente anterior ao início das atividades' },
    { obrigacao: 'SST — CAT (S-2210) / ASO (S-2220) / Agentes (S-2240)', prazo: 'CAT 1º dia útil · ASO/Agentes até dia 15 do mês seguinte' },
  ],
};
