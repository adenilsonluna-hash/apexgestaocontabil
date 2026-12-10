import { ComponentType } from 'react';
import {
  ArrowUpRight,
  FolderCheck,
  Headphones,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { AgendaUrgency } from '../utils/executivePresentation';

export type ExecutiveKpiTone = 'navy' | 'emerald' | 'amber' | 'indigo';

const KPI_TONE_CLASSES: Record<
  ExecutiveKpiTone,
  {
    surface: string;
    iconBg: string;
    barFill: string;
    subtitleText: string;
  }
> = {
  navy: {
    surface: 'apex-kpi-navy',
    iconBg: 'bg-sky-100 text-sky-700 border border-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-400/30',
    barFill: 'rgba(14, 165, 233, 0.32)',
    subtitleText: 'text-slate-600 dark:text-slate-300',
  },
  emerald: {
    surface: 'apex-kpi-emerald',
    iconBg: 'bg-teal-100 text-teal-700 border border-teal-200 dark:bg-teal-500/20 dark:text-teal-300 dark:border-teal-400/30',
    barFill: 'rgba(13, 148, 136, 0.34)',
    subtitleText: 'text-slate-600 dark:text-teal-200/85',
  },
  amber: {
    surface: 'apex-kpi-amber',
    iconBg: 'bg-amber-100 text-amber-700 border border-amber-200 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/30',
    barFill: 'rgba(217, 119, 6, 0.30)',
    subtitleText: 'text-slate-600 dark:text-amber-200/80',
  },
  indigo: {
    surface: 'apex-kpi-indigo',
    iconBg: 'bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-400/30',
    barFill: 'rgba(99, 102, 241, 0.30)',
    subtitleText: 'text-slate-600 dark:text-indigo-200/85',
  },
};

interface ExecutiveTonalKpiCardProps {
  title: string;
  value: string;
  subtitle: string;
  secondarySubtitle?: string;
  metaRight?: string;
  tone: ExecutiveKpiTone;
  icon: ComponentType<{ className?: string }>;
  sparkBars?: number[];
  onClick?: () => void;
}

export function ExecutiveTonalKpiCard({
  title,
  value,
  subtitle,
  secondarySubtitle,
  metaRight,
  tone,
  icon: Icon,
  sparkBars = [38, 52, 46, 68, 76, 92],
  onClick,
}: ExecutiveTonalKpiCardProps) {
  const palette = KPI_TONE_CLASSES[tone];
  const inner = (
    <>
      <div className="relative z-10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg shrink-0 ${palette.iconBg}`}
            aria-hidden="true"
          >
            <Icon className="h-4 w-4" />
          </span>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-100 leading-tight">{title}</div>
        </div>
        {onClick && (
          <ArrowUpRight
            className="h-3.5 w-3.5 text-slate-400 dark:text-slate-400 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            aria-hidden="true"
          />
        )}
      </div>

      <div className="relative z-10 mt-2.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <div className="text-xl sm:text-[22px] font-extrabold font-mono-num tracking-tight text-slate-900 dark:text-white">
          {value}
        </div>
        {metaRight && (
          <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[11px] font-bold font-mono-num text-slate-700 dark:text-slate-100 whitespace-nowrap">
            {metaRight}
          </span>
        )}
      </div>

      <div className={`relative z-10 mt-2.5 space-y-0.5 ${sparkBars.length > 0 ? 'pr-16' : ''}`}>
        <div className={`text-[11px] font-medium leading-snug ${palette.subtitleText}`}>
          {subtitle}
        </div>
        {secondarySubtitle && (
          <div className="text-[11px] font-semibold font-mono-num leading-snug text-slate-700 dark:text-slate-200">
            {secondarySubtitle}
          </div>
        )}
      </div>

      {/* Subtle architectural sparkbar silhouette (only rendered when real trend bars exist) */}
      {sparkBars.length > 0 && (
        <svg
          viewBox="0 0 84 28"
          className="pointer-events-none absolute right-3 bottom-2.5 h-6 w-16 opacity-65"
          aria-hidden="true"
        >
          {sparkBars.map((h, i) => {
            const barH = Math.max(4, Math.min(26, Math.round((h / 100) * 26)));
            return (
              <rect
                key={i}
                x={i * 14}
                y={28 - barH}
                width="9"
                height={barH}
                rx="2"
                fill={palette.barFill}
              />
            );
          })}
        </svg>
      )}
    </>
  );

  const baseClass = `group relative overflow-hidden rounded-2xl p-4 text-left transition-transform duration-150 ${palette.surface} ${
    onClick ? 'cursor-pointer hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-500' : ''
  }`;

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`w-full ${baseClass}`}>
        {inner}
      </button>
    );
  }

  return <div className={baseClass}>{inner}</div>;
}

interface ExecutiveDonutRingProps {
  percent: number;
  label: string;
  sublabel?: string;
  size?: number;
  strokeColor?: string;
  secondaryColor?: string;
}

export function ExecutiveDonutRing({
  percent,
  label,
  sublabel,
  size = 112,
  strokeColor = '#0E7A54',
  secondaryColor = '#173E73',
}: ExecutiveDonutRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const strokeWidth = 11;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
          <defs>
            <linearGradient id={`ring-grad-${size}-${clamped}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={secondaryColor} />
              <stop offset="100%" stopColor={strokeColor} />
            </linearGradient>
          </defs>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            className="stroke-[#E3EAF4] dark:stroke-[#1B2F4D]"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={`url(#ring-grad-${size}-${clamped})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <span className="absolute text-xl font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
          {clamped}%
        </span>
      </div>
      <div className="mt-2 text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">{label}</div>
      {sublabel && (
        <div className="mt-0.5 text-[11px] font-semibold font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
          {sublabel}
        </div>
      )}
    </div>
  );
}

interface CalendarAgendaRowProps {
  day: string;
  month: string;
  title: string;
  subtitle: string;
  countdownLabel: string;
  amountLabel?: string;
  urgency: AgendaUrgency;
  onClick?: () => void;
}

const URGENCY_TILE_CLASSES: Record<
  AgendaUrgency,
  { tile: string; dayText: string; countdownText: string }
> = {
  danger: {
    tile: 'bg-[#FDEEEF] dark:bg-[#3A1920] border-[#F4C7CC] dark:border-[#6B2834]',
    dayText: 'text-[#B4232C] dark:text-[#F88B94]',
    countdownText: 'text-[#B4232C] dark:text-[#F88B94]',
  },
  warning: {
    tile: 'bg-[#FEF6E4] dark:bg-[#332711] border-[#F3D79B] dark:border-[#624A1D]',
    dayText: 'text-[#9A6700] dark:text-[#F4CA64]',
    countdownText: 'text-[#9A6700] dark:text-[#F4CA64]',
  },
  info: {
    tile: 'bg-[#EDF3FC] dark:bg-[#13294B] border-[#CEDFF7] dark:border-[#244675]',
    dayText: 'text-[#15407A] dark:text-[#8BB7F6]',
    countdownText: 'text-[#15407A] dark:text-[#8BB7F6]',
  },
};

export function CalendarAgendaRow({
  day,
  month,
  title,
  subtitle,
  countdownLabel,
  amountLabel,
  urgency,
  onClick,
}: CalendarAgendaRowProps) {
  const styles = URGENCY_TILE_CLASSES[urgency];
  const content = (
    <>
      <div
        className={`w-12 h-12 rounded-xl border flex flex-col items-center justify-center shrink-0 leading-none ${styles.tile}`}
      >
        <span className={`text-sm font-extrabold font-mono-num ${styles.dayText}`}>{day}</span>
        <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-[#4A5E7A] dark:text-[#A9BCD6]">
          {month}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">{title}</div>
        <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] truncate">{subtitle}</div>
      </div>
      <div className="text-right shrink-0">
        {amountLabel && (
          <div className="text-xs font-extrabold font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]">
            {amountLabel}
          </div>
        )}
        <div className={`text-xs font-bold whitespace-nowrap ${styles.countdownText}`}>
          {countdownLabel}
        </div>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="w-full flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-xl text-left hover:bg-[#F2F6FC] dark:hover:bg-[#142542] transition-colors cursor-pointer"
      >
        {content}
      </button>
    );
  }

  return <div className="flex items-center gap-3 py-2.5">{content}</div>;
}

interface InstitutionalTrustFooterProps {
  officeName?: string;
  tagline?: string;
  mode?: 'admin' | 'portal';
}

export function InstitutionalTrustFooter({
  officeName = 'APEX Inteligência Empresarial',
  tagline = 'Contabilidade com confiança, segurança e organização.',
  mode = 'admin',
}: InstitutionalTrustFooterProps) {
  return (
    <footer
      aria-label="Compromisso institucional"
      className="apex-trust-strip rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-[0_8px_22px_-16px_rgba(15,23,42,0.16)]"
    >
      <div className="flex flex-col lg:flex-row items-stretch">
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800 px-5 py-4 gap-4 sm:gap-0">
          <div className="flex items-center gap-3 sm:pr-4">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 text-teal-700 dark:text-teal-300 shrink-0">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">Segurança e Credibilidade</div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                {mode === 'portal'
                  ? 'Documentos protegidos e acesso auditado'
                  : 'Certificação digital e trilha completa de auditoria'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-3 sm:pt-0 sm:px-4">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 text-teal-700 dark:text-teal-300 shrink-0">
              <FolderCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">Organização Contábil</div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                {mode === 'portal'
                  ? 'Guias, contratos e recibos sempre acessíveis'
                  : 'Fiscal, financeiro e dossiês em um único painel'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 pt-3 sm:pt-0 sm:pl-4">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200 dark:border-teal-500/30 text-teal-700 dark:text-teal-300 shrink-0">
              {mode === 'portal' ? (
                <Headphones className="h-4 w-4" aria-hidden="true" />
              ) : (
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {mode === 'portal' ? 'Atendimento Próximo' : 'Crescimento Sustentável'}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                {mode === 'portal'
                  ? 'Canal direto com a equipe do escritório'
                  : 'Decisões seguras com dados atualizados'}
              </div>
            </div>
          </div>
        </div>

        <div className="apex-trust-gold-cap px-6 py-4 flex flex-col justify-center lg:min-w-[270px] border-t lg:border-t-0 lg:border-l border-teal-700/30">
          <div className="font-display text-sm font-extrabold tracking-tight text-white truncate">
            {officeName}
          </div>
          <div className="text-[11px] font-medium text-teal-50 mt-0.5">{tagline}</div>
        </div>
      </div>
    </footer>
  );
}
