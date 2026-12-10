export type DriveAutoSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export type DriveSyncTone = 'syncing' | 'synced' | 'error' | 'idle';

export interface DriveSyncPresentation {
  statusLabel: string;
  buttonLabel: string;
  isSyncing: boolean;
  pulseActive: boolean;
  tone: DriveSyncTone;
  ariaLabel: string;
}

export function formatDriveSyncTimestamp(iso?: string): string {
  if (!iso || typeof iso !== 'string') return '';
  const trimmed = iso.trim();
  if (!trimmed) return '';
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return '';

  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

export function resolveDriveSyncPresentation(params: {
  status: DriveAutoSyncStatus;
  hasDriveToken: boolean;
  lastAutoSyncAtIso?: string;
}): DriveSyncPresentation {
  const { status, hasDriveToken, lastAutoSyncAtIso } = params;
  const formattedTime = formatDriveSyncTimestamp(lastAutoSyncAtIso);

  if (status === 'syncing') {
    return {
      statusLabel: 'Sincronizando Drive...',
      buttonLabel: 'Sincronizando...',
      isSyncing: true,
      pulseActive: true,
      tone: 'syncing',
      ariaLabel: 'Sincronização contínua com o Google Drive em andamento',
    };
  }

  if (status === 'error') {
    return {
      statusLabel: 'Falha na sincronização',
      buttonLabel: 'Sincronizar Agora',
      isSyncing: false,
      pulseActive: false,
      tone: 'error',
      ariaLabel: 'Falha na última sincronização com o Google Drive',
    };
  }

  if (hasDriveToken) {
    const statusLabel = formattedTime
      ? `Drive sincronizado (${formattedTime})`
      : status === 'synced'
        ? 'Drive sincronizado'
        : 'Drive automático ativo';
    return {
      statusLabel,
      buttonLabel: 'Sincronizar Agora',
      isSyncing: false,
      pulseActive: false,
      tone: 'synced',
      ariaLabel: `Status do backup contínuo no Google Drive: ${statusLabel}`,
    };
  }

  const disconnectedLabel = formattedTime
    ? `Backup Drive (${formattedTime})`
    : 'Drive desconectado';
  return {
    statusLabel: disconnectedLabel,
    buttonLabel: 'Sincronizar Agora',
    isSyncing: false,
    pulseActive: false,
    tone: 'idle',
    ariaLabel: `Status do backup contínuo no Google Drive: ${disconnectedLabel}`,
  };
}
