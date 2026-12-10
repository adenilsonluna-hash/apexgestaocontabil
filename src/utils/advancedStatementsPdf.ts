import { jsPDF } from 'jspdf';
import { BalanceBookTerms, Client, DocumentThemeId, ProviderConfig } from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { buildDefaultBalanceBookTerms } from './accounting';
import {
  addAccountingHeaderBand,
  addAccountingPdfFooter,
  cleanPdfFilename,
  drawAccountingSignatureBlock,
  pdfMoney,
  renderClassicStatementTablePdf,
} from './accountingPdf';
import { DfcReport, DmplDlpaReport } from './advancedStatements';
import { buildClassicDfcRows } from './classicStatementFormat';
import { resolveDocumentTheme } from './documentThemes';
import { todayIso } from './format';
import { SpedValidationReport } from './spedExport';

// =============================================================================
// 1. PDF OFICIAL — DFC (DEMONSTRAÇÃO DOS FLUXOS DE CAIXA — MÉTODO INDIRETO)
// =============================================================================

export const generateDfcPdf = (options: {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  periodLabel: string;
  dfc: DfcReport;
  terms?: BalanceBookTerms;
  themeId?: DocumentThemeId;
}): { filename: string; blob: Blob } => {
  const { client, provider, accountant, periodLabel, dfc, terms, themeId } = options;
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageW = 210;
  const contentW = pageW - margin * 2;

  const drawHeader = () => {
    addAccountingHeaderBand(
      doc,
      'Demonstração dos Fluxos de Caixa — DFC (Método Indireto)',
      client,
      periodLabel,
      provider,
      accountant,
      theme.id,
    );
    return 31;
  };

  let y = drawHeader();

  // Subtle legal basis note on crisp white
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...theme.muted);
  doc.text(
    'BASE TÉCNICA: NBC TG 03 (R3) / NBC TG 1000 (Seção 7) — Método Indireto',
    margin,
    y + 2.5,
  );
  y += 5.5;

  const rows = buildClassicDfcRows(dfc);
  y = renderClassicStatementTablePdf({
    doc,
    rows,
    theme,
    startY: y,
    margin,
    valueHeader: 'Saldo Atual',
    onNewPage: () => {
      doc.addPage();
      return drawHeader();
    },
  });

  if (y + 12 > 268) {
    doc.addPage();
    y = drawHeader();
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...(dfc.conciliado ? theme.positive : theme.negative));
  doc.text(
    dfc.conciliado
      ? 'PROVA CONTÁBIL: Caixa Inicial + Variação Líquida = Caixa Final (100% Conciliado com o Balanço Patrimonial).'
      : `ATENÇÃO: Diferença de conciliação de ${pdfMoney(dfc.diferencaConciliacao)} detectada.`,
    margin,
    y + 2.5,
  );
  y += 9;

  if (y + 42 > 274) {
    doc.addPage();
    y = drawHeader();
  }
  const resolvedTerms =
    terms ||
    buildDefaultBalanceBookTerms(client, provider, accountant, {
      bookType: 'balanco',
      startDate: dfc.startDate || `${todayIso().slice(0, 4)}-01-01`,
      endDate: dfc.endDate || todayIso(),
    });
  drawAccountingSignatureBlock(doc, Math.max(y + 6, 224), resolvedTerms, client, theme);
  addAccountingPdfFooter(
    doc,
    provider,
    accountant?.nome || provider.contador,
    accountant?.crc,
    theme.id,
  );

  return {
    filename: `dfc-fluxos-de-caixa-${cleanPdfFilename(client.nome)}-${todayIso()}.pdf`,
    blob: doc.output('blob'),
  };
};

// =============================================================================
// 2. PDF OFICIAL — DMPL / DLPA (MUTAÇÕES DO PATRIMÔNIO LÍQUIDO)
// =============================================================================

export const generateDmplDlpaPdf = (options: {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  periodLabel: string;
  report: DmplDlpaReport;
  mode: 'dmpl' | 'dlpa';
  terms?: BalanceBookTerms;
  themeId?: DocumentThemeId;
}): { filename: string; blob: Blob } => {
  const { client, provider, accountant, periodLabel, report, mode, terms, themeId } = options;
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageW = 210;
  const contentW = pageW - margin * 2;

  const title =
    mode === 'dlpa'
      ? 'Demonstração de Lucros ou Prejuízos Acumulados — DLPA'
      : 'Demonstração das Mutações do Patrimônio Líquido — DMPL';

  addAccountingHeaderBand(doc, title, client, periodLabel, provider, accountant, theme.id);

  let y = 32;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...theme.muted);
  doc.text('BASE TÉCNICA: NBC TG 26 (R5) / NBC TG 1000 (Seção 6) e Lei nº 6.404/1976', margin, y + 2.5);
  y += 6;

  if (mode === 'dmpl') {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentW, 7.2, 'F');
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.45);
    doc.line(margin, y, pageW - margin, y);
    doc.line(margin, y + 7.2, pageW - margin, y + 7.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...theme.primary);
    doc.text('HISTÓRICO DA MUTAÇÃO', margin + 2, y + 4.9);
    doc.text('CAPITAL', margin + 104, y + 4.9, { align: 'right' });
    doc.text('RESERV./LUCROS', margin + 132, y + 4.9, { align: 'right' });
    doc.text('RESULTADO', margin + 158, y + 4.9, { align: 'right' });
    doc.text('TOTAL PL', pageW - margin - 2, y + 4.9, { align: 'right' });
    y += 8;

    report.dmplRows.forEach((r, idx) => {
      const isFinal = idx === report.dmplRows.length - 1;
      const rowH = isFinal ? 7.4 : 6.4;
      if (isFinal || r.destaque) {
        doc.setFillColor(...theme.subtotalBg);
        doc.rect(margin, y, contentW, rowH, 'F');
      } else if (idx % 2 === 0) {
        doc.setFillColor(...theme.zebraBg);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      if (isFinal) {
        doc.setDrawColor(...theme.ruleStrong);
        doc.setLineWidth(0.45);
        doc.line(margin, y, pageW - margin, y);
        doc.line(margin, y + rowH, pageW - margin, y + rowH);
      }

      doc.setFont('helvetica', r.destaque || isFinal ? 'bold' : 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...(isFinal || r.destaque ? theme.primary : theme.ink));
      doc.text(r.descricao.slice(0, 48), margin + 2, y + 4.5);
      doc.text(pdfMoney(r.capitalSocial), margin + 104, y + 4.5, { align: 'right' });
      doc.text(pdfMoney(r.reservasLucros), margin + 132, y + 4.5, { align: 'right' });
      doc.text(pdfMoney(r.resultadoExercicio), margin + 158, y + 4.5, { align: 'right' });
      doc.text(pdfMoney(r.totalPL), pageW - margin - 2, y + 4.5, { align: 'right' });
      y += rowH;
    });
  } else {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentW, 7.2, 'F');
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.45);
    doc.line(margin, y, pageW - margin, y);
    doc.line(margin, y + 7.2, pageW - margin, y + 7.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...theme.primary);
    doc.text('DEMONSTRAÇÃO DE LUCROS OU PREJUÍZOS ACUMULADOS (DLPA)', margin + 2.5, y + 4.9);
    doc.text('VALOR (R$)', pageW - margin - 2.5, y + 4.9, { align: 'right' });
    y += 8;

    report.dlpaRows.forEach((r, idx) => {
      const isFinal = idx === report.dlpaRows.length - 1;
      const rowH = isFinal ? 7.6 : 6.6;
      if (isFinal || r.destaque) {
        doc.setFillColor(...theme.subtotalBg);
        doc.rect(margin, y, contentW, rowH, 'F');
      } else if (idx % 2 === 0) {
        doc.setFillColor(...theme.zebraBg);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      if (isFinal) {
        doc.setDrawColor(...theme.ruleStrong);
        doc.setLineWidth(0.45);
        doc.line(margin, y, pageW - margin, y);
        doc.line(margin, y + rowH, pageW - margin, y + rowH);
      }

      doc.setFont('helvetica', r.destaque || isFinal ? 'bold' : 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...(isFinal || r.destaque ? theme.primary : theme.ink));
      doc.text(r.descricao, margin + 2.5, y + 4.6);
      doc.text(pdfMoney(r.valor), pageW - margin - 2.5, y + 4.6, { align: 'right' });
      y += rowH;
    });
  }

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...(report.conciliadoComBalanco ? theme.positive : theme.negative));
  doc.text(
    report.conciliadoComBalanco
      ? `CONCILIAÇÃO: Patrimônio Líquido Final (${pdfMoney(report.plFinal)}) coincide integralmente com o Balanço Patrimonial.`
      : `Atenção: Diferença em relação ao PL do Balanço (${pdfMoney(report.plBalancoPatrimonial)}).`,
    margin,
    y + 3,
  );

  const resolvedTerms =
    terms ||
    buildDefaultBalanceBookTerms(client, provider, accountant, {
      bookType: 'balanco',
      startDate: report.startDate || `${todayIso().slice(0, 4)}-01-01`,
      endDate: report.endDate || todayIso(),
    });
  drawAccountingSignatureBlock(doc, Math.max(y + 18, 224), resolvedTerms, client, theme);
  addAccountingPdfFooter(
    doc,
    provider,
    accountant?.nome || provider.contador,
    accountant?.crc,
    theme.id,
  );

  return {
    filename: `${mode}-${cleanPdfFilename(client.nome)}-${todayIso()}.pdf`,
    blob: doc.output('blob'),
  };
};

// =============================================================================
// 3. PDF OFICIAL — RELATÓRIO DE PRÉ-VALIDAÇÃO SPED (ECD & ECF / PVA RFB)
// =============================================================================

export const generateSpedValidationReportPdf = (options: {
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  validation: SpedValidationReport;
  terms?: BalanceBookTerms;
  themeId?: DocumentThemeId;
}): { filename: string; blob: Blob } => {
  const { client, provider, accountant, validation, terms, themeId } = options;
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const pageW = 210;
  const contentW = pageW - margin * 2;

  addAccountingHeaderBand(
    doc,
    `Relatório de Pré-Validação SPED (ECD & ECF) — Exercício ${validation.ano}`,
    client,
    `Ano-Calendário ${validation.ano}`,
    provider,
    accountant,
    theme.id,
  );

  let y = 32;
  doc.setFillColor(...theme.zebraBg);
  doc.setDrawColor(...theme.ruleSoft);
  doc.roundedRect(margin, y, contentW, 15, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...(validation.readyForExport ? theme.positive : theme.negative));
  doc.text(
    validation.readyForExport
      ? `STATUS PVA: APTO PARA EXPORTAÇÃO ESTRUTURADA (${validation.scorePct}% de conformidade · 0 erros críticos)`
      : `STATUS PVA: PENDÊNCIAS CRÍTICAS (${validation.errorCount} erro(s) crítico(s) · ${validation.warningCount} alerta(s))`,
    margin + 3,
    y + 6,
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...theme.muted);
  doc.text(
    `Lançamentos auditados em ${validation.ano}: ${validation.entryCountYear} · Total Débitos: ${pdfMoney(validation.totalDebitsYear)} · Total Créditos: ${pdfMoney(validation.totalCreditsYear)}`,
    margin + 3,
    y + 11.8,
  );
  y += 19;

  doc.setFillColor(255, 255, 255);
  doc.rect(margin, y, contentW, 7.2, 'F');
  doc.setDrawColor(...theme.ruleStrong);
  doc.setLineWidth(0.45);
  doc.line(margin, y, pageW - margin, y);
  doc.line(margin, y + 7.2, pageW - margin, y + 7.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...theme.primary);
  doc.text('BLOCO / REGISTRO', margin + 2.5, y + 4.9);
  doc.text('VERIFICAÇÃO E DIAGNÓSTICO', margin + 45, y + 4.9);
  doc.text('STATUS', pageW - margin - 2.5, y + 4.9, { align: 'right' });
  y += 7.8;

  validation.checks.forEach((chk, idx) => {
    const detailLines = doc.splitTextToSize(`${chk.titulo}: ${chk.detalhe}`, 115);
    const rowH = Math.max(9.5, detailLines.length * 4 + 4);
    if (idx % 2 === 0) {
      doc.setFillColor(...theme.zebraBg);
      doc.rect(margin, y, contentW, rowH, 'F');
    }
    doc.setDrawColor(...theme.ruleSoft);
    doc.line(margin, y + rowH, pageW - margin, y + rowH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...theme.primary);
    doc.text(chk.bloco.slice(0, 24), margin + 2.5, y + 5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...theme.ink);
    doc.text(detailLines, margin + 45, y + 4.8);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(
      ...(chk.status === 'ok' ? theme.positive : chk.status === 'error' ? theme.negative : theme.accent),
    );
    const stLabel = chk.status === 'ok' ? 'OK' : chk.status === 'error' ? 'ERRO' : 'ATENÇÃO';
    doc.text(stLabel, pageW - margin - 2.5, y + 5, { align: 'right' });
    y += rowH;
  });

  const resolvedTerms =
    terms ||
    buildDefaultBalanceBookTerms(client, provider, accountant, {
      bookType: 'balanco',
      startDate: `${validation.ano}-01-01`,
      endDate: `${validation.ano}-12-31`,
    });
  drawAccountingSignatureBlock(doc, Math.max(y + 14, 224), resolvedTerms, client, theme);
  addAccountingPdfFooter(
    doc,
    provider,
    accountant?.nome || provider.contador,
    accountant?.crc,
    theme.id,
  );

  return {
    filename: `pre-validacao-sped-${cleanPdfFilename(client.nome)}-${validation.ano}.pdf`,
    blob: doc.output('blob'),
  };
};

