import {
  AccountGroup,
  AccountNature,
  AppState,
  BalanceBookTerms,
  ChartAccount,
  Client,
  JournalEntry,
  JournalEntryLine,
  JournalEntryOrigin,
  ProviderConfig,
} from '../types/apex.js';
import { ResolvedDocumentAccountant } from './accountants.js';
import { formatDate, iso, todayIso, uid } from './format.js';
import { isSelfOfficeClient } from './selfOfficeClient.js';
import { isIntercompanyEntry } from './intercompany.js';
import {
  isLedgerEntryOwnedByCompany,
  isLedgerEntryOwnedByOffice,
} from './ledgerOwnership.js';

const roundCurrency = (v: number): number =>
  Math.round((Number(v) || 0) * 100) / 100;

export const JOURNAL_ORIGIN_LABELS: Record<JournalEntryOrigin, string> = {
  manual: 'Manual',
  abertura: 'Balanço de Abertura',
  ofx: 'Conciliação OFX',
  fiscal: 'Integração Fiscal',
  folha: 'Folha DP',
  escrituracao: 'Escrituração Diária',
  financeiro: 'Integração Financeira',
  encerramento: 'Encerramento (ARE)',
  portal_cliente: 'Área do Cliente (Validado)',
  estorno: 'Estorno Formal',
};

export const OPENING_BALANCE_ACCOUNT_CODES = [
  '1.1.01.01',
  '1.1.01.02',
  '1.1.01.03',
  '1.1.02.01',
  '1.1.02.02',
  '1.1.03.01',
  '1.2.01.01',
  '1.2.01.02',
  '2.1.01.01',
  '2.1.02.01',
  '2.1.02.02',
  '2.1.02.03',
  '2.1.03.01',
  '2.1.03.02',
  '2.1.03.03',
  '2.2.01.01',
  '2.3.01.01',
  '2.3.02.01',
] as const;

export const ACCOUNT_GROUP_LABELS: Record<AccountGroup, string> = {
  ativo: 'Ativo',
  passivo: 'Passivo',
  pl: 'Patrimônio Líquido',
  receita: 'Receitas',
  custo: 'Custos',
  despesa: 'Despesas',
};

export const DEFAULT_ACCOUNT_NATURE_BY_GROUP: Record<AccountGroup, AccountNature> = {
  ativo: 'devedora',
  custo: 'devedora',
  despesa: 'devedora',
  passivo: 'credora',
  pl: 'credora',
  receita: 'credora',
};

export const DEFAULT_CHART_OF_ACCOUNTS: ChartAccount[] = [
  // 1 - ATIVO
  { id: 'acc-1', cli: '__default__', codigo: '1', nome: 'ATIVO', grupo: 'ativo', natureza: 'devedora', analitica: false },
  { id: 'acc-1.1', cli: '__default__', codigo: '1.1', nome: 'ATIVO CIRCULANTE', grupo: 'ativo', natureza: 'devedora', analitica: false, paiCodigo: '1' },
  { id: 'acc-1.1.01', cli: '__default__', codigo: '1.1.01', nome: 'Disponibilidades', grupo: 'ativo', natureza: 'devedora', analitica: false, paiCodigo: '1.1' },
  { id: 'acc-1.1.01.01', cli: '__default__', codigo: '1.1.01.01', nome: 'Caixa Geral', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.1.01' },
  { id: 'acc-1.1.01.02', cli: '__default__', codigo: '1.1.01.02', nome: 'Bancos Conta Movimento', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.1.01' },
  { id: 'acc-1.1.01.03', cli: '__default__', codigo: '1.1.01.03', nome: 'Aplicações Financeiras de Liquidez Imediata', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.1.01' },
  { id: 'acc-1.1.02', cli: '__default__', codigo: '1.1.02', nome: 'Créditos e Clientes', grupo: 'ativo', natureza: 'devedora', analitica: false, paiCodigo: '1.1' },
  { id: 'acc-1.1.02.01', cli: '__default__', codigo: '1.1.02.01', nome: 'Clientes a Receber', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.1.02' },
  { id: 'acc-1.1.02.02', cli: '__default__', codigo: '1.1.02.02', nome: 'Tributos a Recuperar (PIS/COFINS/ICMS)', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.1.02' },
  { id: 'acc-1.1.03', cli: '__default__', codigo: '1.1.03', nome: 'Estoques', grupo: 'ativo', natureza: 'devedora', analitica: false, paiCodigo: '1.1' },
  { id: 'acc-1.1.03.01', cli: '__default__', codigo: '1.1.03.01', nome: 'Mercadorias para Revenda / Insumos', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.1.03' },
  { id: 'acc-1.2', cli: '__default__', codigo: '1.2', nome: 'ATIVO NÃO CIRCULANTE', grupo: 'ativo', natureza: 'devedora', analitica: false, paiCodigo: '1' },
  { id: 'acc-1.2.01', cli: '__default__', codigo: '1.2.01', nome: 'Imobilizado', grupo: 'ativo', natureza: 'devedora', analitica: false, paiCodigo: '1.2' },
  { id: 'acc-1.2.01.01', cli: '__default__', codigo: '1.2.01.01', nome: 'Máquinas, Equipamentos e Computadores', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.2.01' },
  { id: 'acc-1.2.01.02', cli: '__default__', codigo: '1.2.01.02', nome: 'Móveis e Utensílios', grupo: 'ativo', natureza: 'devedora', analitica: true, paiCodigo: '1.2.01' },

  // 2 - PASSIVO E PATRIMÔNIO LÍQUIDO
  { id: 'acc-2', cli: '__default__', codigo: '2', nome: 'PASSIVO', grupo: 'passivo', natureza: 'credora', analitica: false },
  { id: 'acc-2.1', cli: '__default__', codigo: '2.1', nome: 'PASSIVO CIRCULANTE', grupo: 'passivo', natureza: 'credora', analitica: false, paiCodigo: '2' },
  { id: 'acc-2.1.01', cli: '__default__', codigo: '2.1.01', nome: 'Fornecedores e Obrigações', grupo: 'passivo', natureza: 'credora', analitica: false, paiCodigo: '2.1' },
  { id: 'acc-2.1.01.01', cli: '__default__', codigo: '2.1.01.01', nome: 'Fornecedores a Pagar', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.1.01' },
  { id: 'acc-2.1.02', cli: '__default__', codigo: '2.1.02', nome: 'Obrigações Trabalhistas e Previdenciárias', grupo: 'passivo', natureza: 'credora', analitica: false, paiCodigo: '2.1' },
  { id: 'acc-2.1.02.01', cli: '__default__', codigo: '2.1.02.01', nome: 'Salários e Pró-Labore a Pagar', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.1.02' },
  { id: 'acc-2.1.02.02', cli: '__default__', codigo: '2.1.02.02', nome: 'INSS a Recolher', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.1.02' },
  { id: 'acc-2.1.02.03', cli: '__default__', codigo: '2.1.02.03', nome: 'FGTS a Recolher', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.1.02' },
  { id: 'acc-2.1.03', cli: '__default__', codigo: '2.1.03', nome: 'Obrigações Tributárias', grupo: 'passivo', natureza: 'credora', analitica: false, paiCodigo: '2.1' },
  { id: 'acc-2.1.03.01', cli: '__default__', codigo: '2.1.03.01', nome: 'Simples Nacional (DAS) a Recolher', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.1.03' },
  { id: 'acc-2.1.03.02', cli: '__default__', codigo: '2.1.03.02', nome: 'PIS / COFINS / ISS / ICMS a Recolher', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.1.03' },
  { id: 'acc-2.1.03.03', cli: '__default__', codigo: '2.1.03.03', nome: 'IRPJ e CSLL a Recolher', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.1.03' },
  { id: 'acc-2.2', cli: '__default__', codigo: '2.2', nome: 'PASSIVO NÃO CIRCULANTE', grupo: 'passivo', natureza: 'credora', analitica: false, paiCodigo: '2' },
  { id: 'acc-2.2.01.01', cli: '__default__', codigo: '2.2.01.01', nome: 'Empréstimos e Financiamentos de Longo Prazo', grupo: 'passivo', natureza: 'credora', analitica: true, paiCodigo: '2.2' },
  { id: 'acc-2.3', cli: '__default__', codigo: '2.3', nome: 'PATRIMÔNIO LÍQUIDO', grupo: 'pl', natureza: 'credora', analitica: false, paiCodigo: '2' },
  { id: 'acc-2.3.01.01', cli: '__default__', codigo: '2.3.01.01', nome: 'Capital Social Integralizado', grupo: 'pl', natureza: 'credora', analitica: true, paiCodigo: '2.3' },
  { id: 'acc-2.3.02.01', cli: '__default__', codigo: '2.3.02.01', nome: 'Reservas e Lucros Acumulados', grupo: 'pl', natureza: 'credora', analitica: true, paiCodigo: '2.3' },

  // 3 - RECEITAS
  { id: 'acc-3', cli: '__default__', codigo: '3', nome: 'RECEITAS OPERACIONAIS', grupo: 'receita', natureza: 'credora', analitica: false },
  { id: 'acc-3.1', cli: '__default__', codigo: '3.1', nome: 'Receita Bruta de Vendas e Serviços', grupo: 'receita', natureza: 'credora', analitica: false, paiCodigo: '3' },
  { id: 'acc-3.1.01.01', cli: '__default__', codigo: '3.1.01.01', nome: 'Receita de Prestação de Serviços', grupo: 'receita', natureza: 'credora', analitica: true, paiCodigo: '3.1' },
  { id: 'acc-3.1.01.02', cli: '__default__', codigo: '3.1.01.02', nome: 'Receita de Venda de Mercadorias', grupo: 'receita', natureza: 'credora', analitica: true, paiCodigo: '3.1' },
  { id: 'acc-3.2', cli: '__default__', codigo: '3.2', nome: '(-) Deduções da Receita Bruta', grupo: 'receita', natureza: 'devedora', analitica: false, paiCodigo: '3' },
  { id: 'acc-3.2.01.01', cli: '__default__', codigo: '3.2.01.01', nome: '(-) Simples Nacional / DAS sobre Faturamento', grupo: 'receita', natureza: 'devedora', analitica: true, paiCodigo: '3.2' },
  { id: 'acc-3.2.01.02', cli: '__default__', codigo: '3.2.01.02', nome: '(-) ISS / ICMS / PIS / COFINS sobre Faturamento', grupo: 'receita', natureza: 'devedora', analitica: true, paiCodigo: '3.2' },
  { id: 'acc-3.3', cli: '__default__', codigo: '3.3', nome: 'Outras Receitas e Receitas Financeiras', grupo: 'receita', natureza: 'credora', analitica: false, paiCodigo: '3' },
  { id: 'acc-3.3.01.01', cli: '__default__', codigo: '3.3.01.01', nome: 'Rendimentos de Aplicações e Juros Recebidos', grupo: 'receita', natureza: 'credora', analitica: true, paiCodigo: '3.3' },

  // 4 - CUSTOS
  { id: 'acc-4', cli: '__default__', codigo: '4', nome: 'CUSTOS DAS OPERAÇÕES', grupo: 'custo', natureza: 'devedora', analitica: false },
  { id: 'acc-4.1.01.01', cli: '__default__', codigo: '4.1.01.01', nome: 'Custo das Mercadorias Vendidas (CMV)', grupo: 'custo', natureza: 'devedora', analitica: true, paiCodigo: '4' },
  { id: 'acc-4.1.01.02', cli: '__default__', codigo: '4.1.01.02', nome: 'Custo dos Serviços Prestados (CSP)', grupo: 'custo', natureza: 'devedora', analitica: true, paiCodigo: '4' },

  // 5 - DESPESAS OPERACIONAIS
  { id: 'acc-5', cli: '__default__', codigo: '5', nome: 'DESPESAS OPERACIONAIS', grupo: 'despesa', natureza: 'devedora', analitica: false },
  { id: 'acc-5.1', cli: '__default__', codigo: '5.1', nome: 'Despesas com Pessoal', grupo: 'despesa', natureza: 'devedora', analitica: false, paiCodigo: '5' },
  { id: 'acc-5.1.01.01', cli: '__default__', codigo: '5.1.01.01', nome: 'Salários, Ordenados e Pró-Labore', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.1' },
  { id: 'acc-5.1.01.02', cli: '__default__', codigo: '5.1.01.02', nome: 'Encargos Sociais (INSS / FGTS)', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.1' },
  { id: 'acc-5.2', cli: '__default__', codigo: '5.2', nome: 'Despesas Administrativas e Gerais', grupo: 'despesa', natureza: 'devedora', analitica: false, paiCodigo: '5' },
  { id: 'acc-5.2.01.01', cli: '__default__', codigo: '5.2.01.01', nome: 'Aluguel, Condomínio e IPTU', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.2' },
  { id: 'acc-5.2.01.02', cli: '__default__', codigo: '5.2.01.02', nome: 'Energia, Água, Internet e Telefonia', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.2' },
  { id: 'acc-5.2.01.03', cli: '__default__', codigo: '5.2.01.03', nome: 'Honorários Contábeis e Serviços Terceirizados', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.2' },
  { id: 'acc-5.2.01.04', cli: '__default__', codigo: '5.2.01.04', nome: 'Material de Escritório, Softwares e Sistemas', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.2' },
  { id: 'acc-5.3', cli: '__default__', codigo: '5.3', nome: 'Despesas Financeiras e Bancárias', grupo: 'despesa', natureza: 'devedora', analitica: false, paiCodigo: '5' },
  { id: 'acc-5.3.01.01', cli: '__default__', codigo: '5.3.01.01', nome: 'Tarifas Bancárias, Juros e Multas Pagas', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.3' },
  { id: 'acc-5.4', cli: '__default__', codigo: '5.4', nome: 'Tributos sobre Lucro', grupo: 'despesa', natureza: 'devedora', analitica: false, paiCodigo: '5' },
  { id: 'acc-5.4.01.01', cli: '__default__', codigo: '5.4.01.01', nome: 'Provisão para IRPJ e CSLL', grupo: 'despesa', natureza: 'devedora', analitica: true, paiCodigo: '5.4' },
];

export const getEffectiveChartAccounts = (
  accounts: ChartAccount[] | undefined,
  clientId?: string,
): ChartAccount[] => {
  const source = accounts && accounts.length > 0 ? accounts : DEFAULT_CHART_OF_ACCOUNTS;
  const scoped = source.filter(
    (acc) => acc.cli === '__default__' || (clientId ? acc.cli === clientId : false),
  );
  // Deduplicate by codigo giving priority to client override
  const byCode = new Map<string, ChartAccount>();
  for (const acc of scoped) {
    const existing = byCode.get(acc.codigo);
    if (!existing || acc.cli !== '__default__') {
      byCode.set(acc.codigo, acc);
    }
  }
  return Array.from(byCode.values()).sort((a, b) =>
    a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }),
  );
};

export interface JournalValidationResult {
  valid: boolean;
  totalDebitos: number;
  totalCreditos: number;
  diferenca: number;
  errors: string[];
}

export const validateJournalEntryLines = (
  lines: Array<Pick<JournalEntryLine, 'accountId' | 'tipo' | 'valor'>>,
): JournalValidationResult => {
  const errors: string[] = [];
  if (!lines || lines.length < 2) {
    errors.push('Uma partida dobrada exige ao menos 2 linhas (1 Débito e 1 Crédito).');
  }

  let debCents = 0;
  let credCents = 0;
  let hasDebit = false;
  let hasCredit = false;

  lines.forEach((line, idx) => {
    if (!line.accountId) {
      errors.push(`Linha ${idx + 1}: selecione uma conta analítica.`);
    }
    const cents = Math.round((Number(line.valor) || 0) * 100);
    if (!Number.isFinite(cents) || cents <= 0) {
      errors.push(`Linha ${idx + 1}: informe valor maior que zero.`);
    } else if (line.tipo === 'D') {
      hasDebit = true;
      debCents += cents;
    } else {
      hasCredit = true;
      credCents += cents;
    }
  });

  if (!hasDebit || !hasCredit) {
    errors.push('O lançamento precisa conter pelo menos um Débito (D) e um Crédito (C).');
  }

  const totalDebitos = debCents / 100;
  const totalCreditos = credCents / 100;
  const diferenca = roundCurrency(Math.abs(debCents - credCents) / 100);

  if (debCents !== credCents) {
    errors.push(
      `Partida desequilibrada: Débitos (${totalDebitos.toFixed(2)}) ≠ Créditos (${totalCreditos.toFixed(2)}). Diferença de R$ ${diferenca.toFixed(2)}.`,
    );
  }

  return {
    valid: errors.length === 0 && debCents > 0 && debCents === credCents,
    totalDebitos,
    totalCreditos,
    diferenca,
    errors,
  };
};

export interface TrialBalanceRow {
  accountId: string;
  codigo: string;
  nome: string;
  grupo: AccountGroup;
  natureza: AccountNature;
  analitica: boolean;
  saldoAnterior: number; // positive = natural balance
  debitos: number;
  creditos: number;
  saldoAtual: number; // signed according to nature
  saldoDevedor: number;
  saldoCredor: number;
}

export interface TrialBalanceReport {
  rows: TrialBalanceRow[];
  totalDebitos: number;
  totalCreditos: number;
  totalSaldoDevedor: number;
  totalSaldoCredor: number;
  balanced: boolean;
}

export const calculateTrialBalance = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  options: { startDate?: string; endDate?: string; includeZeroRows?: boolean } = {},
): TrialBalanceReport => {
  const chart = getEffectiveChartAccounts(accounts, clientId);
  const scopedEntries = (entries || []).filter(
    (e) =>
      e.cli === clientId &&
      (!options.endDate || e.data <= options.endDate),
  );

  // Accumulate per analytic account
  const prevDebMap = new Map<string, number>();
  const prevCredMap = new Map<string, number>();
  const periodDebMap = new Map<string, number>();
  const periodCredMap = new Map<string, number>();

  for (const entry of scopedEntries) {
    const isPrior = Boolean(options.startDate && entry.data < options.startDate);
    for (const line of entry.lines) {
      const val = roundCurrency(line.valor);
      const targetDeb = isPrior ? prevDebMap : periodDebMap;
      const targetCred = isPrior ? prevCredMap : periodCredMap;
      if (line.tipo === 'D') {
        targetDeb.set(line.accountId, roundCurrency((targetDeb.get(line.accountId) || 0) + val));
      } else {
        targetCred.set(line.accountId, roundCurrency((targetCred.get(line.accountId) || 0) + val));
      }
    }
  }

  const analyticAccounts = chart.filter((a) => a.analitica);
  const analyticTotals = new Map<
    string,
    { prevD: number; prevC: number; deb: number; cred: number }
  >();
  for (const acc of analyticAccounts) {
    analyticTotals.set(acc.id, {
      prevD: prevDebMap.get(acc.id) || 0,
      prevC: prevCredMap.get(acc.id) || 0,
      deb: periodDebMap.get(acc.id) || 0,
      cred: periodCredMap.get(acc.id) || 0,
    });
  }

  // Fallback for entries pointing to codes if custom account ids changed
  for (const entry of scopedEntries) {
    const isPrior = Boolean(options.startDate && entry.data < options.startDate);
    for (const line of entry.lines) {
      if (analyticTotals.has(line.accountId)) continue;
      const match = analyticAccounts.find((a) => a.codigo === line.accountCode);
      if (!match) continue;
      const bucket = analyticTotals.get(match.id)!;
      if (isPrior) {
        if (line.tipo === 'D') bucket.prevD = roundCurrency(bucket.prevD + line.valor);
        else bucket.prevC = roundCurrency(bucket.prevC + line.valor);
      } else {
        if (line.tipo === 'D') bucket.deb = roundCurrency(bucket.deb + line.valor);
        else bucket.cred = roundCurrency(bucket.cred + line.valor);
      }
    }
  }

  const rows: TrialBalanceRow[] = [];
  let totalDebitos = 0;
  let totalCreditos = 0;
  let totalSaldoDevedor = 0;
  let totalSaldoCredor = 0;

  for (const acc of chart) {
    // Aggregate children if synthetic
    let prevD = 0;
    let prevC = 0;
    let deb = 0;
    let cred = 0;

    if (acc.analitica) {
      const bucket = analyticTotals.get(acc.id);
      if (bucket) {
        prevD = bucket.prevD;
        prevC = bucket.prevC;
        deb = bucket.deb;
        cred = bucket.cred;
      }
    } else {
      const prefix = `${acc.codigo}.`;
      for (const child of analyticAccounts) {
        if (child.codigo === acc.codigo || child.codigo.startsWith(prefix)) {
          const bucket = analyticTotals.get(child.id);
          if (bucket) {
            prevD = roundCurrency(prevD + bucket.prevD);
            prevC = roundCurrency(prevC + bucket.prevC);
            deb = roundCurrency(deb + bucket.deb);
            cred = roundCurrency(cred + bucket.cred);
          }
        }
      }
    }

    const hasActivity = prevD !== 0 || prevC !== 0 || deb !== 0 || cred !== 0;
    if (!options.includeZeroRows && !hasActivity) continue;

    const netPrev = roundCurrency(prevD - prevC); // + is Devedor, - is Credor
    const netFinal = roundCurrency(netPrev + deb - cred);
    const saldoAnterior =
      acc.natureza === 'devedora' ? netPrev : roundCurrency(-netPrev);
    const saldoAtual =
      acc.natureza === 'devedora' ? netFinal : roundCurrency(-netFinal);

    const saldoDevedor = netFinal > 0 ? netFinal : 0;
    const saldoCredor = netFinal < 0 ? roundCurrency(-netFinal) : 0;

    if (acc.analitica) {
      totalDebitos = roundCurrency(totalDebitos + deb);
      totalCreditos = roundCurrency(totalCreditos + cred);
      totalSaldoDevedor = roundCurrency(totalSaldoDevedor + saldoDevedor);
      totalSaldoCredor = roundCurrency(totalSaldoCredor + saldoCredor);
    }

    rows.push({
      accountId: acc.id,
      codigo: acc.codigo,
      nome: acc.nome,
      grupo: acc.grupo,
      natureza: acc.natureza,
      analitica: acc.analitica,
      saldoAnterior,
      debitos: deb,
      creditos: cred,
      saldoAtual,
      saldoDevedor,
      saldoCredor,
    });
  }

  return {
    rows,
    totalDebitos,
    totalCreditos,
    totalSaldoDevedor,
    totalSaldoCredor,
    balanced:
      Math.round(totalDebitos * 100) === Math.round(totalCreditos * 100) &&
      Math.round(totalSaldoDevedor * 100) === Math.round(totalSaldoCredor * 100),
  };
};

export interface AccountingDreLine {
  label: string;
  codigo?: string;
  valor: number;
  isSubtotal?: boolean;
  isPositive?: boolean;
}

export interface AccountingDreReport {
  receitaBruta: number;
  deducoes: number;
  receitaLiquida: number;
  custos: number;
  lucroBruto: number;
  despesasOperacionais: number;
  receitasFinanceiras: number;
  resultadoAntesIr: number;
  provisaoIrCsll: number;
  lucroLiquido: number;
  lines: AccountingDreLine[];
}

export const calculateAccountingDre = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  options: { startDate?: string; endDate?: string; excludeClosingEntries?: boolean } = {},
): AccountingDreReport => {
  const shouldExcludeClosing = options.excludeClosingEntries !== false;
  const filteredEntries = shouldExcludeClosing
    ? (entries || []).filter((e) => e.origem !== 'encerramento')
    : entries || [];

  const trial = calculateTrialBalance(accounts, filteredEntries, clientId, {
    startDate: options.startDate,
    endDate: options.endDate,
    includeZeroRows: false,
  });

  const analyticRows = trial.rows.filter((r) => r.analitica);
  const netPeriod = (row: TrialBalanceRow) =>
    row.natureza === 'credora'
      ? roundCurrency(row.creditos - row.debitos)
      : roundCurrency(row.debitos - row.creditos);

  let receitaBruta = 0;
  let deducoes = 0;
  let receitasFinanceiras = 0;
  let custos = 0;
  let despesasOperacionais = 0;
  let provisaoIrCsll = 0;

  const receitaRows: Array<{ label: string; codigo: string; valor: number }> = [];
  const deducaoRows: Array<{ label: string; codigo: string; valor: number }> = [];
  const custoRows: Array<{ label: string; codigo: string; valor: number }> = [];
  const despesaRows: Array<{ label: string; codigo: string; valor: number }> = [];
  const finRecRows: Array<{ label: string; codigo: string; valor: number }> = [];
  const irRows: Array<{ label: string; codigo: string; valor: number }> = [];

  for (const row of analyticRows) {
    const periodVal = netPeriod(row);
    if (periodVal === 0) continue;

    if (row.grupo === 'receita') {
      if (row.codigo.startsWith('3.2')) {
        deducoes = roundCurrency(deducoes + periodVal);
        deducaoRows.push({ codigo: row.codigo, label: row.nome, valor: -periodVal });
      } else if (row.codigo.startsWith('3.3')) {
        receitasFinanceiras = roundCurrency(receitasFinanceiras + periodVal);
        finRecRows.push({ codigo: row.codigo, label: row.nome, valor: periodVal });
      } else {
        receitaBruta = roundCurrency(receitaBruta + periodVal);
        receitaRows.push({ codigo: row.codigo, label: row.nome, valor: periodVal });
      }
    } else if (row.grupo === 'custo') {
      custos = roundCurrency(custos + periodVal);
      custoRows.push({ codigo: row.codigo, label: row.nome, valor: -periodVal });
    } else if (row.grupo === 'despesa') {
      if (row.codigo.startsWith('5.4')) {
        provisaoIrCsll = roundCurrency(provisaoIrCsll + periodVal);
        irRows.push({ codigo: row.codigo, label: row.nome, valor: -periodVal });
      } else {
        despesasOperacionais = roundCurrency(despesasOperacionais + periodVal);
        despesaRows.push({ codigo: row.codigo, label: row.nome, valor: -periodVal });
      }
    }
  }

  const receitaLiquida = roundCurrency(receitaBruta - deducoes);
  const lucroBruto = roundCurrency(receitaLiquida - custos);
  const resultadoAntesIr = roundCurrency(lucroBruto - despesasOperacionais + receitasFinanceiras);
  const lucroLiquido = roundCurrency(resultadoAntesIr - provisaoIrCsll);

  const lines: AccountingDreLine[] = [
    { label: '1. RECEITA OPERACIONAL BRUTA', valor: receitaBruta, isSubtotal: true },
    ...receitaRows,
    { label: '2. (-) DEDUÇÕES DA RECEITA BRUTA', valor: -deducoes, isSubtotal: true },
    ...deducaoRows,
    { label: '3. (=) RECEITA OPERACIONAL LÍQUIDA', valor: receitaLiquida, isSubtotal: true },
    { label: '4. (-) CUSTOS DOS PRODUTOS / SERVIÇOS', valor: -custos, isSubtotal: true },
    ...custoRows,
    { label: '5. (=) LUCRO BRUTO', valor: lucroBruto, isSubtotal: true },
    { label: '6. (-) DESPESAS OPERACIONAIS', valor: -despesasOperacionais, isSubtotal: true },
    ...despesaRows,
    ...(receitasFinanceiras !== 0
      ? [{ label: '7. (+) RECEITAS FINANCEIRAS / OUTRAS', valor: receitasFinanceiras, isSubtotal: true }, ...finRecRows]
      : []),
    { label: '8. (=) RESULTADO ANTES DO IRPJ / CSLL', valor: resultadoAntesIr, isSubtotal: true },
    ...(provisaoIrCsll !== 0
      ? [{ label: '9. (-) PROVISÃO PARA IRPJ / CSLL', valor: -provisaoIrCsll, isSubtotal: true }, ...irRows]
      : []),
    {
      label: lucroLiquido >= 0 ? '10. (=) LUCRO LÍQUIDO DO PERÍODO' : '10. (=) PREJUÍZO LÍQUIDO DO PERÍODO',
      valor: lucroLiquido,
      isSubtotal: true,
      isPositive: lucroLiquido >= 0,
    },
  ];

  return {
    receitaBruta,
    deducoes,
    receitaLiquida,
    custos,
    lucroBruto,
    despesasOperacionais,
    receitasFinanceiras,
    resultadoAntesIr,
    provisaoIrCsll,
    lucroLiquido,
    lines,
  };
};

export interface BalanceSheetItem {
  codigo: string;
  nome: string;
  valor: number;
  analitica: boolean;
}

export interface BalanceSheetReport {
  ativoCirculante: BalanceSheetItem[];
  ativoNaoCirculante: BalanceSheetItem[];
  totalAtivo: number;
  passivoCirculante: BalanceSheetItem[];
  passivoNaoCirculante: BalanceSheetItem[];
  patrimonioLiquido: BalanceSheetItem[];
  resultadoExercicio: number;
  totalPassivoEPl: number;
  balanced: boolean;
}

export const calculateBalanceSheet = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  asOfDate?: string,
): BalanceSheetReport => {
  const trial = calculateTrialBalance(accounts, entries, clientId, {
    endDate: asOfDate,
    includeZeroRows: false,
  });

  const analytic = trial.rows.filter((r) => r.analitica);

  const ativoCirculante: BalanceSheetItem[] = [];
  const ativoNaoCirculante: BalanceSheetItem[] = [];
  const passivoCirculante: BalanceSheetItem[] = [];
  const passivoNaoCirculante: BalanceSheetItem[] = [];
  const patrimonioLiquido: BalanceSheetItem[] = [];

  let unclosedResult = 0;

  for (const row of analytic) {
    if (row.grupo === 'receita' || row.grupo === 'custo' || row.grupo === 'despesa') {
      // Unclosed net result of P&L accounts: credits increase profit, debits reduce profit.
      // After an ARE closing entry zeroes all P&L accounts into 2.3.02.01, this residual becomes 0
      // automatically with zero double-counting.
      unclosedResult = roundCurrency(unclosedResult + (row.creditos - row.debitos));
      continue;
    }
    const val = row.saldoAtual;
    if (val === 0) continue;
    const item: BalanceSheetItem = {
      codigo: row.codigo,
      nome: row.nome,
      valor: val,
      analitica: true,
    };
    if (row.grupo === 'ativo') {
      if (row.codigo.startsWith('1.2')) ativoNaoCirculante.push(item);
      else ativoCirculante.push(item);
    } else if (row.grupo === 'passivo') {
      if (row.codigo.startsWith('2.2')) passivoNaoCirculante.push(item);
      else passivoCirculante.push(item);
    } else if (row.grupo === 'pl') {
      patrimonioLiquido.push(item);
    }
  }

  const resultadoExercicio = unclosedResult;
  if (resultadoExercicio !== 0) {
    patrimonioLiquido.push({
      codigo: '2.3.99.01',
      nome:
        resultadoExercicio >= 0
          ? 'Resultado Líquido do Exercício (Lucro)'
          : 'Resultado Líquido do Exercício (Prejuízo)',
      valor: resultadoExercicio,
      analitica: true,
    });
  }

  const totalAtivo = roundCurrency(
    ativoCirculante.reduce((a, b) => a + b.valor, 0) +
      ativoNaoCirculante.reduce((a, b) => a + b.valor, 0),
  );
  const totalPassivoEPl = roundCurrency(
    passivoCirculante.reduce((a, b) => a + b.valor, 0) +
      passivoNaoCirculante.reduce((a, b) => a + b.valor, 0) +
      patrimonioLiquido.reduce((a, b) => a + b.valor, 0),
  );

  return {
    ativoCirculante,
    ativoNaoCirculante,
    totalAtivo,
    passivoCirculante,
    passivoNaoCirculante,
    patrimonioLiquido,
    resultadoExercicio,
    totalPassivoEPl,
    balanced: Math.round(totalAtivo * 100) === Math.round(totalPassivoEPl * 100),
  };
};

export const createSeededJournalEntries = (clientId = 'modelo-c1'): JournalEntry[] => {
  const now = new Date(`${todayIso()}T12:00:00`);
  const y = now.getFullYear();
  const m = now.getMonth();
  const dayIso = (d: number) => iso(new Date(y, m, Math.min(28, d), 12));

  return [
    {
      id: 'modelo-je-1',
      cli: clientId,
      data: dayIso(1),
      numero: '0001',
      historico: 'Balanço de Abertura — Integralização inicial de Capital Social em conta corrente',
      documentoRef: 'ABERTURA-01',
      origem: 'abertura',
      criadoEm: dayIso(1),
      modelo: true,
      lines: [
        {
          id: uid(),
          accountId: 'acc-1.1.01.02',
          accountCode: '1.1.01.02',
          accountName: 'Bancos Conta Movimento',
          tipo: 'D',
          valor: 50000,
        },
        {
          id: uid(),
          accountId: 'acc-2.3.01.01',
          accountCode: '2.3.01.01',
          accountName: 'Capital Social Integralizado',
          tipo: 'C',
          valor: 50000,
        },
      ],
    },
    {
      id: 'modelo-je-2',
      cli: clientId,
      data: dayIso(5),
      numero: '0002',
      historico: 'Receita de prestação de serviços conforme NFS-e 1042',
      documentoRef: 'NFSe-1042',
      origem: 'fiscal',
      criadoEm: dayIso(5),
      modelo: true,
      lines: [
        {
          id: uid(),
          accountId: 'acc-1.1.01.02',
          accountCode: '1.1.01.02',
          accountName: 'Bancos Conta Movimento',
          tipo: 'D',
          valor: 18500,
        },
        {
          id: uid(),
          accountId: 'acc-3.1.01.01',
          accountCode: '3.1.01.01',
          accountName: 'Receita de Prestação de Serviços',
          tipo: 'C',
          valor: 18500,
        },
      ],
    },
    {
      id: 'modelo-je-3',
      cli: clientId,
      data: dayIso(10),
      numero: '0003',
      historico: 'Provisão de Simples Nacional (DAS) sobre faturamento do mês',
      documentoRef: 'PGDAS-MÊS',
      origem: 'fiscal',
      criadoEm: dayIso(10),
      modelo: true,
      lines: [
        {
          id: uid(),
          accountId: 'acc-3.2.01.01',
          accountCode: '3.2.01.01',
          accountName: '(-) Simples Nacional / DAS sobre Faturamento',
          tipo: 'D',
          valor: 1110,
        },
        {
          id: uid(),
          accountId: 'acc-2.1.03.01',
          accountCode: '2.1.03.01',
          accountName: 'Simples Nacional (DAS) a Recolher',
          tipo: 'C',
          valor: 1110,
        },
      ],
    },
    {
      id: 'modelo-je-4',
      cli: clientId,
      data: dayIso(12),
      numero: '0004',
      historico: 'Pagamento de aluguel e energia elétrica da sede operacional',
      documentoRef: 'BOL-9012',
      origem: 'manual',
      criadoEm: dayIso(12),
      modelo: true,
      lines: [
        {
          id: uid(),
          accountId: 'acc-5.2.01.01',
          accountCode: '5.2.01.01',
          accountName: 'Aluguel, Condomínio e IPTU',
          tipo: 'D',
          valor: 2400,
        },
        {
          id: uid(),
          accountId: 'acc-5.2.01.02',
          accountCode: '5.2.01.02',
          accountName: 'Energia, Água, Internet e Telefonia',
          tipo: 'D',
          valor: 680,
        },
        {
          id: uid(),
          accountId: 'acc-1.1.01.02',
          accountCode: '1.1.01.02',
          accountName: 'Bancos Conta Movimento',
          tipo: 'C',
          valor: 3080,
        },
      ],
    },
  ];
};

// =============================================================================
// Balanço de Abertura (Opening Balance Sheet)
// =============================================================================

export interface OpeningBalanceSheetReport extends BalanceSheetReport {
  hasExplicitOpening: boolean;
  openingDate?: string;
  openingEntryIds: string[];
}

export const calculateOpeningBalanceSheet = (
  accounts: ChartAccount[] | undefined,
  entries: JournalEntry[],
  clientId: string,
  asOfDate?: string,
): OpeningBalanceSheetReport => {
  const openingEntries = (entries || []).filter(
    (e) =>
      e.cli === clientId &&
      e.origem === 'abertura' &&
      (!asOfDate || e.data <= asOfDate),
  );

  const report = calculateBalanceSheet(accounts, openingEntries, clientId, asOfDate);
  const dates = openingEntries.map((e) => e.data).filter(Boolean).sort();

  return {
    ...report,
    hasExplicitOpening: openingEntries.length > 0,
    openingDate: dates[0],
    openingEntryIds: openingEntries.map((e) => e.id),
  };
};

export interface OpeningBalanceDraftItem {
  accountId: string;
  valor: number;
}

export const buildOpeningBalanceJournalEntry = (params: {
  clientId: string;
  data: string;
  balances: OpeningBalanceDraftItem[];
  chartAccounts: ChartAccount[];
  autoBalanceAccountId?: string;
  existingEntryId?: string;
  numero?: string;
  historico?: string;
  documentoRef?: string;
}): {
  entry: JournalEntry | null;
  totalAtivo: number;
  totalPassivoEPl: number;
  autoBalancedAmount: number;
  error?: string;
} => {
  const analytic = params.chartAccounts.filter((a) => a.analitica);
  const byId = new Map(analytic.map((a) => [a.id, a]));

  const lineMap = new Map<
    string,
    { account: ChartAccount; tipo: 'D' | 'C'; valor: number }
  >();

  let totalAtivo = 0;
  let totalPassivoEPl = 0;

  for (const item of params.balances) {
    const val = roundCurrency(item.valor);
    if (val <= 0) continue;
    const acc = byId.get(item.accountId);
    if (!acc) continue;
    if (acc.grupo === 'ativo') {
      totalAtivo = roundCurrency(totalAtivo + val);
      const prev = lineMap.get(acc.id);
      lineMap.set(acc.id, {
        account: acc,
        tipo: 'D',
        valor: roundCurrency((prev?.valor || 0) + val),
      });
    } else if (acc.grupo === 'passivo' || acc.grupo === 'pl') {
      totalPassivoEPl = roundCurrency(totalPassivoEPl + val);
      const prev = lineMap.get(acc.id);
      lineMap.set(acc.id, {
        account: acc,
        tipo: 'C',
        valor: roundCurrency((prev?.valor || 0) + val),
      });
    }
  }

  if (lineMap.size === 0) {
    return {
      entry: null,
      totalAtivo: 0,
      totalPassivoEPl: 0,
      autoBalancedAmount: 0,
      error: 'Informe ao menos um saldo inicial maior que zero para o Balanço de Abertura.',
    };
  }

  const diff = roundCurrency(totalAtivo - totalPassivoEPl);
  let autoBalancedAmount = 0;

  if (Math.abs(diff) > 0.001) {
    const fallbackContra =
      (params.autoBalanceAccountId ? byId.get(params.autoBalanceAccountId) : undefined) ||
      analytic.find((a) => a.codigo === '2.3.01.01') ||
      analytic.find((a) => a.codigo === '2.3.02.01') ||
      analytic.find((a) => a.grupo === 'pl');

    if (!fallbackContra) {
      return {
        entry: null,
        totalAtivo,
        totalPassivoEPl,
        autoBalancedAmount: 0,
        error: 'Não há conta de Patrimônio Líquido configurada para equilibrar o Balanço de Abertura.',
      };
    }

    autoBalancedAmount = Math.abs(diff);
    const existing = lineMap.get(fallbackContra.id);

    if (diff > 0) {
      // Ativo > Passivo + PL -> Credit PL to balance
      if (existing && existing.tipo === 'C') {
        existing.valor = roundCurrency(existing.valor + diff);
      } else {
        lineMap.set(fallbackContra.id, {
          account: fallbackContra,
          tipo: 'C',
          valor: diff,
        });
      }
      totalPassivoEPl = roundCurrency(totalPassivoEPl + diff);
    } else {
      // Passivo + PL > Ativo -> Debit PL (Prejuízos Acumulados / Ajuste de Abertura) or Bancos
      const absDiff = Math.abs(diff);
      const debitContra =
        analytic.find((a) => a.codigo === '2.3.02.01') || fallbackContra;
      const existingDeb = lineMap.get(debitContra.id);
      if (existingDeb && existingDeb.tipo === 'C' && existingDeb.valor > absDiff) {
        existingDeb.valor = roundCurrency(existingDeb.valor - absDiff);
        totalPassivoEPl = roundCurrency(totalPassivoEPl - absDiff);
      } else {
        lineMap.set(`${debitContra.id}__deb`, {
          account: debitContra,
          tipo: 'D',
          valor: absDiff,
        });
        totalAtivo = roundCurrency(totalAtivo + absDiff);
      }
    }
  }

  const lines: JournalEntryLine[] = Array.from(lineMap.values())
    .filter((l) => l.valor > 0)
    .map((l) => ({
      id: uid(),
      accountId: l.account.id,
      accountCode: l.account.codigo,
      accountName: l.account.nome,
      tipo: l.tipo,
      valor: l.valor,
    }));

  const validation = validateJournalEntryLines(lines);
  if (!validation.valid) {
    return {
      entry: null,
      totalAtivo,
      totalPassivoEPl,
      autoBalancedAmount,
      error: validation.errors[0] || 'Balanço de Abertura desequilibrado.',
    };
  }

  return {
    entry: {
      id: params.existingEntryId || uid(),
      cli: params.clientId,
      data: params.data || todayIso(),
      numero: params.numero || '0001',
      historico:
        (params.historico || '').trim() ||
        `Balanço de Abertura — Saldos iniciais em ${formatDate(params.data || todayIso())}`,
      documentoRef: (params.documentoRef || '').trim() || 'BAL-ABERTURA',
      origem: 'abertura',
      lines,
      criadoEm: todayIso(),
    },
    totalAtivo: validation.totalDebitos,
    totalPassivoEPl: validation.totalCreditos,
    autoBalancedAmount,
  };
};

// =============================================================================
// Lançamentos Automáticos Dinâmicos (Escrituração, Fiscal, Financeiro, Folha)
// =============================================================================

export interface AutomaticJournalSyncSummary {
  bookkeeping: number;
  fiscal: number;
  finance: number;
  payroll: number;
  total: number;
}

const pickAccountByCode = (
  analytic: ChartAccount[],
  preferredCode: string,
  fallbackGroup: AccountGroup,
): ChartAccount | undefined =>
  analytic.find((a) => a.codigo === preferredCode) ||
  analytic.find((a) => a.grupo === fallbackGroup) ||
  analytic[0];

const classifyExpenseCode = (text: string): string => {
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/aluguel|condomin|iptu|imovel/.test(norm)) return '5.2.01.01';
  if (/energia|luz|agua|internet|telefon|vivo|claro|tim/.test(norm)) return '5.2.01.02';
  if (/honorar|contab|advog|consultor|terceir/.test(norm)) return '5.2.01.03';
  if (/salari|folha|pro-?labore|ferias|13/.test(norm)) return '5.1.01.01';
  if (/inss|fgts|encargo/.test(norm)) return '5.1.01.02';
  if (/das|simples|imposto|tributo|iss|icms|pis|cofins|darf/.test(norm)) return '3.2.01.01';
  if (/fornecedor|mercador|estoque|insumo|compra/.test(norm)) return '4.1.01.01';
  if (/tarifa|banco|juro|multa|iof/.test(norm)) return '5.3.01.01';
  return '5.2.01.04';
};

export const buildAutomaticJournalEntriesForClient = (
  state: AppState,
  clientId: string,
  options: { referenceMonth?: string } = {},
): { entries: JournalEntry[]; summary: AutomaticJournalSyncSummary } => {
  const client = state.c.find((c) => c.id === clientId);
  if (!client) {
    return {
      entries: [],
      summary: { bookkeeping: 0, fiscal: 0, finance: 0, payroll: 0, total: 0 },
    };
  }

  const chart = getEffectiveChartAccounts(state.chartAccounts, clientId);
  const analytic = chart.filter((a) => a.analitica);
  if (analytic.length < 2) {
    return {
      entries: [],
      summary: { bookkeeping: 0, fiscal: 0, finance: 0, payroll: 0, total: 0 },
    };
  }

  const existingEntries = (state.journalEntries || []).filter((e) => e.cli === clientId);
  const existingAutoKeys = new Set<string>(
    existingEntries.map((e) => e.autoSourceKey).filter((k): k is string => Boolean(k)),
  );
  const existingDocRefs = new Set<string>(
    existingEntries
      .map((e) => (e.documentoRef || '').trim().toUpperCase())
      .filter(Boolean),
  );

  let seq = existingEntries.length;
  const nextNumber = () => {
    seq += 1;
    return String(seq).padStart(4, '0');
  };

  const today = todayIso();
  const refMonth = options.referenceMonth || today.slice(0, 7);
  const created: JournalEntry[] = [];
  const summary: AutomaticJournalSyncSummary = {
    bookkeeping: 0,
    fiscal: 0,
    finance: 0,
    payroll: 0,
    total: 0,
  };

  const bankAcc = pickAccountByCode(analytic, '1.1.01.02', 'ativo')!;
  const clientsRecAcc = pickAccountByCode(analytic, '1.1.02.01', 'ativo')!;
  const suppliersPayAcc = pickAccountByCode(analytic, '2.1.01.01', 'passivo')!;
  const taxPayAcc = pickAccountByCode(analytic, '2.1.03.02', 'passivo')!;
  const taxDedAcc = pickAccountByCode(analytic, '3.2.01.02', 'receita')!;

  const makeLine = (acc: ChartAccount, tipo: 'D' | 'C', valor: number): JournalEntryLine => ({
    id: uid(),
    accountId: acc.id,
    accountCode: acc.codigo,
    accountName: acc.nome,
    tipo,
    valor: roundCurrency(valor),
  });

  // 1. Escrituração Diária (bookkeepingEntries)
  for (const bk of state.bookkeepingEntries || []) {
    if (bk.cli !== clientId || !(Number(bk.valor) > 0)) continue;
    const key = `bk:${bk.id}`;
    const bkDocRef = (bk.documentoRef || '').trim().toUpperCase();
    if (existingAutoKeys.has(key) || (bkDocRef && existingDocRefs.has(bkDocRef))) continue;
    const val = roundCurrency(bk.valor);
    const descText = `${bk.categoria || ''} ${bk.descricao || ''}`;
    const isInflow = bk.tipo === 'entrada';
    const counterCode = isInflow
      ? /venda|mercador|produto|loja/.test(descText.toLowerCase())
        ? '3.1.01.02'
        : '3.1.01.01'
      : classifyExpenseCode(descText);
    const counterAcc = pickAccountByCode(
      analytic,
      counterCode,
      isInflow ? 'receita' : 'despesa',
    )!;

    const lines = isInflow
      ? [makeLine(bankAcc, 'D', val), makeLine(counterAcc, 'C', val)]
      : [makeLine(counterAcc, 'D', val), makeLine(bankAcc, 'C', val)];

    if (validateJournalEntryLines(lines).valid) {
      existingAutoKeys.add(key);
      if (bkDocRef) existingDocRefs.add(bkDocRef);
      summary.bookkeeping += 1;
      created.push({
        id: uid(),
        cli: clientId,
        data: bk.data || today,
        numero: nextNumber(),
        historico: `Escrituração: ${bk.descricao || bk.categoria}`,
        documentoRef: bk.documentoRef || `ESC-${bk.id.slice(-4).toUpperCase()}`,
        origem: 'escrituracao',
        autoSourceKey: key,
        lines,
        criadoEm: today,
      });
    }
  }

  // 2. Notas Fiscais XML (fiscalInvoices)
  for (const inv of state.fiscalInvoices || []) {
    if (inv.cli !== clientId || !(Number(inv.valorTotal) > 0)) continue;
    const key = `fis:${inv.id}`;
    const docRef = `${inv.modeloXml}-${inv.numero}`.toUpperCase();
    if (existingAutoKeys.has(key) || existingDocRefs.has(docRef)) continue;

    const val = roundCurrency(inv.valorTotal);
    const taxes = roundCurrency(
      (Number(inv.vICMS) || 0) +
        (Number(inv.vISS) || 0) +
        (Number(inv.vPIS) || 0) +
        (Number(inv.vCOFINS) || 0),
    );

    const lines: JournalEntryLine[] = [];
    if (inv.direcao === 'saida') {
      const revAcc = pickAccountByCode(
        analytic,
        inv.modeloXml === 'NFe' ? '3.1.01.02' : '3.1.01.01',
        'receita',
      )!;
      lines.push(makeLine(clientsRecAcc, 'D', val), makeLine(revAcc, 'C', val));
      if (taxes > 0 && taxes < val) {
        lines.push(makeLine(taxDedAcc, 'D', taxes), makeLine(taxPayAcc, 'C', taxes));
      }
    } else {
      const costAcc = pickAccountByCode(
        analytic,
        inv.modeloXml === 'NFe' ? '4.1.01.01' : '5.2.01.03',
        inv.modeloXml === 'NFe' ? 'custo' : 'despesa',
      )!;
      lines.push(makeLine(costAcc, 'D', val), makeLine(suppliersPayAcc, 'C', val));
    }

    if (validateJournalEntryLines(lines).valid) {
      existingAutoKeys.add(key);
      existingDocRefs.add(docRef);
      summary.fiscal += 1;
      created.push({
        id: uid(),
        cli: clientId,
        data: inv.dataEmissao || today,
        numero: nextNumber(),
        historico: `${inv.modeloXml} nº ${inv.numero} (${inv.direcao === 'saida' ? 'Saída' : 'Entrada'}) — ${
          inv.direcao === 'saida' ? inv.destinatarioNome : inv.emitenteNome
        }`,
        documentoRef: `${inv.modeloXml}-${inv.numero}`,
        origem: 'fiscal',
        autoSourceKey: key,
        lines,
        criadoEm: today,
      });
    }
  }

  // 3. Financeiro Liquidado (state.l) — strictly isolated per owning company (`ownerCompanyId`)
  const selfOffice = isSelfOfficeClient(client);
  for (const item of state.l || []) {
    if (!item.pago || !(Number(item.valor) > 0)) continue;
    const ownedByOffice = isLedgerEntryOwnedByOffice(item, state.c || []);
    const ownedByThisClient = isLedgerEntryOwnedByCompany(item, state.c || [], clientId);
    const isApexFeeBilledToThisClient =
      !selfOffice && item.tipo === 'r' && ownedByOffice && item.cli === clientId;

    const appliesToClient = selfOffice
      ? ownedByOffice && !isIntercompanyEntry(item, state.c || [])
      : ownedByThisClient || isApexFeeBilledToThisClient;
    if (!appliesToClient) continue;

    const key = `fin:${clientId}:${item.id}`;
    const finDocRef = (item.rnum || '').trim().toUpperCase();
    if (existingAutoKeys.has(key) || (finDocRef && existingDocRefs.has(finDocRef))) continue;

    const val = roundCurrency(item.valor);
    let lines: JournalEntryLine[];
    let hist: string;

    if (selfOffice || ownedByThisClient) {
      if (item.tipo === 'r') {
        const revAcc = pickAccountByCode(analytic, '3.1.01.01', 'receita')!;
        lines = [makeLine(bankAcc, 'D', val), makeLine(revAcc, 'C', val)];
        hist = `Recebimento financeiro: ${item.desc}`;
      } else {
        const expCode = classifyExpenseCode(`${item.forn || ''} ${item.desc || ''}`);
        const expAcc = pickAccountByCode(analytic, expCode, 'despesa')!;
        lines = [makeLine(expAcc, 'D', val), makeLine(bankAcc, 'C', val)];
        hist = `Pagamento financeiro: ${item.desc}${item.forn ? ` (${item.forn})` : ''}`;
      }
    } else {
      const feeAcc = pickAccountByCode(analytic, '5.2.01.03', 'despesa')!;
      lines = [makeLine(feeAcc, 'D', val), makeLine(bankAcc, 'C', val)];
      hist = `Honorários contábeis pagos — ${item.desc}`;
    }

    if (validateJournalEntryLines(lines).valid) {
      existingAutoKeys.add(key);
      if (finDocRef) existingDocRefs.add(finDocRef);
      summary.finance += 1;
      created.push({
        id: uid(),
        cli: clientId,
        data: item.pago || item.venc || today,
        numero: nextNumber(),
        historico: hist,
        documentoRef: item.rnum || `FIN-${item.id.slice(-4).toUpperCase()}`,
        origem: 'financeiro',
        autoSourceKey: key,
        lines,
        criadoEm: today,
      });
    }
  }

  // 4. Folha de Pagamento / Departamento Pessoal (hrEmployees ativos)
  const activeEmps = (state.hrEmployees || []).filter(
    (emp) => emp.cli === clientId && emp.status === 'ativo' && Number(emp.salario) > 0,
  );
  if (activeEmps.length > 0) {
    const payrollKey = `hr-folha:${clientId}:${refMonth}`;
    if (!existingAutoKeys.has(payrollKey)) {
      const totalSal = roundCurrency(
        activeEmps.reduce((acc, emp) => acc + (Number(emp.salario) || 0), 0),
      );
      const fgts = roundCurrency(totalSal * 0.08);
      const salExpAcc = pickAccountByCode(analytic, '5.1.01.01', 'despesa')!;
      const salPayAcc = pickAccountByCode(analytic, '2.1.02.01', 'passivo')!;
      const encExpAcc = pickAccountByCode(analytic, '5.1.01.02', 'despesa')!;
      const fgtsPayAcc = pickAccountByCode(analytic, '2.1.02.03', 'passivo')!;

      const lines = [
        makeLine(salExpAcc, 'D', totalSal),
        makeLine(salPayAcc, 'C', totalSal),
        ...(fgts > 0 ? [makeLine(encExpAcc, 'D', fgts), makeLine(fgtsPayAcc, 'C', fgts)] : []),
      ];

      if (validateJournalEntryLines(lines).valid) {
        existingAutoKeys.add(payrollKey);
        summary.payroll += 1;
        created.push({
          id: uid(),
          cli: clientId,
          data: `${refMonth}-28`,
          numero: nextNumber(),
          historico: `Provisão de Folha de Pagamento e FGTS (${refMonth}) — ${activeEmps.length} colaborador(es)`,
          documentoRef: `FOLHA-${refMonth}`,
          origem: 'folha',
          autoSourceKey: payrollKey,
          lines,
          criadoEm: today,
        });
      }
    }
  }

  summary.total = created.length;
  return { entries: created, summary };
};

// =============================================================================
// Termos de Abertura e Encerramento do Balanço (NBC ITG 2000 / Código Civil)
// =============================================================================

export const JUNTA_COMERCIAL_BY_UF: Record<string, string> = {
  AC: 'Junta Comercial do Estado do Acre (JUCEAC)',
  AL: 'Junta Comercial do Estado de Alagoas (JUCEAL)',
  AP: 'Junta Comercial do Estado do Amapá (JUCAP)',
  AM: 'Junta Comercial do Estado do Amazonas (JUCEA)',
  BA: 'Junta Comercial do Estado da Bahia (JUCEB)',
  CE: 'Junta Comercial do Estado do Ceará (JUCEC)',
  DF: 'Junta Comercial, Industrial e Serviços do Distrito Federal (JUCIS-DF)',
  ES: 'Junta Comercial do Estado do Espírito Santo (JUCEES)',
  GO: 'Junta Comercial do Estado de Goiás (JUCEG)',
  MA: 'Junta Comercial do Estado do Maranhão (JUCEMA)',
  MT: 'Junta Comercial do Estado de Mato Grosso (JUCEMAT)',
  MS: 'Junta Comercial do Estado de Mato Grosso do Sul (JUCEMS)',
  MG: 'Junta Comercial do Estado de Minas Gerais (JUCEMG)',
  PA: 'Junta Comercial do Estado do Pará (JUCEPA)',
  PB: 'Junta Comercial do Estado da Paraíba (JUCEP)',
  PR: 'Junta Comercial do Paraná (JUCEPAR)',
  PE: 'Junta Comercial de Pernambuco (JUCEPE)',
  PI: 'Junta Comercial do Estado do Piauí (JUCEPI)',
  RJ: 'Junta Comercial do Estado do Rio de Janeiro (JUCERJA)',
  RN: 'Junta Comercial do Estado do Rio Grande do Norte (JUCERN)',
  RS: 'Junta Comercial, Industrial e Serviços do Rio Grande do Sul (JUCISRS)',
  RO: 'Junta Comercial do Estado de Rondônia (JUCER)',
  RR: 'Junta Comercial do Estado de Roraima (JUCERR)',
  SC: 'Junta Comercial do Estado de Santa Catarina (JUCESC)',
  SP: 'Junta Comercial do Estado de São Paulo (JUCESP)',
  SE: 'Junta Comercial do Estado de Sergipe (JUCESE)',
  TO: 'Junta Comercial do Estado do Tocantins (JUCETINS)',
};

const formatClientFullAddress = (client: Client): string => {
  const addr = client.enderecoDetalhado;
  const parts = addr
    ? [
        addr.logradouro,
        addr.numero ? `nº ${addr.numero}` : '',
        addr.complemento,
        addr.bairro,
        addr.cidade && addr.uf ? `${addr.cidade}/${addr.uf}` : addr.cidade || '',
        addr.cep ? `CEP ${addr.cep}` : '',
      ].filter(Boolean)
    : [];
  if (parts.length > 0) return parts.join(', ');
  return client.end || 'Endereço conforme contrato social';
};

export const generateOpeningTermText = (
  terms: Omit<BalanceBookTerms, 'textoAbertura' | 'textoEncerramento'>,
  client: Client,
  totalPages?: number,
): string => {
  const pages = Math.max(1, Number(totalPages ?? terms.totalFolhas ?? 4));
  const addr = formatClientFullAddress(client);
  const nireInfo = terms.nire ? `, inscrita na ${terms.juntaComercial} sob o NIRE nº ${terms.nire}` : '';
  return (
    `Contém o presente ${terms.tituloLivro} nº ${terms.livroNumero}, com ${pages} folha(s) numerada(s) eletronicamente de 1 a ${pages}, ` +
    `destinado ao registro contábil e demonstrações patrimoniais da empresa ${client.nome}, ` +
    `inscrita no CNPJ/CPF sob o nº ${client.doc || 'a informar'}${nireInfo}, com sede em ${addr}, ` +
    `compreendendo o exercício social de ${formatDate(terms.exercicioInicio)} a ${formatDate(terms.exercicioFim)}, ` +
    `escriturado de acordo com as Normas Brasileiras de Contabilidade (NBC ITG 2000) e legislação societária vigente.`
  );
};

export const generateClosingTermText = (
  terms: Omit<BalanceBookTerms, 'textoAbertura' | 'textoEncerramento'>,
  client: Client,
  totalPages?: number,
): string => {
  const pages = Math.max(1, Number(totalPages ?? terms.totalFolhas ?? 4));
  const addr = formatClientFullAddress(client);
  const nireInfo = terms.nire ? `, arquivada na ${terms.juntaComercial} sob o NIRE nº ${terms.nire}` : '';
  return (
    `Encerra-se na presente folha o ${terms.tituloLivro} nº ${terms.livroNumero}, contendo ${pages} folha(s) numerada(s) seguidamente de 1 a ${pages}, ` +
    `pertencente à empresa ${client.nome}, inscrita no CNPJ/CPF sob o nº ${client.doc || 'a informar'}${nireInfo}, ` +
    `estabelecida em ${addr}, relativo ao período de ${formatDate(terms.exercicioInicio)} a ${formatDate(terms.exercicioFim)}. ` +
    `Declaramos sob as penas da lei que as demonstrações contábeis aqui transcritas refletem com fidedignidade a posição patrimonial e financeira da entidade.`
  );
};

export const buildDefaultBalanceBookTerms = (
  client: Client,
  provider: ProviderConfig,
  accountant?: ResolvedDocumentAccountant,
  options: {
    bookType?: 'balanco' | 'balanco_abertura';
    startDate?: string;
    endDate?: string;
    totalFolhas?: number;
  } = {},
): BalanceBookTerms => {
  const today = todayIso();
  const year = today.slice(0, 4);
  const addr = client.enderecoDetalhado;
  const uf = (addr?.uf || '').trim().toUpperCase();
  const cidade =
    (addr?.cidade && addr?.uf
      ? `${addr.cidade} - ${addr.uf}`
      : addr?.cidade) ||
    provider.cidade ||
    'São Paulo - SP';

  const base: Omit<BalanceBookTerms, 'textoAbertura' | 'textoEncerramento'> = {
    livroNumero: '001',
    tituloLivro:
      options.bookType === 'balanco_abertura'
        ? 'Livro Diário — Balanço de Abertura'
        : 'Livro Diário Geral — Balanço Patrimonial',
    nire: '',
    juntaComercial: JUNTA_COMERCIAL_BY_UF[uf] || 'Junta Comercial Competente',
    exercicioInicio: options.startDate || `${year}-01-01`,
    exercicioFim: options.endDate || `${year}-12-31`,
    cidade,
    dataEmissao: today,
    socioNome: client.nome,
    socioCpf: '',
    socioCargo: 'Sócio Administrador / Representante Legal',
    contadorNome: accountant?.nome || provider.contador || 'Contador Responsável',
    contadorCrc: accountant?.crc || '',
    contadorCpf: accountant?.cpf || provider.cpf || '',
    totalFolhas: options.totalFolhas || 4,
  };

  return {
    ...base,
    textoAbertura: generateOpeningTermText(base, client, base.totalFolhas),
    textoEncerramento: generateClosingTermText(base, client, base.totalFolhas),
  };
};

