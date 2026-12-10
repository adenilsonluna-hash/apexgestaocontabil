import { AppState, Client, DocumentItem } from '../types/apex';
import {
  buildCashFlowComparisonTrend,
  CashFlowComparisonSummary,
} from './cashFlowTrend';
import { scopeAppStateToClient } from './companyScope';
import {
  getClientInfo,
  getDocCategory,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  roundCurrency,
  sumValues,
} from './finance';
import { formatDate, formatReference, lastMonths, monthLabel, todayIso } from './format';
import { TAX_REGIME_LABELS } from './regimeObligations';
import { evaluateRecurringTaskStatus } from './recurringTasks';
import {
  buildClientTaxAlertSummary,
  createDefaultClientTaxReminders,
  DEFAULT_TAX_TOLERANCE_DAYS,
  formatTaxCountdown,
  resolveTaxDefaultTemplates,
} from './taxReminders';

export type CashFlowTrendWindow = 6 | 12;

export interface ConsolidatedCashFlowCategoryRow {
  categoria: string;
  tipo: 'entrada' | 'saida';
  total: number;
  count: number;
  sharePct: number;
}

export interface ConsolidatedFiscalObligationRow {
  id: string;
  origem: 'Imposto Recorrente' | 'Guia Fiscal' | 'Rotina Fiscal';
  codigo: string;
  nome: string;
  competencia: string;
  vencimentoIso: string;
  vencimentoFormatado: string;
  urgencia: 'vencido' | 'vence_hoje' | 'proximo' | 'pendente';
  situacaoLabel: string;
  valorEstimado: number;
  observacao?: string;
}

export interface ConsolidatedFeeContractRow {
  id: string;
  planName: string;
  desc: string;
  valorMensal: number;
  diaVencimento: number;
  fim: string;
  parcelasPagas: number;
  totalParcelas: number;
  saldoAberto: number;
  ativo: boolean;
}

export interface ConsolidatedFeeMonthRow {
  month: string;
  shortLabel: string;
  previsto: number;
  pago: number;
  emAberto: number;
}

export interface ConsolidatedOpenFeeEntryRow {
  id: string;
  vencimentoIso: string;
  vencimentoFormatado: string;
  desc: string;
  valorTotal: number;
  saldoAberto: number;
  atrasado: boolean;
}

export interface CompanyConsolidatedReportOptions {
  clientId: string;
  windowMonths?: CashFlowTrendWindow;
  includeCashFlow?: boolean;
  includeFiscalObligations?: boolean;
  includeHonorarios?: boolean;
}

export interface CompanyConsolidatedReportPayload {
  client: Client;
  officeName: string;
  today: string;
  competence: string;
  competenceLabel: string;
  windowMonths: CashFlowTrendWindow;
  periodLabel: string;
  includeCashFlow: boolean;
  includeFiscalObligations: boolean;
  includeHonorarios: boolean;
  regimeLabel: string;
  portalAtivo: boolean;
  // 1. Fluxo de Caixa (strictly isolated to selected company)
  cashFlow: {
    trend: CashFlowComparisonSummary;
    topEntradasCategories: ConsolidatedCashFlowCategoryRow[];
    topSaidasCategories: ConsolidatedCashFlowCategoryRow[];
  };
  // 2. Obrigações Fiscais Pendentes (strictly isolated to selected company)
  fiscal: {
    pendingItems: ConsolidatedFiscalObligationRow[];
    totalPendingCount: number;
    overdueCount: number;
    dueTodayCount: number;
    upcomingCount: number;
    settledInCompetenceCount: number;
    estimatedPendingTotal: number;
    openGuidesCount: number;
    openGuidesTotal: number;
  };
  // 3. Resumo de Honorários da Empresa (strictly isolated to selected company)
  honorarios: {
    mrrContratual: number;
    activeContractsCount: number;
    totalPrevistoPeriodo: number;
    totalPagoPeriodo: number;
    totalEmAberto: number;
    totalEmAtraso: number;
    taxaRealizacaoPct: number | null;
    pontualidadePct: number | null;
    situacaoLabel: string;
    contracts: ConsolidatedFeeContractRow[];
    monthlyHistory: ConsolidatedFeeMonthRow[];
    openInstallments: ConsolidatedOpenFeeEntryRow[];
  };
}

const URGENCY_ORDER: Record<ConsolidatedFiscalObligationRow['urgencia'], number> = {
  vencido: 0,
  vence_hoje: 1,
  proximo: 2,
  pendente: 3,
};

const SIT_LABELS: Record<'dia' | 'atraso' | 'sem' | 'inativo', string> = {
  dia: 'Em dia',
  atraso: 'Em atraso',
  sem: 'Sem lançamentos',
  inativo: 'Inativo',
};

export const buildCompanyConsolidatedPdfFilename = (
  clientName: string,
  today = todayIso(),
): string => {
  const slug = String(clientName || 'empresa')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `relatorio-consolidado-${slug || 'empresa'}-${today}.pdf`;
};

const buildCategoryBreakdown = (
  items: Array<{ categoria: string; valor: number }>,
  tipo: 'entrada' | 'saida',
): ConsolidatedCashFlowCategoryRow[] => {
  const map = new Map<string, { total: number; count: number }>();
  for (const item of items) {
    const val = Number(item.valor || 0);
    if (val <= 0) continue;
    const cat = String(item.categoria || (tipo === 'entrada' ? 'Entradas Gerais' : 'Despesas Gerais')).trim();
    const prev = map.get(cat) || { total: 0, count: 0 };
    map.set(cat, { total: roundCurrency(prev.total + val), count: prev.count + 1 });
  }
  const grandTotal = [...map.values()].reduce((acc, v) => acc + v.total, 0);
  return [...map.entries()]
    .map(([categoria, agg]) => ({
      categoria,
      tipo,
      total: agg.total,
      count: agg.count,
      sharePct: grandTotal > 0 ? Math.round((agg.total / grandTotal) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);
};

export const buildCompanyConsolidatedReport = (
  state: AppState,
  options: CompanyConsolidatedReportOptions,
  refToday = todayIso(),
): CompanyConsolidatedReportPayload | null => {
  const targetClientId = String(options.clientId || '').trim();
  if (!targetClientId) return null;

  const client = state.c.find((c) => c.id === targetClientId);
  if (!client) return null;

  // Fail-closed strict company scope so zero cross-company data ever enters the consolidated PDF
  const scoped = scopeAppStateToClient(state, client.id);
  const windowMonths: CashFlowTrendWindow = options.windowMonths === 12 ? 12 : 6;
  const includeCashFlow = options.includeCashFlow !== false;
  const includeFiscalObligations = options.includeFiscalObligations !== false;
  const includeHonorarios = options.includeHonorarios !== false;

  const today = refToday || todayIso();
  const competence = today.slice(0, 7);
  const refDate = new Date(`${today}T12:00:00`);
  const months = lastMonths(windowMonths, refDate);
  const monthsSet = new Set(months);
  const periodLabel =
    months.length > 0
      ? `${monthLabel(months[0])} a ${monthLabel(months[months.length - 1])} (${windowMonths} meses)`
      : `Últimos ${windowMonths} meses`;

  // 1. Fluxo de Caixa (isolated to selected company)
  const cashFlowTrend = buildCashFlowComparisonTrend({
    bookkeepingEntries: scoped.bookkeepingEntries,
    ledgerEntries: scoped.l,
    clientId: client.id,
    today,
    monthsCount: windowMonths,
  });
  const periodBookkeeping = (scoped.bookkeepingEntries || []).filter(
    (b) => b.cli === client.id && monthsSet.has(b.data.slice(0, 7)),
  );
  const entradasSource =
    periodBookkeeping.length > 0
      ? periodBookkeeping
          .filter((b) => b.tipo === 'entrada')
          .map((b) => ({ categoria: b.categoria || 'Receitas / Entradas', valor: b.valor }))
      : scoped.l
          .filter((l) => l.tipo === 'r' && monthsSet.has((l.pago || l.venc).slice(0, 7)))
          .map((l) => ({ categoria: 'Recebimentos / Honorários', valor: l.valor }));

  const saidasSource =
    periodBookkeeping.length > 0
      ? periodBookkeeping
          .filter((b) => b.tipo === 'saida')
          .map((b) => ({ categoria: b.categoria || 'Despesas / Saídas', valor: b.valor }))
      : scoped.l
          .filter((l) => l.tipo === 'p' && monthsSet.has((l.pago || l.venc).slice(0, 7)))
          .map((l) => ({ categoria: l.forn || 'Despesas / Fornecedores', valor: l.valor }));

  const topEntradasCategories = buildCategoryBreakdown(entradasSource, 'entrada');
  const topSaidasCategories = buildCategoryBreakdown(saidasSource, 'saida');

  // 2. Obrigações Fiscais Pendentes (strictly for this company)
  const existingReminders = (scoped.taxReminders || []).filter((r) => r.cli === client.id);
  const effectiveReminders =
    existingReminders.length > 0
      ? existingReminders
      : createDefaultClientTaxReminders(
          client.id,
          [],
          'all',
          false,
          resolveTaxDefaultTemplates(state.config.taxDefaults),
        );

  const clientDocs: DocumentItem[] = (scoped.d || []).filter((d) => d.cli === client.id);
  const toleranceDays = state.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS;
  const taxSummary = buildClientTaxAlertSummary(
    effectiveReminders,
    client.id,
    clientDocs,
    today,
    30,
    toleranceDays,
  );

  const pendingItems: ConsolidatedFiscalObligationRow[] = [];

  for (const ev of taxSummary.evaluated) {
    if (ev.urgency === 'quitado' || ev.urgency === 'inativo') continue;
    const mappedUrgency: ConsolidatedFiscalObligationRow['urgencia'] =
      ev.urgency === 'vencido'
        ? 'vencido'
        : ev.urgency === 'vence_hoje'
          ? 'vence_hoje'
          : ev.urgency === 'proximo'
            ? 'proximo'
            : 'pendente';
    pendingItems.push({
      id: `rem-${ev.reminder.id}`,
      origem: 'Imposto Recorrente',
      codigo: ev.reminder.codigo,
      nome: ev.reminder.nome,
      competencia: formatReference(ev.competence),
      vencimentoIso: ev.dueDateIso,
      vencimentoFormatado: formatDate(ev.dueDateIso),
      urgencia: mappedUrgency,
      situacaoLabel: formatTaxCountdown(ev.daysRemaining, ev.businessDaysRemaining),
      valorEstimado: Number(ev.reminder.valorEstimado || 0),
      observacao: ev.legalAdjusted
        ? `Prazo ${ev.adjustmentReason || 'ajustado'} (nominal ${formatDate(ev.nominalDueDateIso)})`
        : ev.reminder.observacao,
    });
  }

  // Open tax guides uploaded for this company
  const openGuides = clientDocs.filter((d) => getDocCategory(d) === 'guia' && d.gst !== 'g');
  for (const guide of openGuides) {
    const dueIso = guide.venc || guide.data || today;
    const isOverdue = Boolean(guide.venc && guide.venc < today);
    const isToday = Boolean(guide.venc && guide.venc === today);
    pendingItems.push({
      id: `guide-${guide.id}`,
      origem: 'Guia Fiscal',
      codigo: 'GUIA',
      nome: guide.nome,
      competencia: formatReference(guide.ref || competence),
      vencimentoIso: dueIso,
      vencimentoFormatado: formatDate(dueIso),
      urgencia: isOverdue ? 'vencido' : isToday ? 'vence_hoje' : 'pendente',
      situacaoLabel: isOverdue ? 'Guia vencida' : isToday ? 'Vence hoje' : 'Guia em aberto',
      valorEstimado: Number(guide.valor || 0),
      observacao: guide.desc,
    });
  }

  // Pending fiscal/accounting recurring tasks explicitly assigned to this company (or all companies)
  const pendingFiscalTasks = (state.recurringTasks || [])
    .filter(
      (t) =>
        t.ativo &&
        (t.cli === client.id || t.cli === '__all__') &&
        (t.categoria === 'fiscal' || t.categoria === 'contabil'),
    )
    .map((task) => ({
      task,
      evalRes: evaluateRecurringTaskStatus(task, today),
    }))
    .filter(({ evalRes }) => !evalRes.isCompleted);

  for (const { task, evalRes } of pendingFiscalTasks) {
    const urg: ConsolidatedFiscalObligationRow['urgencia'] =
      evalRes.status === 'vencido'
        ? 'vencido'
        : evalRes.status === 'vence_hoje'
          ? 'vence_hoje'
          : evalRes.status === 'proximo'
            ? 'proximo'
            : 'pendente';
    pendingItems.push({
      id: `task-${task.id}`,
      origem: 'Rotina Fiscal',
      codigo: task.categoria.toUpperCase(),
      nome: task.titulo,
      competencia: formatReference(competence),
      vencimentoIso: evalRes.dueDate,
      vencimentoFormatado: formatDate(evalRes.dueDate),
      urgencia: urg,
      situacaoLabel: evalRes.statusLabel,
      valorEstimado: 0,
      observacao: task.descricao,
    });
  }

  pendingItems.sort((a, b) => {
    const uDiff = URGENCY_ORDER[a.urgencia] - URGENCY_ORDER[b.urgencia];
    if (uDiff !== 0) return uDiff;
    return a.vencimentoIso.localeCompare(b.vencimentoIso);
  });

  const overdueCount = pendingItems.filter((i) => i.urgencia === 'vencido').length;
  const dueTodayCount = pendingItems.filter((i) => i.urgencia === 'vence_hoje').length;
  const upcomingCount = pendingItems.filter((i) => i.urgencia === 'proximo').length;
  const estimatedPendingTotal = roundCurrency(
    pendingItems.reduce((acc, i) => acc + Number(i.valorEstimado || 0), 0),
  );
  const openGuidesTotal = roundCurrency(
    openGuides.reduce((acc, g) => acc + Number(g.valor || 0), 0),
  );

  // 3. Resumo de Honorários da Empresa (strictly for this company)
  const planById = new Map<string, string>((state.pl || []).map((p) => [p.id, p.nome]));
  const clientContracts = (scoped.m || []).filter((m) => m.cli === client.id);
  const clientReceivables = (scoped.l || []).filter((l) => l.tipo === 'r' && l.cli === client.id);
  const clientInfo = getClientInfo(client, clientReceivables, today);

  const contractRows: ConsolidatedFeeContractRow[] = clientContracts.map((m) => {
    const linkedEntries = clientReceivables.filter((l) => l.mid === m.id);
    const paidCount = linkedEntries.filter((l) => Boolean(l.pago)).length;
    const openAmt = roundCurrency(
      linkedEntries.reduce((acc, l) => acc + getEntryRemainingAmount(l), 0),
    );
    const ativo = client.st !== 'inativo' && (!m.fim || m.fim >= today);
    return {
      id: m.id,
      planName: (m.pl && planById.get(m.pl)) || 'Plano Personalizado',
      desc: m.desc || 'Honorários Mensais',
      valorMensal: Number(m.valor || 0),
      diaVencimento: m.dia,
      fim: m.fim || '',
      parcelasPagas: paidCount,
      totalParcelas: linkedEntries.length,
      saldoAberto: openAmt,
      ativo,
    };
  });

  const activeContracts = contractRows.filter((c) => c.ativo);
  const mrrContratual = roundCurrency(
    activeContracts.reduce((acc, c) => acc + c.valorMensal, 0),
  );

  const monthlyHistory: ConsolidatedFeeMonthRow[] = months.map((ym) => {
    const dueEntries = clientReceivables.filter((l) => l.venc.startsWith(ym));
    const previsto = sumValues(dueEntries);
    let pago = 0;
    clientReceivables.forEach((l) => {
      getEntryRealizedEntries(l).forEach((b) => {
        if (typeof b.data === 'string' && b.data.startsWith(ym)) {
          pago = roundCurrency(pago + Number(b.valor || 0));
        }
      });
    });
    const emAberto = roundCurrency(
      dueEntries.reduce((acc, l) => acc + getEntryRemainingAmount(l), 0),
    );
    return {
      month: ym,
      shortLabel: monthLabel(ym),
      previsto,
      pago,
      emAberto,
    };
  });

  const totalPrevistoPeriodo = roundCurrency(
    monthlyHistory.reduce((acc, m) => acc + m.previsto, 0),
  );
  const totalPagoPeriodo = roundCurrency(
    monthlyHistory.reduce((acc, m) => acc + m.pago, 0),
  );
  const taxaRealizacaoPct =
    totalPrevistoPeriodo > 0
      ? Math.round((totalPagoPeriodo / totalPrevistoPeriodo) * 1000) / 10
      : null;

  const openInstallments: ConsolidatedOpenFeeEntryRow[] = clientReceivables
    .map((l) => {
      const rem = getEntryRemainingAmount(l);
      if (rem <= 0) return null;
      return {
        id: l.id,
        vencimentoIso: l.venc,
        vencimentoFormatado: formatDate(l.venc),
        desc: l.desc,
        valorTotal: Number(l.valor || 0),
        saldoAberto: rem,
        atrasado: l.venc < today,
      };
    })
    .filter((item): item is ConsolidatedOpenFeeEntryRow => item !== null)
    .sort((a, b) => a.vencimentoIso.localeCompare(b.vencimentoIso));

  const totalEmAberto = roundCurrency(
    openInstallments.reduce((acc, i) => acc + i.saldoAberto, 0),
  );
  const totalEmAtraso = roundCurrency(
    openInstallments
      .filter((i) => i.atrasado)
      .reduce((acc, i) => acc + i.saldoAberto, 0),
  );

  // Punctuality across paid receivables
  const paidReceivables = clientReceivables.filter((l) => Boolean(l.pago));
  const paidOnTime = paidReceivables.filter((l) => l.pago && l.pago <= l.venc).length;
  const pontualidadePct =
    paidReceivables.length > 0
      ? Math.round((paidOnTime / paidReceivables.length) * 100)
      : null;

  return {
    client,
    officeName: state.config.prest.nome || 'APEX Inteligência Empresarial LTDA',
    today,
    competence,
    competenceLabel: monthLabel(competence),
    windowMonths,
    periodLabel,
    includeCashFlow,
    includeFiscalObligations,
    includeHonorarios,
    regimeLabel:
      TAX_REGIME_LABELS[client.regime || 'simples_nacional'] || 'Simples Nacional',
    portalAtivo: Boolean(client.pt?.on),
    cashFlow: {
      trend: cashFlowTrend,
      topEntradasCategories,
      topSaidasCategories,
    },
    fiscal: {
      pendingItems,
      totalPendingCount: pendingItems.length,
      overdueCount,
      dueTodayCount,
      upcomingCount,
      settledInCompetenceCount: taxSummary.settledCount,
      estimatedPendingTotal,
      openGuidesCount: openGuides.length,
      openGuidesTotal,
    },
    honorarios: {
      mrrContratual,
      activeContractsCount: activeContracts.length,
      totalPrevistoPeriodo,
      totalPagoPeriodo,
      totalEmAberto,
      totalEmAtraso,
      taxaRealizacaoPct,
      pontualidadePct,
      situacaoLabel: SIT_LABELS[clientInfo.sit],
      contracts: contractRows,
      monthlyHistory,
      openInstallments,
    },
  };
};
