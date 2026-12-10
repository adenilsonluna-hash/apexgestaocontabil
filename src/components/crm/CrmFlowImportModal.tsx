import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileJson,
  Upload,
  X,
} from 'lucide-react';
import type { CrmLeadFlow } from '../../types/crmApex';
import { getFlowStepTypeMeta } from '../../utils/crmFlowEngine';
import { getNichePreset } from '../../utils/crmNiches';
import {
  parseAndValidateImportedFlowJson,
  type ParsedImportedFlowResult,
} from '../../utils/crmFlowPortability';

export interface CrmFlowImportModalProps {
  open: boolean;
  validStageIds: string[];
  existingFlowNames: string[];
  defaultAgentId: string;
  onClose: () => void;
  onConfirmImport: (
    flow: CrmLeadFlow,
    options: { activateImmediately: boolean },
  ) => void;
}

const TRIGGER_LABELS = {
  qualquer_mensagem: 'Qualquer mensagem recebida',
  palavras_chave: 'Palavras-chave específicas',
  fora_horario: 'Fora do horário comercial',
} as const;

export const CrmFlowImportModal: React.FC<CrmFlowImportModalProps> = ({
  open,
  validStageIds,
  existingFlowNames,
  defaultAgentId,
  onClose,
  onConfirmImport,
}) => {
  const [rawJson, setRawJson] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileReadError, setFileReadError] = useState<string | null>(null);
  const [activateImmediately, setActivateImmediately] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const parsedResult: ParsedImportedFlowResult | null = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseAndValidateImportedFlowJson(rawJson, {
      validStageIds,
      existingFlowNames,
      defaultAgentId,
    });
  }, [rawJson, validStageIds, existingFlowNames, defaultAgentId]);

  if (!open) return null;

  const readJsonFile = (file: File) => {
    setFileReadError(null);
    if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
      setFileReadError('Selecione um arquivo com extensão .json exportado do CRM.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setFileName(file.name);
      setRawJson(content);
    };
    reader.onerror = () => {
      setFileReadError('Não foi possível ler o arquivo selecionado.');
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      readJsonFile(file);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      readJsonFile(file);
    }
  };

  const handleClose = () => {
    setRawJson('');
    setFileName(null);
    setFileReadError(null);
    setActivateImmediately(true);
    setIsDragging(false);
    onClose();
  };

  const handleConfirm = () => {
    if (!parsedResult || !parsedResult.ok) return;
    onConfirmImport(parsedResult.flow, { activateImmediately });
    setRawJson('');
    setFileName(null);
    setFileReadError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-flow-modal-title"
      data-testid="flow-import-modal"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#1D4ED8]/35 to-[#10B981]/30 border border-[#38BDF8]/35 text-teal-700 dark:text-teal-300">
              <FileJson className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="import-flow-modal-title"
                className="text-sm font-extrabold text-slate-900 dark:text-slate-100"
              >
                Importar Fluxo (JSON)
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                Carregue um arquivo .json salvo localmente ou cole um fluxo compartilhado de outra instância.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Fechar janela de importação"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:text-white hover:border-[#38BDF8] transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* File upload dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-xl border border-dashed p-4 text-center transition ${
              isDragging
                ? 'border-teal-500 dark:border-teal-400 bg-teal-50/80 dark:bg-[#0D282C]'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileInputChange}
              data-testid="flow-import-file-input"
              className="hidden"
            />
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-left">
                <Upload className="h-5 w-5 text-teal-600 dark:text-teal-400 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {fileName ? `Arquivo carregado: ${fileName}` : 'Arraste um arquivo .json ou clique para escolher'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Compatível com arquivos exportados pelo CRM APEX (preserva etapas, menus e saltos condicionais).
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                data-testid="flow-import-choose-file-btn"
                className="rounded-xl border border-teal-300 dark:border-teal-500/45 bg-teal-50/60 dark:bg-[#0F242A] px-3.5 py-2 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Selecionar .json
              </button>
            </div>
          </div>

          {fileReadError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/35 px-3.5 py-2.5 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{fileReadError}</span>
            </div>
          )}

          {/* Direct JSON paste textarea */}
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Ou cole o conteúdo JSON do fluxo diretamente
            <textarea
              rows={5}
              value={rawJson}
              onChange={(e) => {
                setRawJson(e.target.value);
                if (fileName) setFileName(null);
                setFileReadError(null);
              }}
              data-testid="flow-import-json-textarea"
              placeholder='{"schema": "apex-crm-flow/v1", "flow": { ... }}'
              className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs font-mono leading-relaxed text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
          </label>

          {/* Validation Error */}
          {parsedResult && !parsedResult.ok && (
            <div
              data-testid="flow-import-error"
              className="rounded-xl border border-[#F59E0B]/50 bg-amber-50 dark:bg-[#241B0D] px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2"
            >
              <AlertTriangle className="h-4 w-4 text-[#F59E0B] shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold">JSON inválido para importação</div>
                <p className="mt-0.5 text-[11px] opacity-90">{parsedResult.error}</p>
              </div>
            </div>
          )}

          {/* Valid Live Preview */}
          {parsedResult && parsedResult.ok && (
            <div
              data-testid="flow-import-preview"
              className="rounded-xl border border-teal-300 dark:border-teal-500/45 bg-teal-50/80 dark:bg-[#0D282C] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-teal-700 dark:text-teal-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Fluxo validado e pronto para importar</span>
                  </div>
                  <h4 className="mt-1 text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    {parsedResult.flow.name}
                  </h4>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span>{getNichePreset(parsedResult.flow.nicheId).label}</span>
                    <span aria-hidden="true">·</span>
                    <span>{TRIGGER_LABELS[parsedResult.flow.triggerType]}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num tabular-nums text-teal-700 dark:text-teal-300 font-semibold">
                      {parsedResult.flow.steps.length} etapa(s)
                    </span>
                  </div>
                </div>
              </div>

              {/* Ordered step chain preview */}
              <div className="space-y-1 pt-2 border-t border-[#10B981]/20">
                {parsedResult.flow.steps.map((st, idx) => {
                  const meta = getFlowStepTypeMeta(st.type);
                  return (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-2 text-xs py-1"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-num tabular-nums text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {st.title}
                        </span>
                      </div>
                      <span
                        className="text-[11px] font-bold shrink-0"
                        style={{ color: meta.accentHex }}
                      >
                        {meta.shortLabel}
                      </span>
                    </div>
                  );
                })}
              </div>

              {parsedResult.warnings.length > 0 && (
                <div className="rounded-lg border border-[#F59E0B]/35 bg-amber-50 dark:bg-[#241B0D] px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 space-y-0.5">
                  {parsedResult.warnings.map((w) => (
                    <div key={w}>• {w}</div>
                  ))}
                </div>
              )}

              <label className="pt-1 flex items-center gap-2 text-xs font-semibold text-teal-900 dark:text-teal-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activateImmediately}
                  onChange={(e) => setActivateImmediately(e.target.checked)}
                  data-testid="flow-import-activate-checkbox"
                  className="accent-[#10B981]"
                />
                <span>Ativar este fluxo imediatamente após a importação</span>
              </label>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex items-center justify-between gap-3">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Seus contatos, negociações e fluxos atuais serão preservados.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!parsedResult || !parsedResult.ok}
              onClick={handleConfirm}
              data-testid="flow-import-confirm-btn"
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Importar Fluxo Agora</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
