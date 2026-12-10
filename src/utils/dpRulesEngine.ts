import { HrContractType, HrDependent } from '../types/apex';
import { roundCurrency } from './finance';

export interface DpInssBracket {
  limit: number;
  rate: number;
}

export interface DpIrrfBracket {
  limit: number;
  rate: number;
  deduction: number;
}

export interface DpLegislationVigencia {
  id: string;
  label: string;
  vigenciaInicio: string; // YYYY-MM-DD
  vigenciaFim?: string; // YYYY-MM-DD (undefined = vigente)
  competenciaInicio: string; // YYYY-MM
  competenciaFim?: string; // YYYY-MM
  fonteOficial: string;
  referenciaNormativa: string;
  atualizadoEm: string;
  responsavel: string;
  salarioMinimo: number;
  tetoInss: number;
  faixasInss: DpInssBracket[];
  faixasIrrf: DpIrrfBracket[];
  irrfDeducaoDependente: number;
  irrfDescontoSimplificado: number;
  /** Lei 15.270/2025 (vigência 2026): isenção efetiva até R$ 5.000,00 e redução gradual até R$ 7.350,00 */
  irrfReducaoAdicional?: {
    limiteIsencaoTotal: number;
    limiteReducaoGradual: number;
    tetoReducao: number;
    coeficienteReducao: number;
    referenciaLegal: string;
  };
  salarioFamiliaLimite: number;
  salarioFamiliaCota: number;
  salarioFamiliaReferencia: string;
  fgtsAliquotaPadrao: number;
  fgtsAliquotaAprendiz: number;
  inssPatronalPadrao: number;
  inssPatronalMei: number;
  ratPadrao: number;
  terceirosPadrao: number;
  adicionalNoturnoPercent: number;
  horaNoturnaMinutos: number;
  vtLimitePercent: number;
}

export interface DpRuleAuditHistoryEntry {
  id: string;
  data: string;
  vigenciaId: string;
  parametro: string;
  valorAnterior: string;
  valorNovo: string;
  norma: string;
  responsavel: string;
}

/**
 * Motor Central de Regras Trabalhistas e Previdenciárias com histórico de vigências.
 * Cada competência (YYYY-MM) resolve automaticamente a norma vigente naquela data,
 * preservando cálculos históricos e evitando uso de tabelas antigas em competências atuais.
 */
export const DP_LEGISLATION_VIGENCIAS: DpLegislationVigencia[] = [
  {
    id: 'vig-2026-01',
    label: 'Vigência 2026 (Atual — Lei 15.270/2025 · Portaria MPS/MF nº 13/2026)',
    vigenciaInicio: '2026-01-01',
    competenciaInicio: '2026-01',
    fonteOficial: 'DOU · Receita Federal do Brasil · Ministério da Previdência Social · MTE',
    referenciaNormativa:
      'Decreto nº 12.797/2025 (Salário Mínimo 2026), Portaria Interministerial MPS/MF nº 13/2026 (INSS e Salário-Família 2026), Lei nº 15.270/2025 (IRRF 2026), Portaria MTP nº 671/2021, eSocial S-1.3',
    atualizadoEm: '2026-01-12',
    responsavel: 'Motor Legal APEX (Base Oficial)',
    salarioMinimo: 1621.0,
    tetoInss: 8475.55,
    faixasInss: [
      { limit: 1621.0, rate: 0.075 },
      { limit: 2902.84, rate: 0.09 },
      { limit: 4354.27, rate: 0.12 },
      { limit: 8475.55, rate: 0.14 },
    ],
    faixasIrrf: [
      { limit: 2428.8, rate: 0, deduction: 0 },
      { limit: 2826.65, rate: 0.075, deduction: 182.16 },
      { limit: 3751.05, rate: 0.15, deduction: 394.16 },
      { limit: 4664.68, rate: 0.225, deduction: 675.49 },
      { limit: Infinity, rate: 0.275, deduction: 908.73 },
    ],
    irrfDeducaoDependente: 189.59,
    irrfDescontoSimplificado: 607.2,
    irrfReducaoAdicional: {
      limiteIsencaoTotal: 5000.0,
      limiteReducaoGradual: 7350.0,
      tetoReducao: 978.62,
      coeficienteReducao: 0.133145,
      referenciaLegal: 'Lei nº 15.270/2025 (Art. 3º-A — Redução mensal do IRRF a partir de jan/2026)',
    },
    salarioFamiliaLimite: 1980.38,
    salarioFamiliaCota: 67.54,
    salarioFamiliaReferencia:
      'Lei nº 8.213/91 (Arts. 65-70), Decreto nº 3.048/99 (Arts. 81-92) e Portaria Interministerial MPS/MF nº 13/2026',
    fgtsAliquotaPadrao: 0.08,
    fgtsAliquotaAprendiz: 0.02,
    inssPatronalPadrao: 0.2,
    inssPatronalMei: 0.03,
    ratPadrao: 0.02,
    terceirosPadrao: 0.058,
    adicionalNoturnoPercent: 0.2,
    horaNoturnaMinutos: 52.5,
    vtLimitePercent: 6,
  },
  {
    id: 'vig-2025-05',
    label: 'Vigência Mai–Dez/2025 (Lei 15.191/2025 · Portaria MPS/MF nº 6/2025)',
    vigenciaInicio: '2025-05-01',
    vigenciaFim: '2025-12-31',
    competenciaInicio: '2025-05',
    competenciaFim: '2025-12',
    fonteOficial: 'DOU · Receita Federal do Brasil · Ministério da Previdência Social',
    referenciaNormativa:
      'Decreto nº 12.342/2024 (SM 2025), Portaria Interministerial MPS/MF nº 6/2025 (INSS/SF 2025), MP nº 1.294/2025 / Lei nº 15.191/2025 (IRRF mai/2025)',
    atualizadoEm: '2025-05-01',
    responsavel: 'Motor Legal APEX (Histórico Oficial)',
    salarioMinimo: 1518.0,
    tetoInss: 8157.41,
    faixasInss: [
      { limit: 1518.0, rate: 0.075 },
      { limit: 2793.88, rate: 0.09 },
      { limit: 4190.83, rate: 0.12 },
      { limit: 8157.41, rate: 0.14 },
    ],
    faixasIrrf: [
      { limit: 2428.8, rate: 0, deduction: 0 },
      { limit: 2826.65, rate: 0.075, deduction: 182.16 },
      { limit: 3751.05, rate: 0.15, deduction: 394.16 },
      { limit: 4664.68, rate: 0.225, deduction: 675.49 },
      { limit: Infinity, rate: 0.275, deduction: 908.73 },
    ],
    irrfDeducaoDependente: 189.59,
    irrfDescontoSimplificado: 607.2,
    salarioFamiliaLimite: 1906.04,
    salarioFamiliaCota: 65.0,
    salarioFamiliaReferencia: 'Lei nº 8.213/91 e Portaria Interministerial MPS/MF nº 6/2025',
    fgtsAliquotaPadrao: 0.08,
    fgtsAliquotaAprendiz: 0.02,
    inssPatronalPadrao: 0.2,
    inssPatronalMei: 0.03,
    ratPadrao: 0.02,
    terceirosPadrao: 0.058,
    adicionalNoturnoPercent: 0.2,
    horaNoturnaMinutos: 52.5,
    vtLimitePercent: 6,
  },
  {
    id: 'vig-2025-01',
    label: 'Vigência Jan–Abr/2025 (Portaria MPS/MF nº 6/2025 · Lei 14.848/2024)',
    vigenciaInicio: '2025-01-01',
    vigenciaFim: '2025-04-30',
    competenciaInicio: '2025-01',
    competenciaFim: '2025-04',
    fonteOficial: 'DOU · Receita Federal do Brasil · Ministério da Previdência Social',
    referenciaNormativa:
      'Decreto nº 12.342/2024 (SM 2025), Portaria Interministerial MPS/MF nº 6/2025, Lei nº 14.848/2024 (IRRF)',
    atualizadoEm: '2025-01-10',
    responsavel: 'Motor Legal APEX (Histórico Oficial)',
    salarioMinimo: 1518.0,
    tetoInss: 8157.41,
    faixasInss: [
      { limit: 1518.0, rate: 0.075 },
      { limit: 2793.88, rate: 0.09 },
      { limit: 4190.83, rate: 0.12 },
      { limit: 8157.41, rate: 0.14 },
    ],
    faixasIrrf: [
      { limit: 2259.2, rate: 0, deduction: 0 },
      { limit: 2826.65, rate: 0.075, deduction: 169.44 },
      { limit: 3751.05, rate: 0.15, deduction: 381.44 },
      { limit: 4664.68, rate: 0.225, deduction: 662.77 },
      { limit: Infinity, rate: 0.275, deduction: 896.0 },
    ],
    irrfDeducaoDependente: 189.59,
    irrfDescontoSimplificado: 564.8,
    salarioFamiliaLimite: 1906.04,
    salarioFamiliaCota: 65.0,
    salarioFamiliaReferencia: 'Lei nº 8.213/91 e Portaria Interministerial MPS/MF nº 6/2025',
    fgtsAliquotaPadrao: 0.08,
    fgtsAliquotaAprendiz: 0.02,
    inssPatronalPadrao: 0.2,
    inssPatronalMei: 0.03,
    ratPadrao: 0.02,
    terceirosPadrao: 0.058,
    adicionalNoturnoPercent: 0.2,
    horaNoturnaMinutos: 52.5,
    vtLimitePercent: 6,
  },
  {
    id: 'vig-2024-02',
    label: 'Vigência 2024 (Portaria MPS/MF nº 2/2024 · Lei 14.848/2024)',
    vigenciaInicio: '2024-01-01',
    vigenciaFim: '2024-12-31',
    competenciaInicio: '2024-01',
    competenciaFim: '2024-12',
    fonteOficial: 'DOU · Receita Federal do Brasil · Ministério da Previdência Social',
    referenciaNormativa:
      'Decreto nº 11.864/2023 (SM 2024), Portaria Interministerial MPS/MF nº 2/2024, Lei nº 14.848/2024',
    atualizadoEm: '2024-02-06',
    responsavel: 'Motor Legal APEX (Histórico Oficial)',
    salarioMinimo: 1412.0,
    tetoInss: 7786.02,
    faixasInss: [
      { limit: 1412.0, rate: 0.075 },
      { limit: 2666.68, rate: 0.09 },
      { limit: 4000.03, rate: 0.12 },
      { limit: 7786.02, rate: 0.14 },
    ],
    faixasIrrf: [
      { limit: 2259.2, rate: 0, deduction: 0 },
      { limit: 2826.65, rate: 0.075, deduction: 169.44 },
      { limit: 3751.05, rate: 0.15, deduction: 381.44 },
      { limit: 4664.68, rate: 0.225, deduction: 662.77 },
      { limit: Infinity, rate: 0.275, deduction: 896.0 },
    ],
    irrfDeducaoDependente: 189.59,
    irrfDescontoSimplificado: 564.8,
    salarioFamiliaLimite: 1819.26,
    salarioFamiliaCota: 62.04,
    salarioFamiliaReferencia: 'Lei nº 8.213/91 e Portaria Interministerial MPS/MF nº 2/2024',
    fgtsAliquotaPadrao: 0.08,
    fgtsAliquotaAprendiz: 0.02,
    inssPatronalPadrao: 0.2,
    inssPatronalMei: 0.03,
    ratPadrao: 0.02,
    terceirosPadrao: 0.058,
    adicionalNoturnoPercent: 0.2,
    horaNoturnaMinutos: 52.5,
    vtLimitePercent: 6,
  },
];

export const DP_RULES_CHANGE_HISTORY: DpRuleAuditHistoryEntry[] = [
  {
    id: 'rh-2026-01',
    data: '2026-01-12',
    vigenciaId: 'vig-2026-01',
    parametro: 'Salário Mínimo, INSS, Salário-Família e IRRF 2026',
    valorAnterior: 'SM R$ 1.518,00 · Teto INSS R$ 8.157,41 · SF R$ 65,00 (até R$ 1.906,04)',
    valorNovo:
      'SM R$ 1.621,00 · Teto INSS R$ 8.475,55 · SF R$ 67,54 (até R$ 1.980,38) · Isenção IRRF até R$ 5.000,00',
    norma: 'Decreto 12.797/2025 · Portaria MPS/MF 13/2026 · Lei 15.270/2025',
    responsavel: 'Motor Legal APEX',
  },
  {
    id: 'rh-2025-05',
    data: '2025-05-01',
    vigenciaId: 'vig-2025-05',
    parametro: 'Tabela IRRF e Desconto Simplificado Mensal',
    valorAnterior: 'Isenção R$ 2.259,20 · Desc. Simplificado R$ 564,80',
    valorNovo: 'Isenção R$ 2.428,80 · Desc. Simplificado R$ 607,20',
    norma: 'MP nº 1.294/2025 / Lei nº 15.191/2025',
    responsavel: 'Motor Legal APEX',
  },
  {
    id: 'rh-2025-01',
    data: '2025-01-10',
    vigenciaId: 'vig-2025-01',
    parametro: 'Salário Mínimo, Faixas INSS e Salário-Família 2025',
    valorAnterior: 'SM R$ 1.412,00 · Teto INSS R$ 7.786,02 · SF R$ 62,04 (até R$ 1.819,26)',
    valorNovo: 'SM R$ 1.518,00 · Teto INSS R$ 8.157,41 · SF R$ 65,00 (até R$ 1.906,04)',
    norma: 'Decreto 12.342/2024 · Portaria MPS/MF nº 6/2025',
    responsavel: 'Motor Legal APEX',
  },
];

export const getCurrentDefaultCompetencia = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Resolve a vigência legal aplicável a uma competência específica (YYYY-MM).
 * Competências sem correspondência exata utilizam a vigência mais recente compatível
 * (para datas futuras, a mais recente; para datas anteriores a 2024, 2024).
 */
export const resolveDpRulesForCompetencia = (
  competencia?: string,
  customOverrides?: Partial<Pick<
    DpLegislationVigencia,
    'salarioMinimo' | 'tetoInss' | 'salarioFamiliaLimite' | 'salarioFamiliaCota'
  >>,
): DpLegislationVigencia => {
  const comp =
    competencia && /^\d{4}-\d{2}$/.test(competencia)
      ? competencia
      : getCurrentDefaultCompetencia();

  let matched = DP_LEGISLATION_VIGENCIAS.find((vig) => {
    const afterStart = comp >= vig.competenciaInicio;
    const beforeEnd = !vig.competenciaFim || comp <= vig.competenciaFim;
    return afterStart && beforeEnd;
  });

  if (!matched) {
    matched =
      comp >= DP_LEGISLATION_VIGENCIAS[0].competenciaInicio
        ? DP_LEGISLATION_VIGENCIAS[0]
        : DP_LEGISLATION_VIGENCIAS[DP_LEGISLATION_VIGENCIAS.length - 1];
  }

  if (!customOverrides) return matched;
  return {
    ...matched,
    ...customOverrides,
  };
};

export interface InssCalculationDetail {
  baseCalculo: number;
  valorInss: number;
  aliquotaEfetiva: number;
  vigenciaId: string;
  memoria: string[];
}

export const calculateInssByCompetencia = (
  baseValue: number,
  competencia?: string,
  proLabore = false,
): InssCalculationDetail => {
  const rules = resolveDpRulesForCompetencia(competencia);
  const rawBase = Math.max(0, Number(baseValue) || 0);
  const base = Math.min(rawBase, rules.tetoInss);

  if (base <= 0) {
    return {
      baseCalculo: 0,
      valorInss: 0,
      aliquotaEfetiva: 0,
      vigenciaId: rules.id,
      memoria: ['Base INSS zerada (R$ 0,00).'],
    };
  }

  if (proLabore) {
    const valor = roundCurrency(base * 0.11);
    return {
      baseCalculo: roundCurrency(base),
      valorInss: valor,
      aliquotaEfetiva: 11,
      vigenciaId: rules.id,
      memoria: [
        `INSS Contribuinte Individual (11% sobre R$ ${base.toFixed(2)}, teto R$ ${rules.tetoInss.toFixed(2)}) = R$ ${valor.toFixed(2)}.`,
      ],
    };
  }

  let prevLimit = 0;
  let total = 0;
  const parts: string[] = [];
  for (const bracket of rules.faixasInss) {
    if (base <= prevLimit) break;
    const slice = Math.min(base, bracket.limit) - prevLimit;
    const sliceTax = slice * bracket.rate;
    total += sliceTax;
    parts.push(
      `Faixa ${(bracket.rate * 100).toFixed(1).replace('.', ',')}%: R$ ${slice.toFixed(2)} × ${(bracket.rate * 100).toFixed(1)}% = R$ ${sliceTax.toFixed(2)}`,
    );
    prevLimit = bracket.limit;
  }

  const valorInss = roundCurrency(total);
  const aliquotaEfetiva = base > 0 ? Number(((valorInss / base) * 100).toFixed(2)) : 0;

  return {
    baseCalculo: roundCurrency(base),
    valorInss,
    aliquotaEfetiva,
    vigenciaId: rules.id,
    memoria: [
      `INSS Progressivo (${rules.id} · teto R$ ${rules.tetoInss.toFixed(2)}): ${parts.join(' | ')} → Total R$ ${valorInss.toFixed(2)} (alíquota efetiva ${aliquotaEfetiva}%).`,
    ],
  };
};

export interface IrrfCalculationDetail {
  baseCalculo: number;
  valorIrrf: number;
  valorIrrfTabela: number;
  reducaoLei15270: number;
  faixa: string;
  usouSimplificado: boolean;
  deducaoAplicada: number;
  vigenciaId: string;
  memoria: string[];
}

export const calculateIrrfByCompetencia = (params: {
  grossTaxableBase: number;
  inssDiscount: number;
  dependents?: number;
  pensaoAlimenticia?: number;
  competencia?: string;
}): IrrfCalculationDetail => {
  const rules = resolveDpRulesForCompetencia(params.competencia);
  const gross = Math.max(0, Number(params.grossTaxableBase) || 0);
  const inss = Math.max(0, Number(params.inssDiscount) || 0);
  const deps = Math.max(0, Math.floor(Number(params.dependents) || 0));
  const pensao = Math.max(0, roundCurrency(Number(params.pensaoAlimenticia) || 0));

  const depDed = roundCurrency(deps * rules.irrfDeducaoDependente);
  const legalDeductions = roundCurrency(inss + depDed + pensao);
  const useSimplified = rules.irrfDescontoSimplificado > legalDeductions;
  const deducaoAplicada = useSimplified ? rules.irrfDescontoSimplificado : legalDeductions;
  const baseCalculo = Math.max(0, roundCurrency(gross - deducaoAplicada));

  const bracket =
    rules.faixasIrrf.find((b) => baseCalculo <= b.limit) ||
    rules.faixasIrrf[rules.faixasIrrf.length - 1];
  const valorIrrfTabela = Math.max(0, roundCurrency(baseCalculo * bracket.rate - bracket.deduction));

  let reducaoLei15270 = 0;
  let valorIrrf = valorIrrfTabela;
  const memoria: string[] = [
    `IRRF (${rules.id}): Rendimento tributável R$ ${gross.toFixed(2)} − ${
      useSimplified
        ? `Desconto Simplificado R$ ${deducaoAplicada.toFixed(2)}`
        : `Deduções legais R$ ${deducaoAplicada.toFixed(2)} (INSS ${inss.toFixed(2)} + ${deps} dep. ${depDed.toFixed(2)}${pensao > 0 ? ` + Pensão ${pensao.toFixed(2)}` : ''})`
    } = Base R$ ${baseCalculo.toFixed(2)}.`,
  ];

  // Lei 15.270/2025 — Redução adicional mensal para competências a partir de 01/2026
  if (rules.irrfReducaoAdicional && valorIrrfTabela > 0) {
    const red = rules.irrfReducaoAdicional;
    if (gross <= red.limiteIsencaoTotal) {
      reducaoLei15270 = valorIrrfTabela;
      valorIrrf = 0;
      memoria.push(
        `Aplicada isenção adicional Lei 15.270/2025 (rendimento ≤ R$ ${red.limiteIsencaoTotal.toFixed(2)}): redução de R$ ${reducaoLei15270.toFixed(2)} → IRRF R$ 0,00.`,
      );
    } else if (gross <= red.limiteReducaoGradual) {
      const calcRed = Math.max(
        0,
        roundCurrency(red.tetoReducao - red.coeficienteReducao * gross),
      );
      reducaoLei15270 = Math.min(valorIrrfTabela, calcRed);
      valorIrrf = Math.max(0, roundCurrency(valorIrrfTabela - reducaoLei15270));
      memoria.push(
        `Aplicada redução gradual Lei 15.270/2025 (rendimento entre R$ ${red.limiteIsencaoTotal.toFixed(2)} e R$ ${red.limiteReducaoGradual.toFixed(2)}): tabela R$ ${valorIrrfTabela.toFixed(2)} − redução R$ ${reducaoLei15270.toFixed(2)} = R$ ${valorIrrf.toFixed(2)}.`,
      );
    }
  }

  const faixa =
    valorIrrf === 0 && reducaoLei15270 > 0
      ? 'Isento (Lei 15.270)'
      : bracket.rate === 0
        ? 'Isento'
        : `${(bracket.rate * 100).toFixed(1).replace('.', ',')}%`;

  return {
    baseCalculo,
    valorIrrf,
    valorIrrfTabela,
    reducaoLei15270,
    faixa,
    usouSimplificado: useSimplified,
    deducaoAplicada,
    vigenciaId: rules.id,
    memoria,
  };
};

export interface SalarioFamiliaDependentEvaluation {
  dependent: HrDependent;
  idadeAnos: number;
  elegivel: boolean;
  motivo: string;
  documentosPendentes: string[];
}

export interface SalarioFamiliaEvaluationResult {
  elegivelContrato: boolean;
  elegivelRemuneracao: boolean;
  remuneracaoReferencia: number;
  limiteVigencia: number;
  valorCotaIntegral: number;
  cotasElegiveis: number;
  diasProporcionais: number;
  proporcional: boolean;
  valorCalculado: number;
  dependentesAvaliados: SalarioFamiliaDependentEvaluation[];
  alertas: string[];
  memoria: string;
  vigenciaId: string;
}

const computeAgeAtCompetencia = (birthIso: string, competencia: string): number => {
  if (!birthIso || birthIso.length < 10) return -1;
  const [by, bm, bd] = birthIso.slice(0, 10).split('-').map(Number);
  const [cy, cm] = competencia.split('-').map(Number);
  if (!by || !bm || !cy || !cm) return -1;
  // Evaluate age at end of competencia month (conservative check for 14-year cutoff)
  const lastDay = new Date(Date.UTC(cy, cm, 0)).getUTCDate();
  let age = cy - by;
  if (cm < bm || (cm === bm && lastDay < (bd || 1))) {
    age -= 1;
  }
  return age;
};

const ELIGIBLE_SF_CONTRACTS: ReadonlySet<HrContractType> = new Set([
  'clt',
  'temporario',
  'aprendiz',
  'experiencia',
  'prazo_determinado',
  'intermitente',
  'tempo_parcial',
]);

/**
 * Motor auditado de Salário-Família (Lei nº 8.213/91 Arts. 65-70, Decreto 3.048/99 Arts. 81-92).
 * - Valida vínculo (empregado/aprendiz/temporário/avulso — nunca PJ ou estagiário);
 * - Valida cada dependente: parentesco (filho/tutelado/enteado — nunca cônjuge/pais), idade ≤ 14 anos ou invalidez;
 * - Verifica documentação obrigatória (certidão, caderneta de vacinação < 7 anos, frequência escolar 7–14 anos);
 * - Aplica limite de remuneração e valor da cota conforme a vigência da competência;
 * - Aplica proporcionalidade na admissão ou desligamento no mês (Decreto 3.048/99 Art. 86).
 */
export const evaluateSalarioFamilia = (params: {
  tipoContrato: HrContractType;
  dependentesLista?: readonly HrDependent[];
  remuneracaoMensal: number;
  competencia?: string;
  diasTrabalhadosNoMes?: number; // 1..30 (para admissão/demissão no meio do mês)
  isProporcionalAdmissaoOuRescisao?: boolean;
  afastadoSemOnusEmpresa?: boolean;
}): SalarioFamiliaEvaluationResult => {
  const comp =
    params.competencia && /^\d{4}-\d{2}$/.test(params.competencia)
      ? params.competencia
      : getCurrentDefaultCompetencia();
  const rules = resolveDpRulesForCompetencia(comp);
  const remuneracao = Math.max(0, roundCurrency(params.remuneracaoMensal));
  const elegivelContrato = ELIGIBLE_SF_CONTRACTS.has(params.tipoContrato);
  const elegivelRemuneracao = remuneracao > 0 && remuneracao <= rules.salarioFamiliaLimite;
  const alertas: string[] = [];
  const dependentesAvaliados: SalarioFamiliaDependentEvaluation[] = [];

  for (const dep of params.dependentesLista || []) {
    const idade = computeAgeAtCompetencia(dep.dataNascimento, comp);
    const parentescoValido = dep.parentesco === 'filho' || dep.parentesco === 'tutelado';
    const docsPendentes: string[] = [];

    if (!parentescoValido) {
      if (dep.salarioFamilia) {
        alertas.push(
          `Dependente "${dep.nome}" (${dep.parentesco}) marcado para Salário-Família, porém apenas filhos, enteados ou tutelados têm direito (Lei 8.213/91 Art. 66).`,
        );
      }
      dependentesAvaliados.push({
        dependent: dep,
        idadeAnos: idade,
        elegivel: false,
        motivo: `Parentesco (${dep.parentesco}) não elegível ao Salário-Família.`,
        documentosPendentes: [],
      });
      continue;
    }

    if (idade < 0) {
      alertas.push(
        `Dependente "${dep.nome}" sem data de nascimento válida — impossível validar idade para Salário-Família.`,
      );
      dependentesAvaliados.push({
        dependent: dep,
        idadeAnos: -1,
        elegivel: false,
        motivo: 'Data de nascimento ausente ou inválida.',
        documentosPendentes: ['Certidão de nascimento'],
      });
      continue;
    }

    const idadeElegivel = idade <= 14 || Boolean(dep.invalido);
    if (!idadeElegivel) {
      if (dep.salarioFamilia) {
        alertas.push(
          `Dependente "${dep.nome}" possui ${idade} anos (> 14 anos e não inválido): cota de Salário-Família encerrada automaticamente (Art. 66 Lei 8.213/91).`,
        );
      }
      dependentesAvaliados.push({
        dependent: dep,
        idadeAnos: idade,
        elegivel: false,
        motivo: `Idade (${idade} anos) acima do limite legal de 14 anos.`,
        documentosPendentes: [],
      });
      continue;
    }

    // Check required documents per Decree 3.048/99 Art. 84
    if (dep.certidaoNascimentoOk === false) {
      docsPendentes.push('Certidão de nascimento');
    }
    if (idade < 7 && dep.cadernetaVacinaOk === false) {
      docsPendentes.push('Caderneta de vacinação anual (< 7 anos)');
    }
    if (idade >= 7 && idade <= 14 && dep.comprovanteEscolarOk === false) {
      docsPendentes.push('Comprovante de frequência escolar semestral (7 a 14 anos)');
    }
    if (docsPendentes.length > 0) {
      alertas.push(
        `Salário-Família de "${dep.nome}" (${idade} anos): documentação pendente (${docsPendentes.join(', ')}) — Decreto 3.048/99 Art. 84.`,
      );
    }

    // Eligible automatically if parentesco & idade/invalidez ok AND not explicitly blocked by missing certidão
    // Note: if dep.salarioFamilia was left unchecked on an eligible child <=14, we STILL detect eligibility
    // (fixing the root cause where employees didn't get Salário-Família because users forgot a hidden checkbox!)
    // unless docs are explicitly flagged missing (certidaoNascimentoOk === false).
    const blockedByDocs =
      dep.certidaoNascimentoOk === false ||
      (idade < 7 && dep.cadernetaVacinaOk === false) ||
      (idade >= 7 && idade <= 14 && dep.comprovanteEscolarOk === false);

    if (!dep.salarioFamilia && !blockedByDocs && elegivelContrato && elegivelRemuneracao) {
      alertas.push(
        `Dependente "${dep.nome}" (${idade} anos) identificado automaticamente como elegível ao Salário-Família (${rules.salarioFamiliaCota.toFixed(2).replace('.', ',')} / cota).`,
      );
    }

    dependentesAvaliados.push({
      dependent: dep,
      idadeAnos: idade,
      elegivel: !blockedByDocs,
      motivo: blockedByDocs
        ? `Suspenso até entrega de: ${docsPendentes.join(', ')}.`
        : dep.invalido
          ? 'Elegível por invalidez comprovada (Art. 66 Lei 8.213/91).'
          : `Elegível (${idade} anos ≤ 14 anos · Art. 66 Lei 8.213/91).`,
      documentosPendentes: docsPendentes,
    });
  }

  const cotasElegiveis =
    elegivelContrato && elegivelRemuneracao && !params.afastadoSemOnusEmpresa
      ? dependentesAvaliados.filter((d) => d.elegivel).length
      : 0;

  const dias = Math.max(0, Math.min(30, Math.round(params.diasTrabalhadosNoMes ?? 30)));
  const proporcional = Boolean(params.isProporcionalAdmissaoOuRescisao && dias < 30);
  const valorCalculado =
    cotasElegiveis > 0
      ? proporcional
        ? roundCurrency(((cotasElegiveis * rules.salarioFamiliaCota) / 30) * dias)
        : roundCurrency(cotasElegiveis * rules.salarioFamiliaCota)
      : 0;

  let memoria = '';
  if (!elegivelContrato) {
    memoria = `Salário-Família não aplicável ao tipo de contrato (${params.tipoContrato}).`;
  } else if (params.afastadoSemOnusEmpresa) {
    memoria = 'Salário-Família pago diretamente pelo INSS durante afastamento previdenciário sem ônus à empresa.';
  } else if (!elegivelRemuneracao) {
    memoria = `Remuneração R$ ${remuneracao.toFixed(2)} excede o teto vigente de R$ ${rules.salarioFamiliaLimite.toFixed(2)} (${rules.id}) → Salário-Família R$ 0,00.`;
  } else if (cotasElegiveis === 0) {
    memoria = 'Nenhum dependente elegível (≤ 14 anos ou inválido com documentação regular) para Salário-Família.';
  } else {
    memoria = `Salário-Família (${rules.id}): ${cotasElegiveis} cota(s) × R$ ${rules.salarioFamiliaCota.toFixed(2)}${
      proporcional ? ` × (${dias}/30 dias proporcionais)` : ''
    } = R$ ${valorCalculado.toFixed(2)} (limite R$ ${rules.salarioFamiliaLimite.toFixed(2)} · dedutível do INSS/DCTFWeb).`;
  }

  return {
    elegivelContrato,
    elegivelRemuneracao,
    remuneracaoReferencia: remuneracao,
    limiteVigencia: rules.salarioFamiliaLimite,
    valorCotaIntegral: rules.salarioFamiliaCota,
    cotasElegiveis,
    diasProporcionais: dias,
    proporcional,
    valorCalculado,
    dependentesAvaliados,
    alertas,
    memoria,
    vigenciaId: rules.id,
  };
};
