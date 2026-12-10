import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendScheduledExecutionHistory,
  buildAccountingCsvExports,
  buildScheduledBackupFilesPayload,
  computeNextScheduledRunDate,
  DEFAULT_SCHEDULED_BACKUP_CONFIG,
  isScheduledBackupDue,
  normalizeScheduledBackupConfig,
  parseTimeOfDay,
} from './scheduledDriveBackup';
import { createSeededState } from './finance';
import { ScheduledBackupConfig } from '../types/apex';

test('parseTimeOfDay and normalizeScheduledBackupConfig enforce valid bounds and defaults', () => {
  assert.deepEqual(parseTimeOfDay('09:05'), { hour: 9, minute: 5, normalized: '09:05' });
  assert.deepEqual(parseTimeOfDay('99:99'), { hour: 23, minute: 59, normalized: '23:59' });
  assert.deepEqual(parseTimeOfDay('invalido'), { hour: 18, minute: 0, normalized: '18:00' });

  const normalized = normalizeScheduledBackupConfig({
    enabled: true,
    frequency: 'mensal',
    dayOfMonth: 31,
    timeOfDay: '8:30',
    format: 'csv',
    csvScope: 'fiscal',
  });
  assert.equal(normalized.enabled, true);
  assert.equal(normalized.frequency, 'mensal');
  assert.equal(normalized.dayOfMonth, 28);
  assert.equal(normalized.timeOfDay, '08:30');
  assert.equal(normalized.format, 'csv');
  assert.equal(normalized.csvScope, 'fiscal');
});

test('computeNextScheduledRunDate calculates next daily, weekly, and monthly slots accurately', () => {
  const refMorning = new Date(2026, 10, 20, 10, 0, 0, 0); // 20/11/2026 10:00 (Friday = 5)
  const refNight = new Date(2026, 10, 20, 20, 0, 0, 0);

  const dailyCfg: ScheduledBackupConfig = {
    ...DEFAULT_SCHEDULED_BACKUP_CONFIG,
    enabled: true,
    frequency: 'diario',
    timeOfDay: '18:00',
  };
  const dailySameDay = computeNextScheduledRunDate(dailyCfg, refMorning);
  assert.equal(dailySameDay.getDate(), 20);
  assert.equal(dailySameDay.getHours(), 18);

  const dailyNextDay = computeNextScheduledRunDate(dailyCfg, refNight);
  assert.equal(dailyNextDay.getDate(), 21);
  assert.equal(dailyNextDay.getHours(), 18);

  // Weekly on Monday (dayOfWeek = 1) from Friday 20/11/2026 -> Monday 23/11/2026
  const weeklyCfg: ScheduledBackupConfig = {
    ...DEFAULT_SCHEDULED_BACKUP_CONFIG,
    enabled: true,
    frequency: 'semanal',
    dayOfWeek: 1,
    timeOfDay: '09:00',
  };
  const weeklyNext = computeNextScheduledRunDate(weeklyCfg, refMorning);
  assert.equal(weeklyNext.getDay(), 1);
  assert.equal(weeklyNext.getDate(), 23);

  // Monthly on day 15 from 20/11/2026 -> 15/12/2026
  const monthlyCfg: ScheduledBackupConfig = {
    ...DEFAULT_SCHEDULED_BACKUP_CONFIG,
    enabled: true,
    frequency: 'mensal',
    dayOfMonth: 15,
    timeOfDay: '08:00',
  };
  const monthlyNext = computeNextScheduledRunDate(monthlyCfg, refMorning);
  assert.equal(monthlyNext.getMonth(), 11); // December
  assert.equal(monthlyNext.getDate(), 15);
});

test('isScheduledBackupDue triggers only when enabled and past nextRunAtIso without double-firing', () => {
  const scheduledTime = new Date(2026, 10, 20, 18, 0, 0, 0);
  const before = new Date(2026, 10, 20, 17, 59, 0, 0);
  const after = new Date(2026, 10, 20, 18, 1, 0, 0);

  const cfg: ScheduledBackupConfig = {
    ...DEFAULT_SCHEDULED_BACKUP_CONFIG,
    enabled: true,
    frequency: 'diario',
    timeOfDay: '18:00',
    nextRunAtIso: scheduledTime.toISOString(),
  };

  assert.equal(isScheduledBackupDue({ ...cfg, enabled: false }, after), false);
  assert.equal(isScheduledBackupDue(cfg, before), false);
  assert.equal(isScheduledBackupDue(cfg, after), true);

  // After recording success, nextRunAtIso advances and isScheduledBackupDue returns false at `after`
  const updated = appendScheduledExecutionHistory(
    cfg,
    {
      id: 'log-1',
      executedAtIso: after.toISOString(),
      trigger: 'agendado',
      format: 'ambos',
      folderName: 'APEX - Backups do Sistema',
      files: [],
      status: 'sucesso',
      message: 'OK',
    },
    after,
  );
  assert.equal(isScheduledBackupDue(updated, after), false);
  assert.ok(updated.nextRunAtIso && new Date(updated.nextRunAtIso).getDate() === 21);
});

test('buildAccountingCsvExports and buildScheduledBackupFilesPayload produce UTF-8 BOM CSV and full JSON payloads', () => {
  const state = createSeededState();
  const now = new Date(2026, 10, 20, 14, 30, 0, 0);

  const fullCsvs = buildAccountingCsvExports(state, 'todos_contabeis', now);
  assert.equal(fullCsvs.length, 6);
  assert.ok(fullCsvs.every((f) => f.filename.endsWith('.csv') && f.content.startsWith('\uFEFF')));
  assert.ok(fullCsvs.some((f) => f.filename.includes('contabil-lancamentos')));
  assert.ok(fullCsvs.some((f) => f.filename.includes('fiscal-notas-xml')));

  const bothFiles = buildScheduledBackupFilesPayload(
    state,
    [],
    { format: 'ambos', csvScope: 'financeiro' },
    now,
  );
  assert.equal(bothFiles.length, 2);
  assert.equal(bothFiles[0].format, 'json');
  assert.equal(bothFiles[0].mimeType, 'application/json');
  assert.equal(bothFiles[1].format, 'csv');
  assert.equal(bothFiles[1].mimeType, 'text/csv');
  assert.ok(bothFiles[1].content.includes('Contas a Receber'));
  assert.equal(normalizeScheduledBackupConfig(undefined).enabled, true);
  assert.equal(normalizeScheduledBackupConfig(undefined).autoSyncOnChange, true);

  const jsonOnly = buildScheduledBackupFilesPayload(
    state,
    [],
    { format: 'json', csvScope: 'todos_contabeis' },
    now,
  );
  assert.equal(jsonOnly.length, 1);
  assert.equal(jsonOnly[0].format, 'json');
});
