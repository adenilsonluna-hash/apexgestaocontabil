import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmBroadcastAudienceType,
  CrmContactDispatchRecord,
  CrmContactSource,
  CrmPipelineStage,
} from '../../types/crmApex';
import {
  IMPORTED_SOURCE_LABELS,
  filterBroadcastPickerContacts,
  filterImportedContacts,
  getContactDispatchRecord,
  isImportedContactSource,
  parseQuickImportedBroadcastContacts,
  type BroadcastContactDispatchFilter,
} from '../../utils/crmBroadcastDispatch';
import { hasContactReceivedOutboundMessage } from '../../utils/crmMessageButtons';
import { mergeContactsWithSync } from '../../utils/crmContactsSync';

interface CrmBroadcastContactPickerProps {
  crmState: CrmApexState;
  orderedStages: CrmPipelineStage[];
  dispatchedRegistry: Record<string, CrmContactDispatchRecord>;
  neverMessagedCount: number;
  audienceType: CrmBroadcastAudienceType;
  targetContactIds: string[];
  targetStageId: string;
  importedSourceFilter: 'todos_importados' | CrmContactSource;
  allowResendToDispatched: boolean;
  eligibleCount: number;
  skippedCount: number;
  onChangeAudienceType: (next: CrmBroadcastAudienceType) => void;
  onChangeTargetContactIds: (next: string[]) => void;
  onChangeTargetStageId: (next: string) => void;
  onChangeImportedSourceFilter: (next: 'todos_importados' | CrmContactSource) => void;
  onToggleAllowResend: (next: boolean) => void;
  onClearDispatchedMark: (phone: string, contactName: string) => void;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const AUDIENCE_TABS: Array<{
  id: 'lista_importada' | 'todos_contatos' | 'nunca_enviei' | 'etapa_kanban';
  label: string;
}> = [
  { id: 'lista_importada', label: 'Importados' },
  { id: 'todos_contatos', label: 'Todos' },
  { id: 'nunca_enviei', label: 'Nunca enviei' },
  { id: 'etapa_kanban', label: 'Funil' },
];

const DISPATCH_STATUS_TABS: Array<{ id: BroadcastContactDispatchFilter; label: string }> = [
  { id: 'todos', label: 'Todos' },
  { id: 'novos', label: 'Novos' },
  { id: 'disparados', label: 'Já disparados' },
];

export const CrmBroadcastContactPicker: React.FC<CrmBroadcastContactPickerProps> = ({
  crmState,
  orderedStages,
  dispatchedRegistry,
  neverMessagedCount,
  audienceType,
  targetContactIds,
  targetStageId,
  importedSourceFilter,
  allowResendToDispatched,
  eligibleCount,
  skippedCount,
  onChangeAudienceType,
  onChangeTargetContactIds,
  onChangeTargetStageId,
  onChangeImportedSourceFilter,
  onToggleAllowResend,
  onClearDispatchedMark,
  onUpdateCrmState,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [dispatchStatusFilter, setDispatchStatusFilter] =
    useState<BroadcastContactDispatchFilter>('todos');
  const [activeListTab, setActiveListTab] = useState<
    'lista_importada' | 'todos_contatos' | 'nunca_enviei' | 'etapa_kanban'
  >(() =>
    audienceType === 'lista_importada' ||
    audienceType === 'nunca_enviei' ||
    audienceType === 'etapa_kanban'
      ? audienceType
      : 'todos_contatos',
  );
  const [importOpen, setImportOpen] = useState(false);
  const [importRaw, setImportRaw] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const importedContactsAll = useMemo(
    () => filterImportedContacts(crmState.contacts, 'todos_importados'),
    [crmState.contacts],
  );

  const neverMessagedIds = useMemo(() => {
    const set = new Set<string>();
    for (const ct of crmState.contacts) {
      if (!ct.optedOut && !hasContactReceivedOutboundMessage(ct.id, crmState.conversations)) {
        set.add(ct.id);
      }
    }
    return set;
  }, [crmState.contacts, crmState.conversations]);

  const effectiveTab =
    audienceType === 'contatos_selecionados'
      ? activeListTab
      : audienceType === 'lista_importada' ||
          audienceType === 'nunca_enviei' ||
          audienceType === 'etapa_kanban' ||
          audienceType === 'todos_contatos'
        ? audienceType
        : activeListTab;

  const visibleContacts = useMemo(
    () =>
      filterBroadcastPickerContacts({
        contacts: crmState.contacts,
        deals: crmState.deals,
        neverMessagedContactIds: neverMessagedIds,
        dispatchedRegistry,
        scope: effectiveTab,
        importedSourceFilter,
        targetStageId,
        dispatchStatusFilter,
        search,
      }),
    [
      crmState.contacts,
      crmState.deals,
      neverMessagedIds,
      dispatchedRegistry,
      effectiveTab,
      importedSourceFilter,
      targetStageId,
      dispatchStatusFilter,
      search,
    ],
  );

  const selectedIdSet = useMemo(() => {
    if (audienceType === 'contatos_selecionados') {
      return new Set(targetContactIds);
    }
    if (audienceType === 'lista_importada') {
      return targetContactIds.length > 0
        ? new Set(targetContactIds)
        : new Set(
            filterImportedContacts(crmState.contacts, importedSourceFilter).map((c) => c.id),
          );
    }
    if (audienceType === 'nunca_enviei') {
      return neverMessagedIds;
    }
    if (audienceType === 'etapa_kanban') {
      return new Set(
        crmState.deals
          .filter((d) => !targetStageId || d.stageId === targetStageId)
          .map((d) => d.contactId),
      );
    }
    return new Set(crmState.contacts.map((c) => c.id));
  }, [
    audienceType,
    targetContactIds,
    crmState.contacts,
    crmState.deals,
    importedSourceFilter,
    neverMessagedIds,
    targetStageId,
  ]);

  const toggleContact = (id: string) => {
    const next = new Set(selectedIdSet);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    const nextList = Array.from(next);
    if (audienceType === 'lista_importada' && nextList.length > 0) {
      onChangeTargetContactIds(nextList);
    } else {
      onChangeAudienceType('contatos_selecionados');
      onChangeTargetContactIds(nextList);
    }
  };

  const selectSubset = (mode: 'new_only' | 'all' | 'clear') => {
    if (mode === 'clear') {
      onChangeAudienceType('contatos_selecionados');
      onChangeTargetContactIds([]);
      return;
    }
    const ids = visibleContacts
      .filter((ct) =>
        mode === 'new_only' ? !getContactDispatchRecord(ct.phone, dispatchedRegistry) : true,
      )
      .map((ct) => ct.id);
    if (ids.length === 0) {
      onChangeAudienceType('contatos_selecionados');
      onChangeTargetContactIds([]);
      return;
    }
    if (effectiveTab === 'lista_importada') {
      onChangeAudienceType('lista_importada');
      onChangeTargetContactIds(ids);
    } else {
      onChangeAudienceType('contatos_selecionados');
      onChangeTargetContactIds(ids);
    }
  };

  const handleSelectAudienceTab = (
    tabId: 'lista_importada' | 'todos_contatos' | 'nunca_enviei' | 'etapa_kanban',
  ) => {
    setActiveListTab(tabId);
    onChangeAudienceType(tabId);
    if (tabId === 'lista_importada') {
      onChangeTargetContactIds(
        filterImportedContacts(crmState.contacts, importedSourceFilter).map((c) => c.id),
      );
    }
  };

  const handleApplyQuickImport = () => {
    const parsed = parseQuickImportedBroadcastContacts(importRaw);
    if (parsed.length === 0) {
      onNotify(
        'Nenhum número válido encontrado. Informe "Nome, (11) 99999-8888" (um por linha).',
        false,
      );
      return;
    }

    let mergedIds: string[] = [];
    let addedCount = 0;
    onUpdateCrmState((prev) => {
      const merged = mergeContactsWithSync(
        prev.contacts,
        parsed.map((p) => ({
          name: p.name,
          phone: p.phone,
          company: p.company,
          notes: p.notes,
          source: 'csv' as const,
        })),
        { defaultSource: 'csv' },
      );
      addedCount = merged.addedCount;
      const importedPhones = new Set(parsed.map((p) => p.phone));
      mergedIds = merged.contacts
        .filter((ct) => importedPhones.has(ct.phone))
        .map((ct) => ct.id);
      return {
        ...prev,
        contacts: merged.contacts,
      };
    });

    setActiveListTab('lista_importada');
    onChangeAudienceType('lista_importada');
    onChangeImportedSourceFilter('todos_importados');
    onChangeTargetContactIds(Array.from(new Set([...selectedIdSet, ...mergedIds])));
    setImportRaw('');
    setImportOpen(false);
    onNotify(
      `${parsed.length} contato(s) importado(s) (${addedCount} novo(s)) e prontos para disparo.`,
    );
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (text.trim()) {
        setImportRaw(text);
        setImportOpen(true);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <section
      className="flex flex-col h-full bg-white dark:bg-[#0F172A]"
      data-testid="bcast-contact-picker"
    >
      {/* Pane Header: Title + Unboxed Count + Minimal Import Actions */}
      <div className="px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800/80 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2 min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white whitespace-nowrap">
              Contatos
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono-num tabular-nums truncate">
              · {eligibleCount} elegível(is)
              {skippedCount > 0 ? ` · ${skippedCount} pulado(s)` : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-teal-500 transition cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              data-testid="bcast-quick-import-toggle"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:border-teal-500 transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Colar lista</span>
            </button>
          </div>
        </div>

        {/* Always-Visible Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar contato por nome, empresa ou telefone..."
            aria-label="Buscar contato por nome, empresa ou telefone"
            data-testid="bcast-contact-search"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#0B1120] pl-9 pr-8 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:bg-white dark:focus:bg-[#0B1120] focus:outline-none transition"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Limpar busca de contatos"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Collapsible Quick Paste Importer */}
        {importOpen && (
          <div
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-2"
            data-testid="bcast-quick-import-drawer"
          >
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Cole contatos (Nome, Telefone, Empresa — um por linha)
              <textarea
                rows={3}
                value={importRaw}
                onChange={(e) => setImportRaw(e.target.value)}
                data-testid="bcast-quick-import-textarea"
                placeholder={
                  'João Mendes, (11) 98888-1122, Mendes Tech\nPatrícia Costa, (21) 97777-3344, Costa Consultoria'
                }
                className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
            </label>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-lg px-3 py-1 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleApplyQuickImport}
                data-testid="bcast-quick-import-apply"
                className="apex-btn-primary rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer"
              >
                Adicionar à lista
              </button>
            </div>
          </div>
        )}

        {/* Audience Filter Tabs + Optional Contextual Sub-Select */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-slate-100 dark:bg-[#0B1120] p-0.5 border border-slate-200/80 dark:border-slate-800"
            role="tablist"
            aria-label="Filtrar público de contatos"
          >
            {AUDIENCE_TABS.map((tab) => {
              const active = effectiveTab === tab.id;
              const countHint =
                tab.id === 'lista_importada'
                  ? importedContactsAll.length
                  : tab.id === 'nunca_enviei'
                    ? neverMessagedCount
                    : tab.id === 'todos_contatos'
                      ? crmState.contacts.length
                      : null;

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`bcast-aud-${tab.id}`}
                  onClick={() => handleSelectAudienceTab(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-teal-500/20 text-slate-900 dark:text-teal-200 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                  {countHint !== null && (
                    <span className="ml-1 font-mono-num text-[11px] opacity-70">
                      ({countHint})
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {effectiveTab === 'lista_importada' && (
            <select
              value={importedSourceFilter}
              onChange={(e) => {
                const nextFilter = e.target.value as 'todos_importados' | CrmContactSource;
                onChangeImportedSourceFilter(nextFilter);
                onChangeAudienceType('lista_importada');
                onChangeTargetContactIds(
                  filterImportedContacts(crmState.contacts, nextFilter).map((c) => c.id),
                );
              }}
              aria-label="Filtrar origem da lista importada"
              data-testid="bcast-import-src-select"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
            >
              <option value="todos_importados">Todas origens</option>
              <option value="csv">Planilha / CSV</option>
              <option value="google">Google Contatos</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="vcard">vCard (.vcf)</option>
            </select>
          )}

          {effectiveTab === 'etapa_kanban' && (
            <select
              value={targetStageId}
              onChange={(e) => {
                onChangeTargetStageId(e.target.value);
                onChangeAudienceType('etapa_kanban');
              }}
              aria-label="Selecionar etapa do funil"
              data-testid="bcast-stage-select"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
            >
              {orderedStages.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Status Sub-Filter + Bulk Selection Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="inline-flex items-center gap-1" role="group" aria-label="Filtrar por status de disparo">
            {DISPATCH_STATUS_TABS.map((item) => {
              const active = dispatchStatusFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setDispatchStatusFilter(item.id)}
                  data-testid={`bcast-status-filter-${item.id}`}
                  aria-pressed={active}
                  className={`rounded-md px-2 py-0.5 font-semibold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-slate-200 dark:text-slate-950'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 font-semibold">
            <button
              type="button"
              onClick={() => selectSubset('new_only')}
              data-testid="bcast-select-new-only"
              className="text-teal-700 dark:text-teal-300 hover:underline cursor-pointer whitespace-nowrap"
            >
              Só novos
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => selectSubset('all')}
              data-testid="bcast-select-all-visible"
              className="text-slate-700 dark:text-slate-300 hover:underline cursor-pointer whitespace-nowrap"
            >
              Todos
            </button>
            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={() => selectSubset('clear')}
              data-testid="bcast-select-clear"
              className="text-slate-500 dark:text-slate-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              Limpar
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Contact Directory */}
      <div
        className="flex-1 min-h-[300px] max-h-[460px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80"
        data-testid="bcast-contact-list"
      >
        {visibleContacts.length === 0 ? (
          <div className="px-5 py-12 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <p className="font-semibold text-slate-700 dark:text-slate-300">
              Nenhum contato encontrado neste filtro
            </p>
            <p>
              Ajuste a busca, mude o filtro acima ou clique em &quot;Colar lista&quot; para adicionar números.
            </p>
          </div>
        ) : (
          visibleContacts.map((ct) => {
            const checked = selectedIdSet.has(ct.id);
            const dispatchRec = getContactDispatchRecord(ct.phone, dispatchedRegistry);
            const isDispatched = Boolean(dispatchRec);

            return (
              <div
                key={ct.id}
                data-testid={`bcast-picker-row-${ct.id}`}
                data-dispatched={isDispatched ? 'true' : 'false'}
                className={`flex items-center justify-between gap-3 px-5 py-2.5 transition-colors ${
                  isDispatched
                    ? 'bg-emerald-50/70 dark:bg-emerald-500/10'
                    : checked
                      ? 'bg-slate-50/85 dark:bg-slate-800/35'
                      : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/25'
                }`}
              >
                <label className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleContact(ct.id)}
                    data-testid={`bcast-picker-check-${ct.id}`}
                    className="accent-teal-600 h-3.5 w-3.5 shrink-0"
                  />

                  <div
                    className={`h-7 w-7 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                      isDispatched
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'bg-slate-200/90 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {isDispatched ? (
                      <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                    ) : (
                      ct.avatarInitials || 'CT'
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span
                        className={`font-semibold truncate ${
                          isDispatched
                            ? 'text-emerald-950 dark:text-emerald-100'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {ct.name}
                      </span>
                      {isDispatched ? (
                        <span
                          data-testid={`bcast-contact-dispatched-badge-${ct.id}`}
                          className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0"
                        >
                          · Já disparado ({dispatchRec!.dispatchCount}×)
                          {!allowResendToDispatched ? ' · Pulado' : ' · Reenvio'}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                          ·{' '}
                          {isImportedContactSource(ct.source)
                            ? IMPORTED_SOURCE_LABELS[ct.source || 'csv']
                            : 'Novo'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono-num">
                      {ct.phone || 'Sem telefone'}
                      {ct.company ? ` · ${ct.company}` : ''}
                    </div>
                  </div>
                </label>

                {isDispatched && (
                  <button
                    type="button"
                    onClick={() => onClearDispatchedMark(ct.phone, ct.name)}
                    data-testid={`bcast-clear-dispatched-${ct.id}`}
                    title={`Remover marca de disparo para ${ct.name}`}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-500/20 transition cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Desmarcar</span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Clean Footer Strip: 1-Click Resend Policy */}
      <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0B1120]/60 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          Para contatos já disparados:
        </span>

        <div
          className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-0.5"
          data-testid="bcast-resend-policy"
        >
          <button
            type="button"
            onClick={() => onToggleAllowResend(false)}
            data-testid="bcast-resend-skip"
            aria-pressed={!allowResendToDispatched}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
              !allowResendToDispatched
                ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ShieldCheck className="h-3 w-3 shrink-0" />
            <span>Pular</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleAllowResend(true)}
            data-testid="bcast-resend-allow"
            aria-pressed={allowResendToDispatched}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
              allowResendToDispatched
                ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <RefreshCw className="h-3 w-3 shrink-0" />
            <span>Disparar novamente</span>
          </button>
        </div>
      </div>
    </section>
  );
};
