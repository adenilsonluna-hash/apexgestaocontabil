import type { CrmContact, CrmDeal, CrmDealPriority, CrmPipelineStage } from '../types/crmApex';

export const KANBAN_LOSS_REASONS = [
  'Preço / Orçamento fora da faixa',
  'Optou por outro escritório contábil',
  'Sem retorno após follow-ups',
  'Projeto adiado para outro trimestre',
  'Fora do perfil / regime não atendido',
] as const;

export const KANBAN_SERVICE_TAGS = [
  'Simples Nacional',
  'Lucro Presumido',
  'Lucro Real',
  'BPO Financeiro',
  'Planejamento Tributário',
  'Abertura de Empresa',
  'Folha & DP',
] as const;

export const DEAL_PRIORITY_META: Record<
  CrmDealPriority,
  { label: string; weight: number; textClass: string; borderClass: string }
> = {
  alta: {
    label: 'Alta',
    weight: 3,
    textClass: 'text-[#FCA5A5]',
    borderClass: 'border-[#F87171]/40',
  },
  media: {
    label: 'Média',
    weight: 2,
    textClass: 'text-[#93C5FD]',
    borderClass: 'border-[#3B82F6]/40',
  },
  baixa: {
    label: 'Baixa',
    weight: 1,
    textClass: 'text-[#9AB8D3]',
    borderClass: 'border-[#2B4E6E]',
  },
};

export type KanbanStatusFilter = 'todos' | 'ativos' | 'ganhos' | 'perdidos' | 'atrasados';
export type KanbanSortBy = 'recentes' | 'maior_valor' | 'proximo_followup' | 'prioridade';

export interface KanbanFilterOptions {
  search?: string;
  priority?: 'todas' | CrmDealPriority;
  status?: KanbanStatusFilter;
  sortBy?: KanbanSortBy;
}

export interface KanbanStageMetric {
  stageId: string;
  stageName: string;
  color: string;
  probability: number;
  count: number;
  totalValue: number;
  weightedValue: number;
  sharePct: number;
  isWon: boolean;
  isLost: boolean;
}

export interface KanbanPipelineMetrics {
  totalDeals: number;
  openDealsCount: number;
  wonDealsCount: number;
  lostDealsCount: number;
  openValue: number;
  weightedForecastValue: number;
  wonValue: number;
  annualizedWonValue: number;
  averageTicket: number;
  conversionRatePct: number;
  overdueFollowUpsCount: number;
  dueTodayFollowUpsCount: number;
  stageMetrics: KanbanStageMetric[];
}

export function sortStages(stages: CrmPipelineStage[]): CrmPipelineStage[] {
  return [...stages].sort((a, b) => a.position - b.position);
}

export function getActivePipelineStages(stages: CrmPipelineStage[]): CrmPipelineStage[] {
  return sortStages(stages).filter((s) => !s.isWon && !s.isLost);
}

export function getWonStage(stages: CrmPipelineStage[]): CrmPipelineStage | undefined {
  return stages.find((s) => s.isWon || s.id === 'st-ganho');
}

export function getLostStage(stages: CrmPipelineStage[]): CrmPipelineStage | undefined {
  return stages.find((s) => s.isLost || s.id === 'st-perdido');
}

/**
 * Returns the next logical active stage in the commercial funnel.
 * Crucially, terminal stages (Ganho / Perdido) NEVER advance linearly into another terminal stage.
 */
export function getNextLogicalStage(
  stages: CrmPipelineStage[],
  currentStageId: string,
): CrmPipelineStage | null {
  const ordered = sortStages(stages);
  const current = ordered.find((s) => s.id === currentStageId);
  if (!current || current.isWon || current.isLost) return null;

  const active = ordered.filter((s) => !s.isWon && !s.isLost);
  const idx = active.findIndex((s) => s.id === currentStageId);
  if (idx < 0) return null;
  if (idx < active.length - 1) return active[idx + 1];
  return getWonStage(ordered) || null;
}

/**
 * Returns the previous logical active stage. Terminal stages return the last active stage
 * when reopening a deal, or null for the first active stage.
 */
export function getPreviousLogicalStage(
  stages: CrmPipelineStage[],
  currentStageId: string,
): CrmPipelineStage | null {
  const ordered = sortStages(stages);
  const current = ordered.find((s) => s.id === currentStageId);
  if (!current) return null;

  const active = ordered.filter((s) => !s.isWon && !s.isLost);
  if (current.isWon || current.isLost) {
    return active[active.length - 1] || null;
  }

  const idx = active.findIndex((s) => s.id === currentStageId);
  if (idx <= 0) return null;
  return active[idx - 1];
}

export function getStageDefaultProbability(stage?: CrmPipelineStage): number {
  if (!stage) return 25;
  if (typeof stage.probability === 'number' && Number.isFinite(stage.probability)) {
    return Math.max(0, Math.min(100, Math.round(stage.probability)));
  }
  if (stage.isWon || stage.id === 'st-ganho') return 100;
  if (stage.isLost || stage.id === 'st-perdido') return 0;
  if (stage.id === 'st-novo') return 15;
  if (stage.id === 'st-atendimento') return 35;
  if (stage.id === 'st-proposta') return 65;
  if (stage.id === 'st-negociacao') return 85;
  return 40;
}

export function getDealEffectiveProbability(
  deal: CrmDeal,
  stages: CrmPipelineStage[],
): number {
  const stage = stages.find((s) => s.id === deal.stageId);
  if (stage?.isWon || deal.stageId === 'st-ganho') return 100;
  if (stage?.isLost || deal.stageId === 'st-perdido') return 0;
  if (typeof deal.probability === 'number' && Number.isFinite(deal.probability)) {
    return Math.max(0, Math.min(100, Math.round(deal.probability)));
  }
  return getStageDefaultProbability(stage);
}

export function getDealWeightedValue(deal: CrmDeal, stages: CrmPipelineStage[]): number {
  const prob = getDealEffectiveProbability(deal, stages);
  return Math.round((Math.max(0, deal.value) * prob) / 100);
}

export function isDealClosed(deal: CrmDeal, stages: CrmPipelineStage[]): boolean {
  const stage = stages.find((s) => s.id === deal.stageId);
  return Boolean(stage?.isWon || stage?.isLost || deal.stageId === 'st-ganho' || deal.stageId === 'st-perdido');
}

function toLocalDayKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  // If YYYY-MM-DD was provided directly, preserve it
  if (typeof isoOrDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate.trim())) {
    return isoOrDate.trim();
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getDealFollowUpStatus(
  deal: CrmDeal,
  stages: CrmPipelineStage[],
  nowDate = new Date(),
): 'sem_agendamento' | 'atrasado' | 'hoje' | 'em_dia' | 'encerrado' {
  if (isDealClosed(deal, stages)) return 'encerrado';
  if (!deal.nextActionDateIso?.trim()) return 'sem_agendamento';
  const targetDay = toLocalDayKey(deal.nextActionDateIso);
  const todayDay = toLocalDayKey(nowDate);
  if (!targetDay || !todayDay) return 'sem_agendamento';
  if (targetDay < todayDay) return 'atrasado';
  if (targetDay === todayDay) return 'hoje';
  return 'em_dia';
}

export function transitionDealStage(
  deals: CrmDeal[],
  stages: CrmPipelineStage[],
  dealId: string,
  targetStageId: string,
  options?: {
    nowIso?: string;
    lostReason?: string;
  },
): CrmDeal[] {
  const nowIso = options?.nowIso || new Date().toISOString();
  const targetStage = stages.find((s) => s.id === targetStageId);
  const isWon = Boolean(targetStage?.isWon || targetStageId === 'st-ganho');
  const isLost = Boolean(targetStage?.isLost || targetStageId === 'st-perdido');
  const nextProb = getStageDefaultProbability(targetStage);

  return deals.map((deal) => {
    if (deal.id !== dealId) return deal;
    return {
      ...deal,
      stageId: targetStageId,
      probability: nextProb,
      closedAtIso: isWon || isLost ? nowIso : undefined,
      lostReason: isLost
        ? options?.lostReason?.trim() || deal.lostReason || 'Motivo não informado'
        : undefined,
      updatedAtIso: nowIso,
    };
  });
}

export function computeKanbanMetrics(
  deals: CrmDeal[],
  stages: CrmPipelineStage[],
  nowDate = new Date(),
): KanbanPipelineMetrics {
  const ordered = sortStages(stages);
  const wonSet = new Set(ordered.filter((s) => s.isWon || s.id === 'st-ganho').map((s) => s.id));
  const lostSet = new Set(ordered.filter((s) => s.isLost || s.id === 'st-perdido').map((s) => s.id));

  let openDealsCount = 0;
  let wonDealsCount = 0;
  let lostDealsCount = 0;
  let openValue = 0;
  let weightedForecastValue = 0;
  let wonValue = 0;
  let overdueFollowUpsCount = 0;
  let dueTodayFollowUpsCount = 0;

  for (const deal of deals) {
    const val = Math.max(0, Number(deal.value) || 0);
    if (wonSet.has(deal.stageId)) {
      wonDealsCount += 1;
      wonValue += val;
    } else if (lostSet.has(deal.stageId)) {
      lostDealsCount += 1;
    } else {
      openDealsCount += 1;
      openValue += val;
      weightedForecastValue += getDealWeightedValue(deal, ordered);
      const fuStatus = getDealFollowUpStatus(deal, ordered, nowDate);
      if (fuStatus === 'atrasado') overdueFollowUpsCount += 1;
      if (fuStatus === 'hoje') dueTodayFollowUpsCount += 1;
    }
  }

  const closedDecided = wonDealsCount + lostDealsCount;
  const conversionRatePct =
    closedDecided > 0 ? Math.round((wonDealsCount / closedDecided) * 1000) / 10 : 0;

  const activeAndWonCount = openDealsCount + wonDealsCount;
  const averageTicket =
    activeAndWonCount > 0 ? Math.round((openValue + wonValue) / activeAndWonCount) : 0;

  const totalNonLostValue = openValue + wonValue;
  const stageMetrics: KanbanStageMetric[] = ordered.map((stage) => {
    const stageDeals = deals.filter((d) => d.stageId === stage.id);
    const totalValue = stageDeals.reduce((sum, d) => sum + Math.max(0, d.value), 0);
    const weightedValue = stageDeals.reduce(
      (sum, d) => sum + getDealWeightedValue(d, ordered),
      0,
    );
    const sharePct =
      totalNonLostValue > 0 && !stage.isLost
        ? Math.round((totalValue / totalNonLostValue) * 1000) / 10
        : 0;
    return {
      stageId: stage.id,
      stageName: stage.name,
      color: stage.color,
      probability: getStageDefaultProbability(stage),
      count: stageDeals.length,
      totalValue,
      weightedValue,
      sharePct,
      isWon: Boolean(stage.isWon || stage.id === 'st-ganho'),
      isLost: Boolean(stage.isLost || stage.id === 'st-perdido'),
    };
  });

  return {
    totalDeals: deals.length,
    openDealsCount,
    wonDealsCount,
    lostDealsCount,
    openValue,
    weightedForecastValue,
    wonValue,
    annualizedWonValue: wonValue * 12,
    averageTicket,
    conversionRatePct,
    overdueFollowUpsCount,
    dueTodayFollowUpsCount,
    stageMetrics,
  };
}

function normalizeText(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterAndSortKanbanDeals(
  deals: CrmDeal[],
  stages: CrmPipelineStage[],
  contactsById: Map<string, CrmContact>,
  filters?: KanbanFilterOptions,
  nowDate = new Date(),
): CrmDeal[] {
  const q = normalizeText(filters?.search || '');
  const priority = filters?.priority || 'todas';
  const status = filters?.status || 'todos';
  const sortBy = filters?.sortBy || 'recentes';

  const wonSet = new Set(stages.filter((s) => s.isWon || s.id === 'st-ganho').map((s) => s.id));
  const lostSet = new Set(stages.filter((s) => s.isLost || s.id === 'st-perdido').map((s) => s.id));

  const filtered = deals.filter((deal) => {
    const dealPriority: CrmDealPriority = deal.priority || 'media';
    if (priority !== 'todas' && dealPriority !== priority) return false;

    if (status === 'ativos' && (wonSet.has(deal.stageId) || lostSet.has(deal.stageId))) {
      return false;
    }
    if (status === 'ganhos' && !wonSet.has(deal.stageId)) return false;
    if (status === 'perdidos' && !lostSet.has(deal.stageId)) return false;
    if (status === 'atrasados') {
      const fu = getDealFollowUpStatus(deal, stages, nowDate);
      if (fu !== 'atrasado' && fu !== 'hoje') return false;
    }

    if (q) {
      const contact = contactsById.get(deal.contactId);
      const haystack = normalizeText(
        [
          deal.title,
          deal.ownerName,
          deal.serviceTag || '',
          deal.nextAction || '',
          deal.notes || '',
          deal.lostReason || '',
          contact?.name || '',
          contact?.company || '',
          contact?.phone || '',
        ].join(' '),
      );
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (sortBy === 'maior_valor') {
      return (b.value || 0) - (a.value || 0);
    }
    if (sortBy === 'prioridade') {
      const diff =
        DEAL_PRIORITY_META[b.priority || 'media'].weight -
        DEAL_PRIORITY_META[a.priority || 'media'].weight;
      if (diff !== 0) return diff;
      return (b.value || 0) - (a.value || 0);
    }
    if (sortBy === 'proximo_followup') {
      const aDate = a.nextActionDateIso || '9999-12-31';
      const bDate = b.nextActionDateIso || '9999-12-31';
      return aDate.localeCompare(bDate);
    }
    return b.updatedAtIso.localeCompare(a.updatedAtIso);
  });
}
