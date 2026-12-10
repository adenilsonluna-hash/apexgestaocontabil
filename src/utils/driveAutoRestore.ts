import { DriveAutoRestoreConfig } from '../types/apex';

export interface MinimalDriveBackupFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink?: string;
  modifiedTime?: string;
  createdTime?: string;
}

export const normalizeEmail = (email?: string | null): string =>
  String(email || '')
    .trim()
    .toLowerCase();

export const isValidEmailAddress = (email?: string | null): boolean => {
  const clean = normalizeEmail(email);
  if (!clean) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
};

export const emailsMatch = (a?: string | null, b?: string | null): boolean => {
  const na = normalizeEmail(a);
  const nb = normalizeEmail(b);
  return Boolean(na && nb && na === nb);
};

export const normalizeDriveAutoRestoreConfig = (
  raw?: Partial<DriveAutoRestoreConfig> | null,
  fallbackEmail?: string,
): DriveAutoRestoreConfig => {
  const targetEmail = String(raw?.targetEmail ?? fallbackEmail ?? '').trim();
  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : true,
    targetEmail,
    lastRestoredFileId: raw?.lastRestoredFileId || undefined,
    lastRestoredFileName: raw?.lastRestoredFileName || undefined,
    lastRestoredAtIso: raw?.lastRestoredAtIso || undefined,
  };
};

export const isJsonBackupFile = (
  file: Pick<MinimalDriveBackupFile, 'name' | 'mimeType'>,
): boolean => {
  const name = String(file.name || '').toLowerCase();
  const mime = String(file.mimeType || '').toLowerCase();
  if (name.endsWith('.csv') || mime === 'text/csv') return false;
  return name.endsWith('.json') || mime === 'application/json';
};

export const pickLatestJsonBackup = <T extends MinimalDriveBackupFile>(
  files: T[],
): T | null => {
  const jsonFiles = (files || []).filter(isJsonBackupFile);
  if (jsonFiles.length === 0) return null;

  const sorted = [...jsonFiles].sort((a, b) => {
    const timeA = Date.parse(a.modifiedTime || a.createdTime || '') || 0;
    const timeB = Date.parse(b.modifiedTime || b.createdTime || '') || 0;
    if (timeB !== timeA) return timeB - timeA;
    return String(b.name || '').localeCompare(String(a.name || ''));
  });

  return sorted[0] || null;
};

export const shouldOfferDriveAutoRestore = (
  config: DriveAutoRestoreConfig,
  signedInEmail: string | undefined | null,
  latestBackup: MinimalDriveBackupFile | null,
  alreadyPromptedFileId?: string | null,
): boolean => {
  if (!config.enabled) return false;
  if (!latestBackup || !isJsonBackupFile(latestBackup)) return false;
  if (!emailsMatch(config.targetEmail, signedInEmail)) return false;
  if (alreadyPromptedFileId && alreadyPromptedFileId === latestBackup.id) return false;
  if (config.lastRestoredFileId && config.lastRestoredFileId === latestBackup.id) return false;
  return true;
};

export interface DriveAutoRestoreEvaluationInput {
  config: DriveAutoRestoreConfig;
  signedInEmail: string | undefined | null;
  latestBackup: MinimalDriveBackupFile | null;
  alreadyPromptedSignature?: string | null;
  lastAutoUploadedSignature?: string | null;
  localLastUpdatedAtIso?: string | null;
  localHasUserEdits?: boolean;
  remoteExportedAtIso?: string | null;
}

export interface DriveAutoRestoreDecision {
  shouldOffer: boolean;
  isRemoteNewer: boolean;
  backupSignature: string;
  reason:
    | 'disabled'
    | 'no_backup'
    | 'email_mismatch'
    | 'already_prompted'
    | 'just_uploaded_here'
    | 'fresh_local_state'
    | 'remote_newer'
    | 'unrestored_backup'
    | 'local_is_current';
}

export const buildDriveBackupSignature = (
  backup: Pick<MinimalDriveBackupFile, 'id' | 'modifiedTime' | 'createdTime'>,
  remoteExportedAtIso?: string | null,
): string => `${backup.id}::${remoteExportedAtIso || backup.modifiedTime || backup.createdTime || ''}`;

export const evaluateDriveAutoRestoreDecision = (
  input: DriveAutoRestoreEvaluationInput,
): DriveAutoRestoreDecision => {
  const {
    config,
    signedInEmail,
    latestBackup,
    alreadyPromptedSignature,
    lastAutoUploadedSignature,
    localLastUpdatedAtIso,
    localHasUserEdits = false,
    remoteExportedAtIso,
  } = input;

  if (!config.enabled) {
    return { shouldOffer: false, isRemoteNewer: false, backupSignature: '', reason: 'disabled' };
  }
  if (!latestBackup || !isJsonBackupFile(latestBackup)) {
    return { shouldOffer: false, isRemoteNewer: false, backupSignature: '', reason: 'no_backup' };
  }

  const configuredEmail = normalizeEmail(config.targetEmail);
  const currentEmail = normalizeEmail(signedInEmail);
  if (configuredEmail && currentEmail && configuredEmail !== currentEmail) {
    return {
      shouldOffer: false,
      isRemoteNewer: false,
      backupSignature: buildDriveBackupSignature(latestBackup, remoteExportedAtIso),
      reason: 'email_mismatch',
    };
  }

  const signature = buildDriveBackupSignature(latestBackup, remoteExportedAtIso);
  if (alreadyPromptedSignature && alreadyPromptedSignature === signature) {
    return {
      shouldOffer: false,
      isRemoteNewer: false,
      backupSignature: signature,
      reason: 'already_prompted',
    };
  }
  if (lastAutoUploadedSignature && lastAutoUploadedSignature === signature) {
    return {
      shouldOffer: false,
      isRemoteNewer: false,
      backupSignature: signature,
      reason: 'just_uploaded_here',
    };
  }

  const remoteMs = Date.parse(
    remoteExportedAtIso || latestBackup.modifiedTime || latestBackup.createdTime || '',
  );
  const localMs = Date.parse(localLastUpdatedAtIso || '');
  const hasRemoteMs = Number.isFinite(remoteMs) && remoteMs > 0;
  const hasLocalMs = Number.isFinite(localMs) && localMs > 0;

  // Fresh browser or unmodified default seed: always offer restoring the latest Drive backup
  if (!localHasUserEdits) {
    return {
      shouldOffer: true,
      isRemoteNewer: true,
      backupSignature: signature,
      reason: 'fresh_local_state',
    };
  }

  // If the Drive backup has newer inserted data than local storage (beyond a 5s clock tolerance)
  if (hasRemoteMs && hasLocalMs) {
    if (remoteMs > localMs + 5000) {
      return {
        shouldOffer: true,
        isRemoteNewer: true,
        backupSignature: signature,
        reason: 'remote_newer',
      };
    }
    return {
      shouldOffer: false,
      isRemoteNewer: false,
      backupSignature: signature,
      reason: 'local_is_current',
    };
  }

  // Fallback when timestamps are unavailable: offer if this backup ID was not yet restored
  if (config.lastRestoredFileId && config.lastRestoredFileId === latestBackup.id) {
    return {
      shouldOffer: false,
      isRemoteNewer: false,
      backupSignature: signature,
      reason: 'local_is_current',
    };
  }

  return {
    shouldOffer: true,
    isRemoteNewer: true,
    backupSignature: signature,
    reason: 'unrestored_backup',
  };
};
