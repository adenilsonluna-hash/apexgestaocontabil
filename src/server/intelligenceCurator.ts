import Parser from 'rss-parser';
import {
  categorizeContentItem,
  type CuratedIntelligenceItem,
  extractSafeYoutubeVideoId,
  type IntelligenceCategory,
  type IntelligenceSourceFeed,
  type IntelligenceSyncSummary,
  normalizeContentUrl,
  normalizeThumbnailUrl,
  parseIso8601Duration,
  sanitizePlainSummary,
} from './intelligenceClassifier.js';
import {
  recordIntelligenceSyncRun,
  upsertIntelligenceItems,
} from '../db/intelligence.js';
import {
  IntelligenceCronScheduler,
  type IntelligenceCronStatusSnapshot,
} from './intelligenceCronJob.js';

interface ExtendedRssItem {
  title?: string;
  link?: string;
  isoDate?: string;
  pubDate?: string;
  contentSnippet?: string;
  content?: string;
  summary?: string;
  creator?: string;
  author?: string;
  enclosure?: { url?: string };
  mediaContent?: { $?: { url?: string } } | Array<{ $?: { url?: string } }>;
  mediaThumbnail?: { $?: { url?: string } } | Array<{ $?: { url?: string } }>;
  mediaGroup?: {
    'media:thumbnail'?: Array<{ $?: { url?: string } }>;
    'media:description'?: string[];
  };
  ytVideoId?: string;
  source?: string | { _?: string };
}

interface ArticleFeedSource {
  id: string;
  sourceFeed: IntelligenceSourceFeed;
  sourceName: string;
  url: string;
  defaultCategory: IntelligenceCategory;
  maxItems: number;
  requireTopicMatch?: boolean;
}

interface YoutubeChannelFeedSource {
  channelId: string;
  channelName: string;
  defaultCategory: IntelligenceCategory;
  maxItems: number;
}

const ARTICLE_RSS_SOURCES: ArticleFeedSource[] = [
  {
    id: 'google_news_contabilidade',
    sourceFeed: 'google_news_rss',
    sourceName: 'Google News · Contabilidade',
    url: 'https://news.google.com/rss/search?q=contabilidade+OR+%22Receita+Federal%22+OR+%22Simples+Nacional%22+OR+%22reforma+tribut%C3%A1ria%22&hl=pt-BR&gl=BR&ceid=BR:pt-419',
    defaultCategory: 'Contabilidade',
    maxItems: 8,
  },
  {
    id: 'google_news_trabalhista',
    sourceFeed: 'google_news_rss',
    sourceName: 'Google News · Trabalhista',
    url: 'https://news.google.com/rss/search?q=%22direitos+do+trabalhador%22+OR+%22direitos+do+empregador%22+OR+CLT+OR+FGTS+OR+eSocial&hl=pt-BR&gl=BR&ceid=BR:pt-419',
    defaultCategory: 'Trabalhista',
    maxItems: 8,
  },
  {
    id: 'google_news_tst',
    sourceFeed: 'tst',
    sourceName: 'TST — Tribunal Superior do Trabalho',
    url: 'https://news.google.com/rss/search?q=site:tst.jus.br&hl=pt-BR&gl=BR&ceid=BR:pt-419',
    defaultCategory: 'Trabalhista',
    maxItems: 6,
  },
  {
    id: 'google_news_economia_inv',
    sourceFeed: 'google_news_rss',
    sourceName: 'Google News · Economia & Investimentos',
    url: 'https://news.google.com/rss/search?q=economia+Brasil+OR+Selic+OR+%22Tesouro+Direto%22+OR+investimentos&hl=pt-BR&gl=BR&ceid=BR:pt-419',
    defaultCategory: 'Economia',
    maxItems: 8,
  },
  {
    id: 'google_news_negocios',
    sourceFeed: 'google_news_rss',
    sourceName: 'Google News · Negócios',
    url: 'https://news.google.com/rss/search?q=empreendedorismo+OR+PMEs+OR+%22gest%C3%A3o+empresarial%22+OR+Sebrae&hl=pt-BR&gl=BR&ceid=BR:pt-419',
    defaultCategory: 'Negócios',
    maxItems: 8,
  },
  {
    id: 'agencia_brasil_economia',
    sourceFeed: 'agencia_brasil',
    sourceName: 'Agência Brasil',
    url: 'https://agenciabrasil.ebc.com.br/rss/economia/feed.xml',
    defaultCategory: 'Economia',
    maxItems: 8,
  },
  {
    id: 'infomoney_main',
    sourceFeed: 'infomoney',
    sourceName: 'InfoMoney',
    url: 'https://www.infomoney.com.br/feed/',
    defaultCategory: 'Investimentos',
    maxItems: 14,
    requireTopicMatch: true,
  },
];

// Official Brazilian institutions & business channels (verified live Atom/RSS feeds)
const OFFICIAL_YOUTUBE_CHANNEL_FEEDS: YoutubeChannelFeedSource[] = [
  {
    channelId: 'UCxvF7sWmIygW0zCZa7N947Q',
    channelName: 'TV Receita Federal',
    defaultCategory: 'Contabilidade',
    maxItems: 5,
  },
  {
    channelId: 'UC6PpjezXs_gRswQtqlo0bHA',
    channelName: 'TST — Tribunal Superior do Trabalho',
    defaultCategory: 'Trabalhista',
    maxItems: 5,
  },
  {
    channelId: 'UCjJNosRm3dZYv87qG8icuzg',
    channelName: 'InfoMoney',
    defaultCategory: 'Investimentos',
    maxItems: 6,
  },
  {
    channelId: 'UCBqosmarVhVAKYXGVt1JvnA',
    channelName: 'Sebrae',
    defaultCategory: 'Negócios',
    maxItems: 5,
  },
];

const YOUTUBE_API_SEARCH_TOPICS: Array<{
  query: string;
  defaultCategory: IntelligenceCategory;
  maxResults: number;
}> = [
  {
    query: 'contabilidade reforma tributaria simples nacional receita federal',
    defaultCategory: 'Contabilidade',
    maxResults: 6,
  },
  {
    query: 'direitos do trabalhador empregador clt tst esocial fgts',
    defaultCategory: 'Trabalhista',
    maxResults: 6,
  },
  {
    query: 'economia brasil selic investimentos negocios pmes',
    defaultCategory: 'Economia',
    maxResults: 6,
  },
];

const rssParser = new Parser<Record<string, unknown>, ExtendedRssItem>({
  timeout: 10000,
  headers: {
    'User-Agent': 'APEX-Intelligence-Curator/1.0 (+https://apex.contabilidade)',
    Accept: 'application/rss+xml, application/xml, application/atom+xml, text/xml',
  },
  customFields: {
    item: [
      ['media:content', 'mediaContent'],
      ['media:thumbnail', 'mediaThumbnail'],
      ['media:group', 'mediaGroup'],
      ['yt:videoId', 'ytVideoId'],
      ['source', 'source'],
    ],
  },
});

function extractThumbnailFromRssItem(item: ExtendedRssItem): string | null {
  if (item.enclosure?.url) {
    const ok = normalizeThumbnailUrl(item.enclosure.url);
    if (ok) return ok;
  }

  const mc = item.mediaContent;
  if (Array.isArray(mc)) {
    for (const entry of mc) {
      const ok = normalizeThumbnailUrl(entry?.$?.url);
      if (ok) return ok;
    }
  } else if (mc?.$?.url) {
    const ok = normalizeThumbnailUrl(mc.$.url);
    if (ok) return ok;
  }

  const mt = item.mediaThumbnail;
  if (Array.isArray(mt)) {
    for (const entry of mt) {
      const ok = normalizeThumbnailUrl(entry?.$?.url);
      if (ok) return ok;
    }
  } else if (mt?.$?.url) {
    const ok = normalizeThumbnailUrl(mt.$.url);
    if (ok) return ok;
  }

  const mgThumb = item.mediaGroup?.['media:thumbnail']?.[0]?.$?.url;
  if (mgThumb) {
    const ok = normalizeThumbnailUrl(mgThumb);
    if (ok) return ok;
  }

  // Fallback: extract first HTTPS <img src="..."> from RSS HTML content
  const html = item.content || item.summary || '';
  const imgMatch = html.match(/<img[^>]+src=["'](https:\/\/[^"']+)["']/i);
  if (imgMatch?.[1]) {
    return normalizeThumbnailUrl(imgMatch[1]);
  }

  return null;
}

function cleanGoogleNewsTitleAndSource(
  rawTitle: string,
  fallbackSource: string,
  itemSource?: string | { _?: string },
): { title: string; sourceName: string } {
  const explicitSource =
    typeof itemSource === 'string'
      ? itemSource.trim()
      : typeof itemSource?._ === 'string'
        ? itemSource._.trim()
        : '';

  // Google News titles often end with " - Nome do Portal"
  const lastDash = rawTitle.lastIndexOf(' - ');
  if (lastDash > 20) {
    const titlePart = rawTitle.slice(0, lastDash).trim();
    const trailingSource = rawTitle.slice(lastDash + 3).trim();
    if (trailingSource.length >= 2 && trailingSource.length <= 60) {
      return {
        title: titlePart,
        sourceName: explicitSource || trailingSource || fallbackSource,
      };
    }
  }

  return {
    title: rawTitle.trim(),
    sourceName: explicitSource || fallbackSource,
  };
}

function parsePublishedIso(raw?: string): string {
  if (!raw) return new Date().toISOString();
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString();
  return parsed.toISOString();
}

async function fetchArticlesFromRssFeeds(): Promise<{
  items: CuratedIntelligenceItem[];
  failedSources: string[];
}> {
  const collected: CuratedIntelligenceItem[] = [];
  const failedSources: string[] = [];

  await Promise.all(
    ARTICLE_RSS_SOURCES.map(async (src) => {
      try {
        const feed = await rssParser.parseURL(src.url);
        const entries = (feed.items || []).slice(0, src.maxItems);

        for (const entry of entries) {
          const url = normalizeContentUrl(entry.link);
          const rawTitle = sanitizePlainSummary(entry.title, 220);
          if (!url || !rawTitle) continue;

          const { title, sourceName } =
            src.sourceFeed === 'google_news_rss' || src.id === 'google_news_tst'
              ? cleanGoogleNewsTitleAndSource(rawTitle, src.sourceName, entry.source)
              : { title: rawTitle, sourceName: src.sourceName };

          const rawSummary = sanitizePlainSummary(
            entry.contentSnippet || entry.summary || entry.content,
            240,
          );
          // Avoid repeating exact title as summary on Google News entries
          const summary =
            rawSummary && rawSummary.toLowerCase() !== title.toLowerCase()
              ? rawSummary
              : `Cobertura atualizada de ${sourceName} sobre ${src.defaultCategory.toLowerCase()} e legislação vigente.`;

          const { primaryCategory, tags, matchedScore } = categorizeContentItem({
            title,
            summary,
            defaultCategory: src.defaultCategory,
          });
          if (src.requireTopicMatch && matchedScore === 0) {
            continue;
          }

          collected.push({
            mediaType: 'artigo',
            title,
            summary,
            url,
            thumbnailUrl: extractThumbnailFromRssItem(entry),
            sourceName,
            sourceFeed: src.sourceFeed,
            primaryCategory,
            tags,
            youtubeVideoId: null,
            duration: null,
            publishedAtIso: parsePublishedIso(entry.isoDate || entry.pubDate),
          });
        }
      } catch {
        failedSources.push(src.id);
      }
    }),
  );

  return { items: collected, failedSources };
}

/**
 * Fetches latest 7-day videos via YouTube Data API v3 (search + videos endpoints for exact durations).
 */
async function fetchVideosFromYouTubeDataApi(apiKey: string): Promise<{
  items: CuratedIntelligenceItem[];
  ok: boolean;
}> {
  const publishedAfter = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const candidates = new Map<
    string,
    {
      videoId: string;
      title: string;
      summary: string;
      channelTitle: string;
      thumbnailUrl: string | null;
      publishedAtIso: string;
      defaultCategory: IntelligenceCategory;
    }
  >();

  let anySuccess = false;

  await Promise.all(
    YOUTUBE_API_SEARCH_TOPICS.map(async (topic) => {
      try {
        const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
        searchUrl.searchParams.set('part', 'snippet');
        searchUrl.searchParams.set('type', 'video');
        searchUrl.searchParams.set('q', topic.query);
        searchUrl.searchParams.set('relevanceLanguage', 'pt');
        searchUrl.searchParams.set('regionCode', 'BR');
        searchUrl.searchParams.set('order', 'date');
        searchUrl.searchParams.set('publishedAfter', publishedAfter);
        searchUrl.searchParams.set('maxResults', String(topic.maxResults));
        searchUrl.searchParams.set('key', apiKey);

        const res = await fetch(searchUrl.toString(), {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) return;
        anySuccess = true;

        const data = (await res.json()) as {
          items?: Array<{
            id?: { videoId?: string };
            snippet?: {
              title?: string;
              description?: string;
              channelTitle?: string;
              publishedAt?: string;
              thumbnails?: {
                high?: { url?: string };
                medium?: { url?: string };
                default?: { url?: string };
              };
            };
          }>;
        };

        for (const row of data.items || []) {
          const videoId = extractSafeYoutubeVideoId(row.id?.videoId);
          const title = sanitizePlainSummary(row.snippet?.title, 200);
          if (!videoId || !title || candidates.has(videoId)) continue;

          candidates.set(videoId, {
            videoId,
            title,
            summary: sanitizePlainSummary(row.snippet?.description, 220),
            channelTitle: sanitizePlainSummary(row.snippet?.channelTitle, 100) || 'YouTube',
            thumbnailUrl:
              normalizeThumbnailUrl(
                row.snippet?.thumbnails?.high?.url ||
                  row.snippet?.thumbnails?.medium?.url ||
                  row.snippet?.thumbnails?.default?.url,
              ) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            publishedAtIso: parsePublishedIso(row.snippet?.publishedAt),
            defaultCategory: topic.defaultCategory,
          });
        }
      } catch {
        // Continue with remaining topics
      }
    }),
  );

  if (candidates.size === 0) {
    return { items: [], ok: anySuccess };
  }

  // Batch fetch video durations via videos.list
  const durationMap = new Map<string, string>();
  try {
    const ids = Array.from(candidates.keys()).slice(0, 50).join(',');
    const detailsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    detailsUrl.searchParams.set('part', 'contentDetails');
    detailsUrl.searchParams.set('id', ids);
    detailsUrl.searchParams.set('key', apiKey);

    const detRes = await fetch(detailsUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (detRes.ok) {
      const detJson = (await detRes.json()) as {
        items?: Array<{ id?: string; contentDetails?: { duration?: string } }>;
      };
      for (const v of detJson.items || []) {
        const formatted = parseIso8601Duration(v.contentDetails?.duration);
        if (v.id && formatted) {
          durationMap.set(v.id, formatted);
        }
      }
    }
  } catch {
    // Durations optional if batch call fails
  }

  const curated: CuratedIntelligenceItem[] = [];
  for (const cand of candidates.values()) {
    const { primaryCategory, tags } = categorizeContentItem({
      title: cand.title,
      summary: cand.summary,
      defaultCategory: cand.defaultCategory,
    });
    curated.push({
      mediaType: 'video',
      title: cand.title,
      summary:
        cand.summary || `Vídeo publicado no canal ${cand.channelTitle} sobre ${primaryCategory}.`,
      url: `https://www.youtube.com/watch?v=${cand.videoId}`,
      thumbnailUrl: cand.thumbnailUrl,
      sourceName: cand.channelTitle,
      sourceFeed: 'youtube_api',
      primaryCategory,
      tags,
      youtubeVideoId: cand.videoId,
      duration: durationMap.get(cand.videoId) || null,
      publishedAtIso: cand.publishedAtIso,
    });
  }

  return { items: curated, ok: true };
}

/**
 * Fallback real YouTube video curation using official Brazilian institution YouTube Atom feeds
 * whenever YOUTUBE_API_KEY is not configured in process.env.
 */
async function fetchVideosFromOfficialYoutubeFeeds(): Promise<CuratedIntelligenceItem[]> {
  const curated: CuratedIntelligenceItem[] = [];

  await Promise.all(
    OFFICIAL_YOUTUBE_CHANNEL_FEEDS.map(async (channel) => {
      try {
        const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel.channelId}`;
        const feed = await rssParser.parseURL(feedUrl);
        const entries = (feed.items || []).slice(0, channel.maxItems);

        for (const entry of entries) {
          const videoId = extractSafeYoutubeVideoId(entry.ytVideoId || entry.link);
          const title = sanitizePlainSummary(entry.title, 200);
          if (!videoId || !title) continue;

          const desc = sanitizePlainSummary(
            entry.mediaGroup?.['media:description']?.[0] || entry.contentSnippet || entry.summary,
            220,
          );
          const { primaryCategory, tags } = categorizeContentItem({
            title,
            summary: desc,
            defaultCategory: channel.defaultCategory,
          });

          curated.push({
            mediaType: 'video',
            title,
            summary:
              desc || `Vídeo oficial publicado pelo canal ${channel.channelName} sobre ${primaryCategory}.`,
            url: `https://www.youtube.com/watch?v=${videoId}`,
            thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            sourceName: channel.channelName,
            sourceFeed: 'youtube_rss',
            primaryCategory,
            tags,
            youtubeVideoId: videoId,
            duration: null,
            publishedAtIso: parsePublishedIso(entry.isoDate || entry.pubDate),
          });
        }
      } catch {
        // Ignore individual channel timeout
      }
    }),
  );

  return curated;
}

/**
 * Executes a single automated curation pass (RSS Articles + YouTube Data API v3 / Official Channel Feeds),
 * deduplicates by canonical URL, YouTube video ID, and syndicated headline fingerprint,
 * and records sync run history.
 */
async function performIntelligenceSyncPass(
  trigger: 'cron' | 'manual' | 'startup' = 'manual',
): Promise<IntelligenceSyncSummary> {
  const startedAtIso = new Date().toISOString();
  try {
    const youtubeApiKey = (process.env.YOUTUBE_API_KEY || '').trim();

    const [articlesRes, videosRes] = await Promise.all([
      fetchArticlesFromRssFeeds(),
      youtubeApiKey
        ? fetchVideosFromYouTubeDataApi(youtubeApiKey).then(async (apiRes) => {
            if (apiRes.items.length > 0) {
              return {
                items: apiRes.items,
                source: 'youtube_api_v3' as const,
              };
            }
            const fallback = await fetchVideosFromOfficialYoutubeFeeds();
            return {
              items: fallback,
              source: (fallback.length > 0 ? 'youtube_rss' : 'nenhuma') as
                | 'youtube_rss'
                | 'nenhuma',
            };
          })
        : fetchVideosFromOfficialYoutubeFeeds().then((items) => ({
            items,
            source: (items.length > 0 ? 'youtube_rss' : 'nenhuma') as
              | 'youtube_rss'
              | 'nenhuma',
          })),
    ]);

    const combined = [...articlesRes.items, ...videosRes.items];
    const { insertedCount, skippedDuplicates } = await upsertIntelligenceItems(combined);

    const status: IntelligenceSyncSummary['status'] =
      combined.length === 0
        ? 'erro'
        : articlesRes.failedSources.length > 0
          ? 'parcial'
          : 'sucesso';

    const notesParts: string[] = [];
    if (articlesRes.failedSources.length > 0) {
      notesParts.push(`Fontes temporariamente indisponíveis: ${articlesRes.failedSources.length}`);
    }
    if (!youtubeApiKey) {
      notesParts.push(
        'Vídeos coletados dos canais oficiais (configure YOUTUBE_API_KEY para busca global 7d + duração)',
      );
    }

    const summary: IntelligenceSyncSummary = {
      trigger,
      status,
      articlesFetched: articlesRes.items.length,
      videosFetched: videosRes.items.length,
      insertedCount,
      skippedDuplicates,
      youtubeSource: videosRes.source,
      notes: notesParts.length > 0 ? notesParts.join(' · ') : null,
      startedAtIso,
      finishedAtIso: new Date().toISOString(),
    };

    const recorded = await recordIntelligenceSyncRun(summary);
    console.log(
      `[IntelligenceCron] trigger=${trigger} status=${recorded.status} fetched=${articlesRes.items.length}a/${videosRes.items.length}v inserted=${insertedCount} skippedDuplicates=${skippedDuplicates}`,
    );
    return recorded;
  } catch {
    const failed: IntelligenceSyncSummary = {
      trigger,
      status: 'erro',
      articlesFetched: 0,
      videosFetched: 0,
      insertedCount: 0,
      skippedDuplicates: 0,
      youtubeSource: 'nenhuma',
      notes: 'Falha inesperada na rotina de curadoria automática.',
      startedAtIso,
      finishedAtIso: new Date().toISOString(),
    };
    return await recordIntelligenceSyncRun(failed);
  }
}

export const sharedIntelligenceCronScheduler = new IntelligenceCronScheduler(
  performIntelligenceSyncPass,
);

/**
 * Runs a coalesced curation pass guarded by the scheduler mutex so concurrent
 * cron ticks, startup hydration, and manual/webhook triggers never overlap.
 */
export async function runIntelligenceSync(
  trigger: 'cron' | 'manual' | 'startup' = 'manual',
): Promise<IntelligenceSyncSummary> {
  return sharedIntelligenceCronScheduler.executeOnce(trigger);
}

/**
 * Starts the 2-hour automated curation Cron Job ("0 *\/2 * * *", America/Sao_Paulo)
 * invoking /api/intelligence/cron/trigger over authenticated loopback HTTP.
 */
export function startIntelligenceCronWorker(options?: {
  port?: number;
  runStartupHydration?: boolean;
}): boolean {
  return sharedIntelligenceCronScheduler.start(options);
}

/**
 * Stops the scheduled 2-hour Cron Job cleanly during server shutdown.
 */
export function stopIntelligenceCronWorker(): boolean {
  return sharedIntelligenceCronScheduler.stop();
}

export function getIntelligenceInternalCronSecret(): string {
  return sharedIntelligenceCronScheduler.getInternalRuntimeSecret();
}

export function getIntelligenceCronStatus(): IntelligenceCronStatusSnapshot {
  return sharedIntelligenceCronScheduler.getStatus();
}

export function getIntelligenceCronMeta() {
  const status = sharedIntelligenceCronScheduler.getStatus();
  return {
    cronActive: status.active,
    cronExpression: status.cronExpression,
    timezone: status.timezone,
    intervalHours: status.intervalHours,
    endpointPath: status.endpointPath,
    cronSecretConfigured: status.cronSecretConfigured,
    nextScheduledRunIso: status.nextScheduledRunIso,
    youtubeApiConfigured: status.youtubeApiConfigured,
    syncInProgress: status.syncInProgress,
  };
}
