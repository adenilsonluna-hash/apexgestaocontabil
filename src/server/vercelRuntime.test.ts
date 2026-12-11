import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {
  isServerlessRuntime,
  normalizeVercelApiUrl,
  resolveConfiguredCronSecret,
  resolveDatabasePoolConfig,
  resolveServerDataDir,
} from './runtimePaths.ts';
import handler from '../../api/index.ts';

test('isServerlessRuntime detects Vercel and AWS Lambda environments accurately', () => {
  assert.equal(isServerlessRuntime({}), false);
  assert.equal(isServerlessRuntime({ VERCEL: '1' }), true);
  assert.equal(isServerlessRuntime({ VERCEL: 'true' }), true);
  assert.equal(isServerlessRuntime({ VERCEL_ENV: 'production' }), true);
  assert.equal(isServerlessRuntime({ AWS_LAMBDA_FUNCTION_NAME: 'fn' }), true);
});

test('resolveServerDataDir uses .data locally, os.tmpdir()/apex-data on Vercel, and respects APEX_DATA_DIR', () => {
  const localDir = resolveServerDataDir({}, '/workspace/app');
  assert.equal(localDir, path.resolve('/workspace/app', '.data'));

  const vercelDir = resolveServerDataDir({ VERCEL: '1' }, '/var/task');
  assert.equal(vercelDir, path.join(os.tmpdir(), 'apex-data'));

  const customDir = resolveServerDataDir({ VERCEL: '1', APEX_DATA_DIR: '/tmp/custom-apex' }, '/var/task');
  assert.equal(customDir, path.resolve('/tmp/custom-apex'));

  const accidentalKeyDir = resolveServerDataDir(
    { APEX_DATA_DIR: 'AIzaSyTestKeyValue12345678901234567890' },
    '/workspace/app',
  );
  assert.equal(accidentalKeyDir, path.resolve('/workspace/app', '.data'));
});

test('resolveConfiguredCronSecret supports INTELLIGENCE_CRON_SECRET and Vercel CRON_SECRET', () => {
  assert.equal(resolveConfiguredCronSecret({}), '');
  assert.equal(resolveConfiguredCronSecret({ CRON_SECRET: 'vercel-secret' }), 'vercel-secret');
  assert.equal(
    resolveConfiguredCronSecret({
      INTELLIGENCE_CRON_SECRET: 'custom-secret',
      CRON_SECRET: 'vercel-secret',
    }),
    'custom-secret',
  );
});

test('normalizeVercelApiUrl preserves /api/* paths, reconstructs __apex_api_path rewrites, and blocks traversal', () => {
  assert.equal(normalizeVercelApiUrl('/api/health'), '/api/health');
  assert.equal(normalizeVercelApiUrl('/api/rfb/cnpj/12345678000190?x=1'), '/api/rfb/cnpj/12345678000190?x=1');
  assert.equal(
    normalizeVercelApiUrl('/api/index?__apex_api_path=auth/first-access/send-code'),
    '/api/auth/first-access/send-code',
  );
  assert.equal(
    normalizeVercelApiUrl('/api/index?__apex_api_path=rfb/cnpj/12345678000190&x=1&y=2'),
    '/api/rfb/cnpj/12345678000190?x=1&y=2',
  );
  assert.equal(
    normalizeVercelApiUrl('/api/index?__apex_api_path=../../etc/passwd'),
    '/api/etc/passwd',
  );
  assert.equal(normalizeVercelApiUrl('/health'), '/api/health');
  assert.equal(normalizeVercelApiUrl('certificates/a1'), '/api/certificates/a1');
  assert.equal(normalizeVercelApiUrl('/api/index'), '/api');
  assert.equal(normalizeVercelApiUrl('/'), '/api');
});

test('resolveDatabasePoolConfig supports DATABASE_URL with SSL and falls back to SQL_* fields', () => {
  const urlCfg = resolveDatabasePoolConfig({
    VERCEL: '1',
    DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/apex?sslmode=require',
  });
  assert.equal(urlCfg.connectionString, 'postgresql://user:pass@db.example.com:5432/apex?sslmode=require');
  assert.equal(urlCfg.max, 3);
  assert.deepEqual(urlCfg.ssl, { rejectUnauthorized: false });

  const sqlCfg = resolveDatabasePoolConfig({
    SQL_HOST: '10.0.0.5',
    SQL_PORT: '5433',
    SQL_USER: 'apex',
    SQL_PASSWORD: 'pwd',
    SQL_DB_NAME: 'apex_db',
  });
  assert.equal(sqlCfg.host, '10.0.0.5');
  assert.equal(sqlCfg.port, 5433);
  assert.equal(sqlCfg.user, 'apex');
  assert.equal(sqlCfg.database, 'apex_db');
  assert.equal(sqlCfg.max, 10);
  assert.equal(sqlCfg.ssl, undefined);
});

test('Vercel serverless handler serves Express routes directly and via /api/index?__apex_api_path rewrite without HTTP 404', async () => {
  const server = http.createServer((req, res) => {
    handler(req, res);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { ok: boolean; service: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.service, 'apex-cloudsql-api');

    const metaRes = await fetch(`${baseUrl}/api/signature/client-meta`);
    assert.equal(metaRes.status, 200);
    const metaJson = (await metaRes.json()) as { ok: boolean; ip: string; serverTimestampIso: string };
    assert.equal(metaJson.ok, true);
    assert.ok(metaJson.ip.length > 0);
    assert.ok(metaJson.serverTimestampIso.includes('T'));

    // Multi-segment first-access verification endpoint via Vercel rewrite must return 200 (never 404)
    const rewrittenSendRes = await fetch(
      `${baseUrl}/api/index?__apex_api_path=auth/first-access/send-code`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          userId: 'u-vercel-test',
          userName: 'Cliente Vercel',
          channel: 'email',
          destination: 'cliente@empresa.com.br',
        }),
      },
    );
    assert.equal(rewrittenSendRes.status, 200);
    const sendJson = (await rewrittenSendRes.json()) as { ok: boolean; maskedDestination: string };
    assert.equal(sendJson.ok, true);
    assert.ok(sendJson.maskedDestination.includes('@empresa.com.br'));

    // Verification status endpoint via Vercel rewrite returns safe status JSON
    const statusRes = await fetch(`${baseUrl}/api/index?__apex_api_path=auth/verification/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { ok: boolean; apiOnline: boolean };
    assert.equal(statusJson.ok, true);
    assert.equal(statusJson.apiOnline, true);

    // Test dispatch enforces CSRF (403 without header) and succeeds with X-Requested-With: apex-ui
    const csrfBlocked = await fetch(`${baseUrl}/api/auth/verification/test-dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'email', destination: 'admin@apex.com.br' }),
    });
    assert.equal(csrfBlocked.status, 403);

    const testOk = await fetch(`${baseUrl}/api/auth/verification/test-dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'apex-ui',
      },
      body: JSON.stringify({ channel: 'email', destination: 'admin@apex.com.br' }),
    });
    assert.equal(testOk.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
