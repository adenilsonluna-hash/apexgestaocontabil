import test from 'node:test';
import assert from 'node:assert/strict';
import type { A3SigningPreferences, HostedA1CertificateMeta, ProviderConfig } from '../types/apex';
import {
  buildCertificateReportRows,
  generateCertificatesRelationPdf,
  sanitizePdfText,
} from './certificatesReportPdf';

const NOW = new Date('2026-12-07T12:00:00.000Z');

const PROVIDER: ProviderConfig = {
  nome: 'APEX Inteligência Empresarial',
  contador: 'Adenilson Luna',
  cpf: '529.982.247-25',
  contato: '(69) 99999-0000',
  email: 'contato@apex.com.br',
  endereco: 'Rua Exemplo, 100 - Centro',
  cidade: 'Porto Velho - RO',
  pixTipo: 'CNPJ',
  pixChave: '12.345.678/0001-99',
  pixNome: 'APEX Inteligência Empresarial',
};

function makeCert(overrides: Partial<HostedA1CertificateMeta> = {}): HostedA1CertificateMeta {
  return {
    id: 'a1-1',
    label: 'EMPRESA EXEMPLO LTDA',
    fileName: 'exemplo.pfx',
    subjectCn: 'EMPRESA EXEMPLO LTDA:12345678000199',
    documentNumber: '12.345.678/0001-99',
    issuerCn: 'AC SAFEWEB RFB v5',
    serialNumber: 'ABCDEF123456',
    validFromIso: '2026-01-01T00:00:00.000Z',
    validToIso: '2027-07-07T23:59:59.000Z',
    fingerprintSha256: 'A'.repeat(64),
    uploadedAtIso: '2026-01-05T10:00:00.000Z',
    isDefault: false,
    ...overrides,
  };
}

test('buildCertificateReportRows sorts expired first, expiring second, and valid last using configurable alertDays', () => {
  const certs: HostedA1CertificateMeta[] = [
    makeCert({ id: 'ok', label: 'VALIDO 213D', validToIso: '2027-07-07T23:59:59.000Z' }),
    makeCert({ id: 'soon', label: 'A VENCER 60D', validToIso: '2027-02-05T23:59:59.000Z' }),
    makeCert({ id: 'exp', label: 'VENCIDO 15D', validToIso: '2026-11-21T23:59:59.000Z', isDefault: true }),
  ];

  const a3Prefs: A3SigningPreferences = {
    defaultProvider: 'token_usb_pkcs11',
    defaultTokenLabel: 'Token SafeNet 5110',
    defaultSignerName: 'Adenilson Luna',
    defaultSignerDoc: '529.982.247-25',
    defaultIssuerCn: 'AC Certisign RFB G5',
    defaultValidFrom: '2026-01-10',
    defaultValidTo: '2027-01-15', // ~39 days from NOW
  };

  // At 30 days threshold: only expired is critical, others are valid
  const at30 = buildCertificateReportRows({ a1Certs: certs, a3Prefs, alertDays: 30, now: NOW });
  assert.equal(at30.summary.total, 4);
  assert.equal(at30.summary.expiredOrErrorCount, 1);
  assert.equal(at30.summary.expiringCount, 0);
  assert.equal(at30.summary.validCount, 3);
  assert.equal(at30.rows[0].id, 'exp');
  assert.equal(at30.rows[0].situation, 'vencido');

  // At 90 days threshold: 39d A3 and 60d A1 become proximo_vencimento (orange)
  const at90 = buildCertificateReportRows({ a1Certs: certs, a3Prefs, alertDays: 90, now: NOW });
  assert.equal(at90.summary.expiredOrErrorCount, 1);
  assert.equal(at90.summary.expiringCount, 2);
  assert.equal(at90.summary.validCount, 1);
  assert.equal(at90.rows[0].situation, 'vencido');
  assert.equal(at90.rows[1].id, 'token-a3');
  assert.equal(at90.rows[1].situation, 'proximo_vencimento');
  assert.equal(at90.rows[2].id, 'soon');
  assert.equal(at90.rows[2].situation, 'proximo_vencimento');
  assert.equal(at90.rows[3].id, 'ok');
  assert.equal(at90.rows[3].situation, 'valido');
});

test('generateCertificatesRelationPdf produces a valid non-empty PDF blob and expected filename', async () => {
  const result = generateCertificatesRelationPdf({
    a1Certs: [
      makeCert({ id: 'c1', label: 'VR SERVICOS ELETRICOS LTDA', isDefault: true }),
      makeCert({
        id: 'c2',
        label: 'DANIELE BARROSO SILVA',
        validToIso: '2026-11-21T23:59:59.000Z',
      }),
    ],
    provider: PROVIDER,
    alertDays: 45,
    now: NOW,
  });

  assert.equal(result.filename, 'Relacao_Certificados_Digitais_2026-12-07.pdf');
  assert.equal(result.rows.length, 2);
  assert.equal(result.summary.alertDays, 45);
  assert.ok(result.blob.size > 1000, 'Expected generated PDF blob to be non-empty');

  const headerText = new TextDecoder().decode(
    new Uint8Array(await result.blob.slice(0, 8).arrayBuffer()),
  );
  assert.ok(headerText.startsWith('%PDF-'), `Expected PDF header, got ${headerText}`);
});

test('sanitizePdfText strips non-Latin1 glyphs while preserving Portuguese accents', () => {
  assert.equal(sanitizePdfText('★ CERTIFICADO PADRÃO — A1 • Válido'), 'CERTIFICADO PADRÃO - A1 · Válido');
  assert.equal(sanitizePdfText('Empresa “Águia” Ltda…'), 'Empresa "Águia" Ltda...');
});
