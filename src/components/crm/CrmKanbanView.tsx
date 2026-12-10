import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit3,
  Eye,
  EyeOff,
  KanbanSquare,
  List,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import type { CrmApexState, CrmDeal, CrmDealPriority } from '../../types/crmApex';
import {
  computeKanbanMetrics,
  DEAL_PRIORITY_META,
  filterAndSortKanbanDeals,
  getActivePipelineStages,
  getDealEffectiveProbability,
  getDealFollowUpStatus,
  getDealWeightedValue,
  getLostStage,
  getNextLogicalStage,
  getPreviousLogicalStage,
  getStageDefaultProbability,
  getWonStage,
  KANBAN_LOSS_REASONS,
  KANBAN_SERVICE_TAGS,
  sortStages,
  transitionDealStage,
  type KanbanSortBy,
  type KanbanStatusFilter,
} from '../../utils/crmKanban';
import { brl, formatDate, todayIso, uid } from '../../utils/format';
import { getNichePreset } from '../../utils/crmNiches';
import { VoiceFormButton } from '../VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../../types/voiceForm';
import { useConfirmAction } from '../ConfirmDialogContext';

interface CrmKanbanViewProps {
  crmState: CrmApexState;
  actorName: string;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenContactChat: (contactId: string) => void;
  onScheduleBroadcastForStage?: (stageId: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

interface DealFormDraft {
  id?: string;
  title: string;
  contactId: string;
  stageId: string;
  value: string;
  probability: string;
  priority: CrmDealPriority;
  serviceTag: string;
  ownerName: string;
  expectedCloseDateIso: string;
  nextAction: string;
  nextActionDateIso: string;
  notes: string;
  lostReason: string;
}

function createEmptyDraft(
  defaultContactId: string,
  defaultStageId: string,
  actorName: string,
  defaultProb: number,
  defaultServiceTag = 'Atendimento Comercial',
): DealFormDraft {
  return {
    title: '',
    contactId: defaultContactId,
    stageId: defaultStageId,
    value: '1490',
    probability: String(defaultProb),
    priority: 'media',
    serviceTag: defaultServiceTag,
    ownerName: actorName || 'Equipe APEX',
    expectedCloseDateIso: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    nextAction: 'Agendar conversa de diagnóstico e envio de proposta',
    nextActionDateIso: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    notes: '',
    lostReason: '',
  };
}

export const CrmKanbanView: React.FC<CrmKanbanViewProps> = ({
  crmState,
  actorName,
  onUpdateCrmState,
  onOpenContactChat,
  onScheduleBroadcastForStage,
  onNotify,
}) => {
  const { confirmDelete } = useConfirmAction();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<KanbanStatusFilter>('todos');
  const [priorityFilter, setPriorityFilter] = useState<'todas' | CrmDealPriority>('todas');
  const [sortBy, setSortBy] = useState<KanbanSortBy>('recentes');
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [showLostColumn, setShowLostColumn] = useState(false);

  const [draggedDealId, setDraggedDealId] = useState<string | null>(null);
  const [dropStageId, setDropStageId] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<DealFormDraft>(() =>
    createEmptyDraft(
      crmState.contacts[0]?.id || '',
      crmState.stages[0]?.id || 'st-novo',
      actorName,
      15,
    ),
  );

  // Structured Loss Reason prompt when marking any deal as Perdido
  const [lossPromptDeal, setLossPromptDeal] = useState<CrmDeal | null>(null);
  const [lossReasonChoice, setLossReasonChoice] = useState<string>(KANBAN_LOSS_REASONS[0]);
  const [lossReasonCustom, setLossReasonCustom] = useState('');

  const orderedStages = useMemo(() => sortStages(crmState.stages), [crmState.stages]);

  const dealVoiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'crm_negocio',
      moduleTitle: 'CRM APEX — Oportunidade no Funil',
      operationLabel: draft.id ? 'Edição de oportunidade' : 'Nova oportunidade comercial',
      purpose: 'Criar ou atualizar uma oportunidade comercial no funil Kanban com contato, etapa, valor, prioridade e próximo follow-up.',
      todayIso: todayIso(),
      fields: [
        { key: 'title', label: 'Título da oportunidade', type: 'text', required: true },
        {
          key: 'contactId',
          label: 'Contato vinculado',
          type: 'entity_ref',
          entityGroup: 'contacts',
          required: true,
        },
        {
          key: 'stageId',
          label: 'Etapa no funil',
          type: 'select',
          options: orderedStages.map((s) => ({ value: s.id, label: s.name })),
        },
        { key: 'value', label: 'Valor do negócio (R$)', type: 'currency', required: true },
        {
          key: 'priority',
          label: 'Prioridade',
          type: 'select',
          options: Object.entries(DEAL_PRIORITY_META).map(([value, meta]) => ({
            value,
            label: meta.label,
          })),
        },
        {
          key: 'serviceTag',
          label: 'Serviço / Categoria',
          type: 'select',
          options: KANBAN_SERVICE_TAGS.map((tag) => ({ value: tag, label: tag })),
        },
        { key: 'expectedCloseDateIso', label: 'Previsão de fechamento', type: 'date' },
        { key: 'nextAction', label: 'Próximo passo / Follow-up', type: 'text' },
        { key: 'nextActionDateIso', label: 'Data do próximo passo', type: 'date' },
        { key: 'notes', label: 'Observações', type: 'textarea' },
      ],
      currentValues: {
        title: draft.title,
        contactId: draft.contactId,
        stageId: draft.stageId,
        value: draft.value,
        priority: draft.priority,
        serviceTag: draft.serviceTag,
        expectedCloseDateIso: draft.expectedCloseDateIso,
        nextAction: draft.nextAction,
        nextActionDateIso: draft.nextActionDateIso,
        notes: draft.notes,
      },
      entities: {
        contacts: (crmState.contacts || []).slice(0, 60).map((ct) => ({
          id: ct.id,
          label: ct.name,
          phone: ct.phone || undefined,
          email: ct.email || undefined,
          extra: ct.company ? { empresa: ct.company } : undefined,
        })),
      },
    }),
    [draft, orderedStages, crmState.contacts],
  );

  const handleApplyDealVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);
    setDraft((prev) => {
      const next = { ...prev };
      if (applied.has('title')) next.title = String(v.title || '');
      if (applied.has('contactId') && v.contactId) next.contactId = String(v.contactId);
      if (applied.has('stageId') && v.stageId) next.stageId = String(v.stageId);
      if (applied.has('value')) next.value = String(v.value ?? '');
      if (applied.has('priority') && typeof v.priority === 'string' && v.priority in DEAL_PRIORITY_META) {
        next.priority = v.priority as CrmDealPriority;
      }
      if (applied.has('serviceTag') && v.serviceTag) next.serviceTag = String(v.serviceTag);
      if (applied.has('expectedCloseDateIso') && v.expectedCloseDateIso) {
        next.expectedCloseDateIso = String(v.expectedCloseDateIso);
      }
      if (applied.has('nextAction')) next.nextAction = String(v.nextAction || '');
      if (applied.has('nextActionDateIso') && v.nextActionDateIso) {
        next.nextActionDateIso = String(v.nextActionDateIso);
      }
      if (applied.has('notes')) next.notes = String(v.notes || '');
      return next;
    });
  };
  const activeStages = useMemo(() => getActivePipelineStages(crmState.stages), [crmState.stages]);
  const wonStage = useMemo(() => getWonStage(crmState.stages), [crmState.stages]);
  const lostStage = useMemo(() => getLostStage(crmState.stages), [crmState.stages]);

  const contactsById = useMemo(
    () => new Map(crmState.contacts.map((c) => [c.id, c])),
    [crmState.contacts],
  );

  const metrics = useMemo(
    () => computeKanbanMetrics(crmState.deals, orderedStages),
    [crmState.deals, orderedStages],
  );

  const filteredDeals = useMemo(
    () =>
      filterAndSortKanbanDeals(crmState.deals, orderedStages, contactsById, {
        search: searchQuery,
        priority: priorityFilter,
        status: statusFilter,
        sortBy,
      }),
    [crmState.deals, orderedStages, contactsById, searchQuery, priorityFilter, statusFilter, sortBy],
  );

  const visibleBoardStages = useMemo(() => {
    if (statusFilter === 'perdidos') return lostStage ? [lostStage] : orderedStages;
    if (statusFilter === 'ganhos') return wonStage ? [wonStage] : orderedStages;
    if (showLostColumn) return orderedStages;
    return orderedStages.filter((s) => !s.isLost);
  }, [orderedStages, lostStage, wonStage, showLostColumn, statusFilter]);

  const activeNiche = useMemo(
    () => getNichePreset(crmState.businessProfile?.nicheId),
    [crmState.businessProfile?.nicheId],
  );

  const dynamicServiceTags = useMemo(() => {
    const set = new Set<string>(activeNiche.serviceTags);
    crmState.deals.forEach((d) => {
      if (d.serviceTag?.trim()) set.add(d.serviceTag.trim());
    });
    if (set.size === 0) {
      KANBAN_SERVICE_TAGS.forEach((t) => set.add(t));
    }
    return Array.from(set);
  }, [activeNiche.serviceTags, crmState.deals]);

  const openCreateModal = (stageId?: string) => {
    const targetStageId = stageId || activeStages[0]?.id || 'st-novo';
    const stageObj = orderedStages.find((s) => s.id === targetStageId);
    setDraft(
      createEmptyDraft(
        crmState.contacts[0]?.id || '',
        targetStageId,
        actorName,
        getStageDefaultProbability(stageObj),
        dynamicServiceTags[0] || 'Atendimento Comercial',
      ),
    );
    setEditorOpen(true);
  };

  const openEditModal = (deal: CrmDeal) => {
    setDraft({
      id: deal.id,
      title: deal.title,
      contactId: deal.contactId,
      stageId: deal.stageId,
      value: String(deal.value ?? 0),
      probability: String(getDealEffectiveProbability(deal, orderedStages)),
      priority: deal.priority || 'media',
      serviceTag: deal.serviceTag || dynamicServiceTags[0] || 'Atendimento Comercial',
      ownerName: deal.ownerName || actorName || 'Equipe APEX',
      expectedCloseDateIso: deal.expectedCloseDateIso || '',
      nextAction: deal.nextAction || '',
      nextActionDateIso: deal.nextActionDateIso || '',
      notes: deal.notes || '',
      lostReason: deal.lostReason || '',
    });
    setEditorOpen(true);
  };

  const executeStageTransition = (
    deal: CrmDeal,
    targetStageId: string,
    lostReason?: string,
  ) => {
    if (deal.stageId === targetStageId) return;
    const targetStage = orderedStages.find((s) => s.id === targetStageId);
    if (!targetStage) return;

    // Require structured loss reason when transitioning to Lost
    if (targetStage.isLost && !lostReason) {
      setLossPromptDeal(deal);
      setLossReasonChoice(deal.lostReason || KANBAN_LOSS_REASONS[0]);
      setLossReasonCustom('');
      return;
    }

    const nowIso = new Date().toISOString();
    onUpdateCrmState((prev) => ({
      ...prev,
      deals: transitionDealStage(prev.deals, orderedStages, deal.id, targetStageId, {
        nowIso,
        lostReason,
      }),
    }));

    if (targetStage.isWon) {
      onNotify(`Negócio "${deal.title}" marcado como Fechado (Ganho)!`);
    } else if (targetStage.isLost) {
      onNotify(`Negócio "${deal.title}" encerrado como Perdido (${lostReason}).`);
    } else {
      onNotify(`"${deal.title}" movido para ${targetStage.name}.`);
    }
  };

  const handleConfirmLoss = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lossPromptDeal || !lostStage) return;
    const finalReason =
      lossReasonChoice === '__custom__'
        ? lossReasonCustom.trim() || 'Outro motivo não especificado'
        : lossReasonChoice;
    executeStageTransition(lossPromptDeal, lostStage.id, finalReason);
    setLossPromptDeal(null);
    setLossReasonCustom('');
  };

  const handleSaveDeal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim() || !draft.contactId) {
      onNotify('Preencha o título da oportunidade e selecione um contato.', false);
      return;
    }

    const nowIso = new Date().toISOString();
    const targetStage = orderedStages.find((s) => s.id === draft.stageId);
    const linkedConv = crmState.conversations.find((c) => c.contactId === draft.contactId);
    const numericValue = Math.max(0, Number(draft.value) || 0);
    const parsedProb = targetStage?.isWon
      ? 100
      : targetStage?.isLost
        ? 0
        : Math.max(0, Math.min(100, Number(draft.probability) || getStageDefaultProbability(targetStage)));

    if (draft.id) {
      onUpdateCrmState((prev) => ({
        ...prev,
        deals: prev.deals.map((d) =>
          d.id === draft.id
            ? {
                ...d,
                title: draft.title.trim(),
                contactId: draft.contactId,
                conversationId: linkedConv?.id || d.conversationId,
                stageId: draft.stageId,
                value: numericValue,
                probability: parsedProb,
                priority: draft.priority,
                serviceTag: draft.serviceTag.trim() || undefined,
                ownerName: draft.ownerName.trim() || actorName,
                expectedCloseDateIso: draft.expectedCloseDateIso || undefined,
                nextAction: draft.nextAction.trim() || undefined,
                nextActionDateIso: draft.nextActionDateIso || undefined,
                notes: draft.notes.trim(),
                lostReason: targetStage?.isLost
                  ? draft.lostReason.trim() || 'Motivo não informado'
                  : undefined,
                closedAtIso:
                  targetStage?.isWon || targetStage?.isLost ? d.closedAtIso || nowIso : undefined,
                updatedAtIso: nowIso,
              }
            : d,
        ),
      }));
      onNotify(`Oportunidade "${draft.title.trim()}" atualizada.`);
    } else {
      const newDeal: CrmDeal = {
        id: `deal-${uid()}`,
        contactId: draft.contactId,
        conversationId: linkedConv?.id,
        stageId: draft.stageId,
        title: draft.title.trim(),
        value: numericValue,
        probability: parsedProb,
        priority: draft.priority,
        serviceTag: draft.serviceTag.trim() || undefined,
        ownerName: draft.ownerName.trim() || actorName,
        expectedCloseDateIso: draft.expectedCloseDateIso || undefined,
        nextAction: draft.nextAction.trim() || undefined,
        nextActionDateIso: draft.nextActionDateIso || undefined,
        notes: draft.notes.trim(),
        lostReason: targetStage?.isLost
          ? draft.lostReason.trim() || 'Motivo não informado'
          : undefined,
        createdAtIso: nowIso,
        closedAtIso: targetStage?.isWon || targetStage?.isLost ? nowIso : undefined,
        updatedAtIso: nowIso,
      };
      onUpdateCrmState((prev) => ({
        ...prev,
        deals: [newDeal, ...prev.deals],
      }));
      onNotify(`Oportunidade "${newDeal.title}" adicionada ao funil.`);
    }

    setEditorOpen(false);
  };

  const handleDeleteDeal = async (deal: CrmDeal) => {
    const ok = await confirmDelete({
      entityLabel: 'oportunidade do funil',
      itemName: deal.title,
      amount: deal.value > 0 ? deal.value : undefined,
    });
    if (!ok) return;
    onUpdateCrmState((prev) => ({
      ...prev,
      deals: prev.deals.filter((d) => d.id !== deal.id),
    }));
    if (draft.id === deal.id) setEditorOpen(false);
    onNotify(`Oportunidade "${deal.title}" removida do funil.`);
  };

  const funnelStagesBar = metrics.stageMetrics.filter((s) => !s.isLost);
  const totalFunnelValue = funnelStagesBar.reduce((acc, s) => acc + s.totalValue, 0);

  return (
    <div className="space-y-4" data-testid="crm-kanban-view">
      {/* 1. Executive Pipeline KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="apex-crm-card rounded-xl p-3.5" data-testid="kanban-kpi-open">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>Em Aberto (MRR)</span>
            <DollarSign className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums">
            {brl(metrics.openValue)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {metrics.openDealsCount} oportunidade(s) ativa(s)
          </div>
        </div>

        <div className="apex-crm-card rounded-xl p-3.5" data-testid="kanban-kpi-weighted">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>Receita Ponderada</span>
            <Target className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-sky-700 dark:text-sky-300 font-mono-num tabular-nums">
            {brl(metrics.weightedForecastValue)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            Previsão pela probabilidade
          </div>
        </div>

        <div className="apex-crm-card rounded-xl p-3.5" data-testid="kanban-kpi-won">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>Fechado (Ganho)</span>
            <Trophy className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-teal-700 dark:text-teal-300 font-mono-num tabular-nums">
            {brl(metrics.wonValue)}
          </div>
          <div className="mt-0.5 text-[11px] text-[#34D399]/90 font-mono-num tabular-nums">
            {metrics.wonDealsCount} ganho(s) · {brl(metrics.annualizedWonValue)}/ano
          </div>
        </div>

        <div className="apex-crm-card rounded-xl p-3.5" data-testid="kanban-kpi-conversion">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>Taxa de Conversão</span>
            <TrendingUp className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums">
            {metrics.conversionRatePct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {metrics.wonDealsCount} ganho · {metrics.lostDealsCount} perdido
          </div>
        </div>

        <div className="apex-crm-card rounded-xl p-3.5" data-testid="kanban-kpi-ticket">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>Ticket Médio</span>
            <KanbanSquare className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-slate-100 font-mono-num tabular-nums">
            {brl(metrics.averageTicket)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            Honorário médio mensal
          </div>
        </div>

        <div className="apex-crm-card rounded-xl p-3.5" data-testid="kanban-kpi-followups">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
            <span>Follow-ups Críticos</span>
            <CalendarClock
              className={`h-3.5 w-3.5 ${
                metrics.overdueFollowUpsCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-teal-600 dark:text-teal-400'
              }`}
            />
          </div>
          <div
            className={`mt-1.5 text-lg font-extrabold font-mono-num tabular-nums ${
              metrics.overdueFollowUpsCount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-teal-700 dark:text-teal-300'
            }`}
          >
            {metrics.overdueFollowUpsCount + metrics.dueTodayFollowUpsCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {metrics.overdueFollowUpsCount} atrasado(s) · {metrics.dueTodayFollowUpsCount} hoje
          </div>
        </div>
      </div>

      {/* 2. Visual Conversion Funnel Distribution Strip */}
      <div className="apex-crm-card rounded-xl px-4 py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-slate-900 dark:text-slate-100">
            Distribuição de Valor por Etapa do Funil
          </span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
            {funnelStagesBar.map((st) => (
              <span key={st.stageId} className="inline-flex items-center gap-1.5 font-mono-num">
                <span
                  className="h-2 w-2 rounded-sm shrink-0"
                  style={{ backgroundColor: st.color }}
                />
                <span>{st.stageName}:</span>
                <strong className="text-slate-900 dark:text-slate-100">{st.count}</strong>
                <span>({st.probability}%)</span>
              </span>
            ))}
          </div>
        </div>
        <div className="h-2 w-full rounded-full bg-slate-50 dark:bg-[#0B1120] overflow-hidden flex">
          {totalFunnelValue > 0 ? (
            funnelStagesBar.map((st) => {
              const widthPct = (st.totalValue / totalFunnelValue) * 100;
              if (widthPct <= 0) return null;
              return (
                <div
                  key={st.stageId}
                  title={`${st.stageName}: ${brl(st.totalValue)} (${st.sharePct}%)`}
                  style={{ width: `${widthPct}%`, backgroundColor: st.color }}
                  className="h-full transition-all duration-200"
                />
              );
            })
          ) : (
            <div className="h-full w-full bg-slate-100/90 dark:bg-[#111F36]" />
          )}
        </div>
      </div>

      {/* 3. Unified Command & Filter Bar */}
      <div className="apex-crm-card rounded-xl p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar negócio, cliente, empresa, serviço ou próxima ação..."
            data-testid="kanban-search-input"
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
          />
        </div>

        {/* Status Segmented Control */}
        <div
          className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5"
          role="group"
          aria-label="Filtrar oportunidades por status"
        >
          {(
            [
              { id: 'todos', label: 'Todos' },
              { id: 'ativos', label: 'Ativos' },
              { id: 'atrasados', label: 'Follow-up' },
              { id: 'ganhos', label: 'Ganhos' },
              { id: 'perdidos', label: 'Perdidos' },
            ] as const
          ).map((item) => {
            const active = statusFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                data-testid={`kanban-filter-${item.id}`}
                aria-pressed={active}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-[#1D4ED8]/60 to-[#059669]/50 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value as 'todas' | CrmDealPriority)}
          aria-label="Filtrar por prioridade"
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
        >
          <option value="todas">Prioridade: Todas</option>
          <option value="alta">Prioridade Alta</option>
          <option value="media">Prioridade Média</option>
          <option value="baixa">Prioridade Baixa</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as KanbanSortBy)}
          aria-label="Ordenar oportunidades"
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
        >
          <option value="recentes">Ordenar: Recentes</option>
          <option value="maior_valor">Ordenar: Maior valor</option>
          <option value="prioridade">Ordenar: Prioridade</option>
          <option value="proximo_followup">Ordenar: Próx. follow-up</option>
        </select>

        {viewMode === 'board' && statusFilter !== 'perdidos' && statusFilter !== 'ganhos' && (
          <button
            type="button"
            onClick={() => setShowLostColumn((v) => !v)}
            data-testid="kanban-toggle-lost-btn"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              showLostColumn
                ? 'border-[#F87171]/50 bg-rose-50 dark:bg-[#2A141A]/60 text-rose-700 dark:text-[#FECACA]'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300 hover:text-white'
            }`}
          >
            {showLostColumn ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>Perdidos ({metrics.lostDealsCount})</span>
          </button>
        )}

        {/* Board vs List Toggle */}
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('board')}
            data-testid="kanban-view-board"
            aria-pressed={viewMode === 'board'}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
              viewMode === 'board'
                ? 'bg-[#1D4ED8]/50 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-white'
            }`}
          >
            <KanbanSquare className="h-3.5 w-3.5" />
            <span>Quadro</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            data-testid="kanban-view-list"
            aria-pressed={viewMode === 'list'}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-bold cursor-pointer ${
              viewMode === 'list'
                ? 'bg-[#059669]/50 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-white'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            <span>Lista</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal()}
          data-testid="crm-new-deal-btn"
          className="apex-btn-primary inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer whitespace-nowrap ml-auto"
        >
          <Plus className="h-4 w-4" />
          <span>Nova Oportunidade</span>
        </button>
      </div>

      {/* 4A. Kanban Board View */}
      {viewMode === 'board' ? (
        <div className="overflow-x-auto pb-2">
          <div
            className="grid gap-3"
            style={{
              gridTemplateColumns: `repeat(${visibleBoardStages.length}, minmax(256px, 1fr))`,
            }}
          >
            {visibleBoardStages.map((stage) => {
              const stageDeals = filteredDeals.filter((d) => d.stageId === stage.id);
              const stageTotal = stageDeals.reduce((sum, d) => sum + d.value, 0);
              const stageWeighted = stageDeals.reduce(
                (sum, d) => sum + getDealWeightedValue(d, orderedStages),
                0,
              );
              const stageProb = getStageDefaultProbability(stage);
              const isOver = dropStageId === stage.id;

              return (
                <div
                  key={stage.id}
                  data-testid={`crm-kanban-col-${stage.id}`}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    setDropStageId(stage.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropStageId !== stage.id) setDropStageId(stage.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDropStageId((prev) => (prev === stage.id ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const dealId = e.dataTransfer.getData('text/plain') || draggedDealId;
                    setDraggedDealId(null);
                    setDropStageId(null);
                    if (!dealId) return;
                    const deal = crmState.deals.find((d) => d.id === dealId);
                    if (deal) executeStageTransition(deal, stage.id);
                  }}
                  className={`flex flex-col rounded-xl border transition-colors min-h-[520px] ${
                    isOver
                      ? 'border-teal-500 dark:border-teal-400 bg-slate-100/90 dark:bg-[#111F36]/85 ring-1 ring-[#10B981]/50'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/88'
                  }`}
                >
                  {/* Column Header */}
                  <div className="border-b border-slate-200 dark:border-slate-800 px-3.5 py-3 space-y-1.5 bg-slate-50 dark:bg-[#0B1120]/75 rounded-t-xl">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: stage.color }}
                        />
                        <h3 className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100">
                          {stage.name}
                        </h3>
                      </div>
                      <span className="font-mono-num tabular-nums text-[11px] font-bold text-sky-700 dark:text-sky-300">
                        {stageDeals.length} · {stageProb}%
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-mono-num tabular-nums">
                      <span className="font-extrabold text-teal-700 dark:text-teal-300 whitespace-nowrap">
                        {brl(stageTotal)}/mês
                      </span>
                      {!stage.isWon && !stage.isLost && stageTotal > 0 && (
                        <span
                          className="text-slate-500 dark:text-slate-400 whitespace-nowrap"
                          title="Valor ponderado pela probabilidade"
                        >
                          Prev: {brl(stageWeighted)}
                        </span>
                      )}
                    </div>

                    {onScheduleBroadcastForStage && stageDeals.length > 0 && !stage.isLost && (
                      <button
                        type="button"
                        onClick={() => onScheduleBroadcastForStage(stage.id)}
                        className="w-full inline-flex items-center justify-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-100/90 dark:bg-[#111F36] py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7] transition cursor-pointer"
                      >
                        <Send className="h-2.5 w-2.5" />
                        <span>Agendar disparo p/ etapa</span>
                      </button>
                    )}
                  </div>

                  {/* Cards Container */}
                  <div className="flex-1 p-2.5 space-y-2.5">
                    {stageDeals.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-6 text-center text-[11px] text-slate-500 dark:text-slate-400">
                        {isOver ? 'Solte para mover para cá' : 'Nenhuma oportunidade nesta etapa'}
                      </div>
                    ) : (
                      stageDeals.map((deal) => {
                        const contact = contactsById.get(deal.contactId);
                        const prevStage = getPreviousLogicalStage(orderedStages, deal.stageId);
                        const nextStage = getNextLogicalStage(orderedStages, deal.stageId);
                        const fuStatus = getDealFollowUpStatus(deal, orderedStages);
                        const effProb = getDealEffectiveProbability(deal, orderedStages);
                        const priorityMeta = DEAL_PRIORITY_META[deal.priority || 'media'];
                        const isDragging = draggedDealId === deal.id;

                        return (
                          <div
                            key={deal.id}
                            draggable
                            data-testid={`crm-deal-card-${deal.id}`}
                            onDragStart={(e) => {
                              setDraggedDealId(deal.id);
                              e.dataTransfer.setData('text/plain', deal.id);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragEnd={() => {
                              setDraggedDealId(null);
                              setDropStageId(null);
                            }}
                            className={`rounded-xl border border-[#1B3E5E] bg-gradient-to-br from-[#08172B] via-[#0A1F38] to-[#08242C] p-3 space-y-2.5 hover:border-[#10B981]/70 transition cursor-grab active:cursor-grabbing ${
                              isDragging ? 'opacity-45 scale-[0.98]' : ''
                            }`}
                          >
                            {/* Top Row: Contact + Edit/Delete */}
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => openEditModal(deal)}
                                data-testid={`crm-edit-deal-${deal.id}`}
                                className="min-w-0 flex-1 text-left cursor-pointer group"
                              >
                                <div className="truncate text-xs font-extrabold text-slate-900 dark:text-slate-100 group-hover:text-[#6EE7B7] transition">
                                  {deal.title}
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-300">
                                  {contact?.name || 'Lead sem vínculo'}
                                  {contact?.company ? ` · ${contact.company}` : ''}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(deal)}
                                title={`Editar ${deal.title}`}
                                aria-label={`Editar ${deal.title}`}
                                className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            {/* Metadata Line (Zero-pill clean inline typography) */}
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-semibold">
                              <span className={priorityMeta.textClass}>
                                Prioridade {priorityMeta.label}
                              </span>
                              {deal.serviceTag && (
                                <>
                                  <span className="text-slate-400 dark:text-slate-500">·</span>
                                  <span className="text-[#B8D3EC]">{deal.serviceTag}</span>
                                </>
                              )}
                              <span className="text-slate-400 dark:text-slate-500">·</span>
                              <span className="text-slate-500 dark:text-slate-400 font-mono-num">{effProb}%</span>
                            </div>

                            {/* Value & Weighted Forecast */}
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-mono-num tabular-nums text-sm font-extrabold text-teal-600 dark:text-teal-400">
                                {brl(deal.value)}/mês
                              </span>
                              {deal.expectedCloseDateIso && !stage.isWon && !stage.isLost && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400 font-mono-num">
                                  <Calendar className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                                  {formatDate(deal.expectedCloseDateIso)}
                                </span>
                              )}
                            </div>

                            {/* Follow-up Action or Loss Reason */}
                            {stage.isLost && deal.lostReason ? (
                              <div className="rounded-lg border border-[#F87171]/35 bg-rose-50 dark:bg-[#2A141A]/50 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-[#FECACA] flex items-start gap-1.5">
                                <XCircle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                                <span className="line-clamp-2">{deal.lostReason}</span>
                              </div>
                            ) : deal.nextAction && !stage.isWon ? (
                              <div
                                className={`rounded-lg border px-2.5 py-1.5 text-[11px] flex items-start gap-1.5 ${
                                  fuStatus === 'atrasado'
                                    ? 'border-[#F87171]/40 bg-rose-50 dark:bg-[#2A141A]/50 text-rose-700 dark:text-[#FECACA]'
                                    : fuStatus === 'hoje'
                                      ? 'border-[#F59E0B]/40 bg-amber-50 dark:bg-[#241B0D]/45 text-amber-800 dark:text-amber-200'
                                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/70 text-[#BFD8EE]'
                                }`}
                              >
                                {fuStatus === 'atrasado' ? (
                                  <AlertTriangle className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="line-clamp-2 leading-snug">{deal.nextAction}</div>
                                  {deal.nextActionDateIso && (
                                    <div className="mt-0.5 text-[10px] font-mono-num opacity-85">
                                      {fuStatus === 'atrasado'
                                        ? `Atrasado (${formatDate(deal.nextActionDateIso)})`
                                        : fuStatus === 'hoje'
                                          ? 'Vence hoje'
                                          : `Até ${formatDate(deal.nextActionDateIso)}`}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ) : null}

                            {/* Card Footer Actions (Logical Stage Transitions + Chat) */}
                            <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                              <div className="flex items-center gap-1">
                                {!stage.isWon && !stage.isLost ? (
                                  <>
                                    {prevStage && (
                                      <button
                                        type="button"
                                        title={`Voltar para ${prevStage.name}`}
                                        aria-label={`Voltar ${deal.title} para ${prevStage.name}`}
                                        onClick={() => executeStageTransition(deal, prevStage.id)}
                                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1 text-slate-600 dark:text-slate-300 hover:border-[#3B82F6] hover:text-white transition cursor-pointer"
                                      >
                                        <ArrowLeft className="h-3 w-3" />
                                      </button>
                                    )}
                                    {nextStage && (
                                      <button
                                        type="button"
                                        title={`Avançar para ${nextStage.name}`}
                                        aria-label={`Avançar ${deal.title} para ${nextStage.name}`}
                                        data-testid={`crm-advance-deal-${deal.id}`}
                                        onClick={() => executeStageTransition(deal, nextStage.id)}
                                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-1 text-teal-700 dark:text-teal-300 hover:border-teal-500 dark:hover:border-teal-400 hover:bg-[#064E3B]/40 transition cursor-pointer"
                                      >
                                        <ArrowRight className="h-3 w-3" />
                                      </button>
                                    )}
                                    {wonStage && nextStage?.id !== wonStage.id && (
                                      <button
                                        type="button"
                                        title="Marcar como Fechado (Ganho)"
                                        aria-label={`Marcar ${deal.title} como Ganho`}
                                        onClick={() => executeStageTransition(deal, wonStage.id)}
                                        className="rounded-md border border-teal-200 dark:border-teal-500/35 bg-teal-50/80 dark:bg-[#0D282C]/50 p-1 text-teal-600 dark:text-teal-400 hover:bg-[#052E24] transition cursor-pointer"
                                      >
                                        <CheckCircle2 className="h-3 w-3" />
                                      </button>
                                    )}
                                    {lostStage && (
                                      <button
                                        type="button"
                                        title="Marcar como Perdido"
                                        aria-label={`Marcar ${deal.title} como Perdido`}
                                        data-testid={`crm-lose-deal-${deal.id}`}
                                        onClick={() => executeStageTransition(deal, lostStage.id)}
                                        className="rounded-md border border-[#F87171]/30 bg-rose-50 dark:bg-[#2A141A]/40 p-1 text-rose-700 dark:text-rose-300 hover:bg-[#3B1019] transition cursor-pointer"
                                      >
                                        <XCircle className="h-3 w-3" />
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  prevStage && (
                                    <button
                                      type="button"
                                      onClick={() => executeStageTransition(deal, prevStage.id)}
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300 hover:border-[#3B82F6] hover:text-white transition cursor-pointer"
                                    >
                                      <RotateCcw className="h-2.5 w-2.5" />
                                      <span>Reabrir</span>
                                    </button>
                                  )
                                )}
                              </div>

                              {contact && (
                                <button
                                  type="button"
                                  onClick={() => onOpenContactChat(contact.id)}
                                  data-testid={`crm-deal-chat-${deal.id}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/16 px-2 py-1 text-[10px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 transition cursor-pointer"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  <span>Atender</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Quick Add in Column */}
                  {!stage.isLost && (
                    <div className="p-2.5 pt-0">
                      <button
                        type="button"
                        onClick={() => openCreateModal(stage.id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 py-2 text-[11px] font-bold text-slate-600 dark:text-slate-400 hover:border-teal-500 dark:hover:border-teal-400 hover:text-[#6EE7B7] hover:bg-[#081C2E] transition cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Adicionar em {stage.name}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* 4B. Prioritized Table List View */
        <div className="apex-crm-card rounded-xl overflow-hidden" data-testid="kanban-list-table">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <th className="px-4 py-3">Oportunidade / Cliente</th>
                  <th className="px-4 py-3">Etapa</th>
                  <th className="px-4 py-3">Prioridade</th>
                  <th className="px-4 py-3 text-right">Valor Mensal</th>
                  <th className="px-4 py-3 text-right">Ponderado</th>
                  <th className="px-4 py-3">Próximo Follow-up</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredDeals.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-600 dark:text-slate-400">
                      Nenhuma oportunidade encontrada para os filtros selecionados.
                    </td>
                  </tr>
                ) : (
                  filteredDeals.map((deal) => {
                    const contact = contactsById.get(deal.contactId);
                    const stage = orderedStages.find((s) => s.id === deal.stageId);
                    const effProb = getDealEffectiveProbability(deal, orderedStages);
                    const weighted = getDealWeightedValue(deal, orderedStages);
                    const pMeta = DEAL_PRIORITY_META[deal.priority || 'media'];
                    return (
                      <tr key={deal.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{deal.title}</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-400">
                            {contact?.name || 'Lead'}
                            {contact?.company ? ` · ${contact.company}` : ''}
                            {deal.serviceTag ? ` · ${deal.serviceTag}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Alterar etapa de ${deal.title}`}
                            value={deal.stageId}
                            onChange={(e) => executeStageTransition(deal, e.target.value)}
                            className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100"
                          >
                            {orderedStages.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className={`px-4 py-3 font-bold ${pMeta.textClass}`}>
                          {pMeta.label}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-num font-bold text-teal-700 dark:text-teal-300">
                          {brl(deal.value)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-num text-sky-700 dark:text-sky-300">
                          {brl(weighted)} ({effProb}%)
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                          {stage?.isLost
                            ? deal.lostReason || 'Encerrado'
                            : deal.nextAction || '—'}
                          {deal.nextActionDateIso && !stage?.isWon && !stage?.isLost && (
                            <div className="text-[10px] text-slate-600 dark:text-slate-400 font-mono-num">
                              {formatDate(deal.nextActionDateIso)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(deal)}
                              className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:text-white cursor-pointer"
                            >
                              Editar
                            </button>
                            {contact && (
                              <button
                                type="button"
                                onClick={() => onOpenContactChat(contact.id)}
                                className="rounded-md border border-teal-300 dark:border-teal-500/40 bg-teal-50 dark:bg-teal-500/16 px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/25 cursor-pointer"
                              >
                                Atender
                              </button>
                            )}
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
      )}

      {/* 5. Create / Edit Deal Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label={draft.id ? 'Editar Oportunidade' : 'Nova Oportunidade'}
          data-testid="kanban-deal-editor-modal"
        >
          <form
            onSubmit={handleSaveDeal}
            className="w-full max-w-2xl apex-crm-card rounded-2xl overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-700"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/90 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  {draft.id ? 'Editar Oportunidade no Funil' : 'Nova Oportunidade Comercial'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Defina etapa, valor mensal, probabilidade e próximo follow-up com o cliente
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Fechar editor de oportunidade"
                className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-slate-50 dark:bg-[#0B1120]/70 px-3 py-2">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Dite título, contato, etapa, valor, prioridade e próximo follow-up.
                </p>
                <VoiceFormButton
                  context={dealVoiceContext}
                  onApplyValues={handleApplyDealVoice}
                  sessionKey={draft.id || 'novo-negocio-crm'}
                  compact
                  onNotify={onNotify}
                  exampleHint="Crie oportunidade de assessoria fiscal mensal no valor de três mil reais com prioridade alta e follow-up amanhã."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="sm:col-span-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                  Título da oportunidade
                  <input
                    type="text"
                    required
                    value={draft.title}
                    onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                    placeholder="Ex: Contabilidade Lucro Presumido + BPO Financeiro"
                    data-testid="kanban-deal-title-input"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400"
                  />
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Contato / Cliente CRM
                  <select
                    value={draft.contactId}
                    onChange={(e) => setDraft((d) => ({ ...d, contactId: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {crmState.contacts.map((ct) => (
                      <option key={ct.id} value={ct.id}>
                        {ct.name} {ct.company ? `— ${ct.company}` : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Etapa do Funil
                  <select
                    value={draft.stageId}
                    onChange={(e) => {
                      const nextStageId = e.target.value;
                      const st = orderedStages.find((s) => s.id === nextStageId);
                      setDraft((d) => ({
                        ...d,
                        stageId: nextStageId,
                        probability: String(getStageDefaultProbability(st)),
                      }));
                    }}
                    data-testid="kanban-deal-stage-select"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {orderedStages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} ({getStageDefaultProbability(st)}%)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Valor Mensal (R$)
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={draft.value}
                    onChange={(e) => setDraft((d) => ({ ...d, value: e.target.value }))}
                    data-testid="kanban-deal-value-input"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num font-bold text-teal-700 dark:text-teal-300"
                  />
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Probabilidade de Fechamento ({draft.probability}%)
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Number(draft.probability) || 0}
                    onChange={(e) => setDraft((d) => ({ ...d, probability: e.target.value }))}
                    className="mt-2.5 w-full accent-[#10B981]"
                  />
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Prioridade
                  <select
                    value={draft.priority}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, priority: e.target.value as CrmDealPriority }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="alta">Alta (Urgente)</option>
                    <option value="media">Média (Padrão)</option>
                    <option value="baixa">Baixa</option>
                  </select>
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Serviço / Categoria ({activeNiche.shortLabel})
                  <select
                    value={draft.serviceTag}
                    onChange={(e) => setDraft((d) => ({ ...d, serviceTag: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    {dynamicServiceTags.map((tag) => (
                      <option key={tag} value={tag}>
                        {tag}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Responsável
                  <input
                    type="text"
                    value={draft.ownerName}
                    onChange={(e) => setDraft((d) => ({ ...d, ownerName: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Previsão de Fechamento
                  <input
                    type="date"
                    value={draft.expectedCloseDateIso}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, expectedCloseDateIso: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Próxima Ação / Follow-up
                  <input
                    type="text"
                    value={draft.nextAction}
                    onChange={(e) => setDraft((d) => ({ ...d, nextAction: e.target.value }))}
                    placeholder="Ex: Enviar proposta revisada no WhatsApp"
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Data do Follow-up
                  <input
                    type="date"
                    value={draft.nextActionDateIso}
                    onChange={(e) =>
                      setDraft((d) => ({ ...d, nextActionDateIso: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-mono-num text-slate-900 dark:text-slate-100"
                  />
                </label>

                {draft.stageId === lostStage?.id && (
                  <label className="sm:col-span-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                    Motivo da Perda
                    <input
                      type="text"
                      value={draft.lostReason}
                      onChange={(e) => setDraft((d) => ({ ...d, lostReason: e.target.value }))}
                      placeholder="Descreva por que o negócio não avançou"
                      className="mt-1 w-full rounded-lg border border-[#F87171]/45 bg-rose-50 dark:bg-[#2A141A] px-3 py-2 text-xs text-rose-700 dark:text-[#FECACA]"
                    />
                  </label>
                )}

                <label className="sm:col-span-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                  Notas de Negociação
                  <textarea
                    rows={3}
                    value={draft.notes}
                    onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))}
                    placeholder="Objeções, regime atual, número de funcionários, condições combinadas..."
                    className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  />
                </label>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120]/90 flex flex-wrap items-center justify-between gap-2">
              <div>
                {draft.id && (
                  <button
                    type="button"
                    onClick={() => {
                      const found = crmState.deals.find((d) => d.id === draft.id);
                      if (found) handleDeleteDeal(found);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#F87171]/40 bg-rose-50 dark:bg-[#2A141A]/50 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-[#3B1019] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Excluir</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3.5 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid="kanban-deal-save-btn"
                  className="apex-btn-primary rounded-lg px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  {draft.id ? 'Salvar Alterações' : 'Criar Oportunidade'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* 6. Loss Reason Confirmation Modal */}
      {lossPromptDeal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Registrar motivo da perda"
          data-testid="kanban-loss-modal"
        >
          <form
            onSubmit={handleConfirmLoss}
            className="w-full max-w-md apex-crm-card rounded-2xl overflow-hidden border border-[#F87171]/45 shadow-2xl"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-[#2A141A]/90 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-rose-700 dark:text-[#FECACA]">
                Registrar Motivo da Perda
              </h3>
              <button
                type="button"
                onClick={() => setLossPromptDeal(null)}
                className="text-rose-700 dark:text-rose-300 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-700 dark:text-slate-200">
                Oportunidade: <strong className="text-white">{lossPromptDeal.title}</strong>
              </p>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                Selecione o motivo principal
                <select
                  value={lossReasonChoice}
                  onChange={(e) => setLossReasonChoice(e.target.value)}
                  data-testid="kanban-loss-reason-select"
                  className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  {KANBAN_LOSS_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                  <option value="__custom__">Outro motivo (escrever)</option>
                </select>
              </label>

              {lossReasonChoice === '__custom__' && (
                <input
                  type="text"
                  required
                  value={lossReasonCustom}
                  onChange={(e) => setLossReasonCustom(e.target.value)}
                  placeholder="Digite o motivo..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              )}
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLossPromptDeal(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-white cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                data-testid="kanban-loss-confirm-btn"
                className="rounded-lg bg-[#DC2626] hover:bg-[#EF4444] px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                Confirmar Perda
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
