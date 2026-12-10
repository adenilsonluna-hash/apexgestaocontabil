import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatDriveSyncTimestamp,
  resolveDriveSyncPresentation,
} from './driveSyncStatus';

test('formatDriveSyncTimestamp formats valid ISO timestamps and ignores invalid values', () => {
  const sample = new Date(2026, 10, 30, 9, 5, 0).toISOString();
  assert.equal(formatDriveSyncTimestamp(sample), '30/11 09:05');
  assert.equal(formatDriveSyncTimestamp(''), '');
  assert.equal(formatDriveSyncTimestamp(undefined), '');
  assert.equal(formatDriveSyncTimestamp('not-a-date'), '');
});

test('resolveDriveSyncPresentation activates pulse animation strictly while syncing', () => {
  const syncing = resolveDriveSyncPresentation({
    status: 'syncing',
    hasDriveToken: true,
    lastAutoSyncAtIso: '2026-11-30T12:00:00.000Z',
  });

  assert.equal(syncing.isSyncing, true);
  assert.equal(syncing.pulseActive, true);
  assert.equal(syncing.tone, 'syncing');
  assert.equal(syncing.statusLabel, 'Sincronizando Drive...');
  assert.equal(syncing.buttonLabel, 'Sincronizando...');
});

test('resolveDriveSyncPresentation displays formatted timestamp when synced and disables pulse', () => {
  const sampleIso = new Date(2026, 10, 30, 14, 22, 0).toISOString();
  const synced = resolveDriveSyncPresentation({
    status: 'synced',
    hasDriveToken: true,
    lastAutoSyncAtIso: sampleIso,
  });

  assert.equal(synced.isSyncing, false);
  assert.equal(synced.pulseActive, false);
  assert.equal(synced.tone, 'synced');
  assert.equal(synced.statusLabel, 'Drive sincronizado (30/11 14:22)');
  assert.equal(synced.buttonLabel, 'Sincronizar Agora');
});

test('resolveDriveSyncPresentation handles error and disconnected idle states cleanly', () => {
  const errored = resolveDriveSyncPresentation({
    status: 'error',
    hasDriveToken: true,
  });
  assert.equal(errored.tone, 'error');
  assert.equal(errored.pulseActive, false);
  assert.equal(errored.statusLabel, 'Falha na sincronização');
  assert.equal(errored.buttonLabel, 'Sincronizar Agora');

  const disconnected = resolveDriveSyncPresentation({
    status: 'idle',
    hasDriveToken: false,
  });
  assert.equal(disconnected.tone, 'idle');
  assert.equal(disconnected.pulseActive, false);
  assert.equal(disconnected.statusLabel, 'Drive desconectado');
  assert.equal(disconnected.buttonLabel, 'Sincronizar Agora');
});
