import { jsPDF } from 'jspdf';
import { ProviderConfig, SignaturePlacement } from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { BuiltContractDocument } from './contractTemplates';
import { formatDate } from './format';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import { fitPdfText } from './pdfLayout';

const slugifyFilename = (raw: string) =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

export async function generateContractPdf(
  builtDoc: BuiltContractDocument,
  _accountant: ResolvedDocumentAccountant,
  provider: ProviderConfig,
  opts?: {
    signedBy?: string;
    signedAt?: string;
    signedTimestampIso?: string;
    signerIp?: string;
    protocolo?: string;
    hashSha256?: string;
  },
): Promise<{
  blob: Blob;
  filename: string;
  manualSignaturePlacement: SignaturePlacement;
}> {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  const NAVY: [number, number, number] = [7, 27, 45];
  const TEAL: [number, number, number] = [10, 56, 62];
  const GOLD: [number, number, number] = [212, 152, 26];
  const TEXT: [number, number, number] = [22, 34, 48];
  const MUTED: [number, number, number] = [71, 88, 108];
  const BORDER: [number, number, number] = [212, 222, 232];
  const SOFT_BG: [number, number, number] = [243, 247, 250];
  const GREEN: [number, number, number] = [14, 122, 92];

  // Start directly with the contract type legal title (no redundant top header)
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageWidth, 2.2, 'F');
  doc.setFillColor(...TEAL);
  doc.rect(pageWidth * 0.55, 0, pageWidth * 0.45, 2.2, 'F');

  let y = 15;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 20) {
      doc.addPage();
      y = 18;
    }
  };

  // Legal title banner (set font BEFORE measuring so legalTitle & subtitle never overlap)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  const titleLines: string[] = doc.splitTextToSize(builtDoc.legalTitle, contentWidth - 12);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  const subtitleLines: string[] = builtDoc.subtitle
    ? doc.splitTextToSize(builtDoc.subtitle, contentWidth - 14)
    : [];
  const titleBoxH = Math.max(
    19,
    6 + titleLines.length * 5.1 + (subtitleLines.length > 0 ? 2.5 + subtitleLines.length * 4.2 : 0) + 4,
  );

  doc.setFillColor(...SOFT_BG);
  doc.setDrawColor(...BORDER);
  doc.roundedRect(margin, y, contentWidth, titleBoxH, 3.5, 3.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  let titleCursorY = y + 7.2;
  titleLines.forEach((line) => {
    doc.text(line, pageWidth / 2, titleCursorY, { align: 'center' });
    titleCursorY += 5.1;
  });

  if (subtitleLines.length > 0) {
    titleCursorY += 1.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(148, 108, 18);
    subtitleLines.forEach((line) => {
      doc.text(line, pageWidth / 2, titleCursorY, { align: 'center' });
      titleCursorY += 4.2;
    });
  }
  y += titleBoxH + 7;
  void GOLD;

  // Signed status stamp if signed
  if (opts?.signedBy && (opts?.signedAt || opts?.signedTimestampIso)) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const mainLine = `ASSINATURA DIGITAL CONFIRMADA POR: ${opts.signedBy.toUpperCase()} EM ${
      opts.signedAt ? formatDate(opts.signedAt) : opts.signedTimestampIso?.slice(0, 10)
    }`;
    const forensicParts: string[] = [];
    if (opts.protocolo) forensicParts.push(`Protocolo: ${opts.protocolo}`);
    if (opts.signedTimestampIso) forensicParts.push(`Timestamp UTC: ${opts.signedTimestampIso}`);
    if (opts.signerIp) forensicParts.push(`IP: ${opts.signerIp}`);
    if (opts.hashSha256) forensicParts.push(`SHA-256: ${opts.hashSha256.slice(0, 16).toUpperCase()}…`);

    const stampLines: string[] = doc.splitTextToSize(mainLine, contentWidth - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    const metaLines: string[] = forensicParts.length
      ? doc.splitTextToSize(forensicParts.join(' · '), contentWidth - 10)
      : [];
    const stampH = Math.max(
      11,
      stampLines.length * 4.3 + (metaLines.length > 0 ? metaLines.length * 3.8 + 1.5 : 0) + 5.5,
    );
    ensureSpace(stampH + 4);
    doc.setFillColor(236, 249, 244);
    doc.setDrawColor(...GREEN);
    doc.roundedRect(margin, y, contentWidth, stampH, 3, 3, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...GREEN);
    let sy = y + 5.8;
    stampLines.forEach((sl) => {
      doc.text(sl, margin + 5, sy);
      sy += 4.3;
    });
    if (metaLines.length > 0) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...TEXT);
      metaLines.forEach((ml) => {
        doc.text(ml, margin + 5, sy);
        sy += 3.8;
      });
    }
    y += stampH + 5;
  }

  // Preamble
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT);
  const preambleParagraphs = builtDoc.preamble.split('\n');
  for (const para of preambleParagraphs) {
    const lines: string[] = doc.splitTextToSize(para, contentWidth);
    ensureSpace(lines.length * 4.8 + 3);
    lines.forEach((line) => {
      doc.text(line, margin, y);
      y += 4.8;
    });
    y += 1.6;
  }
  y += 3;

  // Clauses
  for (const clause of builtDoc.clauses) {
    const heading = `${clause.numero} — ${clause.titulo}`;
    const bodyParagraphs = clause.conteudo.split('\n');
    const firstLines: string[] = doc.splitTextToSize(bodyParagraphs[0] || '', contentWidth);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    const headingLines: string[] = doc.splitTextToSize(heading, contentWidth);
    ensureSpace(headingLines.length * 4.8 + 4 + Math.min(firstLines.length, 3) * 4.8);
    doc.setTextColor(...NAVY);
    headingLines.forEach((hl) => {
      doc.text(hl, margin, y);
      y += 4.8;
    });
    y += 0.8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.3);
    doc.setTextColor(...TEXT);
    for (const bp of bodyParagraphs) {
      const wrapped: string[] = doc.splitTextToSize(bp, contentWidth);
      for (const line of wrapped) {
        ensureSpace(6);
        doc.text(line, margin, y);
        y += 4.7;
      }
      y += 1.2;
    }
    y += 3.5;
  }

  // Closing & City/Date
  const closingLines: string[] = doc.splitTextToSize(builtDoc.closing, contentWidth);
  ensureSpace(closingLines.length * 4.8 + 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.3);
  doc.setTextColor(...TEXT);
  closingLines.forEach((line) => {
    doc.text(line, margin, y);
    y += 4.8;
  });
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...NAVY);
  const dateBaselineY = y;
  doc.text(builtDoc.cityAndDate, pageWidth / 2, dateBaselineY, { align: 'center' });
  // Generous 23mm breathing room between date and signature line for borderless manual signatures
  y += 23;

  // Signature grid (2 columns — partners/titular only)
  const colW = (contentWidth - 12) / 2;
  let firstSigLineY = y;
  let firstSigPage = doc.getNumberOfPages();
  let firstSigCenterX = pageWidth / 2;

  for (let i = 0; i < builtDoc.signatures.length; i += 2) {
    ensureSpace(32);
    const pair = builtDoc.signatures.slice(i, i + 2);
    if (i === 0) {
      firstSigLineY = y;
      firstSigPage = doc.getNumberOfPages();
      firstSigCenterX = pair.length === 1 ? pageWidth / 2 : margin + colW / 2;
    }
    pair.forEach((sig, colIdx) => {
      const x = pair.length === 1 ? (pageWidth - colW) / 2 : margin + colIdx * (colW + 12);
      doc.setDrawColor(...NAVY);
      doc.setLineWidth(0.35);
      doc.line(x, y, x + colW, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...NAVY);
      doc.text(fitPdfText(doc, sig.nome, colW - 2), x + colW / 2, y + 4.8, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...MUTED);
      const subLines: string[] = doc.splitTextToSize(sig.sub, colW);
      subLines.slice(0, 2).forEach((sl, sIdx) => {
        doc.text(sl, x + colW / 2, y + 9 + sIdx * 3.8, { align: 'center' });
      });
    });
    y += 28;
  }

  // Page footers (applies customized default system footer across all pages)
  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `Contrato nº ${builtDoc.numeroContrato} · ${builtDoc.meta.shortLabel}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const slug = slugifyFilename(builtDoc.subtitle || 'contrato');
  const filename = `Contrato-${builtDoc.numeroContrato}-${slug || 'Empresa'}.pdf`;
  const manualSignaturePlacement = {
    page: firstSigPage,
    xPercent: Number((((firstSigCenterX - Math.min(34, colW * 0.42)) / pageWidth) * 100).toFixed(2)),
    yPercent: Number((((Math.max(firstSigLineY - 19, dateBaselineY + 2.5)) / pageHeight) * 100).toFixed(2)),
    widthPercent: Number((((Math.min(68, colW * 0.84)) / pageWidth) * 100).toFixed(2)),
    heightPercent: Number(((17.5 / pageHeight) * 100).toFixed(2)),
  };
  return { blob: doc.output('blob'), filename, manualSignaturePlacement };
}

export function generateContractDocBlob(
  builtDoc: BuiltContractDocument,
  _accountant: ResolvedDocumentAccountant,
  _provider: ProviderConfig,
): { blob: Blob; filename: string } {
  return generateContractDocHtmlBlob(builtDoc);
}

function generateContractDocHtmlBlob(
  builtDoc: BuiltContractDocument,
): { blob: Blob; filename: string } {
  const esc = (s: string) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>${esc(builtDoc.legalTitle)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #0b1f40; margin: 36px; line-height: 1.5; font-size: 11pt; }
  h1 { font-size: 12.5pt; text-align: center; background: #f4f6fa; padding: 12px; border: 1px solid #d8dee9; border-bottom: 2px solid #d4a437; }
  h2 { font-size: 10.5pt; color: #0b1f40; margin-top: 16px; margin-bottom: 4px; }
  p { margin: 6px 0; text-align: justify; white-space: pre-line; }
  .date { text-align: center; font-weight: bold; margin: 24px 0; }
  .sig-grid { width: 100%; border-collapse: collapse; margin-top: 28px; }
  .sig-grid td { width: 50%; padding: 20px 14px 8px; text-align: center; vertical-align: top; }
  .sig-line { border-top: 1px solid #0b1f40; padding-top: 6px; font-weight: bold; font-size: 9.5pt; }
  .sig-sub { font-size: 8.5pt; color: #4b5a73; }
</style>
</head>
<body>
  <h1>${esc(builtDoc.legalTitle)}<br /><small>${esc(builtDoc.subtitle)}</small></h1>
  <p>${esc(builtDoc.preamble)}</p>
  ${builtDoc.clauses
    .map(
      (c) => `<h2>${esc(c.numero)} — ${esc(c.titulo)}</h2><p>${esc(c.conteudo)}</p>`,
    )
    .join('\n')}
  <p>${esc(builtDoc.closing)}</p>
  <div class="date">${esc(builtDoc.cityAndDate)}</div>
  <table class="sig-grid">
    ${builtDoc.signatures
      .reduce<string[]>((rows, sig, idx) => {
        if (idx % 2 === 0) {
          const next = builtDoc.signatures[idx + 1];
          rows.push(`<tr>
            <td><div class="sig-line">${esc(sig.nome)}</div><div class="sig-sub">${esc(sig.sub)}</div></td>
            <td>${next ? `<div class="sig-line">${esc(next.nome)}</div><div class="sig-sub">${esc(next.sub)}</div>` : ''}</td>
          </tr>`);
        }
        return rows;
      }, [])
      .join('\n')}
  </table>
</body>
</html>`;

  const slug = slugifyFilename(builtDoc.subtitle || 'contrato');
  const filename = `Contrato-${builtDoc.numeroContrato}-${slug || 'Empresa'}.doc`;
  return {
    blob: new Blob(['\uFEFF', html], { type: 'application/msword;charset=utf-8' }),
    filename,
  };
}
