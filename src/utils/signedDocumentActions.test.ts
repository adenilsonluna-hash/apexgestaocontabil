import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import {
  removeSignedDocumentFromState,
  saveSignedDocumentToCompanyState,
} from './signedDocumentActions';
import type { DigitalSignatureAuditRecord, DocumentItem, SignedDocumentLogItem } from '../types/apex';

function makeSampleAudit(protocolo: string): DigitalSignatureAuditRecord {
  return {
    protocolo,
    status: 'assinado',
    metodo: 'a1',
    token: 'tok-123',
    solicitadoEmIso: '2026-11-23T15:00:00.000Z',
    solicitadoPor: 'Contador',
    signatarioNome: 'Contador Responsável',
    assinadoEmIso: '2026-11-23T15:00:00.000Z',
    signatarioIp: '127.0.0.1',
    hashSha256: 'abc123',
    signedDocId: 'doc-signed-1',
    signedDocName: 'Contrato-Assinado-A1.pdf',
    auditDocId: 'doc-audit-1',
    auditDocName: 'Auditoria-Assinatura.pdf',
    consentimentoAceito: true,
  };
}

test('removeSignedDocumentFromState removes signed doc, audit doc, log, portal notice, and reverts contract', () => {
  const base = createSeededState();
  const protocolo = 'ASS-2026-0001';
  const audit = makeSampleAudit(protocolo);

  const signedDoc: DocumentItem = {
    id: 'doc-signed-1',
    cli: base.c[0].id,
    nome: 'Contrato-Assinado-A1.pdf',
    aid: 'aid-signed-1',
    url: 'blob:signed',
    tam: 1024,
    tipo: 'doc',
    cat: 'doc',
    tp: 'ct',
    dir: 'r',
    ref: 'CT-01',
    desc: 'Assinado',
    vis: true,
    data: '2026-11-23',
    assinaturaDigital: audit,
  };

  const auditDoc: DocumentItem = {
    ...signedDoc,
    id: 'doc-audit-1',
    nome: 'Auditoria-Assinatura.pdf',
    aid: 'aid-audit-1',
  };

  const unrelatedDoc: DocumentItem = {
    ...signedDoc,
    id: 'doc-other-1',
    nome: 'Outro.pdf',
    aid: 'aid-other-1',
    assinaturaDigital: undefined,
  };

  const logEntry: SignedDocumentLogItem = {
    id: 'log-1',
    protocolo,
    clientId: base.c[0].id,
    clientName: base.c[0].nome,
    sourceDocName: 'Contrato.pdf',
    signedDocId: 'doc-signed-1',
    signedDocName: 'Contrato-Assinado-A1.pdf',
    auditDocId: 'doc-audit-1',
    auditDocName: 'Auditoria-Assinatura.pdf',
    metodo: 'a1',
    signatarioNome: 'Contador Responsável',
    assinadoEmIso: '2026-11-23T15:00:00.000Z',
    signatarioIp: '127.0.0.1',
    hashSha256: 'abc123',
  };

  const stateWithSigned = {
    ...base,
    d: [signedDoc, auditDoc, unrelatedDoc],
    signedDocuments: [logEntry],
    generatedContracts: base.generatedContracts.map((gc, idx) =>
      idx === 0 ? { ...gc, status: 'assinado' as const, assinaturaDigital: audit } : gc,
    ),
    m: base.m.map((mc, idx) => (idx === 0 ? { ...mc, assinaturaDigital: audit } : mc)),
    clientMessages: [
      {
        id: 'msg-1',
        cli: base.c[0].id,
        senderRole: 'contador' as const,
        senderName: 'Contador',
        topic: 'documento' as const,
        refLabel: protocolo,
        text: 'Documento disponível',
        createdAt: 1000,
      },
      {
        id: 'msg-keep',
        cli: base.c[0].id,
        senderRole: 'cliente' as const,
        senderName: 'Cliente',
        topic: 'geral' as const,
        text: 'Mensagem comum',
        createdAt: 2000,
      },
    ],
  };

  const res = removeSignedDocumentFromState(stateWithSigned, {
    protocolo,
    logId: 'log-1',
  });

  assert.equal(res.removedLogCount, 1);
  assert.equal(res.removedDocCount, 2);
  assert.deepEqual(res.removedAids.sort(), ['aid-audit-1', 'aid-signed-1']);
  assert.equal(res.nextState.d.length, 1);
  assert.equal(res.nextState.d[0].id, 'doc-other-1');
  assert.equal(res.nextState.signedDocuments?.length, 0);
  if (res.nextState.generatedContracts.length > 0) {
    assert.equal(res.nextState.generatedContracts[0].status, 'aguardando_assinatura');
    assert.equal(res.nextState.generatedContracts[0].assinaturaDigital, undefined);
  }
  if (res.nextState.m.length > 0) {
    assert.equal(res.nextState.m[0].assinaturaDigital, undefined);
  }
  assert.equal(res.nextState.clientMessages?.length, 1);
  assert.equal(res.nextState.clientMessages?.[0].id, 'msg-keep');
});

test('saveSignedDocumentToCompanyState archives unlinked signed PDF and updates log', () => {
  const base = createSeededState();
  const company = base.c[0];
  const protocolo = 'ASS-2026-0009';
  const audit = makeSampleAudit(protocolo);

  const initialState = {
    ...base,
    d: [],
    signedDocuments: [
      {
        id: 'log-avulso',
        protocolo,
        clientName: 'Documento Avulso',
        sourceDocName: 'Avulso.pdf',
        signedDocName: 'Avulso-Assinado-A1.pdf',
        auditDocName: 'Auditoria.pdf',
        metodo: 'a1' as const,
        signatarioNome: 'Contador',
        assinadoEmIso: '2026-11-23T15:10:00.000Z',
        signatarioIp: '127.0.0.1',
        hashSha256: 'hash-9',
      },
    ],
  };

  const next = saveSignedDocumentToCompanyState(initialState, {
    companyId: company.id,
    protocolo,
    signedDocId: 'new-signed-doc',
    signedAid: 'new-signed-aid',
    signedUrl: 'idb://new-signed-aid',
    signedFileName: 'Avulso-Assinado-A1.pdf',
    signedSizeBytes: 2048,
    auditDocId: 'new-audit-doc',
    auditAid: 'new-audit-aid',
    auditUrl: 'idb://new-audit-aid',
    auditSizeBytes: 1024,
    auditRecord: audit,
    contractRef: 'Avulso',
    contractTitle: 'Avulso.pdf',
    todayIso: '2026-11-23',
  });

  assert.equal(next.d.length, 2);
  assert.equal(next.d[0].id, 'new-signed-doc');
  assert.equal(next.d[0].cli, company.id);
  assert.equal(next.signedDocuments?.[0].clientId, company.id);
  assert.equal(next.signedDocuments?.[0].clientName, company.nome);
  assert.equal(next.signedDocuments?.[0].signedDocId, 'new-signed-doc');

  // Idempotent if called again with same protocol/doc
  const nextAgain = saveSignedDocumentToCompanyState(next, {
    companyId: company.id,
    protocolo,
    signedDocId: 'new-signed-doc',
    signedAid: 'new-signed-aid',
    signedUrl: 'idb://new-signed-aid',
    signedFileName: 'Avulso-Assinado-A1.pdf',
    signedSizeBytes: 2048,
    auditDocId: 'new-audit-doc',
    auditAid: 'new-audit-aid',
    auditUrl: 'idb://new-audit-aid',
    auditSizeBytes: 1024,
    auditRecord: audit,
    contractRef: 'Avulso',
    contractTitle: 'Avulso.pdf',
    todayIso: '2026-11-23',
  });
  assert.equal(nextAgain.d.length, 2);
});
