import { LocalUser, TeamMember } from '../types/apex';
import {
  formatBrPhoneInput,
  isValidBrPhone,
  isValidRecoveryEmail,
  normalizeRecoveryEmail,
} from './passwordRecovery';

/**
 * Default first-access password provisioned upon Auditor Master approval.
 * NEVER store this value in plaintext — always hash with a per-user random salt
 * and force identity verification + password replacement on first login.
 */
export const DEFAULT_FIRST_ACCESS_PASSWORD = '123456';

export const FIRST_ACCESS_WELCOME_TITLE = 'Bem-vindo ao Portal do Cliente APEX!';
export const FIRST_ACCESS_WELCOME_BODY =
  'Seu cadastro foi aprovado. Para garantir a segurança da sua conta, precisamos confirmar sua identidade e solicitar a criação de uma nova senha pessoal.';

export const FIRST_ACCESS_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutos
export const FIRST_ACCESS_RESEND_COOLDOWN_MS = 60 * 1000; // 60 segundos
export const FIRST_ACCESS_MAX_ATTEMPTS = 5;

export interface StrongPasswordChecks {
  minLength: boolean;
  hasLetter: boolean;
  hasNumber: boolean;
  notDefault: boolean;
  matches: boolean;
}

export interface StrongPasswordValidationResult {
  ok: boolean;
  error?: string;
  checks: StrongPasswordChecks;
}

/**
 * Validates the mandatory personal password created on first access:
 * - Minimum 8 characters
 * - Contains at least one letter AND at least one number
 * - Rejects the default initial password ("123456") or simple numeric sequences
 * - Confirmation matches identically
 */
export const validateNewStrongPassword = (
  password: string,
  confirmPassword: string,
): StrongPasswordValidationResult => {
  const raw = String(password || '');
  const confirm = String(confirmPassword || '');
  const trimmed = raw.trim();

  const checks: StrongPasswordChecks = {
    minLength: raw.length >= 8,
    hasLetter: /[A-Za-zÀ-ÿ]/.test(raw),
    hasNumber: /[0-9]/.test(raw),
    notDefault:
      trimmed !== DEFAULT_FIRST_ACCESS_PASSWORD &&
      trimmed.toLowerCase() !== '12345678' &&
      trimmed.toLowerCase() !== '123456789',
    matches: raw.length > 0 && raw === confirm,
  };

  if (!checks.notDefault) {
    return {
      ok: false,
      error: 'A nova senha não pode ser igual à senha inicial padrão (123456) ou sequência simples.',
      checks,
    };
  }
  if (!checks.minLength) {
    return {
      ok: false,
      error: 'A nova senha deve conter no mínimo 8 caracteres.',
      checks,
    };
  }
  if (!checks.hasLetter || !checks.hasNumber) {
    return {
      ok: false,
      error: 'A nova senha deve conter letras e números.',
      checks,
    };
  }
  if (!checks.matches) {
    return {
      ok: false,
      error: 'A confirmação da nova senha não confere.',
      checks,
    };
  }

  return { ok: true, checks };
};

export const maskEmailForDisplay = (email: string): string => {
  const clean = normalizeRecoveryEmail(email);
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visiblePrefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visiblePrefix}${'*'.repeat(Math.max(3, local.length - visiblePrefix.length))}@${domain}`;
};

export const maskPhoneForDisplay = (phone: string): string => {
  const digits = String(phone || '').replace(/\D+/g, '');
  if (digits.length < 10) return '(**) ****-****';
  const ddd = digits.slice(0, 2);
  const last4 = digits.slice(-4);
  const firstDigit = digits.length >= 11 ? digits.slice(2, 3) : '';
  return digits.length >= 11
    ? `(${ddd}) ${firstDigit}****-${last4}`
    : `(${ddd}) ****-${last4}`;
};

export interface VerifiedContactChannelOption {
  channel: 'sms' | 'email';
  label: string;
  destination: string;
  maskedDestination: string;
}

/**
 * Resolves ONLY the validated contact channels stored on the user's approved
 * registration. Never accepts arbitrary user-typed phone/email at first login.
 */
export const resolveFirstAccessChannels = (
  user: Pick<LocalUser, 'id' | 'user' | 'email' | 'telefone'>,
  team: readonly TeamMember[],
): VerifiedContactChannelOption[] => {
  const linked = team.find(
    (m) =>
      m.id === user.id ||
      m.user.trim().toLowerCase() === user.user.trim().toLowerCase(),
  );

  const rawPhone = (user.telefone || linked?.telefone || '').trim();
  const rawEmail = normalizeRecoveryEmail(user.email || linked?.email || '');

  const options: VerifiedContactChannelOption[] = [];

  if (rawPhone && isValidBrPhone(rawPhone)) {
    const formatted = formatBrPhoneInput(rawPhone);
    options.push({
      channel: 'sms',
      label: 'Receber código por SMS',
      destination: formatted,
      maskedDestination: maskPhoneForDisplay(formatted),
    });
  }

  if (rawEmail && isValidRecoveryEmail(rawEmail)) {
    options.push({
      channel: 'email',
      label: 'Receber código por e-mail',
      destination: rawEmail,
      maskedDestination: maskEmailForDisplay(rawEmail),
    });
  }

  return options;
};
