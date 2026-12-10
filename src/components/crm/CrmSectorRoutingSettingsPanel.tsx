import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  GitBranch,
  Pencil,
  Plus,
  Power,
  QrCode,
  Search,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmAutoResponderMatchMode,
  CrmSectorRoutingRule,
  CrmSectorRoutingStrategy,
} from '../../types/crmApex';
import { normalizeWhatsappLines } from '../../utils/crmWhatsappMulti';
import {
  evaluateSectorRoutingRule,
  normalizeSectorRoutingRules,
  parseSectorKeywords,
  SECTOR_ROUTING_STRATEGY_META,
} from '../../utils/crmSectorRouting';
import { uid } from '../../utils/format';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmSectorRoutingSettingsPanelProps {
  crmState: CrmApexState;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenWhatsappConnect: () => void;
  onOpenPerformanceWhatsapp?: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const SECTOR_PRESETS: Array<{
  label: string;
  sectorName: string;
  description: string;
  keywords: string;
  strategy: CrmSectorRoutingStrategy;
  directive: string;
}> = [
  {
    label: 'Financeiro',
    sectorName: 'Financeiro',
    description: 'Boletos, PIX, faturas, cobranças e honorários.',
    keywords: 'boleto, fatura, pix, segunda via, pagamento, cobrança, honorário',
    strategy: 'distribuicao_equilibrada',
    directive:
      'Direcionar solicitações financeiras, boletos e honorários para a equipe Financeira confirmando CNPJ e mês de referência.',
  },
  {
    label: 'Fiscal',
    sectorName: 'Fiscal',
    description: 'Guias de impostos (DAS/DARF), notas fiscais e obrigações.',
    keywords: 'darf, das, imposto, nota fiscal, nfse, nfe, tributo, guia, sped',
    strategy: 'numero_principal',
    directive:
      'Direcionar dúvidas tributárias, emissão de notas e guias fiscais para o setor Fiscal com prioridade por vencimento.',
  },
  {
    label: 'Atendimento',
    sectorName: 'Atendimento',
    description: 'Recepção geral, suporte operacional e cadastros.',
    keywords: 'atendente, suporte, dúvida, cadastro, certificado, abertura, ajuda',
    strategy: 'manter_mesmo_whatsapp',
    directive:
      'Acolher novos atendimentos gerais no mesmo WhatsApp de entrada e transferir somente se o cliente solicitar setor específico.',
  },
  {
    label: 'Comercial',
    sectorName: 'Comercial',
    description: 'Orçamentos, propostas, planos e novos clientes.',
    keywords: 'orçamento, proposta, plano, contratar, preço, valor, consultoria',
    strategy: 'distribuicao_equilibrada',
    directive:
      'Qualificar novos leads comerciais com porte da empresa e direcionar proposta para consultor comercial disponível.',
  },
  {
    label: 'DP / RH',
    sectorName: 'Departamento Pessoal',
    description: 'Folha de pagamento, admissões, férias, rescisões e eSocial.',
    keywords: 'folha, holerite, férias, admissão, demissão, rescisão, esocial, fgts',
    strategy: 'numero_principal',
    directive:
      'Direcionar demandas trabalhistas e de folha para o Departamento Pessoal solicitando nome do colaborador e competência.',
  },
];

const MATCH_MODE_LABELS: Record<CrmAutoResponderMatchMode, string> = {
  any: 'Qualquer palavra-chave',
  all: 'Todas as palavras-chave',
  exact: 'Mensagem exata',
};

interface RuleFormDraft {
  id: string | null;
  sectorName: string;
  description: string;
  keywordsText: string;
  matchMode: CrmAutoResponderMatchMode;
  whatsappLineIds: string[];
  routingStrategy: CrmSectorRoutingStrategy;
  routingDirective: string;
  priority: number;
  onlyBusinessHours: boolean;
  autoAssignNewAttendances: boolean;
  isFallback: boolean;
  active: boolean;
}

function createEmptyDraft(nextPriority: number, defaultLineIds: string[]): RuleFormDraft {
  return {
    id: null,
    sectorName: '',
    description: '',
    keywordsText: '',
    matchMode: 'any',
    whatsappLineIds: defaultLineIds,
    routingStrategy: 'distribuicao_equilibrada',
    routingDirective: '',
    priority: nextPriority,
    onlyBusinessHours: false,
    autoAssignNewAttendances: true,
    isFallback: false,
    active: true,
  };
}

export const CrmSectorRoutingSettingsPanel: React.FC<CrmSectorRoutingSettingsPanelProps> = ({
  crmState,
  onUpdateCrmState,
  onOpenWhatsappConnect,
  onOpenPerformanceWhatsapp,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const whatsappLines = useMemo(
    () => normalizeWhatsappLines(crmState.whatsappLines, crmState.connection?.phoneNumber),
    [crmState.whatsappLines, crmState.connection?.phoneNumber],
  );

  const sectorRules = useMemo(
    () => normalizeSectorRoutingRules(crmState.sectorRoutingRules, whatsappLines),
    [crmState.sectorRoutingRules, whatsappLines],
  );

  const lineById = useMemo(
    () => new Map(whatsappLines.map((l) => [l.id, l])),
    [whatsappLines],
  );

  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<RuleFormDraft>(() =>
    createEmptyDraft(sectorRules.length + 1, whatsappLines.slice(0, 1).map((l) => l.id)),
  );
  const [formError, setFormError] = useState('');

  // Live routing simulator state
  const [simMessage, setSimMessage] = useState('');
  const [simOutsideHours, setSimOutsideHours] = useState(false);
  const [simResult, setSimResult] = useState<ReturnType<typeof evaluateSectorRoutingRule> | null>(
    null,
  );

  const activeRulesCount = useMemo(
    () => sectorRules.filter((r) => r.active).length,
    [sectorRules],
  );

  const uniqueLinkedNumbersCount = useMemo(() => {
    const ids = new Set<string>();
    sectorRules.forEach((r) => {
      r.whatsappLineIds.forEach((id) => {
        if (lineById.has(id)) ids.add(id);
      });
    });
    return ids.size;
  }, [sectorRules, lineById]);

  const updateRules = (updater: (prev: CrmSectorRoutingRule[]) => CrmSectorRoutingRule[]) => {
    onUpdateCrmState((prev) => {
      const lines = normalizeWhatsappLines(prev.whatsappLines, prev.connection?.phoneNumber);
      const current = normalizeSectorRoutingRules(prev.sectorRoutingRules, lines);
      return {
        ...prev,
        sectorRoutingRules: updater(current),
      };
    });
  };

  const handleOpenNewRule = () => {
    setDraft(
      createEmptyDraft(
        sectorRules.length + 1,
        whatsappLines.slice(0, 1).map((l) => l.id),
      ),
    );
    setFormError('');
    setEditorOpen(true);
  };

  const handleEditRule = (rule: CrmSectorRoutingRule) => {
    setDraft({
      id: rule.id,
      sectorName: rule.sectorName,
      description: rule.description || '',
      keywordsText: rule.keywords.join(', '),
      matchMode: rule.matchMode,
      whatsappLineIds: [...rule.whatsappLineIds],
      routingStrategy: rule.routingStrategy,
      routingDirective: rule.routingDirective,
      priority: rule.priority,
      onlyBusinessHours: Boolean(rule.onlyBusinessHours),
      autoAssignNewAttendances: rule.autoAssignNewAttendances,
      isFallback: Boolean(rule.isFallback),
      active: rule.active,
    });
    setFormError('');
    setEditorOpen(true);
  };

  const handleApplyPreset = (preset: (typeof SECTOR_PRESETS)[number]) => {
    setDraft((prev) => ({
      ...prev,
      sectorName: preset.sectorName,
      description: preset.description,
      keywordsText: preset.keywords,
      routingStrategy: preset.strategy,
      routingDirective: preset.directive,
    }));
    setFormError('');
  };

  const toggleDraftWhatsappLine = (lineId: string) => {
    setDraft((prev) => {
      const exists = prev.whatsappLineIds.includes(lineId);
      return {
        ...prev,
        whatsappLineIds: exists
          ? prev.whatsappLineIds.filter((id) => id !== lineId)
          : [...prev.whatsappLineIds, lineId],
      };
    });
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    const sectorName = draft.sectorName.trim();
    if (!sectorName) {
      setFormError('Informe o nome do setor (ex: Financeiro, Fiscal, Atendimento).');
      return;
    }

    const keywords = parseSectorKeywords(draft.keywordsText);
    if (keywords.length === 0 && !draft.isFallback) {
      setFormError(
        'Informe ao menos uma palavra-chave de filtro ou marque a regra como setor padrão (fallback).',
      );
      return;
    }

    if (
      draft.routingStrategy !== 'manter_mesmo_whatsapp' &&
      draft.whatsappLineIds.length === 0
    ) {
      setFormError(
        'Associe pelo menos um número de WhatsApp ou escolha "Manter no mesmo WhatsApp".',
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const savedRule: CrmSectorRoutingRule = {
      id: draft.id || `sec-rule-${uid()}`,
      sectorName,
      description: draft.description.trim(),
      keywords,
      matchMode: draft.matchMode,
      whatsappLineIds: draft.whatsappLineIds,
      routingStrategy: draft.routingStrategy,
      routingDirective:
        draft.routingDirective.trim() ||
        `Direcionar novos atendimentos classificados como ${sectorName} seguindo os critérios do setor.`,
      priority: Math.max(1, Math.min(99, Math.round(Number(draft.priority) || 1))),
      onlyBusinessHours: draft.onlyBusinessHours,
      autoAssignNewAttendances: draft.autoAssignNewAttendances,
      isFallback: draft.isFallback,
      active: draft.active,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    updateRules((prev) => {
      const withoutCurrent = prev.filter((r) => r.id !== savedRule.id);
      const clearedFallback = savedRule.isFallback
        ? withoutCurrent.map((r) => ({ ...r, isFallback: false }))
        : withoutCurrent;
      return [...clearedFallback, savedRule].sort((a, b) => a.priority - b.priority);
    });

    setEditorOpen(false);
    setFormError('');
    onNotify(
      draft.id
        ? `Regra do setor "${savedRule.sectorName}" atualizada.`
        : `Regra do setor "${savedRule.sectorName}" criada e ativada.`,
      true,
    );
  };

  const handleToggleActive = (ruleId: string) => {
    updateRules((prev) =>
      prev.map((r) =>
        r.id === ruleId
          ? { ...r, active: !r.active, updatedAtIso: new Date().toISOString() }
          : r,
      ),
    );
  };

  const handleMovePriority = (ruleId: string, direction: -1 | 1) => {
    updateRules((prev) => {
      const sorted = [...prev].sort((a, b) => a.priority - b.priority);
      const idx = sorted.findIndex((r) => r.id === ruleId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return prev;
      const copy = [...sorted];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy.map((r, i) => ({
        ...r,
        priority: i + 1,
        updatedAtIso: new Date().toISOString(),
      }));
    });
  };

  const handleDeleteRule = async (rule: CrmSectorRoutingRule) => {
    const ok = await confirmDelete({
      entityLabel: 'regra de roteamento por setor',
      itemName: rule.sectorName,
    });
    if (!ok) return;
    updateRules((prev) => prev.filter((r) => r.id !== rule.id));
    onNotify(`Regra do setor "${rule.sectorName}" removida.`, true);
  };

  const handleRunSimulation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!simMessage.trim()) return;
    const loads: Record<string, number> = {};
    (crmState.conversations || []).forEach((conv) => {
      if (conv.status !== 'finalizada' && conv.whatsappAccountId) {
        loads[conv.whatsappAccountId] = (loads[conv.whatsappAccountId] || 0) + 1;
      }
    });
    const decision = evaluateSectorRoutingRule({
      messageText: simMessage,
      rules: sectorRules,
      lines: whatsappLines,
      incomingLineId: whatsappLines[0]?.id,
      isBusinessHours: !simOutsideHours,
      currentLoadsByLineId: loads,
    });
    setSimResult(decision);
  };

  return (
    <section
      className="space-y-4"
      data-testid="crm-sector-routing-settings-panel"
    >
      {/* Top Header Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <h3 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                Regras de Roteamento por Setor
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Configure setores (Financeiro, Fiscal, Atendimento, Comercial), associe múltiplos números de WhatsApp e defina filtros ou diretrizes opcionais para novos atendimentos.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
              <span>{activeRulesCount} de {sectorRules.length} regras ativas</span>
              <span aria-hidden="true">·</span>
              <span>{uniqueLinkedNumbersCount} de {whatsappLines.length} WhatsApps vinculados</span>
              <span aria-hidden="true">·</span>
              <span>Direcionamento opcional (não obrigatório)</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenWhatsappConnect}
              data-testid="sector-routing-open-whatsapp-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <QrCode className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>Gerenciar WhatsApps</span>
            </button>

            {onOpenPerformanceWhatsapp && (
              <button
                type="button"
                onClick={onOpenPerformanceWhatsapp}
                data-testid="sector-routing-open-performance-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-teal-400 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Ver Performance WhatsApp</span>
                <ArrowRight className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              </button>
            )}

            <button
              type="button"
              onClick={handleOpenNewRule}
              data-testid="sector-routing-new-rule-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40] px-3.5 py-1.5 text-xs font-extrabold hover:opacity-95 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Nova Regra de Setor</span>
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit Rule Panel */}
      {editorOpen && (
        <form
          onSubmit={handleSaveRule}
          data-testid="sector-routing-editor-form"
          className="rounded-xl border border-teal-300 dark:border-teal-500/45 bg-white dark:bg-[#111A2E] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                {draft.id ? `Editar regra: ${draft.sectorName}` : 'Nova regra de roteamento por setor'}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Associe um ou mais números de WhatsApp e defina filtros automáticos e diretrizes de atendimento.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditorOpen(false);
                setFormError('');
              }}
              aria-label="Fechar formulário"
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Quick Sector Presets */}
          {!draft.id && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                Modelos rápidos:
              </span>
              {SECTOR_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleApplyPreset(preset)}
                  data-testid={`sector-preset-${preset.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                  className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          {/* Row 1: Sector Name, Description, Priority, Match Mode */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <label className="md:col-span-4 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Nome do Setor *
              <input
                type="text"
                value={draft.sectorName}
                onChange={(e) => setDraft((p) => ({ ...p, sectorName: e.target.value }))}
                data-testid="sector-form-name"
                placeholder="Ex: Financeiro, Fiscal, Comercial"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="md:col-span-4 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Descrição do Escopo
              <input
                type="text"
                value={draft.description}
                onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))}
                data-testid="sector-form-description"
                placeholder="Ex: Boletos, faturas, cobranças e PIX"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="md:col-span-2 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Prioridade
              <input
                type="number"
                min={1}
                max={99}
                value={draft.priority}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, priority: Number(e.target.value) || 1 }))
                }
                data-testid="sector-form-priority"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 font-mono-num tabular-nums text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="md:col-span-2 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Filtro de Correspondência
              <select
                value={draft.matchMode}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    matchMode: e.target.value as CrmAutoResponderMatchMode,
                  }))
                }
                data-testid="sector-form-match-mode"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
              >
                {(Object.keys(MATCH_MODE_LABELS) as CrmAutoResponderMatchMode[]).map((mode) => (
                  <option key={mode} value={mode}>
                    {MATCH_MODE_LABELS[mode]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Row 2: Keywords & Routing Strategy */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <label className="md:col-span-7 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Palavras-chave / Termos de Filtro Automático (separados por vírgula)
              <input
                type="text"
                value={draft.keywordsText}
                onChange={(e) => setDraft((p) => ({ ...p, keywordsText: e.target.value }))}
                data-testid="sector-form-keywords"
                placeholder="Ex: boleto, segunda via, pix, fatura, cobrança"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <label className="md:col-span-5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Estratégia de Direcionamento entre WhatsApps
              <select
                value={draft.routingStrategy}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    routingStrategy: e.target.value as CrmSectorRoutingStrategy,
                  }))
                }
                data-testid="sector-form-strategy"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 focus:outline-none cursor-pointer"
              >
                {(
                  Object.keys(SECTOR_ROUTING_STRATEGY_META) as CrmSectorRoutingStrategy[]
                ).map((strat) => (
                  <option key={strat} value={strat}>
                    {SECTOR_ROUTING_STRATEGY_META[strat].label}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                {SECTOR_ROUTING_STRATEGY_META[draft.routingStrategy].description}
              </span>
            </label>
          </div>

          {/* Row 3: Multi-WhatsApp Number Association */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Números de WhatsApp Associados ao Setor ({draft.whatsappLineIds.length} selecionado(s))
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Selecione um, vários ou nenhum número conforme sua operação
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {whatsappLines.map((line) => {
                const selected = draft.whatsappLineIds.includes(line.id);
                const isConnected = line.connectionStatus === 'connected';
                return (
                  <button
                    key={line.id}
                    type="button"
                    onClick={() => toggleDraftWhatsappLine(line.id)}
                    data-testid={`sector-form-wa-line-${line.id}`}
                    aria-pressed={selected}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition cursor-pointer ${
                      selected
                        ? 'border-teal-500 bg-teal-50/70 dark:bg-teal-500/15 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold truncate">
                        <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span className="truncate">{line.label}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums truncate">
                        {line.phoneNumber} · {isConnected ? 'Conectado' : 'Aguardando QR'}
                      </div>
                    </div>
                    <span
                      className={`h-4 w-4 rounded flex items-center justify-center border shrink-0 ${
                        selected
                          ? 'border-teal-600 bg-teal-600 text-white'
                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-[#111A2E]'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 4: Routing Directive & Options */}
          <div className="space-y-3">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Diretriz de Direcionamento Automático (orientação para IA e atendentes do setor)
              <textarea
                rows={2}
                value={draft.routingDirective}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, routingDirective: e.target.value }))
                }
                data-testid="sector-form-directive"
                placeholder="Ex: Ao receber pedidos de 2ª via de boleto ou PIX, confirmar CNPJ e direcionar para a fila do Financeiro."
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.autoAssignNewAttendances}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      autoAssignNewAttendances: e.target.checked,
                    }))
                  }
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span className="font-semibold">
                  Aplicar automaticamente em novos atendimentos
                </span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.onlyBusinessHours}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, onlyBusinessHours: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span className="font-semibold">Somente em horário comercial</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.isFallback}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, isFallback: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span className="font-semibold">Setor padrão (fallback)</span>
              </label>
            </div>
          </div>

          {formError && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setEditorOpen(false);
                setFormError('');
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="sector-form-save-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-4 py-1.5 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{draft.id ? 'Salvar Alterações' : 'Salvar Regra de Setor'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Rules Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs" data-testid="sector-routing-rules-table">
            <thead className="bg-slate-50 dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400">
              <tr>
                <th className="px-3.5 py-2.5 font-bold w-16">Ordem</th>
                <th className="px-3.5 py-2.5 font-bold">Setor & Diretriz</th>
                <th className="px-3.5 py-2.5 font-bold">Filtros / Palavras-chave</th>
                <th className="px-3.5 py-2.5 font-bold">WhatsApps Associados</th>
                <th className="px-3.5 py-2.5 font-bold">Estratégia</th>
                <th className="px-3.5 py-2.5 font-bold text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {sectorRules.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    Nenhuma regra de setor configurada. Clique em "Nova Regra de Setor" para criar seu primeiro direcionamento.
                  </td>
                </tr>
              ) : (
                sectorRules.map((rule, index) => {
                  const linkedLines = rule.whatsappLineIds
                    .map((id) => lineById.get(id))
                    .filter((l): l is NonNullable<typeof l> => Boolean(l));

                  return (
                    <tr
                      key={rule.id}
                      data-testid={`sector-rule-row-${rule.id}`}
                      className={`align-top transition ${
                        rule.active
                          ? 'bg-white dark:bg-[#111A2E] hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                          : 'bg-slate-50/70 dark:bg-[#0B1120]/60 opacity-65'
                      }`}
                    >
                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <span className="font-mono-num tabular-nums text-xs font-extrabold text-slate-700 dark:text-slate-200 w-5">
                            #{rule.priority}
                          </span>
                          <div className="flex flex-col">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => handleMovePriority(rule.id, -1)}
                              aria-label={`Subir prioridade de ${rule.sectorName}`}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={index === sectorRules.length - 1}
                              onClick={() => handleMovePriority(rule.id, 1)}
                              aria-label={`Descer prioridade de ${rule.sectorName}`}
                              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </td>

                      <td className="px-3.5 py-3 max-w-[280px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-slate-900 dark:text-slate-100">
                            {rule.sectorName}
                          </span>
                          {rule.isFallback && (
                            <span className="text-[10px] font-bold text-teal-700 dark:text-teal-300">
                              · Padrão (fallback)
                            </span>
                          )}
                          {rule.onlyBusinessHours && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              <Clock className="h-3 w-3" />
                              Expediente
                            </span>
                          )}
                        </div>
                        {rule.routingDirective && (
                          <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                            {rule.routingDirective}
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3 max-w-[220px]">
                        <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                          {rule.keywords.length > 0
                            ? rule.keywords.join(', ')
                            : 'Sem palavras-chave (apenas fallback)'}
                        </div>
                        <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                          {MATCH_MODE_LABELS[rule.matchMode]} ·{' '}
                          {rule.autoAssignNewAttendances ? 'Automático' : 'Somente manual'}
                        </div>
                      </td>

                      <td className="px-3.5 py-3">
                        {linkedLines.length === 0 ? (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            Mesmo WhatsApp de entrada
                          </span>
                        ) : (
                          <div className="space-y-1">
                            {linkedLines.map((line) => (
                              <div
                                key={line.id}
                                className="text-[11px] text-slate-700 dark:text-slate-200"
                              >
                                <span className="font-bold">{line.label}</span>{' '}
                                <span className="font-mono-num tabular-nums text-slate-500 dark:text-slate-400">
                                  ({line.phoneNumber})
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="px-3.5 py-3 whitespace-nowrap">
                        <div className="font-bold text-slate-800 dark:text-slate-200">
                          {SECTOR_ROUTING_STRATEGY_META[rule.routingStrategy].shortLabel}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
                          {linkedLines.length} número(s)
                        </div>
                      </td>

                      <td className="px-3.5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditRule(rule)}
                            data-testid={`sector-rule-edit-${rule.id}`}
                            aria-label={`Editar regra ${rule.sectorName}`}
                            className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1.5 text-slate-600 dark:text-slate-300 hover:border-teal-400 hover:text-teal-700 dark:hover:text-teal-300 transition cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(rule.id)}
                            data-testid={`sector-rule-toggle-${rule.id}`}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold transition cursor-pointer ${
                              rule.active
                                ? 'border-teal-200 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            <Power className="h-3 w-3" />
                            <span>{rule.active ? 'Ativa' : 'Pausada'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(rule)}
                            data-testid={`sector-rule-delete-${rule.id}`}
                            aria-label={`Excluir regra ${rule.sectorName}`}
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

      {/* Live Routing Simulator */}
      <form
        onSubmit={handleRunSimulation}
        data-testid="sector-routing-simulator-form"
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
            Simulador de Direcionamento Automático por Setor
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={simOutsideHours}
              onChange={(e) => setSimOutsideHours(e.target.checked)}
              className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
            />
            <span>Simular fora do horário comercial</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={simMessage}
              onChange={(e) => setSimMessage(e.target.value)}
              data-testid="sector-sim-input"
              placeholder="Digite uma mensagem de teste (ex: Preciso da 2ª via do boleto ou Dúvida sobre guia DARF)..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            data-testid="sector-sim-run-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 dark:bg-teal-500 px-3.5 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
          >
            <span>Simular Roteamento</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {simResult && (
          <div
            data-testid="sector-sim-result"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3 text-xs space-y-1.5"
          >
            {simResult.matched ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
                    <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                    <span>
                      Setor selecionado:{' '}
                      <span className="text-teal-700 dark:text-teal-300">
                        {simResult.sectorName}
                      </span>
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      ·{' '}
                      {simResult.matchedBy === 'keywords'
                        ? `Filtro: ${simResult.matchedKeywords.join(', ')}`
                        : 'Regra padrão (fallback)'}
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    WhatsApp:{' '}
                    <strong className="font-mono-num tabular-nums">
                      {simResult.targetLine
                        ? `${simResult.targetLine.label} (${simResult.targetLine.phoneNumber})`
                        : 'Mesmo WhatsApp de entrada'}
                    </strong>
                  </span>
                </div>
                {simResult.routingDirective && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 pl-6">
                    Diretriz: {simResult.routingDirective}
                  </p>
                )}
              </>
            ) : (
              <p className="text-slate-600 dark:text-slate-400">
                Nenhuma regra ativa correspondeu a essa mensagem. O atendimento permanecerá livre sem redirecionamento obrigatório.
              </p>
            )}
          </div>
        )}
      </form>
    </section>
  );
};
