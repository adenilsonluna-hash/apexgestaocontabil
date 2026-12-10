import type {
  CrmFlowExecutionLog,
  CrmFlowSessionState,
  CrmFlowStep,
  CrmLeadFlow,
} from '../types/crmApex';

export type CrmFlowConversionScope = 'selected' | 'all';

export interface CrmFlowConversionRow {
  flowId: string;
  flowName: string;
  enabled: boolean;
  startedLeads: number;
  completedLeads: number;
  inProgressLeads: number;
  conversionRatePct: number;
}

export interface CrmFlowConversionMetrics {
  scope: CrmFlowConversionScope;
  flowCount: number;
  activeFlowCount: number;
  startedLeads: number;
  completedLeads: number;
  inProgressLeads: number;
  dropoffLeads: number;
  conversionRatePct: number;
  performanceTier: 'alta' | 'moderada' | 'baixa' | 'sem_dados';
  performanceLabel: string;
  finalStageLabels: string[];
  perFlowBreakdown: CrmFlowConversionRow[];
}

const FINAL_STEP_TYPES = new Set<CrmFlowStep['type']>([
  'transferir_humano',
  'acao_crm',
  'resposta_ia',
]);

/**
 * Identifies the final attendance step titles of a flow so users clearly understand
 * which stages count as end-of-flow completion.
 */
export function getFinalAttendanceStepLabels(flow: CrmLeadFlow | null | undefined): string[] {
  if (!flow || !Array.isArray(flow.steps) || flow.steps.length === 0) return [];

  const finalSteps = flow.steps.filter((step) => FINAL_STEP_TYPES.has(step.type));
  if (finalSteps.length > 0) {
    return Array.from(new Set(finalSteps.map((s) => s.title.trim()).filter(Boolean)));
  }

  const lastStep = flow.steps[flow.steps.length - 1];
  return lastStep?.title?.trim() ? [lastStep.title.trim()] : [];
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatConversionPercentPtBr(pct: number): string {
  const safe = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
  return `${safe.toFixed(1).replace('.', ',')}%`;
}

function resolvePerformanceTier(
  startedLeads: number,
  conversionRatePct: number,
): { tier: CrmFlowConversionMetrics['performanceTier']; label: string } {
  if (startedLeads <= 0) {
    return { tier: 'sem_dados', label: 'Aguardando leads' };
  }
  if (conversionRatePct >= 55) {
    return { tier: 'alta', label: 'Conversão alta' };
  }
  if (conversionRatePct >= 30) {
    return { tier: 'moderada', label: 'Conversão moderada' };
  }
  return { tier: 'baixa', label: 'Oportunidade de otimização' };
}

/**
 * Computes deterministic lead conversion metrics (leads that started vs. leads that completed
 * final attendance stages) for either the currently selected flow or all configured flows.
 */
export function computeFlowConversionMetrics(params: {
  flows: CrmLeadFlow[];
  selectedFlowId?: string;
  flowSessions?: Record<string, CrmFlowSessionState>;
  flowLogs?: CrmFlowExecutionLog[];
  scope?: CrmFlowConversionScope;
}): CrmFlowConversionMetrics {
  const flows = Array.isArray(params.flows) ? params.flows : [];
  const sessions = Object.values(params.flowSessions || {});
  const scope: CrmFlowConversionScope = params.scope || 'selected';

  const selectedFlow =
    flows.find((f) => f.id === params.selectedFlowId) || flows[0] || null;

  const targetFlows =
    scope === 'selected' ? (selectedFlow ? [selectedFlow] : []) : flows;

  const sessionsByFlowId = new Map<string, number>();
  for (const session of sessions) {
    if (!session?.flowId) continue;
    sessionsByFlowId.set(session.flowId, (sessionsByFlowId.get(session.flowId) || 0) + 1);
  }

  const perFlowBreakdown: CrmFlowConversionRow[] = targetFlows.map((flow) => {
    const activeSessions = sessionsByFlowId.get(flow.id) || 0;
    const rawStarted = Math.max(0, Math.round(Number(flow.executionCount) || 0));
    const rawCompleted = Math.max(0, Math.round(Number(flow.qualifiedCount) || 0));

    // Ensure started is at least completed + active sessions (handles partial legacy counters cleanly)
    const startedLeads = Math.max(rawStarted, rawCompleted, activeSessions);
    const completedLeads = Math.min(rawCompleted, startedLeads);
    const inProgressLeads = Math.min(
      activeSessions,
      Math.max(0, startedLeads - completedLeads),
    );
    const conversionRatePct =
      startedLeads > 0 ? roundOneDecimal((completedLeads / startedLeads) * 100) : 0;

    return {
      flowId: flow.id,
      flowName: flow.name,
      enabled: Boolean(flow.enabled),
      startedLeads,
      completedLeads,
      inProgressLeads,
      conversionRatePct,
    };
  });

  const startedLeads = perFlowBreakdown.reduce((acc, row) => acc + row.startedLeads, 0);
  const completedLeads = perFlowBreakdown.reduce((acc, row) => acc + row.completedLeads, 0);
  const inProgressLeads = perFlowBreakdown.reduce((acc, row) => acc + row.inProgressLeads, 0);
  const dropoffLeads = Math.max(0, startedLeads - completedLeads - inProgressLeads);
  const conversionRatePct =
    startedLeads > 0 ? roundOneDecimal((completedLeads / startedLeads) * 100) : 0;

  const perf = resolvePerformanceTier(startedLeads, conversionRatePct);

  const finalStageLabels =
    scope === 'selected'
      ? getFinalAttendanceStepLabels(selectedFlow)
      : Array.from(
          new Set(
            targetFlows.flatMap((flow) => getFinalAttendanceStepLabels(flow)),
          ),
        ).slice(0, 4);

  return {
    scope,
    flowCount: targetFlows.length,
    activeFlowCount: targetFlows.filter((f) => f.enabled).length,
    startedLeads,
    completedLeads,
    inProgressLeads,
    dropoffLeads,
    conversionRatePct,
    performanceTier: perf.tier,
    performanceLabel: perf.label,
    finalStageLabels,
    perFlowBreakdown,
  };
}
