import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  BrainCircuit,
  Plus,
  Power,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmAttendantPresence,
  CrmOverflowAiIntent,
  CrmOverflowFlowStatus,
  CrmOverflowTriggerMode,
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  CrmWhatsappLineRole,
  CrmWhatsappOverflowRule,
} from '../../types/crmApex';
import {
  formatWhatsappPhoneDisplay,
  inferWhatsappLineCategory,
  normalizeWhatsappLines,
  WHATSAPP_LINE_CATEGORY_LABELS,
  WHATSAPP_LINE_ROLE_LABELS,
} from '../../utils/crmWhatsappMulti';
import {
  evaluateOverflowRule,
  normalizeOverflowAssignments,
  normalizeOverflowRules,
  OVERFLOW_AI_INTENT_META,
  OVERFLOW_FLOW_STATUS_META,
  OVERFLOW_TRIGGER_MODE_META,
} from '../../utils/crmWhatsappOverflow';
import { uid } from '../../utils/format';

interface CrmWhatsappRoutingConfigPanelProps {
  crmState: CrmApexState;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenMonitoringPanel?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const CrmWhatsappRoutingConfigPanel: React.FC<CrmWhatsappRoutingConfigPanelProps> = ({
  crmState,
  onUpdateCrmState,
  onOpenMonitoringPanel,
  onNotify,
}) => {
  const whatsappLines = useMemo(
    () => normalizeWhatsappLines(crmState.whatsappLines, crmState.connection.phoneNumber),
    [crmState.whatsappLines, crmState.connection.phoneNumber],
  );

  const overflowRules = useMemo(
    () => normalizeOverflowRules(crmState.overflowRules, whatsappLines),
    [crmState.overflowRules, whatsappLines],
  );

  const assignments = useMemo(
    () =>
      normalizeOverflowAssignments(crmState.overflowAssignments, {
        contacts: crmState.contacts,
        conversations: crmState.conversations,
        lines: whatsappLines,
        rules: overflowRules,
      }),
    [crmState.overflowAssignments, crmState.contacts, crmState.conversations, whatsappLines, overflowRules],
  );

  // Add WhatsApp line form state
  const [lineLabel, setLineLabel] = useState('');
  const [linePhone, setLinePhone] = useState('');
  const [lineCategory, setLineCategory] = useState<CrmWhatsappLineCategory>('suporte_financeiro');
  const [lineRole, setLineRole] = useState<CrmWhatsappLineRole>('atendimento_humano');
  const [lineAttendant, setLineAttendant] = useState('');
  const [lineFormError, setLineFormError] = useState('');

  // Add Overflow Rule form state
  const [ruleName, setRuleName] = useState('');
  const [ruleTriggerMode, setRuleTriggerMode] = useState<CrmOverflowTriggerMode>('intencao_ia');
  const [ruleAiIntent, setRuleAiIntent] = useState<CrmOverflowAiIntent>('cobranca_boleto');
  const [ruleMinConfidence, setRuleMinConfidence] = useState(65);
  const [ruleFlowStatus, setRuleFlowStatus] =
    useState<CrmOverflowFlowStatus>('duvida_financeira');
  const [ruleTargetCategory, setRuleTargetCategory] =
    useState<CrmWhatsappLineCategory>('suporte_financeiro');
  const [ruleTargetLineId, setRuleTargetLineId] = useState('');
  const [ruleFallbackLineId, setRuleFallbackLineId] = useState('');
  const [ruleKeywords, setRuleKeywords] = useState('');
  const [ruleMaxWaitMin, setRuleMaxWaitMin] = useState(5);
  const [ruleAutoBusy, setRuleAutoBusy] = useState(true);
  const [ruleError, setRuleError] = useState('');

  // Live Rule Tester
  const [testFlowStatus, setTestFlowStatus] =
    useState<CrmOverflowFlowStatus>('duvida_financeira');
  const [testMessage, setTestMessage] = useState('Preciso da segunda via do boleto vencido');
  const [testResult, setTestResult] = useState<{
    summary: string;
    intentLabel: string;
    confidence: number;
    matchedByLabel: string;
    categoryLabel: string;
  } | null>(null);

  const updateLines = (updater: (prev: CrmWhatsappLine[]) => CrmWhatsappLine[]) => {
    onUpdateCrmState((prev) => {
      const current = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      return {
        ...prev,
        whatsappLines: updater(current),
      };
    });
  };

  const updateRules = (
    updater: (prev: CrmWhatsappOverflowRule[]) => CrmWhatsappOverflowRule[],
  ) => {
    onUpdateCrmState((prev) => {
      const lines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      const current = normalizeOverflowRules(prev.overflowRules, lines);
      return {
        ...prev,
        overflowRules: updater(current),
      };
    });
  };

  const handleAddLine = (e: React.FormEvent) => {
    e.preventDefault();
    const label = lineLabel.trim();
    const digits = linePhone.replace(/\D+/g, '');
    if (!label) {
      setLineFormError('Informe um nome para identificar este número (ex: WhatsApp Suporte).');
      return;
    }
    if (digits.length < 10) {
      setLineFormError('Informe um número de WhatsApp válido com DDD.');
      return;
    }

    const created: CrmWhatsappLine = {
      id: `wa-line-${uid()}`,
      label,
      phoneNumber: formatWhatsappPhoneDisplay(linePhone),
      role: lineRole,
      category: lineCategory,
      department: WHATSAPP_LINE_CATEGORY_LABELS[lineCategory].label,
      attendantName: lineAttendant.trim() || 'Equipe Disponível',
      attendantStatus: 'disponivel',
      connectionStatus: 'connected',
      maxConcurrentChats: lineRole === 'triagem_automatica' ? 25 : 6,
      lastHeartbeatIso: new Date().toISOString(),
      active: true,
      isPrimary: whatsappLines.length === 0,
    };

    updateLines((prev) => [...prev, created]);
    setLineLabel('');
    setLinePhone('');
    setLineAttendant('');
    setLineFormError('');
    onNotify(
      `Número "${created.label}" associado como ${WHATSAPP_LINE_CATEGORY_LABELS[lineCategory].label}!`,
      true,
    );
  };

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    const name = ruleName.trim();
    if (!name) {
      setRuleError('Informe um nome claro para a regra de transbordo.');
      return;
    }

    const parsedKeywords = ruleKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    if (ruleTriggerMode === 'palavras_chave' && parsedKeywords.length === 0) {
      setRuleError('Informe ao menos uma palavra-chave separada por vírgula para este gatilho.');
      return;
    }

    const created: CrmWhatsappOverflowRule = {
      id: `ov-rule-${uid()}`,
      name,
      enabled: true,
      triggerMode: ruleTriggerMode,
      flowStatus: ruleFlowStatus,
      aiIntent:
        ruleTriggerMode === 'intencao_ia' || ruleTriggerMode === 'hibrido'
          ? ruleAiIntent
          : undefined,
      minAiConfidence: Math.max(40, Math.min(98, Number(ruleMinConfidence) || 65)),
      triggerKeywords: parsedKeywords,
      targetCategory: ruleTargetCategory,
      targetLineId: ruleTargetLineId || undefined,
      fallbackLineId: ruleFallbackLineId || undefined,
      autoOverflowWhenBusy: ruleAutoBusy,
      maxWaitMinutes: Math.max(1, Math.min(120, Number(ruleMaxWaitMin) || 5)),
      priority: 1,
      updatedAtIso: new Date().toISOString(),
    };

    updateRules((prev) =>
      [created, ...prev].map((r, idx) => ({ ...r, priority: idx + 1 })),
    );
    setRuleName('');
    setRuleKeywords('');
    setRuleTargetLineId('');
    setRuleFallbackLineId('');
    setRuleError('');
    onNotify(`Regra de transbordo "${created.name}" criada e ativada!`, true);
  };

  const handleRunRuleTest = () => {
    const triagem = whatsappLines.find((l) => l.role === 'triagem_automatica');
    const decision = evaluateOverflowRule({
      flowStatus: testFlowStatus,
      messageText: testMessage,
      lines: whatsappLines,
      rules: overflowRules,
      assignments,
      excludeLineId: triagem?.id,
    });

    if (!decision.targetLine) {
      setTestResult({
        summary: 'Nenhum WhatsApp ativo encontrado para este cenário.',
        intentLabel: decision.intentLabel,
        confidence: decision.intentConfidence,
        matchedByLabel: 'Sem correspondência',
        categoryLabel: WHATSAPP_LINE_CATEGORY_LABELS[decision.targetCategory].label,
      });
      return;
    }

    const catLabel = WHATSAPP_LINE_CATEGORY_LABELS[decision.targetCategory].label;
    const matchedByLabel = decision.matchedBy
      ? OVERFLOW_TRIGGER_MODE_META[decision.matchedBy].shortLabel
      : 'Categoria Padrão';

    setTestResult({
      summary: `Destino: ${decision.targetLine.label} (${formatWhatsappPhoneDisplay(decision.targetLine.phoneNumber)}) · Atendente: ${decision.attendantName}${decision.usedFallback ? ' · Contingência acionada' : ''} — ${decision.reason}`,
      intentLabel: decision.intentLabel,
      confidence: decision.intentConfidence,
      matchedByLabel,
      categoryLabel: catLabel,
    });
  };

  return (
    <section
      className="space-y-4"
      data-testid="crm-whatsapp-routing-config-panel"
    >
      {/* Section Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <h3 className="font-extrabold text-slate-900 dark:text-slate-100">
              Canais WhatsApp & Regras de Transbordo (IA + Palavras-chave)
            </h3>
            <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="font-mono-num tabular-nums text-xs font-bold text-teal-700 dark:text-teal-300">
              {whatsappLines.length} número(s) · {overflowRules.filter((r) => r.enabled).length} regra(s) ativa(s)
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Associe números como Atendimento ou Suporte/Financeiro e configure gatilhos automáticos por palavras-chave, intenção identificada pela IA ou status do fluxo.
          </p>
        </div>

        {onOpenMonitoringPanel && (
          <button
            type="button"
            onClick={onOpenMonitoringPanel}
            data-testid="config-open-monitoring-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-3.5 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Abrir Painel de Monitoramento</span>
          </button>
        )}
      </div>

      {/* Block 1: Associate WhatsApp Numbers to Atendimento or Suporte/Financeiro */}
      <div
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
        data-testid="crm-wa-config-lines"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              1. Associação de Números WhatsApp (Atendimento vs. Suporte/Financeiro)
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Classifique cada WhatsApp conectado e vincule o atendente responsável por receber os transbordos
            </p>
          </div>
        </div>

        <div className="divide-y divide-[#163436]">
          {whatsappLines.map((line) => {
            const cat = inferWhatsappLineCategory(line);
            const roleMeta = WHATSAPP_LINE_ROLE_LABELS[line.role];
            return (
              <div
                key={line.id}
                data-testid={`config-line-row-${line.id}`}
                className="px-5 py-3 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center"
              >
                <div className="lg:col-span-3 min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                    {line.label}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
                    {formatWhatsappPhoneDisplay(line.phoneNumber)} · {roleMeta.shortLabel}
                  </div>
                </div>

                <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Categoria do Número
                  <select
                    value={cat}
                    data-testid={`config-line-category-${line.id}`}
                    onChange={(e) => {
                      const nextCat = e.target.value as CrmWhatsappLineCategory;
                      updateLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id
                            ? {
                                ...l,
                                category: nextCat,
                                department: WHATSAPP_LINE_CATEGORY_LABELS[nextCat].label,
                              }
                            : l,
                        ),
                      );
                      onNotify(
                        `"${line.label}" associado como ${WHATSAPP_LINE_CATEGORY_LABELS[nextCat].label}.`,
                        true,
                      );
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                  >
                    <option value="atendimento">Atendimento</option>
                    <option value="suporte_financeiro">Suporte/Financeiro</option>
                  </select>
                </label>

                <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Atendente Responsável
                  <input
                    type="text"
                    value={line.attendantName || ''}
                    data-testid={`config-line-attendant-${line.id}`}
                    onChange={(e) =>
                      updateLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id ? { ...l, attendantName: e.target.value } : l,
                        ),
                      )
                    }
                    placeholder="Nome do atendente"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
                  />
                </label>

                <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Disponibilidade
                  <select
                    value={line.attendantStatus || 'disponivel'}
                    onChange={(e) =>
                      updateLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id
                            ? { ...l, attendantStatus: e.target.value as CrmAttendantPresence }
                            : l,
                        ),
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                  >
                    <option value="disponivel">Disponível</option>
                    <option value="ocupado">Ocupado</option>
                    <option value="ausente">Ausente</option>
                  </select>
                </label>

                <div className="lg:col-span-1 flex items-end justify-end gap-1.5 pt-3 lg:pt-4">
                  <button
                    type="button"
                    onClick={() =>
                      updateLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id
                            ? {
                                ...l,
                                active: !l.active,
                                connectionStatus: !l.active ? 'connected' : 'disconnected',
                              }
                            : l,
                        ),
                      )
                    }
                    title={line.active ? 'Pausar canal' : 'Ativar canal'}
                    className={`rounded-lg border p-1.5 transition cursor-pointer ${
                      line.active
                        ? 'border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] text-teal-700 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  {whatsappLines.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateLines((prev) => prev.filter((l) => l.id !== line.id))
                      }
                      aria-label={`Remover ${line.label}`}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-400 hover:border-rose-500/50 hover:text-rose-300 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Add New WhatsApp Number Form */}
        <form
          onSubmit={handleAddLine}
          data-testid="config-add-wa-form"
          className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/75 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-slate-100">
            <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <span>Adicionar novo WhatsApp e associar categoria</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
            <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Nome do Canal
              <input
                type="text"
                value={lineLabel}
                onChange={(e) => {
                  setLineLabel(e.target.value);
                  setLineFormError('');
                }}
                data-testid="config-new-wa-label"
                placeholder="Ex: WhatsApp 4 · Cobrança"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Número com DDD
              <input
                type="tel"
                value={linePhone}
                onChange={(e) => {
                  setLinePhone(e.target.value);
                  setLineFormError('');
                }}
                data-testid="config-new-wa-phone"
                placeholder="(11) 98765-4321"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Categoria
              <select
                value={lineCategory}
                onChange={(e) => setLineCategory(e.target.value as CrmWhatsappLineCategory)}
                data-testid="config-new-wa-category"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                <option value="atendimento">Atendimento</option>
                <option value="suporte_financeiro">Suporte/Financeiro</option>
              </select>
            </label>

            <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Atendente
              <input
                type="text"
                value={lineAttendant}
                onChange={(e) => setLineAttendant(e.target.value)}
                data-testid="config-new-wa-attendant"
                placeholder="Ex: Juliana Lima"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <label className="lg:col-span-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Papel
              <select
                value={lineRole}
                onChange={(e) => setLineRole(e.target.value as CrmWhatsappLineRole)}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                <option value="atendimento_humano">Equipe</option>
                <option value="triagem_automatica">Triagem</option>
                <option value="misto">Misto</option>
              </select>
            </label>

            <div className="lg:col-span-2">
              <button
                type="submit"
                data-testid="config-new-wa-submit"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-3 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Associar Número</span>
              </button>
            </div>
          </div>

          {lineFormError && (
            <p className="text-xs font-semibold text-rose-300" role="alert">
              {lineFormError}
            </p>
          )}
        </form>
      </div>

      {/* Block 2: Automatic Overflow Rules (Keywords, AI Intent, Flow Status) */}
      <div
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
        data-testid="crm-wa-config-rules"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
            2. Regras de Transbordo Automático (Atendimento ↔ Suporte/Financeiro)
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Defina gatilhos por palavras-chave, intenção identificada pela IA ou status do fluxo — com SLA configurável e contingência se o atendente estiver ocupado
          </p>
        </div>

        <div className="divide-y divide-[#163436]">
          {overflowRules.map((rule) => {
            const flowMeta = OVERFLOW_FLOW_STATUS_META[rule.flowStatus];
            const mode = rule.triggerMode || 'hibrido';
            const modeMeta = OVERFLOW_TRIGGER_MODE_META[mode];
            const intentMeta = rule.aiIntent ? OVERFLOW_AI_INTENT_META[rule.aiIntent] : null;
            const targetLine = whatsappLines.find((l) => l.id === rule.targetLineId);
            const fallbackLine = whatsappLines.find((l) => l.id === rule.fallbackLineId);
            const catLabel = WHATSAPP_LINE_CATEGORY_LABELS[rule.targetCategory].label;

            return (
              <div
                key={rule.id}
                data-testid={`config-rule-row-${rule.id}`}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono-num text-teal-700 dark:text-teal-300 font-bold">
                      #{rule.priority}
                    </span>
                    <span className="font-extrabold text-slate-900 dark:text-slate-100">{rule.name}</span>
                    <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-sky-300">{modeMeta.shortLabel}</span>
                    <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                      ·
                    </span>
                    <span className={rule.enabled ? 'text-teal-600 dark:text-teal-400 font-semibold' : 'text-[#94A3B8]'}>
                      {rule.enabled ? 'Ativa' : 'Pausada'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    {intentMeta && (mode === 'intencao_ia' || mode === 'hibrido') && (
                      <span>
                        Intenção IA:{' '}
                        <strong className="text-slate-800 dark:text-slate-100">
                          {intentMeta.shortLabel} (≥{rule.minAiConfidence || 65}%)
                        </strong>
                      </span>
                    )}
                    {rule.triggerKeywords &&
                      rule.triggerKeywords.length > 0 &&
                      (mode === 'palavras_chave' || mode === 'hibrido') && (
                        <>
                          {intentMeta && mode === 'hibrido' && <span aria-hidden="true">·</span>}
                          <span>
                            Palavras:{' '}
                            <strong className="text-slate-800 dark:text-slate-100">
                              {rule.triggerKeywords.slice(0, 5).join(', ')}
                            </strong>
                          </span>
                        </>
                      )}
                    {mode === 'status_fluxo' && (
                      <span>
                        Status: <strong className="text-slate-800 dark:text-slate-100">{flowMeta.label}</strong>
                      </span>
                    )}
                    <ArrowRight className="h-3 w-3 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                    <span>
                      Categoria: <strong className="text-teal-700 dark:text-teal-300">{catLabel}</strong>
                    </span>
                    {targetLine && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Canal: {targetLine.label} ({targetLine.attendantName || 'Equipe'})
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">SLA {rule.maxWaitMinutes || 5} min</span>
                    {rule.autoOverflowWhenBusy && fallbackLine && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Se ocupado: {fallbackLine.label} ({fallbackLine.attendantName || 'Contingência'})
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      updateRules((prev) =>
                        prev.map((r) =>
                          r.id === rule.id ? { ...r, enabled: !r.enabled } : r,
                        ),
                      )
                    }
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                      rule.enabled
                        ? 'border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] text-teal-700 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {rule.enabled ? 'Ativa' : 'Pausada'}
                  </button>

                  {overflowRules.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateRules((prev) => prev.filter((r) => r.id !== rule.id))
                      }
                      aria-label={`Remover regra ${rule.name}`}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-400 hover:border-rose-500/50 hover:text-rose-300 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Create New Overflow Rule Form */}
        <form
          onSubmit={handleAddRule}
          data-testid="config-add-rule-form"
          className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/75 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-slate-100">
            <ArrowRightLeft className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <span>Nova Regra de Transbordo Automático</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
            <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Nome da Regra
              <input
                type="text"
                value={ruleName}
                onChange={(e) => {
                  setRuleName(e.target.value);
                  setRuleError('');
                }}
                data-testid="config-new-rule-name"
                placeholder="Ex: IA Cobrança → Financeiro"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Critério / Gatilho
              <select
                value={ruleTriggerMode}
                onChange={(e) => {
                  setRuleTriggerMode(e.target.value as CrmOverflowTriggerMode);
                  setRuleError('');
                }}
                data-testid="config-new-rule-trigger-mode"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                {(Object.keys(OVERFLOW_TRIGGER_MODE_META) as CrmOverflowTriggerMode[]).map((k) => (
                  <option key={k} value={k}>
                    {OVERFLOW_TRIGGER_MODE_META[k].label}
                  </option>
                ))}
              </select>
            </label>

            {ruleTriggerMode === 'intencao_ia' || ruleTriggerMode === 'hibrido' ? (
              <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Intenção Identificada pela IA
                <select
                  value={ruleAiIntent}
                  onChange={(e) => {
                    const nextIntent = e.target.value as CrmOverflowAiIntent;
                    setRuleAiIntent(nextIntent);
                    const meta = OVERFLOW_AI_INTENT_META[nextIntent];
                    setRuleTargetCategory(meta.recommendedCategory);
                    setRuleFlowStatus(meta.recommendedFlowStatus);
                  }}
                  data-testid="config-new-rule-ai-intent"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                >
                  {(Object.keys(OVERFLOW_AI_INTENT_META) as CrmOverflowAiIntent[]).map((k) => (
                    <option key={k} value={k}>
                      {OVERFLOW_AI_INTENT_META[k].label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Status do Fluxo
                <select
                  value={ruleFlowStatus}
                  onChange={(e) => setRuleFlowStatus(e.target.value as CrmOverflowFlowStatus)}
                  data-testid="config-new-rule-status"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
                >
                  {(Object.keys(OVERFLOW_FLOW_STATUS_META) as CrmOverflowFlowStatus[]).map((k) => (
                    <option key={k} value={k}>
                      {OVERFLOW_FLOW_STATUS_META[k].label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Categoria Destino
              <select
                value={ruleTargetCategory}
                onChange={(e) =>
                  setRuleTargetCategory(e.target.value as CrmWhatsappLineCategory)
                }
                data-testid="config-new-rule-category"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                <option value="atendimento">Atendimento</option>
                <option value="suporte_financeiro">Suporte/Financeiro</option>
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
            <label className="lg:col-span-4 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Palavras-chave {ruleTriggerMode === 'palavras_chave' ? '(obrigatório)' : '(opcional)'}
              <input
                type="text"
                value={ruleKeywords}
                onChange={(e) => {
                  setRuleKeywords(e.target.value);
                  setRuleError('');
                }}
                data-testid="config-new-rule-keywords"
                placeholder="Ex: boleto, segunda via, pix, suporte, erro"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <label className="lg:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              WhatsApp Principal
              <select
                value={ruleTargetLineId}
                onChange={(e) => setRuleTargetLineId(e.target.value)}
                data-testid="config-new-rule-target-line"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                <option value="">Automático (menor fila)</option>
                {whatsappLines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Contingência (Ocupado)
              <select
                value={ruleFallbackLineId}
                onChange={(e) => setRuleFallbackLineId(e.target.value)}
                data-testid="config-new-rule-fallback-line"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                <option value="">Próximo disponível</option>
                {whatsappLines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="lg:col-span-1 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Conf. IA %
              <input
                type="number"
                min={40}
                max={98}
                value={ruleMinConfidence}
                onChange={(e) => setRuleMinConfidence(Number(e.target.value) || 65)}
                data-testid="config-new-rule-confidence"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <label className="lg:col-span-2 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              SLA Máximo (min)
              <input
                type="number"
                min={1}
                max={120}
                value={ruleMaxWaitMin}
                onChange={(e) => setRuleMaxWaitMin(Number(e.target.value) || 5)}
                data-testid="config-new-rule-sla"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-800 dark:text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={ruleAutoBusy}
                onChange={(e) => setRuleAutoBusy(e.target.checked)}
                className="rounded border-slate-200 dark:border-slate-700 accent-[#10B981]"
              />
              <span>Transbordar automaticamente se o atendente principal estiver ocupado</span>
            </label>

            <button
              type="submit"
              data-testid="config-new-rule-submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Salvar Regra</span>
            </button>
          </div>

          {ruleError && (
            <p className="text-xs font-semibold text-rose-300" role="alert">
              {ruleError}
            </p>
          )}
        </form>

        {/* Quick Live AI Intent & Keyword Rule Tester */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap">
              <BrainCircuit className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              <span>Testar IA & Gatilho:</span>
            </span>
            <select
              value={testFlowStatus}
              onChange={(e) => setTestFlowStatus(e.target.value as CrmOverflowFlowStatus)}
              data-testid="config-test-rule-status"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
            >
              {(Object.keys(OVERFLOW_FLOW_STATUS_META) as CrmOverflowFlowStatus[]).map((k) => (
                <option key={k} value={k}>
                  {OVERFLOW_FLOW_STATUS_META[k].label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              data-testid="config-test-rule-msg"
              className="flex-1 min-w-[200px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              placeholder="Digite uma frase real do cliente para testar a IA e as regras..."
            />
            <button
              type="button"
              onClick={handleRunRuleTest}
              data-testid="config-test-rule-btn"
              className="rounded-xl border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-1.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer whitespace-nowrap"
            >
              Testar Regra Agora
            </button>
          </div>

          {testResult && (
            <div
              data-testid="config-test-rule-output"
              className="rounded-xl border border-teal-200 dark:border-teal-500/35 bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2.5 space-y-1 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className="text-sky-300">
                  Intenção IA: {testResult.intentLabel} ({testResult.confidence}%)
                </span>
                <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="text-amber-300">Gatilho: {testResult.matchedByLabel}</span>
                <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span className="text-teal-700 dark:text-teal-300">Categoria: {testResult.categoryLabel}</span>
              </div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">{testResult.summary}</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
