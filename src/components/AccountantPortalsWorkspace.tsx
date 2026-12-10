import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  Building2,
  Copy,
  FileCode2,
  Globe,
  KeyRound,
  Landmark,
  LayoutGrid,
  List,
  Plus,
  Scale,
  Search,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AccountantPortalCategory,
  AccountantPortalLink,
  AppState,
} from '../types/apex';
import { useConfirmAction } from './ConfirmDialogContext';
import { onlyDigits } from '../utils/brDocuments';
import { uid } from '../utils/format';
import {
  ACCOUNTANT_PORTALS_CATALOG,
  filterAccountantPortals,
  isValidCustomPortalUrl,
  PORTAL_CATEGORY_META,
} from '../utils/solutionsHub';

interface AccountantPortalsWorkspaceProps {
  state: AppState;
  activeClientId?: string;
  canDelete: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const safeHttpsHref = (url: string): string =>
  typeof url === 'string' && url.startsWith('https://') ? url : 'https://www.gov.br';

const extractHost = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const CATEGORY_VISUALS: Record<
  AccountantPortalCategory,
  { icon: typeof Globe; tileClass: string; badgeTextClass: string }
> = {
  receita_ecac: {
    icon: Landmark,
    tileClass: 'bg-[#E9F0FA] text-[#14366B] dark:bg-[#162947] dark:text-[#7BB0F7]',
    badgeTextClass: 'text-[#14366B] dark:text-[#8AB9FA]',
  },
  trabalhista_dp: {
    icon: Users,
    tileClass: 'bg-[#E7F7F0] text-[#0E7A54] dark:bg-[#0F2E27] dark:text-[#4ADBA4]',
    badgeTextClass: 'text-[#0E7A54] dark:text-[#4ADBA4]',
  },
  fiscal_sped: {
    icon: FileCode2,
    tileClass: 'bg-[#EFEAFE] text-[#4C3599] dark:bg-[#231B45] dark:text-[#B49AF9]',
    badgeTextClass: 'text-[#4C3599] dark:text-[#B49AF9]',
  },
  societario_redesim: {
    icon: Building2,
    tileClass: 'bg-[#FBF2DC] text-[#8A6310] dark:bg-[#2F240D] dark:text-[#F0C85B]',
    badgeTextClass: 'text-[#8A6310] dark:text-[#F0C85B]',
  },
  conselhos_indices: {
    icon: Scale,
    tileClass: 'bg-[#EBF2F7] text-[#334E68] dark:bg-[#19283B] dark:text-[#9BB5CE]',
    badgeTextClass: 'text-[#334E68] dark:text-[#A9C2DA]',
  },
  personalizados: {
    icon: Bookmark,
    tileClass: 'bg-[#FDF0E6] text-[#9A4E12] dark:bg-[#331F10] dark:text-[#F4A261]',
    badgeTextClass: 'text-[#9A4E12] dark:text-[#F4A261]',
  },
};

export function AccountantPortalsWorkspace({
  state,
  activeClientId,
  canDelete,
  onUpdateState,
  onNotify,
}: AccountantPortalsWorkspaceProps) {
  const { confirmDelete } = useConfirmAction();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<AccountantPortalCategory | 'todos' | 'favoritos'>('todos');
  const [viewMode, setViewMode] = useState<'compact' | 'list'>('compact');
  const [selectedClientId, setSelectedClientId] = useState<string>(activeClientId || '');
  const [showAddForm, setShowAddForm] = useState(false);

  const [newNome, setNewNome] = useState('');
  const [newSigla, setNewSigla] = useState('');
  const [newOrgao, setNewOrgao] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newDescricao, setNewDescricao] = useState('');
  const [newCategoria, setNewCategoria] = useState<AccountantPortalCategory>('personalizados');
  const [formError, setFormError] = useState('');

  const favoriteIds = state.favoritePortalIds || [];
  const customPortals = state.customPortals || [];

  const allPortals = useMemo(
    () => [...customPortals, ...ACCOUNTANT_PORTALS_CATALOG],
    [customPortals],
  );

  const filteredPortals = useMemo(
    () =>
      filterAccountantPortals({
        allPortals,
        favoriteIds,
        category,
        search,
      }),
    [allPortals, favoriteIds, category, search],
  );

  const favoritePortals = useMemo(
    () =>
      favoriteIds
        .map((id) => allPortals.find((p) => p.id === id))
        .filter((p): p is AccountantPortalLink => Boolean(p)),
    [favoriteIds, allPortals],
  );

  const groupedPortals = useMemo(() => {
    const groups: Array<{ id: string; label: string; items: AccountantPortalLink[] }> = [];
    for (const meta of PORTAL_CATEGORY_META) {
      const items = filteredPortals.filter((p) => p.categoria === meta.id);
      if (items.length > 0) {
        groups.push({ id: meta.id, label: meta.label, items });
      }
    }
    return groups;
  }, [filteredPortals]);

  const activeClients = useMemo(
    () => (state.c || []).filter((c) => c.st !== 'inativo'),
    [state.c],
  );

  const effectiveClient = useMemo(() => {
    const id = selectedClientId || activeClientId;
    if (!id) return undefined;
    return activeClients.find((c) => c.id === id);
  }, [activeClients, selectedClientId, activeClientId]);

  const copyQuickDoc = async () => {
    if (!effectiveClient?.doc) return;
    const digits = onlyDigits(effectiveClient.doc);
    if (!digits) return;
    try {
      await navigator.clipboard.writeText(digits);
      onNotify(`Documento (${digits}) de ${effectiveClient.nome} copiado para colar no portal.`, true);
    } catch {
      onNotify(`Documento para consulta: ${digits}`, true);
    }
  };

  const toggleFavorite = (portalId: string) => {
    const isFav = favoriteIds.includes(portalId);
    onUpdateState((prev) => {
      const current = prev.favoritePortalIds || [];
      return {
        ...prev,
        favoritePortalIds: isFav
          ? current.filter((id) => id !== portalId)
          : [portalId, ...current],
      };
    });
  };

  const handleAddCustomPortal = (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!newNome.trim()) {
      setFormError('Informe o nome do portal ou sistema.');
      return;
    }
    const urlCheck = isValidCustomPortalUrl(newUrl);
    if (!urlCheck.ok) {
      setFormError(urlCheck.error || 'URL inválida.');
      return;
    }

    const portal: AccountantPortalLink = {
      id: `custom-${uid()}`,
      sigla: (newSigla.trim() || newNome.trim().slice(0, 14)).toUpperCase(),
      nome: newNome.trim(),
      orgao: newOrgao.trim() || 'Link do Escritório',
      categoria: newCategoria,
      url: urlCheck.normalizedUrl,
      descricao: newDescricao.trim() || 'Atalho personalizado cadastrado pelo escritório.',
      isCustom: true,
    };

    onUpdateState(
      (prev) => ({
        ...prev,
        customPortals: [portal, ...(prev.customPortals || [])],
        favoritePortalIds: [portal.id, ...(prev.favoritePortalIds || [])],
      }),
      `Portal personalizado adicionado: ${portal.nome}`,
    );

    setNewNome('');
    setNewSigla('');
    setNewOrgao('');
    setNewUrl('');
    setNewDescricao('');
    setShowAddForm(false);
    onNotify(`Portal "${portal.nome}" adicionado aos atalhos do escritório.`, true);
  };

  const handleDeleteCustomPortal = async (portal: AccountantPortalLink) => {
    if (!canDelete) return;
    const confirmed = await confirmDelete({
      entityKind: 'portal personalizado',
      entityName: portal.nome,
    });
    if (!confirmed) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        customPortals: (prev.customPortals || []).filter((p) => p.id !== portal.id),
        favoritePortalIds: (prev.favoritePortalIds || []).filter((id) => id !== portal.id),
      }),
      `Portal personalizado removido: ${portal.nome}`,
    );
    onNotify(`Atalho "${portal.nome}" removido.`, true);
  };

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {
      todos: allPortals.length,
      favoritos: favoriteIds.filter((id) => allPortals.some((p) => p.id === id)).length,
    };
    for (const meta of PORTAL_CATEGORY_META) {
      map[meta.id] = allPortals.filter((p) => p.categoria === meta.id).length;
    }
    return map;
  }, [allPortals, favoriteIds]);

  const renderReadableCard = (portal: AccountantPortalLink) => {
    const isFav = favoriteIds.includes(portal.id);
    const host = extractHost(portal.url);
    const visual = CATEGORY_VISUALS[portal.categoria] || CATEGORY_VISUALS.personalizados;

    return (
      <article
        key={portal.id}
        className="group flex flex-col justify-between gap-3 rounded-xl border border-[#D8E1EE] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] hover:border-[#0B1F40]/40 dark:hover:border-[#D4A437]/60 p-4 transition-colors"
      >
        <div className="space-y-1.5">
          {/* Clean Unboxed Metadata Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-1.5 text-xs min-w-0">
              <span className={`font-extrabold tracking-tight ${visual.badgeTextClass}`}>
                {portal.sigla}
              </span>
              <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#334B6E]">
                ·
              </span>
              <span className="font-medium text-[#4B5A73] dark:text-[#9DB2CE] truncate">
                {portal.orgao}
              </span>
              {portal.exigeCertificado && (
                <>
                  <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#334B6E]">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-semibold text-[#9A6700] dark:text-[#F0C85B] whitespace-nowrap">
                    <KeyRound className="h-3 w-3 shrink-0" aria-hidden="true" />
                    Certificado / Gov.br
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => toggleFavorite(portal.id)}
                aria-label={isFav ? `Remover ${portal.sigla} dos favoritos` : `Favoritar ${portal.sigla}`}
                title={isFav ? 'Remover dos favoritos' : 'Fixar nos favoritos'}
                className={`h-7 w-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  isFav
                    ? 'bg-[#FBF2DC] dark:bg-[#2F240D] text-[#B47B09] dark:text-[#F0C85B]'
                    : 'text-[#64748B] dark:text-[#94A8C7] hover:bg-[#EDF2F9] dark:hover:bg-[#1C3052] hover:text-[#0B1F40] dark:hover:text-[#F0C85B]'
                }`}
              >
                <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} strokeWidth={2} />
              </button>

              {portal.isCustom && canDelete && (
                <button
                  type="button"
                  onClick={() => handleDeleteCustomPortal(portal)}
                  aria-label={`Excluir portal ${portal.nome}`}
                  title="Excluir link personalizado"
                  className="h-7 w-7 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/35 cursor-pointer transition"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </div>
          </div>

          {/* Full, High-Contrast Title + Clear 2-Line Description */}
          <a
            href={safeHttpsHref(portal.url)}
            target="_blank"
            rel="noopener noreferrer"
            className="block space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B1F40]/40 dark:focus-visible:ring-[#D4A437]/50 rounded-md"
          >
            <h4 className="text-sm font-extrabold text-[#0A1D3B] dark:text-[#F4F7FB] group-hover:text-[#0F766E] dark:group-hover:text-[#F6D57A] leading-snug transition-colors">
              {portal.nome}
            </h4>
            <p className="text-xs text-[#4B5A73] dark:text-[#9DB2CE] leading-relaxed line-clamp-2">
              {portal.descricao}
            </p>
          </a>
        </div>

        {/* Clean Footer Action Row */}
        <div className="pt-2.5 border-t border-[#EDF2F8] dark:border-[#1B304D] flex items-center justify-between gap-2">
          <span className="text-xs font-mono-num text-[#5B6E8C] dark:text-[#8FA4C4] truncate">
            {host}
          </span>
          <a
            href={safeHttpsHref(portal.url)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir ${portal.nome}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#243A5E] bg-[#F8FAFD] dark:bg-[#132542] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#E2EAF7] group-hover:bg-[#0B1F40] group-hover:text-white group-hover:border-[#0B1F40] dark:group-hover:bg-[#D4A437] dark:group-hover:text-[#111927] dark:group-hover:border-[#D4A437] transition whitespace-nowrap shrink-0"
          >
            <span>Abrir portal</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.2} />
          </a>
        </div>
      </article>
    );
  };

  const renderListRow = (portal: AccountantPortalLink) => {
    const isFav = favoriteIds.includes(portal.id);
    const host = extractHost(portal.url);
    const visual = CATEGORY_VISUALS[portal.categoria] || CATEGORY_VISUALS.personalizados;

    return (
      <div
        key={portal.id}
        className="group flex flex-wrap md:flex-nowrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#F6F9FD] dark:hover:bg-[#152540]/80 transition-colors"
      >
        <a
          href={safeHttpsHref(portal.url)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 min-w-0 grid grid-cols-1 md:grid-cols-12 items-center gap-x-4 gap-y-1 focus-visible:outline-none"
        >
          <div className="md:col-span-2 flex items-center gap-1.5 min-w-0">
            <span className={`text-xs font-extrabold truncate ${visual.badgeTextClass}`}>
              {portal.sigla}
            </span>
            {portal.exigeCertificado && (
              <KeyRound
                className="h-3.5 w-3.5 text-[#9A6700] dark:text-[#F0C85B] shrink-0"
                aria-label="Requer certificado digital ou Gov.br"
              />
            )}
          </div>
          <div className="md:col-span-4 min-w-0">
            <div className="text-[13.5px] font-bold text-[#0A1D3B] dark:text-[#F4F7FB] group-hover:text-[#0F766E] dark:group-hover:text-[#F6D57A] leading-snug">
              {portal.nome}
            </div>
            <div className="text-[11px] text-[#5B6E8C] dark:text-[#8FA4C4] truncate">
              {portal.orgao}
            </div>
          </div>
          <span className="md:col-span-4 text-xs text-[#475569] dark:text-[#9DB2CE] line-clamp-2">
            {portal.descricao}
          </span>
          <span className="hidden md:block md:col-span-2 text-right text-xs font-mono-num text-[#5B6E8C] dark:text-[#94A8C7] truncate">
            {host}
          </span>
        </a>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => toggleFavorite(portal.id)}
            aria-label={isFav ? `Remover ${portal.sigla} dos favoritos` : `Favoritar ${portal.sigla}`}
            title={isFav ? 'Remover dos favoritos' : 'Fixar nos favoritos'}
            className={`h-8 w-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
              isFav
                ? 'bg-[#FBF2DC] dark:bg-[#2F240D] text-[#B47B09] dark:text-[#F0C85B]'
                : 'text-[#64748B] dark:text-[#94A8C7] hover:bg-[#EDF2F9] dark:hover:bg-[#1C3052] hover:text-[#0B1F40] dark:hover:text-[#F0C85B]'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} strokeWidth={2} />
          </button>

          {portal.isCustom && canDelete && (
            <button
              type="button"
              onClick={() => handleDeleteCustomPortal(portal)}
              aria-label={`Excluir portal ${portal.nome}`}
              title="Excluir link personalizado"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/35 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}

          <a
            href={safeHttpsHref(portal.url)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir ${portal.nome}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DCE5F2] dark:border-[#263C5E] bg-white dark:bg-[#132542] text-xs font-bold text-[#0B1F40] dark:text-[#E2EAF7] group-hover:bg-[#0B1F40] group-hover:text-white group-hover:border-[#0B1F40] dark:group-hover:bg-[#D4A437] dark:group-hover:text-[#111927] transition whitespace-nowrap"
          >
            <span>Abrir</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={2.2} />
          </a>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Clean Single-Elevation Search, Quick CNPJ Copy & Category Filter Bar */}
      <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[230px]">
              <Search className="h-4 w-4 text-[#7D8B9F] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar portal, órgão ou serviço (ex.: e-CAC, FGTS, SPED, DARF)..."
                aria-label="Filtrar portais do contador"
                className="w-full rounded-xl border border-[#DCE3EE] dark:border-[#243756] bg-[#F6F8FC] dark:bg-[#0A1424] pl-9 pr-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8] focus:border-[#0B1F40] dark:focus:border-[#D4A437] focus:outline-none"
              />
            </div>

            {activeClients.length > 0 && (
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Selecionar empresa para copiar documento rapidamente"
                  value={selectedClientId || activeClientId || ''}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="rounded-xl border border-[#DCE3EE] dark:border-[#243756] bg-[#F6F8FC] dark:bg-[#0A1424] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8] max-w-[215px]"
                >
                  <option value="">Copiar CNPJ rápido...</option>
                  {activeClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
                {effectiveClient?.doc && (
                  <button
                    type="button"
                    onClick={copyQuickDoc}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE3EE] dark:border-[#243756] bg-white dark:bg-[#0A1424] px-3 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
                    <span>Copiar CNPJ</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Modo de visualização dos portais"
              className="inline-flex items-center rounded-xl border border-[#DCE3EE] dark:border-[#243756] bg-[#F6F8FC] dark:bg-[#0A1424] p-1"
            >
              <button
                type="button"
                onClick={() => setViewMode('compact')}
                title="Grade de cartões legíveis"
                aria-label="Visualização em grade"
                aria-pressed={viewMode === 'compact'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  viewMode === 'compact'
                    ? 'bg-white dark:bg-[#1A2D4D] text-[#0B1F40] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Grade</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                title="Lista detalhada"
                aria-label="Visualização em lista"
                aria-pressed={viewMode === 'list'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  viewMode === 'list'
                    ? 'bg-white dark:bg-[#1A2D4D] text-[#0B1F40] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>Lista</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowAddForm((prev) => !prev);
                setFormError('');
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1F40] via-[#0F3558] to-[#0E7A4F] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap shadow-xs"
            >
              {showAddForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span>{showAddForm ? 'Fechar' : 'Adicionar site'}</span>
            </button>
          </div>
        </div>

        {/* Inline Custom Portal Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddCustomPortal}
            className="pt-3.5 border-t border-[#E8EDF5] dark:border-[#1E2E4A] grid grid-cols-1 md:grid-cols-12 gap-3"
          >
            <div className="md:col-span-3">
              <label
                htmlFor="custom-portal-name"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Nome do portal *
              </label>
              <input
                id="custom-portal-name"
                type="text"
                value={newNome}
                onChange={(e) => setNewNome(e.target.value)}
                placeholder="Ex.: Prefeitura NFS-e Local"
                className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="custom-portal-sigla"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Sigla
              </label>
              <input
                id="custom-portal-sigla"
                type="text"
                value={newSigla}
                onChange={(e) => setNewSigla(e.target.value)}
                placeholder="Ex.: SEFAZ-SP"
                className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="custom-portal-url"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Endereço HTTPS *
              </label>
              <input
                id="custom-portal-url"
                type="text"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://www.fazenda.sp.gov.br"
                className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div className="md:col-span-3">
              <label
                htmlFor="custom-portal-cat"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Categoria
              </label>
              <select
                id="custom-portal-cat"
                value={newCategoria}
                onChange={(e) => setNewCategoria(e.target.value as AccountantPortalCategory)}
                className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {PORTAL_CATEGORY_META.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label
                htmlFor="custom-portal-orgao"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Órgão / Instituição (opcional)
              </label>
              <input
                id="custom-portal-orgao"
                type="text"
                value={newOrgao}
                onChange={(e) => setNewOrgao(e.target.value)}
                placeholder="Ex.: Secretaria de Finanças"
                className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div className="md:col-span-6">
              <label
                htmlFor="custom-portal-desc"
                className="block text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] mb-1"
              >
                Descrição curta (opcional)
              </label>
              <input
                id="custom-portal-desc"
                type="text"
                value={newDescricao}
                onChange={(e) => setNewDescricao(e.target.value)}
                placeholder="Ex.: Emissão de notas de serviço e guias ISS do município"
                className="w-full rounded-xl border border-[#D4DCE8] dark:border-[#2A3D5E] bg-[#F8FAFD] dark:bg-[#0C182B] px-3 py-2 text-sm text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </div>

            <div className="md:col-span-2 flex items-end">
              <button
                type="submit"
                className="w-full rounded-xl bg-[#0B1F40] hover:bg-[#132E5C] dark:bg-[#D4A437] dark:hover:bg-[#E0B347] text-white dark:text-[#1A1305] px-3.5 py-2 text-sm font-bold transition cursor-pointer"
              >
                Salvar site
              </button>
            </div>

            {formError && (
              <p role="alert" className="md:col-span-12 text-xs font-semibold text-rose-600 dark:text-rose-400">
                {formError}
              </p>
            )}
          </form>
        )}

        {/* High-Visibility Category Filter Strip */}
        <div
          role="group"
          aria-label="Filtrar portais por categoria"
          className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-[#E8EDF5] dark:border-[#1B304D]"
        >
          {(
            [
              { id: 'todos', label: 'Todos', icon: Globe },
              { id: 'favoritos', label: 'Favoritos', icon: Star },
              ...PORTAL_CATEGORY_META.map((m) => ({
                id: m.id,
                label: m.shortLabel,
                icon: CATEGORY_VISUALS[m.id].icon,
              })),
            ] as Array<{
              id: AccountantPortalCategory | 'todos' | 'favoritos';
              label: string;
              icon: typeof Globe;
            }>
          ).map((btn) => {
            const active = category === btn.id;
            const FilterIcon = btn.icon;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setCategory(btn.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0B1F40] text-white dark:bg-[#D4A437] dark:text-[#111927]'
                    : 'bg-[#F4F7FC] dark:bg-[#132440] text-[#334155] dark:text-[#CBD5E1] hover:bg-[#E8EFF9] dark:hover:bg-[#1C3052] hover:text-[#0B1F40] dark:hover:text-white'
                }`}
              >
                <FilterIcon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active
                      ? 'text-[#F5D374] dark:text-[#0B1F40]'
                      : 'text-[#5B6E8C] dark:text-[#94A8C7]'
                  }`}
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span>{btn.label}</span>
                <span
                  className={`font-mono-num tabular-nums text-[11px] ${
                    active ? 'text-[#F5D374] dark:text-[#0B1F40]' : 'text-[#64748B] dark:text-[#94A8C7]'
                  }`}
                >
                  {categoryCounts[btn.id] || 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Quick-Launch Favorites Row (only when favorites exist and browsing all) */}
        {category === 'todos' && !search.trim() && favoritePortals.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2.5 border-t border-[#E8EDF5] dark:border-[#1B304D] text-xs">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-[#8A6310] dark:text-[#F0C85B]">
              <Star className="h-3.5 w-3.5 fill-current" />
              Favoritos:
            </span>
            {favoritePortals.slice(0, 8).map((fav) => (
              <a
                key={`quick-${fav.id}`}
                href={safeHttpsHref(fav.url)}
                target="_blank"
                rel="noopener noreferrer"
                title={fav.nome}
                className="inline-flex items-center gap-1 text-[#0A1D3B] dark:text-[#E2EAF7] hover:text-[#0F766E] dark:hover:text-[#F0C85B] font-bold hover:underline transition whitespace-nowrap"
              >
                <span>{fav.sigla}</span>
                <ArrowUpRight className="h-3 w-3 opacity-75" />
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Directory Content — Single-Elevation Sections (No Cards Inside Cards) */}
      {filteredPortals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD7E8] dark:border-[#2A3D5E] bg-white dark:bg-[#0E1E32] p-10 text-center">
          <Globe className="h-7 w-7 mx-auto text-[#5B6E8C] dark:text-[#94A8C7] mb-2" />
          <p className="text-sm font-bold text-[#0A1D3B] dark:text-[#F1F3F8]">
            Nenhum portal encontrado neste filtro
          </p>
          <p className="text-xs text-[#475569] dark:text-[#9DB2CE] mt-1">
            {category === 'favoritos'
              ? 'Clique na estrela de qualquer portal para fixá-lo nos seus favoritos.'
              : 'Limpe a busca ou cadastre um novo atalho em "Adicionar site".'}
          </p>
        </div>
      ) : viewMode === 'compact' ? (
        <div className="space-y-6">
          {groupedPortals.map((group) => {
            const catVisual =
              CATEGORY_VISUALS[group.id as AccountantPortalCategory] || CATEGORY_VISUALS.personalizados;
            const GroupIcon = catVisual.icon;
            return (
              <section key={group.id} className="space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#DCE4F0] dark:border-[#1E354D]">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 ${catVisual.tileClass}`}
                    >
                      <GroupIcon className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </span>
                    <h3 className="font-display text-sm font-extrabold tracking-tight text-[#0A1D3B] dark:text-[#F4F7FB]">
                      {group.label}
                    </h3>
                  </div>
                  <span className="text-xs font-semibold font-mono-num tabular-nums text-[#5B6E8C] dark:text-[#94A8C7]">
                    {group.items.length} {group.items.length === 1 ? 'portal' : 'portais'}
                  </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {group.items.map(renderReadableCard)}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] divide-y divide-[#E6ECF5] dark:divide-[#1E2E4A] overflow-hidden">
          {groupedPortals.map((group) => {
            const catVisual =
              CATEGORY_VISUALS[group.id as AccountantPortalCategory] || CATEGORY_VISUALS.personalizados;
            const GroupIcon = catVisual.icon;
            return (
              <section key={group.id}>
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#F4F7FC] dark:bg-[#0A1424]">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-6 w-6 rounded-md flex items-center justify-center shrink-0 ${catVisual.tileClass}`}
                    >
                      <GroupIcon className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                    </span>
                    <h3 className="text-xs font-extrabold tracking-tight text-[#0A1D3B] dark:text-[#F4F7FB]">
                      {group.label}
                    </h3>
                  </div>
                  <span className="text-xs font-semibold font-mono-num tabular-nums text-[#5B6E8C] dark:text-[#94A8C7]">
                    {group.items.length} {group.items.length === 1 ? 'portal' : 'portais'}
                  </span>
                </div>
                <div className="divide-y divide-[#E8EEF6] dark:divide-[#1A2A45]">
                  {group.items.map(renderListRow)}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Clear Footer Summary */}
      {filteredPortals.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#475569] dark:text-[#94A8C7]">
          <span className="inline-flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-[#9A6700] dark:text-[#F0C85B]" strokeWidth={2} />
            <span>Portais marcados com Certificado / Gov.br exigem e-CNPJ, e-CPF ou acesso Gov.br</span>
          </span>
          <span className="font-mono-num tabular-nums font-semibold">
            {filteredPortals.length} de {allPortals.length} portais exibidos
          </span>
        </div>
      )}
    </div>
  );
}
