import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  SunMoon,
  Upload,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  BrandSettings,
  Client,
  LocalUser,
  PasswordRecoveryChannel,
  PasswordRevocationRequest,
  PortalRequest,
  TeamMember,
  ThemeMode,
  UserRole,
} from '../types/apex';
import { formatCnpj, formatCpf, validateCpf } from '../utils/brDocuments';
import { DEFAULT_PERMISSIONS } from '../utils/finance';
import { hashPassword } from '../utils/storage';
import {
  EXTERNAL_USER_ALLOWED_ROLES,
  findPendingOrBlockedExternalRequestByIdentifier,
  generateExternalUserRequestProtocol,
  isExternalClientCompany,
} from '../utils/externalUserOnboarding';
import { todayIso, uid } from '../utils/format';
import {
  detectLoginIdentifier,
  findAuthUserByLoginOrCpf,
  validateFirstMasterSetupInput,
  validateSelfRegistrationInput,
} from '../utils/loginAccess';
import {
  formatBrPhoneInput,
  matchesRegisteredRecoveryChannel,
  resolveUserRecoveryProfile,
} from '../utils/passwordRecovery';
import {
  isUserLockedByFailedAttempts,
  MAX_FAILED_LOGIN_ATTEMPTS,
  resolveTwoFactorChallengeConfig,
} from '../utils/authSecurity';
import { SELF_OFFICE_CLIENT_ID } from '../utils/selfOfficeClient';
import { DEFAULT_MODULES_BY_ROLE } from '../utils/teamAccess';
import { BrandLogo } from './BrandLogo';

export interface RevocationRequestSubmission {
  identifier: string;
  motivo: string;
  contatoRetorno?: string;
  canalTentado?: PasswordRecoveryChannel | 'nenhum';
}

export interface RevocationSubmissionOutcome {
  ok: boolean;
  request?: PasswordRevocationRequest;
  protocol?: string;
  reusedExisting?: boolean;
  error?: string;
}

interface LoginScreenProps {
  users: LocalUser[];
  team: TeamMember[];
  clients?: Client[];
  portalRequests?: PortalRequest[];
  officeName: string;
  brand?: BrandSettings;
  themeMode?: ThemeMode;
  onCycleTheme?: () => void;
  onCreateFirstAdmin: (user: LocalUser) => void;
  onLoginSuccess: (user: LocalUser) => void;
  onRecordFailedLogin?: (
    userId: string,
  ) => { lockedNow: boolean; remainingAttempts: number; failedCount: number };
  onResetFailedLogin?: (userId: string) => void;
  onCompletePasswordReset: (
    userId: string,
    newPasswordHash: { salt: string; h: string },
    context: { source: 'recovery_channel' | 'forced_change'; channel?: PasswordRecoveryChannel },
  ) => void;
  onRequestPasswordRevocation: (
    payload: RevocationRequestSubmission,
  ) => RevocationSubmissionOutcome;
  onRegisterNewUserRequest?: (
    request: PortalRequest,
  ) => { ok: true; protocol: string } | { ok: false; error: string };
  onImportInitialSnapshot?: (
    fileName: string,
    rawText: string,
  ) => Promise<{ ok: boolean; message: string }>;
}

type AuthScreenMode =
  | 'login'
  | 'register'
  | 'recover'
  | 'request_revocation'
  | 'force_change_password'
  | 'two_factor';
type RecoveryStep = 'identify' | 'channel' | 'verify' | 'done';

const INPUT_CLASS =
  'w-full rounded-xl border border-[#CBD7E8] dark:border-[#243B60] bg-white dark:bg-[#0B172A] px-3.5 py-2.5 text-sm text-[#0B1F3A] dark:text-[#F1F5FB] placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-[#C89B3C] dark:focus:border-[#D4AF37] focus:ring-2 focus:ring-[#C89B3C]/25 transition';

const LABEL_CLASS = 'block text-xs font-semibold text-[#1E3558] dark:text-[#C8D6EA] mb-1.5';

const createSaltedCredentials = async (password: string): Promise<{ salt: string; h: string }> => {
  const salt = `${uid()}${uid()}`;
  const h = await hashPassword(password, salt);
  return { salt, h };
};

const verifySaltedCredentials = async (
  password: string,
  salt: string,
  expectedHash: string,
): Promise<boolean> => {
  const computed = await hashPassword(password, salt);
  return computed === expectedHash;
};

export const LoginScreen: React.FC<LoginScreenProps> = ({
  users,
  team,
  clients = [],
  portalRequests = [],
  officeName,
  brand,
  themeMode = 'light',
  onCycleTheme,
  onCreateFirstAdmin,
  onLoginSuccess,
  onRecordFailedLogin,
  onResetFailedLogin,
  onCompletePasswordReset,
  onRequestPasswordRevocation,
  onRegisterNewUserRequest,
  onImportInitialSnapshot,
}) => {
  const isSetup = users.length === 0;
  const externalCompanies = useMemo(
    () => clients.filter((c) => isExternalClientCompany(c) && c.st !== 'inativo'),
    [clients],
  );

  // Navigation mode
  const [mode, setMode] = useState<AuthScreenMode>('login');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Login / Initial Setup state
  const [setupNome, setSetupNome] = useState('');
  const [setupCpf, setSetupCpf] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupTelefone, setSetupTelefone] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Self-registration state (Cadastrar tab)
  const [regNome, setRegNome] = useState('');
  const [regCpf, setRegCpf] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regTelefone, setRegTelefone] = useState('');
  const [regCargo, setRegCargo] = useState('');
  const [regCompanyId, setRegCompanyId] = useState<string>(
    externalCompanies[0]?.id || '__other__',
  );
  const [regCompanyName, setRegCompanyName] = useState('');
  const [regCompanyCnpj, setRegCompanyCnpj] = useState('');
  const [regRole, setRegRole] = useState<Exclude<UserRole, 'auditor'>>('basico');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regSuccess, setRegSuccess] = useState<{
    protocol: string;
    username: string;
    cpf: string;
    companyName: string;
  } | null>(null);

  // Import snapshot state (initial setup)
  const [importingSnapshot, setImportingSnapshot] = useState(false);
  const snapshotInputRef = useRef<HTMLInputElement | null>(null);

  // Password recovery state
  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>('identify');
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryChannel, setRecoveryChannel] = useState<PasswordRecoveryChannel>('email');
  const [recoveryTypedContact, setRecoveryTypedContact] = useState('');
  const [recoveryChallengeId, setRecoveryChallengeId] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [recoveryDeliveryNote, setRecoveryDeliveryNote] = useState('');
  const [recoveryDispatchUnavailable, setRecoveryDispatchUnavailable] = useState(false);

  // Auditor Master revocation request state
  const [revocationIdentifier, setRevocationIdentifier] = useState('');
  const [revocationMotivo, setRevocationMotivo] = useState('');
  const [revocationContact, setRevocationContact] = useState('');
  const [revocationResult, setRevocationResult] = useState<{
    protocol: string;
    reusedExisting?: boolean;
  } | null>(null);

  // Forced password change state (after Master revocation)
  const [forcedUser, setForcedUser] = useState<LocalUser | null>(null);
  const [forcedNewPassword, setForcedNewPassword] = useState('');
  const [forcedConfirmPassword, setForcedConfirmPassword] = useState('');

  // Two-factor authentication (2FA) challenge state
  const [twoFactorUser, setTwoFactorUser] = useState<LocalUser | null>(null);
  const [twoFactorChallengeId, setTwoFactorChallengeId] = useState('');
  const [twoFactorChannel, setTwoFactorChannel] = useState<PasswordRecoveryChannel>('email');
  const [twoFactorDestination, setTwoFactorDestination] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');

  const loginDetection = useMemo(
    () => detectLoginIdentifier(loginIdentifier),
    [loginIdentifier],
  );

  const recoveryProfile = useMemo(
    () => resolveUserRecoveryProfile(users, team, recoveryIdentifier),
    [users, team, recoveryIdentifier],
  );

  const regCpfDigits = regCpf.replace(/\D/g, '');
  const regCpfStatus = useMemo(() => {
    if (!regCpfDigits) return 'empty' as const;
    if (regCpfDigits.length < 11) return 'incomplete' as const;
    return validateCpf(regCpfDigits) ? ('valid' as const) : ('invalid' as const);
  }, [regCpfDigits]);

  const setupCpfDigits = setupCpf.replace(/\D/g, '');
  const setupCpfStatus = useMemo(() => {
    if (!setupCpfDigits) return 'empty' as const;
    if (setupCpfDigits.length < 11) return 'incomplete' as const;
    return validateCpf(setupCpfDigits) ? ('valid' as const) : ('invalid' as const);
  }, [setupCpfDigits]);

  const clearFeedback = () => {
    setError('');
    setInfoMsg('');
  };

  const switchMode = (nextMode: AuthScreenMode, prefillIdentifier?: string) => {
    clearFeedback();
    setMode(nextMode);
    if (nextMode === 'recover') {
      setRecoveryStep('identify');
      setRecoveryTypedContact('');
      setRecoveryChallengeId('');
      setRecoveryCode('');
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setRecoveryDeliveryNote('');
      setRecoveryDispatchUnavailable(false);
      if (prefillIdentifier !== undefined) {
        setRecoveryIdentifier(prefillIdentifier);
      } else if (!recoveryIdentifier && loginIdentifier.trim()) {
        setRecoveryIdentifier(loginIdentifier.trim());
      }
    } else if (nextMode === 'request_revocation') {
      setRevocationResult(null);
      if (prefillIdentifier !== undefined) {
        setRevocationIdentifier(prefillIdentifier);
      } else if (!revocationIdentifier) {
        setRevocationIdentifier(recoveryIdentifier || loginIdentifier);
      }
    } else if (nextMode === 'register') {
      setRegSuccess(null);
      if (!regCompanyId && externalCompanies[0]?.id) {
        setRegCompanyId(externalCompanies[0].id);
      }
    } else if (nextMode === 'login') {
      setForcedUser(null);
    }
  };

  const handleImportInitialSnapshotFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportInitialSnapshot) return;
    clearFeedback();
    setImportingSnapshot(true);
    try {
      const rawText = await file.text();
      const result = await onImportInitialSnapshot(file.name, rawText);
      if (!result.ok) {
        setError(result.message);
      } else {
        setInfoMsg(result.message);
      }
    } catch {
      setError('Não foi possível ler o arquivo selecionado.');
    } finally {
      setImportingSnapshot(false);
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const validation = validateFirstMasterSetupInput({
      nome: setupNome,
      cpf: setupCpf,
      username: setupUsername,
      email: setupEmail,
      telefone: setupTelefone,
      password,
      confirmPassword,
    });

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    setLoading(true);
    try {
      const { salt, h } = await createSaltedCredentials(password);
      onCreateFirstAdmin({
        id: uid(),
        nome: validation.data.nome,
        docTipo: 'cpf',
        documento: validation.data.cpfFormatted,
        user: validation.data.username,
        email: validation.data.email,
        telefone: validation.data.telefoneFormatted || undefined,
        papel: 'auditor',
        empresaId: SELF_OFFICE_CLIENT_ID,
        ativo: true,
        mustChangePassword: false,
        salt,
        h,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const cleanIdentifier = loginIdentifier.trim();
    if (!cleanIdentifier || !password) {
      setError('Informe seu nome de usuário ou CPF e a senha de acesso.');
      return;
    }

    setLoading(true);
    try {
      const found = findAuthUserByLoginOrCpf(users, team, cleanIdentifier);
      if (!found) {
        const pendingOrBlocked = findPendingOrBlockedExternalRequestByIdentifier(
          portalRequests,
          cleanIdentifier,
        );
        if (pendingOrBlocked) {
          if (pendingOrBlocked.status === 'pendente') {
            setError(
              `Seu cadastro${
                pendingOrBlocked.protocolo ? ` (${pendingOrBlocked.protocolo})` : ''
              } para "${pendingOrBlocked.empresa}" está aguardando liberação e vínculo pelo Auditor Master.`,
            );
          } else {
            setError(
              `O acesso solicitado para "${pendingOrBlocked.empresa}" está bloqueado. Procure o Auditor Master do escritório.`,
            );
          }
          return;
        }
        setError('Usuário, CPF ou senha incorretos.');
        return;
      }

      const linkedTeam = team.find(
        (m) => m.id === found.id || m.user.toLowerCase() === found.user.toLowerCase(),
      );
      if (found.ativo === false || linkedTeam?.ativo === false) {
        setError('Este usuário está desativado. Procure o Auditor Master do escritório.');
        return;
      }

      // Enforce 5-attempt security lockout (unlock exclusively by Auditor Master)
      if (isUserLockedByFailedAttempts(found, linkedTeam)) {
        setError(
          `Acesso bloqueado após ${MAX_FAILED_LOGIN_ATTEMPTS} tentativas incorretas. Solicite o desbloqueio ao Administrador Master.`,
        );
        return;
      }

      const ok = await verifySaltedCredentials(password, found.salt, found.h);
      if (!ok) {
        const lockResult = onRecordFailedLogin?.(found.id);
        if (lockResult?.lockedNow) {
          setError(
            `Acesso bloqueado após ${MAX_FAILED_LOGIN_ATTEMPTS} tentativas incorretas. Solicite o desbloqueio ao Administrador Master.`,
          );
        } else if (lockResult && lockResult.remainingAttempts > 0) {
          setError(
            `Senha incorreta. Restam ${lockResult.remainingAttempts} tentativa(s) antes do bloqueio automático.`,
          );
        } else {
          setError('Usuário, CPF ou senha incorretos.');
        }
        return;
      }

      onResetFailedLogin?.(found.id);

      if (found.mustChangePassword) {
        setForcedUser(found);
        setForcedNewPassword('');
        setForcedConfirmPassword('');
        setPassword('');
        setMode('force_change_password');
        setInfoMsg(
          'Sua senha foi revogada pelo Auditor Master. Defina uma nova senha pessoal para continuar.',
        );
        return;
      }

      // Optional Two-Factor Authentication (2FA) when enabled on the user
      const twoFactorCfg = resolveTwoFactorChallengeConfig(found, linkedTeam);
      if (twoFactorCfg && twoFactorCfg.enabled && twoFactorCfg.destination) {
        try {
          const response = await fetch('/api/auth/recovery/dispatch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: found.id,
              userName: linkedTeam?.nome || found.nome,
              channel: twoFactorCfg.channel,
              destination: twoFactorCfg.destination,
              officeName: officeName || 'APEX Inteligência Empresarial',
            }),
          });
          const data = (await response.json().catch(() => ({}))) as {
            ok?: boolean;
            challengeId?: string;
            maskedDestination?: string;
            error?: string;
          };
          if (!response.ok || !data.ok || !data.challengeId) {
            setError(
              data.error ||
                'Não foi possível enviar o código de verificação em 2 etapas. Tente novamente ou contate o Administrador Master.',
            );
            return;
          }
          setTwoFactorUser(found);
          setTwoFactorChallengeId(data.challengeId);
          setTwoFactorChannel(twoFactorCfg.channel);
          setTwoFactorDestination(data.maskedDestination || twoFactorCfg.maskedDestination);
          setTwoFactorCode('');
          setPassword('');
          setMode('two_factor');
          setInfoMsg(
            `Código de verificação em 2 etapas enviado para ${data.maskedDestination || twoFactorCfg.maskedDestination}.`,
          );
          return;
        } catch {
          setError('Falha ao iniciar a verificação em 2 etapas. Tente novamente.');
          return;
        }
      }

      onLoginSuccess(found);
    } finally {
      setLoading(false);
    }
  };

  const handleTwoFactorVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!twoFactorUser || !twoFactorChallengeId) {
      switchMode('login');
      return;
    }
    const cleanCode = twoFactorCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Informe o código de 6 dígitos enviado para concluir a verificação em 2 etapas.');
      return;
    }
    setLoading(true);
    try {
      const response = await fetch('/api/auth/recovery/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: twoFactorChallengeId,
          userId: twoFactorUser.id,
          code: cleanCode,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) {
        setError(data.error || 'Código 2FA inválido ou expirado.');
        return;
      }
      const verifiedUser = twoFactorUser;
      setTwoFactorUser(null);
      setTwoFactorChallengeId('');
      setTwoFactorCode('');
      onLoginSuccess(verifiedUser);
    } catch {
      setError('Não foi possível validar o código 2FA. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const useManualCompany = regCompanyId === '__other__' || externalCompanies.length === 0;
    const validation = validateSelfRegistrationInput({
      nome: regNome,
      cpf: regCpf,
      email: regEmail,
      telefone: regTelefone,
      cargo: regCargo,
      username: regUsername,
      password: regPassword,
      confirmPassword: regConfirmPassword,
      empresaId: useManualCompany ? undefined : regCompanyId,
      empresaNome: useManualCompany ? regCompanyName : undefined,
      empresaCnpj: useManualCompany ? regCompanyCnpj : undefined,
      papelSugerido: regRole,
      authUsers: users,
      team,
      portalRequests,
      clients,
    });

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    if (!onRegisterNewUserRequest) {
      setError('O cadastro de novos usuários está temporariamente indisponível.');
      return;
    }

    setLoading(true);
    try {
      const { salt, h } = await createSaltedCredentials(regPassword);
      const protocol = generateExternalUserRequestProtocol(portalRequests);
      const newRequest: PortalRequest = {
        id: uid(),
        protocolo: protocol,
        tipoSolicitacao: 'usuario_externo',
        nome: validation.data.nome,
        doc: validation.data.cpfFormatted,
        loginDesejado: validation.data.username,
        cargo: validation.data.cargo,
        email: validation.data.email,
        tel: validation.data.telefoneFormatted,
        empresa: validation.data.empresaNome,
        empresaDoc: validation.data.empresaDoc || undefined,
        cli: validation.data.empresaId,
        empresaOrigemLinkId: validation.data.empresaId,
        papelSugerido: validation.data.papelSugerido,
        allowedModulesSugeridos:
          DEFAULT_MODULES_BY_ROLE[validation.data.papelSugerido] ||
          DEFAULT_MODULES_BY_ROLE.basico,
        passwordSalt: salt,
        passwordHash: h,
        status: 'pendente',
        criado: todayIso(),
        perm: { ...DEFAULT_PERMISSIONS },
      };

      const outcome = onRegisterNewUserRequest(newRequest);
      if (!outcome.ok) {
        setError(outcome.error);
        return;
      }

      setRegSuccess({
        protocol: outcome.protocol,
        username: validation.data.username,
        cpf: validation.data.cpfFormatted,
        companyName: validation.data.empresaNome,
      });
      setRegPassword('');
      setRegConfirmPassword('');
    } finally {
      setLoading(false);
    }
  };

  const handleForcedPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!forcedUser) return;
    if (forcedNewPassword.length < 6) {
      setError('A nova senha deve conter no mínimo 6 caracteres.');
      return;
    }
    if (forcedNewPassword !== forcedConfirmPassword) {
      setError('A confirmação da nova senha não confere.');
      return;
    }
    setLoading(true);
    try {
      const creds = await createSaltedCredentials(forcedNewPassword);
      const updatedUser: LocalUser = {
        ...forcedUser,
        salt: creds.salt,
        h: creds.h,
        mustChangePassword: false,
      };
      onCompletePasswordReset(forcedUser.id, creds, { source: 'forced_change' });
      setForcedUser(null);
      onLoginSuccess(updatedUser);
    } finally {
      setLoading(false);
    }
  };

  const handleRecoveryIdentify = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setRecoveryDispatchUnavailable(false);

    if (!recoveryIdentifier.trim()) {
      setError('Informe seu nome de usuário ou CPF cadastrado.');
      return;
    }

    const profile = resolveUserRecoveryProfile(users, team, recoveryIdentifier);
    if (!profile) {
      setError('Não encontramos nenhum usuário cadastrado com este nome de usuário ou CPF.');
      return;
    }

    if (profile.authUser.ativo === false || profile.teamMember?.ativo === false) {
      setError('Este usuário está desativado. Procure o Auditor Master do escritório.');
      return;
    }

    if (profile.availableChannels.length === 0) {
      setError(
        'Este cadastro não possui e-mail ou celular cadastrado para recuperação automática. Solicite a revogação ao Auditor Master.',
      );
      return;
    }

    // Prioritize registered e-mail as primary recovery channel
    setRecoveryChannel(
      profile.availableChannels.includes('email') ? 'email' : profile.availableChannels[0],
    );
    setRecoveryTypedContact('');
    setRecoveryStep('channel');
  };

  const handleRecoverySendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setRecoveryDispatchUnavailable(false);

    if (!recoveryProfile) {
      setRecoveryStep('identify');
      return;
    }

    if (!matchesRegisteredRecoveryChannel(recoveryProfile, recoveryChannel, recoveryTypedContact)) {
      setError(
        recoveryChannel === 'email'
          ? 'O e-mail informado não corresponde ao e-mail cadastrado nesta conta.'
          : 'O celular informado não corresponde ao número cadastrado nesta conta.',
      );
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/recovery/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: recoveryProfile.authUser.id,
          userName: recoveryProfile.teamMember?.nome || recoveryProfile.authUser.nome,
          channel: recoveryChannel,
          destination:
            recoveryChannel === 'email' ? recoveryProfile.email : recoveryProfile.phone,
          officeName: officeName || 'APEX Inteligência Empresarial',
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        challengeId?: string;
        maskedDestination?: string;
        message?: string;
        error?: string;
        requiresMasterRevocation?: boolean;
      };

      if (!response.ok || !data.ok || !data.challengeId) {
        if (data.requiresMasterRevocation) {
          setRecoveryDispatchUnavailable(true);
        }
        setError(
          data.error ||
            'Não foi possível enviar o código pelo canal selecionado. Solicite a revogação de senha ao Auditor Master.',
        );
        return;
      }

      setRecoveryChallengeId(data.challengeId);
      setRecoveryDeliveryNote(
        data.message ||
          `Código enviado para ${
            data.maskedDestination ||
            (recoveryChannel === 'email'
              ? recoveryProfile.maskedEmail
              : recoveryProfile.maskedPhone)
          }.`,
      );
      setRecoveryCode('');
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setRecoveryStep('verify');
    } catch {
      setRecoveryDispatchUnavailable(true);
      setError(
        'Não foi possível conectar ao serviço de envio de código. Caso necessário, solicite a revogação de senha ao Auditor Master.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRecoveryVerifyAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (!recoveryProfile || !recoveryChallengeId) {
      setRecoveryStep('identify');
      return;
    }

    const cleanCode = recoveryCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Informe o código de 6 dígitos enviado para o seu canal cadastrado.');
      return;
    }
    if (recoveryNewPassword.length < 6) {
      setError('A nova senha deve conter no mínimo 6 caracteres.');
      return;
    }
    if (recoveryNewPassword !== recoveryConfirmPassword) {
      setError('A confirmação da nova senha não confere.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/recovery/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: recoveryChallengeId,
          userId: recoveryProfile.authUser.id,
          code: cleanCode,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };

      if (!response.ok || !data.ok) {
        setError(data.error || 'Código inválido ou expirado.');
        return;
      }

      const creds = await createSaltedCredentials(recoveryNewPassword);
      onCompletePasswordReset(recoveryProfile.authUser.id, creds, {
        source: 'recovery_channel',
        channel: recoveryChannel,
      });
      setLoginIdentifier(recoveryProfile.authUser.user);
      setPassword('');
      setRecoveryStep('done');
    } catch {
      setError('Falha ao validar o código de recuperação. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const handleRevocationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const outcome = onRequestPasswordRevocation({
      identifier: revocationIdentifier,
      motivo: revocationMotivo,
      contatoRetorno: revocationContact,
      canalTentado: recoveryProfile ? recoveryChannel : 'nenhum',
    });
    if (!outcome.ok) {
      setError(outcome.error || 'Não foi possível registrar a solicitação.');
      return;
    }
    setRevocationResult({
      protocol: outcome.request?.protocolo || outcome.protocol || 'REV',
      reusedExisting: outcome.reusedExisting,
    });
  };

  const activeHeading = useMemo(() => {
    if (isSetup) {
      return {
        title: 'Configurar Auditor Master',
        subtitle:
          'Crie a conta principal do escritório com nome de usuário e CPF válido.',
      };
    }
    if (mode === 'force_change_password') {
      return {
        title: 'Definir nova senha',
        subtitle: 'Sua senha foi revogada pelo Auditor Master. Cadastre uma nova senha pessoal.',
      };
    }
    if (mode === 'register') {
      return {
        title: 'Cadastrar novo acesso',
        subtitle:
          'Preencha seus dados com CPF válido e nome de usuário único para liberação.',
      };
    }
    if (mode === 'recover') {
      return {
        title: 'Recuperar senha',
        subtitle:
          'Valide sua identidade por nome de usuário ou CPF para redefinir por e-mail cadastrado.',
      };
    }
    if (mode === 'request_revocation') {
      return {
        title: 'Solicitar revogação ao Master',
        subtitle:
          'Somente o Auditor Master pode revogar senhas quando não for possível recuperar por e-mail.',
      };
    }
    if (mode === 'two_factor') {
      return {
        title: 'Verificação em 2 etapas',
        subtitle: 'Confirme o código de segurança enviado ao seu canal cadastrado.',
      };
    }
    return {
      title: 'Entrar no sistema',
      subtitle: 'Acesse com seu nome de usuário ou CPF e senha individual.',
    };
  }, [isSetup, mode]);

  const showPrimaryTabs =
    !isSetup && mode !== 'force_change_password' && mode !== 'two_factor';
  const activeTabKey: 'login' | 'register' | 'recover' =
    mode === 'register'
      ? 'register'
      : mode === 'recover' || mode === 'request_revocation'
        ? 'recover'
        : 'login';

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#071122] text-[#0B1F3A] dark:text-[#F1F5FB] flex flex-col justify-center">
      <div className="w-full max-w-6xl mx-auto px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
          {/* Left Executive Institutional Panel (Navy, Gold & White) */}
          <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between rounded-2xl bg-[#0B1F3A] text-white border border-[#C89B3C]/30 p-8 xl:p-9 shadow-[0_24px_54px_-28px_rgba(11,31,58,0.65)]">
            <div className="space-y-6">
              <div className="flex items-center gap-3.5">
                <div className="rounded-xl bg-white/10 border border-[#C89B3C]/40 p-1.5 shrink-0">
                  <BrandLogo brand={brand} className="h-11 w-11" showText={false} />
                </div>
                <div className="min-w-0">
                  <div
                    data-testid="login-institutional-brand"
                    className="font-display text-lg font-extrabold tracking-tight text-white leading-tight"
                  >
                    APEX Inteligência Empresarial
                  </div>
                  <div
                    data-testid="login-institutional-subtitle"
                    className="text-xs font-semibold text-[#E5BD59] mt-0.5 leading-snug"
                  >
                    Plataforma de Gestão Contábil, Fiscal e Financeiro
                  </div>
                </div>
              </div>

              <div className="h-[2px] w-14 bg-[#C89B3C]" aria-hidden="true" />

              <div className="space-y-3">
                <h1
                  data-testid="login-institutional-tagline"
                  className="font-display text-3xl xl:text-[32px] font-extrabold tracking-tight text-white leading-[1.18]"
                >
                  Acesso seguro para escritório e clientes.
                </h1>
                <p className="text-sm text-[#C8D6EA] leading-relaxed">
                  Identifique-se com seu <strong className="text-white font-semibold">nome de usuário</strong> ou <strong className="text-white font-semibold">CPF</strong>. O ambiente financeiro, fiscal e contábil é carregado automaticamente conforme sua empresa e perfil.
                </p>
              </div>
            </div>

            <div className="border-t border-white/15 pt-6 space-y-4 mt-8">
              <div className="flex items-start gap-3">
                <UserCheck className="h-4 w-4 text-[#D4AF37] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-white">
                    Login por usuário ou CPF
                  </div>
                  <p className="text-xs text-[#B6C7DF] mt-0.5">
                    Detecção automática com ou sem pontuação, preservando todos os cadastros ativos.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <Building2 className="h-4 w-4 text-[#D4AF37] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-white">
                    Isolamento financeiro por empresa
                  </div>
                  <p className="text-xs text-[#B6C7DF] mt-0.5">
                    Contas a Pagar, Contas a Receber e Fluxo de Caixa individualizados com conciliação integrada.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <ShieldCheck className="h-4 w-4 text-[#D4AF37] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="text-xs font-bold text-white">
                    Proteção contra acessos indevidos
                  </div>
                  <p className="text-xs text-[#B6C7DF] mt-0.5">
                    Bloqueio após 5 tentativas incorretas com desbloqueio exclusivo pelo Administrador Master e suporte a 2FA.
                  </p>
                </div>
              </div>
            </div>
          </aside>

          {/* Right Auth Surface (Pure White Elevated Card with Navy/Gold Accents) */}
          <main className="lg:col-span-7 w-full max-w-xl mx-auto lg:max-w-none flex flex-col justify-center">
            <div className="rounded-2xl border border-[#D8E1EE] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] shadow-[0_20px_50px_-28px_rgba(11,31,58,0.28)] dark:shadow-black/45 overflow-hidden">
              <div
                className="h-[3px] w-full bg-gradient-to-r from-[#0B1F3A] via-[#C89B3C] to-[#0B1F3A]"
                aria-hidden="true"
              />

              {/* Mobile / Tablet Institutional Navy Header Strip */}
              <div className="lg:hidden bg-[#0B1F3A] text-white px-5 py-4 border-b border-[#C89B3C]/35">
                <div className="flex items-center gap-3">
                  <div className="rounded-lg bg-white/10 border border-[#C89B3C]/40 p-1 shrink-0">
                    <BrandLogo brand={brand} className="h-9 w-9" showText={false} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-extrabold tracking-tight text-white leading-tight">
                      APEX Inteligência Empresarial
                    </div>
                    <div className="text-[11px] font-semibold text-[#E5BD59] leading-snug">
                      Plataforma de Gestão Contábil, Fiscal e Financeiro
                    </div>
                    <div className="text-[11px] text-[#C8D6EA] mt-0.5">
                      Acesso seguro para escritório e clientes.
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-5 sm:p-8">
                {/* Form Heading & Theme Toggle */}
                <div className="flex items-center justify-between gap-3 mb-5 lg:mb-6">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A] dark:text-white leading-tight">
                      {activeHeading.title}
                    </h2>
                    <p className="text-xs sm:text-[13px] text-[#4A5E7A] dark:text-[#9DB2CE] mt-1">
                      {activeHeading.subtitle}
                    </p>
                  </div>

                  {onCycleTheme && (
                    <button
                      type="button"
                      onClick={onCycleTheme}
                      title={`Tema atual: ${
                        themeMode === 'dark' ? 'Escuro' : themeMode === 'light' ? 'Claro' : 'Automático'
                      }`}
                      aria-label="Alternar tema claro e escuro"
                      className="shrink-0 h-10 w-10 rounded-xl border border-[#D8E1EE] dark:border-[#243B60] bg-[#F7FAFE] dark:bg-[#0B172A] text-[#0B1F3A] dark:text-[#E5BD59] hover:border-[#C89B3C] flex items-center justify-center transition cursor-pointer"
                    >
                      {themeMode === 'dark' ? (
                        <Moon className="h-4 w-4 text-[#E5BD59]" />
                      ) : themeMode === 'light' ? (
                        <Sun className="h-4 w-4 text-[#C89B3C]" />
                      ) : (
                        <SunMoon className="h-4 w-4 text-[#0B1F3A] dark:text-[#E5BD59]" />
                      )}
                    </button>
                  )}
                </div>

                {/* 3-Option Segmented Navigation: ENTRAR | CADASTRAR | ESQUECI MINHA SENHA */}
                {showPrimaryTabs && (
                  <div
                    role="tablist"
                    aria-label="Opções de acesso ao sistema"
                    className="grid grid-cols-3 gap-1 rounded-xl bg-[#EEF3FA] dark:bg-[#091529] p-1 border border-[#D8E1EE] dark:border-[#1E3558] mb-6"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTabKey === 'login'}
                      data-testid="auth-tab-login"
                      onClick={() => switchMode('login')}
                      className={`min-h-[42px] rounded-lg px-2 py-2 text-xs sm:text-[13px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#C89B3C]/50 ${
                        activeTabKey === 'login'
                          ? 'bg-[#0B1F3A] dark:bg-[#C89B3C] text-white dark:text-[#0B1F3A] shadow-xs'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0B1F3A] dark:hover:text-white'
                      }`}
                    >
                      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Entrar</span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTabKey === 'register'}
                      data-testid="auth-tab-register"
                      onClick={() => switchMode('register')}
                      className={`min-h-[42px] rounded-lg px-2 py-2 text-xs sm:text-[13px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#C89B3C]/50 ${
                        activeTabKey === 'register'
                          ? 'bg-[#0B1F3A] dark:bg-[#C89B3C] text-white dark:text-[#0B1F3A] shadow-xs'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0B1F3A] dark:hover:text-white'
                      }`}
                    >
                      <UserPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Cadastrar</span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTabKey === 'recover'}
                      data-testid="auth-tab-recover"
                      onClick={() => switchMode('recover')}
                      className={`min-h-[42px] rounded-lg px-2 py-2 text-xs sm:text-[13px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#C89B3C]/50 ${
                        activeTabKey === 'recover'
                          ? 'bg-[#0B1F3A] dark:bg-[#C89B3C] text-white dark:text-[#0B1F3A] shadow-xs'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0B1F3A] dark:hover:text-white'
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="sm:hidden">Recuperar</span>
                      <span className="hidden sm:inline whitespace-nowrap">Esqueci a senha</span>
                    </button>
                  </div>
                )}

                {/* Global Feedback Banners */}
                {error && (
                  <div
                    role="alert"
                    data-testid="auth-error-banner"
                    className="mb-5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-3 text-xs sm:text-[13px] font-medium text-rose-800 dark:text-rose-200 flex items-start gap-2.5"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <span>{error}</span>
                  </div>
                )}

                {infoMsg && (
                  <div
                    role="status"
                    data-testid="auth-info-banner"
                    className="mb-5 rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50 dark:bg-teal-950/40 px-3.5 py-3 text-xs sm:text-[13px] font-medium text-teal-900 dark:text-teal-200 flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-teal-600 dark:text-teal-400" />
                    <span>{infoMsg}</span>
                  </div>
                )}

                {/* ==================== FIRST-TIME SETUP (AUDITOR MASTER) ==================== */}
                {isSetup && (
                  <form onSubmit={handleSetupSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="sm:col-span-2">
                        <label htmlFor="setup-nome" className={LABEL_CLASS}>
                          Nome completo do Auditor Master *
                        </label>
                        <input
                          id="setup-nome"
                          data-testid="setup-name-input"
                          type="text"
                          value={setupNome}
                          onChange={(e) => setSetupNome(e.target.value)}
                          placeholder="Ex.: Mário Silva"
                          className={INPUT_CLASS}
                          autoComplete="name"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="setup-cpf" className={LABEL_CLASS}>
                          CPF *
                        </label>
                        <input
                          id="setup-cpf"
                          data-testid="setup-cpf-input"
                          type="text"
                          inputMode="numeric"
                          value={setupCpf}
                          onChange={(e) => setSetupCpf(formatCpf(e.target.value))}
                          placeholder="000.000.000-00"
                          className={`${INPUT_CLASS} font-mono tabular-nums`}
                          maxLength={14}
                          required
                        />
                        {setupCpfStatus === 'valid' && (
                          <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-1">
                            CPF válido — poderá ser usado no login
                          </p>
                        )}
                        {setupCpfStatus === 'invalid' && (
                          <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1">
                            CPF inválido — verifique os dígitos
                          </p>
                        )}
                      </div>

                      <div>
                        <label htmlFor="setup-username" className={LABEL_CLASS}>
                          Nome de usuário *
                        </label>
                        <input
                          id="setup-username"
                          data-testid="setup-username-input"
                          type="text"
                          value={setupUsername}
                          onChange={(e) =>
                            setSetupUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))
                          }
                          placeholder="Ex.: mario"
                          className={INPUT_CLASS}
                          autoComplete="username"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="setup-email" className={LABEL_CLASS}>
                          E-mail para recuperação *
                        </label>
                        <input
                          id="setup-email"
                          data-testid="setup-email-input"
                          type="email"
                          value={setupEmail}
                          onChange={(e) => setSetupEmail(e.target.value)}
                          placeholder="contato@empresa.com.br"
                          className={INPUT_CLASS}
                          autoComplete="email"
                          required
                        />
                      </div>

                      <div>
                        <label htmlFor="setup-phone" className={LABEL_CLASS}>
                          Celular / WhatsApp (opcional)
                        </label>
                        <input
                          id="setup-phone"
                          data-testid="setup-phone-input"
                          type="tel"
                          value={setupTelefone}
                          onChange={(e) => setSetupTelefone(formatBrPhoneInput(e.target.value))}
                          placeholder="(11) 99999-0000"
                          className={`${INPUT_CLASS} font-mono tabular-nums`}
                          autoComplete="tel"
                        />
                      </div>

                      <div>
                        <label htmlFor="setup-password" className={LABEL_CLASS}>
                          Senha de acesso *
                        </label>
                        <div className="relative">
                          <input
                            id="setup-password"
                            data-testid="setup-password-input"
                            type={showPassword ? 'text' : 'password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Mínimo 6 caracteres"
                            className={`${INPUT_CLASS} pr-10`}
                            autoComplete="new-password"
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label htmlFor="setup-confirm" className={LABEL_CLASS}>
                          Confirmar senha *
                        </label>
                        <input
                          id="setup-confirm"
                          data-testid="setup-confirm-password-input"
                          type={showPassword ? 'text' : 'password'}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Repita a senha"
                          className={INPUT_CLASS}
                          autoComplete="new-password"
                          required
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      data-testid="setup-submit-btn"
                      className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold shadow-sm transition disabled:opacity-60 cursor-pointer"
                    >
                      {loading ? 'Configurando acesso...' : 'Criar Auditor Master e entrar'}
                    </button>

                    {onImportInitialSnapshot && (
                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          Já possui backup completo do escritório (.json)?
                        </div>
                        <button
                          type="button"
                          disabled={importingSnapshot}
                          onClick={() => snapshotInputRef.current?.click()}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          <Upload className="h-3.5 w-3.5" />
                          {importingSnapshot ? 'Importando...' : 'Importar base (.json)'}
                        </button>
                        <input
                          ref={snapshotInputRef}
                          type="file"
                          accept=".json,application/json"
                          className="hidden"
                          onChange={handleImportInitialSnapshotFile}
                        />
                      </div>
                    )}
                  </form>
                )}

                {/* ==================== TAB 1: ENTRAR (USERNAME OR CPF) ==================== */}
                {!isSetup && mode === 'login' && (
                  <form onSubmit={handleLoginSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="login-identifier" className={LABEL_CLASS}>
                        Nome de usuário ou CPF
                      </label>
                      <input
                        id="login-identifier"
                        data-testid="login-identifier-input"
                        type="text"
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="Ex.: mario ou 000.000.000-00"
                        className={INPUT_CLASS}
                        autoComplete="username"
                        autoFocus
                        required
                      />
                      {loginDetection.kind !== 'empty' && (
                        <p
                          data-testid="login-identifier-hint"
                          className={`text-[11px] font-medium mt-1.5 ${
                            loginDetection.kind === 'cpf'
                              ? 'text-teal-700 dark:text-teal-400 font-mono tabular-nums'
                              : loginDetection.kind === 'cpf_incomplete'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {loginDetection.hint}
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="login-password"
                          className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                        >
                          Senha
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('recover', loginIdentifier)}
                          className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Esqueci minha senha
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          id="login-password"
                          data-testid="login-password-input"
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Digite sua senha"
                          className={`${INPUT_CLASS} pr-10`}
                          autoComplete="current-password"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      data-testid="login-submit-btn"
                      className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold shadow-sm transition disabled:opacity-60 cursor-pointer"
                    >
                      {loading ? 'Validando credenciais...' : 'Entrar no sistema'}
                    </button>

                    <div className="pt-4 border-t border-[#E3EAF4] dark:border-[#1E3558] flex flex-wrap items-center justify-between gap-2 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                      <span>Ainda não possui acesso?</span>
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="font-bold text-[#0B1F3A] dark:text-[#E5BD59] hover:underline cursor-pointer"
                      >
                        Criar cadastro de usuário
                      </button>
                    </div>
                  </form>
                )}

                {/* ==================== TAB 2: CADASTRAR ==================== */}
                {!isSetup && mode === 'register' && (
                  <>
                    {regSuccess ? (
                      <div data-testid="register-success-panel" className="space-y-4">
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/35 p-4 space-y-2.5">
                          <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                            <CheckCircle2 className="h-5 w-5 shrink-0" />
                            <span>Cadastro enviado para aprovação</span>
                          </div>
                          <p className="text-xs text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
                            Seu protocolo é{' '}
                            <strong className="font-mono tabular-nums">{regSuccess.protocol}</strong>. O{' '}
                            <strong>Auditor Master</strong> validará seu vínculo com{' '}
                            <strong>{regSuccess.companyName}</strong> e liberará as permissões do seu perfil.
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-emerald-200/80 dark:border-emerald-800/60 text-xs">
                            <div>
                              <span className="text-emerald-800/70 dark:text-emerald-300/70 block">
                                Nome de usuário
                              </span>
                              <strong className="text-emerald-950 dark:text-emerald-100">
                                {regSuccess.username}
                              </strong>
                            </div>
                            <div>
                              <span className="text-emerald-800/70 dark:text-emerald-300/70 block">
                                CPF vinculado
                              </span>
                              <strong className="font-mono tabular-nums text-emerald-950 dark:text-emerald-100">
                                {regSuccess.cpf}
                              </strong>
                            </div>
                          </div>
                          <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/85 pt-1">
                            Assim que liberado, você poderá entrar utilizando seu nome de usuário ou CPF e a senha cadastrada.
                          </p>
                        </div>

                        <button
                          type="button"
                          data-testid="register-back-to-login-btn"
                          onClick={() => {
                            setLoginIdentifier(regSuccess.username);
                            switchMode('login');
                          }}
                          className="w-full min-h-[46px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white py-2.5 px-4 text-sm font-bold transition cursor-pointer"
                        >
                          Voltar para Entrar
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleRegisterSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div className="sm:col-span-2">
                            <label htmlFor="reg-nome" className={LABEL_CLASS}>
                              Nome completo *
                            </label>
                            <input
                              id="reg-nome"
                              data-testid="register-name-input"
                              type="text"
                              value={regNome}
                              onChange={(e) => setRegNome(e.target.value)}
                              placeholder="Ex.: Juliana Souza"
                              className={INPUT_CLASS}
                              autoComplete="name"
                              required
                            />
                          </div>

                          <div>
                            <label htmlFor="reg-cpf" className={LABEL_CLASS}>
                              CPF *
                            </label>
                            <input
                              id="reg-cpf"
                              data-testid="register-cpf-input"
                              type="text"
                              inputMode="numeric"
                              value={regCpf}
                              onChange={(e) => setRegCpf(formatCpf(e.target.value))}
                              placeholder="000.000.000-00"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                              maxLength={14}
                              required
                            />
                            {regCpfStatus === 'valid' && (
                              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mt-1">
                                CPF válido
                              </p>
                            )}
                            {regCpfStatus === 'invalid' && (
                              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400 mt-1">
                                CPF inválido
                              </p>
                            )}
                          </div>

                          <div>
                            <label htmlFor="reg-username" className={LABEL_CLASS}>
                              Nome de usuário desejado *
                            </label>
                            <input
                              id="reg-username"
                              data-testid="register-username-input"
                              type="text"
                              value={regUsername}
                              onChange={(e) =>
                                setRegUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))
                              }
                              placeholder="Ex.: juliana.souza"
                              className={INPUT_CLASS}
                              autoComplete="username"
                              required
                            />
                          </div>

                          <div>
                            <label htmlFor="reg-email" className={LABEL_CLASS}>
                              E-mail *
                            </label>
                            <input
                              id="reg-email"
                              data-testid="register-email-input"
                              type="email"
                              value={regEmail}
                              onChange={(e) => setRegEmail(e.target.value)}
                              placeholder="usuario@empresa.com.br"
                              className={INPUT_CLASS}
                              autoComplete="email"
                              required
                            />
                          </div>

                          <div>
                            <label htmlFor="reg-phone" className={LABEL_CLASS}>
                              Celular / WhatsApp
                            </label>
                            <input
                              id="reg-phone"
                              data-testid="register-phone-input"
                              type="tel"
                              value={regTelefone}
                              onChange={(e) => setRegTelefone(formatBrPhoneInput(e.target.value))}
                              placeholder="(11) 99999-0000"
                              className={`${INPUT_CLASS} font-mono tabular-nums`}
                              autoComplete="tel"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label htmlFor="reg-company" className={LABEL_CLASS}>
                              Empresa vinculada *
                            </label>
                            {externalCompanies.length > 0 ? (
                              <select
                                id="reg-company"
                                data-testid="register-company-select"
                                value={regCompanyId}
                                onChange={(e) => setRegCompanyId(e.target.value)}
                                className={INPUT_CLASS}
                              >
                                {externalCompanies.map((company) => (
                                  <option key={company.id} value={company.id}>
                                    {company.nome}
                                    {company.doc ? ` — ${company.doc}` : ''}
                                  </option>
                                ))}
                                <option value="__other__">
                                  Outra empresa (informar nome e CNPJ)
                                </option>
                              </select>
                            ) : (
                              <input
                                id="reg-company"
                                data-testid="register-company-name-input"
                                type="text"
                                value={regCompanyName}
                                onChange={(e) => setRegCompanyName(e.target.value)}
                                placeholder="Razão social ou nome da empresa"
                                className={INPUT_CLASS}
                                required
                              />
                            )}
                          </div>

                          {externalCompanies.length > 0 && regCompanyId === '__other__' && (
                            <>
                              <div>
                                <label htmlFor="reg-company-name" className={LABEL_CLASS}>
                                  Nome da empresa *
                                </label>
                                <input
                                  id="reg-company-name"
                                  data-testid="register-company-name-input"
                                  type="text"
                                  value={regCompanyName}
                                  onChange={(e) => setRegCompanyName(e.target.value)}
                                  placeholder="Razão social da empresa"
                                  className={INPUT_CLASS}
                                  required
                                />
                              </div>
                              <div>
                                <label htmlFor="reg-company-cnpj" className={LABEL_CLASS}>
                                  CNPJ da empresa (opcional)
                                </label>
                                <input
                                  id="reg-company-cnpj"
                                  data-testid="register-company-cnpj-input"
                                  type="text"
                                  inputMode="numeric"
                                  value={regCompanyCnpj}
                                  onChange={(e) => setRegCompanyCnpj(formatCnpj(e.target.value))}
                                  placeholder="00.000.000/0000-00"
                                  className={`${INPUT_CLASS} font-mono tabular-nums`}
                                  maxLength={18}
                                />
                              </div>
                            </>
                          )}

                          <div>
                            <label htmlFor="reg-cargo" className={LABEL_CLASS}>
                              Cargo / Função
                            </label>
                            <input
                              id="reg-cargo"
                              data-testid="register-role-title-input"
                              type="text"
                              value={regCargo}
                              onChange={(e) => setRegCargo(e.target.value)}
                              placeholder="Ex.: Financeiro, Sócio, RH"
                              className={INPUT_CLASS}
                            />
                          </div>

                          <div>
                            <label htmlFor="reg-role" className={LABEL_CLASS}>
                              Perfil solicitado *
                            </label>
                            <select
                              id="reg-role"
                              data-testid="register-profile-select"
                              value={regRole}
                              onChange={(e) =>
                                setRegRole(e.target.value as Exclude<UserRole, 'auditor'>)
                              }
                              className={INPUT_CLASS}
                            >
                              {EXTERNAL_USER_ALLOWED_ROLES.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label htmlFor="reg-password" className={LABEL_CLASS}>
                              Senha pessoal *
                            </label>
                            <div className="relative">
                              <input
                                id="reg-password"
                                data-testid="register-password-input"
                                type={showRegPassword ? 'text' : 'password'}
                                value={regPassword}
                                onChange={(e) => setRegPassword(e.target.value)}
                                placeholder="Mínimo 6 caracteres"
                                className={`${INPUT_CLASS} pr-10`}
                                autoComplete="new-password"
                                required
                              />
                              <button
                                type="button"
                                onClick={() => setShowRegPassword((prev) => !prev)}
                                aria-label={showRegPassword ? 'Ocultar senha' : 'Mostrar senha'}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              >
                                {showRegPassword ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div>
                            <label htmlFor="reg-confirm-password" className={LABEL_CLASS}>
                              Confirmar senha *
                            </label>
                            <input
                              id="reg-confirm-password"
                              data-testid="register-confirm-password-input"
                              type={showRegPassword ? 'text' : 'password'}
                              value={regConfirmPassword}
                              onChange={(e) => setRegConfirmPassword(e.target.value)}
                              placeholder="Repita sua senha"
                              className={INPUT_CLASS}
                              autoComplete="new-password"
                              required
                            />
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          Por segurança, novos cadastros passam pela aprovação e vinculação empresarial do Auditor Master antes da liberação de acesso.
                        </p>

                        <button
                          type="submit"
                          disabled={loading}
                          data-testid="register-submit-btn"
                          className="w-full min-h-[46px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white py-2.5 px-4 text-sm font-bold shadow-sm transition disabled:opacity-60 cursor-pointer"
                        >
                          {loading ? 'Enviando cadastro...' : 'Enviar cadastro para liberação'}
                        </button>
                      </form>
                    )}
                  </>
                )}

                {/* ==================== TAB 3: ESQUECI MINHA SENHA ==================== */}
                {!isSetup && mode === 'recover' && (
                  <div className="space-y-4">
                    {recoveryStep === 'identify' && (
                      <form onSubmit={handleRecoveryIdentify} className="space-y-4">
                        <div>
                          <label htmlFor="recover-identifier" className={LABEL_CLASS}>
                            Nome de usuário ou CPF cadastrado
                          </label>
                          <input
                            id="recover-identifier"
                            data-testid="recover-identifier-input"
                            type="text"
                            value={recoveryIdentifier}
                            onChange={(e) => setRecoveryIdentifier(e.target.value)}
                            placeholder="Ex.: mario ou 000.000.000-00"
                            className={INPUT_CLASS}
                            autoFocus
                            required
                          />
                        </div>

                        <button
                          type="submit"
                          data-testid="recover-continue-btn"
                          className="w-full min-h-[46px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white py-2.5 px-4 text-sm font-bold transition cursor-pointer"
                        >
                          Localizar cadastro
                        </button>

                        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500 dark:text-slate-400">
                            Sem acesso ao e-mail ou celular?
                          </span>
                          <button
                            type="button"
                            onClick={() => switchMode('request_revocation', recoveryIdentifier)}
                            className="font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                          >
                            Solicitar ao Auditor Master
                          </button>
                        </div>
                      </form>
                    )}

                    {recoveryStep === 'channel' && recoveryProfile && (
                      <form onSubmit={handleRecoverySendCode} className="space-y-4">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3.5 py-3 text-xs">
                          <div className="text-slate-500 dark:text-slate-400">Conta localizada</div>
                          <div className="font-bold text-slate-900 dark:text-white mt-0.5">
                            {recoveryProfile.teamMember?.nome || recoveryProfile.authUser.nome}{' '}
                            <span className="font-mono font-normal text-slate-500 dark:text-slate-400">
                              (@{recoveryProfile.authUser.user})
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <span className={LABEL_CLASS}>
                            Escolha o canal de verificação (preferencialmente e-mail)
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {recoveryProfile.availableChannels.includes('email') && (
                              <button
                                type="button"
                                data-testid="recover-channel-email"
                                onClick={() => {
                                  setRecoveryChannel('email');
                                  setRecoveryTypedContact('');
                                  clearFeedback();
                                }}
                                className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                                  recoveryChannel === 'email'
                                    ? 'border-teal-600 dark:border-teal-400 bg-teal-50/70 dark:bg-teal-950/40'
                                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                                }`}
                              >
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                                  <Mail className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                                  <span>E-mail cadastrado</span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-1 truncate">
                                  {recoveryProfile.maskedEmail}
                                </div>
                              </button>
                            )}

                            {recoveryProfile.availableChannels.includes('phone') && (
                              <button
                                type="button"
                                data-testid="recover-channel-phone"
                                onClick={() => {
                                  setRecoveryChannel('phone');
                                  setRecoveryTypedContact('');
                                  clearFeedback();
                                }}
                                className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                                  recoveryChannel === 'phone'
                                    ? 'border-teal-600 dark:border-teal-400 bg-teal-50/70 dark:bg-teal-950/40'
                                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                                }`}
                              >
                                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                                  <Smartphone className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                                  <span>Celular cadastrado</span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-1">
                                  {recoveryProfile.maskedPhone}
                                </div>
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <label htmlFor="recover-contact" className={LABEL_CLASS}>
                            {recoveryChannel === 'email'
                              ? 'Confirme seu e-mail completo para validar a identidade'
                              : 'Confirme seu número de celular com DDD'}
                          </label>
                          <input
                            id="recover-contact"
                            data-testid="recover-contact-input"
                            type={recoveryChannel === 'email' ? 'email' : 'tel'}
                            value={recoveryTypedContact}
                            onChange={(e) =>
                              setRecoveryTypedContact(
                                recoveryChannel === 'phone'
                                  ? formatBrPhoneInput(e.target.value)
                                  : e.target.value,
                              )
                            }
                            placeholder={
                              recoveryChannel === 'email'
                                ? 'nome@empresa.com.br'
                                : '(11) 99999-0000'
                            }
                            className={INPUT_CLASS}
                            required
                          />
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              clearFeedback();
                              setRecoveryStep('identify');
                            }}
                            className="sm:w-auto min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
                          >
                            Voltar
                          </button>
                          <button
                            type="submit"
                            disabled={loading}
                            data-testid="recover-send-code-btn"
                            className="flex-1 min-h-[44px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white py-2.5 px-4 text-sm font-bold transition disabled:opacity-60 cursor-pointer"
                          >
                            {loading ? 'Enviando código...' : 'Enviar código de verificação'}
                          </button>
                        </div>

                        {(recoveryDispatchUnavailable || true) && (
                          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-500 dark:text-slate-400">
                              Não consegue receber o código?
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                switchMode('request_revocation', recoveryProfile.authUser.user)
                              }
                              className="font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                            >
                              Solicitar revogação ao Auditor Master
                            </button>
                          </div>
                        )}
                      </form>
                    )}

                    {recoveryStep === 'verify' && recoveryProfile && (
                      <form onSubmit={handleRecoveryVerifyAndReset} className="space-y-4">
                        {recoveryDeliveryNote && (
                          <div className="rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/80 dark:bg-teal-950/40 px-3.5 py-2.5 text-xs text-teal-900 dark:text-teal-200">
                            {recoveryDeliveryNote}
                          </div>
                        )}

                        <div>
                          <label htmlFor="recover-otp" className={LABEL_CLASS}>
                            Código de 6 dígitos
                          </label>
                          <input
                            id="recover-otp"
                            data-testid="recover-otp-input"
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={recoveryCode}
                            onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="000000"
                            className={`${INPUT_CLASS} font-mono text-center tracking-[0.35em] font-bold text-base tabular-nums`}
                            required
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div>
                            <label htmlFor="recover-new-pass" className={LABEL_CLASS}>
                              Nova senha
                            </label>
                            <input
                              id="recover-new-pass"
                              type="password"
                              value={recoveryNewPassword}
                              onChange={(e) => setRecoveryNewPassword(e.target.value)}
                              placeholder="Mínimo 6 caracteres"
                              className={INPUT_CLASS}
                              autoComplete="new-password"
                              required
                            />
                          </div>
                          <div>
                            <label htmlFor="recover-confirm-pass" className={LABEL_CLASS}>
                              Confirmar nova senha
                            </label>
                            <input
                              id="recover-confirm-pass"
                              type="password"
                              value={recoveryConfirmPassword}
                              onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                              placeholder="Repita a nova senha"
                              className={INPUT_CLASS}
                              autoComplete="new-password"
                              required
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={loading}
                          className="w-full min-h-[46px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white py-2.5 px-4 text-sm font-bold transition disabled:opacity-60 cursor-pointer"
                        >
                          {loading ? 'Validando...' : 'Redefinir senha'}
                        </button>
                      </form>
                    )}

                    {recoveryStep === 'done' && (
                      <div className="space-y-4">
                        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/35 p-4 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          <div>
                            <div className="font-bold text-sm">Senha redefinida com sucesso</div>
                            <p className="mt-1">
                              Você já pode entrar normalmente utilizando seu nome de usuário ou CPF e a nova senha.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="w-full min-h-[46px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white py-2.5 px-4 text-sm font-bold transition cursor-pointer"
                        >
                          Ir para Entrar
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== AUDITOR MASTER REVOCATION REQUEST ==================== */}
                {!isSetup && mode === 'request_revocation' && (
                  <div className="space-y-4">
                    {revocationResult ? (
                      <div className="space-y-4">
                        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/35 p-4 text-xs text-amber-950 dark:text-amber-200 space-y-2">
                          <div className="flex items-center gap-2 font-bold text-sm">
                            <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>
                              {revocationResult.reusedExisting
                                ? 'Solicitação já registrada'
                                : 'Solicitação enviada ao Auditor Master'}
                            </span>
                          </div>
                          <p>
                            Protocolo:{' '}
                            <strong className="font-mono tabular-nums">
                              {revocationResult.protocol}
                            </strong>
                            . O Auditor Master analisará o pedido e poderá revogar sua senha atual gerando uma credencial temporária.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="w-full min-h-[46px] rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white py-2.5 px-4 text-sm font-bold transition cursor-pointer"
                        >
                          Voltar para Entrar
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleRevocationSubmit} className="space-y-4">
                        <div>
                          <label htmlFor="rev-identifier" className={LABEL_CLASS}>
                            Nome de usuário ou CPF *
                          </label>
                          <input
                            id="rev-identifier"
                            type="text"
                            value={revocationIdentifier}
                            onChange={(e) => setRevocationIdentifier(e.target.value)}
                            placeholder="Ex.: mario ou 000.000.000-00"
                            className={INPUT_CLASS}
                            required
                          />
                        </div>

                        <div>
                          <label htmlFor="rev-contact" className={LABEL_CLASS}>
                            E-mail ou telefone para retorno
                          </label>
                          <div className="relative">
                            <Phone className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              id="rev-contact"
                              type="text"
                              value={revocationContact}
                              onChange={(e) => setRevocationContact(e.target.value)}
                              placeholder="Contato alternativo (opcional)"
                              className={`${INPUT_CLASS} pl-10`}
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="rev-motivo" className={LABEL_CLASS}>
                            Motivo da solicitação *
                          </label>
                          <textarea
                            id="rev-motivo"
                            rows={3}
                            value={revocationMotivo}
                            onChange={(e) => setRevocationMotivo(e.target.value)}
                            placeholder="Explique por que não foi possível recuperar a senha pelo e-mail ou celular cadastrado..."
                            className={INPUT_CLASS}
                            required
                          />
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                          <button
                            type="button"
                            onClick={() => switchMode('recover', revocationIdentifier)}
                            className="sm:w-auto min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" />
                            Voltar
                          </button>
                          <button
                            type="submit"
                            className="flex-1 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white py-2.5 px-4 text-sm font-bold transition cursor-pointer"
                          >
                            Registrar pedido ao Auditor Master
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* ==================== FORCED PASSWORD CHANGE ==================== */}
                {!isSetup && mode === 'force_change_password' && forcedUser && (
                  <form onSubmit={handleForcedPasswordSubmit} className="space-y-4">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 px-3.5 py-2.5 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Usuário autenticado:</span>{' '}
                      <strong className="text-slate-900 dark:text-white">{forcedUser.nome}</strong>
                    </div>

                    <div>
                      <label htmlFor="forced-new-pass" className={LABEL_CLASS}>
                        Nova senha pessoal *
                      </label>
                      <input
                        id="forced-new-pass"
                        type="password"
                        value={forcedNewPassword}
                        onChange={(e) => setForcedNewPassword(e.target.value)}
                        placeholder="Mínimo 6 caracteres"
                        className={INPUT_CLASS}
                        autoComplete="new-password"
                        required
                      />
                    </div>

                    <div>
                      <label htmlFor="forced-confirm-pass" className={LABEL_CLASS}>
                        Confirmar nova senha *
                      </label>
                      <input
                        id="forced-confirm-pass"
                        type="password"
                        value={forcedConfirmPassword}
                        onChange={(e) => setForcedConfirmPassword(e.target.value)}
                        placeholder="Repita a nova senha"
                        className={INPUT_CLASS}
                        autoComplete="new-password"
                        required
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition disabled:opacity-60 cursor-pointer"
                    >
                      {loading ? 'Salvando senha...' : 'Salvar nova senha e entrar'}
                    </button>
                  </form>
                )}

                {/* ==================== TWO-FACTOR AUTHENTICATION (2FA) ==================== */}
                {!isSetup && mode === 'two_factor' && twoFactorUser && (
                  <form onSubmit={handleTwoFactorVerify} className="space-y-4">
                    <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1E3558] bg-[#F7FAFE] dark:bg-[#091529] px-3.5 py-3 text-xs space-y-1">
                      <div className="font-bold text-[#0B1F3A] dark:text-white">
                        Verificação em 2 etapas ({twoFactorChannel === 'email' ? 'E-mail' : 'Celular'})
                      </div>
                      <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">
                        Enviamos um código de 6 dígitos para <strong>{twoFactorDestination}</strong>.
                      </div>
                    </div>

                    <div>
                      <label htmlFor="two-factor-code" className={LABEL_CLASS}>
                        Código de verificação (6 dígitos) *
                      </label>
                      <input
                        id="two-factor-code"
                        data-testid="login-2fa-code-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={twoFactorCode}
                        onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className={`${INPUT_CLASS} font-mono tracking-[0.35em] text-center text-base font-bold`}
                        required
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setTwoFactorUser(null);
                          setTwoFactorChallengeId('');
                          switchMode('login');
                        }}
                        className="sm:w-auto min-h-[44px] rounded-xl border border-[#CBD7E8] dark:border-[#243B60] px-4 py-2.5 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] hover:bg-[#F4F7FC] dark:hover:bg-[#132542] transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Voltar
                      </button>
                      <button
                        type="submit"
                        disabled={loading}
                        data-testid="login-2fa-submit-btn"
                        className="flex-1 min-h-[44px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition disabled:opacity-60 cursor-pointer"
                      >
                        {loading ? 'Validando código...' : 'Confirmar código e entrar'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};
