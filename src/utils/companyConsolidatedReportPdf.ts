import { jsPDF } from 'jspdf';
import { APEX_LOGO_DARK } from '../assets/apexLogos';
import { DocumentThemeId, ProviderConfig } from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { loadImageAsPngForPdf, resolveOfficeDocumentBrand } from './brandMedia';
import {
  buildCompanyConsolidatedPdfFilename,
  CompanyConsolidatedReportPayload,
} from './companyConsolidatedReport';
import { resolveDocumentTheme } from './documentThemes';
import { brl, formatDate } from './format';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import {
  computeContainedLogoRect,
  fitPdfText,
  fitPdfTextWithShrink,
} from './pdfLayout';
import {
  formatEmissionDateTimeBr,
  generateReportValidationCode,
} from './reportIdentity';

type Rgb = [number, number, number];

const BORDER: Rgb = [214, 224, 234];
const MUTED: Rgb = [71, 88, 108];
const GREEN: Rgb = [14, 122, 84];
const RED: Rgb = [185, 56, 44];
const AMBER: Rgb = [180, 112, 16];
const BLUE: Rgb = [24, 78, 152];
const ZEBRA_BG: Rgb = [247, 250, 253];

const money = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

const compactMoney = (v: number): string => {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toFixed(1).replace('.', ',')}k`;
  return `${sign}R$ ${Math.round(abs)}`;
};

const truncateToFit = (doc: jsPDF, raw: string, maxWidth: number): string => {
  const text = String(raw || '');
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && doc.getTextWidth(`${out}...`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out.length < text.length ? `${out}...` : out;
};

interface TableCol {
  header: string;
  width: number;
  align?: 'left' | 'right';
}

export async function generateCompanyConsolidatedPdf(
  payload: CompanyConsolidatedReportPayload,
  provider: ProviderConfig,
  accountant?: ResolvedDocumentAccountant,
  themeId?: DocumentThemeId,
): Promise<{ blob: Blob; filename: string }> {
  const theme = resolveDocumentTheme(themeId || provider.pdfTheme);
  const accNome = accountant?.nome || provider.contador;
  const accCrc = accountant?.crc || '';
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

  // Branded White Executive Header
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, 35, 'F');

  if (theme.headerStyle === 'accent_bar') {
    doc.setFillColor(...theme.primary);
    doc.rect(0, 0, pageWidth, 2.2, 'F');
    doc.setFillColor(...theme.accent);
    doc.rect(0, 2.2, pageWidth, 0.7, 'F');
  } else if (theme.headerStyle === 'double_rule') {
    doc.setDrawColor(...theme.primary);
    doc.setLineWidth(0.8);
    doc.line(margin, 4.5, pageWidth - margin, 4.5);
    doc.setDrawColor(...theme.accent);
    doc.setLineWidth(0.32);
    doc.line(margin, 5.8, pageWidth - margin, 5.8);
  } else {
    doc.setDrawColor(...theme.ruleSoft);
    doc.setLineWidth(0.35);
    doc.line(margin, 4.5, pageWidth - margin, 4.5);
  }

  let logoRightEdge = margin;
  if (logo) {
    const fitted = computeContainedLogoRect(logo.w, logo.h, margin, 7, 34, 22, false);
    doc.addImage(logo.d, 'PNG', fitted.x, fitted.y, fitted.w, fitted.h);
    logoRightEdge = margin + 40;
  }

  const headerRightMaxW = Math.max(84, pageWidth - margin - logoRightEdge);
  doc.setFont('helvetica', 'bold');
  const titleFit = fitPdfTextWithShrink(
    doc,
    'RELATÓRIO GERENCIAL CONSOLIDADO POR EMPRESA',
    headerRightMaxW,
    11.4,
    8.6,
  );
  doc.setFontSize(titleFit.fontSize);
  doc.setTextColor(...theme.primary);
  doc.text(titleFit.text, pageWidth - margin, 13.8, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...theme.accent);
  const brandLine = officeBrand.slogan
    ? `${provider.nome} · ${officeBrand.slogan}`
    : provider.nome;
  doc.text(fitPdfText(doc, brandLine, headerRightMaxW), pageWidth - margin, 20.2, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(
      doc,
      `Emitido em ${formatDate(payload.today)} · Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}`,
      headerRightMaxW,
    ),
    pageWidth - margin,
    26,
    { align: 'right' },
  );

  doc.setDrawColor(...theme.ruleStrong);
  doc.setLineWidth(0.6);
  doc.line(margin, 31.6, pageWidth - margin, 31.6);
  doc.setDrawColor(...theme.accent);
  doc.setLineWidth(0.28);
  doc.line(margin, 32.7, pageWidth - margin, 32.7);

  let y = 37.5;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - footerReserved) {
      doc.addPage();
      y = 14;
      return true;
    }
    return false;
  };

  // Company Identity & Scope Box
  doc.setFillColor(...ZEBRA_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentWidth, 20, 2.2, 2.2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(...theme.primary);
  doc.text(
    fitPdfText(doc, `Empresa: ${payload.client.nome}`, contentWidth - 46),
    margin + 3.5,
    y + 6,
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...theme.accent);
  doc.text(
    payload.client.st === 'inativo' ? 'INATIVA' : 'AMBIENTE INDIVIDUAL',
    pageWidth - margin - 3.5,
    y + 5.8,
    { align: 'right' },
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.7);
  doc.setTextColor(...MUTED);
  const lineA = [
    payload.client.doc ? `CNPJ/CPF: ${payload.client.doc}` : null,
    `Regime: ${payload.regimeLabel}`,
    payload.client.cnae ? `CNAE: ${payload.client.cnae}` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
  doc.text(fitPdfText(doc, lineA, contentWidth - 7), margin + 3.5, y + 11.7);

  const sectionsLabel = [
    payload.includeCashFlow ? 'Fluxo de Caixa (Gráficos)' : null,
    payload.includeFiscalObligations ? 'Obrigações Fiscais' : null,
    payload.includeHonorarios ? 'Honorários' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  doc.text(
    fitPdfText(
      doc,
      `Período: ${payload.periodLabel}  ·  Seções: ${sectionsLabel}`,
      contentWidth - 7,
    ),
    margin + 3.5,
    y + 16.8,
  );
  y += 24.5;

  const drawSectionHeader = (title: string, subtitle?: string) => {
    ensureSpace(16);
    doc.setFillColor(...theme.accent);
    doc.roundedRect(margin, y, 2.2, 5.5, 0.8, 0.8, 'F');
    let subReserved = 0;
    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      const subText = fitPdfText(doc, subtitle, 72);
      subReserved = doc.getTextWidth(subText) + 6;
      doc.text(subText, pageWidth - margin, y + 4.1, { align: 'right' });
    }
    doc.setFont('helvetica', 'bold');
    const secFit = fitPdfTextWithShrink(
      doc,
      title.toUpperCase(),
      Math.max(60, contentWidth - 5 - subReserved),
      9.8,
      8.0,
    );
    doc.setFontSize(secFit.fontSize);
    doc.setTextColor(...theme.primary);
    doc.text(secFit.text, margin + 4.8, y + 4.2);
    y += 8;
  };

  const drawSubHeading = (title: string) => {
    ensureSpace(10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...theme.primary);
    doc.text(title, margin, y + 3.5);
    y += 5.5;
  };

  const drawKpis = (
    items: Array<{ label: string; value: string; sub: string; color: Rgb }>,
  ) => {
    ensureSpace(22);
    const gap = 2.5;
    const cardW = (contentWidth - gap * (items.length - 1)) / items.length;
    items.forEach((k, idx) => {
      const x = margin + idx * (cardW + gap);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(x, y, cardW, 18.5, 2.5, 2.5, 'FD');

      doc.setFillColor(...k.color);
      doc.rect(x + 0.5, y + 0.5, cardW - 1, 1.3, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(...MUTED);
      doc.text(truncateToFit(doc, k.label.toUpperCase(), cardW - 5), x + 2.5, y + 5.6);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...k.color);
      doc.text(truncateToFit(doc, k.value, cardW - 5), x + 2.5, y + 11.4);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...MUTED);
      doc.text(truncateToFit(doc, k.sub, cardW - 5), x + 2.5, y + 16.2);
    });
    y += 22.5;
  };

  const drawTable = (
    cols: TableCol[],
    rows: Array<Array<string | { text: string; color?: Rgb; bold?: boolean }>>,
    emptyMsg: string,
  ) => {
    const headerH = 6.8;
    const rowH = 5.9;
    ensureSpace(headerH + rowH * 2);

    const drawHeader = () => {
      doc.setFillColor(...theme.primary);
      doc.rect(margin, y, contentWidth, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      doc.setTextColor(255, 255, 255);
      let cx = margin;
      cols.forEach((col) => {
        const tx = col.align === 'right' ? cx + col.width - 2 : cx + 2;
        doc.text(truncateToFit(doc, col.header, col.width - 4), tx, y + 4.6, {
          align: col.align || 'left',
        });
        cx += col.width;
      });
      y += headerH;
    };

    drawHeader();

    if (rows.length === 0) {
      doc.setFillColor(...ZEBRA_BG);
      doc.setDrawColor(...BORDER);
      doc.rect(margin, y, contentWidth, 8, 'FD');
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.6);
      doc.setTextColor(...MUTED);
      doc.text(emptyMsg, margin + 3, y + 5.2);
      y += 11.5;
      return;
    }

    rows.forEach((row, rIdx) => {
      if (y + rowH > pageHeight - footerReserved) {
        doc.addPage();
        y = 14;
        drawHeader();
      }
      if (rIdx % 2 === 1) {
        doc.setFillColor(...ZEBRA_BG);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.15);
      doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

      let cx = margin;
      cols.forEach((col, cIdx) => {
        const cell = row[cIdx];
        const cellText = typeof cell === 'string' ? cell : cell?.text ?? '';
        const cellColor =
          typeof cell === 'object' && cell?.color ? cell.color : ([20, 32, 48] as Rgb);
        const isBold = typeof cell === 'object' && Boolean(cell?.bold);

        doc.setFont('helvetica', isBold ? 'bold' : 'normal');
        doc.setFontSize(7.1);
        doc.setTextColor(...cellColor);
        const tx = col.align === 'right' ? cx + col.width - 2 : cx + 2;
        doc.text(truncateToFit(doc, cellText, col.width - 4), tx, y + 4.1, {
          align: col.align || 'left',
        });
        cx += col.width;
      });
      y += rowH;
    });

    y += 5;
  };

  // Executive Overview KPIs across all 3 pillars
  drawKpis([
    {
      label: `Saldo Caixa (${payload.windowMonths}m)`,
      value: money(payload.cashFlow.trend.netSaldo),
      sub: `Entr. ${compactMoney(payload.cashFlow.trend.totalEntradas)} · Saíd. ${compactMoney(payload.cashFlow.trend.totalSaidas)}`,
      color: payload.cashFlow.trend.netSaldo >= 0 ? GREEN : RED,
    },
    {
      label: 'Obrigações Pendentes',
      value: `${payload.fiscal.totalPendingCount} pendência(s)`,
      sub: `${payload.fiscal.overdueCount} vencida(s) · Est. ${compactMoney(payload.fiscal.estimatedPendingTotal)}`,
      color: payload.fiscal.overdueCount > 0 ? RED : AMBER,
    },
    {
      label: 'Honorário Mensal (MRR)',
      value: money(payload.honorarios.mrrContratual),
      sub: `${payload.honorarios.activeContractsCount} contrato(s) · ${payload.honorarios.situacaoLabel}`,
      color: theme.primary,
    },
    {
      label: 'Honorários em Aberto',
      value: money(payload.honorarios.totalEmAberto),
      sub:
        payload.honorarios.totalEmAtraso > 0
          ? `Em atraso: ${money(payload.honorarios.totalEmAtraso)}`
          : `Pontualidade: ${payload.honorarios.pontualidadePct !== null ? `${payload.honorarios.pontualidadePct}%` : '—'}`,
      color: payload.honorarios.totalEmAtraso > 0 ? RED : GREEN,
    },
  ]);

  let sectionIdx = 1;

  // =========================================================================
  // SECTION 1: FLUXO DE CAIXA (GRÁFICOS VETORIAIS + DETALHAMENTO MENSAL)
  // =========================================================================
  if (payload.includeCashFlow) {
    const cf = payload.cashFlow.trend;
    const cfSourceLabel =
      cf.source === 'livro_caixa'
        ? 'Livro Caixa / Fluxo de Caixa'
        : cf.source === 'financeiro'
          ? 'Movimentação Financeira'
          : 'Sem lançamentos no período';
    drawSectionHeader(
      `${sectionIdx}. Fluxo de Caixa — Entrada vs. Saída (${payload.windowMonths} meses)`,
      `Origem: ${cfSourceLabel} · ${cf.trendLabel}`,
    );
    sectionIdx += 1;

    // Chart A: Dual-line Comparative Cash Flow Chart (Entradas vs Saídas)
    ensureSpace(64);
    const chartBoxH = 56;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(margin, y, contentWidth, chartBoxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...theme.primary);
    doc.text('Evolução Comparativa: Entradas × Saídas', margin + 4, y + 6);

    // Legend
    const legY = y + 5.6;
    doc.setFillColor(...GREEN);
    doc.circle(pageWidth - margin - 46, legY - 0.8, 1.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...GREEN);
    doc.text('Entradas', pageWidth - margin - 43, legY);

    doc.setFillColor(...RED);
    doc.circle(pageWidth - margin - 20, legY - 0.8, 1.3, 'F');
    doc.setTextColor(...RED);
    doc.text('Saídas', pageWidth - margin - 17, legY);

    const plotX = margin + 20;
    const plotY = y + 11.5;
    const plotW = contentWidth - 25;
    const plotH = 34;

    const points = cf.points;
    const maxVal = Math.max(
      1,
      ...points.map((p) => Math.max(p.entrada, p.saida)),
    );

    // Gridlines & Y labels
    for (let g = 0; g <= 4; g++) {
      const gy = plotY + plotH - (g / 4) * plotH;
      doc.setDrawColor(232, 238, 244);
      doc.setLineWidth(0.2);
      doc.line(plotX, gy, plotX + plotW, gy);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(...MUTED);
      doc.text(compactMoney((maxVal * g) / 4), plotX - 2, gy + 1.4, { align: 'right' });
    }

    const xAt = (idx: number) =>
      points.length <= 1
        ? plotX + plotW / 2
        : plotX + (idx / (points.length - 1)) * plotW;
    const yAt = (val: number) => plotY + plotH - (Math.max(0, val) / maxVal) * plotH;

    // Entradas line (green solid)
    doc.setDrawColor(...GREEN);
    doc.setLineWidth(0.9);
    for (let i = 1; i < points.length; i++) {
      doc.line(
        xAt(i - 1),
        yAt(points[i - 1].entrada),
        xAt(i),
        yAt(points[i].entrada),
      );
    }

    // Saídas line (crimson dashed)
    doc.setDrawColor(...RED);
    doc.setLineWidth(0.8);
    for (let i = 1; i < points.length; i++) {
      const x1 = xAt(i - 1);
      const y1 = yAt(points[i - 1].saida);
      const x2 = xAt(i);
      const y2 = yAt(points[i].saida);
      const segs = 7;
      for (let s = 0; s < segs; s += 2) {
        const t1 = s / segs;
        const t2 = Math.min(1, (s + 1.15) / segs);
        doc.line(
          x1 + (x2 - x1) * t1,
          y1 + (y2 - y1) * t1,
          x1 + (x2 - x1) * t2,
          y1 + (y2 - y1) * t2,
        );
      }
    }

    // Data points + X labels
    points.forEach((p, idx) => {
      const cx = xAt(idx);
      doc.setFillColor(...GREEN);
      doc.circle(cx, yAt(p.entrada), 1.05, 'F');
      doc.setFillColor(...RED);
      doc.circle(cx, yAt(p.saida), 1.05, 'F');

      if (points.length <= 8 || idx % 2 === 0 || idx === points.length - 1) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.3);
        doc.setTextColor(...MUTED);
        doc.text(p.label, cx, plotY + plotH + 4.8, { align: 'center' });
      }
    });

    y += chartBoxH + 4;

    // Chart B: Monthly Net Cash Flow Bar Chart (Saldo Líquido por Mês)
    ensureSpace(48);
    const barBoxH = 42;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(margin, y, contentWidth, barBoxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...theme.primary);
    doc.text('Saldo Líquido Mensal (Entradas − Saídas)', margin + 4, y + 5.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...MUTED);
    doc.text(
      `Margem no período: ${cf.totalEntradas > 0 ? `${cf.marginPct}%` : '—'} · Acumulado: ${money(cf.netSaldo)}`,
      pageWidth - margin - 4,
      y + 5.8,
      { align: 'right' },
    );

    const bPlotX = margin + 20;
    const bPlotY = y + 10.5;
    const bPlotW = contentWidth - 25;
    const bPlotH = 22.5;

    const maxAbsNet = Math.max(1, ...points.map((p) => Math.abs(p.saldo)));
    const hasNeg = points.some((p) => p.saldo < 0);
    const zeroY = hasNeg ? bPlotY + bPlotH / 2 : bPlotY + bPlotH;
    const scaleH = hasNeg ? bPlotH / 2 : bPlotH;

    doc.setDrawColor(190, 202, 216);
    doc.setLineWidth(0.3);
    doc.line(bPlotX, zeroY, bPlotX + bPlotW, zeroY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(...MUTED);
    doc.text(compactMoney(maxAbsNet), bPlotX - 2, bPlotY + 1.5, { align: 'right' });
    doc.text('R$ 0', bPlotX - 2, zeroY + 1.3, { align: 'right' });
    if (hasNeg) {
      doc.text(compactMoney(-maxAbsNet), bPlotX - 2, bPlotY + bPlotH + 1, { align: 'right' });
    }

    const slotW = bPlotW / Math.max(1, points.length);
    const barW = Math.min(11, Math.max(3.5, slotW * 0.56));
    points.forEach((p, idx) => {
      const bx = bPlotX + idx * slotW + (slotW - barW) / 2;
      const bh = (Math.abs(p.saldo) / maxAbsNet) * (scaleH - 1);
      if (bh > 0.3) {
        if (p.saldo >= 0) {
          doc.setFillColor(...GREEN);
          doc.roundedRect(bx, zeroY - bh, barW, bh, 0.8, 0.8, 'F');
        } else {
          doc.setFillColor(...RED);
          doc.roundedRect(bx, zeroY, barW, bh, 0.8, 0.8, 'F');
        }
      }
      if (points.length <= 8 || idx % 2 === 0 || idx === points.length - 1) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.1);
        doc.setTextColor(...MUTED);
        doc.text(p.label, bx + barW / 2, bPlotY + bPlotH + 4.5, { align: 'center' });
      }
    });

    y += barBoxH + 5;

    // Monthly Cash Flow Table
    drawTable(
      [
        { header: 'Competência', width: 34 },
        { header: 'Entradas', width: 42, align: 'right' },
        { header: 'Saídas', width: 42, align: 'right' },
        { header: 'Saldo Mensal', width: 42, align: 'right' },
        { header: 'Margem', width: 24, align: 'right' },
      ],
      [
        ...points.map((p) => {
          const marginRow =
            p.entrada > 0 ? `${Math.round((p.saldo / p.entrada) * 100)}%` : '—';
          return [
            { text: p.label, bold: true },
            { text: money(p.entrada), color: GREEN },
            { text: money(p.saida), color: RED },
            { text: money(p.saldo), color: p.saldo >= 0 ? GREEN : RED, bold: true },
            marginRow,
          ];
        }),
        [
          { text: `TOTAL (${payload.windowMonths}m)`, bold: true, color: theme.primary },
          { text: money(cf.totalEntradas), bold: true, color: GREEN },
          { text: money(cf.totalSaidas), bold: true, color: RED },
          {
            text: money(cf.netSaldo),
            bold: true,
            color: cf.netSaldo >= 0 ? GREEN : RED,
          },
          {
            text: cf.totalEntradas > 0 ? `${cf.marginPct}%` : '—',
            bold: true,
            color: theme.primary,
          },
        ],
      ],
      'Sem movimentações de fluxo de caixa registradas no período.',
    );

    // Optional category breakdown summary if populated
    const allCats = [
      ...payload.cashFlow.topEntradasCategories.slice(0, 3),
      ...payload.cashFlow.topSaidasCategories.slice(0, 3),
    ];
    if (allCats.length > 0) {
      drawSubHeading('Principais Categorias do Fluxo de Caixa no Período');
      drawTable(
        [
          { header: 'Categoria', width: 82 },
          { header: 'Natureza', width: 28 },
          { header: 'Lançamentos', width: 24, align: 'right' },
          { header: 'Total', width: 30, align: 'right' },
          { header: 'Partic.', width: 20, align: 'right' },
        ],
        allCats.map((c) => [
          { text: c.categoria, bold: true },
          {
            text: c.tipo === 'entrada' ? 'Entrada' : 'Saída',
            color: c.tipo === 'entrada' ? GREEN : RED,
            bold: true,
          },
          String(c.count),
          {
            text: money(c.total),
            color: c.tipo === 'entrada' ? GREEN : RED,
            bold: true,
          },
          `${c.sharePct.toFixed(1).replace('.', ',')}%`,
        ]),
        'Nenhuma categoria registrada.',
      );
    }
  }

  // =========================================================================
  // SECTION 2: OBRIGAÇÕES FISCAIS PENDENTES
  // =========================================================================
  if (payload.includeFiscalObligations) {
    const fis = payload.fiscal;
    drawSectionHeader(
      `${sectionIdx}. Obrigações Fiscais Pendentes`,
      `Competência ${payload.competenceLabel} · ${fis.settledInCompetenceCount} quitada(s)`,
    );
    sectionIdx += 1;

    drawKpis([
      {
        label: 'Total Pendente',
        value: String(fis.totalPendingCount),
        sub: `${fis.openGuidesCount} guia(s) em aberto`,
        color: fis.totalPendingCount > 0 ? AMBER : GREEN,
      },
      {
        label: 'Em Atraso (Vencidas)',
        value: String(fis.overdueCount),
        sub: 'exigem regularização imediata',
        color: fis.overdueCount > 0 ? RED : GREEN,
      },
      {
        label: 'Vence Hoje / Próximas',
        value: `${fis.dueTodayCount} / ${fis.upcomingCount}`,
        sub: 'dentro da janela de alerta',
        color: BLUE,
      },
      {
        label: 'Valor Estimado Pendente',
        value: money(fis.estimatedPendingTotal),
        sub: `Guias anexadas: ${money(fis.openGuidesTotal)}`,
        color: theme.primary,
      },
    ]);

    drawTable(
      [
        { header: 'Código', width: 20 },
        { header: 'Obrigação / Guia', width: 58 },
        { header: 'Origem', width: 26 },
        { header: 'Prazo', width: 22 },
        { header: 'Situação', width: 32 },
        { header: 'Valor Est.', width: 26, align: 'right' },
      ],
      fis.pendingItems.map((item) => {
        const sitColor: Rgb =
          item.urgencia === 'vencido'
            ? RED
            : item.urgencia === 'vence_hoje'
              ? AMBER
              : BLUE;
        return [
          { text: item.codigo, bold: true, color: theme.primary },
          item.nome,
          item.origem,
          item.vencimentoFormatado,
          { text: item.situacaoLabel, color: sitColor, bold: item.urgencia === 'vencido' },
          {
            text: item.valorEstimado > 0 ? money(item.valorEstimado) : '—',
            bold: item.valorEstimado > 0,
          },
        ];
      }),
      'Nenhuma obrigação fiscal pendente para esta empresa no momento.',
    );
  }

  // =========================================================================
  // SECTION 3: RESUMO DE HONORÁRIOS DA EMPRESA
  // =========================================================================
  if (payload.includeHonorarios) {
    const hon = payload.honorarios;
    drawSectionHeader(
      `${sectionIdx}. Resumo de Honorários da Empresa`,
      `Situação: ${hon.situacaoLabel} · Realização: ${hon.taxaRealizacaoPct !== null ? `${hon.taxaRealizacaoPct.toFixed(1).replace('.', ',')}%` : '—'}`,
    );
    sectionIdx += 1;

    drawKpis([
      {
        label: 'Mensalidade (MRR)',
        value: money(hon.mrrContratual),
        sub: `${hon.activeContractsCount} contrato(s) ativo(s)`,
        color: theme.primary,
      },
      {
        label: `Pago (${payload.windowMonths}m)`,
        value: money(hon.totalPagoPeriodo),
        sub: `Previsto: ${money(hon.totalPrevistoPeriodo)}`,
        color: GREEN,
      },
      {
        label: 'Saldo em Aberto',
        value: money(hon.totalEmAberto),
        sub: `${hon.openInstallments.length} parcela(s) em aberto`,
        color: hon.totalEmAberto > 0 ? AMBER : GREEN,
      },
      {
        label: 'Inadimplência / Pontual.',
        value: money(hon.totalEmAtraso),
        sub: `Pontualidade: ${hon.pontualidadePct !== null ? `${hon.pontualidadePct}%` : '—'}`,
        color: hon.totalEmAtraso > 0 ? RED : GREEN,
      },
    ]);

    // Grouped Bar Chart: Honorários Previsto vs Realizado
    const hist = hon.monthlyHistory;
    if (hist.length > 0) {
      ensureSpace(48);
      const hBoxH = 44;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(margin, y, contentWidth, hBoxH, 2.5, 2.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...theme.primary);
      doc.text('Honorários: Previsto × Pago por Mês', margin + 4, y + 5.8);

      // Legend
      doc.setFillColor(...BLUE);
      doc.rect(pageWidth - margin - 46, y + 3.4, 3, 2.4, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...BLUE);
      doc.text('Previsto', pageWidth - margin - 41.5, y + 5.5);

      doc.setFillColor(...GREEN);
      doc.rect(pageWidth - margin - 20, y + 3.4, 3, 2.4, 'F');
      doc.setTextColor(...GREEN);
      doc.text('Pago', pageWidth - margin - 15.5, y + 5.5);

      const hPlotX = margin + 20;
      const hPlotY = y + 10.5;
      const hPlotW = contentWidth - 25;
      const hPlotH = 24;
      const maxFee = Math.max(1, ...hist.map((m) => Math.max(m.previsto, m.pago)));

      for (let g = 0; g <= 3; g++) {
        const gy = hPlotY + hPlotH - (g / 3) * hPlotH;
        doc.setDrawColor(232, 238, 244);
        doc.setLineWidth(0.2);
        doc.line(hPlotX, gy, hPlotX + hPlotW, gy);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.setTextColor(...MUTED);
        doc.text(compactMoney((maxFee * g) / 3), hPlotX - 2, gy + 1.3, { align: 'right' });
      }

      const slotW = hPlotW / hist.length;
      const pairGap = 0.8;
      const barW = Math.min(7.5, Math.max(2.2, (slotW * 0.68 - pairGap) / 2));

      hist.forEach((m, idx) => {
        const centerX = hPlotX + idx * slotW + slotW / 2;
        const hPrev = (m.previsto / maxFee) * hPlotH;
        const hPago = (m.pago / maxFee) * hPlotH;
        if (hPrev > 0.3) {
          doc.setFillColor(...BLUE);
          doc.roundedRect(centerX - barW - pairGap / 2, hPlotY + hPlotH - hPrev, barW, hPrev, 0.5, 0.5, 'F');
        }
        if (hPago > 0.3) {
          doc.setFillColor(...GREEN);
          doc.roundedRect(centerX + pairGap / 2, hPlotY + hPlotH - hPago, barW, hPago, 0.5, 0.5, 'F');
        }
        if (hist.length <= 8 || idx % 2 === 0 || idx === hist.length - 1) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.1);
          doc.setTextColor(...MUTED);
          doc.text(m.shortLabel, centerX, hPlotY + hPlotH + 4.5, { align: 'center' });
        }
      });

      y += hBoxH + 5;
    }

    drawSubHeading('Contratos de Honorários Vinculados');
    drawTable(
      [
        { header: 'Plano', width: 34 },
        { header: 'Descrição', width: 54 },
        { header: 'Mensalidade', width: 26, align: 'right' },
        { header: 'Venc.', width: 16, align: 'right' },
        { header: 'Parcelas', width: 24, align: 'right' },
        { header: 'Saldo Aberto', width: 30, align: 'right' },
      ],
      hon.contracts.map((c) => [
        { text: c.planName, bold: true },
        c.desc,
        { text: money(c.valorMensal), bold: true, color: theme.primary },
        `Dia ${c.diaVencimento}`,
        `${c.parcelasPagas}/${c.totalParcelas}`,
        { text: money(c.saldoAberto), color: c.saldoAberto > 0 ? AMBER : GREEN },
      ]),
      'Nenhum contrato recorrente de honorários cadastrado para esta empresa.',
    );

    if (hon.openInstallments.length > 0) {
      drawSubHeading('Parcelas e Honorários em Aberto');
      drawTable(
        [
          { header: 'Vencimento', width: 26 },
          { header: 'Descrição', width: 84 },
          { header: 'Valor Total', width: 24, align: 'right' },
          { header: 'Saldo Aberto', width: 26, align: 'right' },
          { header: 'Situação', width: 24 },
        ],
        hon.openInstallments.slice(0, 20).map((inst) => [
          inst.vencimentoFormatado,
          inst.desc,
          money(inst.valorTotal),
          { text: money(inst.saldoAberto), bold: true, color: inst.atrasado ? RED : AMBER },
          {
            text: inst.atrasado ? 'Vencido' : 'Em aberto',
            color: inst.atrasado ? RED : AMBER,
            bold: inst.atrasado,
          },
        ]),
        'Nenhum título de honorários em aberto.',
      );
    }
  }

  const issuedAtIso = new Date().toISOString();
  const validationCode = generateReportValidationCode([
    'consolidado',
    payload.client.id,
    payload.today,
    issuedAtIso,
  ]);

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `${payload.client.nome}${payload.client.doc ? ` · CNPJ ${payload.client.doc}` : ''} · Contabilidade: ${provider.nome}`,
    emissionDateTime: formatEmissionDateTimeBr(issuedAtIso),
    actorName: accNome,
    validationCode,
    borderColor: theme.ruleSoft,
    textColor: theme.muted,
  });

  const blob = doc.output('blob');
  const filename = buildCompanyConsolidatedPdfFilename(payload.client.nome, payload.today);
  return { blob, filename };
}
