import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeededState } from './finance.ts';
import {
  buildClientsReport,
  buildContractsReport,
  buildDocumentsReport,
  buildHrReport,
  buildPayablesSupplierReport,
  buildReceivablesAgingReport,
  formatCsvContent,
} from './reports.ts';

test('buildReceivablesAgingReport classifies overdue and upcoming receivables', () => {
  const state = createSeededState();
  state.l.push(
    {
      id: 'rec-old',
      tipo: 'r',
      desc: 'Antigo',
      valor: 400,
      venc: '2026-09-01',
      pago: null,
      cli: 'modelo-c1',
    },
    {
      id: 'rec-soon',
      tipo: 'r',
      desc: 'Logo ali',
      valor: 250,
      venc: '2026-11-18',
      pago: null,
      cli: 'modelo-c1',
    },
  );
  const aging = buildReceivablesAgingReport(state.l, '2026-11-16');
  const oldBucket = aging.find((b) => b.key === 'venc_30p');
  const soonBucket = aging.find((b) => b.key === 'vence_3');
  assert.equal(oldBucket?.amount, 400);
  assert.equal(soonBucket?.amount, 250);
});

test('buildPayablesSupplierReport aggregates open, overdue, and paid by supplier', () => {
  const report = buildPayablesSupplierReport(
    [
      {
        id: 'p1',
        tipo: 'p',
        desc: 'Aluguel',
        valor: 2000,
        venc: '2026-11-01',
        pago: null,
        forn: 'Imobiliária',
      },
      {
        id: 'p2',
        tipo: 'p',
        desc: 'Internet',
        valor: 300,
        venc: '2026-11-10',
        pago: '2026-11-10',
        forn: 'Fibra Net',
      },
    ],
    '2026-11-16',
  );
  assert.equal(report.length, 2);
  const imob = report.find((r) => r.supplier === 'Imobiliária');
  assert.equal(imob?.overdueAmount, 2000);
  const fibra = report.find((r) => r.supplier === 'Fibra Net');
  assert.equal(fibra?.paidAmount, 300);
});

test('buildClientsReport & buildContractsReport compute MRR, expirations, and portfolio stats', () => {
  const state = createSeededState();
  state.m[0].fim = '2026-12-01';
  const clientsRep = buildClientsReport(state.c, state.l, state.m, '2026-11-16');
  assert.equal(clientsRep.totalClients, 2);
  assert.equal(clientsRep.totalMrr, 650);

  const contractsRep = buildContractsReport(state.m, state.pl, state.l, state.c, '2026-11-16');
  assert.equal(contractsRep.totalContracts, 1);
  assert.equal(contractsRep.expiring30Count, 1);
  assert.equal(contractsRep.byPlan[0]?.sharePct, 100);
});

test('buildDocumentsReport & buildHrReport compute guides, validity, and payroll', () => {
  const state = createSeededState();
  state.d.push({
    id: 'g1',
    cli: 'modelo-c1',
    nome: 'DAS_11_2026.pdf',
    aid: 'a1',
    url: 'blob:1',
    tam: 500,
    cat: 'guia',
    tp: 'das',
    dir: 'e',
    venc: '2026-11-20',
    valor: 520,
    gst: 'p',
    data: '2026-11-10',
  });

  const docsRep = buildDocumentsReport(state.d, state.clientUploads, state.tp, state.c, '2026-11-16');
  assert.equal(docsRep.guidesCount, 1);
  assert.equal(docsRep.guidesOpenAmount, 520);

  const hrRep = buildHrReport(state.hrEmployees, state.hrRequests, state.c);
  assert.equal(hrRep.activeCount, 1);
  assert.equal(hrRep.totalActivePayroll, 2450);
});

test('formatCsvContent adds UTF-8 BOM and escapes delimiters cleanly', () => {
  const csv = formatCsvContent(['Cliente', 'Valor'], [['Empresa; "A"', 1500]]);
  assert.ok(csv.startsWith('\uFEFFCliente;Valor'));
  assert.ok(csv.includes('"Empresa; ""A""";1500'));
});

test('buildComprehensiveReportsSnapshot and generateReportPdf cover all 7 report tabs and complete PDF booklet', async () => {
  const { buildComprehensiveReportsSnapshot } = await import('./reports.ts');
  const { generateReportPdf } = await import('./reportsPdf.ts');
  const state = createSeededState();

  const sampleClient = state.c.find((c) => c.id === 'modelo-c1') || state.c[0];
  const snapshot = buildComprehensiveReportsSnapshot(
    state,
    {
      period: '6',
      customStart: '',
      customEnd: '',
      personFilter: `c:${sampleClient.id}`,
      planFilter: '',
      methodFilter: '',
    },
    '2026-11-17',
  );

  assert.equal(snapshot.dreRows.length, 6);
  assert.equal(snapshot.clientsReport.totalClients, 1);
  assert.equal(snapshot.contractsReport.totalContracts, 1);
  assert.ok(snapshot.filterSummary.includes(sampleClient.nome));

  const scopes = ['resumo', 'r', 'p', 'clientes', 'contratos', 'documentos', 'rh', 'todos'] as const;
  for (const scope of scopes) {
    const { blob, filename } = await generateReportPdf(snapshot, scope, state.config.prest);
    assert.ok(blob.size > 500, `Expected non-empty PDF for scope ${scope}`);
    assert.ok(filename.endsWith('.pdf'));
    const headerText = await blob.slice(0, 5).text();
    assert.equal(headerText, '%PDF-');
  }
});

test('buildAnnualComparisonData aggregates 12 months, multi-year points, YoY deltas, and filters', async () => {
  const { buildAnnualComparisonData } = await import('./reports.ts');
  const entries = [
    {
      id: 'r-2025',
      tipo: 'r' as const,
      desc: 'Honorário 2025',
      valor: 4000,
      venc: '2025-11-10',
      pago: '2025-11-10',
      cli: 'c1',
      forma: 'Pix',
    },
    {
      id: 'p-2025',
      tipo: 'p' as const,
      desc: 'Despesa 2025',
      valor: 1500,
      venc: '2025-11-15',
      pago: '2025-11-15',
      forn: 'Energia',
      forma: 'Boleto',
    },
    {
      id: 'r-2026-jan',
      tipo: 'r' as const,
      desc: 'Honorário Jan',
      valor: 5000,
      venc: '2026-01-10',
      pago: '2026-01-12',
      cli: 'c1',
      forma: 'Pix',
      mid: 'm1',
    },
    {
      id: 'r-2026-nov',
      tipo: 'r' as const,
      desc: 'Honorário Nov (parcial + aberto)',
      valor: 6000,
      venc: '2026-11-10',
      pago: null,
      cli: 'c1',
      baixas: [{ id: 'b1', data: '2026-11-12', valor: 3500, forma: 'Pix' }],
    },
    {
      id: 'p-2026-nov',
      tipo: 'p' as const,
      desc: 'Folha Nov',
      valor: 2200,
      venc: '2026-11-20',
      pago: '2026-11-20',
      forn: 'Folha',
      forma: 'Transferência',
    },
  ];

  const contracts = [
    {
      id: 'm1',
      cli: 'c1',
      pl: 'plan-gold',
      desc: 'Mensalidade Gold',
      valor: 5000,
      dia: 10,
      ini: '2026-01-01',
    },
  ];

  const realized2026 = buildAnnualComparisonData(
    entries,
    contracts,
    { personFilter: '', planFilter: '', methodFilter: '' },
    2026,
    'realizado',
    '2026-11-17',
  );

  assert.deepEqual(realized2026.availableYears, [2026, 2025]);
  assert.equal(realized2026.monthlyPoints.length, 12);
  assert.equal(realized2026.totalReceitas, 8500);
  assert.equal(realized2026.totalDespesas, 2200);
  assert.equal(realized2026.saldoAnual, 6300);
  assert.equal(realized2026.prevYearTotalReceitas, 4000);
  assert.equal(realized2026.yoyReceitaPct, 112.5);
  assert.equal(realized2026.bestMonth?.monthKey, '2026-01');
  assert.equal(realized2026.yearlyPoints.length, 2);
  assert.equal(realized2026.yearlyPoints[0]?.year, 2025);
  assert.equal(realized2026.yearlyPoints[0]?.saldo, 2500);

  const previsto2026 = buildAnnualComparisonData(
    entries,
    contracts,
    { personFilter: '', planFilter: '', methodFilter: '' },
    2026,
    'previsto',
    '2026-11-17',
  );
  assert.equal(previsto2026.totalReceitas, 11000);
  assert.equal(previsto2026.totalDespesas, 2200);

  const filteredPlan = buildAnnualComparisonData(
    entries,
    contracts,
    { personFilter: '', planFilter: 'plan-gold', methodFilter: '' },
    2026,
    'realizado',
    '2026-11-17',
  );
  assert.equal(filteredPlan.totalReceitas, 5000);
  assert.equal(filteredPlan.totalDespesas, 0);
});

test('buildProfitabilityComparisonReport computes profitability by client and by contract type with exact overhead reconciliation', async () => {
  const { buildProfitabilityComparisonReport } = await import('./reports.ts');
  const mockState = {
    c: [
      { id: 'c1', nome: 'Alfa Comércio Ltda', doc: '11.111.111/0001-11' },
      { id: 'c2', nome: 'Beta Serviços ME', doc: '22.222.222/0001-22' },
    ],
    pl: [
      { id: 'pl-start', nome: 'Plano Start', desc: 'Básico', precos: [{ id: 't1', r: 'Simples', valor: 1000 }] },
      { id: 'pl-pro', nome: 'Plano Business', desc: 'Completo', precos: [{ id: 't2', r: 'Presumido', valor: 3000 }] },
    ],
    m: [
      { id: 'm1', cli: 'c1', pl: 'pl-pro', desc: 'Mensalidade Business', valor: 3000, dia: 10 },
      { id: 'm2', cli: 'c2', pl: 'pl-start', desc: 'Mensalidade Start', valor: 1000, dia: 15 },
    ],
    l: [
      {
        id: 'r1',
        tipo: 'r' as const,
        desc: 'Honorário Alfa',
        valor: 3000,
        venc: '2026-11-10',
        pago: '2026-11-10',
        cli: 'c1',
        mid: 'm1',
        forma: 'Pix',
      },
      {
        id: 'r2',
        tipo: 'r' as const,
        desc: 'Honorário Beta',
        valor: 1000,
        venc: '2026-11-15',
        pago: '2026-11-15',
        cli: 'c2',
        mid: 'm2',
        forma: 'Boleto',
      },
      {
        id: 'r3',
        tipo: 'r' as const,
        desc: 'Consultoria avulsa pendente',
        valor: 2000,
        venc: '2026-11-25',
        pago: null,
        cli: 'c2',
        forma: 'Pix',
      },
      {
        id: 'p-direct-c2',
        tipo: 'p' as const,
        desc: 'Certificado digital reembolsável Beta',
        valor: 600,
        venc: '2026-11-12',
        pago: '2026-11-12',
        cli: 'c2',
        mid: 'm2',
        forn: 'Certificadora',
        forma: 'Pix',
      },
      {
        id: 'p-office',
        tipo: 'p' as const,
        desc: 'Aluguel do escritório',
        valor: 1000,
        venc: '2026-11-05',
        pago: '2026-11-05',
        forn: 'Imobiliária',
        forma: 'Boleto',
      },
    ],
  };

  // 1) By client, realizado, WITH proportional overhead allocation
  // Realized revenue: c1 = 3000 (75%), c2 = 1000 (25%), total = 4000
  // Direct cost: c2 = 600; Office overhead = 1000 -> c1 gets 750, c2 gets 250
  // Net profit: c1 = 2250 (75%), c2 = 150 (15%), total = 2400 (60%)
  const byClientRealized = buildProfitabilityComparisonReport(mockState, {
    groupBy: 'cliente',
    basis: 'realizado',
    allocateOverhead: true,
    lo: '2026-11-01',
    hi: '2026-11-30',
  });

  assert.equal(byClientRealized.rows.length, 2);
  assert.equal(byClientRealized.totalReceita, 4000);
  assert.equal(byClientRealized.totalCustosDiretos, 600);
  assert.equal(byClientRealized.totalDespesasGerais, 1000);
  assert.equal(byClientRealized.totalRateioAplicado, 1000);
  assert.equal(byClientRealized.totalCustos, 1600);
  assert.equal(byClientRealized.totalLucro, 2400);
  assert.equal(byClientRealized.margemGeralPct, 60);
  assert.equal(byClientRealized.topProfitable?.key, 'c1');
  assert.equal(byClientRealized.lowestMargin?.key, 'c2');

  const alfa = byClientRealized.rows.find((r) => r.key === 'c1');
  const beta = byClientRealized.rows.find((r) => r.key === 'c2');
  assert.equal(alfa?.rateioDespesas, 750);
  assert.equal(alfa?.lucro, 2250);
  assert.equal(alfa?.margemPct, 75);
  assert.equal(beta?.custosDiretos, 600);
  assert.equal(beta?.rateioDespesas, 250);
  assert.equal(beta?.lucro, 150);
  assert.equal(beta?.margemPct, 15);

  // 2) By client, realizado, WITHOUT overhead allocation (direct costs only)
  const byClientDirectOnly = buildProfitabilityComparisonReport(mockState, {
    groupBy: 'cliente',
    basis: 'realizado',
    allocateOverhead: false,
    lo: '2026-11-01',
    hi: '2026-11-30',
  });
  assert.equal(byClientDirectOnly.totalRateioAplicado, 0);
  assert.equal(byClientDirectOnly.totalDespesasGerais, 1000);
  assert.equal(byClientDirectOnly.totalCustos, 600);
  assert.equal(byClientDirectOnly.totalLucro, 3400);

  // 3) By contract type, previsto (includes unpaid r3 avulso of 2000!)
  // Previsto revenue: pl-pro = 3000 (50%), pl-start = 1000 (16.7%), __avulso__ = 2000 (33.3%), total = 6000
  // Direct cost: pl-start = 600; Overhead = 1000 -> reconciled exactly to 1000.00
  const byContractPrevisto = buildProfitabilityComparisonReport(mockState, {
    groupBy: 'contrato',
    basis: 'previsto',
    allocateOverhead: true,
    lo: '2026-11-01',
    hi: '2026-11-30',
  });
  assert.equal(byContractPrevisto.rows.length, 3);
  assert.equal(byContractPrevisto.totalReceita, 6000);
  assert.equal(byContractPrevisto.totalRateioAplicado, 1000);
  assert.equal(byContractPrevisto.totalCustos, 1600);
  assert.equal(byContractPrevisto.totalLucro, 4400);

  const proRow = byContractPrevisto.rows.find((r) => r.key === 'pl-pro');
  const avulsoRow = byContractPrevisto.rows.find((r) => r.key === '__avulso__');
  const startRow = byContractPrevisto.rows.find((r) => r.key === 'pl-start');
  assert.equal(proRow?.label, 'Plano Business');
  assert.equal(proRow?.receita, 3000);
  assert.equal(avulsoRow?.label, 'Serviços avulsos / Sem contrato');
  assert.equal(avulsoRow?.receita, 2000);
  assert.equal(startRow?.custosDiretos, 600);
  assert.ok((startRow?.lucro ?? 0) > 0 && (startRow?.lucro ?? 0) < 300);

  // 4) Filtering to a single client preserves fair proportional share of office overhead
  const filteredSingleClient = buildProfitabilityComparisonReport(mockState, {
    groupBy: 'cliente',
    basis: 'realizado',
    allocateOverhead: true,
    lo: '2026-11-01',
    hi: '2026-11-30',
    filters: { personFilter: 'c:c2', planFilter: '', methodFilter: '' },
  });
  assert.equal(filteredSingleClient.rows.length, 1);
  assert.equal(filteredSingleClient.rows[0]?.rateioDespesas, 250);
  assert.equal(filteredSingleClient.rows[0]?.lucro, 150);
});



