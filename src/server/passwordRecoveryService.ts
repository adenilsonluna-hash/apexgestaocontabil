import crypto from 'node:crypto';
import { sendWhatsappTextMessage } from './whatsappQrService.ts';

export type ServerRecoveryChannel = 'email' | 'phone';

interface RecoveryChallengePayload {
  v: 1;
  uid: string;
  ch: ServerRecoveryChannel;
  dh: string;
  salt: string;
  chash: string;
  iat: number;
  exp: number;
  nonce: string;
}

const EPHEMERAL_RECOVERY_SECRET = crypto.randomBytes(32).toString('hex');
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const MAX_VERIFY_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_DISPATCHES = 5;

const verifyAttemptCounts = new Map<string, { attempts: number; exp: number }>();
const consumedNonces = new Map<string, number>();
const dispatchRateBuckets = new Map<string, number[]>();

export const resolveRecoverySigningSecret = (): string => {
  const configured =
    process.env.RECOVERY_SIGNING_SECRET?.trim() || process.env.API_VAULT_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_RECOVERY_SECRET;
};

const sha256Hex = (value: string): string =>
  crypto.createHash('sha256').update(value, 'utf8').digest('hex');

const hmacSignHex = (payloadB64: string, secret: string): string =>
  crypto.createHmac('sha256', secret).update(payloadB64, 'utf8').digest('hex');

const constantTimeHexEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
};

export const normalizeServerRecoveryDestination = (
  channel: ServerRecoveryChannel,
  destination: string,
): string => {
  if (channel === 'email') {
    return String(destination || '').trim().toLowerCase();
  }
  const digits = String(destination || '').replace(/\D/g, '');
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits.slice(2);
  }
  return digits;
};

export const isValidServerRecoveryDestination = (
  channel: ServerRecoveryChannel,
  normalized: string,
): boolean => {
  if (channel === 'email') {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) && normalized.length <= 200;
  }
  return normalized.length === 10 || normalized.length === 11;
};

export const checkRecoveryDispatchRateLimit = (
  bucketKey: string,
  nowMs = Date.now(),
): { allowed: boolean; retryAfterSec?: number } => {
  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  const recent = (dispatchRateBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX_DISPATCHES) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - nowMs) / 1000));
    dispatchRateBuckets.set(bucketKey, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(nowMs);
  dispatchRateBuckets.set(bucketKey, recent);
  return { allowed: true };
};

export const createRecoveryChallengeToken = (opts: {
  userId: string;
  channel: ServerRecoveryChannel;
  destinationNormalized: string;
  secret?: string;
  nowMs?: number;
  ttlMs?: number;
}): { code: string; token: string; expiresAt: number } => {
  const nowMs = opts.nowMs ?? Date.now();
  const ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
  const secret = opts.secret || resolveRecoverySigningSecret();
  const code = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload: RecoveryChallengePayload = {
    v: 1,
    uid: opts.userId.trim(),
    ch: opts.channel,
    dh: sha256Hex(`${opts.channel}:${opts.destinationNormalized}`),
    salt,
    chash: sha256Hex(`${salt}:${code}`),
    iat: nowMs,
    exp: nowMs + ttlMs,
    nonce,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigHex = hmacSignHex(payloadB64, secret);
  return {
    code,
    token: `${payloadB64}.${sigHex}`,
    expiresAt: payload.exp,
  };
};

const pruneExpiredTracking = (nowMs: number): void => {
  for (const [key, exp] of consumedNonces.entries()) {
    if (exp < nowMs) consumedNonces.delete(key);
  }
  for (const [key, entry] of verifyAttemptCounts.entries()) {
    if (entry.exp < nowMs) verifyAttemptCounts.delete(key);
  }
};

export const verifyRecoveryChallengeToken = (opts: {
  token: string;
  code: string;
  userId: string;
  channel: ServerRecoveryChannel;
  destinationNormalized: string;
  secret?: string;
  nowMs?: number;
}): { ok: true } | { ok: false; statusCode: number; error: string } => {
  const nowMs = opts.nowMs ?? Date.now();
  pruneExpiredTracking(nowMs);

  const secret = opts.secret || resolveRecoverySigningSecret();
  const rawToken = String(opts.token || '').trim();
  const cleanCode = String(opts.code || '').replace(/\D/g, '');
  if (!rawToken || !rawToken.includes('.') || cleanCode.length !== 6) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Informe o código de 6 dígitos recebido para continuar.',
    };
  }

  const [payloadB64, sigHex] = rawToken.split('.');
  if (!payloadB64 || !sigHex) {
    return { ok: false, statusCode: 400, error: 'Token de recuperação inválido.' };
  }

  const expectedSig = hmacSignHex(payloadB64, secret);
  if (!constantTimeHexEqual(sigHex, expectedSig)) {
    return { ok: false, statusCode: 400, error: 'Token de recuperação inválido ou adulterado.' };
  }

  let payload: RecoveryChallengePayload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as RecoveryChallengePayload;
  } catch {
    return { ok: false, statusCode: 400, error: 'Token de recuperação corrompido.' };
  }

  if (payload.v !== 1 || !payload.nonce || !payload.uid) {
    return { ok: false, statusCode: 400, error: 'Token de recuperação inválido.' };
  }
  if (nowMs > payload.exp) {
    return {
      ok: false,
      statusCode: 400,
      error: 'O código de recuperação expirou. Solicite um novo código.',
    };
  }
  if (consumedNonces.has(payload.nonce)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Este código de recuperação já foi utilizado. Solicite um novo código.',
    };
  }
  if (
    payload.uid !== opts.userId.trim() ||
    payload.ch !== opts.channel ||
    payload.dh !== sha256Hex(`${opts.channel}:${opts.destinationNormalized}`)
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: 'O código não corresponde ao usuário ou canal selecionado.',
    };
  }

  const attemptEntry = verifyAttemptCounts.get(payload.nonce) || {
    attempts: 0,
    exp: payload.exp,
  };
  if (attemptEntry.attempts >= MAX_VERIFY_ATTEMPTS) {
    return {
      ok: false,
      statusCode: 429,
      error: 'Limite de tentativas excedido para este código. Solicite um novo código.',
    };
  }

  const candidateHash = sha256Hex(`${payload.salt}:${cleanCode}`);
  if (!constantTimeHexEqual(candidateHash, payload.chash)) {
    attemptEntry.attempts += 1;
    verifyAttemptCounts.set(payload.nonce, attemptEntry);
    const remaining = Math.max(0, MAX_VERIFY_ATTEMPTS - attemptEntry.attempts);
    return {
      ok: false,
      statusCode: 400,
      error:
        remaining > 0
          ? `Código incorreto. Restam ${remaining} tentativa(s).`
          : 'Código incorreto e limite de tentativas atingido. Solicite um novo código.',
    };
  }

  consumedNonces.set(payload.nonce, payload.exp);
  verifyAttemptCounts.delete(payload.nonce);
  return { ok: true };
};

const escapeHtml = (raw: string): string =>
  raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export interface DispatchRecoveryCodeResult {
  delivered: boolean;
  deliveryProvider: 'whatsapp' | 'resend' | 'none';
  detail: string;
}

export const dispatchRecoveryCode = async (opts: {
  channel: ServerRecoveryChannel;
  destinationNormalized: string;
  userName: string;
  officeName?: string;
  code: string;
}): Promise<DispatchRecoveryCodeResult> => {
  const safeUserName = String(opts.userName || 'Usuário').trim().slice(0, 100);
  const safeOfficeName = String(opts.officeName || 'APEX Gestão Contábil Inteligente')
    .trim()
    .slice(0, 120);

  if (opts.channel === 'phone') {
    const phoneWithCountry = opts.destinationNormalized.startsWith('55')
      ? opts.destinationNormalized
      : `55${opts.destinationNormalized}`;
    const text =
      `*${safeOfficeName} — Recuperação de Senha*\n\n` +
      `Olá, ${safeUserName}.\n` +
      `Seu código de verificação é: *${opts.code}*\n\n` +
      `Válido por 15 minutos. Se você não solicitou esta recuperação, ignore esta mensagem e avise o Auditor Master.`;
    try {
      const wa = await sendWhatsappTextMessage(phoneWithCountry, text);
      if (wa.ok) {
        return {
          delivered: true,
          deliveryProvider: 'whatsapp',
          detail: 'Código enviado para o WhatsApp/celular cadastrado.',
        };
      }
      return {
        delivered: false,
        deliveryProvider: 'none',
        detail:
          'O WhatsApp do escritório não está conectado neste ambiente para envio automático. Caso não consiga recuperar agora, envie uma solicitação de revogação ao Auditor Master.',
      };
    } catch {
      return {
        delivered: false,
        deliveryProvider: 'none',
        detail:
          'Não foi possível contatar o serviço de WhatsApp neste momento. Você pode solicitar a revogação da senha diretamente ao Auditor Master.',
      };
    }
  }

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (!resendKey) {
    return {
      delivered: false,
      deliveryProvider: 'none',
      detail:
        'O servidor de envio de e-mail (RESEND_API_KEY) ainda não foi configurado neste ambiente. Caso não consiga recuperar pelo celular, envie uma solicitação de revogação ao Auditor Master.',
    };
  }

  const fromEmail =
    process.env.RECOVERY_FROM_EMAIL?.trim() || 'APEX Gestão Contábil <onboarding@resend.dev>';
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; color: #0f172a;">
      <h2 style="color: #0d9488; margin-bottom: 8px;">${escapeHtml(safeOfficeName)}</h2>
      <p style="font-size: 14px;">Olá, <strong>${escapeHtml(safeUserName)}</strong>.</p>
      <p style="font-size: 14px;">Recebemos uma solicitação para redefinir sua senha de acesso. Utilize o código abaixo nos próximos <strong>15 minutos</strong>:</p>
      <div style="margin: 20px 0; padding: 16px; background: #f1f5f9; border-radius: 10px; text-align: center; font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #0f172a;">
        ${escapeHtml(opts.code)}
      </div>
      <p style="font-size: 12px; color: #64748b;">Se você não fez esta solicitação, desconsidere este e-mail e comunique o Auditor Master.</p>
    </div>
  `;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [opts.destinationNormalized],
        subject: `${safeOfficeName} — Código de recuperação de senha`,
        html,
      }),
    });
    if (response.ok) {
      return {
        delivered: true,
        deliveryProvider: 'resend',
        detail: 'Código de recuperação enviado para o e-mail cadastrado.',
      };
    }
    return {
      delivered: false,
      deliveryProvider: 'none',
      detail:
        'O provedor de e-mail recusou o envio neste momento. Tente pelo celular cadastrado ou solicite a revogação ao Auditor Master.',
    };
  } catch {
    return {
      delivered: false,
      deliveryProvider: 'none',
      detail:
        'Falha de conexão ao enviar o e-mail de recuperação. Você pode solicitar a revogação diretamente ao Auditor Master.',
    };
  }
};
