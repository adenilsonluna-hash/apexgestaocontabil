import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Headphones,
  MonitorPlay,
  PlayCircle,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type {
  AppState,
  Client,
  TutorialItem,
  TutorialModuleDefinition,
} from '../types/apex';
import {
  getClientContractedTutorialModuleIds,
  resolveVisibleClientTutorials,
} from '../utils/tutorialCatalog';
import { TutorialInteractiveModal } from './TutorialInteractiveModal';

interface ClientHelpCenterWorkspaceProps {
  client: Client;
  state: AppState;
  onNavigatePortalTab?: (tab: NonNullable<TutorialModuleDefinition['targetPortalTab']>) => void;
}

export function ClientHelpCenterWorkspace({
  client,
  state,
  onNavigatePortalTab,
}: ClientHelpCenterWorkspaceProps) {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<string>('todos');
  const [activeTutorial, setActiveTutorial] = useState<TutorialItem | null>(null);
  const [serverAllowedIds, setServerAllowedIds] = useState<Set<string> | null>(null);

  const localResolved = useMemo(
    () =>
      resolveVisibleClientTutorials({
        client,
        defaultPerms: state.config.padrao,
        search,
        moduleFilter,
      }),
    [client, state.config.padrao, search, moduleFilter],
  );

  const contractedIdsKey = useMemo(
    () =>
      Array.from(getClientContractedTutorialModuleIds(client, state.config.padrao))
        .sort()
        .join(','),
    [client, state.config.padrao],
  );

  // Validação real no backend (Requisito 6): consulta política autoritativa para a empresa
  useEffect(() => {
    let cancelled = false;
    const contractedModuleIds = contractedIdsKey ? contractedIdsKey.split(',') : [];

    void fetch('/api/tutorials/authorize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionRole: 'client',
        sessionClientId: client.id,
        targetClientId: client.id,
        clientActive: client.st !== 'inativo',
        portalEnabled: Boolean(client.pt?.on),
        contractedModuleIds,
      }),
    })
      .then((res) => res.json())
      .then((data: { visibleTutorialIds?: string[]; enforcedBy?: string }) => {
        if (cancelled) return;
        if (
          data &&
          data.enforcedBy === 'server_policy' &&
          Array.isArray(data.visibleTutorialIds)
        ) {
          setServerAllowedIds(new Set(data.visibleTutorialIds));
        } else {
          setServerAllowedIds(null);
        }
      })
      .catch(() => {
        if (!cancelled) setServerAllowedIds(null);
      });

    return () => {
      cancelled = true;
    };
  }, [client.id, client.st, client.pt?.on, client.tutorialAccess?.updatedAt, contractedIdsKey]);

  const effectiveTutorials = useMemo(() => {
    if (!serverAllowedIds) return localResolved.tutorials;
    return localResolved.tutorials.filter((t) => serverAllowedIds.has(t.id));
  }, [localResolved.tutorials, serverAllowedIds]);

  const effectiveModules = useMemo(() => {
    if (!serverAllowedIds) return localResolved.modules;
    const activeModIds = new Set(
      resolveVisibleClientTutorials({
        client,
        defaultPerms: state.config.padrao,
      })
        .tutorials.filter((t) => serverAllowedIds.has(t.id))
        .map((t) => t.moduleId),
    );
    return localResolved.modules.filter((m) => activeModIds.has(m.id));
  }, [localResolved.modules, serverAllowedIds, client, state.config.padrao]);

  const groupedByModule = useMemo(() => {
    return effectiveModules
      .map((mod) => ({
        mod,
        items: effectiveTutorials.filter((t) => t.moduleId === mod.id),
      }))
      .filter((group) => group.items.length > 0);
  }, [effectiveModules, effectiveTutorials]);

  const activeModuleDef = useMemo(
    () =>
      activeTutorial
        ? effectiveModules.find((m) => m.id === activeTutorial.moduleId) || null
        : null,
    [activeTutorial, effectiveModules],
  );

  return (
    <section
      data-testid="client-help-center"
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#E3EAF4] dark:border-[#1B3050]">
        <div className="flex-1 min-w-[260px]">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#0B1F40] dark:text-[#D4A437]" />
            <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Central de Ajuda da Sua Empresa
            </h3>
          </div>
          <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] mt-1">
            Tutoriais passo a passo com áudio narrado e demonstração visual, organizados
            exclusivamente para os módulos liberados para <strong>{client.nome}</strong>.
          </p>
        </div>

        <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num flex items-center gap-1.5 whitespace-nowrap shrink-0">
          <ShieldCheck className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" />
          <span>
            {effectiveModules.length} módulo(s)
            <span aria-hidden="true" className="mx-1.5">·</span>
            {effectiveTutorials.length} tutorial(is)
          </span>
        </div>
      </div>

      {/* Search & Module Filter */}
      {effectiveModules.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              data-testid="client-help-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar tutorial por assunto (ex.: guias, fluxo de caixa, fornecedores, PDF)..."
              className="w-full rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F6F9FD] dark:bg-[#091529] pl-9 pr-3 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
            />
          </div>

          <select
            aria-label="Filtrar tutoriais por módulo"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F6F9FD] dark:bg-[#091529] px-3 py-2 text-sm font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] md:w-72"
          >
            <option value="todos">Todos os módulos liberados ({effectiveModules.length})</option>
            {effectiveModules.map((mod) => (
              <option key={mod.id} value={mod.id}>
                {mod.titulo}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Tutorial Groups */}
      {groupedByModule.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#253B5E] bg-[#F8FAFD] dark:bg-[#091529] p-8 text-center space-y-2">
          <BookOpen className="h-7 w-7 mx-auto text-[#64748B] dark:text-[#9DB2CE]" />
          <div className="text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
            {search || moduleFilter !== 'todos'
              ? 'Nenhum tutorial encontrado para o filtro aplicado.'
              : 'Nenhum tutorial liberado para a sua empresa no momento.'}
          </div>
          <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] max-w-md mx-auto">
            {search || moduleFilter !== 'todos'
              ? 'Limpe a busca ou selecione outro módulo para visualizar os treinamentos disponíveis.'
              : 'Caso precise de orientações sobre algum recurso do portal, solicite a liberação dos tutoriais diretamente ao seu escritório contábil.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByModule.map(({ mod, items }) => (
            <div key={mod.id} data-testid={`client-help-module-${mod.id}`} className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {mod.titulo}
                  </h4>
                  <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">{mod.subtitulo}</p>
                </div>
                <span className="text-xs font-mono-num font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                  {items.length} tutorial(is)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {items.map((tut) => (
                  <article
                    key={tut.id}
                    data-testid={`client-tutorial-card-${tut.id}`}
                    className="rounded-2xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] p-4 flex flex-col justify-between gap-3 hover:border-[#0B1F40]/40 dark:hover:border-[#D4A437]/50 transition"
                  >
                    <div className="space-y-2">
                      <div className="text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        {tut.titulo}
                      </div>
                      <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] leading-relaxed">
                        {tut.resumo}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E3EAF4] dark:border-[#1B3050]">
                      <div className="flex items-center gap-3 text-[11px] font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
                        <span className="inline-flex items-center gap-1">
                          <Headphones className="h-3.5 w-3.5 text-[#0E7A54] dark:text-[#34D399]" />
                          <span>Áudio</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <MonitorPlay className="h-3.5 w-3.5 text-[#0B1F40] dark:text-[#D4A437]" />
                          <span className="font-mono-num">{tut.passos.length} passos</span>
                        </span>
                        <span className="font-mono-num">{tut.duracaoEstimada}</span>
                      </div>

                      <button
                        type="button"
                        data-testid={`open-client-tutorial-${tut.id}`}
                        onClick={() => setActiveTutorial(tut)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-extrabold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        <span>Abrir tutorial</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <TutorialInteractiveModal
        open={Boolean(activeTutorial)}
        tutorial={activeTutorial}
        moduleDef={activeModuleDef}
        contextLabel={client.nome}
        actionLabel={
          activeModuleDef?.targetPortalTab && onNavigatePortalTab ? 'Ir para esta aba' : undefined
        }
        onAction={
          activeModuleDef?.targetPortalTab && onNavigatePortalTab
            ? () => {
                const tab = activeModuleDef.targetPortalTab!;
                setActiveTutorial(null);
                onNavigatePortalTab(tab);
              }
            : undefined
        }
        onClose={() => setActiveTutorial(null)}
      />
    </section>
  );
}
