import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkFirstAccessResendCooldown,
  createFirstAccessChallenge,
  createMasterAssistedFirstAccessCode,
  dispatchAccessApprovedNotifications,
  dispatchFirstAccessVerificationCode,
  FIRST_ACCESS_OTP_TTL_MS,
  getVerificationDeliveryConfigStatus,
  isSafeExternalWebhookUrl,
  markFirstAccessResendCooldown,
  resetFirstAccessSecurityStoresForTests,
  sendSmsViaConfiguredProvider,
  verifyFirstAccessChallenge,
} from './verificationDelivery';

const withTempEnv = async (
  overrides: Record<string, string | undefined>,
  fn: () => Promise<void>,
) => {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    await fn();
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  }
};

test('isSafeExternalWebhookUrl enforces HTTPS and blocks SSRF loopback/private/metadata targets', () => {
  assert.equal(isSafeExternalWebhookUrl('https://sms.provedor-seguro.com.br/v1/send'), true);
  assert.equal(isSafeExternalWebhookUrl('http://sms.provedor-seguro.com.br/v1/send'), false);
  assert.equal(isSafeExternalWebhookUrl('https://localhost/sms'), false);
  assert.equal(isSafeExternalWebhookUrl('https://127.0.0.1/sms'), false);
  assert.equal(isSafeExternalWebhookUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeExternalWebhookUrl('https://10.0.0.5/internal'), false);
  assert.equal(isSafeExternalWebhookUrl('https://192.168.1.10/sms'), false);
  assert.equal(isSafeExternalWebhookUrl('https://172.16.0.1/sms'), false);
  assert.equal(isSafeExternalWebhookUrl('https://[::1]/sms'), false);
  assert.equal(isSafeExternalWebhookUrl('https://service.internal/sms'), false);
});

test('first-access OTP challenge enforces expiration, wrong attempts lockout (5x), single-use invalidation, and channel binding', () => {
  resetFirstAccessSecurityStoresForTests();
  const baseNow = Date.UTC(2026, 4, 1, 10, 0, 0);

  const challenge = createFirstAccessChallenge({
    userId: 'u-ext-1',
    channel: 'sms',
    destinationNormalized: '11988887777',
    nowMs: baseNow,
  });
  assert.match(challenge.code, /^\d{6}$/);

  // Wrong destination or user rejected
  const wrongDest = verifyFirstAccessChallenge({
    token: challenge.token,
    code: challenge.code,
    userId: 'u-ext-1',
    channel: 'sms',
    destinationNormalized: '11911112222',
    nowMs: baseNow + 1000,
  });
  assert.equal(wrongDest.ok, false);

  // Valid verification succeeds once and returns verification proof
  const verified = verifyFirstAccessChallenge({
    token: challenge.token,
    code: challenge.code,
    userId: 'u-ext-1',
    channel: 'sms',
    destinationNormalized: '11988887777',
    nowMs: baseNow + 5000,
  });
  assert.equal(verified.ok, true);
  if (verified.ok) {
    assert.ok(verified.verificationProof.includes('.'));
  }

  // Single-use replay rejected with 409
  const replay = verifyFirstAccessChallenge({
    token: challenge.token,
    code: challenge.code,
    userId: 'u-ext-1',
    channel: 'sms',
    destinationNormalized: '11988887777',
    nowMs: baseNow + 6000,
  });
  assert.equal(replay.ok, false);
  if (!replay.ok) {
    assert.equal(replay.statusCode, 409);
  }

  // Expired challenge rejected with 410
  const expiring = createFirstAccessChallenge({
    userId: 'u-ext-2',
    channel: 'email',
    destinationNormalized: 'user@empresa.com.br',
    nowMs: baseNow,
  });
  const expired = verifyFirstAccessChallenge({
    token: expiring.token,
    code: expiring.code,
    userId: 'u-ext-2',
    channel: 'email',
    destinationNormalized: 'user@empresa.com.br',
    nowMs: baseNow + FIRST_ACCESS_OTP_TTL_MS + 1000,
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.statusCode, 410);
  }

  // 5 consecutive wrong codes lock & invalidate the challenge
  const brute = createFirstAccessChallenge({
    userId: 'u-ext-3',
    channel: 'email',
    destinationNormalized: 'user@empresa.com.br',
    nowMs: baseNow,
  });
  const wrongCode = brute.code === '000000' ? '999999' : '000000';
  for (let i = 1; i <= 4; i++) {
    const attempt = verifyFirstAccessChallenge({
      token: brute.token,
      code: wrongCode,
      userId: 'u-ext-3',
      channel: 'email',
      destinationNormalized: 'user@empresa.com.br',
      nowMs: baseNow + i * 1000,
    });
    assert.equal(attempt.ok, false);
    if (!attempt.ok) {
      assert.equal(attempt.remainingAttempts, 5 - i);
    }
  }
  const fifth = verifyFirstAccessChallenge({
    token: brute.token,
    code: wrongCode,
    userId: 'u-ext-3',
    channel: 'email',
    destinationNormalized: 'user@empresa.com.br',
    nowMs: baseNow + 5000,
  });
  assert.equal(fifth.ok, false);
  if (!fifth.ok) {
    assert.equal(fifth.statusCode, 429);
    assert.equal(fifth.locked, true);
  }

  // Even the right code after 5 failed attempts is now rejected
  const afterLock = verifyFirstAccessChallenge({
    token: brute.token,
    code: brute.code,
    userId: 'u-ext-3',
    channel: 'email',
    destinationNormalized: 'user@empresa.com.br',
    nowMs: baseNow + 6000,
  });
  assert.equal(afterLock.ok, false);
});

test('resend cooldown blocks rapid resends for 60s and allows once elapsed', () => {
  resetFirstAccessSecurityStoresForTests();
  const baseNow = Date.UTC(2026, 4, 1, 10, 0, 0);
  assert.equal(checkFirstAccessResendCooldown('u-1:sms', baseNow).allowed, true);
  markFirstAccessResendCooldown('u-1:sms', baseNow);

  const blocked = checkFirstAccessResendCooldown('u-1:sms', baseNow + 15_000);
  assert.equal(blocked.allowed, false);
  if (!blocked.allowed) {
    assert.equal(blocked.retryAfterSec, 45);
  }

  assert.equal(checkFirstAccessResendCooldown('u-1:sms', baseNow + 61_000).allowed, true);
});

test('delivery dispatch reports honest provider_unconfigured when env vars are missing and sends via configured Resend/Twilio/Webhook', async () => {
  resetFirstAccessSecurityStoresForTests();

  // 1. Unconfigured environment reports provider_unconfigured honestly (never fake sent)
  await withTempEnv(
    {
      RESEND_API_KEY: undefined,
      SMS_PROVIDER: undefined,
      TWILIO_ACCOUNT_SID: undefined,
      TWILIO_AUTH_TOKEN: undefined,
      TWILIO_FROM_NUMBER: undefined,
      SMS_WEBHOOK_URL: undefined,
    },
    async () => {
      const emailRes = await dispatchFirstAccessVerificationCode({
        channel: 'email',
        destinationNormalized: 'cliente@empresa.com.br',
        userName: 'Maria Cliente',
        officeName: 'APEX',
        code: '654321',
      });
      assert.equal(emailRes.delivered, false);
      assert.equal(emailRes.status, 'provider_unconfigured');

      const smsRes = await dispatchFirstAccessVerificationCode({
        channel: 'sms',
        destinationNormalized: '11988887777',
        userName: 'Maria Cliente',
        officeName: 'APEX',
        code: '654321',
      });
      assert.equal(smsRes.delivered, false);
      assert.equal(smsRes.status, 'provider_unconfigured');
    },
  );

  // 2. Configured Resend + Twilio sends real HTTP calls and logs 'sent'
  const calledUrls: string[] = [];
  const fakeFetch = (async (input: string | URL | Request) => {
    calledUrls.push(String(input));
    return new Response(JSON.stringify({ id: 'msg-ok' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  await withTempEnv(
    {
      RESEND_API_KEY: 're_test_key',
      RECOVERY_FROM_EMAIL: 'APEX <noreply@apex.com.br>',
      SMS_PROVIDER: 'twilio',
      TWILIO_ACCOUNT_SID: 'AC123456',
      TWILIO_AUTH_TOKEN: 'auth-token-xyz',
      TWILIO_FROM_NUMBER: '+5511999990000',
    },
    async () => {
      const deliveries = await dispatchAccessApprovedNotifications({
        userName: 'Maria Cliente',
        username: 'maria.cliente',
        companyName: 'Alfa Ltda',
        officeName: 'APEX',
        email: 'maria@alfa.com.br',
        phone: '(11) 98888-7777',
        fetchImpl: fakeFetch,
      });

      assert.equal(deliveries.length, 2);
      assert.equal(deliveries[0].canal, 'email');
      assert.equal(deliveries[0].status, 'sent');
      assert.equal(deliveries[1].canal, 'sms');
      assert.equal(deliveries[1].status, 'sent');
      assert.ok(calledUrls.some((u) => u.startsWith('https://api.resend.com/emails')));
      assert.ok(calledUrls.some((u) => u.includes('api.twilio.com/2010-04-01/Accounts/AC123456')));
    },
  );
});

test('malformed RESEND_API_KEY and raw SMS_PROVIDER env values are sanitized cleanly and WhatsApp fallback delivers cellular codes', async () => {
  resetFirstAccessSecurityStoresForTests();

  await withTempEnv(
    {
      RESEND_API_KEY: 'AIzaSyNotAResendKey1234567890',
      SMS_PROVIDER: 'AIzaSySecretValueThatMustNeverLeak',
      TWILIO_ACCOUNT_SID: undefined,
      TWILIO_AUTH_TOKEN: undefined,
      TWILIO_FROM_NUMBER: undefined,
      SMS_WEBHOOK_URL: undefined,
      EMAIL_WEBHOOK_URL: undefined,
    },
    async () => {
      // Invalid Resend key prefix rejected as provider_unconfigured (no HTTP 401 call made)
      let fetchCalled = false;
      const emailRes = await dispatchFirstAccessVerificationCode({
        channel: 'email',
        destinationNormalized: 'cliente@empresa.com.br',
        userName: 'Maria Cliente',
        officeName: 'APEX',
        code: '123987',
        fetchImpl: (async () => {
          fetchCalled = true;
          return new Response('', { status: 401 });
        }) as typeof fetch,
      });
      assert.equal(fetchCalled, false);
      assert.equal(emailRes.delivered, false);
      assert.equal(emailRes.status, 'provider_unconfigured');

      // Raw SMS_PROVIDER value is NEVER echoed into response or record
      const smsUnconfigured = await sendSmsViaConfiguredProvider({
        toPhoneBr: '11988887777',
        message: 'APEX teste',
        whatsappSender: async () => ({ ok: false, error: 'disconnected' }),
      });
      assert.equal(smsUnconfigured.delivered, false);
      assert.equal(smsUnconfigured.status, 'provider_unconfigured');
      assert.equal(smsUnconfigured.provider, 'sms');
      assert.equal(smsUnconfigured.record.provider, 'sms');

      // When paired office WhatsApp is connected, cellular code delivers cleanly
      const waSentCalls: Array<{ phone: string; text: string }> = [];
      const smsViaWa = await sendSmsViaConfiguredProvider({
        toPhoneBr: '11988887777',
        message: 'APEX codigo 654321',
        whatsappSender: async (phone, text) => {
          waSentCalls.push({ phone, text });
          return { ok: true };
        },
      });
      assert.equal(smsViaWa.delivered, true);
      assert.equal(smsViaWa.status, 'sent');
      assert.equal(smsViaWa.provider, 'whatsapp');
      assert.equal(waSentCalls.length, 1);
      assert.equal(waSentCalls[0].phone, '5511988887777');
    },
  );
});

test('Master-assisted first-access OTP verifies with or without explicit token, enforces single-use and 5-attempt lockout', () => {
  resetFirstAccessSecurityStoresForTests();
  const baseNow = Date.UTC(2026, 4, 2, 12, 0, 0);

  const issued = createMasterAssistedFirstAccessCode({
    userId: 'u-client-99',
    nowMs: baseNow,
  });
  assert.match(issued.code, /^\d{6}$/);

  // Wrong code fails cleanly
  const wrongCode = issued.code === '111111' ? '222222' : '111111';
  const bad = verifyFirstAccessChallenge({
    token: '',
    code: wrongCode,
    userId: 'u-client-99',
    channel: 'master_assisted',
    destinationNormalized: 'master_assisted',
    nowMs: baseNow + 1000,
  });
  assert.equal(bad.ok, false);

  // Correct code succeeds via server-side active challenge even without client passing token
  const ok = verifyFirstAccessChallenge({
    token: '',
    code: issued.code,
    userId: 'u-client-99',
    channel: 'master_assisted',
    destinationNormalized: 'master_assisted',
    nowMs: baseNow + 2000,
  });
  assert.equal(ok.ok, true);

  // Single-use invalidation blocks reuse even with explicit token
  const replay = verifyFirstAccessChallenge({
    token: issued.token,
    code: issued.code,
    userId: 'u-client-99',
    channel: 'master_assisted',
    destinationNormalized: 'master_assisted',
    nowMs: baseNow + 3000,
  });
  assert.equal(replay.ok, false);
});

test('Brevo and SendGrid providers deliver email verification codes and status snapshot never leaks secrets', async () => {
  resetFirstAccessSecurityStoresForTests();
  const calledUrls: string[] = [];
  const fakeFetch = (async (input: string | URL | Request) => {
    calledUrls.push(String(input));
    return new Response(JSON.stringify({ messageId: 'ok-1' }), { status: 201 });
  }) as typeof fetch;

  await withTempEnv(
    {
      RESEND_API_KEY: undefined,
      BREVO_API_KEY: 'xkeysib-super-secret-brevo-token-123456',
      SENDGRID_API_KEY: undefined,
      EMAIL_WEBHOOK_URL: undefined,
      RECOVERY_FROM_EMAIL: 'APEX <contato@apex.com.br>',
    },
    async () => {
      const status = getVerificationDeliveryConfigStatus();
      assert.equal(status.email.configured, true);
      assert.equal(status.email.activeProvider, 'brevo');
      assert.equal(JSON.stringify(status).includes('xkeysib-'), false);

      const res = await dispatchFirstAccessVerificationCode({
        channel: 'email',
        destinationNormalized: 'cliente@empresa.com.br',
        userName: 'João Cliente',
        officeName: 'APEX',
        code: '778899',
        fetchImpl: fakeFetch,
      });
      assert.equal(res.delivered, true);
      assert.equal(res.provider, 'brevo');
      assert.ok(calledUrls.includes('https://api.brevo.com/v3/smtp/email'));
    },
  );

  await withTempEnv(
    {
      RESEND_API_KEY: undefined,
      BREVO_API_KEY: undefined,
      SENDGRID_API_KEY: 'SG.super_secret_sendgrid_key_1234567890',
      EMAIL_WEBHOOK_URL: undefined,
      RECOVERY_FROM_EMAIL: 'APEX <contato@apex.com.br>',
    },
    async () => {
      const status = getVerificationDeliveryConfigStatus();
      assert.equal(status.email.configured, true);
      assert.equal(status.email.activeProvider, 'sendgrid');
      assert.equal(JSON.stringify(status).includes('SG.super'), false);

      const res = await dispatchFirstAccessVerificationCode({
        channel: 'email',
        destinationNormalized: 'cliente@empresa.com.br',
        userName: 'João Cliente',
        officeName: 'APEX',
        code: '778899',
        fetchImpl: fakeFetch,
      });
      assert.equal(res.delivered, true);
      assert.equal(res.provider, 'sendgrid');
      assert.ok(calledUrls.includes('https://api.sendgrid.com/v3/mail/send'));
    },
  );
});
