import type {
  CrmBroadcastRecipientResult,
  CrmContact,
  CrmContactDispatchRecord,
  CrmContactSource,
  CrmScheduledBroadcast,
} from '../types/crmApex.js';
import { canonicalPhoneMatchKey } from './crmContactsSync.js';
import type { ResolvedBroadcastRecipient } from './crmScheduledBroadcasts.js';

function localNormalizePhone(raw: string): { digits: string; formatted: string } {
  const onlyDigits = String(raw || '').replace(/\D/g, '');
  if (!onlyDigits) return { digits: '', formatted: '' };
  let digits = onlyDigits;
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  let formatted = `+${digits}`;
  if (digits.startsWith('55') && digits.length === 13) {
    formatted = `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  } else if (digits.startsWith('55') && digits.length === 12) {
    formatted = `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  return { digits, formatted };
}

function localInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

export const IMPORTED_CONTACT_SOURCES: CrmContactSource[] = [
  'csv',
  'vcard',
  'google',
  'whatsapp',
];

export const IMPORTED_SOURCE_LABELS: Record<'todos_importados' | CrmContactSource, string> = {
  todos_importados: 'Todas as listas importadas',
  csv: 'Planilha / CSV',
  google: 'Google Contatos',
  whatsapp: 'WhatsApp',
  vcard: 'vCard (.vcf)',
  sistema: 'Clientes ERP',
  manual: 'Cadastro Manual',
};

export function isImportedContactSource(source?: CrmContactSource): boolean {
  if (!source) return false;
  return IMPORTED_CONTACT_SOURCES.includes(source);
}

export function filterImportedContacts(
  contacts: CrmContact[],
  subFilter: 'todos_importados' | CrmContactSource = 'todos_importados',
): CrmContact[] {
  return (contacts || []).filter((ct) => {
    const src = ct.source || 'manual';
    if (subFilter === 'todos_importados') {
      return isImportedContactSource(src);
    }
    return src === subFilter;
  });
}

/**
 * Merges persisted dispatchedRegistry with historical campaign execution results
 * so every number that already received a broadcast is accurately tracked & highlighted.
 */
export function buildDispatchedContactsRegistry(
  existingRegistry?: Record<string, CrmContactDispatchRecord> | null,
  broadcasts: CrmScheduledBroadcast[] = [],
): Record<string, CrmContactDispatchRecord> {
  const merged: Record<string, CrmContactDispatchRecord> = {};

  if (existingRegistry && typeof existingRegistry === 'object') {
    for (const [k, rec] of Object.entries(existingRegistry)) {
      if (!rec || !rec.contactPhone) continue;
      const key = canonicalPhoneMatchKey(rec.phoneKey || rec.contactPhone) || k;
      if (!key) continue;
      merged[key] = { ...rec, phoneKey: key };
    }
  }

  for (const camp of broadcasts || []) {
    for (const res of camp.results || []) {
      if (res.status !== 'enviado') continue;
      const key = canonicalPhoneMatchKey(res.contactPhone);
      if (!key) continue;
      const prev = merged[key];
      if (!prev) {
        merged[key] = {
          phoneKey: key,
          contactId: res.contactId,
          contactName: res.contactName || 'Contato',
          contactPhone: res.contactPhone,
          dispatchCount: 1,
          lastDispatchedAtIso: res.sentAtIso || camp.lastRunAtIso || camp.updatedAtIso,
          lastCampaignId: camp.id,
          lastCampaignTitle: camp.title,
          lastStatus: 'enviado',
        };
      } else if (
        prev.lastCampaignId !== camp.id &&
        (res.sentAtIso || '') > (prev.lastDispatchedAtIso || '')
      ) {
        merged[key] = {
          ...prev,
          contactId: res.contactId || prev.contactId,
          contactName: res.contactName || prev.contactName,
          dispatchCount: prev.dispatchCount + 1,
          lastDispatchedAtIso: res.sentAtIso || prev.lastDispatchedAtIso,
          lastCampaignId: camp.id,
          lastCampaignTitle: camp.title,
          lastStatus: 'enviado',
        };
      }
    }
  }

  return merged;
}

/**
 * Updates the dispatched registry immediately after a campaign executes, incrementing
 * dispatchCount for every contact that received a message.
 */
export function recordBroadcastDispatchResults(
  existingRegistry: Record<string, CrmContactDispatchRecord> | undefined,
  campaignId: string,
  campaignTitle: string,
  results: CrmBroadcastRecipientResult[],
): Record<string, CrmContactDispatchRecord> {
  const next: Record<string, CrmContactDispatchRecord> = { ...(existingRegistry || {}) };

  for (const res of results) {
    if (res.status !== 'enviado') continue;
    const key = canonicalPhoneMatchKey(res.contactPhone);
    if (!key) continue;
    const prev = next[key];
    next[key] = {
      phoneKey: key,
      contactId: res.contactId || prev?.contactId,
      contactName: res.contactName || prev?.contactName || 'Contato',
      contactPhone: res.contactPhone,
      dispatchCount: (prev?.dispatchCount || 0) + 1,
      lastDispatchedAtIso: res.sentAtIso || new Date().toISOString(),
      lastCampaignId: campaignId,
      lastCampaignTitle: campaignTitle,
      lastStatus: 'enviado',
    };
  }

  return next;
}

export function clearDispatchedRecordForPhone(
  existingRegistry: Record<string, CrmContactDispatchRecord> | undefined,
  phone: string,
): Record<string, CrmContactDispatchRecord> {
  const key = canonicalPhoneMatchKey(phone);
  if (!key || !existingRegistry) return { ...(existingRegistry || {}) };
  const next = { ...existingRegistry };
  delete next[key];
  return next;
}

export function getContactDispatchRecord(
  phone: string,
  registry: Record<string, CrmContactDispatchRecord>,
): CrmContactDispatchRecord | null {
  const key = canonicalPhoneMatchKey(phone);
  if (!key) return null;
  return registry[key] || null;
}

export interface ResendPolicyFilterResult {
  eligibleRecipients: Array<ResolvedBroadcastRecipient & { alreadyDispatched: boolean; dispatchCount: number }>;
  skippedAlreadyDispatched: Array<ResolvedBroadcastRecipient & { dispatchCount: number; lastCampaignTitle: string }>;
  alreadyDispatchedInAudienceCount: number;
}

/**
 * Applies the campaign's resend policy ("Disparar novamente ou não para os mesmos números"):
 * - allowResendToDispatched = false -> filters out contacts already present in dispatchedRegistry
 * - allowResendToDispatched = true  -> keeps all contacts and flags alreadyDispatched=true
 */
export function filterRecipientsByResendPolicy(
  recipients: ResolvedBroadcastRecipient[],
  registry: Record<string, CrmContactDispatchRecord>,
  allowResendToDispatched = false,
): ResendPolicyFilterResult {
  const eligibleRecipients: ResendPolicyFilterResult['eligibleRecipients'] = [];
  const skippedAlreadyDispatched: ResendPolicyFilterResult['skippedAlreadyDispatched'] = [];
  let alreadyDispatchedInAudienceCount = 0;

  for (const rec of recipients) {
    const key = canonicalPhoneMatchKey(rec.phoneDigits || rec.phone);
    const existing = key ? registry[key] : undefined;
    const wasDispatched = Boolean(existing && existing.dispatchCount > 0);

    if (wasDispatched) {
      alreadyDispatchedInAudienceCount += 1;
      if (!allowResendToDispatched) {
        skippedAlreadyDispatched.push({
          ...rec,
          dispatchCount: existing!.dispatchCount,
          lastCampaignTitle: existing!.lastCampaignTitle,
        });
        continue;
      }
    }

    eligibleRecipients.push({
      ...rec,
      alreadyDispatched: wasDispatched,
      dispatchCount: existing?.dispatchCount || 0,
    });
  }

  return {
    eligibleRecipients,
    skippedAlreadyDispatched,
    alreadyDispatchedInAudienceCount,
  };
}

/**
 * Parses a quick pasted or CSV/TXT imported list ("Nome, Telefone, Empresa" or "Telefone")
 * directly inside the Broadcast composer into clean CrmContact objects tagged source='csv'.
 */
export function parseQuickImportedBroadcastContacts(
  rawText: string,
  nowIso = new Date().toISOString(),
): CrmContact[] {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const seenPhones = new Set<string>();
  const contacts: CrmContact[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // Skip header lines
    if (/^(nome|name|contato)\s*[,;\t]/i.test(line)) continue;

    const parts = line.split(/[;\t,|]+/).map((p) => p.trim());
    let name = '';
    let phoneRaw = '';
    let company = '';

    for (const part of parts) {
      const digits = part.replace(/\D/g, '');
      if (!phoneRaw && digits.length >= 10 && digits.length <= 15) {
        phoneRaw = part;
      } else if (!name && part.length > 0) {
        name = part;
      } else if (!company && part.length > 0) {
        company = part;
      }
    }

    if (!phoneRaw) {
      const m = line.match(/(?:\+?\d[\d\s().-]{8,}\d)/);
      if (m) {
        phoneRaw = m[0];
        name = line.replace(m[0], '').replace(/[-,:;]+/g, ' ').trim();
      }
    }

    const norm = localNormalizePhone(phoneRaw);
    if (!norm.digits || norm.digits.length < 10) continue;
    const key = canonicalPhoneMatchKey(norm.digits);
    if (!key || seenPhones.has(key)) continue;
    seenPhones.add(key);

    const displayName = name || norm.formatted || `Contato Importado ${contacts.length + 1}`;
    contacts.push({
      id: `ct-imp-${Date.now()}-${i}`,
      name: displayName,
      company,
      phone: norm.formatted || `+${norm.digits}`,
      email: '',
      avatarInitials: localInitials(displayName),
      avatarTone: '#0D9488',
      notes: 'Importado via lista rápida para disparos.',
      createdAtIso: nowIso,
      source: 'csv',
    });
  }

  return contacts;
}

const INSTANT_AUDIENCE_SHORT_LABEL: Record<string, string> = {
  lista_importada: 'Lista Importada',
  contatos_selecionados: 'Contatos Selecionados',
  todos_contatos: 'Base Completa',
  nunca_enviei: '1º Contato',
  etapa_kanban: 'Etapa do Funil',
  clientes_erp: 'Clientes ERP',
  origem_contato: 'Por Origem',
};

export function buildInstantBroadcastTitle(
  audienceType: string,
  eligibleCount: number,
  nowDate = new Date(),
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${pad(nowDate.getDate())}/${pad(nowDate.getMonth() + 1)} ${pad(nowDate.getHours())}:${pad(nowDate.getMinutes())}`;
  const label = INSTANT_AUDIENCE_SHORT_LABEL[audienceType] || 'Disparo Rápido';
  return `Disparo · ${label} (${eligibleCount}) · ${stamp}`;
}

export function partitionBroadcastsByMode(broadcasts: CrmScheduledBroadcast[]): {
  instant: CrmScheduledBroadcast[];
  scheduled: CrmScheduledBroadcast[];
} {
  const instant: CrmScheduledBroadcast[] = [];
  const scheduled: CrmScheduledBroadcast[] = [];
  for (const item of broadcasts || []) {
    if (item.dispatchMode === 'imediato') {
      instant.push(item);
    } else {
      scheduled.push(item);
    }
  }
  instant.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  scheduled.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  return { instant, scheduled };
}

export type BroadcastContactDispatchFilter = 'todos' | 'novos' | 'disparados';

export interface BroadcastPickerFilterParams {
  contacts: CrmContact[];
  deals?: Array<{ contactId: string; stageId: string }>;
  neverMessagedContactIds?: Set<string>;
  dispatchedRegistry: Record<string, CrmContactDispatchRecord>;
  scope: 'lista_importada' | 'todos_contatos' | 'nunca_enviei' | 'etapa_kanban' | 'contatos_selecionados';
  importedSourceFilter?: 'todos_importados' | CrmContactSource;
  targetStageId?: string;
  dispatchStatusFilter?: BroadcastContactDispatchFilter;
  search?: string;
}

/**
 * Filters the contact directory shown in the left split-screen pane by audience scope,
 * imported source, funnel stage, dispatch status (todos / novos / disparados), and search query.
 */
export function filterBroadcastPickerContacts({
  contacts,
  deals = [],
  neverMessagedContactIds,
  dispatchedRegistry,
  scope,
  importedSourceFilter = 'todos_importados',
  targetStageId,
  dispatchStatusFilter = 'todos',
  search = '',
}: BroadcastPickerFilterParams): CrmContact[] {
  let base: CrmContact[] = contacts || [];

  if (scope === 'lista_importada') {
    base = filterImportedContacts(base, importedSourceFilter);
  } else if (scope === 'nunca_enviei' && neverMessagedContactIds) {
    base = base.filter((ct) => !ct.optedOut && neverMessagedContactIds.has(ct.id));
  } else if (scope === 'etapa_kanban') {
    const stageContacts = new Set(
      deals
        .filter((d) => !targetStageId || d.stageId === targetStageId)
        .map((d) => d.contactId),
    );
    base = base.filter((ct) => stageContacts.has(ct.id));
  }

  if (dispatchStatusFilter !== 'todos') {
    base = base.filter((ct) => {
      const dispatched = Boolean(getContactDispatchRecord(ct.phone, dispatchedRegistry));
      return dispatchStatusFilter === 'disparados' ? dispatched : !dispatched;
    });
  }

  const rawQuery = search.trim().toLowerCase();
  if (!rawQuery) return base;
  const queryDigits = rawQuery.replace(/\D/g, '');

  return base.filter((ct) => {
    const hay = `${ct.name} ${ct.company} ${ct.phone}`.toLowerCase();
    if (hay.includes(rawQuery)) return true;
    if (queryDigits.length >= 3) {
      const phoneDigits = (ct.phone || '').replace(/\D/g, '');
      return phoneDigits.includes(queryDigits);
    }
    return false;
  });
}


