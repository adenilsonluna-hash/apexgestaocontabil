import { CrmContact } from '../types/crmApex';
import { ImportedContactCandidate } from './crmContactsSync';

export type SyncChannelType = 'csv' | 'google' | 'whatsapp';

export type SyncRunStatus = 'idle' | 'running' | 'completed' | 'error';

export interface SyncProgressSnapshot {
  status: SyncRunStatus;
  channel: SyncChannelType | null;
  title: string;
  stageLabel: string;
  percent: number;
  processedCount: number;
  totalCount: number;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  errorMessage?: string;
  updatedAtIso: string;
}

export interface SyncHistoryRecord {
  id: string;
  channel: SyncChannelType;
  label: string;
  status: 'completed' | 'error';
  totalProcessed: number;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  summary: string;
  finishedAtIso: string;
}

export interface ContactsSourceBreakdown {
  total: number;
  csvAndVcard: number;
  google: number;
  whatsapp: number;
  manualAndSystem: number;
}

export function createIdleSyncProgress(): SyncProgressSnapshot {
  return {
    status: 'idle',
    channel: null,
    title: 'Pronto para importar ou sincronizar',
    stageLabel: 'Escolha um arquivo CSV ou conecte o Google Contatos para iniciar.',
    percent: 0,
    processedCount: 0,
    totalCount: 0,
    addedCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    updatedAtIso: new Date().toISOString(),
  };
}

/**
 * Clamps and rounds a progress percentage between 0 and 100.
 */
export function calculateSyncProgressPercent(
  processed: number,
  total: number,
  rangeStart = 0,
  rangeEnd = 100,
): number {
  const safeStart = Math.max(0, Math.min(100, rangeStart));
  const safeEnd = Math.max(safeStart, Math.min(100, rangeEnd));
  if (!Number.isFinite(total) || total <= 0) {
    return Math.round(safeEnd);
  }
  const ratio = Math.max(0, Math.min(1, processed / total));
  return Math.round(safeStart + ratio * (safeEnd - safeStart));
}

/**
 * Splits a list of contact candidates into deterministic batches so UI progress
 * updates smoothly without blocking the main thread on large files.
 */
export function chunkContactCandidates(
  candidates: ImportedContactCandidate[],
  preferredChunks = 4,
): ImportedContactCandidate[][] {
  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const safeChunks = Math.max(1, Math.min(preferredChunks, candidates.length));
  const batchSize = Math.max(1, Math.ceil(candidates.length / safeChunks));
  const batches: ImportedContactCandidate[][] = [];
  for (let i = 0; i < candidates.length; i += batchSize) {
    batches.push(candidates.slice(i, i + batchSize));
  }
  return batches;
}

/**
 * Computes CRM contact distribution across import & sync sources.
 */
export function summarizeContactsBySource(contacts: CrmContact[]): ContactsSourceBreakdown {
  let csvAndVcard = 0;
  let google = 0;
  let whatsapp = 0;
  let manualAndSystem = 0;

  for (const contact of contacts) {
    const src = contact.source || 'manual';
    if (src === 'csv' || src === 'vcard') {
      csvAndVcard += 1;
    } else if (src === 'google') {
      google += 1;
    } else if (src === 'whatsapp') {
      whatsapp += 1;
    } else {
      manualAndSystem += 1;
    }
  }

  return {
    total: contacts.length,
    csvAndVcard,
    google,
    whatsapp,
    manualAndSystem,
  };
}

/**
 * Formats a concise human-readable summary sentence for a completed sync or import.
 */
export function formatSyncCompletionSummary(params: {
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  matchedWhatsappCount?: number;
  whatsappOnly?: boolean;
}): string {
  const parts: string[] = [
    `${params.addedCount} novo(s)`,
    `${params.updatedCount} atualizado(s)`,
  ];
  if (params.skippedCount > 0) {
    parts.push(`${params.skippedCount} sem alteração`);
  }
  if (params.whatsappOnly && typeof params.matchedWhatsappCount === 'number') {
    parts.push(`${params.matchedWhatsappCount} correspondência(s) no WhatsApp`);
  }
  return parts.join(' · ');
}
