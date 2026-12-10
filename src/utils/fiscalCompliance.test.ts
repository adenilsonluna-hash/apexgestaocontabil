import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDasProvisionJournalEntry,
  buildInventoryBookCsv,
  buildPresumedProvisionJournalEntry,
  calculateInventoryBookSummary,
  calculateMeiComplianceSummary,
  calculatePgdasMemory,
  calculateQuarterlyPresumedTaxes,
  MEI_ANNUAL_CAP,
  SIMPLES_TABLES,
  suggestMeiMonthlyReportFromRecords,
  suggestQuarterlyPresumedInputs,
} from './fiscalCompliance';
import {
  generateInventoryBookPdf,
  generateMeiCgsnReportPdf,
  generatePgdasMemoryPdf,
  generateQuarterlyPresumedPdf,
} from './fiscalCompliancePdf';
import { DEFAULT_CHART_OF_ACCOUNTS } from './accounting';
import { createSeededState } from './finance';
import { normalizeAppState } from './storage';
import { Client, FiscalInvoice, InventoryItem, MeiMonthlyRevenueReport, ProviderConfig } from '../types/apex';

const sampleClient: Client = {
  id: 'cli-f2',
  nome: 'Empresa Modelo Fase 2 Ltda',
  doc: '12.345.678/0001-99',
  regime: 'simples_nacional',
  tel: '(68) 99999-0000',
  email: 'fiscal@modelo.com.br',
  st: 'ativo',
  end: 'Av. Brasil, 100 - Rio Branco/AC',
  cnae: '6201-5/01',
};

const sampleProvider: ProviderConfig = {
  nome: 'APEX Gestão Contábil',
  contador: 'Adenilson de Lima Luna',
  cpf: '000.000.000-00',
  contato: '(68) 99999-0000',
  email: 'contato@apex.com.br',
  endereco: 'Rio Branco/AC',
  cidade: 'Rio Branco/AC',
  pixTipo: 'CNPJ',
  pixChave: '00.000.000/0001-00',
  pixNome: 'APEX Gestão Contábil',
  pdfFooter: {
    ativo: true,
    textoPrincipal: 'APEX Contabilidade — Rodapé Oficial Teste Fase 2',
  },
};

// =============================================================================
// 1. MEI — RELATÓRIO MENSAL DE RECEITAS BRUTAS (PADRÃO CGSN)
// =============================================================================

test('MEI CGSN: calcula totais por atividade, teto anual e isenção de IRPF (Art. 14 LC 123)', () => {
  const janReport: MeiMonthlyRevenueReport = {
    id: 'mei-1',
    cli: sampleClient.id,
    competencia: '2026-01',
    comercioSemNf: 1000,
    comercioComNf: 3000,
    industriaSemNf: 0,
    industriaComNf: 0,
    servicosSemNf: 1500,
    servicosComNf: 2500,
    despesasComprovadas: 2000,
    atualizadoEm: '2026-01-31',
  };

  const summary = calculateMeiComplianceSummary(janReport, [janReport]);
  assert.equal(summary.comercioTotal, 4000);
  assert.equal(summary.industriaTotal, 0);
  assert.equal(summary.servicosTotal, 4000);
  assert.equal(summary.totalSemNf, 2500);
  assert.equal(summary.totalComNf, 5500);
  assert.equal(summary.totalMensal, 8000);
  assert.equal(summary.acumuladoAnual, 8000);
  assert.equal(summary.statusTeto, 'regular');
  assert.equal(summary.saldoRestanteTeto, MEI_ANNUAL_CAP - 8000);

  // Presunção: 8% de 4.000 (320) + 32% de 4.000 (1.280) = 1.600
  assert.equal(summary.parcelaIsentaPresuncao, 1600);
  // Lucro real: 8.000 - 2.000 = 6.000 -> economia adicional isenção: 4.400
  assert.equal(summary.lucroLiquidoRealMes, 6000);
  assert.equal(summary.economiaIsencaoComEscrituracao, 4400);
});

test('MEI CGSN: detecta alertas de 80%, excesso até 20% e desenquadramento > R$ 97.200', () => {
  const priorReports: MeiMonthlyRevenueReport[] = [
    {
      id: 'm1',
      cli: sampleClient.id,
      competencia: '2026-01',
      comercioSemNf: 60000,
      comercioComNf: 0,
      industriaSemNf: 0,
      industriaComNf: 0,
      servicosSemNf: 0,
      servicosComNf: 0,
      atualizadoEm: '2026-01-31',
    },
  ];

  // 60.000 + 5.000 = 65.000 >= 64.800 (80%) -> atencao
  const warn = calculateMeiComplianceSummary(
    { ...priorReports[0], id: 'm2', competencia: '2026-02', comercioSemNf: 5000 },
    priorReports,
  );
  assert.equal(warn.statusTeto, 'atencao');

  // 60.000 + 25.000 = 85.000 (> 81.000 e <= 97.200) -> excesso_20
  const excess20 = calculateMeiComplianceSummary(
    { ...priorReports[0], id: 'm2', competencia: '2026-02', comercioSemNf: 25000 },
    priorReports,
  );
  assert.equal(excess20.statusTeto, 'excesso_20');

  // 60.000 + 40.000 = 100.000 (> 97.200) -> desenquadramento
  const desenq = calculateMeiComplianceSummary(
    { ...priorReports[0], id: 'm2', competencia: '2026-02', comercioSemNf: 40000 },
    priorReports,
  );
  assert.equal(desenq.statusTeto, 'desenquadramento');
});

test('MEI CGSN: sugere valores corretamente a partir de XMLs e Livro Caixa', () => {
  const xmls: FiscalInvoice[] = [
    {
      id: 'nf-1',
      cli: sampleClient.id,
      modeloXml: 'NFe',
      direcao: 'saida',
      numero: '101',
      dataEmissao: '2026-03-10',
      competencia: '2026-03',
      emitenteNome: sampleClient.nome,
      emitenteDoc: sampleClient.doc || '12.345.678/0001-99',
      destinatarioNome: 'Cliente A',
      destinatarioDoc: '98.765.432/0001-10',
      valorProdutos: 3200,
      valorServicos: 0,
      valorTotal: 3200,
      vICMS: 0,
      vIPI: 0,
      vPIS: 0,
      vCOFINS: 0,
      vISS: 0,
      vIR: 0,
      vCSLL: 0,
      vINSS: 0,
      criadoEm: '2026-03-10',
    },
  ];
  const suggested = suggestMeiMonthlyReportFromRecords({
    clientId: sampleClient.id,
    competencia: '2026-03',
    fiscalInvoices: xmls,
    bookkeepingEntries: [
      {
        id: 'bk-1',
        cli: sampleClient.id,
        data: '2026-03-12',
        tipo: 'entrada',
        categoria: 'Serviços',
        descricao: 'Atendimento avulso',
        valor: 900,
      },
      {
        id: 'bk-2',
        cli: sampleClient.id,
        data: '2026-03-15',
        tipo: 'saida',
        categoria: 'Insumos',
        descricao: 'Compra papelaria',
        valor: 450,
      },
    ],
  });

  assert.equal(suggested.comercioComNf, 3200);
  assert.equal(suggested.servicosSemNf, 900);
  assert.equal(suggested.despesasComprovadas, 450);
});

// =============================================================================
// 2. SIMPLES NACIONAL — PGDAS-D & FATOR R (LC 123/2006)
// =============================================================================

test('PGDAS-D: tabelas oficiais Anexos I a V possuem soma de partilha igual a 100%', () => {
  for (const anexo of ['I', 'II', 'III', 'IV', 'V'] as const) {
    for (const row of SIMPLES_TABLES[anexo]) {
      const sum =
        row.partilha.IRPJ +
        row.partilha.CSLL +
        row.partilha.COFINS +
        row.partilha.PIS +
        row.partilha.CPP +
        (row.partilha.ICMS || 0) +
        (row.partilha.IPI || 0) +
        (row.partilha.ISS || 0);
      assert.ok(
        Math.abs(sum - 100) < 0.05,
        `Anexo ${anexo} faixa ${row.faixa} soma partilha = ${sum}`,
      );
    }
  }
});

test('PGDAS-D: calcula alíquota efetiva progressiva, Fator R >= 28% (Anexo V -> III) e partilha reconciliada', () => {
  // RBT12 = 420.000 (Faixa 3), FS12 = 126.000 -> Fator R = 30% >= 28% -> migra Anexo V para Anexo III!
  // Anexo III Faixa 3: Aliq. Nominal 13,5%, PD = 17.640
  // Alíq. Efetiva = ((420.000 * 0.135) - 17.640) / 420.000 = (56.700 - 17.640) / 420.000 = 39.060 / 420.000 = 9.30%
  // RPA = 35.000 -> DAS Bruto = 35.000 * 9.30% = R$ 3.255,00
  const mem = calculatePgdasMemory({
    competencia: '2026-04',
    anexoSelecionado: 'V',
    sujeitoFatorR: true,
    rbt12: 420000,
    receitaMes: 35000,
    folhaSalarios12m: 126000,
  });

  assert.equal(mem.fatorRPct, 30);
  assert.equal(mem.atingiuFatorR, true);
  assert.equal(mem.anexoAplicado, 'III');
  assert.equal(mem.faixa, 3);
  assert.equal(mem.aliquotaEfetiva, 9.3);
  assert.equal(mem.dasBruto, 3255);
  assert.equal(mem.dasAPagar, 3255);
  assert.ok(mem.economiaMensalFatorR > 2500);

  // Soma das linhas de partilha deve fechar exatamente no DAS Bruto
  const splitSum = Math.round(mem.partilha.reduce((s, i) => s + i.valor, 0) * 100) / 100;
  assert.equal(splitSum, mem.dasBruto);

  // Quando Fator R < 28%, permanece no Anexo V
  const memLow = calculatePgdasMemory({
    competencia: '2026-04',
    anexoSelecionado: 'V',
    sujeitoFatorR: true,
    rbt12: 420000,
    receitaMes: 35000,
    folhaSalarios12m: 84000, // 20%
  });
  assert.equal(memLow.fatorRPct, 20);
  assert.equal(memLow.atingiuFatorR, false);
  assert.equal(memLow.anexoAplicado, 'V');
  assert.equal(memLow.folhaFaltanteFatorR, 33600); // 28% de 420k = 117.600 - 84.000 = 33.600
  assert.ok(memLow.dasAPagar > mem.dasAPagar);
});

test('PGDAS-D: gera lançamento contábil balanceado de provisão DAS (D 3.2.01.01 / C 2.1.03.01)', () => {
  const accounts = DEFAULT_CHART_OF_ACCOUNTS;
  const mem = calculatePgdasMemory({
    competencia: '2026-04',
    anexoSelecionado: 'I',
    sujeitoFatorR: false,
    rbt12: 150000,
    receitaMes: 20000,
    folhaSalarios12m: 0,
  });
  assert.equal(mem.dasAPagar, 800); // 4% de 20.000

  const entry = buildDasProvisionJournalEntry({
    accounts,
    entries: [],
    clientId: sampleClient.id,
    date: '2026-04-30',
    memory: mem,
  });

  assert.ok(entry);
  assert.equal(entry.lines.length, 2);
  assert.equal(entry.lines[0].accountCode, '3.2.01.01');
  assert.equal(entry.lines[0].tipo, 'D');
  assert.equal(entry.lines[0].valor, 800);
  assert.equal(entry.lines[1].accountCode, '2.1.03.01');
  assert.equal(entry.lines[1].tipo, 'C');
  assert.equal(entry.lines[1].valor, 800);
});

// =============================================================================
// 3. LUCRO PRESUMIDO — APURAÇÃO TRIMESTRAL DE IRPJ / CSLL
// =============================================================================

test('Lucro Presumido: calcula IRPJ 15% + Adicional 10% (> R$ 60.000/tri), CSLL 9%, retenções e quotas', () => {
  // Serviços Gerais R$ 250.000 -> Base IRPJ 32% = R$ 80.000 | Base CSLL 32% = R$ 80.000
  // IRPJ Básico 15% = 12.000 | Excedente > 60.000 = 20.000 -> Adicional 10% = 2.000 -> Total IRPJ = 14.000
  // CSLL 9% = 7.200
  const res = calculateQuarterlyPresumedTaxes({
    ano: 2026,
    trimestre: 1,
    receitaComercioIndustria: 0,
    receitaServicosGerais: 250000,
    receitaTransportePassageiros: 0,
    receitaServicosHospitalaresCarga: 0,
    ganhosFinanceirosOutrasReceitas: 0,
    irrfRetidoFonte: 0,
    csllRetidaFonte: 0,
  });

  assert.equal(res.dataEncerramentoTrimestre, '2026-03-31');
  assert.equal(res.basePresumidaIrpj, 80000);
  assert.equal(res.basePresumidaCsll, 80000);
  assert.equal(res.irpjBasico15, 12000);
  assert.equal(res.excedenteAdicionalIrpj, 20000);
  assert.equal(res.adicionalIrpj10, 2000);
  assert.equal(res.irpjARecolher, 14000);
  assert.equal(res.csllARecolher, 7200);
  assert.equal(res.totalIrpjCsllARecolher, 21200);
  assert.equal(res.permiteQuotasIrpj, true);
  assert.equal(res.valorQuotaCsll3x, 2400);

  // Com retenções e lançamento contábil de provisão
  const resWithRet = calculateQuarterlyPresumedTaxes({
    ano: 2026,
    trimestre: 2,
    receitaComercioIndustria: 100000, // 8% IRPJ (8.000) / 12% CSLL (12.000)
    receitaServicosGerais: 0,
    receitaTransportePassageiros: 0,
    receitaServicosHospitalaresCarga: 0,
    ganhosFinanceirosOutrasReceitas: 5000, // 100%
    irrfRetidoFonte: 250,
    csllRetidaFonte: 100,
  });
  assert.equal(resWithRet.basePresumidaIrpj, 13000);
  assert.equal(resWithRet.adicionalIrpj10, 0);
  assert.equal(resWithRet.irpjARecolher, 1700); // 13.000 * 15% = 1.950 - 250
  assert.equal(resWithRet.csllARecolher, 1430); // 17.000 * 9% = 1.530 - 100
  assert.equal(resWithRet.permiteQuotasIrpj, false);

  const accounts = DEFAULT_CHART_OF_ACCOUNTS;
  const entry = buildPresumedProvisionJournalEntry({
    accounts,
    entries: [],
    clientId: sampleClient.id,
    result: resWithRet,
  });
  assert.ok(entry);
  assert.equal(entry.data, '2026-06-30');
  assert.equal(entry.lines[0].accountCode, '5.4.01.01');
  assert.equal(entry.lines[0].valor, 3130);
  assert.equal(entry.lines[1].accountCode, '2.1.03.03');
  assert.equal(entry.lines[1].valor, 3130);

  const suggested = suggestQuarterlyPresumedInputs({
    clientId: sampleClient.id,
    ano: 2026,
    trimestre: 1,
    fiscalInvoices: [],
  });
  assert.equal(suggested.receitaComercioIndustria, 0);
});

// =============================================================================
// 4. LIVRO DE REGISTRO DE INVENTÁRIO (MODELO 7 / BLOCO H SPED)
// =============================================================================

test('Livro de Inventário: calcula totais, conciliação contábil 1.1.03.01 e CSV estruturado', () => {
  const items: InventoryItem[] = [
    {
      id: 'inv-1',
      cli: sampleClient.id,
      dataBase: '2026-12-31',
      codigo: 'EST-001',
      descricao: 'Notebook Corporativo i7',
      ncm: '8471.30.12',
      classificacao: 'mercadoria_revenda',
      unidade: 'UN',
      quantidade: 5,
      valorUnitario: 3200,
      atualizadoEm: '2026-12-31',
    },
    {
      id: 'inv-2',
      cli: sampleClient.id,
      dataBase: '2026-12-31',
      codigo: 'INS-002',
      descricao: 'Embalagem Kraft Reforçada',
      ncm: '4819.10.00',
      classificacao: 'insumo_consumo',
      unidade: 'CX',
      quantidade: 20,
      valorUnitario: 45,
      atualizadoEm: '2026-12-31',
    },
  ];

  const summary = calculateInventoryBookSummary({
    items,
    clientId: sampleClient.id,
    dataBase: '2026-12-31',
    accountingStockBalance: 16900,
  });

  assert.equal(summary.totalItens, 2);
  assert.equal(summary.totalQuantidade, 25);
  assert.equal(summary.valorTotalInventario, 16900);
  assert.equal(summary.diferencaContabil, 0);
  assert.equal(summary.porClassificacao.length, 2);

  const csv = buildInventoryBookCsv(summary);
  assert.ok(csv.includes('EST-001'));
  assert.ok(csv.includes('8471.30.12'));
  assert.ok(csv.includes('16000.00'));
});

// =============================================================================
// 5. GERADORES OFICIAIS DE PDF + NORMALIZAÇÃO / BACKUP
// =============================================================================

test('PDFs Fase 2: geram blobs PDF válidos (%PDF-) para MEI CGSN, PGDAS-D, Presumido e Inventário', async () => {
  const meiReport: MeiMonthlyRevenueReport = {
    id: 'm-pdf',
    cli: sampleClient.id,
    competencia: '2026-04',
    comercioSemNf: 500,
    comercioComNf: 3500,
    industriaSemNf: 0,
    industriaComNf: 0,
    servicosSemNf: 1800,
    servicosComNf: 0,
    despesasComprovadas: 1200,
    atualizadoEm: '2026-04-30',
  };
  const meiPdf = generateMeiCgsnReportPdf({
    client: sampleClient,
    provider: sampleProvider,
    report: meiReport,
    summary: calculateMeiComplianceSummary(meiReport, [meiReport]),
  });
  assert.ok(meiPdf.blob.size > 1000);
  assert.ok((await meiPdf.blob.text()).startsWith('%PDF-'));

  const pgdasPdf = generatePgdasMemoryPdf({
    client: sampleClient,
    provider: sampleProvider,
    memory: calculatePgdasMemory({
      competencia: '2026-04',
      anexoSelecionado: 'V',
      sujeitoFatorR: true,
      rbt12: 420000,
      receitaMes: 35000,
      folhaSalarios12m: 126000,
    }),
  });
  assert.ok(pgdasPdf.blob.size > 1000);
  assert.ok((await pgdasPdf.blob.text()).startsWith('%PDF-'));

  const presumedPdf = generateQuarterlyPresumedPdf({
    client: sampleClient,
    provider: sampleProvider,
    result: calculateQuarterlyPresumedTaxes({
      ano: 2026,
      trimestre: 1,
      receitaComercioIndustria: 0,
      receitaServicosGerais: 250000,
      receitaTransportePassageiros: 0,
      receitaServicosHospitalaresCarga: 0,
      ganhosFinanceirosOutrasReceitas: 0,
      irrfRetidoFonte: 0,
      csllRetidaFonte: 0,
    }),
  });
  assert.ok(presumedPdf.blob.size > 1000);
  assert.ok((await presumedPdf.blob.text()).startsWith('%PDF-'));

  const invPdf = generateInventoryBookPdf({
    client: sampleClient,
    provider: sampleProvider,
    summary: calculateInventoryBookSummary({
      items: [
        {
          id: 'i1',
          cli: sampleClient.id,
          dataBase: '2026-12-31',
          codigo: 'SKU-1',
          descricao: 'Produto Teste',
          classificacao: 'mercadoria_revenda',
          unidade: 'UN',
          quantidade: 10,
          valorUnitario: 100,
          atualizadoEm: '2026-12-31',
        },
      ],
      clientId: sampleClient.id,
      dataBase: '2026-12-31',
      accountingStockBalance: 1000,
    }),
    includeTerms: true,
  });
  assert.ok(invPdf.blob.size > 2000);
  assert.ok((await invPdf.blob.text()).startsWith('%PDF-'));
});

test('Storage: normalizeAppState preserva meiMonthlyReports e inventoryItems no backup/restore', () => {
  const seed = createSeededState();
  const payload = {
    ...seed,
    meiMonthlyReports: [
      {
        id: 'mei-save-1',
        cli: seed.c[0].id,
        competencia: '2026-04',
        comercioSemNf: 100,
        comercioComNf: 200,
        industriaSemNf: 0,
        industriaComNf: 0,
        servicosSemNf: 300,
        servicosComNf: 400,
        atualizadoEm: '2026-04-30',
      },
    ],
    inventoryItems: [
      {
        id: 'inv-save-1',
        cli: seed.c[0].id,
        dataBase: '2026-12-31',
        codigo: 'EST-001',
        descricao: 'Notebook Corporativo i7',
        ncm: '8471.30.12',
        classificacao: 'mercadoria_revenda' as const,
        unidade: 'UN',
        quantidade: 5,
        valorUnitario: 3200,
        atualizadoEm: '2026-12-31',
      },
    ],
  };

  const restored = normalizeAppState(JSON.parse(JSON.stringify(payload)));
  assert.equal(restored.meiMonthlyReports?.length, 1);
  assert.equal(restored.meiMonthlyReports?.[0].servicosComNf, 400);
  assert.equal(restored.inventoryItems?.length, 1);
  assert.equal(restored.inventoryItems?.[0].codigo, 'EST-001');
});
