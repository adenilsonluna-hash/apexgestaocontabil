import { jsPDF } from 'jspdf';
import { DigitalSignatureAuditRecord, ProviderConfig } from '../types/apex';
import { loadImageAsPngForPdf, resolveOfficeDocumentBrand } from './brandMedia';
import { formatSignatureTimestampBr } from './digitalSignature';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import {
  computeContainedLogoRect,
  computeSafeHeaderColumns,
  fitPdfText,
  fitPdfTextWithShrink,
  wrapPdfTextToBox,
} from './pdfLayout';

export interface GenerateSignatureAuditPdfParams {
  provider: ProviderConfig;
  contractRef: string;
  contractTitle: string;
  clientName: string;
  clientDoc?: string;
  record: DigitalSignatureAuditRecord;
}

const slugify = (raw: string) =>
  raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

/**
 * Generates a formal "Certificado de Auditoria de Assinatura Digital" PDF containing
 * signer identification, exact ISO/UTC and local pt-BR timestamp, signer IP address,
 * device User-Agent, SHA-256 integrity hash, and chronological event trail.
 */
export async function generateDigitalSignatureAuditPdf(
  params: GenerateSignatureAuditPdfParams,
): Promise<{ blob: Blob; filename: string }> {
  const { provider, contractRef, contractTitle, clientName, clientDoc, record } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = 210;
  const margin = 15;
  const contentW = pageW - margin * 2;

  const NAVY: [number, number, number] = [7, 27, 45];
  const TEAL: [number, number, number] = [10, 68, 72];
  const EMERALD: [number, number, number] = [14, 122, 79];
  const GOLD: [number, number, number] = [201, 149, 26];
  const TEXT: [number, number, number] = [20, 32, 46];
  const MUTED: [number, number, number] = [75, 90, 115];
  const BORDER: [number, number, number] = [210, 222, 232];
  const SOFT_BG: [number, number, number] = [244, 248, 250];
  const GREEN_BG: [number, number, number] = [235, 249, 243];

  const officeBrand = resolveOfficeDocumentBrand(provider);
  const logoPng = officeBrand.logoUrl
    ? await loadImageAsPngForPdf(officeBrand.logoUrl)
    : null;

  // Top Header Band (Obsidian-Navy to Deep Emerald)
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 34, 'F');
  doc.setFillColor(...TEAL);
  doc.rect(pageW * 0.52, 0, pageW * 0.48, 34, 'F');
  doc.setFillColor(...GOLD);
  doc.rect(0, 34, pageW, 1.4, 'F');

  const cols = computeSafeHeaderColumns(pageW, margin, 0.4, 8);
  let brandTextX = cols.leftX;
  let brandTextW = cols.leftMaxW;

  if (logoPng) {
    const boxW = 20;
    const boxH = 18;
    const logoBoxY = 8;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(cols.leftX, logoBoxY, boxW, boxH, 2.5, 2.5, 'F');
    const fitted = computeContainedLogoRect(
      logoPng.w,
      logoPng.h,
      cols.leftX + 1.5,
      logoBoxY + 1.5,
      boxW - 3,
      boxH - 3,
    );
    doc.addImage(logoPng.d, 'PNG', fitted.x, fitted.y, fitted.w, fitted.h);
    brandTextX = cols.leftX + boxW + 4;
    brandTextW = Math.max(30, cols.leftMaxW - boxW - 4);
  }

  doc.setFont('helvetica', 'bold');
  const brandTitle = fitPdfTextWithShrink(doc, officeBrand.title.toUpperCase(), brandTextW, 11, 8.5);
  doc.setFontSize(brandTitle.fontSize);
  doc.setTextColor(255, 255, 255);
  doc.text(brandTitle.text, brandTextX, 14.5);

  doc.setFont('helvetica', 'bold');
  const sloganFitted = fitPdfTextWithShrink(doc, officeBrand.slogan, brandTextW, 8.2, 6.8);
  doc.setFontSize(sloganFitted.fontSize);
  doc.setTextColor(238, 200, 96);
  doc.text(sloganFitted.text, brandTextX, 20.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(210, 224, 236);
  doc.text(
    fitPdfText(doc, `${provider.contato || ''} · ${provider.email || ''}`.replace(/^\s*·\s*|\s*·\s*$/g, ''), brandTextW),
    brandTextX,
    26.2,
  );

  // Right Header Meta Block
  doc.setFont('helvetica', 'bold');
  const docHeading = fitPdfTextWithShrink(doc, 'AUDITORIA DE ASSINATURA DIGITAL', cols.rightMaxW, 9.6, 7.6);
  doc.setFontSize(docHeading.fontSize);
  doc.setTextColor(255, 255, 255);
  doc.text(docHeading.text, cols.rightX, 13.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(126, 235, 188);
  doc.text(`Protocolo: ${record.protocolo}`, cols.rightX, 20, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(210, 224, 236);
  doc.text(`Verificação: ${record.token}`, cols.rightX, 25.5, { align: 'right' });

  let y = 42;

  // Certified Status Banner
  doc.setFillColor(...GREEN_BG);
  doc.setDrawColor(...EMERALD);
  doc.setLineWidth(0.4);
  doc.roundedRect(margin, y, contentW, 18, 3.5, 3.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...EMERALD);
  doc.text('ASSINATURA DIGITAL CONCLUÍDA E AUDITADA', margin + 5, y + 6.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.1);
  doc.setTextColor(...TEXT);
  doc.text(
    fitPdfText(
      doc,
      `Assinado eletronicamente por ${record.signatarioNome} em ${formatSignatureTimestampBr(record.assinadoEmIso)} · IP ${record.signatarioIp || '—'}`,
      contentW - 10,
    ),
    margin + 5,
    y + 13.2,
  );
  y += 24;

  // Section 1: Contract & Client Identification
  const drawCard = (
    title: string,
    rows: Array<{ label: string; value: string; mono?: boolean }>,
  ) => {
    const headerH = 8.2;
    const rowH = 7.4;
    const boxH = headerH + rows.length * rowH + 3.5;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, boxH, 3, 3, 'FD');

    doc.setFillColor(...SOFT_BG);
    doc.roundedRect(margin, y, contentW, headerH, 3, 3, 'F');
    doc.setDrawColor(...BORDER);
    doc.line(margin, y + headerH, margin + contentW, y + headerH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...NAVY);
    doc.text(title, margin + 4.5, y + 5.6);

    let ry = y + headerH + 5.6;
    const labelW = 48;
    const valX = margin + labelW + 4;
    const valW = contentW - labelW - 9;

    for (const row of rows) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(fitPdfText(doc, row.label, labelW), margin + 4.5, ry);

      doc.setFont(row.mono ? 'courier' : 'helvetica', 'normal');
      doc.setFontSize(row.mono ? 7.8 : 8.2);
      doc.setTextColor(...TEXT);
      doc.text(fitPdfText(doc, row.value || '—', valW), valX, ry);
      ry += rowH;
    }

    y += boxH + 5.5;
  };

  drawCard('1. IDENTIFICAÇÃO DO CONTRATO E CLIENTE VINCULADO', [
    { label: 'Referência do contrato:', value: contractRef, mono: true },
    { label: 'Objeto / Título:', value: contractTitle },
    { label: 'Cliente / Empresa:', value: clientName },
    { label: 'CNPJ / CPF do cliente:', value: clientDoc || 'Não informado', mono: true },
    { label: 'Solicitado por:', value: `${record.solicitadoPor} em ${formatSignatureTimestampBr(record.solicitadoEmIso)}` },
  ]);

  drawCard('2. EVIDÊNCIAS TÉCNICAS DO SIGNATÁRIO (TRILHA FORENSE)', [
    { label: 'Signatário:', value: record.signatarioNome },
    { label: 'CPF / CNPJ signatário:', value: record.signatarioDoc || 'Não informado', mono: true },
    { label: 'E-mail do signatário:', value: record.signatarioEmail || 'Não informado' },
    { label: 'Timestamp (Horário Local):', value: formatSignatureTimestampBr(record.assinadoEmIso), mono: true },
    { label: 'Timestamp (ISO-8601 UTC):', value: record.assinadoEmIso || '—', mono: true },
    { label: 'Endereço IP registrado:', value: record.signatarioIp || '—', mono: true },
    { label: 'Dispositivo / Navegador:', value: record.userAgent || 'Navegador web' },
  ]);

  // Section 3: Cryptographic Hash & Integrity Box
  const hashBoxH = 26;
  doc.setFillColor(246, 249, 252);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentW, hashBoxH, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(...NAVY);
  doc.text('3. INTEGRIDADE CRIPTOGRÁFICA (SHA-256)', margin + 4.5, y + 6.2);

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...TEAL);
  doc.text(record.hashSha256 || '—', margin + 4.5, y + 12.6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  const hashHint = wrapPdfTextToBox(
    doc,
    `Código de verificação: ${record.token} · Protocolo: ${record.protocolo}. Qualquer alteração nos metadados do signatário, timestamp ou endereço IP invalida o hash acima.`,
    contentW - 9,
    2,
  );
  hashHint.forEach((line, idx) => {
    doc.text(line, margin + 4.5, y + 18 + idx * 3.8);
  });
  y += hashBoxH + 5.5;

  // Section 4: Chronological Audit Timeline
  const events = [
    {
      step: '01',
      title: 'Solicitação de assinatura digital emitida',
      detail: `${formatSignatureTimestampBr(record.solicitadoEmIso)} · Solicitado por ${record.solicitadoPor} para ${record.signatarioNome}${record.signatarioEmail ? ` (${record.signatarioEmail})` : ''}.`,
    },
    {
      step: '02',
      title: 'Aceite eletrônico e captura de evidências (IP + Timestamp)',
      detail: `${formatSignatureTimestampBr(record.assinadoEmIso)} · IP ${record.signatarioIp || '—'} · Declaração de concordância aceita expressamente pelo signatário.`,
    },
    {
      step: '03',
      title: 'Documento de auditoria vinculado ao dossiê do cliente',
      detail: `Arquivo arquivado em Documentos do cliente "${clientName}" sob protocolo ${record.protocolo}.`,
    },
  ];

  const timelineH = 10 + events.length * 13.5 + 3;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, contentW, timelineH, 3, 3, 'FD');

  doc.setFillColor(...SOFT_BG);
  doc.roundedRect(margin, y, contentW, 8.2, 3, 3, 'F');
  doc.line(margin, y + 8.2, margin + contentW, y + 8.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(...NAVY);
  doc.text('4. LINHA DO TEMPO DA AUDITORIA', margin + 4.5, y + 5.6);

  let ty = y + 13.5;
  for (const ev of events) {
    doc.setFillColor(...EMERALD);
    doc.roundedRect(margin + 4.5, ty - 3.6, 7.2, 5.2, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text(ev.step, margin + 8.1, ty, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.1);
    doc.setTextColor(...TEXT);
    doc.text(fitPdfText(doc, ev.title, contentW - 19), margin + 14, ty);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...MUTED);
    doc.text(fitPdfText(doc, ev.detail, contentW - 19), margin + 14, ty + 4.4);
    ty += 13.5;
  }
  y += timelineH + 5;

  // Legal Basis Note
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...MUTED);
  const legalLines = wrapPdfTextToBox(
    doc,
    'Validade jurídica: Este termo registra evidências eletrônicas de autoria, integridade, data/hora (timestamp) e endereço IP do signatário, em conformidade com o art. 10, § 2º da Medida Provisória nº 2.200-2/2001 e a Lei nº 14.063/2020.',
    contentW,
    3,
  );
  legalLines.forEach((line, idx) => {
    doc.text(line, margin, y + idx * 3.8);
  });

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    pageLabel: 'Página',
    fallbackLeft: `Auditoria de Assinatura Digital · ${record.protocolo} · ${contractRef}`,
    borderColor: BORDER,
    textColor: MUTED,
  });

  const filename = `Auditoria-Assinatura-${record.protocolo}-${slugify(clientName) || 'Cliente'}.pdf`;
  return { blob: doc.output('blob'), filename };
}
