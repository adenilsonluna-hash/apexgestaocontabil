import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Rocket,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { CrmLeadFlow } from '../../types/crmApex';
import { validateFlowForPublishing } from '../../utils/crmFlowStudioLogic';

interface CrmFlowPublishModalProps {
  open: boolean;
  flow: CrmLeadFlow | null;
  onClose: () => void;
  onConfirmPublish: (activateImmediately: boolean) => void;
  onOpenSimulator: () => void;
}

export const CrmFlowPublishModal: React.FC<CrmFlowPublishModalProps> = ({
  open,
  flow,
  onClose,
  onConfirmPublish,
  onOpenSimulator,
}) => {
  const [activateOnPublish, setActivateOnPublish] = useState(true);
  const [confirmedReview, setConfirmedReview] = useState(false);

  const report = useMemo(
    () => (flow ? validateFlowForPublishing(flow) : null),
    [flow],
  );

  if (!open || !flow || !report) return null;

  const canConfirm = report.canPublish && confirmedReview;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-50 dark:bg-[#0B1120]/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Publicação segura do fluxo"
      data-testid="flow-publish-modal"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/20 border border-teal-300 dark:border-teal-500/40 text-teal-700 dark:text-teal-300">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                Publicação Segura do Fluxo
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Validação automática antes de colocar “{flow.name}” em produção.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de publicação"
            className="rounded-lg p-1 text-slate-500 dark:text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Readiness Summary */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Prontidão para Produção
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                {report.canPublish
                  ? 'Nenhum erro bloqueante encontrado. Pronto para publicar.'
                  : 'Corrija os erros bloqueantes abaixo antes de publicar.'}
              </div>
            </div>
            <div className="text-right font-mono-num">
              <div
                className={`text-xl font-extrabold ${
                  report.readinessScore >= 80
                    ? 'text-teal-600 dark:text-teal-400'
                    : report.readinessScore >= 60
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-amber-300'
                }`}
              >
                {report.readinessScore}%
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                v{(flow.publishedVersion || 0) + 1}
              </div>
            </div>
          </div>

          {/* Blocking Errors */}
          {report.errors.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold text-rose-300 flex items-center gap-1.5">
                <XCircle className="h-3.5 w-3.5" />
                <span>Erros bloqueantes ({report.errors.length})</span>
              </div>
              {report.errors.map((err) => (
                <div
                  key={err.id}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  <div className="font-bold">{err.title}</div>
                  <div className="text-[11px] opacity-90">{err.detail}</div>
                </div>
              ))}
            </div>
          )}

          {/* Non-blocking Warnings */}
          {report.warnings.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Recomendações opcionais ({report.warnings.length})</span>
              </div>
              {report.warnings.map((warn) => (
                <div
                  key={warn.id}
                  className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-100"
                >
                  <span className="font-bold">{warn.title}:</span>{' '}
                  <span className="text-[11px] opacity-90">{warn.detail}</span>
                </div>
              ))}
            </div>
          )}

          {/* Checklist */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/75 p-3.5 space-y-2">
            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              Checklist de verificação:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-700 dark:text-slate-200">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>{flow.steps.length} etapas salvas automaticamente</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>
                  {flow.strictKnowledgeOnly !== false
                    ? 'Trava anti-invenção ativa'
                    : 'Base de conhecimento flexível'}
                </span>
              </div>
            </div>
          </div>

          {/* Explicit Confirmation Gate */}
          {report.canPublish && (
            <div className="space-y-2.5 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activateOnPublish}
                  onChange={(e) => setActivateOnPublish(e.target.checked)}
                  className="accent-[#10B981]"
                />
                <span>Ativar atendimento automático no WhatsApp imediatamente após publicar</span>
              </label>

              <label className="flex items-start gap-2 rounded-xl border border-teal-200 dark:border-teal-500/35 bg-teal-50/60 dark:bg-[#0F242A] p-3 text-xs font-bold text-slate-900 dark:text-slate-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedReview}
                  onChange={(e) => setConfirmedReview(e.target.checked)}
                  data-testid="flow-publish-confirm-checkbox"
                  className="mt-0.5 accent-[#10B981]"
                />
                <span>
                  Confirmo que revisei as mensagens, tempos e regras deste fluxo e autorizo a publicação das alterações.
                </span>
              </label>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSimulator();
            }}
            className="text-xs font-bold text-sky-600 dark:text-sky-400 hover:text-[#6EE7B7] cursor-pointer"
          >
            Testar no Simulador antes →
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-white cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={() => {
                onConfirmPublish(activateOnPublish);
                setConfirmedReview(false);
              }}
              data-testid="flow-publish-confirm-btn"
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold disabled:opacity-45 cursor-pointer"
            >
              <Rocket className="h-3.5 w-3.5" />
              <span>Confirmar e Publicar</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
