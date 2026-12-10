import { AlertOctagon, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { CertificateSituationCategory, CertificateValidityReport } from '../utils/certificateValidity';
import {
  formatCertificateDateBr,
  formatCertificateSituationLabel,
  getCertificateSituationCategory,
} from '../utils/certificateValidity';

export type CertificateAlertTone = 'green' | 'orange' | 'red';

export function getCertificateAlertTone(
  situation: CertificateSituationCategory,
): CertificateAlertTone {
  if (situation === 'vencido' || situation === 'erro') return 'red';
  if (situation === 'proximo_vencimento') return 'orange';
  return 'green';
}

export function buildCertificateIconTooltip(
  report: CertificateValidityReport,
  alertDays?: number,
): string {
  const situation = getCertificateSituationCategory(report);
  const label = formatCertificateSituationLabel(report);
  const validTo = report.validToIso ? formatCertificateDateBr(report.validToIso) : null;

  if (situation === 'vencido') {
    const overdue =
      report.daysRemaining !== null ? ` (há ${Math.abs(report.daysRemaining)}d)` : '';
    return validTo ? `Vencido em ${validTo}${overdue}` : 'Certificado vencido';
  }
  if (situation === 'erro') {
    return `${label}: ${report.message}`;
  }
  if (situation === 'proximo_vencimento') {
    const rem = report.daysRemaining !== null ? ` em ${report.daysRemaining}d` : '';
    const limitNote = alertDays ? ` · alerta ≤ ${alertDays}d` : '';
    return `Próximo ao vencimento${rem}${validTo ? ` (${validTo})` : ''}${limitNote}`;
  }
  if (validTo && report.daysRemaining !== null) {
    return `Dentro da validade até ${validTo} (${report.daysRemaining}d restantes)`;
  }
  return 'Dentro da validade';
}

interface CertificateStatusIconProps {
  report: CertificateValidityReport;
  alertDays?: number;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Displays ONLY a clean semantic expiration status icon:
 * - Green check: within validity
 * - Orange warning: approaching expiration (within configurable alert days)
 * - Red alert: expired or invalid/error
 */
export function CertificateStatusIcon({
  report,
  alertDays,
  size = 'md',
  className = '',
}: CertificateStatusIconProps) {
  const situation = getCertificateSituationCategory(report);
  const tone = getCertificateAlertTone(situation);
  const tooltip = buildCertificateIconTooltip(report, alertDays);
  const sizeClass = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

  if (tone === 'red') {
    return (
      <span
        role="img"
        aria-label={tooltip}
        title={tooltip}
        data-testid="cert-status-icon"
        data-alert-tone="red"
        data-situation={situation}
        className={`inline-flex items-center justify-center shrink-0 text-[#DC2626] dark:text-[#F87171] ${className}`}
      >
        <AlertOctagon className={sizeClass} strokeWidth={2.2} aria-hidden="true" />
      </span>
    );
  }

  if (tone === 'orange') {
    return (
      <span
        role="img"
        aria-label={tooltip}
        title={tooltip}
        data-testid="cert-status-icon"
        data-alert-tone="orange"
        data-situation={situation}
        className={`inline-flex items-center justify-center shrink-0 text-[#EA580C] dark:text-[#FB923C] ${className}`}
      >
        <AlertTriangle className={sizeClass} strokeWidth={2.2} aria-hidden="true" />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={tooltip}
      title={tooltip}
      data-testid="cert-status-icon"
      data-alert-tone="green"
      data-situation={situation}
      className={`inline-flex items-center justify-center shrink-0 text-[#16A34A] dark:text-[#4ADE80] ${className}`}
    >
      <CheckCircle2 className={sizeClass} strokeWidth={2.2} aria-hidden="true" />
    </span>
  );
}
