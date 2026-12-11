import { Client, LedgerEntry } from '../types/apex.js';
import { isSelfOfficeClient, SELF_OFFICE_CLIENT_ID } from './selfOfficeClient.js';

/**
 * Identifies whether a ledger entry belongs to an internal intercompany operation
 * between APEX as a client company and APEX as the accounting office
 * (e.g., accounting fees billed by the APEX office to APEX itself).
 */
export function isIntercompanyEntry(
  entry: Pick<LedgerEntry, 'tipo' | 'cli' | 'operacaoInterna' | 'linkedEntryId'>,
  clients?: Pick<Client, 'id' | 'isSelfOffice'>[],
): boolean {
  if (entry.operacaoInterna) return true;
  const cleanCli = String(entry.cli || '').trim();
  if (!cleanCli) return false;

  const isApexClient =
    cleanCli === SELF_OFFICE_CLIENT_ID ||
    Boolean(clients?.some((c) => c.id === cleanCli && isSelfOfficeClient(c)));

  if (!isApexClient) return false;
  if (entry.tipo === 'r') return true;
  if (entry.tipo === 'p' && Boolean(entry.linkedEntryId)) return true;
  return false;
}

/**
 * Returns ledger entries suitable for consolidated office-level metrics (Dashboard, DRE, Fluxo de Caixa),
 * eliminating internal APEX ↔ Escritório pairs so self-billing never double-counts or inflates consolidated results.
 */
export function excludeIntercompanyEntries(
  entries: LedgerEntry[],
  clients?: Pick<Client, 'id' | 'isSelfOffice'>[],
): LedgerEntry[] {
  return (entries || []).filter((entry) => !isIntercompanyEntry(entry, clients));
}

/**
 * Returns only internal intercompany entries (optionally filtered by receivable/payable side).
 */
export function getIntercompanyEntries(
  entries: LedgerEntry[],
  clients?: Pick<Client, 'id' | 'isSelfOffice'>[],
  tipo?: 'r' | 'p',
): LedgerEntry[] {
  return (entries || []).filter((entry) => {
    if (tipo && entry.tipo !== tipo) return false;
    return isIntercompanyEntry(entry, clients);
  });
}
