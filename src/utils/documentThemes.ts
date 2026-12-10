import type { DocumentThemeId } from '../types/apex';

export type PdfRgb = [number, number, number];

export type DocumentHeaderStyle =
  | 'classic_rules'
  | 'minimal_line'
  | 'accent_bar'
  | 'double_rule';

export interface DocumentThemeDefinition {
  id: DocumentThemeId;
  name: string;
  shortName: string;
  badge: string;
  description: string;
  headerStyle: DocumentHeaderStyle;
  /** Guaranteed crisp white page background (#FFFFFF) for all professional models */
  pageBg: PdfRgb;
  /** Primary title & main institutional accent */
  primary: PdfRgb;
  /** Secondary refined highlight rule (gold, bronze, silver, etc.) */
  accent: PdfRgb;
  /** Main body text color */
  ink: PdfRgb;
  /** Secondary labels and metadata text */
  muted: PdfRgb;
  /** Strong horizontal divider rule (column headers, totals) */
  ruleStrong: PdfRgb;
  /** Subtle horizontal/box border */
  ruleSoft: PdfRgb;
  /** Zebra striping row fill on white background */
  zebraBg: PdfRgb;
  /** Subtle tint for major group / subtotal bands */
  subtotalBg: PdfRgb;
  /** Positive numeric emphasis */
  positive: PdfRgb;
  /** Negative numeric emphasis */
  negative: PdfRgb;
  /** CSS hex tokens for live on-screen previews & white-paper reports */
  css: {
    pageBg: string;
    primary: string;
    accent: string;
    ink: string;
    muted: string;
    ruleStrong: string;
    ruleSoft: string;
    zebraBg: string;
    subtotalBg: string;
    positive: string;
    negative: string;
  };
}

export const DEFAULT_DOCUMENT_THEME_ID: DocumentThemeId = 'contabil_classico';

export const DOCUMENT_THEMES: Record<DocumentThemeId, DocumentThemeDefinition> = {
  contabil_classico: {
    id: 'contabil_classico',
    name: 'Contábil Clássico (Padrão CFC)',
    shortName: 'Contábil Clássico',
    badge: 'Padrão',
    description:
      'Fundo branco puro, título centralizado, linhas horizontais de cabeçalho e zebrado cinza clássico para Balanço, DRE e Fluxo de Caixa.',
    headerStyle: 'classic_rules',
    pageBg: [255, 255, 255],
    primary: [17, 24, 39],
    accent: [55, 65, 81],
    ink: [17, 24, 39],
    muted: [75, 85, 99],
    ruleStrong: [24, 24, 27],
    ruleSoft: [209, 213, 219],
    zebraBg: [236, 238, 241],
    subtotalBg: [226, 229, 235],
    positive: [17, 24, 39],
    negative: [153, 27, 27],
    css: {
      pageBg: '#FFFFFF',
      primary: '#111827',
      accent: '#374151',
      ink: '#111827',
      muted: '#4B5563',
      ruleStrong: '#18181B',
      ruleSoft: '#D1D5DB',
      zebraBg: '#ECEEF1',
      subtotalBg: '#E2E5EB',
      positive: '#111827',
      negative: '#991B1B',
    },
  },
  branco: {
    id: 'branco',
    name: 'Branco Econômico (Minimalista)',
    shortName: 'Branco Econômico',
    badge: 'Econômico',
    description:
      'Fundo totalmente branco com traços ultra leves em grafite neutro para máxima economia de tinta e impressão rápida.',
    headerStyle: 'minimal_line',
    pageBg: [255, 255, 255],
    primary: [24, 39, 54],
    accent: [100, 116, 139],
    ink: [17, 24, 39],
    muted: [82, 96, 112],
    ruleStrong: [71, 85, 105],
    ruleSoft: [203, 213, 225],
    zebraBg: [247, 248, 250],
    subtotalBg: [241, 244, 248],
    positive: [17, 24, 39],
    negative: [153, 27, 27],
    css: {
      pageBg: '#FFFFFF',
      primary: '#182736',
      accent: '#64748B',
      ink: '#111827',
      muted: '#526070',
      ruleStrong: '#475569',
      ruleSoft: '#CBD5E1',
      zebraBg: '#F7F8FA',
      subtotalBg: '#F1F4F8',
      positive: '#111827',
      negative: '#991B1B',
    },
  },
  colorido: {
    id: 'colorido',
    name: 'Executivo Azul Marinho & Ouro (Fundo Branco)',
    shortName: 'Executivo Marinho & Ouro',
    badge: 'Institucional',
    description:
      'Fundo branco nítido com filetes institucionais em Azul Marinho e Ouro Champanhe, mantendo autoridade e leveza na leitura.',
    headerStyle: 'accent_bar',
    pageBg: [255, 255, 255],
    primary: [11, 31, 64],
    accent: [201, 151, 38],
    ink: [15, 27, 45],
    muted: [75, 90, 115],
    ruleStrong: [11, 31, 64],
    ruleSoft: [214, 222, 234],
    zebraBg: [244, 247, 252],
    subtotalBg: [233, 239, 248],
    positive: [14, 122, 79],
    negative: [176, 58, 46],
    css: {
      pageBg: '#FFFFFF',
      primary: '#0B1F40',
      accent: '#C99726',
      ink: '#0F1B2D',
      muted: '#4B5A73',
      ruleStrong: '#0B1F40',
      ruleSoft: '#D6DEEA',
      zebraBg: '#F4F7FC',
      subtotalBg: '#E9EFF8',
      positive: '#0E7A4F',
      negative: '#B03A2E',
    },
  },
  auditoria_esmeralda: {
    id: 'auditoria_esmeralda',
    name: 'Auditoria Esmeralda (Fundo Branco)',
    shortName: 'Auditoria Esmeralda',
    badge: 'Novo',
    description:
      'Fundo branco com tipografia e filetes em Verde Esmeralda profundo, ideal para demonstrações auditadas, DFC e prestação de contas.',
    headerStyle: 'accent_bar',
    pageBg: [255, 255, 255],
    primary: [11, 79, 58],
    accent: [20, 138, 98],
    ink: [15, 35, 29],
    muted: [68, 94, 84],
    ruleStrong: [11, 79, 58],
    ruleSoft: [206, 226, 218],
    zebraBg: [242, 248, 245],
    subtotalBg: [229, 241, 235],
    positive: [11, 107, 74],
    negative: [176, 58, 46],
    css: {
      pageBg: '#FFFFFF',
      primary: '#0B4F3A',
      accent: '#148A62',
      ink: '#0F231D',
      muted: '#445E54',
      ruleStrong: '#0B4F3A',
      ruleSoft: '#CEE2DA',
      zebraBg: '#F2F8F5',
      subtotalBg: '#E5F1EB',
      positive: '#0B6B4A',
      negative: '#B03A2E',
    },
  },
  juridico_grafite: {
    id: 'juridico_grafite',
    name: 'Jurídico & Societário Grafite (Fundo Branco)',
    shortName: 'Jurídico Grafite',
    badge: 'Novo',
    description:
      'Fundo branco formal com filete duplo em Grafite e Bronze discreto, desenvolvido para Livros Diário/Razão, Balanços e contratos.',
    headerStyle: 'double_rule',
    pageBg: [255, 255, 255],
    primary: [30, 36, 43],
    accent: [138, 107, 47],
    ink: [24, 28, 34],
    muted: [88, 94, 102],
    ruleStrong: [30, 36, 43],
    ruleSoft: [216, 214, 206],
    zebraBg: [246, 245, 242],
    subtotalBg: [236, 234, 227],
    positive: [30, 64, 52],
    negative: [158, 42, 43],
    css: {
      pageBg: '#FFFFFF',
      primary: '#1E242B',
      accent: '#8A6B2F',
      ink: '#181C22',
      muted: '#585E66',
      ruleStrong: '#1E242B',
      ruleSoft: '#D8D6CE',
      zebraBg: '#F6F5F2',
      subtotalBg: '#ECEAE3',
      positive: '#1E4034',
      negative: '#9E2A2B',
    },
  },
  corporativo_bordo: {
    id: 'corporativo_bordo',
    name: 'Corporativo Bordô & Prata (Fundo Branco)',
    shortName: 'Corporativo Bordô',
    badge: 'Novo',
    description:
      'Fundo branco editorial com destaque em Bordô Executivo e Prata Fosco para relatórios gerenciais, diretoria e propostas premium.',
    headerStyle: 'double_rule',
    pageBg: [255, 255, 255],
    primary: [110, 29, 42],
    accent: [100, 116, 139],
    ink: [28, 25, 29],
    muted: [92, 82, 88],
    ruleStrong: [110, 29, 42],
    ruleSoft: [226, 214, 218],
    zebraBg: [249, 245, 246],
    subtotalBg: [241, 232, 235],
    positive: [14, 107, 74],
    negative: [142, 28, 40],
    css: {
      pageBg: '#FFFFFF',
      primary: '#6E1D2A',
      accent: '#64748B',
      ink: '#1C191D',
      muted: '#5C5258',
      ruleStrong: '#6E1D2A',
      ruleSoft: '#E2D6DA',
      zebraBg: '#F9F5F6',
      subtotalBg: '#F1E8EB',
      positive: '#0E6B4A',
      negative: '#8E1C28',
    },
  },
};

export const DOCUMENT_THEME_LIST: DocumentThemeDefinition[] = [
  DOCUMENT_THEMES.contabil_classico,
  DOCUMENT_THEMES.branco,
  DOCUMENT_THEMES.colorido,
  DOCUMENT_THEMES.auditoria_esmeralda,
  DOCUMENT_THEMES.juridico_grafite,
  DOCUMENT_THEMES.corporativo_bordo,
];

export const isDocumentThemeId = (value: unknown): value is DocumentThemeId =>
  typeof value === 'string' && value in DOCUMENT_THEMES;

export const normalizeDocumentThemeId = (
  value?: string | null,
  fallback: DocumentThemeId = DEFAULT_DOCUMENT_THEME_ID,
): DocumentThemeId => {
  if (isDocumentThemeId(value)) return value;
  return fallback;
};

export const resolveDocumentTheme = (
  value?: string | null,
  fallback: DocumentThemeId = DEFAULT_DOCUMENT_THEME_ID,
): DocumentThemeDefinition => DOCUMENT_THEMES[normalizeDocumentThemeId(value, fallback)];
