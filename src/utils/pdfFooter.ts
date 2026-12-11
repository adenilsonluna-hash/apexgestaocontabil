import { jsPDF } from 'jspdf';
import { PdfFooterAlignment, PdfFooterConfig, ProviderConfig } from '../types/apex.js';
import { formatStructuredAddress } from './address.js';
import { formatEmissionDateTimeBr } from './reportIdentity.js';

export const DEFAULT_PDF_FOOTER: Required<PdfFooterConfig> = {
  ativo: true,
  textoPrincipal: '',
  textoSecundario: '',
  exibirContato: true,
  exibirEndereco: false,
  exibirNumeracao: true,
  alinhamento: 'esquerda',
};

export const normalizePdfFooterAlignment = (value?: string): PdfFooterAlignment => {
  if (value === 'centro' || value === 'direita' || value === 'esquerda') {
    return value;
  }
  return DEFAULT_PDF_FOOTER.alinhamento;
};

export const normalizePdfFooterConfig = (
  raw?: Partial<PdfFooterConfig> | null,
): Required<PdfFooterConfig> => ({
  ativo: raw?.ativo !== undefined ? Boolean(raw.ativo) : DEFAULT_PDF_FOOTER.ativo,
  textoPrincipal:
    typeof raw?.textoPrincipal === 'string'
      ? raw.textoPrincipal.replace(/\r?\n/g, ' ').trim().slice(0, 180)
      : DEFAULT_PDF_FOOTER.textoPrincipal,
  textoSecundario:
    typeof raw?.textoSecundario === 'string'
      ? raw.textoSecundario.replace(/\r?\n/g, ' ').trim().slice(0, 200)
      : DEFAULT_PDF_FOOTER.textoSecundario,
  exibirContato:
    raw?.exibirContato !== undefined ? Boolean(raw.exibirContato) : DEFAULT_PDF_FOOTER.exibirContato,
  exibirEndereco:
    raw?.exibirEndereco !== undefined
      ? Boolean(raw.exibirEndereco)
      : DEFAULT_PDF_FOOTER.exibirEndereco,
  exibirNumeracao:
    raw?.exibirNumeracao !== undefined
      ? Boolean(raw.exibirNumeracao)
      : DEFAULT_PDF_FOOTER.exibirNumeracao,
  alinhamento: normalizePdfFooterAlignment(raw?.alinhamento),
});

export interface ResolvedPdfFooter {
  enabled: boolean;
  line1: string;
  line2: string;
  hasCustomText: boolean;
  showPageNumber: boolean;
  alignment: PdfFooterAlignment;
}

const cleanPart = (value?: string | null): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

const dedupeParts = (parts: string[]): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const trimmed = cleanPart(part);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
};

export const resolvePdfFooterLines = (
  provider: ProviderConfig,
  fallbackLeft = '',
): ResolvedPdfFooter => {
  const cfg = normalizePdfFooterConfig(provider.pdfFooter);
  const safeFallback = cleanPart(fallbackLeft) || cleanPart(provider.nome);

  if (!cfg.ativo) {
    return {
      enabled: false,
      line1: safeFallback,
      line2: '',
      hasCustomText: false,
      showPageNumber: cfg.exibirNumeracao,
      alignment: cfg.alinhamento,
    };
  }

  const customMain = cleanPart(cfg.textoPrincipal);
  const customSub = cleanPart(cfg.textoSecundario);

  const autoParts: string[] = [];
  if (cfg.exibirContato) {
    const contact = [cleanPart(provider.contato), cleanPart(provider.email)]
      .filter(Boolean)
      .join(' · ');
    if (contact) autoParts.push(contact);
  }
  if (cfg.exibirEndereco) {
    const addr = cleanPart(
      formatStructuredAddress(provider.enderecoDetalhado, provider.endereco) || provider.endereco,
    );
    if (addr) autoParts.push(addr);
  }

  const hasCustomText = Boolean(customMain || customSub);
  const line1 = customMain || safeFallback;

  const secondaryCandidates = dedupeParts([
    customSub,
    ...autoParts,
  ]).filter((part) => !line1.toLowerCase().includes(part.toLowerCase()));

  const line2 = secondaryCandidates.join(' · ');

  return {
    enabled: true,
    line1,
    line2,
    hasCustomText,
    showPageNumber: cfg.exibirNumeracao,
    alignment: cfg.alinhamento,
  };
};

const fitSingleLine = (doc: jsPDF, raw: string, maxWidth: number): string => {
  const text = cleanPart(raw);
  if (!text) return '';
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 4 && doc.getTextWidth(`${cut}...`) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
};

export interface StampPdfFooterOptions {
  margin?: number;
  fallbackLeft?: string;
  pageLabel?: 'Página' | 'Folha';
  rightExtra?: string;
  borderColor?: [number, number, number];
  textColor?: [number, number, number];
  subTextColor?: [number, number, number];
  /** Optional standardized institutional audit trail fields */
  emissionDateTime?: string;
  actorName?: string;
  validationCode?: string;
  /** Set true only if caller already renders timestamp elsewhere and wants to suppress auto timestamp */
  suppressAutoTimestamp?: boolean;
}

export const stampPdfFooterOnAllPages = (
  doc: jsPDF,
  provider: ProviderConfig,
  options: StampPdfFooterOptions = {},
): ResolvedPdfFooter => {
  const resolved = resolvePdfFooterLines(provider, options.fallbackLeft);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = options.margin ?? 13;
  const contentW = pageWidth - margin * 2;
  const pageLabel = options.pageLabel ?? 'Página';
  const borderColor = options.borderColor ?? [224, 228, 236];
  const textColor = options.textColor ?? [75, 90, 115];
  const subTextColor = options.subTextColor ?? [108, 122, 146];

  const effectiveEmissionDateTime =
    options.emissionDateTime !== undefined
      ? options.emissionDateTime
      : options.suppressAutoTimestamp
        ? ''
        : formatEmissionDateTimeBr();

  const extraMeta = dedupeParts([
    effectiveEmissionDateTime ? `Emitido em ${effectiveEmissionDateTime}` : '',
    options.actorName ? `Responsável: ${options.actorName}` : '',
    options.validationCode ? `Validação: ${options.validationCode}` : '',
  ]);
  const combinedLine2 = dedupeParts([resolved.line2, ...extraMeta]).join(' · ');

  const totalPages = doc.getNumberOfPages();
  const hasTwoLines = Boolean((resolved.enabled && combinedLine2) || extraMeta.length > 0);
  const ruleY = hasTwoLines ? pageHeight - 15.5 : pageHeight - 13.5;
  const line1Y = hasTwoLines ? pageHeight - 10.8 : pageHeight - 8.5;
  const line2Y = pageHeight - 6.3;

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...borderColor);
    doc.setLineWidth(0.25);
    doc.line(margin, ruleY, pageWidth - margin, ruleY);

    const pageText = resolved.showPageNumber
      ? `${pageLabel} ${p} de ${totalPages}`
      : cleanPart(options.rightExtra);

    const reservedRight = pageText ? 34 : 0;

    if (resolved.line1) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(...textColor);

      if (resolved.alignment === 'centro') {
        const maxW = Math.max(60, contentW - reservedRight * 1.4);
        doc.text(fitSingleLine(doc, resolved.line1, maxW), pageWidth / 2, line1Y, {
          align: 'center',
        });
      } else if (resolved.alignment === 'direita') {
        const maxW = Math.max(60, contentW - reservedRight - 4);
        doc.text(fitSingleLine(doc, resolved.line1, maxW), pageWidth - margin, line1Y, {
          align: 'right',
        });
      } else {
        const maxW = Math.max(60, contentW - reservedRight - 4);
        doc.text(fitSingleLine(doc, resolved.line1, maxW), margin, line1Y);
      }
    }

    if (hasTwoLines && combinedLine2) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...subTextColor);

      if (resolved.alignment === 'centro') {
        doc.text(fitSingleLine(doc, combinedLine2, contentW), pageWidth / 2, line2Y, {
          align: 'center',
        });
      } else if (resolved.alignment === 'direita') {
        doc.text(fitSingleLine(doc, combinedLine2, contentW), pageWidth - margin, line2Y, {
          align: 'right',
        });
      } else {
        doc.text(fitSingleLine(doc, combinedLine2, contentW), margin, line2Y);
      }
    }

    if (pageText) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(...textColor);
      if (resolved.alignment === 'direita') {
        doc.text(pageText, margin, line1Y);
      } else {
        doc.text(pageText, pageWidth - margin, line1Y, { align: 'right' });
      }
    }
  }

  return resolved;
};
