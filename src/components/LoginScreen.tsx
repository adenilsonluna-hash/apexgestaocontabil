import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { TypedDocumentInput } from './MaskedInputs';
import {
  BrandSettings,
  LocalUser,
  PasswordRecoveryChannel,
  PasswordRevocationRequest,
  PortalRequest,
  TeamMember,
} from '../types/apex';
import { DocumentKind } from '../utils/brDocuments';
import { findPendingOrBlockedExternalRequestByIdentifier } from '../utils/externalUserOnboarding';
import { DEFAULT_STAFF_PERMISSIONS } from '../utils/finance';
import { uid } from '../utils/format';
import {
  formatBrPhoneInput,
  isValidBrPhone,
  isValidRecoveryEmail,
  matchesRegisteredRecoveryChannel,
  normalizeBrPhoneDigits,
  normalizeRecoveryEmail,
  ResolvedRecoveryProfile,
  resolveUserRecoveryProfile,
} from '../utils/passwordRecovery';
import { hashPassword } from '../utils/storage';
import { detectDocType, findAuthUserByIdentifier, formatDocIdentifier } from '../utils/users';

type AuthScreenMode = 'login' | 'recover' | 'request_revocation' | 'force_change_password';
type RecoverStep = 'identify' | 'verify_code' | 'done';

export interface RevocationRequestSubmission {
  identifier: string;
  motivo: string;
  contatoRetorno?: string;
  canalTentado?: PasswordRecoveryChannel | 'nenhum';
}

export interface RevocationSubmissionOutcome {
  ok: boolean;
  error?: string;
  request?: PasswordRevocationRequest;
  reusedExisting?: boolean;
}

interface LoginScreenProps {
  users: LocalUser[];
  team?: TeamMember[];
  portalRequests?: PortalRequest[];
  officeName?: string;
  brand?: BrandSettings;
  onCreateFirstAdmin: (user: LocalUser) => void;
  onLoginSuccess: (user: LocalUser) => void;
  onCompletePasswordReset: (
    userId: string,
    newPasswordHash: { salt: string; h: string },
    context: { source: 'recovery_channel' | 'forced_change'; channel?: PasswordRecoveryChannel },
  ) => void;
  onRequestPasswordRevocation: (
    payload: RevocationRequestSubmission,
  ) => RevocationSubmissionOutcome;
  onImportInitialSnapshot?: (
    fileName: string,
    rawText: string,
  ) => Promise<{ ok: boolean; message: string }>;
}

export function LoginScreen({
  users,
  team = [],
  portalRequests = [],
  officeName = 'APEX Gestão Contábil Inteligente',
  brand,
  onCreateFirstAdmin,
  onLoginSuccess,
  onCompletePasswordReset,
  onRequestPasswordRevocation,
  onImportInitialSnapshot,
}: LoginScreenProps) {
  const isSetup = users.length === 0;
  const setupImportInputRef = useRef<HTMLInputElement | null>(null);
  const [importingSnapshot, setImportingSnapshot] = useState(false);

  const [mode, setMode] = useState<AuthScreenMode>('login');

  // Setup & login state
  const [nome, setNome] = useState('');
  const [docType, setDocType] = useState<DocumentKind>('cpf');
  const [documento, setDocumento] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPhone, setSetupPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [infoNotice, setInfoNotice] = useState('');
  const [fails, setFails] = useState(0);
  const [lockUntil, setLockUntil] = useState(0);

  // Forced password change after Auditor Master revocation
  const [pendingPasswordChangeUser, setPendingPasswordChangeUser] = useState<LocalUser | null>(null);
  const [forcedNewPassword, setForcedNewPassword] = useState('');
  const [forcedConfirmPassword, setForcedConfirmPassword] = useState('');

  // Recovery flow state
  const [recoverStep, setRecoverStep] = useState<RecoverStep>('identify');
  const [recoverIdentifier, setRecoverIdentifier] = useState('');
  const [resolvedProfile, setResolvedProfile] = useState<ResolvedRecoveryProfile | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<PasswordRecoveryChannel>('email');
  const [contactConfirmation, setContactConfirmation] = useState('');
  const [dispatchLoading, setDispatchLoading] = useState(false);
  const [challengeToken, setChallengeToken] = useState('');
  const [deliveryUnavailableDetail, setDeliveryUnavailableDetail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);

  // Auditor Master revocation request state
  const [revIdentifier, setRevIdentifier] = useState('');
  const [revMotivo, setRevMotivo] = useState('');
  const [revContatoRetorno, setRevContatoRetorno] = useState('');
  const [revCanalTentado, setRevCanalTentado] = useState<PasswordRecoveryChannel | 'nenhum'>('nenhum');
  const [submittedRevocation, setSubmittedRevocation] = useState<{
    request: PasswordRevocationRequest;
    reusedExisting: boolean;
  } | null>(null);

  const resetRecoveryState = () => {
    setRecoverStep('identify');
    setResolvedProfile(null);
    setContactConfirmation('');
    setChallengeToken('');
    setDeliveryUnavailableDetail('');
    setRecoveryCode('');
    setRecoveryNewPassword('');
    setRecoveryConfirmPassword('');
    setError('');
    setInfoNotice('');
  };

  const openRecoverMode = () => {
    resetRecoveryState();
    setRecoverIdentifier(username.trim());
    setMode('recover');
  };

  const openRevocationRequestMode = (opts?: {
    identifier?: string;
    canalTentado?: PasswordRecoveryChannel | 'nenhum';
  }) => {
    setError('');
    setInfoNotice('');
    setSubmittedRevocation(null);
    setRevIdentifier(opts?.identifier ?? (recoverIdentifier.trim() || username.trim()));
    setRevCanalTentado(opts?.canalTentado ?? 'nenhum');
    setRevMotivo('');
    setRevContatoRetorno('');
    setMode('request_revocation');
  };

  const returnToLogin = () => {
    setError('');
    setInfoNotice('');
    setPendingPasswordChangeUser(null);
    setForcedNewPassword('');
    setForcedConfirmPassword('');
    setMode('login');
  };

  const handlePrimarySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    const key = username.trim().toLowerCase();

    try {
      if (isSetup) {
        if (!nome.trim()) {
          setError('Informe seu nome completo.');
          return;
        }
        const cleanEmail = normalizeRecoveryEmail(setupEmail);
        const cleanPhone = normalizeBrPhoneDigits(setupPhone);
        if (!cleanEmail && !cleanPhone) {
          setError('Informe ao menos um e-mail ou celular para permitir recuperação de senha.');
          return;
        }
        if (cleanEmail && !isValidRecoveryEmail(cleanEmail)) {
          setError('Informe um endereço de e-mail válido.');
          return;
        }
        if (cleanPhone && !isValidBrPhone(cleanPhone)) {
          setError('Informe um celular válido com DDD (10 ou 11 dígitos).');
          return;
        }
        if (password.length < 6) {
          setError('A senha deve ter no mínimo 6 caracteres.');
          return;
        }
        if (password !== confirmPassword) {
          setError('As senhas não conferem.');
          return;
        }
        const docTipo = detectDocType(documento);
        const formattedDoc = documento.trim()
          ? formatDocIdentifier(documento, docTipo)
          : undefined;
        const salt = uid() + uid();
        const h = await hashPassword(password, salt);
        const adminUser: LocalUser = {
          id: uid(),
          nome: nome.trim(),
          docTipo: formattedDoc ? docTipo : undefined,
          documento: formattedDoc,
          email: cleanEmail || undefined,
          telefone: cleanPhone ? formatBrPhoneInput(cleanPhone) : undefined,
          user: key,
          papel: 'auditor',
          ativo: true,
          mustChangePassword: false,
          permissions: { ...DEFAULT_STAFF_PERMISSIONS.auditor },
          salt,
          h,
        };
        onCreateFirstAdmin(adminUser);
        return;
      }

      if (Date.now() < lockUntil) {
        setError('Muitas tentativas. Aguarde 30 segundos e tente novamente.');
        return;
      }

      const found = findAuthUserByIdentifier(users, username);
      if (!found) {
        const pendingOrBlocked = findPendingOrBlockedExternalRequestByIdentifier(
          portalRequests,
          username,
        );
        if (pendingOrBlocked) {
          setError(
            pendingOrBlocked.status === 'pendente'
              ? `Seu cadastro de usuário para a empresa ${pendingOrBlocked.empresa} ainda está aguardando aprovação e liberação pelo Auditor Master.`
              : `Sua solicitação de acesso para a empresa ${pendingOrBlocked.empresa} foi bloqueada pelo Auditor Master.`,
          );
          return;
        }
      }

      if (!found || (await hashPassword(password, found.salt)) !== found.h) {
        const nextFails = fails + 1;
        if (nextFails >= 5) {
          setLockUntil(Date.now() + 30000);
          setFails(0);
        } else {
          setFails(nextFails);
        }
        setError('Usuário, código (USR), CPF/CNPJ, e-mail ou senha incorretos.');
        return;
      }

      if (found.ativo === false) {
        setError('Este usuário está inativo. Solicite a reativação ao Auditor Master.');
        return;
      }

      setFails(0);

      if (found.mustChangePassword) {
        setPendingPasswordChangeUser(found);
        setForcedNewPassword('');
        setForcedConfirmPassword('');
        setPassword('');
        setMode('force_change_password');
        return;
      }

      onLoginSuccess(found);
    } catch {
      setError('Não foi possível validar a senha neste navegador.');
    }
  };

  const handleForcedPasswordChangeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!pendingPasswordChangeUser) return;
    if (forcedNewPassword.length < 6) {
      setError('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (forcedNewPassword !== forcedConfirmPassword) {
      setError('As senhas não conferem.');
      return;
    }
    try {
      const salt = uid() + uid();
      const h = await hashPassword(forcedNewPassword, salt);
      onCompletePasswordReset(
        pendingPasswordChangeUser.id,
        { salt, h },
        { source: 'forced_change' },
      );
      const updatedUser: LocalUser = {
        ...pendingPasswordChangeUser,
        salt,
        h,
        mustChangePassword: false,
      };
      setPendingPasswordChangeUser(null);
      setForcedNewPassword('');
      setForcedConfirmPassword('');
      onLoginSuccess(updatedUser);
    } catch {
      setError('Não foi possível salvar sua nova senha neste navegador.');
    }
  };

  const handleLocateRecoveryAccount = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    setDeliveryUnavailableDetail('');

    const profile = resolveUserRecoveryProfile(users, team, recoverIdentifier);
    if (!profile) {
      setResolvedProfile(null);
      setError(
        'Não encontramos nenhum usuário cadastrado com essa identificação. Verifique os dados ou solicite ajuda ao Auditor Master.',
      );
      return;
    }

    if (profile.authUser.ativo === false || profile.teamMember?.ativo === false) {
      setResolvedProfile(null);
      setError('Este usuário está desativado. Procure o Auditor Master do escritório.');
      return;
    }

    setResolvedProfile(profile);
    if (profile.availableChannels.length > 0) {
      setSelectedChannel(profile.availableChannels[0]);
    }
    setContactConfirmation('');
  };

  const handleDispatchRecoveryCode = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');
    setDeliveryUnavailableDetail('');

    if (!resolvedProfile) return;
    if (!matchesRegisteredRecoveryChannel(resolvedProfile, selectedChannel, contactConfirmation)) {
      setError(
        selectedChannel === 'email'
          ? 'O e-mail digitado não confere com o e-mail cadastrado para este usuário.'
          : 'O celular digitado não confere com o celular cadastrado para este usuário.',
      );
      return;
    }

    const destination =
      selectedChannel === 'email' ? resolvedProfile.email : resolvedProfile.phone;

    setDispatchLoading(true);
    try {
      const response = await fetch('/api/auth/recovery/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          channel: selectedChannel,
          userId: resolvedProfile.authUser.id,
          userName: resolvedProfile.teamMember?.nome || resolvedProfile.authUser.nome,
          officeName,
          destination,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        delivered?: boolean;
        detail?: string;
        error?: string;
        challengeToken?: string;
      };

      if (!response.ok || !data.ok) {
        setError(data.error || 'Não foi possível enviar o código de recuperação.');
        return;
      }

      if (data.delivered && data.challengeToken) {
        setChallengeToken(data.challengeToken);
        setInfoNotice(
          data.detail ||
            (selectedChannel === 'email'
              ? 'Código enviado para o e-mail cadastrado.'
              : 'Código enviado para o celular/WhatsApp cadastrado.'),
        );
        setRecoverStep('verify_code');
        return;
      }

      setDeliveryUnavailableDetail(
        data.detail ||
          'O envio automático não está disponível neste ambiente. Solicite a revogação diretamente ao Auditor Master.',
      );
    } catch {
      setDeliveryUnavailableDetail(
        'Não foi possível conectar ao servidor de envio. Caso não consiga recuperar agora, solicite a revogação ao Auditor Master.',
      );
    } finally {
      setDispatchLoading(false);
    }
  };

  const handleVerifyAndResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoNotice('');

    if (!resolvedProfile || !challengeToken) {
      setError('Sessão de recuperação expirada. Solicite um novo código.');
      return;
    }
    const cleanCode = recoveryCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Digite o código de 6 dígitos recebido.');
      return;
    }
    if (recoveryNewPassword.length < 6) {
      setError('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (recoveryNewPassword !== recoveryConfirmPassword) {
      setError('A confirmação de senha não confere.');
      return;
    }

    const destination =
      selectedChannel === 'email' ? resolvedProfile.email : resolvedProfile.phone;

    setVerifyLoading(true);
    try {
      const response = await fetch('/api/auth/recovery/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          channel: selectedChannel,
          userId: resolvedProfile.authUser.id,
          destination,
          challengeToken,
          code: cleanCode,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        verified?: boolean;
        error?: string;
      };
      if (!response.ok || !data.ok || !data.verified) {
        setError(data.error || 'Código inválido ou expirado.');
        return;
      }

      const salt = uid() + uid();
      const h = await hashPassword(recoveryNewPassword, salt);
      onCompletePasswordReset(
        resolvedProfile.authUser.id,
        { salt, h },
        { source: 'recovery_channel', channel: selectedChannel },
      );
      setRecoverStep('done');
      setUsername(resolvedProfile.authUser.user);
      setPassword('');
    } catch {
      setError('Falha ao validar o código de recuperação. Tente novamente.');
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleSubmitRevocationRequest = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const result = onRequestPasswordRevocation({
      identifier: revIdentifier,
      motivo: revMotivo,
      contatoRetorno: revContatoRetorno,
      canalTentado: revCanalTentado,
    });
    if (!result.ok || !result.request) {
      setError(result.error || 'Não foi possível registrar a solicitação de revogação.');
      return;
    }
    setSubmittedRevocation({
      request: result.request,
      reusedExisting: Boolean(result.reusedExisting),
    });
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10 apex-login-gradient">
      <div className="w-full max-w-[460px]">
        <div className="mb-5 space-y-2.5">
          <BrandLogo framed brand={brand} />
          <p className="text-center text-xs font-medium text-slate-600 dark:text-slate-300">
            Confiança, segurança, credibilidade e organização para a gestão empresarial.
          </p>
        </div>

        {/* MODE 1: FIRST SETUP OR STANDARD LOGIN */}
        {(isSetup || mode === 'login') && (
          <form
            onSubmit={handlePrimarySubmit}
            data-testid={isSetup ? 'first-setup-form' : 'login-form'}
            className="rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-[#111A2E]/95 backdrop-blur-md p-6 shadow-[0_20px_44px_-22px_rgba(15,23,42,0.22)] dark:shadow-[0_24px_48px_-20px_rgba(2,6,23,0.75)]"
          >
            <div className="mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <h1 className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                {isSetup ? 'Primeiro acesso administrativo' : 'Entrar no sistema'}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {isSetup
                  ? 'Cadastre o Auditor Master principal. Após este primeiro cadastro, o acesso será exclusivo por login e senha.'
                  : 'Informe seu login e senha cadastrados para acessar o sistema.'}
              </p>
            </div>

            {isSetup && (
              <>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-3">
                  Seu nome completo *
                  <input
                    type="text"
                    required
                    data-testid="setup-name-input"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex.: Adenilson Luna"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                  />
                </label>

                <div className="mb-3">
                  <TypedDocumentInput
                    label="CPF / CNPJ / Documento"
                    docType={docType}
                    onDocTypeChange={setDocType}
                    allowedTypes={['cpf', 'cnpj', 'outro']}
                    value={documento}
                    onChange={setDocumento}
                    inputBgClass="bg-slate-50 dark:bg-slate-900/70"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    E-mail (recuperação) *
                    <input
                      type="email"
                      required={!setupPhone.trim()}
                      data-testid="setup-email-input"
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      placeholder="contato@empresa.com.br"
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                    />
                  </label>

                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    Celular / WhatsApp
                    <input
                      type="tel"
                      data-testid="setup-phone-input"
                      value={setupPhone}
                      onChange={(e) => setSetupPhone(formatBrPhoneInput(e.target.value))}
                      placeholder="(68) 99999-0000"
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                    />
                  </label>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-1.5 mb-3">
                  Dica: o e-mail e o celular cadastrados serão usados caso precise recuperar sua senha.
                </p>
              </>
            )}

            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-3">
              {isSetup ? 'Usuário (login) *' : 'Login, Código (USR), CPF, CNPJ, E-mail ou Celular *'}
              <input
                type="text"
                required
                data-testid="login-username-input"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={isSetup ? 'Ex.: admin ou seu CPF' : 'Digite seu login ou e-mail'}
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-3">
              Senha *
              <input
                type="password"
                required
                data-testid="login-password-input"
                minLength={6}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
              />
            </label>

            {isSetup && (
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-3">
                Confirmar senha *
                <input
                  type="password"
                  required
                  data-testid="setup-confirm-password-input"
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a senha"
                  className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                />
              </label>
            )}

            {error && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 mb-3" role="alert">
                {error}
              </p>
            )}

            {infoNotice && (
              <p
                className="text-xs font-semibold text-teal-700 dark:text-teal-300 mb-3"
                role="status"
              >
                {infoNotice}
              </p>
            )}

            <button
              type="submit"
              data-testid={isSetup ? 'setup-submit-btn' : 'login-submit-btn'}
              className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer"
            >
              {isSetup ? 'Cadastrar Auditor Master e entrar' : 'Entrar'}
            </button>

            {isSetup && onImportInitialSnapshot && (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-center space-y-2">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Migrando seus dados preenchidos para a Vercel? Importe o pacote completo antes de criar um novo acesso:
                </p>
                <button
                  type="button"
                  data-testid="setup-import-base-btn"
                  disabled={importingSnapshot}
                  onClick={() => setupImportInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-teal-600/35 bg-teal-50 dark:bg-teal-950/30 px-3.5 py-2 text-xs font-extrabold text-teal-800 dark:text-teal-200 hover:brightness-95 transition cursor-pointer disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    {importingSnapshot
                      ? 'Importando base completa...'
                      : 'Importar base completa (.json)'}
                  </span>
                </button>
                <input
                  ref={setupImportInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={async (e: ChangeEvent<HTMLInputElement>) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setError('');
                    setInfoNotice('');
                    setImportingSnapshot(true);
                    try {
                      const rawText = await file.text();
                      const res = await onImportInitialSnapshot(file.name, rawText);
                      if (res.ok) {
                        setInfoNotice(res.message);
                      } else {
                        setError(res.message);
                      }
                    } catch {
                      setError('Não foi possível ler o arquivo de base selecionado.');
                    } finally {
                      setImportingSnapshot(false);
                    }
                  }}
                />
              </div>
            )}

            {!isSetup && (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-center">
                <button
                  type="button"
                  data-testid="open-recover-password-btn"
                  onClick={openRecoverMode}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Recuperar senha</span>
                </button>
              </div>
            )}
          </form>
        )}

        {/* MODE 2: FORCED PASSWORD CHANGE AFTER AUDITOR MASTER REVOCATION */}
        {!isSetup && mode === 'force_change_password' && pendingPasswordChangeUser && (
          <form
            onSubmit={handleForcedPasswordChangeSubmit}
            data-testid="force-password-change-form"
            className="rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-[#111A2E]/95 backdrop-blur-md p-6 shadow-[0_20px_44px_-22px_rgba(15,23,42,0.22)]"
          >
            <div className="mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-teal-700 dark:text-teal-300 mb-1">
                <ShieldCheck className="h-4 w-4" />
                <span>Senha revogada pelo Auditor Master</span>
              </div>
              <h1 className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                Defina sua nova senha pessoal
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Olá, <strong>{pendingPasswordChangeUser.nome}</strong>. Sua senha temporária foi
                validada — crie uma nova senha pessoal para continuar.
              </p>
            </div>

            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-3">
              Nova senha *
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                data-testid="forced-new-password-input"
                value={forcedNewPassword}
                onChange={(e) => setForcedNewPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
              />
            </label>

            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-3">
              Confirmar nova senha *
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                data-testid="forced-confirm-password-input"
                value={forcedConfirmPassword}
                onChange={(e) => setForcedConfirmPassword(e.target.value)}
                placeholder="Repita a nova senha"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
              />
            </label>

            {error && (
              <p className="text-xs font-semibold text-rose-600 dark:text-rose-400 mb-3" role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              data-testid="forced-password-submit-btn"
              className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer"
            >
              Salvar nova senha e entrar
            </button>

            <button
              type="button"
              onClick={returnToLogin}
              className="mt-3 w-full text-center text-xs font-bold text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
            >
              Voltar para o login
            </button>
          </form>
        )}

        {/* MODE 3: RECOVER PASSWORD VIA REGISTERED EMAIL OR PHONE */}
        {!isSetup && mode === 'recover' && (
          <div
            data-testid="recover-password-panel"
            className="rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-[#111A2E]/95 backdrop-blur-md p-6 shadow-[0_20px_44px_-22px_rgba(15,23,42,0.22)]"
          >
            <div className="mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={returnToLogin}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-2 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Voltar para o login</span>
              </button>
              <h1 className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                Recuperar senha
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Receba um código de verificação no e-mail ou celular cadastrado em seu usuário.
              </p>
            </div>

            {recoverStep === 'identify' && (
              <div className="space-y-4">
                <form onSubmit={handleLocateRecoveryAccount} className="space-y-3">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    Informe seu login, código (USR), CPF, CNPJ, e-mail ou celular *
                    <input
                      type="text"
                      required
                      data-testid="recover-identifier-input"
                      value={recoverIdentifier}
                      onChange={(e) => {
                        setRecoverIdentifier(e.target.value);
                        setResolvedProfile(null);
                        setDeliveryUnavailableDetail('');
                        setError('');
                      }}
                      placeholder="Ex.: ana.silva, USR-0001 ou seu e-mail"
                      className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                    />
                  </label>

                  {!resolvedProfile && (
                    <button
                      type="submit"
                      data-testid="recover-find-account-btn"
                      className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer"
                    >
                      Localizar cadastro
                    </button>
                  )}
                </form>

                {resolvedProfile && (
                  <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                    <div className="text-xs">
                      <div className="font-bold text-slate-900 dark:text-white">
                        Conta localizada: {resolvedProfile.teamMember?.nome || resolvedProfile.authUser.nome}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Login: <span className="font-mono">{resolvedProfile.authUser.user}</span>
                      </div>
                    </div>

                    {resolvedProfile.availableChannels.length > 0 ? (
                      <form onSubmit={handleDispatchRecoveryCode} className="space-y-3">
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Escolha onde receber o código
                          </div>
                          <div className="grid grid-cols-1 gap-2">
                            {resolvedProfile.availableChannels.includes('email') && (
                              <button
                                type="button"
                                data-testid="recover-channel-email"
                                onClick={() => {
                                  setSelectedChannel('email');
                                  setContactConfirmation('');
                                  setDeliveryUnavailableDetail('');
                                  setError('');
                                }}
                                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                                  selectedChannel === 'email'
                                    ? 'border-teal-500 bg-teal-50/80 dark:bg-teal-500/15 text-teal-900 dark:text-teal-200'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                <Mail className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                                <div className="min-w-0">
                                  <div className="font-bold">E-mail cadastrado</div>
                                  <div className="text-[11px] opacity-80 truncate">
                                    {resolvedProfile.maskedEmail}
                                  </div>
                                </div>
                              </button>
                            )}

                            {resolvedProfile.availableChannels.includes('phone') && (
                              <button
                                type="button"
                                data-testid="recover-channel-phone"
                                onClick={() => {
                                  setSelectedChannel('phone');
                                  setContactConfirmation('');
                                  setDeliveryUnavailableDetail('');
                                  setError('');
                                }}
                                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                                  selectedChannel === 'phone'
                                    ? 'border-teal-500 bg-teal-50/80 dark:bg-teal-500/15 text-teal-900 dark:text-teal-200'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                <Phone className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
                                <div className="min-w-0">
                                  <div className="font-bold">Celular / WhatsApp cadastrado</div>
                                  <div className="text-[11px] opacity-80 truncate">
                                    {resolvedProfile.maskedPhone}
                                  </div>
                                </div>
                              </button>
                            )}
                          </div>
                        </div>

                        <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                          {selectedChannel === 'email'
                            ? 'Confirme seu e-mail cadastrado *'
                            : 'Confirme seu celular cadastrado (com DDD) *'}
                          <input
                            type={selectedChannel === 'email' ? 'email' : 'tel'}
                            required
                            data-testid="recover-confirm-contact-input"
                            value={contactConfirmation}
                            onChange={(e) =>
                              setContactConfirmation(
                                selectedChannel === 'phone'
                                  ? formatBrPhoneInput(e.target.value)
                                  : e.target.value,
                              )
                            }
                            placeholder={
                              selectedChannel === 'email'
                                ? 'Digite o e-mail completo cadastrado'
                                : '(68) 99999-0000'
                            }
                            className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                          />
                        </label>

                        <button
                          type="submit"
                          disabled={dispatchLoading}
                          data-testid="recover-send-code-btn"
                          className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer disabled:opacity-60"
                        >
                          {dispatchLoading ? 'Enviando código...' : 'Enviar código de recuperação'}
                        </button>
                      </form>
                    ) : (
                      <div className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/80 dark:bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                        <p className="font-semibold">
                          Este cadastro não possui e-mail ou celular registrado para recuperação
                          automática.
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            openRevocationRequestMode({
                              identifier: resolvedProfile.authUser.user,
                              canalTentado: 'nenhum',
                            })
                          }
                          className="w-full rounded-lg bg-amber-600 hover:bg-amber-700 text-white py-2 px-3 text-xs font-extrabold transition cursor-pointer"
                        >
                          Solicitar revogação ao Auditor Master
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {deliveryUnavailableDetail && (
                  <div
                    data-testid="recover-delivery-unavailable-box"
                    className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50/90 dark:bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-200 space-y-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{deliveryUnavailableDetail}</p>
                    </div>
                    <button
                      type="button"
                      data-testid="escalate-to-master-btn"
                      onClick={() =>
                        openRevocationRequestMode({
                          identifier: resolvedProfile?.authUser.user || recoverIdentifier,
                          canalTentado: selectedChannel,
                        })
                      }
                      className="w-full rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 py-2 px-3 text-xs font-extrabold transition cursor-pointer"
                    >
                      Solicitar revogação de senha ao Auditor Master
                    </button>
                  </div>
                )}

                {error && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
                    {error}
                  </p>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-center space-y-1">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Não tem mais acesso ao e-mail ou celular cadastrado?
                  </p>
                  <button
                    type="button"
                    data-testid="open-revocation-request-btn"
                    onClick={() =>
                      openRevocationRequestMode({
                        identifier: resolvedProfile?.authUser.user || recoverIdentifier,
                        canalTentado: resolvedProfile?.availableChannels.length
                          ? selectedChannel
                          : 'nenhum',
                      })
                    }
                    className="text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline cursor-pointer"
                  >
                    Solicitar revogação de senha ao Auditor Master
                  </button>
                </div>
              </div>
            )}

            {recoverStep === 'verify_code' && (
              <form onSubmit={handleVerifyAndResetPassword} className="space-y-3">
                {infoNotice && (
                  <div className="rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/80 dark:bg-teal-500/10 p-3 text-xs font-semibold text-teal-800 dark:text-teal-200">
                    {infoNotice}
                  </div>
                )}

                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Código de verificação (6 dígitos) *
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    data-testid="recover-otp-input"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-center font-mono text-base font-extrabold tracking-[0.35em] text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Nova senha *
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    data-testid="recover-new-password-input"
                    value={recoveryNewPassword}
                    onChange={(e) => setRecoveryNewPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Confirmar nova senha *
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    data-testid="recover-confirm-password-input"
                    value={recoveryConfirmPassword}
                    onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                    placeholder="Repita a nova senha"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                  />
                </label>

                {error && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={verifyLoading}
                  data-testid="recover-confirm-reset-btn"
                  className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer disabled:opacity-60"
                >
                  {verifyLoading ? 'Validando código...' : 'Confirmar e alterar senha'}
                </button>

                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() =>
                      openRevocationRequestMode({
                        identifier: resolvedProfile?.authUser.user || recoverIdentifier,
                        canalTentado: selectedChannel,
                      })
                    }
                    className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                  >
                    Não recebi o código — Solicitar revogação ao Auditor Master
                  </button>
                </div>
              </form>
            )}

            {recoverStep === 'done' && (
              <div className="space-y-4 text-center py-2">
                <CheckCircle2 className="h-10 w-10 text-teal-600 dark:text-teal-400 mx-auto" />
                <div className="space-y-1">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Senha redefinida com sucesso
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Agora você já pode entrar no sistema utilizando sua nova senha.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={returnToLogin}
                  className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer"
                >
                  Ir para o login
                </button>
              </div>
            )}
          </div>
        )}

        {/* MODE 4: REQUEST PASSWORD REVOCATION TO AUDITOR MASTER */}
        {!isSetup && mode === 'request_revocation' && (
          <div
            data-testid="request-revocation-panel"
            className="rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white/95 dark:bg-[#111A2E]/95 backdrop-blur-md p-6 shadow-[0_20px_44px_-22px_rgba(15,23,42,0.22)]"
          >
            <div className="mb-4 pb-3 border-b border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={openRecoverMode}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-2 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Voltar para recuperação</span>
              </button>
              <h1 className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
                Solicitar revogação ao Auditor Master
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Quando não for possível recuperar pelo e-mail ou celular cadastrado, somente o{' '}
                <strong>Auditor Master</strong> pode revogar sua senha mediante esta solicitação.
              </p>
            </div>

            {submittedRevocation ? (
              <div
                data-testid="revocation-request-confirmed"
                className="space-y-4 text-center py-2"
              >
                <ShieldCheck className="h-10 w-10 text-teal-600 dark:text-teal-400 mx-auto" />
                <div className="space-y-1.5">
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {submittedRevocation.reusedExisting
                      ? 'Solicitação já registrada e aguardando análise'
                      : 'Solicitação enviada ao Auditor Master'}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Protocolo:{' '}
                    <strong className="font-mono text-teal-700 dark:text-teal-300">
                      {submittedRevocation.request.protocolo}
                    </strong>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Usuário: <strong>{submittedRevocation.request.targetUserName}</strong> (
                    <span className="font-mono">{submittedRevocation.request.targetLogin}</span>).
                    Assim que o Auditor Master aprovar e revogar sua senha, ele informará sua senha
                    temporária de acesso.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={returnToLogin}
                  className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer"
                >
                  Voltar para o login
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitRevocationRequest} className="space-y-3">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Seu usuário (login, código USR, CPF/CNPJ, e-mail ou celular) *
                  <input
                    type="text"
                    required
                    data-testid="revocation-identifier-input"
                    value={revIdentifier}
                    onChange={(e) => setRevIdentifier(e.target.value)}
                    placeholder="Ex.: ana.silva ou 000.000.000-00"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Motivo da solicitação *
                  <textarea
                    required
                    rows={3}
                    minLength={8}
                    data-testid="revocation-reason-input"
                    value={revMotivo}
                    onChange={(e) => setRevMotivo(e.target.value)}
                    placeholder="Explique por que não conseguiu recuperar pelo e-mail ou celular cadastrado..."
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                  />
                </label>

                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  Contato alternativo para retorno (opcional)
                  <input
                    type="text"
                    data-testid="revocation-contact-input"
                    value={revContatoRetorno}
                    onChange={(e) => setRevContatoRetorno(e.target.value)}
                    placeholder="Telefone ou e-mail alternativo para receber a senha temporária"
                    className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm font-normal text-slate-900 dark:text-slate-100"
                  />
                </label>

                {error && (
                  <p className="text-xs font-semibold text-rose-600 dark:text-rose-400" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  data-testid="revocation-submit-btn"
                  className="w-full rounded-xl apex-btn-gold py-2.5 text-sm font-extrabold transition cursor-pointer"
                >
                  Enviar solicitação ao Auditor Master
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
