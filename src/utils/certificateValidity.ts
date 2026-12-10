import type { HostedA1CertificateMeta } from '../types/apex.ts';
import { onlyDigits, validateCnpj, validateCpf } from './brDocuments.ts';

export type CertificateValidityStatus =
  | 'valido'
  | 'expirando'
  | 'vencido'
  | 'ainda_nao_valido'
  | 'invalido';

export interface CertificateValidityReport {
  status: CertificateValidityStatus;
  canSign: boolean;
  certificateType: 'a1' | 'a3';
  title: string;
  message: string;
  details: string[];
  validFromIso?: string;
  validToIso?: string;
  daysRemaining: number | null;
  checkedAtIso: string;
}

export interface A3CertificateValidationInput {
  signerName?: string;
  signerDoc?: string;
  tokenLabel?: string;
  provider?: 'token_usb_pkcs11' | 'assinador_serpro' | 'gov_br_externo';
  validFromIso?: string;
  validToIso?: string;
  revoked?: boolean;
  invalidReason?: string;
}

export const DEFAULT_CERTIFICATE_ALERT_DAYS = 30;
const MIN_CERTIFICATE_ALERT_DAYS = 1;
const MAX_CERTIFICATE_ALERT_DAYS = 365;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const HEX_REGEX = /^[0-9a-fA-F]{32,128}$/;

export function clampCertificateAlertDays(raw?: number | string | null): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return DEFAULT_CERTIFICATE_ALERT_DAYS;
  const rounded = Math.round(num);
  if (rounded < MIN_CERTIFICATE_ALERT_DAYS) return MIN_CERTIFICATE_ALERT_DAYS;
  if (rounded > MAX_CERTIFICATE_ALERT_DAYS) return MAX_CERTIFICATE_ALERT_DAYS;
  return rounded;
}

function formatDateBrFromDate(date: Date): string {
  const day = String(date.getUTCDate()).padStart(2, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Parses either an ISO datetime or a YYYY-MM-DD date string strictly.
 * For end-of-validity YYYY-MM-DD dates, uses 23:59:59.999Z so a certificate
 * valid until today remains usable through the end of the day.
 */
export function parseCertificateBoundaryDate(
  raw?: string | null,
  boundary: 'start' | 'end' = 'end',
): Date | null {
  const value = String(raw || '').trim();
  if (!value) return null;

  if (DATE_ONLY_REGEX.test(value)) {
    const [yearStr, monthStr, dayStr] = value.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);
    const parsed =
      boundary === 'start'
        ? new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0))
        : new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
    // Reject calendar overflow like 2026-02-31
    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() !== month - 1 ||
      parsed.getUTCDate() !== day
    ) {
      return null;
    }
    return parsed;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export function isCertificateDateExpired(
  validToRaw: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const parsed = parseCertificateBoundaryDate(validToRaw, 'end');
  if (!parsed) return false;
  return now.getTime() > parsed.getTime();
}

/**
 * Validates a hosted A1 certificate's structural metadata and validity period
 * before initiating digital signing.
 */
export function validateA1Certificate(
  cert: HostedA1CertificateMeta | null | undefined,
  now: Date = new Date(),
  expiringSoonDays: number = DEFAULT_CERTIFICATE_ALERT_DAYS,
): CertificateValidityReport {
  const alertThresholdDays = clampCertificateAlertDays(expiringSoonDays);
  const checkedAtIso = now.toISOString();

  if (!cert) {
    return {
      status: 'invalido',
      canSign: false,
      certificateType: 'a1',
      title: 'Certificado A1 não encontrado ou inválido',
      message:
        'Nenhum certificado A1 válido está selecionado. Hospede um arquivo .pfx/.p12 válido antes de assinar.',
      details: ['Nenhum certificado A1 selecionado no cofre.'],
      daysRemaining: null,
      checkedAtIso,
    };
  }

  const structuralErrors: string[] = [];
  if (!cert.subjectCn || !cert.subjectCn.trim()) {
    structuralErrors.push('Titular (CN) ausente no certificado.');
  }
  if (!cert.serialNumber || !cert.serialNumber.trim()) {
    structuralErrors.push('Número de série do certificado ausente.');
  }
  if (!cert.fingerprintSha256 || !HEX_REGEX.test(cert.fingerprintSha256.trim())) {
    structuralErrors.push('Impressão digital SHA-256 inválida ou corrompida.');
  }

  const validFrom = parseCertificateBoundaryDate(cert.validFromIso, 'start');
  const validTo = parseCertificateBoundaryDate(cert.validToIso, 'end');
  if (!validFrom || !validTo) {
    structuralErrors.push('Datas de início ou vencimento da vigência ausentes ou inválidas.');
  } else if (validTo.getTime() <= validFrom.getTime()) {
    structuralErrors.push('Data de vencimento anterior ou igual à data de emissão.');
  }

  if (structuralErrors.length > 0 || !validFrom || !validTo) {
    return {
      status: 'invalido',
      canSign: false,
      certificateType: 'a1',
      title: 'Certificado A1 inválido',
      message:
        'O certificado A1 selecionado possui metadados inválidos ou corrompidos e não pode ser usado para assinar.',
      details: structuralErrors,
      validFromIso: cert.validFromIso,
      validToIso: cert.validToIso,
      daysRemaining: null,
      checkedAtIso,
    };
  }

  const nowMs = now.getTime();
  const daysRemaining = Math.ceil((validTo.getTime() - nowMs) / MS_PER_DAY);

  if (nowMs < validFrom.getTime()) {
    const startBr = formatDateBrFromDate(validFrom);
    return {
      status: 'ainda_nao_valido',
      canSign: false,
      certificateType: 'a1',
      title: 'Certificado A1 ainda não entrou em vigência',
      message: `O certificado A1 "${cert.label}" só será válido a partir de ${startBr}. A assinatura foi bloqueada.`,
      details: [
        `Início da vigência: ${startBr}`,
        `Vencimento: ${formatDateBrFromDate(validTo)}`,
        `Emissor: ${cert.issuerCn}`,
      ],
      validFromIso: validFrom.toISOString(),
      validToIso: validTo.toISOString(),
      daysRemaining,
      checkedAtIso,
    };
  }

  if (nowMs > validTo.getTime()) {
    const expiredDays = Math.max(1, Math.floor((nowMs - validTo.getTime()) / MS_PER_DAY));
    const endBr = formatDateBrFromDate(validTo);
    return {
      status: 'vencido',
      canSign: false,
      certificateType: 'a1',
      title: 'Certificado A1 vencido',
      message: `O certificado A1 "${cert.label}" venceu em ${endBr} (há ${expiredDays} dia${expiredDays === 1 ? '' : 's'}). Renove e hospede um certificado válido antes de assinar.`,
      details: [
        `Vencido em: ${endBr} (há ${expiredDays} dia${expiredDays === 1 ? '' : 's'})`,
        `Titular: ${cert.subjectCn}`,
        `Emissor: ${cert.issuerCn}`,
      ],
      validFromIso: validFrom.toISOString(),
      validToIso: validTo.toISOString(),
      daysRemaining: -expiredDays,
      checkedAtIso,
    };
  }

  if (daysRemaining <= alertThresholdDays) {
    const endBr = formatDateBrFromDate(validTo);
    return {
      status: 'expirando',
      canSign: true,
      certificateType: 'a1',
      title: 'Certificado A1 próximo do vencimento',
      message: `O certificado A1 "${cert.label}" é válido, mas vence em ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} (${endBr}). Programe a renovação.`,
      details: [
        `Válido até: ${endBr} (${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} restante${daysRemaining === 1 ? '' : 's'})`,
        `Titular: ${cert.subjectCn}`,
        `Emissor: ${cert.issuerCn}`,
      ],
      validFromIso: validFrom.toISOString(),
      validToIso: validTo.toISOString(),
      daysRemaining,
      checkedAtIso,
    };
  }

  const endBr = formatDateBrFromDate(validTo);
  return {
    status: 'valido',
    canSign: true,
    certificateType: 'a1',
    title: 'Certificado A1 válido',
    message: `Certificado A1 verificado e vigente até ${endBr} (${daysRemaining} dias restantes).`,
    details: [
      `Válido até: ${endBr} (${daysRemaining} dias restantes)`,
      `Titular: ${cert.subjectCn}`,
      `Emissor: ${cert.issuerCn}`,
    ],
    validFromIso: validFrom.toISOString(),
    validToIso: validTo.toISOString(),
    daysRemaining,
    checkedAtIso,
  };
}

/**
 * Validates an A3 Token / Smartcard certificate configuration (expiration date,
 * start date, revocation/bridge status, and holder CPF/CNPJ check digits) before signing.
 */
export function validateA3Certificate(
  input: A3CertificateValidationInput,
  now: Date = new Date(),
  expiringSoonDays: number = DEFAULT_CERTIFICATE_ALERT_DAYS,
): CertificateValidityReport {
  const alertThresholdDays = clampCertificateAlertDays(expiringSoonDays);
  const checkedAtIso = now.toISOString();
  const label = (input.tokenLabel || '').trim() || 'Token USB / Cartão A3';

  if (input.revoked) {
    return {
      status: 'invalido',
      canSign: false,
      certificateType: 'a3',
      title: 'Certificado A3 revogado / inválido',
      message: `O certificado "${label}" consta como revogado pela Autoridade Certificadora e não pode assinar documentos.`,
      details: ['Status na cadeia ICP-Brasil: Revogado (LCR/OCSP).'],
      validFromIso: input.validFromIso,
      validToIso: input.validToIso,
      daysRemaining: null,
      checkedAtIso,
    };
  }

  if (input.invalidReason && input.invalidReason.trim()) {
    return {
      status: 'invalido',
      canSign: false,
      certificateType: 'a3',
      title: 'Certificado A3 inválido',
      message: input.invalidReason.trim(),
      details: [`Dispositivo: ${label}`],
      validFromIso: input.validFromIso,
      validToIso: input.validToIso,
      daysRemaining: null,
      checkedAtIso,
    };
  }

  const docRaw = (input.signerDoc || '').trim();
  if (docRaw) {
    const digits = onlyDigits(docRaw);
    const validDoc =
      digits.length === 11
        ? validateCpf(digits)
        : digits.length === 14
          ? validateCnpj(digits)
          : false;
    if (!validDoc) {
      return {
        status: 'invalido',
        canSign: false,
        certificateType: 'a3',
        title: 'Dados do Certificado A3 inválidos',
        message:
          'O CPF/CNPJ informado para o titular do Certificado A3 é inválido. Verifique os dígitos antes de assinar.',
        details: [`CPF/CNPJ informado: ${docRaw}`, `Dispositivo: ${label}`],
        validFromIso: input.validFromIso,
        validToIso: input.validToIso,
        daysRemaining: null,
        checkedAtIso,
      };
    }
  }

  const hasValidFrom = Boolean(input.validFromIso && input.validFromIso.trim());
  const hasValidTo = Boolean(input.validToIso && input.validToIso.trim());
  const validFrom = hasValidFrom
    ? parseCertificateBoundaryDate(input.validFromIso, 'start')
    : null;
  const validTo = hasValidTo
    ? parseCertificateBoundaryDate(input.validToIso, 'end')
    : null;

  if ((hasValidFrom && !validFrom) || (hasValidTo && !validTo)) {
    return {
      status: 'invalido',
      canSign: false,
      certificateType: 'a3',
      title: 'Data de validade do Certificado A3 inválida',
      message:
        'A data de emissão ou vencimento informada para o Certificado A3 não é válida. Corrija a data antes de prosseguir.',
      details: [`Dispositivo: ${label}`],
      validFromIso: input.validFromIso,
      validToIso: input.validToIso,
      daysRemaining: null,
      checkedAtIso,
    };
  }

  if (validFrom && validTo && validTo.getTime() <= validFrom.getTime()) {
    return {
      status: 'invalido',
      canSign: false,
      certificateType: 'a3',
      title: 'Vigência do Certificado A3 inconsistente',
      message:
        'A data de validade do Certificado A3 não pode ser anterior ou igual à data de início de vigência.',
      details: [
        `Início: ${formatDateBrFromDate(validFrom)}`,
        `Validade: ${formatDateBrFromDate(validTo)}`,
      ],
      validFromIso: validFrom.toISOString(),
      validToIso: validTo.toISOString(),
      daysRemaining: null,
      checkedAtIso,
    };
  }

  const nowMs = now.getTime();

  if (validFrom && nowMs < validFrom.getTime()) {
    const startBr = formatDateBrFromDate(validFrom);
    return {
      status: 'ainda_nao_valido',
      canSign: false,
      certificateType: 'a3',
      title: 'Certificado A3 ainda não entrou em vigência',
      message: `O certificado "${label}" só entra em vigência em ${startBr}. Não é possível assinar antes desta data.`,
      details: [`Início da vigência: ${startBr}`, `Dispositivo: ${label}`],
      validFromIso: validFrom.toISOString(),
      validToIso: validTo?.toISOString(),
      daysRemaining: validTo ? Math.ceil((validTo.getTime() - nowMs) / MS_PER_DAY) : null,
      checkedAtIso,
    };
  }

  if (validTo) {
    const daysRemaining = Math.ceil((validTo.getTime() - nowMs) / MS_PER_DAY);
    const endBr = formatDateBrFromDate(validTo);

    if (nowMs > validTo.getTime()) {
      const expiredDays = Math.max(1, Math.floor((nowMs - validTo.getTime()) / MS_PER_DAY));
      return {
        status: 'vencido',
        canSign: false,
        certificateType: 'a3',
        title: 'Certificado A3 vencido',
        message: `O certificado "${label}" venceu em ${endBr} (há ${expiredDays} dia${expiredDays === 1 ? '' : 's'}). Renove o Token/Cartão A3 antes de assinar.`,
        details: [
          `Vencido em: ${endBr} (há ${expiredDays} dia${expiredDays === 1 ? '' : 's'})`,
          `Dispositivo: ${label}`,
        ],
        validFromIso: validFrom?.toISOString(),
        validToIso: validTo.toISOString(),
        daysRemaining: -expiredDays,
        checkedAtIso,
      };
    }

    if (daysRemaining <= alertThresholdDays) {
      return {
        status: 'expirando',
        canSign: true,
        certificateType: 'a3',
        title: 'Certificado A3 próximo do vencimento',
        message: `O certificado "${label}" é válido, mas vence em ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} (${endBr}).`,
        details: [
          `Válido até: ${endBr} (${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} restante${daysRemaining === 1 ? '' : 's'})`,
          `Dispositivo: ${label}`,
        ],
        validFromIso: validFrom?.toISOString(),
        validToIso: validTo.toISOString(),
        daysRemaining,
        checkedAtIso,
      };
    }

    return {
      status: 'valido',
      canSign: true,
      certificateType: 'a3',
      title: 'Certificado A3 válido',
      message: `Certificado "${label}" verificado e vigente até ${endBr} (${daysRemaining} dias restantes).`,
      details: [
        `Válido até: ${endBr} (${daysRemaining} dias restantes)`,
        `Dispositivo: ${label}`,
      ],
      validFromIso: validFrom?.toISOString(),
      validToIso: validTo.toISOString(),
      daysRemaining,
      checkedAtIso,
    };
  }

  return {
    status: 'valido',
    canSign: true,
    certificateType: 'a3',
    title: 'Certificado A3 pronto para verificação',
    message:
      'Informe a data de validade do Token/Cartão A3 para validação automática de vencimento antes de assinar.',
    details: [`Dispositivo: ${label}`],
    daysRemaining: null,
    checkedAtIso,
  };
}

export function formatValidityBadgeLabel(report: CertificateValidityReport): string {
  switch (report.status) {
    case 'vencido':
      return 'Vencido';
    case 'ainda_nao_valido':
      return 'Fora de vigência';
    case 'invalido':
      return 'Com erro';
    case 'expirando':
      return report.daysRemaining !== null ? `Vence em ${report.daysRemaining}d` : 'Expirando';
    case 'valido':
    default:
      return report.daysRemaining !== null ? `Válido (${report.daysRemaining}d)` : 'Válido';
  }
}

export type CertificateSituationCategory =
  | 'valido'
  | 'proximo_vencimento'
  | 'vencido'
  | 'erro';

export function getCertificateSituationCategory(
  report: CertificateValidityReport,
): CertificateSituationCategory {
  if (report.status === 'vencido') return 'vencido';
  if (report.status === 'expirando') return 'proximo_vencimento';
  if (report.status === 'invalido' || report.status === 'ainda_nao_valido') return 'erro';
  return 'valido';
}

export function formatCertificateSituationLabel(
  report: CertificateValidityReport,
): 'Válido' | 'Próximo do vencimento' | 'Vencido' | 'Com erro' {
  const cat = getCertificateSituationCategory(report);
  switch (cat) {
    case 'vencido':
      return 'Vencido';
    case 'proximo_vencimento':
      return 'Próximo do vencimento';
    case 'erro':
      return 'Com erro';
    case 'valido':
    default:
      return 'Válido';
  }
}

export function formatCertificateDateBr(raw?: string | null): string {
  const parsed = parseCertificateBoundaryDate(raw, 'start');
  if (!parsed) return 'Não informada';
  return formatDateBrFromDate(parsed);
}

export interface CertificateAlertEntry {
  id: string;
  label: string;
  certType: 'a1' | 'a3';
  situation: CertificateSituationCategory;
  validToBr: string;
  daysRemaining: number | null;
  message: string;
}

export interface CertificateAlertsSummary {
  severity: 'danger' | 'warning' | 'ok' | 'empty';
  totalConfigured: number;
  validCount: number;
  expiringCount: number;
  expiredCount: number;
  errorCount: number;
  alerts: CertificateAlertEntry[];
}

export function summarizeCertificateAlerts(
  a1Certs: HostedA1CertificateMeta[],
  a3Input?: A3CertificateValidationInput | null,
  now: Date = new Date(),
  expiringSoonDays: number = DEFAULT_CERTIFICATE_ALERT_DAYS,
): CertificateAlertsSummary {
  const alertThresholdDays = clampCertificateAlertDays(expiringSoonDays);
  const alerts: CertificateAlertEntry[] = [];
  let validCount = 0;
  let expiringCount = 0;
  let expiredCount = 0;
  let errorCount = 0;
  let totalConfigured = 0;

  for (const cert of a1Certs || []) {
    totalConfigured += 1;
    const report = validateA1Certificate(cert, now, alertThresholdDays);
    const situation = getCertificateSituationCategory(report);
    if (situation === 'valido') {
      validCount += 1;
    } else if (situation === 'proximo_vencimento') {
      expiringCount += 1;
      alerts.push({
        id: cert.id,
        label: cert.label || cert.subjectCn,
        certType: 'a1',
        situation,
        validToBr: formatCertificateDateBr(cert.validToIso),
        daysRemaining: report.daysRemaining,
        message: report.message,
      });
    } else if (situation === 'vencido') {
      expiredCount += 1;
      alerts.push({
        id: cert.id,
        label: cert.label || cert.subjectCn,
        certType: 'a1',
        situation,
        validToBr: formatCertificateDateBr(cert.validToIso),
        daysRemaining: report.daysRemaining,
        message: report.message,
      });
    } else {
      errorCount += 1;
      alerts.push({
        id: cert.id,
        label: cert.label || cert.subjectCn,
        certType: 'a1',
        situation,
        validToBr: formatCertificateDateBr(cert.validToIso),
        daysRemaining: report.daysRemaining,
        message: report.message,
      });
    }
  }

  const hasConfiguredA3 = Boolean(
    a3Input &&
      ((a3Input.signerName && a3Input.signerName.trim()) ||
        (a3Input.validToIso && a3Input.validToIso.trim()) ||
        (a3Input.signerDoc && a3Input.signerDoc.trim())),
  );

  if (hasConfiguredA3 && a3Input) {
    totalConfigured += 1;
    const report = validateA3Certificate(a3Input, now, alertThresholdDays);
    const situation = getCertificateSituationCategory(report);
    const label = (a3Input.tokenLabel || 'Token / Cartão A3').trim();
    if (situation === 'valido') {
      validCount += 1;
    } else if (situation === 'proximo_vencimento') {
      expiringCount += 1;
      alerts.push({
        id: 'token-a3',
        label,
        certType: 'a3',
        situation,
        validToBr: formatCertificateDateBr(a3Input.validToIso),
        daysRemaining: report.daysRemaining,
        message: report.message,
      });
    } else if (situation === 'vencido') {
      expiredCount += 1;
      alerts.push({
        id: 'token-a3',
        label,
        certType: 'a3',
        situation,
        validToBr: formatCertificateDateBr(a3Input.validToIso),
        daysRemaining: report.daysRemaining,
        message: report.message,
      });
    } else {
      errorCount += 1;
      alerts.push({
        id: 'token-a3',
        label,
        certType: 'a3',
        situation,
        validToBr: formatCertificateDateBr(a3Input.validToIso),
        daysRemaining: report.daysRemaining,
        message: report.message,
      });
    }
  }

  // Prioritize expired & errored first, then expiring soonest
  alerts.sort((a, b) => {
    const rank = (s: CertificateSituationCategory) =>
      s === 'vencido' ? 0 : s === 'erro' ? 1 : s === 'proximo_vencimento' ? 2 : 3;
    const diff = rank(a.situation) - rank(b.situation);
    if (diff !== 0) return diff;
    return (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999);
  });

  const severity: CertificateAlertsSummary['severity'] =
    totalConfigured === 0
      ? 'empty'
      : expiredCount > 0 || errorCount > 0
        ? 'danger'
        : expiringCount > 0
          ? 'warning'
          : 'ok';

  return {
    severity,
    totalConfigured,
    validCount,
    expiringCount,
    expiredCount,
    errorCount,
    alerts,
  };
}

