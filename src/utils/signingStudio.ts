import type {
  AppState,
  Contract,
  DocumentItem,
  GeneratedContractRecord,
  HostedA1CertificateMeta,
  SignaturePlacement,
} from '../types/apex';
import { getContractTemplateMeta } from './contractTemplates';
import { arePlacementsEqual } from './a3PlacementCoords';
import {
  type CertificateValidityReport,
  formatValidityBadgeLabel,
  validateA1Certificate,
} from './certificateValidity';

export type StudioDocumentSourceKind =
  | 'generated_contract'
  | 'monthly_contract'
  | 'client_pdf';

export interface StudioSelectableDocument {
  id: string;
  kind: StudioDocumentSourceKind;
  recordId: string;
  clientId: string;
  label: string;
  fileName: string;
  contractRef: string;
  contractTitle: string;
  alreadySigned: boolean;
  generatedContract?: GeneratedContractRecord;
  monthlyContract?: Contract;
  documentItem?: DocumentItem;
}

export interface StudioCertificateOption {
  value: string;
  kind: 'a1' | 'a3';
  label: string;
  sublabel: string;
  cert?: HostedA1CertificateMeta;
}

export const STUDIO_UPLOAD_DOC_VALUE = '__upload_pdf__';
export const STUDIO_TOKEN_A3_VALUE = '__token_a3__';

/**
 * Collects all documents and contracts belonging to a specific company/client
 * so the user can pick any document directly in Apoio -> Assinatura Digital.
 */
export function collectCompanySignableDocuments(
  state: AppState,
  companyId: string,
): StudioSelectableDocument[] {
  if (!companyId) return [];
  const plansById = new Map((state.pl || []).map((p) => [p.id, p]));
  const list: StudioSelectableDocument[] = [];

  for (const rec of state.generatedContracts || []) {
    if (rec.clientId !== companyId) continue;
    const tpl = getContractTemplateMeta(rec.template);
    const alreadySigned = rec.status === 'assinado';
    list.push({
      id: `gct:${rec.id}`,
      kind: 'generated_contract',
      recordId: rec.id,
      clientId: rec.clientId,
      label: `Contrato · ${rec.numero} — ${tpl.shortLabel}${alreadySigned ? ' (Assinado)' : ''}`,
      fileName: `Contrato-${rec.numero}.pdf`,
      contractRef: rec.numero,
      contractTitle: rec.titulo || tpl.label,
      alreadySigned,
      generatedContract: rec,
    });
  }

  for (const m of state.m || []) {
    if (m.cli !== companyId) continue;
    const plan = plansById.get(m.pl);
    const contractRef = `CT-MENS-${m.id.slice(-6).toUpperCase()}`;
    const alreadySigned = m.assinaturaDigital?.status === 'assinado';
    list.push({
      id: `mct:${m.id}`,
      kind: 'monthly_contract',
      recordId: m.id,
      clientId: m.cli,
      label: `Honorários · ${contractRef} — ${plan?.nome || 'Mensalidade'}${alreadySigned ? ' (Assinado)' : ''}`,
      fileName: `${contractRef}.pdf`,
      contractRef,
      contractTitle: m.desc || `Contrato de Honorários — ${plan?.nome || 'Mensalidade'}`,
      alreadySigned,
      monthlyContract: m,
    });
  }

  for (const doc of state.d || []) {
    if (doc.cli !== companyId) continue;
    if (!doc.nome.toLowerCase().endsWith('.pdf')) continue;
    if (doc.nome.startsWith('Auditoria-Assinatura-')) continue;
    const alreadySigned = doc.assinaturaDigital?.status === 'assinado';
    list.push({
      id: `doc:${doc.id}`,
      kind: 'client_pdf',
      recordId: doc.id,
      clientId: doc.cli,
      label: `PDF · ${doc.nome}${alreadySigned ? ' (Assinado)' : ''}`,
      fileName: doc.nome,
      contractRef: doc.ref || doc.nome.replace(/\.pdf$/i, ''),
      contractTitle: doc.desc || doc.nome,
      alreadySigned,
      documentItem: doc,
    });
  }

  return list;
}

/**
 * Builds unified selector options for hosted A1 certificates plus Token/Cartão A3.
 */
export function buildCertificateSelectOptions(
  hostedA1Certs: HostedA1CertificateMeta[],
  now: Date = new Date(),
): StudioCertificateOption[] {
  const options: StudioCertificateOption[] = hostedA1Certs.map((cert) => {
    const validity = validateA1Certificate(cert, now);
    const statusTag = !validity.canSign ? ` [${formatValidityBadgeLabel(validity)}]` : '';
    return {
      value: `a1:${cert.id}`,
      kind: 'a1',
      label: `Certificado A1 · ${cert.label}${cert.isDefault ? ' (Padrão)' : ''}${statusTag}`,
      sublabel: `${cert.subjectCn} · Emissor: ${cert.issuerCn}`,
      cert,
    };
  });

  options.push({
    value: STUDIO_TOKEN_A3_VALUE,
    kind: 'a3',
    label: 'Certificado A3 · Token USB / Cartão Inteligente',
    sublabel: 'Assinatura com Token A3 (PKCS#11, Assinador Serpro ou Gov.br)',
  });

  return options;
}

/**
 * Builds a clean output filename for a signed PDF without duplicating suffixes.
 */
export function buildStudioSignedFilename(
  originalName: string,
  method: 'a1' | 'a3',
): string {
  const clean = (originalName || 'documento.pdf').replace(/\.pdf$/i, '');
  const suffix = method === 'a1' ? 'Assinado-A1' : 'Assinado-A3';
  if (clean.endsWith(suffix)) return `${clean}.pdf`;
  return `${clean}-${suffix}.pdf`;
}

export interface StudioSignReadinessCheck {
  ready: boolean;
  reason?: string;
}

/**
 * Validates whether all required selections (company, loaded PDF, certificate,
 * saved PDF coordinates, and A3 credentials when applicable) are complete.
 */
export function evaluateStudioSignReadiness(params: {
  companyId: string;
  hasPdfBytes: boolean;
  certificateMode: 'a1' | 'a3';
  hasSelectedA1: boolean;
  certificateValidity?: CertificateValidityReport | null;
  placement: SignaturePlacement;
  savedPlacement: SignaturePlacement | null;
  a3SignerName?: string;
  a3Provider?: 'token_usb_pkcs11' | 'assinador_serpro' | 'gov_br_externo';
  a3Pin?: string;
}): StudioSignReadinessCheck {
  if (!params.companyId) {
    return { ready: false, reason: 'Selecione uma empresa.' };
  }
  if (!params.hasPdfBytes) {
    return { ready: false, reason: 'Selecione um documento da empresa ou envie um PDF.' };
  }
  if (params.certificateMode === 'a1' && !params.hasSelectedA1) {
    return { ready: false, reason: 'Selecione ou hospede um Certificado A1.' };
  }
  if (params.certificateValidity && !params.certificateValidity.canSign) {
    return {
      ready: false,
      reason: params.certificateValidity.message,
    };
  }
  if (!params.savedPlacement || !arePlacementsEqual(params.placement, params.savedPlacement)) {
    return {
      ready: false,
      reason: 'Escolha e salve o local da assinatura sobre a página do PDF antes de assinar.',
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
