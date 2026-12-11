import { AppState, Client, LedgerEntry } from '../types/apex';
import { isSelfOfficeClient } from './selfOfficeClient';
import { isIntercompanyEntry } from './intercompany';
import {
  isLedgerEntryOwnedByCompany,
  isLedgerEntryOwnedByOffice,
  resolveLedgerEntryOwnerCompanyId,
  resolveSelfOfficeId,
} from './ledgerOwnership';
import { resolveCompanyCustomersForCompany } from './companyCustomers';
import { stripOtherUsersManualSignatures } from './userManualSignature';

export {
  isLedgerEntryOwnedByCompany,
  isLedgerEntryOwnedByOffice,
  resolveLedgerEntryOwnerCompanyId,
  resolveSelfOfficeId,
};

/**
 * Strictly filters ledger entries to APEX's own financial records only.
 * External clients' payables (`tipo: 'p'`) and client-owned receivables (`ownerCompanyId !== selfId`)
 * are ALWAYS excluded.
 */
export const filterOfficeOwnedLedgerEntries = (
  entries: LedgerEntry[],
  clients: Client[],
  options?: { includeIntercompany?: boolean; tipo?: 'r' | 'p' },
): LedgerEntry[] =>
  (entries || []).filter((entry) => {
    if (options?.tipo && entry.tipo !== options.tipo) return false;
    if (!isLedgerEntryOwnedByOffice(entry, clients)) return false;
    if (!options?.includeIntercompany && isIntercompanyEntry(entry, clients)) return false;
    return true;
  });

/**
 * Resolves the strictly isolated ledger entries for dashboards, charts, exports, and reports.
 * - When scoped to a single external company (`activeClientId` or single-company `state.c`),
 *   returns ONLY that company's own entries (excluding APEX and all other companies).
 * - When viewing the global/administrative APEX dashboard, returns ONLY APEX-owned entries
 *   (NEVER incorporating client companies' payables or client-owned receivables).
 */
export const filterScopedDashboardLedgerEntries = (
  state: AppState,
  activeClientId?: string | null,
  options?: { includeIntercompany?: boolean },
): LedgerEntry[] => {
  const clients = state.c || [];
  const entries = state.l || [];
  const cleanId = String(activeClientId || '').trim();

  if (cleanId) {
    const target = clients.find((c) => c.id === cleanId);
    if (!target) return [];
    if (isSelfOfficeClient(target)) {
      return filterOfficeOwnedLedgerEntries(entries, clients, options);
    }
    return entries.filter((entry) => isLedgerEntryOwnedByCompany(entry, clients, cleanId));
  }

  // If AppState was already pre-scoped via scopeAppStateToClient to a single external company
  if (clients.length === 1 && !isSelfOfficeClient(clients[0])) {
    const singleId = clients[0].id;
    return entries.filter((entry) => isLedgerEntryInCompanyScope(entry, clients, singleId));
  }

  return filterOfficeOwnedLedgerEntries(entries, clients, options);
};

/**
 * Checks whether a single financial ledger entry (Contas a Receber or Contas a Pagar)
 * belongs to the selected company (`activeClientId`).
 * - When `activeClientId` is empty or refers to APEX (self-office): ONLY APEX-owned entries match.
 *   External client companies' payables and client-owned receivables NEVER leak into APEX.
 * - External client companies only see entries strictly owned by their `id` (or legacy APEX billing targeting `cli === id`).
 */
export const isLedgerEntryInCompanyScope = (
  entry: LedgerEntry,
  clients: Client[],
  activeClientId?: string | null,
): boolean => {
  const cleanId = String(activeClientId || '').trim();
  if (!cleanId) {
    return isLedgerEntryOwnedByOffice(entry, clients);
  }

  const targetClient = (clients || []).find((c) => c.id === cleanId);
  if (!targetClient) return false;

  if (isSelfOfficeClient(targetClient)) {
    return isLedgerEntryOwnedByOffice(entry, clients);
  }

  const ownerId = resolveLedgerEntryOwnerCompanyId(entry, clients);
  if (ownerId === cleanId) return true;

  // Legacy APEX-billed honorários targeting this client (no separate external owner)
  if (
    entry.tipo === 'r' &&
    isLedgerEntryOwnedByOffice(entry, clients) &&
    entry.cli === cleanId
  ) {
    return true;
  }

  return false;
};

export const filterLedgerEntriesForCompany = (
  entries: LedgerEntry[],
  clients: Client[],
  activeClientId?: string | null,
  tipo?: 'r' | 'p',
): LedgerEntry[] => {
  const cleanId = String(activeClientId || '').trim();
  return (entries || []).filter((entry) => {
    if (tipo && entry.tipo !== tipo) return false;
    return isLedgerEntryInCompanyScope(entry, clients, cleanId);
  });
};

/**
 * Strict fail-closed ledger filter for individual company views (Contas a Receber / Contas a Pagar).
 * Always requires a valid, existing companyId; returns an empty array if none is selected
 * so no company can ever view or mix records from another company.
 */
export const requireCompanyScopedLedgerEntries = (
  entries: LedgerEntry[],
  clients: Client[],
  companyId?: string | null,
  tipo?: 'r' | 'p',
): LedgerEntry[] => {
  const cleanId = String(companyId || '').trim();
  if (!cleanId) return [];
  const targetClient = (clients || []).find((c) => c.id === cleanId);
  if (!targetClient) return [];
  return filterLedgerEntriesForCompany(entries, clients, cleanId, tipo);
};

/**
 * Returns an AppState view strictly scoped to a single selected company (`clientId`).
 * When `clientId` is empty or does not match an existing company, returns `state` unchanged.
 * Used for read/filter views (Dashboard, Global Search, Reports, etc.) without mutating the source state.
 */
export const scopeAppStateToClient = (
  state: AppState,
  clientId?: string | null,
  options?: { viewerUserId?: string | null; canManageAllUsers?: boolean },
): AppState => {
  const cleanId = String(clientId || '').trim();
  if (!cleanId) return state;

  const targetClient = state.c.find((c) => c.id === cleanId);
  if (!targetClient) return state;

  const scopedTeam = options
    ? stripOtherUsersManualSignatures(
        (state.team || []).filter((m) => !m.empresaId || m.empresaId === cleanId),
        options.viewerUserId,
        Boolean(options.canManageAllUsers),
      )
    : state.team;

  return {
    ...state,
    c: [targetClient],
    team: scopedTeam,
    m: (state.m || []).filter((m) => m.cli === cleanId),
    l: filterLedgerEntriesForCompany(state.l || [], state.c, cleanId),
    d: (state.d || []).filter((d) => d.cli === cleanId),
    clientUploads: (state.clientUploads || []).filter((u) => u.cli === cleanId),
    portalRequests: (state.portalRequests || []).filter((r) => r.cli === cleanId),
    docRequests: (state.docRequests || []).filter((r) => r.cli === cleanId),
    recurringTasks: (state.recurringTasks || []).filter((t) => t.cli === cleanId),
    taxReminders: (state.taxReminders || []).filter((t) => t.cli === cleanId),
    hrEmployees: (state.hrEmployees || []).filter((e) => e.cli === cleanId),
    hrRequests: (state.hrRequests || []).filter((r) => r.cli === cleanId),
    hrPayrolls: (state.hrPayrolls || []).filter((p) => p.cli === cleanId),
    hrPayrollBatches: (state.hrPayrollBatches || []).filter((b) => b.cli === cleanId),
    hrTimeRecords: (state.hrTimeRecords || []).filter((t) => t.cli === cleanId),
    hrVacations: (state.hrVacations || []).filter((v) => v.cli === cleanId),
    hrLeaves: (state.hrLeaves || []).filter((l) => l.cli === cleanId),
    hrTerminations: (state.hrTerminations || []).filter((t) => t.cli === cleanId),
    hrEsocialEvents: (state.hrEsocialEvents || []).filter((e) => e.cli === cleanId),
    hrCharges: (state.hrCharges || []).filter((g) => g.cli === cleanId),
    hrAuditLogs: (state.hrAuditLogs || []).filter((a) => a.cli === cleanId),
    hrUnionsCct: (state.hrUnionsCct || []).filter((u) => !u.cli || u.cli === cleanId),
    hrSstRecords: (state.hrSstRecords || []).filter((s) => s.cli === cleanId),
    hrLaborProcesses: (state.hrLaborProcesses || []).filter((p) => p.cli === cleanId),
    hrOfficeTasks: (state.hrOfficeTasks || []).filter((t) => !t.cli || t.cli === cleanId),
    hrGeneratedDocs: (state.hrGeneratedDocs || []).filter((d) => d.cli === cleanId),
    journalEntries: (state.journalEntries || []).filter((j) => j.cli === cleanId),
    bookkeepingEntries: (state.bookkeepingEntries || []).filter((b) => b.cli === cleanId),
    clientFinancialBills: (state.clientFinancialBills || []).filter((b) => b.cli === cleanId),
    suppliers: (state.suppliers || []).filter(
      (s) => (s.cli || '') === cleanId || (!s.cli && isSelfOfficeClient(targetClient)),
    ),
    companyCustomers: resolveCompanyCustomersForCompany(state, cleanId),
    fiscalInvoices: (state.fiscalInvoices || []).filter((f) => f.cli === cleanId),
    meiMonthlyReports: (state.meiMonthlyReports || []).filter((r) => r.cli === cleanId),
    inventoryItems: (state.inventoryItems || []).filter((i) => i.cli === cleanId),
    clientMessages: (state.clientMessages || []).filter((m) => m.cli === cleanId),
    quotes: (state.quotes || []).filter(
      (q) => q.cli === cleanId || q.issuerClientId === cleanId,
    ),
    clientIssuedReceipts: (state.clientIssuedReceipts || []).filter((r) => r.cli === cleanId),
    clientFeedbacks: (state.clientFeedbacks || []).filter((f) => f.cli === cleanId),
    generatedContracts: (state.generatedContracts || []).filter((g) => g.clientId === cleanId),
    certidoes: (state.certidoes || []).filter((cert) => cert.clientId === cleanId),
    supportTickets: (state.supportTickets || []).filter((t) => t.clientId === cleanId),
    balanceTermsByClient: state.balanceTermsByClient?.[cleanId]
      ? { [cleanId]: state.balanceTermsByClient[cleanId] }
      : {},
    accountingBookRegistryByClient: state.accountingBookRegistryByClient?.[cleanId]
      ? { [cleanId]: state.accountingBookRegistryByClient[cleanId] }
      : {},
    explanatoryNotesByClient: state.explanatoryNotesByClient?.[cleanId]
      ? { [cleanId]: state.explanatoryNotesByClient[cleanId] }
      : {},
    accountingLockDateByClient: state.accountingLockDateByClient?.[cleanId]
      ? { [cleanId]: state.accountingLockDateByClient[cleanId] }
      : {},
    accountingIntakes: (state.accountingIntakes || []).filter((item) => item.cli === cleanId),
    monthlyClosings: (state.monthlyClosings || []).filter((item) => item.cli === cleanId),
    reportEmissionHistory: (state.reportEmissionHistory || []).filter(
      (item) => item.companyId === cleanId,
    ),
  };
};

/**
 * Strict isolation boundary for a single company inside the Client Portal / Client Area.
 * Guarantees that no other company's records, audit trail, or cross-company links are ever exposed.
 */
export const isolatePortalAppState = (
  state: AppState,
  clientId: string,
  options?: { viewerUserId?: string | null; canManageAllUsers?: boolean },
): AppState => {
  const cleanId = String(clientId || '').trim();
  const targetClient = (state.c || []).find((c) => c.id === cleanId);
  if (!cleanId || !targetClient) {
    return {
      ...state,
      c: [],
      m: [],
      l: [],
      d: [],
      audit: [],
      clientUploads: [],
      portalRequests: [],
      docRequests: [],
      recurringTasks: [],
      taxReminders: [],
      hrEmployees: [],
      hrRequests: [],
      hrPayrolls: [],
      hrPayrollBatches: [],
      hrTimeRecords: [],
      hrVacations: [],
      hrLeaves: [],
      hrTerminations: [],
      hrEsocialEvents: [],
      hrCharges: [],
      hrAuditLogs: [],
      hrUnionsCct: [],
      hrSstRecords: [],
      hrLaborProcesses: [],
      hrOfficeTasks: [],
      hrGeneratedDocs: [],
      journalEntries: [],
      bookkeepingEntries: [],
      clientFinancialBills: [],
      suppliers: [],
      companyCustomers: [],
      fiscalInvoices: [],
      meiMonthlyReports: [],
      inventoryItems: [],
      clientMessages: [],
      quotes: [],
      clientIssuedReceipts: [],
      clientFeedbacks: [],
      generatedContracts: [],
      certidoes: [],
      supportTickets: [],
      balanceTermsByClient: {},
      accountingBookRegistryByClient: {},
      explanatoryNotesByClient: {},
      accountingLockDateByClient: {},
      accountingIntakes: [],
      monthlyClosings: [],
      reportEmissionHistory: [],
    };
  }

  const scoped = scopeAppStateToClient(state, cleanId, {
    viewerUserId: options?.viewerUserId,
    canManageAllUsers: options?.canManageAllUsers ?? false,
  });
  return {
    ...scoped,
    audit: [],
    // Internal office DP collections are never exposed to the Client Area
    hrPayrollBatches: [],
    hrTimeRecords: [],
    hrVacations: [],
    hrLeaves: [],
    hrTerminations: [],
    hrEsocialEvents: [],
    hrCharges: [],
    hrAuditLogs: [],
    hrUnionsCct: [],
    hrSstRecords: [],
    hrLaborProcesses: [],
    hrOfficeTasks: [],
    hrGeneratedDocs: [],
    // Only expose this company's own client-facing or on-behalf report history
    reportEmissionHistory: (scoped.reportEmissionHistory || []).filter(
      (item) => item.companyId === cleanId && item.context !== 'escritorio_interno',
    ),
  };
};
