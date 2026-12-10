import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  History,
  Loader2,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { CrmMessageButton, CrmScheduledBroadcast } from '../../types/crmApex';
import type { ResendPolicyFilterResult } from '../../utils/crmBroadcastDispatch';
import { interpolateBroadcastTemplate } from '../../utils/crmScheduledBroadcasts';
import {
  CrmMessageButtonsComposer,
  getInteractiveButtonClasses,
  renderButtonActionIcon,
} from './CrmMessageButtonsComposer';

interface CrmBroadcastPreviewPanelProps {
  mode: 'instant' | 'schedule';
  policy: ResendPolicyFilterResult;
  totalSelectedCount: number;
  messageTemplate: string;
  buttons: CrmMessageButton[];
  intervalSeconds: number;
  whatsappConnected: boolean;
  isRunning: boolean;
  lastInstantRun?: CrmScheduledBroadcast | null;
  instantHistory?: CrmScheduledBroadcast[];
  contextHeaderSlot?: React.ReactNode;
  scheduleHeaderSlot?: React.ReactNode;
  validationBlockSlot?: React.ReactNode;
  submitBlocked?: boolean;
  submitLabel: string;
  cancelLabel?: string;
  submitTestId: string;
  messageTestId: string;
  onChangeMessage: (next: string) => void;
  onChangeButtons: (next: CrmMessageButton[]) => void;
  onChangeIntervalSeconds: (next: number) => void;
  onReuseHistoryItem?: (item: CrmScheduledBroadcast) => void;
  onCancel?: () => void;
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const CrmBroadcastPreviewPanel: React.FC<CrmBroadcastPreviewPanelProps> = ({
  mode,
  policy,
  totalSelectedCount,
  messageTemplate,
  buttons,
  intervalSeconds,
  whatsappConnected,
  isRunning,
  lastInstantRun,
  instantHistory = [],
  contextHeaderSlot,
  scheduleHeaderSlot,
  validationBlockSlot,
  submitBlocked = false,
  submitLabel,
  cancelLabel,
  submitTestId,
  messageTestId,
  onChangeMessage,
  onChangeButtons,
  onChangeIntervalSeconds,
  onReuseHistoryItem,
  onCancel,
}) => {
  const [previewIdx, setPreviewIdx] = useState(0);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const eligible = policy.eligibleRecipients;
  const skipped = policy.skippedAlreadyDispatched;

  useEffect(() => {
    if (previewIdx >= eligible.length) {
      setPreviewIdx(0);
    }
  }, [eligible.length, previewIdx]);

  const activeRecipient = eligible[previewIdx] || eligible[0] || null;

  const appendVar = (token: string) => {
    const sep = messageTemplate.endsWith(' ') || !messageTemplate ? '' : ' ';
    onChangeMessage(`${messageTemplate}${sep}${token}`);
  };

  // Derive concise, truthful dispatch status
  const statusInfo = (() => {
    if (isRunning) {
      return {
        label: 'Enviando disparo...',
        accent: 'text-teal-700 dark:text-teal-300',
        barWidth: 'w-2/3 animate-pulse bg-teal-500',
      };
    }
    if (eligible.length === 0) {
      if (mode === 'instant' && lastInstantRun && lastInstantRun.status === 'concluido') {
        return {
          label: `Último envio às ${formatShortTime(lastInstantRun.lastRunAtIso || lastInstantRun.updatedAtIso)} (${lastInstantRun.sentCount} enviado(s)) · Todos já disparados`,
          accent: 'text-emerald-700 dark:text-emerald-400',
          barWidth: 'w-full bg-emerald-500',
        };
      }
      return {
        label:
          totalSelectedCount > 0
            ? 'Todos os selecionados já receberam disparo'
            : 'Selecione contatos à esquerda para iniciar',
        accent: 'text-slate-600 dark:text-slate-400',
        barWidth: 'w-0 bg-slate-300',
      };
    }
    if (mode === 'instant' && lastInstantRun && lastInstantRun.status === 'concluido') {
      return {
        label: `Pronto · Último envio às ${formatShortTime(lastInstantRun.lastRunAtIso || lastInstantRun.updatedAtIso)} (${lastInstantRun.sentCount} enviado(s))`,
        accent: 'text-emerald-700 dark:text-emerald-400',
        barWidth: 'w-full bg-emerald-500',
      };
    }
    return {
      label: mode === 'schedule' ? 'Pronto para agendar' : 'Pronto para disparo',
      accent: 'text-teal-700 dark:text-teal-300',
      barWidth: 'w-full bg-teal-500/80',
    };
  })();

  return (
    <aside
      className="flex flex-col h-full bg-slate-50/55 dark:bg-[#0B1120]/55"
      data-testid="bcast-preview-status-pane"
    >
      {/* 1. Dispatch Status Bar */}
      <div className="px-5 pt-4 pb-3 border-b border-slate-200/70 dark:border-slate-800/80 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isRunning ? (
              <Loader2 className="h-4 w-4 animate-spin text-teal-600 dark:text-teal-400 shrink-0" />
            ) : (
              <CheckCircle2 className={`h-4 w-4 shrink-0 ${statusInfo.accent}`} />
            )}
            <span
              className={`text-xs font-bold truncate ${statusInfo.accent}`}
              data-testid="bcast-dispatch-status-label"
            >
              {statusInfo.label}
            </span>
          </div>

          {mode === 'instant' && instantHistory.length > 0 && (
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              aria-expanded={historyOpen}
              data-testid="bcast-instant-history-toggle"
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer whitespace-nowrap"
            >
              <History className="h-3.5 w-3.5" />
              <span>Histórico ({instantHistory.length})</span>
            </button>
          )}
        </div>

        {/* Unboxed Tabular Status Counters */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
          <span className="font-mono-num tabular-nums" data-testid="bcast-preview-eligible-count">
            <strong className="text-slate-900 dark:text-white">{eligible.length}</strong> elegível(is)
          </span>
          {skipped.length > 0 && (
            <>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <span
                className="inline-flex items-center gap-1 font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400"
                data-testid="bcast-preview-skipped-box"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <strong>{skipped.length}</strong> pulado(s)
              </span>
            </>
          )}
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span className="font-mono-num tabular-nums">
            Intervalo <strong className="text-slate-800 dark:text-slate-200">{intervalSeconds}s</strong>
          </span>
        </div>

        {/* Minimal Hairline Progress Track */}
        <div className="h-1 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
          <div className={`h-full rounded-full transition-all duration-300 ${statusInfo.barWidth}`} />
        </div>

        {/* Optional Collapsible Recent Instant History */}
        {historyOpen && instantHistory.length > 0 && (
          <div
            className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5 max-h-36 overflow-y-auto"
            data-testid="bcast-instant-history"
          >
            {instantHistory.slice(0, 5).map((item) => (
              <div
                key={item.id}
                data-testid={`bcast-instant-row-${item.id}`}
                className="flex items-center justify-between gap-2 text-xs py-1"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {item.title}
                    <span className="ml-1.5 font-mono-num text-emerald-700 dark:text-emerald-400">
                      · {item.sentCount} enviado(s)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {item.messageTemplate}
                  </div>
                </div>
                {onReuseHistoryItem && (
                  <button
                    type="button"
                    onClick={() => {
                      onReuseHistoryItem(item);
                      setHistoryOpen(false);
                    }}
                    className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    Reusar
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Optional Isolated Context Selector (Empresa · Nicho · Fluxo) */}
      {contextHeaderSlot && (
        <div className="px-5 py-3 border-b border-slate-200/70 dark:border-slate-800/80 bg-white/80 dark:bg-[#0F172A]/80">
          {contextHeaderSlot}
        </div>
      )}

      {/* Optional Schedule Timing Strip (Only in Scheduled Composer Mode) */}
      {scheduleHeaderSlot && (
        <div className="px-5 py-3 border-b border-slate-200/70 dark:border-slate-800/80 bg-white/60 dark:bg-[#0F172A]/60">
          {scheduleHeaderSlot}
        </div>
      )}

      {/* 2. Live Message Preview + Streamlined Composer */}
      <div className="flex-1 px-5 py-4 space-y-4 overflow-y-auto">
        {/* Live WhatsApp Preview */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              Preview da mensagem
            </span>

            {eligible.length > 1 && (
              <div className="inline-flex items-center gap-1 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                <button
                  type="button"
                  onClick={() =>
                    setPreviewIdx((i) => (i - 1 + eligible.length) % eligible.length)
                  }
                  aria-label="Contato anterior na prévia"
                  className="p-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span>
                  {previewIdx + 1}/{eligible.length}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => (i + 1) % eligible.length)}
                  aria-label="Próximo contato na prévia"
                  className="p-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {activeRecipient ? (
            <div
              className="rounded-2xl bg-teal-50/85 dark:bg-[#0E2A2D] border border-teal-200/75 dark:border-teal-500/25 p-4 space-y-2.5"
              data-testid="bcast-live-preview-bubble"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                <span className="truncate">
                  {activeRecipient.name}
                  {activeRecipient.alreadyDispatched && (
                    <span className="ml-1.5 text-amber-700 dark:text-amber-300">
                      · Reenvio ({activeRecipient.dispatchCount + 1}º)
                    </span>
                  )}
                </span>
                <span className="font-mono-num opacity-80 shrink-0">
                  {activeRecipient.phone}
                </span>
              </div>

              <div className="text-xs text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                {messageTemplate.trim()
                  ? interpolateBroadcastTemplate(messageTemplate, activeRecipient)
                  : 'Digite sua mensagem abaixo para visualizar a prévia personalizada...'}
              </div>

              {buttons.length > 0 && (
                <div className="pt-2 border-t border-teal-200/70 dark:border-white/10 flex flex-wrap gap-1.5">
                  {buttons.map((btn) => (
                    <span
                      key={btn.id}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${getInteractiveButtonClasses(btn)}`}
                    >
                      {renderButtonActionIcon(btn.action, 'h-3 w-3')}
                      <span>{btn.label}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
              {totalSelectedCount > 0
                ? 'Todos os selecionados já foram disparados. Clique em "Disparar novamente" à esquerda para reenviar.'
                : 'Marque um ou mais contatos à esquerda para ver a prévia personalizada.'}
            </div>
          )}
        </div>

        {/* Streamlined Message Textarea */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={messageTestId}
              className="text-xs font-bold text-slate-900 dark:text-white"
            >
              Mensagem
            </label>
            <div className="flex items-center gap-2 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => appendVar('{{primeiro_nome}}')}
                className="text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
              >
                + Nome
              </button>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => appendVar('{{empresa}}')}
                className="text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
              >
                + Empresa
              </button>
            </div>
          </div>

          <textarea
            id={messageTestId}
            rows={4}
            required
            value={messageTemplate}
            onChange={(e) => onChangeMessage(e.target.value)}
            placeholder="Escreva a mensagem que será enviada no WhatsApp..."
            data-testid={messageTestId}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 leading-relaxed focus:border-teal-500 focus:outline-none transition"
          />

          {/* Progressive Disclosure for Optional Extras */}
          <div>
            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              aria-expanded={optionsOpen}
              data-testid="bcast-options-toggle"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Opções extras</span>
              {buttons.length > 0 && (
                <span className="font-mono-num text-teal-700 dark:text-teal-300">
                  · {buttons.length} botão(ões)
                </span>
              )}
              {optionsOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {optionsOpen && (
              <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`${messageTestId}-interval`}
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Intervalo entre envios
                  </label>
                  <select
                    id={`${messageTestId}-interval`}
                    value={intervalSeconds}
                    onChange={(e) => onChangeIntervalSeconds(Number(e.target.value) || 4)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                  >
                    <option value={2}>2 segundos</option>
                    <option value={4}>4 segundos (Recomendado)</option>
                    <option value={8}>8 segundos</option>
                    <option value={15}>15 segundos</option>
                  </select>
                </div>

                <CrmMessageButtonsComposer
                  buttons={buttons}
                  onChange={onChangeButtons}
                  onApplyPresetMessage={onChangeMessage}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Pre-Dispatch Validation Gate + Primary Action Footer */}
      <div className="px-5 py-3.5 border-t border-slate-200/70 dark:border-slate-800/80 bg-white/80 dark:bg-[#0F172A]/80 space-y-2.5">
        {validationBlockSlot}

        <div className="flex items-center gap-2">
          {onCancel && cancelLabel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
            >
              {cancelLabel}
            </button>
          )}

          <button
            type="submit"
            disabled={isRunning || eligible.length === 0 || submitBlocked}
            data-testid={submitTestId}
            className="flex-1 apex-btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer disabled:opacity-50"
          >
            {isRunning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : mode === 'schedule' || whatsappConnected ? (
              <Send className="h-4 w-4" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>{submitLabel}</span>
          </button>
        </div>

        {mode === 'instant' && !whatsappConnected && (
          <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
            WhatsApp offline: o modo prévia simula o envio e gera um lote independente para conferência.
          </p>
        )}
      </div>
    </aside>
  );
};
