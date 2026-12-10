import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import {
  buildCertificateSelectOptions,
  buildStudioSignedFilename,
  collectCompanySignableDocuments,
  evaluateStudioSignReadiness,
  STUDIO_TOKEN_A3_VALUE,
} from './signingStudio';
import type { HostedA1CertificateMeta, SignaturePlacement } from '../types/apex';
import { validateA1Certificate, validateA3Certificate } from './certificateValidity';

const DEMO_A1: HostedA1CertificateMeta = {
  id: 'cert-1',
  label: 'e-CNPJ Escritório',
  fileName: 'escritorio.pfx',
  subjectCn: 'APEX CONTABILIDADE:12345678000199',
  documentNumber: '12.345.678/0001-99',
  issuerCn: 'AC Certisign',
  serialNumber: 'AABBCC1122',
  validFromIso: '2026-01-01T00:00:00.000Z',
  validToIso: '2027-01-01T00:00:00.000Z',
  fingerprintSha256: 'A'.repeat(64),
  uploadedAtIso: '2026-01-01T00:00:00.000Z',
  isDefault: true,
};

const PLACEMENT: SignaturePlacement = {
  page: 1,
  xPercent: 45,
  yPercent: 72,
  widthPercent: 38,
  heightPercent: 10.5,
};

test('collectCompanySignableDocuments lists contracts and non-audit PDFs for the chosen company', () => {
  const state = createSeededState();
  const modelo = state.c.find((c) => !c.isSelfOffice)!;

  state.d.push(
    {
      id: 'pdf-1',
      cli: modelo.id,
      nome: 'Procuracao-RFB.pdf',
      aid: 'a1',
      url: 'blob:1',
      tam: 1024,
      cat: 'doc',
      tp: 'outros',
      dir: 'e',
      data: '2026-11-23',
      vis: true,
    },
    {
      id: 'pdf-audit',
      cli: modelo.id,
      nome: 'Auditoria-Assinatura-ASS-2026-0001.pdf',
      aid: 'a2',
      url: 'blob:2',
      tam: 900,
      cat: 'doc',
      tp: 'outros',
      dir: 'e',
      data: '2026-11-23',
      vis: true,
    },
  );

  const docs = collectCompanySignableDocuments(state, modelo.id);
  assert.ok(docs.some((d) => d.kind === 'generated_contract'));
  assert.ok(docs.some((d) => d.kind === 'monthly_contract'));
  assert.ok(docs.some((d) => d.kind === 'client_pdf' && d.fileName === 'Procuracao-RFB.pdf'));
  assert.equal(
    docs.some((d) => d.fileName.startsWith('Auditoria-Assinatura-')),
    false,
    'audit PDFs must be excluded from selectable signing documents',
  );
});

test('buildCertificateSelectOptions includes hosted A1 certificates plus Token A3', () => {
  const opts = buildCertificateSelectOptions([DEMO_A1]);
  assert.equal(opts.length, 2);
  assert.equal(opts[0].kind, 'a1');
  assert.equal(opts[0].value, 'a1:cert-1');
  assert.equal(opts[1].kind, 'a3');
  assert.equal(opts[1].value, STUDIO_TOKEN_A3_VALUE);
});

test('evaluateStudioSignReadiness enforces saved coordinates and certificate credentials', () => {
  // Unsaved placement blocks signing
  const unsaved = evaluateStudioSignReadiness({
    companyId: 'c1',
    hasPdfBytes: true,
    certificateMode: 'a1',
    hasSelectedA1: true,
    placement: PLACEMENT,
    savedPlacement: null,
  });
  assert.equal(unsaved.ready, false);
  assert.match(unsaved.reason || '', /salve o local/i);

  // Saved placement with hosted A1 is ready
  const readyA1 = evaluateStudioSignReadiness({
    companyId: 'c1',
    hasPdfBytes: true,
    certificateMode: 'a1',
    hasSelectedA1: true,
    placement: PLACEMENT,
    savedPlacement: { ...PLACEMENT },
  });
  assert.equal(readyA1.ready, true);

  // Token A3 requires PIN when using PKCS#11
  const a3NoPin = evaluateStudioSignReadiness({
    companyId: 'c1',
    hasPdfBytes: true,
    certificateMode: 'a3',
    hasSelectedA1: false,
    placement: PLACEMENT,
    savedPlacement: { ...PLACEMENT },
    a3SignerName: 'Adenilson Luna',
    a3Provider: 'token_usb_pkcs11',
    a3Pin: '12',
  });
  assert.equal(a3NoPin.ready, false);

  const a3Ready = evaluateStudioSignReadiness({
    companyId: 'c1',
    hasPdfBytes: true,
    certificateMode: 'a3',
    hasSelectedA1: false,
    placement: PLACEMENT,
    savedPlacement: { ...PLACEMENT },
    a3SignerName: 'Adenilson Luna',
    a3Provider: 'token_usb_pkcs11',
    a3Pin: '1234',
  });
  assert.equal(a3Ready.ready, true);
});

test('buildStudioSignedFilename appends method suffix once cleanly', () => {
  assert.equal(buildStudioSignedFilename('Contrato.pdf', 'a1'), 'Contrato-Assinado-A1.pdf');
  assert.equal(buildStudioSignedFilename('Contrato-Assinado-A1.pdf', 'a1'), 'Contrato-Assinado-A1.pdf');
  assert.equal(buildStudioSignedFilename('Balanco.pdf', 'a3'), 'Balanco-Assinado-A3.pdf');
});

test('evaluateStudioSignReadiness blocks signing and labels options when A1 or A3 certificate is expired or invalid', () => {
  const now = new Date('2026-11-23T12:00:00.000Z');
  const expiredA1: HostedA1CertificateMeta = {
    ...DEMO_A1,
    validToIso: '2026-10-01T00:00:00.000Z',
  };
  const opts = buildCertificateSelectOptions([expiredA1], now);
  assert.match(opts[0].label, /\[Vencido\]/);

  const expiredA1Report = validateA1Certificate(expiredA1, now);
  const blockedA1 = evaluateStudioSignReadiness({
    companyId: 'c1',
    hasPdfBytes: true,
    certificateMode: 'a1',
    hasSelectedA1: true,
    certificateValidity: expiredA1Report,
    placement: PLACEMENT,
    savedPlacement: { ...PLACEMENT },
  });
  assert.equal(blockedA1.ready, false);
  assert.match(blockedA1.reason || '', /venceu em/i);

  const expiredA3Report = validateA3Certificate(
    {
      signerName: 'Adenilson Luna',
      validToIso: '2026-11-01',
    },
    now,
  );
  const blockedA3 = evaluateStudioSignReadiness({
    companyId: 'c1',
    hasPdfBytes: true,
    certificateMode: 'a3',
    hasSelectedA1: false,
    certificateValidity: expiredA3Report,
    placement: PLACEMENT,
    savedPlacement: { ...PLACEMENT },
    a3SignerName: 'Adenilson Luna',
    a3Provider: 'token_usb_pkcs11',
    a3Pin: '1234',
  });
  assert.equal(blockedA3.ready, false);
  assert.match(blockedA3.reason || '', /venceu em/i);
});
