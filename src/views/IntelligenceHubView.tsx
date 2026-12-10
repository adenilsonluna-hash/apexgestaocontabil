import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  ExternalLink,
  Eye,
  Film,
  Globe,
  Newspaper,
  Play,
  RefreshCw,
  Scale,
  Search,
  SlidersHorizontal,
  Tag,
  Tv,
  X,
} from 'lucide-react';
import { ClientRadarCuratedItem, RadarNicheDefinition } from '../types/apex';
import { IntelligenceStatsPanel } from '../components/IntelligenceStatsPanel';
import {
  DEFAULT_RADAR_CURATION_CATALOG,
  filterRadarItemsByNiche,
  getEffectiveRadarItemNiches,
  getRadarNicheShortLabel,
} from '../utils/documentTemplates';
import { resolveRadarNiches } from '../utils/radarNiches';
import {
  buildIntelligenceStatsSummary,
  type IntelligenceRankedItem,
  type IntelligenceStatsSummary,
} from '../utils/intelligenceStats';
import {
  QUICK_RESEARCH_TOPICS,
  buildExternalSearchLinks,
  type ExternalSearchProviderId,
} from '../utils/webSearchLinks';

type IntelligenceMediaType = 'artigo' | 'video';
type MediaFilter = 'todos' | IntelligenceMediaType;
type FilterCategory =
  | 'Todos'
  | 'Contabilidade'
  | 'Trabalhista'
  | 'Economia & Investimentos'
  | 'Negócios';

interface IntelligenceItemDto {
  id?: number;
  mediaType: IntelligenceMediaType;
  title: string;
  summary: string;
  url: string;
  thumbnailUrl?: string | null;
  sourceName: string;
  sourceFeed: string;
  primaryCategory: string;
  tags: string[];
  youtubeVideoId?: string | null;
  duration?: string | null;
  accessCount?: number;
  lastAccessedAtIso?: string | null;
  publishedAtIso: string;
  collectedAtIso?: string;
}

interface IntelligenceSyncDto {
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

interface IntelligenceApiResponse {
  ok?: boolean;
  error?: string;
  items?: IntelligenceItemDto[];
  totalMatching?: number;
  counts?: {
    all: number;
    artigos: number;
    videos: number;
    byFilterCategory: Record<FilterCategory, number>;
  };
  stats?: IntelligenceStatsSummary | null;
  lastSync?: IntelligenceSyncDto | null;
  nextScheduledRunIso?: string;
  youtubeApiConfigured?: boolean;
  syncInProgress?: boolean;
}

type RadarNicheFilter = 'todos' | 'sem_nicho' | string;

interface IntelligenceHubViewProps {
  radarNiches?: RadarNicheDefinition[];
  radarNicheTagsByUrl?: Record<string, string[]>;
  onToggleItemNiche?: (
    item: Pick<ClientRadarCuratedItem, 'url' | 'title' | 'summary' | 'primaryCategory' | 'niches'>,
    nicheId: string,
  ) => void;
  onManageNiches?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const FILTER_CATEGORIES: FilterCategory[] = [
  'Todos',
  'Contabilidade',
  'Trabalhista',
  'Economia & Investimentos',
  'Negócios',
];

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  Contabilidade:
    'bg-[#0B1F40]/8 text-[#0B1F40] border-[#0B1F40]/15 dark:bg-[#D4A437]/15 dark:text-[#F5D67B] dark:border-[#D4A437]/30',
  Trabalhista:
    'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/60',
  Economia:
    'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/60',
  Investimentos:
    'bg-sky-50 text-sky-900 border-sky-200 dark:bg-sky-950/40 dark:text-sky-200 dark:border-sky-800/60',
  Negócios:
    'bg-indigo-50 text-indigo-900 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-800/60',
};

const CATEGORY_COVER_GRADIENTS: Record<string, string> = {
  Contabilidade: 'from-[#0B1F40] via-[#132E5C] to-[#1E3F78]',
  Trabalhista: 'from-[#3B2608] via-[#5C3A0B] to-[#8C5B12]',
  Economia: 'from-[#093228] via-[#0F4C3C] to-[#166651]',
  Investimentos: 'from-[#0C294A] via-[#123E6E] to-[#1A5594]',
  Negócios: 'from-[#1D1B4B] via-[#2B296E] to-[#3B398F]',
};

const isSafeExternalUrl = (raw?: string | null): boolean =>
  typeof raw === 'string' && (raw.startsWith('https://') || raw.startsWith('http://'));

const isValidYoutubeId = (raw?: string | null): raw is string =>
  typeof raw === 'string' && /^[A-Za-z0-9_-]{11}$/.test(raw);

function formatPublishedDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Recente';
  const diffMs = Date.now() - dt.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin >= 0 && diffMin < 60) {
    return diffMin <= 1 ? 'Agora há pouco' : `Há ${diffMin} min`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours >= 1 && diffHours < 24) {
    return `Há ${diffHours}h`;
  }
  return dt.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatSyncTime(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function ArticleCoverImage({
  thumbnailUrl,
  title,
  sourceName,
  primaryCategory,
}: {
  thumbnailUrl?: string | null;
  title: string;
  sourceName: string;
  primaryCategory: string;
}) {
  const [failed, setFailed] = useState(false);
  const gradient = CATEGORY_COVER_GRADIENTS[primaryCategory] || CATEGORY_COVER_GRADIENTS.Contabilidade;

  if (thumbnailUrl && thumbnailUrl.startsWith('https://') && !failed) {
    return (
      <div className="relative aspect-video w-full overflow-hidden bg-[#0E203E]">
        <img
          src={thumbnailUrl}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/55 to-transparent" />
        <span className="absolute bottom-2.5 left-3 text-[10px] font-bold tracking-wide text-white/95 drop-shadow-xs">
          {sourceName}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`relative aspect-video w-full overflow-hidden bg-gradient-to-br ${gradient} p-4 flex flex-col justify-between text-white`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ECC662]">
          {primaryCategory}
        </span>
        <Newspaper className="h-4 w-4 text-white/40 shrink-0" aria-hidden="true" />
      </div>
      <div className="space-y-1">
        <div className="text-xs font-extrabold tracking-tight text-white/95 line-clamp-2">
          {title}
        </div>
        <div className="text-[10px] font-semibold text-white/70 truncate">
          {sourceName}
        </div>
      </div>
    </div>
  );
}

export function IntelligenceHubView({
  radarNiches,
  radarNicheTagsByUrl,
  onToggleItemNiche,
  onManageNiches,
  onNotify,
}: IntelligenceHubViewProps) {
  const activeNiches = useMemo(() => resolveRadarNiches(radarNiches), [radarNiches]);
  const [allItems, setAllItems] = useState<IntelligenceItemDto[]>([]);
  const [counts, setCounts] = useState<IntelligenceApiResponse['counts'] | null>(null);
  const [serverStats, setServerStats] = useState<IntelligenceStatsSummary | null>(null);
  const [lastSync, setLastSync] = useState<IntelligenceSyncDto | null>(null);
  const [nextScheduledRunIso, setNextScheduledRunIso] = useState<string | undefined>(undefined);
  const [youtubeApiConfigured, setYoutubeApiConfigured] = useState<boolean>(false);

  const [selectedCategory, setSelectedCategory] = useState<FilterCategory>('Todos');
  const [selectedMedia, setSelectedMedia] = useState<MediaFilter>('todos');
  const [selectedNiche, setSelectedNiche] = useState<RadarNicheFilter>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [openNicheEditorUrl, setOpenNicheEditorUrl] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [activeVideo, setActiveVideo] = useState<IntelligenceItemDto | null>(null);

  const fetchFeed = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/intelligence/items?limit=100', {
        headers: { Accept: 'application/json' },
      });
      const data = (await res.json()) as IntelligenceApiResponse;
      if (!res.ok || !data.ok) {
        setLoadError(data.error || 'Não foi possível carregar o feed de atualizações.');
        return;
      }
      const fetched = Array.isArray(data.items) ? data.items : [];
      setAllItems(
        fetched.length > 0
          ? fetched
          : DEFAULT_RADAR_CURATION_CATALOG.map((it) => ({
              mediaType: it.mediaType,
              title: it.title,
              summary: it.summary,
              url: it.url,
              thumbnailUrl: it.thumbnailUrl,
              sourceName: it.sourceName,
              sourceFeed: 'catalog',
              primaryCategory: it.primaryCategory,
              tags: it.niches || [it.primaryCategory],
              youtubeVideoId: it.youtubeVideoId,
              duration: it.duration,
              publishedAtIso: it.publishedAtIso,
            })),
      );
      setCounts(data.counts || null);
      setServerStats(data.stats || null);
      setLastSync(data.lastSync || null);
      setNextScheduledRunIso(data.nextScheduledRunIso);
      setYoutubeApiConfigured(Boolean(data.youtubeApiConfigured));
    } catch {
      setAllItems((prev) =>
        prev.length > 0
          ? prev
          : DEFAULT_RADAR_CURATION_CATALOG.map((it) => ({
              mediaType: it.mediaType,
              title: it.title,
              summary: it.summary,
              url: it.url,
              thumbnailUrl: it.thumbnailUrl,
              sourceName: it.sourceName,
              sourceFeed: 'catalog',
              primaryCategory: it.primaryCategory,
              tags: it.niches || [it.primaryCategory],
              youtubeVideoId: it.youtubeVideoId,
              duration: it.duration,
              publishedAtIso: it.publishedAtIso,
            })),
      );
      setLoadError('Falha ao conectar com o serviço de curadoria no servidor. Exibindo acervo local.');
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  const recordItemAccess = useCallback((url: string) => {
    const nowIso = new Date().toISOString();
    // Optimistic update so counters and chart respond immediately
    setAllItems((prev) =>
      prev.map((item) =>
        item.url === url
          ? {
              ...item,
              accessCount: (item.accessCount ?? 0) + 1,
              lastAccessedAtIso: nowIso,
            }
          : item,
      ),
    );
    setServerStats(null);

    void fetch('/api/intelligence/access', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'apex-ui',
      },
      body: JSON.stringify({ url }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { ok?: boolean; stats?: IntelligenceStatsSummary } | null) => {
        if (payload?.ok && payload.stats) {
          setServerStats(payload.stats);
        }
      })
      .catch(() => {
        // Non-blocking telemetry
      });
  }, []);

  const handleOpenVideo = useCallback(
    (video: IntelligenceItemDto | IntelligenceRankedItem) => {
      const fullItem =
        allItems.find((i) => i.url === video.url) ||
        ({
          ...video,
          summary: '',
          sourceFeed: 'youtube_rss',
          tags: [video.primaryCategory],
        } as IntelligenceItemDto);
      setActiveVideo(fullItem);
      recordItemAccess(video.url);
    },
    [allItems, recordItemAccess],
  );

  useEffect(() => {
    void fetchFeed();
  }, [fetchFeed]);

  // Close video modal on Escape key
  useEffect(() => {
    if (!activeVideo) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveVideo(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeVideo]);

  const handleManualSync = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/intelligence/sync', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'apex-ui',
        },
      });
      const data = (await res.json()) as IntelligenceApiResponse & {
        syncSummary?: IntelligenceSyncDto;
      };
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'Não foi possível atualizar os conteúdos agora.', false);
        return;
      }
      setAllItems(Array.isArray(data.items) ? data.items : []);
      setCounts(data.counts || null);
      setServerStats(data.stats || null);
      setLastSync(data.syncSummary || data.lastSync || null);
      setNextScheduledRunIso(data.nextScheduledRunIso);
      setYoutubeApiConfigured(Boolean(data.youtubeApiConfigured));

      const inserted = data.syncSummary?.insertedCount ?? 0;
      const totalFetched =
        (data.syncSummary?.articlesFetched ?? 0) + (data.syncSummary?.videosFetched ?? 0);
      onNotify(
        inserted > 0
          ? `Curadoria concluída: ${inserted} novo(s) conteúdo(s) adicionado(s) de ${totalFetched} verificado(s).`
          : `Curadoria atualizada (${totalFetched} fontes verificadas, sem duplicatas).`,
        true,
      );
    } catch {
      onNotify('Falha ao acionar a atualização automática no servidor.', false);
    } finally {
      setSyncing(false);
    }
  };

  const catalogByUrl = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of DEFAULT_RADAR_CURATION_CATALOG) {
      if (c.niches?.length) map.set(c.url, c.niches);
    }
    return map;
  }, []);

  const getItemNiches = useCallback(
    (item: IntelligenceItemDto): string[] =>
      getEffectiveRadarItemNiches(
        {
          url: item.url,
          title: item.title,
          summary: item.summary,
          primaryCategory: item.primaryCategory,
          niches: catalogByUrl.get(item.url),
        },
        radarNicheTagsByUrl,
        activeNiches,
      ),
    [catalogByUrl, radarNicheTagsByUrl, activeNiches],
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();

    const baseFiltered = allItems.filter((item) => {
      if (selectedMedia !== 'todos' && item.mediaType !== selectedMedia) {
        return false;
      }

      if (selectedCategory !== 'Todos') {
        if (selectedCategory === 'Economia & Investimentos') {
          const matchEcon =
            item.primaryCategory === 'Economia' ||
            item.primaryCategory === 'Investimentos' ||
            item.tags.includes('Economia') ||
            item.tags.includes('Investimentos');
          if (!matchEcon) return false;
        } else if (
          item.primaryCategory !== selectedCategory &&
          !item.tags.includes(selectedCategory)
        ) {
          return false;
        }
      }

      if (q) {
        const nicheLabels = getItemNiches(item).map((id) =>
          getRadarNicheShortLabel(id, activeNiches),
        );
        const haystack = [
          item.title,
          item.summary,
          item.sourceName,
          item.primaryCategory,
          ...item.tags,
          ...nicheLabels,
        ]
          .join(' ')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    return filterRadarItemsByNiche(
      baseFiltered.map((item) => ({ ...item, niches: catalogByUrl.get(item.url) })),
      selectedNiche,
      radarNicheTagsByUrl,
      activeNiches,
    );
  }, [
    allItems,
    selectedCategory,
    selectedMedia,
    selectedNiche,
    searchQuery,
    radarNicheTagsByUrl,
    activeNiches,
    catalogByUrl,
    getItemNiches,
  ]);

  const nicheCounts = useMemo(() => {
    const countsByNiche: Record<string, number> = {
      todos: allItems.length,
      sem_nicho: 0,
    };
    for (const niche of activeNiches) {
      countsByNiche[niche.id] = 0;
    }
    for (const item of allItems) {
      const itemNiches = getItemNiches(item);
      if (itemNiches.length === 0) {
        countsByNiche.sem_nicho += 1;
      } else {
        for (const n of itemNiches) {
          countsByNiche[n] = (countsByNiche[n] || 0) + 1;
        }
      }
    }
    return countsByNiche;
  }, [allItems, activeNiches, getItemNiches]);

  const categoryCountFor = (cat: FilterCategory): number => {
    if (counts?.byFilterCategory && typeof counts.byFilterCategory[cat] === 'number') {
      return counts.byFilterCategory[cat];
    }
    if (cat === 'Todos') return allItems.length;
    return allItems.filter((item) =>
      cat === 'Economia & Investimentos'
        ? item.primaryCategory === 'Economia' ||
          item.primaryCategory === 'Investimentos' ||
          item.tags.includes('Economia') ||
          item.tags.includes('Investimentos')
        : item.primaryCategory === cat || item.tags.includes(cat),
    ).length;
  };

  const totalArticles = counts?.artigos ?? allItems.filter((i) => i.mediaType === 'artigo').length;
  const totalVideos = counts?.videos ?? allItems.filter((i) => i.mediaType === 'video').length;

  const computedStats = useMemo(
    () => serverStats ?? buildIntelligenceStatsSummary(allItems, 3),
    [serverStats, allItems],
  );

  const externalSearch = useMemo(
    () => buildExternalSearchLinks(searchQuery, selectedCategory),
    [searchQuery, selectedCategory],
  );

  const renderExternalProviderIcon = (id: ExternalSearchProviderId) => {
    switch (id) {
      case 'google':
        return <Globe className="h-3.5 w-3.5 shrink-0 text-[#1D4ED8] dark:text-[#60A5FA]" aria-hidden="true" />;
      case 'youtube':
        return <Play className="h-3.5 w-3.5 shrink-0 text-[#DC2626] dark:text-[#F87171] fill-current" aria-hidden="true" />;
      case 'google_news':
        return <Newspaper className="h-3.5 w-3.5 shrink-0 text-[#0F766E] dark:text-[#2DD4BF]" aria-hidden="true" />;
      case 'gov_br':
        return <Scale className="h-3.5 w-3.5 shrink-0 text-[#B45309] dark:text-[#F5D67B]" aria-hidden="true" />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Editorial Command Header & Filter Toolbar */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
              Curadoria automática a cada 2 horas + pesquisa direta na internet sobre{' '}
              <strong className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                Contabilidade, Trabalhista, Economia, Investimentos e Negócios
              </strong>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <div className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] text-left lg:text-right leading-tight">
              <div>
                Última coleta:{' '}
                <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {lastSync ? formatSyncTime(lastSync.finishedAtIso) : 'Em andamento'}
                </strong>
              </div>
              {nextScheduledRunIso && (
                <div>
                  Próxima rotina:{' '}
                  <span className="font-mono-num font-semibold">
                    {formatSyncTime(nextScheduledRunIso)}
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleManualSync()}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Atualizando...' : 'Atualizar agora'}</span>
            </button>
          </div>
        </div>

        {/* Row 1: Search Bar + Media Type Segmented Toggle */}
        <div className="pt-3 border-t border-[#EDF1F7] dark:border-[#1E2E4A] space-y-3">
          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-[#7B8BA6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                role="searchbox"
                aria-label="Pesquisar no radar ou na internet pelo Google e YouTube"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Digite um tema para filtrar aqui ou pesquisar direto no Google e YouTube..."
                className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] pl-8 pr-8 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8] placeholder:text-[#7B8BA6] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Limpar busca"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7B8BA6] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filtrar por tipo de mídia"
              className="inline-flex items-center rounded-lg bg-[#F1F3F9] dark:bg-[#0A1526] p-1 border border-[#E0E4EC] dark:border-[#1E2E4A] shrink-0 self-start md:self-auto"
            >
              {(
                [
                  { id: 'todos', label: 'Todos', count: allItems.length, icon: Newspaper },
                  { id: 'artigo', label: 'Artigos', count: totalArticles, icon: BookOpen },
                  { id: 'video', label: 'Vídeos', count: totalVideos, icon: Film },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = selectedMedia === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedMedia(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#162947] text-[#0B1F40] dark:text-[#F5D67B] shadow-2xs'
                        : 'text-[#5A6A85] dark:text-[#9AA8C0] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{opt.label}</span>
                    <span className="font-mono-num tabular-nums text-[10px] opacity-75">
                      {opt.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct Internet Search Bar (Google, YouTube, Google News, Gov.br) */}
          <div
            data-testid="web-search-shortcuts"
            className="rounded-lg border border-[#E2E8F2] dark:border-[#223454] bg-[#F6F8FC] dark:bg-[#0C182B] px-3 py-2.5 space-y-2"
          >
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#B3BFD3] min-w-0">
                {externalSearch.hasCustomQuery ? (
                  <span>
                    Pesquisar na internet por{' '}
                    <strong className="text-[#0B1F40] dark:text-[#F5D67B]">
                      &ldquo;{externalSearch.effectiveQuery}&rdquo;
                    </strong>
                    :
                  </span>
                ) : (
                  <span>
                    Pesquisa direta na internet{' '}
                    <span className="text-[#6B7C97] dark:text-[#8E9FB8]">
                      ({selectedCategory === 'Todos' ? 'Contabilidade e Gestão' : selectedCategory})
                    </span>
                    :
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {externalSearch.links.map((link) => (
                  <a
                    key={link.id}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`web-search-${link.id}`}
                    title={`${link.label} — ${link.description}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#13233F] hover:border-[#0B1F40] dark:hover:border-[#D4A437] hover:bg-[#EDF2FA] dark:hover:bg-[#192D50] px-2.5 py-1.5 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] transition whitespace-nowrap"
                  >
                    {renderExternalProviderIcon(link.id)}
                    <span>{link.label}</span>
                    <ExternalLink className="h-3 w-3 opacity-60 shrink-0" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#E6ECF5] dark:border-[#1B2C4A]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] dark:text-[#8E9FB8] mr-1">
                Temas rápidos:
              </span>
              {QUICK_RESEARCH_TOPICS.map((topic) => {
                const isSelected = searchQuery.trim().toLowerCase() === topic.toLowerCase();
                return (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => setSearchQuery(isSelected ? '' : topic)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer border ${
                      isSelected
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                        : 'bg-white dark:bg-[#111F36] text-[#475569] dark:text-[#B3BFD3] border-[#DCE3EE] dark:border-[#243656] hover:border-[#0B1F40] dark:hover:border-[#D4A437] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    {topic}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Single-line Category Filter Tabs + Result Count */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
            <div
              role="tablist"
              aria-label="Filtrar conteúdos por categoria"
              className="flex flex-wrap items-center gap-1.5"
            >
              {FILTER_CATEGORIES.map((category) => {
                const active = selectedCategory === category;
                const count = categoryCountFor(category);
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedCategory(category)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                        : 'bg-[#F8FAFD] dark:bg-[#0C182B] text-[#4B5A73] dark:text-[#B3BFD3] border-[#E0E4EC] dark:border-[#22314D] hover:text-[#0B1F40] dark:hover:text-white hover:border-[#B6C3D9] dark:hover:border-[#3A527A]'
                    }`}
                  >
                    <span>{category}</span>
                    <span className="font-mono-num tabular-nums text-[11px] opacity-75">
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 text-[11px] text-[#5A6A85] dark:text-[#9AA8C0] shrink-0">
              <span>
                <strong className="font-mono-num tabular-nums text-[#0B1F40] dark:text-[#F1F3F8]">
                  {filteredItems.length}
                </strong>{' '}
                conteúdo(s) ·{' '}
                {youtubeApiConfigured ? 'RSS + YouTube API v3' : 'Google News, Agência Brasil, TST, InfoMoney e YouTube'}
              </span>
              {(selectedCategory !== 'Todos' ||
                selectedMedia !== 'todos' ||
                selectedNiche !== 'todos' ||
                searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('Todos');
                    setSelectedMedia('todos');
                    setSelectedNiche('todos');
                    setSearchQuery('');
                  }}
                  className="font-bold text-[#0B1F40] dark:text-[#ECC662] hover:underline cursor-pointer whitespace-nowrap"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          </div>

          {/* Row 3: Niche / Sector Filter Bar (connects directly with Client Area & Portal RADAR) */}
          <div
            data-testid="radar-niche-filter-bar"
            className="pt-2.5 border-t border-[#EDF1F7] dark:border-[#1E2E4A] space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                <Tag className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" aria-hidden="true" />
                <span>Filtrar e classificar por nicho de atuação</span>
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-[#5A6A85] dark:text-[#9AA8C0]">
                  As tags de nicho definem automaticamente o que aparece no RADAR de cada empresa na Área do Cliente.
                </span>
                {onManageNiches && (
                  <button
                    type="button"
                    data-testid="radar-manage-niches-link"
                    onClick={onManageNiches}
                    className="inline-flex items-center gap-1 font-bold text-[#0B1F40] dark:text-[#ECC662] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                    Gerenciar nichos
                  </button>
                )}
              </div>
            </div>

            <div
              role="group"
              aria-label="Filtrar notícias do RADAR por nicho"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                data-testid="radar-niche-filter-todos"
                aria-pressed={selectedNiche === 'todos'}
                onClick={() => setSelectedNiche('todos')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap border ${
                  selectedNiche === 'todos'
                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                    : 'bg-[#F8FAFD] dark:bg-[#0C182B] text-[#4B5A73] dark:text-[#B3BFD3] border-[#E0E4EC] dark:border-[#22314D] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                <span>Todos os nichos</span>
                <span className="font-mono-num tabular-nums opacity-75">
                  ({nicheCounts.todos || 0})
                </span>
              </button>

              {activeNiches.map((niche) => {
                const active = selectedNiche === niche.id;
                const count = nicheCounts[niche.id] || 0;
                return (
                  <button
                    key={niche.id}
                    type="button"
                    data-testid={`radar-niche-filter-${niche.id}`}
                    aria-pressed={active}
                    onClick={() => setSelectedNiche(active ? 'todos' : niche.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap border ${
                      active
                        ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                        : 'bg-[#F8FAFD] dark:bg-[#0C182B] text-[#4B5A73] dark:text-[#B3BFD3] border-[#E0E4EC] dark:border-[#22314D] hover:text-[#0B1F40] dark:hover:text-white'
                    }`}
                  >
                    <span>{niche.label}</span>
                    <span className="font-mono-num tabular-nums opacity-75">({count})</span>
                  </button>
                );
              })}

              {(nicheCounts.sem_nicho || 0) > 0 && (
                <button
                  type="button"
                  data-testid="radar-niche-filter-sem_nicho"
                  aria-pressed={selectedNiche === 'sem_nicho'}
                  onClick={() =>
                    setSelectedNiche(selectedNiche === 'sem_nicho' ? 'todos' : 'sem_nicho')
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap border ${
                    selectedNiche === 'sem_nicho'
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                      : 'bg-[#F8FAFD] dark:bg-[#0C182B] text-[#4B5A73] dark:text-[#B3BFD3] border-[#E0E4EC] dark:border-[#22314D] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  <span>Sem nicho</span>
                  <span className="font-mono-num tabular-nums opacity-75">
                    ({nicheCounts.sem_nicho})
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Statistical Summary & Recharts Highlights */}
      {!loading && !loadError && allItems.length > 0 && (
        <IntelligenceStatsPanel
          stats={computedStats}
          onOpenArticle={(art) => recordItemAccess(art.url)}
          onOpenVideo={handleOpenVideo}
        />
      )}

      {/* Error State */}
      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/30 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-900 dark:text-rose-200"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void fetchFeed()}
            className="rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-[#0C182B] px-3 py-1.5 font-bold cursor-pointer"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* Loading Skeleton Grid */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" aria-busy="true">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-[#E8EDF5] dark:bg-[#1B2C4A]" />
              <div className="p-4 space-y-2.5">
                <div className="h-3 w-24 rounded bg-[#E8EDF5] dark:bg-[#1B2C4A]" />
                <div className="h-4 w-full rounded bg-[#E8EDF5] dark:bg-[#1B2C4A]" />
                <div className="h-4 w-4/5 rounded bg-[#E8EDF5] dark:bg-[#1B2C4A]" />
                <div className="h-3 w-2/3 rounded bg-[#EDF1F7] dark:bg-[#162540]" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !loadError && filteredItems.length === 0 && (
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-10 text-center space-y-3">
          <Newspaper className="h-8 w-8 mx-auto text-[#8C6A12] dark:text-[#D4A437] opacity-75" />
          <div className="space-y-1">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {allItems.length === 0
                ? 'Aguardando primeira curadoria de conteúdos'
                : 'Nenhum conteúdo encontrado para os filtros aplicados'}
            </h3>
            <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0] max-w-md mx-auto">
              {allItems.length === 0
                ? 'Clique em "Atualizar agora" para buscar imediatamente notícias e vídeos oficiais.'
                : 'Tente remover a busca ou selecionar outra categoria para visualizar mais artigos e vídeos.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {allItems.length === 0 ? (
              <button
                type="button"
                onClick={() => void handleManualSync()}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>Buscar conteúdos agora</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('Todos');
                    setSelectedMedia('todos');
                    setSelectedNiche('todos');
                    setSearchQuery('');
                  }}
                  className="rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] px-3.5 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer"
                >
                  Exibir todos os conteúdos
                </button>
                {externalSearch.links.slice(0, 2).map((link) => (
                  <a
                    key={link.id}
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-bold transition"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {/* Editorial Cards Grid */}
      {!loading && filteredItems.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const catStyle =
              CATEGORY_BADGE_STYLES[item.primaryCategory] || CATEGORY_BADGE_STYLES.Contabilidade;
            const secondaryTag = item.tags.find(
              (t) => t !== item.primaryCategory && (t.startsWith('Direitos') || t !== ''),
            );
            const itemNiches = getItemNiches(item);
            const isNicheEditorOpen = openNicheEditorUrl === item.url;

            const renderNicheClassifierBlock = () => (
              <div className="pt-2 border-t border-[#EDF1F7] dark:border-[#1E2E4A] space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <div className="min-w-0 text-[#5A6A85] dark:text-[#9AA8C0] truncate">
                    <span className="font-semibold text-[#0B1F40] dark:text-[#DCE5F4]">
                      Nichos:
                    </span>{' '}
                    {itemNiches.length > 0
                      ? itemNiches
                          .map((id) => getRadarNicheShortLabel(id, activeNiches))
                          .join(' · ')
                      : 'Sem nicho definido'}
                  </div>
                  {onToggleItemNiche && (
                    <button
                      type="button"
                      data-testid="radar-classify-niche-btn"
                      aria-expanded={isNicheEditorOpen}
                      aria-label={`Classificar nichos de ${item.title}`}
                      onClick={() =>
                        setOpenNicheEditorUrl((prev) => (prev === item.url ? null : item.url))
                      }
                      className="inline-flex items-center gap-1 font-bold text-[#0B1F40] dark:text-[#ECC662] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{isNicheEditorOpen ? 'Fechar nichos' : 'Classificar nicho'}</span>
                    </button>
                  )}
                </div>

                {isNicheEditorOpen && onToggleItemNiche && (
                  <div
                    data-testid="radar-niche-editor-panel"
                    className="rounded-lg border border-[#DCE5F2] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] p-2.5 space-y-1.5"
                  >
                    <div className="text-[10px] font-bold text-[#5A6A85] dark:text-[#9AA8C0]">
                      Marque os setores que devem receber esta notícia no Portal do Cliente:
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeNiches.map((niche) => {
                        const checked = itemNiches.includes(niche.id);
                        return (
                          <button
                            key={niche.id}
                            type="button"
                            data-testid={`radar-card-niche-toggle-${niche.id}`}
                            aria-pressed={checked}
                            onClick={() =>
                              onToggleItemNiche(
                                {
                                  url: item.url,
                                  title: item.title,
                                  summary: item.summary,
                                  primaryCategory: item.primaryCategory,
                                  niches: catalogByUrl.get(item.url),
                                },
                                niche.id,
                              )
                            }
                            className={`rounded-md px-2 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap border ${
                              checked
                                ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                                : 'bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3] border-[#DCE3EE] dark:border-[#243656] hover:border-[#0B1F40] dark:hover:border-[#D4A437]'
                            }`}
                          >
                            {checked ? '✓ ' : '+ '}
                            {niche.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );

            if (item.mediaType === 'video' && isValidYoutubeId(item.youtubeVideoId)) {
              const thumb =
                item.thumbnailUrl && item.thumbnailUrl.startsWith('https://')
                  ? item.thumbnailUrl
                  : `https://i.ytimg.com/vi/${item.youtubeVideoId}/hqdefault.jpg`;

              return (
                <article
                  key={item.url}
                  data-testid="radar-news-card"
                  className="group rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden flex flex-col transition hover:border-[#0B1F40]/40 dark:hover:border-[#D4A437]/50 hover:shadow-md"
                >
                  <button
                    type="button"
                    onClick={() => handleOpenVideo(item)}
                    aria-label={`Assistir vídeo: ${item.title}`}
                    className="relative aspect-video w-full overflow-hidden bg-[#0A1629] text-left cursor-pointer focus:outline-none"
                  >
                    <img
                      src={thumb}
                      alt={item.title}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03] opacity-95"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent flex items-center justify-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0B1F40]/90 dark:bg-[#D4A437] text-white dark:text-[#1A1305] shadow-lg ring-4 ring-white/25 transition group-hover:scale-110">
                        <Play className="h-5 w-5 fill-current ml-0.5" />
                      </span>
                    </div>
                    <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                      <Tv className="h-3 w-3 text-[#ECC662]" />
                      <span>Vídeo</span>
                    </span>
                    {item.duration && (
                      <span className="absolute bottom-2.5 right-2.5 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-mono-num tabular-nums font-bold text-white">
                        {item.duration}
                      </span>
                    )}
                  </button>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold ${catStyle}`}
                        >
                          {item.primaryCategory}
                        </span>
                        {secondaryTag && (
                          <span className="text-[10px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                            · {secondaryTag}
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] leading-snug line-clamp-2">
                        {item.title}
                      </h3>
                    </div>

                    <div className="space-y-2.5">
                      {renderNicheClassifierBlock()}

                      <div className="pt-2.5 border-t border-[#EDF1F7] dark:border-[#1E2E4A] flex items-center justify-between gap-2 text-[11px]">
                        <div className="min-w-0 text-[#5A6A85] dark:text-[#9AA8C0]">
                          <div className="font-bold text-[#0B1F40] dark:text-[#DCE5F4] truncate">
                            {item.sourceName}
                          </div>
                          <div className="inline-flex items-center gap-1.5 mt-0.5">
                            <Calendar className="h-3 w-3 shrink-0" />
                            <span>{formatPublishedDate(item.publishedAtIso)}</span>
                            {(item.accessCount ?? 0) > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-0.5 font-mono-num tabular-nums font-semibold">
                                  <Eye className="h-3 w-3" />
                                  {item.accessCount}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenVideo(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3 py-1.5 text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          <span>Assistir</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            }

            // Article Card
            return (
              <article
                key={item.url}
                data-testid="radar-news-card"
                className="group rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden flex flex-col transition hover:border-[#0B1F40]/40 dark:hover:border-[#D4A437]/50 hover:shadow-md"
              >
                <ArticleCoverImage
                  thumbnailUrl={item.thumbnailUrl}
                  title={item.title}
                  sourceName={item.sourceName}
                  primaryCategory={item.primaryCategory}
                />

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold ${catStyle}`}
                      >
                        {item.primaryCategory}
                      </span>
                      {secondaryTag && (
                        <span className="text-[10px] font-semibold text-[#5A6A85] dark:text-[#9AA8C0]">
                          · {secondaryTag}
                        </span>
                      )}
                    </div>

                    <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] leading-snug line-clamp-2">
                      {item.title}
                    </h3>

                    <p className="text-xs text-[#5A6A85] dark:text-[#9AA8C0] leading-relaxed line-clamp-2">
                      {item.summary}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    {renderNicheClassifierBlock()}

                    <div className="pt-2.5 border-t border-[#EDF1F7] dark:border-[#1E2E4A] flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0 text-[#5A6A85] dark:text-[#9AA8C0]">
                        <div className="font-bold text-[#0B1F40] dark:text-[#DCE5F4] truncate">
                          {item.sourceName}
                        </div>
                        <div className="inline-flex items-center gap-1.5 mt-0.5">
                          <Calendar className="h-3 w-3 shrink-0" />
                          <span>{formatPublishedDate(item.publishedAtIso)}</span>
                          {(item.accessCount ?? 0) > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-0.5 font-mono-num tabular-nums font-semibold">
                                <Eye className="h-3 w-3" />
                                {item.accessCount}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {isSafeExternalUrl(item.url) && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => recordItemAccess(item.url)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] hover:border-[#0B1F40] dark:hover:border-[#D4A437] px-3 py-1.5 text-[11px] font-bold text-[#0B1F40] dark:text-[#F1F3F8] transition whitespace-nowrap shrink-0"
                        >
                          <span>Ler matéria</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Embedded YouTube Video Player Modal */}
      {activeVideo && isValidYoutubeId(activeVideo.youtubeVideoId) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="intelligence-video-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => setActiveVideo(null)}
        >
          <div
            className="w-full max-w-4xl rounded-2xl border border-[#22314D] bg-white dark:bg-[#0E1C33] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-5 py-3.5 border-b border-[#E0E4EC] dark:border-[#22314D]">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-[#8C6A12] dark:text-[#D4A437]">
                  {activeVideo.primaryCategory} · {activeVideo.sourceName}
                  {activeVideo.duration ? ` · ${activeVideo.duration}` : ''}
                </div>
                <h3
                  id="intelligence-video-modal-title"
                  className="text-sm sm:text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] mt-0.5 line-clamp-2"
                >
                  {activeVideo.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setActiveVideo(null)}
                aria-label="Fechar reprodutor de vídeo"
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] p-1.5 text-[#5A6A85] hover:text-[#0B1F40] dark:text-[#9AA8C0] dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="aspect-video w-full bg-black">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${activeVideo.youtubeVideoId}?autoplay=1&rel=0`}
                title={activeVideo.title}
                className="h-full w-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>

            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-[#F8FAFD] dark:bg-[#0A1526] text-xs">
              <p className="text-[#5A6A85] dark:text-[#9AA8C0] line-clamp-2 flex-1 min-w-[200px]">
                {activeVideo.summary}
              </p>

              {isSafeExternalUrl(activeVideo.url) && (
                <a
                  href={activeVideo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] whitespace-nowrap shrink-0"
                >
                  <span>Abrir no YouTube</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
