import test from 'node:test';
import assert from 'node:assert/strict';
import { AppState, Client, JournalEntry, JournalEntryLine } from '../types/apex';
import { resolveDocumentAccountant } from './accountants';
import {
  calculateBalanceSheet,
  DEFAULT_CHART_OF_ACCOUNTS,
} from './accounting';
import { buildAreClosingJournalEntry } from './accountingBooks';
import {
  buildDfcCsv,
  buildDmplDlpaCsv,
  calculateDfcReport,
  calculateDmplDlpaReport,
} from './advancedStatements';
import {
  generateDfcPdf,
  generateDmplDlpaPdf,
  generateSpedValidationReportPdf,
} from './advancedStatementsPdf';
import { createSeededState } from './finance';
import {
  generateSpedEcdTxt,
  generateSpedEcfTxt,
  validateSpedCompliance,
} from './spedExport';

const makeLine = (
  id: string,
  accountCode: string,
  tipo: 'D' | 'C',
  valor: number,
): JournalEntryLine => {
  const acc = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.codigo === accountCode);
  return {
    id,
    accountId: acc?.id || `acc-${accountCode}`,
    accountCode,
    accountName: acc?.nome || accountCode,
    tipo,
    valor,
  };
};

const makeTestClient = (overrides: Partial<Client> = {}): Client => ({
  id: 'cli-f3-test',
  nome: 'Indústria & Serviços Horizonte Ltda',
  doc: '12.345.678/0001-90',
  regime: 'lucro_presumido',
  cnae: '6920-6/01',
  email: 'contato@horizonte.com.br',
  tel: '(11) 99999-1234',
  st: 'ativo',
  ...overrides,
});

const buildSampleEntries = (clientId: string): JournalEntry[] => [
  // 1) Abertura / Integralização de Capital Social em 2025 (período anterior)
  {
    id: 'je-open-2025',
    cli: clientId,
    numero: '0001',
    data: '2025-12-15',
    historico: 'Integralização inicial de Capital Social em conta bancária',
    origem: 'abertura',
    criadoEm: '2025-12-15',
    lines: [
      makeLine('l1', '1.1.01.02', 'D', 50000),
      makeLine('l2', '2.3.01.01', 'C', 50000),
    ],
  },
  // 2) Receita de serviços recebida parte à vista e parte a prazo em 2026-01
  {
    id: 'je-rev-2026',
    cli: clientId,
    numero: '0002',
    data: '2026-01-20',
    historico: 'Prestação de serviços de consultoria NF 101',
    origem: 'manual',
    criadoEm: '2026-01-20',
    lines: [
      makeLine('l3', '1.1.01.02', 'D', 30000),
      makeLine('l4', '1.1.02.01', 'D', 10000),
      makeLine('l5', '3.1.01.01', 'C', 40000),
    ],
  },
  // 3) Despesa operacional paga e provisão de fornecedores em 2026-02
  {
    id: 'je-exp-2026',
    cli: clientId,
    numero: '0003',
    data: '2026-02-10',
    historico: 'Despesas administrativas e fornecedores',
    origem: 'manual',
    criadoEm: '2026-02-10',
    lines: [
      makeLine('l6', '4.1.01.01', 'D', 15000),
      makeLine('l7', '1.1.01.02', 'C', 12000),
      makeLine('l8', '2.1.01.01', 'C', 3000),
    ],
  },
  // 4) Atividade de Investimento: Aquisição de equipamento imobilizado à vista
  {
    id: 'je-inv-2026',
    cli: clientId,
    numero: '0004',
    data: '2026-02-18',
    historico: 'Aquisição de servidores e computadores (Imobilizado)',
    origem: 'manual',
    criadoEm: '2026-02-18',
    lines: [
      makeLine('l9', '1.2.01.01', 'D', 8000),
      makeLine('l10', '1.1.01.02', 'C', 8000),
    ],
  },
  // 5) Atividade de Financiamento: Aumento de capital + Empréstimo LP + Distribuição de lucros
  {
    id: 'je-fin-cap-2026',
    cli: clientId,
    numero: '0005',
    data: '2026-03-05',
    historico: 'Aumento de Capital Social integralizado pelos sócios',
    origem: 'manual',
    criadoEm: '2026-03-05',
    lines: [
      makeLine('l11', '1.1.01.02', 'D', 10000),
      makeLine('l12', '2.3.01.01', 'C', 10000),
    ],
  },
  {
    id: 'je-fin-loan-2026',
    cli: clientId,
    numero: '0006',
    data: '2026-03-10',
    historico: 'Captação de financiamento bancário de longo prazo',
    origem: 'manual',
    criadoEm: '2026-03-10',
    lines: [
      makeLine('l13', '1.1.01.02', 'D', 20000),
      makeLine('l14', '2.2.01.01', 'C', 20000),
    ],
  },
  {
    id: 'je-fin-div-2026',
    cli: clientId,
    numero: '0007',
    data: '2026-03-20',
    historico: 'Distribuição antecipada de lucros aos sócios',
    origem: 'manual',
    criadoEm: '2026-03-20',
    lines: [
      makeLine('l15', '2.3.02.01', 'D', 5000),
      makeLine('l16', '1.1.01.02', 'C', 5000),
    ],
  },
];

// =============================================================================
// 1. DFC (MÉTODO INDIRETO) — RECONCILIAÇÃO ANTES E APÓS ARE
// =============================================================================

test('DFC reconciles cash exactly before ARE across Operating, Investing, and Financing activities', () => {
  const clientId = 'cli-f3-test';
  const entries = buildSampleEntries(clientId);

  const dfc = calculateDfcReport(DEFAULT_CHART_OF_ACCOUNTS, entries, clientId, {
    startDate: '2026-01-01',
    endDate: '2026-03-31',
  });

  // Cash flow check:
  // Opening cash = 50,000
  // Net Income = 40,000 - 15,000 = 25,000
  // Working capital: -10,000 (Receivables increase) + 3,000 (Payables increase) => Operating = 18,000
  // Investing: -8,000 (PPE acquisition)
  // Financing: +10,000 (Capital) + 20,000 (LT Loan) - 5,000 (Dividends) = +25,000
  // Net Cash Change = 18,000 - 8,000 + 25,000 = +35,000 => Closing Cash = 85,000
  assert.equal(dfc.caixaInicial, 50000);
  assert.equal(dfc.lucroLiquidoPeriodo, 25000);
  assert.equal(dfc.fluxoOperacional, 18000);
  assert.equal(dfc.fluxoInvestimento, -8000);
  assert.equal(dfc.fluxoFinanciamento, 25000);
  assert.equal(dfc.variacaoLiquidaCaixa, 35000);
  assert.equal(dfc.caixaFinal, 85000);
  assert.equal(dfc.conciliado, true);
  assert.equal(dfc.diferencaConciliacao, 0);

  const csv = buildDfcCsv(dfc, '01/2026 a 03/2026');
  assert.ok(csv.includes('Operacionais'));
  assert.ok(csv.includes('Investimento'));
  assert.ok(csv.includes('Financiamento'));
});

test('DFC preserves Net Income and stays 100% reconciled AFTER ARE closing entry', () => {
  const clientId = 'cli-f3-test';
  const entries = buildSampleEntries(clientId);

  const areBuilt = buildAreClosingJournalEntry({
    accounts: DEFAULT_CHART_OF_ACCOUNTS,
    entries,
    clientId,
    closingDate: '2026-03-31',
  });
  assert.ok(areBuilt.entry, 'ARE closing entry should be built');

  const entriesWithAre: JournalEntry[] = [...entries, areBuilt.entry];
  const dfcAfterAre = calculateDfcReport(DEFAULT_CHART_OF_ACCOUNTS, entriesWithAre, clientId, {
    startDate: '2026-01-01',
    endDate: '2026-03-31',
  });

  // Even after ARE zeroes revenue/expense accounts and credits 2.3.02.01 by 25,000,
  // DFC must NOT double-count ARE in Financing and must keep exact reconciliation!
  assert.equal(dfcAfterAre.lucroLiquidoPeriodo, 25000);
  assert.equal(dfcAfterAre.fluxoOperacional, 18000);
  assert.equal(dfcAfterAre.fluxoInvestimento, -8000);
  assert.equal(dfcAfterAre.fluxoFinanciamento, 25000);
  assert.equal(dfcAfterAre.caixaFinal, 85000);
  assert.equal(dfcAfterAre.conciliado, true);
  assert.equal(dfcAfterAre.diferencaConciliacao, 0);
});

// =============================================================================
// 2. DMPL & DLPA — RECONCILIAÇÃO COM BALANÇO PATRIMONIAL
// =============================================================================

test('DMPL and DLPA reconcile 100% with Balance Sheet Patrimonio Liquido before and after ARE', () => {
  const clientId = 'cli-f3-test';
  const entries = buildSampleEntries(clientId);

  const dmplBefore = calculateDmplDlpaReport(DEFAULT_CHART_OF_ACCOUNTS, entries, clientId, {
    startDate: '2026-01-01',
    endDate: '2026-03-31',
  });
  const bsBefore = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entries, clientId, '2026-03-31');
  const bsBeforePl = bsBefore.patrimonioLiquido.reduce((s, r) => s + r.valor, 0);

  // Opening PL = 50,000; +10,000 Capital; +25,000 Profit; -5,000 Dividends => Closing PL = 80,000
  assert.equal(dmplBefore.plInicial, 50000);
  assert.equal(dmplBefore.plFinal, 80000);
  assert.equal(bsBeforePl, 80000);
  assert.equal(dmplBefore.conciliadoComBalanco, true);

  // Now post ARE and verify reconciliation remains exact
  const areBuilt = buildAreClosingJournalEntry({
    accounts: DEFAULT_CHART_OF_ACCOUNTS,
    entries,
    clientId,
    closingDate: '2026-03-31',
  });
  assert.ok(areBuilt.entry);
  const entriesWithAre: JournalEntry[] = [...entries, areBuilt.entry];

  const dmplAfter = calculateDmplDlpaReport(DEFAULT_CHART_OF_ACCOUNTS, entriesWithAre, clientId, {
    startDate: '2026-01-01',
    endDate: '2026-03-31',
  });
  const bsAfter = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, entriesWithAre, clientId, '2026-03-31');
  const bsAfterPl = bsAfter.patrimonioLiquido.reduce((s, r) => s + r.valor, 0);

  assert.equal(dmplAfter.plFinal, 80000);
  assert.equal(bsAfterPl, 80000);
  assert.equal(dmplAfter.conciliadoComBalanco, true);

  const csvDmpl = buildDmplDlpaCsv(dmplAfter, 'dmpl');
  const csvDlpa = buildDmplDlpaCsv(dmplAfter, 'dlpa');
  assert.ok(csvDmpl.includes('Capital Social'));
  assert.ok(csvDlpa.includes('Saldos Finais') || csvDlpa.includes('Saldo Final'));
});

// =============================================================================
// 3. PRÉ-VALIDAÇÃO PVA SPED & GERAÇÃO ESTRUTURADA ECD / ECF (.TXT)
// =============================================================================

const verifyBlock9Integrity = (content: string) => {
  const lines = content.split(/\r?\n/).filter((l) => l.length > 0);
  const lastLine = lines[lines.length - 1];
  assert.equal(lastLine, `|9999|${lines.length}|`, '9999 must equal exact total line count');

  // Verify 9990 equals count of lines starting with |9
  const block9Lines = lines.filter((l) => l.startsWith('|9'));
  const line9990 = lines.find((l) => l.startsWith('|9990|'));
  assert.equal(line9990, `|9990|${block9Lines.length}|`, '9990 must equal exact Block 9 line count');

  // Verify every block closing register (X990) matches its block line count
  for (const blk of ['0', 'I', 'J', 'K', 'P']) {
    const blkLines = lines.filter((l) => l.startsWith(`|${blk}`));
    if (blkLines.length === 0) continue;
    const closer = lines.find((l) => l.startsWith(`|${blk}990|`));
    assert.equal(
      closer,
      `|${blk}990|${blkLines.length}|`,
      `${blk}990 must equal exact Block ${blk} line count`,
    );
  }

  // Verify every 9900 register tally matches actual occurrences in the entire file
  const actualCounts = new Map<string, number>();
  for (const ln of lines) {
    const reg = ln.split('|')[1];
    actualCounts.set(reg, (actualCounts.get(reg) || 0) + 1);
  }
  const reg9900Lines = lines.filter((l) => l.startsWith('|9900|'));
  for (const ln of reg9900Lines) {
    const parts = ln.split('|');
    const regName = parts[2];
    const declaredCount = Number(parts[3]);
    assert.equal(
      declaredCount,
      actualCounts.get(regName),
      `9900 count for register ${regName} must match exact occurrences`,
    );
  }
};

test('SPED PVA pre-validator flags errors on invalid CNPJ or unbalanced entries and passes on valid client', () => {
  const baseState: AppState = createSeededState();
  const client = makeTestClient();
  const entries = buildSampleEntries(client.id);
  const state: AppState = {
    ...baseState,
    c: [client, ...baseState.c],
    journalEntries: [...entries, ...(baseState.journalEntries || [])],
  };
  const accountant = resolveDocumentAccountant(state);

  const reportOk = validateSpedCompliance({
    state,
    client,
    accountant,
    ano: 2026,
  });
  assert.equal(reportOk.checks.length, 8);
  assert.equal(reportOk.errorCount, 0);
  assert.equal(reportOk.readyForExport, true);

  // Introduce invalid CNPJ + unbalanced journal entry
  const brokenClient = makeTestClient({ doc: '123' });
  const brokenEntry: JournalEntry = {
    id: 'je-broken',
    cli: brokenClient.id,
    numero: '9999',
    data: '2026-04-01',
    historico: 'Lançamento desbalanceado',
    origem: 'manual',
    criadoEm: '2026-04-01',
    lines: [
      makeLine('b1', '1.1.01.02', 'D', 1000),
      makeLine('b2', '3.1.01.01', 'C', 500),
    ],
  };
  const reportErr = validateSpedCompliance({
    state: {
      ...state,
      journalEntries: [...entries, brokenEntry],
    },
    client: brokenClient,
    accountant,
    ano: 2026,
  });
  assert.ok(reportErr.errorCount >= 2, 'Should catch invalid CNPJ and unbalanced journal entry');
  assert.equal(reportErr.readyForExport, false);
});

test('SPED ECD (.txt) generates valid pipe-delimited blocks 0, I, J, 9 with exact 9900/9990/9999 tallies', () => {
  const baseState = createSeededState();
  const client = makeTestClient();
  const entries = buildSampleEntries(client.id);
  const state: AppState = {
    ...baseState,
    c: [client, ...baseState.c],
    journalEntries: [...entries, ...(baseState.journalEntries || [])],
  };
  const accountant = resolveDocumentAccountant(state);

  const ecd = generateSpedEcdTxt({
    state,
    client,
    accountant,
    ano: 2026,
    forma: 'G',
  });

  assert.equal(ecd.kind, 'ECD');
  assert.ok(ecd.filename.endsWith('.txt'));
  assert.ok(ecd.content.startsWith('|0000|LECD|01012026|31122026|'));
  assert.ok(ecd.content.includes('|I010|G|9.00|'));
  assert.ok(ecd.content.includes('|I200|'));
  assert.ok(ecd.content.includes('|I250|'));
  assert.ok(ecd.content.includes('|J100|'));
  assert.ok(ecd.content.includes('|J150|'));
  assert.ok(ecd.content.includes('|J210|'));
  assert.ok(ecd.content.includes('|J930|'));

  verifyBlock9Integrity(ecd.content);
});

test('SPED ECF (.txt) generates valid blocks 0, J, K, P, 9 including Lucro Presumido quarterly P200/P300/P400/P500', () => {
  const baseState = createSeededState();
  const client = makeTestClient();
  const entries = buildSampleEntries(client.id);
  const state: AppState = {
    ...baseState,
    c: [client, ...baseState.c],
    journalEntries: [...entries, ...(baseState.journalEntries || [])],
    fiscalInvoices: [
      {
        id: 'nf-ecf-1',
        cli: client.id,
        modeloXml: 'NFSe',
        direcao: 'saida',
        numero: '2026-001',
        dataEmissao: '2026-02-15',
        competencia: '2026-02',
        emitenteNome: client.nome,
        emitenteDoc: client.doc || '12.345.678/0001-90',
        destinatarioNome: 'Cliente Corporativo SA',
        destinatarioDoc: '98.765.432/0001-10',
        valorProdutos: 0,
        valorServicos: 80000,
        valorTotal: 80000,
        vICMS: 0,
        vIPI: 0,
        vPIS: 520,
        vCOFINS: 2400,
        vISS: 4000,
        vIR: 0,
        vCSLL: 0,
        vINSS: 0,
        criadoEm: '2026-02-15',
      },
      ...(baseState.fiscalInvoices || []),
    ],
  };
  const accountant = resolveDocumentAccountant(state);

  const ecf = generateSpedEcfTxt({
    state,
    client,
    accountant,
    ano: 2026,
    taxMode: 'lucro_presumido',
  });

  assert.equal(ecf.kind, 'ECF');
  assert.ok(ecf.filename.endsWith('.txt'));
  assert.ok(ecf.content.startsWith('|0000|LECF|0010|12345678000190|'));
  assert.ok(ecf.content.includes('|J050|'));
  assert.ok(ecf.content.includes('|K155|'));
  assert.ok(ecf.content.includes('|P030|01012026|31032026|T01|'));
  assert.ok(ecf.content.includes('|P200|'));
  assert.ok(ecf.content.includes('|P300|'));
  assert.ok(ecf.content.includes('|P400|'));
  assert.ok(ecf.content.includes('|P500|'));

  verifyBlock9Integrity(ecf.content);
});

// =============================================================================
// 4. PDF GENERATORS (DFC, DMPL, DLPA, PRÉ-VALIDAÇÃO SPED)
// =============================================================================

test('Fase 3 PDF generators (DFC, DMPL, DLPA, SPED checklist) produce valid %PDF- blobs', async () => {
  const baseState = createSeededState();
  const client = makeTestClient();
  const entries = buildSampleEntries(client.id);
  const state: AppState = {
    ...baseState,
    c: [client, ...baseState.c],
    journalEntries: [...entries, ...(baseState.journalEntries || [])],
    config: {
      ...baseState.config,
      prest: {
        ...baseState.config.prest,
        pdfFooter: {
          ativo: true,
          textoPrincipal: 'Rodapé Institucional Apex Contábil — Fase 3',
        },
      },
    },
  };
  const accountant = resolveDocumentAccountant(state);

  const dfc = calculateDfcReport(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id, {
    startDate: '2026-01-01',
    endDate: '2026-03-31',
  });
  const dmpl = calculateDmplDlpaReport(DEFAULT_CHART_OF_ACCOUNTS, entries, client.id, {
    startDate: '2026-01-01',
    endDate: '2026-03-31',
  });
  const spedValidation = validateSpedCompliance({
    state,
    client,
    accountant,
    ano: 2026,
  });

  const dfcPdf = generateDfcPdf({
    client,
    provider: state.config.prest,
    accountant,
    periodLabel: '01/2026 a 03/2026',
    dfc,
  });
  const dmplPdf = generateDmplDlpaPdf({
    client,
    provider: state.config.prest,
    accountant,
    periodLabel: '01/2026 a 03/2026',
    report: dmpl,
    mode: 'dmpl',
  });
  const dlpaPdf = generateDmplDlpaPdf({
    client,
    provider: state.config.prest,
    accountant,
    periodLabel: '01/2026 a 03/2026',
    report: dmpl,
    mode: 'dlpa',
  });
  const spedPdf = generateSpedValidationReportPdf({
    client,
    provider: state.config.prest,
    accountant,
    validation: spedValidation,
  });

  for (const res of [dfcPdf, dmplPdf, dlpaPdf, spedPdf]) {
    assert.ok(res.filename.endsWith('.pdf'), `Expected .pdf filename, got ${res.filename}`);
    assert.ok(res.blob.size > 1000, `Expected non-empty PDF blob for ${res.filename}`);
    const header = new TextDecoder().decode(await res.blob.slice(0, 5).arrayBuffer());
    assert.equal(header, '%PDF-', `Expected %PDF- header for ${res.filename}`);
  }
});
