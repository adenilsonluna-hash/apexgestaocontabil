import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../src/server/createApiApp.ts';
import { normalizeVercelApiUrl } from '../src/server/runtimePaths.ts';

const apiApp = createApiApp();

/**
 * Vercel Node.js Serverless Function catch-all entrypoint for `/api/*`.
 * Reuses the exact Express API router defined in `src/server/createApiApp.ts`
 * without starting a persistent listener, Vite dev server, or in-process cron worker.
 */
export default function handler(req: IncomingMessage, res: ServerResponse) {
  req.url = normalizeVercelApiUrl(req.url);
  return apiApp(
    req as Parameters<typeof apiApp>[0],
    res as Parameters<typeof apiApp>[1],
  );
}
