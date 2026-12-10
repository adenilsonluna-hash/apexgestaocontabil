import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  DocumentThemeId,
  ReportDetailLevel,
  ReportModuleCategory,
  ReportOrientation,
} from '../types/apex';
import { loadImageAsPngForPdf } from './brandMedia';
import { resolveDocumentTheme } from './documentThemes';
import { brl } from './format';
import {
  computeContainedLogoRect,
  fitPdfText,
  fitPdfTextWithShrink,
} from './pdfLayout';
import {
  formatEmissionDateBr,
  formatEmissionDateTimeBr,
  generateReportValidationCode,
  ResolvedReportIdentity,
} from './reportIdentity';

export type ReportRgb = [number, number, number];

export interface UnifiedReportKpi {
  label: string;
  value: string;
  sub?: string;
  tone?: 'primary' | 'success' | 'danger' | 'warning' | 'muted';
}

export interface UnifiedReportColumn {
  key: string;
  header: string;
  /** Relative weight used to auto-fit column widths proportionally across Portrait or Landscape A4 */
  weight: number;
  align?: 'left' | 'right' | 'center';
  /** If true, this column is included even in `resumido` executive mode */
  essential?: boolean;
}

export type UnifiedReportCell =
  | string
  | number
  | {
      text: string;
      tone?: 'ink' | 'primary' | 'success' | 'danger' | 'warning' | 'muted';
      bold?: boolean;
    };

export interface UnifiedReportSection {
  id: string;
  title: string;
  subtitle?: string;
  kpis?: UnifiedReportKpi[];
  columns?: UnifiedReportColumn[];
  rows?: Array<Record<string, UnifiedReportCell>>;
  /** Optional highlighted totals / subtotals row keyed by column.key */
  totalsRow?: Record<string, UnifiedReportCell>;
  emptyMessage?: string;
  /** Optional executive observations / notes displayed at section end */
  notes?: string[];
  /** If true, omit full detail table in `resumido` mode (keep KPIs + totals only) */
  summarySkipRows?: boolean;
}

export interface UnifiedReportDocumentSpec {
  reportKey: string;
  category: ReportModuleCategory;
  title: string;
  subtitle?: string;
  periodLabel: string;
  filtersSummary?: string;
  kpis?: UnifiedReportKpi[];
  sections: UnifiedReportSection[];
  observations?: string[];
  signatureLine?: {
    leftLabel: string;
    leftSub?: string;
    rightLabel?: string;
    rightSub?: string;
  };
}

export interface UnifiedReportRenderOptions {
  identity: ResolvedReportIdentity;
  orientation?: ReportOrientation;
  detailLevel?: ReportDetailLevel;
  showLogo?: boolean;
  themeId?: DocumentThemeId;
  visibleColumns?: string[];
  actorName?: string;
  emittedAtIso?: string;
  validationCode?: string;
  signatureStatusLabel?: string;
  filenameBase?: string;
}

export interface GeneratedUnifiedReportResult {
  blob: Blob;
  filename: string;
  pageCount: number;
  validationCode: string;
  emittedAt: string;
}

const TONE_COLORS: Record<string, ReportRgb> = {
  ink: [20, 32, 48],
  primary: [11, 31, 64],
  success: [14, 122, 84],
  danger: [176, 58, 46],
  warning: [180, 112, 16],
  muted: [75, 90, 115],
};

const BORDER_LIGHT: ReportRgb = [216, 225, 236];
const SOFT_SURFACE: ReportRgb = [245, 248, 252];

export const sanitizeReportFilename = (raw: string, ext: string): string => {
  const clean = String(raw || 'relatorio-apex')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
    .slice(0, 72);
  return `${clean || 'relatorio-apex'}.${ext}`;
};

export const formatMoneyPdf = (val: number): string =>
  brl(Number.isFinite(val) ? val : 0).replace(/\u00a0/g, ' ');

const cellToPlainString = (cell: UnifiedReportCell | undefined): string => {
  if (cell === undefined || cell === null) return '';
  if (typeof cell === 'string') return cell;
  if (typeof cell === 'number') return String(cell);
  return cell.text ?? '';
};

const resolveActiveColumns = (
  columns: UnifiedReportColumn[],
  detailLevel: ReportDetailLevel,
  visibleColumns?: string[],
): UnifiedReportColumn[] => {
  let list = columns;
  if (visibleColumns && visibleColumns.length > 0) {
    const allowed = new Set(visibleColumns);
    const filtered = list.filter((c) => allowed.has(c.key));
    if (filtered.length > 0) list = filtered;
  }
  if (detailLevel === 'resumido' && list.length > 5) {
    const essential = list.filter((c) => c.essential);
    if (essential.length >= 2) {
      list = essential;
    } else {
      list = list.slice(0, 5);
    }
  }
  return list;
};

const computeColumnWidths = (
  columns: UnifiedReportColumn[],
  contentWidth: number,
): number[] => {
  const totalWeight = columns.reduce((sum, c) => sum + Math.max(0.5, c.weight), 0);
  const widths = columns.map((c) => (contentWidth * Math.max(0.5, c.weight)) / totalWeight);
  // Adjust rounding drift on last column so sum matches contentWidth exactly
  const diff = contentWidth - widths.reduce((s, w) => s + w, 0);
  if (widths.length > 0) {
    widths[widths.length - 1] += diff;
  }
  return widths;
};

/**
 * Generates a standardized A4 PDF report/document with:
 * - Dynamic corporate header (Logo, Razão Social, Nome Fantasia, CNPJ, Address, Contacts, Title, Period, Emission Date)
 * - Automatic portrait/landscape A4 layout & proportional auto-column widths
 * - Repeating table headers on multi-page splits without text clipping
 * - Complete or Executive Summary detail level
 * - Standardized footer on EVERY page (Company + CNPJ + Contact + Emission Date/Time + Responsible User + Validation Code + Page X of Y)
 */
export async function generateUnifiedReportPdf(
  spec: UnifiedReportDocumentSpec,
  options: UnifiedReportRenderOptions,
): Promise<GeneratedUnifiedReportResult> {
  const orientation: ReportOrientation = options.orientation || 'portrait';
  const detailLevel: ReportDetailLevel = options.detailLevel || 'completo';
  const showLogo = options.showLogo !== false;
  const theme = resolveDocumentTheme(options.themeId);
  const { identity } = options;

  const emittedAtDate = options.emittedAtIso ? new Date(options.emittedAtIso) : new Date();
  const emittedAtIso = Number.isNaN(emittedAtDate.getTime())
    ? new Date().toISOString()
    : emittedAtDate.toISOString();
  const emissionDateTimeBr = formatEmissionDateTimeBr(emittedAtIso);
  const emissionDateBr = formatEmissionDateBr(emittedAtIso);
  const actorName = (options.actorName || 'Sistema APEX').trim();

  const validationCode =
    options.validationCode ||
    generateReportValidationCode([
      spec.reportKey,
      identity.companyId,
      identity.cnpj,
      spec.periodLabel,
      emittedAtIso.slice(0, 16),
      actorName,
    ]);

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const footerReserved = 21;

  // Attempt logo loading when enabled (browser environment); safely degrades in Node tests
  let logoImg: { d: string; w: number; h: number } | null = null;
  if (showLogo && (identity.logoUrl || identity.logoFallbackUrl)) {
    try {
      logoImg = await loadImageAsPngForPdf(
        identity.logoUrl,
        identity.logoFallbackUrl,
        { adaptDarkInk: false, removeWhiteBg: true, trimEmptySpace: true },
      );
    } catch {
      logoImg = null;
    }
  }

  // Draw executive header on page 1 (and compact continuation header on subsequent pages)
  const drawFirstPageHeader = (): number => {
    // Crisp pure-white A4 header
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageWidth, 42, 'F');

    if (theme.headerStyle === 'accent_bar') {
      doc.setFillColor(...theme.primary);
      doc.rect(0, 0, pageWidth, 2.2, 'F');
      doc.setFillColor(...theme.accent);
      doc.rect(0, 2.2, pageWidth, 0.7, 'F');
    } else if (theme.headerStyle === 'double_rule') {
      doc.setDrawColor(...theme.primary);
      doc.setLineWidth(0.75);
      doc.line(margin, 4.2, pageWidth - margin, 4.2);
      doc.setDrawColor(...theme.accent);
      doc.setLineWidth(0.3);
      doc.line(margin, 5.4, pageWidth - margin, 5.4);
    } else {
      doc.setDrawColor(...theme.ruleSoft);
      doc.setLineWidth(0.35);
      doc.line(margin, 4.5, pageWidth - margin, 4.5);
    }

    let leftTextX = margin;
    const logoBoxW = 28;
    const logoBoxH = 20;
    const logoBoxY = 6.5;

    if (showLogo) {
      if (logoImg) {
        const fitted = computeContainedLogoRect(
          logoImg.w,
          logoImg.h,
          margin,
          logoBoxY,
          logoBoxW,
          logoBoxH,
          true,
        );
        doc.addImage(logoImg.d, 'PNG', fitted.x, fitted.y, fitted.w, fitted.h);
        leftTextX = margin + Math.max(fitted.w + 4.5, 22);
      } else if (identity.isExternalClient) {
        // Crisp typographic corporate monogram emblem when external client hasn't uploaded a custom logo
        const monogram = identity.razaoSocial
          .split(/\s+/)
          .filter((w) => w.length > 1)
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() || '')
          .join('') || 'EM';
        doc.setFillColor(...theme.primary);
        doc.roundedRect(margin, logoBoxY + 1, 16, 16, 2.5, 2.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(255, 255, 255);
        doc.text(monogram, margin + 8, logoBoxY + 11.2, { align: 'center' });
        leftTextX = margin + 20;
      }
    }

    // Two-column header: Left = Corporate Identity (56%), Right = Report Title & Period (42%)
    const rightColW = Math.min(96, Math.max(70, contentWidth * 0.42));
    const leftColMaxW = Math.max(58, pageWidth - margin - rightColW - 6 - leftTextX);

    // Left Column: Company Razão Social, Fantasia, CNPJ, Address, Contacts
    doc.setFont('helvetica', 'bold');
    const companyFit = fitPdfTextWithShrink(doc, identity.razaoSocial, leftColMaxW, 10.2, 8.2);
    doc.setFontSize(companyFit.fontSize);
    doc.setTextColor(...theme.primary);
    doc.text(companyFit.text, leftTextX, 11.2);

    let ly = 15.3;
    if (identity.nomeFantasia) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(...theme.accent);
      doc.text(fitPdfText(doc, identity.nomeFantasia, leftColMaxW), leftTextX, ly);
      ly += 3.8;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...theme.muted);

    const docContactLine = [
      identity.cnpj ? `CNPJ/CPF: ${identity.cnpj}` : '',
      identity.telefone,
      identity.email,
    ]
      .filter(Boolean)
      .join(' · ');
    if (docContactLine) {
      doc.text(fitPdfText(doc, docContactLine, leftColMaxW), leftTextX, ly);
      ly += 3.7;
    }

    if (identity.endereco) {
      doc.text(fitPdfText(doc, identity.endereco, leftColMaxW), leftTextX, ly);
      ly += 3.7;
    }

    if (identity.context === 'escritorio_em_nome_cliente' && identity.officeAttribution) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.8);
      doc.setTextColor(...theme.muted);
      doc.text(
        fitPdfText(doc, identity.officeAttribution.summaryLine, leftColMaxW),
        leftTextX,
        ly,
      );
      ly += 3.5;
    }

    // Right Column: Report Title, Mode, Reference Period, Emission Date
    doc.setFont('helvetica', 'bold');
    const titleFit = fitPdfTextWithShrink(
      doc,
      spec.title.toUpperCase(),
      rightColW,
      10.8,
      8.0,
    );
    doc.setFontSize(titleFit.fontSize);
    doc.setTextColor(...theme.primary);
    doc.text(titleFit.text, pageWidth - margin, 11.2, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...theme.accent);
    const modeLabel = detailLevel === 'resumido' ? 'Modelo Executivo Resumido' : 'Relatório Completo';
    const rightSub = spec.subtitle ? `${spec.subtitle} · ${modeLabel}` : modeLabel;
    doc.text(fitPdfText(doc, rightSub, rightColW), pageWidth - margin, 15.8, {
      align: 'right',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...theme.muted);
    doc.text(
      fitPdfText(doc, `Período: ${spec.periodLabel}`, rightColW),
      pageWidth - margin,
      20.2,
      { align: 'right' },
    );
    doc.text(
      fitPdfText(doc, `Emissão: ${emissionDateBr} · Ref. ${validationCode}`, rightColW),
      pageWidth - margin,
      24.2,
      { align: 'right' },
    );

    const ruleY = Math.max(29.5, ly + 1.2);
    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(theme.headerStyle === 'minimal_line' ? 0.35 : 0.55);
    doc.line(margin, ruleY, pageWidth - margin, ruleY);
    if (theme.headerStyle === 'accent_bar' || theme.headerStyle === 'double_rule') {
      doc.setDrawColor(...theme.accent);
      doc.setLineWidth(0.28);
      doc.line(margin, ruleY + 1.0, pageWidth - margin, ruleY + 1.0);
    }

    return ruleY + 5.2;
  };

  const drawContinuationHeader = (): number => {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageWidth, 16, 'F');
    if (theme.headerStyle === 'accent_bar') {
      doc.setFillColor(...theme.primary);
      doc.rect(0, 0, pageWidth, 1.4, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(...theme.primary);
    doc.text(
      fitPdfText(doc, `${identity.razaoSocial}${identity.cnpj ? ` · ${identity.cnpj}` : ''}`, contentWidth * 0.52),
      margin,
      9.2,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...theme.muted);
    doc.text(
      fitPdfText(doc, `${spec.title} · ${spec.periodLabel}`, contentWidth * 0.45),
      pageWidth - margin,
      9.2,
      { align: 'right' },
    );
    doc.setDrawColor(...theme.ruleSoft);
    doc.setLineWidth(0.35);
    doc.line(margin, 11.8, pageWidth - margin, 11.8);
    return 16.5;
  };

  let y = drawFirstPageHeader();

  const ensureSpace = (neededMm: number): boolean => {
    if (y + neededMm > pageHeight - footerReserved) {
      doc.addPage();
      y = drawContinuationHeader();
      return true;
    }
    return false;
  };

  // Filters & context metadata strip
  if (spec.filtersSummary) {
    doc.setFillColor(...SOFT_SURFACE);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.roundedRect(margin, y, contentWidth, 9.2, 1.6, 1.6, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...theme.primary);
    doc.text('PARÂMETROS:', margin + 3, y + 5.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...theme.muted);
    doc.text(
      fitPdfText(doc, spec.filtersSummary, contentWidth - 28),
      margin + 23,
      y + 5.8,
    );
    y += 12.8;
  }

  // KPI Cards Renderer
  const drawKpiStrip = (kpis: UnifiedReportKpi[]) => {
    if (!kpis.length) return;
    const maxPerRow = orientation === 'landscape' ? 4 : Math.min(4, kpis.length);
    for (let start = 0; start < kpis.length; start += maxPerRow) {
      const batch = kpis.slice(start, start + maxPerRow);
      ensureSpace(21);
      const gap = 2.6;
      const cardW = (contentWidth - gap * (batch.length - 1)) / batch.length;
      const cardH = 17.5;
      batch.forEach((kpi, idx) => {
        const x = margin + idx * (cardW + gap);
        const accentColor = TONE_COLORS[kpi.tone || 'primary'] || theme.primary;
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(...BORDER_LIGHT);
        doc.setLineWidth(0.25);
        doc.roundedRect(x, y, cardW, cardH, 2.0, 2.0, 'FD');

        doc.setFillColor(...accentColor);
        doc.rect(x + 0.5, y + 0.5, cardW - 1, 1.1, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(...theme.muted);
        doc.text(fitPdfText(doc, kpi.label.toUpperCase(), cardW - 5), x + 2.5, y + 5.4);

        doc.setFont('helvetica', 'bold');
        const valFit = fitPdfTextWithShrink(doc, kpi.value, cardW - 5, 10.0, 7.6);
        doc.setFontSize(valFit.fontSize);
        doc.setTextColor(...accentColor);
        doc.text(valFit.text, x + 2.5, y + 10.9);

        if (kpi.sub) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.4);
          doc.setTextColor(...theme.muted);
          doc.text(fitPdfText(doc, kpi.sub, cardW - 5), x + 2.5, y + 15.2);
        }
      });
      y += cardH + 3.8;
    }
  };

  if (spec.kpis && spec.kpis.length > 0) {
    drawKpiStrip(spec.kpis);
  }

  // Section Renderer
  for (const section of spec.sections) {
    ensureSpace(16);

    // Section Header
    doc.setFillColor(...theme.accent);
    doc.roundedRect(margin, y, 2.0, 5.2, 0.7, 0.7, 'F');
    let subReserved = 0;
    if (section.subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.setTextColor(...theme.muted);
      const subStr = fitPdfText(doc, section.subtitle, contentWidth * 0.42);
      subReserved = doc.getTextWidth(subStr) + 6;
      doc.text(subStr, pageWidth - margin, y + 3.9, { align: 'right' });
    }
    doc.setFont('helvetica', 'bold');
    const secFit = fitPdfTextWithShrink(
      doc,
      section.title.toUpperCase(),
      Math.max(60, contentWidth - 5 - subReserved),
      9.4,
      7.8,
    );
    doc.setFontSize(secFit.fontSize);
    doc.setTextColor(...theme.primary);
    doc.text(secFit.text, margin + 4.4, y + 4.0);
    y += 7.6;

    if (section.kpis && section.kpis.length > 0) {
      drawKpiStrip(section.kpis);
    }

    if (section.columns && section.columns.length > 0) {
      const activeCols = resolveActiveColumns(
        section.columns,
        detailLevel,
        options.visibleColumns,
      );
      const colWidths = computeColumnWidths(activeCols, contentWidth);
      const allRows = section.rows || [];
      const rowsToRender =
        detailLevel === 'resumido' && section.summarySkipRows
          ? allRows.slice(0, 8)
          : allRows;

      if (rowsToRender.length === 0 && !section.totalsRow) {
        ensureSpace(10);
        doc.setFillColor(...SOFT_SURFACE);
        doc.setDrawColor(...BORDER_LIGHT);
        doc.roundedRect(margin, y, contentWidth, 8.2, 1.4, 1.4, 'FD');
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.6);
        doc.setTextColor(...theme.muted);
        doc.text(
          section.emptyMessage || 'Nenhum registro encontrado para o período e filtros selecionados.',
          margin + 3,
          y + 5.3,
        );
        y += 11.4;
      } else {
        const headerH = 6.5;
        const rowH = 5.6;

        const drawTableHeader = () => {
          doc.setFillColor(...theme.primary);
          doc.rect(margin, y, contentWidth, headerH, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.0);
          doc.setTextColor(255, 255, 255);
          let cx = margin;
          activeCols.forEach((col, i) => {
            const w = colWidths[i];
            const tx =
              col.align === 'right'
                ? cx + w - 1.8
                : col.align === 'center'
                  ? cx + w / 2
                  : cx + 1.8;
            doc.text(fitPdfText(doc, col.header.toUpperCase(), w - 3.4), tx, y + 4.4, {
              align: col.align || 'left',
            });
            cx += w;
          });
          y += headerH;
        };

        // Ensure table header + at least 1 row stay together
        ensureSpace(headerH + rowH + 2);
        drawTableHeader();

        rowsToRender.forEach((row, rIdx) => {
          if (y + rowH > pageHeight - footerReserved) {
            doc.addPage();
            y = drawContinuationHeader();
            drawTableHeader();
          }

          if (rIdx % 2 === 1) {
            doc.setFillColor(...theme.zebraBg);
            doc.rect(margin, y, contentWidth, rowH, 'F');
          }
          doc.setDrawColor(...BORDER_LIGHT);
          doc.setLineWidth(0.14);
          doc.line(margin, y + rowH, pageWidth - margin, y + rowH);

          let cx = margin;
          activeCols.forEach((col, cIdx) => {
            const w = colWidths[cIdx];
            const cell = row[col.key];
            const text = cellToPlainString(cell);
            const tone =
              typeof cell === 'object' && cell !== null && 'tone' in cell && cell.tone
                ? cell.tone
                : 'ink';
            const bold =
              typeof cell === 'object' && cell !== null && 'bold' in cell
                ? Boolean(cell.bold)
                : cIdx === 0;
            const rgb = TONE_COLORS[tone] || theme.ink;
            doc.setFont('helvetica', bold ? 'bold' : 'normal');
            doc.setFontSize(7.2);
            doc.setTextColor(...rgb);
            const tx =
              col.align === 'right'
                ? cx + w - 1.8
                : col.align === 'center'
                  ? cx + w / 2
                  : cx + 1.8;
            doc.text(fitPdfText(doc, text, w - 3.4), tx, y + 3.9, {
              align: col.align || 'left',
            });
            cx += w;
          });
          y += rowH;
        });

        if (
          detailLevel === 'resumido' &&
          section.summarySkipRows &&
          allRows.length > rowsToRender.length
        ) {
          ensureSpace(6);
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(7.0);
          doc.setTextColor(...theme.muted);
          doc.text(
            `Modo Executivo Resumido: exibindo ${rowsToRender.length} de ${allRows.length} registros. Selecione "Completo" para listar todos.`,
            margin + 1.5,
            y + 4.0,
          );
          y += 5.8;
        }

        if (section.totalsRow) {
          if (y + 6.8 > pageHeight - footerReserved) {
            doc.addPage();
            y = drawContinuationHeader();
            drawTableHeader();
          }
          doc.setFillColor(...theme.subtotalBg);
          doc.rect(margin, y, contentWidth, 6.6, 'F');
          doc.setDrawColor(...theme.ruleStrong);
          doc.setLineWidth(0.35);
          doc.line(margin, y, pageWidth - margin, y);
          doc.line(margin, y + 6.6, pageWidth - margin, y + 6.6);

          let cx = margin;
          activeCols.forEach((col, cIdx) => {
            const w = colWidths[cIdx];
            const cell = section.totalsRow?.[col.key];
            const text = cellToPlainString(cell);
            const tone =
              typeof cell === 'object' && cell !== null && 'tone' in cell && cell.tone
                ? cell.tone
                : 'primary';
            const rgb = TONE_COLORS[tone] || theme.primary;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(7.5);
            doc.setTextColor(...rgb);
            const tx =
              col.align === 'right'
                ? cx + w - 1.8
                : col.align === 'center'
                  ? cx + w / 2
                  : cx + 1.8;
            doc.text(fitPdfText(doc, text, w - 3.4), tx, y + 4.5, {
              align: col.align || 'left',
            });
            cx += w;
          });
          y += 7.2;
        }

        y += 4.2;
      }
    }

    if (section.notes && section.notes.length > 0) {
      for (const note of section.notes) {
        const lines: string[] = doc.splitTextToSize(`• ${note}`, contentWidth - 4);
        ensureSpace(lines.length * 3.8 + 2);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...theme.muted);
        lines.forEach((line) => {
          doc.text(line, margin + 2, y + 3.2);
          y += 3.7;
        });
      }
      y += 2.5;
    }
  }

  // Global observations block
  if (spec.observations && spec.observations.length > 0) {
    ensureSpace(14);
    doc.setFillColor(...SOFT_SURFACE);
    doc.setDrawColor(...BORDER_LIGHT);
    const wrappedAll: string[] = [];
    for (const obs of spec.observations) {
      wrappedAll.push(...doc.splitTextToSize(`• ${obs}`, contentWidth - 8));
    }
    const boxH = Math.max(10, 6 + wrappedAll.length * 3.7);
    ensureSpace(boxH + 3);
    doc.roundedRect(margin, y, contentWidth, boxH, 1.8, 1.8, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...theme.primary);
    doc.text('NOTAS E OBSERVAÇÕES', margin + 3, y + 4.6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...theme.muted);
    wrappedAll.forEach((line, idx) => {
      doc.text(line, margin + 3, y + 8.6 + idx * 3.6);
    });
    y += boxH + 4;
  }

  // Optional Signature Block
  if (spec.signatureLine) {
    ensureSpace(24);
    y += 6;
    const sigW = spec.signatureLine.rightLabel ? (contentWidth - 16) / 2 : Math.min(90, contentWidth * 0.55);
    const leftX = spec.signatureLine.rightLabel ? margin : (pageWidth - sigW) / 2;

    doc.setDrawColor(...theme.ruleStrong);
    doc.setLineWidth(0.35);
    doc.line(leftX, y + 8, leftX + sigW, y + 8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...theme.primary);
    doc.text(fitPdfText(doc, spec.signatureLine.leftLabel, sigW), leftX + sigW / 2, y + 12.2, {
      align: 'center',
    });
    if (spec.signatureLine.leftSub) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.9);
      doc.setTextColor(...theme.muted);
      doc.text(fitPdfText(doc, spec.signatureLine.leftSub, sigW), leftX + sigW / 2, y + 15.8, {
        align: 'center',
      });
    }

    if (spec.signatureLine.rightLabel) {
      const rightX = margin + sigW + 16;
      doc.line(rightX, y + 8, rightX + sigW, y + 8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...theme.primary);
      doc.text(fitPdfText(doc, spec.signatureLine.rightLabel, sigW), rightX + sigW / 2, y + 12.2, {
        align: 'center',
      });
      if (spec.signatureLine.rightSub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.9);
        doc.setTextColor(...theme.muted);
        doc.text(fitPdfText(doc, spec.signatureLine.rightSub, sigW), rightX + sigW / 2, y + 15.8, {
          align: 'center',
        });
      }
    }
    y += 19;
  }

  // Stamp standardized institutional footer on EVERY page
  const totalPages = doc.getNumberOfPages();
  const ruleY = pageHeight - 16.5;
  const line1Y = pageHeight - 11.6;
  const line2Y = pageHeight - 6.8;

  const footerLine1Left = [
    identity.footerCompanyLine,
    options.signatureStatusLabel || `Cód. Validação: ${validationCode}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const footerLine2Left = [
    identity.footerContactLine,
    `Emitido em ${emissionDateTimeBr}`,
    `Responsável: ${actorName}`,
  ]
    .filter(Boolean)
    .join(' · ');

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...theme.ruleSoft);
    doc.setLineWidth(0.3);
    doc.line(margin, ruleY, pageWidth - margin, ruleY);

    const pageText = `Página ${p} de ${totalPages}`;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...theme.primary);
    doc.text(pageText, pageWidth - margin, line1Y, { align: 'right' });

    const maxLeftW = contentWidth - 36;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...theme.ink);
    doc.text(fitPdfText(doc, footerLine1Left, maxLeftW), margin, line1Y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(...theme.muted);
    doc.text(fitPdfText(doc, footerLine2Left, contentWidth), margin, line2Y);
  }

  const dateSlug = emittedAtIso.slice(0, 10);
  const filename = sanitizeReportFilename(
    options.filenameBase || `${spec.reportKey}-${identity.razaoSocial}-${dateSlug}`,
    'pdf',
  );

  return {
    blob: doc.output('blob'),
    filename,
    pageCount: totalPages,
    validationCode,
    emittedAt: emittedAtIso,
  };
}

/**
 * Generates an Excel (.xlsx) workbook with structured company header, metadata, and formatted tables
 * for every section in a UnifiedReportDocumentSpec.
 */
export function buildUnifiedReportExcelBlob(
  spec: UnifiedReportDocumentSpec,
  options: UnifiedReportRenderOptions,
): { blob: Blob; filename: string; validationCode: string; emittedAt: string } {
  const { identity } = options;
  const detailLevel: ReportDetailLevel = options.detailLevel || 'completo';
  const emittedAtIso = options.emittedAtIso || new Date().toISOString();
  const emissionDateTimeBr = formatEmissionDateTimeBr(emittedAtIso);
  const actorName = (options.actorName || 'Sistema APEX').trim();
  const validationCode =
    options.validationCode ||
    generateReportValidationCode([
      spec.reportKey,
      identity.companyId,
      spec.periodLabel,
      emittedAtIso.slice(0, 16),
      'xlsx',
    ]);

  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();

  const makeSheetName = (raw: string, fallbackIndex: number): string => {
    const base = String(raw || `Aba ${fallbackIndex}`)
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 28) || `Relatorio_${fallbackIndex}`;
    let candidate = base;
    let suffix = 2;
    while (usedSheetNames.has(candidate.toLowerCase())) {
      candidate = `${base.slice(0, 25)}_${suffix++}`;
    }
    usedSheetNames.add(candidate.toLowerCase());
    return candidate;
  };

  // Summary / Cover Sheet when multiple sections or KPIs exist
  const summaryRows: Array<Array<string | number>> = [
    [identity.razaoSocial],
    [
      [
        identity.cnpj ? `CNPJ/CPF: ${identity.cnpj}` : '',
        identity.telefone,
        identity.email,
      ]
        .filter(Boolean)
        .join(' · '),
    ],
    ...(identity.endereco ? [[identity.endereco]] : []),
    ...(identity.officeAttribution ? [[identity.officeAttribution.summaryLine]] : []),
    [],
    ['Relatório', spec.title],
    ['Período', spec.periodLabel],
    ['Emissão', emissionDateTimeBr],
    ['Responsável', actorName],
    ['Código de Validação', validationCode],
    ...(spec.filtersSummary ? [['Filtros', spec.filtersSummary]] : []),
    [],
  ];

  if (spec.kpis && spec.kpis.length > 0) {
    summaryRows.push(['Indicador', 'Valor', 'Detalhe']);
    spec.kpis.forEach((k) => {
      summaryRows.push([k.label, k.value, k.sub || '']);
    });
  }

  const sanitizeSpreadsheetCell = (value: string | number): string | number => {
    if (typeof value === 'number') return value;
    const str = String(value ?? '');
    return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  };

  const wsSummary = XLSX.utils.aoa_to_sheet(
    summaryRows.map((row) => row.map((cell) => sanitizeSpreadsheetCell(cell))),
  );
  wsSummary['!cols'] = [{ wch: 32 }, { wch: 46 }, { wch: 38 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, makeSheetName('Resumo', 0));

  spec.sections.forEach((section, idx) => {
    if (!section.columns || section.columns.length === 0) return;
    const activeCols = resolveActiveColumns(
      section.columns,
      detailLevel,
      options.visibleColumns,
    );
    const aoa: Array<Array<string | number>> = [
      [identity.razaoSocial, identity.cnpj ? `CNPJ/CPF: ${identity.cnpj}` : ''],
      [spec.title, `Período: ${spec.periodLabel}`, `Emitido em ${emissionDateTimeBr}`],
      [section.title, section.subtitle || ''],
      [],
      activeCols.map((c) => c.header),
    ];

    (section.rows || []).forEach((row) => {
      aoa.push(activeCols.map((col) => sanitizeSpreadsheetCell(cellToPlainString(row[col.key]))));
    });

    if (section.totalsRow) {
      aoa.push(
        activeCols.map((col) =>
          sanitizeSpreadsheetCell(cellToPlainString(section.totalsRow?.[col.key])),
        ),
      );
    }

    const ws = XLSX.utils.aoa_to_sheet(
      aoa.map((row) => row.map((cell) => sanitizeSpreadsheetCell(cell))),
    );
    ws['!cols'] = activeCols.map((col) => ({
      wch: Math.max(14, Math.min(44, Math.round(col.weight * 12))),
    }));
    XLSX.utils.book_append_sheet(wb, ws, makeSheetName(section.title, idx + 1));
  });

  const arrayBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([arrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const filename = sanitizeReportFilename(
    options.filenameBase || `${spec.reportKey}-${identity.razaoSocial}-${emittedAtIso.slice(0, 10)}`,
    'xlsx',
  );
  return { blob, filename, validationCode, emittedAt: emittedAtIso };
}

/**
 * Generates UTF-8 BOM semicolon-delimited CSV (Excel Brazil compatible) from the primary tabular section.
 */
export function buildUnifiedReportCsvBlob(
  spec: UnifiedReportDocumentSpec,
  options: UnifiedReportRenderOptions,
): { blob: Blob; filename: string; validationCode: string; emittedAt: string } {
  const { identity } = options;
  const detailLevel: ReportDetailLevel = options.detailLevel || 'completo';
  const emittedAtIso = options.emittedAtIso || new Date().toISOString();
  const validationCode =
    options.validationCode ||
    generateReportValidationCode([spec.reportKey, identity.companyId, emittedAtIso.slice(0, 16), 'csv']);

  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines: string[] = [
    [esc(identity.razaoSocial), esc(identity.cnpj || ''), esc(spec.title), esc(spec.periodLabel)].join(';'),
    '',
  ];

  spec.sections.forEach((section) => {
    if (!section.columns || section.columns.length === 0) return;
    const activeCols = resolveActiveColumns(
      section.columns,
      detailLevel,
      options.visibleColumns,
    );
    lines.push(esc(section.title));
    lines.push(activeCols.map((c) => esc(c.header)).join(';'));
    (section.rows || []).forEach((row) => {
      lines.push(activeCols.map((c) => esc(cellToPlainString(row[c.key]))).join(';'));
    });
    if (section.totalsRow) {
      lines.push(activeCols.map((c) => esc(cellToPlainString(section.totalsRow?.[c.key]))).join(';'));
    }
    lines.push('');
  });

  const blob = new Blob([`\ufeff${lines.join('\n')}`], {
    type: 'text/csv;charset=utf-8',
  });
  const filename = sanitizeReportFilename(
    options.filenameBase || `${spec.reportKey}-${identity.razaoSocial}-${emittedAtIso.slice(0, 10)}`,
    'csv',
  );
  return { blob, filename, validationCode, emittedAt: emittedAtIso };
}

/**
 * Triggers native browser printing directly from the generated PDF Blob so print output
 * matches the PDF layout identically.
 */
export function printPdfBlobDirectly(blob: Blob): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  try {
    const objectUrl = URL.createObjectURL(blob);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = objectUrl;
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // Handled silently; caller may notify fallback
      }
      setTimeout(() => {
        iframe.remove();
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // Ignore cleanup errors
        }
      }, 60_000);
    };
    document.body.appendChild(iframe);
    return true;
  } catch {
    return false;
  }
}

/**
 * Shares a generated PDF report using Web Share API (if supported) or falls back
 * to copying a professional summary text for WhatsApp/E-mail.
 */
export async function shareGeneratedReport(params: {
  blob: Blob;
  filename: string;
  title: string;
  companyName: string;
  periodLabel: string;
  validationCode: string;
}): Promise<'shared_file' | 'copied_summary' | 'fallback_download'> {
  const { blob, filename, title, companyName, periodLabel, validationCode } = params;
  const summaryText = `${title}\nEmpresa: ${companyName}\nPeríodo: ${periodLabel}\nCódigo de validação: ${validationCode}\nArquivo: ${filename}`;

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
      const file = new File([blob], filename, { type: blob.type || 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title,
          text: summaryText,
        });
        return 'shared_file';
      }
    }
  } catch {
    // Fall through to clipboard summary
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(summaryText);
      return 'copied_summary';
    }
  } catch {
    // Fall through
  }

  return 'fallback_download';
}
