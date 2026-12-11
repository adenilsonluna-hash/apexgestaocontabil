import { Client, LedgerEntry } from '../types/apex.js';
import {
  findSelfOfficeClient,
  isSelfOfficeClient,
  SELF_OFFICE_CLIENT_ID,
} from './selfOfficeClient.js';

/**
 * Resolves the canonical ID of APEX's own self-office company record.
 */
export const resolveSelfOfficeId = (clients: Client[]): string =>
  findSelfOfficeClient(clients || [])?.id || SELF_OFFICE_CLIENT_ID;

/**
 * Resolves the exclusive owning company ID (`empresa_id`) of a LedgerEntry.
 * - Explicit `ownerCompanyId` always takes precedence.
 * - For `tipo === 'p'` (Contas a Pagar): belongs strictly to `entry.cli` when present,
 *   or to APEX (`selfOfficeId`) when legacy/unassigned.
 * - For `tipo === 'r'` (Contas a Receber): without an explicit external `ownerCompanyId`,
 *   legacy receivables belong to APEX's accounting-office billing ledger (`selfOfficeId`).
 */
export const resolveLedgerEntryOwnerCompanyId = (
  entry: LedgerEntry,
  clients: Client[],
): string => {
  const explicitOwner = String(entry.ownerCompanyId || '').trim();
  if (explicitOwner) return explicitOwner;

  const selfId = resolveSelfOfficeId(clients);
  if (entry.tipo === 'p') {
    const cliId = String(entry.cli || '').trim();
    return cliId || selfId;
  }
  return selfId;
};

/**
 * Returns true ONLY when the entry belongs to APEX itself (never an external client's own payable/receivable).
 */
export const isLedgerEntryOwnedByOffice = (
  entry: LedgerEntry,
  clients: Client[],
): boolean => {
  const selfId = resolveSelfOfficeId(clients);
  const ownerId = resolveLedgerEntryOwnerCompanyId(entry, clients);
  if (ownerId === selfId) return true;
  const ownerClient = (clients || []).find((c) => c.id === ownerId);
  return Boolean(ownerClient && isSelfOfficeClient(ownerClient));
};

/**
 * Returns true ONLY when the entry is exclusively owned by `companyId`.
 */
export const isLedgerEntryOwnedByCompany = (
  entry: LedgerEntry,
  clients: Client[],
  companyId?: string | null,
): boolean => {
  const cleanId = String(companyId || '').trim();
  if (!cleanId) return false;
  const targetClient = (clients || []).find((c) => c.id === cleanId);
  if (targetClient && isSelfOfficeClient(targetClient)) {
    return isLedgerEntryOwnedByOffice(entry, clients);
  }
  return resolveLedgerEntryOwnerCompanyId(entry, clients) === cleanId;
};

/**
 * Node-ESM-safe check for whether an APEX-owned entry is an internal intercompany operation.
 */
export const isIntercompanyOfficeEntry = (
  entry: LedgerEntry,
  clients: Client[],
): boolean => {
  if (entry.operacaoInterna) return true;
  if (entry.tipo !== 'r' || !entry.cli) return false;
  if (!isLedgerEntryOwnedByOffice(entry, clients)) return false;
  const payer = (clients || []).find((c) => c.id === entry.cli);
  return Boolean(payer && isSelfOfficeClient(payer));
};
