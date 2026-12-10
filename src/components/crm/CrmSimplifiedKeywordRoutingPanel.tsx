import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  Power,
  Search,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  CrmWhatsappOverflowRule,
} from '../../types/crmApex';
import {
  formatWhatsappPhoneDisplay,
  inferWhatsappLineCategory,
  normalizeWhatsappLines,
  WHATSAPP_LINE_CATEGORY_LABELS,
} from '../../utils/crmWhatsappMulti';
import {
  normalizeOverflowAssignments,
  normalizeOverflowRules,
} from '../../utils/crmWhatsappOverflow';
import {
  KEYWORD_ROUTING_PRESETS,
  parseKeywordList,
  testKeywordRoutingMatch,
  upsertKeywordRoutingRule,
} from '../../utils/crmWhatsappKeywordRouting';
import { uid } from '../../utils/format';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmSimplifiedKeywordRoutingPanelProps {
  crmState: CrmApexState;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenMonitoringPanel?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const CrmSimplifiedKeywordRoutingPanel: React.FC<CrmSimplifiedKeywordRoutingPanelProps> = ({
  crmState,
  onUpdateCrmState,
  onOpenMonitoringPanel,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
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
    [
      crmState.overflowAssignments,
      crmState.contacts,
      crmState.conversations,
      whatsappLines,
      overflowRules,
    ],
  );

  const destinationLines = useMemo(
    () => whatsappLines.filter((l) => l.role !== 'triagem_automatica'),
    [whatsappLines],
  );

  const linesForCategory = (cat: CrmWhatsappLineCategory) =>
    destinationLines.filter((l) => inferWhatsappLineCategory(l) === cat);

  const [targetCategory, setTargetCategory] =
    useState<CrmWhatsappLineCategory>('suporte_financeiro');
  const [targetLineId, setTargetLineId] = useState<string>(() => {
    const initial = destinationLines.find(
      (l) => inferWhatsappLineCategory(l) === 'suporte_financeiro',
    );
    return initial?.id || destinationLines[0]?.id || '';
  });
  const [keywordsInput, setKeywordsInput] = useState('');
  const [ruleLabelInput, setRuleLabelInput] = useState('');
  const [formError, setFormError] = useState('');

  // Inline quick add distinct WhatsApp number
  const [showAddNumber, setShowAddNumber] = useState(false);
  const [newNumLabel, setNewNumLabel] = useState('');
  const [newNumPhone, setNewNumPhone] = useState('');
  const [newNumCategory, setNewNumCategory] =
    useState<CrmWhatsappLineCategory>('suporte_financeiro');
  const [newNumAttendant, setNewNumAttendant] = useState('');

  // Instant keyword simulator
  const [testPhrase, setTestPhrase] = useState('');
  const [testOutcome, setTestOutcome] = useState<ReturnType<typeof testKeywordRoutingMatch> | null>(
    null,
  );

  const effectiveTargetLineId = useMemo(() => {
    if (destinationLines.some((l) => l.id === targetLineId)) return targetLineId;
    const catMatch = linesForCategory(targetCategory)[0];
    return catMatch?.id || destinationLines[0]?.id || '';
  }, [destinationLines, targetLineId, targetCategory]);

  const keywordRules = useMemo(
    () =>
      overflowRules.filter(
        (r) =>
          r.triggerMode === 'palavras_chave' ||
          (Array.isArray(r.triggerKeywords) && r.triggerKeywords.length > 0),
      ),
    [overflowRules],
  );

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

  const handleSelectCategory = (cat: CrmWhatsappLineCategory) => {
    setTargetCategory(cat);
    const preferred = linesForCategory(cat)[0];
    if (preferred) {
      setTargetLineId(preferred.id);
    }
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = KEYWORD_ROUTING_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setTargetCategory(preset.category);
    const preferred = linesForCategory(preset.category)[0] || destinationLines[0];
    if (preferred) setTargetLineId(preferred.id);
    setKeywordsInput(preset.keywords.join(', '));
    setRuleLabelInput(preset.ruleName);
    setFormError('');
  };

  const handleSaveMapping = (e: React.FormEvent) => {
    e.preventDefault();
    const keywords = parseKeywordList(keywordsInput);
    if (keywords.length === 0) {
      setFormError('Informe ao menos uma palavra-chave separada por vírgula (ex: boleto, pix).');
      return;
    }
    if (!effectiveTargetLineId) {
      setFormError('Cadastre ou selecione um número de WhatsApp de destino.');
      return;
    }

    let createdName = '';
    updateRules((prev) => {
      const res = upsertKeywordRoutingRule(prev, whatsappLines, {
        name: ruleLabelInput,
        keywords,
        targetCategory,
        targetLineId: effectiveTargetLineId,
      });
      createdName = res.rule.name;
      return res.rules;
    });

    setKeywordsInput('');
    setRuleLabelInput('');
    setFormError('');
    onNotify(`Mapeamento "${createdName}" salvo e ativo para transbordo automático!`, true);
  };

  const handleQuickAddWhatsapp = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = newNumPhone.replace(/\D+/g, '');
    if (!newNumLabel.trim() || digits.length < 10) {
      onNotify('Informe nome e número com DDD para adicionar o WhatsApp.', false);
      return;
    }

    const created: CrmWhatsappLine = {
      id: `wa-line-${uid()}`,
      label: newNumLabel.trim(),
      phoneNumber: formatWhatsappPhoneDisplay(newNumPhone),
      role: 'atendimento_humano',
      category: newNumCategory,
      department: WHATSAPP_LINE_CATEGORY_LABELS[newNumCategory].label,
      attendantName: newNumAttendant.trim() || 'Equipe Responsável',
      attendantStatus: 'disponivel',
      connectionStatus: 'connected',
      maxConcurrentChats: 6,
      lastHeartbeatIso: new Date().toISOString(),
      active: true,
      isPrimary: false,
    };

    updateLines((prev) => [...prev, created]);
    setTargetCategory(newNumCategory);
    setTargetLineId(created.id);
    setNewNumLabel('');
    setNewNumPhone('');
    setNewNumAttendant('');
    setShowAddNumber(false);
    onNotify(
      `WhatsApp "${created.label}" (${created.phoneNumber}) cadastrado em ${WHATSAPP_LINE_CATEGORY_LABELS[newNumCategory].label}.`,
      true,
    );
  };

  const handleReassignLine = (rule: CrmWhatsappOverflowRule, newLineId: string) => {
    const line = whatsappLines.find((l) => l.id === newLineId);
    if (!line) return;
    const cat = inferWhatsappLineCategory(line);
    updateRules((prev) =>
      prev.map((r) =>
        r.id === rule.id
          ? {
              ...r,
              targetLineId: line.id,
              targetCategory: cat,
              flowStatus: cat === 'suporte_financeiro' ? 'duvida_financeira' : 'aguardando_humano',
              updatedAtIso: new Date().toISOString(),
            }
          : r,
      ),
    );
    onNotify(`Regra "${rule.name}" direcionada para ${line.label} (${line.phoneNumber}).`, true);
  };

  const handleToggleRule = (ruleId: string) => {
    updateRules((prev) =>
      prev.map((r) =>
        r.id === ruleId ? { ...r, enabled: !r.enabled, updatedAtIso: new Date().toISOString() } : r,
      ),
    );
  };

  const handleDeleteRule = async (rule: CrmWhatsappOverflowRule) => {
    const ok = await confirmDelete({
      entityLabel: 'mapeamento por palavra-chave',
      itemName: rule.name,
    });
    if (!ok) return;
    updateRules((prev) => prev.filter((r) => r.id !== rule.id));
    onNotify(`Mapeamento "${rule.name}" removido.`, true);
  };

  const handleRunTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testPhrase.trim()) return;
    const outcome = testKeywordRoutingMatch({
      messageText: testPhrase,
      lines: whatsappLines,
      rules: overflowRules,
      assignments,
    });
    setTestOutcome(outcome);
  };

  return (
    <section
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-5 space-y-5"
      data-testid="crm-simplified-keyword-routing-panel"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              Transbordo Rápido por Palavras-chave (Atendimento ↔ Suporte/Financeiro)
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Mapeie palavras-chave específicas diretamente para números de WhatsApp distintos e
            direcione o cliente automaticamente para o setor certo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddNumber((v) => !v)}
            data-testid="simple-kw-toggle-add-number"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer"
          >
            <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>{showAddNumber ? 'Ocultar Novo Número' : '+ Adicionar WhatsApp'}</span>
            {showAddNumber ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {onOpenMonitoringPanel && (
            <button
              type="button"
              onClick={onOpenMonitoringPanel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/35 px-3 py-1.5 text-xs font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Monitoramento ao Vivo</span>
            </button>
          )}
        </div>
      </div>

      {/* Distinct WhatsApp Channels Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {(['atendimento', 'suporte_financeiro'] as const).map((cat) => {
          const catLines = linesForCategory(cat);
          const isSup = cat === 'suporte_financeiro';
          return (
            <div
              key={cat}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0B1120] p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-extrabold ${
                    isSup
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-teal-700 dark:text-teal-300'
                  }`}
                >
                  {WHATSAPP_LINE_CATEGORY_LABELS[cat].label}
                </span>
                <span className="font-mono-num text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {catLines.length} número(s)
                </span>
              </div>
              {catLines.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Nenhum WhatsApp cadastrado neste setor. Clique em "+ Adicionar WhatsApp".
                </p>
              ) : (
                <div className="space-y-1.5">
                  {catLines.map((line) => (
                    <div
                      key={line.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {line.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {line.attendantName}
                        </div>
                      </div>
                      <span className="font-mono-num text-[11px] font-bold text-teal-700 dark:text-teal-300 shrink-0">
                        {line.phoneNumber}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Optional Inline Add Distinct WhatsApp Number */}
      {showAddNumber && (
        <form
          onSubmit={handleQuickAddWhatsapp}
          data-testid="simple-kw-add-number-form"
          className="rounded-xl border border-teal-200 dark:border-teal-500/40 bg-teal-50/40 dark:bg-teal-950/20 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end"
        >
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Nome do WhatsApp *
            <input
              type="text"
              required
              value={newNumLabel}
              onChange={(e) => setNewNumLabel(e.target.value)}
              placeholder="Ex: WhatsApp Cobrança"
              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
            />
          </label>
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Número com DDD *
            <input
              type="text"
              required
              value={newNumPhone}
              onChange={(e) => setNewNumPhone(e.target.value)}
              placeholder="(11) 99988-7766"
              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 font-mono-num text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
            />
          </label>
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Setor
            <select
              value={newNumCategory}
              onChange={(e) => setNewNumCategory(e.target.value as CrmWhatsappLineCategory)}
              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
            >
              <option value="atendimento">Atendimento</option>
              <option value="suporte_financeiro">Suporte / Financeiro</option>
            </select>
          </label>
          <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
            Responsável
            <input
              type="text"
              value={newNumAttendant}
              onChange={(e) => setNewNumAttendant(e.target.value)}
              placeholder="Ex: Ana Financeiro"
              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
            />
          </label>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3 py-1.5 h-[34px] text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Salvar Número</span>
          </button>
        </form>
      )}

      {/* Simplified Keyword -> WhatsApp Mapping Creator */}
      <form
        onSubmit={handleSaveMapping}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-4 space-y-3"
        data-testid="simple-kw-form"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
            Novo mapeamento palavra-chave → WhatsApp
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Modelos rápidos:</span>
            {KEYWORD_ROUTING_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyPreset(preset.id)}
                data-testid={`simple-kw-preset-${preset.id}`}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-400 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer"
              >
                <Sparkles className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                <span>{preset.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              Setor de Destino
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] p-1">
              <button
                type="button"
                onClick={() => handleSelectCategory('atendimento')}
                data-testid="simple-kw-cat-atendimento"
                className={`rounded-md py-1.5 text-[11px] font-bold transition cursor-pointer ${
                  targetCategory === 'atendimento'
                    ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Atendimento
              </button>
              <button
                type="button"
                onClick={() => handleSelectCategory('suporte_financeiro')}
                data-testid="simple-kw-cat-suporte"
                className={`rounded-md py-1.5 text-[11px] font-bold transition cursor-pointer ${
                  targetCategory === 'suporte_financeiro'
                    ? 'bg-amber-600 dark:bg-amber-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                Suporte/Fin.
              </button>
            </div>
          </div>

          <label className="md:col-span-4 text-[11px] font-bold text-slate-700 dark:text-slate-300">
            Número de WhatsApp de Destino
            <select
              value={effectiveTargetLineId}
              onChange={(e) => {
                const nextId = e.target.value;
                setTargetLineId(nextId);
                const chosen = whatsappLines.find((l) => l.id === nextId);
                if (chosen) setTargetCategory(inferWhatsappLineCategory(chosen));
              }}
              data-testid="simple-kw-target-line"
              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
            >
              {destinationLines.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.label} — {line.phoneNumber} ({WHATSAPP_LINE_CATEGORY_LABELS[inferWhatsappLineCategory(line)].label})
                </option>
              ))}
            </select>
          </label>

          <label className="md:col-span-5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
            Palavras-chave (separadas por vírgula) *
            <input
              type="text"
              value={keywordsInput}
              onChange={(e) => setKeywordsInput(e.target.value)}
              data-testid="simple-kw-input"
              placeholder="Ex: boleto, segunda via, pix, fatura, reembolso"
              className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <input
            type="text"
            value={ruleLabelInput}
            onChange={(e) => setRuleLabelInput(e.target.value)}
            placeholder="Nome opcional do mapeamento (ex: Financeiro · Boletos)"
            className="flex-1 min-w-[220px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
          />
          <button
            type="submit"
            data-testid="simple-kw-save-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Salvar Mapeamento</span>
          </button>
        </div>

        {formError && (
          <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
            {formError}
          </p>
        )}
      </form>

      {/* Active Keyword Mappings Table */}
      <div className="space-y-2" data-testid="simple-kw-rules-list">
        <div className="flex items-center justify-between text-xs">
          <span className="font-extrabold text-slate-900 dark:text-slate-100">
            Mapeamentos ativos ({keywordRules.length})
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Altere o número de destino a qualquer momento sem perder as palavras-chave
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
              <tr>
                <th className="px-3.5 py-2.5 font-bold">Palavras-chave</th>
                <th className="px-3.5 py-2.5 font-bold">Setor</th>
                <th className="px-3.5 py-2.5 font-bold">WhatsApp de Destino</th>
                <th className="px-3.5 py-2.5 font-bold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {keywordRules.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-6 text-center text-slate-500 dark:text-slate-400"
                  >
                    Nenhum mapeamento de palavra-chave cadastrado ainda.
                  </td>
                </tr>
              ) : (
                keywordRules.map((rule) => {
                  const isSup = rule.targetCategory === 'suporte_financeiro';
                  return (
                    <tr
                      key={rule.id}
                      data-testid={`simple-kw-row-${rule.id}`}
                      className={`transition ${
                        rule.enabled
                          ? 'bg-white dark:bg-[#111A2E]'
                          : 'bg-slate-50/70 dark:bg-[#0B1120]/70 opacity-65'
                      }`}
                    >
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {rule.name}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(rule.triggerKeywords || []).map((kw) => (
                            <span
                              key={kw}
                              className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-extrabold ${
                            isSup
                              ? 'border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              : 'border-teal-200 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 text-teal-800 dark:text-teal-300'
                          }`}
                        >
                          {WHATSAPP_LINE_CATEGORY_LABELS[rule.targetCategory].label}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <select
                          aria-label={`Número de destino para ${rule.name}`}
                          value={rule.targetLineId || ''}
                          onChange={(e) => handleReassignLine(rule, e.target.value)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer max-w-[280px]"
                        >
                          {destinationLines.map((line) => (
                            <option key={line.id} value={line.id}>
                              {line.label} · {line.phoneNumber}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleRule(rule.id)}
                            title={rule.enabled ? 'Pausar regra' : 'Ativar regra'}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                              rule.enabled
                                ? 'border-teal-200 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Power className="h-3 w-3" />
                            <span>{rule.enabled ? 'Ativa' : 'Pausada'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(rule)}
                            aria-label={`Remover mapeamento ${rule.name}`}
                            className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-500 dark:text-slate-400 hover:border-rose-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Instant Keyword Test Bar */}
      <form
        onSubmit={handleRunTest}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B1120] p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={testPhrase}
              onChange={(e) => setTestPhrase(e.target.value)}
              data-testid="simple-kw-test-input"
              placeholder="Simule uma mensagem do cliente (ex: Preciso da 2ª via do boleto ou Quero um orçamento)..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            data-testid="simple-kw-test-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/15 px-3.5 py-1.5 text-xs font-extrabold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer whitespace-nowrap"
          >
            <span>Testar Transbordo</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {testOutcome && (
          <div
            data-testid="simple-kw-test-result"
            className="rounded-lg border border-teal-200 dark:border-teal-500/35 bg-white dark:bg-[#111A2E] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100">
              <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                Destino:{' '}
                <strong className="text-teal-700 dark:text-teal-300">
                  {testOutcome.targetLineLabel}
                </strong>{' '}
                (<span className="font-mono-num">{testOutcome.targetPhone}</span>) · Setor{' '}
                <strong>{testOutcome.targetCategoryLabel}</strong> · Atendente:{' '}
                <strong>{testOutcome.attendantName}</strong>
              </span>
            </div>
            {testOutcome.matchedKeywords.length > 0 && (
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Palavra(s)-chave:{' '}
                <strong className="text-teal-700 dark:text-teal-300">
                  {testOutcome.matchedKeywords.join(', ')}
                </strong>
              </span>
            )}
          </div>
        )}
      </form>
    </section>
  );
};
