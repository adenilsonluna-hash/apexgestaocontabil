import { jsPDF } from 'jspdf';
import {
  BalanceBookTerms,
  ChartAccount,
  Client,
  ClientExplanatoryNotes,
  DocumentThemeId,
  ProviderConfig,
} from '../types/apex';
import {
  AccountingDreReport,
  BalanceSheetReport,
  buildDefaultBalanceBookTerms,
  DEFAULT_CHART_OF_ACCOUNTS,
  generateClosingTermText,
  generateOpeningTermText,
  TrialBalanceReport,
} from './accounting';
import {
  ComparativeBalanceRow,
  ComparativeBalanceSheetReport,
  ComparativeDreReport,
} from './accountingBooks';
import { ResolvedDocumentAccountant } from './accountants';
import { resolveOfficeDocumentBrand } from './brandMedia';
import {
  buildClassicBalanceSheetRows,
  buildClassicDreRows,
  ClassicStatementRow,
} from './classicStatementFormat';
import { DocumentThemeDefinition, resolveDocumentTheme } from './documentThemes';
import { brl, formatDate, todayIso } from './format';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import {
  computeSafeHeaderColumns,
  fitPdfText,
  fitPdfTextWithShrink,
} from './pdfLayout';

export type PdfRgb = [number, number, number];
export const PDF_NAVY: PdfRgb = [17, 24, 39];
export const PDF_TEAL: PdfRgb = [10, 56, 62];
export const PDF_GOLD: PdfRgb = [201, 151, 38];
export const PDF_MUTED: PdfRgb = [75, 85, 99];
export const PDF_BORDER: PdfRgb = [209, 213, 219];
export const PDF_ZEBRA: PdfRgb = [236, 238, 241];
export const PDF_SUCCESS: PdfRgb = [14, 122, 92];
export const PDF_DANGER: PdfRgb = [176, 58, 46];

export const pdfMoney = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

export const cleanPdfFilename = (raw: string): string =>
  (raw || 'empresa')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

const formatPct = (v: number | null): string =>
  v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;

const formatClientAddressLine = (client: Client): string => {
  const addr = client.enderecoDetalhado;
  const parts = addr
    ? [
        addr.logradouro,
        addr.numero ? `nº ${addr.numero}` : '',
        addr.complemento,
        addr.bairro,
        addr.cidade && addr.uf ? `${addr.cidade}/${addr.uf}` : addr.cidade || '',
        addr.cep ? `CEP ${addr.cep}` : '',
      ].filter(Boolean)
    : [];
  return parts.length > 0 ? parts.join(', ') : client.end || 'Endereço cadastrado na Junta Comercial';
};

export const addAccountingHeaderBand = (
  doc: jsPDF,
  title: string,
  client: Client,
  periodLabel: string,
  provider: ProviderConfig,
  accountant?: ResolvedDocumentAccountant,
  themeId?: DocumentThemeId,
) => {
  const pageW = 210;
  const margin = 13;
  const contentW = pageW - margin * 2;
  const cols = computeSafeHeaderColumns(pageW, margin, 0.38, 6);
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);

  // Pure crisp white background across ALL models
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, 30, 'F');

  // Theme-specific top accent styling (subtle, executive, always on white)
  if (theme.headerStyle === 'accent_bar') {
    doc.setFillColor(...theme.primary);
    doc.rect(0, 0, pageW, 2.0, 'F');
    doc.setFillColor(...theme.accent);
    doc.rect(0, 2.0, pageW, 0.55, 'F');
  } else if (theme.headerStyle === 'double_rule') {
    doc.setDrawColor(...theme.primary);
    doc.setLineWidth(0.75);
    doc.line(margin, 4.5, pageW - margin, 4.5);
    doc.setDrawColor(...theme.accent);
    doc.setLineWidth(0.3);
    doc.line(margin, 5.7, pageW - margin, 5.7);
  } else if (theme.headerStyle === 'minimal_line') {
    doc.setDrawColor(...theme.ruleSoft);
    doc.setLineWidth(0.35);
    doc.line(margin, 4.5, pageW - margin, 4.5);
  }

  // Centered bold uppercase statement title (matches classic CFC Balanço Patrimonial header)
  doc.setFont('helvetica', 'bold');
  const titleFitted = fitPdfTextWithShrink(doc, title.toUpperCase(), contentW - 8, 11.2, 8.6);
  doc.setFontSize(titleFitted.fontSize);
  doc.setTextColor(...theme.primary);
  doc.text(titleFitted.text, pageW / 2, 11.4, { align: 'center' });

  // Metadata row: Left = Entity & Period, Right = Office & Responsible Accountant
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...theme.ink);
  const clientLine = `${client.nome}${client.doc ? ` · CNPJ/CPF: ${client.doc}` : ''}`;
  doc.text(fitPdfText(doc, clientLine, cols.leftMaxW), cols.leftX, 17.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(
      doc,
      `Período: ${periodLabel} · Emitido em ${formatDate(todayIso())}`,
      cols.leftMaxW,
    ),
    cols.leftX,
    22.2,
  );

  const officeBrand = resolveOfficeDocumentBrand(provider);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...theme.primary);
  doc.text(fitPdfText(doc, provider.nome, cols.rightMaxW), cols.rightX, 17.6, { align: 'right' });

  const resp = accountant?.nome || provider.contador;
  const crc = accountant?.crc ? ` · ${accountant.crc}` : '';
  const rightSub = officeBrand.slogan ? `${resp}${crc}` : `Resp.: ${resp}${crc}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...theme.muted);
  doc.text(fitPdfText(doc, rightSub, cols.rightMaxW), cols.rightX, 22.2, { align: 'right' });

  // Clean horizontal separator under header
  doc.setDrawColor(...theme.ruleStrong);
  doc.setLineWidth(theme.headerStyle === 'minimal_line' ? 0.35 : 0.55);
  doc.line(margin, 25.8, pageW - margin, 25.8);
  if (theme.headerStyle === 'accent_bar' || theme.headerStyle === 'double_rule') {
    doc.setDrawColor(...theme.accent);
    doc.setLineWidth(0.28);
    doc.line(margin, 26.8, pageW - margin, 26.8);
  }
};

/**
 * Renders a classic 4-column accounting statement table (Código | Classificação | Descrição | Saldo Atual)
 * on pure white paper with crisp horizontal rules, hierarchical indentation, and zebra shading.
 */
export const renderClassicStatementTablePdf = (params: {
  doc: jsPDF;
  rows: ClassicStatementRow[];
  theme: DocumentThemeDefinition;
  startY: number;
  margin?: number;
  maxY?: number;
  valueHeader?: string;
  onNewPage: () => number;
}): number => {
  const {
    doc,
    rows,
    theme,
    margin = 13,
    maxY = 274,
    valueHeader = 'Saldo Atual',
    onNewPage,
  } = params;
  const pageW = 210;
  const contentW = pageW - margin * 2; // 184mm

  // Column x-positions & widths matching classic Brazilian CFC layout
  const colCodigoRightX = margin + 12.5;
  const colClassX = margin + 15.5;
  const colClassW = 28;
  const colDescX = margin + 45.5;
  const colValRightX = pageW - margin - 1.5;
  const colValW = 34;

  let y = params.startY;

  const drawTableHeader = () => {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentW, 6.8, 'F');

    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.45);
    doc.line(margin, y, pageW - margin, y);
    doc.line(margin, y + 6.8, pageW - margin, y + 6.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.1);
    doc.setTextColor(...theme.primary);
    doc.text('Código', colCodigoRightX, y + 4.7, { align: 'right' });
    doc.text('Classificação', colClassX, y + 4.7);
    doc.text('Descrição', colDescX, y + 4.7);
    doc.text(valueHeader, colValRightX, y + 4.7, { align: 'right' });

    y += 7.8;
  };

  drawTableHeader();

  let visualRowIdx = 0;
  for (const row of rows) {
    const spacerH = row.spacerBefore ? 2.8 : 0;
    const rowH = row.isMajorTotal ? 5.8 : 5.2;

    if (y + spacerH + rowH > maxY) {
      y = onNewPage();
      drawTableHeader();
      visualRowIdx = 0;
    } else if (spacerH > 0) {
      y += spacerH;
    }

    if (row.isMajorTotal) {
      doc.setFillColor(...theme.subtotalBg);
      doc.rect(margin, y, contentW, rowH, 'F');
    } else if (visualRowIdx % 2 === 0) {
      doc.setFillColor(...theme.zebraBg);
      doc.rect(margin, y, contentW, rowH, 'F');
    } else {
      doc.setFillColor(255, 255, 255);
      doc.rect(margin, y, contentW, rowH, 'F');
    }

    const indentMm = Math.min(row.level * 3.4, 15);
    const descX = colDescX + indentMm;
    const descMaxW = Math.max(36, colValRightX - colValW - descX - 2);
    const textY = y + (row.isMajorTotal ? 4.0 : 3.65);

    doc.setFont('helvetica', row.isGroup ? 'bold' : 'normal');
    doc.setFontSize(row.isMajorTotal ? 8.0 : 7.5);
    doc.setTextColor(...(row.isMajorTotal ? theme.primary : theme.ink));

    if (row.codigoReduzido) {
      doc.text(row.codigoReduzido, colCodigoRightX, textY, { align: 'right' });
    }
    doc.text(fitPdfText(doc, row.classificacao, colClassW), colClassX, textY);
    doc.text(fitPdfText(doc, row.descricao, descMaxW), descX, textY);

    doc.text(row.saldoFormatado, colValRightX, textY, { align: 'right' });

    y += rowH;
    visualRowIdx += 1;
  }

  // Closing rule at bottom of statement
  doc.setDrawColor(...theme.ruleStrong);
  doc.setLineWidth(0.4);
  doc.line(margin, y + 0.6, pageW - margin, y + 0.6);
  y += 3.5;

  return y;
};

export const drawAccountingSignatureBlock = (
  doc: jsPDF,
  yStart: number,
  terms: BalanceBookTerms,
  client: Client,
  theme?: DocumentThemeDefinition,
) => {
  const leftCenter = 56;
  const rightCenter = 154;
  const sigColMaxW = 72;
  const inkColor = theme ? theme.ink : PDF_NAVY;
  const primaryColor = theme ? theme.primary : PDF_NAVY;
  const mutedColor = theme ? theme.muted : PDF_MUTED;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...inkColor);
  doc.text(
    fitPdfText(doc, `${terms.cidade || 'Brasil'}, ${formatDate(terms.dataEmissao || todayIso())}`, 160),
    105,
    yStart,
    { align: 'center' },
  );

  const lineY = yStart + 20;
  doc.setDrawColor(...primaryColor);
  doc.setLineWidth(0.32);
  doc.line(22, lineY, 90, lineY);
  doc.line(120, lineY, 188, lineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(...primaryColor);
  doc.text(fitPdfText(doc, terms.socioNome || client.nome, sigColMaxW), leftCenter, lineY + 5, {
    align: 'center',
  });
  doc.text(
    fitPdfText(doc, terms.contadorNome || 'Contador Responsável', sigColMaxW),
    rightCenter,
    lineY + 5,
    { align: 'center' },
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...mutedColor);
  doc.text(
    fitPdfText(
      doc,
      `${terms.socioCargo || 'Representante Legal'}${terms.socioCpf ? ` · CPF ${terms.socioCpf}` : ''}`,
      sigColMaxW,
    ),
    leftCenter,
    lineY + 9.5,
    { align: 'center' },
  );
  doc.text(
    fitPdfText(
      doc,
      `Contador Responsável${terms.contadorCrc ? ` · ${terms.contadorCrc}` : ''}`,
      sigColMaxW,
    ),
    rightCenter,
    lineY + 9.5,
    { align: 'center' },
  );
  if (terms.contadorCpf) {
    doc.text(fitPdfText(doc, `CPF ${terms.contadorCpf}`, sigColMaxW), rightCenter, lineY + 13.5, {
      align: 'center',
    });
  }
};

export const renderAccountingBookTermPage = (params: {
  doc: jsPDF;
  kind: 'abertura' | 'encerramento';
  terms: BalanceBookTerms;
  client: Client;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  totalPages: number;
  periodLabel: string;
  themeId?: DocumentThemeId;
}) => {
  const { doc, kind, terms, client, provider, accountant, totalPages, periodLabel, themeId } = params;
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  const margin = 15;
  const contentW = 210 - margin * 2;
  const heading = kind === 'abertura' ? 'TERMO DE ABERTURA' : 'TERMO DE ENCERRAMENTO';

  addAccountingHeaderBand(
    doc,
    `${heading} — ${terms.tituloLivro}`,
    client,
    periodLabel,
    provider,
    accountant,
    theme.id,
  );

  // Decorative outer frame on crisp white paper
  doc.setDrawColor(...theme.ruleSoft);
  doc.setLineWidth(0.4);
  doc.roundedRect(margin, 36, contentW, 234, 2.5, 2.5);

  // Title Block
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.setTextColor(...theme.primary);
  doc.text(fitPdfText(doc, heading, contentW - 16), 105, 53, { align: 'center' });

  doc.setFillColor(...theme.accent);
  doc.rect(75, 56.5, 60, 0.75, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(doc, `${terms.tituloLivro.toUpperCase()} Nº ${terms.livroNumero}`, contentW - 18),
    105,
    64,
    { align: 'center' },
  );

  // Identification Box (crisp white surface with subtle border)
  doc.setFillColor(...theme.zebraBg);
  doc.setDrawColor(...theme.ruleSoft);
  doc.roundedRect(margin + 8, 73, contentW - 16, 48, 2.2, 2.2, 'FD');

  const metaRows: Array<[string, string]> = [
    ['Entidade:', client.nome],
    ['CNPJ / CPF:', client.doc || 'Não informado'],
    ['NIRE / Registro:', terms.nire ? `${terms.nire} — ${terms.juntaComercial}` : terms.juntaComercial],
    ['Endereço:', formatClientAddressLine(client)],
    [
      'Exercício Social:',
      `${formatDate(terms.exercicioInicio)} a ${formatDate(terms.exercicioFim)} · Total de folhas: ${totalPages}`,
    ],
  ];

  let my = 81;
  metaRows.forEach(([label, value]) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...theme.primary);
    doc.text(label, margin + 12, my);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...theme.ink);
    doc.text(fitPdfText(doc, value, contentW - 56), margin + 44, my);
    my += 8.2;
  });

  // Formal Legal Paragraph
  const rawBody =
    kind === 'abertura'
      ? (terms.textoAbertura || '').trim() || generateOpeningTermText(terms, client, totalPages)
      : (terms.textoEncerramento || '').trim() || generateClosingTermText(terms, client, totalPages);

  const syncedBody = rawBody
    .replace(
      /com \d+ folha\(s\) numerada\(s\) eletronicamente de 1 a \d+/i,
      `com ${totalPages} folha(s) numerada(s) eletronicamente de 1 a ${totalPages}`,
    )
    .replace(
      /contendo \d+ folha\(s\) numerada\(s\) seguidamente de 1 a \d+/i,
      `contendo ${totalPages} folha(s) numerada(s) seguidamente de 1 a ${totalPages}`,
    );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(...theme.ink);
  const bodyLines = doc.splitTextToSize(syncedBody, contentW - 20);
  doc.text(bodyLines, margin + 10, 139, { lineHeightFactor: 1.55 });

  // Signature Block
  drawAccountingSignatureBlock(doc, 224, terms, client, theme);
};

export const addAccountingPdfFooter = (
  doc: jsPDF,
  provider: ProviderConfig,
  accountantName: string,
  crc?: string,
  themeId?: DocumentThemeId,
) => {
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  stampPdfFooterOnAllPages(doc, provider, {
    margin: 13,
    pageLabel: 'Folha',
    fallbackLeft: `Escrituração Contábil · Responsável Técnico: ${accountantName}${crc ? ` (${crc})` : ''}`,
    borderColor: theme.ruleSoft,
    textColor: theme.muted,
  });
};

export const renderExplanatoryNotesIntoDoc = (params: {
  doc: jsPDF;
  notes: ClientExplanatoryNotes;
  client: Client;
  periodLabel: string;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  terms?: BalanceBookTerms;
  themeId?: DocumentThemeId;
}) => {
  const { doc, notes, client, periodLabel, provider, accountant, terms, themeId } = params;
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  const margin = 13;
  const contentW = 210 - margin * 2;
  const sectionTitle = 'Notas Explicativas às Demonstrações Contábeis';

  addAccountingHeaderBand(doc, sectionTitle, client, periodLabel, provider, accountant, theme.id);
  let y = 32;

  // Norma aplicada strip on crisp white paper
  doc.setFillColor(...theme.zebraBg);
  doc.setDrawColor(...theme.ruleSoft);
  doc.roundedRect(margin, y, contentW, 11.5, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...theme.primary);
  doc.text(fitPdfText(doc, `Base Normativa: ${notes.normaAplicada}`, contentW - 6), margin + 3, y + 4.7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(
      doc,
      `Exercício Social: ${notes.exercicio} · Atualizado em ${formatDate(notes.atualizadoEm || todayIso())}`,
      contentW - 6,
    ),
    margin + 3,
    y + 9,
  );
  y += 15.5;

  const ensureSpace = (needed: number) => {
    if (y + needed > 274) {
      doc.addPage();
      addAccountingHeaderBand(doc, sectionTitle, client, periodLabel, provider, accountant, theme.id);
      y = 32;
    }
  };

  notes.itens.forEach((item) => {
    const bodyLines = doc.splitTextToSize(item.conteudo || '', contentW - 4);
    const blockHeight = 8 + bodyLines.length * 4.5 + 5;
    ensureSpace(Math.min(blockHeight, 40));

    doc.setFillColor(...theme.subtotalBg);
    doc.roundedRect(margin, y, contentW, 6.2, 1.2, 1.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...theme.primary);
    doc.text(fitPdfText(doc, `${item.numero} — ${item.titulo}`, contentW - 4), margin + 2, y + 4.3);
    y += 8.2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...theme.ink);
    for (const line of bodyLines) {
      ensureSpace(5);
      doc.text(line, margin + 2, y);
      y += 4.5;
    }
    y += 4;
  });

  if (terms) {
    ensureSpace(42);
    drawAccountingSignatureBlock(doc, Math.max(y + 6, 224), terms, client, theme);
  }
};

export type AccountingReportKind = 'balancete' | 'dre' | 'balanco' | 'balanco_abertura';

export function generateAccountingReportPdf(params: {
  kind: AccountingReportKind;
  client: Client;
  periodLabel: string;
  provider: ProviderConfig;
  accountant?: ResolvedDocumentAccountant;
  trialBalance?: TrialBalanceReport;
  dre?: AccountingDreReport;
  balanceSheet?: BalanceSheetReport;
  comparativeBalanceSheet?: ComparativeBalanceSheetReport;
  comparativeDre?: ComparativeDreReport;
  explanatoryNotes?: ClientExplanatoryNotes;
  terms?: BalanceBookTerms;
  chartAccounts?: ChartAccount[];
  themeId?: DocumentThemeId;
  includeTerms?: boolean;
  includeDre?: boolean;
  includeNotes?: boolean;
}): { blob: Blob; filename: string; totalPages: number } {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const theme = resolveDocumentTheme(params.themeId || params.provider.pdfTheme);
  const chartAccounts = params.chartAccounts || DEFAULT_CHART_OF_ACCOUNTS;
  const margin = 13;
  const contentW = 210 - margin * 2;
  const today = todayIso();
  const titleMap: Record<AccountingReportKind, string> = {
    balancete: 'Balancete de Verificação Contábil',
    dre: params.comparativeDre
      ? 'DRE Contábil Comparativa (2 Exercícios)'
      : 'Demonstração do Resultado do Exercício (DRE)',
    balanco: params.comparativeBalanceSheet
      ? 'Balanço Patrimonial Comparativo (2 Exercícios)'
      : 'Balanço Patrimonial',
    balanco_abertura: 'Balanço de Abertura',
  };

  const isBalanceBook = params.kind === 'balanco' || params.kind === 'balanco_abertura';
  const shouldIncludeTerms = Boolean(isBalanceBook && params.includeTerms);
  const resolvedTerms: BalanceBookTerms =
    params.terms ||
    buildDefaultBalanceBookTerms(params.client, params.provider, params.accountant, {
      bookType: params.kind === 'balanco_abertura' ? 'balanco_abertura' : 'balanco',
    });

  // If including Opening & Closing Terms, reserve Page 1 for Termo de Abertura
  if (shouldIncludeTerms) {
    doc.addPage();
  }

  let currentSectionTitle = titleMap[params.kind];
  const drawPageHeader = (): number => {
    addAccountingHeaderBand(
      doc,
      currentSectionTitle,
      params.client,
      params.periodLabel,
      params.provider,
      params.accountant,
      theme.id,
    );
    return 31;
  };

  let y = drawPageHeader();

  const ensureSpace = (needed: number) => {
    if (y + needed > 274) {
      doc.addPage();
      y = drawPageHeader();
    }
  };

  const renderDreClassic = (dre: AccountingDreReport) => {
    const dreRows = buildClassicDreRows(dre, chartAccounts);
    y = renderClassicStatementTablePdf({
      doc,
      rows: dreRows,
      theme,
      startY: y,
      margin,
      valueHeader: 'Saldo Atual',
      onNewPage: () => {
        doc.addPage();
        return drawPageHeader();
      },
    });
  };

  const renderComparativeDreTable = (compDre: ComparativeDreReport) => {
    const drawHeader = () => {
      doc.setFillColor(255, 255, 255);
      doc.rect(margin, y, contentW, 7, 'F');
      doc.setDrawColor(...theme.ruleStrong);
      doc.setLineWidth(0.45);
      doc.line(margin, y, margin + contentW, y);
      doc.line(margin, y + 7, margin + contentW, y + 7);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...theme.primary);
      doc.text('Descrição / Conta', margin + 2, y + 4.8);
      doc.text(fitPdfText(doc, compDre.currentLabel, 30), margin + 128, y + 4.8, { align: 'right' });
      doc.text(fitPdfText(doc, compDre.priorLabel, 30), margin + 160, y + 4.8, { align: 'right' });
      doc.text('Var. %', margin + contentW - 2, y + 4.8, { align: 'right' });
      y += 7.8;
    };

    drawHeader();
    compDre.rows.forEach((row, idx) => {
      ensureSpace(7);
      if (y === 31) drawHeader();
      if (row.isSubtotal) {
        doc.setFillColor(...theme.subtotalBg);
        doc.rect(margin, y, contentW, 6.4, 'F');
      } else if (idx % 2 === 0) {
        doc.setFillColor(...theme.zebraBg);
        doc.rect(margin, y, contentW, 6.4, 'F');
      }
      doc.setFont('helvetica', row.isSubtotal ? 'bold' : 'normal');
      doc.setFontSize(row.isSubtotal ? 7.9 : 7.5);
      doc.setTextColor(...(row.isSubtotal ? theme.primary : theme.ink));
      const lbl = row.codigo ? `  ${row.codigo} — ${row.label}` : row.label;
      doc.text(fitPdfText(doc, lbl, 96), margin + 2, y + 4.4);
      doc.text(pdfMoney(row.valorAtual), margin + 128, y + 4.4, { align: 'right' });
      doc.text(pdfMoney(row.valorAnterior), margin + 160, y + 4.4, { align: 'right' });
      doc.text(formatPct(row.variacaoPct), margin + contentW - 2, y + 4.4, { align: 'right' });
      y += 6.4;
    });
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.4);
    doc.line(margin, y + 0.5, margin + contentW, y + 0.5);
    y += 3;
  };

  if (params.kind === 'balancete' && params.trialBalance) {
    const cols = [26, 72, 21, 21, 22, 22]; // 184mm
    const headers = ['Código', 'Conta Contábil', 'Débitos', 'Créditos', 'Saldo Dev.', 'Saldo Cred.'];

    const drawHeaderRow = () => {
      doc.setFillColor(255, 255, 255);
      doc.rect(margin, y, contentW, 7, 'F');
      doc.setDrawColor(...theme.ruleStrong);
      doc.setLineWidth(0.45);
      doc.line(margin, y, margin + contentW, y);
      doc.line(margin, y + 7, margin + contentW, y + 7);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...theme.primary);
      let x = margin;
      headers.forEach((h, i) => {
        const alignRight = i >= 2;
        doc.text(h, alignRight ? x + cols[i] - 2 : x + 2, y + 4.8, {
          align: alignRight ? 'right' : 'left',
        });
        x += cols[i];
      });
      y += 7.8;
    };

    drawHeaderRow();
    params.trialBalance.rows.forEach((row, idx) => {
      ensureSpace(6.5);
      if (y === 31) drawHeaderRow();
      if (!row.analitica || idx % 2 === 0) {
        const rowBg: PdfRgb = row.analitica ? theme.zebraBg : theme.subtotalBg;
        doc.setFillColor(...rowBg);
        doc.rect(margin, y, contentW, 5.8, 'F');
      }
      doc.setFont('helvetica', row.analitica ? 'normal' : 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...(row.analitica ? theme.ink : theme.primary));
      let x = margin;
      doc.text(fitPdfText(doc, row.codigo, cols[0] - 3), x + 2, y + 4.1);
      x += cols[0];
      doc.text(fitPdfText(doc, row.nome, cols[1] - 3), x + 2, y + 4.1);
      x += cols[1];
      doc.text(pdfMoney(row.debitos), x + cols[2] - 2, y + 4.1, { align: 'right' });
      x += cols[2];
      doc.text(pdfMoney(row.creditos), x + cols[3] - 2, y + 4.1, { align: 'right' });
      x += cols[3];
      doc.text(row.saldoDevedor > 0 ? pdfMoney(row.saldoDevedor) : '—', x + cols[4] - 2, y + 4.1, {
        align: 'right',
      });
      x += cols[4];
      doc.text(row.saldoCredor > 0 ? pdfMoney(row.saldoCredor) : '—', x + cols[5] - 2, y + 4.1, {
        align: 'right',
      });
      y += 5.8;
    });

    ensureSpace(10);
    doc.setFillColor(...theme.subtotalBg);
    doc.rect(margin, y + 1, contentW, 7.2, 'F');
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.45);
    doc.line(margin, y + 1, margin + contentW, y + 1);
    doc.line(margin, y + 8.2, margin + contentW, y + 8.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...theme.primary);
    doc.text('TOTAIS ANALÍTICOS', margin + 2, y + 5.7);
    let x = margin + cols[0] + cols[1];
    doc.text(pdfMoney(params.trialBalance.totalDebitos), x + cols[2] - 2, y + 5.7, { align: 'right' });
    x += cols[2];
    doc.text(pdfMoney(params.trialBalance.totalCreditos), x + cols[3] - 2, y + 5.7, { align: 'right' });
    x += cols[3];
    doc.text(pdfMoney(params.trialBalance.totalSaldoDevedor), x + cols[4] - 2, y + 5.7, {
      align: 'right',
    });
    x += cols[4];
    doc.text(pdfMoney(params.trialBalance.totalSaldoCredor), x + cols[5] - 2, y + 5.7, {
      align: 'right',
    });
  } else if (params.kind === 'dre' && params.comparativeDre) {
    renderComparativeDreTable(params.comparativeDre);
  } else if (params.kind === 'dre' && params.dre) {
    renderDreClassic(params.dre);
  } else if (isBalanceBook && params.kind === 'balanco' && params.comparativeBalanceSheet) {
    const comp = params.comparativeBalanceSheet;
    const renderCompSection = (title: string, items: ComparativeBalanceRow[]) => {
      ensureSpace(12);
      const sumAtual = items.reduce((s, it) => s + it.valorAtual, 0);
      const sumAnterior = items.reduce((s, it) => s + it.valorAnterior, 0);
      doc.setFillColor(...theme.subtotalBg);
      doc.rect(margin, y, contentW, 6.4, 'F');
      doc.setDrawColor(...theme.ruleStrong);
      doc.setLineWidth(0.35);
      doc.line(margin, y, margin + contentW, y);
      doc.line(margin, y + 6.4, margin + contentW, y + 6.4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...theme.primary);
      doc.text(title, margin + 2, y + 4.4);
      doc.text(pdfMoney(sumAtual), margin + 128, y + 4.4, { align: 'right' });
      doc.text(pdfMoney(sumAnterior), margin + 160, y + 4.4, { align: 'right' });
      doc.text(
        formatPct(
          Math.abs(sumAnterior) < 0.005 ? null : ((sumAtual - sumAnterior) / Math.abs(sumAnterior)) * 100,
        ),
        margin + contentW - 2,
        y + 4.4,
        { align: 'right' },
      );
      y += 6.4;

      if (items.length === 0) {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.5);
        doc.setTextColor(...theme.muted);
        doc.text('Sem saldo registrado.', margin + 2, y + 4.3);
        y += 5.8;
      } else {
        items.forEach((it, idx) => {
          ensureSpace(6);
          if (idx % 2 === 0) {
            doc.setFillColor(...theme.zebraBg);
            doc.rect(margin, y, contentW, 5.6, 'F');
          }
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(...theme.ink);
          doc.text(fitPdfText(doc, `${it.codigo} — ${it.nome}`, 96), margin + 2, y + 4.0);
          doc.text(pdfMoney(it.valorAtual), margin + 128, y + 4.0, { align: 'right' });
          doc.text(pdfMoney(it.valorAnterior), margin + 160, y + 4.0, { align: 'right' });
          doc.text(formatPct(it.variacaoPct), margin + contentW - 2, y + 4.0, { align: 'right' });
          y += 5.6;
        });
      }
      y += 2;
    };

    // Column legend strip on pure white
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, y, contentW, 6.4, 'F');
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.45);
    doc.line(margin, y, margin + contentW, y);
    doc.line(margin, y + 6.4, margin + contentW, y + 6.4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...theme.primary);
    doc.text('Conta Patrimonial', margin + 2, y + 4.4);
    doc.text(comp.currentLabel.slice(0, 16), margin + 128, y + 4.4, { align: 'right' });
    doc.text(comp.priorLabel.slice(0, 16), margin + 160, y + 4.4, { align: 'right' });
    doc.text('Var. %', margin + contentW - 2, y + 4.4, { align: 'right' });
    y += 8;

    renderCompSection('1.1 ATIVO CIRCULANTE', comp.ativoCirculante);
    renderCompSection('1.2 ATIVO NÃO CIRCULANTE', comp.ativoNaoCirculante);
    ensureSpace(10);
    doc.setFillColor(...theme.subtotalBg);
    doc.rect(margin, y, contentW, 7.2, 'F');
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.4);
    doc.line(margin, y, margin + contentW, y);
    doc.line(margin, y + 7.2, margin + contentW, y + 7.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...theme.primary);
    doc.text('TOTAL DO ATIVO', margin + 2, y + 4.9);
    doc.text(pdfMoney(comp.atual.totalAtivo), margin + 128, y + 4.9, { align: 'right' });
    doc.text(pdfMoney(comp.anterior.totalAtivo), margin + 160, y + 4.9, { align: 'right' });
    doc.text(formatPct(comp.variacaoTotalAtivoPct), margin + contentW - 2, y + 4.9, { align: 'right' });
    y += 10;

    renderCompSection('2.1 PASSIVO CIRCULANTE', comp.passivoCirculante);
    renderCompSection('2.2 PASSIVO NÃO CIRCULANTE', comp.passivoNaoCirculante);
    renderCompSection('2.3 PATRIMÔNIO LÍQUIDO', comp.patrimonioLiquido);
    ensureSpace(10);
    doc.setFillColor(...theme.subtotalBg);
    doc.rect(margin, y, contentW, 7.2, 'F');
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.4);
    doc.line(margin, y, margin + contentW, y);
    doc.line(margin, y + 7.2, margin + contentW, y + 7.2);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...theme.primary);
    doc.text('TOTAL DO PASSIVO + PATRIMÔNIO LÍQUIDO', margin + 2, y + 4.9);
    doc.text(pdfMoney(comp.atual.totalPassivoEPl), margin + 128, y + 4.9, { align: 'right' });
    doc.text(pdfMoney(comp.anterior.totalPassivoEPl), margin + 160, y + 4.9, { align: 'right' });
    doc.text(formatPct(comp.variacaoTotalPassivoEPlPct), margin + contentW - 2, y + 4.9, { align: 'right' });
    y += 10;

    ensureSpace(40);
    drawAccountingSignatureBlock(doc, Math.max(y + 4, 224), resolvedTerms, params.client, theme);

    if (params.includeDre && (params.comparativeDre || params.dre)) {
      doc.addPage();
      currentSectionTitle = params.comparativeDre
        ? 'DRE Contábil Comparativa (2 Exercícios)'
        : 'Demonstração do Resultado do Exercício (DRE)';
      y = drawPageHeader();
      if (params.comparativeDre) {
        renderComparativeDreTable(params.comparativeDre);
      } else if (params.dre) {
        renderDreClassic(params.dre);
      }
      ensureSpace(40);
      drawAccountingSignatureBlock(doc, Math.max(y + 8, 224), resolvedTerms, params.client, theme);
    }

    if (params.includeNotes && params.explanatoryNotes && params.explanatoryNotes.itens.length > 0) {
      doc.addPage();
      renderExplanatoryNotesIntoDoc({
        doc,
        notes: params.explanatoryNotes,
        client: params.client,
        periodLabel: params.periodLabel,
        provider: params.provider,
        accountant: params.accountant,
        terms: resolvedTerms,
        themeId: theme.id,
      });
    }
  } else if (isBalanceBook && params.balanceSheet) {
    const bs = params.balanceSheet;
    const classicRows = buildClassicBalanceSheetRows(bs, chartAccounts);

    y = renderClassicStatementTablePdf({
      doc,
      rows: classicRows,
      theme,
      startY: y,
      margin,
      valueHeader: 'Saldo Atual',
      onNewPage: () => {
        doc.addPage();
        return drawPageHeader();
      },
    });

    // Verification equation strip
    ensureSpace(10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...(bs.balanced ? theme.positive : theme.negative));
    doc.text(
      bs.balanced
        ? `Equação Patrimonial validada: Ativo (${pdfMoney(bs.totalAtivo)}) = Passivo + PL (${pdfMoney(bs.totalPassivoEPl)}).`
        : `Atenção: Diferença patrimonial entre Ativo (${pdfMoney(bs.totalAtivo)}) e Passivo + PL (${pdfMoney(bs.totalPassivoEPl)}).`,
      margin,
      y + 2.5,
    );
    y += 9;

    // Signature block at bottom of balance sheet
    ensureSpace(40);
    drawAccountingSignatureBlock(doc, Math.max(y + 4, 224), resolvedTerms, params.client, theme);

    // Optional DRE page appended inside the Balance Book
    if (params.includeDre && params.dre && params.kind === 'balanco') {
      doc.addPage();
      currentSectionTitle = 'Demonstração do Resultado do Exercício (DRE)';
      y = drawPageHeader();
      renderDreClassic(params.dre);
      ensureSpace(40);
      drawAccountingSignatureBlock(doc, Math.max(y + 8, 224), resolvedTerms, params.client, theme);
    }

    // Optional Explanatory Notes appended inside the Balance Book
    if (
      params.includeNotes &&
      params.explanatoryNotes &&
      params.explanatoryNotes.itens.length > 0 &&
      params.kind === 'balanco'
    ) {
      doc.addPage();
      renderExplanatoryNotesIntoDoc({
        doc,
        notes: params.explanatoryNotes,
        client: params.client,
        periodLabel: params.periodLabel,
        provider: params.provider,
        accountant: params.accountant,
        terms: resolvedTerms,
        themeId: theme.id,
      });
    }
  }

  // Finalize Termo de Abertura (Page 1) & Termo de Encerramento (Final Page) with exact page count
  if (shouldIncludeTerms) {
    doc.addPage();
    const finalTotalPages = doc.getNumberOfPages();

    doc.setPage(1);
    renderAccountingBookTermPage({
      doc,
      kind: 'abertura',
      terms: resolvedTerms,
      client: params.client,
      provider: params.provider,
      accountant: params.accountant,
      totalPages: finalTotalPages,
      periodLabel: params.periodLabel,
      themeId: theme.id,
    });

    doc.setPage(finalTotalPages);
    renderAccountingBookTermPage({
      doc,
      kind: 'encerramento',
      terms: resolvedTerms,
      client: params.client,
      provider: params.provider,
      accountant: params.accountant,
      totalPages: finalTotalPages,
      periodLabel: params.periodLabel,
      themeId: theme.id,
    });
  }

  const totalPages = doc.getNumberOfPages();
  addAccountingPdfFooter(
    doc,
    params.provider,
    params.accountant?.nome || params.provider.contador,
    params.accountant?.crc,
    theme.id,
  );
  const blob = doc.output('blob');
  const filename = `${params.kind}-${cleanPdfFilename(params.client.nome)}-${today}.pdf`;
  return { blob, filename, totalPages };
}


