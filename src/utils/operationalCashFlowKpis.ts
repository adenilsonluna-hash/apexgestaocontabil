import { BookkeepingEntry, LedgerEntry } from '../types/apex';
import { getEntryRealizedEntries, roundCurrency } from './finance';
import { isIntercompanyEntry } from './intercompany';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import { monthLabel } from './format';

export type OperationalCashFlowSource = 'livro_caixa' | 'financeiro' | 'vazio';
export type DeltaSemanticTone = 'positive' | 'negative' | 'neutral';

export interface MonthlyOperationalTotals {
  month: string;
  label: string;
  entradas: number;
  saidas: number;
  saldoOperacional: number;
  margemOperacionalPct: number;
  entryCount: number;
}

export interface OperationalDeltaMetric {
  pct: number | null;
  diffValue: number;
  tone: DeltaSemanticTone;
  direction: 'up' | 'down' | 'flat';
  formatted: string;
}

export interface OperationalMarginDeltaMetric {
  diffPp: number | null;
  tone: DeltaSemanticTone;
  direction: 'up' | 'down' | 'flat';
  formatted: string;
}

export interface OperationalCashFlowKpiSummary {
  source: OperationalCashFlowSource;
  current: MonthlyOperationalTotals;
  previous: MonthlyOperationalTotals;
  entradasDelta: OperationalDeltaMetric;
  saidasDelta: OperationalDeltaMetric;
  saldoDelta: OperationalDeltaMetric;
  margemDelta: OperationalMarginDeltaMetric;
  /** Ratio of inflows over total movement (0..100) for clean visual proportion bar */
  inflowSharePct: number;
  /** Optional planned/scheduled (previsto) figures in current month from Livro Caixa */
  previstoEntradasCurrent: number;
  previstoSaidasCurrent: number;
  previstoCountCurrent: number;
}

export interface BuildOperationalCashFlowKpisOptions {
  bookkeepingEntries?: BookkeepingEntry[];
  ledgerEntries?: LedgerEntry[];
  clientId?: string | null;
  today: string;
}

function normalizeIsoDate(raw?: string): string {
  const s = String(raw || '').trim();
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  }
  return s;
}

export function getPreviousMonthYm(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return ym;
  }
  const d = new Date(year, month - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatPercentBr(value: number, withPlusSign = true): string {
  const rounded = roundOneDecimal(value);
  const absFormatted = Math.abs(rounded).toFixed(1).replace('.', ',');
  if (rounded > 0) return `${withPlusSign ? '+' : ''}${absFormatted}%`;
  if (rounded < 0) return `-${absFormatted}%`;
  return '0,0%';
}

export function formatPpBr(value: number): string {
  const rounded = roundOneDecimal(value);
  const absFormatted = Math.abs(rounded).toFixed(1).replace('.', ',');
  if (rounded > 0) return `+${absFormatted} p.p.`;
  if (rounded < 0) return `-${absFormatted} p.p.`;
  return '0,0 p.p.';
}

function buildDeltaMetric(
  currentValue: number,
  previousValue: number,
  invertPolarity = false,
): OperationalDeltaMetric {
  const diffValue = roundCurrency(currentValue - previousValue);

  if (Math.abs(previousValue) < 0.005) {
    if (Math.abs(currentValue) < 0.005) {
      return {
        pct: 0,
        diffValue: 0,
        tone: 'neutral',
        direction: 'flat',
        formatted: 'Estável (0,0%)',
      };
    }
    const direction = currentValue > 0 ? 'up' : 'down';
    const favorable = invertPolarity ? currentValue < 0 : currentValue > 0;
    return {
      pct: null,
      diffValue,
      tone: favorable ? 'positive' : 'negative',
      direction,
      formatted: 'Novo no mês',
    };
  }

  const rawPct = ((currentValue - previousValue) / Math.abs(previousValue)) * 100;
  const pct = roundOneDecimal(rawPct);

  if (Math.abs(pct) < 0.05) {
    return {
      pct: 0,
      diffValue,
      tone: 'neutral',
      direction: 'flat',
      formatted: '0,0%',
    };
  }

  const direction = pct > 0 ? 'up' : 'down';
  const isPositive = invertPolarity ? pct < 0 : pct > 0;

  return {
    pct,
    diffValue,
    tone: isPositive ? 'positive' : 'negative',
    direction,
    formatted: formatPercentBr(pct, true),
  };
}

function buildMarginDelta(
  current: MonthlyOperationalTotals,
  previous: MonthlyOperationalTotals,
): OperationalMarginDeltaMetric {
  const hasPrevBase = previous.entradas > 0 || previous.saidas > 0;
  const hasCurrBase = current.entradas > 0 || current.saidas > 0;

  if (!hasPrevBase) {
    if (!hasCurrBase) {
      return {
        diffPp: 0,
        tone: 'neutral',
        direction: 'flat',
        formatted: 'Sem base anterior',
      };
    }
    return {
      diffPp: null,
      tone: current.margemOperacionalPct >= 0 ? 'positive' : 'negative',
      direction: current.margemOperacionalPct >= 0 ? 'up' : 'down',
      formatted: 'Sem base anterior',
    };
  }

  const diffPp = roundOneDecimal(current.margemOperacionalPct - previous.margemOperacionalPct);
  if (Math.abs(diffPp) < 0.05) {
    return {
      diffPp: 0,
      tone: 'neutral',
      direction: 'flat',
      formatted: '0,0 p.p.',
    };
  }

  return {
    diffPp,
    tone: diffPp > 0 ? 'positive' : 'negative',
    direction: diffPp > 0 ? 'up' : 'down',
    formatted: formatPpBr(diffPp),
  };
}

function finalizeMonthTotals(
  month: string,
  entradas: number,
  saidas: number,
  entryCount: number,
): MonthlyOperationalTotals {
  const roundedIn = roundCurrency(entradas);
  const roundedOut = roundCurrency(saidas);
  const saldoOperacional = roundCurrency(roundedIn - roundedOut);
  const margemOperacionalPct =
    roundedIn > 0
      ? roundOneDecimal(((roundedIn - roundedOut) / roundedIn) * 100)
      : roundedOut > 0
        ? -100
        : 0;

  return {
    month,
    label: monthLabel(month),
    entradas: roundedIn,
    saidas: roundedOut,
    saldoOperacional,
    margemOperacionalPct,
    entryCount,
  };
}

/**
 * Computes executive operational cash flow KPIs for the current competence
 * compared against the immediately preceding month (MoM percentage performance).
 *
 * Uses realized Livro Caixa (`bookkeepingEntries`, excluding `status === 'previsto'`)
 * first, and gracefully falls back to realized `ledgerEntries` when no bookkeeping
 * activity exists in the two-month comparison window.
 */
export function buildOperationalCashFlowKpis({
  bookkeepingEntries = [],
  ledgerEntries = [],
  clientId,
  today,
}: BuildOperationalCashFlowKpisOptions): OperationalCashFlowKpiSummary {
  const currentMonth = normalizeIsoDate(today).slice(0, 7);
  const previousMonth = getPreviousMonthYm(currentMonth);

  let curIn = 0;
  let curOut = 0;
  let curCount = 0;
  let prevIn = 0;
  let prevOut = 0;
  let prevCount = 0;

  let previstoEntradasCurrent = 0;
  let previstoSaidasCurrent = 0;
  let previstoCountCurrent = 0;

  for (const entry of bookkeepingEntries) {
    if (clientId && entry.cli !== clientId) continue;
    const val = Number(entry.valor || 0);
    if (!Number.isFinite(val) || val <= 0) continue;

    const ym = normalizeIsoDate(entry.data).slice(0, 7);
    const isPlanned = entry.status === 'previsto';

    if (isPlanned) {
      if (ym === currentMonth) {
        previstoCountCurrent += 1;
        if (entry.tipo === 'entrada') {
          previstoEntradasCurrent = roundCurrency(previstoEntradasCurrent + val);
        } else {
          previstoSaidasCurrent = roundCurrency(previstoSaidasCurrent + val);
        }
      }
      continue;
    }

    if (ym === currentMonth) {
      curCount += 1;
      if (entry.tipo === 'entrada') curIn += val;
      else curOut += val;
    } else if (ym === previousMonth) {
      prevCount += 1;
      if (entry.tipo === 'entrada') prevIn += val;
      else prevOut += val;
    }
  }

  let source: OperationalCashFlowSource =
    curCount > 0 || prevCount > 0 ? 'livro_caixa' : 'vazio';

  if (source === 'vazio' && ledgerEntries.length > 0) {
    let lCurIn = 0;
    let lCurOut = 0;
    let lCurCount = 0;
    let lPrevIn = 0;
    let lPrevOut = 0;
    let lPrevCount = 0;

    for (const l of ledgerEntries) {
      if (isIntercompanyEntry(l)) continue;
      if (clientId) {
        if (clientId === SELF_OFFICE_CLIENT_ID) {
          // APEX office receives all client receivables plus its own office payables
          if (l.tipo === 'p' && l.cli && l.cli !== clientId) continue;
        } else if (l.cli !== clientId) {
          continue;
        }
      }
      const realized = getEntryRealizedEntries(l);
      if (realized.length > 0) {
        for (const r of realized) {
          const val = Number(r.valor || 0);
          if (!Number.isFinite(val) || val <= 0) continue;
          const ym = normalizeIsoDate(r.data).slice(0, 7);
          if (ym === currentMonth) {
            lCurCount += 1;
            if (l.tipo === 'r') lCurIn += val;
            else lCurOut += val;
          } else if (ym === previousMonth) {
            lPrevCount += 1;
            if (l.tipo === 'r') lPrevIn += val;
            else lPrevOut += val;
          }
        }
      }
    }

    if (lCurCount > 0 || lPrevCount > 0) {
      source = 'financeiro';
      curIn = lCurIn;
      curOut = lCurOut;
      curCount = lCurCount;
      prevIn = lPrevIn;
      prevOut = lPrevOut;
      prevCount = lPrevCount;
    }
  }

  const current = finalizeMonthTotals(currentMonth, curIn, curOut, curCount);
  const previous = finalizeMonthTotals(previousMonth, prevIn, prevOut, prevCount);

  const totalVolumeCurrent = current.entradas + current.saidas;
  const inflowSharePct =
    totalVolumeCurrent > 0
      ? Math.round((current.entradas / totalVolumeCurrent) * 100)
      : 0;

  return {
    source,
    current,
    previous,
    entradasDelta: buildDeltaMetric(current.entradas, previous.entradas, false),
    saidasDelta: buildDeltaMetric(current.saidas, previous.saidas, true),
    saldoDelta: buildDeltaMetric(
      current.saldoOperacional,
      previous.saldoOperacional,
      false,
    ),
    margemDelta: buildMarginDelta(current, previous),
    inflowSharePct,
    previstoEntradasCurrent,
    previstoSaidasCurrent,
    previstoCountCurrent,
  };
}
