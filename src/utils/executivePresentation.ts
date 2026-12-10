import { AppState, Client, DocumentItem } from '../types/apex';
import { DashboardOverview } from './dashboardMetrics';
import {
  buildClientPortalSnapshot,
  daysBetween,
  getClientInfo,
  getDocCategory,
  getDueSoonSummary,
  getEntryRemainingAmount,
} from './finance';
import { buildRecurringTaskAlerts } from './recurringTasks';
import { buildDashboardTaxAlerts, DEFAULT_TAX_TOLERANCE_DAYS } from './taxReminders';

const SHORT_MONTHS_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export interface CalendarDateParts {
  day: string;
  month: string;
}

export function formatCalendarDateParts(isoDate?: string | null): CalendarDateParts {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) {
    return { day: '--', month: '---' };
  }
  const monthNum = Number(isoDate.slice(5, 7));
  const day = isoDate.slice(8, 10);
  const month = SHORT_MONTHS_PT[monthNum - 1] || isoDate.slice(5, 7);
  return { day, month };
}

export interface ExecutiveMarginMetrics {
  netMarginPct: number;
  collectionRatePct: number;
  onTimeSharePct: number;
  overdueSharePct: number;
  ringScorePct: number;
  ringLabel: string;
}

/**
 * Computes executive margin and portfolio ring indicators strictly from real dashboard metrics.
 */
export function computeExecutiveMarginMetrics(
  overview: Pick<
    DashboardOverview,
    | 'monthHighlights'
    | 'recPct'
    | 'complianceRate'
    | 'activeClientsCount'
    | 'onTimeClientsCount'
    | 'overdueClientsCount'
  >,
): ExecutiveMarginMetrics {
  const entradas = Math.max(0, Number(overview.monthHighlights.entradasAtual || 0));
  const saldo = Number(overview.monthHighlights.saldoAtual || 0);

  let netMarginPct = 0;
  if (entradas > 0) {
    netMarginPct = Math.max(0, Math.min(100, Math.round((saldo / entradas) * 100)));
  } else if (overview.recPct > 0) {
    netMarginPct = Math.max(0, Math.min(100, Math.round(overview.recPct)));
  }

  const collectionRatePct = Math.max(0, Math.min(100, Math.round(overview.recPct || 0)));
  const totalClients = Math.max(0, overview.activeClientsCount || 0);
  const onTimeSharePct =
    totalClients > 0
      ? Math.max(0, Math.min(100, Math.round((overview.onTimeClientsCount / totalClients) * 100)))
      : 100;
  const overdueSharePct = Math.max(0, 100 - onTimeSharePct);

  const hasRealizedRevenue = entradas > 0;
  const ringScorePct = hasRealizedRevenue ? netMarginPct : collectionRatePct;
  const ringLabel = hasRealizedRevenue ? 'Margem Líquida' : 'Taxa de Recebimento';

  return {
    netMarginPct,
    collectionRatePct,
    onTimeSharePct,
    overdueSharePct,
    ringScorePct,
    ringLabel,
  };
}

export type AgendaUrgency = 'danger' | 'warning' | 'info';

export interface ExecutiveAgendaItem {
  id: string;
  dueDateIso: string;
  day: string;
  month: string;
  title: string;
  subtitle: string;
  countdownLabel: string;
  urgency: AgendaUrgency;
  target: 'impostos' | 'rotinas' | 'pagar' | 'receber';
}

function describeDaysCountdown(daysRemaining: number): {
  label: string;
  urgency: AgendaUrgency;
} {
  if (daysRemaining < 0) {
    const abs = Math.abs(daysRemaining);
    return {
      label: abs === 1 ? 'Atrasado 1 dia' : `Atrasado ${abs} dias`,
      urgency: 'danger',
    };
  }
  if (daysRemaining === 0) {
    return { label: 'Vence hoje', urgency: 'danger' };
  }
  if (daysRemaining === 1) {
    return { label: 'Vence amanhã', urgency: 'danger' };
  }
  if (daysRemaining <= 3) {
    return { label: `Vence em ${daysRemaining} dias`, urgency: 'danger' };
  }
  if (daysRemaining <= 7) {
    return { label: `Em ${daysRemaining} dias`, urgency: 'warning' };
  }
  return { label: `Em ${daysRemaining} dias`, urgency: 'info' };
}

/**
 * Builds a unified, sorted calendar-tile obligations list from real tax alerts,
 * recurring tasks, and upcoming payables/receivables.
 */
export function buildUpcomingCalendarAgenda(
  state: AppState,
  today: string,
  limit = 5,
): ExecutiveAgendaItem[] {
  const items: ExecutiveAgendaItem[] = [];

  const taxSummary = buildDashboardTaxAlerts(
    state.config.taxDefaults,
    state.taxReminders || [],
    state.c,
    state.d || [],
    today,
    state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
  );

  for (const alert of taxSummary.alerts) {
    const { day, month } = formatCalendarDateParts(alert.dueDateIso);
    const cd = describeDaysCountdown(alert.daysRemaining);
    const subtitle =
      alert.source === 'client' && alert.clientName
        ? alert.clientName
        : alert.pendingClients.length > 0
          ? `${alert.pendingClients.length} empresa(s) pendente(s)`
          : 'Obrigação fiscal';
    items.push({
      id: `tax-${alert.id}`,
      dueDateIso: alert.dueDateIso,
      day,
      month,
      title: alert.codigo,
      subtitle,
      countdownLabel: cd.label,
      urgency: cd.urgency,
      target: 'impostos',
    });
  }

  const recurringAlerts = buildRecurringTaskAlerts(state.recurringTasks || [], state.c, today);
  for (const rec of recurringAlerts) {
    const dueIso = rec.evaluation.dueDate;
    const { day, month } = formatCalendarDateParts(dueIso);
    const diff = dueIso ? daysBetween(today, dueIso) : 0;
    const cd = describeDaysCountdown(diff);
    items.push({
      id: `rec-${rec.task.id}`,
      dueDateIso: dueIso || today,
      day,
      month,
      title: rec.task.titulo,
      subtitle: rec.clientName,
      countdownLabel: cd.label,
      urgency: cd.urgency,
      target: 'rotinas',
    });
  }

  const dueSoon = getDueSoonSummary(
    state.l,
    today,
    state.config.receivableAlertDays ?? 7,
    state.config.payableAlertDays ?? 7,
  );
  for (const d of dueSoon.items) {
    const { day, month } = formatCalendarDateParts(d.entry.venc);
    const cd = describeDaysCountdown(d.daysRemaining);
    const clientObj = d.entry.cli ? state.c.find((c) => c.id === d.entry.cli) : null;
    items.push({
      id: `fin-${d.entry.id}`,
      dueDateIso: d.entry.venc,
      day,
      month,
      title: d.entry.desc,
      subtitle:
        d.entry.tipo === 'p'
          ? d.entry.forn || 'Conta a pagar do escritório'
          : clientObj?.nome || 'Recebimento de cliente',
      countdownLabel: cd.label,
      urgency: cd.urgency,
      target: d.entry.tipo === 'p' ? 'pagar' : 'receber',
    });
  }

  // Fallback to nearest open entries if alert windows are empty so the calendar agenda remains helpful
  if (items.length < limit) {
    const seenIds = new Set(items.map((i) => i.id));
    const upcomingOpen = state.l
      .filter((l) => getEntryRemainingAmount(l) > 0)
      .sort((a, b) => a.venc.localeCompare(b.venc));

    for (const l of upcomingOpen) {
      const id = `fin-${l.id}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const { day, month } = formatCalendarDateParts(l.venc);
      const diff = daysBetween(today, l.venc);
      const cd = describeDaysCountdown(diff);
      const clientObj = l.cli ? state.c.find((c) => c.id === l.cli) : null;
      items.push({
        id,
        dueDateIso: l.venc,
        day,
        month,
        title: l.desc,
        subtitle:
          l.tipo === 'p'
            ? l.forn || 'Obrigação financeira'
            : clientObj?.nome || 'Honorário / Recebível',
        countdownLabel: cd.label,
        urgency: cd.urgency,
        target: l.tipo === 'p' ? 'pagar' : 'receber',
      });
      if (items.length >= limit) break;
    }
  }

  return items.sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso)).slice(0, limit);
}

export interface ClientPortalUpcomingItem {
  id: string;
  dueDateIso: string;
  day: string;
  month: string;
  title: string;
  subtitle: string;
  amount?: number;
  countdownLabel: string;
  urgency: AgendaUrgency;
  kind: 'guia' | 'parcela';
}

export interface ClientPortalSummaryMetrics {
  pendingGuidesCount: number;
  overdueGuidesCount: number;
  paidGuidesCount: number;
  totalDocsCount: number;
  totalReceiptsCount: number;
  clientUploadsCount: number;
  dossierCompletionPct: number;
  deliveredDocTypesCount: number;
  totalCoreDocTypesCount: number;
  upcomingItems: ClientPortalUpcomingItem[];
}

/**
 * Pure executive summary for the Client Portal view using live client data.
 */
export function buildClientPortalSummaryMetrics(
  client: Client,
  state: AppState,
  today: string,
): ClientPortalSummaryMetrics {
  const cInfo = getClientInfo(client, state.l, today);
  const snapshot = buildClientPortalSnapshot(client, cInfo.permissions, state, today);

  const guides = snapshot.documents.filter((d) => getDocCategory(d) === 'guia');
  const docs = snapshot.documents.filter((d) => getDocCategory(d) === 'doc');
  const receipts = snapshot.documents.filter((d) => getDocCategory(d) === 'recibo');
  const clientUploads = (state.clientUploads || []).filter((u) => u.cli === client.id);

  const pendingGuides = guides.filter((g) => g.gst !== 'g');
  const overdueGuides = pendingGuides.filter((g) => Boolean(g.venc && g.venc < today));
  const paidGuides = guides.filter((g) => g.gst === 'g');

  const coreDocTypes = snapshot.docTypes.filter((t) => t.id !== 'outros');
  const deliveredTypeIds = new Set(docs.map((d) => d.tp).filter(Boolean));
  const deliveredDocTypesCount = coreDocTypes.filter((t) => deliveredTypeIds.has(t.id)).length;
  const totalCoreDocTypesCount = coreDocTypes.length;
  const dossierCompletionPct =
    totalCoreDocTypesCount > 0
      ? Math.round((deliveredDocTypesCount / totalCoreDocTypesCount) * 100)
      : docs.length > 0
        ? 100
        : 0;

  const upcoming: ClientPortalUpcomingItem[] = [];

  if (snapshot.perm.gui) {
    for (const g of pendingGuides) {
      if (!g.venc) continue;
      const { day, month } = formatCalendarDateParts(g.venc);
      const diff = daysBetween(today, g.venc);
      const cd = describeDaysCountdown(diff);
      const typeName = state.tp.find((t) => t.id === g.tp)?.nome || 'Guia de pagamento';
      upcoming.push({
        id: `guia-${g.id}`,
        dueDateIso: g.venc,
        day,
        month,
        title: typeName,
        subtitle: g.desc || g.nome,
        amount: g.valor,
        countdownLabel: cd.label,
        urgency: cd.urgency,
        kind: 'guia',
      });
    }
  }

  if (snapshot.perm.parc) {
    for (let i = 0; i < snapshot.installments.length; i++) {
      const inst = snapshot.installments[i];
      if (inst.pago || inst.remainingAmount <= 0) continue;
      const { day, month } = formatCalendarDateParts(inst.venc);
      const diff = daysBetween(today, inst.venc);
      const cd = describeDaysCountdown(diff);
      upcoming.push({
        id: `parc-${inst.venc}-${i}`,
        dueDateIso: inst.venc,
        day,
        month,
        title: inst.desc,
        subtitle: 'Honorários / Parcela',
        amount: inst.remainingAmount,
        countdownLabel: cd.label,
        urgency: cd.urgency,
        kind: 'parcela',
      });
    }
  }

  return {
    pendingGuidesCount: pendingGuides.length,
    overdueGuidesCount: overdueGuides.length,
    paidGuidesCount: paidGuides.length,
    totalDocsCount: docs.length,
    totalReceiptsCount: receipts.length,
    clientUploadsCount: clientUploads.length,
    dossierCompletionPct,
    deliveredDocTypesCount,
    totalCoreDocTypesCount,
    upcomingItems: upcoming
      .sort((a, b) => a.dueDateIso.localeCompare(b.dueDateIso))
      .slice(0, 5),
  };
}

export function getInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'AP';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function countDocumentsByKind(docs: DocumentItem[]): {
  guides: number;
  docs: number;
  receipts: number;
} {
  let guides = 0;
  let companyDocs = 0;
  let receipts = 0;
  for (const d of docs) {
    const cat = getDocCategory(d);
    if (cat === 'guia') guides += 1;
    else if (cat === 'recibo') receipts += 1;
    else companyDocs += 1;
  }
  return { guides, docs: companyDocs, receipts };
}
