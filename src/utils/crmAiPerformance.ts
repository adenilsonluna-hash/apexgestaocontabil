import type {
  CrmAiAgent,
  CrmApexState,
  CrmAutoResponderLog,
  CrmAutoResponderRule,
  CrmMessage,
} from '../types/crmApex';
import { getTonePresetMeta } from './crmApexEngine';
import { normalizeAiGenerationParams } from './crmAiParams';
import { buildAiInteractionLogs } from './crmAiHistory';

export type AiPerformancePeriod = '7d' | '14d' | '30d' | 'all';

export interface DailyAiHumanPoint {
  dateKey: string;
  label: string;
  ia: number;
  humano: number;
  cliente: number;
  total: number;
}

export interface AiHumanShareSlice {
  id: 'ia' | 'humano';
  name: string;
  value: number;
  pct: number;
  color: string;
}

export interface AutoResponderRulePerformance {
  ruleId: string;
  ruleName: string;
  shortName: string;
  enabled: boolean;
  agentId: string;
  agentName: string;
  responseMode: CrmAutoResponderRule['responseMode'];
  totalExecutions: number;
  deliveredCount: number;
  fallbackCount: number;
  successRatePct: number;
}

export interface AiAgentPerformanceRow {
  agentId: string;
  agentName: string;
  specialty: string;
  model: string;
  active: boolean;
  toneLabel: string;
  aiMessagesCount: number;
  autoResponderExecutions: number;
  deliveredExecutions: number;
  successRatePct: number;
  temperature: number;
  maxOutputTokens: number;
}

export interface AiPerformanceSummary {
  totalAiMessages: number;
  totalHumanMessages: number;
  totalClientMessages: number;
  totalResponses: number;
  aiSharePct: number;
  humanSharePct: number;
  totalTriggers: number;
  successfulTriggers: number;
  fallbackTriggers: number;
  triggerSuccessRatePct: number;
  activeRulesCount: number;
  totalRulesCount: number;
  activeAgentsCount: number;
  totalAgentsCount: number;
}

export interface DailyAiSuccessRatePoint {
  dateKey: string;
  label: string;
  total: number;
  successCount: number;
  failureCount: number;
  successRatePct: number;
  hasData: boolean;
}

export interface DailyAiSuccessRate30dSummary {
  series: DailyAiSuccessRatePoint[];
  totalInteractions: number;
  totalSuccess: number;
  totalFailures: number;
  avgSuccessRatePct: number;
  activeDaysCount: number;
  bestDayLabel: string | null;
  bestDayRatePct: number;
}

export interface AiPerformanceAnalytics {
  period: AiPerformancePeriod;
  agentFilter: string;
  summary: AiPerformanceSummary;
  dailyVolumeSeries: DailyAiHumanPoint[];
  dailySuccessRate30d: DailyAiSuccessRate30dSummary;
  shareBreakdown: AiHumanShareSlice[];
  triggerPerformance: AutoResponderRulePerformance[];
  agentPerformance: AiAgentPerformanceRow[];
  recentTriggerLogs: CrmAutoResponderLog[];
}

function toLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDayShortLabel(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

function roundOneDecimal(val: number): number {
  return Math.round(val * 10) / 10;
}

function truncateRuleLabel(name: string, maxLen = 22): string {
  const clean = name.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function getPeriodDays(period: AiPerformancePeriod): number | null {
  if (period === '7d') return 7;
  if (period === '14d') return 14;
  if (period === '30d') return 30;
  return null;
}

function doesSenderMatchAgent(senderName: string, agent: CrmAiAgent): boolean {
  const normalizedSender = senderName.trim().toLowerCase();
  const normalizedAgent = agent.name.trim().toLowerCase();
  if (!normalizedSender || !normalizedAgent) return false;
  if (normalizedSender === normalizedAgent) return true;
  const firstToken = normalizedAgent.split(/\s+—|\s+-/)[0]?.trim();
  if (firstToken && normalizedSender.includes(firstToken)) return true;
  return normalizedSender.includes(normalizedAgent);
}

/**
 * Pure, deterministic analytics engine for the CRM APEX AI Performance dashboard.
 * Computes AI vs. human message volume, daily series, Auto-Responder trigger success rates,
 * and per-agent performance from live CrmApexState.
 */
export function computeAiPerformanceMetrics(
  crmState: CrmApexState,
  options?: {
    period?: AiPerformancePeriod;
    agentFilter?: string;
    nowMs?: number;
  },
): AiPerformanceAnalytics {
  const period: AiPerformancePeriod = options?.period || '7d';
  const agentFilter = options?.agentFilter || 'all';
  const nowMs = options?.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    0,
    0,
    0,
  );

  const periodDays = getPeriodDays(period);
  const cutoffMs =
    periodDays !== null ? startOfToday.getTime() - (periodDays - 1) * 86_400_000 : null;

  const agents = crmState.aiAgents || [];
  const rules = crmState.autoResponderRules || [];
  const logs = crmState.autoResponderLogs || [];
  const selectedAgent =
    agentFilter !== 'all' ? agents.find((a) => a.id === agentFilter) || null : null;

  const isInPeriod = (iso?: string): boolean => {
    if (cutoffMs === null) return true;
    if (!iso) return false;
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return false;
    return ms >= cutoffMs;
  };

  // Flatten messages within period
  const allMessages: CrmMessage[] = [];
  for (const conv of crmState.conversations || []) {
    for (const msg of conv.messages || []) {
      if (msg.sender === 'nota') continue;
      if (!isInPeriod(msg.createdAtIso)) continue;
      if (selectedAgent && msg.sender === 'ia' && !doesSenderMatchAgent(msg.senderName, selectedAgent)) {
        continue;
      }
      allMessages.push(msg);
    }
  }

  let totalAiMessages = 0;
  let totalHumanMessages = 0;
  let totalClientMessages = 0;

  for (const msg of allMessages) {
    if (msg.sender === 'ia') totalAiMessages += 1;
    else if (msg.sender === 'humano') totalHumanMessages += 1;
    else if (msg.sender === 'cliente') totalClientMessages += 1;
  }

  const totalResponses = totalAiMessages + totalHumanMessages;
  const aiSharePct =
    totalResponses > 0 ? roundOneDecimal((totalAiMessages / totalResponses) * 100) : 0;
  const humanSharePct = totalResponses > 0 ? roundOneDecimal(100 - aiSharePct) : 0;

  // Build daily volume series
  const bucketCount = periodDays ?? 14;
  const buckets = new Map<string, DailyAiHumanPoint>();
  for (let i = bucketCount - 1; i >= 0; i -= 1) {
    const d = new Date(startOfToday.getTime() - i * 86_400_000);
    const key = toLocalDateKey(d);
    buckets.set(key, {
      dateKey: key,
      label: formatDayShortLabel(d),
      ia: 0,
      humano: 0,
      cliente: 0,
      total: 0,
    });
  }

  for (const msg of allMessages) {
    const d = new Date(msg.createdAtIso);
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    let bucket = buckets.get(key);
    if (!bucket && period === 'all') {
      bucket = {
        dateKey: key,
        label: formatDayShortLabel(d),
        ia: 0,
        humano: 0,
        cliente: 0,
        total: 0,
      };
      buckets.set(key, bucket);
    }
    if (!bucket) continue;
    if (msg.sender === 'ia') {
      bucket.ia += 1;
      bucket.total += 1;
    } else if (msg.sender === 'humano') {
      bucket.humano += 1;
      bucket.total += 1;
    } else if (msg.sender === 'cliente') {
      bucket.cliente += 1;
    }
  }

  const dailyVolumeSeries = Array.from(buckets.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
  );

  // Filter logs by period and optional agent filter
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const agentById = new Map(agents.map((a) => [a.id, a]));

  const filteredLogs = logs.filter((log) => {
    if (!isInPeriod(log.createdAtIso)) return false;
    if (!selectedAgent) return true;
    const rule = ruleById.get(log.ruleId);
    if (rule && rule.agentId === selectedAgent.id) return true;
    return doesSenderMatchAgent(log.agentName, selectedAgent);
  });

  // Compute Auto-Responder trigger success rate per rule
  const visibleRules = selectedAgent
    ? rules.filter((r) => r.agentId === selectedAgent.id)
    : rules;

  const triggerPerformance: AutoResponderRulePerformance[] = visibleRules
    .map((rule) => {
      const ruleLogs = filteredLogs.filter((l) => l.ruleId === rule.id);
      const loggedDelivered = ruleLogs.filter((l) => l.deliveredWhatsapp).length;
      const loggedFallback = ruleLogs.length - loggedDelivered;

      // In 'all' mode, reconcile if triggerCount is higher than capped log array (50)
      const extraHistorical =
        period === 'all' && rule.triggerCount > ruleLogs.length
          ? rule.triggerCount - ruleLogs.length
          : 0;
      const deliveredCount = loggedDelivered + extraHistorical;
      const fallbackCount = loggedFallback;
      const totalExecutions = deliveredCount + fallbackCount;
      const successRatePct =
        totalExecutions > 0 ? roundOneDecimal((deliveredCount / totalExecutions) * 100) : 0;

      const linkedAgent = agentById.get(rule.agentId);
      return {
        ruleId: rule.id,
        ruleName: rule.name,
        shortName: truncateRuleLabel(rule.name, 22),
        enabled: rule.enabled,
        agentId: rule.agentId,
        agentName:
          rule.responseMode === 'fixed_template'
            ? 'Mensagem Fixa'
            : linkedAgent?.name || 'Agente Padrão',
        responseMode: rule.responseMode,
        totalExecutions,
        deliveredCount,
        fallbackCount,
        successRatePct,
      };
    })
    .sort((a, b) => b.totalExecutions - a.totalExecutions || b.successRatePct - a.successRatePct);

  const totalTriggers = triggerPerformance.reduce((sum, r) => sum + r.totalExecutions, 0);
  const successfulTriggers = triggerPerformance.reduce((sum, r) => sum + r.deliveredCount, 0);
  const fallbackTriggers = triggerPerformance.reduce((sum, r) => sum + r.fallbackCount, 0);
  const triggerSuccessRatePct =
    totalTriggers > 0 ? roundOneDecimal((successfulTriggers / totalTriggers) * 100) : 0;

  // Per-agent performance summary (always computed across all agents so users can compare/select)
  const periodAllAiMessages: CrmMessage[] = [];
  for (const conv of crmState.conversations || []) {
    for (const msg of conv.messages || []) {
      if (msg.sender === 'ia' && isInPeriod(msg.createdAtIso)) {
        periodAllAiMessages.push(msg);
      }
    }
  }
  const periodAllLogs = logs.filter((l) => isInPeriod(l.createdAtIso));

  const agentPerformance: AiAgentPerformanceRow[] = agents.map((agent) => {
    const aiMessagesCount = periodAllAiMessages.filter((m) =>
      doesSenderMatchAgent(m.senderName, agent),
    ).length;

    const agentRuleIds = new Set(rules.filter((r) => r.agentId === agent.id).map((r) => r.id));
    const agentLogs = periodAllLogs.filter(
      (l) => agentRuleIds.has(l.ruleId) || doesSenderMatchAgent(l.agentName, agent),
    );
    const deliveredExecutions = agentLogs.filter((l) => l.deliveredWhatsapp).length;
    const autoResponderExecutions = agentLogs.length;
    const successRatePct =
      autoResponderExecutions > 0
        ? roundOneDecimal((deliveredExecutions / autoResponderExecutions) * 100)
        : 0;
    const params = normalizeAiGenerationParams(agent);
    const toneMeta = getTonePresetMeta(agent.toneOfVoice);

    return {
      agentId: agent.id,
      agentName: agent.name,
      specialty: agent.specialty,
      model: agent.model,
      active: agent.active,
      toneLabel: toneMeta.label,
      aiMessagesCount,
      autoResponderExecutions,
      deliveredExecutions,
      successRatePct,
      temperature: params.temperature,
      maxOutputTokens: params.maxOutputTokens,
    };
  });

  const shareBreakdown: AiHumanShareSlice[] = [
    {
      id: 'ia',
      name: 'Agentes de IA',
      value: totalAiMessages,
      pct: aiSharePct,
      color: '#10B981',
    },
    {
      id: 'humano',
      name: 'Equipe Humana',
      value: totalHumanMessages,
      pct: humanSharePct,
      color: '#3B82F6',
    },
  ];

  const recentTriggerLogs = [...filteredLogs]
    .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
    .slice(0, 8);

  const dailySuccessRate30d = computeDailyAiSuccessRate30d(crmState, {
    agentFilter,
    nowMs,
  });

  return {
    period,
    agentFilter,
    summary: {
      totalAiMessages,
      totalHumanMessages,
      totalClientMessages,
      totalResponses,
      aiSharePct,
      humanSharePct,
      totalTriggers,
      successfulTriggers,
      fallbackTriggers,
      triggerSuccessRatePct,
      activeRulesCount: visibleRules.filter((r) => r.enabled).length,
      totalRulesCount: visibleRules.length,
      activeAgentsCount: agents.filter((a) => a.active).length,
      totalAgentsCount: agents.length,
    },
    dailyVolumeSeries,
    dailySuccessRate30d,
    shareBreakdown,
    triggerPerformance,
    agentPerformance,
    recentTriggerLogs,
  };
}

/**
 * Computes the daily AI attendance success rate over the last 30 calendar days
 * directly from the unified AI message history (Auto-Responder logs + direct AI chat replies).
 */
export function computeDailyAiSuccessRate30d(
  crmState: CrmApexState,
  options?: {
    agentFilter?: string;
    nowMs?: number;
  },
): DailyAiSuccessRate30dSummary {
  const agentFilter = options?.agentFilter || 'all';
  const nowMs = options?.nowMs ?? Date.now();
  const nowDate = new Date(nowMs);
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    0,
    0,
    0,
  );
  const endOfTodayMs = startOfToday.getTime() + 86_400_000;
  const cutoffMs = startOfToday.getTime() - 29 * 86_400_000;

  const agents = crmState.aiAgents || [];
  const rules = crmState.autoResponderRules || [];
  const ruleById = new Map(rules.map((r) => [r.id, r]));
  const selectedAgent =
    agentFilter !== 'all' ? agents.find((a) => a.id === agentFilter) || null : null;

  const buckets = new Map<string, DailyAiSuccessRatePoint>();
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(startOfToday.getTime() - i * 86_400_000);
    const key = toLocalDateKey(d);
    buckets.set(key, {
      dateKey: key,
      label: formatDayShortLabel(d),
      total: 0,
      successCount: 0,
      failureCount: 0,
      successRatePct: 0,
      hasData: false,
    });
  }

  const historyEntries = buildAiInteractionLogs(crmState);
  for (const entry of historyEntries) {
    const ms = Date.parse(entry.createdAtIso);
    if (Number.isNaN(ms) || ms < cutoffMs || ms >= endOfTodayMs) continue;

    if (selectedAgent) {
      const rule = entry.ruleId ? ruleById.get(entry.ruleId) : undefined;
      const matchesRule = rule ? rule.agentId === selectedAgent.id : false;
      const matchesAgent = doesSenderMatchAgent(entry.agentName, selectedAgent);
      if (!matchesRule && !matchesAgent) continue;
    }

    const key = toLocalDateKey(new Date(ms));
    const bucket = buckets.get(key);
    if (!bucket) continue;

    bucket.total += 1;
    if (entry.deliveryStatus === 'sucesso') {
      bucket.successCount += 1;
    } else {
      bucket.failureCount += 1;
    }
    bucket.hasData = true;
    bucket.successRatePct = roundOneDecimal((bucket.successCount / bucket.total) * 100);
  }

  const series = Array.from(buckets.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey),
  );

  let totalInteractions = 0;
  let totalSuccess = 0;
  let totalFailures = 0;
  let activeDaysCount = 0;
  let bestDayLabel: string | null = null;
  let bestDayRatePct = 0;

  for (const point of series) {
    totalInteractions += point.total;
    totalSuccess += point.successCount;
    totalFailures += point.failureCount;
    if (point.hasData) {
      activeDaysCount += 1;
      if (bestDayLabel === null || point.successRatePct > bestDayRatePct) {
        bestDayLabel = point.label;
        bestDayRatePct = point.successRatePct;
      }
    }
  }

  const avgSuccessRatePct =
    totalInteractions > 0 ? roundOneDecimal((totalSuccess / totalInteractions) * 100) : 0;

  return {
    series,
    totalInteractions,
    totalSuccess,
    totalFailures,
    avgSuccessRatePct,
    activeDaysCount,
    bestDayLabel,
    bestDayRatePct,
  };
}
