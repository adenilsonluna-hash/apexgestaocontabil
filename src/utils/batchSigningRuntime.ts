import {
  AppState,
  HostedA1CertificateMeta,
} from '../types/apex';
import { resolveDocumentAccountant } from './accountants';
import {
  BatchSignableItem,
  BatchSignExecutionResult,
  BatchSignProgress,
  countExistingSignatureProtocols,
  executeBatchA1Signing,
} from './batchSigning';
import { generateContractPdf } from './contractGeneratorPdf';
import {
  buildContractDocument,
  createDefaultContractFormData,
} from './contractTemplates';
import { generateDigitalSignatureAuditPdf } from './digitalSignaturePdf';
import { todayIso, uid } from './format';
import {
  blobToUint8Array,
  signPdfWithHostedA1Api,
} from './pdfSignatureStamp';
import { getUploadedBlob, storeUploadedBlob } from './storage';

/**
 * Resolves raw PDF bytes for any pending contract or unsigned PDF in a batch queue.
 */
export async function resolveBatchItemPdfBytes(
  state: AppState,
  item: BatchSignableItem,
): Promise<Uint8Array> {
  if (item.kind === 'generated_contract' && item.generatedContract) {
    const rec = item.generatedContract;
    const acc = resolveDocumentAccountant(state, rec.accountantId);
    const built = buildContractDocument(rec.formData, acc, state.config.prest, rec.numero);
    const { blob } = await generateContractPdf(built, acc, state.config.prest);
    return blobToUint8Array(blob);
  }

  if (item.kind === 'monthly_contract' && item.monthlyContract) {
    const m = item.monthlyContract;
    const cli = state.c.find((c) => c.id === m.cli);
    const acc = resolveDocumentAccountant(state);
    const formData = createDefaultContractFormData(
      'prestacao_servicos_contabeis',
      cli,
      acc,
      state.config.prest,
    );
    formData.honorariosMensais = m.valor;
    formData.diaVencimentoHonorarios = m.dia;
    if (m.desc) {
      formData.observacoesAdicionais = m.desc;
    }
    const built = buildContractDocument(formData, acc, state.config.prest, item.contractRef);
    const { blob } = await generateContractPdf(built, acc, state.config.prest);
    return blobToUint8Array(blob);
  }

  if (item.kind === 'client_pdf' && item.documentItem) {
    const blob = await getUploadedBlob(item.documentItem.aid, item.documentItem.url);
    if (!blob) {
      throw new Error(
        `Arquivo PDF "${item.documentItem.nome}" indisponível no armazenamento local.`,
      );
    }
    return blobToUint8Array(blob);
  }

  throw new Error(`Tipo de item não suportado para assinatura em lote: ${item.title}`);
}

/**
 * Runs the end-to-end hosted A1 batch signing workflow in the browser.
 * Reuses the server-side encrypted A1 vault without prompting for password again.
 */
export async function runBatchA1SigningWorkflow(params: {
  state: AppState;
  items: BatchSignableItem[];
  certificate: HostedA1CertificateMeta;
  onProgress?: (progress: BatchSignProgress) => void;
}): Promise<BatchSignExecutionResult> {
  const { state, items, certificate, onProgress } = params;
  const preferredDocTypeId = (state.tp || []).some((t) => t.id === 'altcontratual')
    ? 'altcontratual'
    : 'outros';

  return executeBatchA1Signing(items, {
    certificate,
    existingProtocolCount: countExistingSignatureProtocols(state),
    requestedBy: state.config.prest.contador || state.config.prest.nome || 'Administrador',
    preferredDocTypeId,
    todayIso: todayIso(),
    resolvePdfBytes: (item) => resolveBatchItemPdfBytes(state, item),
    signPdfWithA1: async ({ certificateId, pdfBytes, protocol, reason }) => {
      const apiRes = await signPdfWithHostedA1Api({
        certId: certificateId,
        pdfBytes,
        protocol,
        reason,
        location: state.config.prest.cidade || 'Brasil',
      });
      const signedPdfBytes = await blobToUint8Array(apiRes.signedPdfBlob);
      return {
        signedPdfBytes,
        cmsSignatureBase64: apiRes.cmsSignatureBase64,
        sha256Hex: apiRes.pdfSha256Hex,
        signedAtIso: apiRes.signedAtIso,
        signerIp: apiRes.signerIp,
        certificate: apiRes.certificate,
        placement: apiRes.placement,
      };
    },
    generateAuditPdf: ({ contractRef, contractTitle, clientName, clientDoc, record }) =>
      generateDigitalSignatureAuditPdf({
        provider: state.config.prest,
        contractRef,
        contractTitle,
        clientName,
        clientDoc,
        record,
      }),
    storeBlob: (aid, blob) => storeUploadedBlob(aid, blob),
    createId: uid,
    onProgress,
  });
}
