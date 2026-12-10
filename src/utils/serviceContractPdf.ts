import { jsPDF } from 'jspdf';
import { Client, Contract, ProviderConfig } from '../types/apex';
import {
  extractOfficeCityForForo,
  formatIsoDateExtendedPtBr,
  parseContractTextToStandardizedDocument,
  StandardizedContractDocument,
} from './accountingContractLegalModel';
import {
  buildAccountingServiceContractSignatures,
  buildStructuredAccountingServiceContract,
  CONTRACT_STATUS_META,
  ResolvedContractPlanDisplay,
} from './clientContractsEngine';
import { formatDate, todayIso } from './format';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import { fitPdfText } from './pdfLayout';

const slugifyFilename = (raw: string) =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);

const escapeHtml = (raw: string) =>
  String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Resolves a client's service contract into the exact StandardizedContractDocument structure
 * used by Central de Soluções (whether freshly generated or parsed from saved/edited text).
 */
export function resolveContractStructuredDocument(
  contract: Contract,
  client: Client,
  planDisplay: ResolvedContractPlanDisplay,
  provider: ProviderConfig,
): StandardizedContractDocument {
  const today = todayIso();
  const dataContratacao = contract.dataContratacao || contract.criadoEm || today;
  const inicioVigencia = contract.inicioVigencia || contract.criadoEm || today;
  const contractCode = contract.codigo || 'CTR-0001';

  const freshDoc = buildStructuredAccountingServiceContract({
    contractCode,
    client,
    planDisplay: {
      planNome: planDisplay.planNome,
      planDesc: planDisplay.planDesc,
      beneficios: planDisplay.beneficios,
      periodicidade: planDisplay.periodicidade,
      reajusteIndice: planDisplay.reajusteIndice,
      faixaLabel: planDisplay.faixaLabel,
    },
    provider,
    valorMensal: contract.valor,
    diaVencimento: contract.dia,
    formaPagamento: contract.formaPagamento,
    dataContratacao,
    inicioVigencia,
    prazoMeses: contract.prazoMeses,
    fimVigencia: contract.fim,
    observacoes: contract.observacoes,
  });

  if (contract.textoContrato && contract.textoContrato.trim()) {
    const officeCity = extractOfficeCityForForo(provider.cidade, provider.endereco);
    const cityLabel =
      officeCity === 'sede da CONTRATADA' ? 'Local da sede da CONTRATADA' : officeCity;
    const fallbackCityAndDate = `${cityLabel}, ${formatIsoDateExtendedPtBr(dataContratacao)}.`;
    const fallbackSignatures = buildAccountingServiceContractSignatures(client, provider);

    return parseContractTextToStandardizedDocument({
      texto: contract.textoContrato,
      titulo: contract.tituloContrato,
      numeroContrato: contractCode,
      subtitle: freshDoc.subtitle,
      fallbackCityAndDate,
      fallbackSignatures,
    });
  }

  return freshDoc;
}

export function resolveContractPrintableText(
  contract: Contract,
  client: Client,
  planDisplay: ResolvedContractPlanDisplay,
  provider: ProviderConfig,
): { titulo: string; texto: string } {
  const structured = resolveContractStructuredDocument(contract, client, planDisplay, provider);
  return {
    titulo:
      contract.tituloContrato?.trim() || `${structured.legalTitle} — ${structured.numeroContrato}`,
    texto: structured.fullText,
  };
}

/**
 * Generates an executive A4 PDF for a client's accounting service contract using the
 * exact same visual formatting, typography, color palette, title box, 23mm signature spacing,
 * signature grid, and footer as Central de Soluções (`contractGeneratorPdf.ts`).
 */
export async function generateServiceContractPdf(params: {
  contract: Contract;
  client: Client;
  planDisplay: ResolvedContractPlanDisplay;
  provider: ProviderConfig;
  effectiveStatus: keyof typeof CONTRACT_STATUS_META;
}): Promise<{ blob: Blob; filename: string }> {
  const { contract, client, planDisplay, provider } = params;
  const builtDoc = resolveContractStructuredDocument(contract, client, planDisplay, provider);

  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Exact palette from Central de Soluções (contractGeneratorPdf.ts)
  const NAVY: [number, number, number] = [7, 27, 45];
  const TEAL: [number, number, number] = [10, 56, 62];
  const TEXT: [number, number, number] = [22, 34, 48];
  const MUTED: [number, number, number] = [71, 88, 108];
  const BORDER: [number, number, number] = [212, 222, 232];
  const SOFT_BG: [number, number, number] = [243, 247, 250];
  const GREEN: [number, number, number] = [14, 122, 92];

  // Top dual-tone accent bar (2.2mm — exact Central de Soluções match)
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

  // Legal title banner (exact Central de Soluções match)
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

  // Digital signature forensic stamp if signed (exact Central de Soluções match)
  const sig = contract.assinaturaDigital;
  if (sig?.status === 'assinado') {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const mainLine = `ASSINATURA DIGITAL CONFIRMADA POR: ${(sig.signatarioNome || client.nome).toUpperCase()} EM ${
      sig.assinadoEmIso ? formatDate(sig.assinadoEmIso.slice(0, 10)) : '—'
    }`;
    const forensicParts: string[] = [];
    if (sig.protocolo) forensicParts.push(`Protocolo: ${sig.protocolo}`);
    if (sig.assinadoEmIso) forensicParts.push(`Timestamp UTC: ${sig.assinadoEmIso}`);
    if (sig.signatarioIp) forensicParts.push(`IP: ${sig.signatarioIp}`);
    if (sig.hashSha256) forensicParts.push(`SHA-256: ${sig.hashSha256.slice(0, 16).toUpperCase()}…`);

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
  if (builtDoc.preamble) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...TEXT);
    const preambleParagraphs = builtDoc.preamble.split('\n');
    for (const para of preambleParagraphs) {
      if (!para.trim()) continue;
      const lines: string[] = doc.splitTextToSize(para, contentWidth);
      ensureSpace(lines.length * 4.8 + 3);
      lines.forEach((line) => {
        doc.text(line, margin, y);
        y += 4.8;
      });
      y += 1.6;
    }
    y += 3;
  }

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
      if (!bp.trim()) {
        y += 1.8;
        continue;
      }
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
  doc.text(builtDoc.cityAndDate, pageWidth / 2, y, { align: 'center' });
  // Generous 23mm breathing room between date and signature line (exact Central de Soluções match)
  y += 23;

  // Signature grid (2 columns — CONTRATADA and CONTRATANTE)
  const colW = (contentWidth - 12) / 2;
  for (let i = 0; i < builtDoc.signatures.length; i += 2) {
    ensureSpace(32);
    const pair = builtDoc.signatures.slice(i, i + 2);
    pair.forEach((sigItem, colIdx) => {
      const x = pair.length === 1 ? (pageWidth - colW) / 2 : margin + colIdx * (colW + 12);
      doc.setDrawColor(...NAVY);
      doc.setLineWidth(0.35);
      doc.line(x, y, x + colW, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...NAVY);
      doc.text(fitPdfText(doc, sigItem.nome, colW - 2), x + colW / 2, y + 4.8, {
        align: 'center',
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...MUTED);
      const subLines: string[] = doc.splitTextToSize(sigItem.sub, colW);
      subLines.slice(0, 2).forEach((sl, sIdx) => {
        doc.text(sl, x + colW / 2, y + 9 + sIdx * 3.8, { align: 'center' });
      });
    });
    y += 28;
  }

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `Contrato nº ${builtDoc.numeroContrato} · Prestação de Serviços Contábeis`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const blob = doc.output('blob');
  const safeCode = slugifyFilename(contract.codigo || 'contrato');
  const safeClient = slugifyFilename(client.nome || 'cliente');
  const filename = `Contrato-${safeCode}-${safeClient}.pdf`;

  return { blob, filename };
}

/**
 * Generates an editable Word (.doc) file matching the exact Central de Soluções DOC export format.
 */
export function generateServiceContractDocBlob(params: {
  contract: Contract;
  client: Client;
  planDisplay: ResolvedContractPlanDisplay;
  provider: ProviderConfig;
}): { blob: Blob; filename: string } {
  const { contract, client, planDisplay, provider } = params;
  const builtDoc = resolveContractStructuredDocument(contract, client, planDisplay, provider);

  const html = buildStandardizedContractHtml(builtDoc, contract.assinaturaDigital);
  const safeCode = slugifyFilename(contract.codigo || 'contrato');
  const safeClient = slugifyFilename(client.nome || 'cliente');
  const filename = `Contrato-${safeCode}-${safeClient}.doc`;

  return {
    blob: new Blob(['\uFEFF', html], { type: 'application/msword;charset=utf-8' }),
    filename,
  };
}

function buildStandardizedContractHtml(
  builtDoc: StandardizedContractDocument,
  sig?: Contract['assinaturaDigital'],
): string {
  const sigBanner =
    sig?.status === 'assinado'
      ? `<div class="signed-banner">
          <strong>ASSINATURA DIGITAL CONFIRMADA POR: ${escapeHtml((sig.signatarioNome || '').toUpperCase())} EM ${escapeHtml(
            sig.assinadoEmIso ? formatDate(sig.assinadoEmIso.slice(0, 10)) : '—',
          )}</strong>
          <div class="signed-meta">
            ${sig.protocolo ? `Protocolo: ${escapeHtml(sig.protocolo)}` : ''}
            ${sig.assinadoEmIso ? ` · Timestamp UTC: ${escapeHtml(sig.assinadoEmIso)}` : ''}
            ${sig.signatarioIp ? ` · IP: ${escapeHtml(sig.signatarioIp)}` : ''}
            ${sig.hashSha256 ? ` · SHA-256: ${escapeHtml(sig.hashSha256.slice(0, 16).toUpperCase())}…` : ''}
          </div>
        </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(builtDoc.legalTitle)} — ${escapeHtml(builtDoc.numeroContrato)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0b1f40; margin: 28px; line-height: 1.55; font-size: 10.5pt; }
  h1 { font-size: 12pt; text-align: center; background: #f4f6fa; padding: 12px 14px; border: 1px solid #d8dee9; border-bottom: 2px solid #d4a437; border-radius: 6px; margin: 0 0 16px 0; color: #0b1f40; }
  h1 small { display: block; margin-top: 4px; font-size: 9pt; color: #8c6a12; font-weight: bold; }
  .signed-banner { background: #ecf9f4; border: 1px solid #0e7a5c; border-radius: 6px; padding: 8px 12px; margin-bottom: 14px; font-size: 8.5pt; color: #0e7a5c; }
  .signed-meta { font-family: monospace; font-size: 7.8pt; color: #162230; margin-top: 3px; }
  h2 { font-size: 10pt; color: #0b1f40; margin-top: 15px; margin-bottom: 4px; page-break-after: avoid; }
  p { margin: 6px 0; text-align: justify; white-space: pre-line; color: #162230; }
  .date { text-align: center; font-weight: bold; margin: 22px 0 38px 0; color: #0b1f40; }
  .sig-grid { width: 100%; border-collapse: collapse; margin-top: 12px; page-break-inside: avoid; }
  .sig-grid td { width: 50%; padding: 26px 14px 10px; text-align: center; vertical-align: top; }
  .sig-line { border-top: 1px solid #0b1f40; padding-top: 6px; font-weight: bold; font-size: 9pt; color: #0b1f40; }
  .sig-sub { font-size: 8pt; color: #4b5a73; margin-top: 2px; }
</style>
</head>
<body>
  <h1>${escapeHtml(builtDoc.legalTitle)}<small>${escapeHtml(builtDoc.subtitle)}</small></h1>
  ${sigBanner}
  <p>${escapeHtml(builtDoc.preamble)}</p>
  ${builtDoc.clauses
    .map(
      (c) => `<h2>${escapeHtml(c.numero)} — ${escapeHtml(c.titulo)}</h2><p>${escapeHtml(c.conteudo)}</p>`,
    )
    .join('\n')}
  <p>${escapeHtml(builtDoc.closing)}</p>
  <div class="date">${escapeHtml(builtDoc.cityAndDate)}</div>
  <table class="sig-grid">
    ${builtDoc.signatures
      .reduce<string[]>((rows, sigItem, idx) => {
        if (idx % 2 === 0) {
          const next = builtDoc.signatures[idx + 1];
          rows.push(`<tr>
            <td><div class="sig-line">${escapeHtml(sigItem.nome)}</div><div class="sig-sub">${escapeHtml(sigItem.sub)}</div></td>
            <td>${next ? `<div class="sig-line">${escapeHtml(next.nome)}</div><div class="sig-sub">${escapeHtml(next.sub)}</div>` : ''}</td>
          </tr>`);
        }
        return rows;
      }, [])
      .join('\n')}
  </table>
</body>
</html>`;
}

/**
 * Prints the formatted accounting service contract using the exact Central de Soluções layout
 * via a hidden iframe (safe in sandboxed iframes without triggering `window.open`).
 */
export function printServiceContractDocument(params: {
  contract: Contract;
  client: Client;
  planDisplay: ResolvedContractPlanDisplay;
  provider: ProviderConfig;
  effectiveStatus: keyof typeof CONTRACT_STATUS_META;
}): boolean {
  const { contract, client, planDisplay, provider } = params;
  const builtDoc = resolveContractStructuredDocument(contract, client, planDisplay, provider);
  const html = buildStandardizedContractHtml(builtDoc, contract.assinaturaDigital);

  try {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (!frameDoc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      return false;
    }

    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 150);
    return true;
  } catch {
    return false;
  }
}
