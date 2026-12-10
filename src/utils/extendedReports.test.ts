import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import {
  buildClientExecutiveDossierReport,
  buildCommercialSupportReport,
  buildFiscalAccountingReport,
  buildHonorariosAnalysisReport,
  buildHorizonMonths,
  buildOperationalSatisfactionReport,
} from './extendedReports';
import { buildComprehensiveReportsSnapshot } from './reports';
import { generateReportPdf } from './reportsPdf';
import { resolveDocumentAccountant } from './accountants';

test('buildHorizonMonths returns expected month sequences', () => {
  const m6 = buildHorizonMonths([], '6m', '2026-05-15');
  assert.deepEqual(m6, ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05']);

  const mYear = buildHorizonMonths([], 'ano_atual', '2026-05-15');
  assert.equal(mYear.length, 12);
  assert.equal(mYear[0], '2026-01');
  assert.equal(mYear[11], '2026-12');
});

test('buildHonorariosAnalysisReport accurately compares projected active contracts vs realized billing', () => {
  const state = createSeededState();
  state.c = [
    { id: 'c1', nome: 'Alpha Ltda', doc: '11.111.111/0001-11', st: 'ativo' },
    { id: 'c2', nome: 'Beta ME', doc: '22.222.222/0001-22', st: 'ativo' },
    { id: 'c3', nome: 'Gamma Inativa', doc: '33.333.333/0001-33', st: 'inativo' },
  ];
  state.pl = [
    { id: 'p1', nome: 'Plano Essencial', desc: '', precos: [{ id: 't1', r: 'Padrão', valor: 1000 }] },
    { id: 'p2', nome: 'Plano Premium', desc: '', precos: [{ id: 't2', r: 'Padrão', valor: 2500 }] },
  ];
  state.m = [
    { id: 'm1', cli: 'c1', pl: 'p1', desc: 'Mensalidade Alpha', valor: 1000, dia: 10 },
    {
      id: 'm2',
      cli: 'c2',
      pl: 'p2',
      desc: 'Mensalidade Beta',
      valor: 2500,
      dia: 15,
      fim: '2026-03-31',
    },
    { id: 'm3', cli: 'c3', pl: 'p1', desc: 'Contrato Inativo', valor: 900, dia: 5 },
  ];
  state.l = [
    // Mar/2026: m1 paid 1000, m2 paid 2500, plus 500 avulso paid
    {
      id: 'l1',
      tipo: 'r',
      cli: 'c1',
      mid: 'm1',
      desc: 'Hon Mar',
      valor: 1000,
      venc: '2026-03-10',
      pago: '2026-03-09',
      forma: 'PIX',
    },
    {
      id: 'l2',
      tipo: 'r',
      cli: 'c2',
      mid: 'm2',
      desc: 'Hon Mar',
      valor: 2500,
      venc: '2026-03-15',
      pago: '2026-03-15',
      forma: 'Boleto',
    },
    {
      id: 'l3',
      tipo: 'r',
      cli: 'c1',
      desc: 'Serviço avulso Alteração',
      valor: 500,
      venc: '2026-03-20',
      pago: '2026-03-21',
      forma: 'PIX',
    },
    // Apr/2026: m2 expired in Mar, so only m1 (1000) is projected; partial payment of 600 realized
    {
      id: 'l4',
      tipo: 'r',
      cli: 'c1',
      mid: 'm1',
      desc: 'Hon Abr',
      valor: 1000,
      venc: '2026-04-10',
      pago: null,
      baixas: [{ id: 'b1', data: '2026-04-12', valor: 600, forma: 'PIX' }],
    },
  ];

  const report = buildHonorariosAnalysisReport(
    state,
    { months: ['2026-03', '2026-04'] },
    '2026-04-20',
  );

  // Active MRR in Apr/2026 excludes expired m2 and inactive client c3
  assert.equal(report.contratosAtivos, 1);
  assert.equal(report.mrrAtivo, 1000);
  assert.equal(report.arrProjetado, 12000);

  // March: contracts projected 3500 + avulso 500 = 4000; realized = 4000 -> 100%
  const mar = report.monthlyRows[0];
  assert.equal(mar.projetadoContratos, 3500);
  assert.equal(mar.faturadoAvulso, 500);
  assert.equal(mar.projetadoTotal, 4000);
  assert.equal(mar.realizadoTotal, 4000);
  assert.equal(mar.taxaRealizacaoPct, 100);

  // April: contracts projected 1000, realized 600 -> 60%, variacao -400
  const abr = report.monthlyRows[1];
  assert.equal(abr.projetadoContratos, 1000);
  assert.equal(abr.projetadoTotal, 1000);
  assert.equal(abr.realizadoTotal, 600);
  assert.equal(abr.variacao, -400);
  assert.equal(abr.taxaRealizacaoPct, 60);

  // Totals across Mar + Apr
  assert.equal(report.totalProjetadoPeriodo, 5000);
  assert.equal(report.totalRealizadoPeriodo, 4600);
  assert.equal(report.variacaoTotal, -400);
  assert.equal(report.taxaRealizacaoGeralPct, 92);

  // Plan breakdown includes Essencial, Premium, and Serviços avulsos
  assert.ok(report.byPlan.some((p) => p.planId === 'p1' && p.projetadoPeriodo === 2000 && p.realizadoPeriodo === 1600));
  assert.ok(report.byPlan.some((p) => p.planId === 'p2' && p.projetadoPeriodo === 2500 && p.realizadoPeriodo === 2500));
  assert.ok(report.byPlan.some((p) => p.planId === '__avulso__' && p.realizadoPeriodo === 500));
});

test('buildFiscalAccountingReport aggregates invoices, bookkeeping, journals, reminders, inventory and MEI', () => {
  const state = createSeededState();
  state.c = [{ id: 'c1', nome: 'Comércio Sol', doc: '12.345.678/0001-99', st: 'ativo' }];
  state.journalEntries = [];
  state.taxReminders = [];
  state.meiMonthlyReports = [];
  state.fiscalInvoices = [
    {
      id: 'nf1',
      cli: 'c1',
      modeloXml: 'NFe',
      direcao: 'saida',
      numero: '101',
      dataEmissao: '2026-04-05',
      competencia: '2026-04',
      emitenteNome: 'Comércio Sol',
      emitenteDoc: '12345678000199',
      destinatarioNome: 'Cliente X',
      destinatarioDoc: '99999999000199',
      valorProdutos: 5000,
      valorServicos: 0,
      valorTotal: 5000,
      vICMS: 600,
      vIPI: 0,
      vPIS: 32.5,
      vCOFINS: 150,
      vISS: 0,
      vIR: 0,
      vCSLL: 0,
      vINSS: 0,
      criadoEm: '2026-04-05',
    },
  ];
  state.bookkeepingEntries = [
    { id: 'b1', cli: 'c1', data: '2026-04-06', tipo: 'entrada', categoria: 'Vendas', descricao: 'Venda', valor: 4000 },
    { id: 'b2', cli: 'c1', data: '2026-04-08', tipo: 'saida', categoria: 'Aluguel', descricao: 'Aluguel', valor: 1500 },
  ];
  state.inventoryItems = [
    {
      id: 'i1',
      cli: 'c1',
      dataBase: '2026-04-30',
      codigo: 'SKU1',
      descricao: 'Produto A',
      classificacao: 'mercadoria_revenda',
      unidade: 'UN',
      quantidade: 10,
      valorUnitario: 120,
      atualizadoEm: '2026-04-10',
    },
  ];

  const fiscal = buildFiscalAccountingReport(state, '', '2026-04-01', '2026-04-30', '2026-04-20');
  assert.equal(fiscal.totalNotasCount, 1);
  assert.equal(fiscal.totalSaidasFiscais, 5000);
  assert.equal(fiscal.totalImpostosDestacados, 782.5);
  assert.equal(fiscal.livroCaixaSaldo, 2500);
  assert.equal(fiscal.inventoryTotalValue, 1200);
  assert.equal(fiscal.byClient.length, 1);
});

test('buildCommercialSupportReport and buildOperationalSatisfactionReport compute funnels, KPIs and NPS', () => {
  const state = createSeededState();
  state.c = [{ id: 'c1', nome: 'Tech Ltda', doc: '11.111.111/0001-01', st: 'ativo' }];
  state.quotes = [
    {
      id: 'q1',
      numero: 'ORC-001',
      cli: 'c1',
      destinatarioNome: 'Tech Ltda',
      titulo: 'Abertura Filial',
      itens: [{ id: 'it1', descricao: 'Serviço', quantidade: 1, valorUnitario: 2000 }],
      desconto: 0,
      subtotal: 2000,
      total: 2000,
      validadeDias: 15,
      dataEmissao: '2026-04-02',
      dataValidade: '2026-04-17',
      status: 'aprovado',
      enviadoParaAreaCliente: true,
      criadoEm: 1,
    },
    {
      id: 'q2',
      numero: 'ORC-002',
      cli: 'c1',
      destinatarioNome: 'Tech Ltda',
      titulo: 'Balanço',
      itens: [{ id: 'it2', descricao: 'Balanço', quantidade: 1, valorUnitario: 1500 }],
      desconto: 0,
      subtotal: 1500,
      total: 1500,
      validadeDias: 15,
      dataEmissao: '2026-04-04',
      dataValidade: '2026-04-19',
      status: 'cancelado',
      criadoEm: 2,
    },
  ];
  state.clientFeedbacks = [
    { id: 'f1', cli: 'c1', nota: 5, categoria: 'atendimento', criadoEm: 1 },
    { id: 'f2', cli: 'c1', nota: 4, categoria: 'agilidade', criadoEm: 2 },
  ];

  const commercial = buildCommercialSupportReport(state, '', '2026-04-01', '2026-04-30');
  assert.equal(commercial.quotesTotal, 2);
  assert.equal(commercial.quotesApprovedCount, 1);
  assert.equal(commercial.quotesApprovedValue, 2000);
  assert.equal(commercial.quoteConversionPct, 50);
  assert.equal(commercial.quotesSentToPortalCount, 1);

  const operational = buildOperationalSatisfactionReport(state, '', '2026-04-20');
  assert.equal(operational.feedbacksCount, 2);
  assert.equal(operational.avgSatisfactionRating, 4.5);
  assert.equal(operational.promotersPct, 100);
});

test('buildClientExecutiveDossierReport builds complete 360 client report and generateReportPdf outputs valid PDFs for all new scopes', async () => {
  const state = createSeededState();
  const refToday = '2026-05-15';
  const snapshot = buildComprehensiveReportsSnapshot(
    state,
    {
      period: '6',
      customStart: '',
      customEnd: '',
      personFilter: '',
      planFilter: '',
      methodFilter: '',
    },
    refToday,
  );

  const firstClientId = state.c[0]?.id || '';
  const dossier = buildClientExecutiveDossierReport(state, firstClientId, snapshot.months, refToday);
  assert.ok(dossier.client !== null);
  assert.equal(dossier.clientName, state.c[0].nome);
  assert.equal(dossier.monthlyFeeHistory.length, snapshot.months.length);

  const accountant = resolveDocumentAccountant(state);
  const newScopes = [
    'honorarios',
    'fiscal_contabil',
    'comercial_apoio',
    'operacional_cliente',
    'dossie_cliente',
    'todos',
  ] as const;

  for (const scope of newScopes) {
    const { blob, filename } = await generateReportPdf(
      snapshot,
      scope,
      state.config.prest,
      accountant,
    );
    assert.ok(filename.endsWith('.pdf'), `filename should end with .pdf for ${scope}`);
    assert.ok(blob.size > 500, `PDF blob should be non-empty for ${scope}`);
    const header = (await blob.text()).slice(0, 5);
    assert.equal(header, '%PDF-', `Valid PDF header expected for ${scope}`);
  }
});
