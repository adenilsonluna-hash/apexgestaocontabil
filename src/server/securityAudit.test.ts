import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { isBlockedInternalHostname, isSafeExternalUrl } from './urlSafety.ts';
import { createApiApp } from './createApiApp.ts';

test('urlSafety blocks loopback, RFC1918, CGNAT, metadata, IPv6-mapped IPv4, and credentialed URLs', () => {
  const blockedUrls = [
    'https://localhost/api',
    'https://127.0.0.1/api',
    'https://[::1]/api',
    'https://[::ffff:127.0.0.1]/api',
    'https://[::ffff:169.254.169.254]/latest/meta-data/',
    'https://[::ffff:7f00:1]/admin',
    'https://169.254.169.254/latest/meta-data/',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://10.0.0.5/internal',
    'https://172.16.0.1/internal',
    'https://192.168.1.1/router',
    'https://100.64.0.1/cgnat',
    'https://0.0.0.0/',
    'https://[fc00::1]/ula',
    'https://[fe80::1]/link-local',
    'https://user:secret@brasilapi.com.br/api',
    'http://brasilapi.com.br/api',
    'javascript:alert(1)',
    'file:///etc/passwd',
  ];

  for (const url of blockedUrls) {
    assert.equal(isSafeExternalUrl(url, { allowHttp: false }), false, `Expected blocked: ${url}`);
  }

  assert.equal(isSafeExternalUrl('https://brasilapi.com.br/api/cnpj/v1/00000000000191'), true);
  assert.equal(isSafeExternalUrl('http://evolution.example.com', { allowHttp: true }), true);
  assert.equal(isSafeExternalUrl('http://127.0.0.1:8080', { allowHttp: true }), false);
  assert.equal(isBlockedInternalHostname('metadata.google.internal'), true);
  assert.equal(isBlockedInternalHostname('api.infosimples.com'), false);
});

test('Express API enforces security headers, CSRF checks, governance roles, and auth guards', async () => {
  const app = createApiApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Security headers on /api/health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');

    // 2. Cross-origin POST without X-Requested-With blocked on certidoes routes
    const csrfConsultar = await fetch(`${baseUrl}/api/certidoes/consultar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
      body: JSON.stringify({ searchKind: 'cnpj', documentValue: '11222333000181' }),
    });
    assert.equal(csrfConsultar.status, 403);

    const csrfTestar = await fetch(`${baseUrl}/api/certidoes/testar-integracoes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
      body: JSON.stringify({}),
    });
    assert.equal(csrfTestar.status, 403);

    const csrfEmitir = await fetch(`${baseUrl}/api/certidoes/emitir-oficial`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
      body: JSON.stringify({ searchKind: 'cnpj', documentValue: '11222333000181' }),
    });
    assert.equal(csrfEmitir.status, 403);

    // 3. Non-admin role rejected on PUT /api/governance/permissions/:clientId
    const govCliente = await fetch(`${baseUrl}/api/governance/permissions/cli-test`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'apex-ui',
      },
      body: JSON.stringify({
        actorRole: 'cliente',
        portalEnabled: true,
        granular: {},
      }),
    });
    assert.equal(govCliente.status, 403);

    const govMissingRole = await fetch(`${baseUrl}/api/governance/permissions/cli-test`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'apex-ui',
      },
      body: JSON.stringify({
        portalEnabled: true,
        granular: {},
      }),
    });
    assert.equal(govMissingRole.status, 403);

    // 4. Unauthenticated requests rejected on /api/companies
    const unauthCompanies = await fetch(`${baseUrl}/api/companies`);
    assert.equal(unauthCompanies.status, 401);

    const unauthPostCompany = await fetch(`${baseUrl}/api/companies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ razaoSocial: 'Teste Ltda' }),
    });
    assert.equal(unauthPostCompany.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
