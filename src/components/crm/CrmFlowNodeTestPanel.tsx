import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Phone,
  Send,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type { CrmContact, CrmFlowStep } from '../../types/crmApex';
import type { CrmFlowNodeTestLog } from '../../utils/crmFlowNodeTest';

interface CrmFlowNodeTestPanelProps {
  step: CrmFlowStep;
  testPhone: string;
  contacts: CrmContact[];
  whatsappConnected: boolean;
  isSending: boolean;
  isComposerOpen: boolean;
  validationError?: string;
  logs: CrmFlowNodeTestLog[];
  onChangeTestPhone: (phone: string) => void;
  onDispatchTest: (overridePhone?: string) => void;
  onCloseComposer: () => void;
  onClearLogs: () => void;
  onOpenWhatsappConnect: () => void;
}

function formatTimeShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const CrmFlowNodeTestPanel: React.FC<CrmFlowNodeTestPanelProps> = ({
  step,
  testPhone,
  contacts,
  whatsappConnected,
  isSending,
  isComposerOpen,
  validationError,
  logs,
  onChangeTestPhone,
  onDispatchTest,
  onCloseComposer,
  onClearLogs,
  onOpenWhatsappConnect,
}) => {
  const [showHistory, setShowHistory] = useState(false);

  if (!isComposerOpen && logs.length === 0 && !isSending) {
    return null;
  }

  const latestLog = logs[0] || null;
  const olderLogs = logs.slice(1);
  const contactsWithPhone = contacts.filter((c) => Boolean(c.phone?.trim()));

  return (
    <div
      className="mt-1.5 ml-4 sm:ml-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120]/95 overflow-hidden"
      data-testid={`flow-step-test-panel-${step.id}`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Inline Test Number Input & Dispatch Bar */}
      {isComposerOpen && (
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50 dark:bg-[#0B1120]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Phone className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Disparar teste deste nó para número WhatsApp</span>
            </div>
            <button
              type="button"
              onClick={onCloseComposer}
              aria-label={`Fechar painel de teste da etapa ${step.title}`}
              className="rounded-md p-1 text-slate-600 dark:text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onDispatchTest(testPhone);
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <input
              type="tel"
              value={testPhone}
              onChange={(e) => onChangeTestPhone(e.target.value)}
              placeholder="Ex: (11) 99999-8888"
              aria-label={`Número de teste para a etapa ${step.title}`}
              data-testid={`flow-step-inline-phone-${step.id}`}
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 font-mono-num focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />

            {contactsWithPhone.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) onChangeTestPhone(e.target.value);
                }}
                aria-label="Selecionar número de um contato salvo"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-200 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer sm:max-w-[190px]"
              >
                <option value="">Usar contato do CRM...</option>
                {contactsWithPhone.slice(0, 12).map((c) => (
                  <option key={c.id} value={c.phone}>
                    {c.name} ({c.phone})
                  </option>
                ))}
              </select>
            )}

            <button
              type="submit"
              disabled={isSending}
              data-testid={`flow-step-inline-send-${step.id}`}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg apex-btn-primary px-3.5 py-1.5 text-xs font-extrabold disabled:opacity-55 transition cursor-pointer whitespace-nowrap"
            >
              {isSending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{isSending ? 'Disparando...' : 'Disparar teste'}</span>
            </button>
          </form>

          {validationError && (
            <div
              className="flex items-center gap-2 text-[11px] font-semibold text-amber-300"
              role="alert"
              data-testid={`flow-step-test-error-${step.id}`}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}
        </div>
      )}

      {/* Loading Indicator */}
      {isSending && (
        <div className="px-3.5 py-2.5 flex items-center gap-2 text-xs text-teal-700 dark:text-teal-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
          <span>Preparando mensagem e registrando tentativa de envio...</span>
        </div>
      )}

      {/* Attempt Log Display Directly Below the Node */}
      {latestLog && !isSending && (
        <div className="p-3.5 space-y-2.5" data-testid={`flow-step-test-log-${step.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {latestLog.status === 'enviado' ? (
                <span className="inline-flex items-center gap-1.5 font-extrabold text-teal-600 dark:text-teal-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{latestLog.statusLabel}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-extrabold text-amber-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{latestLog.statusLabel}</span>
                </span>
              )}

              <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                ·
              </span>
              <span className="font-mono-num tabular-nums text-slate-800 dark:text-slate-100 font-semibold">
                {latestLog.targetPhoneFormatted}
              </span>
              <span aria-hidden="true" className="text-slate-500 dark:text-slate-400">
                ·
              </span>
              <span className="font-mono-num tabular-nums text-slate-600 dark:text-slate-400 text-[11px]">
                {formatTimeShort(latestLog.createdAtIso)} ({latestLog.durationMs}ms)
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {olderLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHistory((prev) => !prev)}
                  className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:text-[#6EE7B7] cursor-pointer whitespace-nowrap"
                >
                  {showHistory
                    ? 'Ocultar anteriores'
                    : `Ver histórico (${logs.length})`}
                </button>
              )}
              <button
                type="button"
                onClick={onClearLogs}
                data-testid={`flow-step-clear-log-${step.id}`}
                aria-label={`Limpar log de teste da etapa ${step.title}`}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-rose-300 transition cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="h-3 w-3" />
                <span>Limpar log</span>
              </button>
            </div>
          </div>

          {/* Dispatched / Attempted Message Preview */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
            {latestLog.renderedMessage}
          </div>

          {/* Diagnostic Detail & Optional WhatsApp Connect Link */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-600 dark:text-slate-300">
              {latestLog.detail}
              {latestLog.messageId ? ` · ID: ${latestLog.messageId}` : ''}
            </span>

            {!whatsappConnected && latestLog.status === 'falha' && (
              <button
                type="button"
                onClick={onOpenWhatsappConnect}
                className="inline-flex items-center gap-1 font-bold text-sky-600 dark:text-sky-400 hover:text-[#6EE7B7] transition cursor-pointer whitespace-nowrap"
              >
                <WifiOff className="h-3 w-3" />
                <span>Conectar WhatsApp →</span>
              </button>
            )}
          </div>

          {/* Previous Attempts List */}
          {showHistory && olderLogs.length > 0 && (
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
              {olderLogs.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300"
                >
                  <span className="truncate">
                    <strong
                      className={
                        item.status === 'enviado' ? 'text-teal-600 dark:text-teal-400' : 'text-amber-300'
                      }
                    >
                      {item.status === 'enviado' ? 'Enviado' : 'Falha'}
                    </strong>{' '}
                    para <span className="font-mono-num">{item.targetPhoneFormatted}</span> —{' '}
                    {item.detail}
                  </span>
                  <span className="font-mono-num tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {formatTimeShort(item.createdAtIso)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
