import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  LogOut,
  QrCode,
  RefreshCw,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { CrmApexState, CrmContact } from '../../types/crmApex';
import {
  canonicalPhoneMatchKey,
  generateContactsCsvTemplate,
  ImportedContactCandidate,
  mergeContactsWithSync,
  parseCsvContacts,
  parseVcardContacts,
} from '../../utils/crmContactsSync';
import {
  calculateSyncProgressPercent,
  chunkContactCandidates,
  createIdleSyncProgress,
  formatSyncCompletionSummary,
  summarizeContactsBySource,
  SyncChannelType,
  SyncHistoryRecord,
  SyncProgressSnapshot,
} from '../../utils/crmSyncProgress';
import {
  fetchGoogleContacts,
  getGoogleContactsAccessToken,
  googleContactsSignIn,
  GoogleContactsUser,
  initGoogleContactsAuth,
  logoutGoogleContacts,
} from '../../utils/googleContacts';
import { uid } from '../../utils/format';
import { WhatsappBridgeClientSnapshot } from './CrmWhatsappConnectView';

interface CrmImportSyncViewProps {
  crmState: CrmApexState;
  whatsappBridge: WhatsappBridgeClientSnapshot;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onSyncWhatsappContacts: () => Promise<
    Array<{ phoneDigits: string; formattedPhone: string; name: string; jid: string }>
  >;
  onOpenContactsList: () => void;
  onOpenWhatsappConnect: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const CHANNEL_LABELS: Record<SyncChannelType, string> = {
  csv: 'Arquivo CSV',
  google: 'Google Contatos',
  whatsapp: 'WhatsApp',
};

const yieldUiFrame = (ms = 90) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

const formatTimeShort = (iso: string): string => {
  try {
    return new Date(iso).toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--';
  }
};

export const CrmImportSyncView: React.FC<CrmImportSyncViewProps> = ({
  crmState,
  whatsappBridge,
  onUpdateCrmState,
  onSyncWhatsappContacts,
  onOpenContactsList,
  onOpenWhatsappConnect,
  onNotify,
}) => {
  const crmContactsRef = useRef<CrmContact[]>(crmState.contacts);
  crmContactsRef.current = crmState.contacts;

  // CSV file import state
  const [selectedFileName, setSelectedFileName] = useState('');
  const [csvCandidates, setCsvCandidates] = useState<ImportedContactCandidate[]>([]);
  const [isDraggingCsv, setIsDraggingCsv] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Google Contacts auth & sync state
  const [googleUser, setGoogleUser] = useState<GoogleContactsUser | null>(null);
  const [hasGoogleToken, setHasGoogleToken] = useState<boolean>(
    Boolean(getGoogleContactsAccessToken()),
  );
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);
  const [googleSyncMode, setGoogleSyncMode] = useState<'whatsapp_only' | 'all_with_phone'>(
    'whatsapp_only',
  );
  const [googleLoadedCount, setGoogleLoadedCount] = useState<number>(0);

  // Shared live progress bar & history
  const [syncProgress, setSyncProgress] = useState<SyncProgressSnapshot>(() =>
    createIdleSyncProgress(),
  );
  const [syncHistory, setSyncHistory] = useState<SyncHistoryRecord[]>([]);

  useEffect(() => {
    const unsub = initGoogleContactsAuth((user, tokenReady) => {
      setGoogleUser(user);
      setHasGoogleToken(tokenReady);
    });
    return () => unsub();
  }, []);

  const isBusy = syncProgress.status === 'running';
  const whatsappConnected = whatsappBridge.status === 'connected';
  const sourceBreakdown = useMemo(
    () => summarizeContactsBySource(crmState.contacts),
    [crmState.contacts],
  );

  const csvPreviewSummary = useMemo(() => {
    if (csvCandidates.length === 0) return null;
    const preview = mergeContactsWithSync(crmState.contacts, csvCandidates, {
      defaultSource: 'csv',
    });
    return {
      totalParsed: csvCandidates.length,
      addedCount: preview.addedCount,
      updatedCount: preview.updatedCount,
      skippedCount: preview.skippedCount,
    };
  }, [csvCandidates, crmState.contacts]);

  const appendHistory = (record: Omit<SyncHistoryRecord, 'id' | 'finishedAtIso'>) => {
    setSyncHistory((prev) =>
      [
        {
          ...record,
          id: `sync-${uid()}`,
          finishedAtIso: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 12),
    );
  };

  const loadCsvFile = async (file: File) => {
    setSelectedFileName(file.name);
    try {
      const content = await file.text();
      const lower = file.name.toLowerCase();
      const parsed =
        lower.endsWith('.vcf') || content.includes('BEGIN:VCARD')
          ? parseVcardContacts(content)
          : parseCsvContacts(content);

      setCsvCandidates(parsed);
      if (parsed.length === 0) {
        onNotify(
          'Nenhum contato com número de telefone válido foi encontrado no arquivo. Confira as colunas do CSV.',
          false,
        );
      } else {
        onNotify(`${parsed.length} contato(s) lido(s) de "${file.name}". Pronto para importar.`);
      }
    } catch {
      setCsvCandidates([]);
      onNotify('Não foi possível ler o arquivo selecionado.', false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await loadCsvFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDropFile = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingCsv(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await loadCsvFile(file);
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
    onNotify('Modelo CSV baixado.');
  };

  const handleClearCsvSelection = () => {
    setSelectedFileName('');
    setCsvCandidates([]);
  };

  const handleRunCsvImport = async () => {
    if (isBusy || csvCandidates.length === 0) return;

    const total = csvCandidates.length;
    const batches = chunkContactCandidates(csvCandidates, Math.min(5, Math.max(2, total)));
    const fileLabel = selectedFileName || 'arquivo.csv';

    setSyncProgress({
      status: 'running',
      channel: 'csv',
      title: `Importando CSV (${fileLabel})`,
      stageLabel: 'Etapa 1/3 · Validando telefones e removendo duplicidades',
      percent: 12,
      processedCount: 0,
      totalCount: total,
      addedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      updatedAtIso: new Date().toISOString(),
    });

    await yieldUiFrame(110);

    try {
      let rollingContacts = [...crmContactsRef.current];
      let processed = 0;
      let totalAdded = 0;
      let totalUpdated = 0;
      let totalSkipped = 0;

      for (let idx = 0; idx < batches.length; idx += 1) {
        const batch = batches[idx];
        const merged = mergeContactsWithSync(rollingContacts, batch, {
          defaultSource: 'csv',
        });
        rollingContacts = merged.contacts;
        processed += batch.length;
        totalAdded += merged.addedCount;
        totalUpdated += merged.updatedCount;
        totalSkipped += merged.skippedCount;

        const pct = calculateSyncProgressPercent(processed, total, 18, 92);
        setSyncProgress({
          status: 'running',
          channel: 'csv',
          title: `Importando CSV (${fileLabel})`,
          stageLabel: `Etapa 2/3 · Gravando lote ${idx + 1} de ${batches.length} no CRM`,
          percent: pct,
          processedCount: processed,
          totalCount: total,
          addedCount: totalAdded,
          updatedCount: totalUpdated,
          skippedCount: totalSkipped,
          updatedAtIso: new Date().toISOString(),
        });
        await yieldUiFrame(95);
      }

      onUpdateCrmState((prev) => ({
        ...prev,
        contacts: rollingContacts,
      }));

      const summary = formatSyncCompletionSummary({
        addedCount: totalAdded,
        updatedCount: totalUpdated,
        skippedCount: totalSkipped,
      });

      setSyncProgress({
        status: 'completed',
        channel: 'csv',
        title: `Importação CSV concluída (${fileLabel})`,
        stageLabel: `Etapa 3/3 · Base atualizada com sucesso (${summary})`,
        percent: 100,
        processedCount: total,
        totalCount: total,
        addedCount: totalAdded,
        updatedCount: totalUpdated,
        skippedCount: totalSkipped,
        updatedAtIso: new Date().toISOString(),
      });

      appendHistory({
        channel: 'csv',
        label: fileLabel,
        status: 'completed',
        totalProcessed: total,
        addedCount: totalAdded,
        updatedCount: totalUpdated,
        skippedCount: totalSkipped,
        summary,
      });

      setSelectedFileName('');
      setCsvCandidates([]);
      onNotify(`Importação CSV concluída: ${summary}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao importar o arquivo CSV.';
      setSyncProgress((prev) => ({
        ...prev,
        status: 'error',
        stageLabel: msg,
        errorMessage: msg,
        updatedAtIso: new Date().toISOString(),
      }));
      appendHistory({
        channel: 'csv',
        label: fileLabel,
        status: 'error',
        totalProcessed: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        summary: msg,
      });
      onNotify(msg, false);
    }
  };

  const handleGoogleConnectOnly = async () => {
    setGoogleAuthLoading(true);
    try {
      const res = await googleContactsSignIn({ loginHint: googleUser?.email });
      setGoogleUser(res.user);
      setHasGoogleToken(Boolean(res.token));
      if (res.token) {
        onNotify('Conta Google conectada. Clique em "Sincronizar Google Contatos" para importar.');
      } else {
        onNotify('Não foi possível obter permissão do Google Contatos. Tente novamente.', false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao conectar com o Google Contatos.';
      onNotify(msg, false);
    } finally {
      setGoogleAuthLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    await logoutGoogleContacts();
    setGoogleUser(null);
    setHasGoogleToken(false);
    setGoogleLoadedCount(0);
    onNotify('Conta Google desconectada.');
  };

  const handleRunGoogleSync = async () => {
    if (isBusy) return;

    setSyncProgress({
      status: 'running',
      channel: 'google',
      title: 'Sincronizando Google Contatos',
      stageLabel: 'Etapa 1/4 · Autenticando sessão com Google People API',
      percent: 10,
      processedCount: 0,
      totalCount: 0,
      addedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      updatedAtIso: new Date().toISOString(),
    });

    try {
      let token = getGoogleContactsAccessToken();
      if (!token) {
        setGoogleAuthLoading(true);
        try {
          const signed = await googleContactsSignIn({ loginHint: googleUser?.email });
          token = signed.token;
          setGoogleUser(signed.user);
          setHasGoogleToken(Boolean(token));
        } finally {
          setGoogleAuthLoading(false);
        }
      }

      if (!token) {
        const msg = 'Conecte sua conta Google para sincronizar o Google Contatos.';
        setSyncProgress((prev) => ({
          ...prev,
          status: 'error',
          stageLabel: msg,
          errorMessage: msg,
          updatedAtIso: new Date().toISOString(),
        }));
        onNotify(msg, false);
        return;
      }

      setSyncProgress((prev) => ({
        ...prev,
        stageLabel: 'Etapa 2/4 · Baixando contatos da sua conta Google',
        percent: 25,
        updatedAtIso: new Date().toISOString(),
      }));

      const fetched = await fetchGoogleContacts(token, 4, (pageInfo) => {
        const pct = calculateSyncProgressPercent(pageInfo.page, pageInfo.maxPages, 25, 58);
        setSyncProgress((prev) => ({
          ...prev,
          stageLabel: `Etapa 2/4 · Página ${pageInfo.page} lida (${pageInfo.fetchedConnections} registros consultados)`,
          percent: pct,
          totalCount: pageInfo.fetchedConnections,
          updatedAtIso: new Date().toISOString(),
        }));
      });

      setGoogleLoadedCount(fetched.contacts.length);

      if (fetched.contacts.length === 0) {
        const msg = 'Nenhum contato com telefone válido foi encontrado no Google Contatos.';
        setSyncProgress({
          status: 'completed',
          channel: 'google',
          title: 'Sincronização Google Contatos finalizada',
          stageLabel: msg,
          percent: 100,
          processedCount: 0,
          totalCount: 0,
          addedCount: 0,
          updatedCount: 0,
          skippedCount: 0,
          updatedAtIso: new Date().toISOString(),
        });
        onNotify(msg, false);
        return;
      }

      let onlyExistingWhatsappKeys: Set<string> | undefined;

      if (googleSyncMode === 'whatsapp_only') {
        setSyncProgress((prev) => ({
          ...prev,
          stageLabel: 'Etapa 3/4 · Cruzando números do Google com o WhatsApp conectado',
          percent: 66,
          totalCount: fetched.contacts.length,
          updatedAtIso: new Date().toISOString(),
        }));

        const waKeySet = new Set<string>();
        crmContactsRef.current.forEach((c) => {
          if (c.source === 'whatsapp' || c.whatsappJid) {
            const key = canonicalPhoneMatchKey(c.phone);
            if (key) waKeySet.add(key);
          }
        });

        if (whatsappConnected) {
          const waContacts = await onSyncWhatsappContacts();
          waContacts.forEach((wc) => {
            const key = canonicalPhoneMatchKey(wc.phoneDigits || wc.formattedPhone);
            if (key) waKeySet.add(key);
          });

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
                  const cand = fetched.contacts.find(
                    (gc) => canonicalPhoneMatchKey(gc.phone) === m.canonicalKey,
                  );
                  if (cand && m.jid) cand.whatsappJid = m.jid;
                }
              }
            }
          } catch {
            // Continue with local + bridge WhatsApp keys
          }
        }

        if (waKeySet.size === 0) {
          const msg =
            'Conecte o WhatsApp via QR Code primeiro ou altere o modo para "Importar todos os contatos do Google com telefone".';
          setSyncProgress((prev) => ({
            ...prev,
            status: 'error',
            stageLabel: msg,
            errorMessage: msg,
            updatedAtIso: new Date().toISOString(),
          }));
          onNotify(msg, false);
          return;
        }
        onlyExistingWhatsappKeys = waKeySet;
      }

      const batches = chunkContactCandidates(fetched.contacts, 4);
      let rollingContacts = [...crmContactsRef.current];
      let processed = 0;
      let totalAdded = 0;
      let totalUpdated = 0;
      let totalSkipped = 0;
      let totalMatchedWa = 0;

      for (let idx = 0; idx < batches.length; idx += 1) {
        const batch = batches[idx];
        const merged = mergeContactsWithSync(rollingContacts, batch, {
          onlyExistingWhatsappKeys,
          defaultSource: 'google',
        });
        rollingContacts = merged.contacts;
        processed += batch.length;
        totalAdded += merged.addedCount;
        totalUpdated += merged.updatedCount;
        totalSkipped += merged.skippedCount;
        totalMatchedWa += merged.matchedWhatsappCount;

        const pct = calculateSyncProgressPercent(processed, fetched.contacts.length, 72, 96);
        setSyncProgress({
          status: 'running',
          channel: 'google',
          title: 'Sincronizando Google Contatos',
          stageLabel: `Etapa 4/4 · Consolidando lote ${idx + 1} de ${batches.length} no CRM`,
          percent: pct,
          processedCount: processed,
          totalCount: fetched.contacts.length,
          addedCount: totalAdded,
          updatedCount: totalUpdated,
          skippedCount: totalSkipped,
          updatedAtIso: new Date().toISOString(),
        });
        await yieldUiFrame(80);
      }

      onUpdateCrmState((prev) => ({
        ...prev,
        contacts: rollingContacts,
      }));

      const summary = formatSyncCompletionSummary({
        addedCount: totalAdded,
        updatedCount: totalUpdated,
        skippedCount: totalSkipped,
        matchedWhatsappCount: totalMatchedWa,
        whatsappOnly: googleSyncMode === 'whatsapp_only',
      });

      setSyncProgress({
        status: 'completed',
        channel: 'google',
        title: 'Google Contatos sincronizado',
        stageLabel: `Concluído · ${summary}`,
        percent: 100,
        processedCount: fetched.contacts.length,
        totalCount: fetched.contacts.length,
        addedCount: totalAdded,
        updatedCount: totalUpdated,
        skippedCount: totalSkipped,
        updatedAtIso: new Date().toISOString(),
      });

      appendHistory({
        channel: 'google',
        label: googleUser?.email || 'Google Contatos',
        status: 'completed',
        totalProcessed: fetched.contacts.length,
        addedCount: totalAdded,
        updatedCount: totalUpdated,
        skippedCount: totalSkipped,
        summary,
      });

      onNotify(`Google Contatos sincronizado: ${summary}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar o Google Contatos.';
      setSyncProgress((prev) => ({
        ...prev,
        status: 'error',
        stageLabel: msg,
        errorMessage: msg,
        updatedAtIso: new Date().toISOString(),
      }));
      appendHistory({
        channel: 'google',
        label: googleUser?.email || 'Google Contatos',
        status: 'error',
        totalProcessed: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        summary: msg,
      });
      onNotify(msg, false);
    }
  };

  const handleRunWhatsappSync = async () => {
    if (isBusy) return;

    setSyncProgress({
      status: 'running',
      channel: 'whatsapp',
      title: 'Sincronizando contatos do WhatsApp',
      stageLabel: 'Etapa 1/2 · Consultando agenda da sessão conectada',
      percent: 24,
      processedCount: 0,
      totalCount: whatsappBridge.contactsCount || 0,
      addedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      updatedAtIso: new Date().toISOString(),
    });

    try {
      const beforeCount = crmContactsRef.current.length;
      const waList = await onSyncWhatsappContacts();

      setSyncProgress({
        status: 'running',
        channel: 'whatsapp',
        title: 'Sincronizando contatos do WhatsApp',
        stageLabel: `Etapa 2/2 · Atualizando ${waList.length} contato(s) no CRM`,
        percent: 82,
        processedCount: waList.length,
        totalCount: waList.length,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        updatedAtIso: new Date().toISOString(),
      });

      await yieldUiFrame(120);

      const afterCount = crmContactsRef.current.length;
      const estimatedAdded = Math.max(0, afterCount - beforeCount);
      const summary = `${waList.length} contato(s) verificado(s) · ${estimatedAdded} novo(s)`;

      setSyncProgress({
        status: 'completed',
        channel: 'whatsapp',
        title: 'Agenda do WhatsApp sincronizada',
        stageLabel: `Concluído · ${summary}`,
        percent: 100,
        processedCount: waList.length,
        totalCount: waList.length,
        addedCount: estimatedAdded,
        updatedCount: Math.max(0, waList.length - estimatedAdded),
        skippedCount: 0,
        updatedAtIso: new Date().toISOString(),
      });

      appendHistory({
        channel: 'whatsapp',
        label: whatsappBridge.phoneNumber || 'Sessão WhatsApp',
        status: 'completed',
        totalProcessed: waList.length,
        addedCount: estimatedAdded,
        updatedCount: Math.max(0, waList.length - estimatedAdded),
        skippedCount: 0,
        summary,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar contatos do WhatsApp.';
      setSyncProgress((prev) => ({
        ...prev,
        status: 'error',
        stageLabel: msg,
        errorMessage: msg,
        updatedAtIso: new Date().toISOString(),
      }));
      onNotify(msg, false);
    }
  };

  const progressBarTone =
    syncProgress.status === 'error'
      ? 'bg-rose-500'
      : syncProgress.status === 'completed'
        ? 'bg-teal-600 dark:bg-teal-500'
        : 'bg-teal-500 dark:bg-teal-400';

  const statusTextTone =
    syncProgress.status === 'error'
      ? 'text-rose-300'
      : syncProgress.status === 'completed'
        ? 'text-teal-600 dark:text-teal-400'
        : syncProgress.status === 'running'
          ? 'text-amber-300'
          : 'text-slate-600 dark:text-slate-300';

  const statusLabel =
    syncProgress.status === 'running'
      ? 'Sincronizando'
      : syncProgress.status === 'completed'
        ? 'Concluído'
        : syncProgress.status === 'error'
          ? 'Erro na sincronização'
          : 'Aguardando ação';

  return (
    <div className="space-y-5" data-testid="crm-import-sync-view">
      {/* 1. Live Synchronization Progress Strip */}
      <section
        aria-label="Progresso da sincronização"
        data-testid="crm-sync-progress-panel"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`inline-flex items-center gap-1.5 font-bold ${statusTextTone}`}>
                {syncProgress.status === 'running' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {syncProgress.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5" />}
                {syncProgress.status === 'error' && <AlertCircle className="h-3.5 w-3.5" />}
                <span>{statusLabel}</span>
              </span>
              {syncProgress.channel && (
                <>
                  <span className="text-[#4F7873]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-600 dark:text-slate-300 font-semibold">
                    {CHANNEL_LABELS[syncProgress.channel]}
                  </span>
                </>
              )}
              <span className="text-[#4F7873]" aria-hidden="true">
                ·
              </span>
              <span className="font-mono-num text-slate-500 dark:text-slate-400">
                {formatTimeShort(syncProgress.updatedAtIso)}
              </span>
            </div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">{syncProgress.title}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="crm-sync-progress-stage">
              {syncProgress.stageLabel}
            </p>
          </div>

          <div className="text-right shrink-0">
            <div
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100 leading-none"
              data-testid="crm-sync-progress-percent"
            >
              {syncProgress.percent}%
            </div>
            {syncProgress.totalCount > 0 && (
              <div className="text-[11px] font-mono-num tabular-nums text-slate-600 dark:text-slate-300 mt-1">
                {syncProgress.processedCount} / {syncProgress.totalCount} registros
              </div>
            )}
          </div>
        </div>

        {/* Accessible Progress Bar (compositor scaleX animation) */}
        <div
          role="progressbar"
          aria-label="Progresso da sincronização de contatos"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={syncProgress.percent}
          data-testid="crm-sync-progressbar"
          className="h-2.5 w-full overflow-hidden rounded-full bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800"
        >
          <div
            className={`h-full w-full origin-left transition-transform duration-200 ease-out ${progressBarTone}`}
            style={{ transform: `scaleX(${Math.max(0, Math.min(1, syncProgress.percent / 100))})` }}
          />
        </div>

        {/* Live Numeric Breakdown */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-0.5">
          <div className="flex flex-wrap items-center gap-2 font-mono-num tabular-nums">
            <span>
              Novos: <strong className="text-teal-600 dark:text-teal-400">{syncProgress.addedCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Atualizados: <strong className="text-slate-900 dark:text-slate-100">{syncProgress.updatedCount}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Sem alteração: <strong className="text-slate-600 dark:text-slate-300">{syncProgress.skippedCount}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenContactsList}
            className="inline-flex items-center gap-1 text-xs font-bold text-teal-700 dark:text-teal-300 hover:text-[#34D399] transition cursor-pointer whitespace-nowrap"
          >
            <span>Ver contatos no CRM ({sourceBreakdown.total})</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* 2. Primary 2-Column Workspace: CSV Import + Google Contatos Integration */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Importar Contatos via CSV */}
        <section
          aria-label="Importar contatos via arquivo CSV"
          data-testid="crm-csv-import-section"
          className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 flex flex-col justify-between gap-4"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <FileSpreadsheet className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>Importar Contatos via Arquivo CSV</span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  Envie planilhas .CSV (Excel, Google Planilhas ou exportação do Google Contatos)
                  ou arquivos vCard (.vcf) para cadastrar e atualizar sua base sem duplicar números.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadCsvTemplate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#ECFDF5] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Baixar modelo CSV</span>
              </button>
            </div>

            {/* Hidden File Input */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.vcf,.txt,text/csv,text/vcard"
              onChange={handleFileInputChange}
              data-testid="crm-sync-csv-file-input"
              aria-label="Selecionar arquivo CSV de contatos"
              className="sr-only"
            />

            {/* Primary CSV Import Button + Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingCsv(true);
              }}
              onDragLeave={() => setIsDraggingCsv(false)}
              onDrop={handleDropFile}
              className={`rounded-lg border border-dashed p-5 text-center transition ${
                isDraggingCsv
                  ? 'border-teal-500 dark:border-teal-400 bg-teal-50 dark:bg-teal-500/12'
                  : 'border-[#245355] bg-slate-50 dark:bg-[#0B1120]'
              }`}
            >
              <div className="flex flex-col items-center gap-3">
                <Upload className="h-6 w-6 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <div className="space-y-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {selectedFileName
                      ? `Arquivo carregado: ${selectedFileName}`
                      : 'Arraste um arquivo CSV aqui ou clique no botão abaixo'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Colunas automáticas: Nome · WhatsApp / Telefone · Empresa · E-mail
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="crm-csv-import-trigger-btn"
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{selectedFileName ? 'Trocar arquivo CSV' : 'Importar contatos via CSV'}</span>
                  </button>
                  {selectedFileName && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleClearCsvSelection}
                      aria-label="Limpar arquivo CSV selecionado"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-white transition cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Limpar</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Parsed CSV Preview Table */}
            {csvCandidates.length > 0 && csvPreviewSummary && (
              <div className="space-y-2.5 pt-1" data-testid="crm-csv-preview-box">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-bold text-slate-900 dark:text-slate-100">Prévia do arquivo CSV</span>
                  <span className="font-mono-num tabular-nums">
                    {csvPreviewSummary.totalParsed} detectado(s) ·{' '}
                    <strong className="text-teal-600 dark:text-teal-400">{csvPreviewSummary.addedCount} novo(s)</strong>{' '}
                    · <strong className="text-amber-300">{csvPreviewSummary.updatedCount} atualizado(s)</strong>
                  </span>
                </div>
                <div className="overflow-x-auto border-t border-b border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 pr-3 font-semibold">Nome</th>
                        <th className="py-2 pr-3 font-semibold">WhatsApp</th>
                        <th className="py-2 font-semibold">Empresa / E-mail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#142F31]">
                      {csvCandidates.slice(0, 5).map((item, index) => (
                        <tr key={`${item.phone}-${index}`}>
                          <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100">{item.name}</td>
                          <td className="py-2 pr-3 font-mono-num tabular-nums text-[#D7E7F7] whitespace-nowrap">
                            {item.phone}
                          </td>
                          <td className="py-2 text-slate-600 dark:text-slate-300 truncate max-w-[180px]">
                            {item.company || item.email || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {csvCandidates.length > 5 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Exibindo 5 de {csvCandidates.length} contato(s) prontos para importação.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-slate-600 dark:text-slate-300">
              Deduplicação automática por telefone brasileiro (com ou sem 9º dígito).
            </span>
            <button
              type="button"
              disabled={isBusy || csvCandidates.length === 0}
              onClick={handleRunCsvImport}
              data-testid="crm-csv-start-import-btn"
              className="inline-flex items-center gap-2 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isBusy && syncProgress.channel === 'csv' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>Iniciar Importação CSV</span>
            </button>
          </div>
        </section>

        {/* Right Column: Integração com Google Contatos + WhatsApp Sync */}
        <section
          aria-label="Integração com Google Contatos"
          data-testid="crm-google-integration-section"
          className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 flex flex-col justify-between gap-4"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Integração com Google Contatos
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  Conecte sua conta Google para importar contatos salvos na nuvem ou cruzar nomes,
                  empresas e e-mails com quem já conversa no seu WhatsApp.
                </p>
              </div>
              {googleUser && hasGoogleToken && (
                <button
                  type="button"
                  onClick={handleGoogleLogout}
                  title="Desconectar conta Google"
                  aria-label="Desconectar conta Google"
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-rose-500/40 hover:text-rose-300 transition cursor-pointer shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Account Connection State */}
            {!hasGoogleToken ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={googleAuthLoading || isBusy}
                    onClick={handleGoogleConnectOnly}
                    data-testid="crm-sync-google-signin-btn"
                    className="inline-flex items-center gap-2.5 rounded-lg border border-[#dadce0] bg-white px-4 py-2 text-xs font-bold text-[#1f1f1f] shadow-sm hover:bg-[#f8f9fa] transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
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
                    Somente leitura · Não altera sua agenda Google
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2.5 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-teal-700 dark:text-teal-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{googleUser?.email || 'Conta Google conectada'}</span>
                </span>
                {googleLoadedCount > 0 && (
                  <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-300">
                    {googleLoadedCount} contato(s) carregado(s)
                  </span>
                )}
              </div>
            )}

            {/* Google Sync Strategy & Trigger */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Estratégia de sincronização com Google Contatos
                <select
                  aria-label="Estratégia de sincronização com Google Contatos"
                  value={googleSyncMode}
                  onChange={(e) =>
                    setGoogleSyncMode(e.target.value as 'whatsapp_only' | 'all_with_phone')
                  }
                  disabled={isBusy}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                >
                  <option value="whatsapp_only">
                    Sincronizar apenas contatos existentes no WhatsApp
                  </option>
                  <option value="all_with_phone">
                    Importar todos os contatos do Google com telefone
                  </option>
                </select>
              </label>

              <button
                type="button"
                disabled={isBusy || googleAuthLoading}
                onClick={handleRunGoogleSync}
                data-testid="crm-google-contacts-sync-btn"
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer disabled:opacity-55 whitespace-nowrap"
              >
                {isBusy && syncProgress.channel === 'google' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Sincronizar Google Contatos</span>
              </button>
            </div>
          </div>

          {/* Integrated WhatsApp Contacts Bridge Row */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>Agenda do WhatsApp</span>
                <span className="text-[#4F7873]" aria-hidden="true">
                  ·
                </span>
                <span className={whatsappConnected ? 'text-teal-600 dark:text-teal-400' : 'text-slate-600 dark:text-slate-300'}>
                  {whatsappConnected ? 'Online' : 'Offline'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                {whatsappConnected
                  ? `${whatsappBridge.phoneNumber || 'Sessão ativa'} · ${whatsappBridge.contactsCount || 0} contato(s) detectados`
                  : 'Conecte seu WhatsApp via QR Code para sincronizar contatos automaticamente.'}
              </p>
            </div>

            {whatsappConnected ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleRunWhatsappSync}
                data-testid="crm-sync-wa-now-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/16 px-3 py-2 text-xs font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer disabled:opacity-55 whitespace-nowrap shrink-0"
              >
                {isBusy && syncProgress.channel === 'whatsapp' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>Sincronizar WhatsApp</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenWhatsappConnect}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#ECFDF5] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <QrCode className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                <span>Conectar WhatsApp</span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* 3. Base Breakdown & Recent Sync History */}
      <section
        aria-label="Resumo da base e histórico de sincronizações"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Total no CRM</div>
            <div
              className="text-xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100 mt-0.5"
              data-testid="crm-sync-total-contacts"
            >
              {sourceBreakdown.total}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Via CSV / vCard</div>
            <div
              className="text-xl font-extrabold font-mono-num tabular-nums text-teal-600 dark:text-teal-400 mt-0.5"
              data-testid="crm-sync-csv-contacts"
            >
              {sourceBreakdown.csvAndVcard}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Google Contatos</div>
            <div
              className="text-xl font-extrabold font-mono-num tabular-nums text-sky-300 mt-0.5"
              data-testid="crm-sync-google-contacts"
            >
              {sourceBreakdown.google}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">WhatsApp</div>
            <div
              className="text-xl font-extrabold font-mono-num tabular-nums text-teal-200 mt-0.5"
              data-testid="crm-sync-wa-contacts"
            >
              {sourceBreakdown.whatsapp}
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5">
          <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 mb-2.5">
            Histórico recente de importações e sincronizações
          </div>

          {syncHistory.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
              Nenhuma importação ou sincronização executada nesta sessão ainda. Importe um arquivo
              CSV ou sincronize o Google Contatos acima para acompanhar o progresso e o log aqui.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs" data-testid="crm-sync-history-table">
                <thead className="text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-4 font-semibold">Origem</th>
                    <th className="py-2 pr-4 font-semibold">Referência</th>
                    <th className="py-2 pr-4 font-semibold">Resultado</th>
                    <th className="py-2 pr-4 font-semibold">Status</th>
                    <th className="py-2 text-right font-semibold">Horário</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#142F31]">
                  {syncHistory.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-4 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {CHANNEL_LABELS[row.channel]}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300 truncate max-w-[200px]">
                        {row.label}
                      </td>
                      <td className="py-2.5 pr-4 text-[#D7E7F7]">{row.summary}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-bold ${
                            row.status === 'completed' ? 'text-teal-600 dark:text-teal-400' : 'text-rose-300'
                          }`}
                        >
                          {row.status === 'completed' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <AlertCircle className="h-3.5 w-3.5" />
                          )}
                          <span>{row.status === 'completed' ? 'Concluído' : 'Erro'}</span>
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-mono-num tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {formatTimeShort(row.finishedAtIso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
