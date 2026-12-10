import { execFileSync } from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import {
  A1CertificateVault,
  canRoleManageCertificates,
  generateDemoA1Pfx,
  isValidCertificateId,
  parseAndValidatePfx,
} from './certVault';

async function createMinimalPdfBytes(pages = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([595, 842]);
    p.drawText(`Pagina de teste ${i + 1}`, { x: 50, y: 780, size: 12 });
  }
  return doc.save();
}

test('generateDemoA1Pfx and parseAndValidatePfx validate password and extract ICP-style CN/CPF metadata', () => {
  const pfx = generateDemoA1Pfx({
    holderName: 'ADENILSON DE LIMA LUNA',
    documentDigits: '88586235253',
    password: 'SenhaForte!2026',
  });

  assert.throws(() => parseAndValidatePfx(pfx, 'SenhaErrada'));

  const parsed = parseAndValidatePfx(pfx, 'SenhaForte!2026');
  assert.equal(parsed.subjectCn, 'ADENILSON DE LIMA LUNA:88586235253');
  assert.equal(parsed.documentNumber, '885.862.352-53');
  assert.ok(parsed.issuerCn.includes('Homologacao APEX'));
  assert.equal(parsed.fingerprintSha256.length, 64);
});

test('A1CertificateVault hosts certificate encrypted with AES-256-GCM and signs PDFs automatically without password re-entry', async () => {
  const vault = new A1CertificateVault('unit-test-secret-key-2026');
  const pfx = generateDemoA1Pfx({
    holderName: 'CONTADOR TESTE',
    documentDigits: '12345678000199',
    password: 'OneTimePassword#99',
  });

  const hosted = vault.hostCertificate({
    pfxBase64: pfx.toString('base64'),
    password: 'OneTimePassword#99',
    fileName: 'escritorio-a1.pfx',
    label: 'Certificado Escritório A1',
    isDemo: true,
    companyId: 'cli-1',
    companyName: 'Empresa Teste Ltda',
    actorName: 'Auditor Master',
  });

  assert.equal(hosted.label, 'Certificado Escritório A1');
  assert.equal(hosted.documentNumber, '12.345.678/0001-99');
  assert.equal(hosted.isDefault, true);
  assert.equal(hosted.companyId, 'cli-1');

  // Public listing must never leak password or binary PFX
  const publicList = vault.listPublicMetadata();
  assert.equal(publicList.length, 1);
  assert.equal('password' in publicList[0], false);
  assert.equal('pfxBase64' in publicList[0], false);

  // Automatic signing requires NO password
  const pdfBytes = await createMinimalPdfBytes(2);
  const signed = await vault.signPdfWithHostedA1({
    certId: hosted.id,
    pdfBase64: Buffer.from(pdfBytes).toString('base64'),
    protocol: 'ASS-2026-0042',
    signerIp: '177.12.34.56',
    signedAtIso: '2026-05-20T16:30:00.000Z',
    actorName: 'Auditor Master',
    companyId: 'cli-1',
    companyName: 'Empresa Teste Ltda',
    documentName: 'Contrato-Social.pdf',
  });

  assert.equal(signed.certificate.id, hosted.id);
  assert.equal(signed.placement.page, 2); // defaults to last page
  assert.equal(signed.pdfSha256Hex.length, 64);
  assert.ok(signed.cmsSignatureBase64.length > 100);

  // Signed bytes must remain a valid loadable 2-page PDF
  const reloaded = await PDFDocument.load(signed.signedPdfBytes);
  assert.equal(reloaded.getPageCount(), 2);
  assert.ok((reloaded.getKeywords() || '').includes('ASS-2026-0042'));

  // Usage logs must track both registration and automatic signature
  const logs = vault.listUsageLogs({ certId: hosted.id });
  assert.ok(logs.some((l) => l.action === 'cadastro' && l.actorName === 'Auditor Master'));
  assert.ok(
    logs.some(
      (l) =>
        l.action === 'assinatura_a1' &&
        l.protocol === 'ASS-2026-0042' &&
        l.documentName === 'Contrato-Social.pdf',
    ),
  );

  assert.equal(vault.removeCertificate(hosted.id, { actorName: 'Auditor Master' }), true);
  assert.equal(vault.listPublicMetadata().length, 0);
  assert.ok(vault.listUsageLogs().some((l) => l.action === 'exclusao'));
});

test('A1CertificateVault persists encrypted certificates and replacement history across restarts without plaintext leaks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-cert-vault-test-'));
  const storagePath = path.join(tmpDir, 'cert-vault.enc.json');
  const keyFilePath = path.join(tmpDir, '.cert-vault.key');

  try {
    const vault1 = new A1CertificateVault({ storagePath, keyFilePath });
    const secretPassword1 = 'SuperSecretPfxPass#2026';
    const pfx1 = generateDemoA1Pfx({
      holderName: 'EMPRESA ALPHA LTDA',
      documentDigits: '11222333000181',
      password: secretPassword1,
    });

    const created = vault1.hostCertificate({
      pfxBase64: pfx1.toString('base64'),
      password: secretPassword1,
      fileName: 'alpha-2026.pfx',
      label: 'Alpha A1',
      companyId: 'cli-alpha',
      companyName: 'Empresa Alpha Ltda',
      actorName: 'Adenilson',
    });

    // Raw file on disk must NEVER contain plaintext password or raw PFX base64
    const rawDisk = fs.readFileSync(storagePath, 'utf8');
    assert.equal(rawDisk.includes(secretPassword1), false);
    assert.equal(rawDisk.includes(pfx1.toString('base64').slice(0, 40)), false);

    // Replace certificate with a renewed version and verify history preservation
    const secretPassword2 = 'RenewedPfxPass#2027';
    const pfx2 = generateDemoA1Pfx({
      holderName: 'EMPRESA ALPHA LTDA RENOVADO',
      documentDigits: '11222333000181',
      password: secretPassword2,
      validToOffsetDays: 730,
    });

    const replaced = vault1.replaceCertificate(created.id, {
      pfxBase64: pfx2.toString('base64'),
      password: secretPassword2,
      fileName: 'alpha-2027.pfx',
      reason: 'Renovação anual ICP-Brasil',
      actorName: 'Auditor Master',
    });

    assert.equal(replaced.id, created.id);
    assert.equal(replaced.fileName, 'alpha-2027.pfx');
    assert.equal(replaced.replacementHistory?.length, 1);
    assert.equal(replaced.replacementHistory?.[0].previousSubjectCn, created.subjectCn);
    assert.equal(replaced.replacementHistory?.[0].reason, 'Renovação anual ICP-Brasil');

    // Simulate full server restart by instantiating a brand-new vault pointing to disk
    const vault2 = new A1CertificateVault({ storagePath, keyFilePath });
    const reloadedList = vault2.listPublicMetadata();
    assert.equal(reloadedList.length, 1);
    assert.equal(reloadedList[0].id, created.id);
    assert.equal(reloadedList[0].replacementHistory?.length, 1);

    // Must sign automatically after restart without re-uploading or asking password
    const pdfBytes = await createMinimalPdfBytes(1);
    const signedAfterRestart = await vault2.signPdfWithHostedA1({
      certId: created.id,
      pdfBase64: Buffer.from(pdfBytes).toString('base64'),
      protocol: 'ASS-2026-PERSIST-01',
      signerIp: '127.0.0.1',
      actorName: 'Operador Contábil',
      documentName: 'Balancete-2026.pdf',
    });
    assert.equal(signedAfterRestart.certificate.fileName, 'alpha-2027.pfx');
    assert.ok(vault2.listUsageLogs().some((l) => l.action === 'substituicao'));
    assert.ok(vault2.listUsageLogs().some((l) => l.protocol === 'ASS-2026-PERSIST-01'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('A1CertificateVault blocks signing and reports status when A1 certificate is expired or not yet valid', async () => {
  const vault = new A1CertificateVault('unit-test-expiry-key-2026');
  const expiredPfx = generateDemoA1Pfx({
    holderName: 'CONTADOR VENCIDO',
    documentDigits: '88586235253',
    password: 'ExpiredPassword#1',
    validFromOffsetDays: -400,
    validToOffsetDays: -5,
  });

  const expiredHosted = vault.hostCertificate({
    pfxBase64: expiredPfx.toString('base64'),
    password: 'ExpiredPassword#1',
    fileName: 'vencido-a1.pfx',
    label: 'A1 Vencido',
  });

  const expiredReport = vault.validateHostedCertificate(expiredHosted.id);
  assert.ok(expiredReport);
  assert.equal(expiredReport.status, 'vencido');
  assert.equal(expiredReport.canSign, false);

  const pdfBytes = await createMinimalPdfBytes(1);
  await assert.rejects(
    () =>
      vault.signPdfWithHostedA1({
        certId: expiredHosted.id,
        pdfBase64: Buffer.from(pdfBytes).toString('base64'),
        protocol: 'ASS-2026-9991',
        signerIp: '127.0.0.1',
      }),
    /venceu em/i,
  );
  assert.ok(vault.listUsageLogs().some((l) => l.action === 'erro_validacao' && l.status === 'bloqueado'));

  const futurePfx = generateDemoA1Pfx({
    holderName: 'CONTADOR FUTURO',
    password: 'FuturePassword#2',
    validFromOffsetDays: 10,
    validToOffsetDays: 375,
  });
  const futureHosted = vault.hostCertificate({
    pfxBase64: futurePfx.toString('base64'),
    password: 'FuturePassword#2',
    fileName: 'futuro-a1.pfx',
    label: 'A1 Futuro',
  });

  const futureReport = vault.validateHostedCertificate(futureHosted.id);
  assert.ok(futureReport);
  assert.equal(futureReport.status, 'ainda_nao_valido');
  assert.equal(futureReport.canSign, false);
});

test('canRoleManageCertificates and isValidCertificateId enforce strict role and ID validation', () => {
  assert.equal(canRoleManageCertificates('admin'), true);
  assert.equal(canRoleManageCertificates('auditor'), true);
  assert.equal(canRoleManageCertificates('cliente'), false);
  assert.equal(canRoleManageCertificates('visualizador'), false);
  assert.equal(canRoleManageCertificates(''), false);

  assert.equal(isValidCertificateId('a1-1234abcdef56'), true);
  assert.equal(isValidCertificateId('../etc/passwd'), false);
  assert.equal(isValidCertificateId(''), false);
});

test('parseAndValidatePfx and A1CertificateVault accept modern OpenSSL 3 PBES2/AES-256-CBC/SHA-256 and legacy RC2/3DES ICP-Brasil chain PFX files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-p12-modern-'));
  try {
    const caKey = path.join(tmpDir, 'ca.key');
    const caCert = path.join(tmpDir, 'ca.crt');
    const leafKey = path.join(tmpDir, 'leaf.key');
    const leafCsr = path.join(tmpDir, 'leaf.csr');
    const leafCert = path.join(tmpDir, 'leaf.crt');
    const modernPfxPath = path.join(tmpDir, 'modern-aes256.pfx');
    const legacyPfxPath = path.join(tmpDir, 'legacy-rc2.pfx');
    const ecKey = path.join(tmpDir, 'ec.key');
    const ecCert = path.join(tmpDir, 'ec.crt');
    const ecPfxPath = path.join(tmpDir, 'ecdsa.pfx');

    const pwd = 'Senh@ICP2026!ç';

    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-keyout', caKey, '-out', caCert,
      '-days', '3650', '-nodes', '-utf8',
      '-subj', '/CN=AC SAFEWEB RFB v5/O=ICP-Brasil/C=BR',
    ], { stdio: 'pipe' });
    execFileSync('openssl', [
      'req', '-newkey', 'rsa:2048', '-keyout', leafKey, '-out', leafCsr,
      '-nodes', '-utf8',
      '-subj', '/CN=36 462 633 NAUARA SOUSA DE LIMA:36462633000169/O=Empresa São João/C=BR',
    ], { stdio: 'pipe' });
    execFileSync('openssl', [
      'x509', '-req', '-in', leafCsr, '-CA', caCert, '-CAkey', caKey,
      '-CAcreateserial', '-out', leafCert, '-days', '365',
    ], { stdio: 'pipe' });

    // 1. Modern OpenSSL 3 default (PBES2 + AES-256-CBC + PBKDF2-SHA256 + SHA-256 MAC)
    execFileSync(
      'openssl',
      ['pkcs12', '-export', '-out', modernPfxPath, '-inkey', leafKey, '-in', leafCert, '-certfile', caCert, '-passout', 'env:P'],
      { env: { ...process.env, P: pwd }, stdio: 'pipe' },
    );

    // 2. Legacy RC2-40-CBC + 3DES + SHA-1 MAC
    execFileSync(
      'openssl',
      ['pkcs12', '-export', '-legacy', '-out', legacyPfxPath, '-inkey', leafKey, '-in', leafCert, '-certfile', caCert, '-passout', 'env:P'],
      { env: { ...process.env, P: pwd }, stdio: 'pipe' },
    );

    // 3. ECDSA prime256v1 certificate (tests native X509 + OpenSSL CMS signing fallback)
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
      '-keyout', ecKey, '-out', ecCert, '-days', '365', '-nodes', '-utf8',
      '-subj', '/CN=EMPRESA ECDSA LTDA:11222333000181/O=AC Digital/C=BR',
    ], { stdio: 'pipe' });
    execFileSync(
      'openssl',
      ['pkcs12', '-export', '-out', ecPfxPath, '-inkey', ecKey, '-in', ecCert, '-passout', 'env:P'],
      { env: { ...process.env, P: pwd }, stdio: 'pipe' },
    );

    const modernBuf = fs.readFileSync(modernPfxPath);
    const legacyBuf = fs.readFileSync(legacyPfxPath);
    const ecBuf = fs.readFileSync(ecPfxPath);

    // Modern AES-256-CBC PFX must parse cleanly (and pick leaf cert over CA cert)
    const parsedModern = parseAndValidatePfx(modernBuf, pwd);
    assert.equal(parsedModern.subjectCn, '36 462 633 NAUARA SOUSA DE LIMA:36462633000169');
    assert.equal(parsedModern.issuerCn, 'AC SAFEWEB RFB v5');
    assert.equal(parsedModern.documentNumber, '36.462.633/0001-69');
    assert.equal(parsedModern.fingerprintSha256.length, 64);

    // Accidental trailing space in password should be tolerated and stored as effectivePassword
    const parsedTrimmed = parseAndValidatePfx(modernBuf, ` ${pwd} `);
    assert.equal(parsedTrimmed.effectivePassword, pwd);

    // Base64-wrapped PFX text should unwrap and parse cleanly
    const base64Wrapped = Buffer.from(modernBuf.toString('base64'), 'utf8');
    const parsedB64 = parseAndValidatePfx(base64Wrapped, pwd);
    assert.equal(parsedB64.documentNumber, '36.462.633/0001-69');

    // Legacy RC2/3DES PFX must also parse cleanly
    const parsedLegacy = parseAndValidatePfx(legacyBuf, pwd);
    assert.equal(parsedLegacy.issuerCn, 'AC SAFEWEB RFB v5');
    assert.equal(parsedLegacy.documentNumber, '36.462.633/0001-69');

    // Wrong password must fail with clear password error
    assert.throws(
      () => parseAndValidatePfx(modernBuf, 'SenhaTotalmenteErrada'),
      /Senha do certificado A1 incorreta/i,
    );

    // Full end-to-end host + automatic PDF signing with modern AES-256-CBC and ECDSA PFX
    const vault = new A1CertificateVault('modern-pfx-test-secret');
    const hostedModern = vault.hostCertificate({
      pfxBase64: modernBuf.toString('base64'),
      password: ` ${pwd} `,
      fileName: '36 462 633 NAUARA SOUSA DE LIMA_36462633000169.pfx',
      actorName: 'Auditor Master',
    });
    const pdfBytes = await createMinimalPdfBytes(1);
    const signedModern = await vault.signPdfWithHostedA1({
      certId: hostedModern.id,
      pdfBase64: Buffer.from(pdfBytes).toString('base64'),
      protocol: 'ASS-2026-AES256',
      signerIp: '127.0.0.1',
    });
    assert.ok(signedModern.cmsSignatureBase64.length > 100);
    assert.equal(signedModern.certificate.issuerCn, 'AC SAFEWEB RFB v5');

    const hostedEc = vault.hostCertificate({
      pfxBase64: ecBuf.toString('base64'),
      password: pwd,
      fileName: 'ecdsa.pfx',
    });
    const signedEc = await vault.signPdfWithHostedA1({
      certId: hostedEc.id,
      pdfBase64: Buffer.from(pdfBytes).toString('base64'),
      protocol: 'ASS-2026-ECDSA',
      signerIp: '127.0.0.1',
    });
    assert.ok(signedEc.cmsSignatureBase64.length > 100);
    assert.equal(signedEc.certificate.documentNumber, '11.222.333/0001-81');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
