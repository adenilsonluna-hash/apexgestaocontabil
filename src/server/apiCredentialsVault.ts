import crypto from 'node:crypto';
import type { OfficialApiProviderId } from './certidoesApiProviders.js';

export type CredentialSource = 'cofre_servidor' | 'variavel_ambiente' | 'nao_configurada';

export interface InfosimplesCredentialPayload {
  apiToken: string;
  timeoutSeconds: number;
}

export interface SerproCredentialPayload {
  consumerKey: string;
  consumerSecret: string;
}

interface EncryptedSecretEnvelope {
  ivHex: string;
  authTagHex: string;
  ciphertextHex: string;
  updatedAtIso: string;
  updatedBy?: string;
}

export interface ProviderCredentialPublicState {
  id: OfficialApiProviderId;
  configured: boolean;
  source: CredentialSource;
  hasVaultOverride: boolean;
  hasEnvFallback: boolean;
  updatedAtIso?: string;
  updatedBy?: string;
  maskedFields: Record<string, string>;
  timeoutSeconds?: number;
}

export interface VaultPublicSnapshot {
  encryptionAlgorithm: 'AES-256-GCM';
  persistentKeyConfigured: boolean;
  providers: Record<OfficialApiProviderId, ProviderCredentialPublicState>;
}

const MAX_SECRET_LENGTH = 512;
const MIN_SECRET_LENGTH = 4;

/**
 * Validates a credential string against control chars, whitespace injection, and bounds.
 */
export function sanitizeCredentialSecret(raw: unknown, fieldLabel: string): string {
  if (typeof raw !== 'string') {
    throw new Error(`Informe ${fieldLabel} válido.`);
  }
  const trimmed = raw.trim();
  if (trimmed.length < MIN_SECRET_LENGTH) {
    throw new Error(`${fieldLabel} deve conter pelo menos ${MIN_SECRET_LENGTH} caracteres.`);
  }
  if (trimmed.length > MAX_SECRET_LENGTH) {
    throw new Error(`${fieldLabel} excede o tamanho máximo permitido (${MAX_SECRET_LENGTH} caracteres).`);
  }
  // Block ASCII control characters, CR/LF, and whitespace that could break HTTP headers
  if (/[\x00-\x1F\x7F\s]/.test(trimmed)) {
    throw new Error(`${fieldLabel} não pode conter espaços ou quebras de linha.`);
  }
  return trimmed;
}

export function clampInfosimplesTimeout(raw: unknown, fallback = 90): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(300, Math.max(20, Math.round(num)));
}

/**
 * Produces a non-reversible masked hint for UI verification without exposing secrets.
 */
export function maskSecretHint(secret: string): string {
  const clean = String(secret || '').trim();
  if (!clean) return '';
  if (clean.length < 10) {
    return '••••••••';
  }
  return `••••••••${clean.slice(-4)}`;
}

/**
 * Server-side AES-256-GCM encrypted vault for third-party official certificate API credentials
 * (Infosimples API v2 & SERPRO Consulta CND).
 *
 * Raw secrets are never serialized to logs, never sent back over GET endpoints,
 * and never persisted in plaintext.
 */
export class ApiCredentialsVault {
  private readonly key: Buffer;
  private readonly persistentKeyConfigured: boolean;
  private infosimplesEntry: EncryptedSecretEnvelope | null = null;
  private serproEntry: EncryptedSecretEnvelope | null = null;

  constructor(secretSeed?: string) {
    const envSecret = (
      secretSeed ??
      process.env.API_VAULT_SECRET ??
      process.env.CERT_VAULT_SECRET ??
      ''
    ).trim();
    if (envSecret) {
      this.key = crypto.scryptSync(envSecret, 'apex-api-credentials-vault-salt-v1', 32);
      this.persistentKeyConfigured = true;
    } else {
      this.key = crypto.randomBytes(32);
      this.persistentKeyConfigured = false;
    }
  }

  private encryptPayload(
    payload: unknown,
    updatedBy?: string,
  ): EncryptedSecretEnvelope {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const plaintext = JSON.stringify(payload);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
      ivHex: iv.toString('hex'),
      authTagHex: authTag.toString('hex'),
      ciphertextHex: encrypted.toString('hex'),
      updatedAtIso: new Date().toISOString(),
      updatedBy: updatedBy ? updatedBy.trim().slice(0, 80) : undefined,
    };
  }

  private decryptPayload<T>(entry: EncryptedSecretEnvelope): T {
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
    return JSON.parse(decrypted.toString('utf8')) as T;
  }

  saveInfosimplesCredentials(input: {
    apiToken: string;
    timeoutSeconds?: number;
    updatedBy?: string;
  }): ProviderCredentialPublicState {
    const apiToken = sanitizeCredentialSecret(input.apiToken, 'o Token da API Infosimples');
    const timeoutSeconds = clampInfosimplesTimeout(input.timeoutSeconds, 90);
    this.infosimplesEntry = this.encryptPayload(
      { apiToken, timeoutSeconds } satisfies InfosimplesCredentialPayload,
      input.updatedBy,
    );
    return this.getProviderPublicState('infosimples', {});
  }

  saveSerproCredentials(input: {
    consumerKey: string;
    consumerSecret: string;
    updatedBy?: string;
  }): ProviderCredentialPublicState {
    const consumerKey = sanitizeCredentialSecret(input.consumerKey, 'o Consumer Key do SERPRO');
    const consumerSecret = sanitizeCredentialSecret(
      input.consumerSecret,
      'o Consumer Secret do SERPRO',
    );
    this.serproEntry = this.encryptPayload(
      { consumerKey, consumerSecret } satisfies SerproCredentialPayload,
      input.updatedBy,
    );
    return this.getProviderPublicState('serpro', {});
  }

  removeProviderCredentials(provider: OfficialApiProviderId): boolean {
    if (provider === 'infosimples') {
      const existed = this.infosimplesEntry !== null;
      this.infosimplesEntry = null;
      return existed;
    }
    if (provider === 'serpro') {
      const existed = this.serproEntry !== null;
      this.serproEntry = null;
      return existed;
    }
    return false;
  }

  /**
   * Builds a merged runtime environment map for outbound server-side API calls,
   * prioritizing vault-configured credentials and falling back to process.env.
   */
  resolveEffectiveEnv(
    baseEnv: Record<string, string | undefined>,
  ): Record<string, string | undefined> {
    const merged: Record<string, string | undefined> = { ...baseEnv };

    if (this.infosimplesEntry) {
      const data = this.decryptPayload<InfosimplesCredentialPayload>(this.infosimplesEntry);
      merged.INFOSIMPLES_API_TOKEN = data.apiToken;
      merged.INFOSIMPLES_TIMEOUT_SECONDS = String(data.timeoutSeconds);
    }

    if (this.serproEntry) {
      const data = this.decryptPayload<SerproCredentialPayload>(this.serproEntry);
      merged.SERPRO_CONSUMER_KEY = data.consumerKey;
      merged.SERPRO_CONSUMER_SECRET = data.consumerSecret;
    }

    return merged;
  }

  getProviderPublicState(
    provider: OfficialApiProviderId,
    baseEnv: Record<string, string | undefined>,
  ): ProviderCredentialPublicState {
    if (provider === 'infosimples') {
      const envToken = (baseEnv.INFOSIMPLES_API_TOKEN || '').trim();
      const hasEnvFallback = Boolean(envToken);
      if (this.infosimplesEntry) {
        const data = this.decryptPayload<InfosimplesCredentialPayload>(this.infosimplesEntry);
        return {
          id: 'infosimples',
          configured: true,
          source: 'cofre_servidor',
          hasVaultOverride: true,
          hasEnvFallback,
          updatedAtIso: this.infosimplesEntry.updatedAtIso,
          updatedBy: this.infosimplesEntry.updatedBy,
          maskedFields: {
            INFOSIMPLES_API_TOKEN: maskSecretHint(data.apiToken),
          },
          timeoutSeconds: data.timeoutSeconds,
        };
      }
      if (hasEnvFallback) {
        return {
          id: 'infosimples',
          configured: true,
          source: 'variavel_ambiente',
          hasVaultOverride: false,
          hasEnvFallback: true,
          maskedFields: {
            INFOSIMPLES_API_TOKEN: maskSecretHint(envToken),
          },
          timeoutSeconds: clampInfosimplesTimeout(baseEnv.INFOSIMPLES_TIMEOUT_SECONDS, 90),
        };
      }
      return {
        id: 'infosimples',
        configured: false,
        source: 'nao_configurada',
        hasVaultOverride: false,
        hasEnvFallback: false,
        maskedFields: {},
        timeoutSeconds: clampInfosimplesTimeout(baseEnv.INFOSIMPLES_TIMEOUT_SECONDS, 90),
      };
    }

    const envKey = (baseEnv.SERPRO_CONSUMER_KEY || '').trim();
    const envSecret = (baseEnv.SERPRO_CONSUMER_SECRET || '').trim();
    const hasEnvFallback = Boolean(envKey && envSecret);

    if (this.serproEntry) {
      const data = this.decryptPayload<SerproCredentialPayload>(this.serproEntry);
      return {
        id: 'serpro',
        configured: true,
        source: 'cofre_servidor',
        hasVaultOverride: true,
        hasEnvFallback,
        updatedAtIso: this.serproEntry.updatedAtIso,
        updatedBy: this.serproEntry.updatedBy,
        maskedFields: {
          SERPRO_CONSUMER_KEY: maskSecretHint(data.consumerKey),
          SERPRO_CONSUMER_SECRET: maskSecretHint(data.consumerSecret),
        },
      };
    }

    if (hasEnvFallback) {
      return {
        id: 'serpro',
        configured: true,
        source: 'variavel_ambiente',
        hasVaultOverride: false,
        hasEnvFallback: true,
        maskedFields: {
          SERPRO_CONSUMER_KEY: maskSecretHint(envKey),
          SERPRO_CONSUMER_SECRET: maskSecretHint(envSecret),
        },
      };
    }

    return {
      id: 'serpro',
      configured: false,
      source: 'nao_configurada',
      hasVaultOverride: false,
      hasEnvFallback: false,
      maskedFields: {},
    };
  }

  getPublicSnapshot(baseEnv: Record<string, string | undefined>): VaultPublicSnapshot {
    return {
      encryptionAlgorithm: 'AES-256-GCM',
      persistentKeyConfigured: this.persistentKeyConfigured,
      providers: {
        serpro: this.getProviderPublicState('serpro', baseEnv),
        infosimples: this.getProviderPublicState('infosimples', baseEnv),
      },
    };
  }
}

export const sharedApiCredentialsVault = new ApiCredentialsVault();
