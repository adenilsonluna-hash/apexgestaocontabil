import { HrContractType, HrDependent, PayrollCalcKind } from '../types/apex';
import {
  calculateInssByCompetencia,
  calculateIrrfByCompetencia,
  evaluateSalarioFamilia,
  resolveDpRulesForCompetencia,
} from './dpRulesEngine';
import { roundCurrency } from './finance';

export const PAYROLL_CALC_KIND_LABELS: Record<PayrollCalcKind, string> = {
  mensal: 'Folha Mensal Regular',
  complementar: 'Folha Complementar',
  pro_labore: 'Pró-Labore / Sócios',
  ferias: 'Férias + 1/3 Constitucional',
  decimo_terceiro_1: '13º Salário — 1ª Parcela',
  decimo_terceiro_2: '13º Salário — 2ª Parcela',
};

const CURRENT_RULES = resolveDpRulesForCompetencia('2026-01');
export const INSS_MAX_CEILING = CURRENT_RULES.tetoInss;

export const calculateProgressiveInss = (
  baseValue: number,
  competencia?: string,
): number => {
  return calculateInssByCompetencia(baseValue, competencia || '2026-01', false).valorInss;
};

export const calculateProLaboreInss = (
  baseValue: number,
  competencia?: string,
): number => {
  return calculateInssByCompetencia(baseValue, competencia || '2026-01', true).valorInss;
};

export const calculateIrrf = (
  grossTaxableBase: number,
  inssDiscount: number,
  dependents = 0,
  competencia?: string,
  pensaoAlimenticia = 0,
): {
  baseCalculo: number;
  valorIrrf: number;
  faixa: string;
  usouSimplificado: boolean;
  reducaoLei15270: number;
  vigenciaId: string;
} => {
  const detail = calculateIrrfByCompetencia({
    grossTaxableBase,
    inssDiscount,
    dependents,
    pensaoAlimenticia,
    competencia: competencia || '2026-01',
  });
  return {
    baseCalculo: detail.baseCalculo,
    valorIrrf: detail.valorIrrf,
    faixa: detail.faixa,
    usouSimplificado: detail.usouSimplificado,
    reducaoLei15270: detail.reducaoLei15270,
    vigenciaId: detail.vigenciaId,
  };
};

export interface PayrollCalculationInput {
  kind: PayrollCalcKind;
  salarioBase: number;
  competencia?: string;
  tipoContrato?: HrContractType;
  dependentes?: number;
  dependentesLista?: HrDependent[];
  horasExtrasValor?: number;
  adicionaisValor?: number;
  faltasDesconto?: number;
  valeTransportePercent?: number; // e.g., 6 or 0
  pensaoAlimenticia?: number;
  outrosDescontos?: number;
  diasTrabalhados?: number; // 1..30
  diasFerias?: number; // default 30
  mesesTrabalhados13?: number; // 1..12, default 12
  primeiraParcelaPaga13?: number;
}

export interface PayslipItemLine {
  codigo: string;
  descricao: string;
  referencia: string;
  provento: number;
  desconto: number;
}

export interface PayrollCalculationResult {
  kind: PayrollCalcKind;
  competencia: string;
  vigenciaId: string;
  itens: PayslipItemLine[];
  totalProventos: number;
  totalDescontos: number;
  valorLiquido: number;
  baseInss: number;
  valorInss: number;
  baseIrrf: number;
  valorIrrf: number;
  faixaIrrf: string;
  baseFgts: number;
  valorFgts: number;
  salarioFamiliaCotas: number;
  salarioFamiliaValor: number;
  memoriaCalculo: string[];
}

export const calculatePayroll = (
  input: PayrollCalculationInput,
): PayrollCalculationResult => {
  const comp = input.competencia && /^\d{4}-\d{2}$/.test(input.competencia) ? input.competencia : '2026-01';
  const rules = resolveDpRulesForCompetencia(comp);
  const salario = Math.max(0, roundCurrency(input.salarioBase));
  const deps =
    input.dependentesLista && input.dependentesLista.length > 0
      ? input.dependentesLista.filter((d) => d.deducaoIrrf).length
      : Math.max(0, Math.floor(input.dependentes || 0));
  const extras = Math.max(0, roundCurrency(input.horasExtrasValor || 0));
  const adicionais = Math.max(0, roundCurrency(input.adicionaisValor || 0));
  const faltas = Math.max(0, roundCurrency(input.faltasDesconto || 0));
  const pensao = Math.max(0, roundCurrency(input.pensaoAlimenticia || 0));
  const outrosDesc = Math.max(0, roundCurrency(input.outrosDescontos || 0));
  const vtPct = Math.max(0, Math.min(6, Number(input.valeTransportePercent) || 0));
  const contrato: HrContractType = input.tipoContrato || 'clt';
  const fgtsRate =
    contrato === 'aprendiz'
      ? rules.fgtsAliquotaAprendiz
      : contrato === 'estagio' || contrato === 'pj'
        ? 0
        : rules.fgtsAliquotaPadrao;

  const itens: PayslipItemLine[] = [];
  const memoriaCalculo: string[] = [
    `Vigência aplicada: ${rules.label} (${rules.id}) · Competência ${comp}.`,
  ];
  let baseInss = 0;
  let valorInss = 0;
  let baseFgts = 0;
  let valorFgts = 0;
  let baseIrrf = 0;
  let valorIrrf = 0;
  let faixaIrrf = 'Isento';
  let salarioFamiliaCotas = 0;
  let salarioFamiliaValor = 0;

  if (input.kind === 'mensal') {
    const dias = Math.max(1, Math.min(30, Math.round(input.diasTrabalhados ?? 30)));
    const salProporcional = dias < 30 ? roundCurrency((salario / 30) * dias) : salario;

    itens.push({
      codigo: '001',
      descricao: dias < 30 ? 'Saldo de Salário (Proporcional)' : 'Salário Base Mensal',
      referencia: `${dias}d`,
      provento: salProporcional,
      desconto: 0,
    });
    if (extras > 0) {
      itens.push({ codigo: '010', descricao: 'Horas Extras / DSR', referencia: 'Calc.', provento: extras, desconto: 0 });
    }
    if (adicionais > 0) {
      itens.push({ codigo: '015', descricao: 'Adicionais / Comissões', referencia: 'Mês', provento: adicionais, desconto: 0 });
    }
    if (faltas > 0) {
      itens.push({ codigo: '205', descricao: 'Faltas / Atrasos', referencia: 'Desc.', provento: 0, desconto: faltas });
    }

    const remBruta = Math.max(0, roundCurrency(salProporcional + extras + adicionais - faltas));

    // Salário-Família auditado por competência
    if (input.dependentesLista && input.dependentesLista.length > 0) {
      const sf = evaluateSalarioFamilia({
        tipoContrato: contrato,
        dependentesLista: input.dependentesLista,
        remuneracaoMensal: remBruta,
        competencia: comp,
        diasTrabalhadosNoMes: dias,
        isProporcionalAdmissaoOuRescisao: dias < 30,
      });
      salarioFamiliaCotas = sf.cotasElegiveis;
      salarioFamiliaValor = sf.valorCalculado;
      memoriaCalculo.push(sf.memoria);
      if (sf.valorCalculado > 0) {
        itens.push({
          codigo: '002',
          descricao: 'Salário-Família (Cota Previdenciária)',
          referencia: `${sf.cotasElegiveis} cota(s)`,
          provento: sf.valorCalculado,
          desconto: 0,
        });
      }
    }

    baseInss = remBruta;
    const inssDetail =
      contrato === 'estagio' || contrato === 'pj'
        ? { valorInss: 0, memoria: ['Vínculo sem retenção de INSS em folha.'] }
        : calculateInssByCompetencia(baseInss, comp, false);
    valorInss = inssDetail.valorInss;
    memoriaCalculo.push(...inssDetail.memoria);
    if (valorInss > 0) {
      itens.push({ codigo: '301', descricao: 'INSS sobre Salário', referencia: 'Prog.', provento: 0, desconto: valorInss });
    }

    const irDetail =
      contrato === 'pj'
        ? { baseCalculo: 0, valorIrrf: 0, faixa: 'Isento', memoria: ['Contrato PJ sem retenção de IRRF salarial.'] }
        : calculateIrrfByCompetencia({
            grossTaxableBase: remBruta,
            inssDiscount: valorInss,
            dependents: deps,
            pensaoAlimenticia: pensao,
            competencia: comp,
          });
    baseIrrf = irDetail.baseCalculo;
    valorIrrf = irDetail.valorIrrf;
    faixaIrrf = irDetail.faixa;
    memoriaCalculo.push(...irDetail.memoria);
    if (valorIrrf > 0) {
      itens.push({ codigo: '302', descricao: 'IRRF Retido na Fonte', referencia: faixaIrrf, provento: 0, desconto: valorIrrf });
    }

    if (pensao > 0) {
      itens.push({ codigo: '308', descricao: 'Pensão Alimentícia Judicial', referencia: 'Ofício', provento: 0, desconto: pensao });
    }
    if (vtPct > 0) {
      const vtVal = roundCurrency(salProporcional * (vtPct / 100));
      itens.push({ codigo: '310', descricao: 'Vale-Transporte', referencia: `${vtPct}%`, provento: 0, desconto: vtVal });
    }
    if (outrosDesc > 0) {
      itens.push({ codigo: '399', descricao: 'Outros Descontos', referencia: 'Diversos', provento: 0, desconto: outrosDesc });
    }

    baseFgts = remBruta;
    valorFgts = roundCurrency(baseFgts * fgtsRate);
    memoriaCalculo.push(`FGTS (${(fgtsRate * 100).toFixed(0)}% sobre R$ ${baseFgts.toFixed(2)}) = R$ ${valorFgts.toFixed(2)}.`);
  } else if (input.kind === 'pro_labore') {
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
      itens.push({ codigo: '301', descricao: 'INSS Contribuinte Individual', referencia: '11%', provento: 0, desconto: valorInss });
    }
    const ir = calculateIrrfByCompetencia({
      grossTaxableBase: salario,
      inssDiscount: valorInss,
      dependents: deps,
      pensaoAlimenticia: pensao,
      competencia: comp,
    });
    baseIrrf = ir.baseCalculo;
    valorIrrf = ir.valorIrrf;
    faixaIrrf = ir.faixa;
    memoriaCalculo.push(...ir.memoria);
    if (valorIrrf > 0) {
      itens.push({ codigo: '302', descricao: 'IRRF sobre Pró-Labore', referencia: faixaIrrf, provento: 0, desconto: valorIrrf });
    }
    if (pensao > 0) {
      itens.push({ codigo: '308', descricao: 'Pensão Alimentícia Judicial', referencia: 'Ofício', provento: 0, desconto: pensao });
    }
    if (outrosDesc > 0) {
      itens.push({ codigo: '399', descricao: 'Outros Descontos', referencia: 'Div.', provento: 0, desconto: outrosDesc });
    }
    baseFgts = 0;
    valorFgts = 0;
  } else if (input.kind === 'ferias') {
    const dias = Math.max(1, Math.min(30, Math.floor(input.diasFerias || 30)));
    const feriasValor = roundCurrency((salario / 30) * dias + adicionais);
    const tercoConst = roundCurrency(feriasValor / 3);
    itens.push(
      { codigo: '020', descricao: 'Férias Gozadas', referencia: `${dias}d`, provento: feriasValor, desconto: 0 },
      { codigo: '021', descricao: '1/3 Constitucional de Férias', referencia: '33,33%', provento: tercoConst, desconto: 0 },
    );
    const brutoFerias = roundCurrency(feriasValor + tercoConst);
    baseInss = brutoFerias;
    const inssDetail = calculateInssByCompetencia(baseInss, comp, false);
    valorInss = inssDetail.valorInss;
    memoriaCalculo.push(...inssDetail.memoria);
    if (valorInss > 0) {
      itens.push({ codigo: '301', descricao: 'INSS sobre Férias', referencia: 'Prog.', provento: 0, desconto: valorInss });
    }
    const ir = calculateIrrfByCompetencia({
      grossTaxableBase: brutoFerias,
      inssDiscount: valorInss,
      dependents: deps,
      pensaoAlimenticia: pensao,
      competencia: comp,
    });
    baseIrrf = ir.baseCalculo;
    valorIrrf = ir.valorIrrf;
    faixaIrrf = ir.faixa;
    memoriaCalculo.push(...ir.memoria);
    if (valorIrrf > 0) {
      itens.push({ codigo: '302', descricao: 'IRRF sobre Férias', referencia: faixaIrrf, provento: 0, desconto: valorIrrf });
    }
    if (outrosDesc > 0) {
      itens.push({ codigo: '399', descricao: 'Outros Descontos', referencia: 'Div.', provento: 0, desconto: outrosDesc });
    }
    baseFgts = brutoFerias;
    valorFgts = roundCurrency(baseFgts * fgtsRate);
  } else if (input.kind === 'decimo_terceiro_1') {
    const avos = Math.max(1, Math.min(12, Math.floor(input.mesesTrabalhados13 || 12)));
    const total13 = roundCurrency((salario / 12) * avos);
    const parcela1 = roundCurrency(total13 / 2);
    itens.push({
      codigo: '030',
      descricao: '13º Salário — 1ª Parcela (Adiantamento)',
      referencia: `${avos}/12 avos`,
      provento: parcela1,
      desconto: 0,
    });
    baseInss = 0;
    valorInss = 0;
    baseIrrf = 0;
    valorIrrf = 0;
    faixaIrrf = 'Sem retenção na 1ª parc.';
    baseFgts = parcela1;
    valorFgts = roundCurrency(baseFgts * fgtsRate);
    memoriaCalculo.push(`1ª Parcela 13º (${avos}/12 avos ÷ 2) = R$ ${parcela1.toFixed(2)} · FGTS R$ ${valorFgts.toFixed(2)}.`);
  } else {
    // decimo_terceiro_2
    const avos = Math.max(1, Math.min(12, Math.floor(input.mesesTrabalhados13 || 12)));
    const total13 = roundCurrency((salario / 12) * avos + adicionais);
    const parc1Paga =
      input.primeiraParcelaPaga13 !== undefined && input.primeiraParcelaPaga13 >= 0
        ? roundCurrency(input.primeiraParcelaPaga13)
        : roundCurrency(total13 / 2);

    itens.push({
      codigo: '031',
      descricao: '13º Salário Integral',
      referencia: `${avos}/12 avos`,
      provento: total13,
      desconto: 0,
    });
    if (parc1Paga > 0) {
      itens.push({
        codigo: '230',
        descricao: 'Adiantamento 1ª Parcela 13º Salário',
        referencia: 'Parc. 1',
        provento: 0,
        desconto: parc1Paga,
      });
    }
    baseInss = total13;
    const inssDetail = calculateInssByCompetencia(baseInss, comp, false);
    valorInss = inssDetail.valorInss;
    memoriaCalculo.push(...inssDetail.memoria);
    if (valorInss > 0) {
      itens.push({ codigo: '301', descricao: 'INSS sobre 13º Salário', referencia: 'Prog.', provento: 0, desconto: valorInss });
    }
    const ir = calculateIrrfByCompetencia({
      grossTaxableBase: total13,
      inssDiscount: valorInss,
      dependents: deps,
      pensaoAlimenticia: pensao,
      competencia: comp,
    });
    baseIrrf = ir.baseCalculo;
    valorIrrf = ir.valorIrrf;
    faixaIrrf = ir.faixa;
    memoriaCalculo.push(...ir.memoria);
    if (valorIrrf > 0) {
      itens.push({ codigo: '302', descricao: 'IRRF sobre 13º Salário', referencia: faixaIrrf, provento: 0, desconto: valorIrrf });
    }
    if (pensao > 0) {
      itens.push({ codigo: '308', descricao: 'Pensão Alimentícia sobre 13º', referencia: 'Ofício', provento: 0, desconto: pensao });
    }
    if (outrosDesc > 0) {
      itens.push({ codigo: '399', descricao: 'Outros Descontos', referencia: 'Div.', provento: 0, desconto: outrosDesc });
    }
    baseFgts = Math.max(0, roundCurrency(total13 - parc1Paga));
    valorFgts = roundCurrency(baseFgts * fgtsRate);
  }

  const totalProventos = roundCurrency(itens.reduce((acc, i) => acc + i.provento, 0));
  const totalDescontos = roundCurrency(itens.reduce((acc, i) => acc + i.desconto, 0));
  const valorLiquido = roundCurrency(totalProventos - totalDescontos);

  return {
    kind: input.kind,
    competencia: comp,
    vigenciaId: rules.id,
    itens,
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
    salarioFamiliaCotas,
    salarioFamiliaValor,
    memoriaCalculo,
  };
};
