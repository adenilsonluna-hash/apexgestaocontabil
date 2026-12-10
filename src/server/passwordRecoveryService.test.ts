import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApiApp } from './createApiApp.ts';
import {
  createRecoveryChallengeToken,
  verifyRecoveryChallengeToken,
} from './passwordRecoveryService.ts';

describe('passwordRecoveryService cryptographic tokens and Express routes', () => {
  it('validates correct 6-digit code once and rejects replay, tampering, wrong channel, and expiry', () => {
    const secret = 'unit-test-recovery-secret-32-bytes-minimum';
    const now = 1_760_000_000_000;
    const challenge = createRecoveryChallengeToken({
      userId: 'u-1',
      channel: 'email',
      destinationNormalized: 'maria@apex.com.br',
      secret,
      nowMs: now,
      ttlMs: 60_000,
    });

    assert.match(challenge.code, /^\d{6}$/);

    // Wrong destination rejected
    const wrongDest = verifyRecoveryChallengeToken({
      token: challenge.token,
      code: challenge.code,
      userId: 'u-1',
      channel: 'email',
      destinationNormalized: 'outro@apex.com.br',
      secret,
      nowMs: now + 1000,
    });
    assert.equal(wrongDest.ok, false);

    // Tampered token rejected
    const tampered = verifyRecoveryChallengeToken({
      token: `${challenge.token.slice(0, -4)}ffff`,
      code: challenge.code,
      userId: 'u-1',
      channel: 'email',
      destinationNormalized: 'maria@apex.com.br',
      secret,
      nowMs: now + 1000,
    });
    assert.equal(tampered.ok, false);

    // Expired token rejected
    const expired = verifyRecoveryChallengeToken({
      token: challenge.token,
      code: challenge.code,
      userId: 'u-1',
      channel: 'email',
      destinationNormalized: 'maria@apex.com.br',
      secret,
      nowMs: now + 61_000,
    });
    assert.equal(expired.ok, false);

    // Valid code accepted once
    const valid = verifyRecoveryChallengeToken({
      token: challenge.token,
      code: challenge.code,
      userId: 'u-1',
      channel: 'email',
      destinationNormalized: 'maria@apex.com.br',
      secret,
      nowMs: now + 5000,
    });
    assert.equal(valid.ok, true);

    // Replay with the same token rejected
    const replay = verifyRecoveryChallengeToken({
      token: challenge.token,
      code: challenge.code,
      userId: 'u-1',
      channel: 'email',
      destinationNormalized: 'maria@apex.com.br',
      secret,
      nowMs: now + 6000,
    });
    assert.equal(replay.ok, false);
  });

  it('locks challenge token after 5 wrong code attempts', () => {
    const secret = 'unit-test-recovery-secret-attempts-check';
    const now = 1_760_000_000_000;
    const challenge = createRecoveryChallengeToken({
      userId: 'u-2',
      channel: 'phone',
      destinationNormalized: '68999881234',
      secret,
      nowMs: now,
    });
    const wrongCode = challenge.code === '000000' ? '111111' : '000000';

    for (let i = 0; i < 5; i += 1) {
      const res = verifyRecoveryChallengeToken({
        token: challenge.token,
        code: wrongCode,
        userId: 'u-2',
        channel: 'phone',
        destinationNormalized: '68999881234',
        secret,
        nowMs: now + 1000 + i,
      });
      assert.equal(res.ok, false);
    }

    // Even the real code is now blocked with HTTP 429
    const locked = verifyRecoveryChallengeToken({
      token: challenge.token,
      code: challenge.code,
      userId: 'u-2',
      channel: 'phone',
      destinationNormalized: '68999881234',
      secret,
      nowMs: now + 2000,
    });
    assert.equal(locked.ok, false);
    if (!locked.ok) assert.equal(locked.statusCode, 429);
  });

  it('enforces CSRF and never leaks recovery codes on /api/auth/recovery/dispatch', async () => {
    const app = createApiApp();
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Cross-origin request without X-Requested-With is blocked (403)
      const csrfRes = await fetch(`${baseUrl}/api/auth/recovery/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example.com',
        },
        body: JSON.stringify({
          channel: 'email',
          userId: 'u-1',
          destination: 'maria@apex.com.br',
        }),
      });
      assert.equal(csrfRes.status, 403);

      // Valid same-origin dispatch without RESEND_API_KEY returns delivered:false and never leaks code
      const res = await fetch(`${baseUrl}/api/auth/recovery/dispatch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          channel: 'email',
          userId: 'u-1',
          userName: 'Maria',
          destination: 'maria@apex.com.br',
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as Record<string, unknown>;
      assert.equal(body.ok, true);
      assert.equal('code' in body, false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
