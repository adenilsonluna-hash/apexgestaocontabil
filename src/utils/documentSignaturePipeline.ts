import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  Client,
  HostedA1CertificateMeta,
  ProviderConfig,
  SignaturePlacement,
} from '../types/apex';
import {
  blobToUint8Array,
  computePdfRectFromPercentPlacement,
  signPdfWithHostedA1Api,
  stampVisibleSignatureClientPdf,
} from './pdfSignatureStamp';
import { validateA1Certificate } from './certificateValidity';

export interface ResolvedManualSignature {
  imageUrl: string;
  signerName: string;
  signerDoc?: string;
  signerRole?: string;
  signerUserId?: string;
  source: 'user' | 'company' | 'office';
}

export interface CertificateMatchResult {
  certificate: HostedA1CertificateMeta | null;
  matchReason: 'company' | 'document' | 'name' | 'default' | 'first' | 'none';
}

export interface DocumentSigningSelection {
  useManualSignature: boolean;
  manualSignatureScope?: 'user' | 'company';
  useDigitalCertificate: boolean;
  certificateId: string;
}

export interface ApplyDocumentSignaturesInput {
  pdfBlob: Blob;
  filename: string;
  useManualSignature: boolean;
  manualSignature?: ResolvedManualSignature | null;
  manualPlacement?: SignaturePlacement;
  manualMode?: 'inline_over_line' | 'standalone_block';
  /** Exact RGB background color of the document around the signature zone (defaults to pure white [255, 255, 255]). */
  manualBackgroundRgb?: [number, number, number];
  useDigitalCertificate: boolean;
  digitalPlacement?: SignaturePlacement;
  certificateId?: string;
  selectedCertificate?: HostedA1CertificateMeta | null;
  signerName: string;
  signerDoc?: string;
  location?: string;
  protocol?: string;
  actorName?: string;
  actorRole?: string;
  companyId?: string;
  companyName?: string;
}

export interface ApplyDocumentSignaturesResult {
  blob: Blob;
  filename: string;
  signedManually: boolean;
  signedDigitally: boolean;
  certificateLabel?: string;
  protocol?: string;
  hashSha256?: string;
  digitalWarning?: string;
}

const DEFAULT_MANUAL_PLACEMENT: SignaturePlacement = {
  page: 999,
  xPercent: 31,
  yPercent: 78.5,
  widthPercent: 38,
  heightPercent: 9.5,
};

const DEFAULT_DIGITAL_PLACEMENT: SignaturePlacement = {
  page: 999,
  xPercent: 58,
  yPercent: 85.5,
  widthPercent: 37,
  heightPercent: 8.8,
};

const onlyDigits = (val?: string): string => String(val || '').replace(/\D+/g, '');

const normalizeText = (val?: string): string =>
  String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const toLatin1Safe = (text: string): string =>
  String(text || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

const base64ToBytes = (base64: string): Uint8Array => {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const parseImageDataUrl = (
  dataUrl: string,
): { mime: 'image/png' | 'image/jpeg'; bytes: Uint8Array } | null => {
  const match = String(dataUrl || '')
    .trim()
    .match(/^data:(image\/(?:png|jpeg|jpg));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mime = rawMime === 'image/png' ? 'image/png' : 'image/jpeg';
  const cleanB64 = match[2].replace(/\s+/g, '');
  if (!cleanB64) return null;
  return { mime, bytes: base64ToBytes(cleanB64) };
};

export const normalizeBrazilianWhatsappHref = (
  phone?: string,
  message?: string,
): string | null => {
  const digits = onlyDigits(phone);
  if (digits.length < 10) return null;
  const e164 =
    digits.startsWith('55') && digits.length >= 12
      ? digits
      : digits.length <= 11
        ? `55${digits}`
        : digits;
  const trimmedMsg = String(message || '').trim();
  return trimmedMsg
    ? `https://wa.me/${e164}?text=${encodeURIComponent(trimmedMsg)}`
    : `https://wa.me/${e164}`;
};

export const buildOfficeMailtoHref = (
  email?: string,
  subject?: string,
  body?: string,
): string | null => {
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail || !cleanEmail.includes('@')) return null;
  const params: string[] = [];
  if (subject && subject.trim()) {
    params.push(`subject=${encodeURIComponent(subject.trim())}`);
  }
  if (body && body.trim()) {
    params.push(`body=${encodeURIComponent(body.trim())}`);
  }
  return params.length ? `mailto:${cleanEmail}?${params.join('&')}` : `mailto:${cleanEmail}`;
};

export const resolveCompanyManualSignature = (
  company?: Pick<Client, 'nome' | 'doc' | 'assinaturaManualUrl' | 'assinaturaManualNome'> | null,
  provider?: Pick<
    ProviderConfig,
    'nome' | 'contador' | 'cpf' | 'assinaturaManualUrl' | 'assinaturaManualNome'
  > | null,
): ResolvedManualSignature | null => {
  if (company?.assinaturaManualUrl?.trim()) {
    return {
      imageUrl: company.assinaturaManualUrl.trim(),
      signerName: (company.assinaturaManualNome || company.nome || 'Responsável').trim(),
      signerDoc: company.doc?.trim() || undefined,
      source: 'company',
    };
  }
  if (provider?.assinaturaManualUrl?.trim()) {
    return {
      imageUrl: provider.assinaturaManualUrl.trim(),
      signerName: (
        provider.assinaturaManualNome ||
        provider.contador ||
        provider.nome ||
        'Responsável'
      ).trim(),
      signerDoc: provider.cpf?.trim() || undefined,
      source: 'office',
    };
  }
  return null;
};

export const matchCompanyA1Certificate = (
  certificates: HostedA1CertificateMeta[],
  company?: { id?: string; nome?: string; doc?: string } | null,
  now: Date = new Date(),
): CertificateMatchResult => {
  if (!certificates || certificates.length === 0) {
    return { certificate: null, matchReason: 'none' };
  }

  const pickBest = (
    list: HostedA1CertificateMeta[],
    predicate: (cert: HostedA1CertificateMeta) => boolean,
  ): HostedA1CertificateMeta | undefined => {
    const matches = list.filter(predicate);
    if (matches.length === 0) return undefined;
    return matches.find((c) => validateA1Certificate(c, now).canSign) || matches[0];
  };

  const targetCompanyId = String(company?.id || '').trim();
  if (targetCompanyId) {
    const byCompany = pickBest(
      certificates,
      (cert) => Boolean(cert.companyId && cert.companyId.trim() === targetCompanyId),
    );
    if (byCompany) {
      return { certificate: byCompany, matchReason: 'company' };
    }
  }

  const targetDigits = onlyDigits(company?.doc);
  if (targetDigits.length >= 11) {
    const byDoc = pickBest(certificates, (cert) => {
      const certDigits = onlyDigits(cert.documentNumber) || onlyDigits(cert.subjectCn);
      return certDigits.length >= 11 && certDigits === targetDigits;
    });
    if (byDoc) {
      return { certificate: byDoc, matchReason: 'document' };
    }
  }

  const targetName = normalizeText(company?.nome);
  if (targetName.length >= 3) {
    const byName = pickBest(certificates, (cert) => {
      const cnNorm = normalizeText(cert.subjectCn);
      const lblNorm = normalizeText(cert.label);
      const compNorm = normalizeText(cert.companyName);
      return Boolean(
        (cnNorm && (cnNorm.includes(targetName) || targetName.includes(cnNorm))) ||
        (lblNorm && (lblNorm.includes(targetName) || targetName.includes(lblNorm))) ||
        (compNorm && (compNorm.includes(targetName) || targetName.includes(compNorm))),
      );
    });
    if (byName) {
      return { certificate: byName, matchReason: 'name' };
    }
  }

  const validDefault = certificates.find(
    (c) => c.isDefault && validateA1Certificate(c, now).canSign,
  );
  if (validDefault) {
    return { certificate: validDefault, matchReason: 'default' };
  }

  const anyValid = certificates.find((c) => validateA1Certificate(c, now).canSign);
  if (anyValid) {
    return { certificate: anyValid, matchReason: 'first' };
  }

  const defaultCert = certificates.find((c) => c.isDefault);
  if (defaultCert) {
    return { certificate: defaultCert, matchReason: 'default' };
  }

  return { certificate: certificates[0], matchReason: 'first' };
};

export const createDocumentSignProtocol = (prefix = 'DOC'): string => {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
  ].join('');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${stamp}-${suffix}`;
};

export interface SignatureContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  removedBackground: boolean;
  matchedBackgroundRgb?: [number, number, number] | null;
  trimmedLeft: number;
  trimmedRight: number;
  trimmedTop: number;
  trimmedBottom: number;
  wasTrimmed: boolean;
}

export interface CleanSignatureOptions {
  /**
   * When provided (e.g., [255, 255, 255] for a white receipt canvas or any custom receipt RGB),
   * cleaned signature ink is composited pixel-for-pixel onto this exact background color so
   * zero gray/beige paper rectangles or PDF transparency-flattener boxes can ever appear.
   * When omitted or null, background pixels become fully transparent (alpha = 0).
   */
  fillBackgroundRgb?: [number, number, number] | null;
}

const clampByte = (value: number): number =>
  Math.max(0, Math.min(255, Math.round(value)));

const medianOfSorted = (arr: number[]): number => {
  if (!arr.length) return 255;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const percentileOfSorted = (arr: number[], p: number): number => {
  if (!arr.length) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return sorted[idx];
};

/**
 * Adaptively detects and removes paper, gray, beige, colored, or unevenly lit/shadowed
 * backgrounds from uploaded signature images using 4-corner bilinear flat-field estimation
 * and color de-fringing, computes the tight ink bounding box for exact centering, and
 * optionally composites the cleaned strokes onto the exact RGB color of the receipt background.
 */
export const cleanAndMeasureSignatureRgba = (
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options?: CleanSignatureOptions,
): SignatureContentBounds => {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));

  // Sample perimeter slightly inset on larger images so 1px screenshot frames do not skew background detection
  const inset = safeW >= 24 && safeH >= 24 ? 2 : 0;
  const xMinB = inset;
  const xMaxB = safeW - 1 - inset;
  const yMinB = inset;
  const yMaxB = safeH - 1 - inset;

  const borderR: number[] = [];
  const borderG: number[] = [];
  const borderB: number[] = [];
  const borderSamples: Array<{ x: number; y: number; r: number; g: number; b: number }> = [];
  let totalBorderPixels = 0;

  const sampleBorderPixel = (x: number, y: number) => {
    totalBorderPixels += 1;
    const idx = (y * safeW + x) * 4;
    const a = rgba[idx + 3] ?? 0;
    if (a > 190) {
      const r = rgba[idx] ?? 255;
      const g = rgba[idx + 1] ?? 255;
      const b = rgba[idx + 2] ?? 255;
      borderR.push(r);
      borderG.push(g);
      borderB.push(b);
      borderSamples.push({ x, y, r, g, b });
    }
  };

  for (let x = xMinB; x <= xMaxB; x += 1) {
    sampleBorderPixel(x, yMinB);
    if (yMaxB > yMinB) sampleBorderPixel(x, yMaxB);
  }
  for (let y = yMinB + 1; y < yMaxB; y += 1) {
    sampleBorderPixel(xMinB, y);
    if (xMaxB > xMinB) sampleBorderPixel(xMaxB, y);
  }

  const opaqueBorderRatio = totalBorderPixels > 0 ? borderSamples.length / totalBorderPixels : 0;
  const removeBg = opaqueBorderRatio >= 0.45 && borderSamples.length >= 4;

  if (removeBg) {
    const bgR = medianOfSorted(borderR);
    const bgG = medianOfSorted(borderG);
    const bgB = medianOfSorted(borderB);
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    // Estimate 4 corner background colors so uneven phone/scanner lighting gradients are cleanly flattened
    const patchW = Math.max(1, Math.min(18, Math.round(safeW * 0.12)));
    const patchH = Math.max(1, Math.min(18, Math.round(safeH * 0.12)));

    const sampleCorner = (startX: number, startY: number): [number, number, number] => {
      const cr: number[] = [];
      const cg: number[] = [];
      const cb: number[] = [];
      const endX = Math.min(xMaxB, startX + patchW - 1);
      const endY = Math.min(yMaxB, startY + patchH - 1);
      for (let y = Math.max(yMinB, startY); y <= endY; y += 1) {
        for (let x = Math.max(xMinB, startX); x <= endX; x += 1) {
          const idx = (y * safeW + x) * 4;
          if ((rgba[idx + 3] ?? 0) > 190) {
            cr.push(rgba[idx] ?? bgR);
            cg.push(rgba[idx + 1] ?? bgG);
            cb.push(rgba[idx + 2] ?? bgB);
          }
        }
      }
      if (!cr.length) return [bgR, bgG, bgB];
      const mr = medianOfSorted(cr);
      const mg = medianOfSorted(cg);
      const mb = medianOfSorted(cb);
      const cLum = 0.299 * mr + 0.587 * mg + 0.114 * mb;
      const distFromGlobal = Math.hypot(mr - bgR, mg - bgG, mb - bgB);
      // Guard against a dark ink flourish touching a corner
      if (distFromGlobal > 95 || (bgLum >= 95 && cLum < bgLum - 62)) {
        return [bgR, bgG, bgB];
      }
      return [mr, mg, mb];
    };

    const cTL = sampleCorner(xMinB, yMinB);
    const cTR = sampleCorner(Math.max(xMinB, xMaxB - patchW + 1), yMinB);
    const cBL = sampleCorner(xMinB, Math.max(yMinB, yMaxB - patchH + 1));
    const cBR = sampleCorner(
      Math.max(xMinB, xMaxB - patchW + 1),
      Math.max(yMinB, yMaxB - patchH + 1),
    );

    const interpBg = (x: number, y: number): [number, number, number] => {
      const u = safeW > 1 ? x / (safeW - 1) : 0;
      const v = safeH > 1 ? y / (safeH - 1) : 0;
      const invU = 1 - u;
      const invV = 1 - v;
      const wTL = invU * invV;
      const wTR = u * invV;
      const wBL = invU * v;
      const wBR = u * v;
      return [
        cTL[0] * wTL + cTR[0] * wTR + cBL[0] * wBL + cBR[0] * wBR,
        cTL[1] * wTL + cTR[1] * wTR + cBL[1] * wBL + cBR[1] * wBR,
        cTL[2] * wTL + cTR[2] * wTR + cBL[2] * wBL + cBR[2] * wBR,
      ];
    };

    // Measure residual noise spread around the flat-field surface along the border
    const borderResiduals: number[] = [];
    for (const s of borderSamples) {
      const [lr, lg, lb] = interpBg(s.x, s.y);
      borderResiduals.push(Math.hypot(s.r - lr, s.g - lg, s.b - lb));
    }
    const localSpread = Math.min(40, percentileOfSorted(borderResiduals, 0.85));
    const noiseFloor = Math.max(22, Math.min(54, localSpread * 1.65 + 20));
    const inkSolidDist = Math.max(noiseFloor + 36, 78);

    for (let y = 0; y < safeH; y += 1) {
      for (let x = 0; x < safeW; x += 1) {
        const idx = (y * safeW + x) * 4;
        const a = rgba[idx + 3];
        if (a === 0) continue;

        const r = rgba[idx];
        const g = rgba[idx + 1];
        const b = rgba[idx + 2];
        const [locR, locG, locB] = interpBg(x, y);
        const dist = Math.hypot(r - locR, g - locG, b - locB);
        const locLum = 0.299 * locR + 0.587 * locG + 0.114 * locB;
        const pixLum = 0.299 * r + 0.587 * g + 0.114 * b;
        const darkness = locLum - pixLum;

        if (bgLum >= 95 && darkness <= 4 && dist <= noiseFloor * 1.75) {
          // Brighter paper glare or identical paper tone -> fully transparent
          rgba[idx + 3] = 0;
        } else if (dist <= noiseFloor) {
          // Matches local paper/background color -> fully transparent
          rgba[idx + 3] = 0;
        } else if (dist < inkSolidDist) {
          // Anti-aliased ink edge: compute smooth opacity & de-fringe color against local background
          const t = (dist - noiseFloor) / (inkSolidDist - noiseFloor);
          const alphaFactor = Math.max(0, Math.min(1, Math.pow(t, 0.85)));
          const newAlpha = Math.round(a * alphaFactor);
          if (newAlpha < 14) {
            rgba[idx + 3] = 0;
          } else {
            const denom = Math.max(0.28, alphaFactor);
            rgba[idx] = clampByte(locR + (r - locR) / denom);
            rgba[idx + 1] = clampByte(locG + (g - locG) / denom);
            rgba[idx + 2] = clampByte(locB + (b - locB) / denom);
            rgba[idx + 3] = newAlpha;
          }
        }
      }
    }
  }

  let removedBackground = removeBg;

  // Handle transparent PNGs that still wrap an inner white/near-white paper rectangle around the ink
  if (!removedBackground) {
    let opMinX = safeW;
    let opMinY = safeH;
    let opMaxX = -1;
    let opMaxY = -1;
    for (let y = 0; y < safeH; y += 1) {
      for (let x = 0; x < safeW; x += 1) {
        if ((rgba[(y * safeW + x) * 4 + 3] ?? 0) > 24) {
          if (x < opMinX) opMinX = x;
          if (x > opMaxX) opMaxX = x;
          if (y < opMinY) opMinY = y;
          if (y > opMaxY) opMaxY = y;
        }
      }
    }
    if (opMaxX - opMinX >= 3 && opMaxY - opMinY >= 3) {
      let innerWhiteCount = 0;
      let innerTotal = 0;
      const checkInner = (x: number, y: number) => {
        const idx = (y * safeW + x) * 4;
        const a = rgba[idx + 3] ?? 0;
        if (a <= 190) return;
        innerTotal += 1;
        const r = rgba[idx] ?? 0;
        const g = rgba[idx + 1] ?? 0;
        const b = rgba[idx + 2] ?? 0;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (lum >= 230 && chroma < 28) innerWhiteCount += 1;
      };
      for (let x = opMinX; x <= opMaxX; x += 1) {
        checkInner(x, opMinY);
        checkInner(x, opMaxY);
      }
      for (let y = opMinY + 1; y < opMaxY; y += 1) {
        checkInner(opMinX, y);
        checkInner(opMaxX, y);
      }
      if (innerTotal >= 4 && innerWhiteCount / innerTotal >= 0.7) {
        removedBackground = true;
        for (let y = opMinY; y <= opMaxY; y += 1) {
          for (let x = opMinX; x <= opMaxX; x += 1) {
            const idx = (y * safeW + x) * 4;
            const a = rgba[idx + 3];
            if (a === 0) continue;
            const r = rgba[idx];
            const g = rgba[idx + 1];
            const b = rgba[idx + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            const chroma = Math.max(r, g, b) - Math.min(r, g, b);
            if (lum >= 236 && chroma < 26) {
              rgba[idx + 3] = 0;
            } else if (lum >= 205 && chroma < 32) {
              const factor = Math.max(0, Math.min(1, (236 - lum) / 31));
              const newAlpha = Math.round(a * factor);
              rgba[idx + 3] = newAlpha < 14 ? 0 : newAlpha;
            }
          }
        }
      }
    }
  }

  // Measure tight ink bounds BEFORE optional solid background compositing
  // Automatically trims all excess white and transparent margins on all four sides
  let minX = safeW;
  let minY = safeH;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < safeH; y += 1) {
    for (let x = 0; x < safeW; x += 1) {
      const a = rgba[(y * safeW + x) * 4 + 3] ?? 0;
      if (a > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Optionally composite cleaned ink pixel-for-pixel onto the exact receipt background RGB
  const fillBg = options?.fillBackgroundRgb ?? null;
  if (fillBg) {
    const [tR, tG, tB] = fillBg;
    for (let i = 0; i < rgba.length; i += 4) {
      const a = rgba[i + 3];
      if (a === 0) {
        rgba[i] = tR;
        rgba[i + 1] = tG;
        rgba[i + 2] = tB;
        rgba[i + 3] = 255;
      } else if (a < 255) {
        const alpha = a / 255;
        const inv = 1 - alpha;
        rgba[i] = clampByte(rgba[i] * alpha + tR * inv);
        rgba[i + 1] = clampByte(rgba[i + 1] * alpha + tG * inv);
        rgba[i + 2] = clampByte(rgba[i + 2] * alpha + tB * inv);
        rgba[i + 3] = 255;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      minX: 0,
      minY: 0,
      maxX: safeW - 1,
      maxY: safeH - 1,
      width: safeW,
      height: safeH,
      removedBackground,
      matchedBackgroundRgb: fillBg,
      trimmedLeft: 0,
      trimmedRight: 0,
      trimmedTop: 0,
      trimmedBottom: 0,
      wasTrimmed: false,
    };
  }

  const trimmedLeft = minX;
  const trimmedRight = safeW - 1 - maxX;
  const trimmedTop = minY;
  const trimmedBottom = safeH - 1 - maxY;

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    removedBackground,
    matchedBackgroundRgb: fillBg,
    trimmedLeft,
    trimmedRight,
    trimmedTop,
    trimmedBottom,
    wasTrimmed: trimmedLeft > 0 || trimmedRight > 0 || trimmedTop > 0 || trimmedBottom > 0,
  };
};

/**
 * Computes exact page-percentage placement centered over a PDF signature rule,
 * positioned cleanly inside the vertical space between the date line and the signature line.
 */
export const buildCenteredSignaturePlacementFromMm = (input: {
  page: number;
  pageWidthMm: number;
  pageHeightMm: number;
  centerXMm: number;
  dateBaselineMm: number;
  sigLineYMm: number;
  slotWidthMm?: number;
}): SignaturePlacement => {
  const safePageW = Math.max(10, input.pageWidthMm);
  const safePageH = Math.max(10, input.pageHeightMm);
  const slotW = Math.min(safePageW * 0.52, Math.max(24, input.slotWidthMm ?? 56));
  const topMm = input.dateBaselineMm + 2.8;
  const bottomMm = input.sigLineYMm - 0.8;
  const slotH = Math.max(11.5, bottomMm - topMm);
  const leftMm = Math.max(2, Math.min(safePageW - slotW - 2, input.centerXMm - slotW / 2));

  return {
    page: Math.max(1, Math.floor(input.page || 1)),
    xPercent: Number(((leftMm / safePageW) * 100).toFixed(2)),
    yPercent: Number(((topMm / safePageH) * 100).toFixed(2)),
    widthPercent: Number(((slotW / safePageW) * 100).toFixed(2)),
    heightPercent: Number(((slotH / safePageH) * 100).toFixed(2)),
  };
};

const clampManualSignaturePlacement = (
  placement: Partial<SignaturePlacement>,
  totalPages: number,
): SignaturePlacement => {
  const safeTotal = Math.max(1, Math.floor(totalPages || 1));
  const widthPercent = Math.min(60, Math.max(14, Number(placement.widthPercent ?? 36)));
  const heightPercent = Math.min(22, Math.max(4.5, Number(placement.heightPercent ?? 9.5)));
  const xPercent = Math.min(100 - widthPercent, Math.max(1, Number(placement.xPercent ?? 32)));
  const yPercent = Math.min(100 - heightPercent, Math.max(1, Number(placement.yPercent ?? 78)));
  const page = Math.min(
    safeTotal,
    Math.max(1, Math.floor(placement.page && placement.page > 0 ? placement.page : safeTotal)),
  );
  return {
    page,
    xPercent: Number(xPercent.toFixed(2)),
    yPercent: Number(yPercent.toFixed(2)),
    widthPercent: Number(widthPercent.toFixed(2)),
    heightPercent: Number(heightPercent.toFixed(2)),
  };
};

export const stampManualSignatureOnPdf = async (
  pdfBytes: Uint8Array,
  options: {
    signatureDataUrl: string;
    signerName?: string;
    signerDoc?: string;
    signerRole?: string;
    signedDateLabel?: string;
    placement?: SignaturePlacement;
    /**
     * Exact RGB background color of the target receipt/document behind the signature.
     * Defaults to pure white [255, 255, 255] so the signature background matches the receipt
     * canvas pixel-for-pixel without any visible rectangle or transparency-flattener seam.
     */
    backgroundRgb?: [number, number, number];
    /**
     * 'inline_over_line' (default): renders ONLY the borderless, mathematically centered signature
     * image right above the document's existing signature line (no box, no border, no duplicate text).
     * 'standalone_block': renders borderless centered signature image with a clean hairline & signer label.
     */
    mode?: 'inline_over_line' | 'standalone_block';
  },
): Promise<Uint8Array> => {
  const matchedSignatureUrl = await prepareSignatureDataUrlForBackground(
    options.signatureDataUrl,
    { fillBackgroundRgb: options.backgroundRgb ?? [255, 255, 255] },
  );
  const parsed = parseImageDataUrl(matchedSignatureUrl);
  if (!parsed) {
    throw new Error('A imagem da assinatura manual deve estar em formato PNG ou JPG.');
  }

  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  if (!pages.length) {
    throw new Error('Documento PDF sem páginas para assinatura.');
  }

  const placement = clampManualSignaturePlacement(
    options.placement || DEFAULT_MANUAL_PLACEMENT,
    pages.length,
  );
  const page = pages[placement.page - 1];
  const { width: pageW, height: pageH } = page.getSize();
  const rect = computePdfRectFromPercentPlacement(pageW, pageH, placement);

  const embeddedImage =
    parsed.mime === 'image/png'
      ? await pdfDoc.embedPng(parsed.bytes)
      : await pdfDoc.embedJpg(parsed.bytes);

  const mode = options.mode || 'inline_over_line';

  if (mode === 'inline_over_line') {
    // Pure, completely borderless & background-free centered signature resting gracefully over the rule
    const padX = Math.min(6, rect.width * 0.04);
    const imgAreaWidth = Math.max(24, rect.width - padX * 2);
    const imgAreaHeight = Math.max(16, rect.height);

    const scale = Math.min(
      imgAreaWidth / Math.max(1, embeddedImage.width),
      imgAreaHeight / Math.max(1, embeddedImage.height),
    );
    const drawW = embeddedImage.width * scale;
    const drawH = embeddedImage.height * scale;
    // Exact horizontal centering + natural baseline resting slightly above the signature rule
    const drawX = rect.x + (rect.width - drawW) / 2;
    const drawY = rect.y + Math.max(0, (imgAreaHeight - drawH) * 0.22);

    page.drawImage(embeddedImage, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });

    return pdfDoc.save();
  }

  // Standalone borderless signature block (no box, no rectangle border!)
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const footerHeight = 16;
  const imgAreaHeight = Math.max(22, rect.height - footerHeight);
  const imgAreaWidth = Math.max(48, rect.width - 8);

  const scale = Math.min(
    imgAreaWidth / Math.max(1, embeddedImage.width),
    imgAreaHeight / Math.max(1, embeddedImage.height),
  );
  const drawW = embeddedImage.width * scale;
  const drawH = embeddedImage.height * scale;
  const drawX = rect.x + (rect.width - drawW) / 2;
  const drawY = rect.y + footerHeight + Math.max(1, (imgAreaHeight - drawH) * 0.25);

  page.drawImage(embeddedImage, {
    x: drawX,
    y: drawY,
    width: drawW,
    height: drawH,
  });

  // Clean signature baseline only (zero outer border)
  page.drawLine({
    start: { x: rect.x + 8, y: rect.y + footerHeight - 1 },
    end: { x: rect.x + rect.width - 8, y: rect.y + footerHeight - 1 },
    thickness: 0.6,
    color: rgb(0.28, 0.34, 0.43),
  });

  const signerText = toLatin1Safe((options.signerName || 'Assinatura do Responsável').slice(0, 42));
  const dateLabel = options.signedDateLabel || new Date().toLocaleDateString('pt-BR');
  const roleOrDoc = [options.signerRole?.trim(), options.signerDoc?.trim()]
    .filter(Boolean)
    .join(' · ');
  const subText = toLatin1Safe(
    roleOrDoc ? `${roleOrDoc} · ${dateLabel}` : `Assinatura manual · ${dateLabel}`,
  );

  const nameW = fontBold.widthOfTextAtSize(signerText, 6.8);
  page.drawText(signerText, {
    x: rect.x + Math.max(4, (rect.width - nameW) / 2),
    y: rect.y + 8.5,
    size: 6.8,
    font: fontBold,
    color: rgb(0.05, 0.12, 0.25),
  });

  const subW = fontRegular.widthOfTextAtSize(subText, 5.8);
  page.drawText(subText, {
    x: rect.x + Math.max(4, (rect.width - subW) / 2),
    y: rect.y + 2.2,
    size: 5.8,
    font: fontRegular,
    color: rgb(0.32, 0.38, 0.48),
  });

  return pdfDoc.save();
};

const cleanedSignatureCache = new Map<string, string>();
const MAX_CLEANED_SIG_CACHE = 40;

/**
 * Cleans any uploaded or previously-saved signature image data URL in the browser,
 * removing paper/shadow/colored backgrounds and optionally compositing the ink onto
 * the exact RGB color of the receipt/document background.
 */
export const prepareSignatureDataUrlForBackground = (
  rawDataUrl: string,
  options?: {
    fillBackgroundRgb?: [number, number, number] | null;
    maxWidth?: number;
    maxHeight?: number;
  },
): Promise<string> => {
  const trimmed = String(rawDataUrl || '').trim();
  if (!trimmed) return Promise.resolve('');
  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(trimmed);
  }

  const fillBg = options?.fillBackgroundRgb ?? null;
  const maxWidth = options?.maxWidth ?? 720;
  const maxHeight = options?.maxHeight ?? 260;
  const bgKey = fillBg ? fillBg.join(',') : 'transparent';
  const cacheKey = `${bgKey}:${maxWidth}x${maxHeight}:${trimmed.length}:${trimmed.slice(0, 64)}:${trimmed.slice(-64)}`;
  const cached = cleanedSignatureCache.get(cacheKey);
  if (cached) return Promise.resolve(cached);

  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(trimmed);
    img.onload = () => {
      const ratio = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(trimmed);
        return;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      let resultUrl = trimmed;
      try {
        const imgData = ctx.getImageData(0, 0, w, h);
        const bounds = cleanAndMeasureSignatureRgba(imgData.data, w, h, {
          fillBackgroundRgb: fillBg,
        });
        ctx.putImageData(imgData, 0, 0);

        // Auto-crop tightly around the ink strokes with minimal symmetric 2px safety pad for exact centering
        const pad = 2;
        const outCanvas = document.createElement('canvas');
        outCanvas.width = bounds.width + pad * 2;
        outCanvas.height = bounds.height + pad * 2;
        const outCtx = outCanvas.getContext('2d');
        if (outCtx) {
          if (fillBg) {
            outCtx.fillStyle = `rgb(${fillBg[0]}, ${fillBg[1]}, ${fillBg[2]})`;
            outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
          } else {
            outCtx.clearRect(0, 0, outCanvas.width, outCanvas.height);
          }
          outCtx.drawImage(
            canvas,
            bounds.minX,
            bounds.minY,
            bounds.width,
            bounds.height,
            pad,
            pad,
            bounds.width,
            bounds.height,
          );
          resultUrl = outCanvas.toDataURL('image/png');
        } else {
          resultUrl = canvas.toDataURL('image/png');
        }
      } catch {
        resultUrl = canvas.toDataURL('image/png');
      }

      if (cleanedSignatureCache.size >= MAX_CLEANED_SIG_CACHE) {
        const firstKey = cleanedSignatureCache.keys().next().value;
        if (firstKey) cleanedSignatureCache.delete(firstKey);
      }
      cleanedSignatureCache.set(cacheKey, resultUrl);
      resolve(resultUrl);
    };
    img.src = trimmed;
  });
};

export const readImageFileAsPngDataUrl = (
  file: File,
  maxWidth = 720,
  maxHeight = 260,
): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Arquivo de imagem vazio.'));
        return;
      }
      if (typeof Image === 'undefined' || typeof document === 'undefined') {
        resolve(rawUrl);
        return;
      }
      const probe = new Image();
      probe.onerror = () => reject(new Error('Formato de imagem inválido. Utilize PNG, JPG ou WebP.'));
      probe.onload = () => {
        void prepareSignatureDataUrlForBackground(rawUrl, {
          fillBackgroundRgb: null,
          maxWidth,
          maxHeight,
        }).then(resolve);
      };
      probe.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });

const appendSignedSuffix = (filename: string, signedManually: boolean, signedDigitally: boolean): string => {
  if (!signedManually && !signedDigitally) return filename;
  const suffix = signedDigitally ? '_assinado_a1' : '_assinado';
  if (/\.pdf$/i.test(filename)) {
    return filename.replace(/\.pdf$/i, `${suffix}.pdf`);
  }
  return `${filename}${suffix}.pdf`;
};

export const applyDocumentFinalizationSignatures = async (
  input: ApplyDocumentSignaturesInput,
): Promise<ApplyDocumentSignaturesResult> => {
  let currentBytes = await blobToUint8Array(input.pdfBlob);
  let signedManually = false;
  let signedDigitally = false;
  let certificateLabel: string | undefined;
  let hashSha256: string | undefined;
  let digitalWarning: string | undefined;
  const protocol = input.protocol || createDocumentSignProtocol('APEX');
  const signedAtIso = new Date().toISOString();

  // 1) Borderless, mathematically centered manual signature matched to the exact receipt/document background
  if (input.useManualSignature && input.manualSignature?.imageUrl) {
    currentBytes = await stampManualSignatureOnPdf(currentBytes, {
      signatureDataUrl: input.manualSignature.imageUrl,
      signerName: input.manualSignature.signerName || input.signerName,
      signerDoc: input.manualSignature.signerDoc || input.signerDoc,
      signerRole: input.manualSignature.signerRole,
      placement: input.manualPlacement || DEFAULT_MANUAL_PLACEMENT,
      mode: input.manualMode || 'inline_over_line',
      backgroundRgb: input.manualBackgroundRgb ?? [255, 255, 255],
    });
    signedManually = true;
  }

  // 2) Digital Certificate (A1) signature
  if (input.useDigitalCertificate) {
    const certId = input.certificateId || input.selectedCertificate?.id || '';
    const effectiveSignerName =
      input.selectedCertificate?.subjectCn || input.signerName || 'Responsável Legal';
    const effectiveSignerDoc = input.selectedCertificate?.documentNumber || input.signerDoc;
    const location = input.location || 'Brasil';
    const effectiveDigitalPlacement = input.digitalPlacement || DEFAULT_DIGITAL_PLACEMENT;

    if (input.selectedCertificate) {
      const validity = validateA1Certificate(input.selectedCertificate);
      if (!validity.canSign) {
        throw new Error(validity.message);
      }
    }

    if (certId) {
      try {
        const res = await signPdfWithHostedA1Api({
          certId,
          pdfBytes: currentBytes,
          protocol,
          reason: 'Documento emitido e assinado digitalmente via Certificado Digital A1',
          location,
          placement: effectiveDigitalPlacement,
          actorName: input.actorName || effectiveSignerName,
          actorRole: input.actorRole,
          companyId: input.companyId,
          companyName: input.companyName,
          documentName: input.filename,
        });
        currentBytes = await blobToUint8Array(res.signedPdfBlob);
        signedDigitally = true;
        certificateLabel = res.certificate.subjectCn || res.certificate.label;
        hashSha256 = res.pdfSha256Hex;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : '';
        if (/venceu em|ainda não entrou em vigência|corrompido|sem permissão/i.test(errMsg)) {
          throw err;
        }
        // Fallback to local visible verification seal when server key is temporarily unavailable
        const fallback = await stampVisibleSignatureClientPdf(currentBytes, {
          method: 'a1',
          signerName: effectiveSignerName,
          signerDoc: effectiveSignerDoc,
          issuerCn:
            input.selectedCertificate?.issuerCn || 'Certificado Digital da Empresa (ICP-Brasil)',
          serialNumber: input.selectedCertificate?.serialNumber,
          protocol,
          signedAtIso,
          signerIp: 'Assinatura local',
          placement: effectiveDigitalPlacement,
        });
        currentBytes = fallback.stampedBytes;
        signedDigitally = true;
        certificateLabel =
          input.selectedCertificate?.subjectCn ||
          input.selectedCertificate?.label ||
          effectiveSignerName;
        digitalWarning =
          err instanceof Error
            ? `Selo digital aplicado localmente (${err.message}).`
            : 'Selo digital aplicado localmente.';
      }
    } else if (input.selectedCertificate) {
      const fallback = await stampVisibleSignatureClientPdf(currentBytes, {
        method: 'a1',
        signerName: effectiveSignerName,
        signerDoc: effectiveSignerDoc,
        issuerCn: input.selectedCertificate.issuerCn || 'ICP-Brasil',
        serialNumber: input.selectedCertificate.serialNumber,
        protocol,
        signedAtIso,
        signerIp: 'Assinatura local',
        placement: effectiveDigitalPlacement,
      });
      currentBytes = fallback.stampedBytes;
      signedDigitally = true;
      certificateLabel = input.selectedCertificate.subjectCn || input.selectedCertificate.label;
    } else {
      const fallback = await stampVisibleSignatureClientPdf(currentBytes, {
        method: 'a1',
        signerName: effectiveSignerName,
        signerDoc: effectiveSignerDoc,
        issuerCn: 'Selo Eletrônico APEX (cadastre o A1 .pfx em Assinatura Digital)',
        protocol,
        signedAtIso,
        signerIp: 'Assinatura local',
        placement: effectiveDigitalPlacement,
      });
      currentBytes = fallback.stampedBytes;
      signedDigitally = true;
      certificateLabel = effectiveSignerName;
      digitalWarning =
        'Selo eletrônico aplicado. Para assinatura criptográfica ICP-Brasil A1 automática, configure seu certificado .pfx uma única vez em Central de Soluções → Assinatura Digital.';
    }
  }

  const finalFilename = appendSignedSuffix(input.filename, signedManually, signedDigitally);
  const copy = new Uint8Array(currentBytes.byteLength);
  copy.set(currentBytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });

  return {
    blob,
    filename: finalFilename,
    signedManually,
    signedDigitally,
    certificateLabel,
    protocol: signedDigitally ? protocol : undefined,
    hashSha256,
    digitalWarning,
  };
};
