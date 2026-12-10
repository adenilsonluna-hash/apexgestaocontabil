import { AppState, LocalUser, ThemeMode } from '../types/apex';
import { normalizeBrandSettings } from './brandMedia';
import { normalizePdfFooterConfig } from './pdfFooter';
import {
  clampPayableAlertDays,
  clampReceivableAlertDays,
  createSeededState,
  DEFAULT_CONFIG,
  DEFAULT_DOCUMENT_TYPES,
  DEFAULT_PAYABLE_ALERT_DAYS,
  DEFAULT_PERMISSIONS,
  DEFAULT_PROVIDER,
  DEFAULT_RECEIVABLE_ALERT_DAYS,
  resolveStaffPermissions,
} from './finance';
import {
  clampToleranceDays,
  DEFAULT_TAX_TOLERANCE_DAYS,
  resolveTaxDefaultTemplates,
} from './taxReminders';
import { clampCertificateAlertDays } from './certificateValidity';
import { normalizeScheduledBackupConfig } from './scheduledDriveBackup';
import { normalizeDriveAutoRestoreConfig } from './driveAutoRestore';
import { normalizeAlertRemindersConfig } from './alertReminders';
import { normalizeMonthlyPendingEmailConfig } from './monthlyPendingSummary';
import {
  ensureAuthUsersHaveUniqueCodes,
  ensureClientsHaveUniqueCodes,
  ensureContractsHaveUniqueCodes,
  ensureTeamHasUniqueCodes,
} from './entityCodes';
import { migrateLegacyContractsForClientIntegration } from './clientContractsEngine';
import { todayIso } from './format';
import { seedTeamFromAccountants } from './users';
import { resolveRadarNiches } from './radarNiches';
import { ensureSuppliersHaveCodes } from './suppliers';
import { ensureCompanyCustomersHaveCodes } from './companyCustomers';

export const STATE_STORAGE_KEY = 'caixafacil1';
export const AUTH_STORAGE_KEY = 'apex_auth';
export const SESSION_STORAGE_KEY = 'apex_sessao';
export const THEME_STORAGE_KEY = 'apex_tema';
export const LOCAL_STATE_UPDATED_AT_KEY = 'apex_state_updated_at';
export const LOCAL_STATE_USER_EDITED_KEY = 'apex_state_user_edited';

export interface LocalStateSyncMeta {
  lastUpdatedAtIso: string | null;
  hasUserEdits: boolean;
}

export const getLocalStateSyncMeta = (): LocalStateSyncMeta => {
  try {
    return {
      lastUpdatedAtIso: localStorage.getItem(LOCAL_STATE_UPDATED_AT_KEY) || null,
      hasUserEdits: localStorage.getItem(LOCAL_STATE_USER_EDITED_KEY) === '1',
    };
  } catch {
    return { lastUpdatedAtIso: null, hasUserEdits: false };
  }
};

export const markLocalStateUserEdited = (isoTimestamp?: string): string => {
  const iso = isoTimestamp || new Date().toISOString();
  try {
    localStorage.setItem(LOCAL_STATE_UPDATED_AT_KEY, iso);
    localStorage.setItem(LOCAL_STATE_USER_EDITED_KEY, '1');
  } catch {
    // Ignore storage quota issues safely
  }
  return iso;
};

export const setLocalStateRestoredMeta = (isoTimestamp?: string): void => {
  const iso = isoTimestamp || new Date().toISOString();
  try {
    localStorage.setItem(LOCAL_STATE_UPDATED_AT_KEY, iso);
    localStorage.setItem(LOCAL_STATE_USER_EDITED_KEY, '1');
  } catch {
    // Ignore storage quota issues safely
  }
};

export const clearLocalStateSyncMeta = (): void => {
  try {
    localStorage.removeItem(LOCAL_STATE_UPDATED_AT_KEY);
    localStorage.removeItem(LOCAL_STATE_USER_EDITED_KEY);
  } catch {
    // Ignore
  }
};

export const normalizeAppState = (raw: Partial<AppState> | null | undefined): AppState => {
  const base = createSeededState();
  if (!raw || typeof raw !== 'object') {
    return {
      ...base,
      config: {
        ...base.config,
        taxDefaults: resolveTaxDefaultTemplates(base.config.taxDefaults),
        taxToleranceDays: clampToleranceDays(
          base.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
        ),
        payableAlertDays: clampPayableAlertDays(
          base.config.payableAlertDays ?? DEFAULT_PAYABLE_ALERT_DAYS,
        ),
        receivableAlertDays: clampReceivableAlertDays(
          base.config.receivableAlertDays ?? DEFAULT_RECEIVABLE_ALERT_DAYS,
        ),
        alertReminders: normalizeAlertRemindersConfig(base.config.alertReminders, {
          taxToleranceDays: base.config.taxToleranceDays,
          receivableAlertDays: base.config.receivableAlertDays,
          payableAlertDays: base.config.payableAlertDays,
        }),
        scheduledBackup: normalizeScheduledBackupConfig(base.config.scheduledBackup),
        driveAutoRestore: normalizeDriveAutoRestoreConfig(
          base.config.driveAutoRestore,
          base.config.prest.email,
        ),
        monthlyPendingEmail: normalizeMonthlyPendingEmailConfig(base.config.monthlyPendingEmail),
        radarNiches: resolveRadarNiches(base.config.radarNiches),
      },
    };
  }

  const hasLegacyContent =
    Array.isArray(raw.c) || Array.isArray(raw.l) || Array.isArray(raw.m);

  const tpList =
    Array.isArray(raw.tp) && raw.tp.length > 0
      ? raw.tp
      : DEFAULT_DOCUMENT_TYPES.map((t) => ({ ...t }));

  const config = raw.config
    ? {
        padrao: { ...DEFAULT_PERMISSIONS, ...(raw.config.padrao || {}) },
        prest: {
          ...DEFAULT_PROVIDER,
          ...(raw.config.prest || {}),
          brand: normalizeBrandSettings(raw.config.prest?.brand, DEFAULT_PROVIDER.brand),
          pdfFooter: normalizePdfFooterConfig(raw.config.prest?.pdfFooter),
        },
        taxDefaults: resolveTaxDefaultTemplates(raw.config.taxDefaults),
        taxToleranceDays: clampToleranceDays(
          raw.config.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
        ),
        payableAlertDays: clampPayableAlertDays(
          raw.config.payableAlertDays ?? DEFAULT_PAYABLE_ALERT_DAYS,
        ),
        receivableAlertDays: clampReceivableAlertDays(
          raw.config.receivableAlertDays ?? DEFAULT_RECEIVABLE_ALERT_DAYS,
        ),
        alertReminders: normalizeAlertRemindersConfig(raw.config.alertReminders, {
          taxToleranceDays: raw.config.taxToleranceDays,
          receivableAlertDays: raw.config.receivableAlertDays,
          payableAlertDays: raw.config.payableAlertDays,
        }),
        scheduledBackup: normalizeScheduledBackupConfig(raw.config.scheduledBackup),
        driveAutoRestore: normalizeDriveAutoRestoreConfig(
          raw.config.driveAutoRestore,
          raw.config.prest?.email || DEFAULT_PROVIDER.email,
        ),
        monthlyPendingEmail: normalizeMonthlyPendingEmailConfig(raw.config.monthlyPendingEmail),
        radarNiches: resolveRadarNiches(raw.config.radarNiches),
        certificateAlertDays: clampCertificateAlertDays(raw.config.certificateAlertDays),
        ...(raw.config.a3Preferences ? { a3Preferences: raw.config.a3Preferences } : {}),
      }
    : {
        ...DEFAULT_CONFIG,
        taxDefaults: resolveTaxDefaultTemplates(DEFAULT_CONFIG.taxDefaults),
        taxToleranceDays: clampToleranceDays(
          DEFAULT_CONFIG.taxToleranceDays ?? DEFAULT_TAX_TOLERANCE_DAYS,
        ),
        payableAlertDays: clampPayableAlertDays(
          DEFAULT_CONFIG.payableAlertDays ?? DEFAULT_PAYABLE_ALERT_DAYS,
        ),
        receivableAlertDays: clampReceivableAlertDays(
          DEFAULT_CONFIG.receivableAlertDays ?? DEFAULT_RECEIVABLE_ALERT_DAYS,
        ),
        certificateAlertDays: clampCertificateAlertDays(DEFAULT_CONFIG.certificateAlertDays),
        alertReminders: normalizeAlertRemindersConfig(DEFAULT_CONFIG.alertReminders, {
          taxToleranceDays: DEFAULT_CONFIG.taxToleranceDays,
          receivableAlertDays: DEFAULT_CONFIG.receivableAlertDays,
          payableAlertDays: DEFAULT_CONFIG.payableAlertDays,
        }),
        scheduledBackup: normalizeScheduledBackupConfig(DEFAULT_CONFIG.scheduledBackup),
        driveAutoRestore: normalizeDriveAutoRestoreConfig(
          DEFAULT_CONFIG.driveAutoRestore,
          DEFAULT_CONFIG.prest.email,
        ),
        monthlyPendingEmail: normalizeMonthlyPendingEmailConfig(DEFAULT_CONFIG.monthlyPendingEmail),
        radarNiches: resolveRadarNiches(DEFAULT_CONFIG.radarNiches),
      };

  const normalizedClients = ensureClientsHaveUniqueCodes(
    Array.isArray(raw.c)
      ? raw.c.map((client) => ({
          ...client,
          ...(client.brand ? { brand: normalizeBrandSettings(client.brand) } : {}),
          ...(client.pt
            ? { pt: { ...client.pt, p: { ...DEFAULT_PERMISSIONS, ...client.pt.p } } }
            : {}),
          ...(client.tutorialAccess ? { tutorialAccess: client.tutorialAccess } : {}),
        }))
      : hasLegacyContent
        ? []
        : base.c,
  );
  const normalizedPlans = Array.isArray(raw.pl) ? raw.pl : base.pl;
  const normalizedContracts = migrateLegacyContractsForClientIntegration(
    ensureContractsHaveUniqueCodes(
      Array.isArray(raw.m) ? raw.m : hasLegacyContent ? [] : base.m,
    ),
    normalizedPlans,
    normalizedClients,
    config.prest,
    todayIso(),
  );

  return {
    c: normalizedClients,
    l: Array.isArray(raw.l) ? raw.l : hasLegacyContent ? [] : base.l,
    m: normalizedContracts,
    d: Array.isArray(raw.d) ? raw.d : [],
    pl: normalizedPlans,
    tp: tpList,
    rn: typeof raw.rn === 'number' ? raw.rn : 0,
    modelo: raw.modelo ?? 1,
    plSeed: raw.plSeed ?? 1,
    tpSeed: raw.tpSeed ?? 1,
    t: raw.t || Date.now(),
    config,
    portalRequests: Array.isArray(raw.portalRequests)
      ? raw.portalRequests.map((req) => ({
          ...req,
          perm: { ...DEFAULT_PERMISSIONS, ...(req.perm || {}) },
        }))
      : [],
    clientUploads: Array.isArray(raw.clientUploads) ? raw.clientUploads : [],
    hrEmployees: Array.isArray(raw.hrEmployees)
      ? raw.hrEmployees
      : hasLegacyContent
        ? []
        : base.hrEmployees,
    hrRequests: Array.isArray(raw.hrRequests) ? raw.hrRequests : [],
    hrPayrolls: Array.isArray(raw.hrPayrolls) ? raw.hrPayrolls : [],
    hrPayrollBatches: Array.isArray(raw.hrPayrollBatches) ? raw.hrPayrollBatches : [],
    hrTimeRecords: Array.isArray(raw.hrTimeRecords) ? raw.hrTimeRecords : [],
    hrVacations: Array.isArray(raw.hrVacations) ? raw.hrVacations : [],
    hrLeaves: Array.isArray(raw.hrLeaves) ? raw.hrLeaves : [],
    hrTerminations: Array.isArray(raw.hrTerminations) ? raw.hrTerminations : [],
    hrEsocialEvents: Array.isArray(raw.hrEsocialEvents) ? raw.hrEsocialEvents : [],
    hrCharges: Array.isArray(raw.hrCharges) ? raw.hrCharges : [],
    hrUnionsCct: Array.isArray(raw.hrUnionsCct) ? raw.hrUnionsCct : [],
    hrSstRecords: Array.isArray(raw.hrSstRecords) ? raw.hrSstRecords : [],
    hrLaborProcesses: Array.isArray(raw.hrLaborProcesses) ? raw.hrLaborProcesses : [],
    hrOfficeTasks: Array.isArray(raw.hrOfficeTasks) ? raw.hrOfficeTasks : [],
    hrGeneratedDocs: Array.isArray(raw.hrGeneratedDocs) ? raw.hrGeneratedDocs : [],
    hrAuditLogs: Array.isArray(raw.hrAuditLogs) ? raw.hrAuditLogs : [],
    bookkeepingEntries: Array.isArray(raw.bookkeepingEntries)
      ? raw.bookkeepingEntries
      : hasLegacyContent
        ? []
        : base.bookkeepingEntries,
    clientFinancialBills: Array.isArray(raw.clientFinancialBills)
      ? raw.clientFinancialBills
      : [],
    suppliers: Array.isArray(raw.suppliers)
      ? ensureSuppliersHaveCodes(raw.suppliers)
      : hasLegacyContent
        ? []
        : ensureSuppliersHaveCodes(base.suppliers || []),
    companyCustomers: Array.isArray(raw.companyCustomers)
      ? ensureCompanyCustomersHaveCodes(raw.companyCustomers)
      : hasLegacyContent
        ? []
        : ensureCompanyCustomersHaveCodes(base.companyCustomers || []),
    docRequests: Array.isArray(raw.docRequests)
      ? raw.docRequests
      : hasLegacyContent
        ? []
        : base.docRequests,
    taxReminders: Array.isArray(raw.taxReminders)
      ? raw.taxReminders
      : hasLegacyContent
        ? []
        : base.taxReminders,
    recurringTasks: Array.isArray(raw.recurringTasks)
      ? raw.recurringTasks
      : hasLegacyContent
        ? []
        : base.recurringTasks,
    clientMessages: Array.isArray(raw.clientMessages)
      ? raw.clientMessages
      : hasLegacyContent
        ? []
        : base.clientMessages,
    accountants:
      Array.isArray(raw.accountants) && raw.accountants.length > 0
        ? raw.accountants
        : base.accountants,
    generatedContracts: Array.isArray(raw.generatedContracts)
      ? raw.generatedContracts
      : [],
    signedDocuments: Array.isArray(raw.signedDocuments)
      ? raw.signedDocuments
      : [],
    certidoes: Array.isArray(raw.certidoes) ? raw.certidoes : [],
    favoritePortalIds: Array.isArray(raw.favoritePortalIds) ? raw.favoritePortalIds : [],
    customPortals: Array.isArray(raw.customPortals) ? raw.customPortals : [],
    completedAgendaKeys: Array.isArray(raw.completedAgendaKeys) ? raw.completedAgendaKeys : [],
    companyBalances: Array.isArray(raw.companyBalances) ? raw.companyBalances : [],
    companyChecklists: Array.isArray(raw.companyChecklists) ? raw.companyChecklists : [],
    quotes: Array.isArray(raw.quotes)
      ? raw.quotes
      : hasLegacyContent
        ? []
        : base.quotes || [],
    clientIssuedReceipts: Array.isArray(raw.clientIssuedReceipts)
      ? raw.clientIssuedReceipts
      : [],
    clientFeedbacks: Array.isArray(raw.clientFeedbacks) ? raw.clientFeedbacks : [],
    supportTickets: Array.isArray(raw.supportTickets) ? raw.supportTickets : [],
    notificationHistory: Array.isArray(raw.notificationHistory)
      ? raw.notificationHistory
      : hasLegacyContent
        ? []
        : base.notificationHistory || [],
    chartAccounts:
      Array.isArray(raw.chartAccounts) && raw.chartAccounts.length > 0
        ? raw.chartAccounts
        : base.chartAccounts,
    journalEntries: Array.isArray(raw.journalEntries)
      ? raw.journalEntries
      : hasLegacyContent
        ? []
        : base.journalEntries,
    balanceTermsByClient:
      raw.balanceTermsByClient && typeof raw.balanceTermsByClient === 'object'
        ? raw.balanceTermsByClient
        : {},
    accountingBookRegistryByClient:
      raw.accountingBookRegistryByClient && typeof raw.accountingBookRegistryByClient === 'object'
        ? raw.accountingBookRegistryByClient
        : {},
    explanatoryNotesByClient:
      raw.explanatoryNotesByClient && typeof raw.explanatoryNotesByClient === 'object'
        ? raw.explanatoryNotesByClient
        : {},
    accountingLockDateByClient:
      raw.accountingLockDateByClient && typeof raw.accountingLockDateByClient === 'object'
        ? raw.accountingLockDateByClient
        : {},
    accountingIntakes: Array.isArray(raw.accountingIntakes) ? raw.accountingIntakes : [],
    monthlyClosings: Array.isArray(raw.monthlyClosings) ? raw.monthlyClosings : [],
    normativeRules: Array.isArray(raw.normativeRules) ? raw.normativeRules : [],
    fiscalInvoices: Array.isArray(raw.fiscalInvoices)
      ? raw.fiscalInvoices
      : hasLegacyContent
        ? []
        : base.fiscalInvoices,
    meiMonthlyReports: Array.isArray(raw.meiMonthlyReports)
      ? raw.meiMonthlyReports
      : [],
    inventoryItems: Array.isArray(raw.inventoryItems)
      ? raw.inventoryItems
      : [],
    importedOfxFitIds: Array.isArray(raw.importedOfxFitIds)
      ? raw.importedOfxFitIds
      : [],
    radarNicheTagsByUrl:
      raw.radarNicheTagsByUrl && typeof raw.radarNicheTagsByUrl === 'object'
        ? raw.radarNicheTagsByUrl
        : {},
    radarConsumptionLogs: Array.isArray(raw.radarConsumptionLogs)
      ? raw.radarConsumptionLogs
      : hasLegacyContent
        ? []
        : base.radarConsumptionLogs || [],
    ...(raw.crmApex && typeof raw.crmApex === 'object' ? { crmApex: raw.crmApex } : {}),
    reportEmissionHistory: Array.isArray(raw.reportEmissionHistory)
      ? raw.reportEmissionHistory
      : [],
    passwordRevocationRequests: Array.isArray(raw.passwordRevocationRequests)
      ? raw.passwordRevocationRequests
      : [],
    audit: Array.isArray(raw.audit) ? raw.audit : [],
    team: (() => {
      const normalizedAccountants =
        Array.isArray(raw.accountants) && raw.accountants.length > 0
          ? raw.accountants
          : base.accountants;
      const rawTeam = Array.isArray(raw.team)
        ? raw.team.map((member) => ({
            ...member,
            ...(member.permissions
              ? { permissions: resolveStaffPermissions(member.papel, member.permissions) }
              : {}),
          }))
        : [];
      return ensureTeamHasUniqueCodes(seedTeamFromAccountants(rawTeam, normalizedAccountants));
    })(),
  };
};

export const loadAppState = (): AppState => {
  try {
    const raw = localStorage.getItem(STATE_STORAGE_KEY);
    if (!raw) {
      const seeded = normalizeAppState(createSeededState());
      localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return normalizeAppState(JSON.parse(raw));
  } catch {
    return normalizeAppState(createSeededState());
  }
};

export const saveAppState = (state: AppState): void => {
  const next = { ...state, t: Date.now() };
  try {
    localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues safely
  }
};

export const loadAuthUsers = (): LocalUser[] => {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.users)
      ? ensureAuthUsersHaveUniqueCodes(parsed.users)
      : [];
  } catch {
    return [];
  }
};

export const saveAuthUsers = (users: LocalUser[]): void => {
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ users }));
  } catch {
    // Ignore
  }
};

export const getSessionUserKey = (): string | null => {
  try {
    return sessionStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const setSessionUserKey = (userKey: string | null): void => {
  try {
    if (userKey) sessionStorage.setItem(SESSION_STORAGE_KEY, userKey);
    else sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
};

export const hashPassword = async (password: string, salt: string): Promise<string> => {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

export const loadTheme = (): ThemeMode => {
  try {
    const t = localStorage.getItem(THEME_STORAGE_KEY);
    if (t === 'light' || t === 'dark' || t === 'auto') return t;
  } catch {
    // Ignore
  }
  return 'light';
};

export const saveTheme = (theme: ThemeMode): void => {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore
  }
};

// Lightweight IndexedDB + in-memory file payload store so uploaded files & PDFs persist reliably across reloads
const DB_NAME = 'apex_files_db';
const STORE_NAME = 'blobs';
const INLINE_DATA_URL_MAX_BYTES = 220 * 1024; // <= 220 KB persisted directly as data URL so small PDFs/receipts survive cache resets & JSON backups
const MEMORY_BLOBS = new Map<string, Blob>();

const openFilesDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

export const dataUrlToBlob = (dataUrl: string): Blob | null => {
  const clean = String(dataUrl || '').trim();
  if (!clean.startsWith('data:')) return null;
  const commaIdx = clean.indexOf(',');
  if (commaIdx < 0) return null;

  const meta = clean.slice(5, commaIdx);
  const payload = clean.slice(commaIdx + 1);
  const parts = meta.split(';').filter(Boolean);
  const isBase64 = parts.some((p) => p.toLowerCase() === 'base64');
  const mimeType =
    parts.find((p) => p.includes('/')) || 'application/octet-stream';

  try {
    if (isBase64) {
      const normalized = payload.replace(/\s+/g, '');
      const binary = atob(normalized);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type: mimeType });
    }
    const decoded = decodeURIComponent(payload);
    return new Blob([decoded], { type: mimeType });
  } catch {
    return null;
  }
};

export const sanitizeDownloadFilename = (filename: string): string => {
  const cleaned = String(filename || '')
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'documento-apex.pdf';
};

export const cacheBlobInMemory = (aid: string, blob: Blob): void => {
  if (!aid || !blob || blob.size <= 0) return;
  MEMORY_BLOBS.set(aid, blob);
};

export const storeUploadedBlob = async (
  aid: string,
  blob: Blob,
): Promise<{ aid: string; url: string; sizeBytes: number }> => {
  const sizeBytes = blob.size;
  if (aid && sizeBytes > 0) {
    MEMORY_BLOBS.set(aid, blob);
  }

  let storedInDb = false;
  try {
    const db = await openFilesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(blob, aid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    storedInDb = true;
  } catch {
    storedInDb = false;
  }

  // Persist inline data URL for compact files (<=220 KB) or when IndexedDB is unavailable,
  // avoiding dead ephemeral `blob:` URLs in localStorage after reload/origin changes.
  if (sizeBytes > 0 && (sizeBytes <= INLINE_DATA_URL_MAX_BYTES || !storedInDb)) {
    try {
      const dataUrl = await blobToDataUrl(blob);
      if (dataUrl.startsWith('data:')) {
        return { aid, url: dataUrl, sizeBytes };
      }
    } catch {
      // Fall through to empty URL (resolved via aid in IndexedDB / memory)
    }
  }

  return { aid, url: '', sizeBytes };
};

export interface ResolvedBlobResource {
  blob: Blob;
  objectUrl: string;
  revoke: boolean;
  mimeType: string;
}

export const resolveStoredBlob = async (
  aid?: string,
  fallbackUrl?: string,
): Promise<ResolvedBlobResource | null> => {
  // 1. In-memory session cache (instant & immune to IndexedDB quota/privacy blocks)
  if (aid && MEMORY_BLOBS.has(aid)) {
    const memBlob = MEMORY_BLOBS.get(aid)!;
    if (memBlob && memBlob.size > 0) {
      return {
        blob: memBlob,
        objectUrl: URL.createObjectURL(memBlob),
        revoke: true,
        mimeType: memBlob.type || '',
      };
    }
  }

  // 2. IndexedDB persistent local store
  if (aid) {
    try {
      const db = await openFilesDb();
      const stored = await new Promise<Blob | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(aid);
        req.onsuccess = () => resolve(req.result as Blob | undefined);
        req.onerror = () => reject(req.error);
      });
      if (stored && stored.size > 0) {
        MEMORY_BLOBS.set(aid, stored);
        return {
          blob: stored,
          objectUrl: URL.createObjectURL(stored),
          revoke: true,
          mimeType: stored.type || '',
        };
      }
    } catch {
      // Fall through to fallbackUrl
    }
  }

  const cleanUrl = String(fallbackUrl || '').trim();
  if (!cleanUrl || cleanUrl === '#') return null;

  // 3. Inline data: URL (decoded synchronously — never fails due to CSP/fetch restrictions)
  if (cleanUrl.startsWith('data:')) {
    const decoded = dataUrlToBlob(cleanUrl);
    if (!decoded || decoded.size === 0) return null;
    if (aid) MEMORY_BLOBS.set(aid, decoded);
    return {
      blob: decoded,
      objectUrl: URL.createObjectURL(decoded),
      revoke: true,
      mimeType: decoded.type || '',
    };
  }

  // 4. Reject ephemeral blob: URLs immediately (live session files are already resolved via
  //    target.blob, MEMORY_BLOBS, IndexedDB, or data: URL; persisted blob: URLs from earlier
  //    sessions/origins are guaranteed dead and fetching them emits browser console errors).
  if (cleanUrl.startsWith('blob:')) {
    return null;
  }

  // 5. Live http(s): / relative URL (verified via fetch)
  try {
    const res = await fetch(cleanUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size === 0) return null;
    if (aid) MEMORY_BLOBS.set(aid, blob);
    return {
      blob,
      objectUrl: URL.createObjectURL(blob),
      revoke: true,
      mimeType: blob.type || res.headers.get('content-type') || '',
    };
  } catch {
    return null;
  }
};

export const getUploadedBlob = async (
  aid?: string,
  fallbackUrl?: string,
): Promise<Blob | null> => {
  const resolved = await resolveStoredBlob(aid, fallbackUrl);
  if (!resolved) return null;
  if (resolved.revoke && resolved.objectUrl) {
    try {
      URL.revokeObjectURL(resolved.objectUrl);
    } catch {
      // Ignore cleanup error
    }
  }
  return resolved.blob;
};

export const resolveStoredBlobUrl = async (aid: string, fallbackUrl: string): Promise<string> => {
  const resolved = await resolveStoredBlob(aid, fallbackUrl);
  if (resolved) return resolved.objectUrl;
  const clean = String(fallbackUrl || '').trim();
  // Never return a dead/expired blob: URL or empty placeholder
  if (!clean || clean === '#' || clean.startsWith('blob:')) return '';
  return clean;
};

export const deleteStoredBlob = async (aid: string): Promise<void> => {
  if (!aid) return;
  MEMORY_BLOBS.delete(aid);
  try {
    const db = await openFilesDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(aid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
};

export interface ExportedBlobsBundle {
  blobs: Record<string, string>;
  exportedCount: number;
  skippedCount: number;
  totalBytes: number;
}

export const exportAllStoredBlobs = async (opts?: {
  maxPerFileBytes?: number;
  maxTotalBytes?: number;
}): Promise<ExportedBlobsBundle> => {
  const maxPerFileBytes = opts?.maxPerFileBytes ?? 1_500_000;
  const maxTotalBytes = opts?.maxTotalBytes ?? 6_000_000;
  const blobs: Record<string, string> = {};
  let exportedCount = 0;
  let skippedCount = 0;
  let totalBytes = 0;

  const collected = new Map<string, Blob>();
  for (const [k, b] of MEMORY_BLOBS.entries()) {
    if (k && b && b.size > 0) collected.set(k, b);
  }

  try {
    const db = await openFilesDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve();
          return;
        }
        const key = String(cursor.key || '');
        const val = cursor.value;
        if (key && val instanceof Blob && val.size > 0 && !collected.has(key)) {
          collected.set(key, val);
        }
        cursor.continue();
      };
      cursorReq.onerror = () => resolve();
    });
  } catch {
    // IndexedDB unavailable in headless/private contexts; use in-memory blobs only
  }

  for (const [aid, blob] of collected.entries()) {
    if (blob.size > maxPerFileBytes || totalBytes + blob.size > maxTotalBytes) {
      skippedCount += 1;
      continue;
    }
    try {
      const dataUrl = await blobToDataUrl(blob);
      if (dataUrl.startsWith('data:')) {
        blobs[aid] = dataUrl;
        exportedCount += 1;
        totalBytes += blob.size;
      } else {
        skippedCount += 1;
      }
    } catch {
      skippedCount += 1;
    }
  }

  return { blobs, exportedCount, skippedCount, totalBytes };
};

export const restoreEmbeddedBlobs = async (
  embeddedBlobs?: Record<string, string>,
): Promise<number> => {
  if (!embeddedBlobs || typeof embeddedBlobs !== 'object') return 0;
  let restored = 0;
  const entries = Object.entries(embeddedBlobs);
  if (entries.length === 0) return 0;

  let db: IDBDatabase | null = null;
  try {
    db = await openFilesDb();
  } catch {
    db = null;
  }

  for (const [aid, dataUrl] of entries) {
    if (!aid || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) continue;
    const blob = dataUrlToBlob(dataUrl);
    if (!blob || blob.size === 0) continue;
    MEMORY_BLOBS.set(aid, blob);
    if (db) {
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db!.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put(blob, aid);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch {
        // Keep in memory cache even if IDB quota exceeded
      }
    }
    restored += 1;
  }

  return restored;
};

export const triggerDownload = async (filename: string, urlOrBlob: string | Blob): Promise<void> => {
  const safeName = sanitizeDownloadFilename(filename);
  let url = '';
  let revoke = false;

  if (typeof urlOrBlob === 'string') {
    const clean = urlOrBlob.trim();
    if (!clean || clean === '#') {
      throw new Error('Arquivo indisponível para download.');
    }
    if (clean.startsWith('data:')) {
      const decoded = dataUrlToBlob(clean);
      if (!decoded || decoded.size === 0) {
        throw new Error('Conteúdo do arquivo inválido para download.');
      }
      url = URL.createObjectURL(decoded);
      revoke = true;
    } else if (clean.startsWith('blob:')) {
      const res = await fetch(clean).catch(() => null);
      if (!res || !res.ok) {
        throw new Error('O arquivo local expirou no cache do navegador.');
      }
      const fetchedBlob = await res.blob();
      if (!fetchedBlob || fetchedBlob.size === 0) {
        throw new Error('Arquivo vazio ou indisponível para download.');
      }
      url = URL.createObjectURL(fetchedBlob);
      revoke = true;
    } else {
      url = clean;
    }
  } else {
    if (!urlOrBlob || urlOrBlob.size === 0) {
      throw new Error('Arquivo vazio ou indisponível para download.');
    }
    url = URL.createObjectURL(urlOrBlob);
    revoke = true;
  }

  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
  }, 150);
  if (revoke) {
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup errors
      }
    }, 60_000);
  }
};

export interface BackupSummary {
  clients: number;
  entries: number;
  receivablesCount: number;
  payablesCount: number;
  clientBillsCount: number;
  totalReceivablesValue: number;
  totalPayablesValue: number;
  suppliers: number;
  companyCustomers: number;
  contracts: number;
  documents: number;
  employees: number;
  payrolls: number;
  journalEntries: number;
  fiscalInvoices: number;
  teamMembers: number;
  authUsersCount: number;
  embeddedBlobsCount: number;
  exportedAt?: string;
  snapshotId?: string;
}

export interface ParsedBackupResult {
  ok: true;
  state: AppState;
  authUsers?: LocalUser[];
  embeddedBlobs?: Record<string, string>;
  summary: BackupSummary;
}

export interface ParsedBackupError {
  ok: false;
  error: string;
}

export const computeBackupSummary = (
  normalized: AppState,
  authUsers?: LocalUser[],
  embeddedBlobs?: Record<string, string>,
  meta?: { exportedAt?: string; snapshotId?: string },
): BackupSummary => {
  const bills = normalized.clientFinancialBills || [];
  const ledgerReceivables = normalized.l.filter((item) => item.tipo === 'r');
  const ledgerPayables = normalized.l.filter((item) => item.tipo === 'p');
  const billReceivables = bills.filter((b) => b.tipo === 'receber');
  const billPayables = bills.filter((b) => b.tipo === 'pagar');

  const totalReceivablesValue =
    ledgerReceivables.reduce((acc, item) => acc + (Number(item.valor) || 0), 0) +
    billReceivables.reduce((acc, item) => acc + (Number(item.valor) || 0), 0);
  const totalPayablesValue =
    ledgerPayables.reduce((acc, item) => acc + (Number(item.valor) || 0), 0) +
    billPayables.reduce((acc, item) => acc + (Number(item.valor) || 0), 0);

  return {
    clients: normalized.c.length,
    entries: normalized.l.length,
    receivablesCount: ledgerReceivables.length + billReceivables.length,
    payablesCount: ledgerPayables.length + billPayables.length,
    clientBillsCount: bills.length,
    totalReceivablesValue,
    totalPayablesValue,
    suppliers: (normalized.suppliers || []).length,
    companyCustomers: (normalized.companyCustomers || []).length,
    contracts: normalized.m.length,
    documents: normalized.d.length + (normalized.clientUploads || []).length,
    employees: (normalized.hrEmployees || []).length,
    payrolls: (normalized.hrPayrolls || []).length,
    journalEntries:
      (normalized.journalEntries || []).length + (normalized.bookkeepingEntries || []).length,
    fiscalInvoices: (normalized.fiscalInvoices || []).length,
    teamMembers: normalized.team.length,
    authUsersCount: authUsers ? authUsers.length : 0,
    embeddedBlobsCount: embeddedBlobs ? Object.keys(embeddedBlobs).length : 0,
    exportedAt: meta?.exportedAt,
    snapshotId: meta?.snapshotId,
  };
};

export const buildBackupJson = (
  state: AppState,
  authUsers?: LocalUser[],
  embeddedBlobs?: Record<string, string>,
): string => {
  const payload = {
    ...state,
    _backupMeta: {
      app: 'APEX Gestão Inteligente',
      version: 3,
      exportedAt: new Date().toISOString(),
    },
    ...(authUsers && authUsers.length > 0 ? { _authUsers: authUsers } : {}),
    ...(embeddedBlobs && Object.keys(embeddedBlobs).length > 0
      ? { _embeddedBlobs: embeddedBlobs }
      : {}),
  };
  return JSON.stringify(payload, null, 2);
};

export const parseBackupJson = (rawText: string): ParsedBackupResult | ParsedBackupError => {
  try {
    const parsed = JSON.parse(rawText);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.c) ||
      !Array.isArray(parsed.l) ||
      !Array.isArray(parsed.m)
    ) {
      return {
        ok: false,
        error: 'Arquivo de backup inválido. Selecione um JSON exportado pelo sistema APEX.',
      };
    }
    const normalized = normalizeAppState(parsed);
    const authUsers = Array.isArray(parsed._authUsers)
      ? ensureAuthUsersHaveUniqueCodes(parsed._authUsers as LocalUser[])
      : undefined;
    const embeddedBlobs =
      parsed._embeddedBlobs && typeof parsed._embeddedBlobs === 'object' && !Array.isArray(parsed._embeddedBlobs)
        ? Object.fromEntries(
            Object.entries(parsed._embeddedBlobs as Record<string, unknown>).filter(
              ([key, val]) =>
                key !== '__proto__' &&
                key !== 'constructor' &&
                key !== 'prototype' &&
                typeof val === 'string' &&
                val.startsWith('data:'),
            ),
          ) as Record<string, string>
        : undefined;
    const exportedAt =
      parsed._vercelBase && typeof parsed._vercelBase.exportedAt === 'string'
        ? parsed._vercelBase.exportedAt
        : parsed._backupMeta && typeof parsed._backupMeta.exportedAt === 'string'
          ? parsed._backupMeta.exportedAt
          : undefined;
    const snapshotId =
      parsed._vercelBase && typeof parsed._vercelBase.snapshotId === 'string'
        ? parsed._vercelBase.snapshotId
        : undefined;

    return {
      ok: true,
      state: normalized,
      authUsers,
      embeddedBlobs,
      summary: computeBackupSummary(normalized, authUsers, embeddedBlobs, {
        exportedAt,
        snapshotId,
      }),
    };
  } catch {
    return {
      ok: false,
      error: 'Não foi possível ler o arquivo JSON selecionado.',
    };
  }
};

