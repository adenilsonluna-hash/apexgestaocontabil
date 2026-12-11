import {
  AppState,
  BookkeepingEntry,
  Client,
  Contract,
  LedgerEntry,
  TaxRegime,
} from '../types/apex';
import {
  AccountingDreReport,
  BalanceSheetReport,
  buildAutomaticJournalEntriesForClient,
  calculateAccountingDre,
  calculateBalanceSheet,
} from './accounting';
import {
  CONTRACT_STATUS_META,
  getPrimaryClientContract,
  resolveContractEffectiveStatus,
  resolveContractPlanDisplay,
} from './clientContractsEngine';
import {
  daysBetween,
  getClientInfo,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  roundCurrency,
} from './finance';
import { lastMonths, monthLabel } from './format';
import { buildRecurringTaskAlerts, getTaskCycleKey } from './recurringTasks';
import { TAX_REGIME_SHORT_LABELS } from './regimeObligations';
import { findSelfOfficeClient, isSelfOfficeClient } from './selfOfficeClient';
import { isIntercompanyEntry } from './intercompany';
import { isLedgerEntryOwnedByCompany, isLedgerEntryOwnedByOffice } from './companyScope';
import { SYNCED_PAYABLE_BK_PREFIX, SYNCED_RECEIVABLE_BK_PREFIX } from './receivablesSync';
import { buildDashboardTaxAlerts, DEFAULT_TAX_TOLERANCE_DAYS } from './taxReminders';

export interface UnifiedFinancialBreakdown {
  /** Honorários contábeis faturados na competência atual (contratos + categoria honorários) */
  honorariosCompetencia: number;
  /** Outras receitas operacionais/avulsas faturadas na competência atual */
  outrasReceitasCompetencia: number;
  /** Faturamento real total na competência atual (Honorários + Outras Receitas + Livro Caixa não duplicado) */
  faturamentoRealMes: number;
  /** Honorários efetivamente recebidos no mês */
  honorariosRecebidosMes: number;
  /** Outras receitas efetivamente recebidas no mês (inclui Livro Caixa não duplicado) */
  outrasReceitasRecebidasMes: number;
  /** Total de valores efetivamente recebidos no mês (sem duplicação) */
  valoresRecebidosMes: number;
  /** Percentual recebido sobre o faturamento real do mês (0-100) */
  recebidoPct: number;
  /** Despesas da competência atual (Contas a Pagar + Livro Caixa não duplicado) */
  despesasCompetenciaMes: number;
  /** Despesas efetivamente pagas no mês (sem duplicação) */
  despesasPagasMes: number;
  /** Resultado financeiro em regime de caixa (Recebidos - Pagos) */
  resultadoFinanceiroCaixa: number;
  /** Resultado financeiro em regime de competência (Faturamento - Despesas Competência) */
  resultadoFinanceiroCompetencia: number;
  /** Margem financeira em % sobre recebimentos (ou sobre competência se sem baixa no mês) */
  margemFinanceiraPct: number;
  /** Total a receber em aberto (carteira de recebíveis) */
  totalAReceberAberto: number;
  /** Total a pagar em aberto */
  totalAPagarAberto: number;
  /** Total inadimplente (títulos a receber vencidos antes de hoje) */
  inadimplenciaTotal: number;
  /** Quantidade de títulos vencidos a receber */
  inadimplenciaTitulosCount: number;
  /** Taxa de inadimplência % = vencido / (recebido no mês + a receber em aberto) */
  inadimplenciaTaxaPct: number;
  /** Quantidade de clientes externos com títulos em atraso */
  clientesInadimplentesCount: number;
  /** Quantidade de lançamentos do Livro Caixa da APEX conciliados com o Financeiro (evitando dupla contagem) */
  deduplicatedBookkeepingCount: number;
  /** Receitas extras lançadas apenas no Livro Caixa da APEX (ainda não espelhadas em state.l) */
  extraBookkeepingInflowsMes: number;
  /** Despesas extras lançadas apenas no Livro Caixa da APEX (ainda não espelhadas em state.l) */
  extraBookkeepingOutflowsMes: number;
  /** Receita Recorrente Mensal (MRR) somente de contratos ativos de clientes externos */
  mrrAtivo: number;
  /** Quantidade de contratos ativos (excluindo suspensos/cancelados/vencidos) */
  activeContractsCount: number;
}

export interface ApexIntegratedAccountingSnapshot {
  selfClient: Client | null;
  /** DRE contábil oficial (somente partidas já lançadas em journalEntries da APEX) */
  dreEscriturada: AccountingDreReport;
  /** DRE integrada em tempo real (partidas escrituradas + itens ainda não sincronizados do Financeiro/Livro Caixa/Fiscal sem duplicação) */
  dreIntegrada: AccountingDreReport;
  /** Balanço Patrimonial da APEX (escriturado + itens integrados sem duplicação) */
  balancoIntegrado: BalanceSheetReport;
  /** Quantidade de partidas contábeis já escrituradas na APEX */
  journalEntriesCount: number;
  /** Quantidade de lançamentos ainda pendentes de integração automática para partidas dobradas */
  pendingAutoSyncCount: number;
  /** Lançamentos do Livro Caixa da APEX */
  bookkeepingCount: number;
  /** Volume e quantidade de notas fiscais (XML) da APEX */
  fiscalInvoicesCount: number;
  fiscalSaidaTotal: number;
  fiscalEntradaTotal: number;
  /** Colaboradores ativos e folha mensal própria da APEX */
  employeesActiveCount: number;
  monthlyPayrollTotal: number;
  /** Documentos e guias vinculados ao cadastro da APEX */
  docsCount: number;
  pendingGuidesCount: number;
}

export interface PortfolioGrowthMonthPoint {
  month: string;
  label: string;
  newClients: number;
  cumulativeClients: number;
}

export interface PortfolioHealthSnapshot {
  totalExternalClients: number;
  activeExternalClients: number;
  onboardingExternalClients: number;
  inactiveExternalClients: number;
  onTimeExternalClients: number;
  overdueExternalClients: number;
  adimplenciaPct: number;
  newClientsCurrentMonth: number;
  growthPctVsPrevMonth: number | null;
  growthSeries: PortfolioGrowthMonthPoint[];
  regimeBreakdown: Array<{
    regime: TaxRegime;
    label: string;
    count: number;
    pct: number;
  }>;
  topOverdueClients: Array<{
    clientId: string;
    clientName: string;
    amount: number;
    count: number;
    maxDays: number;
  }>;
}

export interface ProductivityAndPendenciesSnapshot {
  /** Percentual médio consolidado de produtividade operacional (0..100) */
  overallProductivityPct: number;
  checklistTotal: number;
  checklistDone: number;
  checklistPct: number;
  recurringTotal: number;
  recurringDone: number;
  recurringPending: number;
  recurringPct: number;
  conferencesTotal: number;
  conferencesDone: number;
  conferencesPct: number;
  /** Pendências operacionais categorizadas */
  pendencies: {
    impostos: number;
    rotinas: number;
    vencimentos: number;
    pessoal: number;
    documentos: number;
    portalAcessos: number;
    suporte: number;
    total: number;
  };
}

export interface ApexCommandCenterMetrics {
  currentMonth: string;
  currentMonthLabel: string;
  financial: UnifiedFinancialBreakdown;
  accounting: ApexIntegratedAccountingSnapshot;
  portfolio: PortfolioHealthSnapshot;
  operations: ProductivityAndPendenciesSnapshot;
}

export interface IndividualClientDashboardData {
  client: Client;
  isSelfOffice: boolean;
  currentMonth: string;
  currentMonthLabel: string;
  statusLabel: string;
  statusTone: 'success' | 'warning' | 'danger' | 'neutral';
  /** Contrato / Plano principal do cliente */
  primaryContract: {
    contractId: string;
    codigo: string;
    planName: string;
    valorMensal: number;
    statusLabel: string;
    statusTone: 'success' | 'warning' | 'danger' | 'neutral';
    vigenciaLabel: string;
  } | null;
  totalContractsCount: number;
  /** Relacionamento financeiro APEX ↔ Cliente (ou visão da própria APEX) */
  billing: {
    totalAberto: number;
    totalEmAtraso: number;
    titulosEmAbertoCount: number;
    titulosVencidosCount: number;
    recebidoNoMes: number;
    proximoVencimento: string | null;
  };
  /** Financeiro próprio exclusivo desta empresa (Contas a Pagar e Receber da própria empresa, sem mistura com APEX ou outras empresas) */
  ownFinancials: {
    pagarEmAberto: number;
    pagarVencido: number;
    pagarPagoMes: number;
    pagarAbertosCount: number;
    receberEmAberto: number;
    receberVencido: number;
    receberRecebidoMes: number;
    receberAbertosCount: number;
  };
  /** Contabilidade, Livro Caixa, Fiscal e DP exclusivos deste cliente */
  accounting: {
    journalCount: number;
    bookkeepingCount: number;
    bookkeepingInMes: number;
    bookkeepingOutMes: number;
    bookkeepingNetMes: number;
    dreReceitaBruta: number;
    dreDespesas: number;
    dreLucroLiquido: number;
    totalAtivo: number;
    patrimonioLiquido: number;
  };
  fiscal: {
    invoicesCount: number;
    saidasTotal: number;
    entradasTotal: number;
  };
  hr: {
    activeEmployeesCount: number;
    monthlyPayroll: number;
    openRequestsCount: number;
  };
  operations: {
    checklistTotal: number;
    checklistDone: number;
    checklistPct: number;
    pendingGuidesCount: number;
    pendingDocRequestsCount: number;
    openTicketsCount: number;
    docsCount: number;
    recurringPendingCount: number;
  };
}

const REGIME_ORDER: TaxRegime[] = [
  'simples_nacional',
  'lucro_presumido',
  'lucro_real',
  'mei',
];

const normalizeText = (raw?: string): string =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const isAccountingFeeLedgerEntry = (entry: LedgerEntry): boolean => {
  if (entry.tipo !== 'r') return false;
  if (entry.mid) return true;
  const hay = normalizeText(`${entry.categoria || ''} ${entry.desc || ''}`);
  return /honorar|mensalidad|contab|plano|assessoria/.test(hay);
};

export const isContractActiveForMrr = (
  contract: Contract,
  today: string,
): boolean => {
  const explicit = contract.status;
  if (explicit === 'suspenso' || explicit === 'cancelado' || explicit === 'vencido') {
    return false;
  }
  if (contract.fim && contract.fim < today) {
    return false;
  }
  return Number(contract.valor || 0) > 0;
};

/**
 * Checks whether a BookkeepingEntry for APEX (`apex-proprio`) duplicates a realized
 * LedgerEntry already counted in `state.l`.
 *
 * Matching rules (strict, deterministic, zero false-positives):
 * 1. Explicit document reference / receipt / id match (`rnum` or `FIN-<id>`).
 * 2. Exact match on direction (`entrada` <-> `r`, `saida` <-> `p`), date (`YYYY-MM-DD`),
 *    and rounded currency amount (cents equality).
 */
const matchBookkeepingAgainstLedger = (
  bkEntries: BookkeepingEntry[],
  ledgerEntries: LedgerEntry[],
): {
  unmatched: BookkeepingEntry[];
  deduplicatedCount: number;
} => {
  type RealizedToken = {
    direction: 'entrada' | 'saida';
    date: string;
    cents: number;
    docRef: string;
    ledgerId: string;
    used: boolean;
  };

  const tokens: RealizedToken[] = [];
  for (const l of ledgerEntries) {
    const direction: 'entrada' | 'saida' = l.tipo === 'r' ? 'entrada' : 'saida';
    const docRef = normalizeText(l.rnum || '');
    const realized = getEntryRealizedEntries(l);
    for (const r of realized) {
      const cents = Math.round((Number(r.valor) || 0) * 100);
      if (cents <= 0) continue;
      tokens.push({
        direction,
        date: String(r.data || '').slice(0, 10),
        cents,
        docRef,
        ledgerId: l.id,
        used: false,
      });
    }
  }

  const unmatched: BookkeepingEntry[] = [];
  let deduplicatedCount = 0;

  for (const bk of bkEntries) {
    if (bk.status === 'previsto') continue;
    if (
      bk.id.startsWith(SYNCED_RECEIVABLE_BK_PREFIX) ||
      bk.id.startsWith(SYNCED_PAYABLE_BK_PREFIX)
    ) {
      deduplicatedCount += 1;
      continue;
    }
    const cents = Math.round((Number(bk.valor) || 0) * 100);
    if (cents <= 0) continue;

    const bkDate = String(bk.data || '').slice(0, 10);
    const bkRef = normalizeText(bk.documentoRef || '');

    const matchIdx = tokens.findIndex((tok) => {
      if (tok.used) return false;
      if (tok.direction !== bk.tipo) return false;
      if (bkRef && tok.docRef && bkRef === tok.docRef && tok.cents === cents) {
        return true;
      }
      if (bkRef && bkRef === normalizeText(`fin-${tok.ledgerId.slice(-4)}`) && tok.cents === cents) {
        return true;
      }
      return tok.date === bkDate && tok.cents === cents;
    });

    if (matchIdx >= 0) {
      tokens[matchIdx].used = true;
      deduplicatedCount += 1;
    } else {
      unmatched.push(bk);
    }
  }

  return { unmatched, deduplicatedCount };
};

const inferClientRegistrationMonth = (
  client: Client,
  contracts: Contract[],
  ledger: LedgerEntry[],
  fallbackMonth: string,
): string => {
  const candidates: string[] = [];
  for (const m of contracts) {
    if (m.cli === client.id) {
      if (m.inicioVigencia && /^\d{4}-\d{2}/.test(m.inicioVigencia)) candidates.push(m.inicioVigencia.slice(0, 7));
      if (m.dataContratacao && /^\d{4}-\d{2}/.test(m.dataContratacao)) candidates.push(m.dataContratacao.slice(0, 7));
      if (m.criadoEm && /^\d{4}-\d{2}/.test(m.criadoEm)) candidates.push(m.criadoEm.slice(0, 7));
    }
  }
  for (const l of ledger) {
    if (l.cli === client.id && l.venc && /^\d{4}-\d{2}/.test(l.venc)) {
      candidates.push(l.venc.slice(0, 7));
    }
  }
  if (candidates.length === 0) return fallbackMonth;
  candidates.sort();
  return candidates[0];
};

/**
 * Builds the complete, deduplicated Executive Command Center metrics for
 * APEX Inteligência Empresarial Ltda., unifying Financeiro (`state.l`),
 * Contratos (`state.m`), Contabilidade própria (`apex-proprio`), Fiscal,
 * Departamento Pessoal, Carteira de Clientes externos e Produtividade.
 */
export const buildApexCommandCenterMetrics = (
  state: AppState,
  today: string,
): ApexCommandCenterMetrics => {
  const currentMonth = today.slice(0, 7);
  const currentMonthLabel = monthLabel(currentMonth);
  const selfClient = findSelfOfficeClient(state.c || []) || null;
  const selfId = selfClient?.id;

  const ledger = state.l || [];
  const contracts = state.m || [];
  const bookkeeping = state.bookkeepingEntries || [];
  const journalEntries = state.journalEntries || [];
  const fiscalInvoices = state.fiscalInvoices || [];
  const hrEmployees = state.hrEmployees || [];
  const hrRequests = state.hrRequests || [];

  // 1. Unified Office Financials (Single Source of Truth — Strictly APEX-owned, Zero Client Leakage)
  const officeLedger = ledger.filter((entry) => {
    if (isIntercompanyEntry(entry, state.c || [])) return false;
    return isLedgerEntryOwnedByOffice(entry, state.c || []);
  });
  const selfBillCashIds = new Set(
    (state.clientFinancialBills || [])
      .filter((b) => selfId && b.cli === selfId && b.cashEntryId)
      .map((b) => b.cashEntryId as string),
  );
  const selfBookkeeping = selfId
    ? bookkeeping.filter((b) => b.cli === selfId && !selfBillCashIds.has(b.id))
    : [];
  const { unmatched: unmatchedSelfBk, deduplicatedCount } = matchBookkeepingAgainstLedger(
    selfBookkeeping,
    officeLedger,
  );

  let honorariosCompetencia = 0;
  let outrasReceitasCompetencia = 0;
  let honorariosRecebidosMes = 0;
  let outrasReceitasRecebidasMes = 0;
  let despesasCompetenciaMes = 0;
  let despesasPagasMes = 0;
  let totalAReceberAberto = 0;
  let totalAPagarAberto = 0;
  let inadimplenciaTotal = 0;
  let inadimplenciaTitulosCount = 0;

  const overdueByClient = new Map<string, { amount: number; count: number; maxDays: number }>();

  for (const entry of officeLedger) {
    const val = roundCurrency(entry.valor);
    const remaining = getEntryRemainingAmount(entry);
    const isFee = isAccountingFeeLedgerEntry(entry);

    if (entry.tipo === 'r') {
      if (entry.venc && entry.venc.startsWith(currentMonth)) {
        if (isFee) honorariosCompetencia = roundCurrency(honorariosCompetencia + val);
        else outrasReceitasCompetencia = roundCurrency(outrasReceitasCompetencia + val);
      }

      for (const realized of getEntryRealizedEntries(entry)) {
        if (realized.data && realized.data.startsWith(currentMonth)) {
          if (isFee) honorariosRecebidosMes = roundCurrency(honorariosRecebidosMes + realized.valor);
          else outrasReceitasRecebidasMes = roundCurrency(outrasReceitasRecebidasMes + realized.valor);
        }
      }

      if (remaining > 0) {
        totalAReceberAberto = roundCurrency(totalAReceberAberto + remaining);
        if (entry.venc && entry.venc < today) {
          inadimplenciaTotal = roundCurrency(inadimplenciaTotal + remaining);
          inadimplenciaTitulosCount += 1;
          const cid = entry.cli || '__avulso__';
          if (cid !== selfId) {
            const prev = overdueByClient.get(cid) || { amount: 0, count: 0, maxDays: 0 };
            overdueByClient.set(cid, {
              amount: roundCurrency(prev.amount + remaining),
              count: prev.count + 1,
              maxDays: Math.max(prev.maxDays, daysBetween(entry.venc, today)),
            });
          }
        }
      }
    } else {
      if (entry.venc && entry.venc.startsWith(currentMonth)) {
        despesasCompetenciaMes = roundCurrency(despesasCompetenciaMes + val);
      }
      for (const realized of getEntryRealizedEntries(entry)) {
        if (realized.data && realized.data.startsWith(currentMonth)) {
          despesasPagasMes = roundCurrency(despesasPagasMes + realized.valor);
        }
      }
      if (remaining > 0) {
        totalAPagarAberto = roundCurrency(totalAPagarAberto + remaining);
      }
    }
  }

  // Merge strictly non-duplicated realized APEX Livro Caixa movements for the current month
  let extraBookkeepingInflowsMes = 0;
  let extraBookkeepingOutflowsMes = 0;
  for (const bk of unmatchedSelfBk) {
    if (!bk.data || !bk.data.startsWith(currentMonth)) continue;
    const val = roundCurrency(bk.valor);
    if (bk.tipo === 'entrada') {
      extraBookkeepingInflowsMes = roundCurrency(extraBookkeepingInflowsMes + val);
    } else {
      extraBookkeepingOutflowsMes = roundCurrency(extraBookkeepingOutflowsMes + val);
    }
  }

  const outrasReceitasCompTotal = roundCurrency(
    outrasReceitasCompetencia + extraBookkeepingInflowsMes,
  );
  const faturamentoRealMes = roundCurrency(honorariosCompetencia + outrasReceitasCompTotal);
  const outrasReceitasRecTotal = roundCurrency(
    outrasReceitasRecebidasMes + extraBookkeepingInflowsMes,
  );
  const valoresRecebidosMes = roundCurrency(honorariosRecebidosMes + outrasReceitasRecTotal);
  const recebidoPct =
    faturamentoRealMes > 0
      ? Math.min(100, Math.round((valoresRecebidosMes / faturamentoRealMes) * 100))
      : valoresRecebidosMes > 0
        ? 100
        : 0;
  const despesasCompTotal = roundCurrency(despesasCompetenciaMes + extraBookkeepingOutflowsMes);
  const despesasPagasTotal = roundCurrency(despesasPagasMes + extraBookkeepingOutflowsMes);

  const resultadoFinanceiroCaixa = roundCurrency(valoresRecebidosMes - despesasPagasTotal);
  const resultadoFinanceiroCompetencia = roundCurrency(faturamentoRealMes - despesasCompTotal);

  const marginDenominator = valoresRecebidosMes > 0 ? valoresRecebidosMes : faturamentoRealMes;
  const marginNumerator =
    valoresRecebidosMes > 0 ? resultadoFinanceiroCaixa : resultadoFinanceiroCompetencia;
  const margemFinanceiraPct =
    marginDenominator > 0
      ? Math.round((marginNumerator / marginDenominator) * 1000) / 10
      : 0;

  // Delinquency rate against collectible base (realized month + open receivables)
  const delinquencyBase = roundCurrency(valoresRecebidosMes + totalAReceberAberto);
  const inadimplenciaTaxaPct =
    delinquencyBase > 0
      ? Math.min(100, Math.round((inadimplenciaTotal / delinquencyBase) * 1000) / 10)
      : 0;

  // Active MRR (external portfolio contracts only, excluding suspenso/cancelado/vencido)
  const activePortfolioContracts = contracts.filter(
    (m) => (!selfId || m.cli !== selfId) && isContractActiveForMrr(m, today),
  );
  const mrrAtivo = roundCurrency(
    activePortfolioContracts.reduce((sum, m) => sum + Number(m.valor || 0), 0),
  );

  // 2. Integrated APEX Own Accounting (Same Data Source — Zero Double Counting via autoSourceKey)
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const emptyDre = calculateAccountingDre(state.chartAccounts, [], selfId || '__none__');
  const emptyBalance = calculateBalanceSheet(state.chartAccounts, [], selfId || '__none__');

  let dreEscriturada = emptyDre;
  let dreIntegrada = emptyDre;
  let balancoIntegrado = emptyBalance;
  let selfJournalCount = 0;
  let pendingAutoSyncCount = 0;

  if (selfId) {
    const selfJournals = journalEntries.filter((j) => j.cli === selfId);
    selfJournalCount = selfJournals.length;
    dreEscriturada = calculateAccountingDre(state.chartAccounts, selfJournals, selfId, {
      startDate: yearStart,
      endDate: today,
    });

    // Build virtual unsynced auto-journal entries strictly avoiding already-synced keys
    // AND skipping unmatched/duplicate bookkeeping when already covered by state.l!
    const dedupStateForAutoSync: AppState = {
      ...state,
      bookkeepingEntries: (state.bookkeepingEntries || []).filter(
        (b) => b.cli !== selfId || unmatchedSelfBk.some((u) => u.id === b.id),
      ),
    };
    const autoPreview = buildAutomaticJournalEntriesForClient(dedupStateForAutoSync, selfId, {
      referenceMonth: currentMonth,
    });
    pendingAutoSyncCount = autoPreview.entries.length;
    const integratedEntries =
      autoPreview.entries.length > 0 ? [...selfJournals, ...autoPreview.entries] : selfJournals;

    dreIntegrada = calculateAccountingDre(state.chartAccounts, integratedEntries, selfId, {
      startDate: yearStart,
      endDate: today,
    });
    balancoIntegrado = calculateBalanceSheet(state.chartAccounts, integratedEntries, selfId, today);
  }

  const selfFiscalInvoices = selfId ? fiscalInvoices.filter((f) => f.cli === selfId) : [];
  const fiscalSaidaTotal = roundCurrency(
    selfFiscalInvoices
      .filter((f) => f.direcao === 'saida')
      .reduce((acc, f) => acc + Number(f.valorTotal || 0), 0),
  );
  const fiscalEntradaTotal = roundCurrency(
    selfFiscalInvoices
      .filter((f) => f.direcao === 'entrada')
      .reduce((acc, f) => acc + Number(f.valorTotal || 0), 0),
  );

  const selfActiveEmployees = selfId
    ? hrEmployees.filter((e) => e.cli === selfId && e.status === 'ativo')
    : [];
  const selfMonthlyPayroll = roundCurrency(
    selfActiveEmployees.reduce((acc, e) => acc + Number(e.salario || 0), 0),
  );
  const selfDocs = selfId ? (state.d || []).filter((d) => d.cli === selfId) : [];
  const selfPendingGuides = selfDocs.filter((d) => d.cat === 'guia' && d.gst !== 'g').length;

  // 3. External Client Portfolio Growth & Health (Strictly Excluding APEX Self-Office)
  const externalClients = (state.c || []).filter((c) => !isSelfOfficeClient(c));
  const externalInfos = externalClients.map((client) => ({
    client,
    info: getClientInfo(client, ledger, today),
  }));

  const activeExternalInfos = externalInfos.filter((x) => x.info.ativo);
  const onboardingExternalClients = externalClients.filter((c) => c.st === 'em_implantacao').length;
  const inactiveExternalClients = externalClients.filter((c) => c.st === 'inativo').length;
  const overdueExternalClients = activeExternalInfos.filter((x) => x.info.sit === 'atraso').length;
  const onTimeExternalClients = Math.max(0, activeExternalInfos.length - overdueExternalClients);
  const adimplenciaPct =
    activeExternalInfos.length > 0
      ? Math.round((onTimeExternalClients / activeExternalInfos.length) * 100)
      : 100;

  // 6-month portfolio growth series
  const months6 = lastMonths(6, new Date(`${today}T12:00:00`));
  const clientOriginMonths = externalClients.map((c) =>
    inferClientRegistrationMonth(c, contracts, ledger, months6[0] || currentMonth),
  );
  const growthSeries: PortfolioGrowthMonthPoint[] = months6.map((ym) => {
    const newInMonth = clientOriginMonths.filter((m) => m === ym).length;
    const cumulative = clientOriginMonths.filter((m) => m <= ym).length;
    return {
      month: ym,
      label: monthLabel(ym),
      newClients: newInMonth,
      cumulativeClients: cumulative,
    };
  });
  const newClientsCurrentMonth = growthSeries[growthSeries.length - 1]?.newClients || 0;
  const prevMonthCumulative =
    growthSeries.length >= 2 ? growthSeries[growthSeries.length - 2].cumulativeClients : 0;
  const currMonthCumulative =
    growthSeries.length >= 1 ? growthSeries[growthSeries.length - 1].cumulativeClients : 0;
  const growthPctVsPrevMonth =
    prevMonthCumulative > 0
      ? Math.round(((currMonthCumulative - prevMonthCumulative) / prevMonthCumulative) * 1000) / 10
      : currMonthCumulative > 0
        ? 100
        : 0;

  const regimeCounts: Record<TaxRegime, number> = {
    simples_nacional: 0,
    lucro_presumido: 0,
    lucro_real: 0,
    mei: 0,
  };
  for (const { client } of activeExternalInfos) {
    const r = client.regime || 'simples_nacional';
    regimeCounts[r] = (regimeCounts[r] || 0) + 1;
  }
  const regimeBreakdown = REGIME_ORDER.map((regime) => ({
    regime,
    label: TAX_REGIME_SHORT_LABELS[regime],
    count: regimeCounts[regime],
    pct:
      activeExternalInfos.length > 0
        ? Math.round((regimeCounts[regime] / activeExternalInfos.length) * 100)
        : 0,
  }));

  const topOverdueClients = Array.from(overdueByClient.entries())
    .map(([clientId, data]) => {
      const found = (state.c || []).find((c) => c.id === clientId);
      return {
        clientId,
        clientName: found?.nome || 'Cliente avulso',
        amount: data.amount,
        count: data.count,
        maxDays: data.maxDays,
      };
    })
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  // 4. Team Productivity & Operational Pendencies
  const checklistItems = state.companyChecklists || [];
  const checklistTotal = checklistItems.length;
  const checklistDone = checklistItems.filter((item) => item.status === 'concluido').length;
  const checklistPct =
    checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 100;

  const activeRecurringTasks = (state.recurringTasks || []).filter((t) => t.ativo);
  const recurringTotal = activeRecurringTasks.length;
  const recurringAlerts = buildRecurringTaskAlerts(state.recurringTasks || [], state.c || [], today);
  const recurringDone = activeRecurringTasks.filter((t) => {
    const cycleKey = getTaskCycleKey(t, today);
    return Array.isArray(t.concluidos) && t.concluidos.includes(cycleKey);
  }).length;
  const recurringPending = recurringAlerts.length;
  const recurringPct =
    recurringTotal > 0 ? Math.round((recurringDone / recurringTotal) * 100) : 100;

  const intakes = state.accountingIntakes || [];
  const uploads = state.clientUploads || [];
  const conferencesTotal = intakes.length + uploads.length;
  const conferencesDone =
    intakes.filter((i) => i.status === 'aprovada' || i.status === 'processada').length +
    uploads.filter((u) => u.conferencia === 'conferido').length;
  const conferencesPct =
    conferencesTotal > 0 ? Math.round((conferencesDone / conferencesTotal) * 100) : 100;

  const activePillars: number[] = [];
  if (checklistTotal > 0) activePillars.push(checklistPct);
  if (recurringTotal > 0) activePillars.push(recurringPct);
  if (conferencesTotal > 0) activePillars.push(conferencesPct);
  const overallProductivityPct =
    activePillars.length > 0
      ? Math.round(activePillars.reduce((s, v) => s + v, 0) / activePillars.length)
      : 100;

  const taxAlertsSummary = buildDashboardTaxAlerts(
    state.config.taxDefaults,
    state.taxReminders || [],
    state.c || [],
    state.d || [],
    today,
    state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
  );
  const openHrRequestsCount = hrRequests.filter(
    (r) => r.status === 'pendente' || r.status === 'em_analise',
  ).length;
  const pendingDocsCount =
    (state.d || []).filter((d) => d.cat === 'guia' && d.gst !== 'g').length +
    (state.docRequests || []).filter((r) => r.status === 'pendente').length;
  const pendingPortalAcessos = (state.portalRequests || []).filter(
    (r) => r.status === 'pendente',
  ).length;
  const openSupportTickets = (state.supportTickets || []).filter(
    (t) => t.status === 'aberto' || t.status === 'em_atendimento',
  ).length;
  const dueSoonPayablesAndRecs = officeLedger.filter((l) => {
    if (getEntryRemainingAmount(l) <= 0) return false;
    const daysAhead =
      l.tipo === 'p'
        ? state.config.payableAlertDays ?? 5
        : state.config.receivableAlertDays ?? 5;
    const diff = daysBetween(today, l.venc);
    return diff <= daysAhead;
  }).length;

  const pendenciesTotal =
    taxAlertsSummary.totalAlerts +
    recurringPending +
    dueSoonPayablesAndRecs +
    openHrRequestsCount +
    pendingDocsCount +
    pendingPortalAcessos +
    openSupportTickets;

  return {
    currentMonth,
    currentMonthLabel,
    financial: {
      honorariosCompetencia,
      outrasReceitasCompetencia: outrasReceitasCompTotal,
      faturamentoRealMes,
      honorariosRecebidosMes,
      outrasReceitasRecebidasMes: outrasReceitasRecTotal,
      valoresRecebidosMes,
      recebidoPct,
      despesasCompetenciaMes: despesasCompTotal,
      despesasPagasMes: despesasPagasTotal,
      resultadoFinanceiroCaixa,
      resultadoFinanceiroCompetencia,
      margemFinanceiraPct,
      totalAReceberAberto,
      totalAPagarAberto,
      inadimplenciaTotal,
      inadimplenciaTitulosCount,
      inadimplenciaTaxaPct,
      clientesInadimplentesCount: overdueByClient.size,
      deduplicatedBookkeepingCount: deduplicatedCount,
      extraBookkeepingInflowsMes,
      extraBookkeepingOutflowsMes,
      mrrAtivo,
      activeContractsCount: activePortfolioContracts.length,
    },
    accounting: {
      selfClient,
      dreEscriturada,
      dreIntegrada,
      balancoIntegrado,
      journalEntriesCount: selfJournalCount,
      pendingAutoSyncCount,
      bookkeepingCount: selfBookkeeping.length,
      fiscalInvoicesCount: selfFiscalInvoices.length,
      fiscalSaidaTotal,
      fiscalEntradaTotal,
      employeesActiveCount: selfActiveEmployees.length,
      monthlyPayrollTotal: selfMonthlyPayroll,
      docsCount: selfDocs.length,
      pendingGuidesCount: selfPendingGuides,
    },
    portfolio: {
      totalExternalClients: externalClients.length,
      activeExternalClients: activeExternalInfos.length,
      onboardingExternalClients,
      inactiveExternalClients,
      onTimeExternalClients,
      overdueExternalClients,
      adimplenciaPct,
      newClientsCurrentMonth,
      growthPctVsPrevMonth,
      growthSeries,
      regimeBreakdown,
      topOverdueClients,
    },
    operations: {
      overallProductivityPct,
      checklistTotal,
      checklistDone,
      checklistPct,
      recurringTotal,
      recurringDone,
      recurringPending,
      recurringPct,
      conferencesTotal,
      conferencesDone,
      conferencesPct,
      pendencies: {
        impostos: taxAlertsSummary.totalAlerts,
        rotinas: recurringPending,
        vencimentos: dueSoonPayablesAndRecs,
        pessoal: openHrRequestsCount,
        documentos: pendingDocsCount,
        portalAcessos: pendingPortalAcessos,
        suporte: openSupportTickets,
        total: pendenciesTotal,
      },
    },
  };
};

/**
 * Strictly tenant-isolated individual client dashboard builder.
 * Computes commercial/billing, accounting (DRE/Balance Sheet/Livro Caixa),
 * fiscal, HR, and operational obligations solely for `client.id`.
 */
export const buildIndividualClientDashboard = (
  client: Client,
  state: AppState,
  today: string,
): IndividualClientDashboardData => {
  const selfOffice = isSelfOfficeClient(client);
  const currentMonth = today.slice(0, 7);
  const currentMonthLabel = monthLabel(currentMonth);
  const yearStart = `${today.slice(0, 4)}-01-01`;

  const officeOnlyReceivables = (state.l || []).filter(
    (l) => l.tipo === 'r' && isLedgerEntryOwnedByOffice(l, state.c || []),
  );
  const clientInfo = getClientInfo(client, officeOnlyReceivables, today);
  const sitMeta = {
    dia: { label: 'Em dia', tone: 'success' as const },
    atraso: { label: 'Com atraso', tone: 'danger' as const },
    sem: { label: 'Sem cobranças abertas', tone: 'neutral' as const },
    inativo: { label: 'Inativo', tone: 'neutral' as const },
  }[clientInfo.sit];

  const clientContracts = (state.m || []).filter((m) => m.cli === client.id);
  const primary = getPrimaryClientContract(state.m || [], client.id, officeOnlyReceivables, today);
  let primaryContract: IndividualClientDashboardData['primaryContract'] = null;
  if (primary) {
    const planDisplay = resolveContractPlanDisplay(primary, state.pl || []);
    const effStatus = resolveContractEffectiveStatus(
      primary,
      officeOnlyReceivables.filter((l) => l.mid === primary.id),
      today,
    );
    const meta = CONTRACT_STATUS_META[effStatus];
    primaryContract = {
      contractId: primary.id,
      codigo: primary.codigo || 'CTR',
      planName: planDisplay.planNome,
      valorMensal: Number(primary.valor || 0),
      statusLabel: meta.label,
      statusTone: meta.tone,
      vigenciaLabel: primary.fim
        ? `Vigência até ${primary.fim.split('-').reverse().join('/')}`
        : 'Vigência indeterminada',
    };
  }

  // Strictly isolated APEX billing entries targeting this client (never includes client's own receivables)
  const clientReceivables = officeOnlyReceivables.filter((l) => l.cli === client.id);
  let totalAberto = 0;
  let totalEmAtraso = 0;
  let titulosEmAbertoCount = 0;
  let titulosVencidosCount = 0;
  let recebidoNoMes = 0;
  let proximoVencimento: string | null = null;

  for (const l of clientReceivables) {
    const rem = getEntryRemainingAmount(l);
    if (rem > 0) {
      totalAberto = roundCurrency(totalAberto + rem);
      titulosEmAbertoCount += 1;
      if (l.venc && l.venc < today) {
        totalEmAtraso = roundCurrency(totalEmAtraso + rem);
        titulosVencidosCount += 1;
      }
      if (l.venc && (!proximoVencimento || l.venc < proximoVencimento)) {
        proximoVencimento = l.venc;
      }
    }
    for (const r of getEntryRealizedEntries(l)) {
      if (r.data && r.data.startsWith(currentMonth)) {
        recebidoNoMes = roundCurrency(recebidoNoMes + r.valor);
      }
    }
  }

  // Strictly isolated OWN operational payables & receivables belonging exclusively to `client.id`
  const ownLedgerEntries = (state.l || []).filter((l) => {
    if (selfOffice) {
      return isLedgerEntryOwnedByOffice(l, state.c || []) && !isIntercompanyEntry(l, state.c || []);
    }
    return isLedgerEntryOwnedByCompany(l, state.c || [], client.id);
  });
  let pagarEmAberto = 0;
  let pagarVencido = 0;
  let pagarPagoMes = 0;
  let pagarAbertosCount = 0;
  let receberEmAberto = 0;
  let receberVencido = 0;
  let receberRecebidoMes = 0;
  let receberAbertosCount = 0;

  for (const entry of ownLedgerEntries) {
    const rem = getEntryRemainingAmount(entry);
    const realized = getEntryRealizedEntries(entry);
    if (entry.tipo === 'p') {
      if (rem > 0) {
        pagarEmAberto = roundCurrency(pagarEmAberto + rem);
        pagarAbertosCount += 1;
        if (entry.venc && entry.venc < today) {
          pagarVencido = roundCurrency(pagarVencido + rem);
        }
      }
      for (const r of realized) {
        if (r.data && r.data.startsWith(currentMonth)) {
          pagarPagoMes = roundCurrency(pagarPagoMes + r.valor);
        }
      }
    } else {
      if (rem > 0) {
        receberEmAberto = roundCurrency(receberEmAberto + rem);
        receberAbertosCount += 1;
        if (entry.venc && entry.venc < today) {
          receberVencido = roundCurrency(receberVencido + rem);
        }
      }
      for (const r of realized) {
        if (r.data && r.data.startsWith(currentMonth)) {
          receberRecebidoMes = roundCurrency(receberRecebidoMes + r.valor);
        }
      }
    }
  }

  // Include external client's own Portal bills (clientFinancialBills) when not self-office
  if (!selfOffice) {
    const ownPortalBills = (state.clientFinancialBills || []).filter(
      (b) => b.cli === client.id && !b.canceladoEm,
    );
    for (const bill of ownPortalBills) {
      const paidAmt = bill.baixas?.length
        ? bill.baixas.reduce((acc, s) => acc + Number(s.valor || 0), 0)
        : bill.pagoEm
          ? Number(bill.valor || 0)
          : Number(bill.valorPago || 0);
      const rem = bill.pagoEm ? 0 : roundCurrency(Math.max(0, Number(bill.valor || 0) - paidAmt));
      const billSettlements = bill.baixas?.length
        ? bill.baixas
        : bill.pagoEm
          ? [{ data: bill.pagoEm, valor: Number(bill.valor || 0) }]
          : [];
      if (bill.tipo === 'pagar') {
        if (rem > 0) {
          pagarEmAberto = roundCurrency(pagarEmAberto + rem);
          pagarAbertosCount += 1;
          if (bill.vencimento && bill.vencimento < today) {
            pagarVencido = roundCurrency(pagarVencido + rem);
          }
        }
        for (const s of billSettlements) {
          if (s.data && s.data.startsWith(currentMonth)) {
            pagarPagoMes = roundCurrency(pagarPagoMes + roundCurrency(s.valor));
          }
        }
      } else {
        if (rem > 0) {
          receberEmAberto = roundCurrency(receberEmAberto + rem);
          receberAbertosCount += 1;
          if (bill.vencimento && bill.vencimento < today) {
            receberVencido = roundCurrency(receberVencido + rem);
          }
        }
        for (const s of billSettlements) {
          if (s.data && s.data.startsWith(currentMonth)) {
            receberRecebidoMes = roundCurrency(receberRecebidoMes + roundCurrency(s.valor));
          }
        }
      }
    }
  }

  // Strictly isolated accounting & Livro Caixa for this client
  const clientJournals = (state.journalEntries || []).filter((j) => j.cli === client.id);
  const clientBookkeeping = (state.bookkeepingEntries || []).filter((b) => b.cli === client.id);
  let bookkeepingInMes = 0;
  let bookkeepingOutMes = 0;
  for (const b of clientBookkeeping) {
    if (b.status === 'previsto' || !b.data?.startsWith(currentMonth)) continue;
    const val = roundCurrency(b.valor);
    if (b.tipo === 'entrada') bookkeepingInMes = roundCurrency(bookkeepingInMes + val);
    else bookkeepingOutMes = roundCurrency(bookkeepingOutMes + val);
  }
  const dre = calculateAccountingDre(state.chartAccounts, clientJournals, client.id, {
    startDate: yearStart,
    endDate: today,
  });
  const balance = calculateBalanceSheet(state.chartAccounts, clientJournals, client.id, today);
  const plTotal = roundCurrency(balance.patrimonioLiquido.reduce((s, i) => s + i.valor, 0));

  // Strictly isolated Fiscal
  const clientFiscal = (state.fiscalInvoices || []).filter((f) => f.cli === client.id);
  const saidasTotal = roundCurrency(
    clientFiscal
      .filter((f) => f.direcao === 'saida')
      .reduce((s, f) => s + Number(f.valorTotal || 0), 0),
  );
  const entradasTotal = roundCurrency(
    clientFiscal
      .filter((f) => f.direcao === 'entrada')
      .reduce((s, f) => s + Number(f.valorTotal || 0), 0),
  );

  // Strictly isolated HR
  const clientEmployees = (state.hrEmployees || []).filter(
    (e) => e.cli === client.id && e.status === 'ativo',
  );
  const monthlyPayroll = roundCurrency(
    clientEmployees.reduce((s, e) => s + Number(e.salario || 0), 0),
  );
  const openRequestsCount = (state.hrRequests || []).filter(
    (r) => r.cli === client.id && (r.status === 'pendente' || r.status === 'em_analise'),
  ).length;

  // Strictly isolated Operations & Documents
  const clientChecklist = (state.companyChecklists || []).filter((i) => i.clientId === client.id);
  const checklistDone = clientChecklist.filter((i) => i.status === 'concluido').length;
  const checklistPct =
    clientChecklist.length > 0 ? Math.round((checklistDone / clientChecklist.length) * 100) : 100;
  const clientDocs = (state.d || []).filter((d) => d.cli === client.id);
  const pendingGuidesCount = clientDocs.filter((d) => d.cat === 'guia' && d.gst !== 'g').length;
  const pendingDocRequestsCount = (state.docRequests || []).filter(
    (r) => r.cli === client.id && r.status === 'pendente',
  ).length;
  const openTicketsCount = (state.supportTickets || []).filter(
    (t) => t.clientId === client.id && (t.status === 'aberto' || t.status === 'em_atendimento'),
  ).length;
  const recurringPendingCount = buildRecurringTaskAlerts(
    (state.recurringTasks || []).filter((t) => t.cli === client.id),
    [client],
    today,
  ).length;

  return {
    client,
    isSelfOffice: selfOffice,
    currentMonth,
    currentMonthLabel,
    statusLabel: selfOffice ? 'Escritório Próprio' : sitMeta.label,
    statusTone: selfOffice ? 'success' : sitMeta.tone,
    primaryContract,
    totalContractsCount: clientContracts.length,
    billing: {
      totalAberto,
      totalEmAtraso,
      titulosEmAbertoCount,
      titulosVencidosCount,
      recebidoNoMes,
      proximoVencimento,
    },
    ownFinancials: {
      pagarEmAberto,
      pagarVencido,
      pagarPagoMes,
      pagarAbertosCount,
      receberEmAberto,
      receberVencido,
      receberRecebidoMes,
      receberAbertosCount,
    },
    accounting: {
      journalCount: clientJournals.length,
      bookkeepingCount: clientBookkeeping.length,
      bookkeepingInMes,
      bookkeepingOutMes,
      bookkeepingNetMes: roundCurrency(bookkeepingInMes - bookkeepingOutMes),
      dreReceitaBruta: dre.receitaBruta,
      dreDespesas: roundCurrency(dre.custos + dre.despesasOperacionais + dre.deducoes),
      dreLucroLiquido: dre.lucroLiquido,
      totalAtivo: balance.totalAtivo,
      patrimonioLiquido: plTotal,
    },
    fiscal: {
      invoicesCount: clientFiscal.length,
      saidasTotal,
      entradasTotal,
    },
    hr: {
      activeEmployeesCount: clientEmployees.length,
      monthlyPayroll,
      openRequestsCount,
    },
    operations: {
      checklistTotal: clientChecklist.length,
      checklistDone,
      checklistPct,
      pendingGuidesCount,
      pendingDocRequestsCount,
      openTicketsCount,
      docsCount: clientDocs.length,
      recurringPendingCount,
    },
  };
};
