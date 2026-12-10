import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiCredentialsVault,
  clampInfosimplesTimeout,
  maskSecretHint,
  sanitizeCredentialSecret,
} from './apiCredentialsVault.ts';

test('sanitizeCredentialSecret validates length and blocks whitespace/control characters', () => {
  assert.equal(sanitizeCredentialSecret('  abc123456789  ', 'Token'), 'abc123456789');
  assert.throws(() => sanitizeCredentialSecret('', 'Token'), /pelo menos/);
  assert.throws(() => sanitizeCredentialSecret('abc', 'Token'), /pelo menos/);
  assert.throws(() => sanitizeCredentialSecret('token with space', 'Token'), /espaços/);
  assert.throws(() => sanitizeCredentialSecret('token\r\nX-Injected: 1', 'Token'), /quebras de linha/);
  assert.throws(() => sanitizeCredentialSecret('a'.repeat(520), 'Token'), /tamanho máximo/);
});

test('maskSecretHint never leaks raw secrets and hides short tokens completely', () => {
  assert.equal(maskSecretHint(''), '');
  assert.equal(maskSecretHint('short123'), '••••••••');
  assert.equal(maskSecretHint('tok_live_9876543210abcd'), '••••••••abcd');
  assert.equal(maskSecretHint('tok_live_9876543210abcd').includes('tok_live'), false);
});

test('clampInfosimplesTimeout enforces safe 20s-300s bounds', () => {
  assert.equal(clampInfosimplesTimeout(undefined), 90);
  assert.equal(clampInfosimplesTimeout(5), 20);
  assert.equal(clampInfosimplesTimeout(120), 120);
  assert.equal(clampInfosimplesTimeout(999), 300);
});

test('ApiCredentialsVault encrypts credentials with AES-256-GCM and never exposes secrets in public snapshot', () => {
  const vault = new ApiCredentialsVault('unit-test-vault-seed-key');
  const rawInfoToken = 'infosimples_super_secret_token_9911';
  const rawSerproKey = 'serpro_key_secret_4455';
  const rawSerproSecret = 'serpro_secret_value_8899';

  vault.saveInfosimplesCredentials({
    apiToken: rawInfoToken,
    timeoutSeconds: 110,
    updatedBy: 'Administrador',
  });
  vault.saveSerproCredentials({
    consumerKey: rawSerproKey,
    consumerSecret: rawSerproSecret,
    updatedBy: 'Administrador',
  });

  // Ensure internal state is encrypted (not plaintext)
  const internalSerialized = JSON.stringify(vault);
  assert.equal(internalSerialized.includes(rawInfoToken), false);
  assert.equal(internalSerialized.includes(rawSerproKey), false);
  assert.equal(internalSerialized.includes(rawSerproSecret), false);

  // Public snapshot exposes only masked metadata
  const snapshot = vault.getPublicSnapshot({});
  const publicJson = JSON.stringify(snapshot);
  assert.equal(snapshot.encryptionAlgorithm, 'AES-256-GCM');
  assert.equal(snapshot.providers.infosimples.configured, true);
  assert.equal(snapshot.providers.infosimples.source, 'cofre_servidor');
  assert.equal(snapshot.providers.infosimples.maskedFields.INFOSIMPLES_API_TOKEN, '••••••••9911');
  assert.equal(snapshot.providers.infosimples.timeoutSeconds, 110);
  assert.equal(snapshot.providers.serpro.configured, true);
  assert.equal(snapshot.providers.serpro.source, 'cofre_servidor');
  assert.equal(snapshot.providers.serpro.maskedFields.SERPRO_CONSUMER_KEY, '••••••••4455');
  assert.equal(snapshot.providers.serpro.maskedFields.SERPRO_CONSUMER_SECRET, '••••••••8899');
  assert.equal(publicJson.includes(rawInfoToken), false);
  assert.equal(publicJson.includes(rawSerproKey), false);
  assert.equal(publicJson.includes(rawSerproSecret), false);

  // Effective env merges vault values cleanly for server-side outbound requests
  const effective = vault.resolveEffectiveEnv({
    INFOSIMPLES_API_TOKEN: 'old_env_token_0000',
  });
  assert.equal(effective.INFOSIMPLES_API_TOKEN, rawInfoToken);
  assert.equal(effective.INFOSIMPLES_TIMEOUT_SECONDS, '110');
  assert.equal(effective.SERPRO_CONSUMER_KEY, rawSerproKey);
  assert.equal(effective.SERPRO_CONSUMER_SECRET, rawSerproSecret);

  // Removing vault override falls back cleanly to process.env if present
  assert.equal(vault.removeProviderCredentials('infosimples'), true);
  const afterRemove = vault.getPublicSnapshot({
    INFOSIMPLES_API_TOKEN: 'env_fallback_token_7777',
  });
  assert.equal(afterRemove.providers.infosimples.configured, true);
  assert.equal(afterRemove.providers.infosimples.source, 'variavel_ambiente');
  assert.equal(afterRemove.providers.infosimples.hasVaultOverride, false);
  assert.equal(afterRemove.providers.infosimples.maskedFields.INFOSIMPLES_API_TOKEN, '••••••••7777');

  const afterRemoveEmptyEnv = vault.getPublicSnapshot({});
  assert.equal(afterRemoveEmptyEnv.providers.infosimples.configured, false);
  assert.equal(afterRemoveEmptyEnv.providers.infosimples.source, 'nao_configurada');
});
