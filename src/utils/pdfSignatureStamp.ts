import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type {
  CertificateUsageAction,
  CertificateUsageLogEntry,
  HostedA1CertificateMeta,
  SignaturePlacement,
} from '../types/apex';
import type { CertificateValidityReport } from './certificateValidity';

export interface StampSizePreset {
  id: 'compacto' | 'padrao' | 'amplo';
  label: string;
  widthPercent: number;
  heightPercent: number;
}

export const SIGNATURE_STAMP_SIZES: StampSizePreset[] = [
  { id: 'compacto', label: 'Compacto', widthPercent: 30, heightPercent: 8.5 },
  { id: 'padrao', label: 'Padrão', widthPercent: 38, heightPercent: 10.5 },
  { id: 'amplo', label: 'Amplo', widthPercent: 48, heightPercent: 12.5 },
];

export const SIGNATURE_QUICK_POSITIONS: Array<{
  id: string;
  label: string;
  xPercent: number;
  yPercent: number;
}> = [
  { id: 'bottom-left', label: 'Rodapé esquerdo', xPercent: 5, yPercent: 83 },
  { id: 'bottom-center', label: 'Rodapé centro', xPercent: 31, yPercent: 83 },
  { id: 'bottom-right', label: 'Rodapé direito', xPercent: 57, yPercent: 83 },
  { id: 'mid-right', label: 'Acima da assinatura', xPercent: 54, yPercent: 68 },
  { id: 'top-right', label: 'Cabeçalho direito', xPercent: 57, yPercent: 6 },
];

/**
 * Clamps a signature placement strictly inside valid page bounds.
 */
export function clampSignaturePlacement(
  placement: Partial<SignaturePlacement>,
  totalPages: number,
): SignaturePlacement {
  const safeTotal = Math.max(1, Math.floor(totalPages || 1));
  const widthPercent = Math.min(55, Math.max(22, Number(placement.widthPercent ?? 38)));
  const heightPercent = Math.min(18, Math.max(7.5, Number(placement.heightPercent ?? 10.5)));
  const xPercent = Math.min(100 - widthPercent, Math.max(2, Number(placement.xPercent ?? 57)));
  const yPercent = Math.min(100 - heightPercent, Math.max(2, Number(placement.yPercent ?? 83)));
  const page = Math.min(
    safeTotal,
    Math.max(1, Math.floor(placement.page && placement.page > 0 ? placement.page : safeTotal)),
  );
  return {
    page,
    xPercent: Number(xPercent.toFixed(2)),
    yPercent: Number(yPercent.toFixed(2)),
    widthPercent: Number(widthPercent.toFixed(2)),
    heightPercent: Number(heightPercent.toFixed(2)),
  };
}

/**
 * Converts browser top-left percentage placement into PDF bottom-left point coordinates.
 */
export function computePdfRectFromPercentPlacement(
  pageWidthPt: number,
  pageHeightPt: number,
  placement: SignaturePlacement,
): { x: number; y: number; width: number; height: number } {
  const width = (placement.widthPercent / 100) * pageWidthPt;
  const height = (placement.heightPercent / 100) * pageHeightPt;
  const x = (placement.xPercent / 100) * pageWidthPt;
  const y = Math.max(6, pageHeightPt - (placement.yPercent / 100) * pageHeightPt - height);
  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
  };
}

function toWinAnsiSafe(raw: string): string {
  return String(raw || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00B7/g, '|')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fitWinAnsi(text: string, maxChars: number): string {
  const clean = toWinAnsiSafe(text);
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...`;
}

/**
 * Stamps a visible digital signature seal onto a PDF (client-side for Token A3 / custom placement).
 */
export async function stampVisibleSignatureClientPdf(
  pdfBytes: Uint8Array,
  options: {
    method: 'a1' | 'a3';
    signerName: string;
    signerDoc?: string;
    issuerCn?: string;
    serialNumber?: string;
    tokenLabel?: string;
    protocol: string;
    signedAtIso: string;
    signerIp: string;
    placement: Partial<SignaturePlacement>;
  },
): Promise<{ stampedBytes: Uint8Array; resolvedPlacement: SignaturePlacement; totalPages: number }> {
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const totalPages = Math.max(1, pages.length);
  const resolvedPlacement = clampSignaturePlacement(options.placement, totalPages);
  const targetPage = pages[resolvedPlacement.page - 1];
  const { width: pageW, height: pageH } = targetPage.getSize();
  const rect = computePdfRectFromPercentPlacement(pageW, pageH, resolvedPlacement);

  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const isA1 = options.method === 'a1';
  const accentColor = isA1 ? rgb(0.055, 0.478, 0.36) : rgb(0.043, 0.275, 0.42);
  const bgColor = isA1 ? rgb(0.945, 0.985, 0.968) : rgb(0.94, 0.972, 0.992);
  const textDark = rgb(0.06, 0.13, 0.22);
  const textMuted = rgb(0.28, 0.36, 0.46);

  targetPage.drawRectangle({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    color: bgColor,
    borderColor: accentColor,
    borderWidth: 1.15,
  });

  targetPage.drawRectangle({
    x: rect.x,
    y: rect.y,
    width: 4,
    height: rect.height,
    color: accentColor,
  });

  const badgeRadius = Math.min(11, Math.max(7, rect.height * 0.17));
  const badgeCx = rect.x + 4 + badgeRadius + 6;
  const badgeCy = rect.y + rect.height / 2;
  targetPage.drawCircle({
    x: badgeCx,
    y: badgeCy,
    size: badgeRadius,
    color: accentColor,
  });
  targetPage.drawLine({
    start: { x: badgeCx - badgeRadius * 0.42, y: badgeCy - badgeRadius * 0.04 },
    end: { x: badgeCx - badgeRadius * 0.1, y: badgeCy - badgeRadius * 0.36 },
    thickness: 1.5,
    color: rgb(1, 1, 1),
  });
  targetPage.drawLine({
    start: { x: badgeCx - badgeRadius * 0.1, y: badgeCy - badgeRadius * 0.36 },
    end: { x: badgeCx + badgeRadius * 0.44, y: badgeCy + badgeRadius * 0.34 },
    thickness: 1.5,
    color: rgb(1, 1, 1),
  });

  const padX = badgeCx + badgeRadius + 7;
  const textAreaW = Math.max(60, rect.width - (padX - rect.x) - 6);
  const maxCharsTitle = Math.max(20, Math.floor(textAreaW / 4.5));
  const maxCharsBody = Math.max(24, Math.floor(textAreaW / 3.9));
  const titleSize = Math.min(8.0, Math.max(6.2, rect.height * 0.108));
  const bodySize = Math.min(6.9, Math.max(5.4, rect.height * 0.09));
  const lineStep = Math.max(7.0, rect.height / 6.2);

  let cursorY = rect.y + rect.height - lineStep * 1.15;

  const badgeTitle = isA1
    ? 'ASSINADO DIGITALMENTE - CERTIFICADO A1'
    : 'ASSINADO DIGITALMENTE - CERTIFICADO A3';
  targetPage.drawText(fitWinAnsi(badgeTitle, maxCharsTitle), {
    x: padX,
    y: cursorY,
    size: titleSize,
    font: fontBold,
    color: accentColor,
  });

  cursorY -= lineStep * 1.08;
  const signerLine = options.signerDoc
    ? `${options.signerName} (${options.signerDoc})`
    : options.signerName;
  targetPage.drawText(fitWinAnsi(signerLine, maxCharsBody), {
    x: padX,
    y: cursorY,
    size: bodySize + 0.3,
    font: fontBold,
    color: textDark,
  });

  cursorY -= lineStep;
  const dateDisplay = options.signedAtIso.replace('T', ' ').slice(0, 19) + ' UTC';
  targetPage.drawText(fitWinAnsi(`Data/Hora: ${dateDisplay} | IP: ${options.signerIp}`, maxCharsBody), {
    x: padX,
    y: cursorY,
    size: bodySize,
    font: fontMono,
    color: textMuted,
  });

  cursorY -= lineStep;
  const tokenDesc = options.issuerCn
    ? `Emissor: ${options.issuerCn}`
    : options.tokenLabel
      ? `Dispositivo A3: ${options.tokenLabel}`
      : 'Dispositivo Criptografico A3 (Token/Smartcard)';
  targetPage.drawText(fitWinAnsi(tokenDesc, maxCharsBody), {
    x: padX,
    y: cursorY,
    size: bodySize,
    font: fontRegular,
    color: textMuted,
  });

  cursorY -= lineStep;
  const protoLine = options.serialNumber
    ? `Protocolo: ${options.protocol} | Serie: ${options.serialNumber.slice(0, 14)}`
    : `Protocolo: ${options.protocol}`;
  targetPage.drawText(fitWinAnsi(protoLine, maxCharsBody), {
    x: padX,
    y: cursorY,
    size: bodySize,
    font: fontMono,
    color: accentColor,
  });

  const existingKeywords = pdfDoc.getKeywords() || '';
  const extraKeyword = toWinAnsiSafe(
    `AssinaturaDigital:${options.method.toUpperCase()} Protocolo:${options.protocol} IP:${options.signerIp} Timestamp:${options.signedAtIso}`,
  );
  pdfDoc.setKeywords(existingKeywords ? [existingKeywords, extraKeyword] : [extraKeyword]);
  pdfDoc.setModificationDate(new Date(options.signedAtIso));

  const stampedBytes = await pdfDoc.save();
  return { stampedBytes, resolvedPlacement, totalPages };
}

export function arrayBufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function blobToUint8Array(blob: Blob): Promise<Uint8Array> {
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Checks validity days remaining for a hosted A1 certificate.
 */
export function getCertificateDaysRemaining(validToIso?: string, nowMs = Date.now()): number | null {
  if (!validToIso) return null;
  const expiresMs = new Date(validToIso).getTime();
  if (Number.isNaN(expiresMs)) return null;
  return Math.ceil((expiresMs - nowMs) / (24 * 60 * 60 * 1000));
}

// =============================================================================
// Backend A1 Certificate Vault API Client
// =============================================================================

export const CERTIFICATES_UPDATED_EVENT = 'apex:certificates-updated';

export function notifyCertificatesUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CERTIFICATES_UPDATED_EVENT));
  }
}

export interface CertificateActorContext {
  actorName?: string;
  actorRole?: string;
}

function buildActorHeaders(actor?: CertificateActorContext): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (actor?.actorRole) headers['x-apex-role'] = actor.actorRole;
  if (actor?.actorName) headers['x-apex-actor'] = actor.actorName;
  return headers;
}

export async function listHostedA1Certificates(): Promise<HostedA1CertificateMeta[]> {
  try {
    const res = await fetch('/api/certificates/a1', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { ok?: boolean; certificates?: HostedA1CertificateMeta[] };
    return Array.isArray(data.certificates) ? data.certificates : [];
  } catch {
    return [];
  }
}

export async function listCertificateUsageLogs(filters?: {
  certId?: string;
  companyId?: string;
  limit?: number;
}): Promise<CertificateUsageLogEntry[]> {
  try {
    const params = new URLSearchParams();
    if (filters?.certId) params.set('certId', filters.certId);
    if (filters?.companyId) params.set('companyId', filters.companyId);
    if (filters?.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    const res = await fetch(`/api/certificates/a1/logs${qs ? `?${qs}` : ''}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { ok?: boolean; logs?: CertificateUsageLogEntry[] };
    return Array.isArray(data.logs) ? data.logs : [];
  } catch {
    return [];
  }
}

export async function uploadHostedA1Certificate(input: {
  file: File;
  password: string;
  label?: string;
  companyId?: string;
  companyName?: string;
  actorName?: string;
  actorRole?: string;
}): Promise<HostedA1CertificateMeta> {
  const buf = await input.file.arrayBuffer();
  const pfxBase64 = arrayBufferToBase64(buf);
  const res = await fetch('/api/certificates/a1', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildActorHeaders(input),
    },
    body: JSON.stringify({
      pfxBase64,
      password: input.password,
      fileName: input.file.name,
      label: input.label,
      companyId: input.companyId,
      companyName: input.companyName,
      actorName: input.actorName,
      actorRole: input.actorRole,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    certificate?: HostedA1CertificateMeta;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.certificate) {
    throw new Error(data.error || 'Não foi possível salvar o certificado A1.');
  }
  notifyCertificatesUpdated();
  return data.certificate;
}

export async function replaceHostedA1Certificate(input: {
  certId: string;
  file: File;
  password: string;
  label?: string;
  companyId?: string;
  companyName?: string;
  reason?: string;
  actorName?: string;
  actorRole?: string;
}): Promise<HostedA1CertificateMeta> {
  const buf = await input.file.arrayBuffer();
  const pfxBase64 = arrayBufferToBase64(buf);
  const res = await fetch(`/api/certificates/a1/${encodeURIComponent(input.certId)}/replace`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...buildActorHeaders(input),
    },
    body: JSON.stringify({
      pfxBase64,
      password: input.password,
      fileName: input.file.name,
      label: input.label,
      companyId: input.companyId,
      companyName: input.companyName,
      reason: input.reason,
      actorName: input.actorName,
      actorRole: input.actorRole,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    certificate?: HostedA1CertificateMeta;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.certificate) {
    throw new Error(data.error || 'Não foi possível substituir o certificado A1.');
  }
  notifyCertificatesUpdated();
  return data.certificate;
}

export async function createDemoHostedA1Certificate(input: {
  holderName: string;
  documentDigits?: string;
  label?: string;
  companyId?: string;
  companyName?: string;
  actorName?: string;
  actorRole?: string;
}): Promise<HostedA1CertificateMeta> {
  const res = await fetch('/api/certificates/a1/demo', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildActorHeaders(input),
    },
    body: JSON.stringify(input),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    certificate?: HostedA1CertificateMeta;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.certificate) {
    throw new Error(data.error || 'Não foi possível gerar o certificado A1 de homologação.');
  }
  notifyCertificatesUpdated();
  return data.certificate;
}

export async function setDefaultHostedA1Certificate(
  certId: string,
  actor?: CertificateActorContext,
): Promise<HostedA1CertificateMeta> {
  const res = await fetch(`/api/certificates/a1/${encodeURIComponent(certId)}/default`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildActorHeaders(actor),
    },
    body: JSON.stringify({
      actorName: actor?.actorName,
      actorRole: actor?.actorRole,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    certificate?: HostedA1CertificateMeta;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.certificate) {
    throw new Error(data.error || 'Não foi possível definir certificado A1 padrão.');
  }
  notifyCertificatesUpdated();
  return data.certificate;
}

export async function validateHostedA1CertificateApi(
  certId: string,
): Promise<CertificateValidityReport> {
  const res = await fetch(`/api/certificates/a1/${encodeURIComponent(certId)}/validate`, {
    headers: { Accept: 'application/json' },
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    report?: CertificateValidityReport;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.report) {
    return {
      status: 'invalido',
      canSign: false,
      certificateType: 'a1',
      title: 'Certificado A1 inválido ou indisponível',
      message:
        data.error ||
        'Não foi possível validar o certificado A1 no servidor antes de iniciar a assinatura.',
      details: ['Verifique se o certificado A1 ainda está salvo no cofre.'],
      daysRemaining: null,
      checkedAtIso: new Date().toISOString(),
    };
  }
  return data.report;
}

export async function deleteHostedA1Certificate(
  certId: string,
  actor?: CertificateActorContext,
): Promise<void> {
  const res = await fetch(`/api/certificates/a1/${encodeURIComponent(certId)}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      ...buildActorHeaders(actor),
    },
    body: JSON.stringify({
      actorName: actor?.actorName,
      actorRole: actor?.actorRole,
    }),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Não foi possível remover o certificado A1.');
  }
  notifyCertificatesUpdated();
}

export async function recordA3CertificateAuditLog(input: {
  action: Extract<
    CertificateUsageAction,
    'cadastro' | 'substituicao' | 'preparo_a3' | 'importacao_a3' | 'erro_validacao'
  >;
  status?: 'sucesso' | 'bloqueado' | 'erro';
  certLabel: string;
  actorName?: string;
  actorRole?: string;
  companyId?: string;
  companyName?: string;
  documentName?: string;
  protocol?: string;
  detail?: string;
}): Promise<void> {
  try {
    await fetch('/api/certificates/a3/log', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildActorHeaders(input),
      },
      body: JSON.stringify(input),
    });
  } catch {
    // Best-effort server audit log
  }
}

export interface A1SignApiResponse {
  signedPdfBlob: Blob;
  cmsSignatureBase64: string;
  pdfSha256Hex: string;
  signedAtIso: string;
  signerIp: string;
  certificate: HostedA1CertificateMeta;
  placement: SignaturePlacement;
}

export async function signPdfWithHostedA1Api(input: {
  certId?: string;
  pdfBytes: Uint8Array;
  protocol: string;
  placement?: Partial<SignaturePlacement>;
  reason?: string;
  location?: string;
  actorName?: string;
  actorRole?: string;
  companyId?: string;
  companyName?: string;
  documentName?: string;
}): Promise<A1SignApiResponse> {
  const res = await fetch('/api/certificates/a1/sign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildActorHeaders(input),
    },
    body: JSON.stringify({
      certId: input.certId,
      pdfBase64: arrayBufferToBase64(input.pdfBytes),
      protocol: input.protocol,
      placement: input.placement,
      reason: input.reason,
      location: input.location,
      actorName: input.actorName,
      actorRole: input.actorRole,
      companyId: input.companyId,
      companyName: input.companyName,
      documentName: input.documentName,
    }),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    signedPdfBase64?: string;
    cmsSignatureBase64?: string;
    pdfSha256Hex?: string;
    signedAtIso?: string;
    signerIp?: string;
    certificate?: HostedA1CertificateMeta;
    placement?: SignaturePlacement;
    error?: string;
  };
  if (!res.ok || !data.ok || !data.signedPdfBase64 || !data.certificate) {
    throw new Error(data.error || 'Não foi possível assinar o documento com o certificado A1.');
  }
  const signedBytes = base64ToUint8Array(data.signedPdfBase64);
  return {
    signedPdfBlob: new Blob([signedBytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    cmsSignatureBase64: data.cmsSignatureBase64 || '',
    pdfSha256Hex: data.pdfSha256Hex || '',
    signedAtIso: data.signedAtIso || new Date().toISOString(),
    signerIp: data.signerIp || '127.0.0.1',
    certificate: data.certificate,
    placement: data.placement || clampSignaturePlacement(input.placement || {}, 1),
  };
}

export interface LocalA3BridgeProbe {
  detected: boolean;
  providerName?: string;
  message: string;
  certificateValidFromIso?: string;
  certificateValidToIso?: string;
  certificateRevoked?: boolean;
  certificateInvalidReason?: string;
}

/**
 * Probes standard local PKCS#11 / Assinador Serpro / Web PKI loopback ports safely.
 * Returns a clean status without throwing when no local desktop daemon is active.
 */
export async function probeLocalA3Agent(): Promise<LocalA3BridgeProbe> {
  const candidates = [
    { name: 'Assinador Serpro / Desktop', url: 'https://127.0.0.1:65156/status' },
    { name: 'Lacuna Web PKI / Bridge Local', url: 'https://127.0.0.1:4433/api/status' },
  ];
  for (const cand of candidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 900);
      const res = await fetch(cand.url, { mode: 'cors', signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          validFrom?: string;
          validTo?: string;
          revoked?: boolean;
          invalidReason?: string;
        };
        return {
          detected: true,
          providerName: cand.name,
          message: `Agente local detectado (${cand.name}). Token A3 pronto para comunicação direta.`,
          certificateValidFromIso: typeof body.validFrom === 'string' ? body.validFrom : undefined,
          certificateValidToIso: typeof body.validTo === 'string' ? body.validTo : undefined,
          certificateRevoked: Boolean(body.revoked),
          certificateInvalidReason:
            typeof body.invalidReason === 'string' ? body.invalidReason : undefined,
        };
      }
    } catch {
      // Expected when local bridge agent is not running on workstation
    }
  }
  return {
    detected: false,
    message:
      'Nenhum agente PKCS#11 local foi detectado nesta estação. Como o certificado A3 exige autenticação física no token ou cartão a cada uso, exporte o PDF para assinar no Assinador Serpro / Gov.br / driver do token e importe o arquivo assinado.',
  };
}
