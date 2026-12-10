import { jsPDF } from 'jspdf';
import {
  BalanceBookTerms,
  Client,
  ClientExplanatoryNotes,
  ProviderConfig,
} from '../types/apex';
import { buildDefaultBalanceBookTerms, generateClosingTermText, generateOpeningTermText } from './accounting';
import {
  FormalCashBookReport,
  GeneralLedgerReport,
  JournalBookReport,
} from './accountingBooks';
import {
  addAccountingHeaderBand,
  addAccountingPdfFooter,
  cleanPdfFilename,
  drawAccountingSignatureBlock,
  PDF_BORDER,
  PDF_DANGER,
  PDF_MUTED,
  PDF_NAVY,
  PDF_SUCCESS,
  PDF_ZEBRA,
  pdfMoney,
  renderAccountingBookTermPage,
  renderExplanatoryNotesIntoDoc,
} from './accountingPdf';
import { ResolvedDocumentAccountant } from './accountants';
import { formatDate, todayIso } from './format';

const withBookTitleTerms = (
  baseTerms: BalanceBookTerms | undefined,
  bookTitle: string,
  client: Client,
  provider: ProviderConfig,
  accountant?: ResolvedDocumentAccountant,
): BalanceBookTerms => {
  const defaults = buildDefaultBalanceBookTerms(client, provider, accountant, {
    bookType: 'balanco',
  });
  const merged: BalanceBookTerms = {
    ...(baseTerms ? { ...defaults, ...baseTerms } : defaults),
    tituloLivro: bookTitle,
  };
  return {
    ...merged,
    textoAbertura: generateOpeningTermText(merged, client, 4),
    textoEncerramento: generateClosingTermText(merged, client, 4),
  };
};

// ============================================================================
// 1. LIVRO DIÁRIO OFICIAL (PDF COM TERMOS DE ABERTURA E ENCERRAMENTO)
// ============================================================================

export function generateJournalBookPdf(params: {
  client: Client;
  periodLabel: string;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  journalBook: JournalBookReport;
  terms?: BalanceBookTerms;
  includeTerms?: boolean;
}): { blob: Blob; filename: string; totalPages: number } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const contentW = 210 - margin * 2;
  const today = todayIso();
  const shouldIncludeTerms = params.includeTerms !== false;

  const bookTerms = withBookTitleTerms(
    params.terms,
    'Livro Diário Geral',
    params.client,
    params.provider,
    params.accountant,
  );

  if (shouldIncludeTerms) {
    doc.addPage();
  }

  const sectionTitle = 'Livro Diário Oficial — Escrituração Cronológica';
  addAccountingHeaderBand(
    doc,
    sectionTitle,
    params.client,
    params.periodLabel,
    params.provider,
    params.accountant,
  );
  let y = 36;

  const drawTableHeader = () => {
    doc.setFillColor(...PDF_NAVY);
    doc.rect(margin, y, contentW, 6.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text('Data', margin + 2, y + 4.6);
    doc.text('Nº', margin + 21, y + 4.6);
    doc.text('D/C · Conta Contábil / Histórico', margin + 33, y + 4.6);
    doc.text('Débito', margin + 157, y + 4.6, { align: 'right' });
    doc.text('Crédito', margin + contentW - 2, y + 4.6, { align: 'right' });
    y += 6.8;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > 274) {
      doc.addPage();
      addAccountingHeaderBand(
        doc,
        sectionTitle,
        params.client,
        params.periodLabel,
        params.provider,
        params.accountant,
      );
      y = 36;
      drawTableHeader();
    }
  };

  drawTableHeader();

  if (params.journalBook.entries.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_MUTED);
    doc.text('Nenhum lançamento contábil registrado no período selecionado.', margin + 2, y + 7);
    y += 14;
  } else {
    params.journalBook.entries.forEach(({ entry }) => {
      const estHeight = 6 + entry.lines.length * 5.2 + 2;
      ensureSpace(Math.min(estHeight, 40));

      // Entry header bar
      doc.setFillColor(...PDF_ZEBRA);
      doc.rect(margin, y, contentW, 5.8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(...PDF_NAVY);
      doc.text(formatDate(entry.data), margin + 2, y + 4.1);
      doc.text(entry.numero || '—', margin + 21, y + 4.1);
      const histLabel = `${entry.historico}${entry.documentoRef ? ` [Doc: ${entry.documentoRef}]` : ''}`;
      doc.text(histLabel.slice(0, 78), margin + 33, y + 4.1);
      y += 5.8;

      entry.lines.forEach((line) => {
        ensureSpace(5.4);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...PDF_NAVY);
        doc.text(`${line.tipo}  ${line.accountCode} — ${line.accountName}`.slice(0, 62), margin + 33, y + 3.8);
        if (line.tipo === 'D') {
          doc.text(pdfMoney(line.valor), margin + 157, y + 3.8, { align: 'right' });
        } else {
          doc.text(pdfMoney(line.valor), margin + contentW - 2, y + 3.8, { align: 'right' });
        }
        y += 5;
      });

      doc.setDrawColor(...PDF_BORDER);
      doc.line(margin, y, margin + contentW, y);
      y += 1.2;
    });
  }

  // Grand Totals Bar
  ensureSpace(14);
  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y + 1, contentW, 7.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text(
    `TOTAIS DO LIVRO DIÁRIO (${params.journalBook.entryCount} lançamento(s))`,
    margin + 2,
    y + 5.8,
  );
  doc.text(pdfMoney(params.journalBook.totalDebitos), margin + 157, y + 5.8, { align: 'right' });
  doc.text(pdfMoney(params.journalBook.totalCreditos), margin + contentW - 2, y + 5.8, { align: 'right' });
  y += 12;

  ensureSpace(40);
  drawAccountingSignatureBlock(doc, Math.max(y + 4, 224), bookTerms, params.client);

  if (shouldIncludeTerms) {
    doc.addPage();
    const finalTotalPages = doc.getNumberOfPages();
    doc.setPage(1);
    renderAccountingBookTermPage({
      doc,
      kind: 'abertura',
      terms: bookTerms,
      client: params.client,
      provider: params.provider,
      accountant: params.accountant,
      totalPages: finalTotalPages,
      periodLabel: params.periodLabel,
    });
    doc.setPage(finalTotalPages);
    renderAccountingBookTermPage({
      doc,
      kind: 'encerramento',
      terms: bookTerms,
      client: params.client,
      provider: params.provider,
      accountant: params.accountant,
      totalPages: finalTotalPages,
      periodLabel: params.periodLabel,
    });
  }

  const totalPages = doc.getNumberOfPages();
  addAccountingPdfFooter(
    doc,
    params.provider,
    params.accountant?.nome || params.provider.contador,
    params.accountant?.crc,
  );

  return {
    blob: doc.output('blob'),
    filename: `livro-diario-${cleanPdfFilename(params.client.nome)}-${today}.pdf`,
    totalPages,
  };
}

// ============================================================================
// 2. LIVRO RAZÃO ANALÍTICO (PDF CONTA A CONTA)
// ============================================================================

export function generateGeneralLedgerPdf(params: {
  client: Client;
  periodLabel: string;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  ledger: GeneralLedgerReport;
}): { blob: Blob; filename: string; totalPages: number } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const contentW = 210 - margin * 2;
  const today = todayIso();
  const sectionTitle = 'Livro Razão Analítico';

  addAccountingHeaderBand(
    doc,
    sectionTitle,
    params.client,
    params.periodLabel,
    params.provider,
    params.accountant,
  );
  let y = 36;

  const ensureSpace = (needed: number) => {
    if (y + needed > 274) {
      doc.addPage();
      addAccountingHeaderBand(
        doc,
        sectionTitle,
        params.client,
        params.periodLabel,
        params.provider,
        params.accountant,
      );
      y = 36;
    }
  };

  if (params.ledger.accounts.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_MUTED);
    doc.text('Nenhuma movimentação encontrada para as contas selecionadas.', margin + 2, y + 6);
  } else {
    params.ledger.accounts.forEach((acc) => {
      ensureSpace(24);

      // Account Header Bar
      doc.setFillColor(...PDF_NAVY);
      doc.rect(margin, y, contentW, 6.8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text(`${acc.codigo} — ${acc.nome}`, margin + 2, y + 4.6);
      doc.text(
        `Saldo Anterior: ${pdfMoney(acc.saldoAnteriorAbs)} ${acc.naturezaAnterior}`,
        margin + contentW - 2,
        y + 4.6,
        { align: 'right' },
      );
      y += 6.8;

      // Column headers
      doc.setFillColor(238, 242, 249);
      doc.rect(margin, y, contentW, 5.6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...PDF_NAVY);
      doc.text('Data', margin + 2, y + 3.9);
      doc.text('Nº', margin + 20, y + 3.9);
      doc.text('Histórico', margin + 32, y + 3.9);
      doc.text('Débito', margin + 128, y + 3.9, { align: 'right' });
      doc.text('Crédito', margin + 154, y + 3.9, { align: 'right' });
      doc.text('Saldo', margin + contentW - 2, y + 3.9, { align: 'right' });
      y += 5.6;

      if (acc.movements.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.3);
        doc.setTextColor(...PDF_MUTED);
        doc.text('Sem movimentações no período (apenas saldo anterior transportado).', margin + 2, y + 4.2);
        y += 6;
      } else {
        acc.movements.forEach((mov, idx) => {
          ensureSpace(6);
          if (idx % 2 === 1) {
            doc.setFillColor(...PDF_ZEBRA);
            doc.rect(margin, y, contentW, 5.5, 'F');
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.1);
          doc.setTextColor(...PDF_NAVY);
          doc.text(formatDate(mov.data), margin + 2, y + 3.9);
          doc.text(mov.numero.slice(0, 7), margin + 20, y + 3.9);
          doc.text(mov.historico.slice(0, 44), margin + 32, y + 3.9);
          doc.text(mov.debito > 0 ? pdfMoney(mov.debito) : '—', margin + 128, y + 3.9, { align: 'right' });
          doc.text(mov.credito > 0 ? pdfMoney(mov.credito) : '—', margin + 154, y + 3.9, { align: 'right' });
          doc.text(`${pdfMoney(mov.saldoAcumuladoAbs)} ${mov.naturezaSaldo}`, margin + contentW - 2, y + 3.9, { align: 'right' });
          y += 5.5;
        });
      }

      // Account summary strip
      ensureSpace(8);
      doc.setFillColor(242, 245, 250);
      doc.rect(margin, y, contentW, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(...PDF_NAVY);
      doc.text('Totais da Conta', margin + 2, y + 4.3);
      doc.text(pdfMoney(acc.totalDebitos), margin + 128, y + 4.3, { align: 'right' });
      doc.text(pdfMoney(acc.totalCreditos), margin + 154, y + 4.3, { align: 'right' });
      doc.text(`${pdfMoney(acc.saldoFinalAbs)} ${acc.naturezaFinal}`, margin + contentW - 2, y + 4.3, { align: 'right' });
      doc.setDrawColor(...PDF_BORDER);
      doc.line(margin, y + 6.2, margin + contentW, y + 6.2);
      y += 9.5;
    });
  }

  const totalPages = doc.getNumberOfPages();
  addAccountingPdfFooter(
    doc,
    params.provider,
    params.accountant?.nome || params.provider.contador,
    params.accountant?.crc,
  );

  return {
    blob: doc.output('blob'),
    filename: `livro-razao-${cleanPdfFilename(params.client.nome)}-${today}.pdf`,
    totalPages,
  };
}

// ============================================================================
// 3. LIVRO CAIXA FORMAL (LC 123/2006 / REGIME DE CAIXA COM TERMOS)
// ============================================================================

export function generateFormalCashBookPdf(params: {
  client: Client;
  periodLabel: string;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  cashBook: FormalCashBookReport;
  terms?: BalanceBookTerms;
  includeTerms?: boolean;
}): { blob: Blob; filename: string; totalPages: number } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 13;
  const contentW = 210 - margin * 2;
  const today = todayIso();
  const shouldIncludeTerms = params.includeTerms !== false;

  const bookTerms = withBookTitleTerms(
    params.terms,
    'Livro Caixa (Escrituração Financeira e Bancária)',
    params.client,
    params.provider,
    params.accountant,
  );

  if (shouldIncludeTerms) {
    doc.addPage();
  }

  const sectionTitle = 'Livro Caixa Formal — Entradas, Saídas e Saldo Progressivo';
  addAccountingHeaderBand(
    doc,
    sectionTitle,
    params.client,
    params.periodLabel,
    params.provider,
    params.accountant,
  );
  let y = 36;

  // Saldo Anterior strip
  doc.setFillColor(...PDF_ZEBRA);
  doc.setDrawColor(...PDF_BORDER);
  doc.roundedRect(margin, y, contentW, 8.5, 1.2, 1.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_NAVY);
  doc.text('SALDO ANTERIOR TRANSPORTADO:', margin + 3, y + 5.5);
  doc.text(pdfMoney(params.cashBook.saldoAnterior), margin + contentW - 3, y + 5.5, {
    align: 'right',
  });
  y += 11;

  const drawHeader = () => {
    doc.setFillColor(...PDF_NAVY);
    doc.rect(margin, y, contentW, 6.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(255, 255, 255);
    doc.text('Data', margin + 2, y + 4.6);
    doc.text('Doc.', margin + 20, y + 4.6);
    doc.text('Histórico / Categoria', margin + 37, y + 4.6);
    doc.text('Forma/Banco', margin + 96, y + 4.6);
    doc.text('Entrada', margin + 137, y + 4.6, { align: 'right' });
    doc.text('Saída', margin + 160, y + 4.6, { align: 'right' });
    doc.text('Saldo', margin + contentW - 2, y + 4.6, { align: 'right' });
    y += 6.8;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > 274) {
      doc.addPage();
      addAccountingHeaderBand(
        doc,
        sectionTitle,
        params.client,
        params.periodLabel,
        params.provider,
        params.accountant,
      );
      y = 36;
      drawHeader();
    }
  };

  drawHeader();

  if (params.cashBook.rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.2);
    doc.setTextColor(...PDF_MUTED);
    doc.text('Nenhuma movimentação registrada no Livro Caixa para o período selecionado.', margin + 2, y + 6.5);
    y += 12;
  } else {
    params.cashBook.rows.forEach((row, idx) => {
      ensureSpace(6.2);
      if (idx % 2 === 1) {
        doc.setFillColor(...PDF_ZEBRA);
        doc.rect(margin, y, contentW, 5.8, 'F');
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...PDF_NAVY);
      doc.text(formatDate(row.data), margin + 2, y + 4.1);
      doc.text(row.documentoRef.slice(0, 10), margin + 20, y + 4.1);
      doc.text(`${row.historico} (${row.categoria})`.slice(0, 34), margin + 37, y + 4.1);
      doc.text(row.forma.slice(0, 14), margin + 96, y + 4.1);
      if (row.entrada > 0) {
        doc.setTextColor(...PDF_SUCCESS);
        doc.text(pdfMoney(row.entrada), margin + 137, y + 4.1, { align: 'right' });
      } else {
        doc.setTextColor(...PDF_MUTED);
        doc.text('—', margin + 137, y + 4.1, { align: 'right' });
      }
      if (row.saida > 0) {
        doc.setTextColor(...PDF_DANGER);
        doc.text(pdfMoney(row.saida), margin + 160, y + 4.1, { align: 'right' });
      } else {
        doc.setTextColor(...PDF_MUTED);
        doc.text('—', margin + 160, y + 4.1, { align: 'right' });
      }
      doc.setTextColor(...(row.saldoAcumulado < 0 ? PDF_DANGER : PDF_NAVY));
      doc.setFont('helvetica', 'bold');
      doc.text(pdfMoney(row.saldoAcumulado), margin + contentW - 2, y + 4.1, { align: 'right' });
      y += 5.8;
    });
  }

  ensureSpace(14);
  doc.setFillColor(...PDF_NAVY);
  doc.rect(margin, y + 1, contentW, 7.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(255, 255, 255);
  doc.text(`TOTAIS DO PERÍODO (${params.cashBook.rows.length} mov.)`, margin + 2, y + 5.7);
  doc.text(pdfMoney(params.cashBook.totalEntradas), margin + 137, y + 5.7, { align: 'right' });
  doc.text(pdfMoney(params.cashBook.totalSaidas), margin + 160, y + 5.7, { align: 'right' });
  doc.text(pdfMoney(params.cashBook.saldoFinal), margin + contentW - 2, y + 5.7, { align: 'right' });
  y += 12;

  ensureSpace(40);
  drawAccountingSignatureBlock(doc, Math.max(y + 4, 224), bookTerms, params.client);

  if (shouldIncludeTerms) {
    doc.addPage();
    const finalTotalPages = doc.getNumberOfPages();
    doc.setPage(1);
    renderAccountingBookTermPage({
      doc,
      kind: 'abertura',
      terms: bookTerms,
      client: params.client,
      provider: params.provider,
      accountant: params.accountant,
      totalPages: finalTotalPages,
      periodLabel: params.periodLabel,
    });
    doc.setPage(finalTotalPages);
    renderAccountingBookTermPage({
      doc,
      kind: 'encerramento',
      terms: bookTerms,
      client: params.client,
      provider: params.provider,
      accountant: params.accountant,
      totalPages: finalTotalPages,
      periodLabel: params.periodLabel,
    });
  }

  const totalPages = doc.getNumberOfPages();
  addAccountingPdfFooter(
    doc,
    params.provider,
    params.accountant?.nome || params.provider.contador,
    params.accountant?.crc,
  );

  return {
    blob: doc.output('blob'),
    filename: `livro-caixa-${cleanPdfFilename(params.client.nome)}-${today}.pdf`,
    totalPages,
  };
}

// ============================================================================
// 4. NOTAS EXPLICATIVAS (PDF AVULSO)
// ============================================================================

export function generateExplanatoryNotesPdf(params: {
  client: Client;
  periodLabel: string;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  notes: ClientExplanatoryNotes;
  terms?: BalanceBookTerms;
}): { blob: Blob; filename: string; totalPages: number } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const today = todayIso();
  const resolvedTerms =
    params.terms ||
    buildDefaultBalanceBookTerms(params.client, params.provider, params.accountant, {
      bookType: 'balanco',
    });

  renderExplanatoryNotesIntoDoc({
    doc,
    notes: params.notes,
    client: params.client,
    periodLabel: params.periodLabel,
    provider: params.provider,
    accountant: params.accountant,
    terms: resolvedTerms,
  });

  const totalPages = doc.getNumberOfPages();
  addAccountingPdfFooter(
    doc,
    params.provider,
    params.accountant?.nome || params.provider.contador,
    params.accountant?.crc,
  );

  return {
    blob: doc.output('blob'),
    filename: `notas-explicativas-${cleanPdfFilename(params.client.nome)}-${today}.pdf`,
    totalPages,
  };
}
