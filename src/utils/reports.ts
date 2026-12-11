import {
  AppState,
  Client,
  ClientUploadItem,
  Contract,
  DocumentItem,
  DocumentType,
  HrEmployee,
  HrRequest,
  LedgerEntry,
  PartialSettlement,
  Plan,
  ReportSubView,
} from '../types/apex';
import {
  buildReportData,
  daysBetween,
  getClientInfo,
  getClientName,
  getContractExpirationInfo,
  getDocCategory,
  getDocDirection,
  getEntryPaidAmount,
  getEntryPlanId,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  getValidityInfo,
  MonthlyReportRow,
  roundCurrency,
  sumValues,
} from './finance';
import { formatDate, todayIso } from './format';
import { isIntercompanyEntry } from './intercompany';
import { filterScopedDashboardLedgerEntries } from './companyScope';
import {
  buildClientExecutiveDossierReport,
  buildCommercialSupportReport,
  buildFiscalAccountingReport,
  buildHonorariosAnalysisReport,
  buildOperationalSatisfactionReport,
  ClientExecutiveDossierReport,
  CommercialSupportReport,
  FiscalAccountingReport,
  HonorariosAnalysisReport,
  OperationalSatisfactionReport,
} from './extendedReports';

export interface AgingBucket {
  key: 'venc_30p' | 'venc_1_30' | 'vence_3' | 'vence_30' | 'vence_30p';
  label: string;
  count: number;
  amount: number;
}

export const buildReceivablesAgingReport = (
  entries: LedgerEntry[],
  refToday = todayIso(),
): AgingBucket[] => {
  const buckets: Record<AgingBucket['key'], AgingBucket> = {
    venc_30p: { key: 'venc_30p', label: 'Vencido há mais de 30 dias', count: 0, amount: 0 },
    venc_1_30: { key: 'venc_1_30', label: 'Vencido entre 1 e 30 dias', count: 0, amount: 0 },
    vence_3: { key: 'vence_3', label: 'Vence em até 3 dias', count: 0, amount: 0 },
    vence_30: { key: 'vence_30', label: 'Vence em 4 a 30 dias', count: 0, amount: 0 },
    vence_30p: { key: 'vence_30p', label: 'Vence acima de 30 dias', count: 0, amount: 0 },
  };

  entries
    .filter((l) => l.tipo === 'r')
    .forEach((entry) => {
      const rem = getEntryRemainingAmount(entry);
      if (rem <= 0) return;
      const diff = daysBetween(refToday, entry.venc);
      let key: AgingBucket['key'] = 'vence_30p';
      if (diff < -30) key = 'venc_30p';
      else if (diff < 0) key = 'venc_1_30';
      else if (diff <= 3) key = 'vence_3';
      else if (diff <= 30) key = 'vence_30';
      buckets[key].count += 1;
      buckets[key].amount = roundCurrency(buckets[key].amount + rem);
    });

  return Object.values(buckets);
};

export interface SupplierSummaryRow {
  supplier: string;
  openCount: number;
  openAmount: number;
  overdueAmount: number;
  paidAmount: number;
}

export const buildPayablesSupplierReport = (
  entries: LedgerEntry[],
  refToday = todayIso(),
): SupplierSummaryRow[] => {
  const map: Record<string, SupplierSummaryRow> = {};
  entries
    .filter((l) => l.tipo === 'p')
    .forEach((entry) => {
      const supplier = entry.forn?.trim() || 'Sem fornecedor';
      if (!map[supplier]) {
        map[supplier] = {
          supplier,
          openCount: 0,
          openAmount: 0,
          overdueAmount: 0,
          paidAmount: 0,
        };
      }
      const rem = getEntryRemainingAmount(entry);
      const paid = getEntryPaidAmount(entry);
      if (rem > 0) {
        map[supplier].openCount += 1;
        map[supplier].openAmount = roundCurrency(map[supplier].openAmount + rem);
        if (entry.venc < refToday) {
          map[supplier].overdueAmount = roundCurrency(map[supplier].overdueAmount + rem);
        }
      }
      map[supplier].paidAmount = roundCurrency(map[supplier].paidAmount + paid);
    });

  return Object.values(map).sort(
    (a, b) => b.openAmount + b.paidAmount - (a.openAmount + a.paidAmount),
  );
};

export interface ClientReportRow {
  id: string;
  nome: string;
  doc: string;
  sit: 'dia' | 'atraso' | 'sem' | 'inativo';
  ativo: boolean;
  portalAtivo: boolean;
  contractCount: number;
  mrr: number;
  aberto: number;
  atraso: number;
  punctuality: number | null;
  lastPaidDate: string;
}

export interface ClientsPortfolioReport {
  totalClients: number;
  activeClients: number;
  inactiveClients: number;
  portalEnabledCount: number;
  overdueClientsCount: number;
  avgPunctuality: number | null;
  totalOpen: number;
  totalOverdue: number;
  totalMrr: number;
  rows: ClientReportRow[];
}

export const buildClientsReport = (
  clients: Client[],
  entries: LedgerEntry[],
  contracts: Contract[],
  refToday = todayIso(),
): ClientsPortfolioReport => {
  const rows: ClientReportRow[] = clients.map((c) => {
    const info = getClientInfo(c, entries, refToday);
    const cliContracts = contracts.filter((m) => m.cli === c.id);
    return {
      id: c.id,
      nome: c.nome,
      doc: c.doc || '—',
      sit: info.sit,
      ativo: info.ativo,
      portalAtivo: info.acesso,
      contractCount: cliContracts.length,
      mrr: sumValues(cliContracts),
      aberto: info.aberto,
      atraso: info.atraso,
      punctuality: info.punctuality,
      lastPaidDate: info.lastPaidDate || '',
    };
  });

  rows.sort((a, b) => {
    if (b.atraso !== a.atraso) return b.atraso - a.atraso;
    return b.mrr - a.mrr || a.nome.localeCompare(b.nome);
  });

  const puncts = rows.map((r) => r.punctuality).filter((p): p is number => p !== null);
  const avgPunctuality = puncts.length
    ? Math.round(puncts.reduce((sum, v) => sum + v, 0) / puncts.length)
    : null;

  return {
    totalClients: rows.length,
    activeClients: rows.filter((r) => r.ativo).length,
    inactiveClients: rows.filter((r) => !r.ativo).length,
    portalEnabledCount: rows.filter((r) => r.portalAtivo).length,
    overdueClientsCount: rows.filter((r) => r.atraso > 0).length,
    avgPunctuality,
    totalOpen: roundCurrency(rows.reduce((s, r) => s + r.aberto, 0)),
    totalOverdue: roundCurrency(rows.reduce((s, r) => s + r.atraso, 0)),
    totalMrr: roundCurrency(rows.reduce((s, r) => s + r.mrr, 0)),
    rows,
  };
};

export interface ContractReportRow {
  id: string;
  clientId: string;
  clientName: string;
  planName: string;
  valor: number;
  dia: number;
  paidCount: number;
  totalParcels: number;
  openAmount: number;
  expirationDate: string | null;
  daysRemaining: number | null;
}

export interface PlanBreakdownRow {
  planId: string;
  planName: string;
  contractCount: number;
  mrr: number;
  sharePct: number;
}

export interface ContractsReport {
  totalContracts: number;
  totalMrr: number;
  averageTicket: number;
  expiring30Count: number;
  expiredCount: number;
  byPlan: PlanBreakdownRow[];
  rows: ContractReportRow[];
}

export const buildContractsReport = (
  contracts: Contract[],
  plans: Plan[],
  entries: LedgerEntry[],
  clients: Client[],
  refToday = todayIso(),
): ContractsReport => {
  const totalMrr = sumValues(contracts);
  const planMap = new Map(plans.map((p) => [p.id, p.nome]));

  const rows: ContractReportRow[] = contracts.map((m) => {
    const parcels = entries.filter((l) => l.mid === m.id);
    const paidCount = parcels.filter((l) => getEntryRemainingAmount(l) <= 0).length;
    const openAmount = roundCurrency(
      parcels.reduce((s, l) => s + getEntryRemainingAmount(l), 0),
    );
    const exp = getContractExpirationInfo(m, parcels, refToday);
    return {
      id: m.id,
      clientId: m.cli,
      clientName: getClientName(clients, m.cli),
      planName: planMap.get(m.pl) || 'Sem plano',
      valor: Number(m.valor || 0),
      dia: m.dia,
      paidCount,
      totalParcels: parcels.length,
      openAmount,
      expirationDate: exp.expirationDate,
      daysRemaining: exp.daysRemaining,
    };
  });

  rows.sort((a, b) => b.valor - a.valor || a.clientName.localeCompare(b.clientName));

  const planAgg: Record<string, PlanBreakdownRow> = {};
  contracts.forEach((m) => {
    const planId = m.pl || '-';
    const planName = planMap.get(m.pl) || 'Sem plano';
    if (!planAgg[planId]) {
      planAgg[planId] = { planId, planName, contractCount: 0, mrr: 0, sharePct: 0 };
    }
    planAgg[planId].contractCount += 1;
    planAgg[planId].mrr = roundCurrency(planAgg[planId].mrr + Number(m.valor || 0));
  });

  const byPlan = Object.values(planAgg)
    .map((p) => ({
      ...p,
      sharePct: totalMrr > 0 ? Math.round((p.mrr / totalMrr) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.mrr - a.mrr);

  return {
    totalContracts: rows.length,
    totalMrr,
    averageTicket: rows.length ? roundCurrency(totalMrr / rows.length) : 0,
    expiring30Count: rows.filter(
      (r) => r.daysRemaining !== null && r.daysRemaining >= 0 && r.daysRemaining <= 30,
    ).length,
    expiredCount: rows.filter((r) => r.daysRemaining !== null && r.daysRemaining < 0).length,
    byPlan,
    rows,
  };
};

export interface DocumentReportRow {
  id: string;
  clientName: string;
  nome: string;
  tipoNome: string;
  categoria: 'doc' | 'guia' | 'recibo';
  direcao: 'Recebido' | 'Enviado';
  data: string;
  venc: string;
  valor: number;
  guiaStatus: 'Paga' | 'Em aberto' | '—';
  validadeLabel: string;
  validadeTone: 'v' | 'a' | 'p' | null;
}

export interface DocumentsReport {
  totalDocs: number;
  guidesCount: number;
  guidesPaidAmount: number;
  guidesOpenAmount: number;
  expiredDocsCount: number;
  expiringDocsCount: number;
  clientUploadsCount: number;
  rows: DocumentReportRow[];
}

export const buildDocumentsReport = (
  documents: DocumentItem[],
  clientUploads: ClientUploadItem[],
  docTypes: DocumentType[],
  clients: Client[],
  refToday = todayIso(),
): DocumentsReport => {
  const typeMap = new Map(docTypes.map((t) => [t.id, t]));
  let guidesCount = 0;
  let guidesPaidAmount = 0;
  let guidesOpenAmount = 0;
  let expiredDocsCount = 0;
  let expiringDocsCount = 0;

  const rows: DocumentReportRow[] = documents.map((d) => {
    const cat = getDocCategory(d);
    const dir = getDocDirection(d);
    const dt = d.tp ? typeMap.get(d.tp) : undefined;
    const valInfo = getValidityInfo(dt, d.ref, refToday);
    if (valInfo?.tone === 'v') expiredDocsCount += 1;
    if (valInfo?.tone === 'a') expiringDocsCount += 1;

    const guideAmt = Number(d.valor || 0);
    let guiaStatus: DocumentReportRow['guiaStatus'] = '—';
    if (cat === 'guia') {
      guidesCount += 1;
      if (d.gst === 'g') {
        guiaStatus = 'Paga';
        guidesPaidAmount = roundCurrency(guidesPaidAmount + guideAmt);
      } else {
        guiaStatus = 'Em aberto';
        guidesOpenAmount = roundCurrency(guidesOpenAmount + guideAmt);
      }
    }

    return {
      id: d.id,
      clientName: getClientName(clients, d.cli),
      nome: d.nome,
      tipoNome: dt?.nome || (cat === 'recibo' ? 'Recibo de quitação' : 'Outros'),
      categoria: cat,
      direcao: dir === 'e' ? 'Enviado' : 'Recebido',
      data: d.data,
      venc: d.venc || '',
      valor: guideAmt,
      guiaStatus,
      validadeLabel: valInfo?.label || d.ref || '—',
      validadeTone: valInfo?.tone || null,
    };
  });

  rows.sort((a, b) => b.data.localeCompare(a.data));

  return {
    totalDocs: rows.length,
    guidesCount,
    guidesPaidAmount,
    guidesOpenAmount,
    expiredDocsCount,
    expiringDocsCount,
    clientUploadsCount: clientUploads.length,
    rows,
  };
};

export interface HrCompanyBreakdownRow {
  clientId: string;
  clientName: string;
  active: number;
  onboarding: number;
  terminating: number;
  dismissed: number;
  monthlyPayroll: number;
  openRequests: number;
}

export interface HrReport {
  totalEmployees: number;
  activeCount: number;
  onboardingCount: number;
  terminatingCount: number;
  dismissedCount: number;
  totalActivePayroll: number;
  openRequestsCount: number;
  completedRequestsCount: number;
  byCompany: HrCompanyBreakdownRow[];
}

export const buildHrReport = (
  employees: HrEmployee[],
  requests: HrRequest[],
  clients: Client[],
): HrReport => {
  const companyMap: Record<string, HrCompanyBreakdownRow> = {};

  const ensureCompany = (cli: string) => {
    if (!companyMap[cli]) {
      companyMap[cli] = {
        clientId: cli,
        clientName: getClientName(clients, cli),
        active: 0,
        onboarding: 0,
        terminating: 0,
        dismissed: 0,
        monthlyPayroll: 0,
        openRequests: 0,
      };
    }
    return companyMap[cli];
  };

  let activeCount = 0;
  let onboardingCount = 0;
  let terminatingCount = 0;
  let dismissedCount = 0;
  let totalActivePayroll = 0;

  employees.forEach((e) => {
    const row = ensureCompany(e.cli);
    if (e.status === 'ativo') {
      activeCount += 1;
      row.active += 1;
      const sal = Number(e.salario || 0);
      totalActivePayroll = roundCurrency(totalActivePayroll + sal);
      row.monthlyPayroll = roundCurrency(row.monthlyPayroll + sal);
    } else if (e.status === 'em_admissao') {
      onboardingCount += 1;
      row.onboarding += 1;
    } else if (e.status === 'em_rescisao') {
      terminatingCount += 1;
      row.terminating += 1;
    } else {
      dismissedCount += 1;
      row.dismissed += 1;
    }
  });

  let openRequestsCount = 0;
  let completedRequestsCount = 0;

  requests.forEach((r) => {
    const row = ensureCompany(r.cli);
    if (r.status === 'pendente' || r.status === 'em_analise') {
      openRequestsCount += 1;
      row.openRequests += 1;
    } else if (r.status === 'concluido') {
      completedRequestsCount += 1;
    }
  });

  const byCompany = Object.values(companyMap).sort(
    (a, b) => b.monthlyPayroll - a.monthlyPayroll || b.active - a.active,
  );

  return {
    totalEmployees: employees.length,
    activeCount,
    onboardingCount,
    terminatingCount,
    dismissedCount,
    totalActivePayroll,
    openRequestsCount,
    completedRequestsCount,
    byCompany,
  };
};

export const formatCsvContent = (
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): string => {
  const escapeCell = (raw: string | number | null | undefined): string => {
    const str = raw === null || raw === undefined ? '' : String(raw);
    if (/[;"\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
};

export const summarizeAppStateCounts = (state: AppState, refToday = todayIso()) => {
  const clients = buildClientsReport(state.c, state.l, state.m, refToday);
  const contracts = buildContractsReport(state.m, state.pl, state.l, state.c, refToday);
  const docs = buildDocumentsReport(state.d || [], state.clientUploads || [], state.tp || [], state.c, refToday);
  const hr = buildHrReport(state.hrEmployees || [], state.hrRequests || [], state.c);
  return { clients, contracts, docs, hr };
};

export interface LedgerDetailGroupRow {
  label: string;
  count: number;
  total: number;
}

export interface LedgerRealizedItem {
  entry: LedgerEntry;
  settlement: PartialSettlement;
  counterparty: string;
}

export interface LedgerDetailReport {
  tipo: 'r' | 'p';
  realizedItems: LedgerRealizedItem[];
  openCount: number;
  overdueCount: number;
  totalExpected: number;
  totalRealized: number;
  totalOpen: number;
  totalOverdue: number;
  byPerson: LedgerDetailGroupRow[];
  byMethod: LedgerDetailGroupRow[];
}

export const buildLedgerDetailReport = (
  filteredEntries: LedgerEntry[],
  clients: Client[],
  tipo: 'r' | 'p',
  lo: string,
  hi: string,
  inDueRange: (l: LedgerEntry) => boolean,
  methodFilter = '',
  refToday = todayIso(),
): LedgerDetailReport => {
  const isRec = tipo === 'r';
  const who = (l: LedgerEntry) =>
    isRec ? getClientName(clients, l.cli) : l.forn || 'Sem fornecedor';

  const realizedItems: LedgerRealizedItem[] = filteredEntries
    .filter((l) => l.tipo === tipo)
    .flatMap((entry) =>
      getEntryRealizedEntries(entry)
        .filter((b) => b.data >= lo && b.data <= hi && (!methodFilter || b.forma === methodFilter))
        .map((settlement) => ({
          entry,
          settlement,
          counterparty: who(entry),
        })),
    )
    .sort((a, b) => b.settlement.data.localeCompare(a.settlement.data));

  const openInPeriod = filteredEntries.filter(
    (l) => l.tipo === tipo && getEntryRemainingAmount(l) > 0 && inDueRange(l),
  );
  const overdueOpen = openInPeriod.filter((l) => l.venc < refToday);

  const totalExpected = sumValues(filteredEntries.filter((l) => l.tipo === tipo && inDueRange(l)));
  const totalRealized = sumValues(realizedItems.map((x) => ({ valor: x.settlement.valor })));
  const totalOpen = sumValues(openInPeriod.map((l) => ({ valor: getEntryRemainingAmount(l) })));
  const totalOverdue = sumValues(overdueOpen.map((l) => ({ valor: getEntryRemainingAmount(l) })));

  const groupBy = (keyFn: (item: LedgerRealizedItem) => string): LedgerDetailGroupRow[] => {
    const map: Record<string, { count: number; total: number }> = {};
    realizedItems.forEach((item) => {
      const k = keyFn(item);
      if (!map[k]) map[k] = { count: 0, total: 0 };
      map[k].count += 1;
      map[k].total = roundCurrency(map[k].total + Number(item.settlement.valor || 0));
    });
    return Object.entries(map)
      .map(([label, v]) => ({ label, count: v.count, total: v.total }))
      .sort((a, b) => b.total - a.total);
  };

  return {
    tipo,
    realizedItems,
    openCount: openInPeriod.length,
    overdueCount: overdueOpen.length,
    totalExpected,
    totalRealized,
    totalOpen,
    totalOverdue,
    byPerson: groupBy((x) => x.counterparty),
    byMethod: groupBy((x) => x.settlement.forma || 'Não informada'),
  };
};

export interface ComprehensiveReportsFilters {
  period: string;
  customStart: string;
  customEnd: string;
  personFilter: string;
  planFilter: string;
  methodFilter: string;
}

export interface ComprehensiveReportsSnapshot {
  today: string;
  lo: string;
  hi: string;
  useCustom: boolean;
  periodLabel: string;
  filterSummary: string;
  months: string[];
  filteredEntries: LedgerEntry[];
  dreRows: MonthlyReportRow[];
  totalPrevR: number;
  totalRec: number;
  totalPrevP: number;
  totalPago: number;
  overdueInPeriod: number;
  delinquencyPct: string;
  agingBuckets: AgingBucket[];
  supplierRows: SupplierSummaryRow[];
  receivablesDetail: LedgerDetailReport;
  payablesDetail: LedgerDetailReport;
  clientsReport: ClientsPortfolioReport;
  contractsReport: ContractsReport;
  docsReport: DocumentsReport;
  hrReport: HrReport;
  honorariosReport: HonorariosAnalysisReport;
  fiscalAccountingReport: FiscalAccountingReport;
  commercialSupportReport: CommercialSupportReport;
  operationalReport: OperationalSatisfactionReport;
  clientDossierReport: ClientExecutiveDossierReport;
}

export const REPORT_TAB_TITLES: Record<ReportSubView | 'todos', string> = {
  catalogo: 'Central Padronizada de Relatórios e Documentos',
  honorarios: 'Análise de Honorários (Projetado × Realizado)',
  resumo: 'Resumo e DRE Mensal',
  r: 'Contas a Receber',
  p: 'Contas a Pagar',
  clientes: 'Clientes e Carteira',
  contratos: 'Planos e Contratos',
  fiscal_contabil: 'Fiscal, Contábil e Livro Caixa',
  comercial_apoio: 'Comercial, Orçamentos e Apoio Societário',
  operacional_cliente: 'Operacional, Rotinas, Portal e Satisfação',
  dossie_cliente: 'Dossiê Executivo do Cliente (360°)',
  documentos: 'Documentos, Guias e Validades',
  rh: 'Departamento Pessoal e Folha Salarial',
  historico: 'Histórico de Emissões de Relatórios',
  todos: 'Caderno Completo de Relatórios do Escritório e Clientes',
};

export const buildComprehensiveReportsSnapshot = (
  state: AppState,
  filters: ComprehensiveReportsFilters,
  refToday = todayIso(),
): ComprehensiveReportsSnapshot => {
  const selectedClientIdFilterForLedger = filters.personFilter.startsWith('c:')
    ? filters.personFilter.slice(2)
    : null;
  const scopedLedgerForReport = filterScopedDashboardLedgerEntries(
    state,
    selectedClientIdFilterForLedger,
    { includeIntercompany: false },
  );
  const { months, lo, hi, filtered, rows, useCustom, inDueRange } = buildReportData(
    scopedLedgerForReport,
    state.m,
    filters.period,
    filters.customStart,
    filters.customEnd,
    {
      pessoa: filters.personFilter,
      plano: filters.planFilter,
      forma: filters.methodFilter,
    },
    refToday,
  );

  const sumCol = (k: 'prevReceber' | 'recebido' | 'prevPagar' | 'pago') =>
    sumValues(rows.map((r) => ({ valor: r[k] })));

  const totalPrevR = sumCol('prevReceber');
  const totalRec = sumCol('recebido');
  const totalPrevP = sumCol('prevPagar');
  const totalPago = sumCol('pago');

  const overdueInPeriod = sumValues(
    filtered
      .filter((l) => l.tipo === 'r' && getEntryRemainingAmount(l) > 0 && l.venc < refToday && inDueRange(l))
      .map((l) => ({ valor: getEntryRemainingAmount(l) })),
  );
  const delinquencyPct = totalPrevR
    ? ((overdueInPeriod / totalPrevR) * 100).toFixed(1).replace('.', ',')
    : '0,0';

  const selectedClientIdFilter = filters.personFilter.startsWith('c:')
    ? filters.personFilter.slice(2)
    : '';

  const clientsScope = selectedClientIdFilter
    ? state.c.filter((c) => c.id === selectedClientIdFilter)
    : state.c;
  const contractsScope = state.m.filter((m) => {
    if (selectedClientIdFilter && m.cli !== selectedClientIdFilter) return false;
    if (filters.planFilter) {
      if (filters.planFilter === '-' ? Boolean(m.pl) : m.pl !== filters.planFilter) return false;
    }
    return true;
  });
  const docsScope = (state.d || []).filter(
    (d) => !selectedClientIdFilter || d.cli === selectedClientIdFilter,
  );
  const uploadsScope = (state.clientUploads || []).filter(
    (u) => !selectedClientIdFilter || u.cli === selectedClientIdFilter,
  );
  const hrEmployeesScope = (state.hrEmployees || []).filter(
    (e) => !selectedClientIdFilter || e.cli === selectedClientIdFilter,
  );
  const hrRequestsScope = (state.hrRequests || []).filter(
    (r) => !selectedClientIdFilter || r.cli === selectedClientIdFilter,
  );

  const periodLabels: Record<string, string> = {
    '1': 'Este mês',
    '3': 'Últimos 3 meses',
    '6': 'Últimos 6 meses',
    '12': 'Últimos 12 meses',
    todos: 'Todo o histórico',
    custom: 'Período personalizado',
  };
  const periodLabel = `${periodLabels[filters.period] || 'Período'} (${formatDate(lo)} a ${formatDate(hi)})`;

  const filterParts: string[] = [];
  if (filters.personFilter.startsWith('c:')) {
    filterParts.push(`Cliente: ${getClientName(state.c, filters.personFilter.slice(2))}`);
  } else if (filters.personFilter.startsWith('f:')) {
    filterParts.push(`Fornecedor: ${filters.personFilter.slice(2)}`);
  }
  if (filters.planFilter) {
    const planName =
      filters.planFilter === '-'
        ? 'Sem plano'
        : state.pl.find((p) => p.id === filters.planFilter)?.nome || filters.planFilter;
    filterParts.push(`Plano: ${planName}`);
  }
  if (filters.methodFilter) {
    filterParts.push(`Forma: ${filters.methodFilter}`);
  }
  const filterSummary = filterParts.length ? filterParts.join(' · ') : 'Sem filtros específicos (visão geral)';

  return {
    today: refToday,
    lo,
    hi,
    useCustom: Boolean(useCustom),
    periodLabel,
    filterSummary,
    months,
    filteredEntries: filtered,
    dreRows: rows,
    totalPrevR,
    totalRec,
    totalPrevP,
    totalPago,
    overdueInPeriod,
    delinquencyPct,
    agingBuckets: buildReceivablesAgingReport(filtered, refToday),
    supplierRows: buildPayablesSupplierReport(filtered, refToday),
    receivablesDetail: buildLedgerDetailReport(
      filtered,
      state.c,
      'r',
      lo,
      hi,
      inDueRange,
      filters.methodFilter,
      refToday,
    ),
    payablesDetail: buildLedgerDetailReport(
      filtered,
      state.c,
      'p',
      lo,
      hi,
      inDueRange,
      filters.methodFilter,
      refToday,
    ),
    clientsReport: buildClientsReport(clientsScope, filtered, contractsScope, refToday),
    contractsReport: buildContractsReport(contractsScope, state.pl, state.l, state.c, refToday),
    docsReport: buildDocumentsReport(docsScope, uploadsScope, state.tp || [], state.c, refToday),
    hrReport: buildHrReport(hrEmployeesScope, hrRequestsScope, state.c),
    honorariosReport: buildHonorariosAnalysisReport(
      state,
      {
        months,
        personFilter: filters.personFilter,
        planFilter: filters.planFilter,
        methodFilter: filters.methodFilter,
      },
      refToday,
    ),
    fiscalAccountingReport: buildFiscalAccountingReport(
      state,
      selectedClientIdFilter,
      lo,
      hi,
      refToday,
    ),
    commercialSupportReport: buildCommercialSupportReport(
      state,
      selectedClientIdFilter,
      lo,
      hi,
    ),
    operationalReport: buildOperationalSatisfactionReport(
      state,
      selectedClientIdFilter,
      refToday,
    ),
    clientDossierReport: buildClientExecutiveDossierReport(
      state,
      selectedClientIdFilter,
      months,
      refToday,
    ),
  };
};

export type AnnualBasis = 'realizado' | 'previsto';

export interface AnnualMonthPoint {
  monthKey: string;
  monthIndex: number;
  shortLabel: string;
  fullLabel: string;
  receitas: number;
  despesas: number;
  saldo: number;
  prevYearReceitas: number;
  prevYearDespesas: number;
  yoyReceitasPct: number | null;
  yoyDespesasPct: number | null;
}

export interface MultiYearBarPoint {
  year: number;
  label: string;
  receitas: number;
  despesas: number;
  saldo: number;
  margemPct: number | null;
}

export interface AnnualComparisonSummary {
  availableYears: number[];
  selectedYear: number;
  basis: AnnualBasis;
  monthlyPoints: AnnualMonthPoint[];
  yearlyPoints: MultiYearBarPoint[];
  totalReceitas: number;
  totalDespesas: number;
  saldoAnual: number;
  margemPct: number | null;
  avgMonthlyReceitas: number;
  avgMonthlyDespesas: number;
  prevYearTotalReceitas: number;
  prevYearTotalDespesas: number;
  yoyReceitaPct: number | null;
  yoyDespesaPct: number | null;
  bestMonth: AnnualMonthPoint | null;
  worstMonth: AnnualMonthPoint | null;
}

const PT_MONTH_SHORT = [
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

const computeYoyPct = (current: number, previous: number): number | null => {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
};

export const buildAnnualComparisonData = (
  entries: LedgerEntry[],
  contracts: Contract[],
  filters: Pick<ComprehensiveReportsFilters, 'personFilter' | 'planFilter' | 'methodFilter'>,
  requestedYear?: number,
  basis: AnnualBasis = 'realizado',
  refToday = todayIso(),
): AnnualComparisonSummary => {
  const filtered = entries.filter((l) => {
    if (!filters.personFilter && isIntercompanyEntry(l)) return false;
    if (filters.personFilter) {
      const kind = filters.personFilter.slice(0, 1);
      const val = filters.personFilter.slice(2);
      if (kind === 'c' && l.cli !== val) return false;
      if (kind === 'f' && !(l.tipo === 'p' && (l.forn || '') === val)) return false;
    }
    if (filters.planFilter) {
      const pid = getEntryPlanId(l, contracts);
      if (l.tipo !== 'r') return false;
      if (filters.planFilter === '-' ? Boolean(pid) : pid !== filters.planFilter) return false;
    }
    if (filters.methodFilter) {
      const hasMethod =
        (l.forma || '') === filters.methodFilter ||
        getEntryRealizedEntries(l).some((b) => b.forma === filters.methodFilter);
      if (!hasMethod) return false;
    }
    return true;
  });

  const currentRefYear = Number(refToday.slice(0, 4)) || new Date().getFullYear();
  const yearsSet = new Set<number>([currentRefYear]);

  filtered.forEach((l) => {
    const dueY = Number(l.venc.slice(0, 4));
    if (Number.isFinite(dueY) && dueY >= 2000) yearsSet.add(dueY);
    getEntryRealizedEntries(l).forEach((b) => {
      const payY = Number(b.data.slice(0, 4));
      if (Number.isFinite(payY) && payY >= 2000) yearsSet.add(payY);
    });
  });

  const sortedYearsAsc = [...yearsSet].sort((a, b) => a - b);
  const availableYears = [...sortedYearsAsc].reverse();
  const selectedYear =
    requestedYear && yearsSet.has(requestedYear) ? requestedYear : availableYears[0];

  const sumByMonth = (year: number, monthNum: number, tipo: 'r' | 'p'): number => {
    const ym = `${year}-${String(monthNum).padStart(2, '0')}`;
    if (basis === 'previsto') {
      return sumValues(
        filtered.filter((l) => l.tipo === tipo && l.venc.startsWith(ym)),
      );
    }
    return sumValues(
      filtered
        .filter((l) => l.tipo === tipo)
        .flatMap((l) =>
          getEntryRealizedEntries(l).filter(
            (b) =>
              b.data.startsWith(ym) &&
              (!filters.methodFilter || b.forma === filters.methodFilter),
          ),
        ),
    );
  };

  const monthlyPoints: AnnualMonthPoint[] = Array.from({ length: 12 }, (_, idx) => {
    const monthIndex = idx + 1;
    const monthKey = `${selectedYear}-${String(monthIndex).padStart(2, '0')}`;
    const shortLabel = PT_MONTH_SHORT[idx];
    const receitas = sumByMonth(selectedYear, monthIndex, 'r');
    const despesas = sumByMonth(selectedYear, monthIndex, 'p');
    const prevYearReceitas = sumByMonth(selectedYear - 1, monthIndex, 'r');
    const prevYearDespesas = sumByMonth(selectedYear - 1, monthIndex, 'p');
    return {
      monthKey,
      monthIndex,
      shortLabel,
      fullLabel: `${shortLabel}/${selectedYear}`,
      receitas,
      despesas,
      saldo: roundCurrency(receitas - despesas),
      prevYearReceitas,
      prevYearDespesas,
      yoyReceitasPct: computeYoyPct(receitas, prevYearReceitas),
      yoyDespesasPct: computeYoyPct(despesas, prevYearDespesas),
    };
  });

  const yearlyPoints: MultiYearBarPoint[] = sortedYearsAsc.map((year) => {
    let receitas = 0;
    let despesas = 0;
    for (let m = 1; m <= 12; m += 1) {
      receitas = roundCurrency(receitas + sumByMonth(year, m, 'r'));
      despesas = roundCurrency(despesas + sumByMonth(year, m, 'p'));
    }
    const saldo = roundCurrency(receitas - despesas);
    return {
      year,
      label: String(year),
      receitas,
      despesas,
      saldo,
      margemPct: receitas > 0 ? Math.round((saldo / receitas) * 1000) / 10 : null,
    };
  });

  const totalReceitas = roundCurrency(
    monthlyPoints.reduce((sum, p) => sum + p.receitas, 0),
  );
  const totalDespesas = roundCurrency(
    monthlyPoints.reduce((sum, p) => sum + p.despesas, 0),
  );
  const saldoAnual = roundCurrency(totalReceitas - totalDespesas);
  const margemPct =
    totalReceitas > 0 ? Math.round((saldoAnual / totalReceitas) * 1000) / 10 : null;

  const prevYearTotalReceitas = roundCurrency(
    monthlyPoints.reduce((sum, p) => sum + p.prevYearReceitas, 0),
  );
  const prevYearTotalDespesas = roundCurrency(
    monthlyPoints.reduce((sum, p) => sum + p.prevYearDespesas, 0),
  );

  const activeMonths = monthlyPoints.filter((p) => p.receitas > 0 || p.despesas > 0);
  const bestMonth = activeMonths.length
    ? activeMonths.reduce((best, p) => (p.saldo > best.saldo ? p : best), activeMonths[0])
    : null;
  const worstMonth = activeMonths.length
    ? activeMonths.reduce((worst, p) => (p.saldo < worst.saldo ? p : worst), activeMonths[0])
    : null;

  return {
    availableYears,
    selectedYear,
    basis,
    monthlyPoints,
    yearlyPoints,
    totalReceitas,
    totalDespesas,
    saldoAnual,
    margemPct,
    avgMonthlyReceitas: roundCurrency(totalReceitas / 12),
    avgMonthlyDespesas: roundCurrency(totalDespesas / 12),
    prevYearTotalReceitas,
    prevYearTotalDespesas,
    yoyReceitaPct: computeYoyPct(totalReceitas, prevYearTotalReceitas),
    yoyDespesaPct: computeYoyPct(totalDespesas, prevYearTotalDespesas),
    bestMonth,
    worstMonth,
  };
};

export type ProfitabilityGroupBy = 'cliente' | 'contrato';

export interface ProfitabilityRow {
  key: string;
  label: string;
  shortLabel: string;
  receita: number;
  custosDiretos: number;
  rateioDespesas: number;
  custosTotais: number;
  lucro: number;
  margemPct: number | null;
  participacaoReceitaPct: number;
  entriesCount: number;
  contractsCount: number;
  mrr: number;
}

export interface ProfitabilityComparisonReport {
  groupBy: ProfitabilityGroupBy;
  basis: AnnualBasis;
  allocateOverhead: boolean;
  lo: string;
  hi: string;
  rows: ProfitabilityRow[];
  totalReceita: number;
  totalCustosDiretos: number;
  totalDespesasGerais: number;
  totalRateioAplicado: number;
  totalCustos: number;
  totalLucro: number;
  margemGeralPct: number | null;
  topProfitable: ProfitabilityRow | null;
  lowestMargin: ProfitabilityRow | null;
}

export interface ProfitabilityComparisonOptions {
  groupBy: ProfitabilityGroupBy;
  basis: AnnualBasis;
  allocateOverhead: boolean;
  lo: string;
  hi: string;
  filters?: Pick<ComprehensiveReportsFilters, 'personFilter' | 'planFilter' | 'methodFilter'>;
}

const truncateAxisLabel = (text: string, maxLen = 18): string => {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
};

const roundPct1 = (value: number): number => Math.round(value * 10) / 10;

const resolveEntryPeriodValue = (
  entry: LedgerEntry,
  basis: AnnualBasis,
  lo: string,
  hi: string,
  methodFilter: string,
): { amount: number; count: number } => {
  if (basis === 'previsto') {
    if (entry.venc < lo || entry.venc > hi) return { amount: 0, count: 0 };
    if (methodFilter) {
      const hasMethod =
        (entry.forma || '') === methodFilter ||
        getEntryRealizedEntries(entry).some((b) => b.forma === methodFilter);
      if (!hasMethod) return { amount: 0, count: 0 };
    }
    const val = roundCurrency(Number(entry.valor) || 0);
    return val > 0 ? { amount: val, count: 1 } : { amount: 0, count: 0 };
  }

  const matched = getEntryRealizedEntries(entry).filter(
    (b) =>
      b.data >= lo &&
      b.data <= hi &&
      (!methodFilter || b.forma === methodFilter),
  );
  if (!matched.length) return { amount: 0, count: 0 };
  return {
    amount: sumValues(matched),
    count: matched.length,
  };
};

export const buildProfitabilityComparisonReport = (
  state: Pick<AppState, 'c' | 'l' | 'm' | 'pl'>,
  options: ProfitabilityComparisonOptions,
): ProfitabilityComparisonReport => {
  const { groupBy, basis, allocateOverhead, lo, hi } = options;
  const personFilter = options.filters?.personFilter || '';
  const planFilter = options.filters?.planFilter || '';
  const methodFilter = options.filters?.methodFilter || '';

  const planNameById = new Map<string, string>(state.pl.map((p) => [p.id, p.nome]));
  const clientContractsMap = new Map<string, Contract[]>();
  state.m.forEach((contract) => {
    const list = clientContractsMap.get(contract.cli) || [];
    list.push(contract);
    clientContractsMap.set(contract.cli, list);
  });

  const resolveRevenueBucket = (entry: LedgerEntry): { key: string; label: string } => {
    if (groupBy === 'cliente') {
      if (entry.cli) {
        return { key: entry.cli, label: getClientName(state.c, entry.cli) };
      }
      const avulsoNome = entry.avulsoPagador?.nome?.trim();
      if (avulsoNome) {
        return {
          key: `avulso:${avulsoNome.toLowerCase()}`,
          label: `${avulsoNome} (Avulso)`,
        };
      }
      return { key: '__avulso__', label: 'Avulso / Sem cliente' };
    }

    const planId = getEntryPlanId(entry, state.m);
    if (planId) {
      return {
        key: planId,
        label: planNameById.get(planId) || 'Plano removido',
      };
    }
    if (entry.mid) {
      return { key: '__contrato_personalizado__', label: 'Contrato personalizado' };
    }
    return { key: '__avulso__', label: 'Serviços avulsos / Sem contrato' };
  };

  interface BucketAcc {
    key: string;
    label: string;
    receita: number;
    custosDiretos: number;
    entriesCount: number;
    contractsCount: number;
    mrr: number;
  }

  const buckets = new Map<string, BucketAcc>();
  const ensureBucket = (key: string, label: string): BucketAcc => {
    let acc = buckets.get(key);
    if (!acc) {
      acc = {
        key,
        label,
        receita: 0,
        custosDiretos: 0,
        entriesCount: 0,
        contractsCount: 0,
        mrr: 0,
      };
      buckets.set(key, acc);
    }
    return acc;
  };

  const clientRevenueByContractBucket = new Map<string, Map<string, number>>();
  let totalOfficeRevenue = 0;

  // 1) Process all revenue entries in period/method to compute total office revenue share
  //    and populate filtered revenue buckets.
  const personKind = personFilter ? personFilter.slice(0, 1) : '';
  const personVal = personFilter ? personFilter.slice(2) : '';
  const officeScopedLedger = filterScopedDashboardLedgerEntries(state, null, {
    includeIntercompany: false,
  });

  officeScopedLedger.forEach((entry) => {
    if (entry.tipo !== 'r') return;
    const { amount, count } = resolveEntryPeriodValue(entry, basis, lo, hi, methodFilter);
    if (amount <= 0) return;

    totalOfficeRevenue = roundCurrency(totalOfficeRevenue + amount);

    // Track per-client distribution across contract types (used when allocating direct client payables by contract)
    if (groupBy === 'contrato' && entry.cli) {
      const bucketInfo = resolveRevenueBucket(entry);
      let perClientMap = clientRevenueByContractBucket.get(entry.cli);
      if (!perClientMap) {
        perClientMap = new Map<string, number>();
        clientRevenueByContractBucket.set(entry.cli, perClientMap);
      }
      perClientMap.set(bucketInfo.key, roundCurrency((perClientMap.get(bucketInfo.key) || 0) + amount));
    }

    if (personKind === 'f') return;
    if (personKind === 'c' && entry.cli !== personVal) return;
    if (planFilter) {
      const pid = getEntryPlanId(entry, state.m);
      if (planFilter === '-' ? Boolean(pid) : pid !== planFilter) return;
    }

    const { key, label } = resolveRevenueBucket(entry);
    const acc = ensureBucket(key, label);
    acc.receita = roundCurrency(acc.receita + amount);
    acc.entriesCount += count;
  });

  // 2) Process payables: direct client/contract costs vs unallocated general office expenses
  let totalDespesasGerais = 0;

  officeScopedLedger.forEach((entry) => {
    if (entry.tipo !== 'p') return;
    const { amount, count } = resolveEntryPeriodValue(entry, basis, lo, hi, methodFilter);
    if (amount <= 0) return;

    if (personKind === 'f' && (entry.forn || '') !== personVal) return;

    const hasDirectTarget = Boolean(entry.cli || entry.mid);
    if (!hasDirectTarget) {
      totalDespesasGerais = roundCurrency(totalDespesasGerais + amount);
      return;
    }

    // Direct payable tied to a client or contract
    if (personKind === 'c' && entry.cli !== personVal) return;

    if (groupBy === 'cliente') {
      const key = entry.cli || '__avulso__';
      const label = entry.cli ? getClientName(state.c, entry.cli) : 'Avulso / Sem cliente';
      if (planFilter) {
        const pid = getEntryPlanId(entry, state.m);
        if (planFilter === '-' ? Boolean(pid) : pid !== planFilter) return;
      }
      const acc = ensureBucket(key, label);
      acc.custosDiretos = roundCurrency(acc.custosDiretos + amount);
      acc.entriesCount += count;
      return;
    }

    // groupBy === 'contrato'
    const directPlanId = getEntryPlanId(entry, state.m);
    if (directPlanId || entry.mid) {
      if (planFilter && (planFilter === '-' ? Boolean(directPlanId) : directPlanId !== planFilter)) {
        return;
      }
      const key = directPlanId || '__contrato_personalizado__';
      const label = directPlanId
        ? planNameById.get(directPlanId) || 'Plano removido'
        : 'Contrato personalizado';
      const acc = ensureBucket(key, label);
      acc.custosDiretos = roundCurrency(acc.custosDiretos + amount);
      acc.entriesCount += count;
      return;
    }

    // Payable tied to a client without a specific contract: attribute via client's revenue mix or primary contract
    const clientRevMap = entry.cli ? clientRevenueByContractBucket.get(entry.cli) : undefined;
    if (clientRevMap && clientRevMap.size > 0) {
      const clientTotalRev = roundCurrency(
        [...clientRevMap.values()].reduce((s, v) => s + v, 0),
      );
      if (clientTotalRev > 0) {
        let allocated = 0;
        const entriesArr = [...clientRevMap.entries()];
        entriesArr.forEach(([contractKey, rev], idx) => {
          if (planFilter && (planFilter === '-' ? contractKey !== '__avulso__' : contractKey !== planFilter)) {
            return;
          }
          const share =
            idx === entriesArr.length - 1
              ? roundCurrency(amount - allocated)
              : roundCurrency(amount * (rev / clientTotalRev));
          allocated = roundCurrency(allocated + share);
          const label =
            contractKey === '__avulso__'
              ? 'Serviços avulsos / Sem contrato'
              : contractKey === '__contrato_personalizado__'
                ? 'Contrato personalizado'
                : planNameById.get(contractKey) || 'Plano removido';
          const acc = ensureBucket(contractKey, label);
          acc.custosDiretos = roundCurrency(acc.custosDiretos + share);
          acc.entriesCount += idx === 0 ? count : 0;
        });
        return;
      }
    }

    const clientContracts = entry.cli ? clientContractsMap.get(entry.cli) || [] : [];
    const fallbackPlanId = clientContracts[0]?.pl || '';
    const fallbackKey = fallbackPlanId
      ? fallbackPlanId
      : clientContracts.length > 0
        ? '__contrato_personalizado__'
        : '__avulso__';
    if (planFilter && (planFilter === '-' ? fallbackKey !== '__avulso__' : fallbackKey !== planFilter)) {
      return;
    }
    const fallbackLabel = fallbackPlanId
      ? planNameById.get(fallbackPlanId) || 'Plano removido'
      : clientContracts.length > 0
        ? 'Contrato personalizado'
        : 'Serviços avulsos / Sem contrato';
    const acc = ensureBucket(fallbackKey, fallbackLabel);
    acc.custosDiretos = roundCurrency(acc.custosDiretos + amount);
    acc.entriesCount += count;
  });

  // 3) Attach contract counts & MRR metadata to each bucket
  state.m.forEach((contract) => {
    const key =
      groupBy === 'cliente'
        ? contract.cli
        : contract.pl || '__contrato_personalizado__';
    const acc = buckets.get(key);
    if (!acc) return;
    acc.contractsCount += 1;
    acc.mrr = roundCurrency(acc.mrr + (Number(contract.valor) || 0));
  });

  // 4) If there are only general expenses and no revenue/direct buckets, represent them cleanly
  const isUnfilteredScope = !personFilter && !planFilter;
  if (buckets.size === 0 && totalDespesasGerais > 0 && allocateOverhead) {
    ensureBucket('__despesas_gerais__', 'Despesas gerais do escritório');
  }

  const accList = [...buckets.values()];
  const totalVisibleReceita = roundCurrency(accList.reduce((s, b) => s + b.receita, 0));

  // 5) Compute proportional overhead allocation
  const rateioByKey = new Map<string, number>();
  let totalRateioAplicado = 0;

  if (allocateOverhead && totalDespesasGerais > 0 && accList.length > 0) {
    if (totalOfficeRevenue > 0 && totalVisibleReceita > 0) {
      let running = 0;
      let largestIdx = 0;
      accList.forEach((b, idx) => {
        if (b.receita > accList[largestIdx].receita) largestIdx = idx;
      });

      accList.forEach((b) => {
        const share =
          b.receita > 0
            ? roundCurrency(totalDespesasGerais * (b.receita / totalOfficeRevenue))
            : 0;
        rateioByKey.set(b.key, share);
        running = roundCurrency(running + share);
      });

      // Exact cent reconciliation when viewing the full unfiltered portfolio
      if (isUnfilteredScope && accList[largestIdx] && accList[largestIdx].receita > 0) {
        const diff = roundCurrency(totalDespesasGerais - running);
        if (diff !== 0) {
          const targetKey = accList[largestIdx].key;
          rateioByKey.set(targetKey, roundCurrency((rateioByKey.get(targetKey) || 0) + diff));
          running = totalDespesasGerais;
        }
      }
      totalRateioAplicado = running;
    } else if (isUnfilteredScope) {
      // Zero revenue in period: allocate equally across existing buckets
      let running = 0;
      accList.forEach((b, idx) => {
        const share =
          idx === accList.length - 1
            ? roundCurrency(totalDespesasGerais - running)
            : roundCurrency(totalDespesasGerais / accList.length);
        rateioByKey.set(b.key, share);
        running = roundCurrency(running + share);
      });
      totalRateioAplicado = running;
    }
  }

  const rows: ProfitabilityRow[] = accList
    .map((b) => {
      const rateioDespesas = rateioByKey.get(b.key) || 0;
      const custosTotais = roundCurrency(b.custosDiretos + rateioDespesas);
      const lucro = roundCurrency(b.receita - custosTotais);
      const margemPct = b.receita > 0 ? roundPct1((lucro / b.receita) * 100) : null;
      const participacaoReceitaPct =
        totalVisibleReceita > 0 ? roundPct1((b.receita / totalVisibleReceita) * 100) : 0;

      return {
        key: b.key,
        label: b.label,
        shortLabel: truncateAxisLabel(b.label),
        receita: b.receita,
        custosDiretos: b.custosDiretos,
        rateioDespesas,
        custosTotais,
        lucro,
        margemPct,
        participacaoReceitaPct,
        entriesCount: b.entriesCount,
        contractsCount: b.contractsCount,
        mrr: b.mrr,
      };
    })
    .sort((a, b) => {
      if (b.lucro !== a.lucro) return b.lucro - a.lucro;
      if (b.receita !== a.receita) return b.receita - a.receita;
      return a.label.localeCompare(b.label, 'pt-BR');
    });

  const totalReceita = totalVisibleReceita;
  const totalCustosDiretos = roundCurrency(rows.reduce((s, r) => s + r.custosDiretos, 0));
  const totalCustos = roundCurrency(rows.reduce((s, r) => s + r.custosTotais, 0));
  const totalLucro = roundCurrency(totalReceita - totalCustos);
  const margemGeralPct =
    totalReceita > 0 ? roundPct1((totalLucro / totalReceita) * 100) : null;

  const topProfitable = rows.length > 0 ? rows[0] : null;
  let lowestMargin: ProfitabilityRow | null = null;
  if (rows.length > 0) {
    const withMargin = rows.filter((r) => r.margemPct !== null);
    if (withMargin.length > 0) {
      lowestMargin = withMargin.reduce(
        (worst, r) => ((r.margemPct as number) < (worst.margemPct as number) ? r : worst),
        withMargin[0],
      );
    } else {
      lowestMargin = rows[rows.length - 1];
    }
  }

  return {
    groupBy,
    basis,
    allocateOverhead,
    lo,
    hi,
    rows,
    totalReceita,
    totalCustosDiretos,
    totalDespesasGerais,
    totalRateioAplicado,
    totalCustos,
    totalLucro,
    margemGeralPct,
    topProfitable,
    lowestMargin,
  };
};

