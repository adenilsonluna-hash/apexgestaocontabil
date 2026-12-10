import { getApp, getApps, initializeApp, FirebaseApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  buildDriveBackupFilesQuery,
  buildDriveExactFolderQuery,
  buildDriveFolderChildrenQuery,
  buildDriveFolderQuery,
  buildDriveUploadMetadata,
  DRIVE_FOLDER_MIME,
  escapeDriveQueryValue,
  GOOGLE_WORKSPACE_SCOPES,
  inferMimeTypeFromFilename,
  LIVE_AUTO_BACKUP_FILENAME,
  SYSTEM_BACKUP_FOLDER_NAME,
} from './googleDriveHelpers';
import { pickLatestJsonBackup } from './driveAutoRestore';

export interface GoogleDriveUser {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}

export interface DriveFolderItem {
  id: string;
  name: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  webViewLink?: string;
  modifiedTime?: string;
  createdTime?: string;
}

export interface ClientDriveSyncPayload {
  clientId: string;
  filename: string;
  blob: Blob;
  description?: string;
  onSynced?: (driveFile: { id: string; webViewLink?: string }) => void;
}

export type ClientDriveSyncHandler = (payload: ClientDriveSyncPayload) => Promise<void>;

export class DriveAuthExpiredError extends Error {
  constructor(message = 'A sessão do Google Drive expirou. Conecte-se novamente.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

// STRICT RULE: OAuth access token is stored strictly in memory — NEVER in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;
let firebaseAppSingleton: FirebaseApp | null = null;
let firebaseAuthSingleton: Auth | null = null;

function ensureFirebaseAuth(): Auth {
  if (!firebaseAppSingleton) {
    firebaseAppSingleton = getApps().length ? getApp() : initializeApp(firebaseConfig);
  }
  if (!firebaseAuthSingleton) {
    firebaseAuthSingleton = getAuth(firebaseAppSingleton);
  }
  return firebaseAuthSingleton;
}

function buildGoogleDriveProvider(loginHint?: string): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
  };
  const trimmedHint = String(loginHint || '').trim();
  if (trimmedHint) {
    params.login_hint = trimmedHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

function mapFirebaseUser(user: User | null): GoogleDriveUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName || user.email || 'Conta Google',
    email: user.email || '',
    photoURL: user.photoURL || undefined,
  };
}

export function initGoogleDriveAuth(
  onUserChanged: (user: GoogleDriveUser | null, hasToken: boolean) => void,
): () => void {
  try {
    const auth = ensureFirebaseAuth();
    return onAuthStateChanged(auth, (user) => {
      if (!user) {
        cachedAccessToken = null;
      }
      onUserChanged(mapFirebaseUser(user), Boolean(cachedAccessToken && user));
    });
  } catch {
    onUserChanged(null, false);
    return () => {};
  }
}

export function getGoogleDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export async function googleDriveSignIn(options?: {
  loginHint?: string;
}): Promise<{
  user: GoogleDriveUser | null;
  token: string | null;
}> {
  const auth = ensureFirebaseAuth();
  const provider = buildGoogleDriveProvider(options?.loginHint);
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedAccessToken = credential?.accessToken || null;
  return {
    user: mapFirebaseUser(result.user),
    token: cachedAccessToken,
  };
}

export async function logoutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  try {
    const auth = ensureFirebaseAuth();
    await signOut(auth);
  } catch {
    // Ignore sign-out errors if Firebase wasn't initialized
  }
}

async function parseDriveError(res: Response, fallback: string): Promise<Error> {
  if (res.status === 401) {
    cachedAccessToken = null;
    return new DriveAuthExpiredError();
  }
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    const msg = json?.error?.message;
    if (msg) return new Error(msg);
  } catch {
    // ignore json parse failure
  }
  return new Error(fallback);
}

export async function listDriveFolders(
  token: string,
  opts?: { search?: string; parentId?: string },
): Promise<DriveFolderItem[]> {
  const q = buildDriveFolderQuery(opts);
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,webViewLink,modifiedTime)',
    pageSize: '60',
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    throw await parseDriveError(res, 'Não foi possível listar as pastas do Google Drive.');
  }

  const data = (await res.json()) as { files?: DriveFolderItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function listDriveFolderFiles(
  token: string,
  folderId: string,
): Promise<DriveFileItem[]> {
  const q = buildDriveFolderChildrenQuery(folderId);
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,size,webViewLink,createdTime,modifiedTime)',
    pageSize: '30',
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    throw await parseDriveError(res, 'Não foi possível listar os arquivos desta pasta no Google Drive.');
  }

  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function createDriveFolder(
  token: string,
  folderName: string,
  parentId?: string,
): Promise<DriveFolderItem> {
  const body = {
    name: folderName.trim(),
    mimeType: DRIVE_FOLDER_MIME,
    ...(parentId?.trim() ? { parents: [parentId.trim()] } : {}),
  };

  const res = await fetch(
    `${DRIVE_FILES_API}?fields=id,name,webViewLink,modifiedTime&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
  );

  if (!res.ok) {
    throw await parseDriveError(res, 'Não foi possível criar a pasta no Google Drive.');
  }

  return (await res.json()) as DriveFolderItem;
}

export async function findOrCreateDriveFolder(
  token: string,
  folderName: string,
): Promise<DriveFolderItem> {
  const q = buildDriveExactFolderQuery(folderName);
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,webViewLink,modifiedTime)',
    pageSize: '5',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw await parseDriveError(res, `Não foi possível localizar a pasta "${folderName}" no Google Drive.`);
  }

  const data = (await res.json()) as { files?: DriveFolderItem[] };
  if (Array.isArray(data.files) && data.files.length > 0) {
    return data.files[0];
  }

  return createDriveFolder(token, folderName);
}

async function uploadBlobToDrive(
  token: string,
  opts: {
    folderId?: string;
    filename: string;
    blob: Blob;
    description?: string;
    mimeTypeOverride?: string;
  },
): Promise<DriveFileItem> {
  const mimeType = opts.mimeTypeOverride || inferMimeTypeFromFilename(opts.filename, opts.blob.type);
  const boundary = `-------apexDriveBoundary${Date.now().toString(16)}`;
  const metadata = buildDriveUploadMetadata({
    filename: opts.filename,
    mimeType,
    folderId: opts.folderId,
    description: opts.description,
  });

  const headerPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const footerPart = `\r\n--${boundary}--`;

  const fileBytes = await opts.blob.arrayBuffer();
  const encoder = new TextEncoder();
  const bodyBlob = new Blob(
    [encoder.encode(headerPart), fileBytes, encoder.encode(footerPart)],
    { type: `multipart/related; boundary=${boundary}` },
  );

  const res = await fetch(
    `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,createdTime,modifiedTime&supportsAllDrives=true`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    },
  );

  if (!res.ok) {
    throw await parseDriveError(res, `Não foi possível enviar "${opts.filename}" para o Google Drive.`);
  }

  return (await res.json()) as DriveFileItem;
}

export async function uploadBlobToDriveFolder(
  token: string,
  folderId: string,
  filename: string,
  blob: Blob,
  description?: string,
): Promise<DriveFileItem> {
  return uploadBlobToDrive(token, { folderId, filename, blob, description });
}

export async function uploadStateBackupToDrive(
  token: string,
  opts: {
    jsonContent: string;
    filename: string;
    targetMode: 'apex_folder' | 'root' | 'custom_folder';
    customFolderId?: string;
    customFolderName?: string;
    description?: string;
  },
): Promise<{
  file: DriveFileItem;
  resolvedFolderId?: string;
  resolvedFolderName: string;
  resolvedFolderUrl?: string;
}> {
  let folderId: string | undefined;
  let resolvedFolderName = 'Meu Drive (Raiz)';
  let resolvedFolderUrl: string | undefined;

  if (opts.targetMode === 'apex_folder') {
    const folder = await findOrCreateDriveFolder(token, SYSTEM_BACKUP_FOLDER_NAME);
    folderId = folder.id;
    resolvedFolderName = folder.name;
    resolvedFolderUrl = folder.webViewLink;
  } else if (opts.targetMode === 'custom_folder' && opts.customFolderId?.trim()) {
    folderId = opts.customFolderId.trim();
    resolvedFolderName = opts.customFolderName?.trim() || 'Pasta selecionada';
  }

  const blob = new Blob([opts.jsonContent], { type: 'application/json;charset=utf-8' });
  const file = await uploadBlobToDrive(token, {
    folderId,
    filename: opts.filename,
    blob,
    mimeTypeOverride: 'application/json',
    description: opts.description,
  });

  return {
    file,
    resolvedFolderId: folderId,
    resolvedFolderName,
    resolvedFolderUrl,
  };
}

async function updateExistingDriveFileBlob(
  token: string,
  fileId: string,
  opts: {
    filename: string;
    blob: Blob;
    description?: string;
    mimeTypeOverride?: string;
  },
): Promise<DriveFileItem> {
  const mimeType = opts.mimeTypeOverride || 'application/json';
  const boundary = `-------apexDrivePatch${Date.now().toString(16)}`;
  const metadata = {
    name: opts.filename,
    mimeType,
    ...(opts.description?.trim() ? { description: opts.description.trim() } : {}),
  };

  const headerPart =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const footerPart = `\r\n--${boundary}--`;

  const fileBytes = await opts.blob.arrayBuffer();
  const encoder = new TextEncoder();
  const bodyBlob = new Blob(
    [encoder.encode(headerPart), fileBytes, encoder.encode(footerPart)],
    { type: `multipart/related; boundary=${boundary}` },
  );

  const res = await fetch(
    `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,createdTime,modifiedTime&supportsAllDrives=true`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBlob,
    },
  );

  if (!res.ok) {
    throw await parseDriveError(res, `Não foi possível atualizar "${opts.filename}" no Google Drive.`);
  }

  return (await res.json()) as DriveFileItem;
}

async function findExactFileInDrive(
  token: string,
  filename: string,
  folderId?: string,
): Promise<DriveFileItem | null> {
  const clauses = [
    'trashed = false',
    `name = '${escapeDriveQueryValue(filename)}'`,
  ];
  if (folderId?.trim()) {
    clauses.push(`'${escapeDriveQueryValue(folderId)}' in parents`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,mimeType,size,webViewLink,createdTime,modifiedTime)',
    pageSize: '3',
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const res = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw await parseDriveError(res, 'Não foi possível localizar o backup automático no Google Drive.');
  }
  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) && data.files.length > 0 ? data.files[0] : null;
}

/**
 * Updates the rolling live automatic backup JSON file in Google Drive (or creates it if absent).
 * Prevents cluttering Drive with dozens of duplicate files while keeping every latest change safe.
 */
export async function upsertAutoBackupJsonToDrive(
  token: string,
  opts: {
    jsonContent: string;
    filename?: string;
    existingFileId?: string;
    targetMode: 'apex_folder' | 'root' | 'custom_folder';
    customFolderId?: string;
    customFolderName?: string;
    description?: string;
  },
): Promise<{
  file: DriveFileItem;
  resolvedFolderId?: string;
  resolvedFolderName: string;
  resolvedFolderUrl?: string;
}> {
  const targetFilename = opts.filename?.trim() || LIVE_AUTO_BACKUP_FILENAME;
  let folderId: string | undefined;
  let resolvedFolderName = 'Meu Drive (Raiz)';
  let resolvedFolderUrl: string | undefined;

  if (opts.targetMode === 'apex_folder') {
    const folder = await findOrCreateDriveFolder(token, SYSTEM_BACKUP_FOLDER_NAME);
    folderId = folder.id;
    resolvedFolderName = folder.name;
    resolvedFolderUrl = folder.webViewLink;
  } else if (opts.targetMode === 'custom_folder' && opts.customFolderId?.trim()) {
    folderId = opts.customFolderId.trim();
    resolvedFolderName = opts.customFolderName?.trim() || 'Pasta selecionada';
  }

  const blob = new Blob([opts.jsonContent], { type: 'application/json;charset=utf-8' });
  let candidateFileId = opts.existingFileId?.trim() || '';
  if (!candidateFileId) {
    const found = await findExactFileInDrive(token, targetFilename, folderId);
    if (found?.id) candidateFileId = found.id;
  }

  if (candidateFileId) {
    try {
      const updated = await updateExistingDriveFileBlob(token, candidateFileId, {
        filename: targetFilename,
        blob,
        mimeTypeOverride: 'application/json',
        description: opts.description,
      });
      return {
        file: updated,
        resolvedFolderId: folderId,
        resolvedFolderName,
        resolvedFolderUrl,
      };
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) throw err;
      // File may have been deleted in Drive; fall through to create fresh file
    }
  }

  const created = await uploadBlobToDrive(token, {
    folderId,
    filename: targetFilename,
    blob,
    mimeTypeOverride: 'application/json',
    description: opts.description,
  });

  return {
    file: created,
    resolvedFolderId: folderId,
    resolvedFolderName,
    resolvedFolderUrl,
  };
}

export async function listDriveBackupFiles(
  token: string,
  folderId?: string,
): Promise<DriveFileItem[]> {
  const q = buildDriveBackupFilesQuery(folderId);
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,size,webViewLink,createdTime,modifiedTime)',
    pageSize: '15',
    orderBy: 'modifiedTime desc',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });

  const res = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw await parseDriveError(res, 'Não foi possível listar os backups no Google Drive.');
  }

  const data = (await res.json()) as { files?: DriveFileItem[] };
  return Array.isArray(data.files) ? data.files : [];
}

export async function findLatestDriveStateBackup(
  token: string,
): Promise<DriveFileItem | null> {
  const backups = await listDriveBackupFiles(token);
  return pickLatestJsonBackup(backups);
}

export async function downloadDriveFileText(token: string, fileId: string): Promise<string> {
  const res = await fetch(
    `${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );

  if (!res.ok) {
    throw await parseDriveError(res, 'Não foi possível baixar o arquivo de backup do Google Drive.');
  }

  return res.text();
}

export interface BatchDriveExportItem {
  filename: string;
  content: string;
  mimeType: string;
  format: 'json' | 'csv';
  sizeBytes: number;
}

export async function uploadExportFilesToDrive(
  token: string,
  opts: {
    items: BatchDriveExportItem[];
    targetMode: 'apex_folder' | 'root' | 'custom_folder';
    customFolderId?: string;
    customFolderName?: string;
    description?: string;
  },
): Promise<{
  resolvedFolderId?: string;
  resolvedFolderName: string;
  resolvedFolderUrl?: string;
  uploadedFiles: Array<{
    name: string;
    format: 'json' | 'csv';
    sizeBytes: number;
    fileId: string;
    webViewLink?: string;
  }>;
}> {
  let folderId: string | undefined;
  let resolvedFolderName = 'Meu Drive (Raiz)';
  let resolvedFolderUrl: string | undefined;

  if (opts.targetMode === 'apex_folder') {
    const folder = await findOrCreateDriveFolder(token, SYSTEM_BACKUP_FOLDER_NAME);
    folderId = folder.id;
    resolvedFolderName = folder.name;
    resolvedFolderUrl = folder.webViewLink;
  } else if (opts.targetMode === 'custom_folder' && opts.customFolderId?.trim()) {
    folderId = opts.customFolderId.trim();
    resolvedFolderName = opts.customFolderName?.trim() || 'Pasta selecionada';
  }

  const uploadedFiles: Array<{
    name: string;
    format: 'json' | 'csv';
    sizeBytes: number;
    fileId: string;
    webViewLink?: string;
  }> = [];

  for (const item of opts.items) {
    const charset = item.format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8';
    const blob = new Blob([item.content], { type: charset });
    const file = await uploadBlobToDrive(token, {
      folderId,
      filename: item.filename,
      blob,
      mimeTypeOverride: item.mimeType,
      description: opts.description,
    });
    uploadedFiles.push({
      name: file.name || item.filename,
      format: item.format,
      sizeBytes: item.sizeBytes,
      fileId: file.id,
      webViewLink: file.webViewLink,
    });
  }

  return {
    resolvedFolderId: folderId,
    resolvedFolderName,
    resolvedFolderUrl,
    uploadedFiles,
  };
}
