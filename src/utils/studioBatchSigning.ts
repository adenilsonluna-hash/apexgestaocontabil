import type {
  AppState,
  DigitalSignatureAuditRecord,
  DocumentItem,
  SignaturePlacement,
  SignedDocumentLogItem,
} from '../types/apex';
import type { CertificateValidityReport } from './certificateValidity';
import { arePlacementsEqual } from './a3PlacementCoords';
import {
  buildSignatureAuditDocumentItem,
  generateSignatureProtocol,
  generateSignatureToken,
} from './digitalSignature';
import { buildStudioSignedFilename, StudioSelectableDocument } from './signingStudio';

export type StudioBatchQueueItemKind =
  | 'generated_contract'
  | 'monthly_contract'
  | 'client_pdf'
  | 'local_pdf';

export type StudioBatchItemStatus = 'pendente' | 'assinando' | 'assinado' | 'erro';

export interface StudioBatchQueueItem {
  /** Stable key: e.g. `gct:<id>`, `mct:<id>`, `doc:<id>`, or `local:<id>` */
  id: string;
  kind: StudioBatchQueueItemKind;
  recordId: string;
  fileName: string;
  label: string;
  contractRef: string;
  contractTitle: string;
  sourceDocTypeId?: string;
  companyDoc?: StudioSelectableDocument;
  localBytes?: Uint8Array;
  fileSizeBytes?: number;
}

export interface StudioBatchItemExecutionState {
  itemId: string;
  status: StudioBatchItemStatus;
  protocolo?: string;
  signedFileName?: string;
  signedPdfBlob?: Blob;
  auditFileName?: string;
  auditPdfBlob?: Blob;
  error?: string;
}

export interface StudioBatchSignSuccess {
  item: StudioBatchQueueItem;
  protocolo: string;
  signedFileName: string;
  signedPdfBlob: Blob;
  auditFileName: string;
  auditPdfBlob: Blob;
  auditRecord: DigitalSignatureAuditRecord;
  signedDocItem: DocumentItem;
  auditDocItem: DocumentItem;
  logItem: SignedDocumentLogItem;
}

export interface StudioBatchSignFailure {
  item: StudioBatchQueueItem;
  error: string;
}

export interface StudioBatchExecutionResult {
  total: number;
  succeeded: StudioBatchSignSuccess[];
  failed: StudioBatchSignFailure[];
}

export interface StudioBatchProgress {
  currentIndex: number;
  total: number;
  currentFileName: string;
  completedCount: number;
  failedCount: number;
}

export interface StudioBatchReadinessResult {
  ready: boolean;
  reason?: string;
}

/**
 * Evaluates whether a batch signing run can start under the shared studio configuration.
 */
export function evaluateStudioBatchReadiness(params: {
  companyId: string;
  selectedCount: number;
  certificateMode: 'a1' | 'a3';
  hasSelectedA1: boolean;
  certificateValidity?: CertificateValidityReport | null;
  placement: SignaturePlacement;
  savedPlacement: SignaturePlacement | null;
  a3SignerName?: string;
  a3Provider?: 'token_usb_pkcs11' | 'assinador_serpro' | 'gov_br_externo';
  a3Pin?: string;
}): StudioBatchReadinessResult {
  if (!params.companyId) {
    return { ready: false, reason: 'Selecione uma empresa.' };
  }
  if (params.selectedCount <= 0) {
    return {
      ready: false,
      reason: 'Selecione pelo menos um documento da empresa ou envie arquivos PDF para o lote.',
    };
  }
  if (params.certificateMode === 'a1' && !params.hasSelectedA1) {
    return { ready: false, reason: 'Selecione ou hospede um Certificado A1.' };
  }
  if (params.certificateValidity && !params.certificateValidity.canSign) {
    return { ready: false, reason: params.certificateValidity.message };
  }
  if (!params.savedPlacement || !arePlacementsEqual(params.placement, params.savedPlacement)) {
    return {
      ready: false,
      reason:
        'Escolha e salve o local da assinatura sobre a página do PDF antes de iniciar o lote.',
    };
  }
  if (params.certificateMode === 'a3') {
    if (!params.a3SignerName?.trim()) {
      return { ready: false, reason: 'Informe o nome do titular do Certificado A3.' };
    }
    if (params.a3Provider !== 'gov_br_externo' && (params.a3Pin || '').trim().length < 4) {
      return { ready: false, reason: 'Informe o PIN do Token A3 (mínimo 4 caracteres).' };
    }
  }
  return { ready: true };
}

/**
 * Converts a company selectable document into a uniform batch queue item.
 */
export function companyDocToBatchQueueItem(doc: StudioSelectableDocument): StudioBatchQueueItem {
  return {
    id: doc.id,
    kind: doc.kind,
    recordId: doc.recordId,
    fileName: doc.fileName,
    label: doc.label,
    contractRef: doc.contractRef,
    contractTitle: doc.contractTitle,
    sourceDocTypeId: doc.documentItem?.tp,
    companyDoc: doc,
  };
}

export interface StudioBatchOrchestratorDeps {
  companyId: string;
  companyName: string;
  companyDoc?: string;
  certMode: 'a1' | 'a3';
  sharedPlacement: SignaturePlacement;
  existingProtocolCount: number;
  requestedBy: string;
  preferredDocTypeId: string;
  todayIso: string;
  resolveItemBytes: (item: StudioBatchQueueItem) => Promise<Uint8Array>;
  signItemBytes: (params: {
    item: StudioBatchQueueItem;
    pdfBytes: Uint8Array;
    protocolo: string;
    token: string;
    placement: SignaturePlacement;
  }) => Promise<{
    signedPdfBlob: Blob;
    signerName: string;
    issuerLabel: string;
    auditRecord: DigitalSignatureAuditRecord;
    finalPlacement: SignaturePlacement;
    cmsSignatureBase64?: string;
  }>;
  generateAuditPdf: (params: {
    contractRef: string;
    contractTitle: string;
    clientName: string;
    clientDoc?: string;
    record: DigitalSignatureAuditRecord;
  }) => Promise<{ blob: Blob; filename: string }>;
  storeBlob: (
    aid: string,
    blob: Blob,
  ) => Promise<{ aid: string; url: string; sizeBytes: number }>;
  createId: () => string;
  onProgress?: (progress: StudioBatchProgress) => void;
  onItemStateChange?: (state: StudioBatchItemExecutionState) => void;
}

/**
 * Signs multiple queued documents strictly sequentially using the same shared
 * certificate configuration and PDF placement coordinates.
 * Errors on an individual document are recorded without aborting the remaining items.
 */
export async function executeStudioBatchSigning(
  items: StudioBatchQueueItem[],
  deps: StudioBatchOrchestratorDeps,
): Promise<StudioBatchExecutionResult> {
  const succeeded: StudioBatchSignSuccess[] = [];
  const failed: StudioBatchSignFailure[] = [];
  const total = items.length;

  for (let i = 0; i < total; i++) {
    const item = items[i];
    deps.onProgress?.({
      currentIndex: i + 1,
      total,
      currentFileName: item.fileName,
      completedCount: succeeded.length,
      failedCount: failed.length,
    });
    deps.onItemStateChange?.({
      itemId: item.id,
      status: 'assinando',
    });

    try {
      const pdfBytes = await deps.resolveItemBytes(item);
      if (!pdfBytes || pdfBytes.length < 32) {
        throw new Error('Arquivo PDF vazio ou inválido.');
      }

      const protocolo = generateSignatureProtocol(
        deps.existingProtocolCount + succeeded.length,
        new Date().toISOString(),
      );
      const token = generateSignatureToken();
      const signedFileName = buildStudioSignedFilename(item.fileName, deps.certMode);
      const signedDocId = deps.createId();
      const auditDocId = deps.createId();

      const signedRes = await deps.signItemBytes({
        item,
        pdfBytes,
        protocolo,
        token,
        placement: deps.sharedPlacement,
      });

      const auditRecord: DigitalSignatureAuditRecord = {
        ...signedRes.auditRecord,
        protocolo,
        token,
        placement: signedRes.finalPlacement,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
      };

      const { blob: auditPdfBlob, filename: auditFileName } = await deps.generateAuditPdf({
        contractRef: item.contractRef,
        contractTitle: item.contractTitle,
        clientName: deps.companyName,
        clientDoc: deps.companyDoc,
        record: auditRecord,
      });
      auditRecord.auditDocName = auditFileName;

      const storedSigned = await deps.storeBlob(`sigpdf-${deps.createId()}`, signedRes.signedPdfBlob);
      const storedAudit = await deps.storeBlob(`sigaud-${deps.createId()}`, auditPdfBlob);
      const signedDateOnly = (auditRecord.assinadoEmIso || deps.todayIso).slice(0, 10);
      const targetDocTypeId = item.sourceDocTypeId || deps.preferredDocTypeId;

      const signedDocItem: DocumentItem = {
        id: signedDocId,
        cli: deps.companyId,
        nome: signedFileName,
        aid: storedSigned.aid,
        url: storedSigned.url,
        tam: storedSigned.sizeBytes,
        cat: 'doc',
        tp: targetDocTypeId,
        dir: 'e',
        ref: signedDateOnly,
        desc: `Assinado em lote (Certificado ${deps.certMode.toUpperCase()}) · Protocolo ${protocolo} · ${signedRes.signerName}`,
        data: signedDateOnly,
        vis: true,
        assinaturaDigital: auditRecord,
      };

      const auditDocItem = buildSignatureAuditDocumentItem({
        docId: auditDocId,
        clientId: deps.companyId,
        contractRef: item.contractRef,
        contractTitle: item.contractTitle,
        record: auditRecord,
        aid: storedAudit.aid,
        url: storedAudit.url,
        sizeBytes: storedAudit.sizeBytes,
        preferredDocTypeId: targetDocTypeId,
      });

      const logItem: SignedDocumentLogItem = {
        id: deps.createId(),
        protocolo,
        clientId: deps.companyId,
        clientName: deps.companyName,
        sourceDocId: item.kind === 'client_pdf' ? item.recordId : undefined,
        sourceDocName: item.fileName,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: auditFileName,
        metodo: deps.certMode,
        signatarioNome: signedRes.signerName,
        signatarioDoc: auditRecord.signatarioDoc,
        certificadoCn: auditRecord.certificadoCn,
        certificadoEmissor: signedRes.issuerLabel,
        certificadoSerial: auditRecord.certificadoSerial,
        assinadoEmIso: auditRecord.assinadoEmIso || new Date().toISOString(),
        signatarioIp: auditRecord.signatarioIp || '127.0.0.1',
        hashSha256: auditRecord.hashSha256 || '',
        cmsSignatureBase64: signedRes.cmsSignatureBase64,
        placement: signedRes.finalPlacement,
      };

      succeeded.push({
        item,
        protocolo,
        signedFileName,
        signedPdfBlob: signedRes.signedPdfBlob,
        auditFileName,
        auditPdfBlob,
        auditRecord,
        signedDocItem,
        auditDocItem,
        logItem,
      });

      deps.onItemStateChange?.({
        itemId: item.id,
        status: 'assinado',
        protocolo,
        signedFileName,
        signedPdfBlob: signedRes.signedPdfBlob,
        auditFileName,
        auditPdfBlob,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Falha ao assinar documento no lote.';
      failed.push({ item, error: message });
      deps.onItemStateChange?.({
        itemId: item.id,
        status: 'erro',
        error: message,
      });
    }
  }

  deps.onProgress?.({
    currentIndex: total,
    total,
    currentFileName: '',
    completedCount: succeeded.length,
    failedCount: failed.length,
  });

  return { total, succeeded, failed };
}

/**
 * Pure reducer that commits all successfully signed batch entries atomically into AppState.
 */
export function applyStudioBatchSuccessToState(
  prev: AppState,
  entries: StudioBatchSignSuccess[],
): AppState {
  if (entries.length === 0) return prev;

  const genUpdates = new Map<string, StudioBatchSignSuccess>();
  const monthlyUpdates = new Map<string, StudioBatchSignSuccess>();
  const docUpdates = new Map<string, DigitalSignatureAuditRecord>();
  const appendedDocs: DocumentItem[] = [];
  const appendedLogs: SignedDocumentLogItem[] = [];

  for (const entry of entries) {
    if (entry.item.kind === 'generated_contract') {
      genUpdates.set(entry.item.recordId, entry);
    } else if (entry.item.kind === 'monthly_contract') {
      monthlyUpdates.set(entry.item.recordId, entry);
    } else if (entry.item.kind === 'client_pdf') {
      docUpdates.set(entry.item.recordId, entry.auditRecord);
    }
    appendedDocs.push(entry.signedDocItem, entry.auditDocItem);
    appendedLogs.push(entry.logItem);
  }

  return {
    ...prev,
    generatedContracts:
      genUpdates.size > 0
        ? (prev.generatedContracts || []).map((c) => {
            const match = genUpdates.get(c.id);
            if (!match) return c;
            const dateOnly = (
              match.auditRecord.assinadoEmIso || new Date().toISOString()
            ).slice(0, 10);
            return {
              ...c,
              status: 'assinado',
              docId: match.signedDocItem.id,
              assinanteCliente: match.auditRecord.signatarioNome,
              assinadoPorClienteEm: dateOnly,
              assinadoPorContadorEm: dateOnly,
              assinaturaDigital: match.auditRecord,
            };
          })
        : prev.generatedContracts,
    m:
      monthlyUpdates.size > 0
        ? (prev.m || []).map((m) => {
            const match = monthlyUpdates.get(m.id);
            if (!match) return m;
            return { ...m, assinaturaDigital: match.auditRecord };
          })
        : prev.m,
    d: [
      ...(prev.d || []).map((doc) => {
        const updatedSig = docUpdates.get(doc.id);
        return updatedSig ? { ...doc, assinaturaDigital: updatedSig } : doc;
      }),
      ...appendedDocs,
    ],
    signedDocuments: [...appendedLogs.reverse(), ...(prev.signedDocuments || [])],
  };
}

// =============================================================================
// Zero-dependency Standard ZIP Builder (STORE method, RFC/PKWARE compliant)
// =============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function deduplicateZipEntryName(rawName: string, usedNames: Set<string>): string {
  const sanitized = (rawName || 'documento.pdf').replace(/[\\/:*?"<>|]+/g, '_');
  if (!usedNames.has(sanitized)) {
    usedNames.add(sanitized);
    return sanitized;
  }
  const dot = sanitized.lastIndexOf('.');
  const base = dot > 0 ? sanitized.slice(0, dot) : sanitized;
  const ext = dot > 0 ? sanitized.slice(dot) : '';
  let idx = 2;
  while (usedNames.has(`${base}-${idx}${ext}`)) idx++;
  const unique = `${base}-${idx}${ext}`;
  usedNames.add(unique);
  return unique;
}

/**
 * Packs multiple binary files into a standards-compliant uncompressed ZIP archive
 * so users can download all batch-signed PDFs in a single click across any browser.
 */
export function buildSimpleZipBytes(
  files: Array<{ name: string; bytes: Uint8Array }>,
): Uint8Array {
  const encoder = new TextEncoder();
  const usedNames = new Set<string>();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const safeName = deduplicateZipEntryName(file.name, usedNames);
    const nameBytes = encoder.encode(safeName);
    const data = file.bytes;
    const crc = computeCrc32(data);

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression: STORE (0)
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5421, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, data);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true); // Local header offset
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of localChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  for (const chunk of centralChunks) {
    result.set(chunk, pos);
    pos += chunk.length;
  }
  result.set(eocd, pos);
  return result;
}
