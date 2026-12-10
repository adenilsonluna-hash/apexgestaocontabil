import test from 'node:test';
import assert from 'node:assert/strict';
import type { DigitalSignatureAuditRecord, SignaturePlacement } from '../types/apex';
import { createSeededState } from './finance';
import { validateA3Certificate } from './certificateValidity';
import {
  applyStudioBatchSuccessToState,
  buildSimpleZipBytes,
  evaluateStudioBatchReadiness,
  executeStudioBatchSigning,
  type StudioBatchQueueItem,
} from './studioBatchSigning';

const SHARED_PLACEMENT: SignaturePlacement = {
  page: 1,
  xPercent: 55,
  yPercent: 80,
  widthPercent: 38,
  heightPercent: 10.5,
};

test('evaluateStudioBatchReadiness requires files, valid certificate, saved placement, and A3 credentials', () => {
  const now = new Date('2026-11-23T12:00:00.000Z');
  const validA3 = validateA3Certificate({ signerName: 'Adenilson', validToIso: '2027-11-23' }, now);
  const expiredA3 = validateA3Certificate({ signerName: 'Adenilson', validToIso: '2025-11-23' }, now);

  // No files selected
  assert.equal(
    evaluateStudioBatchReadiness({
      companyId: 'c1',
      selectedCount: 0,
      certificateMode: 'a1',
      hasSelectedA1: true,
      placement: SHARED_PLACEMENT,
      savedPlacement: { ...SHARED_PLACEMENT },
    }).ready,
    false,
  );

  // Unsaved placement blocks batch
  assert.equal(
    evaluateStudioBatchReadiness({
      companyId: 'c1',
      selectedCount: 3,
      certificateMode: 'a1',
      hasSelectedA1: true,
      placement: SHARED_PLACEMENT,
      savedPlacement: null,
    }).ready,
    false,
  );

  // Expired certificate blocks batch
  const blocked = evaluateStudioBatchReadiness({
    companyId: 'c1',
    selectedCount: 2,
    certificateMode: 'a3',
    hasSelectedA1: false,
    certificateValidity: expiredA3,
    placement: SHARED_PLACEMENT,
    savedPlacement: { ...SHARED_PLACEMENT },
    a3SignerName: 'Adenilson',
    a3Provider: 'token_usb_pkcs11',
    a3Pin: '1234',
  });
  assert.equal(blocked.ready, false);
  assert.match(blocked.reason || '', /venceu em/i);

  // Complete A3 batch is ready
  assert.equal(
    evaluateStudioBatchReadiness({
      companyId: 'c1',
      selectedCount: 2,
      certificateMode: 'a3',
      hasSelectedA1: false,
      certificateValidity: validA3,
      placement: SHARED_PLACEMENT,
      savedPlacement: { ...SHARED_PLACEMENT },
      a3SignerName: 'Adenilson',
      a3Provider: 'token_usb_pkcs11',
      a3Pin: '1234',
    }).ready,
    true,
  );
});

test('executeStudioBatchSigning signs multiple files sequentially with shared placement and isolates individual errors', async () => {
  const order: string[] = [];
  const state = createSeededState();
  const modelo = state.c.find((c) => !c.isSelfOffice)!;
  const genContract = state.generatedContracts[0];

  const queue: StudioBatchQueueItem[] = [
    {
      id: `gct:${genContract.id}`,
      kind: 'generated_contract',
      recordId: genContract.id,
      fileName: `Contrato-${genContract.numero}.pdf`,
      label: 'Contrato 1',
      contractRef: genContract.numero,
      contractTitle: genContract.titulo,
    },
    {
      id: 'local:corrupt',
      kind: 'local_pdf',
      recordId: 'local:corrupt',
      fileName: 'Corrompido.pdf',
      label: 'Corrompido.pdf',
      contractRef: 'Corrompido',
      contractTitle: 'Corrompido.pdf',
      localBytes: new Uint8Array([1, 2, 3]), // intentionally too short -> error
    },
    {
      id: 'local:ok',
      kind: 'local_pdf',
      recordId: 'local:ok',
      fileName: 'Procuracao.pdf',
      label: 'Procuracao.pdf',
      contractRef: 'Procuracao',
      contractTitle: 'Procuracao.pdf',
      localBytes: new Uint8Array(64).fill(65),
    },
  ];

  let idSeq = 1;
  const result = await executeStudioBatchSigning(queue, {
    companyId: modelo.id,
    companyName: modelo.nome,
    companyDoc: modelo.doc,
    certMode: 'a1',
    sharedPlacement: SHARED_PLACEMENT,
    existingProtocolCount: 10,
    requestedBy: 'Administrador',
    preferredDocTypeId: 'altcontratual',
    todayIso: '2026-11-23',
    resolveItemBytes: async (item) => {
      order.push(`resolve:${item.fileName}`);
      return item.localBytes || new Uint8Array(64).fill(66);
    },
    signItemBytes: async ({ item, protocolo, token, placement }) => {
      order.push(`sign:${item.fileName}`);
      assert.deepEqual(placement, SHARED_PLACEMENT);
      const record: DigitalSignatureAuditRecord = {
        protocolo,
        status: 'assinado',
        metodo: 'a1',
        token,
        solicitadoEmIso: '2026-11-23T12:00:00.000Z',
        solicitadoPor: 'Administrador',
        signatarioNome: 'Dr. Adenilson Luna',
        assinadoEmIso: '2026-11-23T12:00:00.000Z',
        signatarioIp: '127.0.0.1',
        hashSha256: 'abc123',
        placement,
        consentimentoAceito: true,
      };
      return {
        signedPdfBlob: new Blob([new Uint8Array(80)], { type: 'application/pdf' }),
        signerName: 'Dr. Adenilson Luna',
        issuerLabel: 'AC Homologacao',
        auditRecord: record,
        finalPlacement: placement,
      };
    },
    generateAuditPdf: async ({ record }) => ({
      blob: new Blob([new Uint8Array(40)], { type: 'application/pdf' }),
      filename: `Auditoria-${record.protocolo}.pdf`,
    }),
    storeBlob: async (aid, blob) => ({
      aid,
      url: `blob:${aid}`,
      sizeBytes: blob.size,
    }),
    createId: () => `id-${idSeq++}`,
  });

  // Strict sequential order preserved
  assert.deepEqual(order, [
    `resolve:Contrato-${genContract.numero}.pdf`,
    `sign:Contrato-${genContract.numero}.pdf`,
    'resolve:Corrompido.pdf',
    'resolve:Procuracao.pdf',
    'sign:Procuracao.pdf',
  ]);
  assert.equal(result.total, 3);
  assert.equal(result.succeeded.length, 2);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].item.fileName, 'Corrompido.pdf');
  assert.equal(result.succeeded[0].protocolo, 'ASS-2026-0011');
  assert.equal(result.succeeded[1].protocolo, 'ASS-2026-0012');

  // Atomic state commit updates generatedContracts, documents, and signedDocuments log
  const updated = applyStudioBatchSuccessToState(state, result.succeeded);
  assert.equal(updated.generatedContracts[0].status, 'assinado');
  assert.equal(
    (updated.signedDocuments || []).length,
    (state.signedDocuments || []).length + 2,
  );
  assert.equal(updated.d.length, state.d.length + 4); // 2 signed PDFs + 2 audit PDFs
});

test('buildSimpleZipBytes creates a valid PKZIP archive with unique filenames', () => {
  const zip = buildSimpleZipBytes([
    { name: 'Contrato-Assinado-A1.pdf', bytes: new TextEncoder().encode('%PDF-1.7-A') },
    { name: 'Contrato-Assinado-A1.pdf', bytes: new TextEncoder().encode('%PDF-1.7-B') },
  ]);

  // Starts with PK\x03\x04 local file header signature
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);

  // Contains End of Central Directory signature PK\x05\x06 at tail - 22
  const eocdOffset = zip.length - 22;
  assert.equal(zip[eocdOffset], 0x50);
  assert.equal(zip[eocdOffset + 1], 0x4b);
  assert.equal(zip[eocdOffset + 2], 0x05);
  assert.equal(zip[eocdOffset + 3], 0x06);

  // Deduplicated second entry name should appear in archive
  const asText = new TextDecoder('latin1').decode(zip);
  assert.ok(asText.includes('Contrato-Assinado-A1.pdf'));
  assert.ok(asText.includes('Contrato-Assinado-A1-2.pdf'));
});
