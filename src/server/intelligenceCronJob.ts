import crypto from 'node:crypto';
import cron, { type ScheduledTask } from 'node-cron';
import { resolveConfiguredCronSecret } from './runtimePaths.js';
import {
  computeNextTwoHourCronIso,
  type IntelligenceSyncSummary,
} from './intelligenceClassifier.js';
import { queryIntelligenceItems } from '../db/intelligence.js';

export const INTELLIGENCE_CRON_EXPRESSION = '0 */2 * * *';
export const INTELLIGENCE_CRON_TIMEZONE = 'America/Sao_Paulo';
export const INTELLIGENCE_CRON_ENDPOINT_PATH = '/api/intelligence/cron/trigger';
export const INTELLIGENCE_STALE_MS = 2 * 60 * 60 * 1000;

export type IntelligenceSyncRunner = (
  trigger: 'cron' | 'manual' | 'startup',
) => Promise<IntelligenceSyncSummary>;

export type CronHttpFetch = typeof fetch;

export interface IntelligenceCronStatusSnapshot {
  active: boolean;
  cronExpression: string;
  timezone: string;
  intervalHours: number;
  endpointPath: string;
  cronSecretConfigured: boolean;
  nextScheduledRunIso: string;
  youtubeApiConfigured: boolean;
  syncInProgress: boolean;
  totalCompletedRuns: number;
  startedAtIso: string | null;
  lastDispatchedAtIso: string | null;
  lastDispatchStatus: number | null;
  lastRun: IntelligenceSyncSummary | null;
}

/**
 * Constant-time secret verification for external/internal scheduler triggers.
 */
export function verifyCronSecret(
  providedSecret: string | undefined | null,
  expectedSecret: string | undefined | null,
): boolean {
  const expected = typeof expectedSecret === 'string' ? expectedSecret.trim() : '';
  const provided = typeof providedSecret === 'string' ? providedSecret.trim() : '';
  if (!expected || !provided) return false;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Extracts cron bearer/header credentials from Express/Node HTTP headers.
 * Supports Authorization: Bearer <token> (Vercel Cron / Cloud Scheduler) and X-Cron-Secret.
 */
export function extractCronTokenFromHeaders(
  headers: Record<string, string | string[] | undefined>,
): string {
  const rawAuth = headers.authorization ?? headers.Authorization;
  const authStr = Array.isArray(rawAuth) ? rawAuth[0] || '' : rawAuth || '';
  if (authStr.toLowerCase().startsWith('bearer ')) {
    const token = authStr.slice(7).trim();
    if (token) return token;
  }

  const rawCustom = headers['x-cron-secret'] ?? headers['X-Cron-Secret'];
  const customStr = Array.isArray(rawCustom) ? rawCustom[0] || '' : rawCustom || '';
  return customStr.trim();
}

/**
 * Strictly checks raw TCP socket remote address (never trusts spoofable X-Forwarded-For).
 */
export function isLoopbackSocketAddress(remoteAddress?: string | null): boolean {
  if (!remoteAddress) return false;
  const addr = remoteAddress.trim().toLowerCase();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export interface CronAuthorizationResult {
  authorized: boolean;
  statusCode: 200 | 401 | 503;
  source?: 'configured_secret' | 'internal_loopback';
  error?: string;
}

/**
 * Authorizes an incoming request to /api/intelligence/cron/trigger:
 *  - When INTELLIGENCE_CRON_SECRET is set: requires exact constant-time match.
 *  - When INTELLIGENCE_CRON_SECRET is unset: rejects all external callers fail-closed
 *    (401 if a wrong secret is sent, 503 if unauthenticated) and allows ONLY the
 *    process-private ephemeral loopback token sent by our own internal 2-hour job.
 */
export function authorizeCronTriggerRequest(params: {
  providedToken: string;
  configuredSecret: string;
  internalRuntimeSecret?: string;
  remoteAddress?: string | null;
}): CronAuthorizationResult {
  const configured = params.configuredSecret.trim();
  const provided = params.providedToken.trim();

  if (configured) {
    if (verifyCronSecret(provided, configured)) {
      return { authorized: true, statusCode: 200, source: 'configured_secret' };
    }
    return {
      authorized: false,
      statusCode: 401,
      error: 'Acesso negado: INTELLIGENCE_CRON_SECRET ausente ou inválido.',
    };
  }

  if (
    params.internalRuntimeSecret &&
    isLoopbackSocketAddress(params.remoteAddress) &&
    verifyCronSecret(provided, params.internalRuntimeSecret)
  ) {
    return { authorized: true, statusCode: 200, source: 'internal_loopback' };
  }

  if (provided) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Credencial de execução agendada inválida.',
    };
  }

  return {
    authorized: false,
    statusCode: 503,
    error: 'Gatilho externo não habilitado (configure INTELLIGENCE_CRON_SECRET no servidor).',
  };
}

/**
 * Self-contained 2-hour Cron Job controller with:
 *  - node-cron schedule ("0 *\/2 * * *", America/Sao_Paulo)
 *  - Internal loopback HTTP dispatcher invoking POST http://127.0.0.1:<port>/api/intelligence/cron/trigger
 *  - Concurrency lock (mutex) preventing overlapping executions
 */
export class IntelligenceCronScheduler {
  private task: ScheduledTask | null = null;
  private activePromise: Promise<IntelligenceSyncSummary> | null = null;
  private startedAtIso: string | null = null;
  private lastDispatchedAtIso: string | null = null;
  private lastDispatchStatus: number | null = null;
  private totalCompletedRuns = 0;
  private lastRun: IntelligenceSyncSummary | null = null;
  private listenPort: number | null = null;
  private readonly internalRuntimeSecret: string;
  private readonly runner: IntelligenceSyncRunner;
  private readonly fetchImpl: CronHttpFetch;

  constructor(runner: IntelligenceSyncRunner, fetchImpl: CronHttpFetch = fetch) {
    this.runner = runner;
    this.fetchImpl = fetchImpl;
    this.internalRuntimeSecret = crypto.randomBytes(32).toString('hex');
  }

  /**
   * Returns the process-private runtime secret used solely for loopback self-invocation
   * when INTELLIGENCE_CRON_SECRET is not set in process.env. Never expose in HTTP responses.
   */
  getInternalRuntimeSecret(): string {
    return this.internalRuntimeSecret;
  }

  /**
   * Executes a single curation run with in-flight coalescing so concurrent calls
   * await the same execution instead of duplicating network/database work.
   */
  async executeOnce(
    trigger: 'cron' | 'manual' | 'startup' = 'cron',
  ): Promise<IntelligenceSyncSummary> {
    if (this.activePromise) {
      return this.activePromise;
    }

    this.activePromise = (async () => {
      try {
        const result = await this.runner(trigger);
        this.lastRun = result;
        this.totalCompletedRuns += 1;
        return result;
      } finally {
        this.activePromise = null;
      }
    })();

    return this.activePromise;
  }

  /**
   * Invokes the secured loopback HTTP endpoint POST http://127.0.0.1:<port>/api/intelligence/cron/trigger
   * carrying Authorization: Bearer <INTELLIGENCE_CRON_SECRET || internalRuntimeSecret>.
   */
  async dispatchTriggerHttp(
    trigger: 'cron' | 'startup' = 'cron',
  ): Promise<{ ok: boolean; status: number }> {
    const port = this.listenPort;
    if (!port || !Number.isInteger(port) || port < 1 || port > 65535) {
      await this.executeOnce(trigger);
      return { ok: true, status: 200 };
    }

    const secret = resolveConfiguredCronSecret(process.env) || this.internalRuntimeSecret;
    const targetUrl = `http://127.0.0.1:${port}${INTELLIGENCE_CRON_ENDPOINT_PATH}`;
    this.lastDispatchedAtIso = new Date().toISOString();

    try {
      const response = await this.fetchImpl(targetUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${secret}`,
          'X-Cron-Trigger': trigger,
        },
        signal: AbortSignal.timeout(30_000),
      });
      this.lastDispatchStatus = response.status;
      return { ok: response.ok, status: response.status };
    } catch {
      this.lastDispatchStatus = 0;
      return { ok: false, status: 0 };
    }
  }

  /**
   * Starts the 2-hour node-cron job ("0 *\/2 * * *", America/Sao_Paulo) idempotently.
   * On each 2-hour tick, invokes /api/intelligence/cron/trigger over authenticated loopback HTTP.
   */
  start(options?: { port?: number; runStartupHydration?: boolean }): boolean {
    if (this.task) {
      return false;
    }

    if (!cron.validate(INTELLIGENCE_CRON_EXPRESSION)) {
      throw new Error(`Expressão cron inválida: ${INTELLIGENCE_CRON_EXPRESSION}`);
    }

    if (typeof options?.port === 'number' && Number.isInteger(options.port)) {
      this.listenPort = options.port;
    }

    this.startedAtIso = new Date().toISOString();
    this.task = cron.schedule(
      INTELLIGENCE_CRON_EXPRESSION,
      () => {
        void this.dispatchTriggerHttp('cron');
      },
      { timezone: INTELLIGENCE_CRON_TIMEZONE },
    );

    if (options?.runStartupHydration !== false) {
      void this.hydrateOnStartupIfStale();
    }

    return true;
  }

  /**
   * Stops and disposes the scheduled node-cron job cleanly (called on SIGTERM/SIGINT).
   */
  stop(): boolean {
    if (!this.task) {
      return false;
    }
    this.task.stop();
    this.task = null;
    this.startedAtIso = null;
    return true;
  }

  private async hydrateOnStartupIfStale(): Promise<void> {
    try {
      const existing = await queryIntelligenceItems({ limit: 1 });
      const lastMs = existing.lastSync?.finishedAtIso
        ? new Date(existing.lastSync.finishedAtIso).getTime()
        : 0;
      if (existing.counts.all === 0 || Date.now() - lastMs > INTELLIGENCE_STALE_MS) {
        await this.dispatchTriggerHttp('startup');
      } else if (existing.lastSync) {
        this.lastRun = existing.lastSync;
      }
    } catch {
      // Non-fatal startup hydration
    }
  }

  getStatus(): IntelligenceCronStatusSnapshot {
    return {
      active: this.task !== null,
      cronExpression: INTELLIGENCE_CRON_EXPRESSION,
      timezone: INTELLIGENCE_CRON_TIMEZONE,
      intervalHours: 2,
      endpointPath: INTELLIGENCE_CRON_ENDPOINT_PATH,
      cronSecretConfigured: Boolean(resolveConfiguredCronSecret(process.env)),
      nextScheduledRunIso: computeNextTwoHourCronIso(),
      youtubeApiConfigured: Boolean((process.env.YOUTUBE_API_KEY || '').trim()),
      syncInProgress: this.activePromise !== null,
      totalCompletedRuns: this.totalCompletedRuns,
      startedAtIso: this.startedAtIso,
      lastDispatchedAtIso: this.lastDispatchedAtIso,
      lastDispatchStatus: this.lastDispatchStatus,
      lastRun: this.lastRun,
    };
  }
}
