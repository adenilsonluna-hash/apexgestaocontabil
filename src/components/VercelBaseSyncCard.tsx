import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  GitBranch,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { AppState, LocalUser } from '../types/apex';
import { brl, formatDate, formatFileSize } from '../utils/format';
import {
  computeBackupSummary,
  exportAllStoredBlobs,
  triggerDownload,
} from '../utils/storage';
import {
  buildVercelDeploymentSnapshot,
  getAppliedVercelSnapshotMeta,
  loadPreSyncRollbackBackup,
  parseVercelSnapshotOrBackup,
  setAppliedVercelSnapshotMeta,
  VERCEL_BASE_PUBLIC_PATH,
} from '../utils/vercelBaseSync';

interface ServerVercelBaseStatus {
  writable: boolean;
  enabled: boolean;
  snapshotId: string | null;
  exportedAt: string | null;
  label: string | null;
  sizeBytes?: number;
  summary: {
    clients: number;
    entries: number;
    payablesCount: number;
    receivablesCount: number;
    contracts: number;
    documents: number;
    authUsersCount: number;
    embeddedBlobsCount: number;
  } | null;
}

interface VercelBaseSyncCardProps {
  state: AppState;
  authUsers: LocalUser[];
  canConfigure: boolean;
  onSelectLocalFileToReplace: () => void;
  onPrepareRestoreFromRaw: (fileName: string, rawText: string) => void;
  onRollbackPreSync?: () => void;
  onAuditAction: (action: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function VercelBaseSyncCard({
  state,
  authUsers,
  canConfigure,
  onSelectLocalFileToReplace,
  onPrepareRestoreFromRaw,
  onRollbackPreSync,
  onAuditAction,
  onNotify,
}: VercelBaseSyncCardProps) {
  const [serverStatus, setServerStatus] = useState<ServerVercelBaseStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [busyAction, setBusyAction] = useState<'write' | 'download' | 'reimport' | null>(null);
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [rollbackMeta, setRollbackMeta] = useState(() => loadPreSyncRollbackBackup());

  const currentSummary = useMemo(
    () => computeBackupSummary(state, authUsers),
    [state, authUsers],
  );
  const appliedMeta = useMemo(
    () => getAppliedVercelSnapshotMeta(),
    [state.t, serverStatus?.snapshotId],
  );

  const fetchServerStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/deploy/vercel-base-status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as ServerVercelBaseStatus & { ok?: boolean };
        setServerStatus({
          writable: Boolean(data.writable),
          enabled: Boolean(data.enabled),
          snapshotId: data.snapshotId || null,
          exportedAt: data.exportedAt || null,
          label: data.label || null,
          sizeBytes: data.sizeBytes,
          summary: data.summary || null,
        });
      }
    } catch {
      setServerStatus(null);
    } finally {
      setLoadingStatus(false);
      setRollbackMeta(loadPreSyncRollbackBackup());
    }
  }, []);

  useEffect(() => {
    void fetchServerStatus();
  }, [fetchServerStatus]);

  const buildCompletePackage = async () => {
    const exportedBlobs = await exportAllStoredBlobs();
    const built = buildVercelDeploymentSnapshot(state, authUsers, {
      embeddedBlobs: exportedBlobs.blobs,
      sourceOrigin: window.location.origin,
      label:
        snapshotLabel.trim() ||
        `Base atual (${currentSummary.clients} empresas · ${currentSummary.receivablesCount} a receber · ${currentSummary.payablesCount} a pagar)`,
    });
    return { built, exportedBlobs };
  };

  const handleWriteToProject = async () => {
    if (!canConfigure) {
      onNotify('Você não tem permissão para gravar a base de publicação do sistema.');
      return;
    }
    setBusyAction('write');
    try {
      const { built, exportedBlobs } = await buildCompletePackage();
      const res = await fetch('/api/deploy/write-vercel-base', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({ snapshotJson: built.json }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        sizeBytes?: number;
      };
      if (!res.ok || !data.ok) {
        onNotify(
          data.error ||
            'Não foi possível gravar diretamente no projeto. Use "Baixar apex-vercel-base.json".',
        );
        return;
      }

      // Mark this exact snapshot as already applied in the current browser so reloading here won't overwrite new edits
      setAppliedVercelSnapshotMeta(built.meta.snapshotId, built.meta.exportedAt);
      onAuditAction(
        `Gravou base completa para publicação GitHub/Vercel (${built.summary.clients} empresas, ${built.summary.receivablesCount} a receber, ${built.summary.payablesCount} a pagar, ${exportedBlobs.exportedCount} anexo(s))`,
      );
      onNotify(
        `Base gravada no projeto (${formatFileSize(data.sizeBytes || built.json.length)})! Agora basta enviar ao GitHub/Vercel para substituir automaticamente a base antiga.`,
        true,
      );
      await fetchServerStatus();
    } catch {
      onNotify('Falha ao gravar a base no projeto. Tente baixar o arquivo apex-vercel-base.json.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSnapshot = async () => {
    setBusyAction('download');
    try {
      const { built, exportedBlobs } = await buildCompletePackage();
      const blob = new Blob([built.json], { type: 'application/json;charset=utf-8' });
      await triggerDownload('apex-vercel-base.json', blob);
      onAuditAction(
        `Exportou pacote completo apex-vercel-base.json (${built.summary.clients} empresas, ${built.summary.receivablesCount} a receber, ${built.summary.payablesCount} a pagar, ${exportedBlobs.exportedCount} anexo(s))`,
      );
      onNotify(
        `Arquivo apex-vercel-base.json baixado com todos os dados atuais (${built.summary.clients} empresas e ${built.summary.receivablesCount + built.summary.payablesCount} contas financeiras).`,
        true,
      );
    } catch {
      onNotify('Não foi possível gerar o arquivo apex-vercel-base.json.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleForceReimportPublished = async () => {
    setBusyAction('reimport');
    try {
      const res = await fetch(`${VERCEL_BASE_PUBLIC_PATH}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        onNotify('Nenhum arquivo publicado apex-vercel-base.json encontrado neste servidor.');
        return;
      }
      const rawText = await res.text();
      const parsed = parseVercelSnapshotOrBackup(rawText);
      if (!parsed.ok) {
        onNotify(parsed.error);
        return;
      }
      onPrepareRestoreFromRaw(
        `apex-vercel-base.json (${parsed.vercelMeta?.snapshotId || 'publicado'})`,
        rawText,
      );
    } catch {
      onNotify('Não foi possível consultar a base publicada no servidor.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      data-testid="vercel-base-sync-card"
      className="rounded-xl border border-teal-500/35 bg-white dark:bg-[#111F36] p-5 space-y-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-teal-600/15 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
            <GitBranch className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Publicação na Vercel via GitHub — Carregar Dados Atuais e Substituir Base Antiga
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] max-w-3xl">
              Empacota 100% das informações já preenchidas hoje no sistema (clientes, contas a
              pagar, contas a receber, contratos, fornecedores, DP/folha, contábil, fiscal,
              documentos, anexos e usuários) para substituir automaticamente os dados antigos ao
              publicar na Vercel.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchServerStatus()}
          disabled={loadingStatus}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${loadingStatus ? 'animate-spin' : ''}`} />
          <span>Atualizar status</span>
        </button>
      </div>

      {/* Live inventory of everything currently filled in this browser */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
        <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2">
          <span className="block text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
            Clientes / Empresas
          </span>
          <strong className="text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
            {currentSummary.clients}
          </strong>
        </div>
        <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2">
          <span className="block text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
            Contas a Receber
          </span>
          <strong className="text-sm font-mono-num text-emerald-700 dark:text-emerald-300">
            {currentSummary.receivablesCount}
          </strong>
          <span className="block text-[10px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
            {brl(currentSummary.totalReceivablesValue)}
          </span>
        </div>
        <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2">
          <span className="block text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
            Contas a Pagar
          </span>
          <strong className="text-sm font-mono-num text-rose-700 dark:text-rose-300">
            {currentSummary.payablesCount}
          </strong>
          <span className="block text-[10px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
            {brl(currentSummary.totalPayablesValue)}
          </span>
        </div>
        <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2">
          <span className="block text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
            Contratos / Fornec.
          </span>
          <strong className="text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
            {currentSummary.contracts} · {currentSummary.suppliers}
          </strong>
        </div>
        <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2">
          <span className="block text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
            Contábil / Fiscal / DP
          </span>
          <strong className="text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
            {currentSummary.journalEntries} · {currentSummary.fiscalInvoices} ·{' '}
            {currentSummary.employees}
          </strong>
        </div>
        <div className="rounded-xl bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-2">
          <span className="block text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
            Docs / Usuários
          </span>
          <strong className="text-sm font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
            {currentSummary.documents} · {authUsers.length}
          </strong>
        </div>
      </div>

      {/* Published snapshot status banner */}
      <div
        data-testid="vercel-base-status-banner"
        className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
          serverStatus?.enabled
            ? 'border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-950/25 text-emerald-900 dark:text-emerald-200'
            : 'border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/25 text-amber-950 dark:text-amber-200'
        }`}
      >
        <div className="space-y-0.5">
          {serverStatus?.enabled && serverStatus.summary ? (
            <>
              <div className="font-extrabold flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Base pronta para publicação na Vercel ({serverStatus.snapshotId})
                </span>
              </div>
              <div className="text-[11px] opacity-90">
                {serverStatus.summary.clients} empresas · {serverStatus.summary.receivablesCount} a
                receber · {serverStatus.summary.payablesCount} a pagar ·{' '}
                {serverStatus.summary.contracts} contratos · {serverStatus.summary.documents} docs ·{' '}
                {serverStatus.summary.authUsersCount} usuário(s)
                {serverStatus.exportedAt
                  ? ` · Gravada em ${formatDate(serverStatus.exportedAt.slice(0, 10))}`
                  : ''}
                {serverStatus.sizeBytes ? ` (${formatFileSize(serverStatus.sizeBytes)})` : ''}
              </div>
            </>
          ) : (
            <>
              <div className="font-extrabold">
                Nenhuma base personalizada gravada ainda no pacote de publicação do GitHub/Vercel.
              </div>
              <div className="text-[11px] opacity-90">
                Clique em{' '}
                <strong>
                  {serverStatus?.writable
                    ? 'Gravar base atual no projeto para GitHub / Vercel'
                    : 'Baixar apex-vercel-base.json'}
                </strong>{' '}
                para capturar os dados preenchidos hoje e substituir automaticamente a base antiga
                quando o site abrir na Vercel.
              </div>
            </>
          )}
        </div>

        {appliedMeta.snapshotId && (
          <span className="text-[11px] font-mono-num opacity-85">
            Última base aplicada neste navegador: <strong>{appliedMeta.snapshotId}</strong>
          </span>
        )}
      </div>

      {/* Optional label + action buttons */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2.5 items-end">
          <label className="block">
            <span className="block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] mb-1">
              Identificação da atualização (opcional)
            </span>
            <input
              type="text"
              data-testid="vercel-base-label-input"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="Ex.: Base oficial completa com clientes e contas a pagar/receber"
              className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {serverStatus?.writable && (
            <button
              type="button"
              data-testid="btn-write-vercel-base"
              disabled={!canConfigure || busyAction !== null}
              onClick={() => void handleWriteToProject()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
            >
              <CloudUpload className="h-3.5 w-3.5" />
              <span>
                {busyAction === 'write'
                  ? 'Gravando base completa...'
                  : 'Gravar base atual no projeto para GitHub / Vercel'}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="btn-download-vercel-base"
            disabled={busyAction !== null}
            onClick={() => void handleDownloadSnapshot()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {busyAction === 'download'
                ? 'Empacotando dados...'
                : 'Baixar apex-vercel-base.json'}
            </span>
          </button>

          <button
            type="button"
            data-testid="btn-import-replace-base"
            disabled={busyAction !== null}
            onClick={onSelectLocalFileToReplace}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F1F3F9] dark:bg-[#17263F] px-4 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Substituir base atual por arquivo (.json)</span>
          </button>

          {serverStatus?.enabled && (
            <button
              type="button"
              data-testid="btn-force-sync-vercel-base"
              disabled={busyAction !== null}
              onClick={() => void handleForceReimportPublished()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500/40 bg-teal-50 dark:bg-teal-950/30 text-teal-800 dark:text-teal-200 px-3.5 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${busyAction === 'reimport' ? 'animate-spin' : ''}`}
              />
              <span>Forçar reimportação da base publicada</span>
            </button>
          )}

          {rollbackMeta && onRollbackPreSync && (
            <button
              type="button"
              data-testid="btn-rollback-pre-sync"
              onClick={() => {
                onRollbackPreSync();
                setRollbackMeta(loadPreSyncRollbackBackup());
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 px-3.5 py-2 text-xs font-bold hover:brightness-95 transition cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>
                Desfazer última substituição ({rollbackMeta.summary.clients} empresas)
              </span>
            </button>
          )}
        </div>
      </div>

      <div className="rounded-xl bg-[#F8FAFD] dark:bg-[#0D192D] border border-[#E0E4EC] dark:border-[#22314D] px-3.5 py-2.5 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] space-y-1">
        <p className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
          Como funciona a substituição automática na Vercel:
        </p>
        <p>
          1. Aqui no ambiente onde seus dados estão preenchidos, clique em{' '}
          <strong>Gravar base atual no projeto para GitHub / Vercel</strong> (ou baixe{' '}
          <code>apex-vercel-base.json</code> e coloque na pasta <code>public/</code> do repositório
          GitHub).
        </p>
        <p>
          2. Ao enviar ao GitHub e publicar na Vercel, todo navegador que abrir o sistema na Vercel
          detecta automaticamente a nova versão e <strong>substitui a base antiga</strong> com todos
          os clientes, contas a pagar, contas a receber, contratos, usuários e documentos atuais.
        </p>
        <p>
          3. Se preferir atualizar a Vercel na hora sem novo deploy, basta clicar em{' '}
          <strong>Substituir base atual por arquivo (.json)</strong> diretamente no site da Vercel.
        </p>
      </div>
    </section>
  );
}
