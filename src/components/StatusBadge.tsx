import { AlertCircle, CheckCircle2, Clock, Lock, MinusCircle } from 'lucide-react';

interface StatusLabelProps {
  tone: 'success' | 'danger' | 'warning' | 'neutral';
  label: string;
  showCheck?: boolean;
}

const TONE_CLASSES: Record<StatusLabelProps['tone'], string> = {
  success: 'text-[#0E7A4F] dark:text-[#4CC38A]',
  danger: 'text-[#B03A2E] dark:text-[#F07B6E]',
  warning: 'text-[#B86E00] dark:text-[#E8A33D]',
  neutral: 'text-[#4B5A73] dark:text-[#B3BFD3]',
};

export function StatusLabel({ tone, label, showCheck }: StatusLabelProps) {
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'danger'
        ? AlertCircle
        : tone === 'warning'
          ? Clock
          : MinusCircle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap ${TONE_CLASSES[tone]}`}>
      {(showCheck || tone !== 'neutral') && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}

export function PortalAccessLabel({ allowed }: { allowed: boolean }) {
  return allowed ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Liberado</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] whitespace-nowrap">
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>Bloqueado</span>
    </span>
  );
}

export function KpiCard({
  title,
  value,
  subtitle,
  accentColor,
}: {
  title: string;
  value: string;
  subtitle?: string;
  accentColor?: string;
}) {
  return (
    <div className="relative min-w-0 overflow-hidden rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] px-3.5 py-3 sm:px-4 sm:py-3.5 shadow-[0_8px_22px_-18px_rgba(6,17,36,0.28)] hover:border-[#D4A437]/60 dark:hover:border-[#E5BD59]/50 transition-colors">
      <div
        className="absolute inset-x-0 top-0 h-[2.5px] opacity-90"
        style={{
          background: accentColor
            ? `linear-gradient(90deg, ${accentColor}, #D4A437)`
            : 'linear-gradient(90deg, #0B2042, #1A4485, #D4A437)',
        }}
        aria-hidden="true"
      />
      <div className="text-[11px] sm:text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
        {title}
      </div>
      <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-extrabold tracking-tight font-mono-num tabular-nums text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
        {value}
      </div>
      {subtitle && (
        <div className="mt-0.5 sm:mt-1 text-[11px] sm:text-xs text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
          {subtitle}
        </div>
      )}
    </div>
  );
}
