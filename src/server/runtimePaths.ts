import os from 'node:os';
import path from 'node:path';

/**
 * Detects whether the Node.js process is executing inside a serverless runtime
 * (Vercel Functions, AWS Lambda) where the project root filesystem is read-only.
 */
export function isServerlessRuntime(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const vercelFlag = String(env.VERCEL || '').trim().toLowerCase();
  if (vercelFlag === '1' || vercelFlag === 'true') return true;
  if (String(env.VERCEL_ENV || '').trim()) return true;
  if (String(env.AWS_LAMBDA_FUNCTION_NAME || '').trim()) return true;
  return false;
}

/**
 * Resolves a writable directory for server-side runtime caches and local stores.
 * - Explicit override via APEX_DATA_DIR when set
 * - Writable /tmp/apex-data inside serverless runtimes (Vercel / Lambda)
 * - Existing `<cwd>/.data` on local dev / container / VPS hosts
 */
export function resolveServerDataDir(
  env: Record<string, string | undefined> = process.env,
  cwd: string = process.cwd(),
): string {
  const explicit = String(env.APEX_DATA_DIR || '').trim();
  const looksLikeApiKey = /^AIza[0-9A-Za-z_-]{20,}$/.test(explicit);
  if (explicit && !looksLikeApiKey) {
    return path.resolve(explicit);
  }
  if (isServerlessRuntime(env)) {
    return path.join(os.tmpdir(), 'apex-data');
  }
  return path.resolve(cwd, '.data');
}

/**
 * Resolves the configured HTTP Cron authorization secret.
 * Supports both INTELLIGENCE_CRON_SECRET (custom / Cloud Scheduler)
 * and CRON_SECRET (native Vercel Cron Authorization: Bearer <CRON_SECRET>).
 */
export function resolveConfiguredCronSecret(
  env: Record<string, string | undefined> = process.env,
): string {
  const primary = String(env.INTELLIGENCE_CRON_SECRET || '').trim();
  if (primary) return primary;
  return String(env.CRON_SECRET || '').trim();
}

/**
 * Normalizes incoming request URLs inside Vercel `/api/index` (and legacy catch-all)
 * serverless functions so Express routes mounted under `/api/*` always match —
 * whether Vercel preserves the original `/api/...` URL or rewrites it to
 * `/api/index?__apex_api_path=<subpath>`.
 */
export function normalizeVercelApiUrl(rawUrl?: string | null): string {
  const value = String(rawUrl || '').trim();
  if (!value || value === '/') return '/api';

  const qIdx = value.indexOf('?');
  const rawPathname = qIdx >= 0 ? value.slice(0, qIdx) : value;
  const rawQuery = qIdx >= 0 ? value.slice(qIdx + 1) : '';
  const params = new URLSearchParams(rawQuery);
  const rewrittenSubpath = params.get('__apex_api_path');

  if (rewrittenSubpath !== null) {
    params.delete('__apex_api_path');
    const cleanSubpath = rewrittenSubpath
      .replace(/^\/+/, '')
      .split('/')
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .join('/');
    const basePath = cleanSubpath ? `/api/${cleanSubpath}` : '/api';
    const remainingQuery = params.toString();
    return remainingQuery ? `${basePath}?${remainingQuery}` : basePath;
  }

  const normalizedPath =
    rawPathname === '/api/index' || rawPathname === '/index'
      ? '/api'
      : rawPathname.startsWith('/api/') || rawPathname === '/api'
        ? rawPathname
        : rawPathname.startsWith('/')
          ? `/api${rawPathname}`
          : `/api/${rawPathname}`;

  return rawQuery ? `${normalizedPath}?${rawQuery}` : normalizedPath;
}

export interface ResolvedDatabasePoolConfig {
  connectionString?: string;
  host?: string;
  port?: number;
  user?: string;
  password?: string;
  database?: string;
  ssl?: { rejectUnauthorized: boolean };
  max: number;
  idleTimeoutMillis: number;
  connectionTimeoutMillis: number;
}

/**
 * Resolves PostgreSQL connection pool parameters for both Cloud SQL (`SQL_*`)
 * and standard serverless/managed Postgres URLs (`DATABASE_URL` / `POSTGRES_URL`)
 * commonly configured on Vercel (Neon, Supabase, Vercel Postgres, Cloud SQL).
 */
export function resolveDatabasePoolConfig(
  env: Record<string, string | undefined> = process.env,
): ResolvedDatabasePoolConfig {
  const serverless = isServerlessRuntime(env);
  const connectionString = String(
    env.DATABASE_URL || env.POSTGRES_URL || env.POSTGRES_PRISMA_URL || '',
  ).trim();

  const rawSsl = String(env.SQL_SSL || env.PGSSLMODE || '').trim().toLowerCase();
  const wantsSsl =
    rawSsl === 'true' ||
    rawSsl === '1' ||
    rawSsl === 'require' ||
    rawSsl === 'verify-full' ||
    (Boolean(connectionString) &&
      /[?&]sslmode=(require|verify-ca|verify-full)/i.test(connectionString));

  const ssl = wantsSsl
    ? {
        rejectUnauthorized: rawSsl === 'verify-full',
      }
    : undefined;

  const base = {
    max: serverless ? 3 : 10,
    idleTimeoutMillis: serverless ? 10000 : 30000,
    connectionTimeoutMillis: 15000,
    ...(ssl ? { ssl } : {}),
  };

  if (connectionString) {
    return {
      connectionString,
      ...base,
    };
  }

  const parsedPort = Number(env.SQL_PORT);
  return {
    host: env.SQL_HOST,
    ...(Number.isFinite(parsedPort) && parsedPort > 0 ? { port: parsedPort } : {}),
    user: env.SQL_USER,
    password: env.SQL_PASSWORD,
    database: env.SQL_DB_NAME,
    ...base,
  };
}
