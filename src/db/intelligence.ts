import fs from 'node:fs/promises';
import path from 'node:path';
import { desc, eq, sql } from 'drizzle-orm';
import { db } from './index.js';
import { intelligenceItems, intelligenceSyncRuns } from './schema.js';
import { resolveServerDataDir } from '../server/runtimePaths.js';
import {
  type CuratedIntelligenceItem,
  deduplicateIntelligenceItems,
  type IntelligenceCategory,
  type IntelligenceFilterCategory,
  type IntelligenceMediaType,
  type IntelligenceSourceFeed,
  type IntelligenceSyncSummary,
  matchesFilterCategory,
  normalizeContentUrl,
} from '../server/intelligenceClassifier.js';
import {
  buildIntelligenceStatsSummary,
  type IntelligenceStatsSummary,
} from '../utils/intelligenceStats.js';

interface LocalCachePayload {
  items: CuratedIntelligenceItem[];
  lastSync: IntelligenceSyncSummary | null;
  recentRuns: IntelligenceSyncSummary[];
}

const CACHE_DIR = resolveServerDataDir();
const CACHE_FILE = path.join(CACHE_DIR, 'intelligence-cache.json');
const MAX_LOCAL_RUN_HISTORY = 20;

let memoryCache: LocalCachePayload | null = null;
let sqlAvailability: 'unknown' | 'available' | 'unavailable' = 'unknown';

async function loadLocalCache(): Promise<LocalCachePayload> {
  if (memoryCache) return memoryCache;
  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalCachePayload>;
    const lastSync = parsed.lastSync || null;
    const recentRuns = Array.isArray(parsed.recentRuns)
      ? parsed.recentRuns
      : lastSync
        ? [lastSync]
        : [];
    memoryCache = {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      lastSync,
      recentRuns,
    };
  } catch {
    memoryCache = { items: [], lastSync: null, recentRuns: [] };
  }
  return memoryCache;
}

async function persistLocalCache(payload: LocalCachePayload): Promise<void> {
  memoryCache = payload;
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(CACHE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Keep in-memory cache active if filesystem is read-only
  }
}

async function isSqlStoreReady(): Promise<boolean> {
  if (!process.env.SQL_HOST || !process.env.SQL_DB_NAME) {
    sqlAvailability = 'unavailable';
    return false;
  }
  if (sqlAvailability === 'available') return true;
  if (sqlAvailability === 'unavailable') return false;

  try {
    await db.execute(sql`SELECT 1 FROM intelligence_items LIMIT 1`);
    sqlAvailability = 'available';
    return true;
  } catch {
    sqlAvailability = 'unavailable';
    return false;
  }
}

function mapDbRowToItem(row: typeof intelligenceItems.$inferSelect): CuratedIntelligenceItem {
  const tags = Array.isArray(row.tagsJson)
    ? row.tagsJson.filter((t): t is string => typeof t === 'string')
    : [row.primaryCategory];
  return {
    id: row.id,
    mediaType: row.mediaType === 'video' ? 'video' : 'artigo',
    title: row.title,
    summary: row.summary || '',
    url: row.url,
    thumbnailUrl: row.thumbnailUrl,
    sourceName: row.sourceName,
    sourceFeed: row.sourceFeed as IntelligenceSourceFeed,
    primaryCategory: row.primaryCategory as IntelligenceCategory,
    tags,
    youtubeVideoId: row.youtubeVideoId,
    duration: row.duration,
    accessCount: row.accessCount ?? 0,
    lastAccessedAtIso: row.lastAccessedAt ? row.lastAccessedAt.toISOString() : null,
    publishedAtIso: row.publishedAt.toISOString(),
    collectedAtIso: row.collectedAt.toISOString(),
  };
}

function mapDbSyncRun(row: typeof intelligenceSyncRuns.$inferSelect): IntelligenceSyncSummary {
  return {
    id: row.id,
    trigger: (row.trigger as IntelligenceSyncSummary['trigger']) || 'cron',
    status: (row.status as IntelligenceSyncSummary['status']) || 'sucesso',
    articlesFetched: row.articlesFetched,
    videosFetched: row.videosFetched,
    insertedCount: row.insertedCount,
    skippedDuplicates: row.skippedDuplicates,
    youtubeSource:
      (row.youtubeSource as IntelligenceSyncSummary['youtubeSource']) || 'youtube_rss',
    notes: row.notes,
    startedAtIso: row.startedAt.toISOString(),
    finishedAtIso: row.finishedAt.toISOString(),
  };
}

/**
 * Inserts newly curated articles and videos into PostgreSQL (Cloud SQL) with 3-layer deduplication
 * (canonical URL, YouTube video ID, and syndicated headline fingerprint + SQL unique index on URL),
 * falling back seamlessly to the local server cache if PostgreSQL is unreachable in preview.
 */
export async function upsertIntelligenceItems(
  incoming: CuratedIntelligenceItem[],
): Promise<{ insertedCount: number; skippedDuplicates: number; storage: 'postgresql' | 'local_cache' }> {
  if (incoming.length === 0) {
    const ready = await isSqlStoreReady();
    return {
      insertedCount: 0,
      skippedDuplicates: 0,
      storage: ready ? 'postgresql' : 'local_cache',
    };
  }

  if (await isSqlStoreReady()) {
    try {
      const existingRows = await db
        .select({
          url: intelligenceItems.url,
          title: intelligenceItems.title,
          youtubeVideoId: intelligenceItems.youtubeVideoId,
          mediaType: intelligenceItems.mediaType,
        })
        .from(intelligenceItems)
        .orderBy(desc(intelligenceItems.publishedAt))
        .limit(400);

      const { uniqueItems, skippedDuplicates: preSkipped } = deduplicateIntelligenceItems(
        incoming,
        existingRows.map((r) => ({
          url: r.url,
          title: r.title,
          youtubeVideoId: r.youtubeVideoId,
          mediaType: r.mediaType === 'video' ? 'video' : 'artigo',
        })),
      );

      if (uniqueItems.length === 0) {
        return { insertedCount: 0, skippedDuplicates: preSkipped, storage: 'postgresql' };
      }

      const now = new Date();
      const rowsToInsert = uniqueItems.map((item) => ({
        mediaType: item.mediaType,
        title: item.title.slice(0, 280),
        summary: (item.summary || '').slice(0, 600),
        url: item.url,
        thumbnailUrl: item.thumbnailUrl || null,
        sourceName: item.sourceName.slice(0, 120),
        sourceFeed: item.sourceFeed,
        primaryCategory: item.primaryCategory,
        tagsJson: item.tags,
        youtubeVideoId: item.youtubeVideoId || null,
        duration: item.duration || null,
        publishedAt: new Date(item.publishedAtIso),
        collectedAt: now,
      }));

      const inserted = await db
        .insert(intelligenceItems)
        .values(rowsToInsert)
        .onConflictDoNothing({ target: intelligenceItems.url })
        .returning({ id: intelligenceItems.id });

      const insertedCount = inserted.length;
      const sqlConflicts = Math.max(0, uniqueItems.length - insertedCount);
      return {
        insertedCount,
        skippedDuplicates: preSkipped + sqlConflicts,
        storage: 'postgresql',
      };
    } catch {
      sqlAvailability = 'unavailable';
    }
  }

  // Fallback atomic cache with 3-layer deduplication (URL, videoId, syndicated headline)
  const cache = await loadLocalCache();
  const { uniqueItems, skippedDuplicates } = deduplicateIntelligenceItems(incoming, cache.items);
  const nowIso = new Date().toISOString();
  let nextId = cache.items.reduce((max, it) => Math.max(max, it.id || 0), 0) + 1;

  for (const item of uniqueItems) {
    cache.items.push({
      ...item,
      id: nextId++,
      collectedAtIso: nowIso,
    });
  }

  // Keep latest 250 items sorted by publication date desc
  cache.items.sort(
    (a, b) => new Date(b.publishedAtIso).getTime() - new Date(a.publishedAtIso).getTime(),
  );
  cache.items = cache.items.slice(0, 250);
  await persistLocalCache(cache);

  return {
    insertedCount: uniqueItems.length,
    skippedDuplicates,
    storage: 'local_cache',
  };
}

export async function recordIntelligenceSyncRun(
  summary: IntelligenceSyncSummary,
): Promise<IntelligenceSyncSummary> {
  if (await isSqlStoreReady()) {
    try {
      const [inserted] = await db
        .insert(intelligenceSyncRuns)
        .values({
          trigger: summary.trigger,
          status: summary.status,
          articlesFetched: summary.articlesFetched,
          videosFetched: summary.videosFetched,
          insertedCount: summary.insertedCount,
          skippedDuplicates: summary.skippedDuplicates,
          youtubeSource: summary.youtubeSource,
          notes: summary.notes || null,
          startedAt: new Date(summary.startedAtIso),
          finishedAt: new Date(summary.finishedAtIso),
        })
        .returning();

      if (inserted) {
        return mapDbSyncRun(inserted);
      }
    } catch {
      sqlAvailability = 'unavailable';
    }
  }

  const cache = await loadLocalCache();
  const nextRunId = (cache.recentRuns[0]?.id || 0) + 1;
  const saved: IntelligenceSyncSummary = { ...summary, id: summary.id ?? nextRunId };
  cache.lastSync = saved;
  cache.recentRuns = [saved, ...cache.recentRuns].slice(0, MAX_LOCAL_RUN_HISTORY);
  await persistLocalCache(cache);
  return saved;
}

export async function listIntelligenceSyncRuns(limit = 15): Promise<{
  runs: IntelligenceSyncSummary[];
  storage: 'postgresql' | 'local_cache';
}> {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 15));
  if (await isSqlStoreReady()) {
    try {
      const rows = await db
        .select()
        .from(intelligenceSyncRuns)
        .orderBy(desc(intelligenceSyncRuns.finishedAt))
        .limit(safeLimit);
      return { runs: rows.map(mapDbSyncRun), storage: 'postgresql' };
    } catch {
      sqlAvailability = 'unavailable';
    }
  }

  const cache = await loadLocalCache();
  return {
    runs: cache.recentRuns.slice(0, safeLimit),
    storage: 'local_cache',
  };
}

export async function recordIntelligenceItemAccess(targetUrl: string): Promise<{
  ok: boolean;
  url: string;
  accessCount: number;
  lastAccessedAtIso: string;
  storage: 'postgresql' | 'local_cache';
}> {
  const canonicalUrl = normalizeContentUrl(targetUrl);
  const now = new Date();
  const nowIso = now.toISOString();
  if (!canonicalUrl) {
    return {
      ok: false,
      url: '',
      accessCount: 0,
      lastAccessedAtIso: nowIso,
      storage: 'local_cache',
    };
  }

  if (await isSqlStoreReady()) {
    try {
      const [updated] = await db
        .update(intelligenceItems)
        .set({
          accessCount: sql`${intelligenceItems.accessCount} + 1`,
          lastAccessedAt: now,
        })
        .where(eq(intelligenceItems.url, canonicalUrl))
        .returning({
          url: intelligenceItems.url,
          accessCount: intelligenceItems.accessCount,
          lastAccessedAt: intelligenceItems.lastAccessedAt,
        });

      if (updated) {
        return {
          ok: true,
          url: updated.url,
          accessCount: updated.accessCount,
          lastAccessedAtIso: updated.lastAccessedAt ? updated.lastAccessedAt.toISOString() : nowIso,
          storage: 'postgresql',
        };
      }
      return {
        ok: false,
        url: canonicalUrl,
        accessCount: 0,
        lastAccessedAtIso: nowIso,
        storage: 'postgresql',
      };
    } catch {
      sqlAvailability = 'unavailable';
    }
  }

  const cache = await loadLocalCache();
  const idx = cache.items.findIndex(
    (item) => (normalizeContentUrl(item.url) || item.url) === canonicalUrl,
  );
  if (idx === -1) {
    return {
      ok: false,
      url: canonicalUrl,
      accessCount: 0,
      lastAccessedAtIso: nowIso,
      storage: 'local_cache',
    };
  }

  const nextCount = (cache.items[idx].accessCount ?? 0) + 1;
  cache.items[idx] = {
    ...cache.items[idx],
    accessCount: nextCount,
    lastAccessedAtIso: nowIso,
  };
  await persistLocalCache(cache);
  return {
    ok: true,
    url: cache.items[idx].url,
    accessCount: nextCount,
    lastAccessedAtIso: nowIso,
    storage: 'local_cache',
  };
}

export interface IntelligenceQueryResult {
  items: CuratedIntelligenceItem[];
  totalMatching: number;
  counts: {
    all: number;
    artigos: number;
    videos: number;
    byFilterCategory: Record<IntelligenceFilterCategory, number>;
  };
  stats: IntelligenceStatsSummary;
  lastSync: IntelligenceSyncSummary | null;
  storage: 'postgresql' | 'local_cache';
}

export async function queryIntelligenceItems(params: {
  category?: IntelligenceFilterCategory;
  mediaType?: IntelligenceMediaType | 'todos';
  search?: string;
  limit?: number;
}): Promise<IntelligenceQueryResult> {
  const category = params.category || 'Todos';
  const mediaType = params.mediaType || 'todos';
  const searchNorm = String(params.search || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  const limit = Math.min(120, Math.max(1, Number(params.limit) || 60));

  let allItems: CuratedIntelligenceItem[] = [];
  let lastSync: IntelligenceSyncSummary | null = null;
  let storage: 'postgresql' | 'local_cache' = 'local_cache';

  if (await isSqlStoreReady()) {
    try {
      const rows = await db
        .select()
        .from(intelligenceItems)
        .orderBy(desc(intelligenceItems.publishedAt))
        .limit(250);
      allItems = rows.map(mapDbRowToItem);

      const [latestRun] = await db
        .select()
        .from(intelligenceSyncRuns)
        .orderBy(desc(intelligenceSyncRuns.finishedAt))
        .limit(1);
      if (latestRun) {
        lastSync = {
          id: latestRun.id,
          trigger: (latestRun.trigger as IntelligenceSyncSummary['trigger']) || 'cron',
          status: (latestRun.status as IntelligenceSyncSummary['status']) || 'sucesso',
          articlesFetched: latestRun.articlesFetched,
          videosFetched: latestRun.videosFetched,
          insertedCount: latestRun.insertedCount,
          skippedDuplicates: latestRun.skippedDuplicates,
          youtubeSource:
            (latestRun.youtubeSource as IntelligenceSyncSummary['youtubeSource']) || 'youtube_rss',
          notes: latestRun.notes,
          startedAtIso: latestRun.startedAt.toISOString(),
          finishedAtIso: latestRun.finishedAt.toISOString(),
        };
      }
      storage = 'postgresql';
    } catch {
      sqlAvailability = 'unavailable';
    }
  }

  if (storage === 'local_cache') {
    const cache = await loadLocalCache();
    allItems = [...cache.items].sort(
      (a, b) => new Date(b.publishedAtIso).getTime() - new Date(a.publishedAtIso).getTime(),
    );
    lastSync = cache.lastSync;
  }

  const byFilterCategory: Record<IntelligenceFilterCategory, number> = {
    Todos: allItems.length,
    Contabilidade: 0,
    Trabalhista: 0,
    'Economia & Investimentos': 0,
    Negócios: 0,
  };

  let artigosCount = 0;
  let videosCount = 0;

  for (const item of allItems) {
    if (item.mediaType === 'video') videosCount += 1;
    else artigosCount += 1;

    if (matchesFilterCategory(item, 'Contabilidade')) byFilterCategory.Contabilidade += 1;
    if (matchesFilterCategory(item, 'Trabalhista')) byFilterCategory.Trabalhista += 1;
    if (matchesFilterCategory(item, 'Economia & Investimentos')) {
      byFilterCategory['Economia & Investimentos'] += 1;
    }
    if (matchesFilterCategory(item, 'Negócios')) byFilterCategory['Negócios'] += 1;
  }

  const filtered = allItems.filter((item) => {
    if (mediaType !== 'todos' && item.mediaType !== mediaType) return false;
    if (!matchesFilterCategory(item, category)) return false;
    if (searchNorm) {
      const hay = [item.title, item.summary, item.sourceName, item.primaryCategory, ...item.tags]
        .join(' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      if (!hay.includes(searchNorm)) return false;
    }
    return true;
  });

  const stats = buildIntelligenceStatsSummary(allItems, 3);

  return {
    items: filtered.slice(0, limit),
    totalMatching: filtered.length,
    counts: {
      all: allItems.length,
      artigos: artigosCount,
      videos: videosCount,
      byFilterCategory,
    },
    stats,
    lastSync,
    storage,
  };
}
