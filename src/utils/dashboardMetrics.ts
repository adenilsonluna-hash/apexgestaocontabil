import { AppState, AuditLogItem, Client, LedgerEntry, TaxRegime } from '../types/apex';
import {
  buildDashboardMonthHighlights,
  clampPayableAlertDays,
  clampReceivableAlertDays,
  DashboardMonthHighlights,
  daysBetween,
  getClientInfo,
  getDueSoonSummary,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  getExpiringContractsSummary,
  roundCurrency,
  sumValues,
} from './finance';
import { getHrDashboardStats } from './hr';
import { buildRecurringTaskAlerts } from './recurringTasks';
import { TAX_REGIME_SHORT_LABELS } from './regimeObligations';
import { findSelfOfficeClient, isSelfOfficeClient } from './selfOfficeClient';
import { getIntercompanyEntries } from './intercompany';
import { filterScopedDashboardLedgerEntries, isLedgerEntryOwnedByOffice } from './companyScope';
import { buildDashboardTaxAlerts, DEFAULT_TAX_TOLERANCE_DAYS } from './taxReminders';

export interface RegimeShareItem {
  regime: TaxRegime;
  label: string;
  count: number;
  pct: number;
}

export interface SelfOfficeSummary {
  client: Client | null;
  journalCount: number;
  bookkeepingCount: number;
  bookkeepingNetMonth: number;
  fiscalCount: number;
  docsCount: number;
  employeesCount: number;
  taxRemindersCount: number;
}

export interface DashboardOverview {
  currentMonth: string;
  monthHighlights: DashboardMonthHighlights;
  openRec: LedgerEntry[];
  openPay: LedgerEntry[];
  overdueRec: LedgerEntry[];
  overduePay: LedgerEntry[];
  openRecTotal: number;
  openPayTotal: number;
  overdueRecTotal: number;
  overduePayTotal: number;
  netOpenBalance: number;
  mrrTotal: number;
  receivedMonth: number;
  expectedRecMonth: number;
  paidMonth: number;
  expectedPayMonth: number;
  recPct: number;
  payPct: number;
  monthResult: number;
  intercompanyOpenTotal: number;
  intercompanyPaidMonth: number;
  activeClientsCount: number;
  totalClientsCount: number;
  onTimeClientsCount: number;
  overdueClientsCount: number;
  complianceRate: number;
  topOverdue: Array<{
    clientId: string;
    amount: number;
    count: number;
    maxDays: number;
  }>;
  regimeBreakdown: RegimeShareItem[];
  journalEntriesCount: number;
  bookkeepingCount: number;
  fiscalInvoicesCount: number;
  fiscalTotalVolume: number;
  pendingGuidesCount: number;
  pendingDocRequestsCount: number;
  pendingPortalReqsCount: number;
  expiringContractsCount: number;
  activeEmployeesCount: number;
  monthlyPayroll: number;
  openHrRequestsCount: number;
  openSupportTicketsCount: number;
  taxAlertsCount: number;
  recurringTasksCount: number;
  dueSoonCount: number;
  dueSoonPayablesCount: number;
  dueSoonPayablesTotal: number;
  dueSoonReceivablesCount: number;
  dueSoonReceivablesTotal: number;
  payableAlertDays: number;
  receivableAlertDays: number;
  totalAlertsCount: number;
  selfOffice: SelfOfficeSummary;
  upcomingReceivables: LedgerEntry[];
  upcomingPayables: LedgerEntry[];
  recentAudit: AuditLogItem[];
}

export type FinancialAlertStatusLevel = 'em_dia' | 'atencao' | 'critico';

export interface FinancialAlertChannelSummary {
  alertDays: number;
  dueSoonCount: number;
  dueSoonTotal: number;
  openCount: number;
  openTotal: number;
  overdueCount: number;
  overdueTotal: number;
  alertSharePct: number;
}

export interface FinancialAlertsVisualSummary {
  level: FinancialAlertStatusLevel;
  statusLabel: string;
  headline: string;
  totalDueSoonCount: number;
  totalDueSoonAmount: number;
  totalOverdueCount: number;
  totalOverdueAmount: number;
  payableVolumeSharePct: number;
  receivableVolumeSharePct: number;
  payable: FinancialAlertChannelSummary;
  receivable: FinancialAlertChannelSummary;
}

const REGIME_ORDER: TaxRegime[] = [
  'simples_nacional',
  'lucro_presumido',
  'lucro_real',
  'mei',
];

export const buildDashboardOverview = (state: AppState, today: string): DashboardOverview => {
  const currentMonth = today.slice(0, 7);
  const sumRemaining = (entries: LedgerEntry[]) =>
    sumValues(entries.map((l) => ({ valor: getEntryRemainingAmount(l) })));

  const consolidatedEntries = filterScopedDashboardLedgerEntries(state, null, {
    includeIntercompany: false,
  });
  const intercompanyReceivables = getIntercompanyEntries(state.l, state.c, 'r');
  const intercompanyOpenTotal = sumRemaining(
    intercompanyReceivables.filter((l) => getEntryRemainingAmount(l) > 0),
  );
  const intercompanyPaidMonth = sumValues(
    intercompanyReceivables.flatMap((l) =>
      getEntryRealizedEntries(l).filter((b) => b.data.startsWith(currentMonth)),
    ),
  );

  const openEntries = consolidatedEntries.filter((l) => getEntryRemainingAmount(l) > 0);
  const openRec = openEntries.filter((l) => l.tipo === 'r');
  const openPay = openEntries.filter((l) => l.tipo === 'p');
  const overdueRec = openRec.filter((l) => l.venc < today);
  const overduePay = openPay.filter((l) => l.venc < today);

  const monthEntries = consolidatedEntries.filter((l) => l.venc.startsWith(currentMonth));
  const monthRec = monthEntries.filter((l) => l.tipo === 'r');
  const monthPay = monthEntries.filter((l) => l.tipo === 'p');

  const receivedMonth = sumValues(
    consolidatedEntries
      .filter((l) => l.tipo === 'r')
      .flatMap((l) => getEntryRealizedEntries(l).filter((b) => b.data.startsWith(currentMonth))),
  );
  const expectedRecMonth = sumValues(monthRec);
  const paidMonth = sumValues(
    consolidatedEntries
      .filter((l) => l.tipo === 'p')
      .flatMap((l) => getEntryRealizedEntries(l).filter((b) => b.data.startsWith(currentMonth))),
  );
  const expectedPayMonth = sumValues(monthPay);
  const recPct = expectedRecMonth
    ? Math.min(100, Math.round((receivedMonth / expectedRecMonth) * 100))
    : 0;
  const payPct = expectedPayMonth
    ? Math.min(100, Math.round((paidMonth / expectedPayMonth) * 100))
    : 0;

  const openRecTotal = sumRemaining(openRec);
  const openPayTotal = sumRemaining(openPay);
  const overdueRecTotal = sumRemaining(overdueRec);
  const overduePayTotal = sumRemaining(overduePay);
  const netOpenBalance = roundCurrency(openRecTotal - openPayTotal);
  const clientsById = new Map(state.c.map((c) => [c.id, c]));
  const mrrTotal = sumValues(
    state.m.filter((m) => {
      const owner = clientsById.get(m.cli);
      return !(owner && isSelfOfficeClient(owner));
    }),
  );
  const monthResult = roundCurrency(receivedMonth - paidMonth);

  const overdueMap: Record<string, { amount: number; count: number; maxDays: number }> = {};
  overdueRec.forEach((l) => {
    const key = l.cli || '-';
    if (!overdueMap[key]) {
      overdueMap[key] = { amount: 0, count: 0, maxDays: 0 };
    }
    overdueMap[key].amount = roundCurrency(overdueMap[key].amount + getEntryRemainingAmount(l));
    overdueMap[key].count += 1;
    overdueMap[key].maxDays = Math.max(overdueMap[key].maxDays, daysBetween(l.venc, today));
  });
  const topOverdue = Object.entries(overdueMap)
    .map(([clientId, info]) => ({ clientId, ...info }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  const officeOnlyReceivables = (state.l || []).filter(
    (entry) => entry.tipo === 'r' && isLedgerEntryOwnedByOffice(entry, state.c),
  );
  const clientInfos = state.c.map((c) => ({
    client: c,
    info: getClientInfo(c, officeOnlyReceivables, today),
  }));
  const activeClients = clientInfos.filter((x) => x.info.ativo);
  const overdueClientsCount = activeClients.filter((x) => x.info.sit === 'atraso').length;
  const onTimeClientsCount = activeClients.length - overdueClientsCount;
  const complianceRate = activeClients.length
    ? Math.round((onTimeClientsCount / activeClients.length) * 100)
    : 100;

  const regimeCounts: Record<TaxRegime, number> = {
    simples_nacional: 0,
    lucro_presumido: 0,
    lucro_real: 0,
    mei: 0,
  };
  activeClients.forEach(({ client }) => {
    const r = client.regime || 'simples_nacional';
    regimeCounts[r] = (regimeCounts[r] || 0) + 1;
  });
  const regimeBreakdown: RegimeShareItem[] = REGIME_ORDER.map((regime) => ({
    regime,
    label: TAX_REGIME_SHORT_LABELS[regime],
    count: regimeCounts[regime],
    pct: activeClients.length ? Math.round((regimeCounts[regime] / activeClients.length) * 100) : 0,
  }));

  const journalEntries = state.journalEntries || [];
  const bookkeepingEntries = state.bookkeepingEntries || [];
  const fiscalInvoices = state.fiscalInvoices || [];
  const fiscalTotalVolume = roundCurrency(
    fiscalInvoices.reduce((acc, inv) => acc + Number(inv.valorTotal || 0), 0),
  );

  const expiringContracts30 = getExpiringContractsSummary(state.m, state.l, today, 30);
  const hrStats = getHrDashboardStats(state.hrEmployees || [], state.hrRequests || []);
  const pendingPortalReqsCount = state.portalRequests.filter((r) => r.status === 'pendente').length;
  const pendingGuidesCount = (state.d || []).filter((d) => d.cat === 'guia' && d.gst !== 'g').length;
  const pendingDocRequestsCount = (state.docRequests || []).filter(
    (r) => r.status === 'pendente',
  ).length;
  const openSupportTicketsCount = (state.supportTickets || []).filter(
    (t) => t.status === 'aberto' || t.status === 'em_atendimento',
  ).length;

  const monthlyPayroll = roundCurrency(
    (state.hrEmployees || [])
      .filter((e) => e.status === 'ativo')
      .reduce((acc, e) => acc + Number(e.salario || 0), 0),
  );

  const taxAlertsSummary = buildDashboardTaxAlerts(
    state.config.taxDefaults,
    state.taxReminders || [],
    state.c,
    state.d || [],
    today,
    state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
  );
  const recurringAlerts = buildRecurringTaskAlerts(state.recurringTasks || [], state.c, today);
  const payableAlertDays = clampPayableAlertDays(state.config.payableAlertDays);
  const receivableAlertDays = clampReceivableAlertDays(state.config.receivableAlertDays);
  const dueSoonSummary = getDueSoonSummary(
    consolidatedEntries,
    today,
    receivableAlertDays,
    payableAlertDays,
  );

  const selfClient = findSelfOfficeClient(state.c) || null;
  const selfId = selfClient?.id;
  const selfBookkeeping = selfId ? bookkeepingEntries.filter((b) => b.cli === selfId) : [];
  const selfBookkeepingMonth = selfBookkeeping.filter((b) => b.data.startsWith(currentMonth));
  const selfBookkeepingNetMonth = roundCurrency(
    selfBookkeepingMonth.reduce(
      (acc, b) => acc + (b.tipo === 'entrada' ? Number(b.valor || 0) : -Number(b.valor || 0)),
      0,
    ),
  );

  const selfOffice: SelfOfficeSummary = {
    client: selfClient,
    journalCount: selfId ? journalEntries.filter((j) => j.cli === selfId).length : 0,
    bookkeepingCount: selfBookkeeping.length,
    bookkeepingNetMonth: selfBookkeepingNetMonth,
    fiscalCount: selfId ? fiscalInvoices.filter((f) => f.cli === selfId).length : 0,
    docsCount: selfId ? (state.d || []).filter((d) => d.cli === selfId).length : 0,
    employeesCount: selfId
      ? (state.hrEmployees || []).filter((e) => e.cli === selfId && e.status !== 'desligado').length
      : 0,
    taxRemindersCount: selfId
      ? (state.taxReminders || []).filter((t) => t.cli === selfId && t.ativo).length
      : 0,
  };

  const upcomingReceivables = [...openRec]
    .sort((a, b) => a.venc.localeCompare(b.venc))
    .slice(0, 5);
  const upcomingPayables = [...openPay]
    .sort((a, b) => a.venc.localeCompare(b.venc))
    .slice(0, 5);
  const recentAudit = [...(state.audit || [])]
    .sort((a, b) => b.t - a.t)
    .slice(0, 6);

  return {
    currentMonth,
    monthHighlights: buildDashboardMonthHighlights(consolidatedEntries, today),
    openRec,
    openPay,
    overdueRec,
    overduePay,
    openRecTotal,
    openPayTotal,
    overdueRecTotal,
    overduePayTotal,
    netOpenBalance,
    mrrTotal,
    receivedMonth,
    expectedRecMonth,
    paidMonth,
    expectedPayMonth,
    recPct,
    payPct,
    monthResult,
    intercompanyOpenTotal,
    intercompanyPaidMonth,
    activeClientsCount: activeClients.length,
    totalClientsCount: state.c.length,
    onTimeClientsCount,
    overdueClientsCount,
    complianceRate,
    topOverdue,
    regimeBreakdown,
    journalEntriesCount: journalEntries.length,
    bookkeepingCount: bookkeepingEntries.length,
    fiscalInvoicesCount: fiscalInvoices.length,
    fiscalTotalVolume,
    pendingGuidesCount,
    pendingDocRequestsCount,
    pendingPortalReqsCount,
    expiringContractsCount: expiringContracts30.items.length,
    activeEmployeesCount: hrStats.activeCount,
    monthlyPayroll,
    openHrRequestsCount: hrStats.openRequestsCount,
    openSupportTicketsCount,
    taxAlertsCount: taxAlertsSummary.totalAlerts,
    recurringTasksCount: recurringAlerts.length,
    dueSoonCount: dueSoonSummary.items.length,
    dueSoonPayablesCount: dueSoonSummary.payableCount,
    dueSoonPayablesTotal: dueSoonSummary.payableTotal,
    dueSoonReceivablesCount: dueSoonSummary.receivableCount,
    dueSoonReceivablesTotal: dueSoonSummary.receivableTotal,
    payableAlertDays,
    receivableAlertDays,
    totalAlertsCount:
      taxAlertsSummary.totalAlerts +
      recurringAlerts.length +
      dueSoonSummary.items.length +
      hrStats.openRequestsCount,
    selfOffice,
    upcomingReceivables,
    upcomingPayables,
    recentAudit,
  };
};

export const buildFinancialAlertsSummary = (
  overview: DashboardOverview,
): FinancialAlertsVisualSummary => {
  const payableOpenCount = overview.openPay.length;
  const receivableOpenCount = overview.openRec.length;
  const payableOverdueCount = overview.overduePay.length;
  const receivableOverdueCount = overview.overdueRec.length;

  const payableAlertSharePct =
    payableOpenCount > 0
      ? Math.min(100, Math.round((overview.dueSoonPayablesCount / payableOpenCount) * 100))
      : 0;
  const receivableAlertSharePct =
    receivableOpenCount > 0
      ? Math.min(100, Math.round((overview.dueSoonReceivablesCount / receivableOpenCount) * 100))
      : 0;

  const totalDueSoonCount = overview.dueSoonCount;
  const totalDueSoonAmount = roundCurrency(
    overview.dueSoonPayablesTotal + overview.dueSoonReceivablesTotal,
  );
  const totalOverdueCount = payableOverdueCount + receivableOverdueCount;
  const totalOverdueAmount = roundCurrency(overview.overduePayTotal + overview.overdueRecTotal);

  let payableVolumeSharePct = 0;
  let receivableVolumeSharePct = 0;
  if (totalDueSoonAmount > 0) {
    payableVolumeSharePct = Math.round((overview.dueSoonPayablesTotal / totalDueSoonAmount) * 100);
    receivableVolumeSharePct = Math.max(0, 100 - payableVolumeSharePct);
  } else if (totalDueSoonCount > 0) {
    payableVolumeSharePct = Math.round((overview.dueSoonPayablesCount / totalDueSoonCount) * 100);
    receivableVolumeSharePct = Math.max(0, 100 - payableVolumeSharePct);
  }

  const level: FinancialAlertStatusLevel =
    totalOverdueCount > 0 ? 'critico' : totalDueSoonCount > 0 ? 'atencao' : 'em_dia';

  const statusLabel =
    level === 'critico'
      ? 'Atenção imediata'
      : level === 'atencao'
        ? 'Vencimentos próximos'
        : 'Tudo em dia';

  let headline: string;
  if (level === 'critico') {
    headline =
      totalDueSoonCount > 0
        ? `${totalOverdueCount} título(s) vencido(s) e ${totalDueSoonCount} vencendo nos intervalos configurados.`
        : `${totalOverdueCount} título(s) vencido(s) aguardando regularização.`;
  } else if (level === 'atencao') {
    headline = `${totalDueSoonCount} título(s) vencem dentro das janelas configuradas de pagar (${overview.payableAlertDays}d) e receber (${overview.receivableAlertDays}d).`;
  } else {
    headline = `Nenhum título vence nos próximos ${overview.payableAlertDays}d (pagar) ou ${overview.receivableAlertDays}d (receber).`;
  }

  return {
    level,
    statusLabel,
    headline,
    totalDueSoonCount,
    totalDueSoonAmount,
    totalOverdueCount,
    totalOverdueAmount,
    payableVolumeSharePct,
    receivableVolumeSharePct,
    payable: {
      alertDays: overview.payableAlertDays,
      dueSoonCount: overview.dueSoonPayablesCount,
      dueSoonTotal: overview.dueSoonPayablesTotal,
      openCount: payableOpenCount,
      openTotal: overview.openPayTotal,
      overdueCount: payableOverdueCount,
      overdueTotal: overview.overduePayTotal,
      alertSharePct: payableAlertSharePct,
    },
    receivable: {
      alertDays: overview.receivableAlertDays,
      dueSoonCount: overview.dueSoonReceivablesCount,
      dueSoonTotal: overview.dueSoonReceivablesTotal,
      openCount: receivableOpenCount,
      openTotal: overview.openRecTotal,
      overdueCount: receivableOverdueCount,
      overdueTotal: overview.overdueRecTotal,
      alertSharePct: receivableAlertSharePct,
    },
  };
};

