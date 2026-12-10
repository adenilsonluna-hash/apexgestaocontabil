import type {
  CrmAttendantPresence,
  CrmConversation,
  CrmOverflowAssignment,
  CrmWhatsappLine,
  CrmWhatsappLineCategory,
  CrmWhatsappOverflowRule,
} from '../types/crmApex';
import {
  formatWhatsappPhoneDisplay,
  inferWhatsappLineCategory,
  WHATSAPP_LINE_CATEGORY_LABELS,
} from './crmWhatsappMulti';
import { isAssignmentSlaBreached } from './crmWhatsappOverflow';

export interface AttendancePerformanceRow {
  lineId: string;
  lineLabel: string;
  phoneDisplay: string;
  category: CrmWhatsappLineCategory;
  categoryLabel: string;
  attendantName: string;
  attendantStatus: CrmAttendantPresence;
  overflowCount: number;
  resolvedCount: number;
  activeCount: number;
  waitingCount: number;
  resolutionRatePct: number;
  avgResponseSeconds: number;
  avgResponseLabel: string;
  slaBreachedCount: number;
  slaCompliancePct: number;
}

export interface AttendanceChartPoint {
  name: string;
  fullName: string;
  category: CrmWhatsappLineCategory;
  transbordadas: number;
  resolvidas: number;
  tempoMedioMin: number;
  taxaResolucaoPct: number;
}

export interface AttendancePerformanceReport {
  totalOverflowVolume: number;
  activeVolume: number;
  waitingVolume: number;
  resolvedVolume: number;
  avgResponseSeconds: number;
  avgResponseLabel: string;
  overallResolutionRatePct: number;
  slaBreachedCount: number;
  slaComplianceRatePct: number;
  rows: AttendancePerformanceRow[];
  chartData: AttendanceChartPoint[];
}

export function formatResponseDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  if (safe === 0) return '—';
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (mins < 60) {
    return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function deriveResponseSecondsFromConversation(
  conversation: CrmConversation | undefined,
): number | null {
  if (!conversation || !Array.isArray(conversation.messages) || conversation.messages.length < 2) {
    return null;
  }
  const sorted = [...conversation.messages].sort(
    (a, b) => Date.parse(a.createdAtIso) - Date.parse(b.createdAtIso),
  );
  const diffs: number[] = [];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    if (sorted[i].sender === 'cliente') {
      const reply = sorted
        .slice(i + 1)
        .find((m) => m.sender === 'humano' || m.sender === 'ia');
      if (reply) {
        const diffSec = Math.round(
          (Date.parse(reply.createdAtIso) - Date.parse(sorted[i].createdAtIso)) / 1000,
        );
        if (Number.isFinite(diffSec) && diffSec > 0 && diffSec <= 14400) {
          diffs.push(diffSec);
        }
      }
    }
  }
  if (diffs.length === 0) return null;
  return Math.round(diffs.reduce((acc, v) => acc + v, 0) / diffs.length);
}

function computeAssignmentResponseSeconds(
  assignment: CrmOverflowAssignment,
  conversations: CrmConversation[],
  nowMs: number,
): number {
  if (
    typeof assignment.firstResponseSeconds === 'number' &&
    assignment.firstResponseSeconds > 0
  ) {
    return Math.round(assignment.firstResponseSeconds);
  }
  if (assignment.conversationId) {
    const conv = conversations.find((c) => c.id === assignment.conversationId);
    const derived = deriveResponseSecondsFromConversation(conv);
    if (derived !== null) return derived;
  }
  const startTs = Date.parse(assignment.transferredAtIso);
  const endTs =
    assignment.status === 'aguardando'
      ? nowMs
      : Date.parse(assignment.updatedAtIso || assignment.transferredAtIso);
  if (!Number.isNaN(startTs) && !Number.isNaN(endTs) && endTs > startTs) {
    return Math.min(3600, Math.max(15, Math.round((endTs - startTs) / 1000)));
  }
  return 0;
}

export function computeAttendancePerformanceReport(params: {
  lines: CrmWhatsappLine[];
  assignments: CrmOverflowAssignment[];
  conversations?: CrmConversation[];
  rules?: CrmWhatsappOverflowRule[];
  categoryFilter?: 'all' | CrmWhatsappLineCategory;
  nowMs?: number;
}): AttendancePerformanceReport {
  const nowMs = params.nowMs ?? Date.now();
  const conversations = params.conversations || [];
  const rules = params.rules || [];
  const categoryFilter = params.categoryFilter || 'all';

  const filteredLines =
    categoryFilter === 'all'
      ? params.lines
      : params.lines.filter((l) => inferWhatsappLineCategory(l) === categoryFilter);

  const filteredAssignments =
    categoryFilter === 'all'
      ? params.assignments
      : params.assignments.filter((a) => a.targetCategory === categoryFilter);

  const rows: AttendancePerformanceRow[] = filteredLines.map((line) => {
    const category = inferWhatsappLineCategory(line);
    const lineAssignments = filteredAssignments.filter((a) => a.targetLineId === line.id);

    const overflowCount = lineAssignments.length;
    const resolvedCount = lineAssignments.filter((a) => a.status === 'resolvida').length;
    const activeCount = lineAssignments.filter((a) => a.status === 'em_atendimento').length;
    const waitingCount = lineAssignments.filter((a) => a.status === 'aguardando').length;

    const responseSamples = lineAssignments
      .map((a) => computeAssignmentResponseSeconds(a, conversations, nowMs))
      .filter((s) => s > 0);

    const avgResponseSeconds =
      responseSamples.length > 0
        ? Math.round(
            responseSamples.reduce((acc, s) => acc + s, 0) / responseSamples.length,
          )
        : 0;

    const resolutionRatePct =
      overflowCount > 0 ? Math.round((resolvedCount / overflowCount) * 100) : 0;

    const slaBreachedCount = lineAssignments.filter((a) =>
      isAssignmentSlaBreached(a, rules, nowMs),
    ).length;

    const slaCompliancePct =
      overflowCount > 0
        ? Math.round(((overflowCount - slaBreachedCount) / overflowCount) * 100)
        : 100;

    return {
      lineId: line.id,
      lineLabel: line.label,
      phoneDisplay: formatWhatsappPhoneDisplay(line.phoneNumber) || line.phoneNumber || 'Sem número',
      category,
      categoryLabel: WHATSAPP_LINE_CATEGORY_LABELS[category].label,
      attendantName: line.attendantName || line.label,
      attendantStatus: line.attendantStatus || 'disponivel',
      overflowCount,
      resolvedCount,
      activeCount,
      waitingCount,
      resolutionRatePct,
      avgResponseSeconds,
      avgResponseLabel: formatResponseDuration(avgResponseSeconds),
      slaBreachedCount,
      slaCompliancePct,
    };
  });

  // Sort by overflow volume descending, then resolution rate descending
  rows.sort(
    (a, b) =>
      b.overflowCount - a.overflowCount || b.resolutionRatePct - a.resolutionRatePct,
  );

  const totalOverflowVolume = filteredAssignments.length;
  const activeVolume = filteredAssignments.filter((a) => a.status === 'em_atendimento').length;
  const waitingVolume = filteredAssignments.filter((a) => a.status === 'aguardando').length;
  const resolvedVolume = filteredAssignments.filter((a) => a.status === 'resolvida').length;

  const allResponseSamples = filteredAssignments
    .map((a) => computeAssignmentResponseSeconds(a, conversations, nowMs))
    .filter((s) => s > 0);

  const avgResponseSeconds =
    allResponseSamples.length > 0
      ? Math.round(
          allResponseSamples.reduce((acc, s) => acc + s, 0) / allResponseSamples.length,
        )
      : 0;

  const overallResolutionRatePct =
    totalOverflowVolume > 0
      ? Math.round((resolvedVolume / totalOverflowVolume) * 100)
      : 0;

  const slaBreachedCount = filteredAssignments.filter((a) =>
    isAssignmentSlaBreached(a, rules, nowMs),
  ).length;

  const slaComplianceRatePct =
    totalOverflowVolume > 0
      ? Math.round(((totalOverflowVolume - slaBreachedCount) / totalOverflowVolume) * 100)
      : 100;

  const chartData: AttendanceChartPoint[] = rows.map((row) => {
    const firstWord = row.attendantName.split(/\s+/)[0] || row.lineLabel;
    const shortName =
      firstWord.length > 14 ? `${firstWord.slice(0, 12)}…` : firstWord;
    return {
      name: shortName,
      fullName: `${row.attendantName} (${row.lineLabel})`,
      category: row.category,
      transbordadas: row.overflowCount,
      resolvidas: row.resolvedCount,
      tempoMedioMin: Number((row.avgResponseSeconds / 60).toFixed(1)),
      taxaResolucaoPct: row.resolutionRatePct,
    };
  });

  return {
    totalOverflowVolume,
    activeVolume,
    waitingVolume,
    resolvedVolume,
    avgResponseSeconds,
    avgResponseLabel: formatResponseDuration(avgResponseSeconds),
    overallResolutionRatePct,
    slaBreachedCount,
    slaComplianceRatePct,
    rows,
    chartData,
  };
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[;"\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildAttendanceReportCsv(report: AttendancePerformanceReport): string {
  const header = [
    'Atendente',
    'WhatsApp',
    'Número',
    'Categoria',
    'Transbordadas',
    'Em Atendimento',
    'Aguardando',
    'Resolvidas',
    'Taxa de Resolução (%)',
    'Tempo Médio de Resposta',
    'SLA Cumprido (%)',
  ].join(';');

  const lines = report.rows.map((r) =>
    [
      r.attendantName,
      r.lineLabel,
      r.phoneDisplay,
      r.categoryLabel,
      r.overflowCount,
      r.activeCount,
      r.waitingCount,
      r.resolvedCount,
      `${r.resolutionRatePct}%`,
      r.avgResponseLabel,
      `${r.slaCompliancePct}%`,
    ]
      .map(escapeCsvCell)
      .join(';'),
  );

  return `\uFEFF${[header, ...lines].join('\r\n')}`;
}
