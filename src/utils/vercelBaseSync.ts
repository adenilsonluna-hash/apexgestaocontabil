import { AppState, LocalUser } from '../types/apex';
import {
  BackupSummary,
  computeBackupSummary,
  normalizeAppState,
  parseBackupJson,
} from './storage';
import { ensureAuthUsersHaveUniqueCodes } from './entityCodes';

export const VERCEL_BASE_PUBLIC_PATH = '/apex-vercel-base.json';
export const APPLIED_VERCEL_SNAPSHOT_KEY = 'apex_applied_vercel_snapshot_id';
export const APPLIED_VERCEL_SNAPSHOT_AT_KEY = 'apex_applied_vercel_snapshot_at';
export const PRE_SYNC_ROLLBACK_KEY = 'apex_pre_vercel_sync_rollback';

export interface VercelBaseMeta {
  enabled: boolean;
  snapshotId: string;
  exportedAt: string;
  replaceOlderBase: boolean;
  sourceOrigin?: string;
  label?: string;
}

export interface ParsedVercelSnapshotResult {
  ok: true;
  state: AppState;
  authUsers?: LocalUser[];
  embeddedBlobs?: Record<string, string>;
  vercelMeta: VercelBaseMeta | null;
  summary: BackupSummary;
}

export interface ParsedVercelSnapshotInactive {
  ok: false;
  inactivePlaceholder?: boolean;
  error: string;
}

export const generateVercelSnapshotId = (nowMs = Date.now()): string => {
  const d = new Date(nowMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6);
  return `vbase-${stamp}-${rand}`;
};

export const sanitizeJsonForSnapshot = <T>(input: T): T => {
  const seen = new WeakSet<object>();
  const clean = (val: unknown): unknown => {
    if (val === null || typeof val !== 'object') return val;
    if (seen.has(val as object)) return undefined;
    seen.add(val as object);
    if (Array.isArray(val)) return val.map((item) => clean(item));
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(val as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      out[key] = clean(v);
    }
    return out;
  };
  return clean(input) as T;
};

export const buildVercelDeploymentSnapshot = (
  state: AppState,
  authUsers: LocalUser[],
  opts?: {
    embeddedBlobs?: Record<string, string>;
    sourceOrigin?: string;
    label?: string;
    snapshotId?: string;
    nowIso?: string;
  },
): { json: string; meta: VercelBaseMeta; summary: BackupSummary } => {
  const exportedAt = opts?.nowIso || new Date().toISOString();
  const snapshotId = opts?.snapshotId || generateVercelSnapshotId();
  const normalizedState = normalizeAppState(state);
  const normalizedUsers = ensureAuthUsersHaveUniqueCodes(authUsers || []);
  const blobs = opts?.embeddedBlobs && Object.keys(opts.embeddedBlobs).length > 0
    ? opts.embeddedBlobs
    : undefined;

  const meta: VercelBaseMeta = {
    enabled: true,
    snapshotId,
    exportedAt,
    replaceOlderBase: true,
    ...(opts?.sourceOrigin ? { sourceOrigin: opts.sourceOrigin } : {}),
    ...(opts?.label?.trim() ? { label: opts.label.trim().slice(0, 120) } : {}),
  };

  const payload = sanitizeJsonForSnapshot({
    ...normalizedState,
    _backupMeta: {
      app: 'APEX Gestão Inteligente',
      version: 3,
      exportedAt,
    },
    _vercelBase: meta,
    ...(normalizedUsers.length > 0 ? { _authUsers: normalizedUsers } : {}),
    ...(blobs ? { _embeddedBlobs: blobs } : {}),
  });

  const summary = computeBackupSummary(normalizedState, normalizedUsers, blobs, {
    exportedAt,
    snapshotId,
  });

  return {
    json: JSON.stringify(payload, null, 2),
    meta,
    summary,
  };
};

export const parseVercelSnapshotOrBackup = (
  rawText: string,
): ParsedVercelSnapshotResult | ParsedVercelSnapshotInactive => {
  let rawObj: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Conteúdo JSON inválido.' };
    }
    rawObj = sanitizeJsonForSnapshot(parsed as Record<string, unknown>);
  } catch {
    return { ok: false, error: 'Não foi possível interpretar o arquivo JSON.' };
  }

  const rawVercel = rawObj._vercelBase as Record<string, unknown> | undefined;
  if (rawVercel && typeof rawVercel === 'object' && rawVercel.enabled === false) {
    return {
      ok: false,
      inactivePlaceholder: true,
      error: 'Nenhuma base publicada em apex-vercel-base.json no momento.',
    };
  }

  const baseParsed = parseBackupJson(JSON.stringify(rawObj));
  if (!baseParsed.ok) {
    return { ok: false, error: baseParsed.error };
  }

  const vercelMeta: VercelBaseMeta | null =
    rawVercel && typeof rawVercel === 'object' && rawVercel.enabled === true
      ? {
          enabled: true,
          snapshotId:
            typeof rawVercel.snapshotId === 'string' && rawVercel.snapshotId.trim()
              ? rawVercel.snapshotId.trim().slice(0, 100)
              : generateVercelSnapshotId(),
          exportedAt:
            typeof rawVercel.exportedAt === 'string' && rawVercel.exportedAt.trim()
              ? rawVercel.exportedAt.trim()
              : baseParsed.summary.exportedAt || new Date().toISOString(),
          replaceOlderBase: rawVercel.replaceOlderBase !== false,
          ...(typeof rawVercel.sourceOrigin === 'string'
            ? { sourceOrigin: rawVercel.sourceOrigin.slice(0, 200) }
            : {}),
          ...(typeof rawVercel.label === 'string' ? { label: rawVercel.label.slice(0, 120) } : {}),
        }
      : null;

  return {
    ok: true,
    state: baseParsed.state,
    authUsers: baseParsed.authUsers,
    embeddedBlobs: baseParsed.embeddedBlobs,
    vercelMeta,
    summary: {
      ...baseParsed.summary,
      snapshotId: vercelMeta?.snapshotId || baseParsed.summary.snapshotId,
      exportedAt: vercelMeta?.exportedAt || baseParsed.summary.exportedAt,
    },
  };
};

export interface VercelSyncDecision {
  shouldApply: boolean;
  reason: 'disabled' | 'already_applied' | 'replace_old_base' | 'forced_reimport';
}

export const evaluateVercelBaseSync = (opts: {
  vercelMeta: VercelBaseMeta | null;
  appliedSnapshotId: string | null;
  force?: boolean;
}): VercelSyncDecision => {
  if (!opts.vercelMeta || !opts.vercelMeta.enabled || !opts.vercelMeta.snapshotId) {
    return { shouldApply: false, reason: 'disabled' };
  }
  if (opts.force) {
    return { shouldApply: true, reason: 'forced_reimport' };
  }
  if (opts.appliedSnapshotId && opts.appliedSnapshotId === opts.vercelMeta.snapshotId) {
    return { shouldApply: false, reason: 'already_applied' };
  }
  if (opts.vercelMeta.replaceOlderBase === false && opts.appliedSnapshotId) {
    return { shouldApply: false, reason: 'already_applied' };
  }
  return { shouldApply: true, reason: 'replace_old_base' };
};

export const getAppliedVercelSnapshotMeta = (): {
  snapshotId: string | null;
  appliedAt: string | null;
} => {
  try {
    return {
      snapshotId: localStorage.getItem(APPLIED_VERCEL_SNAPSHOT_KEY) || null,
      appliedAt: localStorage.getItem(APPLIED_VERCEL_SNAPSHOT_AT_KEY) || null,
    };
  } catch {
    return { snapshotId: null, appliedAt: null };
  }
};

export const setAppliedVercelSnapshotMeta = (snapshotId: string, appliedAt?: string): void => {
  try {
    localStorage.setItem(APPLIED_VERCEL_SNAPSHOT_KEY, snapshotId);
    localStorage.setItem(APPLIED_VERCEL_SNAPSHOT_AT_KEY, appliedAt || new Date().toISOString());
  } catch {
    // Ignore storage quota errors
  }
};

export const savePreSyncRollbackBackup = (
  state: AppState,
  authUsers: LocalUser[],
): boolean => {
  try {
    const payload = {
      savedAt: new Date().toISOString(),
      state,
      authUsers,
    };
    const serialized = JSON.stringify(payload);
    // Avoid blowing localStorage quota if previous state is huge (>3MB)
    if (serialized.length > 3_200_000) return false;
    localStorage.setItem(PRE_SYNC_ROLLBACK_KEY, serialized);
    return true;
  } catch {
    return false;
  }
};

export const loadPreSyncRollbackBackup = (): {
  savedAt: string;
  state: AppState;
  authUsers: LocalUser[];
  summary: BackupSummary;
} | null => {
  try {
    const raw = localStorage.getItem(PRE_SYNC_ROLLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.state) return null;
    const state = normalizeAppState(parsed.state);
    const authUsers = Array.isArray(parsed.authUsers)
      ? ensureAuthUsersHaveUniqueCodes(parsed.authUsers as LocalUser[])
      : [];
    const savedAt = typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString();
    return {
      savedAt,
      state,
      authUsers,
      summary: computeBackupSummary(state, authUsers, undefined, { exportedAt: savedAt }),
    };
  } catch {
    return null;
  }
};

export const clearPreSyncRollbackBackup = (): void => {
  try {
    localStorage.removeItem(PRE_SYNC_ROLLBACK_KEY);
  } catch {
    // Ignore
  }
};
