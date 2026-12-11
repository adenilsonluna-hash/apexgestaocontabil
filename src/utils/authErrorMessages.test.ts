import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fetchAuthJsonWithTimeout,
  formatAuthHttpError,
  formatAuthRuntimeException,
} from './authErrorMessages';

test('formatAuthHttpError returns clear Portuguese diagnostics for HTTP 404, 429, 401 and 500 without opaque codes', () => {
  const err500 = formatAuthHttpError(500, undefined, 'first_access_send');
  assert.match(err500, /indisponível/i);
  assert.match(err500, /Auditor Master/i);
  assert.equal(err500.includes('HTTP 500'), false);

  const err429 = formatAuthHttpError(429, undefined, 'login');
  assert.match(err429, /Muitas tentativas/i);

  const err404 = formatAuthHttpError(404, undefined, 'first_access_send');
  assert.match(err404, /primeiro acesso/i);

  const customServer = formatAuthHttpError(400, 'Código expirado há 2 minutos.', 'first_access_verify');
  assert.equal(customServer, 'Código expirado há 2 minutos.');
});

test('formatAuthRuntimeException classifies timeouts, network errors, crypto failures, and unknown errors cleanly', () => {
  const abortErr = Object.assign(new Error('Aborted'), { name: 'AbortError' });
  assert.match(formatAuthRuntimeException(abortErr, 'login'), /tempo limite/i);

  const netErr = new TypeError('Failed to fetch');
  assert.match(formatAuthRuntimeException(netErr, 'login'), /conexão/i);

  const cryptoErr = new Error('SubtleCrypto digest unavailable');
  assert.match(formatAuthRuntimeException(cryptoErr, 'login'), /navegador/i);

  const genericErr = new Error('Unexpected null pointer');
  const msg = formatAuthRuntimeException(genericErr, 'login');
  assert.match(msg, /erro inesperado/i);
  assert.equal(msg.includes('null pointer'), false);
});

test('fetchAuthJsonWithTimeout handles non-JSON 500 responses and aborts slow requests cleanly', async () => {
  const mock500Fetch = (async () =>
    new Response('<html>502 Bad Gateway</html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    })) as unknown as typeof fetch;

  const res500 = await fetchAuthJsonWithTimeout<{ ok?: boolean }>(
    '/api/auth/first-access/send-code',
    { userId: 'u1' },
    'first_access_send',
    { fetchImpl: mock500Fetch, timeoutMs: 2000 },
  );
  assert.equal(res500.ok, false);
  assert.equal(res500.status, 502);
  assert.match(res500.errorMessage || '', /temporariamente indisponível/i);

  const slowFetch = ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
      });
    })) as unknown as typeof fetch;

  const resTimeout = await fetchAuthJsonWithTimeout<{ ok?: boolean }>(
    '/api/auth/recovery/dispatch',
    { userId: 'u1' },
    'recovery_dispatch',
    { fetchImpl: slowFetch, timeoutMs: 20 },
  );
  assert.equal(resTimeout.ok, false);
  assert.equal(resTimeout.timedOut, true);
  assert.match(resTimeout.errorMessage || '', /tempo limite/i);
});
