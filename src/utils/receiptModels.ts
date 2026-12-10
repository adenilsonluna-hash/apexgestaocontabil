export type CommercialDocumentModelId =
  | 'padrao'
  | 'classico'
  | 'fundo_branco'
  | 'colorido'
  | 'executivo';

export type RGB = [number, number, number];

export type CommercialHeaderStyle =
  | 'clean_band'
  | 'double_rule'
  | 'minimal_white'
  | 'vibrant_ribbon'
  | 'executive_gold';

export type CommercialCardStyle =
  | 'soft_header'
  | 'classic_ruled'
  | 'white_outline'
  | 'colored_header'
  | 'executive_framed';

export interface CommercialDocumentModelDefinition {
  id: CommercialDocumentModelId;
  label: string;
  description: string;
  headerStyle: CommercialHeaderStyle;
  cardStyle: CommercialCardStyle;
  isWhiteEconomy: boolean;
  tableHeaderFilled: boolean;
  totalBarFilled: boolean;
  radiusMm: number;
  primary: RGB;
  primaryHex: string;
  accent: RGB;
  accentHex: string;
  ink: RGB;
  inkHex: string;
  muted: RGB;
  mutedHex: string;
  border: RGB;
  borderHex: string;
  ruleStrong: RGB;
  ruleStrongHex: string;
  softSurface: RGB;
  softSurfaceHex: string;
  totalBg: RGB;
  totalBgHex: string;
  pixAccent: RGB;
  pixAccentHex: string;
  negative: RGB;
  negativeHex: string;
  pageBg: RGB;
  pageBgHex: string;
}

export const DEFAULT_COMMERCIAL_MODEL_ID: CommercialDocumentModelId = 'padrao';

export const COMMERCIAL_MODEL_STORAGE_KEY = 'apex_commercial_document_model_v2';
export const COMMERCIAL_ACCENT_STORAGE_KEY = 'apex_commercial_document_accent_v1';

export interface CommercialAccentPreset {
  label: string;
  hex: string;
}

export const COMMERCIAL_ACCENT_PRESETS: CommercialAccentPreset[] = [
  { label: 'Azul Marinho', hex: '#0B1F40' },
  { label: 'Azul Cobalto', hex: '#124E89' },
  { label: 'Verde Esmeralda', hex: '#0F766E' },
  { label: 'Ouro Executivo', hex: '#B47B1E' },
  { label: 'Bordô Corporativo', hex: '#7F1D1D' },
  { label: 'Violeta Criativo', hex: '#6D28D9' },
  { label: 'Bronze Clássico', hex: '#8A6B2F' },
  { label: 'Grafite Moderno', hex: '#334155' },
];

export const COMMERCIAL_DOCUMENT_MODELS: Record<
  CommercialDocumentModelId,
  CommercialDocumentModelDefinition
> = {
  padrao: {
    id: 'padrao',
    label: 'Padrão',
    description: 'Visual corporativo equilibrado em grafite e azul-petróleo suave, limpo e moderno.',
    headerStyle: 'clean_band',
    cardStyle: 'soft_header',
    isWhiteEconomy: false,
    tableHeaderFilled: false,
    totalBarFilled: false,
    radiusMm: 2.2,
    primary: [30, 41, 59],
    primaryHex: '#1E293B',
    accent: [15, 118, 110],
    accentHex: '#0F766E',
    ink: [15, 23, 42],
    inkHex: '#0F172A',
    muted: [100, 116, 139],
    mutedHex: '#64748B',
    border: [203, 213, 225],
    borderHex: '#CBD5E1',
    ruleStrong: [30, 41, 59],
    ruleStrongHex: '#1E293B',
    softSurface: [248, 250, 252],
    softSurfaceHex: '#F8FAFC',
    totalBg: [241, 245, 249],
    totalBgHex: '#F1F5F9',
    pixAccent: [15, 118, 110],
    pixAccentHex: '#0F766E',
    negative: [185, 28, 28],
    negativeHex: '#B91C1C',
    pageBg: [255, 255, 255],
    pageBgHex: '#FFFFFF',
  },
  classico: {
    id: 'classico',
    label: 'Clássico',
    description: 'Linhas duplas formais em carvão e bronze discreto, com sobriedade contábil tradicional.',
    headerStyle: 'double_rule',
    cardStyle: 'classic_ruled',
    isWhiteEconomy: false,
    tableHeaderFilled: false,
    totalBarFilled: false,
    radiusMm: 0.8,
    primary: [31, 41, 55],
    primaryHex: '#1F2937',
    accent: [138, 107, 47],
    accentHex: '#8A6B2F',
    ink: [24, 28, 34],
    inkHex: '#181C22',
    muted: [92, 97, 106],
    mutedHex: '#5C616A',
    border: [212, 208, 198],
    borderHex: '#D4D0C6',
    ruleStrong: [31, 41, 55],
    ruleStrongHex: '#1F2937',
    softSurface: [247, 246, 243],
    softSurfaceHex: '#F7F6F3',
    totalBg: [239, 236, 229],
    totalBgHex: '#EFECE5',
    pixAccent: [138, 107, 47],
    pixAccentHex: '#8A6B2F',
    negative: [158, 42, 43],
    negativeHex: '#9E2A2B',
    pageBg: [253, 251, 246],
    pageBgHex: '#FDFBF6',
  },
  fundo_branco: {
    id: 'fundo_branco',
    label: 'Fundo Branco',
    description: 'Fundo 100% branco econômico com traços finos e alto contraste para impressão limpa.',
    headerStyle: 'minimal_white',
    cardStyle: 'white_outline',
    isWhiteEconomy: true,
    tableHeaderFilled: false,
    totalBarFilled: false,
    radiusMm: 1.8,
    primary: [17, 24, 39],
    primaryHex: '#111827',
    accent: [71, 85, 105],
    accentHex: '#475569',
    ink: [17, 24, 39],
    inkHex: '#111827',
    muted: [100, 116, 139],
    mutedHex: '#64748B',
    border: [196, 204, 214],
    borderHex: '#C4CCD6',
    ruleStrong: [30, 41, 59],
    ruleStrongHex: '#1E293B',
    softSurface: [255, 255, 255],
    softSurfaceHex: '#FFFFFF',
    totalBg: [255, 255, 255],
    totalBgHex: '#FFFFFF',
    pixAccent: [51, 65, 85],
    pixAccentHex: '#334155',
    negative: [153, 27, 27],
    negativeHex: '#991B1B',
    pageBg: [255, 255, 255],
    pageBgHex: '#FFFFFF',
  },
  colorido: {
    id: 'colorido',
    label: 'Colorido',
    description: 'Identidade vibrante em Azul Cobalto e Verde-Água moderno com cabeçalho destacado.',
    headerStyle: 'vibrant_ribbon',
    cardStyle: 'colored_header',
    isWhiteEconomy: false,
    tableHeaderFilled: true,
    totalBarFilled: true,
    radiusMm: 2.4,
    primary: [18, 78, 137],
    primaryHex: '#124E89',
    accent: [14, 159, 146],
    accentHex: '#0E9F92',
    ink: [15, 29, 48],
    inkHex: '#0F1D30',
    muted: [75, 96, 122],
    mutedHex: '#4B607A',
    border: [191, 215, 238],
    borderHex: '#BFD7EE',
    ruleStrong: [18, 78, 137],
    ruleStrongHex: '#124E89',
    softSurface: [238, 245, 252],
    softSurfaceHex: '#EEF5FC',
    totalBg: [18, 78, 137],
    totalBgHex: '#124E89',
    pixAccent: [50, 188, 173],
    pixAccentHex: '#32BCAD',
    negative: [185, 28, 28],
    negativeHex: '#B91C1C',
    pageBg: [248, 251, 255],
    pageBgHex: '#F8FBFF',
  },
  executivo: {
    id: 'executivo',
    label: 'Executivo',
    description: 'Azul Marinho profundo e Ouro Champanhe com acabamento institucional de alto padrão.',
    headerStyle: 'executive_gold',
    cardStyle: 'executive_framed',
    isWhiteEconomy: false,
    tableHeaderFilled: true,
    totalBarFilled: false,
    radiusMm: 2.2,
    primary: [11, 31, 64],
    primaryHex: '#0B1F40',
    accent: [197, 150, 46],
    accentHex: '#C5962E',
    ink: [15, 27, 45],
    inkHex: '#0F1B2D',
    muted: [75, 90, 115],
    mutedHex: '#4B5A73',
    border: [212, 220, 232],
    borderHex: '#D4DCE8',
    ruleStrong: [11, 31, 64],
    ruleStrongHex: '#0B1F40',
    softSurface: [245, 247, 251],
    softSurfaceHex: '#F5F7FB',
    totalBg: [251, 248, 240],
    totalBgHex: '#FBF8F0',
    pixAccent: [197, 150, 46],
    pixAccentHex: '#C5962E',
    negative: [176, 58, 46],
    negativeHex: '#B03A2E',
    pageBg: [252, 251, 248],
    pageBgHex: '#FCFBF8',
  },
};

export const COMMERCIAL_DOCUMENT_MODEL_LIST: CommercialDocumentModelDefinition[] = [
  COMMERCIAL_DOCUMENT_MODELS.padrao,
  COMMERCIAL_DOCUMENT_MODELS.classico,
  COMMERCIAL_DOCUMENT_MODELS.fundo_branco,
  COMMERCIAL_DOCUMENT_MODELS.colorido,
  COMMERCIAL_DOCUMENT_MODELS.executivo,
];

export const isCommercialDocumentModelId = (
  value: unknown,
): value is CommercialDocumentModelId =>
  typeof value === 'string' && value in COMMERCIAL_DOCUMENT_MODELS;

/**
 * Normalizes any new or legacy theme string into one of the 5 standardized
 * commercial document models: padrao, classico, fundo_branco, colorido, executivo.
 */
export function normalizeCommercialDocumentModelId(
  value?: string | null,
  fallback: CommercialDocumentModelId = DEFAULT_COMMERCIAL_MODEL_ID,
): CommercialDocumentModelId {
  if (isCommercialDocumentModelId(value)) return value;
  switch (value) {
    case 'branco':
      return 'fundo_branco';
    case 'contabil_classico':
    case 'juridico_grafite':
      return 'classico';
    case 'auditoria_esmeralda':
      return 'colorido';
    case 'corporativo_bordo':
      return 'executivo';
    default:
      return fallback;
  }
}

export function normalizeCustomAccentHex(value?: string | null): string | undefined {
  const raw = String(value || '').trim();
  if (!raw) return undefined;
  const cleaned = raw.startsWith('#') ? raw : `#${raw}`;
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[1];
    const g = cleaned[2];
    const b = cleaned[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

export function hexToRgb(hex?: string | null): RGB | null {
  const norm = normalizeCustomAccentHex(hex);
  if (!norm) return null;
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

export function rgbToHex([r, g, b]: RGB): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function mixRgb(base: RGB, target: RGB, targetWeight: number): RGB {
  const w = Math.max(0, Math.min(1, targetWeight));
  const inv = 1 - w;
  return [
    Math.round(base[0] * inv + target[0] * w),
    Math.round(base[1] * inv + target[1] * w),
    Math.round(base[2] * inv + target[2] * w),
  ];
}

export function resolveCommercialDocumentModel(
  value?: string | null,
  fallback: CommercialDocumentModelId = DEFAULT_COMMERCIAL_MODEL_ID,
  customAccentHex?: string | null,
): CommercialDocumentModelDefinition {
  const base = COMMERCIAL_DOCUMENT_MODELS[normalizeCommercialDocumentModelId(value, fallback)];
  const normalizedHex = normalizeCustomAccentHex(customAccentHex);
  const customRgb = normalizedHex ? hexToRgb(normalizedHex) : null;
  if (!normalizedHex || !customRgb) {
    return base;
  }

  const white: RGB = [255, 255, 255];
  const deepCompanion = mixRgb(customRgb, [15, 23, 42], 0.34);
  const softTint = mixRgb(white, customRgb, 0.08);
  const borderTint = mixRgb(white, customRgb, 0.28);

  if (base.id === 'fundo_branco') {
    return {
      ...base,
      accent: customRgb,
      accentHex: normalizedHex,
      pixAccent: customRgb,
      pixAccentHex: normalizedHex,
      ruleStrong: customRgb,
      ruleStrongHex: normalizedHex,
    };
  }

  if (base.id === 'colorido') {
    const pageTint = mixRgb(white, customRgb, 0.035);
    const companionAccent = mixRgb(customRgb, [14, 159, 146], 0.32);
    return {
      ...base,
      primary: customRgb,
      primaryHex: normalizedHex,
      accent: companionAccent,
      accentHex: rgbToHex(companionAccent),
      ruleStrong: customRgb,
      ruleStrongHex: normalizedHex,
      softSurface: softTint,
      softSurfaceHex: rgbToHex(softTint),
      border: borderTint,
      borderHex: rgbToHex(borderTint),
      totalBg: customRgb,
      totalBgHex: normalizedHex,
      pixAccent: customRgb,
      pixAccentHex: normalizedHex,
      pageBg: pageTint,
      pageBgHex: rgbToHex(pageTint),
    };
  }

  if (base.id === 'executivo') {
    const execTotalBg = mixRgb(base.pageBg, customRgb, 0.07);
    return {
      ...base,
      accent: customRgb,
      accentHex: normalizedHex,
      pixAccent: customRgb,
      pixAccentHex: normalizedHex,
      totalBg: execTotalBg,
      totalBgHex: rgbToHex(execTotalBg),
    };
  }

  if (base.id === 'classico') {
    const classicTotal = mixRgb(base.pageBg, customRgb, 0.08);
    return {
      ...base,
      accent: customRgb,
      accentHex: normalizedHex,
      pixAccent: customRgb,
      pixAccentHex: normalizedHex,
      totalBg: classicTotal,
      totalBgHex: rgbToHex(classicTotal),
    };
  }

  // Padrão: clean dark slate structure with user's custom highlight color on accent bars, secondary headings & PIX
  const padraoTotal = mixRgb(white, customRgb, 0.07);
  return {
    ...base,
    accent: customRgb,
    accentHex: normalizedHex,
    pixAccent: customRgb,
    pixAccentHex: normalizedHex,
    ruleStrong: deepCompanion,
    ruleStrongHex: rgbToHex(deepCompanion),
    softSurface: softTint,
    softSurfaceHex: rgbToHex(softTint),
    border: borderTint,
    borderHex: rgbToHex(borderTint),
    totalBg: padraoTotal,
    totalBgHex: rgbToHex(padraoTotal),
  };
}

export function loadSavedCommercialDocumentModel(
  fallback: CommercialDocumentModelId = DEFAULT_COMMERCIAL_MODEL_ID,
): CommercialDocumentModelId {
  try {
    const raw = window.localStorage.getItem(COMMERCIAL_MODEL_STORAGE_KEY);
    return normalizeCommercialDocumentModelId(raw, fallback);
  } catch {
    return fallback;
  }
}

export function saveCommercialDocumentModel(modelId: CommercialDocumentModelId): void {
  try {
    window.localStorage.setItem(COMMERCIAL_MODEL_STORAGE_KEY, modelId);
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

export function loadSavedCommercialAccentColor(fallback?: string): string | undefined {
  try {
    const raw = window.localStorage.getItem(COMMERCIAL_ACCENT_STORAGE_KEY);
    return normalizeCustomAccentHex(raw) ?? normalizeCustomAccentHex(fallback);
  } catch {
    return normalizeCustomAccentHex(fallback);
  }
}

export function saveCommercialAccentColor(hex?: string | null): void {
  try {
    const norm = normalizeCustomAccentHex(hex);
    if (norm) {
      window.localStorage.setItem(COMMERCIAL_ACCENT_STORAGE_KEY, norm);
    } else {
      window.localStorage.removeItem(COMMERCIAL_ACCENT_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota/privacy mode errors
  }
}

// =============================================================================
// Brazilian Portuguese Currency-in-Words (Valor por Extenso)
// =============================================================================

const UNITS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const TEENS = [
  'dez',
  'onze',
  'doze',
  'treze',
  'quatorze',
  'quinze',
  'dezesseis',
  'dezessete',
  'dezoito',
  'dezenove',
];
const TENS = [
  '',
  '',
  'vinte',
  'trinta',
  'quarenta',
  'cinquenta',
  'sessenta',
  'setenta',
  'oitenta',
  'noventa',
];
const HUNDREDS = [
  '',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
];

function groupToPtBr(n: number): string {
  const num = Math.floor(Math.max(0, Math.min(999, n)));
  if (num === 0) return '';
  if (num === 100) return 'cem';

  const h = Math.floor(num / 100);
  const rem = num % 100;
  const parts: string[] = [];

  if (h > 0) parts.push(HUNDREDS[h]);

  if (rem >= 10 && rem <= 19) {
    parts.push(TEENS[rem - 10]);
  } else {
    const t = Math.floor(rem / 10);
    const u = rem % 10;
    if (t > 0) parts.push(TENS[t]);
    if (u > 0) parts.push(UNITS[u]);
  }

  return parts.join(' e ');
}

function integerToPtBrWords(n: number): string {
  const safe = Math.floor(Math.max(0, n));
  if (safe === 0) return 'zero';

  const billions = Math.floor(safe / 1_000_000_000);
  const millions = Math.floor((safe % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((safe % 1_000_000) / 1_000);
  const units = safe % 1_000;

  const chunks: Array<{ text: string; value: number }> = [];

  if (billions > 0) {
    chunks.push({
      text: `${groupToPtBr(billions)} ${billions === 1 ? 'bilhão' : 'bilhões'}`,
      value: billions * 1_000_000_000,
    });
  }
  if (millions > 0) {
    chunks.push({
      text: `${groupToPtBr(millions)} ${millions === 1 ? 'milhão' : 'milhões'}`,
      value: millions * 1_000_000,
    });
  }
  if (thousands > 0) {
    chunks.push({
      text: thousands === 1 ? 'mil' : `${groupToPtBr(thousands)} mil`,
      value: thousands * 1_000,
    });
  }
  if (units > 0) {
    chunks.push({
      text: groupToPtBr(units),
      value: units,
    });
  }

  if (chunks.length === 1) return chunks[0].text;

  const last = chunks[chunks.length - 1];
  const rest = chunks.slice(0, -1).map((c) => c.text);
  const useConjunctionE = units > 0 && (units < 100 || units % 100 === 0);
  if (chunks.length === 2 && (useConjunctionE || units === 0)) {
    return `${rest[0]} e ${last.text}`;
  }
  if (useConjunctionE) {
    return `${rest.join(', ')} e ${last.text}`;
  }
  return `${rest.join(', ')} ${last.text}`;
}

export function numberToPtBrCurrencyWords(value: number): string {
  const safeVal = Number.isFinite(value) ? Math.abs(value) : 0;
  const totalCents = Math.round(safeVal * 100);
  const reais = Math.floor(totalCents / 100);
  const centavos = totalCents % 100;

  if (reais === 0 && centavos === 0) return 'zero reais';

  const parts: string[] = [];

  if (reais > 0) {
    const words = integerToPtBrWords(reais);
    const needsDe = reais >= 1_000_000 && reais % 1_000_000 === 0;
    const unit = reais === 1 ? 'real' : needsDe ? 'de reais' : 'reais';
    parts.push(`${words} ${unit}`);
  }

  if (centavos > 0) {
    const centWords = integerToPtBrWords(centavos);
    const centUnit = centavos === 1 ? 'centavo' : 'centavos';
    parts.push(`${centWords} ${centUnit}`);
  }

  return parts.join(' e ');
}
