import { useMemo, useState } from 'react';
import {
  Check,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { AppState, RadarNicheDefinition } from '../types/apex';
import {
  DEFAULT_RADAR_NICHES,
  RADAR_NICHE_PALETTE,
  addRadarNiche,
  parseRadarKeywordsInput,
  pruneRemovedRadarNicheFromClients,
  pruneRemovedRadarNicheFromTags,
  removeRadarNiche,
  renameRadarNiche,
  resolveRadarNiches,
} from '../utils/radarNiches';
import { resolveClientTargetNiches } from '../utils/documentTemplates';

interface RadarNichesManagerProps {
  state: AppState;
  canConfigure: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function RadarNichesManager({
  state,
  canConfigure,
  onUpdateState,
  onNotify,
}: RadarNichesManagerProps) {
  const niches = useMemo(
    () => resolveRadarNiches(state.config.radarNiches),
    [state.config.radarNiches],
  );

  const [newLabel, setNewLabel] = useState('');
  const [newKeywords, setNewKeywords] = useState('');
  const [newColor, setNewColor] = useState<string>(
    RADAR_NICHE_PALETTE[niches.length % RADAR_NICHE_PALETTE.length],
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [editColor, setEditColor] = useState<string>(RADAR_NICHE_PALETTE[0]);
  const [editError, setEditError] = useState<string | null>(null);

  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const usageByNiche = useMemo(() => {
    const clientCounts = new Map<string, number>();
    for (const client of state.c) {
      if (client.st === 'inativo') continue;
      for (const nId of resolveClientTargetNiches(client, niches)) {
        clientCounts.set(nId, (clientCounts.get(nId) || 0) + 1);
      }
    }

    const articleCounts = new Map<string, number>();
    for (const tags of Object.values(state.radarNicheTagsByUrl || {})) {
      for (const nId of tags || []) {
        articleCounts.set(nId, (articleCounts.get(nId) || 0) + 1);
      }
    }

    const readCounts = new Map<string, number>();
    for (const log of state.radarConsumptionLogs || []) {
      for (const nId of Array.from(new Set(log.niches || []))) {
        readCounts.set(nId, (readCounts.get(nId) || 0) + 1);
      }
    }

    return { clientCounts, articleCounts, readCounts };
  }, [state.c, state.radarNicheTagsByUrl, state.radarConsumptionLogs, niches]);

  const filteredNiches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return niches;
    return niches.filter((n) => {
      const hay = `${n.label} ${(n.keywords || []).join(' ')} ${n.id}`.toLowerCase();
      return hay.includes(q);
    });
  }, [niches, searchQuery]);

  const handleAdd = () => {
    if (!canConfigure) {
      onNotify('Você não tem permissão para alterar as categorias do RADAR.');
      return;
    }
    const res = addRadarNiche(niches, {
      label: newLabel,
      keywords: parseRadarKeywordsInput(newKeywords),
      color: newColor,
    });
    if (!res.ok) {
      setFormError(res.error);
      return;
    }
    setFormError(null);
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          radarNiches: res.nextNiches,
        },
      }),
      `Adicionou categoria "${res.created.label}" nos nichos do RADAR`,
    );
    setNewLabel('');
    setNewKeywords('');
    setNewColor(RADAR_NICHE_PALETTE[res.nextNiches.length % RADAR_NICHE_PALETTE.length]);
    onNotify(`Categoria "${res.created.label}" adicionada ao RADAR.`, true);
  };

  const startEdit = (niche: RadarNicheDefinition) => {
    setConfirmRemoveId(null);
    setEditingId(niche.id);
    setEditLabel(niche.label);
    setEditKeywords((niche.keywords || []).join(', '));
    setEditColor(niche.color || RADAR_NICHE_PALETTE[0]);
    setEditError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(null);
  };

  const handleSaveEdit = () => {
    if (!editingId || !canConfigure) return;
    const prevNiche = niches.find((n) => n.id === editingId);
    const res = renameRadarNiche(
      niches,
      editingId,
      editLabel,
      parseRadarKeywordsInput(editKeywords),
      editColor,
    );
    if (!res.ok) {
      setEditError(res.error);
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          radarNiches: res.nextNiches,
        },
      }),
      `Renomeou categoria do RADAR de "${prevNiche?.label || editingId}" para "${res.updated.label}"`,
    );
    setEditingId(null);
    setEditError(null);
    onNotify(`Categoria atualizada para "${res.updated.label}".`, true);
  };

  const handleConfirmRemove = (id: string) => {
    if (!canConfigure) return;
    const res = removeRadarNiche(niches, id);
    if (!res.ok) {
      onNotify(res.error, false);
      setConfirmRemoveId(null);
      return;
    }
    const fallbackId = res.nextNiches[0]?.id;
    onUpdateState(
      (prev) => ({
        ...prev,
        c: pruneRemovedRadarNicheFromClients(prev.c, id, fallbackId),
        radarNicheTagsByUrl: pruneRemovedRadarNicheFromTags(prev.radarNicheTagsByUrl, id),
        config: {
          ...prev.config,
          radarNiches: res.nextNiches,
        },
      }),
      `Removeu categoria "${res.removed.label}" dos nichos do RADAR`,
    );
    setConfirmRemoveId(null);
    onNotify(`Categoria "${res.removed.label}" removida do RADAR.`, true);
  };

  const handleRestoreDefaults = () => {
    if (!canConfigure) return;
    const defaults = DEFAULT_RADAR_NICHES.map((n) => ({
      ...n,
      keywords: [...(n.keywords || [])],
    }));
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          radarNiches: defaults,
        },
      }),
      'Restaurou categorias padrão de nichos do RADAR',
    );
    setConfirmReset(false);
    setEditingId(null);
    setConfirmRemoveId(null);
    onNotify('Categorias padrão do RADAR restauradas.', true);
  };

  const totalTaggedArticles = Object.values(state.radarNicheTagsByUrl || {}).filter(
    (tags) => Array.isArray(tags) && tags.length > 0,
  ).length;

  return (
    <section
      id="settings-radar-niches-panel"
      data-testid="settings-radar-niches-panel"
      aria-label="Categorias e Nichos do RADAR"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#0B1F40] dark:bg-[#17263F] text-[#E8C15A] flex items-center justify-center shrink-0">
            <Tag className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Categorias e Nichos do RADAR
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
              Adicione, renomeie ou remova categorias de notícias usadas para classificar o RADAR e filtrar conteúdos por setor na Área do Cliente.
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5A6D88] dark:text-[#9DB2CE] font-mono-num tabular-nums">
              <span data-testid="radar-niches-count">
                <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{niches.length}</strong>{' '}
                categoria(s) ativa(s)
              </span>
              <span aria-hidden="true">·</span>
              <span>{totalTaggedArticles} notícia(s) com classificação manual</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {confirmReset ? (
            <div className="inline-flex items-center gap-1.5 text-xs">
              <span className="text-[#4B5A73] dark:text-[#B3BFD3] font-semibold">
                Restaurar 10 padrões?
              </span>
              <button
                type="button"
                data-testid="radar-niches-reset-confirm"
                onClick={handleRestoreDefaults}
                className="rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] px-2 py-1 text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer whitespace-nowrap"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              data-testid="radar-niches-reset-btn"
              disabled={!canConfigure}
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0D1B33] hover:bg-[#F4F6FA] dark:hover:bg-[#17263F] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Restaurar padrões
            </button>
          )}
        </div>
      </div>

      {/* Add new category bar */}
      <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1E3354] bg-[#F8FAFD] dark:bg-[#0B172B] p-3.5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] md:col-span-4">
            Nova categoria / nicho
            <input
              type="text"
              data-testid="radar-niche-new-label"
              value={newLabel}
              disabled={!canConfigure}
              onChange={(e) => {
                setNewLabel(e.target.value);
                if (formError) setFormError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="Ex.: Energia Solar, Imobiliário, E-commerce"
              className="mt-1 w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0D1B33] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8] placeholder:text-[#7B8BA6] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
            />
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] md:col-span-5">
            Palavras-chave para classificação automática (opcional)
            <input
              type="text"
              data-testid="radar-niche-new-keywords"
              value={newKeywords}
              disabled={!canConfigure}
              onChange={(e) => setNewKeywords(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
              placeholder="Separadas por vírgula · ex.: solar, fotovoltaica, energia"
              className="mt-1 w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0D1B33] px-3 py-2 text-xs font-normal text-[#0B1F40] dark:text-[#F1F3F8] placeholder:text-[#7B8BA6] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
            />
          </label>

          <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="Cor da categoria no gráfico">
              {RADAR_NICHE_PALETTE.slice(0, 6).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  disabled={!canConfigure}
                  onClick={() => setNewColor(hex)}
                  aria-label={`Selecionar cor ${hex}`}
                  aria-pressed={newColor === hex}
                  className={`h-5 w-5 rounded-full transition cursor-pointer ${
                    newColor === hex
                      ? 'ring-2 ring-offset-2 ring-[#0B1F40] dark:ring-[#E8C15A] dark:ring-offset-[#0B172B] scale-105'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>

            <button
              type="button"
              data-testid="radar-niche-add-btn"
              disabled={!canConfigure}
              onClick={handleAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Adicionar
            </button>
          </div>
        </div>

        {formError && (
          <p
            role="alert"
            data-testid="radar-niche-form-error"
            className="text-xs font-semibold text-[#B91C1C] dark:text-[#F87171]"
          >
            {formError}
          </p>
        )}
      </div>

      {/* Filter bar for existing categories */}
      {niches.length > 6 && (
        <div className="relative max-w-sm">
          <Search
            className="h-3.5 w-3.5 text-[#7B8BA6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar categorias cadastradas..."
            aria-label="Filtrar categorias cadastradas"
            className="w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0B172B] pl-8 pr-3 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8] placeholder:text-[#7B8BA6] focus:outline-none focus:border-[#0B1F40] dark:focus:border-[#D4A437]"
          />
        </div>
      )}

      {/* Categories list */}
      <div
        data-testid="radar-niches-list"
        className="divide-y divide-[#E7EEF7] dark:divide-[#1E2E4A] border-t border-[#E7EEF7] dark:border-[#1E2E4A]"
      >
        {filteredNiches.length === 0 ? (
          <div className="py-6 text-center text-xs text-[#5A6D88] dark:text-[#9DB2CE]">
            Nenhuma categoria encontrada para "{searchQuery}".
          </div>
        ) : (
          filteredNiches.map((niche) => {
            const isEditing = editingId === niche.id;
            const isConfirmingRemove = confirmRemoveId === niche.id;
            const clientCount = usageByNiche.clientCounts.get(niche.id) || 0;
            const articleCount = usageByNiche.articleCounts.get(niche.id) || 0;
            const readCount = usageByNiche.readCounts.get(niche.id) || 0;

            if (isEditing) {
              return (
                <div
                  key={niche.id}
                  data-testid={`radar-niche-edit-row-${niche.id}`}
                  className="py-3 bg-[#F8FAFD] dark:bg-[#0B172B]/80 px-2 -mx-2 rounded-lg space-y-2"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                    <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] md:col-span-4">
                      Nome da categoria
                      <input
                        type="text"
                        data-testid={`radar-niche-edit-label-${niche.id}`}
                        value={editLabel}
                        autoFocus
                        onChange={(e) => {
                          setEditLabel(e.target.value);
                          if (editError) setEditError(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveEdit();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelEdit();
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-[#0B1F40]/40 dark:border-[#D4A437]/60 bg-white dark:bg-[#0D1B33] px-2.5 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none"
                      />
                    </label>

                    <label className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] md:col-span-5">
                      Palavras-chave (separadas por vírgula)
                      <input
                        type="text"
                        data-testid={`radar-niche-edit-keywords-${niche.id}`}
                        value={editKeywords}
                        onChange={(e) => setEditKeywords(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveEdit();
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelEdit();
                          }
                        }}
                        className="mt-1 w-full rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] bg-white dark:bg-[#0D1B33] px-2.5 py-1.5 text-xs text-[#0B1F40] dark:text-[#F1F3F8] focus:outline-none"
                      />
                    </label>

                    <div className="md:col-span-3 flex items-center justify-between md:justify-end gap-1.5">
                      <div className="flex items-center gap-1">
                        {RADAR_NICHE_PALETTE.slice(0, 6).map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => setEditColor(hex)}
                            aria-label={`Cor ${hex}`}
                            className={`h-4 w-4 rounded-full cursor-pointer ${
                              editColor === hex
                                ? 'ring-2 ring-offset-1 ring-[#0B1F40] dark:ring-[#E8C15A]'
                                : 'opacity-70 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        data-testid={`radar-niche-save-${niche.id}`}
                        onClick={handleSaveEdit}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0E7A54] hover:bg-[#0B6243] text-white px-2.5 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        aria-label="Cancelar edição"
                        className="inline-flex items-center justify-center rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] p-1.5 text-[#4B5A73] dark:text-[#B3BFD3] hover:bg-white dark:hover:bg-[#17263F] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {editError && (
                    <p role="alert" className="text-xs font-semibold text-[#B91C1C] dark:text-[#F87171]">
                      {editError}
                    </p>
                  )}
                </div>
              );
            }

            return (
              <div
                key={niche.id}
                data-testid={`radar-niche-row-${niche.id}`}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[#F8FAFD]/80 dark:hover:bg-[#142542]/40 transition px-1.5 -mx-1.5 rounded-lg"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0 mt-1.5"
                    style={{ backgroundColor: niche.color || RADAR_NICHE_PALETTE[0] }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="text-sm font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {niche.label}
                      </span>
                      <span className="text-[11px] font-mono-num tabular-nums text-[#5A6D88] dark:text-[#8FA4C2]">
                        {readCount} leitura(s) · {clientCount} empresa(s)
                        {articleCount > 0 ? ` · ${articleCount} notícia(s)` : ''}
                      </span>
                    </div>
                    {niche.keywords && niche.keywords.length > 0 && (
                      <p className="text-[11px] text-[#5A6D88] dark:text-[#9DB2CE] truncate max-w-2xl">
                        Palavras-chave: {niche.keywords.slice(0, 7).join(', ')}
                        {niche.keywords.length > 7 ? ` +${niche.keywords.length - 7}` : ''}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  {isConfirmingRemove ? (
                    <div className="inline-flex items-center gap-1.5 text-xs">
                      <span className="text-[#B91C1C] dark:text-[#F87171] font-semibold">
                        Remover?
                      </span>
                      <button
                        type="button"
                        data-testid={`radar-niche-confirm-remove-${niche.id}`}
                        onClick={() => handleConfirmRemove(niche.id)}
                        className="rounded-lg bg-[#B91C1C] hover:bg-[#991B1B] text-white px-2.5 py-1 text-xs font-bold cursor-pointer whitespace-nowrap"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="rounded-lg border border-[#D4DCE8] dark:border-[#2A3D5E] px-2 py-1 text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] cursor-pointer whitespace-nowrap"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        data-testid={`radar-niche-rename-btn-${niche.id}`}
                        disabled={!canConfigure}
                        onClick={() => startEdit(niche)}
                        aria-label={`Renomear categoria ${niche.label}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5F2] dark:border-[#223556] bg-white dark:bg-[#0D1B33] hover:bg-[#F2F6FC] dark:hover:bg-[#172C4F] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#E2E8F0] transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                        Renomear
                      </button>
                      <button
                        type="button"
                        data-testid={`radar-niche-remove-btn-${niche.id}`}
                        disabled={!canConfigure || niches.length <= 1}
                        onClick={() => {
                          setEditingId(null);
                          setConfirmRemoveId(niche.id);
                        }}
                        aria-label={`Remover categoria ${niche.label}`}
                        title={
                          niches.length <= 1
                            ? 'Mantenha ao menos uma categoria ativa'
                            : `Remover ${niche.label}`
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#F2D5D5] dark:border-[#4B232B] bg-white dark:bg-[#0D1B33] hover:bg-[#FEF2F2] dark:hover:bg-[#2B141A] px-2.5 py-1 text-xs font-bold text-[#B91C1C] dark:text-[#F87171] transition cursor-pointer whitespace-nowrap disabled:opacity-40"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Remover
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
