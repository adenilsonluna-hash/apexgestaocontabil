import { ChangeEvent, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileStack,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatFileSize } from '../utils/format';
import type {
  StudioBatchItemExecutionState,
  StudioBatchProgress,
  StudioBatchQueueItem,
} from '../utils/studioBatchSigning';

interface StudioBatchQueuePanelProps {
  availableItems: StudioBatchQueueItem[];
  selectedIds: string[];
  previewItemId: string;
  running: boolean;
  progress: StudioBatchProgress | null;
  itemStates: Record<string, StudioBatchItemExecutionState>;
  onToggleItem: (itemId: string) => void;
  onToggleSelectAll: () => void;
  onAddLocalFiles: (files: FileList) => void;
  onRemoveLocalItem: (itemId: string) => void;
  onClearLocalItems: () => void;
  onSelectPreviewItem: (itemId: string) => void;
  onDownloadSignedItem: (state: StudioBatchItemExecutionState) => void;
  onPreviewSignedItem: (state: StudioBatchItemExecutionState) => void;
}

const KIND_LABELS: Record<StudioBatchQueueItem['kind'], string> = {
  generated_contract: 'Contrato',
  monthly_contract: 'Honorários',
  client_pdf: 'PDF da empresa',
  local_pdf: 'Arquivo local',
};

export function StudioBatchQueuePanel({
  availableItems,
  selectedIds,
  previewItemId,
  running,
  progress,
  itemStates,
  onToggleItem,
  onToggleSelectAll,
  onAddLocalFiles,
  onRemoveLocalItem,
  onClearLocalItems,
  onSelectPreviewItem,
  onDownloadSignedItem,
  onPreviewSignedItem,
}: StudioBatchQueuePanelProps) {
  const multiFileRef = useRef<HTMLInputElement>(null);
  const selectedSet = new Set(selectedIds);
  const allSelected =
    availableItems.length > 0 && availableItems.every((item) => selectedSet.has(item.id));
  const localCount = availableItems.filter((i) => i.kind === 'local_pdf').length;

  const handleMultiInput = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      onAddLocalFiles(files);
    }
    e.target.value = '';
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.min(
          100,
          Math.round(((progress.completedCount + progress.failedCount) / progress.total) * 100),
        )
      : 0;

  return (
    <div
      data-testid="studio-batch-queue"
      className="mx-5 mt-4 rounded-xl border border-[#CFE0EA] dark:border-[#1E3B4C] bg-[#F8FBFC] dark:bg-[#091622] overflow-hidden"
    >
      {/* Header Toolbar */}
      <div className="px-4 py-3 border-b border-[#DCE7EE] dark:border-[#1B3647] flex flex-wrap items-center justify-between gap-2.5 bg-white/80 dark:bg-[#0C1D2E]/80">
        <div className="flex items-center gap-2">
          <FileStack className="h-4 w-4 text-[#0E7A5C] dark:text-[#2DD4BF] shrink-0" />
          <div>
            <div className="text-xs font-extrabold text-[#071B2D] dark:text-[#EDF4F8]">
              Fila de Assinatura em Lote
            </div>
            <div className="text-[11px] text-[#475A6E] dark:text-[#96B4C6]">
              <strong data-testid="batch-selected-count">{selectedIds.length}</strong> de{' '}
              {availableItems.length} arquivo(s) selecionado(s) · A mesma configuração e posição no
              PDF será aplicada sequencialmente a todos.
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={multiFileRef}
            type="file"
            multiple
            accept=".pdf,application/pdf"
            aria-label="Selecionar múltiplos arquivos PDF"
            data-testid="batch-multi-file-input"
            onChange={handleMultiInput}
            className="hidden"
          />
          <button
            type="button"
            disabled={running}
            data-testid="batch-add-files-btn"
            onClick={() => multiFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0B4A6B]/40 bg-[#EEF6FA] dark:bg-[#0B2334] px-3 py-1.5 text-xs font-bold text-[#0B4A6B] dark:text-[#66CBE0] hover:brightness-95 cursor-pointer disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Selecionar múltiplos PDFs
          </button>

          {availableItems.length > 0 && (
            <button
              type="button"
              disabled={running}
              data-testid="batch-toggle-all-btn"
              onClick={onToggleSelectAll}
              className="rounded-lg border border-[#CFE0EA] dark:border-[#1E3B4C] bg-white dark:bg-[#0E2030] px-2.5 py-1.5 text-xs font-bold text-[#071B2D] dark:text-[#E8F4F8] hover:border-[#0E7A5C] cursor-pointer disabled:opacity-50"
            >
              {allSelected ? 'Desmarcar todos' : 'Selecionar todos'}
            </button>
          )}

          {localCount > 0 && (
            <button
              type="button"
              disabled={running}
              onClick={onClearLocalItems}
              className="rounded-lg border border-[#E6C7C4] dark:border-[#4F2323] bg-white dark:bg-[#231015] px-2.5 py-1.5 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] cursor-pointer disabled:opacity-50"
            >
              Limpar locais ({localCount})
            </button>
          )}
        </div>
      </div>

      {/* Live Sequential Progress Bar */}
      {progress && (running || progress.completedCount + progress.failedCount > 0) && (
        <div
          data-testid="batch-progress-bar"
          className="px-4 py-2.5 border-b border-[#DCE7EE] dark:border-[#1B3647] bg-[#EEF8F4] dark:bg-[#0B241E] space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#0B5A45] dark:text-[#5EEAD4] inline-flex items-center gap-1.5">
              {running ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Assinando {progress.currentIndex} de {progress.total}: {progress.currentFileName}
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Processamento em lote concluído ({progress.completedCount} de {progress.total}{' '}
                  assinado(s))
                </>
              )}
            </span>
            <span className="font-mono-num text-[11px] font-extrabold text-[#0B5A45] dark:text-[#86EFAC]">
              {progressPct}%
              {progress.failedCount > 0 ? ` · ${progress.failedCount} erro(s)` : ''}
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-[#D1ECE3] dark:bg-[#13382F] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#0B4A6B] to-[#0E7A5C] transition-all duration-300"
              style={{ width: `${Math.max(running ? 8 : 0, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Queue Rows */}
      {availableItems.length === 0 ? (
        <div className="p-5 text-center space-y-2">
          <p className="text-xs text-[#475A6E] dark:text-[#A9C0D1]">
            Nenhum documento encontrado para esta empresa. Selecione múltiplos arquivos PDF do seu
            computador para assinar em lote.
          </p>
          <button
            type="button"
            onClick={() => multiFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-bold cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Escolher arquivos PDF (.pdf)
          </button>
        </div>
      ) : (
        <div className="divide-y divide-[#E3EDF2] dark:divide-[#173041] max-h-64 overflow-y-auto">
          {availableItems.map((item) => {
            const checked = selectedSet.has(item.id);
            const isPreviewed = previewItemId === item.id;
            const execState = itemStates[item.id];
            return (
              <div
                key={item.id}
                data-testid="batch-queue-row"
                data-item-status={execState?.status || 'pendente'}
                className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs transition ${
                  isPreviewed
                    ? 'bg-[#EAF5F2] dark:bg-[#0E2823]'
                    : 'hover:bg-white/70 dark:hover:bg-[#0D2131]'
                }`}
              >
                <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={running}
                    aria-label={`Selecionar ${item.fileName}`}
                    onChange={() => onToggleItem(item.id)}
                    className="h-4 w-4 rounded border-[#B7CCD9] text-[#0E7A5C] focus:ring-[#0E7A5C] cursor-pointer"
                  />
                  <FileText className="h-3.5 w-3.5 text-[#0B4A6B] dark:text-[#58C4DC] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-bold text-[#071B2D] dark:text-[#EDF4F8] truncate">
                      {item.fileName}
                    </div>
                    <div className="text-[11px] text-[#475A6E] dark:text-[#96B4C6] truncate">
                      {KIND_LABELS[item.kind]}
                      {item.kind !== 'local_pdf' && item.label !== item.fileName
                        ? ` · ${item.contractRef}`
                        : ''}
                      {typeof item.fileSizeBytes === 'number'
                        ? ` · ${formatFileSize(item.fileSizeBytes)}`
                        : ''}
                    </div>
                  </div>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  {execState?.status === 'assinando' && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#E0F2FE] dark:bg-[#0E2A3D] px-2 py-0.5 text-[10px] font-bold text-[#0B4A6B] dark:text-[#7CD4E8]">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Assinando...
                    </span>
                  )}

                  {execState?.status === 'assinado' && (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#DCFCE7] dark:bg-[#0D2B22] px-2 py-0.5 text-[10px] font-extrabold text-[#0E7A5C] dark:text-[#5EEAD4] font-mono-num">
                        <CheckCircle2 className="h-3 w-3" />
                        {execState.protocolo}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPreviewSignedItem(execState)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B4A6B] dark:text-[#66CBE0] hover:underline cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        Ver
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadSignedItem(execState)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0E7A5C] dark:text-[#5EEAD4] hover:underline cursor-pointer"
                      >
                        <Download className="h-3 w-3" />
                        Baixar
                      </button>
                    </>
                  )}

                  {execState?.status === 'erro' && (
                    <span
                      title={execState.error}
                      className="inline-flex items-center gap-1 rounded-md bg-[#FEE2E2] dark:bg-[#3B1518] px-2 py-0.5 text-[10px] font-bold text-[#B91C1C] dark:text-[#FCA5A5] max-w-[180px] truncate"
                    >
                      <AlertCircle className="h-3 w-3 shrink-0" />
                      {execState.error || 'Erro ao assinar'}
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={running}
                    onClick={() => onSelectPreviewItem(item.id)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold cursor-pointer transition ${
                      isPreviewed
                        ? 'bg-[#0E7A5C] text-white'
                        : 'border border-[#CFE0EA] dark:border-[#1E3B4C] text-[#475A6E] dark:text-[#A9C0D1] hover:text-[#071B2D] dark:hover:text-white'
                    }`}
                  >
                    {isPreviewed ? 'Visualizando' : 'Ver no PDF'}
                  </button>

                  {item.kind === 'local_pdf' && (
                    <button
                      type="button"
                      disabled={running}
                      aria-label={`Remover ${item.fileName}`}
                      onClick={() => onRemoveLocalItem(item.id)}
                      className="text-[#B03A2E] dark:text-[#F07B6E] hover:opacity-80 cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
