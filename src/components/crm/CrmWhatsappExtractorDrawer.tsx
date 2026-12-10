import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  QrCode,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { Client } from '../../types/apex';
import type { CrmApexState } from '../../types/crmApex';
import { normalizeWhatsappPhone } from '../../utils/crmApexEngine';
import {
  ImportedContactCandidate,
  mergeContactsWithSync,
} from '../../utils/crmContactsSync';
import {
  buildContactsCsvExport,
  buildContactsTxtExport,
  buildContactsXlsxUint8Array,
  buildRegisteredClientPhoneKeys,
  createDemoWhatsappGroups,
  deduplicateExtractedContacts,
  ExtractedWhatsappContact,
  parseManualGroupNumbers,
  WhatsappExtractorGroup,
} from '../../utils/crmWhatsappExtractor';
import type { WhatsappBridgeClientSnapshot } from './CrmWhatsappConnectView';

interface CrmWhatsappExtractorDrawerProps {
  crmState: CrmApexState;
  erpClients?: Client[];
  whatsappBridge: WhatsappBridgeClientSnapshot;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onSyncWhatsappContacts: () => Promise<
    Array<{ phoneDigits: string; formattedPhone: string; name: string; jid: string }>
  >;
  onOpenWhatsappConnect: () => void;
  onClose: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const CrmWhatsappExtractorDrawer: React.FC<CrmWhatsappExtractorDrawerProps> = ({
  crmState,
  erpClients = [],
  whatsappBridge,
  onUpdateCrmState,
  onSyncWhatsappContacts,
  onOpenWhatsappConnect,
  onClose,
  onNotify,
}) => {
  const whatsappConnected = whatsappBridge.status === 'connected';
  const [activeTab, setActiveTab] = useState<'grupos' | 'todos'>('grupos');

  // Groups state
  const [groups, setGroups] = useState<WhatsappExtractorGroup[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [isUsingDemoGroups, setIsUsingDemoGroups] = useState(false);
  const [showManualPaste, setShowManualPaste] = useState(false);
  const [manualPasteText, setManualPasteText] = useState('');

  // All contacts state
  const [liveWaContacts, setLiveWaContacts] = useState<ExtractedWhatsappContact[]>([]);
  const [allContactsLoading, setAllContactsLoading] = useState(false);
  const [includeCrmContacts, setIncludeCrmContacts] = useState(true);

  // Filters & export options
  const [removeDuplicates, setRemoveDuplicates] = useState(true);
  const [onlyUnregistered, setOnlyUnregistered] = useState(false);
  const [adminFilter, setAdminFilter] = useState<'all' | 'exclude_admins' | 'only_admins'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [txtFormat, setTxtFormat] = useState<'name_and_phone' | 'phones_only'>('name_and_phone');

  const registeredPhoneKeys = useMemo(
    () => buildRegisteredClientPhoneKeys(crmState.contacts, erpClients),
    [crmState.contacts, erpClients],
  );

  const loadGroups = useCallback(
    async (allowDemoFallback = true) => {
      setGroupsLoading(true);
      try {
        const res = await fetch('/api/crm-apex/whatsapp/groups', {
          headers: { 'X-Requested-With': 'apex-ui' },
        });
        const data = await res.json();
        if (res.ok && Array.isArray(data?.groups) && data.groups.length > 0) {
          const liveGroups: WhatsappExtractorGroup[] = data.groups;
          setGroups(liveGroups);
          setSelectedGroupIds(liveGroups.map((g) => g.id));
          setIsUsingDemoGroups(false);
          return;
        }
      } catch {
        // Fallback below if requested
      } finally {
        setGroupsLoading(false);
      }

      if (allowDemoFallback) {
        const demo = createDemoWhatsappGroups();
        setGroups(demo);
        setSelectedGroupIds(demo.map((g) => g.id));
        setIsUsingDemoGroups(true);
      }
    },
    [],
  );

  const loadAllWhatsappContacts = useCallback(async () => {
    if (!whatsappConnected) return;
    setAllContactsLoading(true);
    try {
      const fetched = await onSyncWhatsappContacts();
      const mapped: ExtractedWhatsappContact[] = fetched.map((c, idx) => ({
        id: `wa-live-${c.phoneDigits}-${idx}`,
        name: c.name || c.formattedPhone,
        phoneDigits: c.phoneDigits,
        formattedPhone: c.formattedPhone || c.phoneDigits,
        source: 'contato_whatsapp',
        jid: c.jid,
      }));
      setLiveWaContacts(mapped);
    } finally {
      setAllContactsLoading(false);
    }
  }, [whatsappConnected, onSyncWhatsappContacts]);

  useEffect(() => {
    void loadGroups(true);
  }, [loadGroups]);

  useEffect(() => {
    if (activeTab === 'todos' && whatsappConnected && liveWaContacts.length === 0) {
      void loadAllWhatsappContacts();
    }
  }, [activeTab, whatsappConnected, liveWaContacts.length, loadAllWhatsappContacts]);

  const rawExtractedContacts = useMemo<ExtractedWhatsappContact[]>(() => {
    if (activeTab === 'grupos') {
      const fromSelectedGroups: ExtractedWhatsappContact[] = groups
        .filter((g) => selectedGroupIds.includes(g.id))
        .flatMap((g) =>
          g.participants.map((p, idx) => ({
            id: `${g.id}-${p.phoneDigits}-${idx}`,
            name: p.name || p.formattedPhone,
            phoneDigits: p.phoneDigits,
            formattedPhone: p.formattedPhone,
            source: 'grupo_whatsapp' as const,
            groupId: g.id,
            groupName: g.subject,
            isAdmin: p.isAdmin,
            jid: p.jid,
          })),
        );

      const fromManual = manualPasteText.trim()
        ? parseManualGroupNumbers(manualPasteText, 'Lista Manual de Grupo')
        : [];

      return [...fromSelectedGroups, ...fromManual];
    }

    // Tab: Todos os Contatos (Live WhatsApp + CRM contacts)
    const fromCrm: ExtractedWhatsappContact[] = crmState.contacts
      .filter((c) => includeCrmContacts || c.source === 'whatsapp' || Boolean(c.whatsappJid))
      .map((c) => {
        const norm = normalizeWhatsappPhone(c.phone);
        return {
          id: `crm-${c.id}`,
          name: c.name,
          phoneDigits: norm.digits,
          formattedPhone: norm.formatted || c.phone,
          source:
            c.source === 'whatsapp' || c.whatsappJid ? 'contato_whatsapp' : 'crm',
          jid: c.whatsappJid,
        };
      });

    return [...liveWaContacts, ...fromCrm];
  }, [
    activeTab,
    groups,
    selectedGroupIds,
    manualPasteText,
    liveWaContacts,
    crmState.contacts,
    includeCrmContacts,
  ]);

  const {
    contacts: extractedContacts,
    duplicatesRemoved,
    registeredSkipped,
  } = useMemo(
    () =>
      deduplicateExtractedContacts(rawExtractedContacts, {
        removeDuplicates,
        adminFilter: activeTab === 'grupos' ? adminFilter : 'all',
        searchQuery,
        onlyUnregistered: activeTab === 'grupos' ? onlyUnregistered : false,
        registeredPhoneKeys,
      }),
    [
      rawExtractedContacts,
      removeDuplicates,
      activeTab,
      adminFilter,
      searchQuery,
      onlyUnregistered,
      registeredPhoneKeys,
    ],
  );

  const toggleGroupSelection = (groupId: string) => {
    setSelectedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId],
    );
  };

  const triggerDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const dateTag = new Date().toISOString().slice(0, 10);
  const scopeTag = activeTab === 'grupos' ? 'grupos-whatsapp' : 'todos-contatos-whatsapp';

  const handleExportTxt = () => {
    if (extractedContacts.length === 0) {
      onNotify('Nenhum contato selecionado para exportar em TXT.', false);
      return;
    }
    const content = buildContactsTxtExport(extractedContacts, txtFormat);
    triggerDownload(
      new Blob([content], { type: 'text/plain;charset=utf-8' }),
      `${scopeTag}-${dateTag}.txt`,
    );
    onNotify(`${extractedContacts.length} contato(s) exportado(s) em TXT.`, true);
  };

  const handleExportCsv = () => {
    if (extractedContacts.length === 0) {
      onNotify('Nenhum contato selecionado para exportar em CSV.', false);
      return;
    }
    const content = buildContactsCsvExport(extractedContacts);
    triggerDownload(
      new Blob([content], { type: 'text/csv;charset=utf-8' }),
      `${scopeTag}-${dateTag}.csv`,
    );
    onNotify(`${extractedContacts.length} contato(s) exportado(s) em CSV.`, true);
  };

  const handleExportXlsx = () => {
    if (extractedContacts.length === 0) {
      onNotify('Nenhum contato selecionado para exportar em XLSX.', false);
      return;
    }
    const bytes = buildContactsXlsxUint8Array(
      extractedContacts,
      activeTab === 'grupos' ? 'Grupos WhatsApp' : 'Contatos WhatsApp',
    );
    const arrayBuffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    triggerDownload(
      new Blob([arrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${scopeTag}-${dateTag}.xlsx`,
    );
    onNotify(`${extractedContacts.length} contato(s) exportado(s) em planilha Excel (.XLSX).`, true);
  };

  const handleSaveToCrm = () => {
    if (extractedContacts.length === 0) {
      onNotify('Nenhum contato selecionado para salvar no CRM.', false);
      return;
    }
    const candidates: ImportedContactCandidate[] = extractedContacts.map((c) => ({
      name: c.name,
      company: c.groupName ? `Grupo: ${c.groupName}` : '',
      phone: c.formattedPhone || c.phoneDigits,
      email: '',
      notes: c.groupName ? `Extraído do grupo WhatsApp "${c.groupName}"` : 'Extraído do WhatsApp',
      source: 'whatsapp',
      whatsappJid: c.jid,
    }));

    let added = 0;
    let updated = 0;
    onUpdateCrmState((prev) => {
      const merged = mergeContactsWithSync(prev.contacts, candidates, {
        defaultSource: 'whatsapp',
      });
      added = merged.addedCount;
      updated = merged.updatedCount;
      return {
        ...prev,
        contacts: merged.contacts,
      };
    });

    onNotify(
      `Extração salva no CRM: ${added} novo(s) contato(s) adicionado(s) e ${updated} atualizado(s).`,
      true,
    );
  };

  return (
    <section
      className="rounded-2xl border border-teal-300 dark:border-teal-500/50 bg-slate-50 dark:bg-[#0E1729] p-4 sm:p-5 space-y-4"
      data-testid="crm-wa-extractor-drawer"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <h3 className="font-extrabold text-slate-900 dark:text-slate-100">
              Extrator de Contatos do WhatsApp (Grupos & Agenda)
            </h3>
            <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
              ·
            </span>
            <span
              className="font-mono-num tabular-nums text-xs font-bold text-teal-700 dark:text-teal-300"
              data-testid="wa-extract-count-summary"
            >
              {extractedContacts.length} contato(s) pronto(s)
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Extraia participantes dos grupos em que você participa ou todos os contatos do WhatsApp e exporte em TXT, CSV ou XLSX
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800"
            role="tablist"
            aria-label="Origem da extração do WhatsApp"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'grupos'}
              onClick={() => setActiveTab('grupos')}
              data-testid="wa-extract-tab-grupos"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'grupos'
                  ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#ECFDF5]'
              }`}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Grupos que Participo ({groups.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'todos'}
              onClick={() => setActiveTab('todos')}
              data-testid="wa-extract-tab-todos"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeTab === 'todos'
                  ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#ECFDF5]'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Todos os Contatos</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar extrator de contatos do WhatsApp"
            data-testid="wa-extract-close-btn"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:text-white transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Tab 1: Groups Selection */}
      {activeTab === 'grupos' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="text-slate-600 dark:text-slate-300">
              {isUsingDemoGroups ? (
                <span>
                  Exibindo <strong className="text-slate-900 dark:text-slate-100">grupos de demonstração</strong>{' '}
                  (conecte o WhatsApp via QR Code para listar seus grupos reais automaticamente).
                </span>
              ) : (
                <span>
                  <strong className="text-teal-700 dark:text-teal-300">{groups.length} grupo(s)</strong> carregados da
                  sessão conectada do WhatsApp.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!whatsappConnected && (
                <button
                  type="button"
                  onClick={onOpenWhatsappConnect}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#ECFDF5] transition cursor-pointer"
                >
                  <QrCode className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Conectar WhatsApp Real</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadGroups(true)}
                disabled={groupsLoading}
                data-testid="wa-extract-refresh-groups"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer disabled:opacity-60"
              >
                {groupsLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 dark:text-teal-400" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                )}
                <span>Recarregar Grupos</span>
              </button>
              <button
                type="button"
                onClick={() => setShowManualPaste((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>{showManualPaste ? 'Ocultar Colagem' : 'Colar Lista Manual'}</span>
              </button>
            </div>
          </div>

          {/* Group Selector Grid */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-slate-800 dark:text-slate-100">
                Selecione os grupos para extrair ({selectedGroupIds.length} de {groups.length})
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedGroupIds(groups.map((g) => g.id))}
                  className="font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                >
                  Selecionar todos
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedGroupIds([])}
                  className="font-semibold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                >
                  Limpar seleção
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {groups.map((grp) => {
                const checked = selectedGroupIds.includes(grp.id);
                return (
                  <label
                    key={grp.id}
                    data-testid={`wa-extract-group-${grp.id}`}
                    className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 cursor-pointer transition ${
                      checked
                        ? 'border-[#10B981]/60 bg-teal-50/80 dark:bg-[#0D282C]/60'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] hover:border-[#245355]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleGroupSelection(grp.id)}
                      className="mt-0.5 accent-[#10B981] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {grp.subject}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
                        {grp.participants.length} participante(s)
                        {grp.isDemo ? ' · Demonstração' : ''}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {showManualPaste && (
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Colar participantes adicionais (um por linha — ex: João Silva - (11) 99999-1111)
              <textarea
                rows={3}
                value={manualPasteText}
                onChange={(e) => setManualPasteText(e.target.value)}
                placeholder={'João Silva - (11) 99123-4567\n+55 21 99876-5432'}
                className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-2.5 font-mono-num text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>
          )}
        </div>
      )}

      {/* Tab 2: All Contacts Controls */}
      {activeTab === 'todos' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-bold text-slate-900 dark:text-slate-100">
              Base completa de contatos do WhatsApp ({extractedContacts.length} prontos)
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              {whatsappConnected
                ? `Sessão ativa (${whatsappBridge.phoneNumber || 'WhatsApp'}): ${liveWaContacts.length} contato(s) lido(s) diretamente do aparelho.`
                : 'Consolidando contatos já sincronizados no CRM. Conecte o WhatsApp para atualizar diretamente do aparelho.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={includeCrmContacts}
                onChange={(e) => setIncludeCrmContacts(e.target.checked)}
                className="accent-[#10B981]"
              />
              <span>Incluir todos os contatos do CRM</span>
            </label>

            {whatsappConnected ? (
              <button
                type="button"
                onClick={() => void loadAllWhatsappContacts()}
                disabled={allContactsLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer disabled:opacity-60"
              >
                {allContactsLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Atualizar da Sessão WhatsApp</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenWhatsappConnect}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
              >
                <QrCode className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Conectar WhatsApp</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Shared Filters & Export Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="wa-extract-search"
              placeholder="Filtrar nome, número ou grupo..."
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none w-52"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-800 dark:text-slate-100 cursor-pointer">
            <input
              type="checkbox"
              checked={removeDuplicates}
              onChange={(e) => setRemoveDuplicates(e.target.checked)}
              data-testid="wa-extract-dedupe-checkbox"
              className="accent-teal-600"
            />
            <span>
              Remover duplicados
              {duplicatesRemoved > 0 && (
                <span className="ml-1 font-mono-num text-teal-700 dark:text-teal-300">
                  (-{duplicatesRemoved})
                </span>
              )}
            </span>
          </label>

          {activeTab === 'grupos' && (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-800 dark:text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnregistered}
                onChange={(e) => setOnlyUnregistered(e.target.checked)}
                data-testid="wa-extract-only-unregistered"
                className="accent-teal-600"
              />
              <span>
                Apenas não cadastrados na base
                {onlyUnregistered && registeredSkipped > 0 && (
                  <span className="ml-1 font-mono-num text-amber-700 dark:text-amber-300">
                    (-{registeredSkipped})
                  </span>
                )}
              </span>
            </label>
          )}

          {activeTab === 'grupos' && (
            <select
              aria-label="Filtrar administradores de grupo"
              value={adminFilter}
              onChange={(e) =>
                setAdminFilter(e.target.value as 'all' | 'exclude_admins' | 'only_admins')
              }
              data-testid="wa-extract-admin-filter"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
            >
              <option value="all">Todos os participantes</option>
              <option value="exclude_admins">Excluir admins</option>
              <option value="only_admins">Somente admins</option>
            </select>
          )}

          <select
            aria-label="Formato do arquivo TXT"
            value={txtFormat}
            onChange={(e) =>
              setTxtFormat(e.target.value as 'name_and_phone' | 'phones_only')
            }
            data-testid="wa-extract-txt-format"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
          >
            <option value="name_and_phone">TXT: Nome + Telefone</option>
            <option value="phones_only">TXT: Apenas números</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportTxt}
            disabled={extractedContacts.length === 0}
            data-testid="wa-extract-export-txt"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7] transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span>Exportar TXT</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={extractedContacts.length === 0}
            data-testid="wa-extract-export-csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7] transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            <span>Exportar CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportXlsx}
            disabled={extractedContacts.length === 0}
            data-testid="wa-extract-export-xlsx"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exportar XLSX</span>
          </button>

          <button
            type="button"
            onClick={handleSaveToCrm}
            disabled={extractedContacts.length === 0}
            data-testid="wa-extract-save-crm"
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Salvar no CRM</span>
          </button>
        </div>
      </div>

      {/* Preview Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] overflow-hidden">
        <div className="max-h-64 overflow-y-auto overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-white dark:bg-[#111A2E] text-[11px] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 sticky top-0">
              <tr>
                <th className="py-2 px-3 font-bold">Nome</th>
                <th className="py-2 px-3 font-bold">WhatsApp</th>
                <th className="py-2 px-3 font-bold">Origem / Grupo</th>
                <th className="py-2 px-3 font-bold text-right">Perfil</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {extractedContacts.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 px-4 text-center text-slate-500 dark:text-slate-400">
                    Nenhum contato selecionado. Marque um ou mais grupos acima ou altere os filtros.
                  </td>
                </tr>
              ) : (
                extractedContacts.slice(0, 80).map((ct) => (
                  <tr key={ct.id} className="hover:bg-slate-100/80 dark:hover:bg-slate-800/50">
                    <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">{ct.name}</td>
                    <td className="py-2 px-3 font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
                      {ct.formattedPhone || ct.phoneDigits}
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                      {ct.groupName || (ct.source === 'contato_whatsapp' ? 'Agenda WhatsApp' : 'CRM APEX')}
                    </td>
                    <td className="py-2 px-3 text-right text-[11px] font-semibold">
                      {ct.isAdmin ? (
                        <span className="text-amber-700 dark:text-amber-300">Admin</span>
                      ) : (
                        <span className="text-slate-600 dark:text-slate-400">Membro</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {extractedContacts.length > 80 && (
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num">
            Exibindo os primeiros 80 de {extractedContacts.length} contatos (a exportação inclui todos).
          </div>
        )}
      </div>
    </section>
  );
};
