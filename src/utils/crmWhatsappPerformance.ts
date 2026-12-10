import type {
  CrmApexState,
  CrmConversation,
  CrmSectorRoutingStrategy,
  CrmWhatsappLine,
} from '../types/crmApex';
import {
  inferWhatsappLineCategory,
  normalizeWhatsappLines,
} from './crmWhatsappMulti';

export interface WhatsappSessionMetricsSnapshot {
  accountId?: string;
  status?: string;
  phoneNumber?: string;
  sentCount?: number;
  receivedTodayCount?: number;
}

function resolveLineSessionAccountId(line: CrmWhatsappLine): string {
  if (line.isPrimary || line.id === 'wa-line-triagem') return 'default';
  return line.id;
}
import {
  evaluateSectorRoutingRule,
  normalizeSectorRoutingRules,
  normalizeSectorText,
} from './crmSectorRouting';

export type CrmWhatsappPerformancePeriod = '7d' | '30d' | 'todos';

export interface WhatsappNumberPerformanceRow {
  lineId: string;
  accountId: string;
  label: string;
  shortLabel: string;
  phoneNumber: string;
  department: string;
  connected: boolean;
  active: boolean;
  received: number;
  sent: number;
  total: number;
  avgResponseSeconds: number;
  activeChats: number;
}

export interface WhatsappResponseTrendPoint {
  dateKey: string;
  dateLabel: string;
  avgResponseSeconds: number;
  avgResponseMinutes: number;
  messagesCount: number;
  slaTargetMinutes: number;
}

export interface SectorAttendanceVolumeRow {
  sectorId: string;
  sectorName: string;
  active: boolean;
  routedCount: number;
  sharePercent: number;
  avgResponseSeconds: number;
  linkedWhatsappCount: number;
  linkedWhatsappLabels: string[];
  routingStrategy: CrmSectorRoutingStrategy;
}

export interface CrmWhatsappPerformanceReport {
  period: CrmWhatsappPerformancePeriod;
  slaTargetSeconds: number;
  summary: {
    totalMessages: number;
    totalReceived: number;
    totalSent: number;
    avgResponseSeconds: number;
    slaCompliancePercent: number;
    totalRoutedAttendances: number;
    connectedNumbersCount: number;
    totalNumbersCount: number;
    activeSectorsCount: number;
  };
  messagesByNumber: WhatsappNumberPerformanceRow[];
  responseTimeTrend: WhatsappResponseTrendPoint[];
  attendancesBySector: SectorAttendanceVolumeRow[];
}

export function formatDurationCompact(seconds: number): string {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const remSec = safe % 60;
  if (mins < 60) {
    return remSec > 0 ? `${mins}m ${String(remSec).padStart(2, '0')}s` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hours}h ${String(remMin).padStart(2, '0')}m`;
}

function getPeriodCutoffMs(period: CrmWhatsappPerformancePeriod, nowMs: number): number {
  if (period === '7d') return nowMs - 7 * 24 * 60 * 60 * 1000;
  if (period === '30d') return nowMs - 30 * 24 * 60 * 60 * 1000;
  return 0;
}

function extractConversationResponseSamples(
  conv: CrmConversation,
  cutoffMs: number,
): Array<{ respondedAtMs: number; responseSeconds: number }> {
  const ordered = [...(conv.messages || [])].sort(
    (a, b) => new Date(a.createdAtIso).getTime() - new Date(b.createdAtIso).getTime(),
  );
  const samples: Array<{ respondedAtMs: number; responseSeconds: number }> = [];
  let pendingClientTs: number | null = null;

  for (const msg of ordered) {
    const ts = new Date(msg.createdAtIso).getTime();
    if (!Number.isFinite(ts)) continue;
    if (msg.sender === 'cliente') {
      if (pendingClientTs === null) {
        pendingClientTs = ts;
      }
    } else if (
      (msg.sender === 'humano' || msg.sender === 'ia') &&
      pendingClientTs !== null
    ) {
      const diffSec = Math.round((ts - pendingClientTs) / 1000);
      if (diffSec >= 1 && diffSec <= 86400 && ts >= cutoffMs) {
        samples.push({ respondedAtMs: ts, responseSeconds: diffSec });
      }
      pendingClientTs = null;
    }
  }

  return samples;
}

function resolveLineForAccountOrId(
  lines: CrmWhatsappLine[],
  accountOrLineId: string | undefined,
  fallbackIndex: number,
): CrmWhatsappLine | null {
  if (lines.length === 0) return null;
  if (accountOrLineId) {
    const direct = lines.find(
      (l) =>
        l.id === accountOrLineId ||
        resolveLineSessionAccountId(l) === accountOrLineId,
    );
    if (direct) return direct;
  }
  return lines[fallbackIndex % lines.length] || lines[0];
}

function formatDayLabelPtBr(date: Date): string {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${d}/${m}`;
}

export function computeWhatsappPerformanceReport(params: {
  crmState: CrmApexState;
  sessions?: WhatsappSessionMetricsSnapshot[];
  period?: CrmWhatsappPerformancePeriod;
  selectedLineId?: string;
  slaTargetSeconds?: number;
  nowIso?: string;
}): CrmWhatsappPerformanceReport {
  const {
    crmState,
    sessions = [],
    period = '30d',
    selectedLineId = 'all',
    slaTargetSeconds = 180,
    nowIso = new Date().toISOString(),
  } = params;

  const nowMs = new Date(nowIso).getTime() || Date.now();
  const cutoffMs = getPeriodCutoffMs(period, nowMs);

  const lines = normalizeWhatsappLines(
    crmState.whatsappLines,
    crmState.connection?.phoneNumber,
  );
  const sectorRules = normalizeSectorRoutingRules(crmState.sectorRoutingRules, lines);
  const conversations = crmState.conversations || [];
  const overflowAssignments = crmState.overflowAssignments || [];

  const sessionByAccountId = new Map<string, WhatsappSessionMetricsSnapshot>();
  sessions.forEach((s) => {
    sessionByAccountId.set(s.accountId || 'default', s);
  });

  // Per-line accumulators
  const lineStats = new Map<
    string,
    {
      received: number;
      sent: number;
      responseSamples: number[];
      activeChats: number;
    }
  >();

  lines.forEach((l) => {
    lineStats.set(l.id, {
      received: 0,
      sent: 0,
      responseSamples: [],
      activeChats: 0,
    });
  });

  // Daily trend buckets (7 days for '7d', 7 recent buckets for '30d'/'todos')
  const dayBuckets = new Map<
    string,
    { dateLabel: string; responseSamples: number[]; messagesCount: number }
  >();
  const bucketCount = 7;
  const stepDays = period === '7d' ? 1 : period === '30d' ? 4 : 5;
  for (let i = bucketCount - 1; i >= 0; i -= 1) {
    const d = new Date(nowMs - i * stepDays * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dayBuckets.set(key, {
      dateLabel: formatDayLabelPtBr(d),
      responseSamples: [],
      messagesCount: 0,
    });
  }
  const sortedBucketKeys = Array.from(dayBuckets.keys()).sort();

  const placeIntoBucket = (tsMs: number, responseSec?: number) => {
    const isoDay = new Date(tsMs).toISOString().slice(0, 10);
    let chosenKey = sortedBucketKeys[sortedBucketKeys.length - 1];
    for (const k of sortedBucketKeys) {
      if (isoDay <= k) {
        chosenKey = k;
        break;
      }
    }
    const bucket = dayBuckets.get(chosenKey);
    if (!bucket) return;
    if (typeof responseSec === 'number') {
      bucket.responseSamples.push(responseSec);
    } else {
      bucket.messagesCount += 1;
    }
  };

  // Map overflow assignments by conversationId for accurate line & response attribution
  const assignmentByConvId = new Map<string, (typeof overflowAssignments)[number]>();
  overflowAssignments.forEach((a) => {
    if (a.conversationId) {
      assignmentByConvId.set(a.conversationId, a);
    }
  });

  // Sector accumulators (pre-populate all configured sector rules so 0-volume sectors still show clearly)
  const sectorBuckets = new Map<
    string,
    {
      sectorId: string;
      sectorName: string;
      active: boolean;
      routedCount: number;
      responseSamples: number[];
      linkedWhatsappCount: number;
      linkedWhatsappLabels: string[];
      routingStrategy: CrmSectorRoutingStrategy;
    }
  >();

  const lineLabelById = new Map(lines.map((l) => [l.id, l.label]));
  sectorRules.forEach((rule) => {
    const key = normalizeSectorText(rule.sectorName);
    sectorBuckets.set(key, {
      sectorId: rule.id,
      sectorName: rule.sectorName,
      active: rule.active,
      routedCount: 0,
      responseSamples: [],
      linkedWhatsappCount: rule.whatsappLineIds.length,
      linkedWhatsappLabels: rule.whatsappLineIds
        .map((id) => lineLabelById.get(id))
        .filter((lbl): lbl is string => Boolean(lbl)),
      routingStrategy: rule.routingStrategy,
    });
  });

  const allResponseSamples: number[] = [];

  // Process conversations
  conversations.forEach((conv, convIdx) => {
    const linkedAssignment = assignmentByConvId.get(conv.id);
    const assignedLine = resolveLineForAccountOrId(
      lines,
      conv.whatsappAccountId || linkedAssignment?.targetLineId,
      convIdx,
    );

    if (
      selectedLineId &&
      selectedLineId !== 'all' &&
      assignedLine &&
      assignedLine.id !== selectedLineId
    ) {
      return;
    }

    const convMessages = (conv.messages || []).filter((m) => {
      const ts = new Date(m.createdAtIso).getTime();
      return !Number.isFinite(ts) || ts >= cutoffMs;
    });

    if (assignedLine) {
      const stat = lineStats.get(assignedLine.id);
      if (stat) {
        if (conv.status !== 'finalizada') {
          stat.activeChats += 1;
        }
      }
    }

    convMessages.forEach((msg) => {
      const msgLine =
        resolveLineForAccountOrId(lines, msg.whatsappAccountId, convIdx) || assignedLine;
      if (
        selectedLineId &&
        selectedLineId !== 'all' &&
        msgLine &&
        msgLine.id !== selectedLineId
      ) {
        return;
      }
      if (msgLine) {
        const stat = lineStats.get(msgLine.id);
        if (stat) {
          if (msg.sender === 'cliente') {
            stat.received += 1;
          } else {
            stat.sent += 1;
          }
        }
      }
      const ts = new Date(msg.createdAtIso).getTime();
      if (Number.isFinite(ts)) {
        placeIntoBucket(ts);
      }
    });

    const convSamples = extractConversationResponseSamples(conv, cutoffMs);
    if (convSamples.length === 0 && linkedAssignment?.firstResponseSeconds) {
      const ts = new Date(linkedAssignment.transferredAtIso).getTime();
      if (!Number.isFinite(ts) || ts >= cutoffMs) {
        convSamples.push({
          respondedAtMs: Number.isFinite(ts) ? ts : nowMs,
          responseSeconds: linkedAssignment.firstResponseSeconds,
        });
      }
    }

    convSamples.forEach((s) => {
      allResponseSamples.push(s.responseSeconds);
      placeIntoBucket(s.respondedAtMs, s.responseSeconds);
      if (assignedLine) {
        lineStats.get(assignedLine.id)?.responseSamples.push(s.responseSeconds);
      }
    });

    // Determine sector attribution for this conversation
    let sectorName = conv.assignedSector?.trim() || '';
    if (!sectorName && linkedAssignment) {
      sectorName =
        linkedAssignment.targetCategory === 'suporte_financeiro'
          ? 'Financeiro'
          : 'Atendimento';
    }
    if (!sectorName) {
      const firstClientMsg = (conv.messages || []).find((m) => m.sender === 'cliente');
      if (firstClientMsg?.body) {
        const decision = evaluateSectorRoutingRule({
          messageText: firstClientMsg.body,
          rules: sectorRules,
          lines,
          incomingLineId: assignedLine?.id,
        });
        if (decision.matched && decision.sectorName) {
          sectorName = decision.sectorName;
        }
      }
    }

    if (sectorName) {
      const key = normalizeSectorText(sectorName);
      if (!sectorBuckets.has(key)) {
        sectorBuckets.set(key, {
          sectorId: `sec-dyn-${key}`,
          sectorName,
          active: true,
          routedCount: 0,
          responseSamples: [],
          linkedWhatsappCount: assignedLine ? 1 : 0,
          linkedWhatsappLabels: assignedLine ? [assignedLine.label] : [],
          routingStrategy: 'manter_mesmo_whatsapp',
        });
      }
      const sb = sectorBuckets.get(key)!;
      sb.routedCount += 1;
      convSamples.forEach((s) => sb.responseSamples.push(s.responseSeconds));
    }
  });

  // Include standalone overflow assignments not already linked to a conversation
  overflowAssignments.forEach((a) => {
    if (a.conversationId && conversations.some((c) => c.id === a.conversationId)) return;
    const ts = new Date(a.transferredAtIso).getTime();
    if (Number.isFinite(ts) && ts < cutoffMs) return;
    if (selectedLineId && selectedLineId !== 'all' && a.targetLineId !== selectedLineId) {
      return;
    }

    const line = lines.find((l) => l.id === a.targetLineId);
    if (line && a.firstResponseSeconds) {
      lineStats.get(line.id)?.responseSamples.push(a.firstResponseSeconds);
      allResponseSamples.push(a.firstResponseSeconds);
      placeIntoBucket(Number.isFinite(ts) ? ts : nowMs, a.firstResponseSeconds);
    }

    const inferredSector =
      a.targetCategory === 'suporte_financeiro'
        ? 'Financeiro'
        : line && inferWhatsappLineCategory(line) === 'suporte_financeiro'
          ? 'Financeiro'
          : 'Atendimento';
    const key = normalizeSectorText(inferredSector);
    const sb = sectorBuckets.get(key);
    if (sb) {
      sb.routedCount += 1;
      if (a.firstResponseSeconds) {
        sb.responseSamples.push(a.firstResponseSeconds);
      }
    }
  });

  // Merge live server session metrics (receivedTodayCount / sentCount)
  const messagesByNumber: WhatsappNumberPerformanceRow[] = lines
    .filter((l) => !selectedLineId || selectedLineId === 'all' || l.id === selectedLineId)
    .map((line) => {
      const accountId = resolveLineSessionAccountId(line);
      const snap = sessionByAccountId.get(accountId);
      const stat = lineStats.get(line.id) || {
        received: 0,
        sent: 0,
        responseSamples: [],
        activeChats: 0,
      };

      const received = Math.max(stat.received, Number(snap?.receivedTodayCount) || 0);
      const sent = Math.max(stat.sent, Number(snap?.sentCount) || 0);
      const avgResponseSeconds =
        stat.responseSamples.length > 0
          ? Math.round(
              stat.responseSamples.reduce((acc, v) => acc + v, 0) /
                stat.responseSamples.length,
            )
          : 0;

      const connected =
        snap?.status === 'connected' || line.connectionStatus === 'connected';

      const shortLabel =
        line.label.length > 22 ? `${line.label.slice(0, 21)}…` : line.label;

      return {
        lineId: line.id,
        accountId,
        label: line.label,
        shortLabel,
        phoneNumber: snap?.phoneNumber || line.phoneNumber || 'Sem número',
        department: line.department || 'Geral',
        connected,
        active: line.active,
        received,
        sent,
        total: received + sent,
        avgResponseSeconds,
        activeChats: stat.activeChats,
      };
    });

  const totalReceived = messagesByNumber.reduce((acc, r) => acc + r.received, 0);
  const totalSent = messagesByNumber.reduce((acc, r) => acc + r.sent, 0);
  const totalMessages = totalReceived + totalSent;

  const avgResponseSeconds =
    allResponseSamples.length > 0
      ? Math.round(
          allResponseSamples.reduce((acc, v) => acc + v, 0) / allResponseSamples.length,
        )
      : 0;

  const withinSlaCount = allResponseSamples.filter((s) => s <= slaTargetSeconds).length;
  const slaCompliancePercent =
    allResponseSamples.length > 0
      ? Math.round((withinSlaCount / allResponseSamples.length) * 100)
      : 100;

  const slaTargetMinutes = Number((slaTargetSeconds / 60).toFixed(1));
  const responseTimeTrend: WhatsappResponseTrendPoint[] = sortedBucketKeys.map((key) => {
    const b = dayBuckets.get(key)!;
    const avgSec =
      b.responseSamples.length > 0
        ? Math.round(
            b.responseSamples.reduce((acc, v) => acc + v, 0) / b.responseSamples.length,
          )
        : 0;
    return {
      dateKey: key,
      dateLabel: b.dateLabel,
      avgResponseSeconds: avgSec,
      avgResponseMinutes: Number((avgSec / 60).toFixed(2)),
      messagesCount: b.messagesCount,
      slaTargetMinutes,
    };
  });

  const totalRoutedAttendances = Array.from(sectorBuckets.values()).reduce(
    (acc, s) => acc + s.routedCount,
    0,
  );

  const attendancesBySector: SectorAttendanceVolumeRow[] = Array.from(
    sectorBuckets.values(),
  )
    .map((s) => ({
      sectorId: s.sectorId,
      sectorName: s.sectorName,
      active: s.active,
      routedCount: s.routedCount,
      sharePercent:
        totalRoutedAttendances > 0
          ? Math.round((s.routedCount / totalRoutedAttendances) * 100)
          : 0,
      avgResponseSeconds:
        s.responseSamples.length > 0
          ? Math.round(
              s.responseSamples.reduce((acc, v) => acc + v, 0) /
                s.responseSamples.length,
            )
          : 0,
      linkedWhatsappCount: s.linkedWhatsappCount,
      linkedWhatsappLabels: s.linkedWhatsappLabels,
      routingStrategy: s.routingStrategy,
    }))
    .sort((a, b) => b.routedCount - a.routedCount || a.sectorName.localeCompare(b.sectorName));

  return {
    period,
    slaTargetSeconds,
    summary: {
      totalMessages,
      totalReceived,
      totalSent,
      avgResponseSeconds,
      slaCompliancePercent,
      totalRoutedAttendances,
      connectedNumbersCount: messagesByNumber.filter((r) => r.connected).length,
      totalNumbersCount: messagesByNumber.length,
      activeSectorsCount: sectorRules.filter((r) => r.active).length,
    },
    messagesByNumber,
    responseTimeTrend,
    attendancesBySector,
  };
}
