import {
  AccountGroup,
  AccountNature,
  BookkeepingEntry,
  BookkeepingType,
  ChartAccount,
  Client,
  ClientExplanatoryNotes,
  ExplanatoryNoteItem,
  JournalEntry,
  JournalEntryLine,
  ProviderConfig,
} from '../types/apex';
import {
  AccountingDreReport,
  BalanceSheetItem,
  BalanceSheetReport,
  calculateAccountingDre,
  calculateBalanceSheet,
  calculateTrialBalance,
  getEffectiveChartAccounts,
  validateJournalEntryLines,
} from './accounting';
import { brl, formatDate, todayIso, uid } from './format';
import { TAX_REGIME_LABELS } from './regimeObligations';

const roundCurrency = (v: number): number =>
  Math.round((Number(v) || 0) * 100) / 100;

const calcPctChange = (current: number, prior: number): number | null => {
  if (Math.abs(prior) < 0.005) return null;
  return Math.round(((current - prior) / Math.abs(prior)) * 10000) / 100;
};

// ============================================================================
// 1. TRAVA DE PERÍODO CONTÁBIL
// ============================================================================

export const isAccountingDateLocked = (
  lockDate: string | undefined,
  entryDate: string | undefined,
): boolean => {
  if (!lockDate || !/^\d{4}-\d{2}-\d{2}$/.test(lockDate)) return false;
  if (!entryDate || !/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) return false;
  return entryDate <= lockDate;
};

// ============================================================================
// 2. LIVRO DIÁRIO OFICIAL (ORDEM CRONOLÓGICA)
// ============================================================================

export interface JournalBookEntryItem {
  ordem: number;
  entry: JournalEntry;
  totalDebito: number;
  totalCredito: number;
}

export interface JournalBookReport {
  entries: JournalBookEntryItem[];
  entryCount: number;
  lineCount: number;
  totalDebitos: number;
  totalCreditos: number;
  balanced: boolean;
  startDate?: string;
  endDate?: string;
}

export const buildJournalBookData = (
  entries: JournalEntry[],
  clientId: string,
  options: { startDate?: string; endDate?: string } = {},
): JournalBookReport => {
  const scoped = (entries || [])
    .filter((e) => e.cli === clientId)
    .filter((e) => {
      if (options.startDate && e.data < options.startDate) return false;
      if (options.endDate && e.data > options.endDate) return false;
      return true;
    })
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) ||
        (a.numero || '').localeCompare(b.numero || '', 'pt-BR', { numeric: true }) ||
        a.id.localeCompare(b.id),
    );

  let totalDebitos = 0;
  let totalCreditos = 0;
  let lineCount = 0;

  const items: JournalBookEntryItem[] = scoped.map((entry, idx) => {
    let deb = 0;
    let cred = 0;
    for (const line of entry.lines) {
      if (line.tipo === 'D') deb = roundCurrency(deb + line.valor);
      else cred = roundCurrency(cred + line.valor);
      lineCount += 1;
    }
    totalDebitos = roundCurrency(totalDebitos + deb);
    totalCreditos = roundCurrency(totalCreditos + cred);
    return {
      ordem: idx + 1,
      entry,
      totalDebito: deb,
      totalCredito: cred,
    };
  });

  return {
    entries: items,
    entryCount: items.length,
    lineCount,
    totalDebitos,
    totalCreditos,
    balanced: Math.round(totalDebitos * 100) === Math.round(totalCreditos * 100),
    startDate: options.startDate,
    endDate: options.endDate,
  };
};

// ============================================================================
// 3. LIVRO RAZÃO ANALÍTICO (CONTA A CONTA COM SALDO PROGRESSIVO)
// ============================================================================

export interface GeneralLedgerMovement {
  entryId: string;
  data: string;
  numero: string;
  documentoRef?: string;
  historico: string;
  debito: number;
  credito: number;
  saldoAcumuladoAbs: number;
  saldoAcumuladoAssinado: number;
  naturezaSaldo: 'D' | 'C';
}

export interface GeneralLedgerAccountBook {
  accountId: string;
  codigo: string;
  nome: string;
  grupo: AccountGroup;
  natureza: AccountNature;
  saldoAnteriorAbs: number;
  saldoAnteriorAssinado: number;
  naturezaAnterior: 'D' | 'C';
  movements: GeneralLedgerMovement[];
  totalDebitos: number;
  totalCreditos: number;
  saldoFinalAbs: number;
  saldoFinalAssinado: number;
  naturezaFinal: 'D' | 'C';
}

export interface GeneralLedgerReport {
  accounts: GeneralLedgerAccountBook[];
  totalMovements: number;
  totalDebitos: number;
  totalCreditos: number;
  startDate?: string;
  endDate?: string;
}

export const calculateGeneralLedger = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  options: {
    startDate?: string;
    endDate?: string;
    accountId?: string;
    includeInactive?: boolean;
  } = {},
): GeneralLedgerReport => {
  const chart = getEffectiveChartAccounts(accounts, clientId).filter((a) => a.analitica);
  const targetAccounts = options.accountId
    ? chart.filter((a) => a.id === options.accountId || a.codigo === options.accountId)
    : chart;

  const clientEntries = (entries || [])
    .filter((e) => e.cli === clientId)
    .sort(
      (a, b) =>
        a.data.localeCompare(b.data) ||
        (a.numero || '').localeCompare(b.numero || '', 'pt-BR', { numeric: true }) ||
        a.id.localeCompare(b.id),
    );

  const byId = new Map<string, ChartAccount>();
  const byCode = new Map<string, ChartAccount>();
  for (const acc of targetAccounts) {
    byId.set(acc.id, acc);
    byCode.set(acc.codigo, acc);
  }

  const prevNetByCode = new Map<string, number>();
  const periodMovementsByCode = new Map<
    string,
    Array<{
      entryId: string;
      data: string;
      numero: string;
      documentoRef?: string;
      historico: string;
      debito: number;
      credito: number;
    }>
  >();

  for (const entry of clientEntries) {
    if (options.endDate && entry.data > options.endDate) continue;
    const isBeforeStart = Boolean(options.startDate && entry.data < options.startDate);

    for (const line of entry.lines) {
      const acc = byId.get(line.accountId) || byCode.get(line.accountCode);
      if (!acc) continue;

      const delta = line.tipo === 'D' ? line.valor : -line.valor;
      if (isBeforeStart) {
        prevNetByCode.set(acc.codigo, roundCurrency((prevNetByCode.get(acc.codigo) || 0) + delta));
      } else {
        const list = periodMovementsByCode.get(acc.codigo) || [];
        list.push({
          entryId: entry.id,
          data: entry.data,
          numero: entry.numero || '—',
          documentoRef: entry.documentoRef,
          historico: line.historicoLinha || entry.historico,
          debito: line.tipo === 'D' ? roundCurrency(line.valor) : 0,
          credito: line.tipo === 'C' ? roundCurrency(line.valor) : 0,
        });
        periodMovementsByCode.set(acc.codigo, list);
      }
    }
  }

  const accountBooks: GeneralLedgerAccountBook[] = [];
  let grandTotalDebitos = 0;
  let grandTotalCreditos = 0;
  let totalMovements = 0;

  for (const acc of targetAccounts) {
    const prevNet = roundCurrency(prevNetByCode.get(acc.codigo) || 0);
    const rawMovs = periodMovementsByCode.get(acc.codigo) || [];
    if (!options.includeInactive && Math.abs(prevNet) < 0.005 && rawMovs.length === 0) {
      continue;
    }

    const defaultSide: 'D' | 'C' = acc.natureza === 'devedora' ? 'D' : 'C';
    const sideOfNet = (net: number): 'D' | 'C' =>
      net > 0 ? 'D' : net < 0 ? 'C' : defaultSide;
    const signedOfNet = (net: number): number =>
      acc.natureza === 'devedora' ? roundCurrency(net) : roundCurrency(-net);

    let runningNet = prevNet;
    let totalDebitos = 0;
    let totalCreditos = 0;

    const movements: GeneralLedgerMovement[] = rawMovs.map((m) => {
      runningNet = roundCurrency(runningNet + m.debito - m.credito);
      totalDebitos = roundCurrency(totalDebitos + m.debito);
      totalCreditos = roundCurrency(totalCreditos + m.credito);
      return {
        ...m,
        saldoAcumuladoAbs: roundCurrency(Math.abs(runningNet)),
        saldoAcumuladoAssinado: signedOfNet(runningNet),
        naturezaSaldo: sideOfNet(runningNet),
      };
    });

    grandTotalDebitos = roundCurrency(grandTotalDebitos + totalDebitos);
    grandTotalCreditos = roundCurrency(grandTotalCreditos + totalCreditos);
    totalMovements += movements.length;

    accountBooks.push({
      accountId: acc.id,
      codigo: acc.codigo,
      nome: acc.nome,
      grupo: acc.grupo,
      natureza: acc.natureza,
      saldoAnteriorAbs: roundCurrency(Math.abs(prevNet)),
      saldoAnteriorAssinado: signedOfNet(prevNet),
      naturezaAnterior: sideOfNet(prevNet),
      movements,
      totalDebitos,
      totalCreditos,
      saldoFinalAbs: roundCurrency(Math.abs(runningNet)),
      saldoFinalAssinado: signedOfNet(runningNet),
      naturezaFinal: sideOfNet(runningNet),
    });
  }

  return {
    accounts: accountBooks,
    totalMovements,
    totalDebitos: grandTotalDebitos,
    totalCreditos: grandTotalCreditos,
    startDate: options.startDate,
    endDate: options.endDate,
  };
};

// ============================================================================
// 4. BALANÇO PATRIMONIAL & DRE COMPARATIVOS (2 EXERCÍCIOS / PERÍODOS)
// ============================================================================

export interface ComparativeBalanceRow {
  codigo: string;
  nome: string;
  valorAtual: number;
  valorAnterior: number;
  variacaoAbsoluta: number;
  variacaoPct: number | null;
}

export interface ComparativeBalanceSheetReport {
  currentLabel: string;
  priorLabel: string;
  atual: BalanceSheetReport;
  anterior: BalanceSheetReport;
  ativoCirculante: ComparativeBalanceRow[];
  ativoNaoCirculante: ComparativeBalanceRow[];
  passivoCirculante: ComparativeBalanceRow[];
  passivoNaoCirculante: ComparativeBalanceRow[];
  patrimonioLiquido: ComparativeBalanceRow[];
  variacaoTotalAtivo: number;
  variacaoTotalAtivoPct: number | null;
  variacaoTotalPassivoEPl: number;
  variacaoTotalPassivoEPlPct: number | null;
}

const mergeBalanceSection = (
  currentItems: BalanceSheetItem[],
  priorItems: BalanceSheetItem[],
): ComparativeBalanceRow[] => {
  const byCode = new Map<string, { nome: string; atual: number; anterior: number }>();

  for (const item of priorItems) {
    byCode.set(item.codigo, { nome: item.nome, atual: 0, anterior: item.valor });
  }
  for (const item of currentItems) {
    const existing = byCode.get(item.codigo);
    if (existing) {
      existing.nome = item.nome;
      existing.atual = item.valor;
    } else {
      byCode.set(item.codigo, { nome: item.nome, atual: item.valor, anterior: 0 });
    }
  }

  return Array.from(byCode.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }))
    .map(([codigo, info]) => {
      const variacaoAbsoluta = roundCurrency(info.atual - info.anterior);
      return {
        codigo,
        nome: info.nome,
        valorAtual: info.atual,
        valorAnterior: info.anterior,
        variacaoAbsoluta,
        variacaoPct: calcPctChange(info.atual, info.anterior),
      };
    });
};

export const calculateComparativeBalanceSheet = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  options: {
    currentAsOfDate?: string;
    priorAsOfDate: string;
    currentLabel?: string;
    priorLabel?: string;
  },
): ComparativeBalanceSheetReport => {
  const atual = calculateBalanceSheet(accounts, entries, clientId, options.currentAsOfDate);
  const anterior = calculateBalanceSheet(accounts, entries, clientId, options.priorAsOfDate);

  return {
    currentLabel:
      options.currentLabel ||
      (options.currentAsOfDate ? formatDate(options.currentAsOfDate) : 'Exercício Atual'),
    priorLabel: options.priorLabel || formatDate(options.priorAsOfDate),
    atual,
    anterior,
    ativoCirculante: mergeBalanceSection(atual.ativoCirculante, anterior.ativoCirculante),
    ativoNaoCirculante: mergeBalanceSection(atual.ativoNaoCirculante, anterior.ativoNaoCirculante),
    passivoCirculante: mergeBalanceSection(atual.passivoCirculante, anterior.passivoCirculante),
    passivoNaoCirculante: mergeBalanceSection(atual.passivoNaoCirculante, anterior.passivoNaoCirculante),
    patrimonioLiquido: mergeBalanceSection(atual.patrimonioLiquido, anterior.patrimonioLiquido),
    variacaoTotalAtivo: roundCurrency(atual.totalAtivo - anterior.totalAtivo),
    variacaoTotalAtivoPct: calcPctChange(atual.totalAtivo, anterior.totalAtivo),
    variacaoTotalPassivoEPl: roundCurrency(atual.totalPassivoEPl - anterior.totalPassivoEPl),
    variacaoTotalPassivoEPlPct: calcPctChange(atual.totalPassivoEPl, anterior.totalPassivoEPl),
  };
};

export interface ComparativeDreRow {
  key: string;
  codigo?: string;
  label: string;
  isSubtotal?: boolean;
  valorAtual: number;
  valorAnterior: number;
  variacaoAbsoluta: number;
  variacaoPct: number | null;
}

export interface ComparativeDreReport {
  currentLabel: string;
  priorLabel: string;
  atual: AccountingDreReport;
  anterior: AccountingDreReport;
  rows: ComparativeDreRow[];
}

export const calculateComparativeDre = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  options: {
    currentStartDate?: string;
    currentEndDate?: string;
    priorStartDate?: string;
    priorEndDate?: string;
    currentLabel?: string;
    priorLabel?: string;
  },
): ComparativeDreReport => {
  const atual = calculateAccountingDre(accounts, entries, clientId, {
    startDate: options.currentStartDate,
    endDate: options.currentEndDate,
    excludeClosingEntries: true,
  });
  const anterior = calculateAccountingDre(accounts, entries, clientId, {
    startDate: options.priorStartDate,
    endDate: options.priorEndDate,
    excludeClosingEntries: true,
  });

  const normalizeKey = (line: { codigo?: string; label: string }): string => {
    if (line.codigo) return `code:${line.codigo}`;
    if (line.label.startsWith('10. (=)')) return 'sub:10';
    const match = line.label.match(/^(\d+)\./);
    return match ? `sub:${match[1]}` : `lbl:${line.label}`;
  };

  const priorByKey = new Map<string, { codigo?: string; label: string; valor: number; isSubtotal?: boolean }>();
  for (const line of anterior.lines) {
    priorByKey.set(normalizeKey(line), line);
  }

  const usedKeys = new Set<string>();
  const rows: ComparativeDreRow[] = [];

  for (const line of atual.lines) {
    const key = normalizeKey(line);
    usedKeys.add(key);
    const prior = priorByKey.get(key);
    const valorAnterior = prior ? prior.valor : 0;
    const variacaoAbsoluta = roundCurrency(line.valor - valorAnterior);
    rows.push({
      key,
      codigo: line.codigo,
      label: line.label,
      isSubtotal: line.isSubtotal,
      valorAtual: line.valor,
      valorAnterior,
      variacaoAbsoluta,
      variacaoPct: calcPctChange(line.valor, valorAnterior),
    });
  }

  // Insert any analytic accounts that existed only in the prior exercise right before the final subtotal
  for (const line of anterior.lines) {
    const key = normalizeKey(line);
    if (usedKeys.has(key)) continue;
    const variacaoAbsoluta = roundCurrency(0 - line.valor);
    const row: ComparativeDreRow = {
      key,
      codigo: line.codigo,
      label: line.label,
      isSubtotal: line.isSubtotal,
      valorAtual: 0,
      valorAnterior: line.valor,
      variacaoAbsoluta,
      variacaoPct: calcPctChange(0, line.valor),
    };
    const lastIdx = rows.length - 1;
    if (lastIdx >= 0 && rows[lastIdx].key === 'sub:10') {
      rows.splice(lastIdx, 0, row);
    } else {
      rows.push(row);
    }
  }

  return {
    currentLabel: options.currentLabel || 'Período Atual',
    priorLabel: options.priorLabel || 'Período Anterior',
    atual,
    anterior,
    rows,
  };
};

// ============================================================================
// 5. NOTAS EXPLICATIVAS (RESOLUÇÃO CFC ITG 1000 / NBC TG 1000)
// ============================================================================

export const resolveAccountingStandardLabel = (regime?: Client['regime']): string => {
  if (regime === 'lucro_presumido' || regime === 'lucro_real') {
    return 'Resolução CFC NBC TG 1000 (R1) — Contabilidade para PMEs';
  }
  if (regime === 'mei') {
    return 'Lei Complementar nº 123/2006 e Resolução CFC ITG 1000 (Escrituração Simplificada)';
  }
  return 'Resolução CFC ITG 1000 — Modelo Contábil para Microempresa e Empresa de Pequeno Porte';
};

export const buildDefaultExplanatoryNotes = (
  client: Client,
  provider: ProviderConfig,
  options: {
    exercicio?: string;
    balanceSheet?: BalanceSheetReport | null;
    dre?: AccountingDreReport | null;
  } = {},
): ClientExplanatoryNotes => {
  const today = todayIso();
  const exercicio = options.exercicio || today.slice(0, 4);
  const regime = client.regime || 'simples_nacional';
  const regimeLabel = TAX_REGIME_LABELS[regime] || 'Simples Nacional';
  const normaAplicada = resolveAccountingStandardLabel(regime);
  const bs = options.balanceSheet;
  const dre = options.dre;

  const capitalSocial =
    bs?.patrimonioLiquido.find((i) => i.codigo === '2.3.01.01')?.valor ?? 0;
  const disponibilidades =
    (bs?.ativoCirculante
      .filter((i) => i.codigo.startsWith('1.1.01'))
      .reduce((s, i) => s + i.valor, 0)) || 0;
  const totalAtivo = bs?.totalAtivo || 0;
  const receitaBruta = dre?.receitaBruta || 0;
  const lucroLiquido = dre?.lucroLiquido || 0;

  const isSimples = regime === 'simples_nacional' || regime === 'mei';

  const itens: ExplanatoryNoteItem[] = [
    {
      id: `note-1-${uid()}`,
      numero: 'Nota 1',
      titulo: 'Contexto Operacional',
      conteudo: `A entidade ${client.nome}, inscrita no CNPJ/CPF sob nº ${client.doc || 'não informado'}, enquadrada tributariamente no regime ${regimeLabel}, tem como atividade principal ${client.cnae ? `CNAE ${client.cnae}` : 'atividades empresariais previstas em seu ato constitutivo'}. A administração declara a continuidade normal das operações para o exercício de ${exercicio}.`,
    },
    {
      id: `note-2-${uid()}`,
      numero: 'Nota 2',
      titulo: 'Base de Preparação e Apresentação das Demonstrações Contábeis',
      conteudo: `As demonstrações contábeis relativas ao exercício de ${exercicio} foram elaboradas em conformidade com a ${normaAplicada}, observando o Regime de Competência, a legislação societária vigente (Código Civil — Lei nº 10.406/2002) e as práticas contábeis adotadas no Brasil. Os valores estão expressos em Reais (R$).`,
    },
    {
      id: `note-3-${uid()}`,
      numero: 'Nota 3',
      titulo: 'Principais Práticas Contábeis',
      conteudo: `As receitas de vendas e serviços são reconhecidas na medida em que os serviços são prestados ou os bens entregues, deduzidas dos tributos incidentes sobre o faturamento (${isSimples ? 'DAS / Simples Nacional' : 'ISS, ICMS, PIS e COFINS'}). Custos e despesas operacionais são apropriados conforme incorridos pelo regime de competência.`,
    },
    {
      id: `note-4-${uid()}`,
      numero: 'Nota 4',
      titulo: 'Caixa, Equivalentes de Caixa e Disponibilidades',
      conteudo: `As disponibilidades compreendem numerário em caixa, depósitos bancários à vista e aplicações financeiras de liquidez imediata, somando ${brl(disponibilidades)} na data-base, dentro de um Ativo Total de ${brl(totalAtivo)}.`,
    },
    {
      id: `note-5-${uid()}`,
      numero: 'Nota 5',
      titulo: 'Imobilizado, Estoques e Obrigações Tributárias',
      conteudo: isSimples
        ? `Os tributos unificados do Simples Nacional (LC nº 123/2006) são apurados mensalmente sobre a receita bruta auferida (${brl(receitaBruta)} no período) e provisionados no Passivo Circulante até a data de recolhimento. Bens do ativo imobilizado e estoques são registrados ao custo de aquisição.`
        : `Os tributos sobre vendas (PIS, COFINS, ISS/ICMS) e a provisão trimestral de IRPJ e CSLL são calculados segundo a legislação fiscal do ${regimeLabel} (RIR vigente) sobre o faturamento bruto de ${brl(receitaBruta)}, sendo devidamente evidenciados na DRE e no Passivo Circulante.`,
    },
    {
      id: `note-6-${uid()}`,
      numero: 'Nota 6',
      titulo: 'Patrimônio Líquido e Distribuição de Lucros',
      conteudo: `O Capital Social integralizado registrado no Patrimônio Líquido perfaz ${brl(capitalSocial)}. O resultado líquido apurado no período foi de ${brl(lucroLiquido)}, podendo os lucros efetivamente apurados em escrituração contábil regular ser distribuídos aos sócios conforme deliberação societária e legislação fiscal vigente (Art. 14 da LC nº 123/2006 e legislação do IR).`,
    },
    {
      id: `note-7-${uid()}`,
      numero: 'Nota 7',
      titulo: 'Eventos Subsequentes e Declaração da Administração',
      conteudo: `Não ocorreram eventos subsequentes à data de encerramento que exijam ajustes ou divulgações adicionais relevantes nas demonstrações contábeis. A escrituração contábil é mantida sob responsabilidade técnica de ${provider.nome}.`,
    },
  ];

  return {
    exercicio,
    normaAplicada,
    atualizadoEm: today,
    itens,
  };
};

// ============================================================================
// 6. ENCERRAMENTO DO EXERCÍCIO (ARE — APURAÇÃO DO RESULTADO DO EXERCÍCIO)
// ============================================================================

export interface AreClosingAccountLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  grupo: AccountGroup;
  saldoAberto: number; // credit - debit (>0 revenue/credit, <0 cost/expense/debit)
  reversingType: 'D' | 'C';
  valor: number;
}

export interface AreClosingPreview {
  closingDate: string;
  linesToZero: AreClosingAccountLine[];
  totalReceitasAbertas: number;
  totalCustosEDespesasAbertas: number;
  resultadoLiquido: number; // >0 lucro, <0 prejuízo
  destinationAccount: {
    id: string;
    codigo: string;
    nome: string;
  };
  hasOpenBalances: boolean;
}

export const calculateAreClosingPreview = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  closingDate: string,
): AreClosingPreview => {
  const chart = getEffectiveChartAccounts(accounts, clientId);
  const trial = calculateTrialBalance(chart, entries, clientId, {
    endDate: closingDate,
    includeZeroRows: false,
  });

  const plDest =
    chart.find((a) => a.analitica && a.codigo === '2.3.02.01') ||
    chart.find((a) => a.analitica && a.grupo === 'pl') || {
      id: 'acc-2.3.02.01',
      codigo: '2.3.02.01',
      nome: 'Reservas e Lucros Acumulados',
    };

  const linesToZero: AreClosingAccountLine[] = [];
  let totalReceitasAbertas = 0;
  let totalCustosEDespesasAbertas = 0;
  let resultadoLiquido = 0;

  for (const row of trial.rows) {
    if (!row.analitica) continue;
    if (row.grupo !== 'receita' && row.grupo !== 'custo' && row.grupo !== 'despesa') continue;

    // Net credit minus debit across ALL entries up to closingDate (including prior ARE entries)
    const openNet = roundCurrency(row.creditos - row.debitos);
    if (Math.abs(openNet) < 0.01) continue;

    const absVal = roundCurrency(Math.abs(openNet));
    // Credit balance (>0) is zeroed by Debiting it; Debit balance (<0) is zeroed by Crediting it.
    const reversingType: 'D' | 'C' = openNet > 0 ? 'D' : 'C';

    if (openNet > 0) {
      totalReceitasAbertas = roundCurrency(totalReceitasAbertas + absVal);
    } else {
      totalCustosEDespesasAbertas = roundCurrency(totalCustosEDespesasAbertas + absVal);
    }
    resultadoLiquido = roundCurrency(resultadoLiquido + openNet);

    linesToZero.push({
      accountId: row.accountId,
      accountCode: row.codigo,
      accountName: row.nome,
      grupo: row.grupo,
      saldoAberto: openNet,
      reversingType,
      valor: absVal,
    });
  }

  return {
    closingDate,
    linesToZero,
    totalReceitasAbertas,
    totalCustosEDespesasAbertas,
    resultadoLiquido,
    destinationAccount: {
      id: plDest.id,
      codigo: plDest.codigo,
      nome: plDest.nome,
    },
    hasOpenBalances: linesToZero.length > 0,
  };
};

export const buildAreClosingJournalEntry = (params: {
  accounts: ChartAccount[] | undefined;
  entries: JournalEntry[];
  clientId: string;
  closingDate: string;
  numero?: string;
}): { entry: JournalEntry | null; preview: AreClosingPreview; error?: string } => {
  const preview = calculateAreClosingPreview(
    params.accounts,
    params.entries,
    params.clientId,
    params.closingDate,
  );

  if (!preview.hasOpenBalances) {
    return {
      entry: null,
      preview,
      error: 'Não há saldos abertos em contas de resultado (Receitas, Custos ou Despesas) até a data informada.',
    };
  }

  const lines: JournalEntryLine[] = preview.linesToZero.map((item) => ({
    id: uid(),
    accountId: item.accountId,
    accountCode: item.accountCode,
    accountName: item.accountName,
    tipo: item.reversingType,
    valor: item.valor,
  }));

  if (Math.abs(preview.resultadoLiquido) >= 0.01) {
    lines.push({
      id: uid(),
      accountId: preview.destinationAccount.id,
      accountCode: preview.destinationAccount.codigo,
      accountName: preview.destinationAccount.nome,
      tipo: preview.resultadoLiquido > 0 ? 'C' : 'D',
      valor: roundCurrency(Math.abs(preview.resultadoLiquido)),
    });
  }

  const validation = validateJournalEntryLines(lines);
  if (!validation.valid) {
    return {
      entry: null,
      preview,
      error: validation.errors[0] || 'Falha ao equilibrar o lançamento de encerramento (ARE).',
    };
  }

  const nextSeq =
    (params.entries || []).filter((j) => j.cli === params.clientId).length + 1;
  const year = params.closingDate.slice(0, 4);
  const resultLabel =
    preview.resultadoLiquido >= 0
      ? `Lucro Líquido de ${brl(preview.resultadoLiquido)}`
      : `Prejuízo Líquido de ${brl(Math.abs(preview.resultadoLiquido))}`;

  const entry: JournalEntry = {
    id: uid(),
    cli: params.clientId,
    data: params.closingDate,
    numero: params.numero || String(nextSeq).padStart(4, '0'),
    historico: `Encerramento do Exercício (ARE ${year}) — Zeramento das contas de resultado e transferência do ${resultLabel} para ${preview.destinationAccount.nome}`,
    documentoRef: `ARE-${year}`,
    origem: 'encerramento',
    lines,
    criadoEm: todayIso(),
  };

  return { entry, preview };
};

// ============================================================================
// 7. LIVRO CAIXA FORMAL (LC 123/2006 E REGIME DE CAIXA — SALDO PROGRESSIVO)
// ============================================================================

export interface FormalCashBookRow {
  ordem: number;
  entryId: string;
  data: string;
  documentoRef: string;
  historico: string;
  categoria: string;
  forma: string;
  entrada: number;
  saida: number;
  saldoAcumulado: number;
}

export interface FormalCashBookReport {
  saldoAnterior: number;
  rows: FormalCashBookRow[];
  totalEntradas: number;
  totalSaidas: number;
  saldoFinal: number;
  startDate?: string;
  endDate?: string;
}

export const buildFormalCashBookData = (
  entries: BookkeepingEntry[],
  clientId: string,
  options: {
    startDate?: string;
    endDate?: string;
    tipo?: '' | BookkeepingType;
    search?: string;
  } = {},
): FormalCashBookReport => {
  const clientEntries = (entries || []).filter((e) => e.cli === clientId);
  const q = (options.search || '').trim().toLowerCase();

  let saldoAnterior = 0;
  const periodEntries: BookkeepingEntry[] = [];

  for (const item of clientEntries) {
    if (options.endDate && item.data > options.endDate) continue;
    if (options.startDate && item.data < options.startDate) {
      saldoAnterior = roundCurrency(
        saldoAnterior + (item.tipo === 'entrada' ? item.valor : -item.valor),
      );
      continue;
    }
    if (options.tipo && item.tipo !== options.tipo) continue;
    if (q) {
      const hay = `${item.descricao} ${item.categoria} ${item.documentoRef || ''} ${item.forma || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    periodEntries.push(item);
  }

  periodEntries.sort((a, b) => a.data.localeCompare(b.data) || a.id.localeCompare(b.id));

  let running = saldoAnterior;
  let totalEntradas = 0;
  let totalSaidas = 0;

  const rows: FormalCashBookRow[] = periodEntries.map((item, idx) => {
    const entrada = item.tipo === 'entrada' ? roundCurrency(item.valor) : 0;
    const saida = item.tipo === 'saida' ? roundCurrency(item.valor) : 0;
    running = roundCurrency(running + entrada - saida);
    totalEntradas = roundCurrency(totalEntradas + entrada);
    totalSaidas = roundCurrency(totalSaidas + saida);
    return {
      ordem: idx + 1,
      entryId: item.id,
      data: item.data,
      documentoRef: item.documentoRef || '—',
      historico: item.descricao,
      categoria: item.categoria,
      forma: item.forma || 'Caixa / Banco',
      entrada,
      saida,
      saldoAcumulado: running,
    };
  });

  return {
    saldoAnterior,
    rows,
    totalEntradas,
    totalSaidas,
    saldoFinal: running,
    startDate: options.startDate,
    endDate: options.endDate,
  };
};
