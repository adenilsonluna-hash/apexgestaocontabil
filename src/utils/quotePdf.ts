import { jsPDF } from 'jspdf';
import { APEX_LOGO_DARK } from '../assets/apexLogos';
import {
  Client,
  ClientIssuedReceipt,
  CommercialQuote,
  LedgerEntry,
  ProviderConfig,
  SignaturePlacement,
} from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { formatStructuredAddress } from './address';
import {
  formatSloganText,
  loadImageAsPngForPdf,
  resolveDocumentSlogan,
  resolveOfficeDocumentBrand,
} from './brandMedia';
import { buildCenteredSignaturePlacementFromMm } from './documentSignaturePipeline';
import { getPixKeyTypeLabel, isPixPaymentMethod } from './documentTemplates';
import { brl, dateExtended, formatDate } from './format';
import { resolvePdfFooterLines } from './pdfFooter';
import {
  computeContainedLogoRect,
  fitPdfText,
  fitPdfTextWithShrink,
  wrapPdfTextToBox,
} from './pdfLayout';
import {
  GeneratedReceiptPdfResult,
  generateReceiptPdf,
  ReceiptThemeVariant,
} from './pdfReceipt';
import {
  normalizeCommercialDocumentModelId,
  resolveCommercialDocumentModel,
  RGB,
} from './receiptModels';

export type QuotePdfThemeVariant = ReceiptThemeVariant;

const money = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

const normalizeCmp = (v?: string): string =>
  String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

function drawPixDiamondMark(
  doc: jsPDF,
  cx: number,
  cy: number,
  size: number,
  color: RGB,
): void {
  const r = size * 0.42;
  const drawDiamond = (dx: number, dy: number, half: number) => {
    doc.setFillColor(...color);
    doc.lines(
      [
        [half, -half],
        [half, half],
        [-half, half],
        [-half, -half],
      ],
      dx - half,
      dy,
      [1, 1],
      'F',
      true,
    );
  };
  drawDiamond(cx, cy - r * 1.05, r * 0.62);
  drawDiamond(cx, cy + r * 1.05, r * 0.62);
  drawDiamond(cx - r * 1.05, cy, r * 0.62);
  drawDiamond(cx + r * 1.05, cy, r * 0.62);
}

export const buildClientAsProviderConfig = (
  client: Client,
  fallbackProvider: ProviderConfig,
): ProviderConfig => ({
  nome: client.nome,
  contador: client.nome,
  cpf: client.doc || '',
  cidade: client.enderecoDetalhado?.cidade || fallbackProvider.cidade || '',
  contato: client.tel || '',
  email: client.email || '',
  endereco:
    client.end ||
    (client.enderecoDetalhado ? formatStructuredAddress(client.enderecoDetalhado) : ''),
  enderecoDetalhado: client.enderecoDetalhado,
  pixTipo: client.pixTipo || '',
  pixChave: client.pixChave || '',
  pixNome: client.pixNome || client.nome,
  pixChaves: client.pixChaves,
  meiosPagamento: client.meiosPagamento,
  brand: client.brand,
  pdfFooter: fallbackProvider.pdfFooter,
});

export async function generateClientIssuedReceiptPdf(
  receipt: ClientIssuedReceipt,
  issuerClient: Client,
  fallbackProvider: ProviderConfig,
  variant: ReceiptThemeVariant = 'padrao',
  customAccentHex?: string,
): Promise<GeneratedReceiptPdfResult> {
  const payerEnd =
    receipt.pagadorEnd ||
    (receipt.pagadorEnderecoDetalhado
      ? formatStructuredAddress(receipt.pagadorEnderecoDetalhado)
      : undefined);

  const pseudoEntry: LedgerEntry = {
    id: receipt.id,
    tipo: 'r',
    desc: receipt.descricao,
    valor: receipt.valor,
    venc: receipt.data,
    pago: receipt.data,
    forma: receipt.forma,
    pixTipo: receipt.pixTipo,
    pixChave: receipt.pixChave,
    documentoRef: receipt.documentoRef,
    competencia: receipt.competencia,
    rnum: receipt.numero,
    robs: receipt.observacoes,
    avulsoPagador: {
      nome: receipt.pagadorNome,
      doc: receipt.pagadorDoc,
      tel: receipt.pagadorTel,
      email: receipt.pagadorEmail,
      end: payerEnd,
      enderecoDetalhado: receipt.pagadorEnderecoDetalhado,
    },
  };

  const clientProvider = buildClientAsProviderConfig(issuerClient, fallbackProvider);
  const clientAccountant: ResolvedDocumentAccountant = {
    id: issuerClient.id,
    nome: issuerClient.assinaturaManualNome || issuerClient.nome,
    cpf: issuerClient.doc || '',
    crc: '',
    cargo: 'Responsável pela emissão',
    email: issuerClient.email || '',
    telefone: issuerClient.tel || '',
  };

  return generateReceiptPdf(
    pseudoEntry,
    undefined,
    clientProvider,
    receipt.numero,
    {
      amount: receipt.valor,
      date: receipt.data,
      forma: receipt.forma,
      pixTipo: receipt.pixTipo,
      pixChave: receipt.pixChave,
      notes: receipt.observacoes,
      variant,
      customAccentHex: customAccentHex ?? fallbackProvider.receiptAccentColor,
      avulsoPayer: pseudoEntry.avulsoPagador,
    },
    clientAccountant,
  );
}

export async function generateCommercialQuotePdf(
  quote: CommercialQuote,
  provider: ProviderConfig,
  opts?: {
    issuerClient?: Client;
    accountant?: ResolvedDocumentAccountant;
    variant?: QuotePdfThemeVariant;
    customAccentHex?: string;
  },
): Promise<{
  blob: Blob;
  filename: string;
  manualSignaturePlacement: SignaturePlacement;
  signatureGapMm: number;
  backgroundRgb: RGB;
}> {
  const modelId = normalizeCommercialDocumentModelId(
    opts?.variant,
    normalizeCommercialDocumentModelId(provider.receiptModel ?? provider.pdfTheme, 'padrao'),
  );
  const model = resolveCommercialDocumentModel(
    modelId,
    'padrao',
    opts?.customAccentHex ?? provider.receiptAccentColor,
  );
  const WHITE: RGB = [255, 255, 255];

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 210
  const pageH = doc.internal.pageSize.getHeight(); // 297
  const margin = 14;
  const contentW = pageW - margin * 2; // 182
  const r = model.radiusMm;

  const issuerClient = opts?.issuerClient;
  const emitterName = issuerClient
    ? issuerClient.nome
    : provider.nome || 'APEX Inteligência Empresarial';
  const emitterDoc = issuerClient ? issuerClient.doc : opts?.accountant?.cpf || provider.cpf;
  const emitterDocDigits = String(emitterDoc || '').replace(/\D/g, '');
  const emitterDocLabel = emitterDocDigits.length > 11 ? 'CNPJ' : 'CPF';
  const emitterPhone = issuerClient
    ? issuerClient.tel
    : opts?.accountant?.telefone || provider.contato;
  const emitterEmail = issuerClient
    ? issuerClient.email
    : opts?.accountant?.email || provider.email;
  const emitterAddr = issuerClient
    ? issuerClient.end ||
      (issuerClient.enderecoDetalhado
        ? formatStructuredAddress(issuerClient.enderecoDetalhado)
        : '')
    : provider.endereco ||
      (provider.enderecoDetalhado ? formatStructuredAddress(provider.enderecoDetalhado) : '');
  const emitterCity =
    (issuerClient ? issuerClient.enderecoDetalhado?.cidade : provider.cidade) || 'Brasil';
  const emitterSlogan = issuerClient
    ? resolveDocumentSlogan(
        formatSloganText(issuerClient.brand?.slogan, issuerClient.brand?.sloganCase),
      )
    : resolveOfficeDocumentBrand(provider).slogan;

  const responsibleName = issuerClient
    ? issuerClient.assinaturaManualNome || issuerClient.nome
    : (opts?.accountant?.nome || provider.contador || emitterName).trim();
  const responsibleRole = issuerClient
    ? 'Responsável comercial'
    : opts?.accountant?.crc
      ? `${opts.accountant.cargo || 'Contador Responsável'} · ${opts.accountant.crc}`
      : opts?.accountant?.cargo || 'Responsável Técnico';

  // =========================================================================
  // 1. HEADER — Crisp white broadsheet with model-specific architectural framing
  // =========================================================================
  const headerH = 46;
  const headerSplitX = 104;

  doc.setFillColor(...model.pageBg);
  doc.rect(0, 0, pageW, pageH, 'F');

  if (model.headerStyle === 'clean_band') {
    doc.setFillColor(...model.primary);
    doc.rect(0, 0, pageW, 1.8, 'F');
    doc.setFillColor(...model.accent);
    doc.rect(pageW - 60, 0, 60, 1.8, 'F');
  } else if (model.headerStyle === 'double_rule') {
    doc.setDrawColor(...model.primary);
    doc.setLineWidth(0.8);
    doc.line(margin, 3.0, pageW - margin, 3.0);
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.35);
    doc.line(margin, 4.2, pageW - margin, 4.2);
  } else if (model.headerStyle === 'vibrant_ribbon') {
    doc.setFillColor(...model.softSurface);
    doc.rect(0, 0, pageW, headerH, 'F');
    doc.setFillColor(...model.primary);
    doc.rect(0, 0, pageW, 2.4, 'F');
    doc.setFillColor(...model.accent);
    doc.rect(0, 2.4, pageW, 0.75, 'F');
  } else if (model.headerStyle === 'executive_gold') {
    doc.setFillColor(...model.primary);
    doc.rect(0, 0, pageW, 2.4, 'F');
    doc.setFillColor(...model.accent);
    doc.rect(0, 2.4, pageW, 0.75, 'F');
  }

  // Subtle vertical hairline between brand lockup and quote meta
  doc.setDrawColor(...model.border);
  doc.setLineWidth(0.26);
  doc.line(headerSplitX, 7.5, headerSplitX, headerH - 4.5);

  // Bottom header divider rule
  doc.setDrawColor(...model.ruleStrong);
  doc.setLineWidth(model.isWhiteEconomy ? 0.45 : 0.6);
  doc.line(margin, headerH, pageW - margin, headerH);
  if (model.headerStyle === 'executive_gold' || model.headerStyle === 'double_rule') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.3);
    doc.line(margin, headerH + 0.95, pageW - margin, headerH + 0.95);
  } else if (model.headerStyle === 'vibrant_ribbon') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.42);
    doc.line(margin, headerH, margin + 56, headerH);
  }

  // Left Brand Lockup
  const officeDocBrand = resolveOfficeDocumentBrand(provider);
  const logoSrc = issuerClient?.brand?.logoUrl || officeDocBrand.logoUrl;
  const logo = await loadImageAsPngForPdf(logoSrc, APEX_LOGO_DARK, {
    ...officeDocBrand,
    adaptDarkInk: false,
  });

  const leftBrandW = headerSplitX - margin - 6;
  const leftAreaCenterX = margin + leftBrandW / 2;
  let brandCursorY = 17;
  if (logo) {
    const logoRect = computeContainedLogoRect(logo.w, logo.h, margin, 6.0, leftBrandW, 20.0, false);
    doc.addImage(logo.d, 'PNG', logoRect.x, logoRect.y, logoRect.w, logoRect.h);
    brandCursorY = logoRect.y + logoRect.h + 4.4;
  }

  doc.setFont('helvetica', 'bold');
  const titleFit = fitPdfTextWithShrink(doc, emitterName.toUpperCase(), leftBrandW, 10.0, 7.6);
  doc.setFontSize(titleFit.fontSize);
  doc.setTextColor(...model.primary);
  const emitterHeaderLines = wrapPdfTextToBox(doc, emitterName.toUpperCase(), leftBrandW, 2);
  emitterHeaderLines.forEach((ln, idx) => {
    doc.text(ln, leftAreaCenterX, brandCursorY + idx * 4.2, { align: 'center' });
  });

  if (emitterSlogan) {
    const sy = Math.min(headerH - 2.8, brandCursorY + emitterHeaderLines.length * 4.2 + 1.5);
    doc.setDrawColor(...(model.isWhiteEconomy ? model.border : model.accent));
    doc.setLineWidth(0.32);
    doc.line(leftAreaCenterX - 22, sy - 2.2, leftAreaCenterX + 22, sy - 2.2);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.9);
    doc.setTextColor(...model.muted);
    doc.text(fitPdfText(doc, emitterSlogan, leftBrandW), leftAreaCenterX, sy + 0.4, {
      align: 'center',
    });
  }

  // Right Header: ORÇAMENTO + Nº + DATA + VALIDADE
  const rightBoxLeft = headerSplitX + 5.5;
  const rightBoxAreaW = pageW - margin - rightBoxLeft;
  const rightCenterX = rightBoxLeft + rightBoxAreaW / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18.0);
  doc.setTextColor(...model.primary);
  doc.text('ORÇAMENTO', rightCenterX, 13.8, { align: 'center' });

  if (model.headerStyle === 'executive_gold') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.36);
    doc.line(rightBoxLeft + 4, 16.8, rightCenterX - 3.2, 16.8);
    doc.line(rightCenterX + 3.2, 16.8, pageW - margin - 4, 16.8);
    doc.setFillColor(...model.accent);
    doc.circle(rightCenterX, 16.8, 0.85, 'F');
  } else if (model.headerStyle === 'double_rule' || model.headerStyle === 'vibrant_ribbon') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.42);
    doc.line(rightCenterX - 26, 16.6, rightCenterX + 26, 16.6);
  }

  const topBoxY = 19.6;
  const topBoxH = 12.2;
  const boxGap = 3.8;
  const halfBoxW = (rightBoxAreaW - boxGap) / 2;

  const drawMetaTile = (x: number, w: number, yPos: number, h: number, label: string, val: string) => {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...(model.headerStyle === 'executive_gold' ? model.accent : model.border));
    doc.setLineWidth(0.38);
    doc.roundedRect(x, yPos, w, h, r, r, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...model.muted);
    doc.text(fitPdfText(doc, label, w - 4), x + w / 2, yPos + 4.2, { align: 'center' });
    const valFit = fitPdfTextWithShrink(doc, val, w - 5, 9.2, 7.0);
    doc.setFontSize(valFit.fontSize);
    doc.setTextColor(...model.primary);
    doc.text(valFit.text, x + w / 2, yPos + 9.5, { align: 'center' });
  };

  drawMetaTile(rightBoxLeft, halfBoxW, topBoxY, topBoxH, 'Nº DO ORÇAMENTO', quote.numero);
  drawMetaTile(
    rightBoxLeft + halfBoxW + boxGap,
    halfBoxW,
    topBoxY,
    topBoxH,
    'DATA DE EMISSÃO',
    formatDate(quote.dataEmissao),
  );

  // Validity bar
  const valBarY = topBoxY + topBoxH + 2.8;
  const valBarH = 7.4;
  doc.setFillColor(...(model.isWhiteEconomy ? WHITE : model.softSurface));
  doc.setDrawColor(...(model.headerStyle === 'executive_gold' ? model.accent : model.border));
  doc.setLineWidth(0.36);
  doc.roundedRect(rightBoxLeft, valBarY, rightBoxAreaW, valBarH, r, r, 'FD');
  doc.setFont('helvetica', 'bold');
  const validityText = `VALIDADE: ${quote.validadeDias} DIAS (ATÉ ${formatDate(quote.dataValidade)})`;
  const valTextFit = fitPdfTextWithShrink(doc, validityText, rightBoxAreaW - 6, 7.2, 6.2);
  doc.setFontSize(valTextFit.fontSize);
  doc.setTextColor(...model.primary);
  doc.text(valTextFit.text, rightCenterX, valBarY + 4.9, { align: 'center' });

  // =========================================================================
  // 2. INTEGRATED TWO-COLUMN PARTY CARDS (Prestador de Serviço | Cliente)
  // =========================================================================
  const cardsY = 52.5;
  const colGap = 6.0;
  const colW = (contentW - colGap) / 2;
  const padX = 4.8;
  const innerW = colW - padX * 2;
  const cardH = 42.0;
  const cardHeadH = 7.0;

  const drawIntegratedCard = (
    x: number,
    yPos: number,
    w: number,
    h: number,
    title: string,
    side: 'primary' | 'secondary',
  ) => {
    const borderCol =
      model.cardStyle === 'executive_framed' && side === 'secondary'
        ? model.accent
        : model.border;

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...borderCol);
    doc.setLineWidth(0.38);
    doc.roundedRect(x, yPos, w, h, r, r, 'FD');

    if (model.cardStyle === 'colored_header') {
      const fillCol = side === 'primary' ? model.primary : model.accent;
      doc.setFillColor(...fillCol);
      doc.roundedRect(x, yPos, w, cardHeadH, r, r, 'F');
      doc.rect(x, yPos + cardHeadH - 2, w, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.7);
    } else if (model.cardStyle === 'executive_framed') {
      doc.setFillColor(...model.primary);
      doc.roundedRect(x, yPos, w, cardHeadH, r, r, 'F');
      doc.rect(x, yPos + cardHeadH - 2, w, 2, 'F');
      doc.setFillColor(...model.accent);
      doc.rect(x, yPos + cardHeadH, w, 0.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...(side === 'secondary' ? ([245, 224, 166] as RGB) : WHITE));
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.7);
    } else if (model.cardStyle === 'soft_header') {
      doc.setFillColor(...model.softSurface);
      doc.roundedRect(x, yPos, w, cardHeadH, r, r, 'F');
      doc.rect(x, yPos + cardHeadH - 2, w, 2, 'F');
      doc.setDrawColor(...model.border);
      doc.setLineWidth(0.3);
      doc.line(x, yPos + cardHeadH, x + w, yPos + cardHeadH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...(side === 'secondary' ? model.accent : model.primary));
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.7);
    } else if (model.cardStyle === 'classic_ruled') {
      doc.setFillColor(...model.softSurface);
      doc.rect(x + 0.2, yPos + 0.2, w - 0.4, cardHeadH - 0.2, 'F');
      doc.setDrawColor(...model.primary);
      doc.setLineWidth(0.35);
      doc.line(x, yPos + cardHeadH, x + w, yPos + cardHeadH);
      doc.setDrawColor(...model.accent);
      doc.setLineWidth(0.22);
      doc.line(x, yPos + cardHeadH + 0.7, x + w, yPos + cardHeadH + 0.7);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...model.primary);
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.7);
    } else {
      doc.setDrawColor(...model.ruleStrong);
      doc.setLineWidth(0.34);
      doc.line(x + 2.5, yPos + cardHeadH, x + w - 2.5, yPos + cardHeadH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...model.primary);
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.7);
    }
  };

  // Left: PRESTADOR DE SERVIÇO
  drawIntegratedCard(margin, cardsY, colW, cardH, 'PRESTADOR DE SERVIÇO', 'primary');
  let ly = cardsY + cardHeadH + 5.6;
  doc.setFont('helvetica', 'bold');
  const emFit = fitPdfTextWithShrink(doc, emitterName.toUpperCase(), innerW, 8.8, 7.2);
  doc.setFontSize(emFit.fontSize);
  doc.setTextColor(...model.primary);
  doc.text(emFit.text, margin + padX, ly);
  ly += 4.8;

  const emitterRows = [
    emitterDoc ? `${emitterDocLabel}: ${emitterDoc}` : null,
    emitterPhone ? `Contato: ${emitterPhone}` : null,
    emitterEmail ? `E-mail: ${emitterEmail}` : null,
    emitterAddr ? `Endereço: ${emitterAddr}` : null,
  ].filter(Boolean) as string[];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.setTextColor(...model.ink);
  for (let i = 0; i < emitterRows.length; i++) {
    const remaining = Math.floor((cardsY + cardH - 3.0 - ly) / 4.3) + 1;
    if (remaining <= 0) break;
    const maxL = i === emitterRows.length - 1 ? Math.min(2, remaining) : 1;
    const lines = wrapPdfTextToBox(doc, emitterRows[i], innerW, maxL);
    for (const ln of lines) {
      if (ly <= cardsY + cardH - 3.0) {
        doc.text(ln, margin + padX, ly);
        ly += 4.3;
      }
    }
  }

  // Right: CLIENTE
  const rightCardX = margin + colW + colGap;
  drawIntegratedCard(rightCardX, cardsY, colW, cardH, 'CLIENTE / DESTINATÁRIO', 'secondary');
  let ry = cardsY + cardHeadH + 5.6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  doc.setTextColor(...model.primary);
  const clientNameLines = wrapPdfTextToBox(
    doc,
    (quote.destinatarioNome || 'Cliente / Interessado').toUpperCase(),
    innerW,
    2,
  );
  for (const ln of clientNameLines) {
    doc.text(ln, rightCardX + padX, ry);
    ry += 4.3;
  }
  ry += 0.6;

  const destDocDigits = String(quote.destinatarioDoc || '').replace(/\D/g, '');
  const destDocLabel = destDocDigits.length > 11 ? 'CNPJ' : 'CPF';
  const clientRows = [
    quote.destinatarioDoc ? `${destDocLabel}: ${quote.destinatarioDoc}` : null,
    quote.destinatarioEnd ? `Endereço: ${quote.destinatarioEnd}` : null,
    quote.destinatarioEmail ? `E-mail: ${quote.destinatarioEmail}` : null,
    quote.destinatarioTel ? `Contato: ${quote.destinatarioTel}` : null,
  ].filter(Boolean) as string[];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.setTextColor(...model.ink);
  for (let i = 0; i < clientRows.length; i++) {
    const remaining = Math.floor((cardsY + cardH - 3.0 - ry) / 4.3) + 1;
    if (remaining <= 0) break;
    const maxL = i === 1 ? Math.min(2, remaining) : 1;
    const lines = wrapPdfTextToBox(doc, clientRows[i], innerW, maxL);
    for (const ln of lines) {
      if (ry <= cardsY + cardH - 3.0) {
        doc.text(ln, rightCardX + padX, ry);
        ry += 4.3;
      }
    }
  }

  // =========================================================================
  // 3. OBJECT / PROPOSAL TITLE (Clean breathing space above table)
  // =========================================================================
  let y = cardsY + cardH + 7.5;
  const firstItemDesc = quote.itens[0]?.descricao || '';
  const showObjectHeading =
    Boolean(quote.titulo?.trim()) &&
    (quote.itens.length > 1 || normalizeCmp(quote.titulo) !== normalizeCmp(firstItemDesc));

  if (showObjectHeading) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...model.muted);
    doc.text('OBJETO DA PROPOSTA', margin, y);
    y += 4.4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.8);
    doc.setTextColor(...model.primary);
    const titleLines: string[] = doc.splitTextToSize(quote.titulo, contentW);
    doc.text(titleLines, margin, y);
    y += titleLines.length * 4.8 + 3.5;
  }

  // =========================================================================
  // 4. 4-COLUMN SERVICES TABLE (# | DISCRIMINAÇÃO | QTD / UNIT. | SUBTOTAL)
  // =========================================================================
  const idxColW = 13;
  const qtyColW = 38;
  const valColW = 40;
  const descColW = contentW - idxColW - qtyColW - valColW; // 91

  const drawTableHeader = (topY: number) => {
    const h = 8.8;
    if (model.tableHeaderFilled) {
      doc.setFillColor(...model.primary);
      doc.setDrawColor(...model.primary);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, topY, contentW, h, r, r, 'FD');
      doc.rect(margin, topY + h - 2, contentW, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(255, 255, 255);
      doc.text('#', margin + idxColW / 2, topY + 5.8, { align: 'center' });
      doc.text('DISCRIMINAÇÃO DOS SERVIÇOS', margin + idxColW + 4, topY + 5.8);
      doc.text('QTD. / UNITÁRIO', margin + idxColW + descColW + qtyColW / 2, topY + 5.8, {
        align: 'center',
      });
      doc.setTextColor(
        ...(model.id === 'executivo' ? ([245, 224, 166] as RGB) : WHITE),
      );
      doc.text('SUBTOTAL (R$)', pageW - margin - 4, topY + 5.8, { align: 'right' });
    } else {
      doc.setFillColor(...(model.isWhiteEconomy ? WHITE : model.softSurface));
      doc.setDrawColor(...model.ruleStrong);
      doc.setLineWidth(0.45);
      doc.roundedRect(margin, topY, contentW, h, r, r, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.0);
      doc.setTextColor(...model.primary);
      doc.text('#', margin + idxColW / 2, topY + 5.8, { align: 'center' });
      doc.text('DISCRIMINAÇÃO DOS SERVIÇOS', margin + idxColW + 4, topY + 5.8);
      doc.text('QTD. / UNITÁRIO', margin + idxColW + descColW + qtyColW / 2, topY + 5.8, {
        align: 'center',
      });
      doc.setTextColor(...(model.isWhiteEconomy ? model.primary : model.accent));
      doc.text('SUBTOTAL (R$)', pageW - margin - 4, topY + 5.8, { align: 'right' });
    }
    return topY + h;
  };

  y = drawTableHeader(y);

  quote.itens.forEach((item, idx) => {
    const lineTitle = item.descricao || 'Serviço';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    const descLines: string[] = doc.splitTextToSize(lineTitle, descColW - 8);
    const rowH = Math.max(12.4, descLines.length * 4.5 + 6.4);

    if (y + rowH > pageH - 72) {
      doc.addPage();
      y = drawTableHeader(18);
    }

    const rowBg = idx % 2 === 1 && !model.isWhiteEconomy ? model.softSurface : WHITE;
    doc.setFillColor(...rowBg);
    doc.setDrawColor(...model.border);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentW, rowH, 'FD');

    // Left index column
    if (!model.isWhiteEconomy) {
      doc.setFillColor(...model.softSurface);
      doc.rect(margin + 0.15, y + 0.15, idxColW - 0.15, rowH - 0.3, 'F');
    }
    doc.setDrawColor(...model.border);
    doc.line(margin + idxColW, y, margin + idxColW, y + rowH);
    doc.line(margin + idxColW + descColW, y, margin + idxColW + descColW, y + rowH);
    doc.line(
      margin + idxColW + descColW + qtyColW,
      y,
      margin + idxColW + descColW + qtyColW,
      y + rowH,
    );

    const midRowY = y + rowH / 2 + 1.3;
    doc.setTextColor(...model.primary);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.8);
    doc.text(String(idx + 1).padStart(2, '0'), margin + idxColW / 2, midRowY, { align: 'center' });

    // Vertically centered description lines
    const descStartY = y + (rowH - descLines.length * 4.5) / 2 + 3.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(...model.ink);
    descLines.forEach((ln, lineIdx) => {
      doc.text(ln, margin + idxColW + 4, descStartY + lineIdx * 4.5);
    });

    // Qty × Unit price cleanly formatted
    const qtyLabel = `${item.quantidade} × ${money(item.valorUnitario)}`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...model.muted);
    doc.text(
      fitPdfText(doc, qtyLabel, qtyColW - 4),
      margin + idxColW + descColW + qtyColW / 2,
      midRowY,
      { align: 'center' },
    );

    // Subtotal value
    doc.setFont('helvetica', 'bold');
    const rowValFit = fitPdfTextWithShrink(
      doc,
      money(item.quantidade * item.valorUnitario),
      valColW - 6,
      9.6,
      7.6,
    );
    doc.setFontSize(rowValFit.fontSize);
    doc.setTextColor(...model.primary);
    doc.text(rowValFit.text, pageW - margin - 4, midRowY, { align: 'right' });

    y += rowH;
  });

  // Optional discount row
  if (quote.desconto > 0) {
    const discH = 8.6;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...model.border);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentW, discH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...model.negative);
    doc.text('DESCONTO CONCEDIDO', margin + idxColW + 4, y + 5.6);
    doc.text(`- ${money(quote.desconto)}`, pageW - margin - 4, y + 5.6, { align: 'right' });
    y += discH;
  }

  // TOTAL GERAL bar
  y += 0.8;
  const totalH = 10.6;
  doc.setFillColor(...model.totalBg);
  doc.setDrawColor(...(model.id === 'executivo' ? model.accent : model.ruleStrong));
  doc.setLineWidth(model.id === 'fundo_branco' ? 0.55 : 0.48);
  doc.roundedRect(margin, y, contentW, totalH, r, r, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(...(model.totalBarFilled ? WHITE : model.primary));
  doc.text('TOTAL GERAL DA PROPOSTA', margin + contentW - valColW - 5, y + 6.9, { align: 'right' });

  const totFit = fitPdfTextWithShrink(doc, money(quote.total), valColW - 6, 11.6, 8.2);
  doc.setFontSize(totFit.fontSize);
  doc.setTextColor(...(model.totalBarFilled ? WHITE : model.primary));
  doc.text(totFit.text, pageW - margin - 4, y + 7.0, { align: 'right' });
  y += totalH + 8.5;

  // =========================================================================
  // 5. BOTTOM TWO INTEGRATED CARDS (Forma de Pagamento | Observações)
  // =========================================================================
  if (y > pageH - 86) {
    doc.addPage();
    y = 20;
  }

  const quoteMethod = (quote.formaPagamento || '').trim();
  const fallbackPixKey = issuerClient
    ? (issuerClient.pixChave || '').trim()
    : (provider.pixChave || '').trim();
  const fallbackPixTipo = issuerClient
    ? (issuerClient.pixTipo || '').trim()
    : (provider.pixTipo || '').trim();
  const pixChave = (
    quote.pixChave ||
    (isPixPaymentMethod(quoteMethod) || !quoteMethod ? fallbackPixKey : '')
  ).trim();
  const pixTipoRaw = (quote.pixTipo || fallbackPixTipo || 'Chave').trim();
  const pixTipo = getPixKeyTypeLabel(pixTipoRaw);
  const hasPix = Boolean(pixChave) && (!quoteMethod || isPixPaymentMethod(quoteMethod));
  const pixNome = (
    issuerClient ? issuerClient.pixNome || issuerClient.nome : provider.pixNome || ''
  ).trim();
  const pixTitularLabel = pixNome || responsibleName;

  const condParts = [
    quoteMethod && !hasPix ? `Meio principal: ${quoteMethod}.` : '',
    quote.prazoEntrega?.trim() ? `Prazo de entrega/execução: ${quote.prazoEntrega.trim()}.` : '',
    quote.condicoesPagamento?.trim() ||
      'Pagamento via Pix, transferência bancária ou boleto conforme aprovação.',
  ].filter(Boolean);
  const condText = condParts.join(' ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  const condLines = wrapPdfTextToBox(doc, condText, innerW, 4);

  const rawObs = quote.observacoes?.trim() || '';
  const obsBullets: string[] = rawObs
    ? rawObs
        .split(/\r?\n|;/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 5)
    : [
        'Serviços iniciados após confirmação da aprovação e pagamento acordado.',
        'Valores referentes aos serviços e eventuais taxas discriminados acima.',
        'Qualquer alteração de escopo ou taxa governamental será informada previamente.',
      ];

  const wrappedObs: string[] = [];
  doc.setFontSize(7.9);
  for (const b of obsBullets) {
    const lines: string[] = doc.splitTextToSize(`• ${b}`, innerW);
    wrappedObs.push(...lines);
  }
  const obsDisplay = wrappedObs.slice(0, 7);

  const leftNeedH = cardHeadH + (hasPix ? 24.5 : 8.0) + condLines.length * 4.3 + 7.0;
  const rightNeedH = cardHeadH + obsDisplay.length * 4.4 + 9.0;
  const bottomCardH = Math.max(42, leftNeedH, rightNeedH);

  // Left card: FORMA DE PAGAMENTO
  drawIntegratedCard(margin, y, colW, bottomCardH, 'FORMA DE PAGAMENTO', 'primary');
  let payY = y + cardHeadH + 5.6;

  if (hasPix) {
    drawPixDiamondMark(doc, margin + padX + 2.4, payY - 1.1, 3.3, model.pixAccent);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(...model.primary);
    doc.text(fitPdfText(doc, `PIX — Chave (${pixTipo})`, innerW - 7), margin + padX + 6.4, payY);
    payY += 2.8;

    doc.setFont('helvetica', 'bold');
    const pixFit = fitPdfTextWithShrink(doc, pixChave, innerW - 10, 8.2, 6.4);
    doc.setFontSize(pixFit.fontSize);
    const pillW = Math.min(innerW, Math.max(48, doc.getTextWidth(pixFit.text) + 12));
    doc.setFillColor(...(model.isWhiteEconomy ? WHITE : model.softSurface));
    doc.setDrawColor(...model.primary);
    doc.setLineWidth(0.34);
    doc.roundedRect(margin + padX, payY, pillW, 6.6, r, r, 'FD');
    doc.setTextColor(...model.primary);
    doc.text(pixFit.text, margin + padX + pillW / 2, payY + 4.5, { align: 'center' });
    payY += 10.6;

    if (pixTitularLabel) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...model.muted);
      doc.text(fitPdfText(doc, `Titular: ${pixTitularLabel}`, innerW), margin + padX, payY);
      payY += 4.8;
    }
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.setTextColor(...model.ink);
  condLines.forEach((ln) => {
    if (payY <= y + bottomCardH - 3.0) {
      doc.text(ln, margin + padX, payY);
      payY += 4.3;
    }
  });

  // Right card: OBSERVAÇÕES
  drawIntegratedCard(rightCardX, y, colW, bottomCardH, 'CONDIÇÕES E OBSERVAÇÕES', 'secondary');
  let obsY = y + cardHeadH + 5.6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.setTextColor(...model.ink);
  for (const ln of obsDisplay) {
    if (obsY <= y + bottomCardH - 3.0) {
      doc.text(ln, rightCardX + padX, obsY);
      obsY += 4.4;
    }
  }

  y += bottomCardH + 10;

  // =========================================================================
  // 6. SPACIOUS CENTERED SIGNATURE BLOCK (19mm breathing gap between Date & Rule)
  // =========================================================================
  const footerProvider = issuerClient
    ? buildClientAsProviderConfig(issuerClient, provider)
    : provider;
  const resolvedFooter = resolvePdfFooterLines(
    footerProvider,
    `Orçamento ${quote.numero} · Válido até ${formatDate(quote.dataValidade)}`,
  );
  const customFooterSecondary = footerProvider.pdfFooter?.textoSecundario?.trim() || null;
  const showFooterSubline = Boolean(resolvedFooter.enabled && customFooterSecondary);
  const footerH = showFooterSubline ? 14.0 : 11.0;
  const footerTopY = pageH - footerH;

  if (y > footerTopY - 43) {
    doc.addPage();
    doc.setFillColor(...model.pageBg);
    doc.rect(0, 0, pageW, pageH, 'F');
    y = 26;
  }

  const sigStartY = Math.min(Math.max(y + 4, footerTopY - 43), footerTopY - 37.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(...model.ink);
  doc.text(`${emitterCity}, ${dateExtended(quote.dataEmissao)}.`, pageW / 2, sigStartY, {
    align: 'center',
  });

  const sigLineY = sigStartY + 23.5;
  const actualGapMm = Number((sigLineY - sigStartY).toFixed(2));
  const sigPage = doc.getNumberOfPages();
  doc.setDrawColor(...model.primary);
  doc.setLineWidth(0.36);
  doc.line(pageW / 2 - 46, sigLineY, pageW / 2 + 46, sigLineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(...model.primary);
  doc.text(responsibleName, pageW / 2, sigLineY + 4.8, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.9);
  doc.setTextColor(...model.muted);
  doc.text(responsibleRole, pageW / 2, sigLineY + 8.8, { align: 'center' });

  // =========================================================================
  // 7. CLEAN INSTITUTIONAL FOOTER ON ALL PAGES
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...model.ruleStrong);
    doc.setLineWidth(0.36);
    doc.line(margin, footerTopY, pageW - margin, footerTopY);
    if (model.headerStyle === 'executive_gold' || model.headerStyle === 'double_rule') {
      doc.setDrawColor(...model.accent);
      doc.setLineWidth(0.25);
      doc.line(margin, footerTopY + 0.75, pageW - margin, footerTopY + 0.75);
    } else if (model.headerStyle === 'vibrant_ribbon') {
      doc.setDrawColor(...model.accent);
      doc.setLineWidth(0.38);
      doc.line(margin, footerTopY, margin + 50, footerTopY);
    }

    const line1Y = showFooterSubline ? footerTopY + 5.6 : footerTopY + 6.6;
    const pageText = resolvedFooter.showPageNumber ? `Página ${p} de ${totalPages}` : '';

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(...model.muted);
    doc.text(resolvedFooter.line1, margin, line1Y, { maxWidth: contentW - 36 });

    if (pageText) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...model.primary);
      doc.text(pageText, pageW - margin, line1Y, { align: 'right' });
    }

    if (showFooterSubline && customFooterSecondary) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...model.muted);
      doc.text(customFooterSecondary, margin, footerTopY + 10.4, { maxWidth: contentW });
    }
  }

  const slug = (quote.destinatarioNome || 'cliente')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 32);
  const suffix = model.id === 'padrao' ? '' : `-${model.id}`;
  const filename = `orcamento-${quote.numero.toLowerCase()}-${slug || 'proposta'}${suffix}.pdf`;

  const manualSignaturePlacement = buildCenteredSignaturePlacementFromMm({
    page: sigPage,
    pageWidthMm: pageW,
    pageHeightMm: pageH,
    centerXMm: pageW / 2,
    dateBaselineMm: sigStartY,
    sigLineYMm: sigLineY,
    slotWidthMm: 80,
  });

  return {
    blob: doc.output('blob'),
    filename,
    manualSignaturePlacement,
    signatureGapMm: actualGapMm,
    backgroundRgb: model.pageBg,
  };
}
