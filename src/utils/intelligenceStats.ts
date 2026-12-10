export interface IntelligenceStatsInputItem {
  id?: number;
  mediaType: 'artigo' | 'video';
  title: string;
  url: string;
  thumbnailUrl?: string | null;
  sourceName: string;
  primaryCategory: string;
  youtubeVideoId?: string | null;
  duration?: string | null;
  accessCount?: number;
  lastAccessedAtIso?: string | null;
  publishedAtIso: string;
}

export interface IntelligenceCategoryStatPoint {
  category: string;
  shortLabel: string;
  artigos: number;
  videos: number;
  total: number;
  acessos: number;
}

export interface IntelligenceRankedItem {
  id?: number;
  mediaType: 'artigo' | 'video';
  title: string;
  url: string;
  thumbnailUrl?: string | null;
  sourceName: string;
  primaryCategory: string;
  youtubeVideoId?: string | null;
  duration?: string | null;
  accessCount: number;
  lastAccessedAtIso?: string | null;
  publishedAtIso: string;
}

export interface IntelligenceStatsSummary {
  totalItems: number;
  totalArticles: number;
  totalVideos: number;
  totalAccesses: number;
  hasRecordedAccesses: boolean;
  topCategoryName: string;
  categorySeries: IntelligenceCategoryStatPoint[];
  topArticles: IntelligenceRankedItem[];
  topVideos: IntelligenceRankedItem[];
}

const ORDERED_CATEGORIES: Array<{ key: string; shortLabel: string }> = [
  { key: 'Contabilidade', shortLabel: 'Contábil' },
  { key: 'Trabalhista', shortLabel: 'Trabalhista' },
  { key: 'Economia', shortLabel: 'Economia' },
  { key: 'Investimentos', shortLabel: 'Invest.' },
  { key: 'Negócios', shortLabel: 'Negócios' },
];

function safeAccessCount(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 0;
  return Math.floor(val);
}

function parseTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function rankByPopularityThenRecency(
  a: IntelligenceRankedItem,
  b: IntelligenceRankedItem,
): number {
  if (b.accessCount !== a.accessCount) {
    return b.accessCount - a.accessCount;
  }
  const lastDiff = parseTimestampMs(b.lastAccessedAtIso) - parseTimestampMs(a.lastAccessedAtIso);
  if (lastDiff !== 0) return lastDiff;
  return parseTimestampMs(b.publishedAtIso) - parseTimestampMs(a.publishedAtIso);
}

/**
 * Computes statistical summaries, category series for Recharts visualization,
 * and ranked lists ("Artigos mais lidos" and "Vídeos em destaque") purely from stored items.
 */
export function buildIntelligenceStatsSummary(
  items: IntelligenceStatsInputItem[],
  topLimit = 3,
): IntelligenceStatsSummary {
  const safeLimit = Math.max(1, Math.min(10, Math.floor(topLimit)));
  const categoryMap = new Map<string, IntelligenceCategoryStatPoint>();

  for (const cat of ORDERED_CATEGORIES) {
    categoryMap.set(cat.key, {
      category: cat.key,
      shortLabel: cat.shortLabel,
      artigos: 0,
      videos: 0,
      total: 0,
      acessos: 0,
    });
  }

  let totalArticles = 0;
  let totalVideos = 0;
  let totalAccesses = 0;

  const articles: IntelligenceRankedItem[] = [];
  const videos: IntelligenceRankedItem[] = [];

  for (const raw of items) {
    const accessCount = safeAccessCount(raw.accessCount);
    totalAccesses += accessCount;

    const entry = categoryMap.get(raw.primaryCategory) || categoryMap.get('Negócios')!;
    entry.total += 1;
    entry.acessos += accessCount;

    const normalized: IntelligenceRankedItem = {
      id: raw.id,
      mediaType: raw.mediaType,
      title: raw.title,
      url: raw.url,
      thumbnailUrl: raw.thumbnailUrl ?? null,
      sourceName: raw.sourceName,
      primaryCategory: raw.primaryCategory,
      youtubeVideoId: raw.youtubeVideoId ?? null,
      duration: raw.duration ?? null,
      accessCount,
      lastAccessedAtIso: raw.lastAccessedAtIso ?? null,
      publishedAtIso: raw.publishedAtIso,
    };

    if (raw.mediaType === 'video') {
      totalVideos += 1;
      entry.videos += 1;
      videos.push(normalized);
    } else {
      totalArticles += 1;
      entry.artigos += 1;
      articles.push(normalized);
    }
  }

  articles.sort(rankByPopularityThenRecency);
  videos.sort(rankByPopularityThenRecency);

  const categorySeries = ORDERED_CATEGORIES.map((c) => categoryMap.get(c.key)!);
  const topCategory = [...categorySeries].sort((a, b) =>
    totalAccesses > 0 ? b.acessos - a.acessos || b.total - a.total : b.total - a.total,
  )[0];

  return {
    totalItems: items.length,
    totalArticles,
    totalVideos,
    totalAccesses,
    hasRecordedAccesses: totalAccesses > 0,
    topCategoryName: topCategory && topCategory.total > 0 ? topCategory.category : 'Contabilidade',
    categorySeries,
    topArticles: articles.slice(0, safeLimit),
    topVideos: videos.slice(0, safeLimit),
  };
}
