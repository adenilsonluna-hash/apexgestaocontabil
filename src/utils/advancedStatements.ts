import { ChartAccount, JournalEntry } from '../types/apex';
import {
  calculateAccountingDre,
  calculateBalanceSheet,
  calculateTrialBalance,
  getEffectiveChartAccounts,
} from './accounting';
import { formatCsvContent } from './reports';

const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;

const dayBeforeIso = (iso: string): string => {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
};

// Signed balance by natural convention:
// - Asset / Cost / Expense (devedora): saldoDevedor - saldoCredor
// - Liability / Equity / Revenue (credora): saldoCredor - saldoDevedor
const getSignedAccountBalanceMap = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  endDate?: string,
): Map<string, { codigo: string; nome: string; grupo: ChartAccount['grupo']; saldo: number }> => {
  const map = new Map<
    string,
    { codigo: string; nome: string; grupo: ChartAccount['grupo']; saldo: number }
  >();
  if (endDate === '__NONE__') return map;

  const tb = calculateTrialBalance(accounts, entries, clientId, {
    endDate,
    includeZeroRows: true,
  });

  for (const row of tb.rows) {
    if (!row.analitica) continue;
    const saldo =
      row.natureza === 'devedora'
        ? round2(row.saldoDevedor - row.saldoCredor)
        : round2(row.saldoCredor - row.saldoDevedor);
    map.set(row.codigo, {
      codigo: row.codigo,
      nome: row.nome,
      grupo: row.grupo,
      saldo,
    });
  }
  return map;
};

// =============================================================================
// 1. DFC — DEMONSTRAÇÃO DOS FLUXOS DE CAIXA (NBC TG 03 / NBC TG 1000 — INDIRETO)
// =============================================================================

export interface DfcLineItem {
  id: string;
  label: string;
  codigoRef?: string;
  valor: number;
  destaque?: boolean;
}

export interface DfcReport {
  startDate?: string;
  endDate?: string;
  lucroLiquidoPeriodo: number;
  operacionalLines: DfcLineItem[];
  fluxoOperacional: number;
  investimentoLines: DfcLineItem[];
  fluxoInvestimento: number;
  financiamentoLines: DfcLineItem[];
  fluxoFinanciamento: number;
  variacaoLiquidaCaixa: number;
  caixaInicial: number;
  caixaFinal: number;
  conciliado: boolean;
  diferencaConciliacao: number;
}

export const calculateDfcReport = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  options: { startDate?: string; endDate?: string } = {},
): DfcReport => {
  const { startDate, endDate } = options;
  const chart = getEffectiveChartAccounts(accounts, clientId);
  const clientEntries = (entries || []).filter((e) => e.cli === clientId);

  const openCutoff = startDate ? dayBeforeIso(startDate) : '__NONE__';
  const openMap = getSignedAccountBalanceMap(chart, clientEntries, clientId, openCutoff);
  const closeMap = getSignedAccountBalanceMap(chart, clientEntries, clientId, endDate);

  // True DRE net income in the period (excluding ARE closing entries so profit is preserved even after closing)
  const nonClosingEntries = clientEntries.filter((e) => e.origem !== 'encerramento');
  const dre = calculateAccountingDre(chart, nonClosingEntries, clientId, {
    startDate,
    endDate,
  });
  const lucroLiquidoPeriodo = round2(dre.lucroLiquido);

  // Compute ARE transfer impact on 2.3.02.* inside the period so we do NOT double-count Net Income in Financing
  const areEntriesInPeriod = clientEntries.filter(
    (e) =>
      e.origem === 'encerramento' &&
      (!startDate || e.data >= startDate) &&
      (!endDate || e.data <= endDate),
  );
  const areEquityTransferByCode = new Map<string, number>();
  for (const entry of areEntriesInPeriod) {
    for (const line of entry.lines) {
      if (line.accountCode.startsWith('2.3')) {
        const prev = areEquityTransferByCode.get(line.accountCode) || 0;
        const delta = line.tipo === 'C' ? line.valor : -line.valor;
        areEquityTransferByCode.set(line.accountCode, round2(prev + delta));
      }
    }
  }

  // Cash & Equivalents: 1.1.01.*
  const allCodes = new Set<string>([...openMap.keys(), ...closeMap.keys()]);
  let caixaInicial = 0;
  let caixaFinal = 0;

  const operacionalLines: DfcLineItem[] = [
    {
      id: 'dfc-net-income',
      label: 'Lucro / Prejuízo Líquido do Período (DRE)',
      valor: lucroLiquidoPeriodo,
      destaque: true,
    },
  ];
  const investimentoLines: DfcLineItem[] = [];
  const financiamentoLines: DfcLineItem[] = [];

  const sortedCodes = Array.from(allCodes).sort((a, b) => a.localeCompare(b));

  for (const codigo of sortedCodes) {
    const openAcc = openMap.get(codigo);
    const closeAcc = closeMap.get(codigo);
    const nome = closeAcc?.nome || openAcc?.nome || codigo;
    const grupo = closeAcc?.grupo || openAcc?.grupo || 'ativo';
    const openBal = openAcc?.saldo || 0;
    const closeBal = closeAcc?.saldo || 0;
    const delta = round2(closeBal - openBal);

    // Cash & cash equivalents (1.1.01.*)
    if (codigo.startsWith('1.1.01')) {
      caixaInicial = round2(caixaInicial + openBal);
      caixaFinal = round2(caixaFinal + closeBal);
      continue;
    }

    // Skip revenue/cost/expense (already captured via lucroLiquidoPeriodo)
    if (grupo === 'receita' || grupo === 'custo' || grupo === 'despesa') {
      continue;
    }

    if (grupo === 'ativo') {
      // Increase in non-cash asset = cash outflow (-delta); decrease = cash inflow (+delta)
      const cashEffect = round2(-delta);
      if (Math.abs(cashEffect) < 0.01) continue;

      if (codigo.startsWith('1.2')) {
        investimentoLines.push({
          id: `dfc-inv-${codigo}`,
          label: `${cashEffect < 0 ? 'Aquisição / Aumento em' : 'Baixa / Realização de'} ${nome}`,
          codigoRef: codigo,
          valor: cashEffect,
        });
      } else {
        operacionalLines.push({
          id: `dfc-op-${codigo}`,
          label: `Variação em ${nome}`,
          codigoRef: codigo,
          valor: cashEffect,
        });
      }
      continue;
    }

    if (grupo === 'passivo') {
      // Increase in liability = cash inflow (+delta); decrease = cash outflow (-delta)
      const cashEffect = round2(delta);
      if (Math.abs(cashEffect) < 0.01) continue;

      if (codigo.startsWith('2.2')) {
        financiamentoLines.push({
          id: `dfc-fin-${codigo}`,
          label: `${cashEffect > 0 ? 'Captação em' : 'Amortização de'} ${nome}`,
          codigoRef: codigo,
          valor: cashEffect,
        });
      } else {
        operacionalLines.push({
          id: `dfc-op-${codigo}`,
          label: `Variação em ${nome}`,
          codigoRef: codigo,
          valor: cashEffect,
        });
      }
      continue;
    }

    if (grupo === 'pl') {
      // Subtract ARE transfer (which is already accounted for inside lucroLiquidoPeriodo)
      const areTransfer = areEquityTransferByCode.get(codigo) || 0;
      const directEquityCashEffect = round2(delta - areTransfer);
      if (Math.abs(directEquityCashEffect) < 0.01) continue;

      if (codigo.startsWith('2.3.01')) {
        financiamentoLines.push({
          id: `dfc-fin-${codigo}`,
          label:
            directEquityCashEffect > 0
              ? `Integralização / Aumento de ${nome}`
              : `Redução de ${nome}`,
          codigoRef: codigo,
          valor: directEquityCashEffect,
        });
      } else {
        financiamentoLines.push({
          id: `dfc-fin-${codigo}`,
          label:
            directEquityCashEffect < 0
              ? `Distribuição de Lucros / Retiradas (${nome})`
              : `Aportes / Reservas Diretas (${nome})`,
          codigoRef: codigo,
          valor: directEquityCashEffect,
        });
      }
    }
  }

  const fluxoOperacional = round2(operacionalLines.reduce((s, l) => s + l.valor, 0));
  const fluxoInvestimento = round2(investimentoLines.reduce((s, l) => s + l.valor, 0));
  const fluxoFinanciamento = round2(financiamentoLines.reduce((s, l) => s + l.valor, 0));
  const variacaoLiquidaCaixa = round2(fluxoOperacional + fluxoInvestimento + fluxoFinanciamento);
  const variacaoObservadaCaixa = round2(caixaFinal - caixaInicial);
  const diferencaConciliacao = round2(variacaoObservadaCaixa - variacaoLiquidaCaixa);

  return {
    startDate,
    endDate,
    lucroLiquidoPeriodo,
    operacionalLines,
    fluxoOperacional,
    investimentoLines,
    fluxoInvestimento,
    financiamentoLines,
    fluxoFinanciamento,
    variacaoLiquidaCaixa,
    caixaInicial,
    caixaFinal,
    conciliado: Math.abs(diferencaConciliacao) <= 0.02,
    diferencaConciliacao,
  };
};

export const buildDfcCsv = (dfc: DfcReport, periodLabel: string): string => {
  const rows: Array<Array<string | number>> = [];
  rows.push(['ATIVIDADES OPERACIONAIS', '', '']);
  for (const l of dfc.operacionalLines) {
    rows.push([l.label, l.codigoRef || '', l.valor.toFixed(2)]);
  }
  rows.push(['(=) Caixa Líquido das Atividades Operacionais', '', dfc.fluxoOperacional.toFixed(2)]);

  rows.push(['ATIVIDADES DE INVESTIMENTO', '', '']);
  for (const l of dfc.investimentoLines) {
    rows.push([l.label, l.codigoRef || '', l.valor.toFixed(2)]);
  }
  rows.push(['(=) Caixa Líquido das Atividades de Investimento', '', dfc.fluxoInvestimento.toFixed(2)]);

  rows.push(['ATIVIDADES DE FINANCIAMENTO', '', '']);
  for (const l of dfc.financiamentoLines) {
    rows.push([l.label, l.codigoRef || '', l.valor.toFixed(2)]);
  }
  rows.push(['(=) Caixa Líquido das Atividades de Financiamento', '', dfc.fluxoFinanciamento.toFixed(2)]);

  rows.push(['(=) Variação Líquida de Caixa e Equivalentes', periodLabel, dfc.variacaoLiquidaCaixa.toFixed(2)]);
  rows.push(['(+) Saldo Inicial de Caixa e Equivalentes (1.1.01)', '', dfc.caixaInicial.toFixed(2)]);
  rows.push(['(=) Saldo Final de Caixa e Equivalentes (1.1.01)', '', dfc.caixaFinal.toFixed(2)]);

  return formatCsvContent(['Descrição (DFC — Método Indireto)', 'Conta Ref.', 'Valor (R$)'], rows);
};

// =============================================================================
// 2. DMPL & DLPA — MUTAÇÕES DO PATRIMÔNIO LÍQUIDO (NBC TG 26 / NBC TG 1000)
// =============================================================================

export interface DmplRow {
  id: string;
  descricao: string;
  capitalSocial: number;
  reservasLucros: number;
  resultadoExercicio: number;
  totalPL: number;
  destaque?: boolean;
}

export interface DlpaRow {
  id: string;
  descricao: string;
  valor: number;
  destaque?: boolean;
}

export interface DmplDlpaReport {
  startDate?: string;
  endDate?: string;
  dmplRows: DmplRow[];
  dlpaRows: DlpaRow[];
  plInicial: number;
  plFinal: number;
  plBalancoPatrimonial: number;
  conciliadoComBalanco: boolean;
  lucroLiquidoPeriodo: number;
  integralizacoesCapital: number;
  distribuicoesDestinacoes: number;
}

export const calculateDmplDlpaReport = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  options: { startDate?: string; endDate?: string } = {},
): DmplDlpaReport => {
  const { startDate, endDate } = options;
  const chart = getEffectiveChartAccounts(accounts, clientId);
  const clientEntries = (entries || []).filter((e) => e.cli === clientId);

  const openCutoff = startDate ? dayBeforeIso(startDate) : '__NONE__';
  const openMap = getSignedAccountBalanceMap(chart, clientEntries, clientId, openCutoff);
  const closeMap = getSignedAccountBalanceMap(chart, clientEntries, clientId, endDate);

  // Unclosed prior result before startDate (if prior period wasn't closed with ARE)
  const openUnclosedResult =
    openCutoff === '__NONE__'
      ? 0
      : calculateAccountingDre(chart, clientEntries, clientId, { endDate: openCutoff }).lucroLiquido;

  const sumByPrefix = (map: typeof openMap, prefix: string): number => {
    let total = 0;
    for (const [cod, info] of map.entries()) {
      if (cod.startsWith(prefix)) total += info.saldo;
    }
    return round2(total);
  };

  const sumOtherPl = (map: typeof openMap): number => {
    let total = 0;
    for (const [cod, info] of map.entries()) {
      if (info.grupo === 'pl' && !cod.startsWith('2.3.01')) {
        total += info.saldo;
      }
    }
    return round2(total);
  };

  const capInicial = sumByPrefix(openMap, '2.3.01');
  const resInicial = sumOtherPl(openMap);
  const resExInicial = round2(openUnclosedResult);
  const plInicial = round2(capInicial + resInicial + resExInicial);

  const capFinal = sumByPrefix(closeMap, '2.3.01');
  const resFinal = sumOtherPl(closeMap);

  // Period movements
  const integralizacoesCapital = round2(capFinal - capInicial);

  // True DRE net income in period (excluding ARE closing entries)
  const nonClosingEntries = clientEntries.filter((e) => e.origem !== 'encerramento');
  const lucroLiquidoPeriodo = round2(
    calculateAccountingDre(chart, nonClosingEntries, clientId, { startDate, endDate }).lucroLiquido,
  );

  // ARE transfers in period affecting 2.3.02.* (moves from Resultado do Exercício -> Reservas/Lucros Acumulados)
  const areEntriesInPeriod = clientEntries.filter(
    (e) =>
      e.origem === 'encerramento' &&
      (!startDate || e.data >= startDate) &&
      (!endDate || e.data <= endDate),
  );
  let transferenciaAre = 0;
  for (const entry of areEntriesInPeriod) {
    for (const line of entry.lines) {
      if (line.accountCode.startsWith('2.3') && !line.accountCode.startsWith('2.3.01')) {
        transferenciaAre = round2(
          transferenciaAre + (line.tipo === 'C' ? line.valor : -line.valor),
        );
      }
    }
  }

  // Direct movements in 2.3.02.* (e.g. dividend distribution, legal reserves, adjustments)
  const distribuicoesDestinacoes = round2(resFinal - resInicial - transferenciaAre);

  const resExFinal = round2(resExInicial + lucroLiquidoPeriodo - transferenciaAre);
  const plFinal = round2(capFinal + resFinal + resExFinal);

  const bs = calculateBalanceSheet(chart, clientEntries, clientId, endDate);
  const plBalancoPatrimonial = round2(
    bs.patrimonioLiquido.reduce((sum, item) => sum + item.valor, 0),
  );

  const dmplRows: DmplRow[] = [
    {
      id: 'dmpl-open',
      descricao: 'Saldos Iniciais do Período',
      capitalSocial: capInicial,
      reservasLucros: resInicial,
      resultadoExercicio: resExInicial,
      totalPL: plInicial,
      destaque: true,
    },
  ];

  if (Math.abs(integralizacoesCapital) >= 0.01) {
    dmplRows.push({
      id: 'dmpl-cap',
      descricao:
        integralizacoesCapital > 0
          ? 'Integralização / Aumento de Capital Social'
          : 'Redução de Capital Social',
      capitalSocial: integralizacoesCapital,
      reservasLucros: 0,
      resultadoExercicio: 0,
      totalPL: integralizacoesCapital,
    });
  }

  dmplRows.push({
    id: 'dmpl-net',
    descricao:
      lucroLiquidoPeriodo >= 0
        ? 'Lucro Líquido do Período (DRE)'
        : 'Prejuízo Líquido do Período (DRE)',
    capitalSocial: 0,
    reservasLucros: 0,
    resultadoExercicio: lucroLiquidoPeriodo,
    totalPL: lucroLiquidoPeriodo,
  });

  if (Math.abs(transferenciaAre) >= 0.01) {
    dmplRows.push({
      id: 'dmpl-are',
      descricao: 'Transferência do Resultado para Reservas / Lucros Acumulados (ARE)',
      capitalSocial: 0,
      reservasLucros: transferenciaAre,
      resultadoExercicio: round2(-transferenciaAre),
      totalPL: 0,
    });
  }

  if (Math.abs(distribuicoesDestinacoes) >= 0.01) {
    dmplRows.push({
      id: 'dmpl-dist',
      descricao:
        distribuicoesDestinacoes < 0
          ? 'Distribuição de Lucros / Dividendos aos Sócios'
          : 'Constituição Direta de Reservas / Ajustes de Exercícios Anteriores',
      capitalSocial: 0,
      reservasLucros: distribuicoesDestinacoes,
      resultadoExercicio: 0,
      totalPL: distribuicoesDestinacoes,
    });
  }

  dmplRows.push({
    id: 'dmpl-close',
    descricao: 'Saldos Finais do Período',
    capitalSocial: capFinal,
    reservasLucros: resFinal,
    resultadoExercicio: resExFinal,
    totalPL: plFinal,
    destaque: true,
  });

  // DLPA — Demonstração de Lucros ou Prejuízos Acumulados
  const saldoInicialDlpa = round2(resInicial + resExInicial);
  const saldoFinalDlpa = round2(resFinal + resExFinal);
  const dlpaRows: DlpaRow[] = [
    {
      id: 'dlpa-open',
      descricao: 'Saldo Inicial de Lucros / Prejuízos Acumulados',
      valor: saldoInicialDlpa,
      destaque: true,
    },
    {
      id: 'dlpa-net',
      descricao:
        lucroLiquidoPeriodo >= 0
          ? '(+) Lucro Líquido do Período'
          : '(-) Prejuízo Líquido do Período',
      valor: lucroLiquidoPeriodo,
    },
    {
      id: 'dlpa-dist',
      descricao:
        distribuicoesDestinacoes <= 0
          ? '(-) Lucros Distribuídos / Dividendos e Destinações'
          : '(+) Ajustes / Reversões de Reservas',
      valor: distribuicoesDestinacoes,
    },
    {
      id: 'dlpa-close',
      descricao: '(=) Saldo Final de Lucros / Prejuízos Acumulados',
      valor: saldoFinalDlpa,
      destaque: true,
    },
  ];

  return {
    startDate,
    endDate,
    dmplRows,
    dlpaRows,
    plInicial,
    plFinal,
    plBalancoPatrimonial,
    conciliadoComBalanco: Math.abs(plFinal - plBalancoPatrimonial) <= 0.02,
    lucroLiquidoPeriodo,
    integralizacoesCapital,
    distribuicoesDestinacoes,
  };
};

export const buildDmplDlpaCsv = (report: DmplDlpaReport, mode: 'dmpl' | 'dlpa'): string => {
  if (mode === 'dlpa') {
    return formatCsvContent(
      ['Descrição (DLPA — Lucros ou Prejuízos Acumulados)', 'Valor (R$)'],
      report.dlpaRows.map((r) => [r.descricao, r.valor.toFixed(2)]),
    );
  }
  return formatCsvContent(
    [
      'Movimentação Patrimonial (DMPL)',
      'Capital Social (R$)',
      'Reservas / Lucros Acum. (R$)',
      'Resultado do Período (R$)',
      'Patrimônio Líquido Total (R$)',
    ],
    report.dmplRows.map((r) => [
      r.descricao,
      r.capitalSocial.toFixed(2),
      r.reservasLucros.toFixed(2),
      r.resultadoExercicio.toFixed(2),
      r.totalPL.toFixed(2),
    ]),
  );
};
