import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import forge from 'node-forge';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { resolveServerDataDir } from './runtimePaths.js';
import type {
  CertificateReplacementRecord,
  CertificateUsageAction,
  CertificateUsageLogEntry,
  HostedA1CertificateMeta,
  SignaturePlacement,
} from '../types/apex.js';
import {
  type CertificateValidityReport,
  validateA1Certificate,
} from '../utils/certificateValidity.js';

interface EncryptedA1VaultEntry {
  meta: HostedA1CertificateMeta;
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
}

interface PersistedVaultEnvelope {
  version: 2;
  updatedAtIso: string;
  entries: EncryptedA1VaultEntry[];
  usageLogs: CertificateUsageLogEntry[];
}

export interface A1CertificateVaultOptions {
  secretSeed?: string;
  /** File path for encrypted disk persistence. Pass null for ephemeral in-memory vault (tests). */
  storagePath?: string | null;
  /** Optional path to persist an auto-generated server master key when CERT_VAULT_SECRET env is unset. */
  keyFilePath?: string | null;
}

const DEFAULT_DATA_DIR = resolveServerDataDir();
const DEFAULT_VAULT_STORAGE_PATH = path.join(DEFAULT_DATA_DIR, 'cert-vault.enc.json');
const DEFAULT_VAULT_KEY_PATH = path.join(DEFAULT_DATA_DIR, '.cert-vault.key');
const MAX_USAGE_LOGS = 500;
const MAX_REPLACEMENT_HISTORY = 25;

const ALLOWED_MANAGEMENT_ROLES = new Set([
  'admin',
  'auditor',
  'auditor_master',
  'contador',
  'gerente',
  'operador',
]);

/**
 * Server-side authorization guard for managing digital certificates (upload, replace, delete, set default).
 * Explicitly blocks client portal roles and read-only viewers.
 */
export function canRoleManageCertificates(role?: string | null): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  if (!normalized) return false;
  return ALLOWED_MANAGEMENT_ROLES.has(normalized);
}

export function isValidCertificateId(id?: string | null): boolean {
  return /^a1-[a-f0-9]{12}$/.test(String(id || '').trim());
}

export interface ParsedPfxInfo {
  subjectCn: string;
  documentNumber?: string;
  issuerCn: string;
  serialNumber: string;
  validFromIso: string;
  validToIso: string;
  fingerprintSha256: string;
  certPem: string;
  privateKeyPem: string;
  effectivePassword: string;
  cert?: forge.pki.Certificate;
  privateKey?: forge.pki.rsa.PrivateKey;
}

export interface A1SignPdfResult {
  signedPdfBytes: Uint8Array;
  cmsSignatureBase64: string;
  pdfSha256Hex: string;
  signedAtIso: string;
  certificate: HostedA1CertificateMeta;
  placement: SignaturePlacement;
}

const MAX_PFX_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_PDF_BYTES = 18 * 1024 * 1024; // 18 MB

/**
 * Strips non-WinAnsi characters so StandardFonts in pdf-lib never throw encoding errors.
 */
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

function formatBrDocDigits(digits: string): string | undefined {
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  }
  return undefined;
}

/**
 * Extracts CPF (11 digits) or CNPJ (14 digits) from ICP-Brasil Common Name or X.509 subject/SAN
 * (convention: "NOME DO TITULAR:12345678901" or "RAZAO SOCIAL:12345678000199").
 */
function extractDocFromCn(cn: string, x509?: crypto.X509Certificate): string | undefined {
  const cnMatch = cn.match(/(?::|_|-)(\d{14}|\d{11})\b/);
  if (cnMatch) return formatBrDocDigits(cnMatch[1]);

  if (x509) {
    const serialAttr = extractDnField(x509.subject, 'serialNumber');
    const serialDigits = serialAttr.replace(/\D/g, '');
    if (serialDigits.length === 14 || serialDigits.length === 11) {
      return formatBrDocDigits(serialDigits);
    }
    // ICP-Brasil SAN otherName OIDs: 2.16.76.1.3.3 (CNPJ) / 2.16.76.1.3.1 (CPF)
    const san = x509.subjectAltName || '';
    const cnpjSan = san.match(/2\.16\.76\.1\.3\.3[^0-9]*(\d{14})/);
    if (cnpjSan) return formatBrDocDigits(cnpjSan[1]);
    const cpfSan = san.match(/2\.16\.76\.1\.3\.1[^0-9]*\d{8}(\d{11})/);
    if (cpfSan) return formatBrDocDigits(cpfSan[1]);
  }
  return undefined;
}

function extractDnField(dn: string, fieldName: string): string {
  const lines = String(dn || '').split(/\r?\n/);
  const target = `${fieldName.toLowerCase()}=`;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.toLowerCase().startsWith(target)) {
      return trimmed.slice(target.length).trim();
    }
  }
  return '';
}

function decodeForgeAttrString(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  try {
    // node-forge stores UTF8String ASN.1 bytes inside latin1 JS strings; recover UTF-8 cleanly when valid
    if (/[\xC2-\xF4][\x80-\xBF]/.test(value)) {
      const decoded = Buffer.from(value, 'latin1').toString('utf8');
      if (!decoded.includes('\uFFFD')) return decoded.trim();
    }
  } catch {
    // keep raw value
  }
  return value;
}

function getAttrValue(
  attrs: forge.pki.CertificateField[],
  shortName: string,
): string {
  const found = attrs.find((a) => a.shortName === shortName || a.name === shortName);
  return found && typeof found.value === 'string' ? decodeForgeAttrString(found.value) : '';
}

/**
 * Unwraps base64-encoded .pfx/.p12 text files if the user uploaded an ASCII base64 copy instead of raw DER.
 */
function normalizePfxBuffer(rawBuffer: Buffer): Buffer {
  if (!rawBuffer || rawBuffer.length === 0) return rawBuffer;
  if (rawBuffer[0] === 0x30) return rawBuffer;

  const asAscii = rawBuffer.toString('utf8').trim();
  const stripped = asAscii
    .replace(/^-----BEGIN [^-]+-----/, '')
    .replace(/-----END [^-]+-----$/, '')
    .replace(/\s+/g, '');
  if (stripped.length >= 44 && /^[A-Za-z0-9+/=]+$/.test(stripped)) {
    const decoded = Buffer.from(stripped, 'base64');
    if (decoded.length >= 32 && decoded[0] === 0x30) {
      return decoded;
    }
  }
  return rawBuffer;
}

function isLikelyWrongPasswordError(message: string): boolean {
  const lower = String(message || '').toLowerCase();
  return (
    lower.includes('mac verify error') ||
    lower.includes('mac verify failure') ||
    lower.includes('invalid password') ||
    lower.includes('bad decrypt') ||
    lower.includes('pkcs#12 mac could not be verified') ||
    lower.includes('wrong password')
  );
}

function runOpenSslPkcs12(pfxBuffer: Buffer, password: string): string {
  const execOpts = {
    input: pfxBuffer,
    env: {
      ...process.env,
      APEX_P12_PASS: password,
    },
    encoding: 'utf8' as const,
    maxBuffer: 6 * 1024 * 1024,
    timeout: 10_000,
    stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'],
  };

  try {
    // Load both legacy (RC2-40/3DES/SHA-1) and default (PBES2/AES-256-CBC/SHA-256) providers in OpenSSL 3
    return execFileSync(
      'openssl',
      ['pkcs12', '-provider', 'legacy', '-provider', 'default', '-nodes', '-passin', 'env:APEX_P12_PASS'],
      execOpts,
    );
  } catch (err) {
    const stderr =
      err && typeof err === 'object' && 'stderr' in err
        ? String((err as { stderr?: Buffer | string }).stderr || '')
        : '';
    const lower = stderr.toLowerCase();
    // Retry without -provider flags on OpenSSL 1.1 or OpenSSL 3 builds lacking the legacy provider
    if (
      lower.includes('unable to load provider') ||
      lower.includes('unknown option') ||
      lower.includes('unrecognized flag') ||
      lower.includes('provider')
    ) {
      return execFileSync(
        'openssl',
        ['pkcs12', '-nodes', '-passin', 'env:APEX_P12_PASS'],
        execOpts,
      );
    }
    throw err;
  }
}

function parsePfxWithOpenSsl(pfxBuffer: Buffer, password: string): ParsedPfxInfo {
  const pemOutput = runOpenSslPkcs12(pfxBuffer, password);
  const certPems =
    pemOutput.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || [];
  const keyPems =
    pemOutput.match(
      /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/g,
    ) || [];

  const firstCertPem = certPems[0];
  const firstKeyPem = keyPems[0];
  if (!firstCertPem || !firstKeyPem) {
    throw new Error('MISSING_KEY_PAIR');
  }

  // Pick the private key and matching end-entity leaf certificate via Node's native OpenSSL X509Certificate
  let matchedKeyPem = firstKeyPem;
  let matchedCertPem = firstCertPem;
  let matchedX509 = new crypto.X509Certificate(matchedCertPem);
  let foundExactMatch = false;

  for (const keyPem of keyPems) {
    let keyObj: crypto.KeyObject;
    try {
      keyObj = crypto.createPrivateKey(keyPem);
    } catch {
      continue;
    }
    for (const certPem of certPems) {
      try {
        const candidateX509 = new crypto.X509Certificate(certPem);
        if (candidateX509.checkPrivateKey(keyObj)) {
          matchedKeyPem = keyPem;
          matchedCertPem = certPem;
          matchedX509 = candidateX509;
          foundExactMatch = true;
          break;
        }
      } catch {
        // continue checking other chain certs
      }
    }
    if (foundExactMatch) break;
  }

  const subjectCn =
    extractDnField(matchedX509.subject, 'CN') ||
    extractDnField(matchedX509.subject, 'O') ||
    'Certificado Digital A1';
  const issuerCn =
    extractDnField(matchedX509.issuer, 'CN') ||
    extractDnField(matchedX509.issuer, 'O') ||
    'Autoridade Certificadora';

  const validFromDate = new Date(matchedX509.validFrom);
  const validToDate = new Date(matchedX509.validTo);
  if (Number.isNaN(validFromDate.getTime()) || Number.isNaN(validToDate.getTime())) {
    throw new Error('INVALID_CERT_DATES');
  }

  const fingerprintSha256 = matchedX509.fingerprint256.replace(/:/g, '').toUpperCase();

  let forgeCert: forge.pki.Certificate | undefined;
  let forgeKey: forge.pki.rsa.PrivateKey | undefined;
  try {
    forgeCert = forge.pki.certificateFromPem(matchedCertPem);
    forgeKey = forge.pki.privateKeyFromPem(matchedKeyPem) as forge.pki.rsa.PrivateKey;
  } catch {
    // Non-RSA (e.g. ECDSA) or exotic ASN.1 extensions: OpenSSL CMS fallback handles signing cleanly
  }

  return {
    subjectCn,
    documentNumber: extractDocFromCn(subjectCn, matchedX509),
    issuerCn,
    serialNumber: (matchedX509.serialNumber || '').replace(/:/g, '').toUpperCase(),
    validFromIso: validFromDate.toISOString(),
    validToIso: validToDate.toISOString(),
    fingerprintSha256,
    certPem: matchedCertPem,
    privateKeyPem: matchedKeyPem,
    effectivePassword: password,
    cert: forgeCert,
    privateKey: forgeKey,
  };
}

function parsePfxWithForge(pfxBuffer: Buffer, password: string): ParsedPfxInfo {
  const derBinary = pfxBuffer.toString('binary');
  const p12Asn1 = forge.asn1.fromDer(derBinary, false);
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);

  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  const keyBagsShrouded =
    p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || [];
  const keyBagsPlain =
    p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [];

  const allKeys = [...keyBagsShrouded, ...keyBagsPlain].filter((b) => Boolean(b.key));
  const validCertBags = certBags.filter((b) => Boolean(b.cert));

  if (validCertBags.length === 0 || allKeys.length === 0) {
    throw new Error('MISSING_KEY_PAIR');
  }

  const privateKey = allKeys[0].key as forge.pki.rsa.PrivateKey;
  let leafCert = validCertBags[0].cert as forge.pki.Certificate;
  for (const bag of validCertBags) {
    const candidate = bag.cert as forge.pki.Certificate;
    const pub = candidate.publicKey as forge.pki.rsa.PublicKey;
    if (pub?.n && privateKey?.n && pub.n.toString(16) === privateKey.n.toString(16)) {
      leafCert = candidate;
      break;
    }
  }

  const certPem = forge.pki.certificateToPem(leafCert);
  const privateKeyPem = forge.pki.privateKeyToPem(privateKey);
  let x509: crypto.X509Certificate | undefined;
  try {
    x509 = new crypto.X509Certificate(certPem);
  } catch {
    x509 = undefined;
  }

  const subjectCn =
    (x509 ? extractDnField(x509.subject, 'CN') || extractDnField(x509.subject, 'O') : '') ||
    getAttrValue(leafCert.subject.attributes, 'CN') ||
    getAttrValue(leafCert.subject.attributes, 'O') ||
    'Certificado Digital A1';
  const issuerCn =
    (x509 ? extractDnField(x509.issuer, 'CN') || extractDnField(x509.issuer, 'O') : '') ||
    getAttrValue(leafCert.issuer.attributes, 'CN') ||
    getAttrValue(leafCert.issuer.attributes, 'O') ||
    'Autoridade Certificadora';

  const derCertBytes = forge.asn1.toDer(forge.pki.certificateToAsn1(leafCert)).getBytes();
  const fingerprintSha256 = crypto
    .createHash('sha256')
    .update(Buffer.from(derCertBytes, 'binary'))
    .digest('hex')
    .toUpperCase();

  return {
    subjectCn,
    documentNumber: extractDocFromCn(subjectCn, x509),
    issuerCn,
    serialNumber: (leafCert.serialNumber || '').toUpperCase(),
    validFromIso: leafCert.validity.notBefore.toISOString(),
    validToIso: leafCert.validity.notAfter.toISOString(),
    fingerprintSha256,
    certPem,
    privateKeyPem,
    effectivePassword: password,
    cert: leafCert,
    privateKey,
  };
}

/**
 * Parses and cryptographically validates a PKCS#12 (.pfx / .p12) A1 certificate with its password.
 * Supports modern OpenSSL 3 / Windows 11 / ICP-Brasil PBES2+AES-256-CBC+SHA-256 certificates
 * as well as legacy RC2-40-CBC / 3DES-CBC / SHA-1 PKCS#12 containers.
 */
export function parseAndValidatePfx(pfxBuffer: Buffer, password: string): ParsedPfxInfo {
  const normalizedBuffer = normalizePfxBuffer(pfxBuffer);
  if (!normalizedBuffer || normalizedBuffer.length < 32) {
    throw new Error('Arquivo de certificado A1 (.pfx/.p12) inválido ou vazio.');
  }
  if (normalizedBuffer.length > MAX_PFX_BYTES) {
    throw new Error('Arquivo de certificado A1 excede o limite de 2 MB.');
  }

  const candidatePasswords = [password];
  const trimmed = password.trim();
  if (trimmed && trimmed !== password) {
    candidatePasswords.push(trimmed);
  }

  let sawWrongPassword = false;
  let sawMissingKeyPair = false;

  for (const pwd of candidatePasswords) {
    // 1. Primary: OpenSSL 3 (supports modern PBES2/AES-256-CBC/SHA-256 + legacy RC2/3DES + ICP-Brasil chains)
    try {
      return parsePfxWithOpenSsl(normalizedBuffer, pwd);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `${err.message} ${'stderr' in err ? String((err as { stderr?: Buffer | string }).stderr || '') : ''}`
          : String(err || '');
      if (msg.includes('MISSING_KEY_PAIR')) {
        sawMissingKeyPair = true;
      } else if (isLikelyWrongPasswordError(msg)) {
        sawWrongPassword = true;
      }
    }

    // 2. Fallback: pure-JS node-forge (handles environments without openssl or legacy latin1 BMPString passwords)
    try {
      return parsePfxWithForge(normalizedBuffer, pwd);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (msg.includes('MISSING_KEY_PAIR')) {
        sawMissingKeyPair = true;
      } else if (isLikelyWrongPasswordError(msg)) {
        sawWrongPassword = true;
      }
    }
  }

  if (sawMissingKeyPair) {
    throw new Error(
      'O arquivo .pfx/.p12 não contém par de chave privada e certificado digital válidos. Exporte o certificado A1 completo incluindo a chave privada.',
    );
  }
  if (sawWrongPassword) {
    throw new Error(
      'Senha do certificado A1 incorreta. Verifique a senha informada (atenção a maiúsculas, minúsculas e espaços) e tente novamente.',
    );
  }
  throw new Error(
    'Não foi possível abrir o certificado A1. Verifique se o arquivo é um .pfx/.p12 válido e se a senha informada está correta.',
  );
}

/**
 * Generates a real self-signed PKCS#12 (.pfx) certificate for testing / homologação.
 */
export function generateDemoA1Pfx(opts: {
  holderName: string;
  documentDigits?: string;
  password: string;
  validFromOffsetDays?: number;
  validToOffsetDays?: number;
}): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = crypto.randomBytes(8).toString('hex');
  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  cert.validity.notBefore =
    typeof opts.validFromOffsetDays === 'number'
      ? new Date(now.getTime() + opts.validFromOffsetDays * dayMs)
      : new Date(now.getTime() - 60_000);
  cert.validity.notAfter =
    typeof opts.validToOffsetDays === 'number'
      ? new Date(now.getTime() + opts.validToOffsetDays * dayMs)
      : new Date(now.getTime() + 365 * dayMs);

  const cleanDigits = (opts.documentDigits || '').replace(/\D/g, '');
  const cnValue = cleanDigits ? `${opts.holderName.trim()}:${cleanDigits}` : opts.holderName.trim();

  const subjectAttrs = [
    { name: 'commonName', value: cnValue || 'Contador Responsavel:00000000000' },
    { name: 'countryName', value: 'BR' },
    { name: 'organizationName', value: 'APEX Gestao Contabil Inteligente' },
    { shortName: 'OU', value: 'Certificado A1 Homologacao' },
  ];
  const issuerAttrs = [
    { name: 'commonName', value: 'AC Homologacao APEX ICP-Teste v1' },
    { name: 'countryName', value: 'BR' },
    { name: 'organizationName', value: 'APEX Gestao Contabil Inteligente' },
  ];
  cert.setSubject(subjectAttrs);
  cert.setIssuer(issuerAttrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], opts.password, {
    algorithm: '3des',
    friendlyName: cnValue,
  });
  const derBytes = forge.asn1.toDer(p12Asn1).getBytes();
  return Buffer.from(derBytes, 'binary');
}

/**
 * Stamps a clean visual digital signature seal onto a PDF at the requested coordinates
 * (or default bottom-right on the last page for automatic A1 signing).
 */
export async function stampVisibleSignatureOnPdfBytes(
  pdfBytes: Uint8Array,
  options: {
    method: 'a1' | 'a3';
    signerName: string;
    signerDoc?: string;
    issuerCn?: string;
    serialNumber?: string;
    protocol: string;
    signedAtIso: string;
    signerIp: string;
    reason?: string;
    location?: string;
    placement?: Partial<SignaturePlacement>;
  },
): Promise<{ stampedBytes: Uint8Array; resolvedPlacement: SignaturePlacement; totalPages: number }> {
  if (!pdfBytes || pdfBytes.length < 32) {
    throw new Error('Arquivo PDF inválido ou vazio.');
  }
  if (pdfBytes.length > MAX_PDF_BYTES) {
    throw new Error('Arquivo PDF excede o limite de 18 MB.');
  }
  const header = Buffer.from(pdfBytes.slice(0, 5)).toString('ascii');
  if (!header.startsWith('%PDF')) {
    throw new Error('O arquivo enviado não possui assinatura estrutural de PDF (%PDF).');
  }

  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const totalPages = Math.max(1, pages.length);

  const requestedPage = options.placement?.page || totalPages;
  const pageNum = Math.min(totalPages, Math.max(1, Math.floor(requestedPage)));
  const targetPage = pages[pageNum - 1];
  const { width: pageW, height: pageH } = targetPage.getSize();

  const widthPercent = Math.min(55, Math.max(22, options.placement?.widthPercent ?? 38));
  const heightPercent = Math.min(18, Math.max(7.5, options.placement?.heightPercent ?? 10.5));
  const xPercent = Math.min(100 - widthPercent, Math.max(2, options.placement?.xPercent ?? 58));
  const yPercent = Math.min(100 - heightPercent, Math.max(2, options.placement?.yPercent ?? 84));

  const resolvedPlacement: SignaturePlacement = {
    page: pageNum,
    xPercent: Number(xPercent.toFixed(2)),
    yPercent: Number(yPercent.toFixed(2)),
    widthPercent: Number(widthPercent.toFixed(2)),
    heightPercent: Number(heightPercent.toFixed(2)),
  };

  const boxW = (resolvedPlacement.widthPercent / 100) * pageW;
  const boxH = (resolvedPlacement.heightPercent / 100) * pageH;
  const boxX = (resolvedPlacement.xPercent / 100) * pageW;
  // Convert top-left % into bottom-left PDF points
  const boxY = Math.max(6, pageH - (resolvedPlacement.yPercent / 100) * pageH - boxH);

  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const isA1 = options.method === 'a1';
  const accentColor = isA1 ? rgb(0.055, 0.478, 0.36) : rgb(0.043, 0.275, 0.42);
  const bgColor = isA1 ? rgb(0.945, 0.985, 0.968) : rgb(0.94, 0.972, 0.992);
  const textDark = rgb(0.06, 0.13, 0.22);
  const textMuted = rgb(0.28, 0.36, 0.46);

  // Outer card with subtle double border
  targetPage.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    color: bgColor,
    borderColor: accentColor,
    borderWidth: 1.15,
  });

  // Left accent bar
  targetPage.drawRectangle({
    x: boxX,
    y: boxY,
    width: 4,
    height: boxH,
    color: accentColor,
  });

  // Crisp verification seal emblem on the left
  const badgeRadius = Math.min(11, Math.max(7, boxH * 0.17));
  const badgeCx = boxX + 4 + badgeRadius + 6;
  const badgeCy = boxY + boxH / 2;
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
  const textAreaW = Math.max(60, boxW - (padX - boxX) - 6);
  const maxCharsTitle = Math.max(20, Math.floor(textAreaW / 4.5));
  const maxCharsBody = Math.max(24, Math.floor(textAreaW / 3.9));
  const titleSize = Math.min(8.0, Math.max(6.2, boxH * 0.108));
  const bodySize = Math.min(6.9, Math.max(5.4, boxH * 0.09));
  const lineStep = Math.max(7.0, boxH / 6.2);

  let cursorY = boxY + boxH - lineStep * 1.15;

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
  const issuerLine = options.issuerCn
    ? `Emissor: ${options.issuerCn}`
    : isA1
      ? 'Padrao ICP-Brasil PKCS#12 (A1)'
      : 'Dispositivo Criptografico A3';
  targetPage.drawText(fitWinAnsi(issuerLine, maxCharsBody), {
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

  // Embed forensic metadata in PDF dictionary
  const existingKeywords = pdfDoc.getKeywords() || '';
  const extraKeyword = toWinAnsiSafe(
    `AssinaturaDigital:${options.method.toUpperCase()} Protocolo:${options.protocol} IP:${options.signerIp} Timestamp:${options.signedAtIso}`,
  );
  pdfDoc.setKeywords(
    existingKeywords ? [existingKeywords, extraKeyword] : [extraKeyword],
  );
  pdfDoc.setModificationDate(new Date(options.signedAtIso));

  const stampedBytes = await pdfDoc.save();
  return { stampedBytes, resolvedPlacement, totalPages };
}

/**
 * Produces a detached PKCS#7 / CMS cryptographic signature over raw PDF bytes.
 * Uses node-forge for RSA certificates and falls back to OpenSSL CMS for ECDSA or exotic X.509 keys.
 */
export function createPkcs7DetachedSignature(
  pdfBytes: Uint8Array,
  cert?: forge.pki.Certificate,
  privateKey?: forge.pki.rsa.PrivateKey,
  pemFallback?: { certPem: string; privateKeyPem: string },
): string {
  if (cert && privateKey) {
    const p7 = forge.pkcs7.createSignedData();
    p7.content = forge.util.createBuffer(Buffer.from(pdfBytes).toString('binary'), 'raw');
    p7.addCertificate(cert);
    p7.addSigner({
      key: privateKey,
      certificate: cert,
      digestAlgorithm: forge.pki.oids.sha256,
      authenticatedAttributes: [
        { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
        { type: forge.pki.oids.messageDigest },
        { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
      ],
    });
    p7.sign({ detached: true });
    const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
    return Buffer.from(der, 'binary').toString('base64');
  }

  if (pemFallback?.certPem && pemFallback?.privateKeyPem) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-cms-'));
    try {
      const certPath = path.join(tmpDir, 'cert.pem');
      const keyPath = path.join(tmpDir, 'key.pem');
      fs.writeFileSync(certPath, pemFallback.certPem, { encoding: 'utf8', mode: 0o600 });
      fs.writeFileSync(keyPath, pemFallback.privateKeyPem, { encoding: 'utf8', mode: 0o600 });
      const derBuf = execFileSync(
        'openssl',
        ['cms', '-sign', '-binary', '-outform', 'DER', '-md', 'sha256', '-signer', certPath, '-inkey', keyPath],
        {
          input: Buffer.from(pdfBytes),
          maxBuffer: 4 * 1024 * 1024,
          timeout: 10_000,
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      );
      return derBuf.toString('base64');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  throw new Error('Não foi possível gerar a assinatura criptográfica CMS com o certificado A1.');
}

/**
 * Persistent AES-256-GCM encrypted vault for hosted A1 (.pfx/.p12) certificates.
 * - Encrypts both the PKCS#12 binary and its password at rest with AES-256-GCM.
 * - Persists encrypted entries, replacement history, and usage audit logs atomically to disk.
 * - Never returns private keys, raw PFX binaries, ciphertexts, or passwords to any caller.
 */
export class A1CertificateVault {
  private readonly key: Buffer;
  private readonly storagePath: string | null;
  private readonly persistentEncryption: boolean;
  private readonly entries = new Map<string, EncryptedA1VaultEntry>();
  private usageLogs: CertificateUsageLogEntry[] = [];

  constructor(seedOrOptions?: string | A1CertificateVaultOptions) {
    const opts: A1CertificateVaultOptions =
      typeof seedOrOptions === 'string'
        ? { secretSeed: seedOrOptions, storagePath: null, keyFilePath: null }
        : seedOrOptions || {};

    this.storagePath = opts.storagePath ?? null;
    const resolved = this.resolveMasterKey(opts.secretSeed, opts.keyFilePath ?? null);
    this.key = resolved.key;
    this.persistentEncryption = resolved.persistent;

    if (this.storagePath) {
      this.loadFromDisk();
    }
  }

  private resolveMasterKey(
    secretSeed?: string,
    keyFilePath?: string | null,
  ): { key: Buffer; persistent: boolean } {
    const envSecret = (secretSeed ?? process.env.CERT_VAULT_SECRET ?? '').trim();
    if (envSecret) {
      return {
        key: crypto.scryptSync(envSecret, 'apex-a1-cert-vault-salt-v1', 32),
        persistent: true,
      };
    }

    if (keyFilePath) {
      try {
        const resolvedPath = path.resolve(keyFilePath);
        if (fs.existsSync(resolvedPath)) {
          const hex = fs.readFileSync(resolvedPath, 'utf8').trim();
          if (/^[0-9a-fA-F]{64}$/.test(hex)) {
            return { key: Buffer.from(hex, 'hex'), persistent: true };
          }
        }
        const generated = crypto.randomBytes(32);
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true, mode: 0o700 });
        fs.writeFileSync(resolvedPath, generated.toString('hex'), {
          encoding: 'utf8',
          mode: 0o600,
        });
        return { key: generated, persistent: true };
      } catch {
        // Fallback safely to ephemeral key if disk is read-only
      }
    }

    return { key: crypto.randomBytes(32), persistent: false };
  }

  private loadFromDisk(): void {
    if (!this.storagePath) return;
    try {
      const resolvedPath = path.resolve(this.storagePath);
      if (!fs.existsSync(resolvedPath)) return;
      const raw = fs.readFileSync(resolvedPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedVaultEnvelope>;
      if (Array.isArray(parsed.entries)) {
        for (const item of parsed.entries) {
          if (
            item &&
            item.meta &&
            typeof item.meta.id === 'string' &&
            typeof item.ivHex === 'string' &&
            typeof item.authTagHex === 'string' &&
            typeof item.ciphertextHex === 'string'
          ) {
            this.entries.set(item.meta.id, item);
          }
        }
      }
      if (Array.isArray(parsed.usageLogs)) {
        this.usageLogs = parsed.usageLogs.slice(0, MAX_USAGE_LOGS);
      }
    } catch {
      // Do not crash server startup on malformed/empty store; keep empty map
    }
  }

  private persistToDisk(): void {
    if (!this.storagePath) return;
    try {
      const resolvedPath = path.resolve(this.storagePath);
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true, mode: 0o700 });
      const payload: PersistedVaultEnvelope = {
        version: 2,
        updatedAtIso: new Date().toISOString(),
        entries: Array.from(this.entries.values()),
        usageLogs: this.usageLogs.slice(0, MAX_USAGE_LOGS),
      };
      const tmpPath = `${resolvedPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      fs.renameSync(tmpPath, resolvedPath);
    } catch {
      // Ignore disk write failure in constrained read-only environments
    }
  }

  isPersistentStorageEnabled(): boolean {
    return Boolean(this.storagePath && this.persistentEncryption);
  }

  private clonePublicMeta(meta: HostedA1CertificateMeta): HostedA1CertificateMeta {
    return {
      ...meta,
      replacementHistory: Array.isArray(meta.replacementHistory)
        ? meta.replacementHistory.map((item) => ({ ...item }))
        : [],
    };
  }

  private encryptSecretPayload(payload: { pfxBase64: string; password: string }) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const plaintext = JSON.stringify(payload);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      ciphertextHex: encrypted.toString('hex'),
    };
  }

  private decryptSecretPayload(entry: EncryptedA1VaultEntry): {
    pfxBase64: string;
    password: string;
  } {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      this.key,
      Buffer.from(entry.ivHex, 'hex'),
    );
    decipher.setAuthTag(Buffer.from(entry.authTagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(entry.ciphertextHex, 'hex')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8')) as { pfxBase64: string; password: string };
  }

  recordUsageLog(input: {
    action: CertificateUsageAction;
    status: 'sucesso' | 'bloqueado' | 'erro';
    certType: 'a1' | 'a3';
    certId?: string;
    certLabel: string;
    actorName?: string;
    actorRole?: string;
    companyId?: string;
    companyName?: string;
    documentName?: string;
    protocol?: string;
    ip?: string;
    detail?: string;
    timestampIso?: string;
  }): CertificateUsageLogEntry {
    const entry: CertificateUsageLogEntry = {
      id: `clog-${crypto.randomBytes(6).toString('hex')}`,
      timestampIso: input.timestampIso || new Date().toISOString(),
      action: input.action,
      status: input.status,
      certType: input.certType,
      certId: input.certId ? String(input.certId).slice(0, 60) : undefined,
      certLabel: String(input.certLabel || 'Certificado Digital').slice(0, 140),
      actorName: String(input.actorName || 'Sistema').trim().slice(0, 120) || 'Sistema',
      actorRole: input.actorRole ? String(input.actorRole).trim().slice(0, 40) : undefined,
      companyId: input.companyId ? String(input.companyId).trim().slice(0, 80) : undefined,
      companyName: input.companyName ? String(input.companyName).trim().slice(0, 160) : undefined,
      documentName: input.documentName ? String(input.documentName).trim().slice(0, 180) : undefined,
      protocol: input.protocol ? String(input.protocol).trim().slice(0, 60) : undefined,
      ip: input.ip ? String(input.ip).trim().slice(0, 64) : undefined,
      detail: input.detail ? String(input.detail).trim().slice(0, 260) : undefined,
    };
    this.usageLogs.unshift(entry);
    if (this.usageLogs.length > MAX_USAGE_LOGS) {
      this.usageLogs = this.usageLogs.slice(0, MAX_USAGE_LOGS);
    }
    this.persistToDisk();
    return { ...entry };
  }

  listUsageLogs(filters?: {
    certId?: string;
    companyId?: string;
    limit?: number;
  }): CertificateUsageLogEntry[] {
    const limit = Math.min(200, Math.max(1, Number(filters?.limit || 80)));
    return this.usageLogs
      .filter((log) => {
        if (filters?.certId && log.certId !== filters.certId) return false;
        if (filters?.companyId && log.companyId !== filters.companyId) return false;
        return true;
      })
      .slice(0, limit)
      .map((log) => ({ ...log }));
  }

  hostCertificate(input: {
    pfxBase64: string;
    password: string;
    fileName: string;
    label?: string;
    companyId?: string;
    companyName?: string;
    actorName?: string;
    actorRole?: string;
    ip?: string;
    isDemo?: boolean;
  }): HostedA1CertificateMeta {
    const cleanBase64 = String(input.pfxBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanBase64) {
      throw new Error('Selecione um arquivo .pfx ou .p12 válido.');
    }
    const pfxBuffer = Buffer.from(cleanBase64, 'base64');
    const parsed = parseAndValidatePfx(pfxBuffer, input.password);

    const nowIso = new Date().toISOString();
    const id = `a1-${crypto.randomBytes(6).toString('hex')}`;
    const isFirst = this.entries.size === 0;
    const cleanLabel =
      (input.label || '').trim().slice(0, 120) ||
      parsed.subjectCn.split(':')[0].trim() ||
      input.fileName;

    const meta: HostedA1CertificateMeta = {
      id,
      label: cleanLabel,
      fileName: (input.fileName || 'certificado-a1.pfx').slice(0, 120),
      subjectCn: parsed.subjectCn,
      documentNumber: parsed.documentNumber,
      issuerCn: parsed.issuerCn,
      serialNumber: parsed.serialNumber,
      validFromIso: parsed.validFromIso,
      validToIso: parsed.validToIso,
      fingerprintSha256: parsed.fingerprintSha256,
      uploadedAtIso: nowIso,
      updatedAtIso: nowIso,
      uploadedBy: (input.actorName || '').trim().slice(0, 120) || undefined,
      companyId: (input.companyId || '').trim().slice(0, 80) || undefined,
      companyName: (input.companyName || '').trim().slice(0, 160) || undefined,
      isDemo: Boolean(input.isDemo),
      isDefault: true,
      usageCount: 0,
      replacementHistory: [],
    };

    if (!isFirst) {
      for (const existing of this.entries.values()) {
        existing.meta.isDefault = false;
      }
    }

    const encrypted = this.encryptSecretPayload({
      pfxBase64: cleanBase64,
      password: parsed.effectivePassword,
    });

    this.entries.set(id, {
      meta,
      ...encrypted,
    });

    this.recordUsageLog({
      action: 'cadastro',
      status: 'sucesso',
      certType: 'a1',
      certId: id,
      certLabel: meta.label,
      actorName: input.actorName || 'Administrador',
      actorRole: input.actorRole,
      companyId: meta.companyId,
      companyName: meta.companyName,
      ip: input.ip,
      detail: `Certificado A1 cadastrado (${meta.issuerCn}) · Série ${meta.serialNumber.slice(0, 14)}`,
      timestampIso: nowIso,
    });

    return this.clonePublicMeta(meta);
  }

  replaceCertificate(
    certId: string,
    input: {
      pfxBase64: string;
      password: string;
      fileName: string;
      label?: string;
      companyId?: string;
      companyName?: string;
      reason?: string;
      actorName?: string;
      actorRole?: string;
      ip?: string;
    },
  ): HostedA1CertificateMeta {
    const existing = this.entries.get(certId);
    if (!existing) {
      throw new Error('Certificado A1 não encontrado para substituição.');
    }

    const cleanBase64 = String(input.pfxBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanBase64) {
      throw new Error('Selecione o novo arquivo .pfx ou .p12 para substituição.');
    }
    const pfxBuffer = Buffer.from(cleanBase64, 'base64');
    const parsed = parseAndValidatePfx(pfxBuffer, input.password);

    const nowIso = new Date().toISOString();
    const actorName = (input.actorName || 'Administrador').trim().slice(0, 120) || 'Administrador';
    const historyRecord: CertificateReplacementRecord = {
      id: `rep-${crypto.randomBytes(5).toString('hex')}`,
      replacedAtIso: nowIso,
      replacedBy: actorName,
      reason: (input.reason || 'Renovação / atualização de certificado').trim().slice(0, 180),
      previousLabel: existing.meta.label,
      previousSubjectCn: existing.meta.subjectCn,
      previousDocumentNumber: existing.meta.documentNumber,
      previousIssuerCn: existing.meta.issuerCn,
      previousSerialNumber: existing.meta.serialNumber,
      previousValidFromIso: existing.meta.validFromIso,
      previousValidToIso: existing.meta.validToIso,
    };

    const nextHistory = [
      historyRecord,
      ...(Array.isArray(existing.meta.replacementHistory) ? existing.meta.replacementHistory : []),
    ].slice(0, MAX_REPLACEMENT_HISTORY);

    const nextLabel =
      (input.label || '').trim().slice(0, 120) ||
      existing.meta.label ||
      parsed.subjectCn.split(':')[0].trim();

    const nextMeta: HostedA1CertificateMeta = {
      ...existing.meta,
      label: nextLabel,
      fileName: (input.fileName || existing.meta.fileName || 'certificado-a1.pfx').slice(0, 120),
      subjectCn: parsed.subjectCn,
      documentNumber: parsed.documentNumber,
      issuerCn: parsed.issuerCn,
      serialNumber: parsed.serialNumber,
      validFromIso: parsed.validFromIso,
      validToIso: parsed.validToIso,
      fingerprintSha256: parsed.fingerprintSha256,
      updatedAtIso: nowIso,
      uploadedBy: actorName,
      companyId:
        input.companyId !== undefined
          ? input.companyId.trim().slice(0, 80) || undefined
          : existing.meta.companyId,
      companyName:
        input.companyName !== undefined
          ? input.companyName.trim().slice(0, 160) || undefined
          : existing.meta.companyName,
      isDemo: false,
      replacementHistory: nextHistory,
    };

    const encrypted = this.encryptSecretPayload({
      pfxBase64: cleanBase64,
      password: parsed.effectivePassword,
    });

    this.entries.set(certId, {
      meta: nextMeta,
      ...encrypted,
    });

    this.recordUsageLog({
      action: 'substituicao',
      status: 'sucesso',
      certType: 'a1',
      certId,
      certLabel: nextMeta.label,
      actorName,
      actorRole: input.actorRole,
      companyId: nextMeta.companyId,
      companyName: nextMeta.companyName,
      ip: input.ip,
      detail: `Substituído (${historyRecord.previousSerialNumber?.slice(0, 10) || 'anterior'} → ${nextMeta.serialNumber.slice(0, 10)}) · ${historyRecord.reason}`,
      timestampIso: nowIso,
    });

    return this.clonePublicMeta(nextMeta);
  }

  listPublicMetadata(): HostedA1CertificateMeta[] {
    return Array.from(this.entries.values())
      .map((entry) => this.clonePublicMeta(entry.meta))
      .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
  }

  getDefaultCertificateMeta(): HostedA1CertificateMeta | null {
    const list = this.listPublicMetadata();
    return list.find((c) => c.isDefault) || list[0] || null;
  }

  setDefault(
    certId: string,
    audit?: { actorName?: string; actorRole?: string; ip?: string },
  ): HostedA1CertificateMeta | null {
    const target = this.entries.get(certId);
    if (!target) return null;
    for (const [id, entry] of this.entries.entries()) {
      entry.meta.isDefault = id === certId;
    }
    this.recordUsageLog({
      action: 'definir_padrao',
      status: 'sucesso',
      certType: 'a1',
      certId,
      certLabel: target.meta.label,
      actorName: audit?.actorName || 'Administrador',
      actorRole: audit?.actorRole,
      companyId: target.meta.companyId,
      companyName: target.meta.companyName,
      ip: audit?.ip,
      detail: 'Definido como certificado A1 padrão para assinatura automática.',
    });
    return this.clonePublicMeta(target.meta);
  }

  removeCertificate(
    certId: string,
    audit?: { actorName?: string; actorRole?: string; ip?: string },
  ): boolean {
    const target = this.entries.get(certId);
    const existed = this.entries.delete(certId);
    if (existed) {
      const remaining = Array.from(this.entries.values());
      if (remaining.length > 0 && !remaining.some((e) => e.meta.isDefault)) {
        remaining[0].meta.isDefault = true;
      }
      this.recordUsageLog({
        action: 'exclusao',
        status: 'sucesso',
        certType: 'a1',
        certId,
        certLabel: target?.meta.label || certId,
        actorName: audit?.actorName || 'Administrador',
        actorRole: audit?.actorRole,
        companyId: target?.meta.companyId,
        companyName: target?.meta.companyName,
        ip: audit?.ip,
        detail: `Certificado A1 removido do cofre (${target?.meta.subjectCn || certId}).`,
      });
    }
    return existed;
  }

  validateHostedCertificate(
    certId: string,
    now: Date = new Date(),
  ): CertificateValidityReport | null {
    const entry = this.entries.get(certId);
    if (!entry) return null;

    try {
      const { pfxBase64, password } = this.decryptSecretPayload(entry);
      const parsed = parseAndValidatePfx(Buffer.from(pfxBase64, 'base64'), password);
      const freshMeta: HostedA1CertificateMeta = {
        ...entry.meta,
        subjectCn: parsed.subjectCn,
        issuerCn: parsed.issuerCn,
        serialNumber: parsed.serialNumber,
        validFromIso: parsed.validFromIso,
        validToIso: parsed.validToIso,
        fingerprintSha256: parsed.fingerprintSha256,
      };
      return validateA1Certificate(freshMeta, now);
    } catch (err) {
      return {
        status: 'invalido',
        canSign: false,
        certificateType: 'a1',
        title: 'Certificado A1 inválido ou corrompido',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível validar criptograficamente o certificado A1 armazenado.',
        details: [`Arquivo: ${entry.meta.fileName}`],
        validFromIso: entry.meta.validFromIso,
        validToIso: entry.meta.validToIso,
        daysRemaining: null,
        checkedAtIso: now.toISOString(),
      };
    }
  }

  async signPdfWithHostedA1(input: {
    certId?: string;
    pdfBase64: string;
    protocol: string;
    signerIp: string;
    signedAtIso?: string;
    validationNow?: Date;
    placement?: Partial<SignaturePlacement>;
    reason?: string;
    location?: string;
    actorName?: string;
    actorRole?: string;
    companyId?: string;
    companyName?: string;
    documentName?: string;
  }): Promise<A1SignPdfResult> {
    let entry: EncryptedA1VaultEntry | undefined;
    if (input.certId) {
      entry = this.entries.get(input.certId);
    } else {
      const def = this.getDefaultCertificateMeta();
      if (def) entry = this.entries.get(def.id);
    }

    if (!entry) {
      throw new Error(
        'Nenhum certificado A1 hospedado encontrado. Configure seu arquivo .pfx/.p12 na Central de Certificados antes de assinar automaticamente.',
      );
    }

    let parsed: ParsedPfxInfo;
    try {
      const { pfxBase64, password } = this.decryptSecretPayload(entry);
      parsed = parseAndValidatePfx(Buffer.from(pfxBase64, 'base64'), password);
    } catch (err) {
      this.recordUsageLog({
        action: 'erro_validacao',
        status: 'erro',
        certType: 'a1',
        certId: entry.meta.id,
        certLabel: entry.meta.label,
        actorName: input.actorName || 'Sistema',
        actorRole: input.actorRole,
        companyId: input.companyId || entry.meta.companyId,
        companyName: input.companyName || entry.meta.companyName,
        documentName: input.documentName,
        protocol: input.protocol,
        ip: input.signerIp,
        detail: 'Falha ao abrir certificado A1 criptografado no cofre.',
      });
      throw err;
    }

    const validityReport = validateA1Certificate(
      {
        ...entry.meta,
        subjectCn: parsed.subjectCn,
        issuerCn: parsed.issuerCn,
        serialNumber: parsed.serialNumber,
        validFromIso: parsed.validFromIso,
        validToIso: parsed.validToIso,
        fingerprintSha256: parsed.fingerprintSha256,
      },
      input.validationNow || new Date(),
    );
    if (!validityReport.canSign) {
      this.recordUsageLog({
        action: 'erro_validacao',
        status: 'bloqueado',
        certType: 'a1',
        certId: entry.meta.id,
        certLabel: entry.meta.label,
        actorName: input.actorName || 'Sistema',
        actorRole: input.actorRole,
        companyId: input.companyId || entry.meta.companyId,
        companyName: input.companyName || entry.meta.companyName,
        documentName: input.documentName,
        protocol: input.protocol,
        ip: input.signerIp,
        detail: validityReport.message,
      });
      throw new Error(validityReport.message);
    }

    const cleanPdfBase64 = String(input.pdfBase64 || '')
      .replace(/^data:[^;]+;base64,/, '')
      .trim();
    const rawPdfBytes = new Uint8Array(Buffer.from(cleanPdfBase64, 'base64'));
    const signedAtIso = input.signedAtIso || new Date().toISOString();

    const { stampedBytes, resolvedPlacement } = await stampVisibleSignatureOnPdfBytes(
      rawPdfBytes,
      {
        method: 'a1',
        signerName: entry.meta.subjectCn.split(':')[0].trim() || entry.meta.label,
        signerDoc: entry.meta.documentNumber,
        issuerCn: entry.meta.issuerCn,
        serialNumber: entry.meta.serialNumber,
        protocol: input.protocol,
        signedAtIso,
        signerIp: input.signerIp,
        reason: input.reason,
        location: input.location,
        placement: input.placement,
      },
    );

    const cmsSignatureBase64 = createPkcs7DetachedSignature(
      stampedBytes,
      parsed.cert,
      parsed.privateKey,
      { certPem: parsed.certPem, privateKeyPem: parsed.privateKeyPem },
    );
    const pdfSha256Hex = crypto.createHash('sha256').update(stampedBytes).digest('hex');

    entry.meta.usageCount = (entry.meta.usageCount || 0) + 1;
    entry.meta.lastUsedAtIso = signedAtIso;

    this.recordUsageLog({
      action: 'assinatura_a1',
      status: 'sucesso',
      certType: 'a1',
      certId: entry.meta.id,
      certLabel: entry.meta.label,
      actorName: input.actorName || entry.meta.subjectCn.split(':')[0].trim() || 'Escritório',
      actorRole: input.actorRole,
      companyId: input.companyId || entry.meta.companyId,
      companyName: input.companyName || entry.meta.companyName,
      documentName: input.documentName || input.reason || 'Documento PDF',
      protocol: input.protocol,
      ip: input.signerIp,
      detail: `Assinatura automática A1 concluída · SHA-256 ${pdfSha256Hex.slice(0, 12)}`,
      timestampIso: signedAtIso,
    });

    return {
      signedPdfBytes: stampedBytes,
      cmsSignatureBase64,
      pdfSha256Hex,
      signedAtIso,
      certificate: this.clonePublicMeta(entry.meta),
      placement: resolvedPlacement,
    };
  }
}

export const sharedA1Vault = new A1CertificateVault({
  storagePath: DEFAULT_VAULT_STORAGE_PATH,
  keyFilePath: DEFAULT_VAULT_KEY_PATH,
});

