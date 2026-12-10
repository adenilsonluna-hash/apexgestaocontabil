import { jsPDF } from 'jspdf';
import { APEX_LOGO_DARK } from '../assets/apexLogos';
import {
  Client,
  DocumentThemeId,
  LedgerEntry,
  PdfFooterAlignment,
  ProviderConfig,
  ReceiptPayerOverride,
  SignaturePlacement,
} from '../types/apex';
import { ResolvedDocumentAccountant } from './accountants';
import { formatStructuredAddress } from './address';
import { loadImageAsPngForPdf, resolveOfficeDocumentBrand } from './brandMedia';
import { buildCenteredSignaturePlacementFromMm } from './documentSignaturePipeline';
import { getPixKeyTypeLabel } from './documentTemplates';
import { brl, dateExtended, formatDate } from './format';
import { resolvePdfFooterLines } from './pdfFooter';
import {
  computeContainedLogoRect,
  fitPdfText,
  fitPdfTextWithShrink,
  wrapPdfTextToBox,
} from './pdfLayout';
import {
  CommercialDocumentModelId,
  normalizeCommercialDocumentModelId,
  numberToPtBrCurrencyWords,
  resolveCommercialDocumentModel,
  RGB,
} from './receiptModels';

export type ReceiptThemeVariant = CommercialDocumentModelId | DocumentThemeId;
export type { CommercialDocumentModelId };

/** Half of an A4 sheet (210mm wide × 148.5mm tall — exact A5 landscape). */
export const RECEIPT_HALF_PAGE_WIDTH_MM = 210;
export const RECEIPT_HALF_PAGE_HEIGHT_MM = 148.5;

export interface ReceiptDocumentData {
  variant: CommercialDocumentModelId;
  receiptNumber: string;
  statusLabel: string;
  issueDateIso: string;
  issueDateFormatted: string;
  issueDateExtended: string;
  cityAndDate: string;
  amount: number;
  amountFormatted: string;
  amountInWords: string;
  originalAmountFormatted: string | null;
  remainingAfter: number;
  remainingAfterFormatted: string | null;
  isPartial: boolean;
  paymentMethod: string;
  isPix: boolean;
  pixTypeLabel: string;
  pixKey: string;
  pixLine: string;
  pixBeneficiaryLine: string | null;
  emitter: {
    brandName: string;
    slogan: string;
    responsibleLine: string;
    cpfLine: string | null;
    contactLine: string | null;
    addressLine: string | null;
  };
  payer: {
    name: string;
    docLine: string | null;
    contactLine: string | null;
    addressLine: string | null;
  };
  service: {
    description: string;
    subdescription: string | null;
  };
  observationText: string;
  signature: {
    name: string;
    roleLine: string;
  };
  footerLeft: string;
  footerSubline: string | null;
  footerRight: string;
  footerAlignment: PdfFooterAlignment;
  direction: 'recebimento' | 'pagamento';
  emitterCardTitle: string;
  counterpartyCardTitle: string;
  settledBy?: string;
  filename: string;
}

export interface GeneratedReceiptPdfResult {
  blob: Blob;
  filename: string;
  manualSignaturePlacement: SignaturePlacement;
  digitalSignaturePlacement: SignaturePlacement;
  signatureGapMm: number;
  backgroundRgb: RGB;
}

export interface GenerateReceiptPdfOptions {
  amount?: number;
  date?: string;
  forma?: string;
  notes?: string;
  remainingAfter?: number;
  variant?: ReceiptThemeVariant;
  customAccentHex?: string;
  avulsoPayer?: ReceiptPayerOverride;
  pixTipo?: string;
  pixChave?: string;
  direction?: 'recebimento' | 'pagamento';
  settledBy?: string;
}

const money = (v: number): string => brl(v).replace(/\u00a0/g, ' ');

const normalizeCmp = (v?: string): string =>
  String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

export function buildReceiptDocumentData(
  entry: LedgerEntry,
  client: Client | undefined,
  provider: ProviderConfig,
  receiptNumber: string,
  opts?: GenerateReceiptPdfOptions,
  accountant?: ResolvedDocumentAccountant,
): ReceiptDocumentData {
  const payerOverride = !client ? (opts?.avulsoPayer || entry.avulsoPagador) : undefined;
  const resolvedPayerEnd = client
    ? client.end?.trim() ||
      (client.enderecoDetalhado ? formatStructuredAddress(client.enderecoDetalhado) : '')
    : payerOverride?.end?.trim() ||
      (payerOverride?.enderecoDetalhado
        ? formatStructuredAddress(payerOverride.enderecoDetalhado)
        : '');

  const c: Pick<Client, 'id' | 'nome' | 'doc' | 'tel' | 'email' | 'end'> =
    client ||
    (payerOverride
      ? {
          id: '',
          nome: payerOverride.nome.trim() || 'Pagador não identificado',
          doc: payerOverride.doc?.trim(),
          tel: payerOverride.tel?.trim(),
          email: payerOverride.email?.trim(),
          end: resolvedPayerEnd || undefined,
        }
      : { id: '', nome: 'Cliente não identificado' });

  const variant: CommercialDocumentModelId = normalizeCommercialDocumentModelId(
    opts?.variant,
    normalizeCommercialDocumentModelId(provider.pdfTheme, 'padrao'),
  );

  const accNome = (accountant?.nome || provider.contador || provider.nome).trim();
  const accCpf = (accountant?.cpf || provider.cpf || '').trim();
  const accCpfDigits = accCpf.replace(/\D/g, '');
  const emitterDocLabel = accCpfDigits.length > 11 ? 'CNPJ' : 'CPF';
  const accCrc = (accountant?.crc || '').trim();
  const accCargo = (accountant?.cargo || 'Responsável Técnico').trim();
  const accContato = (accountant?.telefone || provider.contato || '').trim();
  const accEmail = (accountant?.email || provider.email || '').trim();

  const effectiveAmount = opts?.amount !== undefined ? opts.amount : entry.valor;
  const effectiveDate = opts?.date || entry.pago || new Date().toISOString().slice(0, 10);
  const effectiveForma = (opts?.forma || entry.forma || 'Pix').trim();
  const effectiveRemaining = Math.max(0, opts?.remainingAfter ?? 0);
  const isPartial = effectiveAmount < entry.valor || effectiveRemaining > 0;

  const effectiveDirection: 'recebimento' | 'pagamento' =
    opts?.direction || (entry.tipo === 'p' ? 'pagamento' : 'recebimento');
  const isPaymentReceipt = effectiveDirection === 'pagamento';

  const statusLabel = isPaymentReceipt
    ? effectiveRemaining > 0
      ? 'RECIBO DE PAGAMENTO PARCIAL'
      : 'RECIBO DE PAGAMENTO'
    : effectiveRemaining > 0
      ? 'RECIBO PARCIAL'
      : isPartial
        ? 'RECIBO DE QUITAÇÃO'
        : 'RECIBO';

  const officeBrand = resolveOfficeDocumentBrand(provider);

  const contactParts = [
    accContato ? `Tel: ${accContato}` : '',
    accEmail ? `E-mail: ${accEmail}` : '',
  ].filter(Boolean);

  const payerDocDigits = String(c.doc || '').replace(/\D/g, '');
  const payerDocLabel = payerDocDigits.length > 11 ? 'CNPJ' : 'CPF';
  const payerContactParts = [
    c.tel ? `Tel: ${c.tel}` : '',
    c.email ? `E-mail: ${c.email}` : '',
  ].filter(Boolean);

  const competenciaLabel = entry.competencia?.trim()
    ? entry.competencia.trim().split('-').reverse().join('/')
    : '';
  const metaSubParts = [
    entry.documentoRef?.trim() ? `Ref.: ${entry.documentoRef.trim()}` : '',
    competenciaLabel ? `Comp.: ${competenciaLabel}` : '',
  ].filter(Boolean);

  const subdescription =
    effectiveRemaining > 0
      ? `Baixa parcial · Valor original: ${money(entry.valor)} · Saldo restante: ${money(effectiveRemaining)}`
      : isPartial
        ? `Quitação de saldo · Valor original do título: ${money(entry.valor)}`
        : metaSubParts.length
          ? metaSubParts.join(' · ')
          : null;

  const effectivePixChave = (opts?.pixChave || entry.pixChave || provider.pixChave || '').trim();
  const effectivePixTipoRaw = (opts?.pixTipo || entry.pixTipo || provider.pixTipo || '').trim();
  const isPix = /pix/i.test(effectiveForma) && Boolean(effectivePixChave);
  const pixTipo = effectivePixTipoRaw ? getPixKeyTypeLabel(effectivePixTipoRaw) : 'Chave';
  const pixChave = effectivePixChave;
  const pixNome = (provider.pixNome || '').trim();
  const pixBeneficiaryDistinct = pixNome && normalizeCmp(pixNome) !== normalizeCmp(accNome);

  const settledBy = (opts?.settledBy || entry.baixadoPor || '').trim() || undefined;
  const customNote = opts?.notes?.trim() || entry.robs?.trim() || '';
  const baseObservationText =
    customNote ||
    (effectiveRemaining > 0
      ? `Saldo remanescente de ${money(effectiveRemaining)} em aberto para quitação posterior.`
      : isPaymentReceipt
        ? 'Declaramos para os devidos fins que o pagamento acima discriminado foi efetuado, dando plena quitação.'
        : 'Firmamos o presente recibo dando plena e irrevogável quitação da importância discriminada.');
  const observationText =
    settledBy && !baseObservationText.toLowerCase().includes('baixado por')
      ? `${baseObservationText} · Baixado por: ${settledBy}`
      : baseObservationText;

  const cleanClient = c.nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '');
  const modelSuffix = variant === 'padrao' ? '' : `-${variant}`;
  const filePrefix = isPaymentReceipt ? 'Recibo-Pagamento' : 'Recibo';
  const filename = `${filePrefix}-${receiptNumber.replace('/', '-')}-${cleanClient || 'Cliente'}${modelSuffix}.pdf`;

  const resolvedAddress =
    provider.endereco?.trim() ||
    (provider.enderecoDetalhado ? formatStructuredAddress(provider.enderecoDetalhado) : '');

  return {
    variant,
    receiptNumber,
    statusLabel,
    issueDateIso: effectiveDate,
    issueDateFormatted: formatDate(effectiveDate),
    issueDateExtended: dateExtended(effectiveDate),
    cityAndDate: `${provider.cidade || 'Brasil'}, ${dateExtended(effectiveDate)}.`,
    amount: effectiveAmount,
    amountFormatted: money(effectiveAmount),
    amountInWords: numberToPtBrCurrencyWords(effectiveAmount),
    originalAmountFormatted: isPartial ? money(entry.valor) : null,
    remainingAfter: effectiveRemaining,
    remainingAfterFormatted: effectiveRemaining > 0 ? money(effectiveRemaining) : null,
    isPartial,
    paymentMethod: effectiveForma,
    isPix,
    pixTypeLabel: pixTipo,
    pixKey: pixChave,
    pixLine: isPix ? `${pixTipo}: ${pixChave}` : '',
    pixBeneficiaryLine: isPix && pixBeneficiaryDistinct ? `Titular: ${pixNome}` : null,
    emitter: {
      brandName: (provider.nome || 'APEX Inteligência Empresarial').trim(),
      slogan: officeBrand.slogan,
      responsibleLine: accCrc ? `${accNome} · ${accCrc}` : accNome,
      cpfLine: accCpf ? `${emitterDocLabel}: ${accCpf}` : null,
      contactLine: contactParts.length ? contactParts.join(' · ') : null,
      addressLine: resolvedAddress || null,
    },
    payer: {
      name: c.nome,
      docLine: c.doc ? `${payerDocLabel}: ${c.doc}` : null,
      contactLine: payerContactParts.length ? payerContactParts.join(' · ') : null,
      addressLine: c.end?.trim() ? c.end.trim() : null,
    },
    service: {
      description: String(entry.desc || 'Serviços contábeis prestados'),
      subdescription,
    },
    observationText,
    signature: {
      name: accNome,
      roleLine: accCrc ? `${accCargo} · ${accCrc}` : accCargo,
    },
    ...(() => {
      const defaultLeft = isPaymentReceipt
        ? `Recibo de pagamento nº ${receiptNumber} · Via da empresa`
        : `Recibo nº ${receiptNumber} · Via do pagador`;
      const resolvedFooter = resolvePdfFooterLines(provider, defaultLeft);
      const customSecondary = provider.pdfFooter?.textoSecundario?.trim() || null;
      return {
        footerLeft: resolvedFooter.line1 || defaultLeft,
        footerSubline: resolvedFooter.enabled && customSecondary ? customSecondary : null,
        footerRight: `Emissão ${formatDate(effectiveDate)}`,
        footerAlignment: resolvedFooter.alignment,
      };
    })(),
    direction: isPaymentReceipt ? 'pagamento' : 'recebimento',
    emitterCardTitle: isPaymentReceipt ? 'PAGADOR / EMPRESA' : 'PRESTADOR DE SERVIÇO',
    counterpartyCardTitle: isPaymentReceipt ? 'PAGAMOS A (BENEFICIÁRIO)' : 'RECEBEMOS DE',
    settledBy,
    filename,
  };
}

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

export async function generateReceiptPdf(
  entry: LedgerEntry,
  client: Client | undefined,
  provider: ProviderConfig,
  receiptNumber: string,
  opts?: GenerateReceiptPdfOptions,
  accountant?: ResolvedDocumentAccountant,
): Promise<GeneratedReceiptPdfResult> {
  const data = buildReceiptDocumentData(entry, client, provider, receiptNumber, opts, accountant);
  const model = resolveCommercialDocumentModel(
    data.variant,
    'padrao',
    opts?.customAccentHex ?? provider.receiptAccentColor,
  );

  // Exact half-page A4 (210mm x 148.5mm = A5 landscape)
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [RECEIPT_HALF_PAGE_WIDTH_MM, RECEIPT_HALF_PAGE_HEIGHT_MM],
  });

  const officeBrand = resolveOfficeDocumentBrand(provider);
  const logo = await loadImageAsPngForPdf(officeBrand.logoUrl, APEX_LOGO_DARK, {
    ...officeBrand,
    adaptDarkInk: false,
  });

  const pageW = RECEIPT_HALF_PAGE_WIDTH_MM; // 210
  const pageH = RECEIPT_HALF_PAGE_HEIGHT_MM; // 148.5
  const margin = 11;
  const contentW = pageW - margin * 2; // 188
  const r = model.radiusMm;
  const WHITE: RGB = [255, 255, 255];

  // Model-matched receipt paper background
  doc.setFillColor(...model.pageBg);
  doc.rect(0, 0, pageW, pageH, 'F');

  // =========================================================================
  // 1. HEADER — Distinct, refined architectural treatment per 5 standardized models
  // =========================================================================
  const headerH = 27.2;
  const headerSplitX = 112;

  if (model.headerStyle === 'clean_band') {
    // Padrão: clean architectural top slate + refined teal accent bar
    doc.setFillColor(...model.primary);
    doc.rect(0, 0, pageW, 1.5, 'F');
    doc.setFillColor(...model.accent);
    doc.rect(pageW - 56, 0, 56, 1.5, 'F');
  } else if (model.headerStyle === 'double_rule') {
    // Clássico: formal top double hairline in charcoal + antique bronze
    doc.setDrawColor(...model.primary);
    doc.setLineWidth(0.75);
    doc.line(margin, 2.4, pageW - margin, 2.4);
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.32);
    doc.line(margin, 3.5, pageW - margin, 3.5);
  } else if (model.headerStyle === 'vibrant_ribbon') {
    // Colorido: vibrant Cobalt + Emerald-Teal dual ribbon + light airy ice header band
    doc.setFillColor(...model.softSurface);
    doc.rect(0, 0, pageW, headerH, 'F');
    doc.setFillColor(...model.primary);
    doc.rect(0, 0, pageW, 2.1, 'F');
    doc.setFillColor(...model.accent);
    doc.rect(0, 2.1, pageW, 0.7, 'F');
  } else if (model.headerStyle === 'executive_gold') {
    // Executivo: Deep Navy + Champagne Gold prestige top bar
    doc.setFillColor(...model.primary);
    doc.rect(0, 0, pageW, 2.2, 'F');
    doc.setFillColor(...model.accent);
    doc.rect(0, 2.2, pageW, 0.7, 'F');
  }

  // Vertical subtle divider between brand lockup and document metadata
  doc.setDrawColor(...model.border);
  doc.setLineWidth(0.25);
  doc.line(headerSplitX, 5.8, headerSplitX, headerH - 3.6);

  // Bottom header divider rule
  doc.setDrawColor(...model.ruleStrong);
  doc.setLineWidth(model.isWhiteEconomy ? 0.42 : 0.55);
  doc.line(margin, headerH, pageW - margin, headerH);
  if (model.headerStyle === 'double_rule' || model.headerStyle === 'executive_gold') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.28);
    doc.line(margin, headerH + 0.85, pageW - margin, headerH + 0.85);
  } else if (model.headerStyle === 'vibrant_ribbon') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.35);
    doc.line(margin, headerH, margin + 52, headerH);
  }

  // Left Brand Lockup: Logo + Company Name + Slogan
  let brandTextX = margin;
  if (logo) {
    const logoRect = computeContainedLogoRect(logo.w, logo.h, margin, 5.2, 23, 19.5, true);
    doc.addImage(logo.d, 'PNG', logoRect.x, logoRect.y, logoRect.w, logoRect.h);
    brandTextX = logoRect.x + logoRect.w + 3.6;
  }

  const maxBrandTextW = Math.max(32, headerSplitX - brandTextX - 5);
  doc.setFont('helvetica', 'bold');
  const brandFit = fitPdfTextWithShrink(doc, data.emitter.brandName.toUpperCase(), maxBrandTextW, 10.4, 7.6);
  doc.setFontSize(brandFit.fontSize);
  doc.setTextColor(...model.primary);
  const brandLines = wrapPdfTextToBox(doc, data.emitter.brandName.toUpperCase(), maxBrandTextW, 2);
  const hasSlogan = Boolean(data.emitter.slogan?.trim());
  const blockH = brandLines.length * 4.3 + (hasSlogan ? 5.0 : 0);
  const blockStartY = Math.max(8.8, (headerH - blockH) / 2 + 3.4);
  brandLines.forEach((ln, idx) => {
    doc.text(ln, brandTextX, blockStartY + idx * 4.3);
  });

  if (hasSlogan) {
    const sloganY = blockStartY + brandLines.length * 4.3 + 1.2;
    doc.setDrawColor(...(model.isWhiteEconomy ? model.border : model.accent));
    doc.setLineWidth(0.32);
    doc.line(brandTextX, sloganY - 2.1, brandTextX + Math.min(42, maxBrandTextW), sloganY - 2.1);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.8);
    doc.setTextColor(...model.muted);
    doc.text(fitPdfText(doc, data.emitter.slogan, maxBrandTextW), brandTextX, sloganY + 0.5);
  }

  // Right Header: RECIBO title + structured Nº & DATA tiles
  const rightAreaX = headerSplitX + 5;
  const rightAreaW = pageW - margin - rightAreaX;
  const rightCenterX = rightAreaX + rightAreaW / 2;

  doc.setFont('helvetica', 'bold');
  const titleFit = fitPdfTextWithShrink(
    doc,
    data.statusLabel,
    rightAreaW - 2,
    data.isPartial ? 11.6 : 14.2,
    9.4,
  );
  doc.setFontSize(titleFit.fontSize);
  doc.setTextColor(...model.primary);
  doc.text(titleFit.text, rightCenterX, 10.2, { align: 'center' });

  // Subtle decorative divider beneath title (executive gold dot, classic bronze rule, or clean hairline)
  const ruleHalf = Math.min(34, rightAreaW / 2 - 4);
  if (model.headerStyle === 'executive_gold') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.35);
    doc.line(rightCenterX - ruleHalf, 12.6, rightCenterX - 3, 12.6);
    doc.line(rightCenterX + 3, 12.6, rightCenterX + ruleHalf, 12.6);
    doc.setFillColor(...model.accent);
    doc.circle(rightCenterX, 12.6, 0.72, 'F');
  } else if (model.headerStyle === 'double_rule' || model.headerStyle === 'vibrant_ribbon') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.4);
    doc.line(rightCenterX - ruleHalf * 0.72, 12.5, rightCenterX + ruleHalf * 0.72, 12.5);
  }

  const boxY = 14.8;
  const boxH = 10.8;
  const boxGap = 3.8;
  const boxW = (rightAreaW - boxGap) / 2;

  const drawMetaTile = (x: number, label: string, val: string) => {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...(model.headerStyle === 'executive_gold' ? model.accent : model.border));
    doc.setLineWidth(0.38);
    doc.roundedRect(x, boxY, boxW, boxH, r, r, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.9);
    doc.setTextColor(...model.muted);
    doc.text(fitPdfText(doc, label, boxW - 4), x + boxW / 2, boxY + 3.8, { align: 'center' });

    const valFit = fitPdfTextWithShrink(doc, val, boxW - 5, 8.8, 6.8);
    doc.setFontSize(valFit.fontSize);
    doc.setTextColor(...model.primary);
    doc.text(valFit.text, x + boxW / 2, boxY + 8.6, { align: 'center' });
  };

  drawMetaTile(rightAreaX, 'Nº DO RECIBO', data.receiptNumber);
  drawMetaTile(rightAreaX + boxW + boxGap, 'DATA DE EMISSÃO', data.issueDateFormatted);

  // =========================================================================
  // 2. INTEGRATED TWO-COLUMN PARTY CARDS (Prestador de Serviço | Recebemos de)
  // =========================================================================
  const cardsY = 30.2;
  const colGap = 6.0;
  const colW = (contentW - colGap) / 2;
  const cardH = 26.5;
  const padX = 4.4;
  const innerW = colW - padX * 2;
  const cardHeadH = 5.8;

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
    doc.setLineWidth(0.36);
    doc.roundedRect(x, yPos, w, h, r, r, 'FD');

    if (model.cardStyle === 'colored_header') {
      const fillCol = side === 'primary' ? model.primary : model.accent;
      doc.setFillColor(...fillCol);
      doc.roundedRect(x, yPos, w, cardHeadH, r, r, 'F');
      doc.rect(x, yPos + cardHeadH - 2, w, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(255, 255, 255);
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.1);
    } else if (model.cardStyle === 'executive_framed') {
      doc.setFillColor(...model.primary);
      doc.roundedRect(x, yPos, w, cardHeadH, r, r, 'F');
      doc.rect(x, yPos + cardHeadH - 2, w, 2, 'F');
      // Subtle champagne gold bottom edge beneath header band
      doc.setFillColor(...model.accent);
      doc.rect(x, yPos + cardHeadH, w, 0.45, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...(side === 'secondary' ? ([245, 224, 166] as RGB) : WHITE));
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.1);
    } else if (model.cardStyle === 'soft_header') {
      doc.setFillColor(...model.softSurface);
      doc.roundedRect(x, yPos, w, cardHeadH, r, r, 'F');
      doc.rect(x, yPos + cardHeadH - 1.8, w, 1.8, 'F');
      doc.setDrawColor(...model.border);
      doc.setLineWidth(0.28);
      doc.line(x, yPos + cardHeadH, x + w, yPos + cardHeadH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...(side === 'secondary' ? model.accent : model.primary));
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.1);
    } else if (model.cardStyle === 'classic_ruled') {
      doc.setFillColor(...model.softSurface);
      doc.rect(x + 0.2, yPos + 0.2, w - 0.4, cardHeadH - 0.2, 'F');
      doc.setDrawColor(...model.primary);
      doc.setLineWidth(0.32);
      doc.line(x, yPos + cardHeadH, x + w, yPos + cardHeadH);
      doc.setDrawColor(...model.accent);
      doc.setLineWidth(0.2);
      doc.line(x, yPos + cardHeadH + 0.65, x + w, yPos + cardHeadH + 0.65);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...model.primary);
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.1);
    } else {
      // white_outline (Fundo Branco)
      doc.setDrawColor(...model.ruleStrong);
      doc.setLineWidth(0.32);
      doc.line(x + 2, yPos + cardHeadH, x + w - 2, yPos + cardHeadH);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.9);
      doc.setTextColor(...model.primary);
      doc.text(fitPdfText(doc, title, w - padX * 2), x + padX, yPos + 4.1);
    }
  };

  // Left card: PRESTADOR DE SERVIÇO / PAGADOR
  drawIntegratedCard(margin, cardsY, colW, cardH, data.emitterCardTitle, 'primary');
  let ly = cardsY + cardHeadH + 4.6;
  doc.setFont('helvetica', 'bold');
  const emitterFit = fitPdfTextWithShrink(doc, data.emitter.brandName.toUpperCase(), innerW, 7.9, 6.6);
  doc.setFontSize(emitterFit.fontSize);
  doc.setTextColor(...model.primary);
  doc.text(emitterFit.text, margin + padX, ly);
  ly += 3.8;

  const emitterLines = [
    `Responsável: ${data.emitter.responsibleLine}`,
    data.emitter.cpfLine,
    data.emitter.contactLine,
    data.emitter.addressLine ? `Endereço: ${data.emitter.addressLine}` : null,
  ].filter(Boolean) as string[];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(...model.ink);
  for (let i = 0; i < emitterLines.length; i++) {
    const remainingSlots = Math.floor((cardsY + cardH - 2.2 - ly) / 3.4) + 1;
    if (remainingSlots <= 0) break;
    const maxL = i === emitterLines.length - 1 ? Math.min(2, remainingSlots) : 1;
    const wrapped = wrapPdfTextToBox(doc, emitterLines[i], innerW, maxL);
    wrapped.forEach((ln) => {
      if (ly <= cardsY + cardH - 2.2) {
        doc.text(ln, margin + padX, ly);
        ly += 3.4;
      }
    });
  }

  // Right card: RECEBEMOS DE / PAGAMOS A
  const rightCardX = margin + colW + colGap;
  drawIntegratedCard(rightCardX, cardsY, colW, cardH, data.counterpartyCardTitle, 'secondary');
  let ry = cardsY + cardHeadH + 4.6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(...model.primary);
  const payerNameLines = wrapPdfTextToBox(doc, data.payer.name.toUpperCase(), innerW, 2);
  payerNameLines.forEach((ln) => {
    doc.text(ln, rightCardX + padX, ry);
    ry += 3.6;
  });
  ry += 0.4;

  const payerLines = [
    data.payer.docLine,
    data.payer.addressLine ? `Endereço: ${data.payer.addressLine}` : null,
    data.payer.contactLine,
  ].filter(Boolean) as string[];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(...model.ink);
  for (let i = 0; i < payerLines.length; i++) {
    const remainingSlots = Math.floor((cardsY + cardH - 2.2 - ry) / 3.4) + 1;
    if (remainingSlots <= 0) break;
    const maxL = i === 1 ? Math.min(2, remainingSlots) : 1;
    const wrapped = wrapPdfTextToBox(doc, payerLines[i], innerW, maxL);
    wrapped.forEach((ln) => {
      if (ry <= cardsY + cardH - 2.2) {
        doc.text(ln, rightCardX + padX, ry);
        ry += 3.4;
      }
    });
  }

  // =========================================================================
  // 3. SERVICE TABLE + VALOR POR EXTENSO + TOTAL GERAL BAR
  // =========================================================================
  const tableY = cardsY + cardH + 2.8; // 59.5
  const headH = 5.8;
  const idxColW = 14;
  const valColW = 44;
  const descColW = contentW - idxColW - valColW;

  const tableDescHeading =
    data.direction === 'pagamento'
      ? 'REFERENTE AO PAGAMENTO / DESCRIÇÃO'
      : 'REFERENTE AO(S) SERVIÇO(S) PRESTADO(S)';

  if (model.tableHeaderFilled) {
    doc.setFillColor(...model.primary);
    doc.setDrawColor(...model.primary);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, tableY, contentW, headH, r, r, 'FD');
    doc.rect(margin, tableY + headH - 1.8, contentW, 1.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(255, 255, 255);
    doc.text('#', margin + idxColW / 2, tableY + 4.1, { align: 'center' });
    doc.text(tableDescHeading, margin + idxColW + 3.5, tableY + 4.1);
    doc.setTextColor(
      ...(model.id === 'executivo' ? ([245, 224, 166] as RGB) : WHITE),
    );
    doc.text('VALOR (R$)', pageW - margin - 3.5, tableY + 4.1, { align: 'right' });
  } else {
    doc.setFillColor(...(model.isWhiteEconomy ? WHITE : model.softSurface));
    doc.setDrawColor(...model.ruleStrong);
    doc.setLineWidth(0.42);
    doc.roundedRect(margin, tableY, contentW, headH, r, r, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(...model.primary);
    doc.text('#', margin + idxColW / 2, tableY + 4.1, { align: 'center' });
    doc.text(tableDescHeading, margin + idxColW + 3.5, tableY + 4.1);
    doc.setTextColor(...(model.isWhiteEconomy ? model.primary : model.accent));
    doc.text('VALOR (R$)', pageW - margin - 3.5, tableY + 4.1, { align: 'right' });
  }

  const rowY = tableY + headH;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  const descLines = wrapPdfTextToBox(doc, data.service.description, descColW - 7, 2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  const subLines = data.service.subdescription
    ? wrapPdfTextToBox(doc, data.service.subdescription, descColW - 7, 1)
    : [];
  const rowH = Math.max(12.2, descLines.length * 3.8 + subLines.length * 3.4 + 4.6);

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...model.border);
  doc.setLineWidth(0.32);
  doc.rect(margin, rowY, contentW, rowH, 'FD');

  // Index column ("01")
  if (!model.isWhiteEconomy) {
    doc.setFillColor(...model.softSurface);
    doc.rect(margin + 0.15, rowY + 0.15, idxColW - 0.15, rowH - 0.3, 'F');
  }
  doc.setDrawColor(...model.border);
  doc.line(margin + idxColW, rowY, margin + idxColW, rowY + rowH);
  doc.setTextColor(...model.primary);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.text('01', margin + idxColW / 2, rowY + rowH / 2 + 1.2, { align: 'center' });

  // Vertical divider before value
  doc.setDrawColor(...model.border);
  doc.line(margin + idxColW + descColW, rowY, margin + idxColW + descColW, rowY + rowH);

  // Description + Subdescription vertically balanced
  const textBlockH = descLines.length * 3.8 + (subLines.length ? 3.4 : 0);
  const descStartY = rowY + (rowH - textBlockH) / 2 + 2.7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...model.ink);
  descLines.forEach((ln, idx) => {
    doc.text(ln, margin + idxColW + 3.5, descStartY + idx * 3.8);
  });
  if (subLines.length) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(...model.muted);
    doc.text(subLines[0], margin + idxColW + 3.5, descStartY + descLines.length * 3.8 + 0.3);
  }

  // Value cell
  doc.setFont('helvetica', 'bold');
  const valCellFit = fitPdfTextWithShrink(doc, data.amountFormatted, valColW - 6, 9.4, 7.4);
  doc.setFontSize(valCellFit.fontSize);
  doc.setTextColor(...model.ink);
  doc.text(valCellFit.text, pageW - margin - 3.5, rowY + rowH / 2 + 1.2, { align: 'right' });

  // TOTAL GERAL bar with Valor por Extenso cleanly aligned on the left
  const totalY = rowY + rowH + 0.6;
  const totalH = 7.4;
  doc.setFillColor(...model.totalBg);
  doc.setDrawColor(...(model.id === 'executivo' ? model.accent : model.ruleStrong));
  doc.setLineWidth(model.id === 'fundo_branco' ? 0.5 : 0.45);
  doc.roundedRect(margin, totalY, contentW, totalH, r, r, 'FD');

  const extensoLabel = `Por extenso: ${data.amountInWords}.`;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(6.8);
  doc.setTextColor(...(model.totalBarFilled ? ([226, 240, 252] as RGB) : model.muted));
  doc.text(fitPdfText(doc, extensoLabel, contentW - valColW - 34), margin + 3.5, totalY + 4.9);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.0);
  doc.setTextColor(...(model.totalBarFilled ? WHITE : model.primary));
  doc.text('TOTAL GERAL', margin + contentW - valColW - 4, totalY + 4.9, { align: 'right' });

  const totFit = fitPdfTextWithShrink(doc, data.amountFormatted, valColW - 6, 9.8, 7.6);
  doc.setFontSize(totFit.fontSize);
  doc.setTextColor(...(model.totalBarFilled ? WHITE : model.primary));
  doc.text(totFit.text, pageW - margin - 3.5, totalY + 5.0, { align: 'right' });

  // =========================================================================
  // 4. BOTTOM TWO INTEGRATED CARDS (Forma de Pagamento | Observações)
  // =========================================================================
  const bottomY = totalY + totalH + 2.6;
  const bottomH = 18.6;

  // Left: FORMA DE PAGAMENTO
  drawIntegratedCard(margin, bottomY, colW, bottomH, 'FORMA DE PAGAMENTO', 'primary');
  if (data.isPix) {
    drawPixDiamondMark(doc, margin + padX + 2.2, bottomY + cardHeadH + 3.6, 3.0, model.pixAccent);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...model.primary);
    doc.text(
      fitPdfText(doc, `PIX (${data.pixTypeLabel})`, innerW - 7),
      margin + padX + 6.0,
      bottomY + cardHeadH + 4.6,
    );

    const pillY = bottomY + cardHeadH + 6.3;
    doc.setFont('helvetica', 'bold');
    const pixFit = fitPdfTextWithShrink(doc, data.pixKey, innerW - 8, 7.3, 6.0);
    doc.setFontSize(pixFit.fontSize);
    const pillW = Math.min(innerW, Math.max(42, doc.getTextWidth(pixFit.text) + 10));
    doc.setFillColor(...(model.isWhiteEconomy ? WHITE : model.softSurface));
    doc.setDrawColor(...model.primary);
    doc.setLineWidth(0.32);
    doc.roundedRect(margin + padX, pillY, pillW, 5.2, r, r, 'FD');
    doc.setTextColor(...model.primary);
    doc.text(pixFit.text, margin + padX + pillW / 2, pillY + 3.6, { align: 'center' });

    if (data.pixBeneficiaryLine && bottomH >= 20) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(...model.muted);
      doc.text(fitPdfText(doc, data.pixBeneficiaryLine, innerW), margin + padX, bottomY + bottomH - 1.4);
    }
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...model.primary);
    doc.text(
      fitPdfText(doc, data.paymentMethod.toUpperCase(), innerW),
      margin + padX,
      bottomY + cardHeadH + 5.2,
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(...model.muted);
    doc.text(
      fitPdfText(
        doc,
        data.direction === 'pagamento'
          ? `Pagamento confirmado em ${data.issueDateFormatted}.`
          : `Recebimento confirmado em ${data.issueDateFormatted}.`,
        innerW,
      ),
      margin + padX,
      bottomY + cardHeadH + 9.8,
    );
  }

  // Right: OBSERVAÇÕES
  drawIntegratedCard(rightCardX, bottomY, colW, bottomH, 'OBSERVAÇÕES E QUITAÇÃO', 'secondary');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.0);
  doc.setTextColor(...model.ink);
  const obsLines = wrapPdfTextToBox(doc, data.observationText, innerW, 3);
  obsLines.forEach((ln, idx) => {
    doc.text(ln, rightCardX + padX, bottomY + cardHeadH + 4.4 + idx * 3.5);
  });

  // =========================================================================
  // 5. SPACIOUS CENTERED SIGNATURE BLOCK (Generous ~19.5mm gap between Date & Rule)
  // =========================================================================
  const footerH = data.footerSubline ? 9.6 : 7.6;
  const footerTopY = pageH - footerH;
  const sigBaseY = Math.min(bottomY + bottomH + 4.2, footerTopY - 28.0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...model.ink);
  doc.text(data.cityAndDate, pageW / 2, sigBaseY, { align: 'center' });

  const sigLineY = Math.min(sigBaseY + 19.5, footerTopY - 8.0);
  const actualGapMm = Number((sigLineY - sigBaseY).toFixed(2));
  doc.setDrawColor(...model.primary);
  doc.setLineWidth(0.34);
  doc.line(pageW / 2 - 40, sigLineY, pageW / 2 + 40, sigLineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.9);
  doc.setTextColor(...model.primary);
  doc.text(data.signature.name, pageW / 2, sigLineY + 3.6, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(...model.muted);
  doc.text(data.signature.roleLine, pageW / 2, sigLineY + 6.8, { align: 'center' });

  // =========================================================================
  // 6. CLEAN INSTITUTIONAL FOOTER
  // =========================================================================
  doc.setDrawColor(...model.ruleStrong);
  doc.setLineWidth(0.35);
  doc.line(margin, footerTopY, pageW - margin, footerTopY);
  if (model.headerStyle === 'executive_gold' || model.headerStyle === 'double_rule') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.24);
    doc.line(margin, footerTopY + 0.7, pageW - margin, footerTopY + 0.7);
  } else if (model.headerStyle === 'vibrant_ribbon') {
    doc.setDrawColor(...model.accent);
    doc.setLineWidth(0.35);
    doc.line(margin, footerTopY, margin + 46, footerTopY);
  }

  const fitFooter = (text: string, maxW: number): string => {
    if (doc.getTextWidth(text) <= maxW) return text;
    let out = text;
    while (out.length > 4 && doc.getTextWidth(`${out}...`) > maxW) {
      out = out.slice(0, -1);
    }
    return `${out}...`;
  };

  const line1Y = data.footerSubline ? footerTopY + 4.3 : footerTopY + 4.9;
  const line2Y = footerTopY + 7.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(...model.muted);
  if (data.footerAlignment === 'centro') {
    doc.text(fitFooter(data.footerLeft, contentW - 44), pageW / 2, line1Y, { align: 'center' });
  } else if (data.footerAlignment === 'direita') {
    doc.text(fitFooter(data.footerLeft, contentW - 40), pageW - margin, line1Y, { align: 'right' });
  } else {
    doc.text(fitFooter(data.footerLeft, contentW - 40), margin, line1Y);
  }

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...model.primary);
  if (data.footerAlignment === 'direita') {
    doc.text(data.footerRight, margin, line1Y);
  } else {
    doc.text(data.footerRight, pageW - margin, line1Y, { align: 'right' });
  }

  if (data.footerSubline) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(...model.muted);
    if (data.footerAlignment === 'centro') {
      doc.text(fitFooter(data.footerSubline, contentW), pageW / 2, line2Y, { align: 'center' });
    } else if (data.footerAlignment === 'direita') {
      doc.text(fitFooter(data.footerSubline, contentW), pageW - margin, line2Y, { align: 'right' });
    } else {
      doc.text(fitFooter(data.footerSubline, contentW), margin, line2Y);
    }
  }

  const manualSignaturePlacement = buildCenteredSignaturePlacementFromMm({
    page: 1,
    pageWidthMm: pageW,
    pageHeightMm: pageH,
    centerXMm: pageW / 2,
    dateBaselineMm: sigBaseY,
    sigLineYMm: sigLineY,
    slotWidthMm: 72,
  });

  const digitalSignaturePlacement: SignaturePlacement = {
    page: 1,
    xPercent: 60,
    yPercent: 81.5,
    widthPercent: 35,
    heightPercent: 10.0,
  };

  return {
    blob: doc.output('blob'),
    filename: data.filename,
    manualSignaturePlacement,
    digitalSignaturePlacement,
    signatureGapMm: actualGapMm,
    backgroundRgb: model.pageBg,
  };
}

export interface FinancialTitlePdfInput {
  direction: 'receber' | 'pagar';
  companyName: string;
  companyDoc?: string;
  companyContact?: string;
  counterpartyName: string;
  counterpartyDoc?: string;
  description: string;
  category?: string;
  documentoRef?: string;
  dueDate: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  statusLabel: string;
  paymentMethod?: string;
  pixType?: string;
  pixKey?: string;
  notes?: string;
  settledBy?: string;
  settledDate?: string | null;
}

/**
 * Generates an executive A5-landscape PDF preview for any Contas a Receber
 * (Demonstrativo de Cobrança) or Contas a Pagar (Demonstrativo de Obrigação)
 * so users can always click "Visualizar PDF" even before settlement.
 */
export function generateFinancialTitlePdf(
  input: FinancialTitlePdfInput,
): { blob: Blob; filename: string } {
  const pageW = RECEIPT_HALF_PAGE_WIDTH_MM;
  const pageH = RECEIPT_HALF_PAGE_HEIGHT_MM;
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [pageW, pageH],
  });

  const margin = 10;
  const contentW = pageW - margin * 2;
  const navy: RGB = [11, 31, 58];
  const gold: RGB = [200, 155, 60];
  const slate: RGB = [74, 94, 122];
  const dark: RGB = [15, 23, 42];
  const lightBg: RGB = [247, 250, 254];
  const border: RGB = [216, 225, 238];

  // Top executive navy bar
  doc.setFillColor(...navy);
  doc.rect(0, 0, pageW, 24, 'F');
  doc.setFillColor(...gold);
  doc.rect(0, 24, pageW, 1.4, 'F');

  const isRec = input.direction === 'receber';
  const docTitle = isRec
    ? 'DEMONSTRATIVO DE CONTA A RECEBER'
    : 'DEMONSTRATIVO DE CONTA A PAGAR';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(fitPdfText(doc, input.companyName || 'APEX Inteligência Empresarial', 120), margin, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(229, 189, 89);
  doc.text(docTitle, margin, 17.5);

  if (input.companyDoc || input.companyContact) {
    doc.setFontSize(7.2);
    doc.setTextColor(203, 213, 225);
    const meta = [input.companyDoc, input.companyContact].filter(Boolean).join(' · ');
    doc.text(fitPdfText(doc, meta, 120), margin, 21.8);
  }

  // Right status & value badge in header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(229, 189, 89);
  doc.text(input.statusLabel.toUpperCase(), pageW - margin, 10.5, { align: 'right' });

  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text(money(input.totalAmount), pageW - margin, 18, { align: 'right' });

  // Details block
  let y = 32;
  doc.setFillColor(...lightBg);
  doc.setDrawColor(...border);
  doc.roundedRect(margin, y, contentW, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...slate);
  doc.text(isRec ? 'CLIENTE / PAGADOR' : 'FORNECEDOR / BENEFICIÁRIO', margin + 4, y + 5.5);
  doc.text('VENCIMENTO', margin + 112, y + 5.5);
  doc.text('FORMA PREVISTA', margin + 148, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...dark);
  doc.text(fitPdfText(doc, input.counterpartyName || '—', 102), margin + 4, y + 12);

  doc.setFontSize(9.5);
  doc.text(formatDate(input.dueDate), margin + 112, y + 12);
  doc.text(fitPdfText(doc, input.paymentMethod || 'Pix', 36), margin + 148, y + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...slate);
  const partyMeta = [
    input.counterpartyDoc ? `Doc.: ${input.counterpartyDoc}` : '',
    input.category ? `Categoria: ${input.category}` : '',
    input.documentoRef ? `Ref.: ${input.documentoRef}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  doc.text(fitPdfText(doc, partyMeta || 'Sem documento de referência', contentW - 8), margin + 4, y + 19.5);

  // Description & financial summary
  y += 29;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...border);
  doc.roundedRect(margin, y, contentW, 38, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...slate);
  doc.text('DESCRIÇÃO DO LANÇAMENTO', margin + 4, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...dark);
  doc.text(fitPdfText(doc, input.description, contentW - 8), margin + 4, y + 13);

  // 3 value columns inside box
  const colY = y + 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...slate);
  doc.text('VALOR TOTAL', margin + 4, colY);
  doc.text('VALOR BAIXADO', margin + 62, colY);
  doc.text('SALDO EM ABERTO', margin + 122, colY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...dark);
  doc.text(money(input.totalAmount), margin + 4, colY + 6.5);
  doc.setTextColor(14, 122, 84);
  doc.text(money(input.paidAmount), margin + 62, colY + 6.5);
  doc.setTextColor(input.remainingAmount > 0 ? 185 : 14, input.remainingAmount > 0 ? 56 : 122, input.remainingAmount > 0 ? 44 : 84);
  doc.text(money(input.remainingAmount), margin + 122, colY + 6.5);

  if (input.settledBy) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...navy);
    const settledLine = `Baixado por: ${input.settledBy}${
      input.settledDate ? ` em ${formatDate(input.settledDate)}` : ''
    }`;
    doc.text(fitPdfText(doc, settledLine, contentW - 8), margin + 4, y + 34.5);
  }

  // Pix / Notes box
  y += 43;
  doc.setFillColor(...lightBg);
  doc.setDrawColor(...border);
  doc.roundedRect(margin, y, contentW, 24, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...slate);
  doc.text(
    isRec && input.pixKey ? 'DADOS PARA PAGAMENTO (PIX) E OBSERVAÇÕES' : 'OBSERVAÇÕES',
    margin + 4,
    y + 5.5,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...dark);
  const noteParts = [
    isRec && input.pixKey
      ? `Chave Pix (${input.pixType || 'Chave'}): ${input.pixKey}`
      : '',
    input.notes?.trim() || '',
  ].filter(Boolean);
  const noteStr =
    noteParts.join(' · ') ||
    (isRec
      ? 'Título a receber emitido via plataforma APEX Inteligência Empresarial.'
      : 'Obrigação financeira controlada via plataforma APEX Inteligência Empresarial.');
  const wrapped = doc.splitTextToSize(noteStr, contentW - 8) as string[];
  doc.text(wrapped.slice(0, 3), margin + 4, y + 11.5);

  // Footer
  doc.setDrawColor(...border);
  doc.line(margin, pageH - 12, pageW - margin, pageH - 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...slate);
  doc.text(
    'APEX Inteligência Empresarial · Plataforma de Gestão Contábil, Fiscal e Financeiro',
    margin,
    pageH - 7,
  );
  doc.text(`Emitido em ${formatDate(new Date().toISOString().slice(0, 10))}`, pageW - margin, pageH - 7, {
    align: 'right',
  });

  const cleanDesc = (input.description || 'titulo')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
  const prefix = isRec ? 'Conta-a-Receber' : 'Conta-a-Pagar';

  return {
    blob: doc.output('blob'),
    filename: `${prefix}-${cleanDesc || 'Titulo'}.pdf`,
  };
}

