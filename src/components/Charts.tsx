import { useState } from 'react';
import { brl, monthLabel } from '../utils/format';

interface BarChartProps {
  months: string[];
  seriesA: number[];
  seriesB: number[];
  labelA?: string;
  labelB?: string;
}

export function MonthlyBarChart({
  months,
  seriesA,
  seriesB,
  labelA = 'A receber',
  labelB = 'A pagar',
}: BarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const W = 640;
  const H = 210;
  const pb = 28;
  const pt = 14;
  const mx = Math.max(1, ...seriesA, ...seriesB);
  const bw = Math.min(22, (W - 40) / Math.max(1, months.length) / 2.6);
  const gap = (W - 40) / Math.max(1, months.length);
  const barH = (v: number) => ((H - pb - pt) * v) / mx;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={`${labelA} e ${labelB} por mês`}
      >
        {[0, 0.5, 1].map((f) => {
          const y = pt + (H - pb - pt) * (1 - f);
          return (
            <line
              key={f}
              x1="28"
              x2={W - 6}
              y1={y}
              y2={y}
              className="stroke-[#E0E4EC] dark:stroke-[#22314D]"
              strokeDasharray={f === 0 ? undefined : '3 3'}
            />
          );
        })}

        {months.map((m, i) => {
          const x = 36 + gap * i + gap / 2 - bw - 2;
          const hA = Math.max(2, barH(seriesA[i] || 0));
          const hB = Math.max(2, barH(seriesB[i] || 0));
          const active = hoveredIdx === i;
          return (
            <g
              key={m}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={x - 4}
                y={pt}
                width={bw * 2 + 12}
                height={H - pb - pt}
                rx="4"
                fill="transparent"
              />
              <rect
                x={x}
                y={H - pb - (seriesA[i] > 0 ? hA : 0)}
                width={bw}
                height={seriesA[i] > 0 ? hA : 0}
                rx="3"
                className="fill-[#0B1F40] dark:fill-[#7FA6EB] transition-opacity duration-150"
                opacity={hoveredIdx !== null && !active ? 0.55 : 1}
              />
              <rect
                x={x + bw + 4}
                y={H - pb - (seriesB[i] > 0 ? hB : 0)}
                width={bw}
                height={seriesB[i] > 0 ? hB : 0}
                rx="3"
                fill="#C9A23A"
                className="transition-opacity duration-150"
                opacity={hoveredIdx !== null && !active ? 0.55 : 1}
              />
              <text
                x={x + bw + 2}
                y={H - 8}
                textAnchor="middle"
                fontSize="11"
                className="fill-[#4B5A73] dark:fill-[#B3BFD3] font-medium"
              >
                {monthLabel(m)}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#0B1F40] dark:bg-[#7FA6EB]" />
            {labelA}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-[#C9A23A]" />
            {labelB}
          </span>
        </div>

        {hoveredIdx !== null && months[hoveredIdx] && (
          <div className="font-mono-num text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
            {monthLabel(months[hoveredIdx])}: {labelA} {brl(seriesA[hoveredIdx])} · {labelB}{' '}
            {brl(seriesB[hoveredIdx])}
          </div>
        )}
      </div>
    </div>
  );
}

interface DonutPart {
  label: string;
  value: number;
  color: string;
}

export function PortfolioDonutChart({ parts }: { parts: DonutPart[] }) {
  const C = 2 * Math.PI * 40;
  const total = parts.reduce((acc, p) => acc + p.value, 0);
  let offset = 0;

  return (
    <div className="flex flex-wrap items-center gap-5">
      <svg
        viewBox="0 0 100 100"
        width="144"
        height="144"
        role="img"
        aria-label="Situação da carteira"
        className="shrink-0"
      >
        <circle
          cx="50"
          cy="50"
          r="40"
          fill="none"
          className="stroke-[#F1F3F9] dark:stroke-[#17263F]"
          strokeWidth="13"
        />
        {total > 0 &&
          parts.map((part) => {
            if (!part.value) return null;
            const len = (C * part.value) / total;
            const dashOffset = -offset;
            offset += len;
            return (
              <circle
                key={part.label}
                cx="50"
                cy="50"
                r="40"
                fill="none"
                stroke={part.color}
                strokeWidth="13"
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 50 50)"
              />
            );
          })}
        <text
          x="50"
          y="55"
          textAnchor="middle"
          fontSize="18"
          fontWeight="800"
          className="fill-[#0B1F40] dark:fill-[#F1F3F8] font-mono-num"
        >
          {total}
        </text>
      </svg>

      <div className="flex-1 min-w-[160px] divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
        {parts.map((part) => (
          <div key={part.label} className="flex items-center justify-between py-2 text-sm">
            <span className="inline-flex items-center gap-2 text-[#4B5A73] dark:text-[#B3BFD3]">
              <span
                className="inline-block h-2.5 w-2.5 rounded-[3px] shrink-0"
                style={{ backgroundColor: part.color }}
              />
              {part.label}
            </span>
            <span className="font-bold font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
              {part.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
