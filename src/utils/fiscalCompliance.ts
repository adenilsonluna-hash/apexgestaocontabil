import {
  BookkeepingEntry,
  ChartAccount,
  FiscalInvoice,
  HrEmployee,
  HrMonthlyPayroll,
  InventoryClassification,
  InventoryItem,
  JournalEntry,
  MeiMonthlyRevenueReport,
  SimplesAnexo,
} from '../types/apex';
import { getEffectiveChartAccounts } from './accounting';
import { formatCsvContent } from './reports';
import { todayIso, uid } from './format';

const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;
const nonNeg = (v: number): number => Math.max(0, round2(Number(v) || 0));
const getNextJournalNumber = (entries: JournalEntry[], clientId: string): string => {
  const next =
    (entries || [])
      .filter((e) => e.cli === clientId)
      .reduce((max, e) => Math.max(max, Number.parseInt(String(e.numero || '0'), 10) || 0), 0) + 1;
  return String(next).padStart(4, '0');
};

// =============================================================================
// 1. MEI — RELATÓRIO MENSAL DE RECEITAS BRUTAS (PADRÃO CGSN / DASN-SIMEI)
// =============================================================================

export const MEI_ANNUAL_CAP = 81000;
export const MEI_EXCESS_20_CAP = 97200; // +20% (Art. 18-A LC 123/2006)
export const MEI_WARNING_THRESHOLD = 64800; // 80% do teto anual

export interface MeiReportSummary {
  competencia: string;
  ano: string;
  comercioTotal: number;
  industriaTotal: number;
  servicosTotal: number;
  totalSemNf: number;
  totalComNf: number;
  totalMensal: number;
  acumuladoAnual: number;
  percentualTetoAnual: number;
  saldoRestanteTeto: number;
  statusTeto: 'regular' | 'atencao' | 'excesso_20' | 'desenquadramento';
  // LC 123/2006 Art. 14 — Lucro Isento de IR (Presunção × Lucro Líquido Real)
  despesasMes: number;
  lucroLiquidoRealMes: number;
  parcelaIsentaPresuncao: number; // 8% Comércio + 8% Indústria + 32% Serviços
  parcelaTributavelSemContabilidade: number;
  economiaIsencaoComEscrituracao: number;
}

export const suggestMeiMonthlyReportFromRecords = (options: {
  clientId: string;
  competencia: string;
  fiscalInvoices: FiscalInvoice[];
  bookkeepingEntries: BookkeepingEntry[];
}): MeiMonthlyRevenueReport => {
  const { clientId, competencia, fiscalInvoices, bookkeepingEntries } = options;

  const invoices = (fiscalInvoices || []).filter(
    (inv) => inv.cli === clientId && inv.competencia === competencia && inv.direcao === 'saida',
  );
  const comercioComNf = round2(
    invoices.reduce((s, inv) => s + (inv.modeloXml === 'NFe' ? inv.valorProdutos : 0), 0),
  );
  const servicosComNf = round2(
    invoices.reduce(
      (s, inv) => s + (inv.modeloXml === 'NFSe' ? inv.valorTotal : inv.valorServicos),
      0,
    ),
  );

  const bkMonth = (bookkeepingEntries || []).filter(
    (e) => e.cli === clientId && e.data.startsWith(competencia),
  );
  const bkEntradasSemDoc = round2(
    bkMonth
      .filter((e) => e.tipo === 'entrada' && !(e.documentoRef || '').trim())
      .reduce((s, e) => s + (e.valor || 0), 0),
  );
  const bkEntradasComDoc = round2(
    bkMonth
      .filter((e) => e.tipo === 'entrada' && Boolean((e.documentoRef || '').trim()))
      .reduce((s, e) => s + (e.valor || 0), 0),
  );
  const despesasComprovadas = round2(
    bkMonth.filter((e) => e.tipo === 'saida').reduce((s, e) => s + (e.valor || 0), 0),
  );

  // If no XML invoices imported yet, leverage documented bookkeeping inflows as Services w/ NF
  const resolvedServicosComNf =
    servicosComNf > 0 || comercioComNf > 0 ? servicosComNf : bkEntradasComDoc;

  return {
    id: `mei-${clientId}-${competencia}`,
    cli: clientId,
    competencia,
    comercioSemNf: 0,
    comercioComNf,
    industriaSemNf: 0,
    industriaComNf: 0,
    servicosSemNf: bkEntradasSemDoc,
    servicosComNf: resolvedServicosComNf,
    despesasComprovadas,
    observacoes: '',
    atualizadoEm: todayIso(),
  };
};

export const calculateMeiComplianceSummary = (
  report: MeiMonthlyRevenueReport,
  allClientReports: MeiMonthlyRevenueReport[] = [],
): MeiReportSummary => {
  const ano = (report.competencia || todayIso().slice(0, 7)).slice(0, 4);
  const comercioTotal = round2(nonNeg(report.comercioSemNf) + nonNeg(report.comercioComNf));
  const industriaTotal = round2(nonNeg(report.industriaSemNf) + nonNeg(report.industriaComNf));
  const servicosTotal = round2(nonNeg(report.servicosSemNf) + nonNeg(report.servicosComNf));

  const totalSemNf = round2(
    nonNeg(report.comercioSemNf) + nonNeg(report.industriaSemNf) + nonNeg(report.servicosSemNf),
  );
  const totalComNf = round2(
    nonNeg(report.comercioComNf) + nonNeg(report.industriaComNf) + nonNeg(report.servicosComNf),
  );
  const totalMensal = round2(comercioTotal + industriaTotal + servicosTotal);

  const otherMonthsTotal = round2(
    (allClientReports || [])
      .filter(
        (r) =>
          r.cli === report.cli &&
          r.competencia.startsWith(`${ano}-`) &&
          r.competencia !== report.competencia,
      )
      .reduce(
        (s, r) =>
          s +
          nonNeg(r.comercioSemNf) +
          nonNeg(r.comercioComNf) +
          nonNeg(r.industriaSemNf) +
          nonNeg(r.industriaComNf) +
          nonNeg(r.servicosSemNf) +
          nonNeg(r.servicosComNf),
        0,
      ),
  );

  const acumuladoAnual = round2(otherMonthsTotal + totalMensal);
  const percentualTetoAnual = round2((acumuladoAnual / MEI_ANNUAL_CAP) * 100);
  const saldoRestanteTeto = round2(MEI_ANNUAL_CAP - acumuladoAnual);

  let statusTeto: MeiReportSummary['statusTeto'] = 'regular';
  if (acumuladoAnual > MEI_EXCESS_20_CAP) {
    statusTeto = 'desenquadramento';
  } else if (acumuladoAnual > MEI_ANNUAL_CAP) {
    statusTeto = 'excesso_20';
  } else if (acumuladoAnual >= MEI_WARNING_THRESHOLD) {
    statusTeto = 'atencao';
  }

  const despesasMes = nonNeg(report.despesasComprovadas || 0);
  const lucroLiquidoRealMes = round2(Math.max(0, totalMensal - despesasMes));
  const parcelaIsentaPresuncao = round2(
    comercioTotal * 0.08 + industriaTotal * 0.08 + servicosTotal * 0.32,
  );
  const parcelaTributavelSemContabilidade = round2(
    Math.max(0, lucroLiquidoRealMes - parcelaIsentaPresuncao),
  );
  const economiaIsencaoComEscrituracao = parcelaTributavelSemContabilidade;

  return {
    competencia: report.competencia,
    ano,
    comercioTotal,
    industriaTotal,
    servicosTotal,
    totalSemNf,
    totalComNf,
    totalMensal,
    acumuladoAnual,
    percentualTetoAnual,
    saldoRestanteTeto,
    statusTeto,
    despesasMes,
    lucroLiquidoRealMes,
    parcelaIsentaPresuncao,
    parcelaTributavelSemContabilidade,
    economiaIsencaoComEscrituracao,
  };
};

// =============================================================================
// 2. SIMPLES NACIONAL — MEMÓRIA DE CÁLCULO PGDAS-D (LC 123/2006) & FATOR R
// =============================================================================

export interface SimplesBracket {
  faixa: number;
  limiteSuperior: number;
  aliquotaNominal: number; // percent, e.g., 6.0 for 6%
  parcelaDeduzir: number;
  partilha: {
    IRPJ: number;
    CSLL: number;
    COFINS: number;
    PIS: number;
    CPP: number;
    ICMS?: number;
    IPI?: number;
    ISS?: number;
  };
}

export const SIMPLES_ANEXO_LABELS: Record<SimplesAnexo, string> = {
  I: 'Anexo I — Comércio',
  II: 'Anexo II — Indústria',
  III: 'Anexo III — Serviços (ou Fator R ≥ 28%)',
  IV: 'Anexo IV — Serviços (CPP fora do DAS)',
  V: 'Anexo V — Serviços Intelectuais (Fator R < 28%)',
};

// Tabelas oficiais vigentes da Lei Complementar nº 123/2006 (redação LC 155/2016)
export const SIMPLES_TABLES: Record<SimplesAnexo, SimplesBracket[]> = {
  I: [
    { faixa: 1, limiteSuperior: 180000, aliquotaNominal: 4.0, parcelaDeduzir: 0, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 12.74, PIS: 2.76, CPP: 41.5, ICMS: 34.0 } },
    { faixa: 2, limiteSuperior: 360000, aliquotaNominal: 7.3, parcelaDeduzir: 5940, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 12.74, PIS: 2.76, CPP: 41.5, ICMS: 34.0 } },
    { faixa: 3, limiteSuperior: 720000, aliquotaNominal: 9.5, parcelaDeduzir: 13860, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 12.74, PIS: 2.76, CPP: 42.0, ICMS: 33.5 } },
    { faixa: 4, limiteSuperior: 1800000, aliquotaNominal: 10.7, parcelaDeduzir: 22500, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 12.74, PIS: 2.76, CPP: 42.0, ICMS: 33.5 } },
    { faixa: 5, limiteSuperior: 3600000, aliquotaNominal: 14.3, parcelaDeduzir: 87300, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 12.74, PIS: 2.76, CPP: 42.0, ICMS: 33.5 } },
    { faixa: 6, limiteSuperior: 4800000, aliquotaNominal: 19.0, parcelaDeduzir: 378000, partilha: { IRPJ: 13.5, CSLL: 10.0, COFINS: 28.27, PIS: 6.13, CPP: 42.1, ICMS: 0 } },
  ],
  II: [
    { faixa: 1, limiteSuperior: 180000, aliquotaNominal: 4.5, parcelaDeduzir: 0, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 11.51, PIS: 2.49, CPP: 37.5, IPI: 7.5, ICMS: 32.0 } },
    { faixa: 2, limiteSuperior: 360000, aliquotaNominal: 7.8, parcelaDeduzir: 5940, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 11.51, PIS: 2.49, CPP: 37.5, IPI: 7.5, ICMS: 32.0 } },
    { faixa: 3, limiteSuperior: 720000, aliquotaNominal: 10.0, parcelaDeduzir: 13860, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 11.51, PIS: 2.49, CPP: 37.5, IPI: 7.5, ICMS: 32.0 } },
    { faixa: 4, limiteSuperior: 1800000, aliquotaNominal: 11.2, parcelaDeduzir: 22500, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 11.51, PIS: 2.49, CPP: 37.5, IPI: 7.5, ICMS: 32.0 } },
    { faixa: 5, limiteSuperior: 3600000, aliquotaNominal: 14.7, parcelaDeduzir: 85500, partilha: { IRPJ: 5.5, CSLL: 3.5, COFINS: 11.51, PIS: 2.49, CPP: 37.5, IPI: 7.5, ICMS: 32.0 } },
    { faixa: 6, limiteSuperior: 4800000, aliquotaNominal: 30.0, parcelaDeduzir: 720000, partilha: { IRPJ: 8.5, CSLL: 7.5, COFINS: 20.96, PIS: 4.54, CPP: 23.5, IPI: 35.0, ICMS: 0 } },
  ],
  III: [
    { faixa: 1, limiteSuperior: 180000, aliquotaNominal: 6.0, parcelaDeduzir: 0, partilha: { IRPJ: 4.0, CSLL: 3.5, COFINS: 12.82, PIS: 2.78, CPP: 43.4, ISS: 33.5 } },
    { faixa: 2, limiteSuperior: 360000, aliquotaNominal: 11.2, parcelaDeduzir: 9360, partilha: { IRPJ: 4.0, CSLL: 3.5, COFINS: 14.05, PIS: 3.05, CPP: 43.4, ISS: 32.0 } },
    { faixa: 3, limiteSuperior: 720000, aliquotaNominal: 13.5, parcelaDeduzir: 17640, partilha: { IRPJ: 4.0, CSLL: 3.5, COFINS: 13.64, PIS: 2.96, CPP: 43.4, ISS: 32.5 } },
    { faixa: 4, limiteSuperior: 1800000, aliquotaNominal: 16.0, parcelaDeduzir: 35640, partilha: { IRPJ: 4.0, CSLL: 3.5, COFINS: 13.64, PIS: 2.96, CPP: 43.4, ISS: 32.5 } },
    { faixa: 5, limiteSuperior: 3600000, aliquotaNominal: 21.0, parcelaDeduzir: 125640, partilha: { IRPJ: 4.0, CSLL: 3.5, COFINS: 12.82, PIS: 2.78, CPP: 43.4, ISS: 33.5 } },
    { faixa: 6, limiteSuperior: 4800000, aliquotaNominal: 33.0, parcelaDeduzir: 648000, partilha: { IRPJ: 35.0, CSLL: 15.0, COFINS: 16.03, PIS: 3.47, CPP: 30.5, ISS: 0 } },
  ],
  IV: [
    { faixa: 1, limiteSuperior: 180000, aliquotaNominal: 4.5, parcelaDeduzir: 0, partilha: { IRPJ: 18.8, CSLL: 15.2, COFINS: 17.67, PIS: 3.83, CPP: 0, ISS: 44.5 } },
    { faixa: 2, limiteSuperior: 360000, aliquotaNominal: 9.0, parcelaDeduzir: 8100, partilha: { IRPJ: 19.8, CSLL: 15.2, COFINS: 20.55, PIS: 4.45, CPP: 0, ISS: 40.0 } },
    { faixa: 3, limiteSuperior: 720000, aliquotaNominal: 10.2, parcelaDeduzir: 12420, partilha: { IRPJ: 20.8, CSLL: 15.2, COFINS: 19.73, PIS: 4.27, CPP: 0, ISS: 40.0 } },
    { faixa: 4, limiteSuperior: 1800000, aliquotaNominal: 14.0, parcelaDeduzir: 39780, partilha: { IRPJ: 17.8, CSLL: 19.2, COFINS: 18.9, PIS: 4.1, CPP: 0, ISS: 40.0 } },
    { faixa: 5, limiteSuperior: 3600000, aliquotaNominal: 22.0, parcelaDeduzir: 183780, partilha: { IRPJ: 18.8, CSLL: 19.2, COFINS: 18.08, PIS: 3.92, CPP: 0, ISS: 40.0 } },
    { faixa: 6, limiteSuperior: 4800000, aliquotaNominal: 33.0, parcelaDeduzir: 828000, partilha: { IRPJ: 53.5, CSLL: 21.5, COFINS: 20.55, PIS: 4.45, CPP: 0, ISS: 0 } },
  ],
  V: [
    { faixa: 1, limiteSuperior: 180000, aliquotaNominal: 15.5, parcelaDeduzir: 0, partilha: { IRPJ: 25.0, CSLL: 15.0, COFINS: 14.1, PIS: 3.05, CPP: 28.85, ISS: 14.0 } },
    { faixa: 2, limiteSuperior: 360000, aliquotaNominal: 18.0, parcelaDeduzir: 4500, partilha: { IRPJ: 23.0, CSLL: 15.0, COFINS: 14.1, PIS: 3.05, CPP: 27.85, ISS: 17.0 } },
    { faixa: 3, limiteSuperior: 720000, aliquotaNominal: 19.5, parcelaDeduzir: 9900, partilha: { IRPJ: 24.0, CSLL: 15.0, COFINS: 14.92, PIS: 3.23, CPP: 23.85, ISS: 19.0 } },
    { faixa: 4, limiteSuperior: 1800000, aliquotaNominal: 20.5, parcelaDeduzir: 17100, partilha: { IRPJ: 21.0, CSLL: 15.0, COFINS: 15.74, PIS: 3.41, CPP: 23.85, ISS: 21.0 } },
    { faixa: 5, limiteSuperior: 3600000, aliquotaNominal: 23.0, parcelaDeduzir: 62100, partilha: { IRPJ: 23.0, CSLL: 12.5, COFINS: 14.1, PIS: 3.05, CPP: 23.85, ISS: 23.5 } },
    { faixa: 6, limiteSuperior: 4800000, aliquotaNominal: 30.5, parcelaDeduzir: 540000, partilha: { IRPJ: 35.0, CSLL: 15.5, COFINS: 16.44, PIS: 3.56, CPP: 29.5, ISS: 0 } },
  ],
};

export interface PgdasInput {
  competencia: string;
  anexoSelecionado: SimplesAnexo;
  sujeitoFatorR: boolean;
  rbt12: number; // Receita Bruta acumulada últimos 12 meses
  receitaMes: number; // Receita Bruta do mês de apuração (RPA)
  folhaSalarios12m: number; // FS12 (Salários + Pró-labore + INSS Patronal + FGTS 12m)
  issRetidoFonte?: number;
}

export interface PgdasTaxSplitItem {
  tributo: string;
  percentualPartilha: number;
  aliquotaEfetivaTributo: number;
  valor: number;
}

export interface PgdasMemoryResult {
  competencia: string;
  anexoSolicitado: SimplesAnexo;
  anexoAplicado: SimplesAnexo;
  sujeitoFatorR: boolean;
  rbt12: number;
  receitaMes: number;
  folhaSalarios12m: number;
  fatorRPct: number;
  atingiuFatorR: boolean;
  folhaMinimaPara28Pct: number;
  folhaFaltanteFatorR: number;
  economiaMensalFatorR: number;
  faixa: number;
  aliquotaNominal: number;
  parcelaDeduzir: number;
  aliquotaEfetiva: number; // percent, e.g., 9.30
  dasBruto: number;
  issRetidoFonte: number;
  dasAPagar: number;
  sublimiteIcmsIssExcedido: boolean; // RBT12 > 3.600.000
  tetoSimplesExcedido: boolean; // RBT12 > 4.800.000
  partilha: PgdasTaxSplitItem[];
}

const findSimplesBracket = (anexo: SimplesAnexo, rbt12: number): SimplesBracket => {
  const table = SIMPLES_TABLES[anexo];
  for (const row of table) {
    if (rbt12 <= row.limiteSuperior) return row;
  }
  return table[table.length - 1];
};

const computeEffectiveRate = (bracket: SimplesBracket, rbt12: number): number => {
  if (rbt12 <= 0) return bracket.aliquotaNominal;
  const eff = ((rbt12 * (bracket.aliquotaNominal / 100) - bracket.parcelaDeduzir) / rbt12) * 100;
  return Math.max(0, Math.round(eff * 10000) / 10000);
};

export const suggestPgdasInputsFromState = (options: {
  clientId: string;
  competencia: string;
  fiscalInvoices: FiscalInvoice[];
  bookkeepingEntries: BookkeepingEntry[];
  hrPayrolls: HrMonthlyPayroll[];
  hrEmployees: HrEmployee[];
}): { receitaMes: number; rbt12: number; folhaSalarios12m: number } => {
  const { clientId, competencia, fiscalInvoices, bookkeepingEntries, hrPayrolls, hrEmployees } = options;

  const clientSaidas = (fiscalInvoices || []).filter(
    (inv) => inv.cli === clientId && inv.direcao === 'saida',
  );
  const xmlMes = round2(
    clientSaidas
      .filter((inv) => inv.competencia === competencia)
      .reduce((s, inv) => s + inv.valorTotal, 0),
  );
  const bkMes = round2(
    (bookkeepingEntries || [])
      .filter((e) => e.cli === clientId && e.tipo === 'entrada' && e.data.startsWith(competencia))
      .reduce((s, e) => s + e.valor, 0),
  );
  const receitaMes = xmlMes > 0 ? xmlMes : bkMes;

  const xmlAll = round2(clientSaidas.reduce((s, inv) => s + inv.valorTotal, 0));
  const bkAll = round2(
    (bookkeepingEntries || [])
      .filter((e) => e.cli === clientId && e.tipo === 'entrada')
      .reduce((s, e) => s + e.valor, 0),
  );
  // Annualized estimate if less than 12 months of history exist
  const baseHist = Math.max(xmlAll, bkAll);
  const rbt12 = baseHist > 0 ? round2(Math.max(baseHist, receitaMes * 12)) : 0;

  const clientPayrolls = (hrPayrolls || []).filter((p) => p.cli === clientId);
  let folhaSalarios12m = 0;
  if (clientPayrolls.length > 0) {
    const sumPayrolls = clientPayrolls.reduce((s, p) => s + (p.valorTotal || 0), 0);
    folhaSalarios12m = round2(
      clientPayrolls.length >= 12 ? sumPayrolls : (sumPayrolls / clientPayrolls.length) * 12,
    );
  } else {
    const monthlyPayroll = (hrEmployees || [])
      .filter((e) => e.cli === clientId && e.status === 'ativo')
      .reduce((s, e) => s + (e.salario || 0) * 1.08, 0);
    folhaSalarios12m = round2(monthlyPayroll * 12);
  }

  return { receitaMes, rbt12, folhaSalarios12m };
};

export const calculatePgdasMemory = (input: PgdasInput): PgdasMemoryResult => {
  const rbt12 = nonNeg(input.rbt12);
  const receitaMes = nonNeg(input.receitaMes);
  const folhaSalarios12m = nonNeg(input.folhaSalarios12m);
  const issRetidoInput = nonNeg(input.issRetidoFonte || 0);

  const fatorRPct = rbt12 > 0 ? Math.round((folhaSalarios12m / rbt12) * 10000) / 100 : 0;
  const atingiuFatorR = fatorRPct >= 28;
  const folhaMinimaPara28Pct = round2(rbt12 * 0.28);
  const folhaFaltanteFatorR = round2(Math.max(0, folhaMinimaPara28Pct - folhaSalarios12m));

  let anexoAplicado: SimplesAnexo = input.anexoSelecionado;
  if (input.sujeitoFatorR && (input.anexoSelecionado === 'III' || input.anexoSelecionado === 'V')) {
    anexoAplicado = atingiuFatorR ? 'III' : 'V';
  }

  const bracket = findSimplesBracket(anexoAplicado, rbt12);
  const aliquotaEfetiva = computeEffectiveRate(bracket, rbt12);
  const dasBruto = round2(receitaMes * (aliquotaEfetiva / 100));

  // Economia comparando Anexo III x Anexo V para atividades do Fator R
  let economiaMensalFatorR = 0;
  if (input.sujeitoFatorR && receitaMes > 0) {
    const effIII = computeEffectiveRate(findSimplesBracket('III', rbt12), rbt12);
    const effV = computeEffectiveRate(findSimplesBracket('V', rbt12), rbt12);
    economiaMensalFatorR = round2(Math.max(0, receitaMes * ((effV - effIII) / 100)));
  }

  const candidatePartilha: Array<[string, number]> = [
    ['IRPJ', bracket.partilha.IRPJ],
    ['CSLL', bracket.partilha.CSLL],
    ['COFINS', bracket.partilha.COFINS],
    ['PIS/Pasep', bracket.partilha.PIS],
    ['CPP (INSS Patronal)', bracket.partilha.CPP],
    ...(bracket.partilha.IPI !== undefined ? ([['IPI', bracket.partilha.IPI]] as Array<[string, number]>) : []),
    ...(bracket.partilha.ICMS !== undefined ? ([['ICMS', bracket.partilha.ICMS]] as Array<[string, number]>) : []),
    ...(bracket.partilha.ISS !== undefined ? ([['ISS', bracket.partilha.ISS]] as Array<[string, number]>) : []),
  ];
  const rawPartilha: Array<[string, number]> = candidatePartilha.filter(([, pct]) => pct > 0);

  let issParcelValue = 0;
  const partilha: PgdasTaxSplitItem[] = rawPartilha.map(([tributo, pct]) => {
    const aliqTributo = Math.round(aliquotaEfetiva * (pct / 100) * 10000) / 10000;
    const valor = round2(dasBruto * (pct / 100));
    if (tributo === 'ISS') issParcelValue = valor;
    return {
      tributo,
      percentualPartilha: pct,
      aliquotaEfetivaTributo: aliqTributo,
      valor,
    };
  });

  // Ensure rounding delta reconciles to dasBruto cleanly on the largest item
  const sumSplit = round2(partilha.reduce((s, item) => s + item.valor, 0));
  const diff = round2(dasBruto - sumSplit);
  if (Math.abs(diff) > 0 && partilha.length > 0) {
    let largestIdx = 0;
    for (let i = 1; i < partilha.length; i += 1) {
      if (partilha[i].valor > partilha[largestIdx].valor) largestIdx = i;
    }
    partilha[largestIdx].valor = round2(partilha[largestIdx].valor + diff);
  }

  const issRetidoAplicado = Math.min(issRetidoInput, issParcelValue || dasBruto);
  const dasAPagar = round2(Math.max(0, dasBruto - issRetidoAplicado));

  return {
    competencia: input.competencia,
    anexoSolicitado: input.anexoSelecionado,
    anexoAplicado,
    sujeitoFatorR: input.sujeitoFatorR,
    rbt12,
    receitaMes,
    folhaSalarios12m,
    fatorRPct,
    atingiuFatorR,
    folhaMinimaPara28Pct,
    folhaFaltanteFatorR,
    economiaMensalFatorR,
    faixa: bracket.faixa,
    aliquotaNominal: bracket.aliquotaNominal,
    parcelaDeduzir: bracket.parcelaDeduzir,
    aliquotaEfetiva,
    dasBruto,
    issRetidoFonte: issRetidoAplicado,
    dasAPagar,
    sublimiteIcmsIssExcedido: rbt12 > 3600000,
    tetoSimplesExcedido: rbt12 > 4800000,
    partilha,
  };
};

export const buildDasProvisionJournalEntry = (options: {
  accounts: ChartAccount[] | undefined;
  entries: JournalEntry[];
  clientId: string;
  date: string;
  memory: PgdasMemoryResult;
}): JournalEntry | null => {
  const { accounts, entries, clientId, date, memory } = options;
  if (memory.dasAPagar <= 0) return null;

  const clientAccounts = getEffectiveChartAccounts(accounts, clientId);
  const dedAcc =
    clientAccounts.find((a) => a.codigo === '3.2.01.01') ||
    clientAccounts.find((a) => a.analitica && a.grupo === 'receita' && a.natureza === 'devedora');
  const dasPayAcc =
    clientAccounts.find((a) => a.codigo === '2.1.03.01') ||
    clientAccounts.find((a) => a.analitica && a.grupo === 'passivo');

  if (!dedAcc || !dasPayAcc) return null;

  return {
    id: uid(),
    cli: clientId,
    data: date,
    numero: getNextJournalNumber(entries, clientId),
    historico: `Provisão DAS Simples Nacional (${memory.competencia}) — Anexo ${memory.anexoAplicado} Faixa ${memory.faixa} · Alíq. Efetiva ${memory.aliquotaEfetiva.toFixed(2).replace('.', ',')}%`,
    documentoRef: `PGDAS-${memory.competencia}`,
    origem: 'fiscal',
    lines: [
      {
        id: uid(),
        accountId: dedAcc.id,
        accountCode: dedAcc.codigo,
        accountName: dedAcc.nome,
        tipo: 'D',
        valor: memory.dasAPagar,
      },
      {
        id: uid(),
        accountId: dasPayAcc.id,
        accountCode: dasPayAcc.codigo,
        accountName: dasPayAcc.nome,
        tipo: 'C',
        valor: memory.dasAPagar,
      },
    ],
    criadoEm: todayIso(),
  };
};

// =============================================================================
// 3. LUCRO PRESUMIDO — APURAÇÃO TRIMESTRAL DE IRPJ E CSLL (RIR/2018 & ECF)
// =============================================================================

export type FiscalQuarter = 1 | 2 | 3 | 4;

export const QUARTER_LABELS: Record<FiscalQuarter, string> = {
  1: '1º Trimestre (Jan–Mar)',
  2: '2º Trimestre (Abr–Jun)',
  3: '3º Trimestre (Jul–Set)',
  4: '4º Trimestre (Out–Dez)',
};

export const QUARTER_MONTHS: Record<FiscalQuarter, [string, string, string]> = {
  1: ['01', '02', '03'],
  2: ['04', '05', '06'],
  3: ['07', '08', '09'],
  4: ['10', '11', '12'],
};

export const QUARTER_END_DAY: Record<FiscalQuarter, string> = {
  1: '03-31',
  2: '06-30',
  3: '09-30',
  4: '12-31',
};

export interface QuarterlyPresumedInput {
  ano: number;
  trimestre: FiscalQuarter;
  receitaComercioIndustria: number; // IRPJ 8% | CSLL 12%
  receitaServicosGerais: number; // IRPJ 32% | CSLL 32%
  receitaTransportePassageiros: number; // IRPJ 16% | CSLL 12%
  receitaServicosHospitalaresCarga: number; // IRPJ 8% | CSLL 12%
  ganhosFinanceirosOutrasReceitas: number; // 100% IRPJ e CSLL
  irrfRetidoFonte: number;
  csllRetidaFonte: number;
}

export interface QuarterlyPresumedResult {
  ano: number;
  trimestre: FiscalQuarter;
  periodoLabel: string;
  dataEncerramentoTrimestre: string;
  receitaBrutaTrimestre: number;
  outrasReceitas100: number;
  basePresumidaIrpj: number;
  basePresumidaCsll: number;
  irpjBasico15: number;
  excedenteAdicionalIrpj: number; // Base IRPJ > R$ 60.000,00 no trimestre
  adicionalIrpj10: number;
  irpjTotalApurado: number;
  irrfRetidoFonte: number;
  irpjARecolher: number; // DARF 2089
  csllApurada9: number;
  csllRetidaFonte: number;
  csllARecolher: number; // DARF 2372
  totalIrpjCsllARecolher: number;
  permiteQuotasIrpj: boolean; // > R$ 2.000,00 (3 quotas mín. R$ 1.000)
  permiteQuotasCsll: boolean;
  valorQuotaIrpj3x: number;
  valorQuotaCsll3x: number;
  cargaEfetivaSobreReceitaPct: number;
}

export const suggestQuarterlyPresumedInputs = (options: {
  clientId: string;
  ano: number;
  trimestre: FiscalQuarter;
  fiscalInvoices: FiscalInvoice[];
}): QuarterlyPresumedInput => {
  const { clientId, ano, trimestre, fiscalInvoices } = options;
  const months = QUARTER_MONTHS[trimestre].map((m) => `${ano}-${m}`);

  const scoped = (fiscalInvoices || []).filter(
    (inv) => inv.cli === clientId && inv.direcao === 'saida' && months.includes(inv.competencia),
  );

  const receitaComercioIndustria = round2(
    scoped.reduce((s, inv) => s + (inv.modeloXml === 'NFe' ? inv.valorProdutos : 0), 0),
  );
  const receitaServicosGerais = round2(
    scoped.reduce(
      (s, inv) => s + (inv.modeloXml === 'NFSe' ? inv.valorTotal : inv.valorServicos),
      0,
    ),
  );
  const irrfRetidoFonte = round2(scoped.reduce((s, inv) => s + (inv.vIR || 0), 0));
  const csllRetidaFonte = round2(scoped.reduce((s, inv) => s + (inv.vCSLL || 0), 0));

  return {
    ano,
    trimestre,
    receitaComercioIndustria,
    receitaServicosGerais,
    receitaTransportePassageiros: 0,
    receitaServicosHospitalaresCarga: 0,
    ganhosFinanceirosOutrasReceitas: 0,
    irrfRetidoFonte,
    csllRetidaFonte,
  };
};

export const calculateQuarterlyPresumedTaxes = (
  input: QuarterlyPresumedInput,
): QuarterlyPresumedResult => {
  const com = nonNeg(input.receitaComercioIndustria);
  const serv = nonNeg(input.receitaServicosGerais);
  const transpPass = nonNeg(input.receitaTransportePassageiros);
  const hospCarga = nonNeg(input.receitaServicosHospitalaresCarga);
  const outras = nonNeg(input.ganhosFinanceirosOutrasReceitas);
  const irrf = nonNeg(input.irrfRetidoFonte);
  const csllRet = nonNeg(input.csllRetidaFonte);

  const receitaBrutaTrimestre = round2(com + serv + transpPass + hospCarga);

  const basePresumidaIrpj = round2(
    com * 0.08 + serv * 0.32 + transpPass * 0.16 + hospCarga * 0.08 + outras,
  );
  const basePresumidaCsll = round2(
    com * 0.12 + serv * 0.32 + transpPass * 0.12 + hospCarga * 0.12 + outras,
  );

  const irpjBasico15 = round2(basePresumidaIrpj * 0.15);
  const excedenteAdicionalIrpj = round2(Math.max(0, basePresumidaIrpj - 60000));
  const adicionalIrpj10 = round2(excedenteAdicionalIrpj * 0.1);
  const irpjTotalApurado = round2(irpjBasico15 + adicionalIrpj10);
  const irpjARecolher = round2(Math.max(0, irpjTotalApurado - irrf));

  const csllApurada9 = round2(basePresumidaCsll * 0.09);
  const csllARecolher = round2(Math.max(0, csllApurada9 - csllRet));
  const totalIrpjCsllARecolher = round2(irpjARecolher + csllARecolher);

  const permiteQuotasIrpj = irpjARecolher >= 2000;
  const permiteQuotasCsll = csllARecolher >= 2000;
  const valorQuotaIrpj3x = permiteQuotasIrpj ? round2(irpjARecolher / 3) : irpjARecolher;
  const valorQuotaCsll3x = permiteQuotasCsll ? round2(csllARecolher / 3) : csllARecolher;

  const totalBase = round2(receitaBrutaTrimestre + outras);
  const cargaEfetivaSobreReceitaPct =
    totalBase > 0 ? round2((totalIrpjCsllARecolher / totalBase) * 100) : 0;

  return {
    ano: input.ano,
    trimestre: input.trimestre,
    periodoLabel: `${QUARTER_LABELS[input.trimestre]} / ${input.ano}`,
    dataEncerramentoTrimestre: `${input.ano}-${QUARTER_END_DAY[input.trimestre]}`,
    receitaBrutaTrimestre,
    outrasReceitas100: outras,
    basePresumidaIrpj,
    basePresumidaCsll,
    irpjBasico15,
    excedenteAdicionalIrpj,
    adicionalIrpj10,
    irpjTotalApurado,
    irrfRetidoFonte: irrf,
    irpjARecolher,
    csllApurada9,
    csllRetidaFonte: csllRet,
    csllARecolher,
    totalIrpjCsllARecolher,
    permiteQuotasIrpj,
    permiteQuotasCsll,
    valorQuotaIrpj3x,
    valorQuotaCsll3x,
    cargaEfetivaSobreReceitaPct,
  };
};

export const buildPresumedProvisionJournalEntry = (options: {
  accounts: ChartAccount[] | undefined;
  entries: JournalEntry[];
  clientId: string;
  result: QuarterlyPresumedResult;
}): JournalEntry | null => {
  const { accounts, entries, clientId, result } = options;
  if (result.totalIrpjCsllARecolher <= 0) return null;

  const clientAccounts = getEffectiveChartAccounts(accounts, clientId);
  const expenseAcc =
    clientAccounts.find((a) => a.codigo === '5.4.01.01') ||
    clientAccounts.find((a) => a.analitica && a.grupo === 'despesa');
  const liabilityAcc =
    clientAccounts.find((a) => a.codigo === '2.1.03.03') ||
    clientAccounts.find((a) => a.analitica && a.grupo === 'passivo');

  if (!expenseAcc || !liabilityAcc) return null;

  return {
    id: uid(),
    cli: clientId,
    data: result.dataEncerramentoTrimestre,
    numero: getNextJournalNumber(entries, clientId),
    historico: `Provisão Trimestral IRPJ/CSLL — Lucro Presumido (${result.periodoLabel}) · IRPJ DARF 2089 + CSLL DARF 2372`,
    documentoRef: `LP-${result.ano}T${result.trimestre}`,
    origem: 'fiscal',
    lines: [
      {
        id: uid(),
        accountId: expenseAcc.id,
        accountCode: expenseAcc.codigo,
        accountName: expenseAcc.nome,
        tipo: 'D',
        valor: result.totalIrpjCsllARecolher,
      },
      {
        id: uid(),
        accountId: liabilityAcc.id,
        accountCode: liabilityAcc.codigo,
        accountName: liabilityAcc.nome,
        tipo: 'C',
        valor: result.totalIrpjCsllARecolher,
      },
    ],
    criadoEm: todayIso(),
  };
};

// =============================================================================
// 4. LIVRO DE REGISTRO DE INVENTÁRIO (MODELO 7 / BLOCO H SPED)
// =============================================================================

export const INVENTORY_CLASSIFICATION_LABELS: Record<InventoryClassification, string> = {
  mercadoria_revenda: 'Mercadoria para Revenda',
  materia_prima: 'Matéria-Prima',
  produto_elaboracao: 'Produto em Elaboração',
  produto_acabado: 'Produto Acabado',
  insumo_consumo: 'Insumos / Embalagens',
};

export interface InventoryBookItemRow extends InventoryItem {
  valorTotal: number;
}

export interface InventoryBookSummary {
  dataBase: string;
  items: InventoryBookItemRow[];
  totalItens: number;
  totalQuantidade: number;
  valorTotalInventario: number;
  porClassificacao: Array<{
    classificacao: InventoryClassification;
    label: string;
    quantidadeItens: number;
    valorTotal: number;
  }>;
  saldoContabilEstoque: number; // Conta 1.1.03.01
  diferencaContabil: number; // Inventário físico - Saldo contábil 1.1.03.01
}

export const calculateInventoryBookSummary = (options: {
  items: InventoryItem[];
  clientId: string;
  dataBase?: string;
  accountingStockBalance?: number;
}): InventoryBookSummary => {
  const { items, clientId, dataBase, accountingStockBalance = 0 } = options;

  const filtered = (items || [])
    .filter((it) => it.cli === clientId && (!dataBase || it.dataBase === dataBase))
    .map<InventoryBookItemRow>((it) => ({
      ...it,
      quantidade: nonNeg(it.quantidade),
      valorUnitario: nonNeg(it.valorUnitario),
      valorTotal: round2(nonNeg(it.quantidade) * nonNeg(it.valorUnitario)),
    }))
    .sort((a, b) => a.classificacao.localeCompare(b.classificacao) || a.codigo.localeCompare(b.codigo));

  const totalQuantidade = round2(filtered.reduce((s, it) => s + it.quantidade, 0));
  const valorTotalInventario = round2(filtered.reduce((s, it) => s + it.valorTotal, 0));

  const order: InventoryClassification[] = [
    'mercadoria_revenda',
    'materia_prima',
    'produto_elaboracao',
    'produto_acabado',
    'insumo_consumo',
  ];

  const porClassificacao = order
    .map((cls) => {
      const group = filtered.filter((i) => i.classificacao === cls);
      return {
        classificacao: cls,
        label: INVENTORY_CLASSIFICATION_LABELS[cls],
        quantidadeItens: group.length,
        valorTotal: round2(group.reduce((s, i) => s + i.valorTotal, 0)),
      };
    })
    .filter((g) => g.quantidadeItens > 0);

  const saldoContabilEstoque = round2(accountingStockBalance);
  const diferencaContabil = round2(valorTotalInventario - saldoContabilEstoque);

  return {
    dataBase: dataBase || filtered[0]?.dataBase || `${todayIso().slice(0, 4)}-12-31`,
    items: filtered,
    totalItens: filtered.length,
    totalQuantidade,
    valorTotalInventario,
    porClassificacao,
    saldoContabilEstoque,
    diferencaContabil,
  };
};

export const buildInventoryBookCsv = (summary: InventoryBookSummary): string => {
  const rows = summary.items.map((it) => [
    it.dataBase,
    it.codigo,
    it.descricao,
    it.ncm || '',
    INVENTORY_CLASSIFICATION_LABELS[it.classificacao],
    it.unidade,
    it.quantidade.toFixed(2),
    it.valorUnitario.toFixed(2),
    it.valorTotal.toFixed(2),
    it.observacao || '',
  ]);
  return formatCsvContent(
    [
      'Data-Base',
      'Código',
      'Descrição do Produto / Mercadoria',
      'NCM',
      'Classificação',
      'Unid.',
      'Quantidade',
      'Valor Unitário (R$)',
      'Valor Total (R$)',
      'Observação',
    ],
    rows,
  );
};
