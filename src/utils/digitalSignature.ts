import { DigitalSignatureAuditRecord, DocumentItem } from '../types/apex';
import { uid } from './format';

export interface SignerNetworkMeta {
  ip: string;
  serverTimestampIso: string;
  userAgent: string;
  source: 'server' | 'fallback';
}

export interface CreateSignatureRequestInput {
  existingProtocolCount: number;
  requestedBy: string;
  signerName: string;
  signerDoc?: string;
  signerEmail?: string;
  signerTel?: string;
  message?: string;
  nowIso?: string;
  protocolOverride?: string;
  tokenOverride?: string;
}

export interface CompleteSignatureInput {
  contractRef: string;
  contractTitle: string;
  clientId: string;
  clientName: string;
  signerName: string;
  signerDoc?: string;
  signerEmail?: string;
  signerTel?: string;
  signerIp: string;
  signedAtIso: string;
  userAgent?: string;
  consentAccepted: boolean;
  requestedByFallback?: string;
  existingProtocolCount?: number;
  auditDocId: string;
  auditDocName: string;
}

/**
 * Normalizes IPv4/IPv6 headers (e.g. X-Forwarded-For chains or IPv4-mapped ::ffff:127.0.0.1).
 */
export function normalizeIpAddress(raw?: string | null): string {
  const value = String(raw || '').trim();
  if (!value) return '127.0.0.1';
  const first = value.split(',')[0].trim();
  const stripped = first.startsWith('::ffff:') ? first.slice(7) : first;
  if (stripped === '::1') return '127.0.0.1';
  return stripped || '127.0.0.1';
}

/**
 * Generates sequential digital signature audit protocol: ASS-YYYY-0001.
 */
export function generateSignatureProtocol(existingCount: number, nowIso?: string): string {
  const year = (nowIso || new Date().toISOString()).slice(0, 4);
  const seq = Math.max(1, Math.floor(existingCount) + 1);
  return `ASS-${year}-${String(seq).padStart(4, '0')}`;
}

/**
 * Generates a short human-readable verification token (e.g. A7K9-3M2P-8Q1X).
 */
export function generateSignatureToken(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = () => alphabet[Math.floor(Math.random() * alphabet.length)];
  const block = () => `${pick()}${pick()}${pick()}${pick()}`;
  return `${block()}-${block()}-${block()}`;
}

/**
 * Formats an ISO timestamp in pt-BR local-style notation with seconds and UTC reference.
 */
export function formatSignatureTimestampBr(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(parsed);
  } catch {
    return iso.replace('T', ' ').slice(0, 19);
  }
}

/**
 * Pure TypeScript SHA-256 fallback (FIPS 180-4) so cryptographic hashing works
 * identically in browsers without secure context and in Node unit tests.
 */
function sha256PureJs(message: string): string {
  const utf8 = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const bitLen = utf8.length * 8;
  const paddedLen = Math.ceil((utf8.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((val) => val.toString(16).padStart(8, '0'))
    .join('');
}

/**
 * Computes a deterministic SHA-256 fingerprint for a contract digital signature evidence payload.
 */
export async function computeContractSignatureHash(payload: {
  protocolo: string;
  contractRef: string;
  clientId: string;
  signerName: string;
  signerDoc?: string;
  signerEmail?: string;
  signerIp: string;
  signedAtIso: string;
}): Promise<string> {
  const canonical = [
    payload.protocolo.trim(),
    payload.contractRef.trim(),
    payload.clientId.trim(),
    payload.signerName.trim().toUpperCase(),
    (payload.signerDoc || '').trim(),
    (payload.signerEmail || '').trim().toLowerCase(),
    normalizeIpAddress(payload.signerIp),
    payload.signedAtIso.trim(),
  ].join('|');

  try {
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
      const bytes = new TextEncoder().encode(canonical);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback to pure JS SHA-256 below
  }
  return sha256PureJs(canonical);
}

/**
 * Creates a pending digital signature request record after strict validation.
 */
export function createDigitalSignatureRequest(
  input: CreateSignatureRequestInput,
): DigitalSignatureAuditRecord {
  const signerName = input.signerName.trim();
  if (!signerName) {
    throw new Error('Informe o nome completo do signatário para solicitar a assinatura digital.');
  }
  const nowIso = input.nowIso || new Date().toISOString();
  return {
    protocolo:
      input.protocolOverride?.trim() ||
      generateSignatureProtocol(input.existingProtocolCount, nowIso),
    status: 'pendente_assinatura',
    token: input.tokenOverride?.trim() || generateSignatureToken(),
    solicitadoEmIso: nowIso,
    solicitadoPor: input.requestedBy.trim() || 'Administrador',
    signatarioNome: signerName,
    signatarioDoc: input.signerDoc?.trim() || undefined,
    signatarioEmail: input.signerEmail?.trim() || undefined,
    signatarioTel: input.signerTel?.trim() || undefined,
    mensagemSolicitacao: input.message?.trim() || undefined,
  };
}

/**
 * Completes a digital signature record with validated timestamp, signer IP, user-agent,
 * SHA-256 integrity hash, and linked client audit document metadata.
 */
export async function completeDigitalSignatureRecord(
  existing: DigitalSignatureAuditRecord | undefined,
  input: CompleteSignatureInput,
): Promise<DigitalSignatureAuditRecord> {
  const signerName = input.signerName.trim();
  if (!signerName) {
    throw new Error('Informe o nome do signatário para registrar a assinatura digital.');
  }
  if (!input.consentAccepted) {
    throw new Error('Confirme a declaração de aceite eletrônico antes de finalizar a assinatura.');
  }
  const signedAtIso = input.signedAtIso.trim();
  if (!signedAtIso || Number.isNaN(new Date(signedAtIso).getTime())) {
    throw new Error('Timestamp de assinatura inválido.');
  }

  const signerIp = normalizeIpAddress(input.signerIp);
  const protocolo =
    existing?.protocolo ||
    generateSignatureProtocol(input.existingProtocolCount || 0, signedAtIso);
  const token = existing?.token || generateSignatureToken();

  const hashSha256 = await computeContractSignatureHash({
    protocolo,
    contractRef: input.contractRef,
    clientId: input.clientId,
    signerName,
    signerDoc: input.signerDoc ?? existing?.signatarioDoc,
    signerEmail: input.signerEmail ?? existing?.signatarioEmail,
    signerIp,
    signedAtIso,
  });

  return {
    protocolo,
    status: 'assinado',
    token,
    solicitadoEmIso: existing?.solicitadoEmIso || signedAtIso,
    solicitadoPor: existing?.solicitadoPor || input.requestedByFallback || 'Administrador',
    signatarioNome: signerName,
    signatarioDoc: input.signerDoc?.trim() || existing?.signatarioDoc,
    signatarioEmail: input.signerEmail?.trim() || existing?.signatarioEmail,
    signatarioTel: input.signerTel?.trim() || existing?.signatarioTel,
    mensagemSolicitacao: existing?.mensagemSolicitacao,
    assinadoEmIso: signedAtIso,
    signatarioIp: signerIp,
    userAgent: (input.userAgent || '').trim().slice(0, 320) || 'Navegador web',
    hashSha256,
    auditDocId: input.auditDocId,
    auditDocName: input.auditDocName,
    consentimentoAceito: true,
  };
}

/**
 * Builds the DocumentItem record linking the digital signature audit certificate PDF
 * directly to the client's dossier (`state.d`).
 */
export function buildSignatureAuditDocumentItem(params: {
  docId?: string;
  clientId: string;
  contractRef: string;
  contractTitle: string;
  record: DigitalSignatureAuditRecord;
  aid: string;
  url: string;
  sizeBytes: number;
  preferredDocTypeId?: string;
}): DocumentItem {
  const signedDate = (params.record.assinadoEmIso || new Date().toISOString()).slice(0, 10);
  const signedLabel = formatSignatureTimestampBr(params.record.assinadoEmIso);
  const hashShort = (params.record.hashSha256 || '').slice(0, 12).toUpperCase();
  return {
    id: params.docId || uid(),
    cli: params.clientId,
    nome:
      params.record.auditDocName ||
      `Auditoria-Assinatura-${params.record.protocolo}.pdf`,
    aid: params.aid,
    url: params.url,
    tam: params.sizeBytes,
    cat: 'doc',
    tp: params.preferredDocTypeId || 'outros',
    dir: 'e',
    ref: signedDate,
    desc: `Auditoria de Assinatura Digital · Protocolo: ${params.record.protocolo} · ${params.contractRef} (${params.contractTitle}) · Signatário: ${params.record.signatarioNome} · IP: ${params.record.signatarioIp || '—'} · Timestamp: ${signedLabel} · Hash: ${hashShort}`,
    data: signedDate,
    vis: true,
  };
}

/**
 * Fetches authoritative IP address & UTC timestamp from the backend endpoint.
 * Falls back cleanly if the backend route is unavailable.
 */
export async function fetchSignerNetworkMeta(): Promise<SignerNetworkMeta> {
  const fallbackUa =
    typeof navigator !== 'undefined' && navigator.userAgent
      ? navigator.userAgent.slice(0, 320)
      : 'Navegador web';
  try {
    const res = await fetch('/api/signature/client-meta', {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        ip?: string;
        serverTimestampIso?: string;
        userAgent?: string;
      };
      if (data && data.ok) {
        return {
          ip: normalizeIpAddress(data.ip),
          serverTimestampIso: data.serverTimestampIso || new Date().toISOString(),
          userAgent: data.userAgent || fallbackUa,
          source: 'server',
        };
      }
    }
  } catch {
    // Graceful local fallback below
  }
  return {
    ip: '127.0.0.1',
    serverTimestampIso: new Date().toISOString(),
    userAgent: fallbackUa,
    source: 'fallback',
  };
}
