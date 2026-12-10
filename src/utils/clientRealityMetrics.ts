import { BookkeepingEntry, ClientFinancialBill } from '../types/apex';
import { normalizeSparkBarHeights } from './d3FinancialKpis';
import { CashFlowPoint, roundCurrency } from './finance';
import { lastMonths, monthLabel } from './format';

export type ClientFinancialSeriesSource = 'fluxo_caixa' | 'contas' | 'vazio';

export interface ClientRealityFinancialSummary {
  months: string[];
  cashSeries: CashFlowPoint[];
  billsSeries: CashFlowPoint[];
  preferredSeries: CashFlowPoint[];
  preferredSource: ClientFinancialSeriesSource;
  hasCashActivity: boolean;
  hasBillsActivity: boolean;
  currentMonthEntradas: number;
  currentMonthSaidas: number;
  currentMonthSaldo: number;
  sixMonthEntradas: number;
  sixMonthSaidas: number;
  sixMonthSaldo: number;
  sparkEntradas: number[];
  sparkSaidas: number[];
  sparkSaldo: number[];
}

function normalizeIsoDate(raw?: string): string {
  const s = String(raw || '').trim();
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  return s;
}

function buildEmptySeries(months: string[]): CashFlowPoint[] {
  return months.map((month) => ({
    month,
    label: monthLabel(month),
    receitas: 0,
    despesas: 0,
    saldo: 0,
  }));
}

/**
 * Computes strictly isolated, real-data monthly financial series and sparkbars
 * for a single company in the Client Portal.
 */
export function buildClientRealityFinancialSeries(
  clientId: string,
  bookkeepingEntries: BookkeepingEntry[] | undefined,
  clientFinancialBills: ClientFinancialBill[] | undefined,
  today: string,
  monthsCount = 6,
): ClientRealityFinancialSummary {
  const safeCount = Math.max(1, Math.min(12, Math.floor(monthsCount)));
  const months = lastMonths(safeCount, new Date(`${today}T12:00:00`));
  const monthIndex = new Map<string, number>();
  months.forEach((ym, idx) => monthIndex.set(ym, idx));

  const cashSeries = buildEmptySeries(months);
  const billsSeries = buildEmptySeries(months);

  let hasCashActivity = false;
  for (const entry of bookkeepingEntries || []) {
    if (entry.cli !== clientId) continue;
    const val = Number(entry.valor || 0);
    if (!Number.isFinite(val) || val <= 0) continue;
    const ym = normalizeIsoDate(entry.data).slice(0, 7);
    const idx = monthIndex.get(ym);
    if (idx === undefined) continue;
    hasCashActivity = true;
    if (entry.tipo === 'entrada') {
      cashSeries[idx].receitas = roundCurrency(cashSeries[idx].receitas + val);
    } else {
      cashSeries[idx].despesas = roundCurrency(cashSeries[idx].despesas + val);
    }
  }
  for (const pt of cashSeries) {
    pt.saldo = roundCurrency(pt.receitas - pt.despesas);
  }

  let hasBillsActivity = false;
  for (const bill of clientFinancialBills || []) {
    if (bill.cli !== clientId) continue;
    const val = Number(bill.valor || 0);
    if (!Number.isFinite(val) || val <= 0) continue;
    const ym = normalizeIsoDate(bill.vencimento).slice(0, 7);
    const idx = monthIndex.get(ym);
    if (idx === undefined) continue;
    hasBillsActivity = true;
    if (bill.tipo === 'receber') {
      billsSeries[idx].receitas = roundCurrency(billsSeries[idx].receitas + val);
    } else {
      billsSeries[idx].despesas = roundCurrency(billsSeries[idx].despesas + val);
    }
  }
  for (const pt of billsSeries) {
    pt.saldo = roundCurrency(pt.receitas - pt.despesas);
  }

  const preferredSource: ClientFinancialSeriesSource = hasCashActivity
    ? 'fluxo_caixa'
    : hasBillsActivity
      ? 'contas'
      : 'vazio';
  const preferredSeries = preferredSource === 'contas' ? billsSeries : cashSeries;

  const currentPoint = preferredSeries[preferredSeries.length - 1] || {
    receitas: 0,
    despesas: 0,
    saldo: 0,
  };
  const sixMonthEntradas = roundCurrency(
    preferredSeries.reduce((acc, p) => acc + p.receitas, 0),
  );
  const sixMonthSaidas = roundCurrency(
    preferredSeries.reduce((acc, p) => acc + p.despesas, 0),
  );
  const sixMonthSaldo = roundCurrency(sixMonthEntradas - sixMonthSaidas);

  const hasAny = preferredSource !== 'vazio';
  const sparkEntradas = hasAny
    ? normalizeSparkBarHeights(preferredSeries.map((p) => p.receitas))
    : [];
  const sparkSaidas = hasAny
    ? normalizeSparkBarHeights(preferredSeries.map((p) => p.despesas))
    : [];
  const sparkSaldo = hasAny
    ? normalizeSparkBarHeights(preferredSeries.map((p) => Math.max(0, p.saldo)))
    : [];

  return {
    months,
    cashSeries,
    billsSeries,
    preferredSeries,
    preferredSource,
    hasCashActivity,
    hasBillsActivity,
    currentMonthEntradas: currentPoint.receitas,
    currentMonthSaidas: currentPoint.despesas,
    currentMonthSaldo: currentPoint.saldo,
    sixMonthEntradas,
    sixMonthSaidas,
    sixMonthSaldo,
    sparkEntradas,
    sparkSaidas,
    sparkSaldo,
  };
}
