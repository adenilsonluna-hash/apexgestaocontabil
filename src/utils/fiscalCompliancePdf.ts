import { jsPDF } from 'jspdf';
import {
  BalanceBookTerms,
  Client,
  MeiMonthlyRevenueReport,
  ProviderConfig,
} from '../types/apex';
import { buildDefaultBalanceBookTerms } from './accounting';
import {
  addAccountingHeaderBand,
  addAccountingPdfFooter,
  cleanPdfFilename,
  drawAccountingSignatureBlock,
  PDF_BORDER,
  PDF_DANGER,
  PDF_GOLD,
  PDF_MUTED,
  PDF_NAVY,
  PDF_SUCCESS,
  PDF_ZEBRA,
  pdfMoney,
  renderAccountingBookTermPage,
} from './accountingPdf';
import { ResolvedDocumentAccountant } from './accountants';
import {
  INVENTORY_CLASSIFICATION_LABELS,
  InventoryBookSummary,
  MEI_ANNUAL_CAP,
  MeiReportSummary,
  PgdasMemoryResult,
  QuarterlyPresumedResult,
  SIMPLES_ANEXO_LABELS,
} from './fiscalCompliance';
import { formatDate, monthLabel, todayIso } from './format';

const pctLabel = (v: number): string => `${v.toFixed(2).replace('.', ',')}%`;

// =============================================================================
// 1. RELATÓRIO MENSAL DE RECEITAS BRUTAS — MEI (PADRÃO CGSN / ANEXO X)
// =============================================================================

export const generateMeiCgsnReportPdf = (options: {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  report: MeiMonthlyRevenueReport;
  summary: MeiReportSummary;
  terms?: BalanceBookTerms;
}): { filename: string; blob: Blob } => {
  const { client, provider, accountant, report, summary, terms } = options;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageW = 210;
  const contentW = pageW - margin * 2;
  const periodLabel = monthLabel(report.competencia);

  addAccountingHeaderBand(
    doc,
    'Relatório Mensal de Receitas Brutas — MEI (Padrão CGSN)',
    client,
    periodLabel,
    provider,
    accountant,
  );

  let y = 35;

  // Legal Basis Banner
  doc.setFillColor(...PDF_ZEBRA);
  doc.setDrawColor(...PDF_BORDER);
  doc.roundedRect(margin, y, contentW, 13, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...PDF_NAVY);
  doc.text('BASE LEGAL: LC nº 123/2006 (Art. 18-A) e Anexo X da Resolução CGSN nº 140/2018 (DASN-SIMEI)', margin + 3, y + 5.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...PDF_MUTED);
  doc.text(
    'Conservar este relatório preenchido e assinado pelo prazo mínimo de 5 anos, acompanhado das notas fiscais emitidas e de compras.',
    margin + 3,
    y + 10.2,
  );
  y += 17;

  // Official CGSN Blocks Table
  const drawCgsnBlock = (
    roman: string,
    title: string,
    semNfLabel: string,
    semNfVal: number,
    comNfLabel: string,
    comNfVal: number,
    totalLabel: string,
    totalVal: number,
  ) => {
    doc.setFillColor(...PDF_NAVY);
    doc.rect(margin, y, contentW, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(255, 255, 255);
    doc.text(`${roman} — ${title.toUpperCase()}`, margin + 2.5, y + 4.4);
    y += 6.5;

    const rows: Array<[string, number, boolean]> = [
      [semNfLabel, semNfVal, false],
      [comNfLabel, comNfVal, false],
      [totalLabel, totalVal, true],
    ];

    for (const [label, val, bold] of rows) {
      doc.setFillColor(bold ? 241 : 255, bold ? 244 : 255, bold ? 250 : 255);
      doc.setDrawColor(...PDF_BORDER);
      doc.rect(margin, y, contentW, 6.8, 'FD');
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...PDF_NAVY);
      doc.text(label, margin + 2.5, y + 4.6);
      doc.text(pdfMoney(val), pageW - margin - 2.5, y + 4.6, { align: 'right' });
      y += 6.8;
    }
    y += 3.5;
  };

  drawCgsnBlock(
    'I',
    'Receita Bruta Mensal — Revenda de Mercadorias (Comércio)',
    'Revenda de mercadorias com dispensa de emissão de documento fiscal (Sem NF)',
    report.comercioSemNf,
    'Revenda de mercadorias com documento fiscal emitido (Com NF)',
    report.comercioComNf,
    'Total das receitas com revenda de mercadorias (I)',
    summary.comercioTotal,
  );

  drawCgsnBlock(
    'II',
    'Receita Bruta Mensal — Venda de Produtos Industrializados (Indústria)',
    'Venda de produtos industrializados com dispensa de emissão de documento fiscal (Sem NF)',
    report.industriaSemNf,
    'Venda de produtos industrializados com documento fiscal emitido (Com NF)',
    report.industriaComNf,
    'Total das receitas com venda de produtos industrializados (II)',
    summary.industriaTotal,
  );

  drawCgsnBlock(
    'III',
    'Receita Bruta Mensal — Prestação de Serviços',
    'Prestação de serviços com dispensa de emissão de documento fiscal (Sem NF)',
    report.servicosSemNf,
    'Prestação de serviços com documento fiscal emitido (Com NF)',
    report.servicosComNf,
    'Total das receitas com prestação de serviços (III)',
    summary.servicosTotal,
  );

  // Grand Total Band
  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y, contentW, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('IV — TOTAL GERAL DAS RECEITAS BRUTAS NO MÊS (I + II + III)', margin + 3, y + 5.6);
  doc.setTextColor(...PDF_GOLD);
  doc.text(pdfMoney(summary.totalMensal), pageW - margin - 3, y + 5.6, { align: 'right' });
  y += 12;

  // Annual Cap & IR Exempt Profit Box (Art. 14 LC 123/2006)
  doc.setFillColor(...PDF_ZEBRA);
  doc.setDrawColor(...PDF_BORDER);
  doc.roundedRect(margin, y, contentW, 38, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_NAVY);
  doc.text(`CONTROLE DO TETO ANUAL MEI (${summary.ano}) & LUCRO ISENTO DE IRPF (ART. 14 LC 123/2006)`, margin + 3, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...PDF_NAVY);
  doc.text(`Receita acumulada no ano (${summary.ano}): ${pdfMoney(summary.acumuladoAnual)} (${pctLabel(summary.percentualTetoAnual)} do teto de ${pdfMoney(MEI_ANNUAL_CAP)})`, margin + 3, y + 12.5);
  doc.text(
    `Saldo restante até o limite anual: ${pdfMoney(Math.max(0, summary.saldoRestanteTeto))} · Sem NF no mês: ${pdfMoney(summary.totalSemNf)} · Com NF no mês: ${pdfMoney(summary.totalComNf)}`,
    margin + 3,
    y + 18,
  );
  doc.text(
    `Despesas comprovadas no mês: ${pdfMoney(summary.despesasMes)} · Lucro Líquido Real apurado: ${pdfMoney(summary.lucroLiquidoRealMes)}`,
    margin + 3,
    y + 24,
  );
  doc.setTextColor(...PDF_SUCCESS);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Parcela isenta por presunção (8%/32%): ${pdfMoney(summary.parcelaIsentaPresuncao)} · Lucro isento adicional comprovado via escrituração: ${pdfMoney(summary.economiaIsencaoComEscrituracao)}`,
    margin + 3,
    y + 30.5,
  );
  y += 42;

  if (report.observacoes && report.observacoes.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...PDF_NAVY);
    doc.text('Observações:', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...PDF_MUTED);
    const obsLines = doc.splitTextToSize(report.observacoes.trim(), contentW);
    doc.text(obsLines, margin, y + 4.5);
    y += 6 + obsLines.length * 4;
  }

  const resolvedTerms =
    terms ||
    buildDefaultBalanceBookTerms(client, provider, accountant, {
      bookType: 'balanco',
      startDate: `${report.competencia}-01`,
      endDate: todayIso(),
    });
  drawAccountingSignatureBlock(doc, Math.max(y + 10, 232), resolvedTerms, client);

  addAccountingPdfFooter(doc, provider, accountant?.nome || provider.contador, accountant?.crc);

  return {
    filename: `relatorio-mensal-mei-cgsn-${cleanPdfFilename(client.nome)}-${report.competencia}.pdf`,
    blob: doc.output('blob'),
  };
};

// =============================================================================
// 2. MEMÓRIA DE CÁLCULO PGDAS-D — SIMPLES NACIONAL (LC 123/2006 & FATOR R)
// =============================================================================

export const generatePgdasMemoryPdf = (options: {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  memory: PgdasMemoryResult;
  terms?: BalanceBookTerms;
}): { filename: string; blob: Blob } => {
  const { client, provider, accountant, memory, terms } = options;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageW = 210;
  const contentW = pageW - margin * 2;
  const periodLabel = monthLabel(memory.competencia);

  addAccountingHeaderBand(
    doc,
    'Memória de Cálculo PGDAS-D — Simples Nacional',
    client,
    periodLabel,
    provider,
    accountant,
  );

  let y = 36;

  // Enquadramento & Formula Card
  doc.setFillColor(...PDF_ZEBRA);
  doc.setDrawColor(...PDF_BORDER);
  doc.roundedRect(margin, y, contentW, 42, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...PDF_NAVY);
  doc.text(
    `ENQUADRAMENTO LEGAL (LC nº 123/2006): ${SIMPLES_ANEXO_LABELS[memory.anexoAplicado]} · ${memory.faixa}ª Faixa`,
    margin + 3,
    y + 6,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...PDF_NAVY);
  doc.text(`RBT12 (Receita Bruta 12 meses): ${pdfMoney(memory.rbt12)}`, margin + 3, y + 13);
  doc.text(`RPA (Receita do Mês ${periodLabel}): ${pdfMoney(memory.receitaMes)}`, margin + 96, y + 13);

  doc.text(`Alíquota Nominal da Faixa: ${pctLabel(memory.aliquotaNominal)}`, margin + 3, y + 19.5);
  doc.text(`Parcela a Deduzir (PD): ${pdfMoney(memory.parcelaDeduzir)}`, margin + 96, y + 19.5);

  doc.setFont('helvetica', 'bold');
  doc.text(
    `Alíquota Efetiva = ((RBT12 × Aliq. Nominal) − PD) ÷ RBT12 = ${pctLabel(memory.aliquotaEfetiva)}`,
    margin + 3,
    y + 26.5,
  );

  if (memory.sujeitoFatorR) {
    doc.setTextColor(...(memory.atingiuFatorR ? PDF_SUCCESS : PDF_DANGER));
    doc.text(
      `Fator R (FS12 ÷ RBT12): ${pctLabel(memory.fatorRPct)} (Folha 12m: ${pdfMoney(memory.folhaSalarios12m)}) → ${
        memory.atingiuFatorR
          ? `Atingiu 28% (tributado no Anexo III · economia est. ${pdfMoney(memory.economiaMensalFatorR)}/mês)`
          : `Abaixo de 28% (tributado no Anexo V · faltam ${pdfMoney(memory.folhaFaltanteFatorR)} em folha 12m)`
      }`,
      margin + 3,
      y + 33.5,
    );
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...PDF_MUTED);
    doc.text('Atividade não enquadrada no cálculo do Fator R (Anexo direto conforme CNAE/LC 123).', margin + 3, y + 33.5);
  }

  y += 47;

  // Tax Partition Table
  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y, contentW, 7.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(255, 255, 255);
  doc.text('TRIBUTO PARTILHADO NO DAS', margin + 2.5, y + 5);
  doc.text('% PARTILHA', margin + 95, y + 5, { align: 'right' });
  doc.text('ALÍQ. EFETIVA', margin + 135, y + 5, { align: 'right' });
  doc.text('VALOR APURADO', pageW - margin - 2.5, y + 5, { align: 'right' });
  y += 7.5;

  memory.partilha.forEach((item, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(...PDF_ZEBRA);
      doc.rect(margin, y, contentW, 6.8, 'F');
    }
    doc.setDrawColor(...PDF_BORDER);
    doc.line(margin, y + 6.8, pageW - margin, y + 6.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...PDF_NAVY);
    doc.text(item.tributo, margin + 2.5, y + 4.7);
    doc.text(pctLabel(item.percentualPartilha), margin + 95, y + 4.7, { align: 'right' });
    doc.text(pctLabel(item.aliquotaEfetivaTributo), margin + 135, y + 4.7, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(pdfMoney(item.valor), pageW - margin - 2.5, y + 4.7, { align: 'right' });
    y += 6.8;
  });

  // Totals Summary
  y += 2;
  doc.setFillColor(241, 244, 250);
  doc.rect(margin, y, contentW, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_NAVY);
  doc.text('TOTAL DAS BRUTO APURADO', margin + 2.5, y + 4.8);
  doc.text(pdfMoney(memory.dasBruto), pageW - margin - 2.5, y + 4.8, { align: 'right' });
  y += 7;

  if (memory.issRetidoFonte > 0) {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentW, 6.8, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...PDF_SUCCESS);
    doc.text('(-) ISS Retido na Fonte pelo Tomador', margin + 2.5, y + 4.6);
    doc.text(`- ${pdfMoney(memory.issRetidoFonte)}`, pageW - margin - 2.5, y + 4.6, { align: 'right' });
    y += 6.8;
  }

  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y, contentW, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(255, 255, 255);
  doc.text(`VALOR LÍQUIDO DO DAS A RECOLHER (${periodLabel})`, margin + 3, y + 5.7);
  doc.setTextColor(...PDF_GOLD);
  doc.text(pdfMoney(memory.dasAPagar), pageW - margin - 3, y + 5.7, { align: 'right' });
  y += 14;

  if (memory.sublimiteIcmsIssExcedido) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...PDF_DANGER);
    doc.text(
      memory.tetoSimplesExcedido
        ? 'ALERTA LEGAL: RBT12 superior a R$ 4.800.000,00 — sujeito a exclusão do Simples Nacional (LC 123/2006).'
        : 'ALERTA LEGAL: RBT12 superior ao sublimite de R$ 3.600.000,00 — ICMS/ISS devem ser recolhidos fora do DAS.',
      margin,
      y,
    );
    y += 6;
  }

  const resolvedTerms =
    terms ||
    buildDefaultBalanceBookTerms(client, provider, accountant, {
      bookType: 'balanco',
      startDate: `${memory.competencia}-01`,
      endDate: todayIso(),
    });
  drawAccountingSignatureBlock(doc, Math.max(y + 18, 228), resolvedTerms, client);

  addAccountingPdfFooter(doc, provider, accountant?.nome || provider.contador, accountant?.crc);

  return {
    filename: `memoria-pgdas-${cleanPdfFilename(client.nome)}-${memory.competencia}.pdf`,
    blob: doc.output('blob'),
  };
};

// =============================================================================
// 3. APURAÇÃO TRIMESTRAL DE IRPJ E CSLL — LUCRO PRESUMIDO (RIR/2018 & ECF)
// =============================================================================

export const generateQuarterlyPresumedPdf = (options: {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  result: QuarterlyPresumedResult;
  terms?: BalanceBookTerms;
}): { filename: string; blob: Blob } => {
  const { client, provider, accountant, result, terms } = options;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageW = 210;
  const contentW = pageW - margin * 2;

  addAccountingHeaderBand(
    doc,
    'Apuração Trimestral de IRPJ e CSLL — Lucro Presumido',
    client,
    result.periodoLabel,
    provider,
    accountant,
  );

  let y = 36;

  doc.setFillColor(...PDF_ZEBRA);
  doc.setDrawColor(...PDF_BORDER);
  doc.roundedRect(margin, y, contentW, 13, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...PDF_NAVY);
  doc.text('BASE LEGAL: Decreto nº 9.580/2018 (RIR/2018), Lei nº 9.249/1995 e Leiaute ECF (Bloco P)', margin + 3, y + 5.2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...PDF_MUTED);
  doc.text(
    `Encerramento do trimestre em ${formatDate(result.dataEncerramentoTrimestre)} · Adicional de IRPJ (10%) aplicável sobre parcela da base superior a R$ 60.000,00 no trimestre.`,
    margin + 3,
    y + 10.2,
  );
  y += 18;

  // IRPJ + CSLL Breakdown Table
  const rows: Array<[string, string, string, boolean?]> = [
    ['Receita Bruta de Vendas e Serviços no Trimestre', pdfMoney(result.receitaBrutaTrimestre), 'Receitas operacionais', false],
    ['Ganhos de Capital, Rendimentos Financeiros e Outras Receitas', pdfMoney(result.outrasReceitas100), '100% na base', false],
    ['Base de Cálculo Presumida — IRPJ (8% / 16% / 32% + 100%)', pdfMoney(result.basePresumidaIrpj), 'Art. 591 RIR/2018', true],
    ['IRPJ Básico (15% sobre Base Presumida)', pdfMoney(result.irpjBasico15), 'Alíquota 15%', false],
    ['Adicional de IRPJ (10% sobre excedente de R$ 60.000,00)', pdfMoney(result.adicionalIrpj10), `Excedente: ${pdfMoney(result.excedenteAdicionalIrpj)}`, false],
    ['(-) IRRF Retido na Fonte no Trimestre', `- ${pdfMoney(result.irrfRetidoFonte)}`, 'Compensação legal', false],
    ['IRPJ LÍQUIDO A RECOLHER — DARF CÓDIGO 2089', pdfMoney(result.irpjARecolher), result.permiteQuotasIrpj ? `Até 3 quotas de ${pdfMoney(result.valorQuotaIrpj3x)}` : 'Quota única', true],
    ['Base de Cálculo Presumida — CSLL (12% / 32% + 100%)', pdfMoney(result.basePresumidaCsll), 'Lei 9.249/1995', true],
    ['CSLL Apurada (9% sobre Base Presumida)', pdfMoney(result.csllApurada9), 'Alíquota 9%', false],
    ['(-) CSLL Retida na Fonte (CSRF)', `- ${pdfMoney(result.csllRetidaFonte)}`, 'Compensação legal', false],
    ['CSLL LÍQUIDA A RECOLHER — DARF CÓDIGO 2372', pdfMoney(result.csllARecolher), result.permiteQuotasCsll ? `Até 3 quotas de ${pdfMoney(result.valorQuotaCsll3x)}` : 'Quota única', true],
  ];

  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y, contentW, 7.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(255, 255, 255);
  doc.text('MEMÓRIA DE CÁLCULO TRIMESTRAL', margin + 2.5, y + 5);
  doc.text('OBSERVAÇÃO / REGRA', margin + 108, y + 5);
  doc.text('VALOR (R$)', pageW - margin - 2.5, y + 5, { align: 'right' });
  y += 7.5;

  rows.forEach(([label, val, note, isHighlight], idx) => {
    if (isHighlight) {
      doc.setFillColor(241, 244, 250);
      doc.rect(margin, y, contentW, 7.2, 'F');
    } else if (idx % 2 === 1) {
      doc.setFillColor(...PDF_ZEBRA);
      doc.rect(margin, y, contentW, 7.2, 'F');
    }
    doc.setDrawColor(...PDF_BORDER);
    doc.line(margin, y + 7.2, pageW - margin, y + 7.2);

    doc.setFont('helvetica', isHighlight ? 'bold' : 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...PDF_NAVY);
    doc.text(label, margin + 2.5, y + 4.9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...PDF_MUTED);
    doc.text(note, margin + 108, y + 4.9);
    doc.setFont('helvetica', isHighlight ? 'bold' : 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...PDF_NAVY);
    doc.text(val, pageW - margin - 2.5, y + 4.9, { align: 'right' });
    y += 7.2;
  });

  // Grand total band
  y += 3;
  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y, contentW, 9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(255, 255, 255);
  doc.text(
    `TOTAL IRPJ + CSLL A RECOLHER (${result.periodoLabel}) · Carga Efetiva: ${pctLabel(result.cargaEfetivaSobreReceitaPct)}`,
    margin + 3,
    y + 6,
  );
  doc.setTextColor(...PDF_GOLD);
  doc.text(pdfMoney(result.totalIrpjCsllARecolher), pageW - margin - 3, y + 6, { align: 'right' });
  y += 14;

  const resolvedTerms =
    terms ||
    buildDefaultBalanceBookTerms(client, provider, accountant, {
      bookType: 'balanco',
      startDate: `${result.ano}-01-01`,
      endDate: result.dataEncerramentoTrimestre,
    });
  drawAccountingSignatureBlock(doc, Math.max(y + 18, 228), resolvedTerms, client);

  addAccountingPdfFooter(doc, provider, accountant?.nome || provider.contador, accountant?.crc);

  return {
    filename: `apuracao-irpj-csll-presumido-${cleanPdfFilename(client.nome)}-${result.ano}T${result.trimestre}.pdf`,
    blob: doc.output('blob'),
  };
};

// =============================================================================
// 4. LIVRO DE REGISTRO DE INVENTÁRIO — MODELO 7 / BLOCO H SPED (COM TERMOS)
// =============================================================================

export const generateInventoryBookPdf = (options: {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  summary: InventoryBookSummary;
  terms?: BalanceBookTerms;
  includeTerms?: boolean;
}): { filename: string; blob: Blob } => {
  const { client, provider, accountant, summary, terms, includeTerms = true } = options;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageW = 210;
  const contentW = pageW - margin * 2;
  const periodLabel = `Posição em ${formatDate(summary.dataBase)}`;

  const resolvedTerms: BalanceBookTerms = {
    ...(terms ||
      buildDefaultBalanceBookTerms(client, provider, accountant, {
        bookType: 'balanco',
        startDate: `${summary.dataBase.slice(0, 4)}-01-01`,
        endDate: summary.dataBase,
      })),
    tituloLivro: 'Livro de Registro de Inventário — Modelo 7',
  };

  if (includeTerms) {
    doc.addPage();
  }

  const drawHeader = () => {
    addAccountingHeaderBand(
      doc,
      'Livro de Registro de Inventário — Modelo 7 (Bloco H)',
      client,
      periodLabel,
      provider,
      accountant,
    );
    let y = 34;
    doc.setFillColor(...PDF_NAVY);
    doc.rect(margin, y, contentW, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text('CÓD.', margin + 2, y + 4.8);
    doc.text('DESCRIÇÃO DO PRODUTO / MERCADORIA', margin + 22, y + 4.8);
    doc.text('NCM', margin + 96, y + 4.8);
    doc.text('UN', margin + 115, y + 4.8);
    doc.text('QTD.', margin + 135, y + 4.8, { align: 'right' });
    doc.text('UNITÁRIO', margin + 159, y + 4.8, { align: 'right' });
    doc.text('TOTAL (R$)', pageW - margin - 2, y + 4.8, { align: 'right' });
    return y + 7.2;
  };

  let y = drawHeader();
  const ensureSpace = (needed: number) => {
    if (y + needed > 270) {
      doc.addPage();
      y = drawHeader();
    }
  };

  if (summary.items.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_MUTED);
    doc.text('Inventário zerado / sem estoques registrados na data-base informada.', margin + 3, y + 8);
    y += 14;
  } else {
    let lastClass = '';
    summary.items.forEach((it, idx) => {
      if (it.classificacao !== lastClass) {
        lastClass = it.classificacao;
        ensureSpace(9);
        doc.setFillColor(241, 244, 250);
        doc.rect(margin, y, contentW, 6.2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.3);
        doc.setTextColor(...PDF_NAVY);
        doc.text(INVENTORY_CLASSIFICATION_LABELS[it.classificacao].toUpperCase(), margin + 2, y + 4.3);
        y += 6.2;
      }

      ensureSpace(7);
      if (idx % 2 === 1) {
        doc.setFillColor(...PDF_ZEBRA);
        doc.rect(margin, y, contentW, 6.4, 'F');
      }
      doc.setDrawColor(...PDF_BORDER);
      doc.line(margin, y + 6.4, pageW - margin, y + 6.4);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...PDF_NAVY);
      doc.text(it.codigo.slice(0, 12), margin + 2, y + 4.4);
      doc.text(it.descricao.slice(0, 44), margin + 22, y + 4.4);
      doc.setTextColor(...PDF_MUTED);
      doc.text((it.ncm || '—').slice(0, 12), margin + 96, y + 4.4);
      doc.text(it.unidade.slice(0, 5), margin + 115, y + 4.4);
      doc.setTextColor(...PDF_NAVY);
      doc.text(it.quantidade.toFixed(2).replace('.', ','), margin + 135, y + 4.4, { align: 'right' });
      doc.text(pdfMoney(it.valorUnitario), margin + 159, y + 4.4, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.text(pdfMoney(it.valorTotal), pageW - margin - 2, y + 4.4, { align: 'right' });
      y += 6.4;
    });
  }

  ensureSpace(34);
  y += 2;
  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y, contentW, 8.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(255, 255, 255);
  doc.text(`TOTAL GERAL DO INVENTÁRIO (${summary.totalItens} item(ns))`, margin + 3, y + 5.6);
  doc.setTextColor(...PDF_GOLD);
  doc.text(pdfMoney(summary.valorTotalInventario), pageW - margin - 3, y + 5.6, { align: 'right' });
  y += 12;

  // Accounting Reconciliation Note
  doc.setFillColor(...PDF_ZEBRA);
  doc.setDrawColor(...PDF_BORDER);
  doc.roundedRect(margin, y, contentW, 13, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...PDF_NAVY);
  doc.text('CONCILIAÇÃO COM A CONTABILIDADE (CONTA 1.1.03.01 — ESTOQUES):', margin + 3, y + 5.2);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...PDF_MUTED);
  doc.text(
    `Inventário Físico: ${pdfMoney(summary.valorTotalInventario)} · Saldo Contábil (1.1.03.01): ${pdfMoney(summary.saldoContabilEstoque)} · Diferença: ${pdfMoney(summary.diferencaContabil)}`,
    margin + 3,
    y + 10.2,
  );
  y += 18;

  if (!includeTerms) {
    ensureSpace(40);
    drawAccountingSignatureBlock(doc, Math.max(y + 8, 228), resolvedTerms, client);
  } else {
    doc.addPage();
    const totalPages = doc.getNumberOfPages();
    doc.setPage(1);
    renderAccountingBookTermPage({
      doc,
      kind: 'abertura',
      terms: resolvedTerms,
      client,
      provider,
      accountant,
      totalPages,
      periodLabel,
    });
    doc.setPage(totalPages);
    renderAccountingBookTermPage({
      doc,
      kind: 'encerramento',
      terms: resolvedTerms,
      client,
      provider,
      accountant,
      totalPages,
      periodLabel,
    });
  }

  addAccountingPdfFooter(doc, provider, accountant?.nome || provider.contador, accountant?.crc);

  return {
    filename: `livro-registro-inventario-${cleanPdfFilename(client.nome)}-${summary.dataBase}.pdf`,
    blob: doc.output('blob'),
  };
};
