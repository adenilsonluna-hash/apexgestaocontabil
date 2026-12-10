import { jsPDF } from 'jspdf';
import { APEX_LOGO_DARK } from '../assets/apexLogos';
import { DocumentThemeId, ProviderConfig, ReportSubView } from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { loadImageAsPngForPdf, resolveOfficeDocumentBrand } from './brandMedia';
import { resolveDocumentTheme } from './documentThemes';
import { brl, formatDate, monthLabel } from './format';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import {
  computeContainedLogoRect,
  fitPdfText,
  fitPdfTextWithShrink,
} from './pdfLayout';
import {
  ComprehensiveReportsSnapshot,
  REPORT_TAB_TITLES,
} from './reports';
import {
  formatEmissionDateTimeBr,
  generateReportValidationCode,
} from './reportIdentity';

type Rgb = [number, number, number];

const NAVY: Rgb = [7, 27, 45];
const TEAL: Rgb = [10, 56, 62];
const GOLD: Rgb = [212, 152, 26];
const MUTED: Rgb = [71, 88, 108];
const BORDER: Rgb = [216, 226, 234];
const GREEN: Rgb = [14, 122, 92];
const RED: Rgb = [176, 58, 46];
const AMBER: Rgb = [184, 110, 0];
const SOFT_BG: Rgb = [243, 247, 250];
const ZEBRA_BG: Rgb = [248, 251, 253];

interface PdfTableColumn {
  header: string;
  width: number;
  align?: 'left' | 'right';
}

interface PdfKpiItem {
  label: string;
  value: string;
  sub: string;
  color: Rgb;
}

const SIT_LABELS: Record<'dia' | 'atraso' | 'sem' | 'inativo', string> = {
  dia: 'Em dia',
  atraso: 'Em atraso',
  sem: 'Sem lanç.',
  inativo: 'Inativo',
};

const money = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

const truncateToFit = (doc: jsPDF, raw: string, maxWidth: number): string => {
  const text = String(raw || '');
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.length < text.length ? `${out}…` : out;
};

export async function generateReportPdf(
  snapshot: ComprehensiveReportsSnapshot,
  scope: ReportSubView | 'todos',
  provider: ProviderConfig,
  accountant?: ResolvedDocumentAccountant,
  themeId?: DocumentThemeId,
  actorName?: string,
): Promise<{ blob: Blob; filename: string; validationCode: string }> {
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  const accNome = accountant?.nome || provider.contador;
  const accCrc = accountant?.crc || '';
  const accCpf = accountant?.cpf || provider.cpf;
  const officeBrand = resolveOfficeDocumentBrand(provider);
  const logo = await loadImageAsPngForPdf(officeBrand.logoUrl, APEX_LOGO_DARK, {
    ...officeBrand,
    adaptDarkInk: false,
  });

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 13;
  const contentWidth = pageWidth - margin * 2;
  const footerReserved = 19;

  // Crisp pure white (#FFFFFF) header across ALL models
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, 35, 'F');

  if (theme.headerStyle === 'accent_bar') {
    doc.setFillColor(...theme.primary);
    doc.rect(0, 0, pageWidth, 2.2, 'F');
    doc.setFillColor(...theme.accent);
    doc.rect(0, 2.2, pageWidth, 0.65, 'F');
  } else if (theme.headerStyle === 'double_rule') {
    doc.setDrawColor(...theme.primary);
    doc.setLineWidth(0.8);
    doc.line(margin, 4.5, pageWidth - margin, 4.5);
    doc.setDrawColor(...theme.accent);
    doc.setLineWidth(0.32);
    doc.line(margin, 5.8, pageWidth - margin, 5.8);
  } else if (theme.headerStyle === 'minimal_line') {
    doc.setDrawColor(...theme.ruleSoft);
    doc.setLineWidth(0.35);
    doc.line(margin, 4.5, pageWidth - margin, 4.5);
  }

  let logoRightEdge = margin;
  if (logo) {
    const logoFrameW = 34;
    const logoFrameH = 22;
    const logoFrameY = 7;
    const fittedLogo = computeContainedLogoRect(
      logo.w,
      logo.h,
      margin,
      logoFrameY,
      logoFrameW,
      logoFrameH,
      false,
    );
    doc.addImage(logo.d, 'PNG', fittedLogo.x, fittedLogo.y, fittedLogo.w, fittedLogo.h);
    logoRightEdge = margin + logoFrameW + 6;
  }

  const headerRightMaxW = Math.max(84, pageWidth - margin - logoRightEdge);
  const reportTitle = REPORT_TAB_TITLES[scope] || 'Relatório Financeiro e de Gestão';
  doc.setFont('helvetica', 'bold');
  const titleFitted = fitPdfTextWithShrink(
    doc,
    reportTitle.toUpperCase(),
    headerRightMaxW,
    scope === 'todos' ? 11.2 : 12.6,
    8.8,
  );
  doc.setFontSize(titleFitted.fontSize);
  doc.setTextColor(...theme.primary);
  doc.text(titleFitted.text, pageWidth - margin, 14, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...theme.accent);
  const brandLine = officeBrand.slogan
    ? `${provider.nome} · ${officeBrand.slogan}`
    : provider.nome;
  doc.text(fitPdfText(doc, brandLine, headerRightMaxW), pageWidth - margin, 20.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(
      doc,
      `Emitido em ${formatDate(snapshot.today)} · Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}`,
      headerRightMaxW,
    ),
    pageWidth - margin,
    26.2,
    { align: 'right' },
  );

  // Clean bottom header rule
  doc.setDrawColor(...theme.ruleStrong);
  doc.setLineWidth(theme.headerStyle === 'minimal_line' ? 0.35 : 0.6);
  doc.line(margin, 31.8, pageWidth - margin, 31.8);
  if (theme.headerStyle === 'accent_bar' || theme.headerStyle === 'double_rule') {
    doc.setDrawColor(...theme.accent);
    doc.setLineWidth(0.28);
    doc.line(margin, 32.9, pageWidth - margin, 32.9);
  }

  let y = 38.5;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - footerReserved) {
      doc.addPage();
      y = 14;
      return true;
    }
    return false;
  };

  // Period & Filters Metadata Box (crisp white surface with soft border)
  doc.setFillColor(...theme.zebraBg);
  doc.setDrawColor(...theme.ruleSoft);
  doc.roundedRect(margin, y, contentWidth, 14.8, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...theme.primary);
  doc.text(
    fitPdfText(doc, `Período de análise: ${snapshot.periodLabel}`, contentWidth - 7),
    margin + 3.5,
    y + 5.7,
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(doc, `Filtros ativos: ${snapshot.filterSummary}`, contentWidth - 7),
    margin + 3.5,
    y + 11.1,
  );
  y += 19.5;

  const drawSectionHeader = (title: string, subtitle?: string) => {
    ensureSpace(16);
    doc.setFillColor(...theme.accent);
    doc.roundedRect(margin, y, 2.2, 5.5, 0.8, 0.8, 'F');
    let subReserved = 0;
    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...theme.muted);
      const subText = fitPdfText(doc, subtitle, 66);
      subReserved = doc.getTextWidth(subText) + 6;
      doc.text(subText, pageWidth - margin, y + 4.1, { align: 'right' });
    }
    doc.setFont('helvetica', 'bold');
    const titleMaxW = Math.max(60, contentWidth - 5 - subReserved);
    const secFitted = fitPdfTextWithShrink(doc, title.toUpperCase(), titleMaxW, 10.2, 8.2);
    doc.setFontSize(secFitted.fontSize);
    doc.setTextColor(...theme.primary);
    doc.text(secFitted.text, margin + 4.8, y + 4.2);
    y += 8;
  };

  const drawSubHeading = (title: string) => {
    ensureSpace(11);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...theme.primary);
    doc.text(title, margin, y + 3.8);
    y += 5.8;
  };

  const drawKpis = (items: PdfKpiItem[]) => {
    ensureSpace(22);
    const gap = 2.5;
    const cardW = (contentWidth - gap * (items.length - 1)) / items.length;
    items.forEach((k, idx) => {
      const x = margin + idx * (cardW + gap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(x, y, cardW, 18.5, 2.8, 2.8, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...MUTED);
      doc.text(truncateToFit(doc, k.label.toUpperCase(), cardW - 5), x + 2.5, y + 5.2);

      doc.setFontSize(10.5);
      doc.setTextColor(...k.color);
      doc.text(truncateToFit(doc, k.value, cardW - 5), x + 2.5, y + 11.4);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...MUTED);
      doc.text(truncateToFit(doc, k.sub, cardW - 5), x + 2.5, y + 16);
    });
    y += 22.5;
  };

  const drawTable = (
    columns: PdfTableColumn[],
    rows: Array<Array<string | { text: string; color?: Rgb; bold?: boolean }>>,
    footerRow?: Array<string | { text: string; color?: Rgb }>,
    emptyMessage = 'Nenhum registro encontrado para os filtros aplicados.',
  ) => {
    if (rows.length === 0) {
      ensureSpace(10);
      doc.setFillColor(...SOFT_BG);
      doc.roundedRect(margin, y, contentWidth, 8.5, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(emptyMessage, margin + 3, y + 5.5);
      y += 11.5;
      return;
    }

    const drawHeader = () => {
      doc.setFillColor(255, 255, 255);
      doc.rect(margin, y, contentWidth, 6.4, 'F');
      doc.setDrawColor(...theme.ruleStrong);
      doc.setLineWidth(0.45);
      doc.line(margin, y, pageWidth - margin, y);
      doc.line(margin, y + 6.4, pageWidth - margin, y + 6.4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.setTextColor(...theme.primary);
      let cx = margin;
      columns.forEach((col) => {
        const tx = col.align === 'right' ? cx + col.width - 1.5 : cx + 1.5;
        doc.text(
          truncateToFit(doc, col.header.toUpperCase(), col.width - 3),
          tx,
          y + 4.3,
          col.align === 'right' ? { align: 'right' } : undefined,
        );
        cx += col.width;
      });
      y += 7;
    };

    ensureSpace(14);
    drawHeader();

    rows.forEach((row, rIdx) => {
      if (y + 6 > pageHeight - footerReserved) {
        doc.addPage();
        y = 14;
        drawHeader();
      }
      if (rIdx % 2 === 0) {
        doc.setFillColor(...theme.zebraBg);
        doc.rect(margin, y, contentWidth, 5.6, 'F');
      }
      let cx = margin;
      columns.forEach((col, cIdx) => {
        const cell = row[cIdx];
        const text = typeof cell === 'string' ? cell : cell?.text ?? '';
        const color = typeof cell === 'string' ? theme.ink : cell?.color ?? theme.ink;
        const isBold = typeof cell === 'string' ? cIdx === 0 : Boolean(cell?.bold);
        doc.setFont('helvetica', isBold ? 'bold' : 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(...color);
        const tx = col.align === 'right' ? cx + col.width - 1.5 : cx + 1.5;
        doc.text(
          truncateToFit(doc, text, col.width - 3),
          tx,
          y + 3.9,
          col.align === 'right' ? { align: 'right' } : undefined,
        );
        cx += col.width;
      });
      y += 5.7;
    });

    if (footerRow) {
      if (y + 7 > pageHeight - footerReserved) {
        doc.addPage();
        y = 14;
      }
      doc.setFillColor(...theme.subtotalBg);
      doc.rect(margin, y, contentWidth, 6.4, 'F');
      doc.setDrawColor(...theme.ruleStrong);
      doc.setLineWidth(0.38);
      doc.line(margin, y, pageWidth - margin, y);
      doc.line(margin, y + 6.4, pageWidth - margin, y + 6.4);
      let cx = margin;
      columns.forEach((col, cIdx) => {
        const cell = footerRow[cIdx];
        const text = typeof cell === 'string' ? cell : cell?.text ?? '';
        const color = typeof cell === 'string' ? theme.primary : cell?.color ?? theme.primary;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...color);
        const tx = col.align === 'right' ? cx + col.width - 1.5 : cx + 1.5;
        doc.text(
          truncateToFit(doc, text, col.width - 3),
          tx,
          y + 4.4,
          col.align === 'right' ? { align: 'right' } : undefined,
        );
        cx += col.width;
      });
      y += 7;
    } else {
      doc.setDrawColor(...theme.ruleSoft);
      doc.setLineWidth(0.3);
      doc.line(margin, y + 0.3, pageWidth - margin, y + 0.3);
    }

    y += 4;
  };

  // --- Section Builders ---

  const renderResumoDre = (prefix = '') => {
    drawSectionHeader(`${prefix}Resumo Financeiro e DRE Mensal`);
    const realizedResult = snapshot.totalRec - snapshot.totalPago;
    drawKpis([
      { label: 'Recebido no período', value: money(snapshot.totalRec), sub: 'baixas realizadas', color: GREEN },
      { label: 'Pago no período', value: money(snapshot.totalPago), sub: 'despesas quitadas', color: RED },
      {
        label: 'Resultado realizado',
        value: money(realizedResult),
        sub: 'recebido − pago',
        color: realizedResult >= 0 ? GREEN : RED,
      },
      {
        label: 'Inadimplência',
        value: money(snapshot.overdueInPeriod),
        sub: `${snapshot.delinquencyPct}% do previsto`,
        color: snapshot.overdueInPeriod > 0 ? AMBER : GREEN,
      },
    ]);

    drawSubHeading('DRE e Resultado Mensal');
    drawTable(
      [
        { header: 'Mês', width: 22 },
        { header: 'A receber', width: 27, align: 'right' },
        { header: 'Recebido', width: 27, align: 'right' },
        { header: 'A pagar', width: 27, align: 'right' },
        { header: 'Pago', width: 27, align: 'right' },
        { header: 'Saldo prev.', width: 27, align: 'right' },
        { header: 'Result. real.', width: 27, align: 'right' },
      ],
      snapshot.dreRows.map((r) => {
        const prevBal = r.prevReceber - r.prevPagar;
        const realBal = r.recebido - r.pago;
        return [
          { text: monthLabel(r.month), bold: true },
          money(r.prevReceber),
          { text: money(r.recebido), color: GREEN },
          money(r.prevPagar),
          { text: money(r.pago), color: RED },
          { text: money(prevBal), color: prevBal < 0 ? RED : NAVY },
          { text: money(realBal), color: realBal < 0 ? RED : GREEN, bold: true },
        ];
      }),
      [
        'Total',
        money(snapshot.totalPrevR),
        { text: money(snapshot.totalRec), color: GREEN },
        money(snapshot.totalPrevP),
        { text: money(snapshot.totalPago), color: RED },
        money(snapshot.totalPrevR - snapshot.totalPrevP),
        { text: money(realizedResult), color: realizedResult < 0 ? RED : GREEN },
      ],
    );
  };

  const renderLedgerSection = (tipo: 'r' | 'p', prefix = '') => {
    const isRec = tipo === 'r';
    const detail = isRec ? snapshot.receivablesDetail : snapshot.payablesDetail;
    drawSectionHeader(
      `${prefix}${isRec ? 'Contas a Receber' : 'Contas a Pagar'}`,
      `${detail.realizedItems.length} baixa(s) · ${detail.openCount} em aberto`,
    );

    drawKpis([
      {
        label: isRec ? 'Total recebido' : 'Total pago',
        value: money(detail.totalRealized),
        sub: `${detail.realizedItems.length} baixa(s)`,
        color: isRec ? GREEN : RED,
      },
      {
        label: 'Previsto no período',
        value: money(detail.totalExpected),
        sub: 'por vencimento',
        color: AMBER,
      },
      {
        label: isRec ? 'A receber em aberto' : 'A pagar em aberto',
        value: money(detail.totalOpen),
        sub: `${detail.openCount} título(s)`,
        color: NAVY,
      },
      {
        label: 'Em atraso',
        value: money(detail.totalOverdue),
        sub: `${detail.overdueCount} vencido(s)`,
        color: detail.totalOverdue > 0 ? RED : GREEN,
      },
    ]);

    if (isRec) {
      drawSubHeading('Aging de Recebíveis em Aberto (todas as datas)');
      drawTable(
        [
          { header: 'Faixa de vencimento', width: 108 },
          { header: 'Títulos', width: 32, align: 'right' },
          { header: 'Saldo em aberto', width: 44, align: 'right' },
        ],
        snapshot.agingBuckets.map((b) => [
          b.label,
          String(b.count),
          {
            text: money(b.amount),
            color: b.key.startsWith('venc_') && b.amount > 0 ? RED : NAVY,
            bold: true,
          },
        ]),
      );
    } else {
      drawSubHeading('Consolidado por Fornecedor');
      drawTable(
        [
          { header: 'Fornecedor', width: 68 },
          { header: 'Abertas', width: 22, align: 'right' },
          { header: 'A pagar', width: 32, align: 'right' },
          { header: 'Em atraso', width: 31, align: 'right' },
          { header: 'Já pago', width: 31, align: 'right' },
        ],
        snapshot.supplierRows.map((s) => [
          { text: s.supplier, bold: true },
          String(s.openCount),
          money(s.openAmount),
          { text: money(s.overdueAmount), color: s.overdueAmount > 0 ? RED : MUTED },
          { text: money(s.paidAmount), color: GREEN, bold: true },
        ]),
        undefined,
        'Sem fornecedores registrados nos filtros atuais.',
      );
    }

    drawSubHeading(`Realizado por ${isRec ? 'Cliente' : 'Fornecedor'}`);
    drawTable(
      [
        { header: isRec ? 'Cliente' : 'Fornecedor', width: 112 },
        { header: 'Qtde', width: 28, align: 'right' },
        { header: 'Total realizado', width: 44, align: 'right' },
      ],
      detail.byPerson.map((p) => [p.label, String(p.count), { text: money(p.total), bold: true }]),
      undefined,
      'Sem baixas no período.',
    );

    drawSubHeading(`Realizado por Forma de ${isRec ? 'Recebimento' : 'Pagamento'}`);
    drawTable(
      [
        { header: 'Forma', width: 112 },
        { header: 'Qtde', width: 28, align: 'right' },
        { header: 'Total realizado', width: 44, align: 'right' },
      ],
      detail.byMethod.map((m) => [m.label, String(m.count), { text: money(m.total), bold: true }]),
      undefined,
      'Sem baixas no período.',
    );

    drawSubHeading(`${isRec ? 'Contas Recebidas' : 'Contas Pagas'} (Detalhamento)`);
    const cols: PdfTableColumn[] = isRec
      ? [
          { header: 'Data', width: 21 },
          { header: 'Cliente', width: 44 },
          { header: 'Descrição', width: 52 },
          { header: 'Forma', width: 22 },
          { header: 'Recibo', width: 19 },
          { header: 'Valor', width: 26, align: 'right' },
        ]
      : [
          { header: 'Data', width: 22 },
          { header: 'Fornecedor', width: 48 },
          { header: 'Descrição', width: 60 },
          { header: 'Forma', width: 26 },
          { header: 'Valor', width: 28, align: 'right' },
        ];

    drawTable(
      cols,
      detail.realizedItems.map(({ entry: l, settlement, counterparty }) => {
        const desc =
          settlement.valor < l.valor ? `${l.desc} (parcial de ${money(l.valor)})` : l.desc;
        return isRec
          ? [
              formatDate(settlement.data),
              { text: counterparty, bold: true },
              desc,
              settlement.forma || '—',
              settlement.rnum || l.rnum || '—',
              { text: money(settlement.valor), color: GREEN, bold: true },
            ]
          : [
              formatDate(settlement.data),
              { text: counterparty, bold: true },
              desc,
              settlement.forma || '—',
              { text: money(settlement.valor), color: RED, bold: true },
            ];
      }),
      isRec
        ? ['Total', '', '', '', '', { text: money(detail.totalRealized), color: GREEN }]
        : ['Total', '', '', '', { text: money(detail.totalRealized), color: RED }],
      `Nenhuma conta ${isRec ? 'recebida' : 'paga'} no período.`,
    );
  };

  const renderClients = (prefix = '') => {
    const rep = snapshot.clientsReport;
    drawSectionHeader(`${prefix}Clientes e Carteira`);
    drawKpis([
      {
        label: 'Clientes cadastrados',
        value: String(rep.totalClients),
        sub: `${rep.activeClients} ativo(s) · ${rep.portalEnabledCount} portal`,
        color: NAVY,
      },
      {
        label: 'MRR da carteira',
        value: money(rep.totalMrr),
        sub: 'contratos ativos',
        color: GREEN,
      },
      {
        label: 'Inadimplência total',
        value: money(rep.totalOverdue),
        sub: `${rep.overdueClientsCount} em atraso`,
        color: rep.totalOverdue > 0 ? RED : GREEN,
      },
      {
        label: 'Pontualidade média',
        value: rep.avgPunctuality !== null ? `${rep.avgPunctuality}%` : '—',
        sub: 'até o vencimento',
        color: AMBER,
      },
    ]);

    drawSubHeading('Relatório Completo da Carteira de Clientes');
    drawTable(
      [
        { header: 'Cliente', width: 44 },
        { header: 'CNPJ / CPF', width: 31 },
        { header: 'Situação', width: 20 },
        { header: 'Contr.', width: 12, align: 'right' },
        { header: 'MRR', width: 22, align: 'right' },
        { header: 'Em aberto', width: 22, align: 'right' },
        { header: 'Em atraso', width: 21, align: 'right' },
        { header: 'Pont.', width: 12, align: 'right' },
      ],
      rep.rows.map((r) => [
        { text: r.nome, bold: true },
        r.doc,
        {
          text: SIT_LABELS[r.sit],
          color: r.sit === 'atraso' ? RED : r.sit === 'dia' ? GREEN : MUTED,
        },
        String(r.contractCount),
        money(r.mrr),
        money(r.aberto),
        { text: money(r.atraso), color: r.atraso > 0 ? RED : MUTED, bold: r.atraso > 0 },
        r.punctuality !== null ? `${r.punctuality}%` : '—',
      ]),
      [
        `Total (${rep.rows.length})`,
        '',
        '',
        String(rep.rows.reduce((s, r) => s + r.contractCount, 0)),
        money(rep.totalMrr),
        money(rep.totalOpen),
        { text: money(rep.totalOverdue), color: rep.totalOverdue > 0 ? RED : GREEN },
        rep.avgPunctuality !== null ? `${rep.avgPunctuality}%` : '—',
      ],
      'Nenhum cliente encontrado.',
    );
  };

  const renderContracts = (prefix = '') => {
    const rep = snapshot.contractsReport;
    drawSectionHeader(`${prefix}Planos e Contratos`);
    drawKpis([
      {
        label: 'Contratos ativos',
        value: String(rep.totalContracts),
        sub: `${rep.byPlan.length} plano(s) em uso`,
        color: NAVY,
      },
      {
        label: 'Receita mensal (MRR)',
        value: money(rep.totalMrr),
        sub: 'faturamento recorrente',
        color: GREEN,
      },
      {
        label: 'Ticket médio',
        value: money(rep.averageTicket),
        sub: 'por contrato',
        color: AMBER,
      },
      {
        label: 'Vigências críticas',
        value: String(rep.expiring30Count + rep.expiredCount),
        sub: `${rep.expiredCount} exp. · ${rep.expiring30Count} em 30d`,
        color: rep.expiredCount > 0 ? RED : AMBER,
      },
    ]);

    drawSubHeading('Distribuição de Receita por Plano');
    drawTable(
      [
        { header: 'Plano', width: 78 },
        { header: 'Contratos', width: 28, align: 'right' },
        { header: 'Receita mensal', width: 44, align: 'right' },
        { header: 'Participação', width: 34, align: 'right' },
      ],
      rep.byPlan.map((p) => [
        { text: p.planName, bold: true },
        String(p.contractCount),
        { text: money(p.mrr), color: GREEN, bold: true },
        `${String(p.sharePct).replace('.', ',')}%`,
      ]),
      undefined,
      'Nenhum contrato cadastrado.',
    );

    drawSubHeading('Relação de Contratos e Vigências');
    drawTable(
      [
        { header: 'Cliente', width: 48 },
        { header: 'Plano', width: 32 },
        { header: 'Mensalidade', width: 26, align: 'right' },
        { header: 'Venc.', width: 13, align: 'right' },
        { header: 'Parcelas', width: 21, align: 'right' },
        { header: 'Saldo aberto', width: 24, align: 'right' },
        { header: 'Expiração', width: 20 },
      ],
      rep.rows.map((r) => [
        { text: r.clientName, bold: true },
        r.planName,
        { text: money(r.valor), bold: true },
        String(r.dia),
        `${r.paidCount}/${r.totalParcels}`,
        money(r.openAmount),
        r.expirationDate
          ? {
              text: formatDate(r.expirationDate),
              color:
                r.daysRemaining !== null && r.daysRemaining < 0
                  ? RED
                  : r.daysRemaining !== null && r.daysRemaining <= 30
                    ? AMBER
                    : NAVY,
            }
          : 'Indeterm.',
      ]),
      undefined,
      'Nenhum contrato encontrado.',
    );
  };

  const renderDocuments = (prefix = '') => {
    const rep = snapshot.docsReport;
    drawSectionHeader(`${prefix}Documentos, Guias e Validades`);
    drawKpis([
      {
        label: 'Documentos arquivados',
        value: String(rep.totalDocs),
        sub: `${rep.clientUploadsCount} envio(s) do portal`,
        color: NAVY,
      },
      {
        label: 'Guias em aberto',
        value: money(rep.guidesOpenAmount),
        sub: `${rep.guidesCount} guia(s) emitida(s)`,
        color: AMBER,
      },
      {
        label: 'Guias quitadas',
        value: money(rep.guidesPaidAmount),
        sub: 'marcadas como pagas',
        color: GREEN,
      },
      {
        label: 'Validades em alerta',
        value: String(rep.expiredDocsCount + rep.expiringDocsCount),
        sub: `${rep.expiredDocsCount} venc. · ${rep.expiringDocsCount} a vencer`,
        color: rep.expiredDocsCount > 0 ? RED : AMBER,
      },
    ]);

    drawSubHeading('Inventário de Documentos, Guias e Validades');
    drawTable(
      [
        { header: 'Data', width: 20 },
        { header: 'Cliente', width: 34 },
        { header: 'Documento / Arquivo', width: 42 },
        { header: 'Tipo', width: 28 },
        { header: 'Validade / Ref.', width: 24 },
        { header: 'Valor guia', width: 19, align: 'right' },
        { header: 'Situação', width: 17 },
      ],
      rep.rows.map((r) => [
        formatDate(r.data),
        { text: r.clientName, bold: true },
        r.nome,
        r.tipoNome,
        {
          text: r.validadeLabel,
          color: r.validadeTone === 'v' ? RED : r.validadeTone === 'a' ? AMBER : NAVY,
        },
        r.valor > 0 ? money(r.valor) : '—',
        {
          text: r.guiaStatus !== '—' ? r.guiaStatus : r.direcao,
          color:
            r.guiaStatus === 'Paga'
              ? GREEN
              : r.guiaStatus === 'Em aberto'
                ? AMBER
                : MUTED,
        },
      ]),
      undefined,
      'Nenhum documento ou guia registrado.',
    );
  };

  const renderHr = (prefix = '') => {
    const rep = snapshot.hrReport;
    drawSectionHeader(`${prefix}Pessoal e Folha Salarial`);
    drawKpis([
      {
        label: 'Colaboradores ativos',
        value: String(rep.activeCount),
        sub: `${rep.totalEmployees} registro(s) totais`,
        color: GREEN,
      },
      {
        label: 'Folha salarial ativa',
        value: money(rep.totalActivePayroll),
        sub: 'soma salários ativos',
        color: NAVY,
      },
      {
        label: 'Admissão / Rescisão',
        value: `${rep.onboardingCount} / ${rep.terminatingCount}`,
        sub: `${rep.dismissedCount} desligado(s)`,
        color: AMBER,
      },
      {
        label: 'Solicitações de Pessoal',
        value: String(rep.openRequestsCount),
        sub: `${rep.completedRequestsCount} concluída(s)`,
        color: rep.openRequestsCount > 0 ? AMBER : GREEN,
      },
    ]);

    drawSubHeading('Quadro e Folha Salarial por Empresa');
    drawTable(
      [
        { header: 'Empresa', width: 64 },
        { header: 'Ativos', width: 16, align: 'right' },
        { header: 'Admissão', width: 19, align: 'right' },
        { header: 'Rescisão', width: 19, align: 'right' },
        { header: 'Deslig.', width: 17, align: 'right' },
        { header: 'Folha mensal', width: 29, align: 'right' },
        { header: 'Pedidos', width: 20, align: 'right' },
      ],
      rep.byCompany.map((c) => [
        { text: c.clientName, bold: true },
        String(c.active),
        String(c.onboarding),
        String(c.terminating),
        String(c.dismissed),
        { text: money(c.monthlyPayroll), color: GREEN, bold: true },
        String(c.openRequests),
      ]),
      [
        `Total (${rep.byCompany.length})`,
        String(rep.activeCount),
        String(rep.onboardingCount),
        String(rep.terminatingCount),
        String(rep.dismissedCount),
        { text: money(rep.totalActivePayroll), color: GREEN },
        String(rep.openRequestsCount),
      ],
      'Nenhum colaborador ou pedido de Pessoal cadastrado.',
    );
  };

  const renderHonorarios = (prefix = '') => {
    const rep = snapshot.honorariosReport;
    drawSectionHeader(`${prefix}Análise de Honorários (Projetado × Realizado)`);
    drawKpis([
      {
        label: 'MRR contratos ativos',
        value: money(rep.mrrAtivo),
        sub: `${rep.contratosAtivos} contrato(s) · ARR ${money(rep.arrProjetado)}`,
        color: NAVY,
      },
      {
        label: 'Projetado no período',
        value: money(rep.totalProjetadoPeriodo),
        sub: `Contratos ${money(rep.totalProjetadoContratos)} · Avulsos ${money(rep.totalFaturadoAvulso)}`,
        color: AMBER,
      },
      {
        label: 'Realizado no período',
        value: money(rep.totalRealizadoPeriodo),
        sub: `Ticket médio ${money(rep.ticketMedioContrato)}`,
        color: GREEN,
      },
      {
        label: 'Taxa de realização',
        value:
          rep.taxaRealizacaoGeralPct !== null
            ? `${rep.taxaRealizacaoGeralPct.toFixed(1).replace('.', ',')}%`
            : '—',
        sub: `Gap ${rep.variacaoTotal >= 0 ? '+' : ''}${money(rep.variacaoTotal)}`,
        color: rep.variacaoTotal >= 0 ? GREEN : RED,
      },
    ]);

    drawSubHeading('Demonstrativo Mensal (Projetado × Realizado)');
    drawTable(
      [
        { header: 'Mês', width: 28 },
        { header: 'Contr.', width: 14, align: 'right' },
        { header: 'Proj. Contratos', width: 30, align: 'right' },
        { header: 'Avulsos', width: 24, align: 'right' },
        { header: 'Total Proj.', width: 28, align: 'right' },
        { header: 'Realizado', width: 28, align: 'right' },
        { header: 'Realiz. %', width: 32, align: 'right' },
      ],
      rep.monthlyRows.map((r) => [
        { text: r.fullLabel, bold: true },
        String(r.activeContractsCount),
        money(r.projetadoContratos),
        money(r.faturadoAvulso),
        { text: money(r.projetadoTotal), bold: true },
        { text: money(r.realizadoTotal), color: GREEN, bold: true },
        {
          text:
            r.taxaRealizacaoPct !== null
              ? `${r.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%`
              : '—',
          color:
            r.taxaRealizacaoPct === null
              ? MUTED
              : r.taxaRealizacaoPct >= 95
                ? GREEN
                : r.taxaRealizacaoPct >= 75
                  ? AMBER
                  : RED,
          bold: true,
        },
      ]),
      [
        'Total',
        String(rep.contratosAtivos),
        money(rep.totalProjetadoContratos),
        money(rep.totalFaturadoAvulso),
        money(rep.totalProjetadoPeriodo),
        { text: money(rep.totalRealizadoPeriodo), color: GREEN },
        rep.taxaRealizacaoGeralPct !== null
          ? `${rep.taxaRealizacaoGeralPct.toFixed(1).replace('.', ',')}%`
          : '—',
      ],
      'Sem movimentação de honorários no período.',
    );

    drawSubHeading('Desempenho por Plano de Honorários');
    drawTable(
      [
        { header: 'Plano', width: 58 },
        { header: 'Ativos', width: 16, align: 'right' },
        { header: 'MRR', width: 28, align: 'right' },
        { header: 'Projetado', width: 28, align: 'right' },
        { header: 'Realizado', width: 28, align: 'right' },
        { header: 'Aderência', width: 26, align: 'right' },
      ],
      rep.byPlan.map((p) => [
        { text: p.planName, bold: true },
        String(p.activeContracts),
        money(p.mrrProjetado),
        money(p.projetadoPeriodo),
        { text: money(p.realizadoPeriodo), color: GREEN, bold: true },
        p.taxaRealizacaoPct !== null
          ? `${p.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%`
          : '—',
      ]),
      undefined,
      'Nenhum plano com dados no período.',
    );
  };

  const renderFiscalContabil = (prefix = '') => {
    const rep = snapshot.fiscalAccountingReport;
    drawSectionHeader(`${prefix}Fiscal, Contábil e Livro Caixa`);
    drawKpis([
      {
        label: 'Saídas fiscais (NF)',
        value: money(rep.totalSaidasFiscais),
        sub: `${rep.totalNotasCount} XML(s) · Entr. ${money(rep.totalEntradasFiscais)}`,
        color: NAVY,
      },
      {
        label: 'Impostos destacados',
        value: money(rep.totalImpostosDestacados),
        sub: `${rep.totalNFeCount} NF-e · ${rep.totalNFSeCount} NFS-e`,
        color: AMBER,
      },
      {
        label: 'Saldo Livro Caixa',
        value: money(rep.livroCaixaSaldo),
        sub: `${rep.livroCaixaCount} lançamentos`,
        color: rep.livroCaixaSaldo >= 0 ? GREEN : RED,
      },
      {
        label: 'Obrigações & Estoque',
        value: `${rep.taxRemindersPagosMesAtual}/${rep.taxRemindersTotal}`,
        sub: `Estoque ${money(rep.inventoryTotalValue)}`,
        color: NAVY,
      },
    ]);

    drawSubHeading('Consolidado Fiscal, Contábil e Livro Caixa por Empresa');
    drawTable(
      [
        { header: 'Empresa', width: 46 },
        { header: 'NF Saídas', width: 25, align: 'right' },
        { header: 'NF Entradas', width: 25, align: 'right' },
        { header: 'Impostos', width: 23, align: 'right' },
        { header: 'Saldo Caixa', width: 25, align: 'right' },
        { header: 'Diário', width: 16, align: 'right' },
        { header: 'Estoque', width: 24, align: 'right' },
      ],
      rep.byClient.map((c) => [
        { text: c.clientName, bold: true },
        money(c.notasSaidaTotal),
        money(c.notasEntradaTotal),
        money(c.impostosDestacados),
        { text: money(c.livroCaixaSaldo), color: c.livroCaixaSaldo >= 0 ? GREEN : RED, bold: true },
        String(c.lancamentosContabeis),
        money(c.estoqueValorTotal),
      ]),
      undefined,
      'Sem registros fiscais ou contábeis no período.',
    );
  };

  const renderComercialApoio = (prefix = '') => {
    const rep = snapshot.commercialSupportReport;
    drawSectionHeader(`${prefix}Comercial, Orçamentos e Apoio Societário`);
    drawKpis([
      {
        label: 'Orçamentos emitidos',
        value: String(rep.quotesTotal),
        sub: `Total ${money(rep.quotesTotalValue)}`,
        color: NAVY,
      },
      {
        label: 'Orçamentos aprovados',
        value: money(rep.quotesApprovedValue),
        sub: `${rep.quotesApprovedCount} aprov. · Conv. ${
          rep.quoteConversionPct !== null
            ? `${rep.quoteConversionPct.toFixed(1).replace('.', ',')}%`
            : '—'
        }`,
        color: GREEN,
      },
      {
        label: 'Contratos societários',
        value: String(rep.societalContractsTotal),
        sub: `${rep.societalSignedCount} assinados · ${rep.societalAwaitingCount} aguard.`,
        color: AMBER,
      },
      {
        label: 'Recibos de clientes',
        value: money(rep.clientReceiptsValue),
        sub: `${rep.clientReceiptsTotal} recibo(s)`,
        color: NAVY,
      },
    ]);

    drawSubHeading('Funil de Orçamentos por Status');
    drawTable(
      [
        { header: 'Status', width: 88 },
        { header: 'Quantidade', width: 38, align: 'right' },
        { header: 'Valor total', width: 58, align: 'right' },
      ],
      rep.quoteFunnel.map((b) => [
        { text: b.label, bold: true },
        String(b.count),
        { text: money(b.totalValue), bold: true },
      ]),
      undefined,
      'Nenhum orçamento cadastrado.',
    );

    if (rep.societalContractsRows.length > 0) {
      drawSubHeading('Contratos Societários e Jurídicos');
      drawTable(
        [
          { header: 'Número', width: 26 },
          { header: 'Título', width: 66 },
          { header: 'Cliente', width: 46 },
          { header: 'Data', width: 22 },
          { header: 'Status', width: 24 },
        ],
        rep.societalContractsRows.map((c) => [
          { text: c.numero, bold: true },
          c.titulo,
          c.clientName,
          formatDate(c.createdAt),
          c.status,
        ]),
      );
    }
  };

  const renderOperacional = (prefix = '') => {
    const rep = snapshot.operationalReport;
    drawSectionHeader(`${prefix}Operacional, Rotinas, Portal e Satisfação`);
    drawKpis([
      {
        label: 'Rotinas concluídas',
        value: `${rep.tasksCompletionPct.toFixed(1).replace('.', ',')}%`,
        sub: `${rep.tasksCompletedCurrentMonth}/${rep.activeTasksCount} no mês`,
        color: GREEN,
      },
      {
        label: 'Satisfação média',
        value:
          rep.avgSatisfactionRating !== null
            ? `${rep.avgSatisfactionRating.toFixed(1).replace('.', ',')} / 5,0`
            : '—',
        sub: `${rep.feedbacksCount} avaliação(ões)`,
        color: AMBER,
      },
      {
        label: 'Docs & Portal',
        value: `${rep.docRequestsPending} pend.`,
        sub: `${rep.portalApprovedCount} acessos ativos`,
        color: NAVY,
      },
      {
        label: 'Suporte & E-mails',
        value: `${rep.supportTicketsOpen + rep.supportTicketsInProgress} abertos`,
        sub: `${rep.monthlyEmailsSent} resumos enviados`,
        color: NAVY,
      },
    ]);

    drawSubHeading('Rotinas Recorrentes por Departamento');
    drawTable(
      [
        { header: 'Departamento', width: 72 },
        { header: 'Ativas', width: 24, align: 'right' },
        { header: 'Concluídas', width: 30, align: 'right' },
        { header: 'Pendentes', width: 28, align: 'right' },
        { header: 'Conclusão', width: 30, align: 'right' },
      ],
      rep.tasksByCategory.map((t) => [
        { text: t.label, bold: true },
        String(t.totalActive),
        { text: String(t.completedCurrentMonth), color: GREEN, bold: true },
        String(t.pendingCurrentMonth),
        `${t.completionPct.toFixed(1).replace('.', ',')}%`,
      ]),
      undefined,
      'Nenhuma rotina cadastrada.',
    );
  };

  const renderDossieCliente = (prefix = '') => {
    const rep = snapshot.clientDossierReport;
    drawSectionHeader(`${prefix}Dossiê Executivo do Cliente — ${rep.clientName}`);
    drawKpis([
      {
        label: 'MRR contratual',
        value: money(rep.mrrContratual),
        sub: `${rep.activeContractsCount} contrato(s) · ${rep.sitLabel}`,
        color: NAVY,
      },
      {
        label: 'Em aberto / Atraso',
        value: money(rep.totalEmAberto),
        sub: `Em atraso ${money(rep.totalEmAtraso)}`,
        color: rep.totalEmAtraso > 0 ? RED : GREEN,
      },
      {
        label: 'Guias & Documentos',
        value: `${rep.guidesOpenCount} guia(s)`,
        sub: `${money(rep.guidesOpenAmount)} · ${rep.pendingDocRequests.length} pend.`,
        color: AMBER,
      },
      {
        label: 'Folha & Livro Caixa',
        value: `${rep.hrActiveEmployees} colab.`,
        sub: `Folha ${money(rep.hrMonthlyPayroll)} · Caixa ${money(rep.livroCaixaSaldo)}`,
        color: GREEN,
      },
    ]);

    drawSubHeading('Histórico Mensal de Honorários do Cliente');
    drawTable(
      [
        { header: 'Mês', width: 42 },
        { header: 'Previsto / Contratado', width: 48, align: 'right' },
        { header: 'Pago', width: 48, align: 'right' },
        { header: 'Em aberto', width: 46, align: 'right' },
      ],
      rep.monthlyFeeHistory.map((m) => [
        { text: m.shortLabel, bold: true },
        money(m.previsto),
        { text: money(m.pago), color: GREEN, bold: true },
        { text: money(m.emAberto), color: m.emAberto > 0 ? RED : MUTED },
      ]),
      undefined,
      'Sem histórico mensal para este cliente.',
    );

    if (rep.titulosEmAberto.length > 0) {
      drawSubHeading('Títulos Financeiros em Aberto');
      drawTable(
        [
          { header: 'Vencimento', width: 28 },
          { header: 'Descrição', width: 88 },
          { header: 'Saldo', width: 34, align: 'right' },
          { header: 'Status', width: 34 },
        ],
        rep.titulosEmAberto.map((t) => [
          formatDate(t.venc),
          t.desc,
          { text: money(t.emAberto), bold: true },
          { text: t.atrasado ? 'Vencido' : 'Em aberto', color: t.atrasado ? RED : AMBER },
        ]),
      );
    }
  };

  if (scope === 'todos') {
    renderHonorarios('1. ');
    renderResumoDre('2. ');
    renderLedgerSection('r', '3. ');
    renderLedgerSection('p', '4. ');
    renderClients('5. ');
    renderContracts('6. ');
    renderFiscalContabil('7. ');
    renderComercialApoio('8. ');
    renderOperacional('9. ');
    renderDocuments('10. ');
    renderHr('11. ');
    renderDossieCliente('12. ');
  } else if (scope === 'honorarios') {
    renderHonorarios();
  } else if (scope === 'resumo') {
    renderResumoDre();
  } else if (scope === 'r' || scope === 'p') {
    renderLedgerSection(scope);
  } else if (scope === 'clientes') {
    renderClients();
  } else if (scope === 'contratos') {
    renderContracts();
  } else if (scope === 'fiscal_contabil') {
    renderFiscalContabil();
  } else if (scope === 'comercial_apoio') {
    renderComercialApoio();
  } else if (scope === 'operacional_cliente') {
    renderOperacional();
  } else if (scope === 'dossie_cliente') {
    renderDossieCliente();
  } else if (scope === 'documentos') {
    renderDocuments();
  } else if (scope === 'rh') {
    renderHr();
  }

  const issuedAtIso = new Date().toISOString();
  const validationCode = generateReportValidationCode([
    scope,
    provider.cpf || provider.nome,
    snapshot.today,
    issuedAtIso,
  ]);

  // Stamp repeating customized footer + page count + emission metadata on every page
  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${provider.nome} · Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}${accCpf ? ` · CPF ${accCpf}` : ''}`,
    emissionDateTime: formatEmissionDateTimeBr(issuedAtIso),
    actorName: actorName || accNome,
    validationCode,
    borderColor: theme.ruleSoft,
    textColor: theme.muted,
  });

  const filename =
    scope === 'todos'
      ? `apex-relatorios-completos-${snapshot.today}.pdf`
      : `apex-relatorio-${scope}-${snapshot.today}.pdf`;

  return { blob: doc.output('blob'), filename, validationCode };
}
