import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  CloudUpload,
  ExternalLink,
  FileSpreadsheet,
  FolderSync,
  History,
  Play,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  AppState,
  LocalUser,
  ScheduledBackupConfig,
  ScheduledBackupFormat,
  ScheduledBackupFrequency,
  ScheduledCsvScope,
} from '../types/apex';
import { formatDate, formatFileSize } from '../utils/format';
import {
  downloadDriveFileText,
  DriveAuthExpiredError,
  DriveFileItem,
  DriveFolderItem,
  getGoogleDriveAccessToken,
  GoogleDriveUser,
  listDriveBackupFiles,
  listDriveFolders,
  uploadExportFilesToDrive,
} from '../utils/googleDrive';
import { SYSTEM_BACKUP_FOLDER_NAME } from '../utils/googleDriveHelpers';
import {
  appendScheduledExecutionHistory,
  buildScheduledBackupFilesPayload,
  computeNextScheduledRunIso,
  DEFAULT_SCHEDULED_BACKUP_CONFIG,
  formatIsoDateTimePtBr,
  normalizeScheduledBackupConfig,
  SCHEDULED_BACKUP_FORMAT_LABELS,
  SCHEDULED_BACKUP_FREQUENCY_LABELS,
  SCHEDULED_CSV_SCOPE_LABELS,
  WEEKDAY_LABELS,
} from '../utils/scheduledDriveBackup';
import { DriveAutoRestoreSection } from './DriveAutoRestoreSection';
import { GoogleSignInButton } from './GoogleSignInButton';
import { Modal } from './Modal';

const LAST_DRIVE_BACKUP_META_KEY = 'apex_last_drive_backup_meta';

interface LastDriveBackupMeta {
  fileId: string;
  fileName: string;
  folderName: string;
  webViewLink?: string;
  exportedAtIso: string;
  sizeBytes: number;
}

function loadLastBackupMeta(): LastDriveBackupMeta | null {
  try {
    const raw = localStorage.getItem(LAST_DRIVE_BACKUP_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastDriveBackupMeta;
    return parsed?.fileName ? parsed : null;
  } catch {
    return null;
  }
}

function saveLastBackupMeta(meta: LastDriveBackupMeta): void {
  try {
    localStorage.setItem(LAST_DRIVE_BACKUP_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore quota issues
  }
}

interface DriveStateBackupCardProps {
  state: AppState;
  authUsers: LocalUser[];
  driveUser: GoogleDriveUser | null;
  hasDriveToken: boolean;
  canConfigureSchedule?: boolean;
  onDriveSignIn?: (loginHint?: string) => Promise<string | null>;
  onDriveTokenExpired?: () => void;
  onAutoRestoreFromDrive?: (targetEmail?: string) => Promise<void>;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onAuditExport: (filename: string, folderName: string) => void;
  onExecuteScheduledExport?: (
    trigger: 'agendado' | 'manual',
    overrideConfig?: ScheduledBackupConfig,
  ) => Promise<boolean>;
  onRestoreFromJsonText?: (fileName: string, rawJson: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function DriveStateBackupCard({
  state,
  authUsers,
  driveUser,
  hasDriveToken,
  canConfigureSchedule = true,
  onDriveSignIn,
  onDriveTokenExpired,
  onAutoRestoreFromDrive,
  onUpdateState,
  onAuditExport,
  onExecuteScheduledExport,
  onRestoreFromJsonText,
  onNotify,
}: DriveStateBackupCardProps) {
  const savedSchedule = useMemo(
    () => normalizeScheduledBackupConfig(state.config.scheduledBackup),
    [state.config.scheduledBackup],
  );

  // Manual backup state
  const [manualFormat, setManualFormat] = useState<ScheduledBackupFormat>('json');
  const [manualCsvScope, setManualCsvScope] = useState<ScheduledCsvScope>('todos_contabeis');
  const [targetMode, setTargetMode] = useState<'apex_folder' | 'root' | 'custom_folder'>('apex_folder');
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [customFolderId, setCustomFolderId] = useState('');
  const [loadingFolders, setLoadingFolders] = useState(false);

  const [driveBackups, setDriveBackups] = useState<DriveFileItem[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  // Schedule form draft state
  const [schedEnabled, setSchedEnabled] = useState<boolean>(savedSchedule.enabled);
  const [schedAutoSyncOnChange, setSchedAutoSyncOnChange] = useState<boolean>(
    savedSchedule.autoSyncOnChange !== false,
  );
  const [schedFreq, setSchedFreq] = useState<ScheduledBackupFrequency>(savedSchedule.frequency);
  const [schedTime, setSchedTime] = useState<string>(savedSchedule.timeOfDay);
  const [schedWeekday, setSchedWeekday] = useState<number>(savedSchedule.dayOfWeek ?? 5);
  const [schedMonthday, setSchedMonthday] = useState<number>(savedSchedule.dayOfMonth ?? 1);
  const [schedFormat, setSchedFormat] = useState<ScheduledBackupFormat>(savedSchedule.format);
  const [schedCsvScope, setSchedCsvScope] = useState<ScheduledCsvScope>(savedSchedule.csvScope);
  const [schedTargetMode, setSchedTargetMode] = useState<'apex_folder' | 'root' | 'custom_folder'>(
    savedSchedule.targetMode,
  );
  const [schedCustomFolderId, setSchedCustomFolderId] = useState<string>(
    savedSchedule.customFolderId || '',
  );

  useEffect(() => {
    setSchedEnabled(savedSchedule.enabled);
    setSchedAutoSyncOnChange(savedSchedule.autoSyncOnChange !== false);
    setSchedFreq(savedSchedule.frequency);
    setSchedTime(savedSchedule.timeOfDay);
    setSchedWeekday(savedSchedule.dayOfWeek ?? 5);
    setSchedMonthday(savedSchedule.dayOfMonth ?? 1);
    setSchedFormat(savedSchedule.format);
    setSchedCsvScope(savedSchedule.csvScope);
    setSchedTargetMode(savedSchedule.targetMode);
    setSchedCustomFolderId(savedSchedule.customFolderId || '');
  }, [savedSchedule]);

  const [signingIn, setSigningIn] = useState(false);
  const [confirmModal, setConfirmModal] = useState<{
    open: boolean;
    mode: 'manual' | 'schedule_now';
    config: ScheduledBackupConfig;
  } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [lastBackup, setLastBackup] = useState<LastDriveBackupMeta | null>(() => loadLastBackupMeta());

  const loadRemoteDriveData = useCallback(
    async (explicitToken?: string | null) => {
      const token = explicitToken ?? getGoogleDriveAccessToken();
      if (!token) return;
      setLoadingFolders(true);
      setLoadingBackups(true);
      try {
        const [folderList, backupList] = await Promise.all([
          listDriveFolders(token),
          listDriveBackupFiles(token),
        ]);
        setFolders(folderList);
        setDriveBackups(backupList);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          onDriveTokenExpired?.();
          onNotify(err.message);
        }
      } finally {
        setLoadingFolders(false);
        setLoadingBackups(false);
      }
    },
    [onDriveTokenExpired, onNotify],
  );

  useEffect(() => {
    if (!hasDriveToken) {
      setFolders([]);
      setDriveBackups([]);
      return;
    }
    void loadRemoteDriveData();
  }, [hasDriveToken, loadRemoteDriveData]);

  const handleConnect = async () => {
    if (!onDriveSignIn) return;
    setSigningIn(true);
    try {
      const token = await onDriveSignIn();
      if (token) {
        await loadRemoteDriveData(token);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const buildDraftScheduleConfig = (enabledOverride?: boolean): ScheduledBackupConfig => {
    const chosenFolder = folders.find((f) => f.id === schedCustomFolderId);
    const normalized = normalizeScheduledBackupConfig({
      ...savedSchedule,
      enabled: enabledOverride ?? schedEnabled,
      autoSyncOnChange: schedAutoSyncOnChange,
      frequency: schedFreq,
      timeOfDay: schedTime,
      dayOfWeek: schedWeekday,
      dayOfMonth: schedMonthday,
      format: schedFormat,
      csvScope: schedCsvScope,
      targetMode: schedTargetMode,
      customFolderId: schedTargetMode === 'custom_folder' ? schedCustomFolderId : undefined,
      customFolderName:
        schedTargetMode === 'custom_folder'
          ? chosenFolder?.name || savedSchedule.customFolderName
          : undefined,
    });
    return {
      ...normalized,
      nextRunAtIso: normalized.enabled ? computeNextScheduledRunIso(normalized) : undefined,
    };
  };

  const draftSchedulePreview = useMemo(
    () => buildDraftScheduleConfig(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      savedSchedule,
      schedEnabled,
      schedAutoSyncOnChange,
      schedFreq,
      schedTime,
      schedWeekday,
      schedMonthday,
      schedFormat,
      schedCsvScope,
      schedTargetMode,
      schedCustomFolderId,
      folders,
    ],
  );

  const handleSaveSchedule = (enabledOverride?: boolean) => {
    if (!canConfigureSchedule || !onUpdateState) {
      onNotify('Você não tem permissão para alterar o agendamento.');
      return;
    }
    const nextCfg = buildDraftScheduleConfig(enabledOverride);
    if (nextCfg.enabled && nextCfg.targetMode === 'custom_folder' && !nextCfg.customFolderId) {
      onNotify('Selecione uma pasta do Google Drive ou escolha a pasta automática do sistema.');
      return;
    }

    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          scheduledBackup: nextCfg,
        },
      }),
      nextCfg.enabled
        ? `Ativou exportação agendada para Google Drive (${SCHEDULED_BACKUP_FREQUENCY_LABELS[nextCfg.frequency]} às ${nextCfg.timeOfDay} · ${nextCfg.format.toUpperCase()})`
        : 'Desativou exportação agendada para Google Drive',
    );
    setSchedEnabled(nextCfg.enabled);
    onNotify(
      nextCfg.enabled
        ? `Exportação agendada salva! Próximo envio: ${formatIsoDateTimePtBr(nextCfg.nextRunAtIso)}.`
        : 'Agendamento automático desativado.',
      true,
    );
  };

  const handleOpenManualConfirm = () => {
    if (!hasDriveToken || !getGoogleDriveAccessToken()) {
      onNotify('Conecte sua conta Google Drive antes de enviar a exportação.');
      return;
    }
    if (targetMode === 'custom_folder' && !customFolderId) {
      onNotify('Selecione uma pasta do Google Drive ou use a pasta automática do sistema.');
      return;
    }
    const manualFolder = folders.find((f) => f.id === customFolderId);
    setConfirmModal({
      open: true,
      mode: 'manual',
      config: normalizeScheduledBackupConfig({
        ...DEFAULT_SCHEDULED_BACKUP_CONFIG,
        enabled: false,
        format: manualFormat,
        csvScope: manualCsvScope,
        targetMode,
        customFolderId: targetMode === 'custom_folder' ? customFolderId : undefined,
        customFolderName: manualFolder?.name,
      }),
    });
  };

  const handleOpenScheduleNowConfirm = () => {
    if (!hasDriveToken || !getGoogleDriveAccessToken()) {
      onNotify('Conecte sua conta Google Drive para executar a exportação agora.');
      return;
    }
    const cfg = buildDraftScheduleConfig(schedEnabled);
    if (cfg.targetMode === 'custom_folder' && !cfg.customFolderId) {
      onNotify('Selecione uma pasta do Google Drive antes de executar.');
      return;
    }
    setConfirmModal({
      open: true,
      mode: 'schedule_now',
      config: cfg,
    });
  };

  const confirmFilesPreview = useMemo(() => {
    if (!confirmModal) return [];
    return buildScheduledBackupFilesPayload(state, authUsers, confirmModal.config, new Date());
  }, [confirmModal, state, authUsers]);

  const confirmDestinationLabel = useMemo(() => {
    if (!confirmModal) return '';
    const cfg = confirmModal.config;
    if (cfg.targetMode === 'apex_folder') return `Pasta dedicada "${SYSTEM_BACKUP_FOLDER_NAME}"`;
    if (cfg.targetMode === 'root') return 'Raiz do Google Drive (Meu Drive)';
    return cfg.customFolderName || 'Pasta selecionada';
  }, [confirmModal]);

  const handleConfirmedExport = async () => {
    if (!confirmModal) return;
    const token = getGoogleDriveAccessToken();
    if (!token) {
      onDriveTokenExpired?.();
      onNotify('Token do Google Drive expirado. Conecte-se novamente.');
      setConfirmModal(null);
      return;
    }

    setExporting(true);
    try {
      const cfg = confirmModal.config;
      if (confirmModal.mode === 'schedule_now' && onExecuteScheduledExport) {
        const ok = await onExecuteScheduledExport('manual', cfg);
        setConfirmModal(null);
        if (ok) {
          await loadRemoteDriveData(token);
        }
        return;
      }

      const filesToUpload = buildScheduledBackupFilesPayload(state, authUsers, cfg, new Date());
      const result = await uploadExportFilesToDrive(token, {
        items: filesToUpload,
        targetMode: cfg.targetMode,
        customFolderId: cfg.customFolderId,
        customFolderName: cfg.customFolderName,
        description: `Exportação APEX (${cfg.format.toUpperCase()}) — ${state.c.length} empresa(s), ${state.l.length} lançamentos financeiros, ${(state.journalEntries || []).length} partidas contábeis`,
      });

      const primaryFile = result.uploadedFiles[0];
      if (primaryFile) {
        const meta: LastDriveBackupMeta = {
          fileId: primaryFile.fileId,
          fileName:
            result.uploadedFiles.length > 1
              ? `${result.uploadedFiles.length} arquivo(s) (${primaryFile.name}...)`
              : primaryFile.name,
          folderName: result.resolvedFolderName,
          webViewLink: primaryFile.webViewLink,
          exportedAtIso: new Date().toISOString(),
          sizeBytes: result.uploadedFiles.reduce((acc, f) => acc + f.sizeBytes, 0),
        };
        setLastBackup(meta);
        saveLastBackupMeta(meta);
        onAuditExport(meta.fileName, meta.folderName);
      }

      if (confirmModal.mode === 'schedule_now' && onUpdateState) {
        const nowIso = new Date().toISOString();
        onUpdateState((prev) => {
          const current = normalizeScheduledBackupConfig(prev.config.scheduledBackup);
          const mergedCfg = { ...cfg, history: current.history };
          const updated = appendScheduledExecutionHistory(mergedCfg, {
            id: `run-${Date.now()}`,
            executedAtIso: nowIso,
            trigger: 'manual',
            format: cfg.format,
            folderName: result.resolvedFolderName,
            files: result.uploadedFiles,
            status: 'sucesso',
            message: `${result.uploadedFiles.length} arquivo(s) enviado(s) com sucesso`,
          });
          return {
            ...prev,
            config: {
              ...prev.config,
              scheduledBackup: updated,
            },
          };
        });
      }

      setConfirmModal(null);
      onNotify(
        `${result.uploadedFiles.length} arquivo(s) exportado(s) para o Google Drive (${result.resolvedFolderName}).`,
        true,
      );
      await loadRemoteDriveData(token);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveTokenExpired?.();
        setConfirmModal(null);
      }
      onNotify(
        err instanceof Error
          ? err.message
          : 'Não foi possível exportar os arquivos para o Google Drive.',
      );
    } finally {
      setExporting(false);
    }
  };

  const handleRestoreRemoteBackup = async (file: DriveFileItem) => {
    if (!onRestoreFromJsonText) return;
    const token = getGoogleDriveAccessToken();
    if (!token) {
      onDriveTokenExpired?.();
      onNotify('Conecte sua conta Google Drive para baixar o backup selecionado.');
      return;
    }

    setRestoringId(file.id);
    try {
      const rawJson = await downloadDriveFileText(token, file.id);
      onRestoreFromJsonText(file.name, rawJson);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveTokenExpired?.();
      }
      onNotify(
        err instanceof Error
          ? err.message
          : 'Não foi possível baixar o backup selecionado do Google Drive.',
      );
    } finally {
      setRestoringId(null);
    }
  };

  const totalConfirmBytes = confirmFilesPreview.reduce((acc, f) => acc + f.sizeBytes, 0);
  const scheduleHistory = savedSchedule.history || [];

  return (
    <div className="space-y-4">
      {/* BLOCO 0: RESTAURAÇÃO AUTOMÁTICA PARA O E-MAIL CADASTRADO */}
      <DriveAutoRestoreSection
        state={state}
        driveUser={driveUser}
        hasDriveToken={hasDriveToken}
        canConfigure={canConfigureSchedule}
        onUpdateState={onUpdateState}
        onAutoRestoreFromDrive={onAutoRestoreFromDrive}
        onDriveSignIn={onDriveSignIn}
        onNotify={onNotify}
      />

      {/* BLOCO 1: EXPORTAÇÃO MANUAL PARA O GOOGLE DRIVE (JSON OU CSV) */}
      <div className="rounded-xl border border-[#0E7A4F]/30 bg-[#F8FAFD] dark:bg-[#0D192D] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A] flex items-center justify-center shrink-0">
              <CloudUpload className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs sm:text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Backup Manual na Nuvem (Google Drive — JSON ou CSV)
              </h4>
              <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                Envie sob demanda o JSON completo restaurável ou planilhas CSV contábeis/fiscais diretamente para o seu Google Drive.
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold shrink-0 ${
              driveUser && hasDriveToken
                ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                : 'bg-[#E0E4EC]/70 dark:bg-[#17263F] text-[#4B5A73] dark:text-[#B3BFD3]'
            }`}
          >
            {driveUser && hasDriveToken ? (
              <>
                <CheckCircle2 className="h-3 w-3" />
                {driveUser.email || driveUser.displayName}
              </>
            ) : driveUser ? (
              'Sessão aguardando autorização'
            ) : (
              'Drive não conectado'
            )}
          </span>
        </div>

        {!driveUser || !hasDriveToken ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3.5 py-3">
            <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              {driveUser
                ? `Sua conta (${driveUser.email}) precisa renovar a permissão desta sessão para enviar arquivos para o Google Drive.`
                : 'Conecte sua conta Google para habilitar backups manuais e agendados em JSON ou CSV no Google Drive.'}
            </div>
            {onDriveSignIn && (
              <GoogleSignInButton
                label={signingIn ? 'Conectando...' : 'Sign in with Google'}
                disabled={signingIn}
                onClick={handleConnect}
              />
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <label className="sm:col-span-3 block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Formato de exportação
                <select
                  value={manualFormat}
                  onChange={(e) => setManualFormat(e.target.value as ScheduledBackupFormat)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="json">JSON Completo</option>
                  <option value="csv">CSV Contábil</option>
                  <option value="ambos">Ambos (JSON + CSV)</option>
                </select>
              </label>

              {(manualFormat === 'csv' || manualFormat === 'ambos') && (
                <label className="sm:col-span-4 block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Dados incluídos no CSV
                  <select
                    value={manualCsvScope}
                    onChange={(e) => setManualCsvScope(e.target.value as ScheduledCsvScope)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    {Object.entries(SCHEDULED_CSV_SCOPE_LABELS).map(([val, lbl]) => (
                      <option key={val} value={val}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label
                className={`${
                  manualFormat === 'json' ? 'sm:col-span-9' : 'sm:col-span-5'
                } block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]`}
              >
                Destino no Google Drive
                <select
                  value={targetMode}
                  onChange={(e) =>
                    setTargetMode(e.target.value as 'apex_folder' | 'root' | 'custom_folder')
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="apex_folder">Pasta automática: {SYSTEM_BACKUP_FOLDER_NAME}</option>
                  <option value="root">Raiz do Google Drive (Meu Drive)</option>
                  <option value="custom_folder">Escolher uma pasta existente...</option>
                </select>
              </label>

              {targetMode === 'custom_folder' && (
                <label className="sm:col-span-5 block text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Pasta selecionada
                  <select
                    value={customFolderId}
                    onChange={(e) => setCustomFolderId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    <option value="">
                      {loadingFolders ? 'Carregando pastas...' : 'Selecione uma pasta...'}
                    </option>
                    {folders.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="sm:col-span-12 flex flex-wrap items-center justify-end gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void loadRemoteDriveData()}
                  disabled={loadingFolders || loadingBackups}
                  title="Atualizar pastas e backups no Drive"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loadingFolders || loadingBackups ? 'animate-spin' : ''}`}
                  />
                  Atualizar
                </button>
                <button
                  type="button"
                  onClick={handleOpenManualConfirm}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-4 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
                >
                  <FolderSync className="h-3.5 w-3.5" />
                  Exportar agora para o Drive ({manualFormat.toUpperCase()})
                </button>
              </div>
            </div>

            {driveBackups.length > 0 && (
              <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  Backups encontrados no seu Google Drive ({driveBackups.length})
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {driveBackups.slice(0, 8).map((item) => {
                    const isCsv =
                      item.mimeType === 'text/csv' || item.name.toLowerCase().endsWith('.csv');
                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase shrink-0 ${
                              isCsv
                                ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                                : 'bg-[#0B1F40]/10 dark:bg-[#D4A437]/20 text-[#0B1F40] dark:text-[#D4A437]'
                            }`}
                          >
                            {isCsv ? 'CSV' : 'JSON'}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                              {item.name}
                            </div>
                            <div className="text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                              {item.modifiedTime ? formatDate(item.modifiedTime.slice(0, 10)) : '—'}
                              {item.size ? ` · ${formatFileSize(Number(item.size))}` : ''}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {!isCsv && onRestoreFromJsonText && (
                            <button
                              type="button"
                              disabled={restoringId === item.id}
                              onClick={() => void handleRestoreRemoteBackup(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-2.5 py-1 font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#8C6A12] cursor-pointer disabled:opacity-60"
                            >
                              <RotateCcw className="h-3 w-3" />
                              {restoringId === item.id ? 'Baixando...' : 'Restaurar'}
                            </button>
                          )}
                          {item.webViewLink && (
                            <a
                              href={item.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline"
                            >
                              Abrir
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {lastBackup && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] pt-1 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <span>
              Último backup enviado ao Drive:{' '}
              <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{lastBackup.fileName}</strong> em{' '}
              {formatDate(lastBackup.exportedAtIso.slice(0, 10))} ({lastBackup.folderName} ·{' '}
              {formatFileSize(lastBackup.sizeBytes)})
            </span>
            {lastBackup.webViewLink && (
              <a
                href={lastBackup.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline"
              >
                Ver arquivo no Drive
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
      </div>

      {/* BLOCO 2: EXPORTAÇÃO AGENDADA AUTOMÁTICA (JSON / CSV) PARA O GOOGLE DRIVE */}
      <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3">
          <div className="flex items-start gap-3 flex-1 min-w-[240px]">
            <div className="h-10 w-10 rounded-xl bg-[#FDF9EC] dark:bg-[#2A261C] border border-[#E5CFA0]/70 dark:border-[#D4A437]/30 text-[#8C6A12] dark:text-[#D4A437] flex items-center justify-center shrink-0">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Exportação Agendada para o Google Drive (JSON / CSV)
              </h3>
              <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                Programe envios periódicos automáticos (diário, semanal ou mensal) das informações contábeis, fiscais e financeiras diretamente para o seu Google Drive.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold ${
                savedSchedule.enabled
                  ? hasDriveToken
                    ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                    : 'bg-[#FDF9EC] dark:bg-[#2A261C] text-[#8C6A12] dark:text-[#D4A437]'
                  : 'bg-[#F1F3F9] dark:bg-[#17263F] text-[#4B5A73] dark:text-[#B3BFD3]'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {savedSchedule.enabled
                ? hasDriveToken
                  ? 'Agendamento ativo'
                  : 'Ativo (aguardando Drive)'
                : 'Agendamento desativado'}
            </span>
          </div>
        </div>

        {savedSchedule.enabled && !hasDriveToken && (
          <div className="rounded-xl border border-[#C9A23A]/50 bg-[#FDF9EC] dark:bg-[#2A261C]/70 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-[#8C6A12] dark:text-[#D4A437] font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                O agendamento está ativo, mas o Google Drive precisa estar conectado na sessão para executar o envio automático.
              </span>
            </div>
            {onDriveSignIn && (
              <GoogleSignInButton
                label={signingIn ? 'Conectando...' : 'Sign in with Google'}
                disabled={signingIn}
                onClick={handleConnect}
              />
            )}
          </div>
        )}

        <div className="space-y-3">
          <div className="rounded-xl border border-[#0E7A4F]/30 bg-[#F4FAF6] dark:bg-[#0B221B] p-3.5 space-y-2">
            <label className="inline-flex items-start gap-2.5 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
              <input
                type="checkbox"
                checked={schedAutoSyncOnChange}
                disabled={!canConfigureSchedule}
                onChange={(e) => setSchedAutoSyncOnChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[#0E7A4F]"
              />
              <span>
                Backup automático contínuo no Google Drive a cada alteração inserida no sistema (recomendado)
              </span>
            </label>
            <p className="pl-6 text-[11px] text-[#4B5A73] dark:text-[#A5C3D4]">
              Sempre que você cadastrar clientes, contas a pagar/receber, documentos ou contratos com o Google Drive conectado, o sistema salva automaticamente o arquivo atualizado (<strong className="font-mono-num">apex-backup-automatico-atual.json</strong>) em poucos segundos para que nenhuma informação seja perdida.
            </p>
            {savedSchedule.lastAutoSyncAtIso && (
              <div className="pl-6 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#0E7A4F] dark:text-[#4CC38A]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Último salvamento automático:{' '}
                  <strong className="font-mono-num">
                    {formatIsoDateTimePtBr(savedSchedule.lastAutoSyncAtIso)}
                  </strong>
                </span>
                {savedSchedule.lastAutoSyncWebViewLink && (
                  <a
                    href={savedSchedule.lastAutoSyncWebViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline"
                  >
                    Abrir no Drive
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2.5 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
            <input
              type="checkbox"
              checked={schedEnabled}
              disabled={!canConfigureSchedule}
              onChange={(e) => setSchedEnabled(e.target.checked)}
              className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437]"
            />
            Ativar também exportação periódica agendada (cópias históricas em JSON / CSV)
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Frequência
              <select
                value={schedFreq}
                disabled={!canConfigureSchedule}
                onChange={(e) => setSchedFreq(e.target.value as ScheduledBackupFrequency)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="diario">Diário</option>
                <option value="semanal">Semanal</option>
                <option value="mensal">Mensal</option>
              </select>
            </label>

            {schedFreq === 'semanal' && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Dia da semana
                <select
                  value={schedWeekday}
                  disabled={!canConfigureSchedule}
                  onChange={(e) => setSchedWeekday(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  {WEEKDAY_LABELS.map((w) => (
                    <option key={w.value} value={w.value}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {schedFreq === 'mensal' && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Dia do mês (1–28)
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={schedMonthday}
                  disabled={!canConfigureSchedule}
                  onChange={(e) => setSchedMonthday(Math.max(1, Math.min(28, Number(e.target.value || 1))))}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
                />
              </label>
            )}

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Horário previsto
              <input
                type="time"
                value={schedTime}
                disabled={!canConfigureSchedule}
                onChange={(e) => setSchedTime(e.target.value || '18:00')}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Formato exportado
              <select
                value={schedFormat}
                disabled={!canConfigureSchedule}
                onChange={(e) => setSchedFormat(e.target.value as ScheduledBackupFormat)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {Object.entries(SCHEDULED_BACKUP_FORMAT_LABELS).map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>

            {(schedFormat === 'csv' || schedFormat === 'ambos') && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                Escopo das planilhas CSV
                <select
                  value={schedCsvScope}
                  disabled={!canConfigureSchedule}
                  onChange={(e) => setSchedCsvScope(e.target.value as ScheduledCsvScope)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  {Object.entries(SCHEDULED_CSV_SCOPE_LABELS).map(([val, lbl]) => (
                    <option key={val} value={val}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
              Pasta de destino no Google Drive
              <select
                value={schedTargetMode}
                disabled={!canConfigureSchedule}
                onChange={(e) =>
                  setSchedTargetMode(e.target.value as 'apex_folder' | 'root' | 'custom_folder')
                }
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                <option value="apex_folder">Pasta automática: {SYSTEM_BACKUP_FOLDER_NAME}</option>
                <option value="root">Raiz do Google Drive (Meu Drive)</option>
                <option value="custom_folder">Pasta específica do Drive...</option>
              </select>
            </label>

            {schedTargetMode === 'custom_folder' && (
              <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                Selecionar pasta do Drive
                <select
                  value={schedCustomFolderId}
                  disabled={!canConfigureSchedule}
                  onChange={(e) => setSchedCustomFolderId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                >
                  <option value="">
                    {hasDriveToken
                      ? loadingFolders
                        ? 'Carregando pastas...'
                        : 'Selecione uma pasta...'
                      : 'Conecte o Google Drive para listar pastas'}
                  </option>
                  {savedSchedule.customFolderId &&
                    !folders.some((f) => f.id === savedSchedule.customFolderId) && (
                      <option value={savedSchedule.customFolderId}>
                        {savedSchedule.customFolderName || 'Pasta vinculada'}
                      </option>
                    )}
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5">
              <div className="text-[#0B1F40] dark:text-[#F1F3F8]">
                <span className="font-semibold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Próxima execução prevista:
                </span>{' '}
                <strong className="font-mono-num">
                  {schedEnabled
                    ? formatIsoDateTimePtBr(draftSchedulePreview.nextRunAtIso)
                    : 'Agendamento desativado'}
                </strong>
              </div>
              {savedSchedule.lastRunAtIso && (
                <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Última execução:{' '}
                  <strong className="font-mono-num">
                    {formatIsoDateTimePtBr(savedSchedule.lastRunAtIso)}
                  </strong>
                  {savedSchedule.lastRunSummary ? ` — ${savedSchedule.lastRunSummary}` : ''}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasDriveToken && (
                <button
                  type="button"
                  onClick={handleOpenScheduleNowConfirm}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0E7A4F]/40 bg-[#0E7A4F]/10 text-[#0E7A4F] dark:text-[#4CC38A] px-3.5 py-2 text-xs font-bold hover:brightness-105 cursor-pointer whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  Executar agendamento agora
                </button>
              )}
              {canConfigureSchedule && (
                <button
                  type="button"
                  onClick={() => handleSaveSchedule()}
                  className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  Salvar agendamento
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Histórico de execuções agendadas */}
        {scheduleHistory.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              <History className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
              Histórico de Exportações Agendadas ({scheduleHistory.length})
            </div>
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D] rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D]">
              {scheduleHistory.slice(0, 6).map((log) => (
                <div key={log.id} className="px-3.5 py-2.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          log.status === 'sucesso'
                            ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                            : log.status === 'pendente_auth'
                              ? 'bg-[#FDF9EC] text-[#8C6A12] dark:bg-[#2A261C] dark:text-[#D4A437]'
                              : 'bg-[#B03A2E]/15 text-[#B03A2E] dark:text-[#F07B6E]'
                        }`}
                      >
                        {log.status === 'sucesso'
                          ? 'Enviado'
                          : log.status === 'pendente_auth'
                            ? 'Aguardando Drive'
                            : 'Erro'}
                      </span>
                      <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] font-mono-num">
                        {formatIsoDateTimePtBr(log.executedAtIso)}
                      </span>
                      <span className="text-[#4B5A73] dark:text-[#B3BFD3]">
                        · {log.trigger === 'agendado' ? 'Automático' : 'Manual'} ·{' '}
                        {log.format.toUpperCase()} · {log.folderName}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                      {log.files.length} arquivo(s)
                    </span>
                  </div>
                  {log.message && (
                    <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                      {log.message}
                    </div>
                  )}
                  {log.files.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {log.files.map((f) => (
                        <span
                          key={f.fileId || f.name}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2 py-0.5 text-[11px]"
                        >
                          <FileSpreadsheet className="h-3 w-3 text-[#0E7A4F] dark:text-[#4CC38A]" />
                          <span className="truncate max-w-[200px]">{f.name}</span>
                          {f.webViewLink && (
                            <a
                              href={f.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#0E7A4F] dark:text-[#4CC38A] font-bold hover:underline"
                            >
                              Abrir
                            </a>
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Modal de confirmação explícita antes de enviar ao Google Drive */}
      <Modal
        open={Boolean(confirmModal?.open)}
        title={
          confirmModal?.mode === 'schedule_now'
            ? 'Confirmar execução imediata da exportação agendada'
            : 'Confirmar exportação de segurança para o Google Drive'
        }
        onClose={() => !exporting && setConfirmModal(null)}
        maxWidthClass="max-w-lg"
      >
        {confirmModal && (
          <div className="space-y-4">
            <p className="text-xs sm:text-sm text-[#4B5A73] dark:text-[#B3BFD3]">
              Esta ação enviará <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{confirmFilesPreview.length} arquivo(s)</strong> ({confirmModal.config.format.toUpperCase()}) para a conta Google Drive conectada (<strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{driveUser?.email}</strong>).
            </p>

            <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Destino no Drive:</span>
                <strong className="text-[#0E7A4F] dark:text-[#4CC38A]">{confirmDestinationLabel}</strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B5A73] dark:text-[#B3BFD3]">Tamanho total estimado:</span>
                <strong className="font-mono-num text-[#0B1F40] dark:text-[#F1F3F8]">
                  {formatFileSize(totalConfirmBytes)}
                </strong>
              </div>
              <div className="border-t border-[#E0E4EC] dark:border-[#22314D] pt-2 space-y-1 max-h-36 overflow-y-auto">
                {confirmFilesPreview.map((f) => (
                  <div key={f.filename} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate font-semibold text-[#0B1F40] dark:text-[#F1F3F8]">
                      {f.filename}
                    </span>
                    <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3] shrink-0">
                      {f.format.toUpperCase()} · {formatFileSize(f.sizeBytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setConfirmModal(null)}
                className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={handleConfirmedExport}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                {exporting ? 'Enviando para o Drive...' : 'Confirmar envio para o Drive'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
