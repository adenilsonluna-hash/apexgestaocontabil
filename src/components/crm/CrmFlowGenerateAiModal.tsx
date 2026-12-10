import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { CrmBusinessNicheId, CrmLeadFlow } from '../../types/crmApex';
import {
  CRM_NICHE_PRESETS,
  getNichePreset,
  getSubnichesForNiche,
} from '../../utils/crmNiches';
import { getFlowStepTypeMeta } from '../../utils/crmFlowEngine';
import {
  normalizeGeneratedAiFlowResponse,
  type RawGeneratedAiFlowPayload,
} from '../../utils/crmFlowAiNormalizer';

interface CrmFlowGenerateAiModalProps {
  open: boolean;
  initialNicheId: CrmBusinessNicheId;
  initialSubniche?: string;
  businessName: string;
  defaultAgentId: string;
  onClose: () => void;
  onApplyGeneratedFlow: (
    flow: CrmLeadFlow,
    options: { openSimulatorAfter: boolean; syncNicheProfile: boolean },
  ) => void;
}

const QUICK_ROUTINE_EXAMPLES: Array<{
  label: string;
  nicheId: CrmBusinessNicheId;
  text: string;
}> = [
  {
    label: 'Contabilidade PME',
    nicheId: 'contabilidade',
    text: 'Quero vender serviços de contabilidade com foco em pequenas empresas, abertura de CNPJ, troca de contador e redução tributária no Simples Nacional.',
  },
  {
    label: 'Advocacia & Triagem',
    nicheId: 'advocacia',
    text: 'Quero triar clientes de advocacia nas áreas trabalhista, previdenciária e cível, coletando o resumo do caso e documentos iniciais para agendar consulta com o advogado.',
  },
  {
    label: 'Personalizados & Brindes',
    nicheId: 'cartonagem_papelaria',
    text: 'Quero vender papelaria personalizada e brindes sob encomenda, coletando tema, quantidade, prazo do evento e enviando orçamento rápido com catálogo.',
  },
];

export const CrmFlowGenerateAiModal: React.FC<CrmFlowGenerateAiModalProps> = ({
  open,
  initialNicheId,
  initialSubniche,
  businessName,
  defaultAgentId,
  onClose,
  onApplyGeneratedFlow,
}) => {
  const [nicheId, setNicheId] = useState<CrmBusinessNicheId>(initialNicheId);
  const [companyName, setCompanyName] = useState<string>(businessName || 'Minha Empresa');
  const [routineDescription, setRoutineDescription] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedFlow, setGeneratedFlow] = useState<CrmLeadFlow | null>(null);
  const [aiModelUsed, setAiModelUsed] = useState<string>('');

  useEffect(() => {
    if (open) {
      setNicheId(initialNicheId);
      setCompanyName(businessName || 'Minha Empresa');
      setErrorMsg(null);
    }
  }, [open, initialNicheId, businessName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onClose]);

  if (!open) return null;

  const selectedPreset = getNichePreset(nicheId);
  const resolvedSubniche =
    (nicheId === initialNicheId && initialSubniche) ||
    getSubnichesForNiche(nicheId)[0] ||
    '';

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = routineDescription.trim();
    if (trimmed.length < 10) {
      setErrorMsg(
        'Descreva brevemente a rotina do seu negócio (mínimo de 10 caracteres) para a IA montar o fluxo lógico.',
      );
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setGeneratedFlow(null);

    try {
      const response = await fetch('/api/crm-apex/flow-ai/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          businessName: companyName.trim() || 'Minha Empresa',
          nicheId,
          nicheLabel: selectedPreset.label,
          subniche: resolvedSubniche,
          routineDescription: trimmed,
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        flow?: unknown;
        model?: string;
        error?: string;
      };

      if (!response.ok || !payload.ok || !payload.flow) {
        setErrorMsg(
          payload.error ||
            'Não foi possível gerar a estrutura do fluxo agora. Verifique sua conexão ou tente novamente.',
        );
        return;
      }

      const normalized = normalizeGeneratedAiFlowResponse(
        payload.flow as RawGeneratedAiFlowPayload,
        {
          nicheId,
          subniche: resolvedSubniche || undefined,
          businessName: companyName.trim() || 'Minha Empresa',
          defaultAgentId,
        },
      );

      setGeneratedFlow(normalized);
      setAiModelUsed(payload.model || '');
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? `Falha ao conectar com a IA: ${err.message}`
          : 'Erro de comunicação ao gerar o fluxo com IA.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleApply = (openSimulatorAfter: boolean) => {
    if (!generatedFlow) return;
    onApplyGeneratedFlow(generatedFlow, {
      openSimulatorAfter,
      syncNicheProfile: true,
    });
    setGeneratedFlow(null);
    setRoutineDescription('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="flow-generate-ai-modal-title"
      data-testid="flow-generate-ai-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-5 py-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-teal-200 dark:border-teal-500/35 bg-teal-50 dark:bg-teal-500/16 text-teal-600 dark:text-teal-400">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h3
                id="flow-generate-ai-modal-title"
                className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Gerar Fluxo com IA
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                Descreva a rotina do seu negócio e a IA monta automaticamente a estrutura lógica de atendimento e vendas.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Fechar modal"
            data-testid="flow-ai-modal-close-btn"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] p-1.5 text-slate-600 dark:text-slate-300 hover:border-[#38BDF8] hover:text-white transition cursor-pointer disabled:opacity-45"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <form onSubmit={handleGenerate} className="space-y-4">
            <div>
              <label
                htmlFor="flow-ai-modal-routine"
                className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1.5"
              >
                Descreva a rotina do seu negócio e o que deseja automatizar
              </label>
              <textarea
                id="flow-ai-modal-routine"
                rows={4}
                value={routineDescription}
                onChange={(e) => {
                  setRoutineDescription(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="Ex: Quero vender serviços de contabilidade com foco em pequenas empresas..."
                data-testid="flow-ai-modal-routine-input"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none resize-y"
              />

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <span className="font-semibold text-slate-500 dark:text-slate-400">Exemplos rápidos:</span>
                {QUICK_ROUTINE_EXAMPLES.map((example) => (
                  <button
                    key={example.label}
                    type="button"
                    onClick={() => {
                      setRoutineDescription(example.text);
                      setNicheId(example.nicheId);
                      setErrorMsg(null);
                    }}
                    className="font-bold text-teal-700 dark:text-teal-300 hover:text-[#A7F3D0] underline underline-offset-2 cursor-pointer"
                  >
                    {example.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Segmento / Nicho
                </span>
                <select
                  value={nicheId}
                  onChange={(e) => setNicheId(e.target.value as CrmBusinessNicheId)}
                  data-testid="flow-ai-modal-niche-select"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                >
                  {CRM_NICHE_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Nome da Empresa
                </span>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ex: Contabilidade Aliança"
                  data-testid="flow-ai-modal-company-input"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>
            </div>

            {errorMsg && (
              <div
                role="alert"
                data-testid="flow-ai-modal-error"
                className="flex items-start gap-2.5 rounded-xl border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-3.5 py-2.5 text-xs text-[#FDA4AF]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#FB7185]" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              {generatedFlow && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleGenerate()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] hover:text-white transition cursor-pointer whitespace-nowrap disabled:opacity-45"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Gerar nova variação</span>
                </button>
              )}

              <button
                type="submit"
                disabled={loading}
                data-testid="flow-ai-modal-submit-btn"
                className="inline-flex items-center gap-2 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap disabled:opacity-55"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Estruturando fluxo com IA...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{generatedFlow ? 'Regerar Estrutura' : 'Gerar Estrutura do Fluxo'}</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Generated Flow Logical Structure Preview */}
          {generatedFlow && (
            <div
              data-testid="flow-ai-modal-preview"
              className="rounded-xl border border-teal-200 dark:border-teal-500/35 bg-slate-50 dark:bg-[#0B1120] overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 px-4 py-3 bg-slate-100/90 dark:bg-[#111F36]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                      {generatedFlow.name}
                    </h4>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num">
                    {generatedFlow.steps.length} etapas lógicas · {selectedPreset.shortLabel}
                    {aiModelUsed ? ` · ${aiModelUsed}` : ''}
                  </p>
                </div>
              </div>

              {generatedFlow.description && (
                <p className="px-4 pt-3 text-xs text-[#B5C8E4] leading-relaxed">
                  {generatedFlow.description}
                </p>
              )}

              <ol className="divide-y divide-[#132B42] px-4 py-2">
                {generatedFlow.steps.map((step, index) => {
                  const stepMeta = getFlowStepTypeMeta(step.type);
                  const previewText =
                    step.message ||
                    step.aiPromptGuidance ||
                    step.mediaCaption ||
                    (step.targetStageId ? `Move negócio no Kanban (${step.serviceTag || 'Etapa CRM'})` : '');
                  return (
                    <li key={step.id} className="py-2.5 flex items-start gap-3">
                      <span className="mt-0.5 font-mono-num text-xs font-extrabold text-teal-600 dark:text-teal-400 w-5 shrink-0">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-bold text-slate-900 dark:text-slate-100">{step.title}</span>
                          <span className="text-slate-500 dark:text-slate-400">·</span>
                          <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                            {stepMeta.shortLabel}
                          </span>
                        </div>
                        {previewText && (
                          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                            {previewText}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] px-4 py-3">
                <button
                  type="button"
                  onClick={() => handleApply(true)}
                  data-testid="flow-ai-modal-simulate-btn"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1729] px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#38BDF8] hover:text-white transition cursor-pointer whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Aplicar e Simular</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleApply(false)}
                  data-testid="flow-ai-modal-apply-btn"
                  className="inline-flex items-center gap-1.5 rounded-xl apex-btn-primary px-4 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
                >
                  <span>Aplicar Fluxo no Editor</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
