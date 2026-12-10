import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  FileCode2,
  Loader2,
  Play,
  Power,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import type { AppState } from '../../types/apex';
import type {
  CrmAiSystemInstructions,
  CrmAiToneOfVoice,
  CrmApexState,
} from '../../types/crmApex';
import { getTonePresetMeta, TONE_OF_VOICE_PRESETS } from '../../utils/crmApexEngine';
import {
  compileDynamicCompanyContext,
  compileDynamicSystemInstructions,
  createDefaultAiSystemInstructions,
  normalizeAiSystemInstructions,
  SYSTEM_INSTRUCTION_PRESETS,
} from '../../utils/crmSystemInstructions';
import {
  buildAutoResponderCopilotPayload,
  matchAutoResponderRule,
} from '../../utils/crmAutoResponder';

export interface CrmAiSystemInstructionsManagerProps {
  crmState: CrmApexState;
  officeProfile?: AppState['config']['prest'];
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenAutoResponder?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const QUICK_TEST_SAMPLES = [
  'Oi, preciso da 2ª via do meu boleto deste mês.',
  'Qual o horário de atendimento e como funcionam os planos de vocês?',
  'Tenho dúvida sobre o imposto DAS deste mês.',
];

export const CrmAiSystemInstructionsManager: React.FC<CrmAiSystemInstructionsManagerProps> = ({
  crmState,
  officeProfile,
  onUpdateCrmState,
  onOpenAutoResponder,
  onNotify,
}) => {
  const instructions = useMemo(
    () => normalizeAiSystemInstructions(crmState.aiSystemInstructions),
    [crmState.aiSystemInstructions],
  );

  const [testInput, setTestInput] = useState(QUICK_TEST_SAMPLES[0]);
  const [testLoading, setTestLoading] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    ruleName: string;
    toneLabel: string;
    replyText: string;
  } | null>(null);

  const updateInstructions = (patch: Partial<CrmAiSystemInstructions>) => {
    const nowIso = new Date().toISOString();
    onUpdateCrmState((prev) => {
      const current = normalizeAiSystemInstructions(prev.aiSystemInstructions);
      return {
        ...prev,
        aiSystemInstructions: {
          ...current,
          ...patch,
          updatedAtIso: nowIso,
        },
      };
    });
  };

  const handleImportOfficeProfile = () => {
    const name = officeProfile?.nome?.trim() || 'APEX Inteligência Empresarial';
    const city = officeProfile?.cidade?.trim();
    const phone = officeProfile?.contato?.trim();
    const email = officeProfile?.email?.trim();
    const extraParts = [
      city ? `Localização: ${city}.` : '',
      phone ? `Telefone/WhatsApp oficial: ${phone}.` : '',
      email ? `E-mail institucional: ${email}.` : '',
    ].filter(Boolean);

    const nextContext = extraParts.length
      ? `${instructions.companyContext.trim()}\n${extraParts.join(' ')}`.trim()
      : instructions.companyContext;

    updateInstructions({
      companyName: name,
      companyContext: nextContext,
    });
    onNotify(`Dados institucionais de "${name}" sincronizados no contexto da IA.`);
  };

  const handleResetDefaults = () => {
    const defaults = createDefaultAiSystemInstructions();
    updateInstructions(defaults);
    onNotify('Instruções de sistema restauradas para o padrão APEX.');
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = SYSTEM_INSTRUCTION_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    updateInstructions({
      toneOfVoice: preset.toneOfVoice,
      toneInstructions: preset.toneInstructions,
      systemDirectives: preset.systemDirectives,
      restrictions: preset.restrictions,
    });
    onNotify(`Perfil "${preset.label}" aplicado dinamicamente ao Auto-Responder.`);
  };

  const handleRunQuickTest = async (overrideText?: string) => {
    const sample = (overrideText !== undefined ? overrideText : testInput).trim();
    if (!sample || testLoading) return;
    if (overrideText !== undefined) setTestInput(sample);

    setTestError(null);
    setTestResult(null);

    const rules = crmState.autoResponderRules || [];
    const matched = matchAutoResponderRule(sample, rules);
    const agent =
      (matched && crmState.aiAgents.find((a) => a.id === matched.rule.agentId)) ||
      crmState.aiAgents[0];

    if (!agent) {
      setTestError('Configure ao menos um Agente de IA para executar o teste.');
      return;
    }

    const effectiveRule = matched?.rule || {
      id: 'preview-rule',
      name: 'Teste Direto de Instruções de Sistema',
      enabled: true,
      keywords: [],
      matchMode: 'any' as const,
      responseMode: 'ai_persona' as const,
      agentId: agent.id,
      aiGuidance: 'Responda utilizando rigorosamente o tom de voz e o contexto da empresa.',
      cooldownMinutes: 0,
      triggerCount: 0,
      updatedAtIso: new Date().toISOString(),
    };

    setTestLoading(true);
    try {
      const payload = buildAutoResponderCopilotPayload({
        rule: effectiveRule,
        agent,
        matchedKeywords: matched?.matchedKeywords || [],
        incomingMessage: sample,
        contactName: 'Cliente WhatsApp',
        companyName: instructions.companyName || 'Empresa Cliente',
        systemInstructions: instructions,
      });

      const res = await fetch('/api/crm-apex/copilot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        output?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.output) {
        throw new Error(data.error || 'Não foi possível gerar a resposta com as instruções atuais.');
      }

      const activeTone = getTonePresetMeta(
        instructions.enabled && instructions.applyToAutoResponder
          ? instructions.toneOfVoice
          : agent.toneOfVoice,
      );

      setTestResult({
        ruleName: matched ? matched.rule.name : 'Resposta Direta (Sem gatilho específico)',
        toneLabel: activeTone.label,
        replyText: data.output.trim(),
      });
    } catch (err) {
      setTestError(
        err instanceof Error ? err.message : 'Erro ao testar as instruções de sistema da IA.',
      );
    } finally {
      setTestLoading(false);
    }
  };

  const activeToneMeta = getTonePresetMeta(instructions.toneOfVoice);
  const compiledPrompt = useMemo(
    () => compileDynamicSystemInstructions(instructions),
    [instructions],
  );
  const compiledContext = useMemo(
    () => compileDynamicCompanyContext(instructions),
    [instructions],
  );
  const fullCompiledPreview = [compiledPrompt, compiledContext].filter(Boolean).join('\n\n');
  const activeAutoResponderRulesCount = (crmState.autoResponderRules || []).filter(
    (r) => r.enabled && r.responseMode === 'ai_persona',
  ).length;
  const isSynced = instructions.enabled && instructions.applyToAutoResponder;

  return (
    <div className="space-y-4" data-testid="crm-system-instructions-view">
      {/* Top Control Header */}
      <section className="apex-crm-card rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <FileCode2 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Instruções de Sistema &amp; Contexto da Empresa
            </h3>
            <span className="text-xs text-sky-700 dark:text-sky-300 font-mono-num tabular-nums">
              · Tom: {activeToneMeta.label} · {activeAutoResponderRulesCount} regra(s) IA conectadas
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            {isSynced
              ? 'Sincronização ativa: qualquer ajuste feito aqui atualiza instantaneamente as respostas do Auto-Responder no WhatsApp.'
              : 'Sincronização pausada: ative abaixo para que o Auto-Responder do WhatsApp utilize este tom de voz e contexto da empresa.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              updateInstructions({
                enabled: true,
                applyToAutoResponder: !isSynced,
              })
            }
            data-testid="sys-inst-sync-toggle"
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
              isSynced
                ? 'border-[#10B981]/55 bg-[#10B981]/18 text-teal-700 dark:text-teal-300'
                : 'border-[#254463] bg-slate-50 dark:bg-[#0E1729] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>
              {isSynced ? 'Auto-Responder Sincronizado' : 'Sincronização Pausada'}
            </span>
          </button>

          {officeProfile?.nome && (
            <button
              type="button"
              onClick={handleImportOfficeProfile}
              data-testid="sys-inst-import-office-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:border-[#34D399] transition cursor-pointer whitespace-nowrap"
            >
              <Building2 className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span>Importar dados do escritório</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleResetDefaults}
            data-testid="sys-inst-reset-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-[#34D399] hover:text-[#F0F9FF] transition cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restaurar padrão</span>
          </button>

          {onOpenAutoResponder && (
            <button
              type="button"
              onClick={onOpenAutoResponder}
              data-testid="sys-inst-open-ar-btn"
              className="inline-flex items-center gap-1.5 rounded-xl apex-btn-gold px-3.5 py-2 text-xs font-extrabold transition cursor-pointer whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Abrir Auto-Responder</span>
            </button>
          )}
        </div>
      </section>

      {/* Main 2-Column Studio */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Column (7/12): Dynamic Editors */}
        <section className="xl:col-span-7 space-y-4">
          {/* Card 1: Contexto Dinâmico da Empresa */}
          <div className="apex-crm-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/80 flex items-center gap-2.5">
              <Building2 className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Contexto Dinâmico da Empresa
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Informações institucionais, serviços, horários e regras consultadas pela IA no WhatsApp
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Nome da Empresa / Escritório
                  <input
                    type="text"
                    value={instructions.companyName}
                    data-testid="sys-inst-company-name"
                    onChange={(e) => updateInstructions({ companyName: e.target.value })}
                    placeholder="Ex: APEX Inteligência Empresarial"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Segmento &amp; Especialidade
                  <input
                    type="text"
                    value={instructions.companySegment}
                    data-testid="sys-inst-company-segment"
                    onChange={(e) => updateInstructions({ companySegment: e.target.value })}
                    placeholder="Ex: Contabilidade Digital e BPO Financeiro"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>
              </div>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Horário de Atendimento &amp; Canais Oficiais
                <input
                  type="text"
                  value={instructions.businessHours}
                  data-testid="sys-inst-business-hours"
                  onChange={(e) => updateInstructions({ businessHours: e.target.value })}
                  placeholder="Ex: Segunda a sexta, das 08h às 18h (horário de Brasília)"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Contexto da Empresa (serviços, planos, diferenciais e informações-chave)
                <textarea
                  rows={4}
                  value={instructions.companyContext}
                  data-testid="sys-inst-company-context"
                  onChange={(e) => updateInstructions({ companyContext: e.target.value })}
                  placeholder="Descreva os serviços, públicos atendidos, portal do cliente, prazos e diferenciais que o Auto-Responder deve conhecer..."
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Card 2: Tom de Voz Dinâmico */}
          <div className="apex-crm-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/80 flex items-center gap-2.5">
              <Volume2 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Tom de Voz Dinâmico do Auto-Responder
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Altere o estilo de comunicação em um clique sem precisar editar cada regra individualmente
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2"
                role="radiogroup"
                aria-label="Selecionar tom de voz dinâmico da IA"
              >
                {TONE_OF_VOICE_PRESETS.map((preset) => {
                  const active = instructions.toneOfVoice === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`sys-tone-option-${preset.id}`}
                      onClick={() =>
                        updateInstructions({ toneOfVoice: preset.id as CrmAiToneOfVoice })
                      }
                      className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                        active
                          ? 'border-teal-500 dark:border-teal-400 bg-gradient-to-br from-[#0F2C52] via-[#0B3B4B] to-[#084A3A]'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] hover:border-[#2B5D84]'
                      }`}
                    >
                      <div
                        className={`text-[11px] font-extrabold ${
                          active ? 'text-teal-700 dark:text-teal-300' : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {preset.label}
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-slate-600 dark:text-slate-300">
                        {preset.shortDesc}
                      </p>
                    </button>
                  );
                })}
              </div>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Diretrizes de Estilo, Saudação e Fechamento
                <textarea
                  rows={2}
                  value={instructions.toneInstructions}
                  data-testid="sys-inst-tone-instructions"
                  onChange={(e) => updateInstructions({ toneInstructions: e.target.value })}
                  placeholder="Ex: Cumprimente pelo primeiro nome, evite textos longos e termine com pergunta clara."
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Card 3: Instruções de Sistema & Restrições */}
          <div className="apex-crm-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                    Instruções de Sistema (System Prompt) &amp; Limites
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Diretrizes centrais de comportamento e políticas obrigatórias da IA
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {SYSTEM_INSTRUCTION_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`sys-preset-${preset.id}`}
                    onClick={() => handleApplyPreset(preset.id)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7] transition cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-3.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Instruções Principais de Sistema
                <textarea
                  rows={4}
                  value={instructions.systemDirectives}
                  data-testid="sys-inst-directives"
                  onChange={(e) => updateInstructions({ systemDirectives: e.target.value })}
                  placeholder="Defina como a IA deve se comportar, conduzir o atendimento e estruturar respostas no WhatsApp..."
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>

              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                  <span>Políticas, Restrições e Regras de Escalonamento Humano</span>
                </span>
                <textarea
                  rows={2}
                  value={instructions.restrictions}
                  data-testid="sys-inst-restrictions"
                  onChange={(e) => updateInstructions({ restrictions: e.target.value })}
                  placeholder="Ex: Nunca prometer descontos fora da tabela; encaminhar casos fiscais urgentes ao consultor humano."
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                />
              </label>

              <div className="flex items-center justify-between text-[11px] text-[#8BB3CE]">
                <span className="inline-flex items-center gap-1.5 text-teal-700 dark:text-teal-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Alterações salvas automaticamente no CRM APEX</span>
                </span>
                <span className="font-mono-num tabular-nums">
                  {fullCompiledPreview.length.toLocaleString('pt-BR')} caracteres compilados
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Right Column (5/12): Live Compiled Prompt + Quick Auto-Responder Test */}
        <aside className="xl:col-span-5 xl:sticky xl:top-4 space-y-4">
          {/* Live Compiled Preview */}
          <div className="apex-crm-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/80 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Prévia Compilada Enviada ao Auto-Responder
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Atualizada em tempo real conforme você edita à esquerda
                </p>
              </div>
              <span
                className={`text-[11px] font-extrabold shrink-0 ${
                  isSynced ? 'text-teal-600 dark:text-teal-400' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {isSynced ? 'Ativo' : 'Pausado'}
              </span>
            </div>

            <div className="p-4">
              <pre
                data-testid="sys-inst-compiled-preview"
                className="max-h-[260px] overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] p-3.5 font-mono-num text-[11px] leading-relaxed text-slate-700 dark:text-[#D6EAFF]"
              >
                {fullCompiledPreview || 'Nenhuma instrução de sistema definida.'}
              </pre>
            </div>
          </div>

          {/* Quick Live Auto-Responder Test */}
          <div className="apex-crm-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/80 flex items-center gap-2.5">
              <Zap className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Teste Dinâmico do Auto-Responder
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Valide como a IA responde usando o tom e o contexto atualizados
                </p>
              </div>
            </div>

            <div className="p-4 space-y-3">
              <textarea
                rows={2}
                value={testInput}
                data-testid="sys-inst-test-input"
                onChange={(e) => setTestInput(e.target.value)}
                placeholder="Digite uma mensagem de cliente para testar..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />

              <div className="flex flex-col gap-1.5">
                {QUICK_TEST_SAMPLES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void handleRunQuickTest(sample)}
                    className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-[11px] text-slate-800 dark:text-slate-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
                  >
                    “{sample}”
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={testLoading || !testInput.trim()}
                onClick={() => void handleRunQuickTest()}
                data-testid="sys-inst-quick-test-btn"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl apex-btn-gold px-4 py-2.5 text-xs font-extrabold transition disabled:opacity-50 cursor-pointer"
              >
                {testLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Gerando resposta com contexto atualizado...</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>Testar Resposta com Instruções Atuais</span>
                  </>
                )}
              </button>

              {testError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
                  {testError}
                </div>
              )}

              {testResult && (
                <div
                  data-testid="sys-inst-test-result"
                  className="rounded-xl border border-teal-300 dark:border-teal-500/45 bg-slate-50 dark:bg-[#0B1120] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 pb-2">
                    <span className="font-extrabold text-teal-700 dark:text-teal-300">{testResult.ruleName}</span>
                    <span>Tom: {testResult.toneLabel}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                    {testResult.replyText}
                  </p>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
