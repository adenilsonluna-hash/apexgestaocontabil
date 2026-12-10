import type { ChartAccount } from '../types/apex';
import type { AccountingDreReport, BalanceSheetReport } from './accounting';
import type { DfcReport } from './advancedStatements';

export interface ClassicStatementRow {
  key: string;
  /** Short reduced numeric code shown in "Código" column (e.g. 1, 2, 3, 504) */
  codigoReduzido: string;
  /** Hierarchical classification code (e.g. 1, 1.1, 1.1.01, 1.1.01.01) */
  classificacao: string;
  /** Account or group description */
  descricao: string;
  /** Visual indentation depth (0 = root, 1 = group, 2 = subgroup, 3+ = analytic) */
  level: number;
  /** True for synthetic parent headers / totals rendered in bold */
  isGroup: boolean;
  /** True for top-level roots like ATIVO / PASSIVO or final results */
  isMajorTotal?: boolean;
  /** Numeric signed/absolute value */
  valor: number;
  /** Formatted Brazilian balance with D/C suffix (e.g. 1.274.421,57D) */
  saldoFormatado: string;
  /** Optional blank whitespace separator line before this group (matches classic CFC report) */
  spacerBefore?: boolean;
}

const round2 = (v: number): number => Math.round((Number(v) || 0) * 100) / 100;

/**
 * Formats a number in classic Brazilian accounting format with optional D/C suffix:
 * e.g. 1274421.57 + 'D' => "1.274.421,57D"
 * If value is negative, flips the D/C indicator cleanly just like Brazilian accounting software.
 */
export function formatAccountingBalanceDc(
  value: number,
  naturalSide: 'D' | 'C',
): string {
  const rounded = round2(value);
  const absVal = Math.abs(rounded);
  const formatted = absVal.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (absVal < 0.005) {
    return `${formatted}${naturalSide}`;
  }
  const effectiveSide = rounded < 0 ? (naturalSide === 'D' ? 'C' : 'D') : naturalSide;
  return `${formatted}${effectiveSide}`;
}

/**
 * Computes deterministic short numeric "Código" (reduced code) for chart classifications
 * so every account displays a clean numeric code like 1, 2, 3, 4, 5, 149...
 */
function buildReducedCodeMap(codes: string[]): Map<string, string> {
  const sorted = [...new Set(codes)].sort((a, b) =>
    a.localeCompare(b, 'pt-BR', { numeric: true }),
  );
  const map = new Map<string, string>();
  sorted.forEach((code, index) => {
    map.set(code, String(index + 1));
  });
  return map;
}

const getCodeDepth = (code: string): number =>
  Math.max(0, code.split('.').filter(Boolean).length - 1);

const getAncestorCodes = (code: string): string[] => {
  const parts = code.split('.').filter(Boolean);
  const ancestors: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    ancestors.push(parts.slice(0, i).join('.'));
  }
  return ancestors;
};

const SYNTHETIC_FALLBACK_LABELS: Record<string, string> = {
  '1': 'ATIVO',
  '1.1': 'ATIVO CIRCULANTE',
  '1.1.01': 'DISPONÍVEL',
  '1.1.02': 'CRÉDITOS E CLIENTES',
  '1.1.03': 'ESTOQUES',
  '1.2': 'ATIVO NÃO-CIRCULANTE',
  '1.2.01': 'IMOBILIZADO',
  '2': 'PASSIVO',
  '2.1': 'PASSIVO CIRCULANTE',
  '2.1.01': 'FORNECEDORES',
  '2.1.02': 'OBRIGAÇÕES TRABALHISTAS E PREVIDENCIÁRIAS',
  '2.1.03': 'OBRIGAÇÕES TRIBUTÁRIAS',
  '2.2': 'PASSIVO NÃO-CIRCULANTE',
  '2.3': 'PATRIMÔNIO LÍQUIDO',
  '2.3.01': 'CAPITAL SOCIAL',
  '2.3.02': 'RESERVAS E LUCROS ACUMULADOS',
  '2.3.99': 'RESULTADO DO EXERCÍCIO',
  '3': 'RECEITAS OPERACIONAIS',
  '3.1': 'RECEITA BRUTA DE VENDAS E SERVIÇOS',
  '3.2': '(-) DEDUÇÕES DA RECEITA BRUTA',
  '3.3': 'OUTRAS RECEITAS E RECEITAS FINANCEIRAS',
  '4': 'CUSTOS DAS OPERAÇÕES',
  '5': 'DESPESAS OPERACIONAIS',
  '5.1': 'DESPESAS COM PESSOAL',
  '5.2': 'DESPESAS ADMINISTRATIVAS E GERAIS',
  '5.3': 'DESPESAS FINANCEIRAS E BANCÁRIAS',
  '5.4': 'TRIBUTOS SOBRE O LUCRO',
};

/**
 * Builds the classic 4-column hierarchical Balance Sheet table matching official Brazilian
 * accounting software output (Código | Classificação | Descrição | Saldo Atual with D/C).
 */
export function buildClassicBalanceSheetRows(
  balanceSheet: BalanceSheetReport,
  chartAccounts: ChartAccount[] = [],
): ClassicStatementRow[] {
  const chartByCode = new Map<string, ChartAccount>();
  for (const acc of chartAccounts) {
    chartByCode.set(acc.codigo, acc);
  }

  interface LeafEntry {
    codigo: string;
    nome: string;
    valor: number;
    side: 'D' | 'C';
  }

  const ativoLeaves: LeafEntry[] = [
    ...balanceSheet.ativoCirculante,
    ...balanceSheet.ativoNaoCirculante,
  ].map((it) => ({
    codigo: it.codigo,
    nome: it.nome,
    valor: it.valor,
    side: 'D',
  }));

  const passivoLeaves: LeafEntry[] = [
    ...balanceSheet.passivoCirculante,
    ...balanceSheet.passivoNaoCirculante,
    ...balanceSheet.patrimonioLiquido,
  ].map((it) => ({
    codigo: it.codigo,
    nome: it.nome,
    valor: it.valor,
    side: 'C',
  }));

  const allCodes = new Set<string>(['1', '2']);
  for (const leaf of [...ativoLeaves, ...passivoLeaves]) {
    allCodes.add(leaf.codigo);
    getAncestorCodes(leaf.codigo).forEach((anc) => allCodes.add(anc));
  }
  const reducedCodes = buildReducedCodeMap(Array.from(allCodes));

  const buildBranch = (
    rootCode: '1' | '2',
    rootTitle: string,
    rootTotal: number,
    side: 'D' | 'C',
    leaves: LeafEntry[],
    spacerBeforeRoot: boolean,
  ): ClassicStatementRow[] => {
    // Accumulate synthetic group totals from leaves
    const groupTotals = new Map<string, number>();
    const groupSet = new Set<string>([rootCode]);
    const leafByCode = new Map<string, LeafEntry>();

    for (const leaf of leaves) {
      leafByCode.set(leaf.codigo, leaf);
      for (const anc of getAncestorCodes(leaf.codigo)) {
        groupSet.add(anc);
        groupTotals.set(anc, round2((groupTotals.get(anc) || 0) + leaf.valor));
      }
    }
    groupTotals.set(rootCode, round2(rootTotal));

    const branchCodes = Array.from(
      new Set([...Array.from(groupSet), ...leaves.map((l) => l.codigo)]),
    ).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));

    const rows: ClassicStatementRow[] = [];
    let prevTopSubgroup = '';

    for (const code of branchCodes) {
      const leaf = leafByCode.get(code);
      const isGroup = !leaf;
      const depth = getCodeDepth(code);
      const parts = code.split('.');
      const topSubgroup = parts.length >= 3 ? parts.slice(0, 3).join('.') : parts.slice(0, 2).join('.');

      let spacerBefore = false;
      if (code === rootCode) {
        spacerBefore = spacerBeforeRoot;
      } else if (isGroup && depth <= 2 && prevTopSubgroup && topSubgroup !== prevTopSubgroup) {
        spacerBefore = true;
      }

      const rawLabel =
        code === rootCode
          ? rootTitle
          : leaf?.nome ||
            chartByCode.get(code)?.nome ||
            SYNTHETIC_FALLBACK_LABELS[code] ||
            `Grupo ${code}`;

      const value = isGroup ? groupTotals.get(code) || 0 : leaf.valor;

      rows.push({
        key: `bs-${code}`,
        codigoReduzido: reducedCodes.get(code) || '',
        classificacao: code,
        descricao: rawLabel.toLocaleUpperCase('pt-BR'),
        level: depth,
        isGroup,
        isMajorTotal: code === rootCode,
        valor: value,
        saldoFormatado: formatAccountingBalanceDc(value, side),
        spacerBefore,
      });

      if (depth >= 1) {
        prevTopSubgroup = topSubgroup;
      }
    }

    return rows;
  };

  return [
    ...buildBranch('1', 'ATIVO', balanceSheet.totalAtivo, 'D', ativoLeaves, false),
    ...buildBranch('2', 'PASSIVO', balanceSheet.totalPassivoEPl, 'C', passivoLeaves, true),
  ];
}

/**
 * Builds the classic 4-column hierarchical DRE table (Código | Classificação | Descrição | Saldo Atual).
 */
export function buildClassicDreRows(
  dre: AccountingDreReport,
  chartAccounts: ChartAccount[] = [],
): ClassicStatementRow[] {
  const chartOrder = new Map<string, string>();
  chartAccounts.forEach((acc, idx) => {
    chartOrder.set(acc.codigo, String(idx + 1));
  });

  const rows: ClassicStatementRow[] = [];
  let seq = 1;
  let subtotalIdx = 0;

  dre.lines.forEach((line, idx) => {
    const isSubtotal = Boolean(line.isSubtotal);
    const hasCode = Boolean(line.codigo);

    if (isSubtotal) subtotalIdx += 1;

    const classificacao = hasCode
      ? (line.codigo as string)
      : `3.${String(subtotalIdx).padStart(2, '0')}`;

    const codigoReduzido = hasCode
      ? chartOrder.get(line.codigo as string) || String(seq)
      : String(seq);
    seq += 1;

    // Determine natural D/C side for DRE display
    const isDeductionOrExpense =
      line.label.trim().startsWith('(-)') ||
      (line.codigo ? line.codigo.startsWith('3.2') || line.codigo.startsWith('4') || line.codigo.startsWith('5') : false);
    const naturalSide: 'D' | 'C' = isDeductionOrExpense ? 'D' : 'C';

    const isFinalResult = idx === dre.lines.length - 1;
    const spacerBefore = isSubtotal && idx > 0 && !dre.lines[idx - 1]?.isSubtotal;

    rows.push({
      key: `dre-${idx}-${classificacao}`,
      codigoReduzido,
      classificacao: hasCode ? (line.codigo as string) : isFinalResult ? 'RESULT.' : `DRE.${subtotalIdx}`,
      descricao: line.label.toLocaleUpperCase('pt-BR'),
      level: hasCode ? 2 : isFinalResult ? 0 : 1,
      isGroup: isSubtotal,
      isMajorTotal: isFinalResult,
      valor: line.valor,
      saldoFormatado: formatAccountingBalanceDc(
        isDeductionOrExpense ? Math.abs(line.valor) : line.valor,
        naturalSide,
      ),
      spacerBefore,
    });
  });

  return rows;
}

/**
 * Builds the classic 4-column hierarchical Cash Flow Statement (DFC) table
 * (Código | Classificação | Descrição | Saldo Atual).
 */
export function buildClassicDfcRows(dfc: DfcReport): ClassicStatementRow[] {
  const rows: ClassicStatementRow[] = [];
  let seq = 1;

  const pushGroup = (
    groupCode: string,
    groupTitle: string,
    lines: DfcReport['operacionalLines'],
    subtotalLabel: string,
    subtotalValue: number,
    spacerBefore: boolean,
  ) => {
    rows.push({
      key: `dfc-grp-${groupCode}`,
      codigoReduzido: String(seq++),
      classificacao: groupCode,
      descricao: groupTitle.toLocaleUpperCase('pt-BR'),
      level: 0,
      isGroup: true,
      valor: subtotalValue,
      saldoFormatado: formatAccountingBalanceDc(subtotalValue, 'D'),
      spacerBefore,
    });

    if (lines.length === 0) {
      rows.push({
        key: `dfc-empty-${groupCode}`,
        codigoReduzido: String(seq++),
        classificacao: `${groupCode}.01`,
        descricao: 'SEM MOVIMENTAÇÕES NO PERÍODO',
        level: 2,
        isGroup: false,
        valor: 0,
        saldoFormatado: formatAccountingBalanceDc(0, 'D'),
      });
    } else {
      lines.forEach((ln, idx) => {
        const subCode = ln.codigoRef || `${groupCode}.${String(idx + 1).padStart(2, '0')}`;
        rows.push({
          key: `dfc-${groupCode}-${idx}`,
          codigoReduzido: String(seq++),
          classificacao: subCode,
          descricao: ln.label.toLocaleUpperCase('pt-BR'),
          level: ln.destaque ? 1 : 2,
          isGroup: Boolean(ln.destaque),
          valor: ln.valor,
          saldoFormatado: formatAccountingBalanceDc(ln.valor, 'D'),
        });
      });
    }

    rows.push({
      key: `dfc-sub-${groupCode}`,
      codigoReduzido: String(seq++),
      classificacao: `${groupCode}.99`,
      descricao: subtotalLabel.toLocaleUpperCase('pt-BR'),
      level: 1,
      isGroup: true,
      valor: subtotalValue,
      saldoFormatado: formatAccountingBalanceDc(subtotalValue, 'D'),
    });
  };

  pushGroup(
    '1',
    'ATIVIDADES OPERACIONAIS',
    dfc.operacionalLines,
    '(=) CAIXA LÍQUIDO DAS ATIVIDADES OPERACIONAIS',
    dfc.fluxoOperacional,
    false,
  );
  pushGroup(
    '2',
    'ATIVIDADES DE INVESTIMENTO',
    dfc.investimentoLines,
    '(=) CAIXA LÍQUIDO DAS ATIVIDADES DE INVESTIMENTO',
    dfc.fluxoInvestimento,
    true,
  );
  pushGroup(
    '3',
    'ATIVIDADES DE FINANCIAMENTO',
    dfc.financiamentoLines,
    '(=) CAIXA LÍQUIDO DAS ATIVIDADES DE FINANCIAMENTO',
    dfc.fluxoFinanciamento,
    true,
  );

  // Cash reconciliation block
  rows.push({
    key: 'dfc-rec-header',
    codigoReduzido: String(seq++),
    classificacao: '4',
    descricao: 'DEMONSTRAÇÃO DAS VARIAÇÕES DE CAIXA E EQUIVALENTES',
    level: 0,
    isGroup: true,
    valor: dfc.caixaFinal,
    saldoFormatado: formatAccountingBalanceDc(dfc.caixaFinal, 'D'),
    spacerBefore: true,
  });

  rows.push({
    key: 'dfc-rec-var',
    codigoReduzido: String(seq++),
    classificacao: '4.1',
    descricao: '(=) AUMENTO / (REDUÇÃO) LÍQUIDA DE CAIXA E EQUIVALENTES',
    level: 1,
    isGroup: false,
    valor: dfc.variacaoLiquidaCaixa,
    saldoFormatado: formatAccountingBalanceDc(dfc.variacaoLiquidaCaixa, 'D'),
  });

  rows.push({
    key: 'dfc-rec-ini',
    codigoReduzido: String(seq++),
    classificacao: '4.2',
    descricao: '(+) SALDO INICIAL DE CAIXA E EQUIVALENTES (1.1.01)',
    level: 1,
    isGroup: false,
    valor: dfc.caixaInicial,
    saldoFormatado: formatAccountingBalanceDc(dfc.caixaInicial, 'D'),
  });

  rows.push({
    key: 'dfc-rec-fim',
    codigoReduzido: String(seq++),
    classificacao: '4.3',
    descricao: '(=) SALDO FINAL DE CAIXA E EQUIVALENTES (1.1.01)',
    level: 0,
    isGroup: true,
    isMajorTotal: true,
    valor: dfc.caixaFinal,
    saldoFormatado: formatAccountingBalanceDc(dfc.caixaFinal, 'D'),
  });

  return rows;
}
