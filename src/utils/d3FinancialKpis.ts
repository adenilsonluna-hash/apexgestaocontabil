import * as d3 from 'd3';
import { LedgerEntry } from '../types/apex';
import { buildCashFlowSeries, CashFlowBasis } from './finance';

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

export interface MonthlyKpiPoint {
  ym: string;
  label: string;
  shortLabel: string;
  receitas: number;
  despesas: number;
  saldo: number;
}

export interface FinancialKpiSummary {
  totalReceitas: number;
  totalDespesas: number;
  totalSaldo: number;
  avgReceitas: number;
  avgDespesas: number;
  expenseRatioPct: number;
  marginPct: number;
  peakReceitaMonth: MonthlyKpiPoint | null;
  peakDespesaMonth: MonthlyKpiPoint | null;
  latestMonth: MonthlyKpiPoint | null;
  previousMonth: MonthlyKpiPoint | null;
}

export function formatShortMonthLabel(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const monthIdx = Number(parts[1]) - 1;
  return SHORT_MONTHS_PT[monthIdx] || parts[1];
}

export function buildMonthlyKpiBarSeries(
  entries: LedgerEntry[],
  months: string[],
  basis: CashFlowBasis = 'previsto',
): MonthlyKpiPoint[] {
  const series = buildCashFlowSeries(entries, months, basis);
  return series.map((pt) => ({
    ym: pt.month,
    label: pt.label,
    shortLabel: formatShortMonthLabel(pt.month),
    receitas: Math.max(0, Number(pt.receitas || 0)),
    despesas: Math.max(0, Number(pt.despesas || 0)),
    saldo: Number(pt.saldo || 0),
  }));
}

export function buildFinancialKpiSummary(points: MonthlyKpiPoint[]): FinancialKpiSummary {
  const count = points.length || 1;
  const totalReceitas = points.reduce((acc, p) => acc + p.receitas, 0);
  const totalDespesas = points.reduce((acc, p) => acc + p.despesas, 0);
  const totalSaldo = totalReceitas - totalDespesas;

  const avgReceitas = totalReceitas / count;
  const avgDespesas = totalDespesas / count;
  const expenseRatioPct =
    totalReceitas > 0 ? Math.min(999, Math.round((totalDespesas / totalReceitas) * 100)) : 0;
  const marginPct =
    totalReceitas > 0 ? Math.max(-999, Math.min(100, Math.round((totalSaldo / totalReceitas) * 100))) : 0;

  let peakReceitaMonth: MonthlyKpiPoint | null = null;
  let peakDespesaMonth: MonthlyKpiPoint | null = null;
  for (const pt of points) {
    if (!peakReceitaMonth || pt.receitas > peakReceitaMonth.receitas) {
      peakReceitaMonth = pt;
    }
    if (!peakDespesaMonth || pt.despesas > peakDespesaMonth.despesas) {
      peakDespesaMonth = pt;
    }
  }

  return {
    totalReceitas,
    totalDespesas,
    totalSaldo,
    avgReceitas,
    avgDespesas,
    expenseRatioPct,
    marginPct,
    peakReceitaMonth: peakReceitaMonth && peakReceitaMonth.receitas > 0 ? peakReceitaMonth : null,
    peakDespesaMonth: peakDespesaMonth && peakDespesaMonth.despesas > 0 ? peakDespesaMonth : null,
    latestMonth: points.length > 0 ? points[points.length - 1] : null,
    previousMonth: points.length > 1 ? points[points.length - 2] : null,
  };
}

export interface ChartBounds {
  width: number;
  height: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
}

export interface GroupedBarItem {
  ym: string;
  shortLabel: string;
  label: string;
  groupX: number;
  groupWidth: number;
  receitaBar: { x: number; y: number; width: number; height: number; value: number };
  despesaBar: { x: number; y: number; width: number; height: number; value: number };
  saldo: number;
}

export interface GroupedBarLayout {
  baselineY: number;
  maxValue: number;
  items: GroupedBarItem[];
}

export function computeGroupedBarLayout(
  points: MonthlyKpiPoint[],
  bounds: ChartBounds,
): GroupedBarLayout {
  const innerBottom = bounds.height - bounds.marginBottom;
  const innerTop = bounds.marginTop;
  const innerHeight = Math.max(8, innerBottom - innerTop);

  const x0 = d3
    .scaleBand<string>()
    .domain(points.map((p) => p.ym))
    .range([bounds.marginLeft, bounds.width - bounds.marginRight])
    .paddingInner(0.24)
    .paddingOuter(0.08);

  const x1 = d3
    .scaleBand<'receitas' | 'despesas'>()
    .domain(['receitas', 'despesas'])
    .range([0, x0.bandwidth()])
    .padding(0.14);

  const rawMax = d3.max(points, (p) => Math.max(p.receitas, p.despesas)) ?? 0;
  const maxValue = rawMax > 0 ? rawMax : 1;

  const y = d3.scaleLinear().domain([0, maxValue]).nice().range([innerBottom, innerTop]);

  const toHeight = (val: number) => {
    if (val <= 0) return 2;
    const rawH = innerBottom - y(val);
    return Math.max(3, Math.min(innerHeight, rawH));
  };

  const items: GroupedBarItem[] = points.map((pt) => {
    const groupX = x0(pt.ym) ?? bounds.marginLeft;
    const groupWidth = x0.bandwidth();
    const recH = toHeight(pt.receitas);
    const despH = toHeight(pt.despesas);

    return {
      ym: pt.ym,
      shortLabel: pt.shortLabel,
      label: pt.label,
      groupX,
      groupWidth,
      receitaBar: {
        x: groupX + (x1('receitas') ?? 0),
        y: innerBottom - recH,
        width: Math.max(4, x1.bandwidth()),
        height: recH,
        value: pt.receitas,
      },
      despesaBar: {
        x: groupX + (x1('despesas') ?? 0),
        y: innerBottom - despH,
        width: Math.max(4, x1.bandwidth()),
        height: despH,
        value: pt.despesas,
      },
      saldo: pt.saldo,
    };
  });

  return {
    baselineY: innerBottom,
    maxValue: rawMax,
    items,
  };
}

export interface SingleBarItem {
  ym: string;
  shortLabel: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  value: number;
  isPositive: boolean;
}

export interface SingleBarLayout {
  baselineY: number;
  items: SingleBarItem[];
}

export function computeSingleBarLayout(
  points: MonthlyKpiPoint[],
  accessor: (pt: MonthlyKpiPoint) => number,
  bounds: ChartBounds,
): SingleBarLayout {
  const innerBottom = bounds.height - bounds.marginBottom;
  const innerTop = bounds.marginTop;
  const innerHeight = Math.max(8, innerBottom - innerTop);

  const x = d3
    .scaleBand<string>()
    .domain(points.map((p) => p.ym))
    .range([bounds.marginLeft, bounds.width - bounds.marginRight])
    .padding(0.28);

  const rawMax = d3.max(points, accessor) ?? 0;
  const maxValue = rawMax > 0 ? rawMax : 1;
  const y = d3.scaleLinear().domain([0, maxValue]).nice().range([innerBottom, innerTop]);

  const items: SingleBarItem[] = points.map((pt) => {
    const val = Math.max(0, accessor(pt));
    const h = val <= 0 ? 2 : Math.max(3, Math.min(innerHeight, innerBottom - y(val)));
    return {
      ym: pt.ym,
      shortLabel: pt.shortLabel,
      label: pt.label,
      x: x(pt.ym) ?? bounds.marginLeft,
      y: innerBottom - h,
      width: Math.max(6, x.bandwidth()),
      height: h,
      value: val,
      isPositive: true,
    };
  });

  return {
    baselineY: innerBottom,
    items,
  };
}

export function computeDivergingBarLayout(
  points: MonthlyKpiPoint[],
  bounds: ChartBounds,
): SingleBarLayout {
  const innerBottom = bounds.height - bounds.marginBottom;
  const innerTop = bounds.marginTop;

  const x = d3
    .scaleBand<string>()
    .domain(points.map((p) => p.ym))
    .range([bounds.marginLeft, bounds.width - bounds.marginRight])
    .padding(0.28);

  const rawMin = d3.min(points, (p) => p.saldo) ?? 0;
  const rawMax = d3.max(points, (p) => p.saldo) ?? 0;
  const domainMin = Math.min(0, rawMin);
  const domainMax = Math.max(0, rawMax);
  const safeMin = domainMin === 0 && domainMax === 0 ? -1 : domainMin;
  const safeMax = domainMin === 0 && domainMax === 0 ? 1 : domainMax;

  const y = d3.scaleLinear().domain([safeMin, safeMax]).nice().range([innerBottom, innerTop]);
  const zeroY = Math.max(innerTop, Math.min(innerBottom, y(0)));

  const items: SingleBarItem[] = points.map((pt) => {
    const val = pt.saldo;
    const isPositive = val >= 0;
    if (val === 0) {
      return {
        ym: pt.ym,
        shortLabel: pt.shortLabel,
        label: pt.label,
        x: x(pt.ym) ?? bounds.marginLeft,
        y: Math.max(innerTop, zeroY - 1),
        width: Math.max(6, x.bandwidth()),
        height: 2,
        value: 0,
        isPositive: true,
      };
    }

    const valY = Math.max(innerTop, Math.min(innerBottom, y(val)));
    const topY = isPositive ? valY : zeroY;
    const rawH = Math.abs(valY - zeroY);
    const h = Math.max(3, rawH);
    const clampedY = isPositive ? Math.max(innerTop, zeroY - h) : Math.min(innerBottom - h, topY);

    return {
      ym: pt.ym,
      shortLabel: pt.shortLabel,
      label: pt.label,
      x: x(pt.ym) ?? bounds.marginLeft,
      y: clampedY,
      width: Math.max(6, x.bandwidth()),
      height: Math.min(h, innerBottom - innerTop),
      value: val,
      isPositive,
    };
  });

  return {
    baselineY: zeroY,
    items,
  };
}

/**
 * Normalizes a numeric series into 0..100 heights for tonal card micro-sparkbars.
 */
export function normalizeSparkBarHeights(values: number[]): number[] {
  if (!values.length) return [30, 42, 38, 52, 60, 74];
  const maxVal = Math.max(...values.map((v) => Math.abs(v)), 0);
  if (maxVal <= 0) return values.map(() => 18);
  return values.map((v) => Math.max(16, Math.min(100, Math.round((Math.abs(v) / maxVal) * 100))));
}
