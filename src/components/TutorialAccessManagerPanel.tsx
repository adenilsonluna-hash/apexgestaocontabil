import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AppState,
  Client,
  ClientTutorialAccessConfig,
  TutorialItem,
  TutorialModuleDefinition,
  TutorialModuleId,
  UserRole,
} from '../types/apex';
import {
  acknowledgePendingCatalogTutorials,
  getClientContractedTutorialModuleIds,
  getClientEligibleModules,
  getClientEligibleTutorials,
  syncClientTutorialConfigWithCatalog,
  toggleClientSingleTutorial,
  toggleClientTutorialModule,
  TUTORIAL_CATALOG_VERSION,
  TUTORIAL_SCOPE_META,
} from '../utils/tutorialCatalog';
import { isAuditorMaster } from '../utils/teamAccess';
import { TutorialInteractiveModal } from './TutorialInteractiveModal';

interface TutorialAccessManagerPanelProps {
  state: AppState;
  currentUserRole: UserRole;
  actorName: string;
  fixedClientId?: string;
  compact?: boolean;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function TutorialAccessManagerPanel({
  state,
  currentUserRole,
  actorName,
  fixedClientId,
  compact = false,
  onUpdateState,
  onNotify,
}: TutorialAccessManagerPanelProps) {
  const canManage = isAuditorMaster(currentUserRole);
  const clients = state.c || [];
  const [selectedClientId, setSelectedClientId] = useState<string>(
    fixedClientId || clients[0]?.id || '',
  );
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  const [pendingApproveIds, setPendingApproveIds] = useState<Record<string, boolean>>({});
  const [previewTutorial, setPreviewTutorial] = useState<TutorialItem | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'synced'>('idle');

  useEffect(() => {
    if (fixedClientId) {
      setSelectedClientId(fixedClientId);
    } else if (!clients.some((c) => c.id === selectedClientId) && clients[0]) {
      setSelectedClientId(clients[0].id);
    }
  }, [fixedClientId, clients, selectedClientId]);

  const activeClient: Client | null = useMemo(
    () => clients.find((c) => c.id === (fixedClientId || selectedClientId)) || null,
    [clients, fixedClientId, selectedClientId],
  );

  const eligibleModules = useMemo(() => getClientEligibleModules(), []);
  const eligibleTutorials = useMemo(() => getClientEligibleTutorials(), []);

  const contractedSet = useMemo(
    () =>
      activeClient
        ? getClientContractedTutorialModuleIds(activeClient, state.config.padrao)
        : new Set<TutorialModuleId>(),
    [activeClient, state.config.padrao],
  );

  const syncResult = useMemo(() => {
    if (!activeClient) return null;
    return syncClientTutorialConfigWithCatalog(
      activeClient.tutorialAccess,
      activeClient,
      state.config.padrao,
    );
  }, [activeClient, state.config.padrao]);

  const persistTutorialConfig = (
    targetClient: Client,
    nextConfig: ClientTutorialAccessConfig,
    auditSummary: string,
  ) => {
    if (!canManage) {
      onNotify('Somente o Auditor Master pode alterar permissões de tutoriais.', false);
      return;
    }
    setSyncStatus('saving');
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) =>
          c.id === targetClient.id ? { ...c, tutorialAccess: nextConfig } : c,
        ),
      }),
      auditSummary,
    );

    void fetch(`/api/tutorials/policy/${encodeURIComponent(targetClient.id)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'apex-ui',
      },
      body: JSON.stringify({
        clientName: targetClient.nome,
        actorName,
        actorRole: currentUserRole,
        config: nextConfig,
      }),
    })
      .then((res) => {
        setSyncStatus(res.ok ? 'synced' : 'idle');
      })
      .catch(() => {
        setSyncStatus('idle');
      });
  };

  if (!activeClient || !syncResult) {
    return (
      <div className="rounded-2xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-6 text-center text-sm text-[#4A5E7A] dark:text-[#9DB2CE]">
        Cadastre ao menos uma empresa cliente para gerenciar a liberação de tutoriais por módulo.
      </div>
    );
  }

  const { config, pendingNewTutorials } = syncResult;
  const portalBlocked = activeClient.st === 'inativo' || !activeClient.pt?.on;

  const totalLiberatedTutorials = eligibleTutorials.filter(
    (t) => contractedSet.has(t.moduleId) && Boolean(config.enabledTutorials[t.id]),
  ).length;
  const totalContractedTutorials = eligibleTutorials.filter((t) =>
    contractedSet.has(t.moduleId),
  ).length;

  const handleToggleModule = (mod: TutorialModuleDefinition, enabled: boolean) => {
    if (!canManage) return;
    if (!contractedSet.has(mod.id)) {
      onNotify(
        `O módulo "${mod.titulo}" não está habilitado para ${activeClient.nome}. Ative-o primeiro nas Permissões do cliente.`,
        false,
      );
      return;
    }
    const nextConfig = toggleClientTutorialModule(
      activeClient.tutorialAccess,
      mod.id,
      enabled,
      activeClient,
      state.config.padrao,
      actorName,
    );
    persistTutorialConfig(
      activeClient,
      nextConfig,
      `${enabled ? 'Liberou' : 'Bloqueou'} módulo de tutoriais "${mod.titulo}" para ${activeClient.nome}`,
    );
    onNotify(
      `Módulo "${mod.titulo}" ${enabled ? 'liberado' : 'bloqueado'} para ${activeClient.nome}.`,
      true,
    );
  };

  const handleToggleSingleTutorial = (item: TutorialItem, enabled: boolean) => {
    if (!canManage) return;
    if (!contractedSet.has(item.moduleId)) {
      onNotify(
        `Módulo vinculado não habilitado para ${activeClient.nome}. Ative-o nas Permissões do cliente.`,
        false,
      );
      return;
    }
    const nextConfig = toggleClientSingleTutorial(
      activeClient.tutorialAccess,
      item.id,
      enabled,
      activeClient,
      state.config.padrao,
      actorName,
    );
    persistTutorialConfig(
      activeClient,
      nextConfig,
      `${enabled ? 'Liberou' : 'Bloqueou'} tutorial "${item.titulo}" para ${activeClient.nome}`,
    );
  };

  const handleApplyAllContracted = (enableAll: boolean) => {
    if (!canManage) return;
    let working = activeClient.tutorialAccess;
    for (const mod of eligibleModules) {
      if (contractedSet.has(mod.id)) {
        working = toggleClientTutorialModule(
          working,
          mod.id,
          enableAll,
          activeClient,
          state.config.padrao,
          actorName,
        );
      }
    }
    if (!working) return;
    persistTutorialConfig(
      activeClient,
      working,
      `${enableAll ? 'Liberou todos os tutoriais contratados' : 'Bloqueou todos os tutoriais'} para ${activeClient.nome}`,
    );
    onNotify(
      enableAll
        ? `Todos os tutoriais dos módulos contratados foram liberados para ${activeClient.nome}.`
        : `Todos os tutoriais foram bloqueados na Área do Cliente de ${activeClient.nome}.`,
      true,
    );
  };

  const handleConfirmPendingNew = () => {
    if (!canManage) return;
    const approvedIds = Object.entries(pendingApproveIds)
      .filter(([, checked]) => checked)
      .map(([id]) => id);
    const nextConfig = acknowledgePendingCatalogTutorials(
      activeClient.tutorialAccess,
      approvedIds,
      activeClient,
      state.config.padrao,
      actorName,
    );
    persistTutorialConfig(
      activeClient,
      nextConfig,
      `Revisou novos tutoriais do catálogo (${approvedIds.length} liberado(s)) para ${activeClient.nome}`,
    );
    setPendingApproveIds({});
    onNotify(
      `Atualização do catálogo revisada (${approvedIds.length} novo(s) tutorial(is) liberado(s)).`,
      true,
    );
  };

  const groupedByScope: Array<{
    scope: 'area_cliente' | 'compartilhado';
    modules: TutorialModuleDefinition[];
  }> = [
    {
      scope: 'area_cliente',
      modules: eligibleModules.filter((m) => m.scope === 'area_cliente'),
    },
    {
      scope: 'compartilhado',
      modules: eligibleModules.filter((m) => m.scope === 'compartilhado'),
    },
  ];

  return (
    <div data-testid="tutorial-access-manager" className="space-y-4">
      {/* Header & Role Guard */}
      <div className="rounded-2xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" />
              <h3 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                Controle de Tutoriais por Empresa e Módulo
              </h3>
            </div>
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] mt-0.5">
              Defina exatamente quais módulos e tutoriais aparecem na Área do Cliente. Tutoriais
              internos do escritório APEX nunca são exibidos a clientes.
            </p>
          </div>

          <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num">
            Catálogo v{TUTORIAL_CATALOG_VERSION}
            {syncStatus === 'synced' ? ' · Sincronizado no servidor' : ''}
          </div>
        </div>

        {!canManage && (
          <div className="rounded-xl border border-[#EBD6A2] dark:border-[#5D4615] bg-[#FEF9EC] dark:bg-[#231B0B] p-3 text-xs text-[#6B4B08] dark:text-[#F5D67B] flex items-center gap-2">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Somente o <strong>Auditor Master</strong> pode liberar ou bloquear módulos e
              tutoriais para empresas clientes. Visualização em modo somente leitura.
            </span>
          </div>
        )}

        {/* Company selector & quick summary */}
        <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
          {!fixedClientId ? (
            <label className="block min-w-[260px] flex-1 max-w-md text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Empresa cliente
              <div className="relative mt-1">
                <Building2 className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  data-testid="tutorial-manager-client-select"
                  value={activeClient.id}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F6F9FD] dark:bg-[#091529] pl-9 pr-3 py-2 text-sm font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome} {c.st === 'inativo' ? '(Inativo)' : !c.pt?.on ? '(Portal bloqueado)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </label>
          ) : (
            <div className="text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
              Empresa selecionada:{' '}
              <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">{activeClient.nome}</strong>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num mr-2">
              <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                {totalLiberatedTutorials}
              </strong>
              /{totalContractedTutorials} liberado(s)
              <span aria-hidden="true" className="mx-1.5">·</span>
              {contractedSet.size} módulo(s) contratado(s)
            </div>

            {canManage && !portalBlocked && (
              <>
                <button
                  type="button"
                  onClick={() => handleApplyAllContracted(true)}
                  className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F6F9FD] dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#EAF1FA] dark:hover:bg-[#172A47] cursor-pointer whitespace-nowrap"
                >
                  Liberar contratados
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyAllContracted(false)}
                  className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-3 py-1.5 text-xs font-bold text-[#B9382C] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1418] cursor-pointer whitespace-nowrap"
                >
                  Bloquear todos
                </button>
              </>
            )}
          </div>
        </div>

        {portalBlocked && (
          <div className="rounded-xl border border-[#F3C6C2] dark:border-[#5C2323] bg-[#FEF3F2] dark:bg-[#251114] p-3 text-xs text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Esta empresa está com o cadastro inativo ou acesso ao portal bloqueado. Nenhum
              tutorial será exibido ao cliente enquanto o acesso estiver suspenso.
            </span>
          </div>
        )}
      </div>

      {/* Pending new tutorials alert (Automatic Catalog Update — never auto-released) */}
      {pendingNewTutorials.length > 0 && (
        <div
          data-testid="tutorial-pending-updates-banner"
          className="rounded-2xl border border-[#EBD6A2] dark:border-[#5D4615] bg-[#FEF9EC] dark:bg-[#231B0B] p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <Sparkles className="h-4 w-4 text-[#9A5B04] dark:text-[#F5D67B] shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-extrabold text-[#6B4B08] dark:text-[#F5D67B]">
                  {pendingNewTutorials.length} novo(s) tutorial(is) aguardando autorização do Auditor Master
                </div>
                <p className="text-xs text-[#7A5810] dark:text-[#E5C97B] mt-0.5">
                  As permissões anteriores foram preservadas. Marque somente os novos tutoriais que
                  deseja liberar para {activeClient.nome}.
                </p>
              </div>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={handleConfirmPendingNew}
                className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#0B1424] px-3 py-1.5 text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                Aplicar revisão
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {pendingNewTutorials.map((item) => {
              const isContracted = contractedSet.has(item.moduleId);
              return (
                <label
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E6CE90] dark:border-[#4F3B12] bg-white/80 dark:bg-[#171207] px-3 py-2 text-xs cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      disabled={!canManage || !isContracted}
                      checked={Boolean(pendingApproveIds[item.id])}
                      onChange={(e) =>
                        setPendingApproveIds((prev) => ({
                          ...prev,
                          [item.id]: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 accent-[#0B1F40]"
                    />
                    <span className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                      {item.titulo}
                    </span>
                  </span>
                  <span className="text-[11px] text-[#6B4B08] dark:text-[#F5D67B] whitespace-nowrap">
                    {isContracted ? 'Novo' : 'Módulo não contratado'}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Module-by-module governance matrix */}
      <div className="space-y-4">
        {groupedByScope.map(({ scope, modules }) => (
          <section
            key={scope}
            className="rounded-2xl border border-[#DCE5F2] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[#E3EAF4] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529]">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0A1D3B] dark:text-[#F1F5FB]">
                {TUTORIAL_SCOPE_META[scope].titulo}
              </h4>
              {!compact && (
                <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] mt-0.5">
                  {TUTORIAL_SCOPE_META[scope].descricao}
                </p>
              )}
            </div>

            <div className="divide-y divide-[#E6EDF7] dark:divide-[#1B3050]">
              {modules.map((mod) => {
                const modTutorials = eligibleTutorials.filter((t) => t.moduleId === mod.id);
                const isContracted = contractedSet.has(mod.id);
                const enabledCount = modTutorials.filter(
                  (t) => isContracted && Boolean(config.enabledTutorials[t.id]),
                ).length;
                const moduleEnabled = isContracted && enabledCount > 0;
                const isExpanded = Boolean(expandedModules[mod.id]);

                return (
                  <div key={mod.id} data-testid={`tutorial-module-row-${mod.id}`}>
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))
                        }
                        className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="mt-0.5 text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                            {mod.titulo}
                          </div>
                          <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                            {isContracted ? (
                              <span className="text-[#0E7A54] dark:text-[#34D399] font-semibold">
                                Módulo contratado e ativo
                              </span>
                            ) : (
                              <span className="text-[#9A5B04] dark:text-[#F5D67B] font-semibold">
                                Bloqueado no cadastro do cliente
                              </span>
                            )}
                            <span aria-hidden="true" className="mx-1.5">·</span>
                            <span className="font-mono-num">
                              {enabledCount}/{modTutorials.length} tutorial(is) liberado(s)
                            </span>
                          </div>
                        </div>
                      </button>

                      <label
                        className={`inline-flex items-center gap-2 text-xs font-bold whitespace-nowrap ${
                          canManage && isContracted
                            ? 'cursor-pointer text-[#0A1D3B] dark:text-[#F1F5FB]'
                            : 'opacity-50 cursor-not-allowed text-[#64748B]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          data-testid={`tutorial-module-toggle-${mod.id}`}
                          disabled={!canManage || !isContracted}
                          checked={moduleEnabled}
                          onChange={(e) => handleToggleModule(mod, e.target.checked)}
                          className="h-4 w-4 accent-[#0B1F40]"
                        />
                        <span>Liberar módulo</span>
                      </label>
                    </div>

                    {isExpanded && (
                      <div className="px-4 pb-3 pl-10 space-y-2">
                        {!isContracted && (
                          <div className="text-[11px] text-[#9A5B04] dark:text-[#F5D67B]">
                            Ative este módulo nas Permissões de {activeClient.nome} para poder
                            liberar os tutoriais abaixo na Área do Cliente.
                          </div>
                        )}
                        {modTutorials.map((tut) => {
                          const isTutEnabled =
                            isContracted && Boolean(config.enabledTutorials[tut.id]);
                          return (
                            <div
                              key={tut.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6EDF7] dark:border-[#1B3050] bg-[#F8FAFD] dark:bg-[#091529] px-3 py-2"
                            >
                              <label
                                className={`flex items-start gap-2.5 min-w-0 flex-1 ${
                                  canManage && isContracted
                                    ? 'cursor-pointer'
                                    : 'opacity-60 cursor-not-allowed'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  data-testid={`tutorial-item-toggle-${tut.id}`}
                                  disabled={!canManage || !isContracted}
                                  checked={isTutEnabled}
                                  onChange={(e) =>
                                    handleToggleSingleTutorial(tut, e.target.checked)
                                  }
                                  className="h-4 w-4 mt-0.5 accent-[#0B1F40]"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                                    {tut.titulo}
                                  </div>
                                  <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                                    {tut.duracaoEstimada}
                                    <span aria-hidden="true" className="mx-1.5">·</span>
                                    {tut.passos.length} passos com áudio e demonstração visual
                                  </div>
                                </div>
                              </label>

                              <button
                                type="button"
                                onClick={() => setPreviewTutorial(tut)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5F2] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#EEF3FA] dark:hover:bg-[#162742] cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="h-3 w-3" />
                                <span>Prévia</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {/* Footer note */}
      <div className="flex items-center gap-2 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
        <CheckCircle2 className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399] shrink-0" />
        <span>
          As permissões de tutoriais são salvas individualmente por empresa e validadas também no
          servidor.
        </span>
      </div>

      <TutorialInteractiveModal
        open={Boolean(previewTutorial)}
        tutorial={previewTutorial}
        moduleDef={
          previewTutorial
            ? eligibleModules.find((m) => m.id === previewTutorial.moduleId) || null
            : null
        }
        contextLabel={`Prévia para ${activeClient.nome}`}
        onClose={() => setPreviewTutorial(null)}
      />
    </div>
  );
}
