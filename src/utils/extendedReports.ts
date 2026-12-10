import {
  AppState,
  Client,
  Contract,
  LedgerEntry,
  QuoteStatus,
  RecurringTaskCategory,
  SatisfactionCategory,
} from '../types/apex';
import {
  getClientInfo,
  getClientName,
  getDocCategory,
  getEntryPlanId,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  getValidityInfo,
  roundCurrency,
  sumValues,
} from './finance';
import { monthLabel, todayIso } from './format';
import { isIntercompanyEntry } from './intercompany';
import { isSelfOfficeClient } from './selfOfficeClient';

const roundPct1 = (value: number): number => Math.round(value * 10) / 10;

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

export const shortMonthLabel = (ym: string): string => {
  const [year, month] = ym.split('-');
  const idx = Number(month) - 1;
  if (!Number.isFinite(idx) || idx < 0 || idx > 11) return ym;
  return `${PT_MONTH_SHORT[idx]}/${year.slice(2)}`;
};

export const buildHorizonMonths = (
  baseMonths: string[],
  horizon: 'filtro' | '6m' | '12m' | 'ano_atual',
  refToday = todayIso(),
): string[] => {
  if (horizon === 'filtro' && baseMonths.length > 0) {
    return baseMonths;
  }
  const refYear = Number(refToday.slice(0, 4)) || new Date().getFullYear();
  const refMonth = Number(refToday.slice(5, 7)) || 1;
  if (horizon === 'ano_atual') {
    return Array.from({ length: 12 }, (_, idx) => `${refYear}-${String(idx + 1).padStart(2, '0')}`);
  }
  const count = horizon === '12m' ? 12 : 6;
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(refYear, refMonth - 1 - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
};

// ---------------------------------------------------------------------------
// 1. ANÁLISE DE HONORÁRIOS (PROJETADO VS REALIZADO)
// ---------------------------------------------------------------------------

export interface HonorariosMonthRow {
  month: string;
  shortLabel: string;
  fullLabel: string;
  activeContractsCount: number;
  projetadoContratos: number;
  faturadoParcelas: number;
  faturadoAvulso: number;
  projetadoTotal: number;
  realizadoContratos: number;
  realizadoAvulso: number;
  realizadoTotal: number;
  emAbertoMes: number;
  variacao: number;
  taxaRealizacaoPct: number | null;
}

export interface HonorariosPlanRow {
  planId: string;
  planName: string;
  activeContracts: number;
  mrrProjetado: number;
  projetadoPeriodo: number;
  realizadoPeriodo: number;
  emAbertoPeriodo: number;
  variacao: number;
  taxaRealizacaoPct: number | null;
  ticketMedio: number;
  shareProjetadoPct: number;
}

export interface HonorariosContractRow {
  contractId: string;
  clientId: string;
  clientName: string;
  planId: string;
  planName: string;
  valorMensal: number;
  diaVenc: number;
  fim: string;
  mesesAtivosNoPeriodo: number;
  projetadoPeriodo: number;
  realizadoPeriodo: number;
  emAberto: number;
  variacao: number;
  taxaRealizacaoPct: number | null;
}

export interface HonorariosAnalysisReport {
  months: string[];
  lo: string;
  hi: string;
  mrrAtivo: number;
  arrProjetado: number;
  contratosAtivos: number;
  planosComContratos: number;
  ticketMedioContrato: number;
  totalProjetadoContratos: number;
  totalFaturadoAvulso: number;
  totalProjetadoPeriodo: number;
  totalRealizadoContratos: number;
  totalRealizadoAvulso: number;
  totalRealizadoPeriodo: number;
  totalEmAbertoPeriodo: number;
  variacaoTotal: number;
  taxaRealizacaoGeralPct: number | null;
  melhorMes: HonorariosMonthRow | null;
  menorAderenciaMes: HonorariosMonthRow | null;
  monthlyRows: HonorariosMonthRow[];
  byPlan: HonorariosPlanRow[];
  byContract: HonorariosContractRow[];
}

export interface HonorariosAnalysisOptions {
  months: string[];
  personFilter?: string;
  planFilter?: string;
  methodFilter?: string;
}

const isContractActiveInMonth = (contract: Contract, ym: string, clients: Client[]): boolean => {
  const client = clients.find((c) => c.id === contract.cli);
  if (client && client.st === 'inativo') return false;
  if (contract.fim && contract.fim.slice(0, 7) < ym) return false;
  return true;
};

export const buildHonorariosAnalysisReport = (
  state: AppState,
  options: HonorariosAnalysisOptions,
  refToday = todayIso(),
): HonorariosAnalysisReport => {
  const months =
    options.months.length > 0 ? options.months : buildHorizonMonths([], '6m', refToday);
  const lo = `${months[0]}-01`;
  const hi = `${months[months.length - 1]}-31`;
  const selectedClientId = options.personFilter?.startsWith('c:')
    ? options.personFilter.slice(2)
    : '';
  const isSupplierFilter = Boolean(options.personFilter?.startsWith('f:'));

  const planNameById = new Map<string, string>(state.pl.map((p) => [p.id, p.nome]));
  const contractsById = new Map<string, Contract>(state.m.map((m) => [m.id, m]));

  // Active/matching contracts under filters (exclude APEX self-contract in consolidated office view)
  const clientsById = new Map(state.c.map((c) => [c.id, c]));
  const scopedContracts = isSupplierFilter
    ? []
    : state.m.filter((m) => {
        if (selectedClientId) {
          if (m.cli !== selectedClientId) return false;
        } else {
          const owner = clientsById.get(m.cli);
          if (owner && isSelfOfficeClient(owner)) return false;
        }
        if (options.planFilter) {
          if (options.planFilter === '-' ? Boolean(m.pl) : m.pl !== options.planFilter) {
            return false;
          }
        }
        return true;
      });

  // Receivable entries under filters (eliminate intercompany self-billing in consolidated office view)
  const scopedReceivables: LedgerEntry[] = isSupplierFilter
    ? []
    : state.l.filter((l) => {
        if (l.tipo !== 'r') return false;
        if (!selectedClientId && isIntercompanyEntry(l, state.c)) return false;
        if (selectedClientId && l.cli !== selectedClientId) return false;
        if (options.planFilter) {
          const pid = getEntryPlanId(l, state.m);
          if (options.planFilter === '-' ? Boolean(pid) : pid !== options.planFilter) {
            return false;
          }
        }
        if (options.methodFilter) {
          const hasMethod =
            (l.forma || '') === options.methodFilter ||
            getEntryRealizedEntries(l).some((b) => b.forma === options.methodFilter);
          if (!hasMethod) return false;
        }
        return true;
      });

  const currentYm = refToday.slice(0, 7);
  const currentlyActiveContracts = scopedContracts.filter((m) =>
    isContractActiveInMonth(m, currentYm, state.c),
  );
  const mrrAtivo = roundCurrency(
    currentlyActiveContracts.reduce((sum, m) => sum + (Number(m.valor) || 0), 0),
  );
  const arrProjetado = roundCurrency(mrrAtivo * 12);
  const contratosAtivos = currentlyActiveContracts.length;
  const ticketMedioContrato =
    contratosAtivos > 0 ? roundCurrency(mrrAtivo / contratosAtivos) : 0;

  // Build monthly series
  const monthlyRows: HonorariosMonthRow[] = months.map((ym) => {
    const activeInMonth = scopedContracts.filter((m) =>
      isContractActiveInMonth(m, ym, state.c),
    );
    const projetadoContratos = roundCurrency(
      activeInMonth.reduce((sum, m) => sum + (Number(m.valor) || 0), 0),
    );

    const dueInMonth = scopedReceivables.filter((l) => l.venc.startsWith(ym));
    const faturadoParcelas = sumValues(dueInMonth);
    const faturadoAvulso = sumValues(
      dueInMonth.filter((l) => !l.mid || !contractsById.has(l.mid)),
    );
    const projetadoTotal = roundCurrency(projetadoContratos + faturadoAvulso);

    let realizadoContratos = 0;
    let realizadoAvulso = 0;
    scopedReceivables.forEach((l) => {
      const isContractEntry = Boolean(l.mid && contractsById.has(l.mid));
      getEntryRealizedEntries(l).forEach((b) => {
        if (typeof b.data !== 'string' || !b.data.startsWith(ym)) return;
        if (options.methodFilter && b.forma !== options.methodFilter) return;
        if (isContractEntry) {
          realizadoContratos = roundCurrency(realizadoContratos + (Number(b.valor) || 0));
        } else {
          realizadoAvulso = roundCurrency(realizadoAvulso + (Number(b.valor) || 0));
        }
      });
    });

    const realizadoTotal = roundCurrency(realizadoContratos + realizadoAvulso);
    const emAbertoMes = roundCurrency(
      dueInMonth.reduce((sum, l) => sum + getEntryRemainingAmount(l), 0),
    );
    const variacao = roundCurrency(realizadoTotal - projetadoTotal);
    const taxaRealizacaoPct =
      projetadoTotal > 0 ? roundPct1((realizadoTotal / projetadoTotal) * 100) : null;

    return {
      month: ym,
      shortLabel: shortMonthLabel(ym),
      fullLabel: monthLabel(ym),
      activeContractsCount: activeInMonth.length,
      projetadoContratos,
      faturadoParcelas,
      faturadoAvulso,
      projetadoTotal,
      realizadoContratos,
      realizadoAvulso,
      realizadoTotal,
      emAbertoMes,
      variacao,
      taxaRealizacaoPct,
    };
  });

  // Breakdown by Plan
  const planAcc = new Map<
    string,
    {
      planId: string;
      planName: string;
      activeContracts: number;
      mrrProjetado: number;
      projetadoPeriodo: number;
      realizadoPeriodo: number;
      emAbertoPeriodo: number;
    }
  >();

  const ensurePlan = (planId: string, planName: string) => {
    let bucket = planAcc.get(planId);
    if (!bucket) {
      bucket = {
        planId,
        planName,
        activeContracts: 0,
        mrrProjetado: 0,
        projetadoPeriodo: 0,
        realizadoPeriodo: 0,
        emAbertoPeriodo: 0,
      };
      planAcc.set(planId, bucket);
    }
    return bucket;
  };

  scopedContracts.forEach((m) => {
    const pid = m.pl || '__sem_plano__';
    const pname = m.pl ? planNameById.get(m.pl) || 'Plano removido' : 'Contrato personalizado';
    const bucket = ensurePlan(pid, pname);
    if (isContractActiveInMonth(m, currentYm, state.c)) {
      bucket.activeContracts += 1;
      bucket.mrrProjetado = roundCurrency(bucket.mrrProjetado + (Number(m.valor) || 0));
    }
    const activeMonthsCount = months.filter((ym) =>
      isContractActiveInMonth(m, ym, state.c),
    ).length;
    bucket.projetadoPeriodo = roundCurrency(
      bucket.projetadoPeriodo + activeMonthsCount * (Number(m.valor) || 0),
    );
  });

  scopedReceivables.forEach((l) => {
    const rawPid = getEntryPlanId(l, state.m);
    const isAvulso = !l.mid || !contractsById.has(l.mid);
    const pid = rawPid || (isAvulso ? '__avulso__' : '__sem_plano__');
    const pname = rawPid
      ? planNameById.get(rawPid) || 'Plano removido'
      : isAvulso
        ? 'Serviços avulsos'
        : 'Contrato personalizado';
    const bucket = ensurePlan(pid, pname);

    if (isAvulso && l.venc >= lo && l.venc <= hi) {
      bucket.projetadoPeriodo = roundCurrency(bucket.projetadoPeriodo + (Number(l.valor) || 0));
    }
    if (l.venc >= lo && l.venc <= hi) {
      bucket.emAbertoPeriodo = roundCurrency(bucket.emAbertoPeriodo + getEntryRemainingAmount(l));
    }
    getEntryRealizedEntries(l).forEach((b) => {
      if (typeof b.data !== 'string' || b.data < lo || b.data > hi) return;
      if (options.methodFilter && b.forma !== options.methodFilter) return;
      bucket.realizadoPeriodo = roundCurrency(bucket.realizadoPeriodo + (Number(b.valor) || 0));
    });
  });

  const totalPlanProjetado = roundCurrency(
    [...planAcc.values()].reduce((sum, p) => sum + p.projetadoPeriodo, 0),
  );

  const byPlan: HonorariosPlanRow[] = [...planAcc.values()]
    .filter((p) => p.projetadoPeriodo > 0 || p.realizadoPeriodo > 0 || p.activeContracts > 0)
    .map((p) => {
      const variacao = roundCurrency(p.realizadoPeriodo - p.projetadoPeriodo);
      const taxaRealizacaoPct =
        p.projetadoPeriodo > 0 ? roundPct1((p.realizadoPeriodo / p.projetadoPeriodo) * 100) : null;
      const ticketMedio =
        p.activeContracts > 0 ? roundCurrency(p.mrrProjetado / p.activeContracts) : 0;
      const shareProjetadoPct =
        totalPlanProjetado > 0 ? roundPct1((p.projetadoPeriodo / totalPlanProjetado) * 100) : 0;
      return {
        ...p,
        variacao,
        taxaRealizacaoPct,
        ticketMedio,
        shareProjetadoPct,
      };
    })
    .sort((a, b) => b.projetadoPeriodo - a.projetadoPeriodo || b.realizadoPeriodo - a.realizadoPeriodo);

  // Breakdown by Client Contract
  const byContract: HonorariosContractRow[] = scopedContracts
    .map((m) => {
      const mesesAtivosNoPeriodo = months.filter((ym) =>
        isContractActiveInMonth(m, ym, state.c),
      ).length;
      const projetadoPeriodo = roundCurrency(mesesAtivosNoPeriodo * (Number(m.valor) || 0));
      const contractEntries = scopedReceivables.filter((l) => l.mid === m.id);
      const realizadoPeriodo = roundCurrency(
        contractEntries.reduce(
          (sum, l) =>
            sum +
            getEntryRealizedEntries(l)
              .filter(
                (b) =>
                  typeof b.data === 'string' &&
                  b.data >= lo &&
                  b.data <= hi &&
                  (!options.methodFilter || b.forma === options.methodFilter),
              )
              .reduce((s, b) => s + (Number(b.valor) || 0), 0),
          0,
        ),
      );
      const emAberto = roundCurrency(
        contractEntries
          .filter((l) => l.venc >= lo && l.venc <= hi)
          .reduce((sum, l) => sum + getEntryRemainingAmount(l), 0),
      );
      const variacao = roundCurrency(realizadoPeriodo - projetadoPeriodo);
      const taxaRealizacaoPct =
        projetadoPeriodo > 0 ? roundPct1((realizadoPeriodo / projetadoPeriodo) * 100) : null;
      return {
        contractId: m.id,
        clientId: m.cli,
        clientName: getClientName(state.c, m.cli),
        planId: m.pl || '',
        planName: m.pl ? planNameById.get(m.pl) || 'Plano removido' : 'Personalizado',
        valorMensal: roundCurrency(Number(m.valor) || 0),
        diaVenc: m.dia,
        fim: m.fim || '',
        mesesAtivosNoPeriodo,
        projetadoPeriodo,
        realizadoPeriodo,
        emAberto,
        variacao,
        taxaRealizacaoPct,
      };
    })
    .sort((a, b) => b.projetadoPeriodo - a.projetadoPeriodo || a.clientName.localeCompare(b.clientName, 'pt-BR'));

  const totalProjetadoContratos = roundCurrency(
    monthlyRows.reduce((sum, r) => sum + r.projetadoContratos, 0),
  );
  const totalFaturadoAvulso = roundCurrency(
    monthlyRows.reduce((sum, r) => sum + r.faturadoAvulso, 0),
  );
  const totalProjetadoPeriodo = roundCurrency(
    monthlyRows.reduce((sum, r) => sum + r.projetadoTotal, 0),
  );
  const totalRealizadoContratos = roundCurrency(
    monthlyRows.reduce((sum, r) => sum + r.realizadoContratos, 0),
  );
  const totalRealizadoAvulso = roundCurrency(
    monthlyRows.reduce((sum, r) => sum + r.realizadoAvulso, 0),
  );
  const totalRealizadoPeriodo = roundCurrency(
    monthlyRows.reduce((sum, r) => sum + r.realizadoTotal, 0),
  );
  const totalEmAbertoPeriodo = roundCurrency(
    monthlyRows.reduce((sum, r) => sum + r.emAbertoMes, 0),
  );
  const variacaoTotal = roundCurrency(totalRealizadoPeriodo - totalProjetadoPeriodo);
  const taxaRealizacaoGeralPct =
    totalProjetadoPeriodo > 0
      ? roundPct1((totalRealizadoPeriodo / totalProjetadoPeriodo) * 100)
      : null;

  const monthsWithData = monthlyRows.filter((r) => r.projetadoTotal > 0 || r.realizadoTotal > 0);
  const melhorMes =
    monthsWithData.length > 0
      ? monthsWithData.reduce(
          (best, r) => (r.realizadoTotal > best.realizadoTotal ? r : best),
          monthsWithData[0],
        )
      : null;
  const monthsWithProjection = monthlyRows.filter((r) => r.taxaRealizacaoPct !== null);
  const menorAderenciaMes =
    monthsWithProjection.length > 0
      ? monthsWithProjection.reduce(
          (worst, r) =>
            (r.taxaRealizacaoPct as number) < (worst.taxaRealizacaoPct as number) ? r : worst,
          monthsWithProjection[0],
        )
      : null;

  const planosComContratos = byPlan.filter(
    (p) => p.activeContracts > 0 && p.planId !== '__avulso__',
  ).length;

  return {
    months,
    lo,
    hi,
    mrrAtivo,
    arrProjetado,
    contratosAtivos,
    planosComContratos,
    ticketMedioContrato,
    totalProjetadoContratos,
    totalFaturadoAvulso,
    totalProjetadoPeriodo,
    totalRealizadoContratos,
    totalRealizadoAvulso,
    totalRealizadoPeriodo,
    totalEmAbertoPeriodo,
    variacaoTotal,
    taxaRealizacaoGeralPct,
    melhorMes,
    menorAderenciaMes,
    monthlyRows,
    byPlan,
    byContract,
  };
};

// ---------------------------------------------------------------------------
// 2. RELATÓRIO FISCAL, CONTÁBIL E LIVRO CAIXA
// ---------------------------------------------------------------------------

export interface FiscalClientRow {
  clientId: string;
  clientName: string;
  notasEntradaCount: number;
  notasEntradaTotal: number;
  notasSaidaCount: number;
  notasSaidaTotal: number;
  impostosDestacados: number;
  livroCaixaEntradas: number;
  livroCaixaSaidas: number;
  livroCaixaSaldo: number;
  lancamentosContabeis: number;
  obrigacoesAtivas: number;
  obrigacoesPagasMes: number;
  estoqueValorTotal: number;
  meiReceitaTotal: number;
}

export interface FiscalAccountingReport {
  totalNotasCount: number;
  totalNFeCount: number;
  totalNFSeCount: number;
  totalEntradasFiscais: number;
  totalSaidasFiscais: number;
  totalImpostosDestacados: number;
  impostosDetalhados: {
    icms: number;
    ipi: number;
    pis: number;
    cofins: number;
    iss: number;
    ir: number;
    csll: number;
    inss: number;
  };
  livroCaixaCount: number;
  livroCaixaEntradas: number;
  livroCaixaSaidas: number;
  livroCaixaSaldo: number;
  journalEntriesCount: number;
  journalTotalDebitos: number;
  journalTotalCreditos: number;
  taxRemindersTotal: number;
  taxRemindersPagosMesAtual: number;
  taxRemindersPendentesMesAtual: number;
  inventoryItemsCount: number;
  inventoryTotalValue: number;
  meiReportsCount: number;
  meiTotalRevenue: number;
  byClient: FiscalClientRow[];
}

export const buildFiscalAccountingReport = (
  state: AppState,
  clientIdFilter = '',
  lo = '',
  hi = '',
  refToday = todayIso(),
): FiscalAccountingReport => {
  const currentYm = refToday.slice(0, 7);
  const inDateRange = (dateStr?: string) => {
    if (!dateStr) return true;
    const d = dateStr.length === 7 ? `${dateStr}-01` : dateStr.slice(0, 10);
    if (lo && d < lo) return false;
    if (hi && d > hi) return false;
    return true;
  };

  const invoices = (state.fiscalInvoices || []).filter(
    (inv) => (!clientIdFilter || inv.cli === clientIdFilter) && inDateRange(inv.dataEmissao),
  );
  const bookkeeping = (state.bookkeepingEntries || []).filter(
    (b) => (!clientIdFilter || b.cli === clientIdFilter) && inDateRange(b.data),
  );
  const journals = (state.journalEntries || []).filter(
    (j) => (!clientIdFilter || j.cli === clientIdFilter) && inDateRange(j.data),
  );
  const taxReminders = (state.taxReminders || []).filter(
    (t) => t.ativo && (!clientIdFilter || t.cli === clientIdFilter),
  );
  const inventory = (state.inventoryItems || []).filter(
    (item) => !clientIdFilter || item.cli === clientIdFilter,
  );
  const meiReports = (state.meiMonthlyReports || []).filter(
    (m) => (!clientIdFilter || m.cli === clientIdFilter) && inDateRange(m.competencia),
  );

  const clientMap = new Map<string, FiscalClientRow>();
  const ensureClient = (cid: string): FiscalClientRow => {
    let row = clientMap.get(cid);
    if (!row) {
      row = {
        clientId: cid,
        clientName: getClientName(state.c, cid),
        notasEntradaCount: 0,
        notasEntradaTotal: 0,
        notasSaidaCount: 0,
        notasSaidaTotal: 0,
        impostosDestacados: 0,
        livroCaixaEntradas: 0,
        livroCaixaSaidas: 0,
        livroCaixaSaldo: 0,
        lancamentosContabeis: 0,
        obrigacoesAtivas: 0,
        obrigacoesPagasMes: 0,
        estoqueValorTotal: 0,
        meiReceitaTotal: 0,
      };
      clientMap.set(cid, row);
    }
    return row;
  };

  const impostos = { icms: 0, ipi: 0, pis: 0, cofins: 0, iss: 0, ir: 0, csll: 0, inss: 0 };
  let totalNFeCount = 0;
  let totalNFSeCount = 0;
  let totalEntradasFiscais = 0;
  let totalSaidasFiscais = 0;

  invoices.forEach((inv) => {
    const row = ensureClient(inv.cli);
    if (inv.modeloXml === 'NFe') totalNFeCount += 1;
    else totalNFSeCount += 1;
    const total = Number(inv.valorTotal) || 0;
    if (inv.direcao === 'entrada') {
      row.notasEntradaCount += 1;
      row.notasEntradaTotal = roundCurrency(row.notasEntradaTotal + total);
      totalEntradasFiscais = roundCurrency(totalEntradasFiscais + total);
    } else {
      row.notasSaidaCount += 1;
      row.notasSaidaTotal = roundCurrency(row.notasSaidaTotal + total);
      totalSaidasFiscais = roundCurrency(totalSaidasFiscais + total);
    }
    const taxSum = roundCurrency(
      (Number(inv.vICMS) || 0) +
        (Number(inv.vIPI) || 0) +
        (Number(inv.vPIS) || 0) +
        (Number(inv.vCOFINS) || 0) +
        (Number(inv.vISS) || 0) +
        (Number(inv.vIR) || 0) +
        (Number(inv.vCSLL) || 0) +
        (Number(inv.vINSS) || 0),
    );
    row.impostosDestacados = roundCurrency(row.impostosDestacados + taxSum);
    impostos.icms = roundCurrency(impostos.icms + (Number(inv.vICMS) || 0));
    impostos.ipi = roundCurrency(impostos.ipi + (Number(inv.vIPI) || 0));
    impostos.pis = roundCurrency(impostos.pis + (Number(inv.vPIS) || 0));
    impostos.cofins = roundCurrency(impostos.cofins + (Number(inv.vCOFINS) || 0));
    impostos.iss = roundCurrency(impostos.iss + (Number(inv.vISS) || 0));
    impostos.ir = roundCurrency(impostos.ir + (Number(inv.vIR) || 0));
    impostos.csll = roundCurrency(impostos.csll + (Number(inv.vCSLL) || 0));
    impostos.inss = roundCurrency(impostos.inss + (Number(inv.vINSS) || 0));
  });

  let livroCaixaEntradas = 0;
  let livroCaixaSaidas = 0;
  bookkeeping.forEach((b) => {
    const row = ensureClient(b.cli);
    const val = Number(b.valor) || 0;
    if (b.tipo === 'entrada') {
      row.livroCaixaEntradas = roundCurrency(row.livroCaixaEntradas + val);
      livroCaixaEntradas = roundCurrency(livroCaixaEntradas + val);
    } else {
      row.livroCaixaSaidas = roundCurrency(row.livroCaixaSaidas + val);
      livroCaixaSaidas = roundCurrency(livroCaixaSaidas + val);
    }
    row.livroCaixaSaldo = roundCurrency(row.livroCaixaEntradas - row.livroCaixaSaidas);
  });

  let journalTotalDebitos = 0;
  let journalTotalCreditos = 0;
  journals.forEach((j) => {
    const row = ensureClient(j.cli);
    row.lancamentosContabeis += 1;
    (j.lines || []).forEach((line) => {
      const val = Number(line.valor) || 0;
      if (line.tipo === 'D') journalTotalDebitos = roundCurrency(journalTotalDebitos + val);
      else journalTotalCreditos = roundCurrency(journalTotalCreditos + val);
    });
  });

  let taxRemindersPagosMesAtual = 0;
  taxReminders.forEach((t) => {
    const row = ensureClient(t.cli);
    row.obrigacoesAtivas += 1;
    if ((t.competenciasPagas || []).includes(currentYm)) {
      row.obrigacoesPagasMes += 1;
      taxRemindersPagosMesAtual += 1;
    }
  });

  let inventoryTotalValue = 0;
  inventory.forEach((item) => {
    const row = ensureClient(item.cli);
    const itemVal = roundCurrency((Number(item.quantidade) || 0) * (Number(item.valorUnitario) || 0));
    row.estoqueValorTotal = roundCurrency(row.estoqueValorTotal + itemVal);
    inventoryTotalValue = roundCurrency(inventoryTotalValue + itemVal);
  });

  let meiTotalRevenue = 0;
  meiReports.forEach((m) => {
    const row = ensureClient(m.cli);
    const rev = roundCurrency(
      (Number(m.comercioSemNf) || 0) +
        (Number(m.comercioComNf) || 0) +
        (Number(m.industriaSemNf) || 0) +
        (Number(m.industriaComNf) || 0) +
        (Number(m.servicosSemNf) || 0) +
        (Number(m.servicosComNf) || 0),
    );
    row.meiReceitaTotal = roundCurrency(row.meiReceitaTotal + rev);
    meiTotalRevenue = roundCurrency(meiTotalRevenue + rev);
  });

  const totalImpostosDestacados = roundCurrency(
    Object.values(impostos).reduce((s, v) => s + v, 0),
  );

  const byClient = [...clientMap.values()].sort(
    (a, b) =>
      b.notasSaidaTotal +
      b.livroCaixaEntradas -
      (a.notasSaidaTotal + a.livroCaixaEntradas) ||
      a.clientName.localeCompare(b.clientName, 'pt-BR'),
  );

  return {
    totalNotasCount: invoices.length,
    totalNFeCount,
    totalNFSeCount,
    totalEntradasFiscais,
    totalSaidasFiscais,
    totalImpostosDestacados,
    impostosDetalhados: impostos,
    livroCaixaCount: bookkeeping.length,
    livroCaixaEntradas,
    livroCaixaSaidas,
    livroCaixaSaldo: roundCurrency(livroCaixaEntradas - livroCaixaSaidas),
    journalEntriesCount: journals.length,
    journalTotalDebitos,
    journalTotalCreditos,
    taxRemindersTotal: taxReminders.length,
    taxRemindersPagosMesAtual,
    taxRemindersPendentesMesAtual: Math.max(0, taxReminders.length - taxRemindersPagosMesAtual),
    inventoryItemsCount: inventory.length,
    inventoryTotalValue,
    meiReportsCount: meiReports.length,
    meiTotalRevenue,
    byClient,
  };
};

// ---------------------------------------------------------------------------
// 3. RELATÓRIO COMERCIAL, ORÇAMENTOS E APOIO SOCIETÁRIO
// ---------------------------------------------------------------------------

export interface QuoteStatusBucket {
  status: 'pendente' | 'aprovado' | 'cancelado' | 'rascunho';
  label: string;
  count: number;
  totalValue: number;
}

export interface CommercialQuoteSummaryRow {
  id: string;
  numero: string;
  titulo: string;
  destinatario: string;
  origem: 'Escritório' | 'Área do Cliente';
  dataEmissao: string;
  dataValidade: string;
  total: number;
  status: QuoteStatus;
  enviadoAreaCliente: boolean;
}

export interface SocietalContractSummaryRow {
  id: string;
  numero: string;
  titulo: string;
  clientName: string;
  accountantName: string;
  status: 'rascunho' | 'aguardando_assinatura' | 'assinado';
  createdAt: string;
}

export interface ClientReceiptSummaryRow {
  id: string;
  numero: string;
  clientName: string;
  pagadorNome: string;
  descricao: string;
  data: string;
  forma: string;
  valor: number;
}

export interface CommercialSupportReport {
  quotesTotal: number;
  quotesApprovedCount: number;
  quotesPendingCount: number;
  quotesCancelledCount: number;
  quotesDraftCount: number;
  quotesSentToPortalCount: number;
  quotesTotalValue: number;
  quotesApprovedValue: number;
  quotesPendingValue: number;
  quoteConversionPct: number | null;
  quoteFunnel: QuoteStatusBucket[];
  quotesRows: CommercialQuoteSummaryRow[];
  societalContractsTotal: number;
  societalSignedCount: number;
  societalAwaitingCount: number;
  societalDraftCount: number;
  societalContractsRows: SocietalContractSummaryRow[];
  clientReceiptsTotal: number;
  clientReceiptsValue: number;
  clientReceiptsRows: ClientReceiptSummaryRow[];
}

const normalizeQuoteBucket = (status: QuoteStatus): QuoteStatusBucket['status'] => {
  if (status === 'aprovado') return 'aprovado';
  if (status === 'cancelado' || status === 'recusado' || status === 'expirado') return 'cancelado';
  if (status === 'rascunho') return 'rascunho';
  return 'pendente';
};

export const buildCommercialSupportReport = (
  state: AppState,
  clientIdFilter = '',
  lo = '',
  hi = '',
): CommercialSupportReport => {
  const inRange = (dateStr?: string) => {
    if (!dateStr) return true;
    const d = dateStr.slice(0, 10);
    if (lo && d < lo) return false;
    if (hi && d > hi) return false;
    return true;
  };

  const quotes = (state.quotes || []).filter((q) => {
    if (clientIdFilter && q.cli !== clientIdFilter && q.issuerClientId !== clientIdFilter) {
      return false;
    }
    return inRange(q.dataEmissao);
  });

  const bucketMap: Record<QuoteStatusBucket['status'], QuoteStatusBucket> = {
    rascunho: { status: 'rascunho', label: 'Rascunho', count: 0, totalValue: 0 },
    pendente: { status: 'pendente', label: 'Pendente', count: 0, totalValue: 0 },
    aprovado: { status: 'aprovado', label: 'Aprovado', count: 0, totalValue: 0 },
    cancelado: { status: 'cancelado', label: 'Cancelado / Recusado', count: 0, totalValue: 0 },
  };

  let quotesTotalValue = 0;
  let quotesSentToPortalCount = 0;

  const quotesRows: CommercialQuoteSummaryRow[] = quotes
    .map((q) => {
      const bucketKey = normalizeQuoteBucket(q.status);
      const val = roundCurrency(Number(q.total) || 0);
      bucketMap[bucketKey].count += 1;
      bucketMap[bucketKey].totalValue = roundCurrency(bucketMap[bucketKey].totalValue + val);
      quotesTotalValue = roundCurrency(quotesTotalValue + val);
      if (q.enviadoParaAreaCliente) quotesSentToPortalCount += 1;

      return {
        id: q.id,
        numero: q.numero,
        titulo: q.titulo,
        destinatario: q.cli ? getClientName(state.c, q.cli) : q.destinatarioNome,
        origem: (q.issuerClientId ? 'Área do Cliente' : 'Escritório') as CommercialQuoteSummaryRow['origem'],
        dataEmissao: q.dataEmissao,
        dataValidade: q.dataValidade,
        total: val,
        status: q.status,
        enviadoAreaCliente: Boolean(q.enviadoParaAreaCliente),
      };
    })
    .sort((a, b) => b.dataEmissao.localeCompare(a.dataEmissao));

  const decidedCount = bucketMap.aprovado.count + bucketMap.cancelado.count;
  const quoteConversionPct =
    quotes.length > 0
      ? roundPct1((bucketMap.aprovado.count / (decidedCount > 0 ? decidedCount : quotes.length)) * 100)
      : null;

  const contracts = (state.generatedContracts || []).filter((c) => {
    if (clientIdFilter && c.clientId !== clientIdFilter) return false;
    return inRange(c.createdAt);
  });

  const societalContractsRows: SocietalContractSummaryRow[] = contracts
    .map((c) => ({
      id: c.id,
      numero: c.numero,
      titulo: c.titulo,
      clientName: c.clientName || getClientName(state.c, c.clientId),
      accountantName: c.accountantName,
      status: c.status,
      createdAt: c.createdAt,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const clientReceipts = (state.clientIssuedReceipts || []).filter((r) => {
    if (clientIdFilter && r.cli !== clientIdFilter) return false;
    return inRange(r.data);
  });

  const clientReceiptsRows: ClientReceiptSummaryRow[] = clientReceipts
    .map((r) => ({
      id: r.id,
      numero: r.numero,
      clientName: getClientName(state.c, r.cli),
      pagadorNome: r.pagadorNome,
      descricao: r.descricao,
      data: r.data,
      forma: r.forma,
      valor: roundCurrency(Number(r.valor) || 0),
    }))
    .sort((a, b) => b.data.localeCompare(a.data));

  return {
    quotesTotal: quotes.length,
    quotesApprovedCount: bucketMap.aprovado.count,
    quotesPendingCount: bucketMap.pendente.count,
    quotesCancelledCount: bucketMap.cancelado.count,
    quotesDraftCount: bucketMap.rascunho.count,
    quotesSentToPortalCount,
    quotesTotalValue,
    quotesApprovedValue: bucketMap.aprovado.totalValue,
    quotesPendingValue: bucketMap.pendente.totalValue,
    quoteConversionPct,
    quoteFunnel: [
      bucketMap.rascunho,
      bucketMap.pendente,
      bucketMap.aprovado,
      bucketMap.cancelado,
    ],
    quotesRows,
    societalContractsTotal: societalContractsRows.length,
    societalSignedCount: societalContractsRows.filter((c) => c.status === 'assinado').length,
    societalAwaitingCount: societalContractsRows.filter(
      (c) => c.status === 'aguardando_assinatura',
    ).length,
    societalDraftCount: societalContractsRows.filter((c) => c.status === 'rascunho').length,
    societalContractsRows,
    clientReceiptsTotal: clientReceiptsRows.length,
    clientReceiptsValue: roundCurrency(
      clientReceiptsRows.reduce((sum, r) => sum + r.valor, 0),
    ),
    clientReceiptsRows,
  };
};

// ---------------------------------------------------------------------------
// 4. RELATÓRIO OPERACIONAL, ROTINAS, PORTAL E SATISFAÇÃO (NPS)
// ---------------------------------------------------------------------------

export interface TaskCategorySummary {
  category: RecurringTaskCategory;
  label: string;
  totalActive: number;
  completedCurrentMonth: number;
  pendingCurrentMonth: number;
  completionPct: number;
}

export interface SatisfactionRatingBucket {
  nota: number;
  label: string;
  count: number;
}

export interface TeamActivityRow {
  operator: string;
  actionsCount: number;
  lastActionAt: number;
  lastActionLabel: string;
}

export interface OperationalSatisfactionReport {
  activeTasksCount: number;
  tasksCompletedCurrentMonth: number;
  tasksPendingCurrentMonth: number;
  tasksCompletionPct: number;
  tasksByCategory: TaskCategorySummary[];
  docRequestsTotal: number;
  docRequestsPending: number;
  docRequestsReceived: number;
  portalApprovedCount: number;
  portalPendingCount: number;
  portalBlockedCount: number;
  feedbacksCount: number;
  avgSatisfactionRating: number | null;
  promotersPct: number | null;
  satisfactionDistribution: SatisfactionRatingBucket[];
  feedbackByCategory: Array<{ category: SatisfactionCategory; label: string; count: number; avg: number }>;
  supportTicketsTotal: number;
  supportTicketsOpen: number;
  supportTicketsInProgress: number;
  supportTicketsResolved: number;
  monthlyEmailsSent: number;
  monthlyEmailsFailed: number;
  teamActivity: TeamActivityRow[];
}

const TASK_CATEGORY_LABELS: Record<RecurringTaskCategory, string> = {
  folha: 'Departamento Pessoal',
  fiscal: 'Fiscal e Tributário',
  contabil: 'Contabilidade',
  financeiro: 'Financeiro',
  societario: 'Societário / Legal',
};

const SATISFACTION_CATEGORY_LABELS: Record<SatisfactionCategory, string> = {
  atendimento: 'Atendimento',
  agilidade: 'Agilidade',
  sistema: 'Portal / Sistema',
  geral: 'Experiência Geral',
};

export const buildOperationalSatisfactionReport = (
  state: AppState,
  clientIdFilter = '',
  refToday = todayIso(),
): OperationalSatisfactionReport => {
  const currentYm = refToday.slice(0, 7);

  const tasks = (state.recurringTasks || []).filter(
    (t) => t.ativo && (!clientIdFilter || t.cli === clientIdFilter),
  );
  const categories: RecurringTaskCategory[] = [
    'fiscal',
    'contabil',
    'folha',
    'financeiro',
    'societario',
  ];
  const tasksByCategory: TaskCategorySummary[] = categories.map((cat) => {
    const subset = tasks.filter((t) => t.categoria === cat);
    const completed = subset.filter((t) =>
      (t.concluidos || []).some((c) => c.startsWith(currentYm)),
    ).length;
    const pending = Math.max(0, subset.length - completed);
    return {
      category: cat,
      label: TASK_CATEGORY_LABELS[cat],
      totalActive: subset.length,
      completedCurrentMonth: completed,
      pendingCurrentMonth: pending,
      completionPct: subset.length > 0 ? roundPct1((completed / subset.length) * 100) : 0,
    };
  });

  const tasksCompletedCurrentMonth = tasksByCategory.reduce(
    (sum, c) => sum + c.completedCurrentMonth,
    0,
  );
  const tasksPendingCurrentMonth = Math.max(0, tasks.length - tasksCompletedCurrentMonth);
  const tasksCompletionPct =
    tasks.length > 0 ? roundPct1((tasksCompletedCurrentMonth / tasks.length) * 100) : 0;

  const docRequests = (state.docRequests || []).filter(
    (r) => !clientIdFilter || r.cli === clientIdFilter,
  );
  const portalRequests = (state.portalRequests || []).filter(
    (p) => !clientIdFilter || p.cli === clientIdFilter,
  );
  const feedbacks = (state.clientFeedbacks || []).filter(
    (f) => !clientIdFilter || f.cli === clientIdFilter,
  );
  const tickets = (state.supportTickets || []).filter(
    (t) => !clientIdFilter || t.clientId === clientIdFilter,
  );
  const emailHistory = (state.config.monthlyPendingEmail?.history || []).filter(
    (h) => !clientIdFilter || h.clientId === clientIdFilter,
  );

  const avgSatisfactionRating =
    feedbacks.length > 0
      ? roundPct1(feedbacks.reduce((s, f) => s + (Number(f.nota) || 0), 0) / feedbacks.length)
      : null;
  const promotersCount = feedbacks.filter((f) => f.nota >= 4).length;
  const promotersPct =
    feedbacks.length > 0 ? roundPct1((promotersCount / feedbacks.length) * 100) : null;

  const satisfactionDistribution: SatisfactionRatingBucket[] = [5, 4, 3, 2, 1].map((nota) => ({
    nota,
    label: `${nota} ${nota === 1 ? 'estrela' : 'estrelas'}`,
    count: feedbacks.filter((f) => Math.round(f.nota) === nota).length,
  }));

  const satCats: SatisfactionCategory[] = ['atendimento', 'agilidade', 'sistema', 'geral'];
  const feedbackByCategory = satCats.map((cat) => {
    const subset = feedbacks.filter((f) => f.categoria === cat);
    const avg =
      subset.length > 0
        ? roundPct1(subset.reduce((s, f) => s + f.nota, 0) / subset.length)
        : 0;
    return {
      category: cat,
      label: SATISFACTION_CATEGORY_LABELS[cat],
      count: subset.length,
      avg,
    };
  });

  // Audit log aggregation by operator
  const auditMap = new Map<string, TeamActivityRow>();
  (state.audit || []).forEach((item) => {
    const op = item.q?.trim() || 'Sistema';
    const existing = auditMap.get(op);
    if (!existing) {
      auditMap.set(op, {
        operator: op,
        actionsCount: 1,
        lastActionAt: item.t,
        lastActionLabel: item.a,
      });
    } else {
      existing.actionsCount += 1;
      if (item.t > existing.lastActionAt) {
        existing.lastActionAt = item.t;
        existing.lastActionLabel = item.a;
      }
    }
  });
  const teamActivity = [...auditMap.values()]
    .sort((a, b) => b.actionsCount - a.actionsCount)
    .slice(0, 12);

  return {
    activeTasksCount: tasks.length,
    tasksCompletedCurrentMonth,
    tasksPendingCurrentMonth,
    tasksCompletionPct,
    tasksByCategory,
    docRequestsTotal: docRequests.length,
    docRequestsPending: docRequests.filter((r) => r.status === 'pendente').length,
    docRequestsReceived: docRequests.filter((r) => r.status === 'recebido').length,
    portalApprovedCount: portalRequests.filter((p) => p.status === 'aprovado').length,
    portalPendingCount: portalRequests.filter((p) => p.status === 'pendente').length,
    portalBlockedCount: portalRequests.filter((p) => p.status === 'bloqueado').length,
    feedbacksCount: feedbacks.length,
    avgSatisfactionRating,
    promotersPct,
    satisfactionDistribution,
    feedbackByCategory,
    supportTicketsTotal: tickets.length,
    supportTicketsOpen: tickets.filter((t) => t.status === 'aberto').length,
    supportTicketsInProgress: tickets.filter((t) => t.status === 'em_atendimento').length,
    supportTicketsResolved: tickets.filter((t) => t.status === 'resolvido').length,
    monthlyEmailsSent: emailHistory.filter((h) => h.status === 'enviado').length,
    monthlyEmailsFailed: emailHistory.filter((h) => h.status === 'erro').length,
    teamActivity,
  };
};

// ---------------------------------------------------------------------------
// 5. DOSSIÊ EXECUTIVO DO CLIENTE (360° — VOLTADO AO CLIENTE)
// ---------------------------------------------------------------------------

export interface ClientDossierMonthlyFeeRow {
  month: string;
  shortLabel: string;
  previsto: number;
  pago: number;
  emAberto: number;
}

export interface ClientExecutiveDossierReport {
  client: Client | null;
  clientName: string;
  clientDoc: string;
  clientEmail: string;
  clientTel: string;
  portalAtivo: boolean;
  sitLabel: string;
  activeContractsCount: number;
  mrrContratual: number;
  planNames: string[];
  punctualityPct: number | null;
  totalRecebidoPeriodo: number;
  totalEmAberto: number;
  totalEmAtraso: number;
  titulosEmAberto: Array<{
    id: string;
    desc: string;
    venc: string;
    valor: number;
    emAberto: number;
    atrasado: boolean;
  }>;
  monthlyFeeHistory: ClientDossierMonthlyFeeRow[];
  totalDocs: number;
  guidesOpenCount: number;
  guidesOpenAmount: number;
  guidesPaidAmount: number;
  expiredDocsCount: number;
  pendingDocRequests: Array<{ id: string; titulo: string; prazo: string }>;
  fiscalEntradasTotal: number;
  fiscalSaidasTotal: number;
  fiscalNotasCount: number;
  livroCaixaSaldo: number;
  hrActiveEmployees: number;
  hrMonthlyPayroll: number;
  hrOpenRequests: number;
  quotesCount: number;
  quotesApprovedTotal: number;
  societalContractsCount: number;
  clientIssuedReceiptsCount: number;
  avgSatisfaction: number | null;
}

export const buildClientExecutiveDossierReport = (
  state: AppState,
  clientId: string,
  months: string[],
  refToday = todayIso(),
): ClientExecutiveDossierReport => {
  const effectiveClient =
    (clientId
      ? state.c.find((c) => c.id === clientId)
      : state.c.find((c) => !c.isSelfOffice) || state.c[0]) || null;
  const cid = effectiveClient?.id || '';

  if (!effectiveClient) {
    return {
      client: null,
      clientName: 'Nenhum cliente cadastrado',
      clientDoc: '',
      clientEmail: '',
      clientTel: '',
      portalAtivo: false,
      sitLabel: 'Sem cadastro',
      activeContractsCount: 0,
      mrrContratual: 0,
      planNames: [],
      punctualityPct: null,
      totalRecebidoPeriodo: 0,
      totalEmAberto: 0,
      totalEmAtraso: 0,
      titulosEmAberto: [],
      monthlyFeeHistory: [],
      totalDocs: 0,
      guidesOpenCount: 0,
      guidesOpenAmount: 0,
      guidesPaidAmount: 0,
      expiredDocsCount: 0,
      pendingDocRequests: [],
      fiscalEntradasTotal: 0,
      fiscalSaidasTotal: 0,
      fiscalNotasCount: 0,
      livroCaixaSaldo: 0,
      hrActiveEmployees: 0,
      hrMonthlyPayroll: 0,
      hrOpenRequests: 0,
      quotesCount: 0,
      quotesApprovedTotal: 0,
      societalContractsCount: 0,
      clientIssuedReceiptsCount: 0,
      avgSatisfaction: null,
    };
  }

  const info = getClientInfo(effectiveClient, state.l, refToday);
  const sitLabels: Record<typeof info.sit, string> = {
    dia: 'Em dia',
    atraso: 'Em atraso',
    sem: 'Sem lançamentos',
    inativo: 'Inativo',
  };

  const planNameById = new Map<string, string>(state.pl.map((p) => [p.id, p.nome]));
  const clientContracts = state.m.filter((m) => m.cli === cid);
  const mrrContratual = sumValues(clientContracts);
  const planNames = [
    ...new Set(
      clientContracts.map((m) => (m.pl ? planNameById.get(m.pl) || 'Plano' : 'Personalizado')),
    ),
  ];

  const clientReceivables = state.l.filter((l) => l.tipo === 'r' && l.cli === cid);
  const paidEntries = clientReceivables.filter((l) => typeof l.pago === 'string' && l.pago.length > 0);
  const onTime = paidEntries.filter((l) => (l.pago || '') <= l.venc).length;
  const punctualityPct =
    paidEntries.length > 0 ? Math.round((onTime / paidEntries.length) * 100) : null;

  const effectiveMonths =
    months.length > 0 ? months : buildHorizonMonths([], '6m', refToday);
  const lo = `${effectiveMonths[0]}-01`;
  const hi = `${effectiveMonths[effectiveMonths.length - 1]}-31`;

  const monthlyFeeHistory: ClientDossierMonthlyFeeRow[] = effectiveMonths.map((ym) => {
    const due = clientReceivables.filter((l) => l.venc.startsWith(ym));
    const contractProj = roundCurrency(
      clientContracts
        .filter((m) => isContractActiveInMonth(m, ym, state.c))
        .reduce((s, m) => s + (Number(m.valor) || 0), 0),
    );
    const dueTotal = sumValues(due);
    const previsto = Math.max(contractProj, dueTotal);
    const pago = roundCurrency(
      clientReceivables.reduce(
        (s, l) =>
          s +
          getEntryRealizedEntries(l)
            .filter((b) => typeof b.data === 'string' && b.data.startsWith(ym))
            .reduce((acc, b) => acc + (Number(b.valor) || 0), 0),
        0,
      ),
    );
    const emAberto = roundCurrency(due.reduce((s, l) => s + getEntryRemainingAmount(l), 0));
    return {
      month: ym,
      shortLabel: shortMonthLabel(ym),
      previsto,
      pago,
      emAberto,
    };
  });

  const totalRecebidoPeriodo = roundCurrency(
    clientReceivables.reduce(
      (s, l) =>
        s +
        getEntryRealizedEntries(l)
          .filter((b) => typeof b.data === 'string' && b.data >= lo && b.data <= hi)
          .reduce((acc, b) => acc + (Number(b.valor) || 0), 0),
      0,
    ),
  );

  const titulosEmAberto = clientReceivables
    .filter((l) => getEntryRemainingAmount(l) > 0)
    .map((l) => ({
      id: l.id,
      desc: l.desc,
      venc: l.venc,
      valor: roundCurrency(Number(l.valor) || 0),
      emAberto: getEntryRemainingAmount(l),
      atrasado: l.venc < refToday,
    }))
    .sort((a, b) => a.venc.localeCompare(b.venc));

  const docTypeMap = new Map((state.tp || []).map((t) => [t.id, t]));
  const clientDocs = (state.d || []).filter((d) => d.cli === cid);
  let guidesOpenCount = 0;
  let guidesOpenAmount = 0;
  let guidesPaidAmount = 0;
  let expiredDocsCount = 0;
  clientDocs.forEach((d) => {
    const cat = getDocCategory(d);
    const dt = d.tp ? docTypeMap.get(d.tp) : undefined;
    const vInfo = getValidityInfo(dt, d.ref, refToday);
    if (vInfo?.tone === 'v') expiredDocsCount += 1;
    if (cat === 'guia') {
      const val = Number(d.valor) || 0;
      if (d.gst === 'g') {
        guidesPaidAmount = roundCurrency(guidesPaidAmount + val);
      } else {
        guidesOpenCount += 1;
        guidesOpenAmount = roundCurrency(guidesOpenAmount + val);
      }
    }
  });

  const pendingDocRequests = (state.docRequests || [])
    .filter((r) => r.cli === cid && r.status === 'pendente')
    .map((r) => ({ id: r.id, titulo: r.titulo, prazo: r.prazo || '' }));

  const fiscal = buildFiscalAccountingReport(state, cid, lo, hi, refToday);
  const commercial = buildCommercialSupportReport(state, cid, lo, hi);
  const clientEmployees = (state.hrEmployees || []).filter(
    (e) => e.cli === cid && e.status === 'ativo',
  );
  const hrMonthlyPayroll = roundCurrency(
    clientEmployees.reduce((s, e) => s + (Number(e.salario) || 0), 0),
  );
  const hrOpenRequests = (state.hrRequests || []).filter(
    (r) => r.cli === cid && (r.status === 'pendente' || r.status === 'em_analise'),
  ).length;
  const feedbacks = (state.clientFeedbacks || []).filter((f) => f.cli === cid);
  const avgSatisfaction =
    feedbacks.length > 0
      ? roundPct1(feedbacks.reduce((s, f) => s + f.nota, 0) / feedbacks.length)
      : null;

  return {
    client: effectiveClient,
    clientName: effectiveClient.nome,
    clientDoc: effectiveClient.doc || '',
    clientEmail: effectiveClient.email || '',
    clientTel: effectiveClient.tel || '',
    portalAtivo: info.acesso,
    sitLabel: sitLabels[info.sit],
    activeContractsCount: clientContracts.length,
    mrrContratual,
    planNames,
    punctualityPct,
    totalRecebidoPeriodo,
    totalEmAberto: info.aberto,
    totalEmAtraso: info.atraso,
    titulosEmAberto,
    monthlyFeeHistory,
    totalDocs: clientDocs.length,
    guidesOpenCount,
    guidesOpenAmount,
    guidesPaidAmount,
    expiredDocsCount,
    pendingDocRequests,
    fiscalEntradasTotal: fiscal.totalEntradasFiscais,
    fiscalSaidasTotal: fiscal.totalSaidasFiscais,
    fiscalNotasCount: fiscal.totalNotasCount,
    livroCaixaSaldo: fiscal.livroCaixaSaldo,
    hrActiveEmployees: clientEmployees.length,
    hrMonthlyPayroll,
    hrOpenRequests,
    quotesCount: commercial.quotesTotal,
    quotesApprovedTotal: commercial.quotesApprovedValue,
    societalContractsCount: commercial.societalContractsTotal,
    clientIssuedReceiptsCount: commercial.clientReceiptsTotal,
    avgSatisfaction,
  };
};
