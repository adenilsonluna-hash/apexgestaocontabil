import { AppState, Client, LedgerEntry } from '../types/apex';
import { isSelfOfficeClient } from './selfOfficeClient';
import { resolveCompanyCustomersForCompany } from './companyCustomers';
import { stripOtherUsersManualSignatures } from './userManualSignature';

/**
 * Checks whether a single financial ledger entry (Contas a Receber or Contas a Pagar)
 * belongs to the selected company (`activeClientId`).
 * - External client companies only see entries strictly linked to their own `id`.
 * - APEX (the accounting office itself) receives all Contas a Receber (`tipo === 'r'`)
 *   paid by client companies and avulso payers, plus internal office payables (`tipo === 'p'` with no external `cli`).
 */
export const isLedgerEntryInCompanyScope = (
  entry: LedgerEntry,
  clients: Client[],
  activeClientId?: string | null,
): boolean => {
  const cleanId = String(activeClientId || '').trim();
  if (!cleanId) return true;
  if (entry.cli === cleanId) return true;
  const targetClient = clients.find((c) => c.id === cleanId);
  if (!targetClient) return false;
  const targetIsSelfOffice = isSelfOfficeClient(targetClient);
  if (!targetIsSelfOffice) return false;
  return entry.tipo === 'r' || (entry.tipo === 'p' && !entry.cli);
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
