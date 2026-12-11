import assert from 'node:assert/strict';
import test from 'node:test';
import { AppState, LedgerEntry } from '../types/apex';
import {
  buildAutomaticJournalEntriesForClient,
  calculateAccountingDre,
  calculateBalanceSheet,
} from './accounting';
import {
  buildApexCommandCenterMetrics,
  buildIndividualClientDashboard,
} from './apexCommandCenter';
import { buildApexConsolidatedFinancials } from './apexFinancialConsolidation';
import {
  filterOfficeOwnedLedgerEntries,
  filterScopedDashboardLedgerEntries,
  isLedgerEntryOwnedByCompany,
  isLedgerEntryOwnedByOffice,
  requireCompanyScopedLedgerEntries,
  scopeAppStateToClient,
} from './companyScope';
import { buildDashboardExportPayload } from './dashboardExport';
import { buildDashboardOverview } from './dashboardMetrics';
import { applyEntrySettlement, buildCashFlowSeries, createSeededState } from './finance';
import { applyFinancialIntegrationToState } from './receivablesSync';
import {
  buildComprehensiveReportsSnapshot,
  buildProfitabilityComparisonReport,
} from './reports';
import { ensureSelfOfficeClientInState, SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

const TODAY = '2026-12-10';

function buildThreeCompanyIsolationFixture(): {
  state: AppState;
  apexFeeAmount: number;
  apexOwnPayableAmount: number;
} {
  const base = ensureSelfOfficeClientInState(createSeededState());
  const apexFeeAmount = 1500;
  const apexOwnPayableAmount = 600;

  // Clean state with APEX + 3 distinct external client companies (Empresa A, Empresa B, Empresa C)
  const apexSelf = base.c.find((c) => c.id === SELF_OFFICE_CLIENT_ID)!;
  const clients = [
    apexSelf,
    {
      id: 'empresa-a',
      codigo: 'CLI-1001',
      nome: 'Empresa A Comércio Ltda',
      doc: '11.111.111/0001-11',
      regime: 'simples_nacional' as const,
      st: 'ativo' as const,
    },
    {
      id: 'empresa-b',
      codigo: 'CLI-1002',
      nome: 'Empresa B Serviços S/A',
      doc: '22.222.222/0001-22',
      regime: 'lucro_presumido' as const,
      st: 'ativo' as const,
    },
    {
      id: 'empresa-c',
      codigo: 'CLI-1003',
      nome: 'Empresa C Indústria Ltda',
      doc: '33.333.333/0001-33',
      regime: 'lucro_real' as const,
      st: 'ativo' as const,
    },
  ];

  // APEX's OWN legitimate financial entries
  const apexOwnReceivable: LedgerEntry = applyEntrySettlement(
    {
      id: 'apex-rec-honorario-a',
      tipo: 'r',
      ownerCompanyId: SELF_OFFICE_CLIENT_ID,
      cli: 'empresa-a',
      desc: 'Honorários Contábeis Empresa A — 12/2026',
      valor: apexFeeAmount,
      venc: '2026-12-05',
      pago: null,
      forma: 'Pix',
      categoria: 'Honorários Contábeis',
      competencia: '2026-12',
    },
    { id: 'set-apex-1', data: '2026-12-05', valor: apexFeeAmount, forma: 'Pix' },
  );

  const apexOwnPayable: LedgerEntry = {
    id: 'apex-pay-internet',
    tipo: 'p',
    ownerCompanyId: SELF_OFFICE_CLIENT_ID,
    cli: SELF_OFFICE_CLIENT_ID,
    desc: 'Link Fibra Escritório APEX',
    forn: 'Telecom Escritório',
    valor: apexOwnPayableAmount,
    venc: '2026-12-12',
    pago: null,
    forma: 'Boleto',
    categoria: 'Despesas Administrativas',
    competencia: '2026-12',
  };

  // 1) EMPRESA A: Conta a Pagar de R$ 4.200,00 (exclusiva da Empresa A)
  const empresaAPayable: LedgerEntry = {
    id: 'emp-a-pay-4200',
    tipo: 'p',
    ownerCompanyId: 'empresa-a',
    cli: 'empresa-a',
    desc: 'Fornecedor de Mercadorias Empresa A',
    forn: 'Distribuidora Alfa',
    valor: 4200,
    venc: '2026-12-12',
    pago: null,
    forma: 'Boleto',
    categoria: 'Fornecedores',
    competencia: '2026-12',
  };

  // 2) EMPRESA B: Conta a Receber própria de R$ 9.800,00 (exclusiva da Empresa B)
  const empresaBReceivable: LedgerEntry = {
    id: 'emp-b-rec-9800',
    tipo: 'r',
    ownerCompanyId: 'empresa-b',
    cli: 'empresa-b',
    desc: 'Faturamento Projeto Consultoria Empresa B',
    valor: 9800,
    venc: '2026-12-18',
    pago: null,
    forma: 'Pix',
    categoria: 'Serviços Prestados',
    competencia: '2026-12',
  };

  // 3) EMPRESA C: Movimentações financeiras próprias (recebimento quitado R$ 6.000, pagamento quitado R$ 2.100, a pagar aberto R$ 1.450 + Livro Caixa)
  const empresaCPaidReceivable: LedgerEntry = applyEntrySettlement(
    {
      id: 'emp-c-rec-paid-6000',
      tipo: 'r',
      ownerCompanyId: 'empresa-c',
      cli: 'empresa-c',
      desc: 'Venda Lote Industrial Empresa C',
      valor: 6000,
      venc: '2026-12-04',
      pago: null,
      forma: 'Transferência',
      categoria: 'Vendas',
      competencia: '2026-12',
    },
    { id: 'set-emp-c-r1', data: '2026-12-04', valor: 6000, forma: 'Transferência' },
  );

  const empresaCPaidPayable: LedgerEntry = applyEntrySettlement(
    {
      id: 'emp-c-pay-paid-2100',
      tipo: 'p',
      ownerCompanyId: 'empresa-c',
      cli: 'empresa-c',
      desc: 'Insumos Industriais Empresa C',
      forn: 'Metalúrgica Sul',
      valor: 2100,
      venc: '2026-12-06',
      pago: null,
      forma: 'Boleto',
      categoria: 'Matéria-Prima',
      competencia: '2026-12',
    },
    { id: 'set-emp-c-p1', data: '2026-12-06', valor: 2100, forma: 'Boleto' },
  );

  const empresaCOpenPayable: LedgerEntry = {
    id: 'emp-c-pay-open-1450',
    tipo: 'p',
    ownerCompanyId: 'empresa-c',
    cli: 'empresa-c',
    desc: 'Energia Fábrica Empresa C',
    forn: 'Energia Industrial SA',
    valor: 1450,
    venc: '2026-12-14',
    pago: null,
    forma: 'Boleto',
    categoria: 'Energia Elétrica',
    competencia: '2026-12',
  };

  const rawState: AppState = {
    ...base,
    c: clients,
    m: [],
    l: [
      apexOwnReceivable,
      apexOwnPayable,
      empresaAPayable,
      empresaBReceivable,
      empresaCPaidReceivable,
      empresaCPaidPayable,
      empresaCOpenPayable,
    ],
    journalEntries: [],
    fiscalInvoices: [],
    hrEmployees: [],
    hrRequests: [],
    d: [],
    clientFinancialBills: [],
    bookkeepingEntries: [
      {
        id: 'bk-emp-c-in-3500',
        cli: 'empresa-c',
        data: '2026-12-07',
        tipo: 'entrada',
        status: 'efetivado',
        categoria: 'Vendas Balcão',
        descricao: 'Entrada Caixa Empresa C',
        valor: 3500,
        origem: 'empresa',
      },
      {
        id: 'bk-emp-c-out-1200',
        cli: 'empresa-c',
        data: '2026-12-08',
        tipo: 'saida',
        status: 'efetivado',
        categoria: 'Manutenção',
        descricao: 'Saída Caixa Empresa C',
        valor: 1200,
        origem: 'empresa',
      },
    ],
  };

  const state = applyFinancialIntegrationToState(rawState, TODAY);
  return { state, apexFeeAmount, apexOwnPayableAmount };
}

test('3-Company Practical Isolation Test: Empresa A payable, Empresa B receivable, and Empresa C movements NEVER leak into APEX General Dashboard or each other', () => {
  const { state, apexFeeAmount, apexOwnPayableAmount } = buildThreeCompanyIsolationFixture();

  // --- A. Ownership verification ---
  const empAPay = state.l.find((e) => e.id === 'emp-a-pay-4200')!;
  const empBRec = state.l.find((e) => e.id === 'emp-b-rec-9800')!;
  const empCRec = state.l.find((e) => e.id === 'emp-c-rec-paid-6000')!;
  const empCPay = state.l.find((e) => e.id === 'emp-c-pay-paid-2100')!;

  assert.equal(isLedgerEntryOwnedByOffice(empAPay, state.c), false);
  assert.equal(isLedgerEntryOwnedByOffice(empBRec, state.c), false);
  assert.equal(isLedgerEntryOwnedByOffice(empCRec, state.c), false);
  assert.equal(isLedgerEntryOwnedByOffice(empCPay, state.c), false);

  assert.equal(isLedgerEntryOwnedByCompany(empAPay, state.c, 'empresa-a'), true);
  assert.equal(isLedgerEntryOwnedByCompany(empAPay, state.c, 'empresa-b'), false);
  assert.equal(isLedgerEntryOwnedByCompany(empBRec, state.c, 'empresa-b'), true);
  assert.equal(isLedgerEntryOwnedByCompany(empBRec, state.c, 'empresa-a'), false);
  assert.equal(isLedgerEntryOwnedByCompany(empCRec, state.c, 'empresa-c'), true);

  // --- B. APEX General Dashboard Overview incorporates ZERO client operational entries ---
  const apexOverview = buildDashboardOverview(state, TODAY);
  assert.equal(apexOverview.receivedMonth, apexFeeAmount, 'APEX receivedMonth must equal ONLY APEX own fees (R$ 1.500), never Empresa C R$ 6.000');
  assert.equal(apexOverview.openRecTotal, 0, 'APEX openRecTotal must be R$ 0 (never Empresa B R$ 9.800)');
  assert.equal(apexOverview.openPayTotal, apexOwnPayableAmount, 'APEX openPayTotal must equal ONLY APEX own payable (R$ 600), never Empresa A R$ 4.200 or Empresa C R$ 1.450');
  assert.equal(apexOverview.paidMonth, 0, 'APEX paidMonth must be R$ 0 (never Empresa C R$ 2.100)');
  assert.equal(apexOverview.monthResult, apexFeeAmount, 'APEX monthResult must equal R$ 1.500');
  assert.equal(apexOverview.dueSoonPayablesTotal, apexOwnPayableAmount, 'APEX due-soon payables must include ONLY APEX R$ 600');
  assert.equal(apexOverview.monthHighlights.entradasAtual, apexFeeAmount);
  assert.equal(apexOverview.monthHighlights.saidasAtual, 0);
  assert.equal(apexOverview.monthHighlights.saidasPrevistoAtual, apexOwnPayableAmount);

  // --- C. APEX Command Center & Consolidated Financials incorporate ZERO client operational entries ---
  const cmd = buildApexCommandCenterMetrics(state, TODAY);
  assert.equal(cmd.financial.valoresRecebidosMes, apexFeeAmount);
  assert.equal(cmd.financial.totalAReceberAberto, 0);
  assert.equal(cmd.financial.totalAPagarAberto, apexOwnPayableAmount);
  assert.equal(cmd.financial.despesasPagasMes, 0);
  assert.equal(cmd.operations.pendencies.vencimentos, 1, 'Only APEX own due-soon payable (R$ 600) may appear in APEX pendencies');

  const cons = buildApexConsolidatedFinancials(state, { period: 'mes', refToday: TODAY });
  assert.equal(cons.caixa.entradasPeriodo, apexFeeAmount);
  assert.equal(cons.caixa.saidasPeriodo, 0);
  assert.equal(cons.caixa.saldoDisponivel, apexFeeAmount);
  assert.equal(cons.contasAReceber.emAberto, 0);
  assert.equal(cons.contasAPagar.emAberto, apexOwnPayableAmount);
  assert.equal(cons.caixa.saldoProjetado, apexFeeAmount - apexOwnPayableAmount);

  // Verify APEX Livro Caixa & APEX Portal sync did NOT import Empresa B or Empresa C entries
  const apexBk = (state.bookkeepingEntries || []).filter((b) => b.cli === SELF_OFFICE_CLIENT_ID);
  assert.equal(apexBk.some((b) => b.id.includes('emp-b-rec-9800') || b.id.includes('emp-c-')), false);
  const apexPortalBills = (state.clientFinancialBills || []).filter((b) => b.cli === SELF_OFFICE_CLIENT_ID);
  assert.equal(apexPortalBills.some((b) => b.id.includes('emp-a-') || b.id.includes('emp-b-') || b.id.includes('emp-c-')), false);

  // --- D. Por-Empresa portfolio view keeps each client's own metrics strictly isolated ---
  const posA = cons.porEmpresa.find((p) => p.clientId === 'empresa-a')!;
  const posB = cons.porEmpresa.find((p) => p.clientId === 'empresa-b')!;
  const posC = cons.porEmpresa.find((p) => p.clientId === 'empresa-c')!;

  assert.equal(posA.contasPagarPropriasAberto, 4200);
  assert.equal(posA.contasReceberPropriasAberto, 0);
  assert.equal(posA.entradasProprias, 0);

  assert.equal(posB.contasReceberPropriasAberto, 9800);
  assert.equal(posB.contasPagarPropriasAberto, 0);
  assert.equal(posB.aReceberEmAberto, 0, 'Empresa B own receivable must NOT be counted as honorários owed to APEX');

  assert.equal(posC.contasPagarPropriasAberto, 1450);
  assert.equal(posC.contasReceberPropriasAberto, 0);
  assert.equal(posC.entradasProprias, 9500, 'Empresa C inflows = 3500 (bookkeeping) + 6000 (paid own receivable)');
  assert.equal(posC.saidasProprias, 3300, 'Empresa C outflows = 1200 (bookkeeping) + 2100 (paid own payable)');

  // --- E. Individual Dashboards for Empresa A, Empresa B, Empresa C are 100% isolated ---
  const clientA = state.c.find((c) => c.id === 'empresa-a')!;
  const clientB = state.c.find((c) => c.id === 'empresa-b')!;
  const clientC = state.c.find((c) => c.id === 'empresa-c')!;

  const dashA = buildIndividualClientDashboard(clientA, state, TODAY);
  assert.equal(dashA.ownFinancials.pagarEmAberto, 4200);
  assert.equal(dashA.ownFinancials.receberEmAberto, 0);
  assert.equal(dashA.accounting.bookkeepingInMes, 0);

  const dashB = buildIndividualClientDashboard(clientB, state, TODAY);
  assert.equal(dashB.ownFinancials.receberEmAberto, 9800);
  assert.equal(dashB.ownFinancials.pagarEmAberto, 0);
  assert.equal(dashB.billing.totalAberto, 0, 'Empresa B own receivable must NOT leak into APEX honorários billing');
  assert.equal(dashB.accounting.bookkeepingInMes, 0);

  const dashC = buildIndividualClientDashboard(clientC, state, TODAY);
  assert.equal(dashC.ownFinancials.pagarEmAberto, 1450);
  assert.equal(dashC.ownFinancials.pagarPagoMes, 2100);
  assert.equal(dashC.ownFinancials.receberRecebidoMes, 6000);
  assert.equal(dashC.accounting.bookkeepingInMes, 3500);
  assert.equal(dashC.accounting.bookkeepingOutMes, 1200);
  assert.equal(dashC.accounting.bookkeepingNetMes, 2300);

  // Scoped Contas a Pagar / Contas a Receber queries strictly isolate each company
  assert.deepEqual(
    requireCompanyScopedLedgerEntries(state.l, state.c, 'empresa-a', 'p').map((e) => e.id),
    ['emp-a-pay-4200'],
  );
  assert.deepEqual(
    requireCompanyScopedLedgerEntries(state.l, state.c, 'empresa-b', 'p').map((e) => e.id),
    [],
  );
  assert.deepEqual(
    requireCompanyScopedLedgerEntries(state.l, state.c, 'empresa-b', 'r').map((e) => e.id),
    ['emp-b-rec-9800'],
  );
  assert.deepEqual(
    requireCompanyScopedLedgerEntries(state.l, state.c, 'empresa-a', 'r').some((e) => e.id === 'emp-b-rec-9800'),
    false,
  );

  // --- F. Accounting DRE & Balance Sheet isolation (ZERO cross-company posting!) ---
  const apexAutoJournals = buildAutomaticJournalEntriesForClient(state, SELF_OFFICE_CLIENT_ID, TODAY);
  const apexDre = calculateAccountingDre(state.chartAccounts, apexAutoJournals.created, SELF_OFFICE_CLIENT_ID, {
    startDate: '2026-01-01',
    endDate: TODAY,
  });
  const apexBalance = calculateBalanceSheet(state.chartAccounts, apexAutoJournals.created, SELF_OFFICE_CLIENT_ID, TODAY);
  assert.equal(apexDre.receitaBruta, apexFeeAmount, 'APEX DRE Receita Bruta must be ONLY R$ 1.500 (zero Empresa B/C revenue)');
  assert.equal(apexDre.despesasOperacionais, 0, 'APEX DRE Despesas must be R$ 0 (zero Empresa A/C expenses)');
  assert.equal(apexBalance.totalAtivo, apexFeeAmount);

  const empCAutoJournals = buildAutomaticJournalEntriesForClient(state, 'empresa-c', TODAY);
  const empCDre = calculateAccountingDre(state.chartAccounts, empCAutoJournals.created, 'empresa-c', {
    startDate: '2026-01-01',
    endDate: TODAY,
  });
  // Empresa C has bookkeeping +3500/-1200 + own paid receivable 6000 + own paid payable 2100
  assert.equal(empCDre.receitaBruta, 9500);
  assert.equal(empCDre.despesasOperacionais, 3300);
  assert.equal(empCDre.lucroLiquido, 6200);

  // Empresa B has ZERO paid entries, so its DRE must be R$ 0
  const empBAutoJournals = buildAutomaticJournalEntriesForClient(state, 'empresa-b', TODAY);
  assert.equal(empBAutoJournals.created.length, 0);

  // --- G. Reports, Profitability, Cash Flow Charts & Dashboard Export isolation ---
  const apexReport = buildComprehensiveReportsSnapshot(
    state,
    { period: '1', customStart: '', customEnd: '', personFilter: '', planFilter: '', methodFilter: '' },
    TODAY,
  );
  assert.equal(apexReport.totalRec, apexFeeAmount);
  assert.equal(apexReport.totalPrevP, apexOwnPayableAmount, 'APEX report Prev. Pagar must exclude Empresa A R$ 4.200 & Empresa C payables');
  assert.equal(apexReport.totalPago, 0);

  const apexProfitability = buildProfitabilityComparisonReport(
    state,
    { period: '1', customStart: '', customEnd: '', personFilter: '', planFilter: '', methodFilter: '' },
    'cliente',
    'realizado',
    false,
    TODAY,
  );
  assert.equal(apexProfitability.totalReceita, apexFeeAmount);
  assert.equal(apexProfitability.totalCustosDiretos, 0);

  const scopedApexLedger = filterScopedDashboardLedgerEntries(state, null, { includeIntercompany: false });
  const apexCashFlow = buildCashFlowSeries(scopedApexLedger, ['2026-12'], 'previsto');
  assert.equal(apexCashFlow[0].receitas, apexFeeAmount);
  assert.equal(apexCashFlow[0].despesas, apexOwnPayableAmount);

  const exportPayload = buildDashboardExportPayload({
    state,
    overview: apexOverview,
    officeName: 'APEX Inteligência Empresarial',
    activeClient: null,
    today: TODAY,
    chartMode: 'historico',
    cashFlowBasis: 'previsto',
    chartWindow: 6,
    miniTrendWindow: 6,
    forecastIncludeContracts: false,
  });
  const decExport = exportPayload.officeCashFlowSeries.find((p) => p.month === '2026-12')!;
  assert.equal(decExport.receitas, apexFeeAmount);
  assert.equal(decExport.despesas, apexOwnPayableAmount);

  // Individual company scoped state for Empresa A strictly hides Empresa B, Empresa C, and APEX
  const scopedA = scopeAppStateToClient(state, 'empresa-a');
  const overviewA = buildDashboardOverview(scopedA, TODAY);
  assert.equal(overviewA.openPayTotal, 4200);
  assert.equal(
    scopedA.l.some((e) => e.id.startsWith('emp-b-') || e.id.startsWith('emp-c-') || e.id === 'apex-pay-internet'),
    false,
  );
});

test('Legacy financial records are safely normalized with ownerCompanyId without deleting or altering historical amounts', () => {
  const base = ensureSelfOfficeClientInState(createSeededState());
  const legacyState: AppState = {
    ...base,
    c: [
      ...base.c,
      {
        id: 'legacy-emp',
        codigo: 'CLI-900',
        nome: 'Legado Comércio Ltda',
        regime: 'simples_nacional',
        st: 'ativo',
      },
    ],
    l: [
      {
        id: 'leg-pay-office',
        tipo: 'p',
        desc: 'Aluguel Histórico APEX',
        valor: 1800,
        venc: '2026-10-10',
        pago: '2026-10-10',
        cli: '',
      },
      {
        id: 'leg-pay-client',
        tipo: 'p',
        desc: 'Fornecedor Histórico Cliente',
        valor: 3300,
        venc: '2026-10-12',
        pago: '2026-10-12',
        cli: 'legacy-emp',
      },
      {
        id: 'leg-rec-office',
        tipo: 'r',
        desc: 'Honorário Histórico Cliente',
        valor: 950,
        venc: '2026-10-15',
        pago: '2026-10-15',
        cli: 'legacy-emp',
      },
    ],
    m: [],
  };

  const normalized = applyFinancialIntegrationToState(legacyState, TODAY);
  const legOfficePay = normalized.l.find((e) => e.id === 'leg-pay-office')!;
  const legClientPay = normalized.l.find((e) => e.id === 'leg-pay-client')!;
  const legOfficeRec = normalized.l.find((e) => e.id === 'leg-rec-office')!;

  assert.equal(legOfficePay.valor, 1800);
  assert.equal(legOfficePay.ownerCompanyId, SELF_OFFICE_CLIENT_ID);

  assert.equal(legClientPay.valor, 3300);
  assert.equal(legClientPay.ownerCompanyId, 'legacy-emp');

  assert.equal(legOfficeRec.valor, 950);
  assert.equal(legOfficeRec.ownerCompanyId, SELF_OFFICE_CLIENT_ID);

  const officeOnly = filterOfficeOwnedLedgerEntries(normalized.l, normalized.c);
  assert.equal(officeOnly.some((e) => e.id === 'leg-pay-office'), true);
  assert.equal(officeOnly.some((e) => e.id === 'leg-rec-office'), true);
  assert.equal(officeOnly.some((e) => e.id === 'leg-pay-client'), false);
});
