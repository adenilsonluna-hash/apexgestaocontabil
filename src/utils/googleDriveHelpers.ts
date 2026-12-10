import { Client } from '../types/apex';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
] as const;

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send' as const;

export const GOOGLE_CONTACTS_READONLY_SCOPE =
  'https://www.googleapis.com/auth/contacts.readonly' as const;

export const GOOGLE_WORKSPACE_SCOPES = [
  ...GOOGLE_DRIVE_SCOPES,
  GMAIL_SEND_SCOPE,
  GOOGLE_CONTACTS_READONLY_SCOPE,
] as const;

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

export const escapeDriveQueryValue = (raw: string): string =>
  String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .trim();

export const buildDriveFolderQuery = (opts?: {
  search?: string;
  parentId?: string;
}): string => {
  const clauses = [
    `mimeType = '${DRIVE_FOLDER_MIME}'`,
    'trashed = false',
  ];

  if (opts?.parentId?.trim()) {
    clauses.push(`'${escapeDriveQueryValue(opts.parentId)}' in parents`);
  }

  if (opts?.search?.trim()) {
    clauses.push(`name contains '${escapeDriveQueryValue(opts.search)}'`);
  }

  return clauses.join(' and ');
};

export const buildDriveFolderChildrenQuery = (folderId: string): string =>
  `'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;

export const shouldAutoSyncClientToDrive = (
  client: Client | undefined,
  hasValidToken: boolean,
): boolean => {
  if (!client || !hasValidToken) return false;
  if (!client.driveFolder?.folderId?.trim()) return false;
  return client.driveFolder.autoSync !== false;
};

export const inferMimeTypeFromFilename = (
  filename: string,
  fallbackType?: string,
): string => {
  if (fallbackType && fallbackType.trim()) return fallbackType;
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'csv':
      return 'text/csv';
    case 'txt':
      return 'text/plain';
    case 'xml':
      return 'application/xml';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'zip':
      return 'application/zip';
    default:
      return 'application/octet-stream';
  }
};

export const suggestClientDriveFolderName = (client?: Pick<Client, 'nome' | 'doc'>): string => {
  if (!client?.nome?.trim()) return 'Documentos Cliente';
  const cleanName = client.nome.trim().replace(/[\\/:*?"<>|]/g, '-');
  return cleanName;
};

export const SYSTEM_BACKUP_FOLDER_NAME = 'APEX - Backups do Sistema';
export const LIVE_AUTO_BACKUP_FILENAME = 'apex-backup-automatico-atual.json';

export const buildDriveStateBackupFilename = (now: Date = new Date()): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  return `apex-backup-estado-${y}-${m}-${d}-${hh}${mm}.json`;
};

export const buildDriveCsvBackupFilename = (
  datasetSlug: string,
  now: Date = new Date(),
): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  const cleanSlug = String(datasetSlug || 'dados')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `apex-backup-${cleanSlug || 'dados'}-${y}-${m}-${d}-${hh}${mm}.csv`;
};

export const buildDriveUploadMetadata = (opts: {
  filename: string;
  mimeType: string;
  folderId?: string;
  description?: string;
}): {
  name: string;
  mimeType: string;
  parents?: string[];
  description?: string;
} => ({
  name: opts.filename,
  mimeType: opts.mimeType,
  ...(opts.folderId?.trim() ? { parents: [opts.folderId.trim()] } : {}),
  ...(opts.description?.trim() ? { description: opts.description.trim() } : {}),
});

export const buildDriveExactFolderQuery = (folderName: string): string =>
  `mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false and name = '${escapeDriveQueryValue(folderName)}'`;

export const buildDriveBackupFilesQuery = (folderId?: string): string => {
  const clauses = [
    'trashed = false',
    "name contains 'apex-backup-'",
    "(mimeType = 'application/json' or name contains '.json' or mimeType = 'text/csv' or name contains '.csv')",
  ];
  if (folderId?.trim()) {
    clauses.push(`'${escapeDriveQueryValue(folderId)}' in parents`);
  }
  return clauses.join(' and ');
};

