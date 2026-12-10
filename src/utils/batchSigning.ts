import {
  AppState,
  Client,
  Contract,
  DigitalSignatureAuditRecord,
  DocumentItem,
  GeneratedContractRecord,
  HostedA1CertificateMeta,
  SignedDocumentLogItem,
} from '../types/apex';
import { getContractTemplateMeta } from './contractTemplates';
import {
  buildSignatureAuditDocumentItem,
  generateSignatureProtocol,
  generateSignatureToken,
} from './digitalSignature';

export type BatchSignItemKind = 'generated_contract' | 'monthly_contract' | 'client_pdf';

export interface BatchSignableItem {
  /** Stable unique selection key: `gct:<id>`, `mct:<id>`, or `doc:<id>` */
  key: string;
  kind: BatchSignItemKind;
  recordId: string;
  clientId: string;
  clientName: string;
  clientDoc?: string;
  title: string;
  subtitle: string;
  documentName: string;
  contractRef: string;
  contractTitle: string;
  sourceDocTypeId?: string;
  existingSignature?: DigitalSignatureAuditRecord;
  generatedContract?: GeneratedContractRecord;
  monthlyContract?: Contract;
  documentItem?: DocumentItem;
}

export interface BatchSignProgress {
  currentIndex: number;
  total: number;
  currentTitle: string;
  completedCount: number;
  failedCount: number;
}

export interface BatchSignSuccessEntry {
  item: BatchSignableItem;
  protocolo: string;
  auditRecord: DigitalSignatureAuditRecord;
  signedDocItem: DocumentItem;
  auditDocItem: DocumentItem;
  logItem: SignedDocumentLogItem;
  signedPdfBlob: Blob;
  signedFileName: string;
}

export interface BatchSignFailureEntry {
  item: BatchSignableItem;
  error: string;
}

export interface BatchSignExecutionResult {
  total: number;
  succeeded: BatchSignSuccessEntry[];
  failed: BatchSignFailureEntry[];
}

export interface BatchSignOrchestratorDeps {
  certificate: HostedA1CertificateMeta;
  existingProtocolCount: number;
  requestedBy: string;
  preferredDocTypeId: string;
  todayIso: string;
  resolvePdfBytes: (item: BatchSignableItem) => Promise<Uint8Array>;
  signPdfWithA1: (params: {
    certificateId: string;
    pdfBytes: Uint8Array;
    protocol: string;
    signerEmail?: string;
    reason?: string;
  }) => Promise<{
    signedPdfBytes: Uint8Array;
    cmsSignatureBase64: string;
    sha256Hex: string;
    signedAtIso: string;
    signerIp: string;
    certificate: HostedA1CertificateMeta;
    placement: DigitalSignatureAuditRecord['placement'];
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
  onProgress?: (progress: BatchSignProgress) => void;
}

const buildBatchSignedFilename = (originalName: string): string => {
  const clean = (originalName || 'documento.pdf').replace(/\.pdf$/i, '');
  if (clean.endsWith('-Assinado-A1')) return `${clean}.pdf`;
  return `${clean}-Assinado-A1.pdf`;
};

const getClientMap = (clients: Client[]): Map<string, Client> => {
  const map = new Map<string, Client>();
  for (const c of clients || []) {
    map.set(c.id, c);
  }
  return map;
};

/**
 * Collects all pending contracts (societários/gerados + mensais de honorários) and
 * optionally unsigned PDF documents for a specific client (or across all clients).
 */
export const collectBatchSignableItems = (
  state: AppState,
  options?: {
    clientId?: string;
    includeClientPdfs?: boolean;
  },
): BatchSignableItem[] => {
  const clientId = options?.clientId || '';
  const includeClientPdfs = options?.includeClientPdfs !== false;
  const clientsById = getClientMap(state.c || []);
  const plansById = new Map((state.pl || []).map((p) => [p.id, p]));
  const items: BatchSignableItem[] = [];

  // 1. Pending generated contracts (societários / prestação de serviços / alterações)
  for (const rec of state.generatedContracts || []) {
    if (rec.status === 'assinado') continue;
    if (clientId && rec.clientId !== clientId) continue;
    const cli = clientsById.get(rec.clientId);
    const tpl = getContractTemplateMeta(rec.template);
    const title = `${rec.numero} · ${tpl.shortLabel}`;
    items.push({
      key: `gct:${rec.id}`,
      kind: 'generated_contract',
      recordId: rec.id,
      clientId: rec.clientId,
      clientName: rec.clientName || cli?.nome || 'Cliente',
      clientDoc: cli?.doc || rec.formData?.cnpj,
      title,
      subtitle:
        rec.assinaturaDigital?.status === 'pendente_assinatura'
          ? `Solicitação pendente (${rec.assinaturaDigital.protocolo})`
          : rec.status === 'rascunho'
            ? 'Contrato em rascunho · pendente de assinatura'
            : 'Contrato societário · aguardando assinatura',
      documentName: `Contrato-${rec.numero}.pdf`,
      contractRef: rec.numero,
      contractTitle: rec.titulo || tpl.label,
      existingSignature: rec.assinaturaDigital,
      generatedContract: rec,
    });
  }

  // 2. Pending monthly honorários contracts
  for (const m of state.m || []) {
    if (m.assinaturaDigital?.status === 'assinado') continue;
    if (clientId && m.cli !== clientId) continue;
    const cli = clientsById.get(m.cli);
    const plan = plansById.get(m.pl);
    const contractRef = `CT-MENS-${m.id.slice(-6).toUpperCase()}`;
    const contractTitle = m.desc || `Contrato de Honorários — ${plan?.nome || 'Mensalidade'}`;
    items.push({
      key: `mct:${m.id}`,
      kind: 'monthly_contract',
      recordId: m.id,
      clientId: m.cli,
      clientName: cli?.nome || 'Cliente',
      clientDoc: cli?.doc,
      title: `${contractRef} · ${plan?.nome || 'Honorários'}`,
      subtitle:
        m.assinaturaDigital?.status === 'pendente_assinatura'
          ? `Solicitação pendente (${m.assinaturaDigital.protocolo})`
          : `Contrato mensal · vencimento dia ${m.dia}`,
      documentName: `${contractRef}.pdf`,
      contractRef,
      contractTitle,
      existingSignature: m.assinaturaDigital,
      monthlyContract: m,
    });
  }

  // 3. Unsigned PDF documents in the client's dossier (excluding generated audit PDFs)
  if (includeClientPdfs) {
    for (const doc of state.d || []) {
      if (clientId && doc.cli !== clientId) continue;
      const lower = (doc.nome || '').toLowerCase();
      if (!lower.endsWith('.pdf')) continue;
      if (doc.nome.startsWith('Auditoria-Assinatura-')) continue;
      if (doc.assinaturaDigital?.status === 'assinado') continue;
      const cli = clientsById.get(doc.cli);
      items.push({
        key: `doc:${doc.id}`,
        kind: 'client_pdf',
        recordId: doc.id,
        clientId: doc.cli,
        clientName: cli?.nome || 'Cliente',
        clientDoc: cli?.doc,
        title: doc.nome,
        subtitle: doc.desc || 'Documento PDF pendente de assinatura',
        documentName: doc.nome,
        contractRef: doc.ref || doc.nome.replace(/\.pdf$/i, ''),
        contractTitle: doc.desc || doc.nome,
        sourceDocTypeId: doc.tp,
        existingSignature: doc.assinaturaDigital,
        documentItem: doc,
      });
    }
  }

  return items;
};

export const toggleBatchSelection = (selectedKeys: string[], key: string): string[] => {
  if (selectedKeys.includes(key)) {
    return selectedKeys.filter((k) => k !== key);
  }
  return [...selectedKeys, key];
};

export const toggleSelectAllBatch = (
  selectedKeys: string[],
  availableKeys: string[],
): string[] => {
  if (availableKeys.length === 0) return [];
  const selectedSet = new Set(selectedKeys);
  const allSelected = availableKeys.every((k) => selectedSet.has(k));
  if (allSelected) {
    const removeSet = new Set(availableKeys);
    return selectedKeys.filter((k) => !removeSet.has(k));
  }
  const merged = new Set(selectedKeys);
  for (const k of availableKeys) merged.add(k);
  return [...merged];
};

export const pruneBatchSelection = (
  selectedKeys: string[],
  availableKeys: string[],
): string[] => {
  const valid = new Set(availableKeys);
  return selectedKeys.filter((k) => valid.has(k));
};

export const countExistingSignatureProtocols = (state: AppState): number =>
  (state.generatedContracts || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length +
  (state.m || []).filter((c) => Boolean(c.assinaturaDigital?.protocolo)).length +
  (state.signedDocuments || []).length;

/**
 * Processes a batch of selected contracts/PDFs sequentially using the hosted A1 certificate.
 * Continues processing remaining items if one item fails so partial successes are preserved.
 */
export const executeBatchA1Signing = async (
  items: BatchSignableItem[],
  deps: BatchSignOrchestratorDeps,
): Promise<BatchSignExecutionResult> => {
  const succeeded: BatchSignSuccessEntry[] = [];
  const failed: BatchSignFailureEntry[] = [];
  const total = items.length;

  for (let idx = 0; idx < total; idx++) {
    const item = items[idx];
    deps.onProgress?.({
      currentIndex: idx + 1,
      total,
      currentTitle: item.title,
      completedCount: succeeded.length,
      failedCount: failed.length,
    });

    try {
      const pdfBytes = await deps.resolvePdfBytes(item);
      const protocolo =
        item.existingSignature?.protocolo ||
        generateSignatureProtocol(
          deps.existingProtocolCount + succeeded.length,
          new Date().toISOString(),
        );
      const token = item.existingSignature?.token || generateSignatureToken();

      const signedRes = await deps.signPdfWithA1({
        certificateId: deps.certificate.id,
        pdfBytes,
        protocol: protocolo,
        signerEmail: item.existingSignature?.signatarioEmail,
        reason: `Assinatura digital em lote (Certificado A1) — ${item.contractTitle}`,
      });

      const signedFileName = buildBatchSignedFilename(item.documentName);
      const signedDocId = deps.createId();
      const auditDocId = deps.createId();
      const signedPdfBlob = new Blob(
        [signedRes.signedPdfBytes.buffer as ArrayBuffer],
        { type: 'application/pdf' },
      );

      const signerName = signedRes.certificate.subjectCn.split(':')[0].trim();

      const auditRecord: DigitalSignatureAuditRecord = {
        protocolo,
        status: 'assinado',
        metodo: 'a1',
        token,
        solicitadoEmIso: item.existingSignature?.solicitadoEmIso || signedRes.signedAtIso,
        solicitadoPor: item.existingSignature?.solicitadoPor || deps.requestedBy,
        signatarioNome: signerName,
        signatarioDoc: signedRes.certificate.documentNumber,
        signatarioEmail: item.existingSignature?.signatarioEmail,
        assinadoEmIso: signedRes.signedAtIso,
        signatarioIp: signedRes.signerIp,
        hashSha256: signedRes.sha256Hex,
        certificadoId: signedRes.certificate.id,
        certificadoCn: signedRes.certificate.subjectCn,
        certificadoEmissor: signedRes.certificate.issuerCn,
        certificadoSerial: signedRes.certificate.serialNumber,
        certificadoValidadeAte: signedRes.certificate.validToIso,
        cmsSignatureBase64: signedRes.cmsSignatureBase64,
        placement: signedRes.placement,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: `Auditoria-Assinatura-${protocolo}.pdf`,
        consentimentoAceito: true,
      };

      const { blob: auditPdfBlob, filename: auditFileName } = await deps.generateAuditPdf({
        contractRef: item.contractRef,
        contractTitle: item.contractTitle,
        clientName: item.clientName,
        clientDoc: item.clientDoc,
        record: auditRecord,
      });
      auditRecord.auditDocName = auditFileName;

      const storedSigned = await deps.storeBlob(`sigpdf-${deps.createId()}`, signedPdfBlob);
      const storedAudit = await deps.storeBlob(`sigaud-${deps.createId()}`, auditPdfBlob);
      const targetTypeId = item.sourceDocTypeId || deps.preferredDocTypeId;

      const signedDocItem: DocumentItem = {
        id: signedDocId,
        cli: item.clientId,
        nome: signedFileName,
        aid: storedSigned.aid,
        url: storedSigned.url,
        tam: storedSigned.sizeBytes,
        cat: 'doc',
        tp: targetTypeId,
        dir: 'e',
        ref: deps.todayIso,
        desc: `Assinado em lote (Certificado A1 Automático) · ${item.contractRef} · Protocolo ${protocolo} · ${signedRes.certificate.subjectCn}`,
        data: deps.todayIso,
        vis: true,
        assinaturaDigital: auditRecord,
      };

      const auditDocItem = buildSignatureAuditDocumentItem({
        docId: auditDocId,
        clientId: item.clientId,
        contractRef: item.contractRef,
        contractTitle: item.contractTitle,
        record: auditRecord,
        aid: storedAudit.aid,
        url: storedAudit.url,
        sizeBytes: storedAudit.sizeBytes,
        preferredDocTypeId: targetTypeId,
      });

      const logItem: SignedDocumentLogItem = {
        id: deps.createId(),
        protocolo,
        clientId: item.clientId,
        clientName: item.clientName,
        sourceDocId: item.kind === 'client_pdf' ? item.recordId : undefined,
        sourceDocName: item.documentName,
        signedDocId,
        signedDocName: signedFileName,
        auditDocId,
        auditDocName: auditFileName,
        metodo: 'a1',
        signatarioNome: signerName,
        signatarioDoc: signedRes.certificate.documentNumber,
        certificadoCn: signedRes.certificate.subjectCn,
        certificadoEmissor: signedRes.certificate.issuerCn,
        certificadoSerial: signedRes.certificate.serialNumber,
        assinadoEmIso: signedRes.signedAtIso,
        signatarioIp: signedRes.signerIp,
        hashSha256: signedRes.sha256Hex,
        cmsSignatureBase64: signedRes.cmsSignatureBase64,
        placement: signedRes.placement,
      };

      succeeded.push({
        item,
        protocolo,
        auditRecord,
        signedDocItem,
        auditDocItem,
        logItem,
        signedPdfBlob,
        signedFileName,
      });
    } catch (err) {
      failed.push({
        item,
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao assinar documento com Certificado A1.',
      });
    }
  }

  deps.onProgress?.({
    currentIndex: total,
    total,
    currentTitle: '',
    completedCount: succeeded.length,
    failedCount: failed.length,
  });

  return { total, succeeded, failed };
};

/**
 * Pure state reducer applying a completed batch A1 signing result atomically to AppState.
 */
export const applyBatchSignedItemsToState = (
  prev: AppState,
  entries: BatchSignSuccessEntry[],
): AppState => {
  if (entries.length === 0) return prev;

  const genContractUpdates = new Map<string, BatchSignSuccessEntry>();
  const monthlyContractUpdates = new Map<string, BatchSignSuccessEntry>();
  const sourceDocUpdates = new Map<string, DigitalSignatureAuditRecord>();
  const appendedDocs: DocumentItem[] = [];
  const appendedLogs: SignedDocumentLogItem[] = [];

  for (const entry of entries) {
    if (entry.item.kind === 'generated_contract') {
      genContractUpdates.set(entry.item.recordId, entry);
    } else if (entry.item.kind === 'monthly_contract') {
      monthlyContractUpdates.set(entry.item.recordId, entry);
    } else if (entry.item.kind === 'client_pdf') {
      sourceDocUpdates.set(entry.item.recordId, entry.auditRecord);
    }
    if (entry.item.clientId) {
      appendedDocs.push(entry.signedDocItem, entry.auditDocItem);
    }
    appendedLogs.push(entry.logItem);
  }

  return {
    ...prev,
    generatedContracts:
      genContractUpdates.size > 0
        ? (prev.generatedContracts || []).map((c) => {
            const match = genContractUpdates.get(c.id);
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
      monthlyContractUpdates.size > 0
        ? (prev.m || []).map((m) => {
            const match = monthlyContractUpdates.get(m.id);
            if (!match) return m;
            return {
              ...m,
              assinaturaDigital: match.auditRecord,
            };
          })
        : prev.m,
    d: [
      ...(prev.d || []).map((doc) => {
        const updatedSig = sourceDocUpdates.get(doc.id);
        return updatedSig ? { ...doc, assinaturaDigital: updatedSig } : doc;
      }),
      ...appendedDocs,
    ],
    signedDocuments: [...appendedLogs.reverse(), ...(prev.signedDocuments || [])],
  };
};
