import test from 'node:test';
import assert from 'node:assert/strict';
import type { A3SigningPreferences, HostedA1CertificateMeta } from '../types/apex';
import {
  buildQuickCertificateList,
  buildSignedDocumentSendPayload,
  evaluateQuickSignReadiness,
  filterQuickCertificates,
  formatExpirationDateBr,
} from './quickCertificatePicker';
import { validateA1Certificate } from './certificateValidity';

const NOW = new Date('2026-06-15T12:00:00.000Z');

const VALID_A1: HostedA1CertificateMeta = {
  id: 'cert-valid',
  label: 'e-CNPJ Escritório 2026',
  fileName: 'escritorio-2026.pfx',
  subjectCn: 'APEX INTELIGENCIA EMPRESARIAL LTDA',
  documentNumber: '12.345.678/0001-90',
  issuerCn: 'AC Certisign RFB G5',
  serialNumber: 'AABBCC11223344',
  validFromIso: '2026-01-01T00:00:00.000Z',
  validToIso: '2027-01-01T23:59:59.000Z',
  fingerprintSha256: 'a'.repeat(64),
  uploadedAtIso: '2026-01-02T10:00:00.000Z',
  isDefault: true,
};

const EXPIRING_A1: HostedA1CertificateMeta = {
  ...VALID_A1,
  id: 'cert-expiring',
  label: 'e-CPF Contador',
  subjectCn: 'ADENILSON DE LIMA LUNA',
  validToIso: '2026-06-25T23:59:59.000Z',
  isDefault: false,
};

const EXPIRED_A1: HostedA1CertificateMeta = {
  ...VALID_A1,
  id: 'cert-expired',
  label: 'e-CNPJ Antigo 2025',
  subjectCn: 'APEX ANTIGO LTDA',
  validFromIso: '2024-01-01T00:00:00.000Z',
  validToIso: '2025-12-31T23:59:59.000Z',
  isDefault: false,
};

const A3_PREFS: A3SigningPreferences = {
  defaultProvider: 'token_usb_pkcs11',
  defaultTokenLabel: 'Token SafeNet 5110 A3',
  defaultSignerName: 'Adenilson Luna',
  defaultValidTo: '2027-03-20',
};

test('formatExpirationDateBr formats ISO and YYYY-MM-DD dates and handles empty values', () => {
  assert.equal(formatExpirationDateBr('2027-01-01T23:59:59.000Z'), '01/01/2027');
  assert.equal(formatExpirationDateBr('2027-03-20'), '20/03/2027');
  assert.equal(formatExpirationDateBr(''), 'Não informada');
  assert.equal(formatExpirationDateBr(undefined), 'Não informada');
});

test('buildQuickCertificateList orders valid default A1 first, A3 next, and expired certificates last with expiration dates', () => {
  const list = buildQuickCertificateList(
    [EXPIRED_A1, EXPIRING_A1, VALID_A1],
    A3_PREFS,
    'Contador',
    NOW,
  );
  assert.equal(list.length, 4);
  assert.equal(list[0].id, 'cert-valid');
  assert.equal(list[0].expirationDateBr, '01/01/2027');
  assert.equal(list[0].canSign, true);

  assert.equal(list[1].id, 'cert-expiring');
  assert.equal(list[1].validityStatus, 'expirando');
  assert.equal(list[1].canSign, true);

  assert.equal(list[2].kind, 'a3');
  assert.equal(list[2].expirationDateBr, '20/03/2027');
  assert.equal(list[2].canSign, true);

  assert.equal(list[3].id, 'cert-expired');
  assert.equal(list[3].validityStatus, 'vencido');
  assert.equal(list[3].canSign, false);
});

test('filterQuickCertificates matches accent-insensitively by label, type, holder, or expiration date', () => {
  const list = buildQuickCertificateList([VALID_A1, EXPIRING_A1], A3_PREFS, 'Contador', NOW);
  assert.equal(filterQuickCertificates(list, 'escritorio').length, 1);
  assert.equal(filterQuickCertificates(list, 'a3').length, 1);
  assert.equal(filterQuickCertificates(list, '20/03/2027').length, 1);
  assert.equal(filterQuickCertificates(list, '').length, 3);
});

test('evaluateQuickSignReadiness allows immediate signing with live placement without a separate save gate', () => {
  const validReport = validateA1Certificate(VALID_A1, NOW);
  const expiredReport = validateA1Certificate(EXPIRED_A1, NOW);
  const livePlacement = { page: 1, xPercent: 55, yPercent: 80, widthPercent: 38, heightPercent: 10.5 };

  const readyA1 = evaluateQuickSignReadiness({
    hasPdfBytes: true,
    certificateMode: 'a1',
    hasSelectedA1: true,
    certificateValidity: validReport,
    placement: livePlacement,
  });
  assert.equal(readyA1.ready, true);

  const blockedExpired = evaluateQuickSignReadiness({
    hasPdfBytes: true,
    certificateMode: 'a1',
    hasSelectedA1: true,
    certificateValidity: expiredReport,
    placement: livePlacement,
  });
  assert.equal(blockedExpired.ready, false);
  assert.match(blockedExpired.reason || '', /venceu/i);

  const missingPdf = evaluateQuickSignReadiness({
    hasPdfBytes: false,
    certificateMode: 'a1',
    hasSelectedA1: true,
    certificateValidity: validReport,
    placement: livePlacement,
  });
  assert.equal(missingPdf.ready, false);

  const a3NeedsPin = evaluateQuickSignReadiness({
    hasPdfBytes: true,
    certificateMode: 'a3',
    hasSelectedA1: false,
    placement: livePlacement,
    a3SignerName: 'Adenilson',
    a3Provider: 'token_usb_pkcs11',
    a3Pin: '',
  });
  assert.equal(a3NeedsPin.ready, false);

  const a3Ready = evaluateQuickSignReadiness({
    hasPdfBytes: true,
    certificateMode: 'a3',
    hasSelectedA1: false,
    placement: livePlacement,
    a3SignerName: 'Adenilson',
    a3Provider: 'token_usb_pkcs11',
    a3Pin: '1234',
  });
  assert.equal(a3Ready.ready, true);
});

test('buildSignedDocumentSendPayload generates valid WhatsApp and email dispatch URLs', () => {
  const payload = buildSignedDocumentSendPayload({
    signedFileName: 'Contrato-CT01-Assinado-A1.pdf',
    companyName: 'Alpha Comércio Ltda',
    signerName: 'Adenilson Luna',
    protocolo: 'APEX-SIG-2026-0001',
    signedAtDisplay: '15/06/2026 10:30:00',
    clientEmail: 'financeiro@alpha.com.br',
    clientPhone: '(11) 98765-4321',
  });
  assert.ok(payload.whatsappHref.startsWith('https://wa.me/5511987654321?text='));
  assert.ok(payload.mailtoHref.startsWith('mailto:financeiro%40alpha.com.br?subject='));
  assert.match(payload.summaryText, /APEX-SIG-2026-0001/);
});
