import type {
  AppState,
  DigitalSignatureAuditRecord,
  DocumentItem,
} from '../types/apex';
import { buildSignatureAuditDocumentItem } from './digitalSignature';

export interface RemoveSignedDocumentTarget {
  protocolo: string;
  logId?: string;
  signedDocId?: string;
  auditDocId?: string;
  signedDocAid?: string;
  auditDocAid?: string;
}

export interface RemoveSignedDocumentResult {
  nextState: AppState;
  removedAids: string[];
  removedLogCount: number;
  removedDocCount: number;
}

/**
 * Pure state transition that removes a signed document (log entry, signed PDF,
 * audit PDF, related portal notification, and reverts contract signature links
 * matching the same protocol) while collecting all blob IDs to purge from storage.
 */
export function removeSignedDocumentFromState(
  prev: AppState,
  target: RemoveSignedDocumentTarget,
): RemoveSignedDocumentResult {
  const existingLogs = prev.signedDocuments || [];
  const matchedLogs = existingLogs.filter(
    (entry) =>
      (target.logId && entry.id === target.logId) ||
      entry.protocolo === target.protocolo,
  );

  const docIdsToRemove = new Set<string>();
  if (target.signedDocId) docIdsToRemove.add(target.signedDocId);
  if (target.auditDocId) docIdsToRemove.add(target.auditDocId);
  for (const log of matchedLogs) {
    if (log.signedDocId) docIdsToRemove.add(log.signedDocId);
    if (log.auditDocId) docIdsToRemove.add(log.auditDocId);
  }

  const removedAidsSet = new Set<string>();
  if (target.signedDocAid) removedAidsSet.add(target.signedDocAid);
  if (target.auditDocAid) removedAidsSet.add(target.auditDocAid);

  const nextDocs: DocumentItem[] = [];
  let removedDocCount = 0;
  for (const doc of prev.d) {
    const matchesById = docIdsToRemove.has(doc.id);
    const matchesByProtocol = doc.assinaturaDigital?.protocolo === target.protocolo;
    if (matchesById || matchesByProtocol) {
      removedDocCount += 1;
      if (doc.aid) removedAidsSet.add(doc.aid);
    } else {
      nextDocs.push(doc);
    }
  }

  const nextSignedDocuments = existingLogs.filter(
    (entry) =>
      !(
        (target.logId && entry.id === target.logId) ||
        entry.protocolo === target.protocolo
      ),
  );

  const nextGeneratedContracts = (prev.generatedContracts || []).map((gc) => {
    if (gc.assinaturaDigital?.protocolo !== target.protocolo) return gc;
    const { assinaturaDigital: _removed, ...rest } = gc;
    return {
      ...rest,
      status: gc.status === 'assinado' ? ('aguardando_assinatura' as const) : gc.status,
    };
  });

  const nextMonthlyContracts = (prev.m || []).map((mc) => {
    if (mc.assinaturaDigital?.protocolo !== target.protocolo) return mc;
    const { assinaturaDigital: _removed, ...rest } = mc;
    return rest;
  });

  const nextClientMessages = (prev.clientMessages || []).filter(
    (msg) => !(msg.topic === 'documento' && msg.refLabel === target.protocolo),
  );

  return {
    nextState: {
      ...prev,
      d: nextDocs,
      generatedContracts: nextGeneratedContracts,
      m: nextMonthlyContracts,
      signedDocuments: nextSignedDocuments,
      clientMessages: nextClientMessages,
    },
    removedAids: Array.from(removedAidsSet),
    removedLogCount: existingLogs.length - nextSignedDocuments.length,
    removedDocCount,
  };
}

export interface SaveSignedDocumentToCompanyParams {
  companyId: string;
  protocolo: string;
  signedDocId: string;
  signedAid: string;
  signedUrl: string;
  signedFileName: string;
  signedSizeBytes: number;
  auditDocId: string;
  auditAid: string;
  auditUrl: string;
  auditSizeBytes: number;
  auditRecord: DigitalSignatureAuditRecord;
  contractRef: string;
  contractTitle: string;
  todayIso: string;
}

/**
 * Pure state transition that archives an unlinked signed PDF (and its audit PDF)
 * into a specific company's document library in the system and updates the log entry.
 */
export function saveSignedDocumentToCompanyState(
  prev: AppState,
  params: SaveSignedDocumentToCompanyParams,
): AppState {
  const company = prev.c.find((c) => c.id === params.companyId);
  if (!company) return prev;

  const alreadyExists = prev.d.some(
    (doc) =>
      doc.id === params.signedDocId ||
      (doc.cli === params.companyId &&
        doc.assinaturaDigital?.protocolo === params.protocolo &&
        doc.nome === params.signedFileName),
  );
  if (alreadyExists) return prev;

  const enrichedAuditRecord: DigitalSignatureAuditRecord = {
    ...params.auditRecord,
    signedDocId: params.signedDocId,
    auditDocId: params.auditDocId,
  };

  const signedDocItem: DocumentItem = {
    id: params.signedDocId,
    cli: company.id,
    nome: params.signedFileName,
    aid: params.signedAid,
    url: params.signedUrl,
    tam: params.signedSizeBytes,
    tipo: 'doc',
    cat: 'doc',
    tp: 'ct',
    dir: 'r',
    ref: params.contractRef,
    desc: `Assinado digitalmente (${(params.auditRecord.metodo || 'a1').toUpperCase()}) · Protocolo ${params.protocolo}`,
    vis: false,
    data: params.todayIso,
    assinaturaDigital: enrichedAuditRecord,
  };

  const auditDocItem = buildSignatureAuditDocumentItem({
    docId: params.auditDocId,
    clientId: company.id,
    contractRef: params.contractRef,
    contractTitle: params.contractTitle,
    record: enrichedAuditRecord,
    aid: params.auditAid,
    url: params.auditUrl,
    sizeBytes: params.auditSizeBytes,
  });

  const nextSignedDocuments = (prev.signedDocuments || []).map((log) =>
    log.protocolo === params.protocolo
      ? {
          ...log,
          clientId: company.id,
          clientName: company.nome,
          signedDocId: params.signedDocId,
          auditDocId: params.auditDocId,
        }
      : log,
  );

  return {
    ...prev,
    d: [signedDocItem, auditDocItem, ...prev.d],
    signedDocuments: nextSignedDocuments,
  };
}
