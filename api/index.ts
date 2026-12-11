import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../src/server/createApiApp.js';
import { normalizeVercelApiUrl } from '../src/server/runtimePaths.js';

let cachedApiApp: ReturnType<typeof createApiApp> | null = null;

function getApiApp(): ReturnType<typeof createApiApp> {
  if (!cachedApiApp) {
    cachedApiApp = createApiApp();
  }
  return cachedApiApp;
}

/**
 * Canonical Vercel Node.js Serverless Function entrypoint for all `/api/*` routes.
 * Paired with the `/api/(.*) -> /api/index?__apex_api_path=$1` rewrite in `vercel.json`
 * so multi-segment routes such as `/api/auth/first-access/send-code` always resolve
 * cleanly on Vite + Vercel deployments without HTTP 404 or ESM boot errors.
 */
export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    req.url = normalizeVercelApiUrl(req.url);
    const apiApp = getApiApp();
    return apiApp(
      req as Parameters<typeof apiApp>[0],
      res as Parameters<typeof apiApp>[1],
    );
  } catch (err) {
    console.error('[APEX API Serverless] Unexpected invocation error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          error: 'Erro interno temporário no serviço da API. Tente novamente em instantes.',
        }),
      );
    }
    return undefined;
  }
}
