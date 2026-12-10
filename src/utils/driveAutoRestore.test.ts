import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDriveBackupSignature,
  emailsMatch,
  evaluateDriveAutoRestoreDecision,
  isJsonBackupFile,
  isValidEmailAddress,
  normalizeDriveAutoRestoreConfig,
  pickLatestJsonBackup,
  shouldOfferDriveAutoRestore,
} from './driveAutoRestore';

test('emailsMatch compares emails case-insensitively and ignores whitespace', () => {
  assert.equal(emailsMatch('  AdenilsonLuna@Gmail.com ', 'adenilsonluna@gmail.com'), true);
  assert.equal(emailsMatch('a@empresa.com', 'b@empresa.com'), false);
  assert.equal(emailsMatch('', 'a@empresa.com'), false);
});

test('isValidEmailAddress validates email structure', () => {
  assert.equal(isValidEmailAddress('adenilsonluna@gmail.com'), true);
  assert.equal(isValidEmailAddress('cliente.teste+1@dominio.com.br'), true);
  assert.equal(isValidEmailAddress('invalido@'), false);
  assert.equal(isValidEmailAddress(''), false);
});

test('normalizeDriveAutoRestoreConfig falls back to provider email and enables by default', () => {
  const cfg = normalizeDriveAutoRestoreConfig(undefined, 'adenilsonluna@gmail.com');
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.targetEmail, 'adenilsonluna@gmail.com');
});

test('pickLatestJsonBackup ignores CSV files and selects the newest JSON backup', () => {
  const latest = pickLatestJsonBackup([
    {
      id: 'csv-1',
      name: 'apex-backup-financeiro-2026-11-22.csv',
      mimeType: 'text/csv',
      modifiedTime: '2026-11-22T12:00:00.000Z',
    },
    {
      id: 'json-old',
      name: 'apex-backup-estado-2026-11-20-1000.json',
      mimeType: 'application/json',
      modifiedTime: '2026-11-20T10:00:00.000Z',
    },
    {
      id: 'json-new',
      name: 'apex-backup-estado-2026-11-22-0900.json',
      mimeType: 'application/json',
      modifiedTime: '2026-11-22T09:00:00.000Z',
    },
  ]);

  assert.equal(isJsonBackupFile({ name: 'foo.csv', mimeType: 'text/csv' }), false);
  assert.equal(latest?.id, 'json-new');
});

test('shouldOfferDriveAutoRestore triggers only when enabled, email matches, and backup not yet restored/prompted', () => {
  const cfg = normalizeDriveAutoRestoreConfig(
    { enabled: true, targetEmail: 'adenilsonluna@gmail.com', lastRestoredFileId: 'old-id' },
    'adenilsonluna@gmail.com',
  );
  const backup = {
    id: 'new-id',
    name: 'apex-backup-estado-2026-11-22.json',
    mimeType: 'application/json',
    modifiedTime: '2026-11-22T10:00:00.000Z',
  };

  assert.equal(shouldOfferDriveAutoRestore(cfg, 'ADENILSONLUNA@GMAIL.COM', backup, null), true);
  assert.equal(shouldOfferDriveAutoRestore(cfg, 'outro@gmail.com', backup, null), false);
  assert.equal(shouldOfferDriveAutoRestore(cfg, 'adenilsonluna@gmail.com', backup, 'new-id'), false);
  assert.equal(
    shouldOfferDriveAutoRestore({ ...cfg, enabled: false }, 'adenilsonluna@gmail.com', backup, null),
    false,
  );
  assert.equal(
    shouldOfferDriveAutoRestore(
      { ...cfg, lastRestoredFileId: 'new-id' },
      'adenilsonluna@gmail.com',
      backup,
      null,
    ),
    false,
  );
});

test('evaluateDriveAutoRestoreDecision detects newer remote backup, protects newer local edits, and handles blank targetEmail', () => {
  const liveBackup = {
    id: 'live-file-id',
    name: 'apex-backup-automatico-atual.json',
    mimeType: 'application/json',
    modifiedTime: '2026-11-23T12:00:00.000Z',
  };

  // 1) Fresh local browser with blank targetEmail still offers latest backup
  const freshDecision = evaluateDriveAutoRestoreDecision({
    config: { enabled: true, targetEmail: '' },
    signedInEmail: 'contador@escritorio.com',
    latestBackup: liveBackup,
    localHasUserEdits: false,
  });
  assert.equal(freshDecision.shouldOffer, true);
  assert.equal(freshDecision.reason, 'fresh_local_state');

  // 2) Remote backup updated AFTER local edits (even with same file ID from live auto-sync!) is offered
  const remoteNewer = evaluateDriveAutoRestoreDecision({
    config: { enabled: true, targetEmail: 'contador@escritorio.com', lastRestoredFileId: 'live-file-id' },
    signedInEmail: 'contador@escritorio.com',
    latestBackup: liveBackup,
    localHasUserEdits: true,
    localLastUpdatedAtIso: '2026-11-23T11:30:00.000Z',
  });
  assert.equal(remoteNewer.shouldOffer, true);
  assert.equal(remoteNewer.reason, 'remote_newer');

  // 3) Local edits newer than remote backup must NOT trigger overwrite prompt
  const localNewer = evaluateDriveAutoRestoreDecision({
    config: { enabled: true, targetEmail: 'contador@escritorio.com' },
    signedInEmail: 'contador@escritorio.com',
    latestBackup: liveBackup,
    localHasUserEdits: true,
    localLastUpdatedAtIso: '2026-11-23T12:15:00.000Z',
  });
  assert.equal(localNewer.shouldOffer, false);
  assert.equal(localNewer.reason, 'local_is_current');

  // 4) Signature just uploaded by this session is skipped
  const sig = buildDriveBackupSignature(liveBackup);
  const justUploaded = evaluateDriveAutoRestoreDecision({
    config: { enabled: true, targetEmail: 'contador@escritorio.com' },
    signedInEmail: 'contador@escritorio.com',
    latestBackup: liveBackup,
    lastAutoUploadedSignature: sig,
    localHasUserEdits: false,
  });
  assert.equal(justUploaded.shouldOffer, false);
  assert.equal(justUploaded.reason, 'just_uploaded_here');
});
