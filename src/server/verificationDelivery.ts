import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DeliveryAttemptRecord } from '../types/apex.js';
import { isServerlessRuntime } from './runtimePaths.js';

export type FirstAccessChannel = 'email' | 'sms' | 'master_assisted';
export type DeliveryStatus = 'sent' | 'provider_unconfigured' | 'failed';
export type AllowedProviderId =
  | 'resend'
  | 'brevo'
  | 'sendgrid'
  | 'email_webhook'
  | 'twilio'
  | 'webhook'
  | 'whatsapp'
  | 'email'
  | 'sms'
  | 'master_assisted';

const sanitizeSmsProviderName = (raw?: string): 'twilio' | 'webhook' | 'whatsapp' | '' => {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'twilio' || clean === 'webhook' || clean === 'whatsapp') {
    return clean;
  }
  return '';
};

export const FIRST_ACCESS_OTP_TTL_MS = 10 * 60 * 1000; // 10 min
export const FIRST_ACCESS_RESEND_COOLDOWN_MS = 60 * 1000; // 60 s
export const FIRST_ACCESS_MAX_ATTEMPTS = 5;
export const FIRST_ACCESS_PROOF_TTL_MS = 15 * 60 * 1000; // 15 min

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

const getSigningSecret = (): string => {
  const configured =
    process.env.RECOVERY_SIGNING_SECRET?.trim() ||
    process.env.API_VAULT_SECRET?.trim() ||
    process.env.CERT_VAULT_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
};

const hmacHex = (data: string): string =>
  crypto.createHmac('sha256', getSigningSecret()).update(data).digest('hex');

const safeTimingEqual = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

export const maskEmailAddress = (email: string): string => {
  const clean = String(email || '').trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}${'*'.repeat(Math.max(3, local.length - prefix.length))}@${domain}`;
};

export const maskPhoneNumber = (phone: string): string => {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (digits.length < 10) return '(**) ****-****';
  const local = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  const ddd = local.slice(0, 2);
  const last4 = local.slice(-4);
  const lead = local.length >= 11 ? local.slice(2, 3) : '';
  return local.length >= 11 ? `(${ddd}) ${lead}****-${last4}` : `(${ddd}) ****-${last4}`;
};

export const normalizeFirstAccessDestination = (
  channel: FirstAccessChannel,
  raw: string,
): string => {
  if (channel === 'master_assisted') {
    return 'master_assisted';
  }
  if (channel === 'email') {
    return String(raw || '').trim().toLowerCase();
  }
  const digits = String(raw || '').replace(/\D+/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits.slice(2);
  }
  return digits;
};

export const isValidFirstAccessDestination = (
  channel: FirstAccessChannel,
  normalized: string,
): boolean => {
  if (channel === 'master_assisted') return true;
  if (channel === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
  }
  return /^\d{10,11}$/.test(normalized);
};

export const toBrazilE164 = (brDigits: string): string => {
  const clean = String(brDigits || '').replace(/\D+/g, '');
  if (clean.startsWith('55') && (clean.length === 12 || clean.length === 13)) {
    return `+${clean}`;
  }
  return `+55${clean}`;
};

/**
 * SSRF protection for configurable SMS webhook URLs:
 * Requires HTTPS and blocks loopback, link-local, RFC1918 private networks,
 * IPv6 literals/loopback, and internal domain suffixes.
 */
export const isSafeExternalWebhookUrl = (rawUrl: string): boolean => {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
      return false;
    }
    if (host.startsWith('[') || host.includes(':')) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const parts = host.split('.').map(Number);
      if (
        parts[0] === 0 ||
        parts[0] === 10 ||
        parts[0] === 127 ||
        (parts[0] === 169 && parts[1] === 254) ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
};

// In-memory stateful guards (cooldowns, attempts, consumed nonces, active master-assisted challenges, delivery logs)
const resendCooldownMap = new Map<string, number>();
const challengeAttemptMap = new Map<string, { attempts: number; expiresAt: number }>();
const consumedChallengeNonces = new Map<string, number>();
const activeMasterChallengeByUserId = new Map<string, { token: string; expiresAt: number }>();
const deliveryLogBuffer: DeliveryAttemptRecord[] = [];

const resolveLogFilePath = (): string => {
  const configuredDir = process.env.APEX_DATA_DIR?.trim();
  const baseDir = configuredDir
    ? path.resolve(configuredDir)
    : process.env.VERCEL
      ? path.resolve('/tmp', 'apex-data')
      : path.resolve(process.cwd(), '.data');
  return path.join(baseDir, 'delivery-logs.json');
};

export const recordDeliveryAttempt = (record: DeliveryAttemptRecord): DeliveryAttemptRecord => {
  deliveryLogBuffer.unshift(record);
  if (deliveryLogBuffer.length > 200) {
    deliveryLogBuffer.length = 200;
  }
  try {
    const filePath = resolveLogFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    let existing: DeliveryAttemptRecord[] = [];
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (Array.isArray(parsed)) existing = parsed;
      } catch {
        existing = [];
      }
    }
    const next = [record, ...existing.filter((r) => r.id !== record.id)].slice(0, 200);
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only or ephemeral environments
  }
  return record;
};

export const listDeliveryAttempts = (limit = 50): DeliveryAttemptRecord[] => {
  if (deliveryLogBuffer.length > 0) {
    return deliveryLogBuffer.slice(0, limit);
  }
  try {
    const filePath = resolveLogFilePath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(parsed)) return parsed.slice(0, limit);
    }
  } catch {
    // ignore
  }
  return [];
};

export const resetFirstAccessSecurityStoresForTests = (): void => {
  resendCooldownMap.clear();
  challengeAttemptMap.clear();
  consumedChallengeNonces.clear();
  activeMasterChallengeByUserId.clear();
  deliveryLogBuffer.length = 0;
};

const pruneExpiredMaps = (nowMs: number) => {
  for (const [k, exp] of resendCooldownMap.entries()) {
    if (exp <= nowMs) resendCooldownMap.delete(k);
  }
  for (const [k, rec] of challengeAttemptMap.entries()) {
    if (rec.expiresAt <= nowMs) challengeAttemptMap.delete(k);
  }
  for (const [k, exp] of consumedChallengeNonces.entries()) {
    if (exp <= nowMs) consumedChallengeNonces.delete(k);
  }
  for (const [k, rec] of activeMasterChallengeByUserId.entries()) {
    if (rec.expiresAt <= nowMs) activeMasterChallengeByUserId.delete(k);
  }
};

export const checkFirstAccessResendCooldown = (
  key: string,
  nowMs = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSec: number } => {
  pruneExpiredMaps(nowMs);
  const blockedUntil = resendCooldownMap.get(key);
  if (blockedUntil && blockedUntil > nowMs) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((blockedUntil - nowMs) / 1000)),
    };
  }
  return { allowed: true };
};

export const markFirstAccessResendCooldown = (
  key: string,
  nowMs = Date.now(),
  cooldownMs = FIRST_ACCESS_RESEND_COOLDOWN_MS,
): void => {
  resendCooldownMap.set(key, nowMs + cooldownMs);
};

interface FirstAccessTokenPayload {
  v: 1;
  purpose: 'first_access_otp';
  nonce: string;
  userId: string;
  channel: FirstAccessChannel;
  destHash: string;
  codeHash: string;
  exp: number;
}

export const createFirstAccessChallenge = (opts: {
  userId: string;
  channel: FirstAccessChannel;
  destinationNormalized: string;
  nowMs?: number;
  ttlMs?: number;
}): {
  code: string;
  token: string;
  nonce: string;
  expiresAt: number;
} => {
  const nowMs = opts.nowMs ?? Date.now();
  const ttlMs = opts.ttlMs ?? FIRST_ACCESS_OTP_TTL_MS;
  const code = String(crypto.randomInt(100000, 1000000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = nowMs + ttlMs;

  const payload: FirstAccessTokenPayload = {
    v: 1,
    purpose: 'first_access_otp',
    nonce,
    userId: opts.userId,
    channel: opts.channel,
    destHash: hmacHex(`fa-dest:${opts.channel}:${opts.destinationNormalized}`),
    codeHash: hmacHex(`fa-code:${nonce}:${code}`),
    exp,
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacHex(`fa-tok:${encoded}`);
  return {
    code,
    token: `${encoded}.${sig}`,
    nonce,
    expiresAt: exp,
  };
};

interface VerificationProofPayload {
  v: 1;
  purpose: 'first_access_verified';
  userId: string;
  channel: FirstAccessChannel;
  verifiedAtIso: string;
  exp: number;
}

const createVerificationProofToken = (
  userId: string,
  channel: FirstAccessChannel,
  nowMs: number,
): string => {
  const payload: VerificationProofPayload = {
    v: 1,
    purpose: 'first_access_verified',
    userId,
    channel,
    verifiedAtIso: new Date(nowMs).toISOString(),
    exp: nowMs + FIRST_ACCESS_PROOF_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacHex(`fa-proof:${encoded}`);
  return `${encoded}.${sig}`;
};

export const createMasterAssistedFirstAccessCode = (opts: {
  userId: string;
  nowMs?: number;
  ttlMs?: number;
}): {
  code: string;
  token: string;
  nonce: string;
  expiresAt: number;
} => {
  const challenge = createFirstAccessChallenge({
    userId: opts.userId,
    channel: 'master_assisted',
    destinationNormalized: 'master_assisted',
    nowMs: opts.nowMs,
    ttlMs: opts.ttlMs,
  });
  activeMasterChallengeByUserId.set(opts.userId, {
    token: challenge.token,
    expiresAt: challenge.expiresAt,
  });
  return challenge;
};

export const resolveActiveMasterChallengeToken = (
  userId: string,
  nowMs = Date.now(),
): string | undefined => {
  pruneExpiredMaps(nowMs);
  const rec = activeMasterChallengeByUserId.get(userId);
  if (!rec || rec.expiresAt < nowMs) return undefined;
  return rec.token;
};

export const verifyFirstAccessChallenge = (opts: {
  token: string;
  code: string;
  userId: string;
  channel: FirstAccessChannel;
  destinationNormalized: string;
  nowMs?: number;
}):
  | { ok: true; verificationProof: string; verifiedAtIso: string }
  | { ok: false; statusCode: number; error: string; locked?: boolean; remainingAttempts?: number } => {
  const nowMs = opts.nowMs ?? Date.now();
  pruneExpiredMaps(nowMs);

  const effectiveToken =
    String(opts.token || '').trim() ||
    (opts.channel === 'master_assisted'
      ? resolveActiveMasterChallengeToken(opts.userId, nowMs) || ''
      : '');

  const parts = effectiveToken.split('.');
  if (parts.length !== 2) {
    return {
      ok: false,
      statusCode: 400,
      error:
        opts.channel === 'master_assisted'
          ? 'Nenhum código de confirmação do Auditor Master está ativo ou o código expirou. Solicite um novo código ao Auditor Master.'
          : 'Código de verificação inválido ou expirado. Solicite um novo código.',
    };
  }

  const [encoded, providedSig] = parts;
  const expectedSig = hmacHex(`fa-tok:${encoded}`);
  if (!safeTimingEqual(providedSig, expectedSig)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Sessão de verificação inválida. Solicite um novo código.',
    };
  }

  let payload: FirstAccessTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return {
      ok: false,
      statusCode: 400,
      error: 'Sessão de verificação corrompida. Solicite um novo código.',
    };
  }

  if (payload.v !== 1 || payload.purpose !== 'first_access_otp') {
    return {
      ok: false,
      statusCode: 400,
      error: 'Tipo de verificação inválido.',
    };
  }

  if (payload.exp < nowMs) {
    consumedChallengeNonces.set(payload.nonce, nowMs + FIRST_ACCESS_OTP_TTL_MS);
    return {
      ok: false,
      statusCode: 410,
      error: 'Este código expirou (validade de 10 minutos). Solicite um novo código.',
    };
  }

  if (consumedChallengeNonces.has(payload.nonce)) {
    return {
      ok: false,
      statusCode: 409,
      error: 'Este código já foi utilizado ou invalidado. Solicite um novo código.',
    };
  }

  const expectedDestHash = hmacHex(`fa-dest:${opts.channel}:${opts.destinationNormalized}`);
  if (
    payload.userId !== opts.userId ||
    payload.channel !== opts.channel ||
    !safeTimingEqual(payload.destHash, expectedDestHash)
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: 'O código informado não corresponde a este usuário ou canal de verificação.',
    };
  }

  const currentAttempts = challengeAttemptMap.get(payload.nonce)?.attempts || 0;
  if (currentAttempts >= FIRST_ACCESS_MAX_ATTEMPTS) {
    consumedChallengeNonces.set(payload.nonce, payload.exp + 60_000);
    return {
      ok: false,
      statusCode: 429,
      locked: true,
      remainingAttempts: 0,
      error: 'Limite de 5 tentativas excedido. Este código foi invalidado; solicite um novo código.',
    };
  }

  const cleanCode = String(opts.code || '').replace(/\D+/g, '');
  const providedCodeHash = hmacHex(`fa-code:${payload.nonce}:${cleanCode}`);
  if (cleanCode.length !== 6 || !safeTimingEqual(providedCodeHash, payload.codeHash)) {
    const nextAttempts = currentAttempts + 1;
    challengeAttemptMap.set(payload.nonce, { attempts: nextAttempts, expiresAt: payload.exp });
    const remaining = Math.max(0, FIRST_ACCESS_MAX_ATTEMPTS - nextAttempts);
    if (remaining === 0) {
      consumedChallengeNonces.set(payload.nonce, payload.exp + 60_000);
      return {
        ok: false,
        statusCode: 429,
        locked: true,
        remainingAttempts: 0,
        error:
          'Código incorreto pela 5ª vez. Por segurança, o código foi invalidado. Solicite um novo código.',
      };
    }
    return {
      ok: false,
      statusCode: 400,
      remainingAttempts: remaining,
      error: `Código incorreto. Restam ${remaining} tentativa(s) antes do bloqueio deste código.`,
    };
  }

  // Single-use invalidation on success
  consumedChallengeNonces.set(payload.nonce, payload.exp + 60_000);
  challengeAttemptMap.delete(payload.nonce);
  if (opts.channel === 'master_assisted') {
    activeMasterChallengeByUserId.delete(opts.userId);
  }

  const verificationProof = createVerificationProofToken(opts.userId, opts.channel, nowMs);
  return {
    ok: true,
    verificationProof,
    verifiedAtIso: new Date(nowMs).toISOString(),
  };
};

export interface ProviderDeliveryResult {
  delivered: boolean;
  status: DeliveryStatus;
  provider: string;
  detail: string;
  record: DeliveryAttemptRecord;
}

const parseSenderIdentity = (rawFrom: string): { name: string; email: string } => {
  const trimmed = String(rawFrom || '').trim();
  const angleMatch = trimmed.match(/^(.+?)\s*<([^<>\s]+@[^<>\s]+)>$/);
  if (angleMatch) {
    return {
      name: angleMatch[1].replace(/^["']|["']$/g, '').trim() || 'APEX Portal',
      email: angleMatch[2].trim(),
    };
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return { name: 'APEX Portal', email: trimmed };
  }
  return { name: 'APEX Portal', email: 'onboarding@resend.dev' };
};

export interface VerificationDeliveryConfigStatus {
  apiOnline: true;
  serverlessRuntime: boolean;
  signingSecretConfigured: boolean;
  email: {
    configured: boolean;
    activeProvider: 'resend' | 'brevo' | 'sendgrid' | 'email_webhook' | 'none';
    fromEmailConfigured: boolean;
    fromEmailMasked: string | null;
    warning: string | null;
  };
  sms: {
    configured: boolean;
    activeProvider: 'twilio' | 'webhook' | 'whatsapp_fallback';
    warning: string | null;
  };
}

export const getVerificationDeliveryConfigStatus = (
  env: Record<string, string | undefined> = process.env,
): VerificationDeliveryConfigStatus => {
  const resendKey = env.RESEND_API_KEY?.trim();
  const hasValidResendKey = Boolean(resendKey && /^re_[A-Za-z0-9_-]{8,}$/.test(resendKey));
  const brevoKey = env.BREVO_API_KEY?.trim();
  const hasValidBrevoKey = Boolean(brevoKey && brevoKey.length >= 16);
  const sendgridKey = env.SENDGRID_API_KEY?.trim();
  const hasValidSendgridKey = Boolean(sendgridKey && /^SG\.[A-Za-z0-9._-]{12,}$/.test(sendgridKey));
  const emailWebhookUrl = env.EMAIL_WEBHOOK_URL?.trim();
  const hasValidEmailWebhook = Boolean(emailWebhookUrl && isSafeExternalWebhookUrl(emailWebhookUrl));

  let activeEmailProvider: VerificationDeliveryConfigStatus['email']['activeProvider'] = 'none';
  let emailWarning: string | null = null;
  if (hasValidResendKey) {
    activeEmailProvider = 'resend';
  } else if (hasValidBrevoKey) {
    activeEmailProvider = 'brevo';
  } else if (hasValidSendgridKey) {
    activeEmailProvider = 'sendgrid';
  } else if (hasValidEmailWebhook) {
    activeEmailProvider = 'email_webhook';
  } else if (resendKey) {
    emailWarning =
      'RESEND_API_KEY foi preenchida com formato inválido (chaves válidas da Resend começam com "re_").';
  } else if (sendgridKey) {
    emailWarning =
      'SENDGRID_API_KEY foi preenchida com formato inválido (chaves válidas do SendGrid começam com "SG.").';
  } else if (emailWebhookUrl) {
    emailWarning =
      'EMAIL_WEBHOOK_URL exige uma URL HTTPS pública válida.';
  }

  const rawFromEmail = env.RECOVERY_FROM_EMAIL?.trim() || '';
  const parsedFrom = rawFromEmail ? parseSenderIdentity(rawFromEmail) : null;
  const fromEmailConfigured = Boolean(rawFromEmail && parsedFrom?.email);
  const fromEmailMasked = fromEmailConfigured && parsedFrom ? maskEmailAddress(parsedFrom.email) : null;

  if (
    (activeEmailProvider === 'brevo' || activeEmailProvider === 'sendgrid') &&
    !fromEmailConfigured
  ) {
    emailWarning =
      'Configure também RECOVERY_FROM_EMAIL com o endereço remetente verificado no provedor.';
  }

  const configuredSmsProvider = sanitizeSmsProviderName(env.SMS_PROVIDER);
  const twilioSid = env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = env.TWILIO_FROM_NUMBER?.trim();
  const hasValidTwilioSid = Boolean(twilioSid && /^AC[A-Za-z0-9]{6,}$/.test(twilioSid));
  const useTwilio =
    (configuredSmsProvider === 'twilio' || (!configuredSmsProvider && hasValidTwilioSid)) &&
    Boolean(hasValidTwilioSid && twilioToken && twilioFrom);

  const smsWebhookUrl = env.SMS_WEBHOOK_URL?.trim();
  const hasValidSmsWebhook = Boolean(smsWebhookUrl && isSafeExternalWebhookUrl(smsWebhookUrl));
  const useSmsWebhook =
    (configuredSmsProvider === 'webhook' || (!configuredSmsProvider && !useTwilio && hasValidSmsWebhook)) &&
    hasValidSmsWebhook;

  let activeSmsProvider: VerificationDeliveryConfigStatus['sms']['activeProvider'] =
    'whatsapp_fallback';
  let smsWarning: string | null = null;
  if (useTwilio) {
    activeSmsProvider = 'twilio';
  } else if (useSmsWebhook) {
    activeSmsProvider = 'webhook';
  } else if (twilioSid && !hasValidTwilioSid) {
    smsWarning = 'TWILIO_ACCOUNT_SID inválido (deve iniciar com "AC").';
  } else if (smsWebhookUrl && !hasValidSmsWebhook) {
    smsWarning = 'SMS_WEBHOOK_URL exige uma URL HTTPS pública válida.';
  }

  const signingSecretConfigured = Boolean(
    (env.RECOVERY_SIGNING_SECRET?.trim()?.length || 0) >= 16 ||
      (env.API_VAULT_SECRET?.trim()?.length || 0) >= 16 ||
      (env.CERT_VAULT_SECRET?.trim()?.length || 0) >= 16,
  );
  const serverlessRuntime = Boolean(
    env.VERCEL === '1' ||
      env.VERCEL === 'true' ||
      env.VERCEL_ENV?.trim() ||
      env.AWS_LAMBDA_FUNCTION_NAME?.trim(),
  );

  return {
    apiOnline: true,
    serverlessRuntime,
    signingSecretConfigured,
    email: {
      configured: activeEmailProvider !== 'none',
      activeProvider: activeEmailProvider,
      fromEmailConfigured,
      fromEmailMasked,
      warning: emailWarning,
    },
    sms: {
      configured: activeSmsProvider === 'twilio' || activeSmsProvider === 'webhook',
      activeProvider: activeSmsProvider,
      warning: smsWarning,
    },
  };
};

export const sendEmailViaConfiguredProvider = async (opts: {
  toEmail: string;
  subject: string;
  html: string;
  text: string;
  fetchImpl?: typeof fetch;
}): Promise<ProviderDeliveryResult> => {
  const fetcher = opts.fetchImpl || fetch;
  const masked = maskEmailAddress(opts.toEmail);
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const hasValidResendKey = Boolean(resendKey && /^re_[A-Za-z0-9_-]{8,}$/.test(resendKey));
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  const hasValidBrevoKey = Boolean(brevoKey && brevoKey.length >= 16);
  const sendgridKey = process.env.SENDGRID_API_KEY?.trim();
  const hasValidSendgridKey = Boolean(sendgridKey && /^SG\.[A-Za-z0-9._-]{12,}$/.test(sendgridKey));
  const emailWebhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  const emailApiKey = process.env.EMAIL_API_KEY?.trim();
  const fromEmail =
    process.env.RECOVERY_FROM_EMAIL?.trim() || 'APEX Portal <onboarding@resend.dev>';
  const senderIdentity = parseSenderIdentity(fromEmail);

  // 1. Brevo (Sendinblue) HTTP API when Resend is not configured
  if (!hasValidResendKey && hasValidBrevoKey && brevoKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const response = await fetcher('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { name: senderIdentity.name, email: senderIdentity.email },
          to: [{ email: opts.toEmail }],
          subject: opts.subject,
          htmlContent: opts.html,
          textContent: opts.text,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.ok) {
        const detail = `E-mail enviado com sucesso para ${masked}.`;
        const record = recordDeliveryAttempt({
          id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
          emIso: new Date().toISOString(),
          canal: 'email',
          destinoMascarado: masked,
          status: 'sent',
          provider: 'brevo',
          detalhe: detail,
        });
        return { delivered: true, status: 'sent', provider: 'brevo', detail, record };
      }
      const detail = `Provedor de e-mail (Brevo) recusou o envio (HTTP ${response.status}). Verifique BREVO_API_KEY e RECOVERY_FROM_EMAIL.`;
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'brevo',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'brevo', detail, record };
    } catch {
      const detail = 'Falha de comunicação com o provedor de e-mail (Brevo).';
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'brevo',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'brevo', detail, record };
    }
  }

  // 2. SendGrid HTTP API when Resend & Brevo are not configured
  if (!hasValidResendKey && !hasValidBrevoKey && hasValidSendgridKey && sendgridKey) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const response = await fetcher('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sendgridKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: opts.toEmail }] }],
          from: { name: senderIdentity.name, email: senderIdentity.email },
          subject: opts.subject,
          content: [
            { type: 'text/plain', value: opts.text },
            { type: 'text/html', value: opts.html },
          ],
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.ok) {
        const detail = `E-mail enviado com sucesso para ${masked}.`;
        const record = recordDeliveryAttempt({
          id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
          emIso: new Date().toISOString(),
          canal: 'email',
          destinoMascarado: masked,
          status: 'sent',
          provider: 'sendgrid',
          detalhe: detail,
        });
        return { delivered: true, status: 'sent', provider: 'sendgrid', detail, record };
      }
      const detail = `Provedor de e-mail (SendGrid) recusou o envio (HTTP ${response.status}). Verifique SENDGRID_API_KEY e RECOVERY_FROM_EMAIL.`;
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'sendgrid',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'sendgrid', detail, record };
    } catch {
      const detail = 'Falha de comunicação com o provedor de e-mail (SendGrid).';
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'sendgrid',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'sendgrid', detail, record };
    }
  }

  // 3. Generic public HTTPS email webhook fallback
  if (!hasValidResendKey && !hasValidBrevoKey && !hasValidSendgridKey && emailWebhookUrl) {
    if (!isSafeExternalWebhookUrl(emailWebhookUrl)) {
      const detail =
        'URL configurada em EMAIL_WEBHOOK_URL foi bloqueada por segurança (exige HTTPS público válido).';
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'email_webhook',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'email_webhook', detail, record };
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (emailApiKey) headers.Authorization = `Bearer ${emailApiKey}`;
      const response = await fetcher(emailWebhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          from: fromEmail,
          to: opts.toEmail,
          subject: opts.subject,
          html: opts.html,
          text: opts.text,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.ok) {
        const detail = `E-mail enviado com sucesso para ${masked}.`;
        const record = recordDeliveryAttempt({
          id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
          emIso: new Date().toISOString(),
          canal: 'email',
          destinoMascarado: masked,
          status: 'sent',
          provider: 'email_webhook',
          detalhe: detail,
        });
        return { delivered: true, status: 'sent', provider: 'email_webhook', detail, record };
      }
      const detail = `Webhook de e-mail recusou o envio (HTTP ${response.status}).`;
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'email_webhook',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'email_webhook', detail, record };
    } catch {
      const detail = 'Falha de comunicação com o webhook de e-mail.';
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'email_webhook',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'email_webhook', detail, record };
    }
  }

  if (!hasValidResendKey) {
    const detail = resendKey
      ? 'A chave configurada em RESEND_API_KEY não é uma chave Resend válida (deve iniciar com "re_"). Corrija a variável no servidor (ou configure BREVO_API_KEY / SENDGRID_API_KEY / EMAIL_WEBHOOK_URL) ou utilize o código de confirmação do Auditor Master.'
      : 'Provedor de e-mail não configurado neste ambiente (configure RESEND_API_KEY, BREVO_API_KEY, SENDGRID_API_KEY ou EMAIL_WEBHOOK_URL + RECOVERY_FROM_EMAIL no servidor, ou utilize o código de confirmação do Auditor Master).';
    const record = recordDeliveryAttempt({
      id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
      emIso: new Date().toISOString(),
      canal: 'email',
      destinoMascarado: masked,
      status: 'provider_unconfigured',
      provider: 'resend',
      detalhe: detail,
    });
    return {
      delivered: false,
      status: 'provider_unconfigured',
      provider: 'resend',
      detail,
      record,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [opts.toEmail],
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!response.ok) {
      const detail = `Provedor de e-mail recusou o envio (HTTP ${response.status}).`;
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'email',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'resend',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'resend', detail, record };
    }

    const detail = `E-mail enviado com sucesso para ${masked}.`;
    const record = recordDeliveryAttempt({
      id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
      emIso: new Date().toISOString(),
      canal: 'email',
      destinoMascarado: masked,
      status: 'sent',
      provider: 'resend',
      detalhe: detail,
    });
    return { delivered: true, status: 'sent', provider: 'resend', detail, record };
  } catch {
    const detail = 'Falha de comunicação com o provedor de e-mail.';
    const record = recordDeliveryAttempt({
      id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
      emIso: new Date().toISOString(),
      canal: 'email',
      destinoMascarado: masked,
      status: 'failed',
      provider: 'resend',
      detalhe: detail,
    });
    return { delivered: false, status: 'failed', provider: 'resend', detail, record };
  }
};

export const sendSmsViaConfiguredProvider = async (opts: {
  toPhoneBr: string;
  message: string;
  fetchImpl?: typeof fetch;
  whatsappSender?: (phone: string, text: string) => Promise<{ ok: boolean; error?: string }>;
}): Promise<ProviderDeliveryResult> => {
  const fetcher = opts.fetchImpl || fetch;
  const masked = maskPhoneNumber(opts.toPhoneBr);
  const e164 = toBrazilE164(opts.toPhoneBr);
  const configuredProvider = sanitizeSmsProviderName(process.env.SMS_PROVIDER);

  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_FROM_NUMBER?.trim();
  const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();
  const smsApiKey = process.env.SMS_API_KEY?.trim();

  const hasValidTwilioSid = Boolean(twilioSid && /^AC[A-Za-z0-9]{6,}$/.test(twilioSid));
  const useTwilio =
    (configuredProvider === 'twilio' || (!configuredProvider && hasValidTwilioSid)) &&
    Boolean(hasValidTwilioSid && twilioToken && twilioFrom);

  const looksLikeUrl = Boolean(webhookUrl && /^https?:\/\//i.test(webhookUrl));
  const useWebhook =
    (configuredProvider === 'webhook' || (!configuredProvider && !useTwilio && looksLikeUrl)) &&
    looksLikeUrl;

  if (useTwilio && twilioSid && twilioToken && twilioFrom) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const auth = Buffer.from(`${twilioSid}:${twilioToken}`, 'utf8').toString('base64');
      const formBody = new URLSearchParams({
        To: e164,
        From: twilioFrom,
        Body: opts.message,
      });
      const response = await fetcher(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formBody.toString(),
          signal: controller.signal,
        },
      );
      clearTimeout(timer);

      if (!response.ok) {
        const detail = `Provedor de SMS (Twilio) recusou o envio (HTTP ${response.status}).`;
        const record = recordDeliveryAttempt({
          id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
          emIso: new Date().toISOString(),
          canal: 'sms',
          destinoMascarado: masked,
          status: 'failed',
          provider: 'twilio',
          detalhe: detail,
        });
        return { delivered: false, status: 'failed', provider: 'twilio', detail, record };
      }

      const detail = `SMS enviado com sucesso para ${masked}.`;
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'sms',
        destinoMascarado: masked,
        status: 'sent',
        provider: 'twilio',
        detalhe: detail,
      });
      return { delivered: true, status: 'sent', provider: 'twilio', detail, record };
    } catch {
      const detail = 'Falha de comunicação com o provedor de SMS (Twilio).';
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'sms',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'twilio',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'twilio', detail, record };
    }
  }

  if (useWebhook && webhookUrl) {
    if (!isSafeExternalWebhookUrl(webhookUrl)) {
      const detail =
        'URL configurada em SMS_WEBHOOK_URL foi bloqueada por segurança (exige HTTPS público válido).';
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'sms',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'webhook',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'webhook', detail, record };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (smsApiKey) {
        headers.Authorization = `Bearer ${smsApiKey}`;
      }
      const response = await fetcher(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ to: e164, message: opts.message, sender: 'APEX' }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!response.ok) {
        const detail = `Webhook de SMS retornou HTTP ${response.status}.`;
        const record = recordDeliveryAttempt({
          id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
          emIso: new Date().toISOString(),
          canal: 'sms',
          destinoMascarado: masked,
          status: 'failed',
          provider: 'webhook',
          detalhe: detail,
        });
        return { delivered: false, status: 'failed', provider: 'webhook', detail, record };
      }

      const detail = `SMS enviado com sucesso via webhook para ${masked}.`;
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'sms',
        destinoMascarado: masked,
        status: 'sent',
        provider: 'webhook',
        detalhe: detail,
      });
      return { delivered: true, status: 'sent', provider: 'webhook', detail, record };
    } catch {
      const detail = 'Falha de comunicação com o webhook de SMS.';
      const record = recordDeliveryAttempt({
        id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
        emIso: new Date().toISOString(),
        canal: 'sms',
        destinoMascarado: masked,
        status: 'failed',
        provider: 'webhook',
        detalhe: detail,
      });
      return { delivered: false, status: 'failed', provider: 'webhook', detail, record };
    }
  }

  // Try the office's real paired WhatsApp bridge when SMS gateway (Twilio/Webhook) is not configured
  // (skipped in stateless serverless runtimes unless an explicit whatsappSender is injected)
  if (opts.whatsappSender || !isServerlessRuntime(process.env)) {
    try {
      const waSender =
        opts.whatsappSender ||
        (await import('./whatsappQrService.js')).sendWhatsappTextMessage;
      const digitsOnly = e164.replace(/\D+/g, '');
      const waRes = await waSender(digitsOnly, opts.message);
      if (waRes.ok) {
        const detail = `Código enviado para o celular/WhatsApp cadastrado (${masked}).`;
        const record = recordDeliveryAttempt({
          id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
          emIso: new Date().toISOString(),
          canal: 'sms',
          destinoMascarado: masked,
          status: 'sent',
          provider: 'whatsapp',
          detalhe: detail,
        });
        return { delivered: true, status: 'sent', provider: 'whatsapp', detail, record };
      }
    } catch {
      // WhatsApp not connected in this runtime — report honest provider_unconfigured below
    }
  }

  const safeProviderLabel: AllowedProviderId = configuredProvider || 'sms';
  const detail =
    'Provedor de SMS/WhatsApp não configurado ou desconectado neste ambiente (configure Twilio/Webhook, conecte o WhatsApp do escritório ou utilize o código de confirmação do Auditor Master).';
  const record = recordDeliveryAttempt({
    id: `dlv-${crypto.randomBytes(6).toString('hex')}`,
    emIso: new Date().toISOString(),
    canal: 'sms',
    destinoMascarado: masked,
    status: 'provider_unconfigured',
    provider: safeProviderLabel,
    detalhe: detail,
  });
  return {
    delivered: false,
    status: 'provider_unconfigured',
    provider: safeProviderLabel,
    detail,
    record,
  };
};

const escapeHtml = (input: string): string =>
  input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const dispatchFirstAccessVerificationCode = async (opts: {
  channel: FirstAccessChannel;
  destinationNormalized: string;
  userName: string;
  officeName: string;
  code: string;
  fetchImpl?: typeof fetch;
}): Promise<ProviderDeliveryResult> => {
  if (opts.channel === 'email') {
    const safeName = escapeHtml(opts.userName);
    const safeOffice = escapeHtml(opts.officeName);
    const subject = `[${opts.officeName}] Código de verificação — Primeiro Acesso ao Portal do Cliente`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#0A1D3B">
        <h2 style="margin-bottom:8px;color:#0A1D3B">Bem-vindo ao Portal do Cliente APEX!</h2>
        <p style="font-size:14px;line-height:1.6">Olá, <strong>${safeName}</strong>.</p>
        <p style="font-size:14px;line-height:1.6">Para confirmar sua identidade e criar sua nova senha pessoal no portal <strong>${safeOffice}</strong>, informe o código abaixo:</p>
        <div style="margin:20px 0;padding:16px;border-radius:12px;background:#F3F7FD;border:1px solid #D8E1EE;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;font-family:monospace;color:#0A1D3B">
          ${opts.code}
        </div>
        <p style="font-size:12px;color:#4A5E7A">Este código é válido por 10 minutos e de uso único. Se você não tentou acessar o portal, ignore esta mensagem.</p>
      </div>
    `;
    const text = `Olá ${opts.userName}, seu código de confirmação de primeiro acesso ao Portal do Cliente ${opts.officeName} é ${opts.code}. Válido por 10 minutos (uso único).`;
    return sendEmailViaConfiguredProvider({
      toEmail: opts.destinationNormalized,
      subject,
      html,
      text,
      fetchImpl: opts.fetchImpl,
    });
  }

  const smsBody = `${opts.officeName}: seu codigo de verificacao de primeiro acesso ao Portal do Cliente e ${opts.code}. Valido por 10 min.`;
  return sendSmsViaConfiguredProvider({
    toPhoneBr: opts.destinationNormalized,
    message: smsBody,
    fetchImpl: opts.fetchImpl,
  });
};

export const dispatchAccessApprovedNotifications = async (opts: {
  userName: string;
  username: string;
  companyName: string;
  officeName: string;
  protocolo?: string;
  email?: string;
  phone?: string;
  fetchImpl?: typeof fetch;
}): Promise<DeliveryAttemptRecord[]> => {
  const deliveries: DeliveryAttemptRecord[] = [];
  const normEmail = opts.email ? normalizeFirstAccessDestination('email', opts.email) : '';
  const normPhone = opts.phone ? normalizeFirstAccessDestination('sms', opts.phone) : '';

  if (normEmail && isValidFirstAccessDestination('email', normEmail)) {
    const safeName = escapeHtml(opts.userName);
    const safeCompany = escapeHtml(opts.companyName);
    const safeOffice = escapeHtml(opts.officeName);
    const safeUser = escapeHtml(opts.username);
    const res = await sendEmailViaConfiguredProvider({
      toEmail: normEmail,
      subject: `[${opts.officeName}] Seu acesso ao Portal do Cliente APEX foi aprovado!`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#0A1D3B">
          <h2 style="color:#0A1D3B">Bem-vindo ao Portal do Cliente APEX!</h2>
          <p style="font-size:14px;line-height:1.6">Olá, <strong>${safeName}</strong>.</p>
          <p style="font-size:14px;line-height:1.6">Seu cadastro foi aprovado pelo Auditor Master e vinculado à empresa <strong>${safeCompany}</strong> no ambiente <strong>${safeOffice}</strong>.</p>
          <p style="font-size:14px;line-height:1.6">Acesse com seu <strong>CPF</strong> ou usuário <strong>${safeUser}</strong> utilizando a senha inicial padrão informada pela administração. No primeiro login, será solicitada a confirmação da sua identidade por SMS ou e-mail e a criação da sua nova senha pessoal.</p>
        </div>
      `,
      text: `Bem-vindo ao Portal do Cliente APEX! Ola ${opts.userName}, seu cadastro foi aprovado para ${opts.companyName}. Entre com seu CPF ou usuario (${opts.username}) para confirmar sua identidade por SMS ou e-mail e criar sua nova senha pessoal.`,
      fetchImpl: opts.fetchImpl,
    });
    deliveries.push(res.record);
  }

  if (normPhone && isValidFirstAccessDestination('sms', normPhone)) {
    const res = await sendSmsViaConfiguredProvider({
      toPhoneBr: normPhone,
      message: `${opts.officeName}: seu acesso ao Portal do Cliente (${opts.companyName}) foi aprovado! Entre com seu CPF ou usuario ${opts.username} para confirmar sua identidade e definir sua nova senha.`,
      fetchImpl: opts.fetchImpl,
    });
    deliveries.push(res.record);
  }

  return deliveries;
};

export const dispatchVerificationTestCode = async (opts: {
  channel: 'email' | 'sms';
  destinationNormalized: string;
  officeName: string;
  fetchImpl?: typeof fetch;
}): Promise<ProviderDeliveryResult> => {
  const testCode = String(crypto.randomInt(100000, 1000000));
  if (opts.channel === 'email') {
    const safeOffice = escapeHtml(opts.officeName);
    return sendEmailViaConfiguredProvider({
      toEmail: opts.destinationNormalized,
      subject: `[${opts.officeName}] Teste de envio de código de verificação`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#0A1D3B">
          <h2 style="margin-bottom:8px;color:#0A1D3B">Teste de Envio — ${safeOffice}</h2>
          <p style="font-size:14px;line-height:1.6">Este é um envio de diagnóstico realizado pela tela de Configurações para validar o serviço de códigos de verificação.</p>
          <div style="margin:20px 0;padding:16px;border-radius:12px;background:#F3F7FD;border:1px solid #D8E1EE;text-align:center;font-size:26px;font-weight:800;letter-spacing:6px;font-family:monospace;color:#0A1D3B">
            ${testCode}
          </div>
          <p style="font-size:12px;color:#4A5E7A">Código ilustrativo de diagnóstico (não libera sessão nem altera senha).</p>
        </div>
      `,
      text: `${opts.officeName} - Teste de envio de codigo de verificacao: ${testCode} (diagnostico, nao libera sessao).`,
      fetchImpl: opts.fetchImpl,
    });
  }

  return sendSmsViaConfiguredProvider({
    toPhoneBr: opts.destinationNormalized,
    message: `${opts.officeName}: teste de envio de codigo de verificacao (${testCode}). Apenas diagnostico.`,
    fetchImpl: opts.fetchImpl,
  });
};
