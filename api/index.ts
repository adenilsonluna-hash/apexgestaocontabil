import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../src/server/createApiApp.ts';
import { normalizeVercelApiUrl } from '../src/server/runtimePaths.ts';

const apiApp = createApiApp();

/**
 * Canonical Vercel Node.js Serverless Function entrypoint for all `/api/*` routes.
 * Paired with the `/api/(.*) -> /api/index?__apex_api_path=$1` rewrite in `vercel.json`
 * so multi-segment routes such as `/api/auth/first-access/send-code` always resolve
 * cleanly on Vite + Vercel deployments without HTTP 404 errors.
 */
export default function handler(req: IncomingMessage, res: ServerResponse) {
  req.url = normalizeVercelApiUrl(req.url);
  return apiApp(
    req as Parameters<typeof apiApp>[0],
    res as Parameters<typeof apiApp>[1],
  );
}
