import { jsPDF } from 'jspdf';
import type {
  A3SigningPreferences,
  HostedA1CertificateMeta,
  ProviderConfig,
} from '../types/apex.ts';
import {
  CertificateSituationCategory,
  clampCertificateAlertDays,
  DEFAULT_CERTIFICATE_ALERT_DAYS,
  formatCertificateDateBr,
  getCertificateSituationCategory,
  validateA1Certificate,
  validateA3Certificate,
} from './certificateValidity.ts';
import { formatExpirationDateBr } from './quickCertificatePicker.ts';
import { computeSafeHeaderColumns, fitPdfText } from './pdfLayout.ts';
import { resolvePdfFooterLines } from './pdfFooter.ts';

export interface CertificateReportRow {
  id: string;
  label: string;
  holderInfo: string;
  documentNumber: string;
  certType: 'A1' | 'A3';
  issuerCn: string;
  emissionBr: string;
  expirationBr: string;
  daysRemaining: number | null;
  daysHint: string;
  situation: CertificateSituationCategory;
  statusLabel: string;
  isDefault: boolean;
}

export interface CertificateReportSummary {
  total: number;
  validCount: number;
  expiringCount: number;
  expiredOrErrorCount: number;
  alertDays: number;
}

export interface CertificatesReportPdfResult {
  blob: Blob;
  filename: string;
  rows: CertificateReportRow[];
  summary: CertificateReportSummary;
}

const NAVY: [number, number, number] = [11, 31, 64];
const GOLD: [number, number, number] = [212, 164, 55];
const SLATE_TEXT: [number, number, number] = [15, 23, 42];
const MUTED_TEXT: [number, number, number] = [90, 106, 133];
const BORDER_GRAY: [number, number, number] = [220, 227, 238];
const ROW_ALT_BG: [number, number, number] = [248, 250, 253];
const HEADER_BG: [number, number, number] = [241, 245, 251];

const GREEN: [number, number, number] = [22, 163, 74];
const ORANGE: [number, number, number] = [234, 88, 12];
const RED: [number, number, number] = [220, 38, 38];

const A3_PROVIDER_LABELS: Record<A3SigningPreferences['defaultProvider'], string> = {
  token_usb_pkcs11: 'Token USB / Smartcard (PKCS#11)',
  assinador_serpro: 'Assinador Serpro Desktop',
  gov_br_externo: 'Assinador Gov.br / Nuvem A3',
};

function normalizeCompare(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

function resolveDistinctHolder(
  label: string,
  companyName?: string,
  subjectCn?: string,
): string {
  const normLabel = normalizeCompare(label);
  for (const candidate of [companyName, subjectCn]) {
    if (!candidate || !candidate.trim()) continue;
    const normCand = normalizeCompare(candidate);
    if (!normCand) continue;
    const minLen = Math.min(normLabel.length, normCand.length);
    const samePrefix = minLen >= 10 && normLabel.slice(0, 10) === normCand.slice(0, 10);
    if (normLabel.includes(normCand) || normCand.includes(normLabel) || samePrefix) {
      continue;
    }
    return candidate.trim();
  }
  return '';
}

/**
 * Keeps text strictly inside ISO-8859-1 (0x20-0xFF) so jsPDF's built-in Helvetica
 * never falls back to broken wide-spaced UTF-16 glyph rendering.
 */
export function sanitizePdfText(value?: string): string {
  return String(value || '')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '·')
    .replace(/[^\x20-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDaysHint(
  situation: CertificateSituationCategory,
  daysRemaining: number | null,
): string {
  if (situation === 'vencido') {
    return daysRemaining !== null ? `-${Math.abs(daysRemaining)}d` : 'Vencido';
  }
  if (situation === 'erro') return 'Erro';
  if (daysRemaining === null) return '-';
  return `${daysRemaining}d`;
}

function getShortStatusLabel(situation: CertificateSituationCategory): string {
  switch (situation) {
    case 'vencido':
      return 'Vencido';
    case 'erro':
      return 'Com erro';
    case 'proximo_vencimento':
      return 'A vencer';
    case 'valido':
    default:
      return 'Válido';
  }
}

function getSituationColor(situation: CertificateSituationCategory): [number, number, number] {
  if (situation === 'vencido' || situation === 'erro') return RED;
  if (situation === 'proximo_vencimento') return ORANGE;
  return GREEN;
}

/**
 * Builds the normalized, urgency-sorted relation rows and summary counts for A1 + A3 certificates.
 */
export function buildCertificateReportRows(params: {
  a1Certs: HostedA1CertificateMeta[];
  a3Prefs?: A3SigningPreferences | null;
  alertDays?: number;
  now?: Date;
}): { rows: CertificateReportRow[]; summary: CertificateReportSummary } {
  const now = params.now || new Date();
  const alertDays = clampCertificateAlertDays(params.alertDays ?? DEFAULT_CERTIFICATE_ALERT_DAYS);
  const rows: CertificateReportRow[] = [];

  for (const cert of params.a1Certs || []) {
    const report = validateA1Certificate(cert, now, alertDays);
    const situation = getCertificateSituationCategory(report);
    const label = (cert.label || cert.subjectCn || 'Certificado A1').trim();
    rows.push({
      id: cert.id,
      label,
      holderInfo: resolveDistinctHolder(label, cert.companyName, cert.subjectCn),
      documentNumber: (cert.documentNumber || '').trim() || '-',
      certType: 'A1',
      issuerCn: (cert.issuerCn || 'Autoridade Certificadora').trim(),
      emissionBr: formatCertificateDateBr(cert.validFromIso),
      expirationBr: formatExpirationDateBr(cert.validToIso),
      daysRemaining: report.daysRemaining,
      daysHint: formatDaysHint(situation, report.daysRemaining),
      situation,
      statusLabel: getShortStatusLabel(situation),
      isDefault: Boolean(cert.isDefault),
    });
  }

  const a3 = params.a3Prefs;
  const hasSavedA3 = Boolean(
    a3 &&
      (a3.defaultSignerName?.trim() ||
        a3.defaultValidTo?.trim() ||
        a3.defaultIssuerCn?.trim() ||
        a3.defaultSignerDoc?.trim()),
  );

  if (hasSavedA3 && a3) {
    const a3Report = validateA3Certificate(
      {
        signerName: a3.defaultSignerName,
        signerDoc: a3.defaultSignerDoc,
        tokenLabel: a3.defaultTokenLabel,
        provider: a3.defaultProvider,
        validFromIso: a3.defaultValidFrom,
        validToIso: a3.defaultValidTo,
      },
      now,
      alertDays,
    );
    const situation = getCertificateSituationCategory(a3Report);
    const label = (a3.defaultTokenLabel || 'Token / Cartão A3').trim();
    rows.push({
      id: 'token-a3',
      label,
      holderInfo: resolveDistinctHolder(label, a3.companyName, a3.defaultSignerName),
      documentNumber: (a3.defaultSignerDoc || '').trim() || '-',
      certType: 'A3',
      issuerCn: (a3.defaultIssuerCn || A3_PROVIDER_LABELS[a3.defaultProvider]).trim(),
      emissionBr: formatCertificateDateBr(a3.defaultValidFrom),
      expirationBr: formatExpirationDateBr(a3.defaultValidTo),
      daysRemaining: a3Report.daysRemaining,
      daysHint: formatDaysHint(situation, a3Report.daysRemaining),
      situation,
      statusLabel: getShortStatusLabel(situation),
      isDefault: false,
    });
  }

  // Sort by operational urgency: expired/error first, then expiring soonest, then valid soonest
  const rank = (s: CertificateSituationCategory): number =>
    s === 'vencido' ? 0 : s === 'erro' ? 1 : s === 'proximo_vencimento' ? 2 : 3;

  rows.sort((a, b) => {
    const diff = rank(a.situation) - rank(b.situation);
    if (diff !== 0) return diff;
    const daysA = a.daysRemaining ?? 99999;
    const daysB = b.daysRemaining ?? 99999;
    if (daysA !== daysB) return daysA - daysB;
    return a.label.localeCompare(b.label, 'pt-BR');
  });

  const validCount = rows.filter((r) => r.situation === 'valido').length;
  const expiringCount = rows.filter((r) => r.situation === 'proximo_vencimento').length;
  const expiredOrErrorCount = rows.filter(
    (r) => r.situation === 'vencido' || r.situation === 'erro',
  ).length;

  return {
    rows,
    summary: {
      total: rows.length,
      validCount,
      expiringCount,
      expiredOrErrorCount,
      alertDays,
    },
  };
}

function formatIssuedDateTimeBr(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hh}:${mm}`;
}

/**
 * Generates an executive A4 Landscape PDF containing the complete relation of digital certificates
 * (A1 and A3) with color-coded validity status indicators (green, orange, red) and configurable alert threshold.
 */
export function generateCertificatesRelationPdf(opts: {
  a1Certs: HostedA1CertificateMeta[];
  a3Prefs?: A3SigningPreferences | null;
  provider: ProviderConfig;
  alertDays?: number;
  filterQuery?: string;
  now?: Date;
}): CertificatesReportPdfResult {
  const now = opts.now || new Date();
  const { rows, summary } = buildCertificateReportRows({
    a1Certs: opts.a1Certs,
    a3Prefs: opts.a3Prefs,
    alertDays: opts.alertDays,
    now,
  });

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 297mm
  const pageH = doc.internal.pageSize.getHeight(); // 210mm
  const margin = 14;
  const usableW = pageW - margin * 2; // 269mm

  // Column widths (sum = 269mm)
  const colW = {
    status: 25,
    cert: 86,
    doc: 35,
    tipo: 14,
    issuer: 53,
    emission: 24,
    validity: 32,
  };

  const colX = {
    status: margin,
    cert: margin + colW.status,
    doc: margin + colW.status + colW.cert,
    tipo: margin + colW.status + colW.cert + colW.doc,
    issuer: margin + colW.status + colW.cert + colW.doc + colW.tipo,
    emission: margin + colW.status + colW.cert + colW.doc + colW.tipo + colW.issuer,
    validity: margin + colW.status + colW.cert + colW.doc + colW.tipo + colW.issuer + colW.emission,
  };

  const drawPageHeader = (isFirstPage: boolean) => {
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, pageW, isFirstPage ? 24 : 16, 'F');
    doc.setFillColor(...GOLD);
    doc.rect(0, isFirstPage ? 24 : 16, pageW, 1.2, 'F');

    const headerCols = computeSafeHeaderColumns(pageW, margin, 0.36, 8);
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isFirstPage ? 13 : 10.5);
    doc.text(
      fitPdfText(doc, 'RELAÇÃO DE CERTIFICADOS DIGITAIS', headerCols.leftMaxW),
      headerCols.leftX,
      isFirstPage ? 10.5 : 10,
    );

    if (isFirstPage) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(203, 213, 225);
      const officeName = sanitizePdfText(opts.provider.nome || 'APEX Gestão Contábil Inteligente');
      const subtitle = opts.filterQuery?.trim()
        ? `${officeName} · Filtro: "${sanitizePdfText(opts.filterQuery.trim())}"`
        : `${officeName} · Controle centralizado A1 / A3`;
      doc.text(fitPdfText(doc, subtitle, headerCols.leftMaxW), headerCols.leftX, 17.5);
    }

    // Right metadata
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(
      fitPdfText(doc, `${summary.total} certificado${summary.total === 1 ? '' : 's'}`, headerCols.rightMaxW),
      headerCols.rightX,
      isFirstPage ? 10.5 : 10,
      { align: 'right' },
    );

    if (isFirstPage) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(203, 213, 225);
      doc.text(
        fitPdfText(
          doc,
          `Emitido em ${formatIssuedDateTimeBr(now)} · Alerta: <= ${summary.alertDays} dias`,
          headerCols.rightMaxW,
        ),
        headerCols.rightX,
        17.5,
        { align: 'right' },
      );
    }
  };

  const drawTableHeader = (yPos: number): number => {
    doc.setFillColor(...HEADER_BG);
    doc.setDrawColor(...BORDER_GRAY);
    doc.rect(margin, yPos, usableW, 8, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...MUTED_TEXT);

    const textY = yPos + 5.2;
    doc.text('STATUS', colX.status + 2.5, textY);
    doc.text('CERTIFICADO / TITULAR', colX.cert + 2, textY);
    doc.text('CPF / CNPJ', colX.doc + 2, textY);
    doc.text('TIPO', colX.tipo + colW.tipo / 2, textY, { align: 'center' });
    doc.text('AUTORIDADE CERTIFICADORA', colX.issuer + 2, textY);
    doc.text('EMISSÃO', colX.emission + 2, textY);
    doc.text('VALIDADE / PRAZO', colX.validity + colW.validity - 2.5, textY, { align: 'right' });

    return yPos + 8;
  };

  drawPageHeader(true);

  // Compact KPI summary strip below header
  let y = 30;
  doc.setFillColor(...ROW_ALT_BG);
  doc.setDrawColor(...BORDER_GRAY);
  doc.roundedRect(margin, y, usableW, 11, 1.8, 1.8, 'FD');

  const kpiItems: Array<{ label: string; value: number; color: [number, number, number] }> = [
    { label: 'Total cadastrados', value: summary.total, color: NAVY },
    { label: 'Dentro da validade', value: summary.validCount, color: GREEN },
    {
      label: `Próximo ao vencimento (<= ${summary.alertDays}d)`,
      value: summary.expiringCount,
      color: ORANGE,
    },
    { label: 'Vencidos / Com erro', value: summary.expiredOrErrorCount, color: RED },
  ];

  const kpiSlotW = usableW / kpiItems.length;
  kpiItems.forEach((item, idx) => {
    const slotX = margin + idx * kpiSlotW + 4;
    if (idx > 0) {
      doc.setDrawColor(...BORDER_GRAY);
      doc.line(margin + idx * kpiSlotW, y + 2, margin + idx * kpiSlotW, y + 9);
    }
    // Semantic indicator circle
    doc.setFillColor(...item.color);
    doc.circle(slotX + 1.5, y + 5.5, 1.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...item.color);
    doc.text(String(item.value), slotX + 5, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...MUTED_TEXT);
    const valueOffset = doc.getTextWidth(String(item.value)) + 7.2;
    doc.text(fitPdfText(doc, item.label, kpiSlotW - valueOffset - 5), slotX + valueOffset, y + 6.4);
  });

  y += 15;
  y = drawTableHeader(y);

  const rowH = 8.5;
  if (rows.length === 0) {
    doc.setDrawColor(...BORDER_GRAY);
    doc.rect(margin, y, usableW, 14, 'S');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(
      'Nenhum certificado digital encontrado para os critérios selecionados.',
      margin + usableW / 2,
      y + 8.5,
      { align: 'center' },
    );
  } else {
    rows.forEach((row, idx) => {
      if (y + rowH > pageH - 20) {
        doc.addPage();
        drawPageHeader(false);
        y = drawTableHeader(22);
      }

      if (idx % 2 === 1) {
        doc.setFillColor(...ROW_ALT_BG);
        doc.rect(margin, y, usableW, rowH, 'F');
      }

      doc.setDrawColor(235, 240, 247);
      doc.line(margin, y + rowH, margin + usableW, y + rowH);

      const tone = getSituationColor(row.situation);
      const midY = y + 5.5;

      // 1. Status indicator dot + crisp short label
      doc.setFillColor(...tone);
      doc.circle(colX.status + 4, y + 4.4, 1.45, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...tone);
      doc.text(fitPdfText(doc, row.statusLabel, colW.status - 8), colX.status + 7.2, midY);

      // 2. Certificate / Holder (single line, with vector gold badge for default cert)
      let certTextX = colX.cert + 2;
      let certMaxW = colW.cert - 4;
      if (row.isDefault) {
        const badgeW = 14.2;
        const badgeH = 4.2;
        const badgeY = y + (rowH - badgeH) / 2;
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(...GOLD);
        doc.roundedRect(certTextX, badgeY, badgeW, badgeH, 1, 1, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.8);
        doc.setTextColor(146, 64, 14);
        doc.text('PADRÃO', certTextX + badgeW / 2, badgeY + 3.05, { align: 'center' });
        certTextX += badgeW + 2;
        certMaxW -= badgeW + 2;
      }
      const certDisplay = sanitizePdfText(
        [row.label, row.holderInfo ? `· ${row.holderInfo}` : ''].filter(Boolean).join(' '),
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(...SLATE_TEXT);
      doc.text(fitPdfText(doc, certDisplay, certMaxW), certTextX, midY);

      // 3. CPF / CNPJ
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...MUTED_TEXT);
      doc.text(fitPdfText(doc, sanitizePdfText(row.documentNumber) || '-', colW.doc - 4), colX.doc + 2, midY);

      // 4. Tipo (A1 / A3)
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(row.certType === 'A3' ? 140 : NAVY[0], row.certType === 'A3' ? 106 : NAVY[1], row.certType === 'A3' ? 18 : NAVY[2]);
      doc.text(row.certType, colX.tipo + colW.tipo / 2, midY, { align: 'center' });

      // 5. Issuer (AC)
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.9);
      doc.setTextColor(...SLATE_TEXT);
      doc.text(fitPdfText(doc, sanitizePdfText(row.issuerCn) || '-', colW.issuer - 4), colX.issuer + 2, midY);

      // 6. Emission
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.9);
      doc.setTextColor(...MUTED_TEXT);
      doc.text(sanitizePdfText(row.emissionBr) || '-', colX.emission + 2, midY);

      // 7. Expiration + remaining days
      const validityText = sanitizePdfText(
        row.daysHint && row.daysHint !== '-'
          ? `${row.expirationBr} (${row.daysHint})`
          : row.expirationBr,
      );
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(
        row.situation === 'valido' ? SLATE_TEXT[0] : tone[0],
        row.situation === 'valido' ? SLATE_TEXT[1] : tone[1],
        row.situation === 'valido' ? SLATE_TEXT[2] : tone[2],
      );
      doc.text(
        fitPdfText(doc, validityText, colW.validity - 4),
        colX.validity + colW.validity - 2.5,
        midY,
        { align: 'right' },
      );

      y += rowH;
    });
  }

  // Official Footer on every page
  const footer = resolvePdfFooterLines(
    opts.provider,
    opts.provider.nome || 'APEX Gestão Contábil Inteligente',
  );
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER_GRAY);
    doc.line(margin, pageH - 13, pageW - margin, pageH - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED_TEXT);
    if (footer.line1) {
      doc.text(fitPdfText(doc, sanitizePdfText(footer.line1), usableW - 28), margin, pageH - 8.5);
    }
    if (footer.line2) {
      doc.text(fitPdfText(doc, sanitizePdfText(footer.line2), usableW - 28), margin, pageH - 5);
    }
    if (footer.showPageNumber) {
      doc.text(`Página ${p} de ${pageCount}`, pageW - margin, pageH - 8.5, { align: 'right' });
    }
  }

  const blob = doc.output('blob');
  const dateStamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const filename = `Relacao_Certificados_Digitais_${dateStamp}.pdf`;

  return { blob, filename, rows, summary };
}
