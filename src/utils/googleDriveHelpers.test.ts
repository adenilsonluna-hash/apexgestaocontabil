import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriveBackupFilesQuery,
  buildDriveCsvBackupFilename,
  buildDriveExactFolderQuery,
  buildDriveFolderChildrenQuery,
  buildDriveFolderQuery,
  buildDriveStateBackupFilename,
  buildDriveUploadMetadata,
  escapeDriveQueryValue,
  GOOGLE_DRIVE_SCOPES,
  inferMimeTypeFromFilename,
  shouldAutoSyncClientToDrive,
  suggestClientDriveFolderName,
  SYSTEM_BACKUP_FOLDER_NAME,
} from './googleDriveHelpers';
import { Client } from '../types/apex';

test('GOOGLE_DRIVE_SCOPES preserves all 13 requested Google Drive scopes', () => {
  assert.equal(GOOGLE_DRIVE_SCOPES.length, 13);
  assert.ok(GOOGLE_DRIVE_SCOPES.includes('https://www.googleapis.com/auth/drive'));
  assert.ok(GOOGLE_DRIVE_SCOPES.includes('https://www.googleapis.com/auth/drive.file'));
  assert.ok(GOOGLE_DRIVE_SCOPES.includes('https://www.googleapis.com/auth/drive.metadata.readonly'));
  assert.ok(GOOGLE_DRIVE_SCOPES.includes('https://www.googleapis.com/auth/drive.scripts'));
});

test('escapeDriveQueryValue and buildDriveFolderQuery safely escape apostrophes and backslashes', () => {
  assert.equal(escapeDriveQueryValue("O'Connor\\Docs"), "O\\'Connor\\\\Docs");
  const q = buildDriveFolderQuery({ search: "D'Ávila Fiscal", parentId: 'root' });
  assert.ok(q.includes("mimeType = 'application/vnd.google-apps.folder'"));
  assert.ok(q.includes('trashed = false'));
  assert.ok(q.includes("'root' in parents"));
  assert.ok(q.includes("name contains 'D\\'Ávila Fiscal'"));
  assert.equal(buildDriveFolderChildrenQuery('folder_123'), "'folder_123' in parents and trashed = false");
});

test('shouldAutoSyncClientToDrive respects folder linkage, autoSync flag, and active token', () => {
  const linkedClient: Client = {
    id: 'c1',
    nome: 'Empresa Alpha Ltda',
    driveFolder: { folderId: 'fld-1', folderName: 'Empresa Alpha' },
  };
  assert.equal(shouldAutoSyncClientToDrive(linkedClient, true), true);
  assert.equal(shouldAutoSyncClientToDrive(linkedClient, false), false);

  const disabledSyncClient: Client = {
    ...linkedClient,
    driveFolder: { folderId: 'fld-1', folderName: 'Empresa Alpha', autoSync: false },
  };
  assert.equal(shouldAutoSyncClientToDrive(disabledSyncClient, true), false);

  const unlinkedClient: Client = { id: 'c2', nome: 'Empresa Beta' };
  assert.equal(shouldAutoSyncClientToDrive(unlinkedClient, true), false);
});

test('inferMimeTypeFromFilename and suggestClientDriveFolderName handle standard accounting formats', () => {
  assert.equal(inferMimeTypeFromFilename('guia-das.pdf'), 'application/pdf');
  assert.equal(inferMimeTypeFromFilename('folha.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(inferMimeTypeFromFilename('nota.xml'), 'application/xml');
  assert.equal(inferMimeTypeFromFilename('arquivo.bin', 'custom/type'), 'custom/type');
  assert.equal(suggestClientDriveFolderName({ nome: 'Comércio Norte / Sul' }), 'Comércio Norte - Sul');
});

test('buildDriveStateBackupFilename, buildDriveCsvBackupFilename, and backup queries format accurately', () => {
  const dt = new Date(2026, 10, 19, 8, 5); // 2026-11-19 08:05
  assert.equal(buildDriveStateBackupFilename(dt), 'apex-backup-estado-2026-11-19-0805.json');
  assert.equal(buildDriveCsvBackupFilename('Contábil Lançamentos', dt), 'apex-backup-cont-bil-lan-amentos-2026-11-19-0805.csv');
  assert.equal(buildDriveCsvBackupFilename('contabil-lancamentos', dt), 'apex-backup-contabil-lancamentos-2026-11-19-0805.csv');

  const metaWithFolder = buildDriveUploadMetadata({
    filename: 'apex-backup-estado-2026-11-19-0805.json',
    mimeType: 'application/json',
    folderId: 'fld_backup_1',
    description: 'Backup completo APEX',
  });
  assert.deepEqual(metaWithFolder, {
    name: 'apex-backup-estado-2026-11-19-0805.json',
    mimeType: 'application/json',
    parents: ['fld_backup_1'],
    description: 'Backup completo APEX',
  });

  const metaRoot = buildDriveUploadMetadata({
    filename: 'apex-backup-estado-2026-11-19-0805.json',
    mimeType: 'application/json',
  });
  assert.deepEqual(metaRoot, {
    name: 'apex-backup-estado-2026-11-19-0805.json',
    mimeType: 'application/json',
  });

  const exactFolderQ = buildDriveExactFolderQuery(SYSTEM_BACKUP_FOLDER_NAME);
  assert.ok(exactFolderQ.includes(`name = '${SYSTEM_BACKUP_FOLDER_NAME}'`));

  const rootBackupsQ = buildDriveBackupFilesQuery();
  assert.ok(rootBackupsQ.includes("name contains 'apex-backup-'"));
  assert.ok(rootBackupsQ.includes('.csv'));
  assert.ok(!rootBackupsQ.includes('in parents'));

  const folderBackupsQ = buildDriveBackupFilesQuery("fld_'1");
  assert.ok(folderBackupsQ.includes("'fld_\\'1' in parents"));
});

