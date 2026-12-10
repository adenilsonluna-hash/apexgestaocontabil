import { jsPDF } from 'jspdf';
import { APEX_LOGO_DARK } from '../assets/apexLogos';
import { DocumentThemeId, ProviderConfig } from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { loadImageAsPngForPdf, resolveOfficeDocumentBrand } from './brandMedia';
import {
  buildDashboardExportFilename,
  DashboardExportPayload,
} from './dashboardExport';
import { resolveDocumentTheme } from './documentThemes';
import { brl, formatDate } from './format';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import {
  computeContainedLogoRect,
  fitPdfText,
  fitPdfTextWithShrink,
} from './pdfLayout';

type Rgb = [number, number, number];

const BORDER: Rgb = [216, 226, 234];
const MUTED: Rgb = [71, 88, 108];
const GREEN: Rgb = [14, 122, 84];
const RED: Rgb = [185, 56, 44];
const AMBER: Rgb = [180, 112, 16];
const ZEBRA_BG: Rgb = [247, 250, 253];

const money = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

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

export async function generateDashboardExportPdf(
  payload: DashboardExportPayload,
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

  // Header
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
  } else {
    doc.setDrawColor(...theme.ruleSoft);
    doc.setLineWidth(0.35);
    doc.line(margin, 4.5, pageWidth - margin, 4.5);
  }

  let logoRightEdge = margin;
  if (logo) {
    const fittedLogo = computeContainedLogoRect(logo.w, logo.h, margin, 7, 34, 22, false);
    doc.addImage(logo.d, 'PNG', fittedLogo.x, fittedLogo.y, fittedLogo.w, fittedLogo.h);
    logoRightEdge = margin + 40;
  }

  const headerRightMaxW = Math.max(84, pageWidth - margin - logoRightEdge);
  doc.setFont('helvetica', 'bold');
  const titleFitted = fitPdfTextWithShrink(
    doc,
    'PAINEL GERAL — REGISTRO DE MÉTRICAS',
    headerRightMaxW,
    12,
    9,
  );
  doc.setFontSize(titleFitted.fontSize);
  doc.setTextColor(...theme.primary);
  doc.text(titleFitted.text, pageWidth - margin, 14, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...theme.accent);
  const brandLine = officeBrand.slogan
    ? `${payload.officeName} · ${officeBrand.slogan}`
    : payload.officeName;
  doc.text(fitPdfText(doc, brandLine, headerRightMaxW), pageWidth - margin, 20.5, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(
      doc,
      `Emitido em ${formatDate(payload.today)} · Resp. Técnico: ${accNome}${accCrc ? ` · ${accCrc}` : ''}`,
      headerRightMaxW,
    ),
    pageWidth - margin,
    26.2,
    { align: 'right' },
  );

  doc.setDrawColor(...theme.ruleStrong);
  doc.setLineWidth(0.55);
  doc.line(margin, 31.8, pageWidth - margin, 31.8);
  doc.setDrawColor(...theme.accent);
  doc.setLineWidth(0.28);
  doc.line(margin, 32.9, pageWidth - margin, 32.9);

  let y = 38;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - footerReserved) {
      doc.addPage();
      y = 14;
      return true;
    }
    return false;
  };

  // Scope Metadata Box
  doc.setFillColor(...theme.zebraBg);
  doc.setDrawColor(...theme.ruleSoft);
  doc.roundedRect(margin, y, contentWidth, 14.5, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...theme.primary);
  doc.text(
    fitPdfText(
      doc,
      `Escopo: ${payload.scopeLabel}${payload.scopeDoc ? ` · ${payload.scopeDoc}` : ''}`,
      contentWidth - 7,
    ),
    margin + 3.5,
    y + 5.6,
  );
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...theme.muted);
  doc.text(
    fitPdfText(
      doc,
      `Competência: ${payload.currentMonthLabel} · Fluxo de Caixa: ${payload.miniTrendWindow}m · Financeiro: ${payload.chartWindow}m (${payload.cashFlowBasis})`,
      contentWidth - 7,
    ),
    margin + 3.5,
    y + 10.9,
  );
  y += 19;

  const drawSectionHeader = (title: string, subtitle?: string) => {
    ensureSpace(14);
    doc.setFillColor(...theme.accent);
    doc.roundedRect(margin, y, 2.2, 5.2, 0.8, 0.8, 'F');
    let subReserved = 0;
    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...theme.muted);
      const subText = fitPdfText(doc, subtitle, 72);
      subReserved = doc.getTextWidth(subText) + 5;
      doc.text(subText, pageWidth - margin, y + 3.9, { align: 'right' });
    }
    doc.setFont('helvetica', 'bold');
    const secFitted = fitPdfTextWithShrink(
      doc,
      title.toUpperCase(),
      Math.max(60, contentWidth - 5 - subReserved),
      9.8,
      8,
    );
    doc.setFontSize(secFitted.fontSize);
    doc.setTextColor(...theme.primary);
    doc.text(secFitted.text, margin + 4.5, y + 4);
    y += 7.5;
  };

  // 1. 4 Executive KPI Cards
  drawSectionHeader('1. Indicadores Executivos', `Competência ${payload.currentMonthLabel}`);
  ensureSpace(22);
  const kpis: Array<{ label: string; value: string; sub: string; color: Rgb }> = [
    {
      label: 'A Receber (Em Aberto)',
      value: money(payload.overview.openRecTotal),
      sub: `Rec.: ${money(payload.overview.receivedMonth)} (${payload.overview.recPct}%)`,
      color: GREEN,
    },
    {
      label: 'A Pagar (Em Aberto)',
      value: money(payload.overview.openPayTotal),
      sub: `Pago: ${money(payload.overview.paidMonth)} (${payload.overview.payPct}%)`,
      color: AMBER,
    },
    {
      label: 'Saldo Líquido & MRR',
      value: money(payload.overview.netOpenBalance),
      sub: `MRR: ${money(payload.overview.mrrTotal)}/mês`,
      color: payload.overview.netOpenBalance >= 0 ? theme.primary : RED,
    },
    {
      label: 'Adimplência & Alertas',
      value: `${payload.overview.complianceRate}%`,
      sub: `${payload.overview.activeClientsCount} emp. · ${payload.overview.totalAlertsCount} alerta(s)`,
      color: theme.primary,
    },
  ];

  const kpiGap = 2.5;
  const kpiW = (contentWidth - kpiGap * 3) / 4;
  kpis.forEach((item, idx) => {
    const x = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.roundedRect(x, y, kpiW, 18.5, 2.2, 2.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...MUTED);
    doc.text(truncateToFit(doc, item.label.toUpperCase(), kpiW - 4), x + 2.2, y + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.2);
    doc.setTextColor(...item.color);
    doc.text(truncateToFit(doc, item.value, kpiW - 4), x + 2.2, y + 11.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...MUTED);
    doc.text(truncateToFit(doc, item.sub, kpiW - 4), x + 2.2, y + 16.2);
  });
  y += 23;

  // 2. Comparative Cash Flow Vector Line Chart + Monthly Table
  const trend = payload.activeCashFlowTrend;
  drawSectionHeader(
    `2. Fluxo de Caixa · Entrada vs. Saída (${trend.monthsCount} meses)`,
    `${trend.healthLabel} · Margem ${trend.marginPct >= 0 ? `+${trend.marginPct}%` : `${trend.marginPct}%`}`,
  );

  // Draw crisp native vector chart
  ensureSpace(46);
  const chartBoxH = 42;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentWidth, chartBoxH, 2.2, 2.2, 'FD');

  // Top legend inside chart box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setFillColor(...GREEN);
  doc.circle(margin + 5, y + 4.8, 1.1, 'F');
  doc.setTextColor(...theme.primary);
  doc.text(`Entradas: ${money(trend.totalEntradas)}`, margin + 7.5, y + 5.5);

  doc.setFillColor(...RED);
  doc.circle(margin + 56, y + 4.8, 1.1, 'F');
  doc.text(`Saídas: ${money(trend.totalSaidas)}`, margin + 58.5, y + 5.5);

  doc.setTextColor(...(trend.netSaldo >= 0 ? GREEN : RED));
  doc.text(
    `Saldo: ${money(trend.netSaldo)} (${trend.trendLabel})`,
    pageWidth - margin - 4,
    y + 5.5,
    { align: 'right' },
  );

  const plotX = margin + 17;
  const plotY = y + 9.5;
  const plotW = contentWidth - 23;
  const plotH = 24.5;

  const maxVal = Math.max(
    1,
    ...trend.points.flatMap((p) => [p.entrada, p.saida]),
  );

  // Horizontal grid lines (0%, 50%, 100%)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  [0, 0.5, 1].forEach((ratio) => {
    const gy = plotY + plotH * (1 - ratio);
    doc.setDrawColor(230, 236, 244);
    doc.setLineWidth(0.25);
    doc.line(plotX, gy, plotX + plotW, gy);
    const val = maxVal * ratio;
    const axisLabel =
      val === 0
        ? '0'
        : val >= 1000
          ? `${(val / 1000).toFixed(1).replace('.', ',')}k`
          : String(Math.round(val));
    doc.setTextColor(...MUTED);
    doc.text(axisLabel, plotX - 2, gy + 1.2, { align: 'right' });
  });

  const ptsCount = Math.max(1, trend.points.length);
  const stepX = ptsCount > 1 ? plotW / (ptsCount - 1) : 0;

  const toCoords = (selector: (p: (typeof trend.points)[number]) => number) =>
    trend.points.map((p, i) => ({
      x: plotX + i * stepX,
      y: plotY + plotH - (selector(p) / maxVal) * plotH,
      label: p.label,
    }));

  const entradaCoords = toCoords((p) => p.entrada);
  const saidaCoords = toCoords((p) => p.saida);

  // Solid green line (Entradas)
  doc.setDrawColor(...GREEN);
  doc.setLineWidth(0.75);
  for (let i = 0; i < entradaCoords.length - 1; i++) {
    doc.line(
      entradaCoords[i].x,
      entradaCoords[i].y,
      entradaCoords[i + 1].x,
      entradaCoords[i + 1].y,
    );
  }
  entradaCoords.forEach((pt) => {
    doc.setFillColor(...GREEN);
    doc.circle(pt.x, pt.y, 0.9, 'F');
  });

  // Crimson line (Saídas)
  doc.setDrawColor(...RED);
  doc.setLineWidth(0.65);
  for (let i = 0; i < saidaCoords.length - 1; i++) {
    doc.line(
      saidaCoords[i].x,
      saidaCoords[i].y,
      saidaCoords[i + 1].x,
      saidaCoords[i + 1].y,
    );
  }
  saidaCoords.forEach((pt) => {
    doc.setFillColor(...RED);
    doc.circle(pt.x, pt.y, 0.8, 'F');
  });

  // X-axis month labels
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.setTextColor(...MUTED);
  const labelStride = trend.points.length > 8 ? 2 : 1;
  trend.points.forEach((pt, idx) => {
    if (idx % labelStride !== 0 && idx !== trend.points.length - 1) return;
    const lx = plotX + idx * stepX;
    doc.text(pt.label, lx, plotY + plotH + 4.8, { align: 'center' });
  });

  y += chartBoxH + 4;

  // Generic table renderer
  const drawTable = (
    cols: TableCol[],
    rows: string[][],
    emptyMessage: string,
  ) => {
    const headerH = 6.5;
    const rowH = 5.8;

    const renderHeader = () => {
      doc.setFillColor(...theme.primary);
      doc.rect(margin, y, contentWidth, headerH, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(255, 255, 255);
      let cx = margin;
      cols.forEach((col) => {
        const tx = col.align === 'right' ? cx + col.width - 2 : cx + 2;
        doc.text(truncateToFit(doc, col.header, col.width - 4), tx, y + 4.3, {
          align: col.align || 'left',
        });
        cx += col.width;
      });
      y += headerH;
    };

    ensureSpace(headerH + rowH * 2);
    renderHeader();

    if (rows.length === 0) {
      doc.setFillColor(...ZEBRA_BG);
      doc.rect(margin, y, contentWidth, rowH + 1, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...MUTED);
      doc.text(emptyMessage, margin + 3, y + 4.4);
      y += rowH + 4;
      return;
    }

    rows.forEach((row, rIdx) => {
      if (ensureSpace(rowH + 2)) {
        renderHeader();
      }
      if (rIdx % 2 === 1) {
        doc.setFillColor(...ZEBRA_BG);
        doc.rect(margin, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(232, 238, 245);
      doc.setLineWidth(0.18);
      doc.line(margin, y + rowH, margin + contentWidth, y + rowH);

      doc.setFont('helvetica', rIdx === rows.length - 1 && row[0].startsWith('TOTAL') ? 'bold' : 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(...theme.primary);
      let cx = margin;
      cols.forEach((col, cIdx) => {
        const val = row[cIdx] ?? '';
        const tx = col.align === 'right' ? cx + col.width - 2 : cx + 2;
        doc.text(truncateToFit(doc, val, col.width - 4), tx, y + 4, {
          align: col.align || 'left',
        });
        cx += col.width;
      });
      y += rowH;
    });
    y += 4;
  };

  // Monthly Comparative Cash Flow Table
  drawTable(
    [
      { header: 'Mês', width: 34 },
      { header: 'Entradas', width: 50, align: 'right' },
      { header: 'Saídas', width: 50, align: 'right' },
      { header: 'Saldo do Mês', width: 50, align: 'right' },
    ],
    [
      ...trend.points.map((p) => [
        p.label,
        money(p.entrada),
        money(p.saida),
        money(p.saldo),
      ]),
      [
        `TOTAL (${trend.monthsCount}m)`,
        money(trend.totalEntradas),
        money(trend.totalSaidas),
        money(trend.netSaldo),
      ],
    ],
    'Sem movimentações de fluxo de caixa no período.',
  );

  // 3. Resumo de Obrigações e Alertas
  drawSectionHeader(
    '3. Resumo de Obrigações e Alertas',
    `${payload.obligations.length} item(ns) · Est.: ${money(payload.obligationsEstimatedTotal)}`,
  );

  drawTable(
    [
      { header: 'Prazo', width: 21 },
      { header: 'Tipo / Cód.', width: 28 },
      { header: 'Obrigação / Descrição', width: 52 },
      { header: 'Empresa(s)', width: 37 },
      { header: 'Situação', width: 24 },
      { header: 'Estimado', width: 22, align: 'right' },
    ],
    payload.obligations.map((ob) => [
      ob.prazoFormatado,
      `${ob.categoria === 'Vencimento Próximo' ? 'Venc.' : ob.categoria} · ${ob.codigo}`,
      ob.descricao,
      ob.empresas,
      ob.situacao,
      ob.valorEstimado !== null ? money(ob.valorEstimado) : '—',
    ]),
    'Nenhuma obrigação fiscal, rotina ou alerta pendente no momento.',
  );

  // 4. Títulos em Aberto
  drawSectionHeader(
    '4. Títulos Financeiros em Aberto',
    `${payload.openBills.length} título(s) em aberto`,
  );

  drawTable(
    [
      { header: 'Vencimento', width: 22 },
      { header: 'Tipo', width: 22 },
      { header: 'Descrição', width: 58 },
      { header: 'Empresa / Fornecedor', width: 38 },
      { header: 'Situação', width: 20 },
      { header: 'Em Aberto', width: 24, align: 'right' },
    ],
    payload.openBills.slice(0, 25).map((b) => [
      b.vencimentoFormatado,
      b.tipo,
      b.descricao,
      b.contraparte,
      b.situacao,
      money(b.saldoAberto),
    ]),
    'Nenhum título a receber ou a pagar em aberto.',
  );

  stampPdfFooterOnAllPages(doc, provider, {
    fallbackLeft: `${payload.officeName} · Relatório Executivo do Dashboard`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const blob = doc.output('blob');
  const filename = buildDashboardExportFilename(payload.scopeLabel, 'pdf', payload.today);
  return { blob, filename };
}
