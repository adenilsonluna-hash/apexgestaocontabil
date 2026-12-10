import { AlertTriangle, CheckCircle2, Clock, ShieldAlert } from 'lucide-react';
import type { CertificateValidityReport } from '../utils/certificateValidity';
import { formatValidityBadgeLabel } from '../utils/certificateValidity';

interface CertificateValidityAlertProps {
  report: CertificateValidityReport;
  compact?: boolean;
  className?: string;
}

/**
 * Displays a clear pre-signing validity alert for A1 or A3 certificates:
 * - Red blocking alert for expired, not-yet-valid, or invalid/revoked certificates
 * - Amber warning for certificates expiring within 30 days
 * - Compact emerald confirmation when valid
 */
export function CertificateValidityAlert({
  report,
  compact = false,
  className = '',
}: CertificateValidityAlertProps) {
  const isBlocked = !report.canSign;
  const isExpiring = report.status === 'expirando';

  if (isBlocked) {
    return (
      <div
        role="alert"
        data-testid="cert-validity-alert"
        data-validity-status={report.status}
        className={`rounded-xl border border-[#DC2626]/50 dark:border-[#C94A4A] bg-[#FEF2F2] dark:bg-[#2B1216] p-3 text-[#991B1B] dark:text-[#FCA5A5] space-y-1 ${className}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#DC2626] dark:text-[#F87171]" />
            <span className="text-xs font-extrabold truncate">{report.title}</span>
          </div>
          <span className="shrink-0 font-mono-num text-[11px] font-extrabold text-[#DC2626] dark:text-[#F87171]">
            {formatValidityBadgeLabel(report)}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[#7A1B1B] dark:text-[#FECACA]">
          {report.message}
        </p>
        {!compact && report.details.length > 0 && (
          <ul className="space-y-0.5 text-[11px] text-[#8A1C1C]/90 dark:text-[#FCA5A5]/90 pl-4 list-disc">
            {report.details.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (isExpiring) {
    return (
      <div
        role="status"
        data-testid="cert-validity-alert"
        data-validity-status={report.status}
        className={`rounded-xl border border-[#EA580C]/45 dark:border-[#9A3412] bg-[#FFF7ED] dark:bg-[#2A170B] p-2.5 text-[#9A3412] dark:text-[#FDBA74] space-y-1 ${className}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#EA580C] dark:text-[#FB923C]" />
            <span className="text-xs font-extrabold truncate">{report.title}</span>
          </div>
          <span className="shrink-0 font-mono-num text-[11px] font-extrabold text-[#EA580C] dark:text-[#FB923C]">
            {formatValidityBadgeLabel(report)}
          </span>
        </div>
        {!compact && <p className="text-[11px] leading-relaxed">{report.message}</p>}
      </div>
    );
  }

  return (
    <div
      role="status"
      data-testid="cert-validity-badge"
      data-validity-status={report.status}
      className={`rounded-xl border border-[#16A34A]/30 dark:border-[#1E4B3E] bg-[#F0FDF4] dark:bg-[#0D2620] px-3 py-2 text-[#166534] dark:text-[#86EFAC] ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {report.daysRemaining !== null ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16A34A] dark:text-[#4ADE80]" />
          ) : (
            <Clock className="h-3.5 w-3.5 shrink-0 text-[#16A34A] dark:text-[#4ADE80]" />
          )}
          <span className="text-[11px] font-bold truncate">{report.title}</span>
        </div>
        <span className="shrink-0 font-mono-num text-[11px] font-extrabold">
          {formatValidityBadgeLabel(report)}
        </span>
      </div>
      {!compact && (
        <p className="mt-1 text-[11px] text-[#166534]/85 dark:text-[#A3DFCF]">{report.message}</p>
      )}
    </div>
  );
}
