import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Client } from '../../types/apex';
import { CrmApexState, CrmContact, CrmContactSource } from '../../types/crmApex';
import { getInitials, normalizeWhatsappPhone } from '../../utils/crmApexEngine';
import {
  canonicalPhoneMatchKey,
  generateContactsCsvTemplate,
  ImportedContactCandidate,
  mergeContactsWithSync,
  parseCsvContacts,
  parseQuickPasteContacts,
  parseVcardContacts,
} from '../../utils/crmContactsSync';
import {
  fetchGoogleContacts,
  getGoogleContactsAccessToken,
  googleContactsSignIn,
  GoogleContactsUser,
  initGoogleContactsAuth,
  logoutGoogleContacts,
} from '../../utils/googleContacts';
import {
  buildContactsCsvExport,
  buildContactsTxtExport,
  buildContactsXlsxUint8Array,
  buildRegisteredClientPhoneKeys,
  consolidateWhatsappGroupContacts,
  createDemoWhatsappGroups,
  deduplicateExtractedContacts,
  mapGoogleContactsToExportable,
  WhatsappExtractorGroup,
} from '../../utils/crmWhatsappExtractor';
import { uid } from '../../utils/format';
import { WhatsappBridgeClientSnapshot } from './CrmWhatsappConnectView';
import { CrmWhatsappExtractorDrawer } from './CrmWhatsappExtractorDrawer';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmContactsViewProps {
  crmState: CrmApexState;
  erpClients: Client[];
  whatsappBridge: WhatsappBridgeClientSnapshot;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onSyncWhatsappContacts: () => Promise<Array<{ phoneDigits: string; formattedPhone: string; name: string; jid: string }>>;
  onOpenContactChat: (contactId: string) => void;
  onOpenWhatsappConnect: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const SOURCE_LABELS: Record<CrmContactSource, { label: string; tone: string }> = {
  whatsapp: {
    label: 'WhatsApp',
    tone: 'text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/35 bg-teal-50 dark:bg-teal-500/12',
  },
  google: {
    label: 'Google',
    tone: 'text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-400/35 bg-sky-50 dark:bg-sky-500/10',
  },
  csv: {
    label: 'CSV',
    tone: 'text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-400/35 bg-amber-50 dark:bg-amber-500/10',
  },
  vcard: {
    label: 'vCard',
    tone: 'text-violet-700 dark:text-violet-300 border-violet-200 dark:border-violet-400/35 bg-violet-50 dark:bg-violet-500/10',
  },
  sistema: {
    label: 'APEX',
    tone: 'text-teal-800 dark:text-teal-200 border-teal-200 dark:border-teal-400/35 bg-teal-50 dark:bg-teal-500/10',
  },
  manual: {
    label: 'Manual',
    tone: 'text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120]',
  },
};

export const CrmContactsView: React.FC<CrmContactsViewProps> = ({
  crmState,
  erpClients,
  whatsappBridge,
  onUpdateCrmState,
  onSyncWhatsappContacts,
  onOpenContactChat,
  onOpenWhatsappConnect,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  // Google Contacts Auth & Sync State
  const [googleUser, setGoogleUser] = useState<GoogleContactsUser | null>(null);
  const [hasGoogleToken, setHasGoogleToken] = useState<boolean>(
    Boolean(getGoogleContactsAccessToken()),
  );
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [googleSyncLoading, setGoogleSyncLoading] = useState(false);
  const [googleSyncMode, setGoogleSyncMode] = useState<'whatsapp_only' | 'all_with_phone'>(
    'whatsapp_only',
  );
  const [googleLoadedContacts, setGoogleLoadedContacts] = useState<ImportedContactCandidate[]>([]);
  const [googleLastSummary, setGoogleLastSummary] = useState<string>('');

  // WhatsApp Contacts Sync & Extractor State
  const [waSyncLoading, setWaSyncLoading] = useState(false);
  const [extractorOpen, setExtractorOpen] = useState(false);

  // Direct Consolidated Export State (WhatsApp Groups + Google Contacts)
  const [waGroups, setWaGroups] = useState<WhatsappExtractorGroup[]>([]);
  const [waGroupsLoading, setWaGroupsLoading] = useState(false);
  const [waGroupsIsDemo, setWaGroupsIsDemo] = useState(false);
  const [onlyUnregisteredGroups, setOnlyUnregisteredGroups] = useState(false);
  const [onlyUnregisteredGoogle, setOnlyUnregisteredGoogle] = useState(false);
  const [googleExportLoading, setGoogleExportLoading] = useState(false);

  // Import Drawer State (CSV / vCard / Quick Paste / APEX Companies)
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'file' | 'paste' | 'apex'>('file');
  const [pasteText, setPasteText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileCandidates, setFileCandidates] = useState<ImportedContactCandidate[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsub = initGoogleContactsAuth((user, hasToken) => {
      setGoogleUser(user);
      setHasGoogleToken(hasToken);
    });
    return () => unsub();
  }, []);

  const loadConsolidatedGroups = useCallback(async () => {
    setWaGroupsLoading(true);
    try {
      const res = await fetch('/api/crm-apex/whatsapp/groups', {
        headers: { 'X-Requested-With': 'apex-ui' },
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data?.groups) && data.groups.length > 0) {
        setWaGroups(data.groups);
        setWaGroupsIsDemo(false);
        return;
      }
    } catch {
      // Fall back to demo groups when bridge is offline
    } finally {
      setWaGroupsLoading(false);
    }
    setWaGroups(createDemoWhatsappGroups());
    setWaGroupsIsDemo(true);
  }, []);

  useEffect(() => {
    void loadConsolidatedGroups();
  }, [loadConsolidatedGroups]);

  const whatsappConnected = whatsappBridge.status === 'connected';

  const registeredClientPhoneKeys = useMemo(
    () => buildRegisteredClientPhoneKeys(crmState.contacts, erpClients),
    [crmState.contacts, erpClients],
  );

  const consolidatedGroupResult = useMemo(
    () =>
      consolidateWhatsappGroupContacts(waGroups, {
        removeDuplicates: true,
        onlyUnregistered: onlyUnregisteredGroups,
        registeredPhoneKeys: registeredClientPhoneKeys,
      }),
    [waGroups, onlyUnregisteredGroups, registeredClientPhoneKeys],
  );

  const consolidatedGroupAllCount = useMemo(
    () => consolidateWhatsappGroupContacts(waGroups, { removeDuplicates: true }).contacts.length,
    [waGroups],
  );

  const googleExportCandidates = useMemo(
    () => mapGoogleContactsToExportable(googleLoadedContacts, crmState.contacts),
    [googleLoadedContacts, crmState.contacts],
  );

  const consolidatedGoogleResult = useMemo(
    () =>
      deduplicateExtractedContacts(googleExportCandidates, {
        removeDuplicates: true,
        onlyUnregistered: onlyUnregisteredGoogle,
        registeredPhoneKeys: registeredClientPhoneKeys,
      }),
    [googleExportCandidates, onlyUnregisteredGoogle, registeredClientPhoneKeys],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return crmState.contacts;
    return crmState.contacts.filter((c) =>
      `${c.name} ${c.company} ${c.phone} ${c.email}`.toLowerCase().includes(q),
    );
  }, [crmState.contacts, search]);

  const erpImportableClients = useMemo<ImportedContactCandidate[]>(() => {
    return (Array.isArray(erpClients) ? erpClients : [])
      .filter((cl) => normalizeWhatsappPhone(cl.tel || '').digits.length >= 10)
      .map((cl) => ({
        name: cl.socios?.[0]?.nome?.trim() || cl.nome,
        company: cl.nome,
        phone: normalizeWhatsappPhone(cl.tel || '').formatted,
        email: cl.email || '',
        notes: cl.doc ? `CNPJ/CPF: ${cl.doc}` : '',
        source: 'sistema',
      }));
  }, [erpClients]);

  const pasteCandidates = useMemo(() => parseQuickPasteContacts(pasteText), [pasteText]);

  const activeImportCandidates =
    importTab === 'file'
      ? fileCandidates
      : importTab === 'paste'
        ? pasteCandidates
        : erpImportableClients;

  const importPreviewSummary = useMemo(() => {
    if (activeImportCandidates.length === 0) return null;
    const merged = mergeContactsWithSync(crmState.contacts, activeImportCandidates, {
      defaultSource: importTab === 'apex' ? 'sistema' : 'csv',
    });
    return {
      totalParsed: activeImportCandidates.length,
      addedCount: merged.addedCount,
      updatedCount: merged.updatedCount,
    };
  }, [activeImportCandidates, crmState.contacts, importTab]);

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) return;

    const normalized = normalizeWhatsappPhone(phone);
    const contact: CrmContact = {
      id: `ct-${uid()}`,
      name: name.trim(),
      company: company.trim(),
      phone: normalized.formatted || phone.trim(),
      email: email.trim(),
      avatarInitials: getInitials(name),
      avatarTone: '#10B981',
      notes: '',
      createdAtIso: new Date().toISOString(),
      source: 'manual',
    };

    onUpdateCrmState((prev) => ({
      ...prev,
      contacts: [contact, ...prev.contacts],
    }));
    setName('');
    setCompany('');
    setPhone('');
    setEmail('');
    onNotify(`Contato "${contact.name}" salvo.`);
  };

  const handleDeleteContact = async (ct: CrmContact) => {
    const ok = await confirmDelete({
      entityLabel: 'contato do CRM',
      itemName: ct.company ? `${ct.name} (${ct.company})` : ct.name,
      extraWarning: 'As conversas e oportunidades vinculadas a este contato também serão removidas.',
    });
    if (!ok) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      contacts: prev.contacts.filter((c) => c.id !== ct.id),
      conversations: prev.conversations.filter((conv) => conv.contactId !== ct.id),
      deals: prev.deals.filter((d) => d.contactId !== ct.id),
    }));
    onNotify(`Contato "${ct.name}" excluído.`);
  };

  const handleGoogleSignIn = async () => {
    setGoogleAuthLoading(true);
    try {
      const res = await googleContactsSignIn({ loginHint: googleUser?.email });
      setGoogleUser(res.user);
      setHasGoogleToken(Boolean(res.token));
      if (res.token) {
        onNotify('Google Contatos conectado com sucesso!');
        // Immediately load contacts list preview
        const fetched = await fetchGoogleContacts(res.token);
        setGoogleLoadedContacts(fetched.contacts);
        setGoogleLastSummary(
          `${fetched.contacts.length} contato(s) com telefone encontrados no Google Contatos.`,
        );
      } else {
        onNotify('Não foi possível obter acesso ao Google Contatos. Tente novamente.', false);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Falha ao conectar com o Google Contatos.';
      onNotify(msg, false);
    } finally {
      setGoogleAuthLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogleContacts();
    setGoogleUser(null);
    setHasGoogleToken(false);
    setGoogleLoadedContacts([]);
    setGoogleLastSummary('');
    onNotify('Conta Google desconectada.');
  };

  const handleSyncGoogleWithWhatsapp = async () => {
    setGoogleSyncLoading(true);
    try {
      let token = getGoogleContactsAccessToken();
      if (!token) {
        const signed = await googleContactsSignIn({ loginHint: googleUser?.email });
        token = signed.token;
        setGoogleUser(signed.user);
        setHasGoogleToken(Boolean(token));
      }
      if (!token) {
        onNotify('Conecte sua conta Google para sincronizar os contatos.', false);
        return;
      }

      const fetched =
        googleLoadedContacts.length > 0
          ? { contacts: googleLoadedContacts, totalFetched: googleLoadedContacts.length }
          : await fetchGoogleContacts(token);

      setGoogleLoadedContacts(fetched.contacts);

      if (fetched.contacts.length === 0) {
        onNotify('Nenhum contato com número de telefone foi encontrado no seu Google Contatos.', false);
        return;
      }

      let onlyExistingWhatsappKeys: Set<string> | undefined;

      if (googleSyncMode === 'whatsapp_only') {
        const waKeySet = new Set<string>();

        // 1. Existing WhatsApp contacts already in CRM
        crmState.contacts.forEach((c) => {
          if (c.source === 'whatsapp' || c.whatsappJid) {
            const key = canonicalPhoneMatchKey(c.phone);
            if (key) waKeySet.add(key);
          }
        });

        // 2. Pull fresh contacts from connected WhatsApp bridge (Baileys / Evolution)
        if (whatsappConnected) {
          const waContacts = await onSyncWhatsappContacts();
          waContacts.forEach((wc) => {
            const key = canonicalPhoneMatchKey(wc.phoneDigits || wc.formattedPhone);
            if (key) waKeySet.add(key);
          });

          // 3. Also live-verify up to 80 Google Contacts directly on WhatsApp!
          try {
            const verifyRes = await fetch('/api/crm-apex/whatsapp/check-numbers', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'apex-ui',
              },
              body: JSON.stringify({
                phones: fetched.contacts.slice(0, 80).map((c) => c.phone),
              }),
            });
            const verifyData = await verifyRes.json();
            if (verifyRes.ok && Array.isArray(verifyData?.matches)) {
              for (const m of verifyData.matches) {
                if (m?.exists && m?.canonicalKey) {
                  waKeySet.add(m.canonicalKey);
                  // Attach resolved JID to matching Google candidate
                  const cand = fetched.contacts.find(
                    (gc) => canonicalPhoneMatchKey(gc.phone) === m.canonicalKey,
                  );
                  if (cand && m.jid) {
                    cand.whatsappJid = m.jid;
                  }
                }
              }
            }
          } catch {
            // Continue with already discovered WhatsApp keys
          }
        }

        if (waKeySet.size === 0) {
          onNotify(
            'Conecte o WhatsApp via QR Code primeiro (ou selecione "Importar todos com telefone") para sincronizar seus contatos do Google.',
            false,
          );
          return;
        }
        onlyExistingWhatsappKeys = waKeySet;
      }

      let summaryResult = { addedCount: 0, updatedCount: 0, matchedWhatsappCount: 0 };
      onUpdateCrmState((prev) => {
        const merged = mergeContactsWithSync(prev.contacts, fetched.contacts, {
          onlyExistingWhatsappKeys,
          defaultSource: 'google',
        });
        summaryResult = {
          addedCount: merged.addedCount,
          updatedCount: merged.updatedCount,
          matchedWhatsappCount: merged.matchedWhatsappCount,
        };
        return {
          ...prev,
          contacts: merged.contacts,
        };
      });

      const msg =
        googleSyncMode === 'whatsapp_only'
          ? `Google Contatos sincronizado com WhatsApp: ${summaryResult.addedCount} novo(s), ${summaryResult.updatedCount} atualizado(s) (${summaryResult.matchedWhatsappCount} correspondência(s)).`
          : `Google Contatos importado: ${summaryResult.addedCount} novo(s), ${summaryResult.updatedCount} atualizado(s).`;

      setGoogleLastSummary(msg);
      onNotify(msg);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao sincronizar o Google Contatos.';
      onNotify(msg, false);
    } finally {
      setGoogleSyncLoading(false);
    }
  };

  const handleSyncWhatsappOnly = async () => {
    setWaSyncLoading(true);
    try {
      await onSyncWhatsappContacts();
    } finally {
      setWaSyncLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    try {
      const content = await file.text();
      const lower = file.name.toLowerCase();
      const parsed =
        lower.endsWith('.vcf') || content.includes('BEGIN:VCARD')
          ? parseVcardContacts(content)
          : parseCsvContacts(content);
      setFileCandidates(parsed);
      if (parsed.length === 0) {
        onNotify(
          'Nenhum contato com telefone válido encontrado no arquivo. Confira o formato CSV ou vCard (.vcf).',
          false,
        );
      }
    } catch {
      onNotify('Não foi possível ler o arquivo selecionado.', false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDownloadCsvTemplate = () => {
    const csv = generateContactsCsvTemplate();
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo-contatos-crm-apex.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleConfirmImport = () => {
    if (activeImportCandidates.length === 0) {
      onNotify('Nenhum contato válido para importar.', false);
      return;
    }
    let added = 0;
    let updated = 0;
    onUpdateCrmState((prev) => {
      const merged = mergeContactsWithSync(prev.contacts, activeImportCandidates, {
        defaultSource: importTab === 'apex' ? 'sistema' : 'csv',
      });
      added = merged.addedCount;
      updated = merged.updatedCount;
      return {
        ...prev,
        contacts: merged.contacts,
      };
    });

    onNotify(`Importação concluída: ${added} contato(s) adicionado(s) e ${updated} atualizado(s).`);
    setFileCandidates([]);
    setFileName('');
    setPasteText('');
    setImportOpen(false);
  };

  const triggerFileDownload = (blob: Blob, downloadName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = downloadName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const exportListByFormat = (
    list: ReturnType<typeof mapGoogleContactsToExportable>,
    format: 'txt' | 'csv' | 'xlsx',
    baseFileName: string,
    sheetName: string,
    includeCompanyEmail: boolean,
    label: string,
  ) => {
    const dateTag = new Date().toISOString().slice(0, 10);
    if (format === 'txt') {
      const txt = buildContactsTxtExport(list, 'name_and_phone');
      triggerFileDownload(
        new Blob([txt], { type: 'text/plain;charset=utf-8' }),
        `${baseFileName}-${dateTag}.txt`,
      );
      onNotify(`${list.length} contato(s) de ${label} exportado(s) em .TXT.`, true);
      return;
    }
    if (format === 'csv') {
      const csv = buildContactsCsvExport(list, { includeCompanyEmail });
      triggerFileDownload(
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
        `${baseFileName}-${dateTag}.csv`,
      );
      onNotify(`${list.length} contato(s) de ${label} exportado(s) em .CSV.`, true);
      return;
    }
    const bytes = buildContactsXlsxUint8Array(list, sheetName, { includeCompanyEmail });
    const ab = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
    triggerFileDownload(
      new Blob([ab], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${baseFileName}-${dateTag}.xlsx`,
    );
    onNotify(`${list.length} contato(s) de ${label} exportado(s) em Excel (.XLSX).`, true);
  };

  const handleExportGroups = (format: 'txt' | 'csv' | 'xlsx') => {
    const list = consolidatedGroupResult.contacts;
    if (list.length === 0) {
      onNotify(
        onlyUnregisteredGroups
          ? 'Todos os contatos dos grupos já estão registrados na sua base de clientes.'
          : 'Nenhum contato de grupo disponível para exportar.',
        false,
      );
      return;
    }
    const suffix = onlyUnregisteredGroups ? 'grupos-whatsapp-nao-cadastrados' : 'grupos-whatsapp';
    exportListByFormat(
      list,
      format,
      suffix,
      onlyUnregisteredGroups ? 'Grupos Novos' : 'Grupos WhatsApp',
      false,
      'Grupos do WhatsApp',
    );
  };

  const handleExportGoogleContacts = async (format: 'txt' | 'csv' | 'xlsx') => {
    setGoogleExportLoading(true);
    try {
      let candidates = googleExportCandidates;

      if (googleLoadedContacts.length === 0) {
        let token = getGoogleContactsAccessToken();
        if (!token && candidates.length === 0) {
          const signed = await googleContactsSignIn({ loginHint: googleUser?.email });
          token = signed.token;
          setGoogleUser(signed.user);
          setHasGoogleToken(Boolean(token));
        }
        if (token) {
          const fetched = await fetchGoogleContacts(token);
          setGoogleLoadedContacts(fetched.contacts);
          setGoogleLastSummary(
            `${fetched.contacts.length} contato(s) com telefone carregados do Google Contatos.`,
          );
          candidates = mapGoogleContactsToExportable(fetched.contacts, crmState.contacts);
        }
      }

      const filteredGoogle = deduplicateExtractedContacts(candidates, {
        removeDuplicates: true,
        onlyUnregistered: onlyUnregisteredGoogle,
        registeredPhoneKeys: registeredClientPhoneKeys,
      });

      if (filteredGoogle.contacts.length === 0) {
        onNotify(
          onlyUnregisteredGoogle
            ? 'Todos os contatos do Google já estão registrados na sua base de clientes.'
            : 'Nenhum contato com telefone encontrado no Google Contatos para exportar.',
          false,
        );
        return;
      }

      const suffix = onlyUnregisteredGoogle
        ? 'google-contatos-nao-cadastrados'
        : 'google-contatos';
      exportListByFormat(
        filteredGoogle.contacts,
        format,
        suffix,
        'Google Contatos',
        true,
        'Google Contatos',
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível exportar do Google Contatos.';
      onNotify(msg, false);
    } finally {
      setGoogleExportLoading(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="crm-contatos-view">
      {/* Sync & Import Hub: Google Contacts + WhatsApp Sync + Import Drawer Trigger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Card 1: Google Contatos + Sync with WhatsApp */}
        <div
          className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between gap-3"
          data-testid="crm-google-contacts-card"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Google Contatos & Sincronização WhatsApp
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                Conecte sua conta Google para cruzar nomes, e-mails e empresas com os contatos já
                existentes no seu WhatsApp.
              </p>
            </div>
            {googleUser && hasGoogleToken && (
              <button
                type="button"
                onClick={handleGoogleLogout}
                title="Desconectar conta Google"
                aria-label="Desconectar conta Google"
                className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-rose-500/40 hover:text-rose-300 transition cursor-pointer shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {!hasGoogleToken ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={googleAuthLoading}
                onClick={handleGoogleSignIn}
                data-testid="crm-google-contacts-signin-btn"
                className="inline-flex items-center gap-2.5 rounded-lg border border-[#dadce0] bg-white px-4 py-2 text-xs font-bold text-[#1f1f1f] shadow-sm hover:bg-[#f8f9fa] transition cursor-pointer disabled:opacity-60"
              >
                {googleAuthLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#4285F4]" />
                ) : (
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                )}
                <span>Conectar com Google Contatos</span>
              </button>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Leitura segura (não altera sua agenda no Google)
              </span>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-teal-700 dark:text-teal-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{googleUser?.email || 'Conta Google conectada'}</span>
                </span>
                {googleLoadedContacts.length > 0 && (
                  <span className="font-mono-num text-slate-600 dark:text-slate-300">
                    {googleLoadedContacts.length} contato(s) com telefone
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Modo de sincronização do Google Contatos"
                  value={googleSyncMode}
                  onChange={(e) =>
                    setGoogleSyncMode(e.target.value as 'whatsapp_only' | 'all_with_phone')
                  }
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                >
                  <option value="whatsapp_only">
                    Sincronizar apenas contatos existentes no WhatsApp
                  </option>
                  <option value="all_with_phone">
                    Importar todos os contatos do Google com telefone
                  </option>
                </select>

                <button
                  type="button"
                  disabled={googleSyncLoading}
                  onClick={handleSyncGoogleWithWhatsapp}
                  data-testid="crm-google-sync-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3.5 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                >
                  {googleSyncLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>Sincronizar</span>
                </button>
              </div>

              {googleLastSummary && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300">{googleLastSummary}</p>
              )}
            </div>
          )}
        </div>

        {/* Card 2: WhatsApp Contacts Sync */}
        <div
          className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between gap-3"
          data-testid="crm-whatsapp-contacts-card"
        >
          <div>
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-slate-100">
              <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Contatos do WhatsApp</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              {whatsappConnected
                ? `${whatsappBridge.contactsCount || 0} contato(s) detectados na sessão ativa (${whatsappBridge.phoneNumber || 'WhatsApp'}).`
                : 'Conecte o WhatsApp via QR Code para importar contatos e conversas existentes.'}
            </p>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setExtractorOpen((v) => !v);
                if (!extractorOpen) setImportOpen(false);
              }}
              data-testid="crm-open-wa-extractor-btn"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
            >
              <Users className="h-3.5 w-3.5" />
              <span>{extractorOpen ? 'Fechar Extrator' : 'Extrair do WhatsApp'}</span>
            </button>

            {whatsappConnected ? (
              <button
                type="button"
                disabled={waSyncLoading}
                onClick={handleSyncWhatsappOnly}
                data-testid="crm-sync-wa-contacts-btn"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/16 px-3 py-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer disabled:opacity-60"
              >
                {waSyncLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Puxar do WhatsApp</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenWhatsappConnect}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#ECFDF5] transition cursor-pointer"
              >
                <QrCode className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Conectar WhatsApp</span>
              </button>
            )}
          </div>
        </div>

        {/* Card 3: Importar Contatos (CSV, vCard, Colar, Clientes APEX) */}
        <div
          className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between gap-3"
          data-testid="crm-import-contacts-card"
        >
          <div>
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-slate-100">
              <Upload className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Importar Contatos</span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              Importe planilhas CSV, arquivo vCard (.vcf) do celular, cole uma lista ou puxe
              empresas cadastradas no APEX.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setImportOpen((v) => !v);
              if (!importOpen) setExtractorOpen(false);
            }}
            data-testid="crm-open-import-btn"
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{importOpen ? 'Fechar Importação' : 'Importar Contatos'}</span>
          </button>
        </div>
      </div>

      {/* Consolidated Direct Export Hub: WhatsApp Groups & Google Contacts (.TXT / .CSV / .XLSX) */}
      <section
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 grid grid-cols-1 lg:grid-cols-2 gap-4"
        data-testid="crm-contacts-export-hub"
      >
        {/* Left: Consolidated WhatsApp Groups Export */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-slate-100">
                <Users className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Exportar Contatos de Grupos do WhatsApp</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  data-testid="contacts-groups-export-count"
                  className="font-mono-num tabular-nums text-[11px] font-bold text-teal-700 dark:text-teal-300"
                >
                  {consolidatedGroupResult.contacts.length} pronto(s) · {waGroups.length} grupo(s)
                </span>
                <button
                  type="button"
                  onClick={() => void loadConsolidatedGroups()}
                  disabled={waGroupsLoading}
                  title="Atualizar grupos"
                  aria-label="Atualizar grupos do WhatsApp"
                  className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-1 text-slate-600 dark:text-slate-300 hover:border-teal-400 transition cursor-pointer disabled:opacity-50"
                >
                  {waGroupsLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin text-teal-600" />
                  ) : (
                    <RefreshCw className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                  )}
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              Consolida participantes únicos extraídos dos seus grupos
              {waGroupsIsDemo ? ' (prévia de demonstração até parear via QR Code)' : ' conectados'}
              .{' '}
              <button
                type="button"
                onClick={() => setExtractorOpen(true)}
                className="font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
              >
                Escolher grupos específicos
              </button>
            </p>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={onlyUnregisteredGroups}
                onChange={(e) => setOnlyUnregisteredGroups(e.target.checked)}
                data-testid="contacts-groups-only-unregistered"
                className="accent-teal-600 cursor-pointer"
              />
              <Filter className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                Apenas contatos ainda não registrados na base de clientes
                {onlyUnregisteredGroups && consolidatedGroupResult.registeredSkipped > 0 && (
                  <span className="ml-1 font-mono-num text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    ({consolidatedGroupResult.registeredSkipped} já na base filtrados)
                  </span>
                )}
                {!onlyUnregisteredGroups && consolidatedGroupAllCount > 0 && (
                  <span className="ml-1 font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                    (total único: {consolidatedGroupAllCount})
                  </span>
                )}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportGroups('txt')}
              disabled={consolidatedGroupResult.contacts.length === 0}
              data-testid="contacts-groups-export-txt"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Exportar .TXT</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportGroups('csv')}
              disabled={consolidatedGroupResult.contacts.length === 0}
              data-testid="contacts-groups-export-csv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Exportar .CSV</span>
            </button>

            <button
              type="button"
              onClick={() => handleExportGroups('xlsx')}
              disabled={consolidatedGroupResult.contacts.length === 0}
              data-testid="contacts-groups-export-xlsx"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Exportar .XLSX</span>
            </button>
          </div>
        </div>

        {/* Right: Google Contacts Export */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-slate-100">
                <Download className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                <span>Exportar Contatos do Google Contatos</span>
              </div>
              <span
                data-testid="contacts-google-export-count"
                className="font-mono-num tabular-nums text-[11px] font-bold text-sky-700 dark:text-sky-300"
              >
                {consolidatedGoogleResult.contacts.length > 0
                  ? `${consolidatedGoogleResult.contacts.length} contato(s) pronto(s)`
                  : hasGoogleToken
                    ? 'Pronto p/ baixar da conta Google'
                    : 'Conecte sua conta Google'}
              </span>
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              Exporte sua agenda real do Google Contatos (com nome, telefone, empresa e e-mail) em
              .TXT, .CSV ou planilha Excel (.XLSX).
            </p>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={onlyUnregisteredGoogle}
                onChange={(e) => setOnlyUnregisteredGoogle(e.target.checked)}
                data-testid="contacts-google-only-unregistered"
                className="accent-teal-600 cursor-pointer"
              />
              <Filter className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>
                Apenas contatos ainda não registrados na base de clientes
                {onlyUnregisteredGoogle && consolidatedGoogleResult.registeredSkipped > 0 && (
                  <span className="ml-1 font-mono-num text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    ({consolidatedGoogleResult.registeredSkipped} já na base filtrados)
                  </span>
                )}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={googleExportLoading}
              onClick={() => void handleExportGoogleContacts('txt')}
              data-testid="contacts-google-export-txt"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {googleExportLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              )}
              <span>Google .TXT</span>
            </button>

            <button
              type="button"
              disabled={googleExportLoading}
              onClick={() => void handleExportGoogleContacts('csv')}
              data-testid="contacts-google-export-csv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
              <span>Google .CSV</span>
            </button>

            <button
              type="button"
              disabled={googleExportLoading}
              onClick={() => void handleExportGoogleContacts('xlsx')}
              data-testid="contacts-google-export-xlsx"
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 dark:bg-sky-500 px-3 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-sky-700 dark:hover:bg-sky-400 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Google .XLSX</span>
            </button>
          </div>
        </div>
      </section>

      {/* Expandable WhatsApp Contact & Group Extractor */}
      {extractorOpen && (
        <CrmWhatsappExtractorDrawer
          crmState={crmState}
          erpClients={erpClients}
          whatsappBridge={whatsappBridge}
          onUpdateCrmState={onUpdateCrmState}
          onSyncWhatsappContacts={onSyncWhatsappContacts}
          onOpenWhatsappConnect={onOpenWhatsappConnect}
          onClose={() => setExtractorOpen(false)}
          onNotify={onNotify}
        />
      )}

      {/* Expandable Import Contacts Panel */}
      {importOpen && (
        <div
          className="rounded-xl border border-teal-300 dark:border-teal-500/45 bg-slate-50 dark:bg-[#0E1729] p-4 space-y-4"
          data-testid="crm-import-drawer"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['file', 'Arquivo CSV / vCard (.vcf)', FileSpreadsheet],
                  ['paste', 'Colar Lista Rápida', ClipboardPaste],
                  ['apex', `Empresas do APEX (${erpImportableClients.length})`, Building2],
                ] as const
              ).map(([tabId, label, Icon]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setImportTab(tabId)}
                  data-testid={`crm-import-tab-${tabId}`}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                    importTab === tabId
                      ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                      : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] text-slate-600 dark:text-slate-300 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              aria-label="Fechar painel de importação"
              className="rounded-md p-1 text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {importTab === 'file' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Aceita <strong className="text-slate-900 dark:text-slate-100">.csv</strong> (Excel, Google Planilhas,
                  Google Contatos) ou <strong className="text-slate-900 dark:text-slate-100">.vcf</strong> (agenda do
                  Android / iPhone).
                </p>
                <button
                  type="button"
                  onClick={handleDownloadCsvTemplate}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Baixar modelo CSV</span>
                </button>
              </div>
              <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#245355] bg-slate-50 dark:bg-[#0B1120] px-4 py-6 text-center cursor-pointer hover:border-teal-500 dark:hover:border-teal-400 transition">
                <Upload className="h-6 w-6 text-teal-600 dark:text-teal-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {fileName
                    ? `Arquivo selecionado: ${fileName}`
                    : 'Clique para selecionar um arquivo .CSV ou .VCF'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Colunas reconhecidas automaticamente: Nome, WhatsApp/Telefone, Empresa, E-mail
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.vcf,.txt,text/csv,text/vcard"
                  onChange={handleFileUpload}
                  data-testid="crm-import-file-input"
                  className="sr-only"
                />
              </label>
            </div>
          )}

          {importTab === 'paste' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Cole um contato por linha (ex: Nome, (11) 99999-8888, email@empresa.com)
                <textarea
                  rows={5}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  data-testid="crm-import-paste-textarea"
                  placeholder={
                    'Carlos Mendes, (11) 98765-4321, carlos@mendes.com.br\nFernanda Rocha - 21999887766'
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3 font-mono-num text-xs text-slate-900 dark:text-slate-100 placeholder:text-[#4F7873] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>
            </div>
          )}

          {importTab === 'apex' && (
            <div className="space-y-2">
              {erpImportableClients.length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Nenhuma empresa cadastrada no APEX possui telefone/WhatsApp preenchido no momento.
                </p>
              ) : (
                <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] divide-y divide-slate-200 dark:divide-slate-800">
                  {erpImportableClients.map((cl, idx) => (
                    <div
                      key={`${cl.phone}-${idx}`}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{cl.name}</span>
                        {cl.company && (
                          <span className="text-slate-600 dark:text-slate-300"> · {cl.company}</span>
                        )}
                      </div>
                      <span className="font-mono-num text-teal-600 dark:text-teal-400 shrink-0">{cl.phone}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Import Preview & Confirm Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-600 dark:text-slate-300" data-testid="crm-import-preview-summary">
              {importPreviewSummary ? (
                <>
                  Detectados{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{importPreviewSummary.totalParsed}</strong>{' '}
                  contato(s) ·{' '}
                  <strong className="text-teal-600 dark:text-teal-400">
                    {importPreviewSummary.addedCount} novo(s)
                  </strong>{' '}
                  e{' '}
                  <strong className="text-amber-300">
                    {importPreviewSummary.updatedCount} atualizado(s)
                  </strong>
                  .
                </>
              ) : (
                <span>Selecione um arquivo ou cole os contatos acima para visualizar o resumo.</span>
              )}
            </div>
            <button
              type="button"
              disabled={!importPreviewSummary || activeImportCandidates.length === 0}
              onClick={handleConfirmImport}
              data-testid="crm-import-confirm-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Confirmar Importação</span>
            </button>
          </div>
        </div>
      )}

      {/* Quick Add Manual Contact Bar */}
      <form
        onSubmit={handleAddContact}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end"
      >
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          Nome *
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome do contato"
            data-testid="crm-new-contact-name"
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
          />
        </label>
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          Empresa
          <input
            type="text"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Nome da empresa"
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
          />
        </label>
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          WhatsApp *
          <input
            type="text"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="(11) 99999-8888"
            data-testid="crm-new-contact-phone"
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 font-mono-num text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
          />
        </label>
        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          E-mail
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="email@empresa.com.br"
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
          />
        </label>
        <button
          type="submit"
          data-testid="crm-add-contact-btn"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer h-[34px]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Adicionar</span>
        </button>
      </form>

      {/* Contacts Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
            Contatos ({filtered.length})
          </div>
          <div className="relative w-64 max-w-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar nome, empresa ou WhatsApp..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#0B1120] text-[11px] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="px-4 py-2.5 font-bold">Contato</th>
                <th className="px-4 py-2.5 font-bold">WhatsApp</th>
                <th className="px-4 py-2.5 font-bold">Origem</th>
                <th className="px-4 py-2.5 font-bold">E-mail</th>
                <th className="px-4 py-2.5 font-bold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    Nenhum contato cadastrado.
                  </td>
                </tr>
              ) : (
                filtered.map((ct) => {
                  const src = SOURCE_LABELS[ct.source || 'manual'] || SOURCE_LABELS.manual;
                  return (
                    <tr key={ct.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3">
                        <div className="font-extrabold text-slate-900 dark:text-slate-100">{ct.name}</div>
                        {ct.company && (
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">{ct.company}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono-num text-slate-700 dark:text-slate-200">{ct.phone}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${src.tone}`}
                        >
                          {src.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{ct.email || '—'}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenContactChat(ct.id)}
                            data-testid={`crm-contact-chat-${ct.id}`}
                            className="inline-flex items-center gap-1 rounded-md bg-teal-50 dark:bg-teal-500/16 border border-teal-200 dark:border-teal-500/35 px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer"
                          >
                            <MessageSquare className="h-3 w-3" />
                            <span>Conversar</span>
                          </button>
                          <button
                            type="button"
                            title={`Excluir ${ct.name}`}
                            aria-label={`Excluir ${ct.name}`}
                            onClick={() => handleDeleteContact(ct)}
                            className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-rose-500/40 hover:text-rose-300 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
