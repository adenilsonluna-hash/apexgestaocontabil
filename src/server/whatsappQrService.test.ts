import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_WHATSAPP_ACCOUNT_ID,
  resolveSessionPaths,
  sanitizeWhatsappAccountId,
  validateEvolutionBaseUrl,
} from './whatsappQrService';

test('sanitizeWhatsappAccountId defaults empty input and strips path traversal / invalid characters', () => {
  assert.equal(sanitizeWhatsappAccountId(undefined), DEFAULT_WHATSAPP_ACCOUNT_ID);
  assert.equal(sanitizeWhatsappAccountId(''), DEFAULT_WHATSAPP_ACCOUNT_ID);
  assert.equal(sanitizeWhatsappAccountId('   '), DEFAULT_WHATSAPP_ACCOUNT_ID);
  assert.equal(sanitizeWhatsappAccountId('wa-line-fiscal_01'), 'wa-line-fiscal_01');

  const traversed = sanitizeWhatsappAccountId('../../etc/passwd');
  assert.equal(traversed.includes('..'), false);
  assert.equal(traversed.includes('/'), false);
  assert.equal(traversed.includes('\\'), false);
});

test('resolveSessionPaths keeps default at legacy .data/whatsapp-auth and isolates extra accounts inside .data/whatsapp-sessions', () => {
  const defaultPaths = resolveSessionPaths('default');
  assert.equal(defaultPaths.accountId, 'default');
  assert.ok(defaultPaths.authDir.endsWith(path.join('.data', 'whatsapp-auth')));

  const secondPaths = resolveSessionPaths('wa-line-comercial');
  assert.equal(secondPaths.accountId, 'wa-line-comercial');
  assert.ok(
    secondPaths.authDir.endsWith(
      path.join('.data', 'whatsapp-sessions', 'wa-line-comercial', 'auth'),
    ),
  );

  // Traversal attempt must stay strictly inside .data/whatsapp-sessions
  const confined = resolveSessionPaths('../../../tmp/evil');
  const sessionsRoot = path.resolve(process.cwd(), '.data', 'whatsapp-sessions');
  assert.ok(confined.authDir.startsWith(sessionsRoot + path.sep));
  assert.ok(confined.contactsFile.startsWith(sessionsRoot + path.sep));
});

test('validateEvolutionBaseUrl permits public HTTP(S) URLs and blocks loopback/private/metadata hosts', () => {
  assert.equal(
    validateEvolutionBaseUrl('https://evolution.minhaempresa.com.br///'),
    'https://evolution.minhaempresa.com.br',
  );

  const blockedUrls = [
    'http://localhost:8080',
    'http://127.0.0.1:8080',
    'http://169.254.169.254/latest/meta-data',
    'http://192.168.1.50:8080',
    'http://10.0.0.5:8080',
    'http://172.16.0.10:8080',
    'http://[::1]:8080',
    'file:///etc/passwd',
    'ftp://evolution.example.com',
  ];

  for (const url of blockedUrls) {
    assert.throws(
      () => validateEvolutionBaseUrl(url),
      /URL|permitido|http/i,
      `Expected URL to be rejected: ${url}`,
    );
  }
});
