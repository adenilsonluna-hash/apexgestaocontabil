import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileKey2,
  FileSignature,
  KeyRound,
  Layers,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AppState,
  Client,
  HostedA1CertificateMeta,
} from '../types/apex';
import {
  applyBatchSignedItemsToState,
  BatchSignableItem,
  BatchSignExecutionResult,
  BatchSignProgress,
  toggleBatchSelection,
  toggleSelectAllBatch,
} from '../utils/batchSigning';
import { runBatchA1SigningWorkflow } from '../utils/batchSigningRuntime';
import { formatDate } from '../utils/format';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import {
  createDemoHostedA1Certificate,
  listHostedA1Certificates,
} from '../utils/pdfSignatureStamp';
import { PreviewTarget } from './FilePreviewModal';
import { StatusLabel } from './StatusBadge';

interface ClientBatchSigningPanelProps {
  state: AppState;
  client: Client;
  signableItems: BatchSignableItem[];
  selectedKeys: string[];
  onChangeSelectedKeys: (nextKeys: string[]) => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
}

export function ClientBatchSigningPanel({
  state,
  client,
  signableItems,
  selectedKeys,
  onChangeSelectedKeys,
  onUpdateState,
  onPreviewFile,
  onNotify,
  onSyncFileToClientDrive,
}: ClientBatchSigningPanelProps) {
  const [hostedA1Certs, setHostedA1Certs] = useState<HostedA1CertificateMeta[]>([]);
  const [loadingCerts, setLoadingCerts] = useState(true);
  const [provisioningDemo, setProvisioningDemo] = useState(false);
  const [runningBatch, setRunningBatch] = useState(false);
  const [progress, setProgress] = useState<BatchSignProgress | null>(null);
  const [lastResult, setLastResult] = useState<BatchSignExecutionResult | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingCerts(true);
    void listHostedA1Certificates()
      .then((list) => {
        if (active) setHostedA1Certs(list);
      })
      .finally(() => {
        if (active) setLoadingCerts(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Clear completion banner when switching client
  useEffect(() => {
    setLastResult(null);
    setProgress(null);
  }, [client.id]);

  const defaultA1 = hostedA1Certs.find((c) => c.isDefault) || hostedA1Certs[0] || null;

  const pendingContractItems = signableItems.filter(
    (item) => item.kind === 'generated_contract' || item.kind === 'monthly_contract',
  );
  const unsignedPdfItems = signableItems.filter((item) => item.kind === 'client_pdf');

  const allKeys = signableItems.map((i) => i.key);
  const selectedSet = new Set(selectedKeys);
  const selectedItems = signableItems.filter((i) => selectedSet.has(i.key));
  const selectedPdfCount = selectedItems.filter((i) => i.kind === 'client_pdf').length;
  const allSelected = allKeys.length > 0 && allKeys.every((k) => selectedSet.has(k));

  const handleLoadDemoA1 = async () => {
    setProvisioningDemo(true);
    try {
      const holderName = state.config.prest.contador || state.config.prest.nome || 'Escritório Contábil';
      const digits = (state.config.prest.cpf || '').replace(/\D/g, '');
      await createDemoHostedA1Certificate({
        holderName,
        documentDigits: digits || undefined,
        label: `Certificado A1 — ${state.config.prest.nome}`,
      });
      const updated = await listHostedA1Certificates();
      setHostedA1Certs(updated);
      onNotify(
        'Certificado A1 de homologação carregado no cofre seguro. Assinatura em lote liberada.',
        true,
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Não foi possível carregar o certificado A1.',
      );
    } finally {
      setProvisioningDemo(false);
    }
  };

  const handleRunBatchA1Sign = async () => {
    if (!defaultA1) {
      onNotify('Configure ou carregue um Certificado A1 antes de assinar em lote.');
      return;
    }
    if (selectedItems.length === 0) {
      onNotify('Selecione ao menos um contrato ou documento PDF pendente para assinar.');
      return;
    }

    setRunningBatch(true);
    setLastResult(null);
    setProgress({
      currentIndex: 1,
      total: selectedItems.length,
      currentTitle: selectedItems[0].title,
      completedCount: 0,
      failedCount: 0,
    });

    try {
      const result = await runBatchA1SigningWorkflow({
        state,
        items: selectedItems,
        certificate: defaultA1,
        onProgress: setProgress,
      });

      if (result.succeeded.length > 0) {
        const protocols = result.succeeded.map((s) => s.protocolo).join(', ');
        onUpdateState(
          (prev) => applyBatchSignedItemsToState(prev, result.succeeded),
          `Assinou em lote ${result.succeeded.length} documento(s)/contrato(s) de ${client.nome} com Certificado A1 (${protocols})`,
        );

        if (onSyncFileToClientDrive) {
          for (const entry of result.succeeded) {
            void onSyncFileToClientDrive({
              clientId: client.id,
              filename: entry.signedFileName,
              blob: entry.signedPdfBlob,
              description: entry.signedDocItem.desc || `Assinado em lote (A1) — ${client.nome}`,
              onSynced: (driveFile) => {
                onUpdateState((prev) => ({
                  ...prev,
                  d: prev.d.map((d) =>
                    d.id === entry.signedDocItem.id
                      ? {
                          ...d,
                          driveFileId: driveFile.id,
                          driveWebViewLink: driveFile.webViewLink,
                        }
                      : d,
                  ),
                }));
              },
            });
          }
        }
      }

      // Keep only failed items selected so the user can retry if needed
      const failedKeys = result.failed.map((f) => f.item.key);
      onChangeSelectedKeys(failedKeys);
      setLastResult(result);

      if (result.failed.length === 0) {
        onNotify(
          `${result.succeeded.length} contrato(s)/documento(s) assinado(s) em lote com Certificado A1. PDFs assinados e auditorias salvos no dossiê.`,
          true,
        );
      } else if (result.succeeded.length > 0) {
        onNotify(
          `Lote concluído com alertas: ${result.succeeded.length} assinado(s) e ${result.failed.length} com falha.`,
        );
      } else {
        onNotify(
          `Não foi possível assinar os itens selecionados: ${result.failed[0]?.error || 'erro inesperado'}.`,
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Erro ao processar assinatura em lote com Certificado A1.',
      );
    } finally {
      setRunningBatch(false);
    }
  };

  // If nothing is pending AND no completion summary is showing, show a compact status strip
  if (signableItems.length === 0 && !lastResult) {
    return (
      <section className="rounded-xl border border-[#DCE7EE] dark:border-[#1E364A] bg-white dark:bg-[#111F36] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <ShieldCheck className="h-4 w-4 text-[#0E7A5C] dark:text-[#4CC38A] shrink-0" />
          <div>
            <span className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Seleção em Lote — Assinatura Digital A1:
            </span>{' '}
            <span className="text-[#4B5A73] dark:text-[#B3BFD3]">
              Todos os contratos e PDFs deste cliente já estão assinados.
            </span>
          </div>
        </div>
        {defaultA1 && (
          <span className="text-[11px] font-bold text-[#0E7A5C] dark:text-[#4CC38A]">
            A1 ativo: {defaultA1.label}
          </span>
        )}
      </section>
    );
  }

  const progressPct =
    progress && progress.total > 0
      ? Math.min(
          100,
          Math.round(((progress.completedCount + progress.failedCount) / progress.total) * 100),
        )
      : 0;

  return (
    <section
      aria-label="Seleção em lote para assinatura digital A1"
      className="rounded-xl border border-[#CFE0E8] dark:border-[#1F3A4E] bg-white dark:bg-[#111F36] overflow-hidden shadow-2xs"
    >
      {/* Header Bar */}
      <div className="px-4 py-3.5 bg-gradient-to-r from-[#091F38] via-[#0B3549] to-[#0E5E52] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-4 w-4 text-[#5EEAD4] shrink-0" />
            <h3 className="text-sm font-extrabold tracking-tight">
              Seleção em Lote — Assinatura Digital A1
            </h3>
            {signableItems.length > 0 && (
              <span className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-bold text-[#E6FFFA]">
                {signableItems.length} pendente(s)
              </span>
            )}
          </div>
          <p className="text-xs text-[#C8E3EA]">
            Selecione múltiplos contratos pendentes (ou PDFs das pastas abaixo) e assine todos de uma só vez usando o Certificado A1 hospedado.
          </p>
        </div>

        {/* Active A1 Certificate Status / Quick Provision */}
        <div className="flex flex-wrap items-center gap-2">
          {loadingCerts ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#C8E3EA]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Verificando cofre A1...
            </span>
          ) : defaultA1 ? (
            <div className="rounded-lg bg-white/12 border border-white/20 px-3 py-1.5 text-left">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#5EEAD4]">
                <KeyRound className="h-3 w-3" />
                Certificado A1 carregado (automático)
              </div>
              <div className="text-[11px] text-white/90 truncate max-w-[260px]">
                {defaultA1.label} · Val. {formatDate(defaultA1.validToIso.slice(0, 10))}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-[#FDE68A]">
                Nenhum Certificado A1 carregado
              </span>
              <button
                type="button"
                disabled={provisioningDemo}
                onClick={() => void handleLoadDemoA1()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4A437] hover:brightness-105 text-[#1A1305] px-3 py-1.5 text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                <FileKey2 className="h-3.5 w-3.5" />
                {provisioningDemo ? 'Carregando A1...' : 'Carregar A1 de homologação (teste)'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Action Toolbar */}
      {signableItems.length > 0 && (
        <div className="px-4 py-3 bg-[#F6F9FC] dark:bg-[#0D1A2D] border-b border-[#E0E4EC] dark:border-[#22314D] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
              <input
                type="checkbox"
                aria-label="Selecionar todos os contratos e PDFs pendentes"
                checked={allSelected}
                disabled={runningBatch}
                onChange={() => onChangeSelectedKeys(toggleSelectAllBatch(selectedKeys, allKeys))}
                className="h-4 w-4 rounded accent-[#0E7A5C] cursor-pointer"
              />
              <span>
                {allSelected
                  ? `Desmarcar todos (${allKeys.length})`
                  : `Selecionar todos os pendentes (${allKeys.length})`}
              </span>
            </label>

            {selectedKeys.length > 0 && (
              <button
                type="button"
                disabled={runningBatch}
                onClick={() => onChangeSelectedKeys([])}
                className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:underline cursor-pointer disabled:opacity-50"
              >
                Limpar seleção
              </button>
            )}

            {selectedPdfCount > 0 && (
              <span className="text-[11px] font-bold text-[#0B4A6B] dark:text-[#66CBE0]">
                + {selectedPdfCount} PDF(s) marcado(s) nas pastas abaixo
              </span>
            )}
          </div>

          <button
            type="button"
            disabled={runningBatch || selectedItems.length === 0 || !defaultA1}
            onClick={() => void handleRunBatchA1Sign()}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#082A44] via-[#0B5461] to-[#0E7A5C] hover:brightness-105 text-white px-4 py-2 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition"
          >
            {runningBatch ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Assinando {progress?.currentIndex || 1} de {progress?.total || selectedItems.length}...
              </>
            ) : (
              <>
                <FileSignature className="h-3.5 w-3.5" />
                {selectedItems.length > 0
                  ? `Assinar ${selectedItems.length} selecionado(s) com Certificado A1`
                  : 'Assinar selecionados com Certificado A1'}
              </>
            )}
          </button>
        </div>
      )}

      {/* Live Progress Bar */}
      {runningBatch && progress && (
        <div className="px-4 py-3 bg-[#EDF8F4] dark:bg-[#0C2622] border-b border-[#BDE3D5] dark:border-[#1B4A41] space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#0B5A47] dark:text-[#5EEAD4]">
            <span className="truncate">
              Processando {progress.currentIndex} de {progress.total}: {progress.currentTitle}
            </span>
            <span className="font-mono-num shrink-0">{progressPct}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#D1ECE3] dark:bg-[#173A34] overflow-hidden">
            <div
              className="h-full bg-[#0E7A5C] transition-all duration-300"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Completion Summary Banner */}
      {lastResult && (
        <div
          className={`px-4 py-3 border-b ${
            lastResult.failed.length === 0
              ? 'bg-[#EEF9F3] dark:bg-[#0D2720] border-[#BBE5D0] dark:border-[#1C4A3B]'
              : 'bg-[#FFF7ED] dark:bg-[#2B1F11] border-[#F6CFA2] dark:border-[#5C3D18]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                {lastResult.failed.length === 0 ? (
                  <CheckCircle2 className="h-4 w-4 text-[#0E7A5C] dark:text-[#4CC38A] shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-[#B86E00] dark:text-[#FBBF24] shrink-0" />
                )}
                <span>
                  Lote processado: {lastResult.succeeded.length} de {lastResult.total} assinado(s) com Certificado A1
                  {lastResult.failed.length > 0 ? ` · ${lastResult.failed.length} falha(s)` : ''}
                </span>
              </div>

              {lastResult.succeeded.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {lastResult.succeeded.map((entry) => (
                    <div
                      key={entry.protocolo}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#BBE5D0] dark:border-[#245A48] bg-white dark:bg-[#112622] px-2.5 py-1 text-[11px]"
                    >
                      <span className="font-mono-num font-extrabold text-[#0E7A5C] dark:text-[#5EEAD4]">
                        {entry.protocolo}
                      </span>
                      <span className="text-[#4B5A73] dark:text-[#B3BFD3] truncate max-w-[190px]">
                        {entry.item.contractRef}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewFile({
                            mode: 'preview',
                            name: entry.signedDocItem.nome,
                            url: entry.signedDocItem.url,
                            aid: entry.signedDocItem.aid,
                          })
                        }
                        className="inline-flex items-center gap-0.5 font-bold text-[#0B4A6B] dark:text-[#66CBE0] hover:underline cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        PDF
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {lastResult.failed.length > 0 && (
                <ul className="text-[11px] text-[#B03A2E] dark:text-[#F07B6E] space-y-0.5">
                  {lastResult.failed.map((f) => (
                    <li key={f.item.key}>
                      {f.item.title}: {f.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <button
              type="button"
              aria-label="Fechar resumo da assinatura em lote"
              onClick={() => setLastResult(null)}
              className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Pending Contracts List for Batch Selection */}
      {pendingContractItems.length > 0 && (
        <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
          {pendingContractItems.map((item) => {
            const isChecked = selectedSet.has(item.key);
            return (
              <label
                key={item.key}
                className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 cursor-pointer transition ${
                  isChecked
                    ? 'bg-[#EDF8F4] dark:bg-[#102927]'
                    : 'hover:bg-[#F8FAFD] dark:hover:bg-[#14253D]'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${item.title} para assinatura em lote`}
                    checked={isChecked}
                    disabled={runningBatch}
                    onChange={() =>
                      onChangeSelectedKeys(toggleBatchSelection(selectedKeys, item.key))
                    }
                    className="mt-0.5 h-4 w-4 rounded accent-[#0E7A5C] cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#E9F2F8] dark:bg-[#173044] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#0B4A6B] dark:text-[#66CBE0]">
                        {item.kind === 'generated_contract' ? 'Contrato Societário' : 'Contrato Honorários'}
                      </span>
                      <span className="text-xs sm:text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                        {item.title}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                      {item.subtitle}
                    </div>
                  </div>
                </div>

                <div className="shrink-0">
                  <StatusLabel
                    tone={item.existingSignature?.status === 'pendente_assinatura' ? 'warning' : 'neutral'}
                    label={
                      item.existingSignature?.status === 'pendente_assinatura'
                        ? 'Aguardando assinatura'
                        : 'Pendente A1'
                    }
                  />
                </div>
              </label>
            );
          })}
        </div>
      )}

      {/* Helpful footer note when unsigned PDFs exist in document folders below */}
      {unsignedPdfItems.length > 0 && (
        <div className="px-4 py-2.5 bg-[#F8FAFD] dark:bg-[#0D192D] border-t border-[#E0E4EC] dark:border-[#22314D] text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
          Você também pode marcar os {unsignedPdfItems.length} documento(s) PDF sem assinatura diretamente nas categorias abaixo para incluí-los neste lote.
        </div>
      )}
    </section>
  );
}
