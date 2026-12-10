import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CloudDownload, Mail, RotateCcw, Save } from 'lucide-react';
import { AppState } from '../types/apex';
import {
  emailsMatch,
  isValidEmailAddress,
  normalizeDriveAutoRestoreConfig,
} from '../utils/driveAutoRestore';
import { GoogleDriveUser } from '../utils/googleDrive';
import { formatIsoDateTimePtBr } from '../utils/scheduledDriveBackup';
import { GoogleSignInButton } from './GoogleSignInButton';

interface DriveAutoRestoreSectionProps {
  state: AppState;
  driveUser: GoogleDriveUser | null;
  hasDriveToken: boolean;
  canConfigure?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onAutoRestoreFromDrive?: (targetEmail?: string) => Promise<void>;
  onDriveSignIn?: (loginHint?: string) => Promise<string | null>;
  onNotify: (msg: string, isOk?: boolean) => void;
  compact?: boolean;
}

export function DriveAutoRestoreSection({
  state,
  driveUser,
  hasDriveToken,
  canConfigure = true,
  onUpdateState,
  onAutoRestoreFromDrive,
  onDriveSignIn,
  onNotify,
  compact = false,
}: DriveAutoRestoreSectionProps) {
  const registeredOfficeEmail = state.config.prest.email || '';
  const savedConfig = useMemo(
    () => normalizeDriveAutoRestoreConfig(state.config.driveAutoRestore, registeredOfficeEmail),
    [state.config.driveAutoRestore, registeredOfficeEmail],
  );

  const [enabled, setEnabled] = useState<boolean>(savedConfig.enabled);
  const [targetEmail, setTargetEmail] = useState<string>(savedConfig.targetEmail);
  const [busyRestore, setBusyRestore] = useState(false);

  useEffect(() => {
    setEnabled(savedConfig.enabled);
    setTargetEmail(savedConfig.targetEmail);
  }, [savedConfig]);

  const trimmedEmail = targetEmail.trim();
  const isAccountMatched = Boolean(
    driveUser?.email &&
      hasDriveToken &&
      (!trimmedEmail || emailsMatch(driveUser.email, trimmedEmail)),
  );

  const handleSave = () => {
    if (!canConfigure || !onUpdateState) {
      onNotify('Você não tem permissão para alterar a restauração automática.');
      return;
    }
    if (trimmedEmail && !isValidEmailAddress(trimmedEmail)) {
      onNotify('Informe um e-mail válido cadastrado no Google Drive (ou deixe em branco para aceitar a conta conectada).');
      return;
    }
    onUpdateState(
      (prev) => ({
        ...prev,
        config: {
          ...prev.config,
          driveAutoRestore: {
            ...normalizeDriveAutoRestoreConfig(
              prev.config.driveAutoRestore,
              prev.config.prest.email,
            ),
            enabled,
            targetEmail: trimmedEmail,
          },
        },
      }),
      enabled
        ? `Configurou restauração automática do Google Drive${trimmedEmail ? ` para ${trimmedEmail}` : ''}`
        : `Desativou restauração automática do Google Drive`,
    );
    onNotify(
      enabled
        ? `Restauração automática do Drive ativada${trimmedEmail ? ` para ${trimmedEmail}` : ''}.`
        : 'Restauração automática do Drive desativada.',
      true,
    );
  };

  const handleRestoreNow = async () => {
    const emailHint = trimmedEmail || driveUser?.email || '';
    if (trimmedEmail && !isValidEmailAddress(trimmedEmail)) {
      onNotify('Informe um e-mail válido antes de restaurar do Google Drive.');
      return;
    }
    setBusyRestore(true);
    try {
      if (onAutoRestoreFromDrive) {
        await onAutoRestoreFromDrive(emailHint || undefined);
      } else if (onDriveSignIn) {
        await onDriveSignIn(emailHint || undefined);
      }
    } finally {
      setBusyRestore(false);
    }
  };

  return (
    <section
      aria-label="Restauração automática do Google Drive"
      className={`rounded-xl border border-[#0D7B7B]/35 bg-gradient-to-br from-[#F4FAF9] via-[#F7FAFD] to-white dark:from-[#081F29] dark:via-[#0B1C2E] dark:to-[#0E2236] ${
        compact ? 'p-3.5 space-y-3' : 'p-5 space-y-4'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="h-9 w-9 rounded-xl bg-[#0D7B7B]/15 text-[#0D7B7B] dark:text-[#5EEAD4] flex items-center justify-center shrink-0">
            <CloudDownload className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-extrabold text-[#071B2C] dark:text-[#EDF4F8]">
              Restauração Automática do Google Drive (E-mail Cadastrado)
            </h4>
            <p className="text-[11px] sm:text-xs text-[#4B5A73] dark:text-[#A5C3D4]">
              Localiza automaticamente o backup JSON mais recente vinculado ao e-mail cadastrado e exibe confirmação segura antes de restaurar os dados.
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold shrink-0 ${
            savedConfig.enabled
              ? isAccountMatched
                ? 'bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#4CC38A]'
                : 'bg-[#0D7B7B]/12 text-[#0D7B7B] dark:text-[#5EEAD4]'
              : 'bg-[#E2EAF2] dark:bg-[#173044] text-[#4B5A73] dark:text-[#9AB7C9]'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          {savedConfig.enabled
            ? isAccountMatched
              ? 'Pronto e pareado'
              : 'Ativo ao conectar'
            : 'Desativado'}
        </span>
      </div>

      <div className="space-y-3">
        <label className="inline-flex items-center gap-2.5 text-xs font-bold text-[#071B2C] dark:text-[#EDF4F8] cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            disabled={!canConfigure}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 rounded accent-[#0D7B7B]"
          />
          <span>
            Verificar e sugerir restauração automática do último backup ao conectar com este e-mail
          </span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <label className="sm:col-span-7 block text-xs font-bold text-[#4B5A73] dark:text-[#A5C3D4]">
            E-mail cadastrado no Google Drive para restauração
            <div className="relative mt-1 flex items-center">
              <Mail
                className="h-3.5 w-3.5 text-[#6B8299] absolute left-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="email"
                value={targetEmail}
                disabled={!canConfigure}
                onChange={(e) => setTargetEmail(e.target.value)}
                placeholder="ex.: adenilsonluna@gmail.com"
                className="w-full rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-white dark:bg-[#081726] pl-8 pr-3 py-2 text-xs font-semibold text-[#071B2C] dark:text-[#EDF4F8]"
              />
            </div>
          </label>

          <div className="sm:col-span-5 flex flex-wrap items-center gap-2 justify-end">
            {registeredOfficeEmail &&
              !emailsMatch(targetEmail, registeredOfficeEmail) &&
              canConfigure && (
                <button
                  type="button"
                  onClick={() => setTargetEmail(registeredOfficeEmail)}
                  className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-white dark:bg-[#0E2236] px-2.5 py-2 text-[11px] font-bold text-[#0D7B7B] dark:text-[#5EEAD4] hover:brightness-95 cursor-pointer whitespace-nowrap"
                >
                  Usar e-mail do escritório
                </button>
              )}
            {canConfigure && onUpdateState && (
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#09233B] dark:bg-[#0F766E] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                Salvar configuração
              </button>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#D4DFE9] dark:border-[#1E3B4F] bg-white/90 dark:bg-[#0A1A2B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-[#4B5A73] dark:text-[#A5C3D4] min-w-0">
            {isAccountMatched ? (
              <span>
                Conectado como{' '}
                <strong className="text-[#0E7A4F] dark:text-[#4CC38A]">{driveUser?.email}</strong>.
                Clique ao lado para localizar e restaurar o backup mais recente.
              </span>
            ) : driveUser?.email && hasDriveToken ? (
              <span>
                Conta atual ({driveUser.email}) difere do e-mail cadastrado ({trimmedEmail || 'não informado'}).
                Ao clicar, solicitaremos login para <strong className="text-[#071B2C] dark:text-[#EDF4F8]">{trimmedEmail}</strong>.
              </span>
            ) : (
              <span>
                Ao conectar com <strong className="text-[#071B2C] dark:text-[#EDF4F8]">{trimmedEmail || 'o e-mail cadastrado'}</strong>, o sistema buscará automaticamente o último backup no Google Drive.
              </span>
            )}
            {savedConfig.lastRestoredFileName && (
              <div className="mt-1 text-[11px] text-[#0D7B7B] dark:text-[#5EEAD4] font-semibold">
                Última restauração automática: {savedConfig.lastRestoredFileName}
                {savedConfig.lastRestoredAtIso
                  ? ` (${formatIsoDateTimePtBr(savedConfig.lastRestoredAtIso)})`
                  : ''}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAccountMatched || compact ? (
              <button
                type="button"
                disabled={busyRestore}
                onClick={() => void handleRestoreNow()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D7B7B] text-white px-3.5 py-2 text-xs font-bold hover:brightness-110 transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${busyRestore ? 'animate-spin' : ''}`} />
                {busyRestore
                  ? 'Buscando backup...'
                  : isAccountMatched
                    ? 'Restaurar último backup agora'
                    : 'Conectar e restaurar último backup'}
              </button>
            ) : (
              <GoogleSignInButton
                label={busyRestore ? 'Conectando...' : 'Sign in with Google'}
                disabled={busyRestore}
                onClick={() => void handleRestoreNow()}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
