import { BookkeepingEntry, LedgerEntry } from '../types/apex';
import { getEntryRealizedEntries, roundCurrency } from './finance';
import { lastMonths, monthLabel } from './format';

export type CashFlowTrendSource = 'livro_caixa' | 'financeiro' | 'vazio';
export type CashFlowHealthStatus = 'saudavel' | 'equilibrado' | 'atencao' | 'sem_dados';
export type CashFlowTrendDirection = 'alta' | 'estavel' | 'queda';

export interface CashFlowComparisonPoint {
  month: string;
  label: string;
  entrada: number;
  saida: number;
  saldo: number;
}

export interface CashFlowComparisonSummary {
  monthsCount: 6 | 12;
  source: CashFlowTrendSource;
  points: CashFlowComparisonPoint[];
  totalEntradas: number;
  totalSaidas: number;
  netSaldo: number;
  marginPct: number;
  healthStatus: CashFlowHealthStatus;
  healthLabel: string;
  trendDirection: CashFlowTrendDirection;
  trendLabel: string;
  activeMonthsCount: number;
}

export interface BuildCashFlowTrendOptions {
  bookkeepingEntries?: BookkeepingEntry[];
  ledgerEntries?: LedgerEntry[];
  clientId?: string | null;
  today: string;
  monthsCount: 6 | 12;
}

function normalizeIsoDate(raw?: string): string {
  const s = String(raw || '').trim();
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  return s;
}

function createEmptyPoints(months: string[]): CashFlowComparisonPoint[] {
  return months.map((month) => ({
    month,
    label: monthLabel(month),
    entrada: 0,
    saida: 0,
    saldo: 0,
  }));
}

/**
 * Builds a monthly comparative Entrada vs. Saída cash flow series for 6 or 12 months
 * along with company health status and half-over-half trend direction.
 */
export function buildCashFlowComparisonTrend({
  bookkeepingEntries = [],
  ledgerEntries = [],
  clientId,
  today,
  monthsCount,
}: BuildCashFlowTrendOptions): CashFlowComparisonSummary {
  const months = lastMonths(monthsCount, new Date(`${today}T12:00:00`));
  const monthIndex = new Map<string, number>();
  months.forEach((m, i) => monthIndex.set(m, i));

  const bookPoints = createEmptyPoints(months);
  let hasBookActivity = false;

  for (const entry of bookkeepingEntries) {
    if (clientId && entry.cli !== clientId) continue;
    const val = Number(entry.valor || 0);
    if (!Number.isFinite(val) || val <= 0) continue;
    const ym = normalizeIsoDate(entry.data).slice(0, 7);
    const idx = monthIndex.get(ym);
    if (idx === undefined) continue;

    hasBookActivity = true;
    if (entry.tipo === 'entrada') {
      bookPoints[idx].entrada = roundCurrency(bookPoints[idx].entrada + val);
    } else {
      bookPoints[idx].saida = roundCurrency(bookPoints[idx].saida + val);
    }
  }

  let points = bookPoints;
  let source: CashFlowTrendSource = hasBookActivity ? 'livro_caixa' : 'vazio';

  if (!hasBookActivity && ledgerEntries.length > 0) {
    const ledgerPoints = createEmptyPoints(months);
    let hasLedgerActivity = false;

    for (const l of ledgerEntries) {
      if (clientId && l.cli !== clientId) continue;
      const realized = getEntryRealizedEntries(l);
      if (realized.length > 0) {
        for (const r of realized) {
          const val = Number(r.valor || 0);
          if (!Number.isFinite(val) || val <= 0) continue;
          const ym = normalizeIsoDate(r.data).slice(0, 7);
          const idx = monthIndex.get(ym);
          if (idx === undefined) continue;
          hasLedgerActivity = true;
          if (l.tipo === 'r') {
            ledgerPoints[idx].entrada = roundCurrency(ledgerPoints[idx].entrada + val);
          } else {
            ledgerPoints[idx].saida = roundCurrency(ledgerPoints[idx].saida + val);
          }
        }
      } else {
        const val = Number(l.valor || 0);
        if (!Number.isFinite(val) || val <= 0) continue;
        const ym = normalizeIsoDate(l.venc).slice(0, 7);
        const idx = monthIndex.get(ym);
        if (idx === undefined) continue;
        hasLedgerActivity = true;
        if (l.tipo === 'r') {
          ledgerPoints[idx].entrada = roundCurrency(ledgerPoints[idx].entrada + val);
        } else {
          ledgerPoints[idx].saida = roundCurrency(ledgerPoints[idx].saida + val);
        }
      }
    }

    if (hasLedgerActivity) {
      points = ledgerPoints;
      source = 'financeiro';
    }
  }

  let activeMonthsCount = 0;
  for (const pt of points) {
    pt.saldo = roundCurrency(pt.entrada - pt.saida);
    if (pt.entrada > 0 || pt.saida > 0) {
      activeMonthsCount += 1;
    }
  }

  const totalEntradas = roundCurrency(points.reduce((acc, p) => acc + p.entrada, 0));
  const totalSaidas = roundCurrency(points.reduce((acc, p) => acc + p.saida, 0));
  const netSaldo = roundCurrency(totalEntradas - totalSaidas);

  const marginPct =
    totalEntradas > 0
      ? Math.round(((totalEntradas - totalSaidas) / totalEntradas) * 100)
      : totalSaidas > 0
        ? -100
        : 0;

  let healthStatus: CashFlowHealthStatus = 'sem_dados';
  let healthLabel = 'Sem movimentação';
  if (source !== 'vazio') {
    if (netSaldo > 0 && marginPct >= 15) {
      healthStatus = 'saudavel';
      healthLabel = 'Saudável';
    } else if (netSaldo >= 0) {
      healthStatus = 'equilibrado';
      healthLabel = 'Equilibrado';
    } else {
      healthStatus = 'atencao';
      healthLabel = 'Atenção';
    }
  }

  const half = Math.floor(points.length / 2);
  const firstHalfNet = roundCurrency(
    points.slice(0, half).reduce((acc, p) => acc + p.saldo, 0),
  );
  const secondHalfNet = roundCurrency(
    points.slice(half).reduce((acc, p) => acc + p.saldo, 0),
  );

  let trendDirection: CashFlowTrendDirection = 'estavel';
  let trendLabel = 'Tendência estável';
  if (source !== 'vazio') {
    const delta = roundCurrency(secondHalfNet - firstHalfNet);
    if (delta > 1) {
      trendDirection = 'alta';
      trendLabel = 'Tendência de melhora';
    } else if (delta < -1) {
      trendDirection = 'queda';
      trendLabel = 'Pressão nas saídas';
    }
  }

  return {
    monthsCount,
    source,
    points,
    totalEntradas,
    totalSaidas,
    netSaldo,
    marginPct,
    healthStatus,
    healthLabel,
    trendDirection,
    trendLabel,
    activeMonthsCount,
  };
}
