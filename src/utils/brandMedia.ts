import { APEX_LOGO_DARK, APEX_LOGO_LIGHT } from '../assets/apexLogos.js';
import {
  BrandLetterSpacingMode,
  BrandSettings,
  Client,
  LogoRadiusMode,
  LogoResolutionMode,
  ProviderConfig,
  SloganCaseMode,
} from '../types/apex.js';

export const DEFAULT_APEX_LOGO_PATH = '/assets/aistudio/logomarca_d54a5fc5.jpg';
export const DEFAULT_APEX_TITLE = 'GESTÃO';
export const DEFAULT_APEX_SLOGAN = 'Contábil Inteligente';
const LEGACY_DEFAULT_SLOGAN = 'Inteligência Empresarial';
export const DEFAULT_WHITE_THRESHOLD = 228;
export const DEFAULT_LOGO_BOX_SIZE = 44;
export const DEFAULT_TITLE_FONT_SIZE = 14;
export const DEFAULT_SLOGAN_FONT_SIZE = 11;

export const normalizeSloganCase = (mode?: string): SloganCaseMode => {
  if (mode === 'uppercase' || mode === 'lowercase' || mode === 'capitalize') {
    return mode;
  }
  return 'normal';
};

export const formatSloganText = (slogan?: string, sloganCase?: SloganCaseMode): string => {
  const trimmed = (slogan || '').trim();
  if (!trimmed) return '';
  const mode = normalizeSloganCase(sloganCase);
  if (mode === 'uppercase') return trimmed.toLocaleUpperCase('pt-BR');
  if (mode === 'lowercase') return trimmed.toLocaleLowerCase('pt-BR');
  if (mode === 'capitalize') {
    return trimmed
      .toLocaleLowerCase('pt-BR')
      .replace(
        /(^|\s|[-/·•(])(\p{L})/gu,
        (_, sep: string, ch: string) => `${sep}${ch.toLocaleUpperCase('pt-BR')}`,
      );
  }
  return trimmed;
};

export const DOCUMENT_GESTAO_SLOGAN = 'Gestão Contábil Inteligente';

/**
 * Ensures institutional document headers (Recibos, Orçamentos, Relatórios, Contratos, etc.)
 * display "Gestão Contábil Inteligente" whenever the slogan is "Contábil Inteligente",
 * while preserving casing and leaving custom user slogans intact.
 */
export const resolveDocumentSlogan = (slogan?: string): string => {
  const trimmed = (slogan || '').trim();
  if (!trimmed) return '';
  if (/^gest[aã]o\s+cont[aá]bil\s+inteligente$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^cont[aá]bil\s+inteligente$/i.test(trimmed)) {
    if (trimmed === trimmed.toLocaleUpperCase('pt-BR')) {
      return DOCUMENT_GESTAO_SLOGAN.toLocaleUpperCase('pt-BR');
    }
    if (trimmed === trimmed.toLocaleLowerCase('pt-BR')) {
      return DOCUMENT_GESTAO_SLOGAN.toLocaleLowerCase('pt-BR');
    }
    return DOCUMENT_GESTAO_SLOGAN;
  }
  if (/(?<!gest[aã]o\s)cont[aá]bil\s+inteligente/i.test(trimmed)) {
    return trimmed.replace(/(cont[aá]bil\s+inteligente)/i, (match) =>
      match === match.toLocaleUpperCase('pt-BR') ? `GESTÃO ${match}` : `Gestão ${match}`,
    );
  }
  return trimmed;
};

export const clampLogoScale = (value?: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 100;
  return Math.min(150, Math.max(60, Math.round(num)));
};

export const clampWhiteThreshold = (value?: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_WHITE_THRESHOLD;
  return Math.min(250, Math.max(180, Math.round(num)));
};

export const clampLogoBoxSize = (value?: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_LOGO_BOX_SIZE;
  return Math.min(68, Math.max(36, Math.round(num)));
};

export const clampTitleFontSize = (value?: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_TITLE_FONT_SIZE;
  return Math.min(22, Math.max(11, Math.round(num)));
};

export const clampSloganFontSize = (value?: number): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SLOGAN_FONT_SIZE;
  return Math.min(16, Math.max(9, Math.round(num)));
};

export const normalizeLogoResolution = (mode?: string): LogoResolutionMode => {
  if (mode === 'padrao' || mode === 'hd' || mode === 'ultra') {
    return mode;
  }
  return 'hd';
};

export const getLogoResolutionPx = (mode?: LogoResolutionMode): number => {
  const resolved = normalizeLogoResolution(mode);
  if (resolved === 'ultra') return 1600;
  if (resolved === 'padrao') return 480;
  return 960;
};

export const normalizeLogoRadius = (mode?: string): LogoRadiusMode => {
  if (mode === 'quadrado' || mode === 'arredondado' || mode === 'circular') {
    return mode;
  }
  return 'arredondado';
};

export const getLogoRadiusClass = (mode?: LogoRadiusMode): string => {
  const resolved = normalizeLogoRadius(mode);
  if (resolved === 'quadrado') return 'rounded-md';
  if (resolved === 'circular') return 'rounded-full';
  return 'rounded-xl';
};

export const normalizeLetterSpacing = (mode?: string): BrandLetterSpacingMode => {
  if (mode === 'compacto' || mode === 'normal' || mode === 'amplo') {
    return mode;
  }
  return 'normal';
};

export const getLetterSpacingCss = (mode?: BrandLetterSpacingMode): string => {
  const resolved = normalizeLetterSpacing(mode);
  if (resolved === 'compacto') return '0em';
  if (resolved === 'amplo') return '0.14em';
  return '0.06em';
};

export const normalizeLogoBg = (
  mode?: string,
  fallback: BrandSettings['logoBg'] = 'dark_emblem',
): NonNullable<BrandSettings['logoBg']> => {
  if (mode === 'dark_emblem' || mode === 'auto' || mode === 'light' || mode === 'transparent') {
    return mode;
  }
  return fallback || 'dark_emblem';
};

export const normalizeBrandSettings = (
  brand?: BrandSettings,
  defaults?: BrandSettings,
): Required<BrandSettings> => {
  const logoUrl = brand?.logoUrl !== undefined ? brand.logoUrl : defaults?.logoUrl || '';
  const isUntouchedLegacyDefault =
    brand?.removeWhiteBg === undefined &&
    brand?.logoBg === 'light' &&
    logoUrl.trim() === DEFAULT_APEX_LOGO_PATH;
  const isLegacyDefaultSlogan =
    brand?.title === undefined &&
    defaults?.slogan === DEFAULT_APEX_SLOGAN &&
    brand?.slogan?.trim() === LEGACY_DEFAULT_SLOGAN &&
    (!brand?.sloganCase || brand.sloganCase === 'normal');

  return {
    logoUrl,
    title: brand?.title !== undefined ? brand.title : defaults?.title || '',
    slogan: isLegacyDefaultSlogan
      ? DEFAULT_APEX_SLOGAN
      : brand?.slogan !== undefined
        ? brand.slogan
        : defaults?.slogan || '',
    sloganCase: normalizeSloganCase(brand?.sloganCase ?? defaults?.sloganCase),
    logoScale: clampLogoScale(brand?.logoScale ?? defaults?.logoScale ?? 100),
    logoFit: brand?.logoFit || defaults?.logoFit || 'contain',
    logoBg: isUntouchedLegacyDefault
      ? 'dark_emblem'
      : normalizeLogoBg(brand?.logoBg, defaults?.logoBg || 'dark_emblem'),
    removeWhiteBg:
      brand?.removeWhiteBg !== undefined
        ? Boolean(brand.removeWhiteBg)
        : defaults?.removeWhiteBg !== undefined
          ? Boolean(defaults.removeWhiteBg)
          : true,
    whiteThreshold: clampWhiteThreshold(brand?.whiteThreshold ?? defaults?.whiteThreshold),
    trimEmptySpace:
      brand?.trimEmptySpace !== undefined
        ? Boolean(brand.trimEmptySpace)
        : defaults?.trimEmptySpace !== undefined
          ? Boolean(defaults.trimEmptySpace)
          : true,
    adaptDarkInk:
      brand?.adaptDarkInk !== undefined
        ? Boolean(brand.adaptDarkInk)
        : defaults?.adaptDarkInk !== undefined
          ? Boolean(defaults.adaptDarkInk)
          : true,
    logoResolution: normalizeLogoResolution(brand?.logoResolution ?? defaults?.logoResolution),
    logoRadius: normalizeLogoRadius(brand?.logoRadius ?? defaults?.logoRadius),
    logoBoxSize: clampLogoBoxSize(brand?.logoBoxSize ?? defaults?.logoBoxSize),
    titleFontSize: clampTitleFontSize(brand?.titleFontSize ?? defaults?.titleFontSize),
    sloganFontSize: clampSloganFontSize(brand?.sloganFontSize ?? defaults?.sloganFontSize),
    letterSpacing: normalizeLetterSpacing(brand?.letterSpacing ?? defaults?.letterSpacing),
    logoSharpen:
      brand?.logoSharpen !== undefined
        ? Boolean(brand.logoSharpen)
        : defaults?.logoSharpen !== undefined
          ? Boolean(defaults.logoSharpen)
          : false,
  };
};

export const resolveOfficeBrand = (provider?: ProviderConfig): Required<BrandSettings> => {
  const b = provider?.brand;
  const normalized = normalizeBrandSettings(b, {
    logoUrl: DEFAULT_APEX_LOGO_PATH,
    title: DEFAULT_APEX_TITLE,
    slogan: DEFAULT_APEX_SLOGAN,
    sloganCase: 'normal',
    logoScale: 100,
    logoFit: 'contain',
    logoBg: 'dark_emblem',
    removeWhiteBg: true,
    whiteThreshold: DEFAULT_WHITE_THRESHOLD,
    trimEmptySpace: true,
    adaptDarkInk: true,
    logoResolution: 'hd',
    logoRadius: 'arredondado',
    logoBoxSize: DEFAULT_LOGO_BOX_SIZE,
    titleFontSize: DEFAULT_TITLE_FONT_SIZE,
    sloganFontSize: DEFAULT_SLOGAN_FONT_SIZE,
    letterSpacing: 'normal',
    logoSharpen: false,
  });
  return {
    ...normalized,
    logoUrl: normalized.logoUrl.trim(),
    title: normalized.title.trim(),
    slogan: formatSloganText(normalized.slogan, normalized.sloganCase),
  };
};

export const resolveOfficeDocumentBrand = (
  provider?: ProviderConfig,
): Required<BrandSettings> => {
  const office = resolveOfficeBrand(provider);
  return {
    ...office,
    slogan: resolveDocumentSlogan(office.slogan),
  };
};

export const resolveClientBrand = (client?: Client): Required<BrandSettings> => {
  const normalized = normalizeBrandSettings(client?.brand, {
    logoUrl: '',
    title: '',
    slogan: '',
    sloganCase: 'normal',
    logoScale: 100,
    logoFit: 'contain',
    logoBg: 'dark_emblem',
    removeWhiteBg: true,
    whiteThreshold: DEFAULT_WHITE_THRESHOLD,
    trimEmptySpace: true,
    adaptDarkInk: true,
    logoResolution: 'hd',
    logoRadius: 'arredondado',
    logoBoxSize: DEFAULT_LOGO_BOX_SIZE,
    titleFontSize: DEFAULT_TITLE_FONT_SIZE,
    sloganFontSize: DEFAULT_SLOGAN_FONT_SIZE,
    letterSpacing: 'normal',
    logoSharpen: false,
  });
  return {
    ...normalized,
    logoUrl: normalized.logoUrl.trim(),
    title: normalized.title.trim(),
    slogan: formatSloganText(normalized.slogan, normalized.sloganCase),
  };
};

export interface BrandDisplayLockup {
  title: string;
  badge: string;
  usesEmbeddedApexIcon: boolean;
}

/**
 * Resolves the text lockup rendered next to the left emblem icon.
 * Never displays "APEX" on the right side of the institutional logo;
 * uses the editable brand title (defaulting to "GESTÃO") for the top line.
 */
export const resolveBrandDisplayLockup = (params: {
  brandTitle?: string;
  companyName?: string;
  fallbackName?: string;
  logoUrl?: string;
  badgeText?: string;
}): BrandDisplayLockup => {
  const cleanCompany = (params.companyName || '').trim();
  const cleanLogo = (params.logoUrl || '').trim();
  const hasExplicitTitle = params.brandTitle !== undefined;
  const cleanExplicitTitle = (params.brandTitle || '').trim();
  const usesEmbeddedApexIcon =
    !cleanCompany && (!cleanLogo || cleanLogo === DEFAULT_APEX_LOGO_PATH);

  if (!cleanCompany) {
    const rawFallback = (params.fallbackName || DEFAULT_APEX_TITLE).trim();
    const safeFallback = rawFallback.toUpperCase() === 'APEX' ? DEFAULT_APEX_TITLE : rawFallback;
    return {
      title: hasExplicitTitle ? cleanExplicitTitle : safeFallback || DEFAULT_APEX_TITLE,
      badge: params.badgeText !== undefined ? params.badgeText.trim() : '',
      usesEmbeddedApexIcon,
    };
  }

  return {
    title: cleanExplicitTitle || cleanCompany || (params.fallbackName || DEFAULT_APEX_TITLE).trim(),
    badge: params.badgeText !== undefined ? params.badgeText.trim() : '',
    usesEmbeddedApexIcon: false,
  };
};

export const getDefaultVectorLogo = (dark = false): string =>
  dark ? APEX_LOGO_DARK : APEX_LOGO_LIGHT;

export interface LogoPixelProcessOptions {
  removeWhiteBg: boolean;
  whiteThreshold?: number;
  trimEmptySpace?: boolean;
  adaptDarkInk?: boolean;
  resolution?: LogoResolutionMode;
  sharpen?: boolean;
}

/**
 * Pure RGBA pixel processor:
 * 1) Strips near-white background pixels cleanly with smooth edge feathering.
 * 2) Optionally boosts dark/navy strokes into crisp platinum-silver for dark emblem frames
 *    while leaving golden/warm/saturated brand colors untouched.
 * 3) Optionally auto-crops empty transparent margins so the emblem fills its frame visibly.
 */
export const processLogoRgbaPixels = (
  sourceData: Uint8ClampedArray,
  width: number,
  height: number,
  options: LogoPixelProcessOptions,
): { data: Uint8ClampedArray; width: number; height: number } => {
  const threshold = clampWhiteThreshold(options.whiteThreshold);
  const featherStart = Math.max(140, threshold - 28);
  const out = new Uint8ClampedArray(sourceData);

  for (let i = 0; i < out.length; i += 4) {
    const a = out[i + 3];
    if (a === 0) continue;

    let r = out[i];
    let g = out[i + 1];
    let b = out[i + 2];
    let nextAlpha = a;

    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    const chroma = maxC - minC;

    if (options.removeWhiteBg) {
      if (chroma <= 26 && minC >= threshold) {
        nextAlpha = 0;
      } else if (chroma <= 34 && minC >= featherStart) {
        const ratio = Math.max(0, Math.min(1, (threshold - minC) / (threshold - featherStart)));
        nextAlpha = Math.round(a * ratio * ratio);
      }
    }

    if (options.adaptDarkInk && nextAlpha > 0) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Target neutral blacks & deep navy strokes while preserving gold/yellow/red/green hues
      const isWarmGold = r > b + 35 && r > 110;
      if (!isWarmGold && lum < 92 && chroma < 75) {
        const boost = Math.max(0, Math.min(1, (92 - lum) / 92));
        r = Math.min(248, Math.round(r + (236 - r) * (0.65 + 0.35 * boost)));
        g = Math.min(250, Math.round(g + (242 - g) * (0.65 + 0.35 * boost)));
        b = Math.min(255, Math.round(b + (252 - b) * (0.65 + 0.35 * boost)));
      }
    }

    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = nextAlpha;
  }

  let finalData = out;
  let finalW = width;
  let finalH = height;

  if (options.trimEmptySpace) {
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = out[(y * width + x) * 4 + 3];
        if (alpha > 14) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX >= minX && maxY >= minY) {
      const rawW = maxX - minX + 1;
      const rawH = maxY - minY + 1;
      const pad = Math.max(2, Math.round(Math.max(rawW, rawH) * 0.04));
      const cropX = Math.max(0, minX - pad);
      const cropY = Math.max(0, minY - pad);
      const cropEndX = Math.min(width - 1, maxX + pad);
      const cropEndY = Math.min(height - 1, maxY + pad);
      const cropW = cropEndX - cropX + 1;
      const cropH = cropEndY - cropY + 1;

      if (cropW < width || cropH < height) {
        const cropped = new Uint8ClampedArray(cropW * cropH * 4);
        for (let y = 0; y < cropH; y++) {
          const srcStart = ((cropY + y) * width + cropX) * 4;
          const dstStart = y * cropW * 4;
          cropped.set(out.subarray(srcStart, srcStart + cropW * 4), dstStart);
        }
        finalData = cropped;
        finalW = cropW;
        finalH = cropH;
      }
    }
  }

  if (options.sharpen && finalW >= 3 && finalH >= 3) {
    const sharpened = new Uint8ClampedArray(finalData);
    const amount = 0.45;
    for (let y = 1; y < finalH - 1; y++) {
      for (let x = 1; x < finalW - 1; x++) {
        const idx = (y * finalW + x) * 4;
        if (finalData[idx + 3] < 20) continue;
        const up = ((y - 1) * finalW + x) * 4;
        const dn = ((y + 1) * finalW + x) * 4;
        const lf = (y * finalW + (x - 1)) * 4;
        const rt = (y * finalW + (x + 1)) * 4;
        for (let c = 0; c < 3; c++) {
          const avg = (finalData[up + c] + finalData[dn + c] + finalData[lf + c] + finalData[rt + c]) / 4;
          const val = finalData[idx + c] + (finalData[idx + c] - avg) * amount;
          sharpened[idx + c] = Math.max(0, Math.min(255, Math.round(val)));
        }
      }
    }
    finalData = sharpened;
  }

  return { data: finalData, width: finalW, height: finalH };
};

const processedLogoCache = new Map<string, string>();

export const processLogoImageUrl = (
  src: string,
  options: LogoPixelProcessOptions,
): Promise<string> => {
  const cleanSrc = (src || '').trim();
  if (!cleanSrc || typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(cleanSrc);
  }

  const threshold = clampWhiteThreshold(options.whiteThreshold);
  const resMode = normalizeLogoResolution(options.resolution);
  const maxDim = getLogoResolutionPx(resMode);
  const shouldProcess =
    Boolean(options.removeWhiteBg) ||
    Boolean(options.trimEmptySpace) ||
    Boolean(options.adaptDarkInk) ||
    Boolean(options.sharpen);

  if (!shouldProcess) {
    return Promise.resolve(cleanSrc);
  }

  // Skip raster pixel-stripping for inline SVG vectors (already crisp and transparent)
  if (cleanSrc.startsWith('data:image/svg+xml') || /\.svg(\?|$)/i.test(cleanSrc)) {
    return Promise.resolve(cleanSrc);
  }

  const cacheKey = [
    cleanSrc,
    options.removeWhiteBg ? '1' : '0',
    threshold,
    options.trimEmptySpace ? '1' : '0',
    options.adaptDarkInk ? '1' : '0',
    resMode,
    options.sharpen ? '1' : '0',
  ].join('|');

  const cached = processedLogoCache.get(cacheKey);
  if (cached) {
    return Promise.resolve(cached);
  }

  return new Promise((resolve) => {
    const img = new Image();
    if (!cleanSrc.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const w = img.naturalWidth || 240;
        const h = img.naturalHeight || 240;
        const ratio = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * ratio));
        const targetH = Math.max(1, Math.round(h * ratio));

        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = targetW;
        srcCanvas.height = targetH;
        const srcCtx = srcCanvas.getContext('2d');
        if (!srcCtx) {
          resolve(cleanSrc);
          return;
        }
        srcCtx.imageSmoothingEnabled = true;
        srcCtx.imageSmoothingQuality = 'high';
        srcCtx.clearRect(0, 0, targetW, targetH);
        srcCtx.drawImage(img, 0, 0, targetW, targetH);

        const imgData = srcCtx.getImageData(0, 0, targetW, targetH);
        const processed = processLogoRgbaPixels(imgData.data, targetW, targetH, {
          removeWhiteBg: options.removeWhiteBg,
          whiteThreshold: threshold,
          trimEmptySpace: options.trimEmptySpace,
          adaptDarkInk: options.adaptDarkInk,
          sharpen: options.sharpen,
        });

        const outCanvas = document.createElement('canvas');
        outCanvas.width = processed.width;
        outCanvas.height = processed.height;
        const outCtx = outCanvas.getContext('2d');
        if (!outCtx) {
          resolve(cleanSrc);
          return;
        }
        const outImgData = outCtx.createImageData(processed.width, processed.height);
        outImgData.data.set(processed.data);
        outCtx.putImageData(outImgData, 0, 0);

        const dataUrl = outCanvas.toDataURL('image/png');
        if (processedLogoCache.size > 40) {
          processedLogoCache.clear();
        }
        processedLogoCache.set(cacheKey, dataUrl);
        resolve(dataUrl);
      } catch {
        resolve(cleanSrc);
      }
    };
    img.onerror = () => resolve(cleanSrc);
    img.src = cleanSrc;
  });
};

export const processLogoUploadFile = (
  file: File,
  resolution: LogoResolutionMode = 'hd',
): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem (PNG, JPG, WEBP ou SVG).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler a imagem selecionada.'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) {
        reject(new Error('Arquivo de imagem vazio.'));
        return;
      }

      if (file.type === 'image/svg+xml' && rawDataUrl.length <= 180_000) {
        resolve(rawDataUrl);
        return;
      }

      const img = new Image();
      img.onload = () => {
        const maxDim = getLogoResolutionPx(resolution);
        const w = img.naturalWidth || 400;
        const h = img.naturalHeight || 200;
        const ratio = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * ratio));
        const targetH = Math.max(1, Math.round(h * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawDataUrl);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const output = canvas.toDataURL('image/png');
        resolve(output);
      };
      img.onerror = () => reject(new Error('Não foi possível processar esta imagem.'));
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });

export const loadImageAsPngForPdf = (
  preferredUrl?: string,
  fallbackUrl: string = APEX_LOGO_LIGHT,
  brandOptions?: Partial<BrandSettings>,
): Promise<{ d: string; w: number; h: number } | null> => {
  const tryLoad = (src: string, applyStrip: boolean): Promise<{ d: string; w: number; h: number } | null> =>
    new Promise((resolve) => {
      if (!src || typeof Image === 'undefined' || typeof document === 'undefined') {
        resolve(null);
        return;
      }
      const img = new Image();
      if (!src.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const w = img.naturalWidth || 200;
        const h = img.naturalHeight || 200;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          try {
            if (applyStrip && (brandOptions?.removeWhiteBg ?? true)) {
              const raw = ctx.getImageData(0, 0, w, h);
              const processed = processLogoRgbaPixels(raw.data, w, h, {
                removeWhiteBg: true,
                whiteThreshold: brandOptions?.whiteThreshold ?? DEFAULT_WHITE_THRESHOLD,
                trimEmptySpace: brandOptions?.trimEmptySpace ?? true,
                adaptDarkInk: Boolean(brandOptions?.adaptDarkInk),
              });
              const outCanvas = document.createElement('canvas');
              outCanvas.width = processed.width;
              outCanvas.height = processed.height;
              const outCtx = outCanvas.getContext('2d');
              if (outCtx) {
                const outImg = outCtx.createImageData(processed.width, processed.height);
                outImg.data.set(processed.data);
                outCtx.putImageData(outImg, 0, 0);
                resolve({
                  d: outCanvas.toDataURL('image/png'),
                  w: processed.width,
                  h: processed.height,
                });
                return;
              }
            }
            resolve({
              d: canvas.toDataURL('image/png'),
              w: canvas.width,
              h: canvas.height,
            });
          } catch {
            resolve(null);
          }
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });

  return tryLoad(preferredUrl || '', true).then((res) => res || tryLoad(fallbackUrl, false));
};
