import type {
  A3SigningPreferences,
  HostedA1CertificateMeta,
  SignaturePlacement,
} from '../types/apex';
import {
  CertificateValidityReport,
  CertificateValidityStatus,
  formatValidityBadgeLabel,
  parseCertificateBoundaryDate,
  validateA1Certificate,
  validateA3Certificate,
} from './certificateValidity';
import { STUDIO_TOKEN_A3_VALUE } from './signingStudio';

export interface QuickCertificateItem {
  id: string;
  value: string;
  kind: 'a1' | 'a3';
  title: string;
  holder: string;
  documentNumber?: string;
  issuer: string;
  validToIso?: string;
  expirationDateBr: string;
  statusLabel: string;
  validityStatus: CertificateValidityStatus;
  canSign: boolean;
  daysRemaining: number | null;
  isDefault: boolean;
  isDemo?: boolean;
  cert?: HostedA1CertificateMeta;
  validityReport: CertificateValidityReport;
}

export function formatExpirationDateBr(raw?: string | null): string {
  const parsed = parseCertificateBoundaryDate(raw, 'end');
  if (!parsed) return 'Não informada';
  const day = String(parsed.getUTCDate()).padStart(2, '0');
  const month = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const year = parsed.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Builds the unified quick-scroll certificate list (hosted A1 certificates + configured Token A3),
 * displaying each certificate's expiration date and validity status clearly.
 */
export function buildQuickCertificateList(
  hostedA1Certs: HostedA1CertificateMeta[],
  a3Prefs?: A3SigningPreferences,
  fallbackHolderName?: string,
  now: Date = new Date(),
  expiringSoonDays?: number,
): QuickCertificateItem[] {
  const a1Items: QuickCertificateItem[] = hostedA1Certs.map((cert) => {
    const report = validateA1Certificate(cert, now, expiringSoonDays);
    return {
      id: cert.id,
      value: `a1:${cert.id}`,
      kind: 'a1',
      title: cert.label || cert.subjectCn,
      holder: cert.subjectCn,
      documentNumber: cert.documentNumber,
      issuer: cert.issuerCn || 'Autoridade Certificadora',
      validToIso: cert.validToIso,
      expirationDateBr: formatExpirationDateBr(cert.validToIso),
      statusLabel: formatValidityBadgeLabel(report),
      validityStatus: report.status,
      canSign: report.canSign,
      daysRemaining: report.daysRemaining,
      isDefault: Boolean(cert.isDefault),
      isDemo: Boolean(cert.isDemo),
      cert,
      validityReport: report,
    };
  });

  const a3Holder = (a3Prefs?.defaultSignerName || fallbackHolderName || '').trim();
  const a3Label = (a3Prefs?.defaultTokenLabel || 'Token / Cartão A3').trim();
  const a3Report = validateA3Certificate(
    {
      signerName: a3Holder,
      signerDoc: a3Prefs?.defaultSignerDoc,
      tokenLabel: a3Label,
      provider: a3Prefs?.defaultProvider || 'token_usb_pkcs11',
      validFromIso: a3Prefs?.defaultValidFrom,
      validToIso: a3Prefs?.defaultValidTo,
    },
    now,
    expiringSoonDays,
  );

  const a3Item: QuickCertificateItem = {
    id: 'token-a3',
    value: STUDIO_TOKEN_A3_VALUE,
    kind: 'a3',
    title: a3Label,
    holder: a3Holder || 'Token USB / Cartão Inteligente',
    documentNumber: a3Prefs?.defaultSignerDoc,
    issuer:
      a3Prefs?.defaultIssuerCn?.trim() ||
      (a3Prefs?.defaultProvider === 'assinador_serpro'
        ? 'Assinador Serpro'
        : a3Prefs?.defaultProvider === 'gov_br_externo'
          ? 'Gov.br / Externo'
          : 'Token USB / Smartcard A3'),
    validToIso: a3Prefs?.defaultValidTo,
    expirationDateBr: formatExpirationDateBr(a3Prefs?.defaultValidTo),
    statusLabel: a3Prefs?.defaultValidTo
      ? formatValidityBadgeLabel(a3Report)
      : 'Configurar validade',
    validityStatus: a3Report.status,
    canSign: a3Report.canSign,
    daysRemaining: a3Report.daysRemaining,
    isDefault: false,
    validityReport: a3Report,
  };

  // Sort: default valid A1 first, then valid A1s, then valid A3, then expired/invalid last
  const combined = [...a1Items, a3Item];
  combined.sort((a, b) => {
    const score = (item: QuickCertificateItem) => {
      if (!item.canSign) return 40;
      if (item.kind === 'a1' && item.isDefault) return 0;
      if (item.kind === 'a1') return 10;
      return 20;
    };
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return a.title.localeCompare(b.title, 'pt-BR');
  });

  return combined;
}

/**
 * Instant search filter for the quick-scroll certificate list.
 */
export function filterQuickCertificates(
  items: QuickCertificateItem[],
  query: string,
): QuickCertificateItem[] {
  const q = normalizeSearch(query);
  if (!q) return items;
  return items.filter((item) => {
    const haystack = normalizeSearch(
      [
        item.title,
        item.holder,
        item.issuer,
        item.kind,
        item.expirationDateBr,
        item.documentNumber || '',
        item.statusLabel,
      ].join(' '),
    );
    return haystack.includes(q);
  });
}

export interface QuickSignReadinessResult {
  ready: boolean;
  reason?: string;
}

/**
 * Streamlined signing readiness check:
 * - Requires a loaded PDF (from system or computer)
 * - Requires a valid, non-expired certificate selected
 * - Uses live visual placement directly (no redundant manual "Save coordinates" gate)
 * - For A3, checks titular and PIN only when needed
 */
export function evaluateQuickSignReadiness(params: {
  hasPdfBytes: boolean;
  certificateMode: 'a1' | 'a3';
  hasSelectedA1: boolean;
  certificateValidity?: CertificateValidityReport | null;
  placement?: SignaturePlacement | null;
  a3SignerName?: string;
  a3Provider?: 'token_usb_pkcs11' | 'assinador_serpro' | 'gov_br_externo';
  a3Pin?: string;
}): QuickSignReadinessResult {
  if (!params.hasPdfBytes) {
    return {
      ready: false,
      reason: 'Escolha um documento do sistema ou carregue um PDF do computador.',
    };
  }
  if (params.certificateMode === 'a1' && !params.hasSelectedA1) {
    return {
      ready: false,
      reason: 'Selecione ou configure um Certificado A1 para assinar.',
    };
  }
  if (params.certificateValidity && !params.certificateValidity.canSign) {
    return {
      ready: false,
      reason: params.certificateValidity.message,
    };
  }
  if (!params.placement) {
    return {
      ready: false,
      reason: 'Posicione o local da assinatura na página do PDF.',
    };
  }
  if (params.certificateMode === 'a3') {
    if (!params.a3SignerName?.trim()) {
      return {
        ready: false,
        reason: 'Informe o nome do titular do Token A3.',
      };
    }
    if (params.a3Provider !== 'gov_br_externo' && (params.a3Pin || '').trim().length < 4) {
      return {
        ready: false,
        reason: 'Informe o PIN do Token A3 (mínimo 4 caracteres).',
      };
    }
  }
  return { ready: true };
}

export interface SignedDocumentSendPayload {
  summaryText: string;
  whatsappHref: string;
  mailtoHref: string;
}

/**
 * Builds direct send links (WhatsApp / Email) and copyable summary for a newly signed PDF.
 */
export function buildSignedDocumentSendPayload(params: {
  signedFileName: string;
  companyName?: string;
  signerName: string;
  protocolo: string;
  signedAtDisplay: string;
  clientEmail?: string;
  clientPhone?: string;
}): SignedDocumentSendPayload {
  const companyPart = params.companyName ? ` (${params.companyName})` : '';
  const summaryText = [
    `Documento assinado digitalmente${companyPart}`,
    `Arquivo: ${params.signedFileName}`,
    `Assinado por: ${params.signerName}`,
    `Protocolo: ${params.protocolo}`,
    `Data/Hora: ${params.signedAtDisplay}`,
  ].join('\n');

  const rawDigits = String(params.clientPhone || '').replace(/\D/g, '');
  const brPhone =
    rawDigits.length === 10 || rawDigits.length === 11
      ? `55${rawDigits}`
      : rawDigits.length >= 12
        ? rawDigits
        : '';
  const encodedBody = encodeURIComponent(summaryText);
  const whatsappHref = brPhone
    ? `https://wa.me/${brPhone}?text=${encodedBody}`
    : `https://api.whatsapp.com/send?text=${encodedBody}`;

  const emailTo = (params.clientEmail || '').trim();
  const subject = encodeURIComponent(
    `Documento Assinado Digitalmente — ${params.signedFileName}`,
  );
  const mailtoHref = `mailto:${encodeURIComponent(emailTo)}?subject=${subject}&body=${encodedBody}`;

  return {
    summaryText,
    whatsappHref,
    mailtoHref,
  };
}
