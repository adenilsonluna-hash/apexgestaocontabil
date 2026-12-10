import test from 'node:test';
import assert from 'node:assert/strict';
import type { HostedA1CertificateMeta } from '../types/apex';
import {
  clampCertificateAlertDays,
  formatCertificateSituationLabel,
  formatValidityBadgeLabel,
  isCertificateDateExpired,
  parseCertificateBoundaryDate,
  summarizeCertificateAlerts,
  validateA1Certificate,
  validateA3Certificate,
} from './certificateValidity';

const NOW = new Date('2026-11-23T12:00:00.000Z');

function makeValidA1(overrides: Partial<HostedA1CertificateMeta> = {}): HostedA1CertificateMeta {
  return {
    id: 'a1-test-1',
    label: 'Certificado A1 Escritório',
    fileName: 'escritorio.pfx',
    subjectCn: 'ADENILSON DE LIMA LUNA:88586235253',
    documentNumber: '885.862.352-53',
    issuerCn: 'AC Certisign RFB G5',
    serialNumber: '4A7B9C12F0',
    validFromIso: '2026-01-01T00:00:00.000Z',
    validToIso: '2027-06-01T23:59:59.000Z',
    fingerprintSha256: 'A'.repeat(64),
    uploadedAtIso: '2026-01-05T10:00:00.000Z',
    isDefault: true,
    ...overrides,
  };
}

test('validateA1Certificate approves active A1, flags expiring soon, and blocks expired, future, and corrupt A1', () => {
  // Active (> 30 days)
  const valid = validateA1Certificate(makeValidA1(), NOW);
  assert.equal(valid.status, 'valido');
  assert.equal(valid.canSign, true);
  assert.equal(formatCertificateSituationLabel(valid), 'Válido');
  assert.ok((valid.daysRemaining || 0) > 100);

  // Expiring soon (<= 30 days)
  const expiring = validateA1Certificate(
    makeValidA1({ validToIso: '2026-12-08T12:00:00.000Z' }),
    NOW,
  );
  assert.equal(expiring.status, 'expirando');
  assert.equal(expiring.canSign, true);
  assert.equal(expiring.daysRemaining, 15);
  assert.equal(formatValidityBadgeLabel(expiring), 'Vence em 15d');
  assert.equal(formatCertificateSituationLabel(expiring), 'Próximo do vencimento');

  // Expired
  const expired = validateA1Certificate(
    makeValidA1({ validToIso: '2026-11-10T12:00:00.000Z' }),
    NOW,
  );
  assert.equal(expired.status, 'vencido');
  assert.equal(expired.canSign, false);
  assert.ok(expired.message.includes('10/11/2026'));
  assert.equal(formatValidityBadgeLabel(expired), 'Vencido');
  assert.equal(formatCertificateSituationLabel(expired), 'Vencido');

  // Not yet valid
  const future = validateA1Certificate(
    makeValidA1({
      validFromIso: '2026-12-01T00:00:00.000Z',
      validToIso: '2027-12-01T00:00:00.000Z',
    }),
    NOW,
  );
  assert.equal(future.status, 'ainda_nao_valido');
  assert.equal(future.canSign, false);
  assert.equal(formatCertificateSituationLabel(future), 'Com erro');

  // Corrupt fingerprint / missing serial
  const corrupt = validateA1Certificate(
    makeValidA1({ fingerprintSha256: 'INVALID!', serialNumber: '' }),
    NOW,
  );
  assert.equal(corrupt.status, 'invalido');
  assert.equal(corrupt.canSign, false);
  assert.equal(formatCertificateSituationLabel(corrupt), 'Com erro');
  assert.ok(corrupt.details.length >= 2);

  // Null cert
  const missing = validateA1Certificate(null, NOW);
  assert.equal(missing.status, 'invalido');
  assert.equal(missing.canSign, false);
});

test('validateA3Certificate blocks expired dates, invalid CPF/CNPJ, future start dates, and revoked tokens', () => {
  const ok = validateA3Certificate(
    {
      signerName: 'Dr. Adenilson Luna',
      signerDoc: '529.982.247-25',
      tokenLabel: 'SafeNet eToken 5110',
      validToIso: '2027-11-23',
    },
    NOW,
  );
  assert.equal(ok.status, 'valido');
  assert.equal(ok.canSign, true);
  assert.ok((ok.daysRemaining || 0) >= 365);

  const todayOk = validateA3Certificate(
    {
      signerName: 'Dr. Adenilson Luna',
      validToIso: '2026-11-23',
    },
    NOW,
  );
  assert.equal(todayOk.status, 'expirando');
  assert.equal(todayOk.canSign, true);

  const expired = validateA3Certificate(
    {
      signerName: 'Dr. Adenilson Luna',
      tokenLabel: 'Token A3 Escritório',
      validToIso: '2026-11-20',
    },
    NOW,
  );
  assert.equal(expired.status, 'vencido');
  assert.equal(expired.canSign, false);
  assert.ok(expired.message.includes('20/11/2026'));

  const badDoc = validateA3Certificate(
    {
      signerName: 'Dr. Adenilson Luna',
      signerDoc: '111.111.111-11',
      validToIso: '2027-11-23',
    },
    NOW,
  );
  assert.equal(badDoc.status, 'invalido');
  assert.equal(badDoc.canSign, false);
  assert.ok(badDoc.message.includes('CPF/CNPJ'));

  const revoked = validateA3Certificate(
    {
      signerName: 'Dr. Adenilson Luna',
      revoked: true,
    },
    NOW,
  );
  assert.equal(revoked.status, 'invalido');
  assert.equal(revoked.canSign, false);

  const inverted = validateA3Certificate(
    {
      signerName: 'Dr. Adenilson Luna',
      validFromIso: '2027-01-01',
      validToIso: '2026-12-01',
    },
    NOW,
  );
  assert.equal(inverted.status, 'invalido');
  assert.equal(inverted.canSign, false);
});

test('summarizeCertificateAlerts prioritizes expired/errored certificates before expiring-soon across A1 and A3', () => {
  const summary = summarizeCertificateAlerts(
    [
      makeValidA1({ id: 'a1-ok', label: 'A1 Válido' }),
      makeValidA1({
        id: 'a1-expiring',
        label: 'A1 Expirando',
        validToIso: '2026-12-03T12:00:00.000Z',
      }),
      makeValidA1({
        id: 'a1-expired',
        label: 'A1 Vencido',
        validToIso: '2026-11-01T12:00:00.000Z',
      }),
    ],
    {
      signerName: 'Contador A3',
      tokenLabel: 'Token A3 Expirado',
      validToIso: '2026-11-10',
    },
    NOW,
  );

  assert.equal(summary.expiredCount, 2);
  assert.equal(summary.expiringCount, 1);
  assert.equal(summary.errorCount, 0);
  assert.equal(summary.alerts.length, 3);
  assert.equal(summary.severity, 'danger');
  assert.equal(summary.alerts[0].situation, 'vencido');
});

test('parseCertificateBoundaryDate rejects invalid calendar dates and isCertificateDateExpired checks bounds accurately', () => {
  assert.equal(parseCertificateBoundaryDate('2026-02-31', 'end'), null);
  assert.equal(parseCertificateBoundaryDate('not-a-date', 'end'), null);
  assert.ok(parseCertificateBoundaryDate('2026-11-23', 'end'));
  assert.equal(isCertificateDateExpired('2026-11-22', NOW), true);
  assert.equal(isCertificateDateExpired('2026-11-23', NOW), false);
  assert.equal(isCertificateDateExpired('2026-12-01', NOW), false);
});

test('configurable expiration alert threshold in days dynamically transitions certificates between valid and expiring soon', () => {
  assert.equal(clampCertificateAlertDays(undefined), 30);
  assert.equal(clampCertificateAlertDays(0), 1);
  assert.equal(clampCertificateAlertDays(-5), 1);
  assert.equal(clampCertificateAlertDays(500), 365);
  assert.equal(clampCertificateAlertDays(45), 45);

  // Expires in 45 days from NOW (2026-11-23 -> 2027-01-07)
  const cert45d = makeValidA1({ validToIso: '2027-01-07T12:00:00.000Z' });
  assert.equal(validateA1Certificate(cert45d, NOW, 30).status, 'valido');
  assert.equal(validateA1Certificate(cert45d, NOW, 60).status, 'expirando');

  // A3 expiring in 20 days
  const a3Input = { signerName: 'Contador', tokenLabel: 'Token A3', validToIso: '2026-12-13' };
  assert.equal(validateA3Certificate(a3Input, NOW, 15).status, 'valido');
  assert.equal(validateA3Certificate(a3Input, NOW, 30).status, 'expirando');

  const summaryAt30 = summarizeCertificateAlerts([cert45d], a3Input, NOW, 30);
  assert.equal(summaryAt30.validCount, 1);
  assert.equal(summaryAt30.expiringCount, 1);

  const summaryAt60 = summarizeCertificateAlerts([cert45d], a3Input, NOW, 60);
  assert.equal(summaryAt60.validCount, 0);
  assert.equal(summaryAt60.expiringCount, 2);
});

