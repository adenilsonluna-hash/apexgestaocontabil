import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSignatureAuditDocumentItem,
  completeDigitalSignatureRecord,
  computeContractSignatureHash,
  createDigitalSignatureRequest,
  formatSignatureTimestampBr,
  generateSignatureProtocol,
  normalizeIpAddress,
} from './digitalSignature';

test('normalizeIpAddress handles forwarded chains, IPv4-mapped IPv6, and localhost', () => {
  assert.equal(normalizeIpAddress('203.0.113.45, 10.0.0.1'), '203.0.113.45');
  assert.equal(normalizeIpAddress('::ffff:192.168.1.20'), '192.168.1.20');
  assert.equal(normalizeIpAddress('::1'), '127.0.0.1');
  assert.equal(normalizeIpAddress(''), '127.0.0.1');
});

test('generateSignatureProtocol creates padded sequential protocol per year', () => {
  assert.equal(generateSignatureProtocol(0, '2026-05-10T12:00:00.000Z'), 'ASS-2026-0001');
  assert.equal(generateSignatureProtocol(14, '2026-05-10T12:00:00.000Z'), 'ASS-2026-0015');
});

test('createDigitalSignatureRequest validates required signer name and initializes pending status', () => {
  assert.throws(() =>
    createDigitalSignatureRequest({
      existingProtocolCount: 0,
      requestedBy: 'Adenilson',
      signerName: '   ',
    }),
  );

  const req = createDigitalSignatureRequest({
    existingProtocolCount: 2,
    requestedBy: 'Adenilson de Lima Luna',
    signerName: 'Maria Souza',
    signerDoc: '123.456.789-00',
    signerEmail: 'maria@empresa.com.br',
    nowIso: '2026-05-14T15:30:00.000Z',
  });

  assert.equal(req.status, 'pendente_assinatura');
  assert.equal(req.protocolo, 'ASS-2026-0003');
  assert.equal(req.signatarioNome, 'Maria Souza');
  assert.equal(req.signatarioDoc, '123.456.789-00');
  assert.equal(req.signatarioEmail, 'maria@empresa.com.br');
  assert.match(req.token, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
});

test('computeContractSignatureHash returns deterministic 64-char hex SHA-256', async () => {
  const payload = {
    protocolo: 'ASS-2026-0001',
    contractRef: 'CT-2026-001-ALT',
    clientId: 'modelo-c1',
    signerName: 'Maria Souza',
    signerDoc: '123.456.789-00',
    signerEmail: 'maria@empresa.com.br',
    signerIp: '177.22.14.88',
    signedAtIso: '2026-05-14T18:45:12.000Z',
  };

  const hashA = await computeContractSignatureHash(payload);
  const hashB = await computeContractSignatureHash(payload);
  const hashDifferentIp = await computeContractSignatureHash({
    ...payload,
    signerIp: '177.22.14.89',
  });

  assert.equal(hashA.length, 64);
  assert.match(hashA, /^[a-f0-9]{64}$/);
  assert.equal(hashA, hashB);
  assert.notEqual(hashA, hashDifferentIp);
});

test('completeDigitalSignatureRecord requires consent and captures IP, timestamp, hash, and audit doc', async () => {
  const requested = createDigitalSignatureRequest({
    existingProtocolCount: 0,
    requestedBy: 'Adenilson',
    signerName: 'Carlos Oliveira',
    signerEmail: 'carlos@modelo.com.br',
    nowIso: '2026-05-14T14:00:00.000Z',
  });

  await assert.rejects(() =>
    completeDigitalSignatureRecord(requested, {
      contractRef: 'CT-2026-001-ALT',
      contractTitle: 'Alteração Contratual',
      clientId: 'modelo-c1',
      clientName: 'Empresa Modelo Ltda',
      signerName: 'Carlos Oliveira',
      signerIp: '189.40.12.90',
      signedAtIso: '2026-05-14T14:15:30.000Z',
      consentAccepted: false,
      auditDocId: 'doc-audit-1',
      auditDocName: 'Auditoria-Assinatura-ASS-2026-0001.pdf',
    }),
  );

  const completed = await completeDigitalSignatureRecord(requested, {
    contractRef: 'CT-2026-001-ALT',
    contractTitle: 'Alteração Contratual',
    clientId: 'modelo-c1',
    clientName: 'Empresa Modelo Ltda',
    signerName: 'Carlos Oliveira',
    signerDoc: '111.222.333-44',
    signerEmail: 'carlos@modelo.com.br',
    signerIp: '::ffff:189.40.12.90',
    signedAtIso: '2026-05-14T14:15:30.000Z',
    userAgent: 'Mozilla/5.0 TestBrowser',
    consentAccepted: true,
    auditDocId: 'doc-audit-1',
    auditDocName: 'Auditoria-Assinatura-ASS-2026-0001.pdf',
  });

  assert.equal(completed.status, 'assinado');
  assert.equal(completed.protocolo, requested.protocolo);
  assert.equal(completed.token, requested.token);
  assert.equal(completed.signatarioIp, '189.40.12.90');
  assert.equal(completed.assinadoEmIso, '2026-05-14T14:15:30.000Z');
  assert.equal(completed.consentimentoAceito, true);
  assert.equal(completed.auditDocId, 'doc-audit-1');
  assert.equal(completed.hashSha256?.length, 64);

  const auditDoc = buildSignatureAuditDocumentItem({
    docId: 'doc-audit-1',
    clientId: 'modelo-c1',
    contractRef: 'CT-2026-001-ALT',
    contractTitle: 'Alteração Contratual',
    record: completed,
    aid: 'aud-sig-1',
    url: 'blob:test',
    sizeBytes: 12040,
    preferredDocTypeId: 'altcontratual',
  });

  assert.equal(auditDoc.id, 'doc-audit-1');
  assert.equal(auditDoc.cli, 'modelo-c1');
  assert.equal(auditDoc.cat, 'doc');
  assert.equal(auditDoc.tp, 'altcontratual');
  assert.equal(auditDoc.vis, true);
  assert.equal(auditDoc.ref, '2026-05-14');
  assert.ok(auditDoc.desc?.includes(requested.protocolo));
  assert.ok(auditDoc.desc?.includes('189.40.12.90'));
  assert.ok(auditDoc.desc?.includes('Carlos Oliveira'));
  assert.ok(formatSignatureTimestampBr('2026-05-14T14:15:30.000Z').includes('2026'));
});
