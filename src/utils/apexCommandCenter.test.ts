import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildApexCommandCenterMetrics,
  buildIndividualClientDashboard,
  isAccountingFeeLedgerEntry,
  isContractActiveForMrr,
} from './apexCommandCenter';
import { createSeededState } from './finance';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

test('buildApexCommandCenterMetrics separates accounting fees, other revenue, expenses, delinquency, and prevents double counting between state.l and APEX Livro Caixa', () => {
  const state = createSeededState();
  const today = '2026-11-20';

  state.c = [
    ...state.c.filter((c) => c.id === SELF_OFFICE_CLIENT_ID),
    { id: 'cli-a', nome: 'Alfa Comércio Ltda', regime: 'simples_nacional', st: 'ativo' },
    { id: 'cli-b', nome: 'Beta Serviços S/A', regime: 'lucro_presumido', st: 'ativo' },
  ];

  state.m = [
    {
      id: 'ctr-a',
      cli: 'cli-a',
      pl: 'plano-start',
      desc: 'Plano Start',
      valor: 1200,
      dia: 10,
      inicioVigencia: '2026-09-01',
      status: 'ativo',
    },
    {
      id: 'ctr-b',
      cli: 'cli-b',
      pl: 'plano-crescimento',
      desc: 'Plano Crescimento',
      valor: 1800,
      dia: 15,
      inicioVigencia: '2026-11-01',
      status: 'ativo',
    },
    {
      id: 'ctr-cancelado',
      cli: 'cli-b',
      pl: 'plano-essencial',
      desc: 'Contrato cancelado (não deve entrar no MRR)',
      valor: 500,
      dia: 10,
      status: 'cancelado',
    },
  ];

  state.l = [
    // Honorário recebido no mês
    {
      id: 'rec-fee-1',
      tipo: 'r',
      mid: 'ctr-a',
      cli: 'cli-a',
      desc: 'Mensalidade Plano Start 11/2026',
      valor: 1200,
      venc: '2026-11-10',
      pago: '2026-11-10',
      rnum: '0101/2026',
    },
    // Honorário vencido (inadimplência)
    {
      id: 'rec-fee-2',
      tipo: 'r',
      mid: 'ctr-b',
      cli: 'cli-b',
      desc: 'Mensalidade Plano Crescimento 11/2026',
      valor: 1800,
      venc: '2026-11-15',
      pago: null,
    },
    // Outra receita avulsa (não honorário)
    {
      id: 'rec-extra-1',
      tipo: 'r',
      cli: 'cli-a',
      desc: 'Consultoria Tributária Especial',
      categoria: 'Consultoria Avulsa',
      valor: 900,
      venc: '2026-11-12',
      pago: '2026-11-12',
    },
    // Despesa paga no mês
    {
      id: 'pay-1',
      tipo: 'p',
      forn: 'Imobiliária Central',
      desc: 'Aluguel Sede APEX',
      valor: 1500,
      venc: '2026-11-05',
      pago: '2026-11-05',
    },
    // Despesa em aberto no mês
    {
      id: 'pay-2',
      tipo: 'p',
      forn: 'Software Contábil',
      desc: 'Licença ERP',
      valor: 400,
      venc: '2026-11-25',
      pago: null,
    },
  ];

  // Bookkeeping for APEX:
  // 1) Duplicate of rec-fee-1 (same date + amount + entrada) -> MUST BE DEDUPLICATED
  // 2) Duplicate of pay-1 (same date + amount + saida) -> MUST BE DEDUPLICATED
  // 3) Unique extra entry not in state.l (R$ 300 entrada) -> MUST BE INCLUDED ONCE
  state.bookkeepingEntries = [
    {
      id: 'bk-dup-in',
      cli: SELF_OFFICE_CLIENT_ID,
      data: '2026-11-10',
      tipo: 'entrada',
      categoria: 'Honorários Contábeis',
      descricao: 'Recebimento Alfa',
      documentoRef: '0101/2026',
      valor: 1200,
      status: 'efetivado',
    },
    {
      id: 'bk-dup-out',
      cli: SELF_OFFICE_CLIENT_ID,
      data: '2026-11-05',
      tipo: 'saida',
      categoria: 'Aluguel',
      descricao: 'Aluguel sede',
      valor: 1500,
      status: 'efetivado',
    },
    {
      id: 'bk-extra-in',
      cli: SELF_OFFICE_CLIENT_ID,
      data: '2026-11-18',
      tipo: 'entrada',
      categoria: 'Rendimento Financeiro',
      descricao: 'Rendimento aplicação CDB',
      valor: 300,
      status: 'efetivado',
    },
  ];

  const metrics = buildApexCommandCenterMetrics(state, today);

  // Deduplication verified
  assert.equal(metrics.financial.deduplicatedBookkeepingCount, 2);
  assert.equal(metrics.financial.extraBookkeepingInflowsMes, 300);
  assert.equal(metrics.financial.extraBookkeepingOutflowsMes, 0);

  // Revenue breakdown (NO double counting of the R$ 1.200!)
  assert.equal(metrics.financial.honorariosCompetencia, 3000); // 1200 + 1800
  assert.equal(metrics.financial.outrasReceitasCompetencia, 1200); // 900 + 300
  assert.equal(metrics.financial.faturamentoRealMes, 4200); // 3000 + 1200

  // Realized inflows & outflows (NO double counting of R$ 1.200 or R$ 1.500!)
  assert.equal(metrics.financial.honorariosRecebidosMes, 1200);
  assert.equal(metrics.financial.outrasReceitasRecebidasMes, 1200); // 900 + 300
  assert.equal(metrics.financial.valoresRecebidosMes, 2400); // 1200 + 900 + 300
  assert.equal(metrics.financial.recebidoPct, 57); // Math.round(2400 / 4200 * 100)
  assert.equal(metrics.financial.despesasPagasMes, 1500);
  assert.equal(metrics.financial.despesasCompetenciaMes, 1900); // 1500 + 400
  assert.equal(metrics.financial.resultadoFinanceiroCaixa, 900); // 2400 - 1500
  assert.equal(metrics.financial.resultadoFinanceiroCompetencia, 2300); // 4200 - 1900

  // Delinquency
  assert.equal(metrics.financial.inadimplenciaTotal, 1800);
  assert.equal(metrics.financial.inadimplenciaTitulosCount, 1);
  assert.equal(metrics.financial.clientesInadimplentesCount, 1);

  // MRR strictly excludes canceled contracts
  assert.equal(metrics.financial.mrrAtivo, 3000); // 1200 + 1800 (excludes 500 canceled)
  assert.equal(metrics.financial.activeContractsCount, 2);

  // Portfolio strictly excludes APEX self-office client
  assert.equal(metrics.portfolio.totalExternalClients, 2);
  assert.equal(metrics.portfolio.activeExternalClients, 2);
  assert.equal(metrics.portfolio.overdueExternalClients, 1);
  assert.equal(metrics.portfolio.onTimeExternalClients, 1);
  assert.equal(metrics.portfolio.adimplenciaPct, 50);
  assert.equal(metrics.portfolio.newClientsCurrentMonth, 1); // cli-b started in 2026-11

  // Integrated APEX accounting points to selfClient and produces balanced Balance Sheet
  assert.equal(metrics.accounting.selfClient?.id, SELF_OFFICE_CLIENT_ID);
  assert.equal(metrics.accounting.balancoIntegrado.balanced, true);
  assert.ok(metrics.accounting.dreIntegrada.receitaBruta >= 2400);
});

test('buildIndividualClientDashboard strictly isolates each client data with zero cross-tenant leakage', () => {
  const state = createSeededState();
  const today = '2026-11-20';
  const clientA = { id: 'cli-a', nome: 'Empresa A', regime: 'simples_nacional' as const, st: 'ativo' as const };
  const clientB = { id: 'cli-b', nome: 'Empresa B', regime: 'lucro_real' as const, st: 'ativo' as const };
  state.c.push(clientA, clientB);

  state.l = [
    { id: 'la-1', tipo: 'r', cli: 'cli-a', desc: 'Honorário A', valor: 1000, venc: '2026-11-10', pago: null },
    { id: 'lb-1', tipo: 'r', cli: 'cli-b', desc: 'Honorário B', valor: 9999, venc: '2026-11-10', pago: null },
  ];
  state.fiscalInvoices = [
    {
      id: 'nf-a',
      cli: 'cli-a',
      modeloXml: 'NFSe',
      direcao: 'saida',
      numero: '100',
      dataEmissao: '2026-11-08',
      competencia: '2026-11',
      emitenteNome: 'Empresa A',
      emitenteDoc: '11111111000111',
      destinatarioNome: 'Tomador A',
      destinatarioDoc: '22222222000122',
      valorProdutos: 0,
      valorServicos: 5500,
      valorTotal: 5500,
      vICMS: 0,
      vIPI: 0,
      vPIS: 0,
      vCOFINS: 0,
      vISS: 275,
      vIR: 0,
      vCSLL: 0,
      vINSS: 0,
      criadoEm: '2026-11-08',
    },
    {
      id: 'nf-b',
      cli: 'cli-b',
      modeloXml: 'NFe',
      direcao: 'saida',
      numero: '200',
      dataEmissao: '2026-11-08',
      competencia: '2026-11',
      emitenteNome: 'Empresa B',
      emitenteDoc: '33333333000133',
      destinatarioNome: 'Tomador B',
      destinatarioDoc: '44444444000144',
      valorProdutos: 88000,
      valorServicos: 0,
      valorTotal: 88000,
      vICMS: 10560,
      vIPI: 0,
      vPIS: 1452,
      vCOFINS: 6688,
      vISS: 0,
      vIR: 0,
      vCSLL: 0,
      vINSS: 0,
      criadoEm: '2026-11-08',
    },
  ];

  const dashA = buildIndividualClientDashboard(clientA, state, today);
  assert.equal(dashA.isSelfOffice, false);
  assert.equal(dashA.billing.totalAberto, 1000);
  assert.equal(dashA.billing.totalEmAtraso, 1000);
  assert.equal(dashA.fiscal.invoicesCount, 1);
  assert.equal(dashA.fiscal.saidasTotal, 5500);

  const apexClient = state.c.find((c) => c.id === SELF_OFFICE_CLIENT_ID)!;
  const dashApex = buildIndividualClientDashboard(apexClient, state, today);
  assert.equal(dashApex.isSelfOffice, true);
  assert.equal(dashApex.statusLabel, 'Escritório Próprio');
});

test('helper classifiers identify accounting fees and active MRR contracts accurately', () => {
  assert.equal(
    isAccountingFeeLedgerEntry({
      id: '1',
      tipo: 'r',
      desc: 'Serviço avulso',
      valor: 500,
      venc: '2026-11-10',
      pago: null,
      mid: 'ctr-1',
    }),
    true,
  );
  assert.equal(
    isAccountingFeeLedgerEntry({
      id: '2',
      tipo: 'r',
      desc: 'Consultoria pontual',
      categoria: 'Consultoria',
      valor: 500,
      venc: '2026-11-10',
      pago: null,
    }),
    false,
  );
  assert.equal(
    isContractActiveForMrr(
      { id: 'c1', cli: 'x', pl: 'p1', desc: 'A', valor: 1000, dia: 10, status: 'suspenso' },
      '2026-11-20',
    ),
    false,
  );
  assert.equal(
    isContractActiveForMrr(
      { id: 'c2', cli: 'x', pl: 'p1', desc: 'B', valor: 1000, dia: 10, status: 'ativo' },
      '2026-11-20',
    ),
    true,
  );
});
