import {
  Contract,
  ContractRenewalRecord,
  DocumentItem,
  LedgerEntry,
} from '../types/apex';

export const FINANCE_RECEIVABLE_CATEGORIES = [
  'Honorários Contábeis',
  'Serviços Avulsos / Consultoria',
  'Abertura / Alteração Societária',
  'Imposto de Renda / Declarações',
  'Certidões / Legalização',
  'Vendas / Prestação de Serviços',
  'Reembolso de Despesas',
  'Outros Recebimentos',
] as const;

export const FINANCE_PAYABLE_CATEGORIES = [
  'Aluguel e Condomínio',
  'Energia, Água e Internet',
  'Sistemas e Softwares',
  'Impostos, Taxas e Guias',
  'Folha de Pagamento / Encargos',
  'Fornecedores e Insumos',
  'Serviços de Terceiros',
  'Marketing e Comercial',
  'Despesas Bancárias',
  'Outras Despesas',
] as const;

export interface LinkedContractDocument {
  doc: DocumentItem;
  linkSource: 'direct' | 'signed_pdf' | 'audit_dossier';
}

/**
 * Resolves all documents specifically linked to a given contract:
 * 1. Documents explicitly linked via `doc.contractId === contract.id`
 * 2. Digital signature signed PDF (`assinaturaDigital.signedDocId`)
 * 3. Digital signature audit dossier (`assinaturaDigital.auditDocId`)
 */
export function getContractLinkedDocuments(
  contract: Contract,
  allDocuments: DocumentItem[],
): LinkedContractDocument[] {
  const signedDocId = contract.assinaturaDigital?.signedDocId;
  const auditDocId = contract.assinaturaDigital?.auditDocId;
  const seen = new Set<string>();
  const linked: LinkedContractDocument[] = [];

  for (const doc of allDocuments) {
    if (seen.has(doc.id)) continue;

    if (signedDocId && doc.id === signedDocId) {
      seen.add(doc.id);
      linked.push({ doc, linkSource: 'signed_pdf' });
      continue;
    }

    if (auditDocId && doc.id === auditDocId) {
      seen.add(doc.id);
      linked.push({ doc, linkSource: 'audit_dossier' });
      continue;
    }

    if (doc.contractId && doc.contractId === contract.id) {
      seen.add(doc.id);
      linked.push({ doc, linkSource: 'direct' });
    }
  }

  return linked.sort((a, b) => (b.doc.data || '').localeCompare(a.doc.data || ''));
}

/**
 * Returns client documents eligible to be attached to a contract (belonging to the same client
 * and not already linked to this contract).
 */
export function getAttachableClientDocuments(
  contract: Contract,
  allDocuments: DocumentItem[],
): DocumentItem[] {
  const linkedIds = new Set(
    getContractLinkedDocuments(contract, allDocuments).map((item) => item.doc.id),
  );
  return allDocuments
    .filter((doc) => doc.cli === contract.cli && !linkedIds.has(doc.id))
    .sort((a, b) => (b.data || '').localeCompare(a.data || ''));
}

/**
 * Returns the chronological renewal history for a contract, sorted newest first.
 */
export function getContractRenewalHistory(contract: Contract): ContractRenewalRecord[] {
  const list = Array.isArray(contract.renovacoes) ? contract.renovacoes : [];
  return [...list].sort((a, b) => (b.data || '').localeCompare(a.data || ''));
}

/**
 * Infers the contract start date from `criadoEm` or the earliest linked installment.
 */
export function getContractStartDate(
  contract: Contract,
  parcels: LedgerEntry[],
): string | null {
  if (contract.criadoEm) return contract.criadoEm;
  const dates = parcels
    .map((p) => p.venc)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  return dates[0] || null;
}

/**
 * Creates a standardized renewal history entry when extending a contract.
 */
export function buildContractRenewalRecord(params: {
  id: string;
  data: string;
  mesesAdicionados: number;
  vigenciaAnterior?: string;
  novaVigencia?: string;
  valorMensal: number;
  responsavel?: string;
  observacao?: string;
  tipo?: 'renovacao' | 'vigencia' | 'reajuste';
}): ContractRenewalRecord {
  return {
    id: params.id,
    data: params.data,
    mesesAdicionados: params.mesesAdicionados,
    ...(params.vigenciaAnterior ? { vigenciaAnterior: params.vigenciaAnterior } : {}),
    ...(params.novaVigencia ? { novaVigencia: params.novaVigencia } : {}),
    valorMensal: params.valorMensal,
    ...(params.responsavel ? { responsavel: params.responsavel } : {}),
    ...(params.observacao?.trim() ? { observacao: params.observacao.trim() } : {}),
    tipo: params.tipo || 'renovacao',
  };
}
