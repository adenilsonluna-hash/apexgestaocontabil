export type IntelligenceMediaType = 'artigo' | 'video';

export type IntelligenceCategory =
  | 'Contabilidade'
  | 'Trabalhista'
  | 'Economia'
  | 'Investimentos'
  | 'Negócios';

export type IntelligenceFilterCategory =
  | 'Todos'
  | 'Contabilidade'
  | 'Trabalhista'
  | 'Economia & Investimentos'
  | 'Negócios';

export type IntelligenceSourceFeed =
  | 'google_news_rss'
  | 'agencia_brasil'
  | 'tst'
  | 'infomoney'
  | 'youtube_api'
  | 'youtube_rss';

export interface CuratedIntelligenceItem {
  id?: number;
  mediaType: IntelligenceMediaType;
  title: string;
  summary: string;
  url: string;
  thumbnailUrl?: string | null;
  sourceName: string;
  sourceFeed: IntelligenceSourceFeed;
  primaryCategory: IntelligenceCategory;
  tags: string[];
  youtubeVideoId?: string | null;
  duration?: string | null;
  accessCount?: number;
  lastAccessedAtIso?: string | null;
  publishedAtIso: string;
  collectedAtIso?: string;
}

export interface IntelligenceSyncSummary {
  id?: number;
  trigger: 'cron' | 'manual' | 'startup';
  status: 'sucesso' | 'parcial' | 'erro';
  articlesFetched: number;
  videosFetched: number;
  insertedCount: number;
  skippedDuplicates: number;
  youtubeSource: 'youtube_api_v3' | 'youtube_rss' | 'nenhuma';
  notes?: string | null;
  startedAtIso: string;
  finishedAtIso: string;
}

const KEYWORD_RULES: Record<IntelligenceCategory, string[]> = {
  Contabilidade: [
    'contabilidade',
    'contabil',
    'contador',
    'contadora',
    'receita federal',
    'simples nacional',
    'lucro presumido',
    'lucro real',
    'reforma tributaria',
    'imposto de renda',
    'irpf',
    'irpj',
    'csll',
    'icms',
    'iss',
    'ibs',
    'cbs',
    'sped',
    'efd',
    'dctf',
    'pgdas',
    'nf-e',
    'nfe',
    'nfs-e',
    'nota fiscal',
    'tributo',
    'tributacao',
    'fisco',
    'malha fina',
    'declaracao',
    'crc',
    'cfc',
    'balanco patrimonial',
    'dre',
    'certidao negativa',
    'cnd',
    'mei',
    'das',
    'aliquota',
    'isencao fiscal',
  ],
  Trabalhista: [
    'trabalhista',
    'trabalhador',
    'empregador',
    'empregado',
    'clt',
    'tst',
    'justica do trabalho',
    'fgts',
    'inss',
    'esocial',
    'previdencia',
    'salario minimo',
    'decimo terceiro',
    '13o salario',
    'ferias',
    'rescisao',
    'demissao',
    'justa causa',
    'hora extra',
    'jornada de trabalho',
    'escala 6x1',
    'aviso previo',
    'folha de pagamento',
    'seguro-desemprego',
    'sindicato',
    'acordo coletivo',
    'assedio',
    'insalubridade',
    'periculosidade',
    'home office',
    'teletrabalho',
    'carteira assinada',
    'vinculo empregaticio',
    'aposentadoria',
    'auxilio-doenca',
  ],
  Investimentos: [
    'investimento',
    'investidor',
    'bolsa de valores',
    'ibovespa',
    'b3',
    'acoes',
    'dividendos',
    'renda fixa',
    'tesouro direto',
    'cdb',
    'lci',
    'lca',
    'fii',
    'fundos imobiliarios',
    'criptomoeda',
    'bitcoin',
    'carteira recomendada',
    'small caps',
    'mercado financeiro',
    'corretora',
    'juros compostos',
    'yield',
    'debentures',
    'etf',
  ],
  Economia: [
    'economia',
    'economico',
    'selic',
    'copom',
    'banco central',
    'inflacao',
    'ipca',
    'igp-m',
    'pib',
    'dolar',
    'cambio',
    'juros',
    'taxa basica',
    'deficit',
    'superavit',
    'arcabouco fiscal',
    'politica monetaria',
    'desemprego',
    'ibge',
    'exportacao',
    'importacao',
    'balanca comercial',
    'fazenda',
    'mercado',
    'credito',
    'orcamento publico',
  ],
  Negócios: [
    'negocios',
    'empreendedor',
    'empreendedorismo',
    'empresa',
    'empresario',
    'pme',
    'pequenas empresas',
    'microempresa',
    'sebrae',
    'gestao empresarial',
    'startup',
    'franquia',
    'faturamento',
    'fluxo de caixa',
    'vendas',
    'clientes',
    'varejo',
    'comercio',
    'servicos',
    'inovacao',
    'produtividade',
    'lideranca',
    'recuperacao judicial',
    'fusao',
    'aquisicao',
  ],
};

const WORKER_RIGHTS_KEYWORDS = [
  'trabalhador',
  'empregado',
  'ferias',
  'fgts',
  'seguro-desemprego',
  'hora extra',
  'justa causa',
  'rescisao',
  'salario',
  'escala 6x1',
  'aposentadoria',
  'inss',
];

const EMPLOYER_RIGHTS_KEYWORDS = [
  'empregador',
  'patrao',
  'empresa',
  'esocial',
  'folha de pagamento',
  'passivo trabalhista',
  'acordo coletivo',
  'contratacao',
  'compliance trabalhista',
  'jornada',
];

function stripAccentsLower(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const KEYWORD_REGEX_CACHE = new Map<string, RegExp>();

function matchesKeyword(normalizedText: string, keyword: string): boolean {
  let rx = KEYWORD_REGEX_CACHE.get(keyword);
  if (!rx) {
    rx = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(keyword)}(?:$|[^a-z0-9])`);
    KEYWORD_REGEX_CACHE.set(keyword, rx);
  }
  return rx.test(normalizedText);
}

/**
 * Categorizes an article or video into one primary category and matching topic tags
 * using word-boundary keyword scoring weighted heavily toward the title.
 */
export function categorizeContentItem(input: {
  title: string;
  summary?: string;
  defaultCategory?: IntelligenceCategory;
}): { primaryCategory: IntelligenceCategory; tags: string[]; matchedScore: number } {
  const normTitle = stripAccentsLower(input.title);
  const normSummary = stripAccentsLower(input.summary || '');

  const scores: Record<IntelligenceCategory, number> = {
    Contabilidade: 0,
    Trabalhista: 0,
    Economia: 0,
    Investimentos: 0,
    Negócios: 0,
  };

  for (const category of Object.keys(KEYWORD_RULES) as IntelligenceCategory[]) {
    for (const kw of KEYWORD_RULES[category]) {
      if (matchesKeyword(normTitle, kw)) {
        scores[category] += 3;
      } else if (matchesKeyword(normSummary, kw)) {
        scores[category] += 1;
      }
    }
  }

  const ranked = (Object.entries(scores) as Array<[IntelligenceCategory, number]>)
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1]);

  const matchedScore = ranked.reduce((acc, [, s]) => acc + s, 0);
  const primaryCategory: IntelligenceCategory =
    ranked[0]?.[0] || input.defaultCategory || 'Negócios';

  const tagSet = new Set<string>([primaryCategory]);

  for (const [cat, score] of ranked) {
    if (score >= 3 && tagSet.size < 3) {
      tagSet.add(cat);
    }
  }

  // Contextual sub-tags for worker/employer rights when Trabalhista is detected
  if (primaryCategory === 'Trabalhista' || scores.Trabalhista >= 3) {
    const combined = `${normTitle} ${normSummary}`;
    const hasWorker = WORKER_RIGHTS_KEYWORDS.some((kw) => matchesKeyword(combined, kw));
    const hasEmployer = EMPLOYER_RIGHTS_KEYWORDS.some((kw) => matchesKeyword(combined, kw));
    if (hasWorker) tagSet.add('Direitos do Trabalhador');
    if (hasEmployer) tagSet.add('Direitos do Empregador');
  }

  return {
    primaryCategory,
    tags: Array.from(tagSet).slice(0, 4),
    matchedScore,
  };
}

/**
 * Safely strips HTML markup, WordPress RSS footers, decorative dividers, and entities
 * so clean plain text reaches the UI.
 */
export function sanitizePlainSummary(raw: string | undefined | null, maxLength = 240): string {
  if (!raw) return '';
  const cleaned = String(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
    })
    .replace(/\bThe post\s+.+?\s+appeared first on\s+[^.]+\.?/gi, ' ')
    .replace(/\bO post\s+.+?\s+apareceu primeiro em\s+[^.]+\.?/gi, ' ')
    .replace(/[_\-=~*•]{4,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLength) return cleaned;
  return `${cleaned.slice(0, Math.max(20, maxLength - 1)).trimEnd()}…`;
}

/**
 * Converts YouTube Data API v3 ISO-8601 duration strings (e.g. "PT1H02M05S", "PT14M8S")
 * into human-readable playback duration ("1:02:05", "14:08").
 */
export function parseIso8601Duration(iso?: string | null): string | null {
  if (!iso || typeof iso !== 'string') return null;
  const match = iso.trim().match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return null;
  const hours = Number(match[1] || 0);
  const minutes = Number(match[2] || 0);
  const seconds = Number(match[3] || 0);
  if (hours === 0 && minutes === 0 && seconds === 0) return null;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Strictly extracts and validates an 11-character YouTube video ID to prevent unsafe embed URLs.
 */
export function extractSafeYoutubeVideoId(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    let candidate = '';
    if (host === 'youtu.be') {
      candidate = parsed.pathname.replace(/^\/+/, '').split('/')[0] || '';
    } else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (parsed.pathname === '/watch') {
        candidate = parsed.searchParams.get('v') || '';
      } else {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (
          (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
          parts[1]
        ) {
          candidate = parts[1];
        }
      }
    }
    return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Validates and normalizes an external article/video URL (blocks javascript:, data:, loopback, and strips UTM noise).
 */
export function normalizeContentUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }

    const trackingParams = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_term',
      'utm_content',
      'fbclid',
      'gclid',
      'mc_cid',
      'mc_eid',
      'oc',
    ];
    for (const param of trackingParams) {
      parsed.searchParams.delete(param);
    }
    parsed.hostname = host;
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.replace(/\/+$/, '');
    }
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeThumbnailUrl(rawUrl?: string | null): string | null {
  const normalized = normalizeContentUrl(rawUrl);
  if (!normalized || !normalized.startsWith('https://')) return null;
  return normalized;
}

/**
 * Normalizes a headline into a canonical fingerprint so syndicated duplicates
 * (e.g. direct Agência Brasil article vs. Google News redirect of the exact same title)
 * are detected reliably.
 */
export function normalizeTitleFingerprint(title: string): string {
  return stripAccentsLower(title)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function itemQualityScore(item: CuratedIntelligenceItem): number {
  let score = 0;
  if (item.sourceFeed !== 'google_news_rss') score += 4;
  if (item.sourceFeed === 'youtube_api') score += 3;
  if (item.thumbnailUrl) score += 3;
  if (item.duration) score += 2;
  if (item.summary && item.summary.length >= 60 && !item.summary.startsWith('Cobertura atualizada de')) {
    score += 1;
  }
  return score;
}

/**
 * Deduplicates incoming curated items across 3 deterministic keys:
 *  1) Canonical normalized URL
 *  2) YouTube video ID (for videos across API/RSS/youtu.be links)
 *  3) Normalized headline fingerprint (for articles syndicated across multiple feeds)
 * When duplicates exist within the same batch, keeps the richer item (direct portal + thumbnail).
 */
export function deduplicateIntelligenceItems(
  incoming: CuratedIntelligenceItem[],
  existing: Array<Pick<CuratedIntelligenceItem, 'url' | 'title' | 'youtubeVideoId' | 'mediaType'>> = [],
): { uniqueItems: CuratedIntelligenceItem[]; skippedDuplicates: number } {
  const existingUrls = new Set<string>();
  const existingVideoIds = new Set<string>();
  const existingArticleTitles = new Set<string>();

  for (const ex of existing) {
    const normUrl = normalizeContentUrl(ex.url) || ex.url;
    if (normUrl) existingUrls.add(normUrl);
    if (ex.youtubeVideoId) existingVideoIds.add(ex.youtubeVideoId);
    if (ex.mediaType === 'artigo' && ex.title) {
      const fp = normalizeTitleFingerprint(ex.title);
      if (fp.length >= 24) existingArticleTitles.add(fp);
    }
  }

  // Sort incoming so higher-quality direct items (with thumbnails/durations) win intra-batch ties
  const rankedIncoming = [...incoming].sort((a, b) => itemQualityScore(b) - itemQualityScore(a));

  const seenUrls = new Set<string>(existingUrls);
  const seenVideoIds = new Set<string>(existingVideoIds);
  const seenArticleTitles = new Set<string>(existingArticleTitles);

  const uniqueItems: CuratedIntelligenceItem[] = [];
  let skippedDuplicates = 0;

  for (const item of rankedIncoming) {
    const canonicalUrl = normalizeContentUrl(item.url);
    if (!canonicalUrl || !item.title.trim()) continue;

    const videoId =
      item.mediaType === 'video'
        ? extractSafeYoutubeVideoId(item.youtubeVideoId || canonicalUrl)
        : null;
    const titleFp =
      item.mediaType === 'artigo' ? normalizeTitleFingerprint(item.title) : '';

    const isDupUrl = seenUrls.has(canonicalUrl);
    const isDupVideo = Boolean(videoId && seenVideoIds.has(videoId));
    const isDupArticleTitle = Boolean(titleFp.length >= 24 && seenArticleTitles.has(titleFp));

    if (isDupUrl || isDupVideo || isDupArticleTitle) {
      skippedDuplicates += 1;
      continue;
    }

    seenUrls.add(canonicalUrl);
    if (videoId) seenVideoIds.add(videoId);
    if (titleFp.length >= 24) seenArticleTitles.add(titleFp);

    uniqueItems.push({
      ...item,
      url: canonicalUrl,
      youtubeVideoId: videoId ?? item.youtubeVideoId ?? null,
    });
  }

  return { uniqueItems, skippedDuplicates };
}

export function matchesFilterCategory(
  item: Pick<CuratedIntelligenceItem, 'primaryCategory' | 'tags'>,
  filter: IntelligenceFilterCategory,
): boolean {
  if (filter === 'Todos') return true;
  if (filter === 'Economia & Investimentos') {
    return (
      item.primaryCategory === 'Economia' ||
      item.primaryCategory === 'Investimentos' ||
      item.tags.includes('Economia') ||
      item.tags.includes('Investimentos')
    );
  }
  return item.primaryCategory === filter || item.tags.includes(filter);
}

/**
 * Computes the next 2-hour cron boundary (00:00, 02:00, 04:00, ... local server time) for display.
 */
export function computeNextTwoHourCronIso(now: Date = new Date()): string {
  const next = new Date(now.getTime());
  next.setMinutes(0, 0, 0);
  const currentHour = next.getHours();
  const nextEvenHour = currentHour + (2 - (currentHour % 2));
  next.setHours(nextEvenHour);
  return next.toISOString();
}
