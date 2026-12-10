import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Newspaper,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppState,
  Client,
  ClientRadarCurationMode,
  ClientRadarCuratedItem,
  RadarNicheDefinition,
} from '../types/apex';
import {
  DEFAULT_RADAR_CURATION_CATALOG,
  filterRadarItemsByNiche,
  getEffectiveRadarItemNiches,
  getRadarNicheShortLabel,
  isClientRadarEnabled,
  mergeRadarFeedItems,
  resolveClientTargetNiches,
  resolveClientVisibleRadarItems,
  toggleClientRadarNewsSelection,
  toggleRadarItemNicheTag,
} from '../utils/documentTemplates';
import { resolveRadarNiches } from '../utils/radarNiches';
import { DEFAULT_PERMISSIONS } from '../utils/finance';
import { ensurePortalToken } from '../utils/portalAccess';

interface ClientRadarHubProps {
  client: Client;
  mode: 'admin' | 'portal';
  radarNiches?: RadarNicheDefinition[];
  radarNicheTagsByUrl?: Record<string, string[]>;
  readOnly?: boolean;
  onRecordConsumption?: (item: ClientRadarCuratedItem, itemNiches: string[]) => void;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify?: (msg: string, isOk?: boolean) => void;
}

interface RawIntelligenceItem {
  url?: string;
  title?: string;
  summary?: string;
  sourceName?: string;
  primaryCategory?: string;
  mediaType?: 'article' | 'video';
  publishedAtIso?: string;
  thumbnailUrl?: string;
  youtubeVideoId?: string;
  duration?: string;
}

const RADAR_CATEGORIES = [
  { id: 'todos', label: 'Todas as áreas' },
  { id: 'Contabilidade', label: 'Contabilidade & Fiscal' },
  { id: 'Trabalhista', label: 'Trabalhista' },
  { id: 'Economia', label: 'Economia & Tributos' },
  { id: 'Negócios', label: 'Negócios & Gestão' },
];

const formatIsoBr = (iso?: string): string => {
  if (!iso) return 'Recente';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recente';
  return d.toLocaleDateString('pt-BR');
};

export function ClientRadarHub({
  client,
  mode,
  radarNiches,
  radarNicheTagsByUrl,
  readOnly = false,
  onRecordConsumption,
  onUpdateState,
  onNotify,
}: ClientRadarHubProps) {
  const activeNiches = useMemo(() => resolveRadarNiches(radarNiches), [radarNiches]);
  const [liveItems, setLiveItems] = useState<ClientRadarCuratedItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('todos');
  const [nicheFilter, setNicheFilter] = useState<'todos' | 'cliente' | string>('todos');
  const [openTagEditorUrl, setOpenTagEditorUrl] = useState<string | null>(null);
  const [activeVideo, setActiveVideo] = useState<ClientRadarCuratedItem | null>(null);

  const loadFeed = useCallback(async () => {
    setLoadingFeed(true);
    try {
      const res = await fetch('/api/intelligence/items?limit=60');
      if (!res.ok) return;
      const payload = (await res.json()) as { ok?: boolean; items?: RawIntelligenceItem[] };
      if (!payload?.ok || !Array.isArray(payload.items)) return;
      const mapped: ClientRadarCuratedItem[] = payload.items
        .filter((it) => Boolean(it.url && it.title))
        .map((it) => ({
          url: String(it.url),
          title: String(it.title),
          summary: String(it.summary || ''),
          sourceName: String(it.sourceName || 'RADAR'),
          primaryCategory: String(it.primaryCategory || 'Contabilidade'),
          mediaType: it.mediaType === 'video' ? 'video' : 'artigo',
          publishedAtIso: it.publishedAtIso || new Date().toISOString(),
          thumbnailUrl: it.thumbnailUrl,
          youtubeVideoId: it.youtubeVideoId,
          duration: it.duration,
        }));
      setLiveItems(mapped);
    } catch {
      // Fallback to default RADAR catalog gracefully
    } finally {
      setLoadingFeed(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const mergedFeed = useMemo(
    () => mergeRadarFeedItems(liveItems, DEFAULT_RADAR_CURATION_CATALOG),
    [liveItems],
  );

  const radarEnabled = isClientRadarEnabled(client);
  const clientNiches = useMemo(
    () => resolveClientTargetNiches(client, activeNiches),
    [client, activeNiches],
  );
  const clientNicheSet = useMemo(() => new Set(clientNiches), [clientNiches]);
  const selectedUrls = useMemo(
    () => new Set(client.radarConfig?.selectedUrls || []),
    [client.radarConfig?.selectedUrls],
  );
  const excludedUrls = useMemo(
    () => new Set(client.radarConfig?.excludedUrls || []),
    [client.radarConfig?.excludedUrls],
  );
  const effectiveMode: ClientRadarCurationMode =
    client.radarConfig?.curationMode ??
    ((client.radarConfig?.selectedUrls?.length || 0) > 0 ? 'manual' : 'nicho');

  const visiblePortalItems = useMemo(
    () => resolveClientVisibleRadarItems(client, mergedFeed, radarNicheTagsByUrl, activeNiches),
    [client, mergedFeed, radarNicheTagsByUrl, activeNiches],
  );

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    const byCategoryAndQuery = mergedFeed.filter((item) => {
      const cat = item.primaryCategory || '';
      if (categoryFilter !== 'todos' && !cat.toLowerCase().includes(categoryFilter.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      const itemNiches = getEffectiveRadarItemNiches(item, radarNicheTagsByUrl, activeNiches).map(
        (id) => getRadarNicheShortLabel(id, activeNiches),
      );
      return `${item.title} ${item.summary} ${item.sourceName} ${cat} ${itemNiches.join(' ')}`
        .toLowerCase()
        .includes(q);
    });

    if (nicheFilter === 'cliente') {
      return byCategoryAndQuery.filter((item) =>
        getEffectiveRadarItemNiches(item, radarNicheTagsByUrl, activeNiches).some((n) =>
          clientNicheSet.has(n),
        ),
      );
    }
    return filterRadarItemsByNiche(byCategoryAndQuery, nicheFilter, radarNicheTagsByUrl, activeNiches);
  }, [mergedFeed, search, categoryFilter, nicheFilter, radarNicheTagsByUrl, activeNiches, clientNicheSet]);

  const updateClientRadar = (
    updater: (prev: Client) => Client,
    auditAction: string,
    notifyMsg?: string,
  ) => {
    if (readOnly || !onUpdateState) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) => (c.id === client.id ? updater(c) : c)),
      }),
      auditAction,
    );
    if (notifyMsg && onNotify) onNotify(notifyMsg, true);
  };

  const handleTogglePermission = (enabled: boolean) => {
    updateClientRadar(
      (c) => {
        const basePerms = { ...DEFAULT_PERMISSIONS, ...(c.pt?.p || {}) };
        const existingNiches = resolveClientTargetNiches(c);
        return {
          ...c,
          pt: {
            on: c.pt?.on ?? true,
            token: c.pt?.token || ensurePortalToken(),
            p: { ...basePerms, radar: enabled },
            ...(c.pt?.granular ? { granular: c.pt.granular } : {}),
          },
          radarConfig: {
            ...(c.radarConfig || {}),
            enabled,
            curationMode: c.radarConfig?.curationMode || 'nicho',
            preferredNiches: existingNiches,
            selectedUrls: c.radarConfig?.selectedUrls || [],
            selectedItems: c.radarConfig?.selectedItems || [],
            excludedUrls: c.radarConfig?.excludedUrls || [],
            updatedAt: new Date().toISOString(),
          },
        };
      },
      `${enabled ? 'Liberou' : 'Desativou'} acesso ao RADAR na Área do Cliente de ${client.nome}`,
      enabled
        ? `RADAR liberado para ${client.nome} com filtro automático pelo setor.`
        : `RADAR ocultado no Portal de ${client.nome}.`,
    );
  };

  const handleChangeMode = (nextMode: ClientRadarCurationMode) => {
    updateClientRadar(
      (c) => ({
        ...c,
        radarConfig: {
          ...(c.radarConfig || {}),
          enabled: isClientRadarEnabled(c),
          curationMode: nextMode,
          preferredNiches: resolveClientTargetNiches(c),
          selectedUrls: c.radarConfig?.selectedUrls || [],
          selectedItems: c.radarConfig?.selectedItems || [],
          excludedUrls: c.radarConfig?.excludedUrls || [],
          updatedAt: new Date().toISOString(),
        },
      }),
      `Alterou modo do RADAR de ${client.nome} para ${nextMode === 'nicho' ? 'Automático por nicho' : 'Seleção manual'}`,
      nextMode === 'nicho'
        ? `Portal de ${client.nome} exibirá apenas notícias do setor vinculado.`
        : `Portal de ${client.nome} exibirá apenas notícias marcadas manualmente.`,
    );
  };

  const handleToggleClientNiche = (nicheId: string) => {
    const exists = clientNiches.includes(nicheId);
    if (exists && clientNiches.length === 1) {
      onNotify?.('Mantenha pelo menos um nicho vinculado ao setor do cliente.', false);
      return;
    }
    const nextNiches = exists
      ? clientNiches.filter((n) => n !== nicheId)
      : [...clientNiches, nicheId];

    updateClientRadar(
      (c) => {
        const basePerms = { ...DEFAULT_PERMISSIONS, ...(c.pt?.p || {}) };
        return {
          ...c,
          pt: {
            on: c.pt?.on ?? true,
            token: c.pt?.token || ensurePortalToken(),
            p: { ...basePerms, radar: true },
            ...(c.pt?.granular ? { granular: c.pt.granular } : {}),
          },
          radarConfig: {
            ...(c.radarConfig || {}),
            enabled: true,
            curationMode: 'nicho',
            preferredNiches: nextNiches,
            selectedUrls: c.radarConfig?.selectedUrls || [],
            selectedItems: c.radarConfig?.selectedItems || [],
            excludedUrls: c.radarConfig?.excludedUrls || [],
            updatedAt: new Date().toISOString(),
          },
        };
      },
      `${exists ? 'Removeu' : 'Vinculou'} nicho ${getRadarNicheShortLabel(nicheId, activeNiches)} no RADAR de ${client.nome}`,
    );
  };

  const handleToggleItemNicheGlobal = (
    item: ClientRadarCuratedItem,
    nicheId: string,
  ) => {
    if (readOnly || !onUpdateState) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        radarNicheTagsByUrl: toggleRadarItemNicheTag(
          prev.radarNicheTagsByUrl,
          item,
          nicheId,
          activeNiches,
        ),
      }),
      `Atualizou tag de nicho "${getRadarNicheShortLabel(nicheId, activeNiches)}" na notícia "${item.title}"`,
    );
  };

  const handleToggleItemVisibility = (item: ClientRadarCuratedItem) => {
    if (effectiveMode === 'nicho') {
      const itemNiches = getEffectiveRadarItemNiches(item, radarNicheTagsByUrl, activeNiches);
      const matchesSector = itemNiches.some((n) => clientNicheSet.has(n));
      const isExcluded = excludedUrls.has(item.url);

      if (!matchesSector) {
        // Assign the client's primary niche to this article so it appears in the client's sector feed
        const primaryClientNiche = clientNiches[0];
        if (!primaryClientNiche) return;
        handleToggleItemNicheGlobal(item, primaryClientNiche);
        onNotify?.(
          `Notícia classificada no nicho ${getRadarNicheShortLabel(primaryClientNiche, activeNiches)} e exibida para este setor.`,
          true,
        );
        return;
      }

      // Toggle exclusion for this specific client
      updateClientRadar(
        (c) => {
          const currentExcl = c.radarConfig?.excludedUrls || [];
          const nextExcl = isExcluded
            ? currentExcl.filter((u) => u !== item.url)
            : [...currentExcl, item.url];
          return {
            ...c,
            radarConfig: {
              ...(c.radarConfig || {}),
              enabled: true,
              curationMode: 'nicho',
              preferredNiches: resolveClientTargetNiches(c),
              selectedUrls: c.radarConfig?.selectedUrls || [],
              selectedItems: c.radarConfig?.selectedItems || [],
              excludedUrls: nextExcl,
              updatedAt: new Date().toISOString(),
            },
          };
        },
        `${isExcluded ? 'Restaurou' : 'Ocultou'} notícia "${item.title}" no RADAR de ${client.nome}`,
      );
      return;
    }

    // Manual curation mode
    const isAlreadySelected = selectedUrls.has(item.url);
    updateClientRadar(
      (c) => {
        const nextConfig = toggleClientRadarNewsSelection(c.radarConfig, item);
        const basePerms = { ...DEFAULT_PERMISSIONS, ...(c.pt?.p || {}) };
        return {
          ...c,
          pt: {
            on: c.pt?.on ?? true,
            token: c.pt?.token || ensurePortalToken(),
            p: { ...basePerms, radar: nextConfig.enabled },
            ...(c.pt?.granular ? { granular: c.pt.granular } : {}),
          },
          radarConfig: { ...nextConfig, curationMode: 'manual' },
        };
      },
      `${isAlreadySelected ? 'Removeu' : 'Selecionou'} notícia RADAR "${item.title}" para ${client.nome}`,
    );
  };

  const handleSelectTopHighlights = () => {
    const sectorMatching = filteredCatalog.filter((item) =>
      getEffectiveRadarItemNiches(item, radarNicheTagsByUrl).some((n) =>
        clientNicheSet.has(n),
      ),
    );
    const topItems = (sectorMatching.length > 0 ? sectorMatching : filteredCatalog).slice(0, 3);
    if (!topItems.length) return;
    updateClientRadar(
      (c) => {
        const basePerms = { ...DEFAULT_PERMISSIONS, ...(c.pt?.p || {}) };
        return {
          ...c,
          pt: {
            on: c.pt?.on ?? true,
            token: c.pt?.token || ensurePortalToken(),
            p: { ...basePerms, radar: true },
            ...(c.pt?.granular ? { granular: c.pt.granular } : {}),
          },
          radarConfig: {
            ...(c.radarConfig || {}),
            enabled: true,
            curationMode: 'manual',
            preferredNiches: resolveClientTargetNiches(c),
            selectedUrls: topItems.map((it) => it.url),
            selectedItems: topItems,
            excludedUrls: [],
            updatedAt: new Date().toISOString(),
          },
        };
      },
      `Selecionou ${topItems.length} destaques do RADAR para ${client.nome}`,
      `${topItems.length} notícias em destaque selecionadas para ${client.nome}.`,
    );
  };

  const handleClearSelection = () => {
    updateClientRadar(
      (c) => ({
        ...c,
        radarConfig: {
          ...(c.radarConfig || {}),
          enabled: isClientRadarEnabled(c),
          curationMode: effectiveMode,
          preferredNiches: resolveClientTargetNiches(c),
          selectedUrls: [],
          selectedItems: [],
          excludedUrls: [],
          updatedAt: new Date().toISOString(),
        },
      }),
      `Limpou curadoria RADAR de ${client.nome}`,
      `Configuração de seleção RADAR limpa para ${client.nome}.`,
    );
  };

  const clientNicheLabels = clientNiches
    .map((id) => getRadarNicheShortLabel(id, activeNiches))
    .join(' · ');

  if (mode === 'portal') {
    return (
      <div className="space-y-4" data-testid="portal-radar-view">
        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#0B1F40] dark:bg-[#172C4F] text-[#E8C15A] flex items-center justify-center shrink-0">
              <Newspaper className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                RADAR — Inteligência do seu Setor
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Notícias fiscais, trabalhistas e econômicas filtradas especialmente para o segmento de {client.nome}.
              </p>
            </div>
          </div>
          <div
            data-testid="portal-radar-sector-meta"
            className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] flex flex-wrap items-center gap-2"
          >
            <span>
              Setor:{' '}
              <strong className="text-[#0B1F40] dark:text-[#E8C15A]">
                {clientNicheLabels}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-bold font-mono-num tabular-nums text-[#0E7A4F] dark:text-[#4CC38A]">
              {visiblePortalItems.length} conteúdo(s)
            </span>
          </div>
        </div>

        {!radarEnabled ? (
          <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-8 text-center space-y-2">
            <ShieldCheck className="h-7 w-7 mx-auto text-[#7D8B9F]" />
            <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Módulo RADAR não habilitado para este portal
            </p>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Solicite ao escritório contábil a ativação da permissão RADAR para acompanhar notícias e pesquisas do seu setor.
            </p>
          </div>
        ) : visiblePortalItems.length === 0 ? (
          <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-8 text-center space-y-2">
            <Newspaper className="h-7 w-7 mx-auto text-[#7D8B9F]" />
            <p className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              Nenhuma notícia classificada para o setor {clientNicheLabels} ainda
            </p>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Assim que o escritório classificar novas matérias no RADAR para o seu nicho, elas aparecerão aqui automaticamente.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visiblePortalItems.map((item) => {
              const itemNiches = getEffectiveRadarItemNiches(item, radarNicheTagsByUrl, activeNiches);
              const matchedLabels = itemNiches
                .filter((n) => clientNicheSet.has(n))
                .map((id) => getRadarNicheShortLabel(id, activeNiches));
              const nicheDisplay =
                matchedLabels.length > 0
                  ? matchedLabels.join(', ')
                  : itemNiches.map((id) => getRadarNicheShortLabel(id, activeNiches)).join(', ');

              return (
                <article
                  key={item.url}
                  data-testid="portal-radar-card"
                  className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#5A6D88] dark:text-[#9DB2CE]">
                      <span className="font-bold text-[#0B1F40] dark:text-[#E8C15A] truncate">
                        {nicheDisplay || item.primaryCategory || 'RADAR'}
                        {item.primaryCategory ? ` · ${item.primaryCategory}` : ''}
                      </span>
                      <span className="font-mono-num tabular-nums shrink-0">
                        {formatIsoBr(item.publishedAtIso)}
                      </span>
                    </div>
                    <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] leading-snug">
                      {item.title}
                    </h4>
                    {item.summary && (
                      <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] leading-relaxed">
                        {item.summary}
                      </p>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-[#E6ECF5] dark:border-[#1B3050] flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#5A6D88] dark:text-[#8FA4C2] truncate">
                      {item.sourceName}
                    </span>
                    {item.mediaType === 'video' && item.youtubeVideoId ? (
                      <button
                        type="button"
                        data-testid="portal-radar-consume-btn"
                        onClick={() => {
                          onRecordConsumption?.(item, itemNiches);
                          setActiveVideo(item);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#0B1F40] dark:text-[#E8C15A] hover:underline cursor-pointer shrink-0"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        Assistir
                      </button>
                    ) : (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="portal-radar-consume-btn"
                        onClick={() => onRecordConsumption?.(item, itemNiches)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[#0B1F40] dark:text-[#E8C15A] hover:underline shrink-0"
                      >
                        <span>Ler matéria</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {activeVideo && activeVideo.youtubeVideoId && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#0D1B33] border border-[#22314D] overflow-hidden">
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#E0E4EC] dark:border-[#22314D]">
                <h4 className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                  {activeVideo.title}
                </h4>
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  aria-label="Fechar vídeo"
                  className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="aspect-video w-full bg-black">
                <iframe
                  title={activeVideo.title}
                  src={`https://www.youtube.com/embed/${activeVideo.youtubeVideoId}?autoplay=1`}
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ADMIN CURATION MODE (Área do Cliente)
  return (
    <div className="space-y-4" data-testid="admin-client-radar-hub">
      {/* Permission, Mode & Client Sector Header */}
      <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#0B1F40] dark:bg-[#172C4F] text-[#E8C15A] flex items-center justify-center shrink-0">
              <Newspaper className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                RADAR por Setor — {client.nome}
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Vincule o nicho desta empresa para que o Portal do Cliente exiba somente conteúdos classificados como relevantes ao setor dela.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 rounded-xl border border-[#D4A437]/45 bg-[#FDFBF5] dark:bg-[#172133] px-3.5 py-2 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="client-radar-permission-toggle"
              checked={radarEnabled}
              disabled={readOnly}
              onChange={(e) => handleTogglePermission(e.target.checked)}
              className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer"
            />
            <span>Permitir RADAR no Portal do Cliente</span>
          </label>
        </div>

        {/* Client Sector / Niche Selector */}
        <div className="pt-3 border-t border-[#E6ECF5] dark:border-[#1B3050] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              <Tag className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" aria-hidden="true" />
              <span>Nicho(s) do setor desta empresa:</span>
            </span>

            {/* Mode Switch: Automatic by Niche vs Manual Selection */}
            <div
              role="group"
              aria-label="Modo de exibição do RADAR no Portal"
              className="inline-flex items-center rounded-lg bg-[#F1F3F9] dark:bg-[#0A1526] p-0.5 border border-[#E0E4EC] dark:border-[#1E2E4A]"
            >
              <button
                type="button"
                disabled={readOnly}
                data-testid="radar-mode-nicho"
                aria-pressed={effectiveMode === 'nicho'}
                onClick={() => handleChangeMode('nicho')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  effectiveMode === 'nicho'
                    ? 'bg-white dark:bg-[#162947] text-[#0B1F40] dark:text-[#F5D67B] shadow-2xs'
                    : 'text-[#5A6A85] dark:text-[#9AA8C0] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                Automático por nicho
              </button>
              <button
                type="button"
                disabled={readOnly}
                data-testid="radar-mode-manual"
                aria-pressed={effectiveMode === 'manual'}
                onClick={() => handleChangeMode('manual')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  effectiveMode === 'manual'
                    ? 'bg-white dark:bg-[#162947] text-[#0B1F40] dark:text-[#F5D67B] shadow-2xs'
                    : 'text-[#5A6A85] dark:text-[#9AA8C0] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                Seleção manual
              </button>
            </div>
          </div>

          <div
            role="group"
            aria-label="Selecionar nichos do setor do cliente"
            className="flex flex-wrap gap-1.5"
          >
            {activeNiches.map((niche) => {
              const active = clientNicheSet.has(niche.id);
              return (
                <button
                  key={niche.id}
                  type="button"
                  disabled={readOnly}
                  data-testid={`client-sector-niche-${niche.id}`}
                  aria-pressed={active}
                  onClick={() => handleToggleClientNiche(niche.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition cursor-pointer whitespace-nowrap border disabled:opacity-50 ${
                    active
                      ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                      : 'bg-[#F8FAFD] dark:bg-[#0A1424] text-[#4B5A73] dark:text-[#B3BFD3] border-[#DCE5F2] dark:border-[#22314D] hover:border-[#0B1F40] dark:hover:border-[#D4A437]'
                  }`}
                >
                  {active ? '✓ ' : ''}
                  {niche.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Status & Quick Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#E6ECF5] dark:border-[#1B3050]">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            <span
              className={`font-bold ${
                radarEnabled
                  ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              {radarEnabled ? 'Acesso liberado' : 'Acesso bloqueado'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num tabular-nums font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
              {visiblePortalItems.length} visível(is) no Portal
            </span>
            <span aria-hidden="true">·</span>
            <span>{mergedFeed.length} no acervo RADAR</span>
          </div>

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="radar-select-highlights-btn"
                onClick={handleSelectTopHighlights}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4A437]/45 bg-[#FDF8EC] dark:bg-[#1D1B14] px-3 py-1.5 text-xs font-bold text-[#8C6A12] dark:text-[#E8C15A] hover:brightness-95 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Selecionar 3 destaques
              </button>
              {(selectedUrls.size > 0 || excludedUrls.size > 0) && (
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#B03A2E] cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Limpar
                </button>
              )}
              <button
                type="button"
                disabled={loadingFeed}
                onClick={() => void loadFeed()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingFeed ? 'animate-spin' : ''}`} />
                Atualizar
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-3.5 w-3.5 text-[#647D92] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Buscar notícias do RADAR"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar notícias e pesquisas por assunto, nicho ou fonte..."
            className="w-full rounded-xl border border-[#D4E2EA] dark:border-[#1B384A] bg-[#F3F8FA] dark:bg-[#07131E] pl-8 pr-3 py-1.5 text-sm text-[#071B2D] dark:text-[#EDF4F8]"
          />
        </div>
        <select
          aria-label="Filtrar notícias do RADAR por nicho"
          data-testid="client-radar-niche-filter"
          value={nicheFilter}
          onChange={(e) => setNicheFilter(e.target.value)}
          className="rounded-xl border border-[#D4E2EA] dark:border-[#1B384A] bg-[#F3F8FA] dark:bg-[#07131E] px-3 py-1.5 text-xs font-bold text-[#071B2D] dark:text-[#EDF4F8]"
        >
          <option value="todos">Todos os nichos</option>
          <option value="cliente">Somente nicho do cliente ({clientNicheLabels})</option>
          {activeNiches.map((niche) => (
            <option key={niche.id} value={niche.id}>
              {niche.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar notícias do RADAR por categoria"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-[#D4E2EA] dark:border-[#1B384A] bg-[#F3F8FA] dark:bg-[#07131E] px-3 py-1.5 text-xs font-bold text-[#071B2D] dark:text-[#EDF4F8]"
        >
          {RADAR_CATEGORIES.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.label}
            </option>
          ))}
        </select>
      </div>

      {/* Split Curation Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Available RADAR news */}
        <div className="lg:col-span-7 space-y-2.5">
          <h4 className="text-xs font-extrabold text-[#4B5A73] dark:text-[#B3BFD3] px-1">
            Acervo RADAR ({filteredCatalog.length})
          </h4>
          <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
            {filteredCatalog.map((item) => {
              const itemNiches = getEffectiveRadarItemNiches(item, radarNicheTagsByUrl, activeNiches);
              const matchesSector = itemNiches.some((n) => clientNicheSet.has(n));
              const isVisibleForClient =
                effectiveMode === 'nicho'
                  ? matchesSector && !excludedUrls.has(item.url)
                  : selectedUrls.has(item.url);
              const isTagEditorOpen = openTagEditorUrl === item.url;

              return (
                <div
                  key={item.url}
                  data-testid="radar-curate-item"
                  data-selected={isVisibleForClient ? 'true' : 'false'}
                  className={`rounded-xl border p-3.5 transition ${
                    isVisibleForClient
                      ? 'border-[#D4A437] bg-[#FDFBF5] dark:bg-[#172133]'
                      : 'border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] hover:border-[#0B1F40]/35 dark:hover:border-[#D4A437]/40'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Incluir notícia ${item.title}`}
                      checked={isVisibleForClient}
                      disabled={readOnly}
                      onChange={() => handleToggleItemVisibility(item)}
                      className="mt-1 h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-[#0B1F40] dark:text-[#E8C15A]">
                            {item.primaryCategory || 'RADAR'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold">{item.sourceName}</span>
                          {effectiveMode === 'nicho' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  matchesSector
                                    ? 'font-bold text-[#0E7A4F] dark:text-[#4CC38A]'
                                    : 'text-[#64748B] dark:text-[#94A3B8]'
                                }
                              >
                                {matchesSector ? 'Compatível com o setor' : 'Outro nicho'}
                              </span>
                            </>
                          )}
                        </div>
                        <span className="font-mono-num tabular-nums">
                          {formatIsoBr(item.publishedAtIso)}
                        </span>
                      </div>

                      <div className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8] leading-snug">
                        {item.title}
                      </div>

                      {item.summary && (
                        <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] line-clamp-2">
                          {item.summary}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                        <span className="text-[#5A6D88] dark:text-[#9AA8C0]">
                          Nichos:{' '}
                          <strong className="font-semibold text-[#0B1F40] dark:text-[#DCE5F4]">
                            {itemNiches.length > 0
                              ? itemNiches
                                  .map((id) => getRadarNicheShortLabel(id, activeNiches))
                                  .join(' · ')
                              : 'Sem nicho'}
                          </strong>
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() =>
                              setOpenTagEditorUrl((prev) =>
                                prev === item.url ? null : item.url,
                              )
                            }
                            className="inline-flex items-center gap-1 font-bold text-[#0B1F40] dark:text-[#E8C15A] hover:underline cursor-pointer whitespace-nowrap"
                          >
                            <Tag className="h-3 w-3" aria-hidden="true" />
                            <span>{isTagEditorOpen ? 'Fechar tags' : 'Editar nichos'}</span>
                          </button>
                        )}
                      </div>

                      {isTagEditorOpen && !readOnly && (
                        <div className="rounded-lg border border-[#DCE5F2] dark:border-[#243656] bg-[#F8FAFD] dark:bg-[#0A1424] p-2 flex flex-wrap gap-1.5">
                          {activeNiches.map((niche) => {
                            const hasTag = itemNiches.includes(niche.id);
                            return (
                              <button
                                key={niche.id}
                                type="button"
                                aria-pressed={hasTag}
                                onClick={() => handleToggleItemNicheGlobal(item, niche.id)}
                                className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition cursor-pointer whitespace-nowrap border ${
                                  hasTag
                                    ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] border-[#0B1F40] dark:border-[#D4A437]'
                                    : 'bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3] border-[#DCE3EE] dark:border-[#243656]'
                                }`}
                              >
                                {hasTag ? '✓ ' : '+ '}
                                {niche.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Curated items preview for THIS client */}
        <div className="lg:col-span-5 space-y-2.5">
          <h4 className="text-xs font-extrabold text-[#4B5A73] dark:text-[#B3BFD3] px-1">
            Exibindo no Portal de {client.nome} ({visiblePortalItems.length})
          </h4>
          <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-3.5 space-y-2.5 min-h-[260px]">
            {!radarEnabled ? (
              <div className="py-10 text-center space-y-1.5">
                <ShieldCheck className="h-6 w-6 mx-auto text-[#7D8B9F]" />
                <p className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  RADAR desativado para este cliente
                </p>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Marque &ldquo;Permitir RADAR no Portal do Cliente&rdquo; acima para liberar o conteúdo do setor {clientNicheLabels}.
                </p>
              </div>
            ) : visiblePortalItems.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <Newspaper className="h-6 w-6 mx-auto text-[#7D8B9F]" />
                <p className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Nenhuma notícia vinculada ao setor {clientNicheLabels}
                </p>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Classifique notícias com o nicho {clientNicheLabels} no RADAR ou marque matérias à esquerda.
                </p>
              </div>
            ) : (
              visiblePortalItems.map((item) => {
                const itemNiches = getEffectiveRadarItemNiches(item, radarNicheTagsByUrl, activeNiches);
                return (
                  <div
                    key={item.url}
                    data-testid="radar-selected-preview-card"
                    className="rounded-xl border border-[#E6ECF5] dark:border-[#22314D] bg-[#FAFBFD] dark:bg-[#0A1424] p-3 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          {itemNiches
                            .map((id) => getRadarNicheShortLabel(id, activeNiches))
                            .join(' · ') || item.primaryCategory}
                        </span>
                      </span>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => handleToggleItemVisibility(item)}
                          aria-label={`Remover ${item.title}`}
                          className="text-[11px] font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer shrink-0"
                        >
                          {effectiveMode === 'nicho' ? 'Ocultar' : 'Remover'}
                        </button>
                      )}
                    </div>
                    <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] leading-snug">
                      {item.title}
                    </div>
                    <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                      {item.sourceName} · {formatIsoBr(item.publishedAtIso)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
