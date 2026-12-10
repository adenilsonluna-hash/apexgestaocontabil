import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import {
  applyBatchSignedItemsToState,
  collectBatchSignableItems,
  countExistingSignatureProtocols,
  executeBatchA1Signing,
  pruneBatchSelection,
  toggleBatchSelection,
  toggleSelectAllBatch,
} from './batchSigning';
import { HostedA1CertificateMeta } from '../types/apex';

const MOCK_A1_CERT: HostedA1CertificateMeta = {
  id: 'a1-test-1',
  label: 'Certificado Escritório A1',
  fileName: 'escritorio.pfx',
  subjectCn: 'Adenilson de Lima Luna:88586235253',
  documentNumber: '885.862.352-53',
  issuerCn: 'AC Homologacao APEX',
  serialNumber: 'ABCDEF123456',
  validFromIso: '2026-01-01T00:00:00.000Z',
  validToIso: '2027-01-01T00:00:00.000Z',
  fingerprintSha256: '1122334455667788',
  uploadedAtIso: '2026-01-01T00:00:00.000Z',
  isDefault: true,
};

test('collectBatchSignableItems finds pending generated & monthly contracts and unsigned PDFs while excluding signed & audit PDFs', () => {
  const state = createSeededState();
  const modeloClient = state.c.find((c) => !c.isSelfOffice)!;

  // Add one unsigned PDF, one already-signed PDF, and one audit PDF
  state.d.push(
    {
      id: 'doc-unsigned-pdf',
      cli: modeloClient.id,
      nome: 'Aditivo-Contratual.pdf',
      aid: 'aid-1',
      url: 'blob:1',
      tam: 1200,
      cat: 'doc',
      tp: 'altcontratual',
      dir: 'e',
      data: '2026-11-22',
      vis: true,
    },
    {
      id: 'doc-signed-pdf',
      cli: modeloClient.id,
      nome: 'Procuracao-Assinado-A1.pdf',
      aid: 'aid-2',
      url: 'blob:2',
      tam: 1400,
      cat: 'doc',
      tp: 'outros',
      dir: 'e',
      data: '2026-11-22',
      vis: true,
      assinaturaDigital: {
        protocolo: 'ASS-2026-0099',
        status: 'assinado',
        metodo: 'a1',
        token: 'TK99',
        solicitadoEmIso: '2026-11-22T10:00:00.000Z',
        solicitadoPor: 'Admin',
        signatarioNome: 'Adenilson',
      },
    },
    {
      id: 'doc-audit-pdf',
      cli: modeloClient.id,
      nome: 'Auditoria-Assinatura-ASS-2026-0099.pdf',
      aid: 'aid-3',
      url: 'blob:3',
      tam: 900,
      cat: 'doc',
      tp: 'outros',
      dir: 'e',
      data: '2026-11-22',
      vis: true,
    },
  );

  const items = collectBatchSignableItems(state, { clientId: modeloClient.id });
  const kinds = items.map((i) => i.kind);
  assert.ok(kinds.includes('generated_contract'), 'should include seeded pending generated contract');
  assert.ok(kinds.includes('monthly_contract'), 'should include seeded pending monthly contract');
  assert.ok(kinds.includes('client_pdf'), 'should include unsigned client PDF');
  assert.equal(
    items.some((i) => i.recordId === 'doc-signed-pdf'),
    false,
    'must exclude already signed PDF',
  );
  assert.equal(
    items.some((i) => i.recordId === 'doc-audit-pdf'),
    false,
    'must exclude generated audit PDF',
  );
});

test('batch selection helpers toggle, select-all, deselect-all, and prune stale keys cleanly', () => {
  let sel = toggleBatchSelection([], 'gct:1');
  assert.deepEqual(sel, ['gct:1']);
  sel = toggleBatchSelection(sel, 'mct:2');
  assert.deepEqual(sel, ['gct:1', 'mct:2']);
  sel = toggleBatchSelection(sel, 'gct:1');
  assert.deepEqual(sel, ['mct:2']);

  const allKeys = ['gct:1', 'mct:2', 'doc:3'];
  sel = toggleSelectAllBatch(sel, allKeys);
  assert.deepEqual(sel.sort(), allKeys.slice().sort());

  // Calling again when all are selected clears those keys
  sel = toggleSelectAllBatch(sel, allKeys);
  assert.deepEqual(sel, []);

  // Pruning removes stale keys
  assert.deepEqual(pruneBatchSelection(['gct:1', 'mct:99'], ['gct:1', 'doc:3']), ['gct:1']);
});

test('executeBatchA1Signing signs multiple pending contracts sequentially and applyBatchSignedItemsToState updates AppState atomically', async () => {
  const state = createSeededState();
  const modeloClient = state.c.find((c) => !c.isSelfOffice)!;
  const items = collectBatchSignableItems(state, { clientId: modeloClient.id });
  assert.ok(items.length >= 2, 'seeded client should have at least 2 pending contracts');

  let idSeq = 1;
  const progressEvents: number[] = [];

  const result = await executeBatchA1Signing(items, {
    certificate: MOCK_A1_CERT,
    existingProtocolCount: countExistingSignatureProtocols(state),
    requestedBy: 'Adenilson de Lima Luna',
    preferredDocTypeId: 'altcontratual',
    todayIso: '2026-11-22',
    resolvePdfBytes: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
    signPdfWithA1: async ({ protocol }) => ({
      signedPdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]),
      cmsSignatureBase64: 'TUlJRw==',
      sha256Hex: `SHA256-${protocol}`,
      signedAtIso: '2026-11-22T15:00:00.000Z',
      signerIp: '127.0.0.1',
      certificate: MOCK_A1_CERT,
      placement: { page: 1, xPercent: 57, yPercent: 83, widthPercent: 38, heightPercent: 10 },
    }),
    generateAuditPdf: async ({ record }) => ({
      blob: new Blob(['%PDF-audit'], { type: 'application/pdf' }),
      filename: `Auditoria-Assinatura-${record.protocolo}.pdf`,
    }),
    storeBlob: async (aid, blob) => ({
      aid,
      url: `blob:test/${aid}`,
      sizeBytes: blob.size,
    }),
    createId: () => `id-${idSeq++}`,
    onProgress: (p) => progressEvents.push(p.completedCount),
  });

  assert.equal(result.failed.length, 0);
  assert.equal(result.succeeded.length, items.length);
  assert.notEqual(
    result.succeeded[0].protocolo,
    result.succeeded[1].protocolo,
    'each signed document in the batch must get a unique protocol',
  );
  assert.ok(progressEvents.length >= items.length);

  const nextState = applyBatchSignedItemsToState(state, result.succeeded);

  // Pending items for this client should now be 0!
  const remaining = collectBatchSignableItems(nextState, { clientId: modeloClient.id });
  assert.equal(remaining.length, 0, 'all selected contracts should now be marked signed');

  // Signed PDF + Audit PDF added for each contract
  assert.equal(nextState.d.length, state.d.length + items.length * 2);
  assert.equal((nextState.signedDocuments || []).length, items.length);

  // Generated contract marked assinado with A1 audit record
  const signedGct = nextState.generatedContracts.find((c) => c.id === 'modelo-gct-1')!;
  assert.equal(signedGct.status, 'assinado');
  assert.equal(signedGct.assinaturaDigital?.metodo, 'a1');

  // Monthly contract marked assinado with A1 audit record
  const signedMct = nextState.m.find((m) => m.cli === modeloClient.id)!;
  assert.equal(signedMct.assinaturaDigital?.status, 'assinado');
  assert.equal(signedMct.assinaturaDigital?.metodo, 'a1');
});

test('executeBatchA1Signing continues processing remaining items if one item fails', async () => {
  const state = createSeededState();
  const modeloClient = state.c.find((c) => !c.isSelfOffice)!;
  const items = collectBatchSignableItems(state, { clientId: modeloClient.id });
  assert.ok(items.length >= 2);

  let idSeq = 1;
  const result = await executeBatchA1Signing(items, {
    certificate: MOCK_A1_CERT,
    existingProtocolCount: 0,
    requestedBy: 'Admin',
    preferredDocTypeId: 'outros',
    todayIso: '2026-11-22',
    resolvePdfBytes: async (item) => {
      if (item.key === items[0].key) {
        throw new Error('PDF corrompido');
      }
      return new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    },
    signPdfWithA1: async ({ protocol }) => ({
      signedPdfBytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      cmsSignatureBase64: 'TUlJRw==',
      sha256Hex: `SHA-${protocol}`,
      signedAtIso: '2026-11-22T15:00:00.000Z',
      signerIp: '127.0.0.1',
      certificate: MOCK_A1_CERT,
      placement: { page: 1, xPercent: 57, yPercent: 83, widthPercent: 38, heightPercent: 10 },
    }),
    generateAuditPdf: async ({ record }) => ({
      blob: new Blob(['%PDF-audit'], { type: 'application/pdf' }),
      filename: `Auditoria-Assinatura-${record.protocolo}.pdf`,
    }),
    storeBlob: async (aid, blob) => ({ aid, url: `blob:${aid}`, sizeBytes: blob.size }),
    createId: () => `id-${idSeq++}`,
  });

  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].error, 'PDF corrompido');
  assert.equal(result.succeeded.length, items.length - 1);
});
