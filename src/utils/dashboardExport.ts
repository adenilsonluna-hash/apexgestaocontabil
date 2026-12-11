import { AppState, Client } from '../types/apex';
import {
  buildCashFlowComparisonTrend,
  CashFlowComparisonSummary,
} from './cashFlowTrend';
import { DashboardOverview } from './dashboardMetrics';
import {
  buildCashFlowSeries,
  buildForecastCashFlowSeries,
  CashFlowBasis,
  CashFlowPoint,
  ForecastCashFlowPoint,
  getClientName,
  getDueSoonSummary,
  getEntryRemainingAmount,
  getEntryStatus,
  roundCurrency,
} from './finance';
import { brl, formatDate, lastMonths, monthLabel, nextMonths } from './format';
import { buildRecurringTaskAlerts } from './recurringTasks';
import { filterScopedDashboardLedgerEntries } from './companyScope';
import { isSelfOfficeClient } from './selfOfficeClient';
import {
  buildDashboardTaxAlerts,
  DEFAULT_TAX_TOLERANCE_DAYS,
  formatTaxCountdown,
} from './taxReminders';

export interface DashboardObligationExportRow {
  categoria: 'Imposto' | 'Rotina' | 'Vencimento Próximo' | 'Pessoal';
  codigo: string;
  descricao: string;
  empresas: string;
  prazoIso: string;
  prazoFormatado: string;
  situacao: string;
  valorEstimado: number | null;
}

export interface DashboardOpenBillExportRow {
  tipo: 'A Receber' | 'A Pagar';
  vencimentoIso: string;
  vencimentoFormatado: string;
  descricao: string;
  contraparte: string;
  valorTotal: number;
  saldoAberto: number;
  situacao: string;
}

export interface DashboardExportPayload {
  officeName: string;
  scopeLabel: string;
  scopeDoc: string;
  today: string;
  currentMonth: string;
  currentMonthLabel: string;
  chartMode: 'historico' | 'projecao';
  cashFlowBasis: CashFlowBasis;
  chartWindow: 6 | 12;
  miniTrendWindow: 6 | 12;
  forecastIncludeContracts: boolean;
  overview: DashboardOverview;
  cashFlowTrend6m: CashFlowComparisonSummary;
  cashFlowTrend12m: CashFlowComparisonSummary;
  activeCashFlowTrend: CashFlowComparisonSummary;
  officeCashFlowSeries: CashFlowPoint[];
  forecastSeries: ForecastCashFlowPoint[];
  obligations: DashboardObligationExportRow[];
  obligationsEstimatedTotal: number;
  openBills: DashboardOpenBillExportRow[];
}

export interface BuildDashboardExportParams {
  state: AppState;
  overview: DashboardOverview;
  officeName: string;
  activeClient?: Client | null;
  today: string;
  chartMode: 'historico' | 'projecao';
  cashFlowBasis: CashFlowBasis;
  chartWindow: 6 | 12;
  miniTrendWindow: 6 | 12;
  forecastIncludeContracts: boolean;
}

const slugifyFilenamePart = (raw: string): string =>
  String(raw || 'empresa')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'dashboard';

export const buildDashboardExportFilename = (
  scopeLabel: string,
  ext: 'csv' | 'pdf',
  today: string,
): string => `dashboard-${slugifyFilenamePart(scopeLabel)}-${today}.${ext}`;

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @) while preserving numeric formatting
 * and escaping double quotes/delimiters safely for semicolon-delimited Brazilian CSV files.
 */
export const escapeCsvCell = (raw: string | number | null | undefined): string => {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw.toFixed(2).replace('.', ',') : '0,00';
  }
  const str = String(raw).replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[;"\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
};

const formatCsvCurrency = (value: number): string =>
  roundCurrency(value).toFixed(2).replace('.', ',');

export const buildDashboardExportPayload = (
  params: BuildDashboardExportParams,
): DashboardExportPayload => {
  const {
    state,
    overview,
    officeName,
    activeClient = null,
    today,
    chartMode,
    cashFlowBasis,
    chartWindow,
    miniTrendWindow,
    forecastIncludeContracts,
  } = params;

  const selfClient = overview.selfOffice.client;
  const trendClientId = activeClient?.id || selfClient?.id || null;
  const scopedLedger = filterScopedDashboardLedgerEntries(state, activeClient?.id || null, {
    includeIntercompany: false,
  });
  const scopedContracts = activeClient && !isSelfOfficeClient(activeClient)
    ? []
    : (state.m || []).filter((m) => {
        const owner = state.c.find((c) => c.id === m.cli);
        return !(owner && isSelfOfficeClient(owner));
      });

  const cashFlowTrend6m = buildCashFlowComparisonTrend({
    bookkeepingEntries: state.bookkeepingEntries,
    ledgerEntries: scopedLedger,
    clientId: trendClientId,
    today,
    monthsCount: 6,
  });

  const cashFlowTrend12m = buildCashFlowComparisonTrend({
    bookkeepingEntries: state.bookkeepingEntries,
    ledgerEntries: scopedLedger,
    clientId: trendClientId,
    today,
    monthsCount: 12,
  });

  const activeCashFlowTrend = miniTrendWindow === 12 ? cashFlowTrend12m : cashFlowTrend6m;

  const monthsSeries = lastMonths(chartWindow, new Date(`${today}T12:00:00`));
  const officeCashFlowSeries = buildCashFlowSeries(scopedLedger, monthsSeries, cashFlowBasis);

  const nextSixMonths = nextMonths(6, new Date(`${today}T12:00:00`));
  const forecastSeries = buildForecastCashFlowSeries(
    scopedLedger,
    scopedContracts,
    nextSixMonths,
    forecastIncludeContracts,
  );

  // Unified Obligations & Alerts rows
  const taxSummary = buildDashboardTaxAlerts(
    state.config.taxDefaults,
    state.taxReminders || [],
    state.c,
    state.d || [],
    today,
    state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
  );

  const taxRows: DashboardObligationExportRow[] = taxSummary.alerts.map((alert) => {
    const companies =
      alert.source === 'client' && alert.clientName
        ? alert.clientName
        : alert.pendingClients.length > 0
          ? alert.pendingClients.map((c) => c.nome).join(', ')
          : 'Regra padrão do escritório';
    return {
      categoria: 'Imposto',
      codigo: alert.codigo,
      descricao: alert.nome,
      empresas: companies,
      prazoIso: alert.dueDateIso,
      prazoFormatado: formatDate(alert.dueDateIso),
      situacao: formatTaxCountdown(alert.daysRemaining, alert.businessDaysRemaining),
      valorEstimado: alert.estimatedTotal > 0 ? alert.estimatedTotal : null,
    };
  });

  const recurringAlerts = buildRecurringTaskAlerts(state.recurringTasks || [], state.c, today);
  const recurringRows: DashboardObligationExportRow[] = recurringAlerts.map((item) => ({
    categoria: 'Rotina',
    codigo: item.task.categoria || 'Rotina',
    descricao: item.task.titulo,
    empresas: item.clientName || 'Escritório',
    prazoIso: item.evaluation.dueDate,
    prazoFormatado: formatDate(item.evaluation.dueDate),
    situacao: item.evaluation.statusLabel,
    valorEstimado: null,
  }));

  const dueSoonSummary = getDueSoonSummary(
    scopedLedger,
    today,
    overview.receivableAlertDays,
    overview.payableAlertDays,
  );
  const dueSoonRows: DashboardObligationExportRow[] = dueSoonSummary.items.map((item) => ({
    categoria: 'Vencimento Próximo',
    codigo: item.entry.tipo === 'r' ? 'A Receber' : 'A Pagar',
    descricao: item.entry.desc,
    empresas:
      item.entry.tipo === 'r'
        ? item.entry.cli
          ? getClientName(state.c, item.entry.cli)
          : item.entry.avulsoPagador?.nome || 'Avulso'
        : item.entry.forn || 'Despesa interna',
    prazoIso: item.entry.venc,
    prazoFormatado: formatDate(item.entry.venc),
    situacao:
      item.daysRemaining === 0
        ? 'Vence hoje'
        : item.daysRemaining === 1
          ? 'Vence amanhã'
          : `Vence em ${item.daysRemaining}d`,
    valorEstimado: item.remainingAmount,
  }));

  const hrRows: DashboardObligationExportRow[] = (state.hrRequests || [])
    .filter((r) => r.status === 'pendente' || r.status === 'em_analise')
    .map((req) => ({
      categoria: 'Pessoal',
      codigo: req.tipo || 'DP',
      descricao:
        req.funcionarioNome
          ? `${req.tipo} — ${req.funcionarioNome}`
          : req.observacoes || 'Solicitação de Departamento Pessoal',
      empresas: req.cli ? getClientName(state.c, req.cli) : 'Escritório',
      prazoIso: req.dataPrevista || today,
      prazoFormatado: formatDate(req.dataPrevista || today),
      situacao: req.status === 'em_analise' ? 'Em análise' : 'Pendente',
      valorEstimado: null,
    }));

  const obligations = [...taxRows, ...recurringRows, ...dueSoonRows, ...hrRows];
  const obligationsEstimatedTotal = roundCurrency(
    obligations.reduce((acc, row) => acc + (row.valorEstimado || 0), 0),
  );

  const openBills: DashboardOpenBillExportRow[] = [
    ...overview.openRec.map((l) => {
      const st = getEntryStatus(l, today);
      return {
        tipo: 'A Receber' as const,
        vencimentoIso: l.venc,
        vencimentoFormatado: formatDate(l.venc),
        descricao: l.desc,
        contraparte: l.cli ? getClientName(state.c, l.cli) : l.avulsoPagador?.nome || 'Avulso',
        valorTotal: l.valor,
        saldoAberto: getEntryRemainingAmount(l),
        situacao: st === 'vencido' ? 'Vencido' : st === 'parcial' ? 'Parcial' : 'Em aberto',
      };
    }),
    ...overview.openPay.map((l) => {
      const st = getEntryStatus(l, today);
      return {
        tipo: 'A Pagar' as const,
        vencimentoIso: l.venc,
        vencimentoFormatado: formatDate(l.venc),
        descricao: l.desc,
        contraparte: l.forn || (l.cli ? getClientName(state.c, l.cli) : 'Despesa interna'),
        valorTotal: l.valor,
        saldoAberto: getEntryRemainingAmount(l),
        situacao: st === 'vencido' ? 'Vencido' : st === 'parcial' ? 'Parcial' : 'Em aberto',
      };
    }),
  ].sort((a, b) => a.vencimentoIso.localeCompare(b.vencimentoIso));

  return {
    officeName,
    scopeLabel: activeClient ? activeClient.nome : `${officeName} (Painel Administrativo)`,
    scopeDoc: activeClient?.doc || overview.selfOffice.client?.doc || state.config.prest.cpf || '',
    today,
    currentMonth: overview.currentMonth,
    currentMonthLabel: monthLabel(overview.currentMonth),
    chartMode,
    cashFlowBasis,
    chartWindow,
    miniTrendWindow,
    forecastIncludeContracts,
    overview,
    cashFlowTrend6m,
    cashFlowTrend12m,
    activeCashFlowTrend,
    officeCashFlowSeries,
    forecastSeries,
    obligations,
    obligationsEstimatedTotal,
    openBills,
  };
};

export const buildDashboardExportCsv = (payload: DashboardExportPayload): string => {
  const lines: string[] = [];
  const pushRow = (cells: Array<string | number | null | undefined>) => {
    lines.push(cells.map(escapeCsvCell).join(';'));
  };

  // Header metadata
  pushRow(['PAINEL GERAL — EXPORTAÇÃO HISTÓRICA DE MÉTRICAS']);
  pushRow(['Escopo / Empresa', payload.scopeLabel]);
  if (payload.scopeDoc) pushRow(['CNPJ / Documento', payload.scopeDoc]);
  pushRow(['Competência', payload.currentMonthLabel]);
  pushRow(['Data de Emissão', formatDate(payload.today)]);
  pushRow([]);

  // 1. Executive KPIs
  pushRow(['1. RESUMO EXECUTIVO E INDICADORES']);
  pushRow(['Indicador', 'Valor', 'Detalhe']);
  pushRow([
    'Contas a Receber (Em Aberto)',
    formatCsvCurrency(payload.overview.openRecTotal),
    `${payload.overview.openRec.length} título(s) | Recebido (${payload.currentMonthLabel}): ${brl(payload.overview.receivedMonth)} (${payload.overview.recPct}%)`,
  ]);
  pushRow([
    'Contas a Receber (Em Atraso)',
    formatCsvCurrency(payload.overview.overdueRecTotal),
    `${payload.overview.overdueRec.length} título(s) vencido(s)`,
  ]);
  pushRow([
    'Contas a Pagar (Em Aberto)',
    formatCsvCurrency(payload.overview.openPayTotal),
    `${payload.overview.openPay.length} título(s) | Pago (${payload.currentMonthLabel}): ${brl(payload.overview.paidMonth)} (${payload.overview.payPct}%)`,
  ]);
  pushRow([
    'Contas a Pagar (Em Atraso)',
    formatCsvCurrency(payload.overview.overduePayTotal),
    `${payload.overview.overduePay.length} título(s) vencido(s)`,
  ]);
  pushRow([
    'Saldo Líquido em Aberto',
    formatCsvCurrency(payload.overview.netOpenBalance),
    `Realizado (${payload.currentMonthLabel}): ${brl(payload.overview.monthResult)} | MRR: ${brl(payload.overview.mrrTotal)}/mês`,
  ]);
  pushRow([
    'Adimplência da Carteira',
    `${payload.overview.complianceRate}%`,
    `${payload.overview.onTimeClientsCount} em dia | ${payload.overview.overdueClientsCount} em atraso | ${payload.overview.activeClientsCount} empresa(s)`,
  ]);
  pushRow([
    'Total de Alertas e Obrigações',
    String(payload.overview.totalAlertsCount),
    `${payload.overview.taxAlertsCount} impostos | ${payload.overview.recurringTasksCount} rotinas | ${payload.overview.dueSoonCount} vencimentos | ${payload.overview.openHrRequestsCount} pessoal`,
  ]);
  pushRow([]);

  // 2. Fluxo de Caixa Comparativo (6m & 12m)
  const appendTrendSection = (title: string, trend: CashFlowComparisonSummary) => {
    pushRow([title]);
    pushRow(['Mês', 'Entradas (R$)', 'Saídas (R$)', 'Saldo (R$)', 'Origem']);
    const sourceLabel =
      trend.source === 'livro_caixa'
        ? 'Livro Caixa'
        : trend.source === 'financeiro'
          ? 'Financeiro'
          : 'Sem movimentação';
    trend.points.forEach((pt) => {
      pushRow([
        pt.label,
        formatCsvCurrency(pt.entrada),
        formatCsvCurrency(pt.saida),
        formatCsvCurrency(pt.saldo),
        sourceLabel,
      ]);
    });
    pushRow([
      `TOTAL (${trend.monthsCount}m)`,
      formatCsvCurrency(trend.totalEntradas),
      formatCsvCurrency(trend.totalSaidas),
      formatCsvCurrency(trend.netSaldo),
      `Margem: ${trend.marginPct}% | Saúde: ${trend.healthLabel} | ${trend.trendLabel}`,
    ]);
    pushRow([]);
  };

  appendTrendSection(
    '2A. FLUXO DE CAIXA — ENTRADA VS. SAÍDA (ÚLTIMOS 6 MESES)',
    payload.cashFlowTrend6m,
  );
  appendTrendSection(
    '2B. FLUXO DE CAIXA — ENTRADA VS. SAÍDA (ÚLTIMOS 12 MESES)',
    payload.cashFlowTrend12m,
  );

  // 3. Fluxo Financeiro do Escritório
  pushRow([
    `3. FLUXO FINANCEIRO DO ESCRITÓRIO (${payload.chartWindow} MESES · BASE ${payload.cashFlowBasis.toUpperCase()})`,
  ]);
  pushRow(['Mês', 'Receitas (R$)', 'Despesas (R$)', 'Saldo (R$)']);
  payload.officeCashFlowSeries.forEach((pt) => {
    pushRow([
      pt.label,
      formatCsvCurrency(pt.receitas),
      formatCsvCurrency(pt.despesas),
      formatCsvCurrency(pt.saldo),
    ]);
  });
  pushRow([]);

  // 4. Resumo de Obrigações e Alertas
  pushRow(['4. RESUMO DE OBRIGAÇÕES E ALERTAS']);
  pushRow([
    'Categoria',
    'Código',
    'Obrigação / Descrição',
    'Empresa(s)',
    'Prazo / Vencimento',
    'Situação',
    'Valor Estimado (R$)',
  ]);
  if (payload.obligations.length === 0) {
    pushRow(['—', '—', 'Nenhuma obrigação ou alerta pendente no momento', '—', '—', 'Em dia', '0,00']);
  } else {
    payload.obligations.forEach((ob) => {
      pushRow([
        ob.categoria,
        ob.codigo,
        ob.descricao,
        ob.empresas,
        ob.prazoFormatado,
        ob.situacao,
        ob.valorEstimado !== null ? formatCsvCurrency(ob.valorEstimado) : '—',
      ]);
    });
    pushRow([
      'TOTAL ESTIMADO',
      '',
      `${payload.obligations.length} item(ns)`,
      '',
      '',
      '',
      formatCsvCurrency(payload.obligationsEstimatedTotal),
    ]);
  }
  pushRow([]);

  // 5. Títulos em Aberto
  pushRow(['5. TÍTULOS FINANCEIROS EM ABERTO']);
  pushRow([
    'Tipo',
    'Vencimento',
    'Descrição',
    'Empresa / Fornecedor',
    'Valor Total (R$)',
    'Saldo em Aberto (R$)',
    'Situação',
  ]);
  if (payload.openBills.length === 0) {
    pushRow(['—', '—', 'Nenhum título em aberto', '—', '0,00', '0,00', 'Quitado']);
  } else {
    payload.openBills.forEach((bill) => {
      pushRow([
        bill.tipo,
        bill.vencimentoFormatado,
        bill.descricao,
        bill.contraparte,
        formatCsvCurrency(bill.valorTotal),
        formatCsvCurrency(bill.saldoAberto),
        bill.situacao,
      ]);
    });
  }

  return `\uFEFF${lines.join('\r\n')}`;
};
