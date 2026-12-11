import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FileEdit,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Phone,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  SunMoon,
  Upload,
  UserCheck,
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
import { formatCpf, onlyDigits, validateCpf } from '../utils/brDocuments';
import { DEFAULT_PERMISSIONS } from '../utils/finance';
import { hashPassword } from '../utils/storage';
import {
  buildPortalRequestEvent,
  findComplementaryRequestByProtocolAndCpf,
  findPendingOrBlockedExternalRequestByIdentifier,
  generateExternalUserRequestProtocol,
  normalizePortalRequestStatus,
  PORTAL_CLIENT_REQUEST_LABEL,
  PORTAL_REQUEST_STATUS_META,
  resubmitExternalRequestComplementation,
} from '../utils/externalUserOnboarding';
import {
  FIRST_ACCESS_WELCOME_BODY,
  FIRST_ACCESS_WELCOME_TITLE,
  resolveFirstAccessChannels,
  validateNewStrongPassword,
} from '../utils/firstAccessSecurity';
import { todayIso, uid } from '../utils/format';
import {
  detectLoginIdentifier,
  GENERIC_LOGIN_ERROR,
  resolveLoginUserByUsernameOrCpf,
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
    context: {
      source: 'recovery_channel' | 'forced_change' | 'first_access_onboarding';
      channel?: PasswordRecoveryChannel | 'sms' | 'master_assisted';
      verifiedAtIso?: string;
    },
  ) => void;
  onRequestPasswordRevocation: (
    payload: RevocationRequestSubmission,
  ) => RevocationSubmissionOutcome;
  onRegisterNewUserRequest?: (
    request: PortalRequest,
  ) => { ok: true; protocol: string } | { ok: false; error: string };
  onUpdatePortalRequest?: (updatedRequest: PortalRequest) => void;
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
  | 'first_access_onboarding'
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
  clients: _clients = [],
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
  onUpdatePortalRequest,
  onImportInitialSnapshot,
}) => {
  const isSetup = users.length === 0;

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

  // Self-registration state (Cadastrar tab — strictly open company reference text, zero company dropdown!)
  const [regSubTab, setRegSubTab] = useState<'nova' | 'complementar'>('nova');
  const [regNome, setRegNome] = useState('');
  const [regCpf, setRegCpf] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regTelefone, setRegTelefone] = useState('');
  const [regCargo, setRegCargo] = useState('');
  const [regCompanyName, setRegCompanyName] = useState('');
  const [regSuccess, setRegSuccess] = useState<{
    protocol: string;
    username: string;
    cpf: string;
    companyName: string;
  } | null>(null);

  // Complementation state inside Register tab
  const [compProtocol, setCompProtocol] = useState('');
  const [compCpf, setCompCpf] = useState('');
  const [compFound, setCompFound] = useState<PortalRequest | null>(null);
  const [compNome, setCompNome] = useState('');
  const [compTel, setCompTel] = useState('');
  const [compEmail, setCompEmail] = useState('');
  const [compLogin, setCompLogin] = useState('');
  const [compCargo, setCompCargo] = useState('');
  const [compEmpresa, setCompEmpresa] = useState('');
  const [compNote, setCompNote] = useState('');
  const [compDoneProto, setCompDoneProto] = useState('');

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

  // First-access onboarding state (approved Portal do Cliente user with default password 123456)
  const [firstAccessUser, setFirstAccessUser] = useState<LocalUser | null>(null);
  const [firstAccessChannel, setFirstAccessChannel] = useState<'sms' | 'email'>('email');
  const [firstAccessMasterMode, setFirstAccessMasterMode] = useState(false);
  const [firstAccessVerifiedVia, setFirstAccessVerifiedVia] = useState<
    'sms' | 'email' | 'master_assisted'
  >('email');
  const [firstAccessChallengeToken, setFirstAccessChallengeToken] = useState('');
  const [firstAccessCode, setFirstAccessCode] = useState('');
  const [firstAccessCooldownByChannel, setFirstAccessCooldownByChannel] = useState<{
    sms: number;
    email: number;
  }>({ sms: 0, email: 0 });
  const [firstAccessDeliveryState, setFirstAccessDeliveryState] = useState<{
    status: 'idle' | 'sent' | 'provider_unconfigured' | 'failed';
    detail: string;
    maskedDestination?: string;
  }>({ status: 'idle', detail: '' });
  const [firstAccessVerifiedProof, setFirstAccessVerifiedProof] = useState('');
  const [firstAccessVerifiedAtIso, setFirstAccessVerifiedAtIso] = useState('');
  const [firstAccessNewPassword, setFirstAccessNewPassword] = useState('');
  const [firstAccessConfirmPassword, setFirstAccessConfirmPassword] = useState('');
  const [showFirstAccessPassword, setShowFirstAccessPassword] = useState(false);

  // Two-factor authentication (2FA) challenge state
  const [twoFactorUser, setTwoFactorUser] = useState<LocalUser | null>(null);
  const [twoFactorChallengeId, setTwoFactorChallengeId] = useState('');
  const [twoFactorChannel, setTwoFactorChannel] = useState<PasswordRecoveryChannel>('email');
  const [twoFactorDestination, setTwoFactorDestination] = useState('');
  const [twoFactorCode, setTwoFactorCode] = useState('');

  const activeFirstAccessCooldownSec = firstAccessCooldownByChannel[firstAccessChannel] || 0;

  useEffect(() => {
    if (firstAccessCooldownByChannel.sms <= 0 && firstAccessCooldownByChannel.email <= 0) return;
    const id = window.setInterval(() => {
      setFirstAccessCooldownByChannel((prev) => ({
        sms: prev.sms > 1 ? prev.sms - 1 : 0,
        email: prev.email > 1 ? prev.email - 1 : 0,
      }));
    }, 1000);
    return () => window.clearInterval(id);
  }, [firstAccessCooldownByChannel.sms, firstAccessCooldownByChannel.email]);

  const firstAccessChannels = useMemo(
    () => (firstAccessUser ? resolveFirstAccessChannels(firstAccessUser, team) : []),
    [firstAccessUser, team],
  );

  const firstAccessPasswordEval = useMemo(
    () => validateNewStrongPassword(firstAccessNewPassword, firstAccessConfirmPassword),
    [firstAccessNewPassword, firstAccessConfirmPassword],
  );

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
      setCompDoneProto('');
    } else if (nextMode === 'login') {
      setForcedUser(null);
      setFirstAccessUser(null);
      setFirstAccessChallengeToken('');
      setFirstAccessVerifiedProof('');
      setFirstAccessCode('');
      setFirstAccessNewPassword('');
      setFirstAccessConfirmPassword('');
      setFirstAccessDeliveryState({ status: 'idle', detail: '' });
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
      setError('Informe seu usuário ou CPF e sua senha.');
      return;
    }

    setLoading(true);
    try {
      const resolution = resolveLoginUserByUsernameOrCpf(users, team, cleanIdentifier);
      if (resolution.status === 'invalid_cpf') {
        setError(resolution.error || 'CPF inválido. Verifique os 11 dígitos informados.');
        return;
      }

      if (resolution.status !== 'matched' || !resolution.user) {
        const pendingOrBlocked = findPendingOrBlockedExternalRequestByIdentifier(
          portalRequests,
          cleanIdentifier,
        );
        if (pendingOrBlocked) {
          const st = normalizePortalRequestStatus(pendingOrBlocked.status);
          if (st === 'aguardando_complementacao') {
            setError(
              'Sua solicitação de cadastro está aguardando dados complementares. Acesse "Solicitar cadastro → Complementar / Acompanhar" com seu protocolo e CPF.',
            );
            return;
          }
          if (st === 'pendente' || st === 'em_analise') {
            setError(
              'Sua solicitação de cadastro aguarda análise e aprovação do Auditor Master. O acesso permanece bloqueado até a liberação.',
            );
            return;
          }
          if (st === 'indeferido') {
            setError(
              'A solicitação de acesso vinculada a este cadastro foi indeferida. Entre em contato com a administração do escritório.',
            );
            return;
          }
        }
        setError(GENERIC_LOGIN_ERROR);
        return;
      }

      const found = resolution.user;
      const linkedTeam = team.find(
        (m) => m.id === found.id || m.user.toLowerCase() === found.user.toLowerCase(),
      );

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
        } else {
          // Never reveal whether the username/CPF exists or how many attempts remain
          setError(GENERIC_LOGIN_ERROR);
        }
        return;
      }

      if (found.ativo === false || linkedTeam?.ativo === false) {
        setError('Este usuário está desativado. Procure o Administrador Master.');
        return;
      }

      onResetFailedLogin?.(found.id);

      // Mandatory First-Access Identity Verification (SMS/Email) + Personal Password Creation
      if (found.firstAccessPending) {
        const channels = resolveFirstAccessChannels(found, team);
        setFirstAccessUser(found);
        setFirstAccessChannel(channels[0]?.channel || 'email');
        setFirstAccessMasterMode(false);
        setFirstAccessVerifiedVia(channels[0]?.channel || 'email');
        setFirstAccessChallengeToken('');
        setFirstAccessCode('');
        setFirstAccessCooldownByChannel({ sms: 0, email: 0 });
        setFirstAccessVerifiedProof('');
        setFirstAccessVerifiedAtIso('');
        setFirstAccessNewPassword('');
        setFirstAccessConfirmPassword('');
        setFirstAccessDeliveryState({ status: 'idle', detail: '' });
        setPassword('');
        setMode('first_access_onboarding');
        return;
      }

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
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'apex-ui',
            },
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
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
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

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    const validation = validateSelfRegistrationInput({
      nome: regNome,
      cpf: regCpf,
      email: regEmail,
      telefone: regTelefone,
      cargo: regCargo,
      username: regUsername,
      empresaInformada: regCompanyName,
      requirePassword: false,
      authUsers: users,
      team,
      portalRequests,
    });

    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    if (!onRegisterNewUserRequest) {
      setError('A solicitação de cadastro está temporariamente indisponível.');
      return;
    }

    setLoading(true);
    try {
      const protocol = generateExternalUserRequestProtocol(portalRequests);
      const createdEvent = buildPortalRequestEvent({
        tipo: 'solicitacao_criada',
        ator: validation.data.nome,
        descricao: `Solicitação pública enviada para o Portal do Cliente (empresa informada como referência: "${validation.data.empresaInformada}").`,
        statusNovo: 'pendente',
      });

      const newRequest: PortalRequest = {
        id: uid(),
        protocolo: protocol,
        tipoSolicitacao: 'usuario_externo',
        categoriaSolicitacao: 'portal_cliente_cadastro',
        nome: validation.data.nome,
        doc: validation.data.cpfFormatted,
        loginDesejado: validation.data.username,
        cargo: validation.data.cargo,
        email: validation.data.email,
        tel: validation.data.telefoneFormatted,
        empresa: validation.data.empresaInformada,
        empresaInformada: validation.data.empresaInformada,
        papelSugerido: 'basico',
        status: 'pendente',
        criado: todayIso(),
        historicoEventos: [createdEvent],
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
        companyName: validation.data.empresaInformada,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCompLookup = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setCompDoneProto('');
    const found = findComplementaryRequestByProtocolAndCpf(portalRequests, compProtocol, compCpf);
    if (!found) {
      setCompFound(null);
      setError(
        'Solicitação não encontrada. Verifique o número do protocolo e o CPF cadastrados.',
      );
      return;
    }
    setCompFound(found);
    setCompNome(found.nome || '');
    setCompTel(found.tel || '');
    setCompEmail(found.email || '');
    setCompLogin(found.loginDesejado || '');
    setCompCargo(found.cargo || '');
    setCompEmpresa(found.empresaInformada || found.empresa || '');
    setCompNote('');
  };

  const handleCompSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!compFound || !onUpdatePortalRequest) return;
    const res = resubmitExternalRequestComplementation({
      protocolo: compFound.protocolo || compProtocol,
      cpf: compCpf || compFound.doc,
      nome: compNome,
      telefone: compTel,
      email: compEmail,
      username: compLogin,
      cargo: compCargo,
      empresaInformada: compEmpresa,
      observacaoSolicitante: compNote,
      authUsers: users,
      team,
      portalRequests,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onUpdatePortalRequest(res.updatedRequest);
    setCompFound(res.updatedRequest);
    setCompDoneProto(res.updatedRequest.protocolo || compProtocol);
    setInfoMsg(
      `Complementação da solicitação ${res.updatedRequest.protocolo} reenviada para nova análise do Auditor Master.`,
    );
  };

  const handleFirstAccessSendCode = async () => {
    clearFeedback();
    if (!firstAccessUser) return;
    const selectedOpt = firstAccessChannels.find((c) => c.channel === firstAccessChannel);
    if (!selectedOpt) {
      setError(
        'Nenhum canal de contato válido (celular ou e-mail) está cadastrado nesta conta. Solicite atualização ao Auditor Master.',
      );
      return;
    }
    if (activeFirstAccessCooldownSec > 0) return;

    setFirstAccessMasterMode(false);
    setLoading(true);
    try {
      const response = await fetch('/api/auth/first-access/send-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          userId: firstAccessUser.id,
          userName: firstAccessUser.nome,
          channel: selectedOpt.channel,
          destination: selectedOpt.destination,
          officeName: officeName || 'APEX Inteligência Empresarial',
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        delivered?: boolean;
        deliveryStatus?: 'sent' | 'provider_unconfigured' | 'failed';
        detail?: string;
        maskedDestination?: string;
        resendCooldownSec?: number;
        retryAfterSec?: number;
        challengeToken?: string;
        error?: string;
      };

      if (!response.ok || !data.ok) {
        if (data.retryAfterSec) {
          setFirstAccessCooldownByChannel((prev) => ({
            ...prev,
            [selectedOpt.channel]: data.retryAfterSec || 0,
          }));
        }
        const fallbackErr =
          response.status === 404
            ? 'O serviço de envio de códigos (/api/auth/first-access/send-code) não respondeu nesta publicação (HTTP 404). Republique a versão atual na Vercel ou utilize o código do Auditor Master.'
            : `Não foi possível enviar o código de verificação (HTTP ${response.status}). Tente o outro canal ou utilize o código do Auditor Master.`;
        setError(data.error || fallbackErr);
        return;
      }

      if (data.delivered && data.challengeToken) {
        setFirstAccessCooldownByChannel((prev) => ({
          ...prev,
          [selectedOpt.channel]: data.resendCooldownSec || 60,
        }));
        setFirstAccessChallengeToken(data.challengeToken);
        setFirstAccessCode('');
        setFirstAccessDeliveryState({
          status: 'sent',
          detail:
            data.detail ||
            `Código de 6 dígitos enviado para ${data.maskedDestination || selectedOpt.maskedDestination}. Válido por 10 minutos.`,
          maskedDestination: data.maskedDestination || selectedOpt.maskedDestination,
        });
      } else {
        setFirstAccessChallengeToken('');
        setFirstAccessDeliveryState({
          status: data.deliveryStatus || 'provider_unconfigured',
          detail:
            data.detail ||
            'Provedor externo de envio não está configurado neste ambiente. Nenhum código foi simulado.',
          maskedDestination: data.maskedDestination || selectedOpt.maskedDestination,
        });
      }
    } catch {
      setError('Falha de comunicação ao solicitar envio do código de verificação.');
    } finally {
      setLoading(false);
    }
  };

  const handleFirstAccessVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!firstAccessUser) return;

    const usingMasterCode = firstAccessMasterMode;
    const selectedOpt = firstAccessChannels.find((c) => c.channel === firstAccessChannel);
    if (!usingMasterCode && (!firstAccessChallengeToken || !selectedOpt)) {
      setError('Solicite primeiro o envio de um código de verificação válido.');
      return;
    }

    const cleanCode = firstAccessCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Informe o código de 6 dígitos recebido para confirmar sua identidade.');
      return;
    }

    // Read the freshest LocalUser record so a recently generated firstAccessMasterToken is picked up
    const latestUser = users.find((u) => u.id === firstAccessUser.id) || firstAccessUser;

    setLoading(true);
    try {
      const response = await fetch('/api/auth/first-access/verify-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          userId: firstAccessUser.id,
          channel: usingMasterCode ? 'master_assisted' : selectedOpt!.channel,
          destination: usingMasterCode ? 'master_assisted' : selectedOpt!.destination,
          challengeToken: usingMasterCode
            ? latestUser.firstAccessMasterToken || ''
            : firstAccessChallengeToken,
          code: cleanCode,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        verified?: boolean;
        verificationProof?: string;
        verifiedAtIso?: string;
        locked?: boolean;
        error?: string;
      };

      if (!response.ok || !data.ok || !data.verified || !data.verificationProof) {
        if (data.locked) {
          setFirstAccessChallengeToken('');
          setFirstAccessCode('');
        }
        setError(data.error || 'Código inválido ou expirado.');
        return;
      }

      setFirstAccessVerifiedVia(usingMasterCode ? 'master_assisted' : selectedOpt!.channel);
      setFirstAccessVerifiedProof(data.verificationProof);
      setFirstAccessVerifiedAtIso(data.verifiedAtIso || new Date().toISOString());
      setInfoMsg(
        'Identidade confirmada com sucesso! Agora crie sua nova senha pessoal para liberar o Portal do Cliente.',
      );
    } catch {
      setError('Não foi possível validar o código de verificação. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const handleFirstAccessPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!firstAccessUser || !firstAccessVerifiedProof) {
      setError('Confirme sua identidade por SMS, e-mail ou código do Auditor Master antes de alterar sua senha.');
      return;
    }
    const evalRes = validateNewStrongPassword(firstAccessNewPassword, firstAccessConfirmPassword);
    if (!evalRes.ok) {
      setError(evalRes.error || 'A nova senha não atende aos requisitos mínimos de segurança.');
      return;
    }

    setLoading(true);
    try {
      const creds = await createSaltedCredentials(firstAccessNewPassword);
      const nowIso = new Date().toISOString();
      const updatedUser: LocalUser = {
        ...firstAccessUser,
        salt: creds.salt,
        h: creds.h,
        mustChangePassword: false,
        firstAccessPending: false,
        firstAccessMasterToken: undefined,
        firstAccessMasterTokenExpiresAt: undefined,
        firstAccessVerifiedAtIso: firstAccessVerifiedAtIso || nowIso,
        firstAccessChannel: firstAccessVerifiedVia,
        passwordChangedAtIso: nowIso,
      };
      onCompletePasswordReset(firstAccessUser.id, creds, {
        source: 'first_access_onboarding',
        channel: firstAccessVerifiedVia,
        verifiedAtIso: firstAccessVerifiedAtIso || nowIso,
      });
      setFirstAccessUser(null);
      setFirstAccessMasterMode(false);
      setFirstAccessVerifiedProof('');
      setFirstAccessChallengeToken('');
      setFirstAccessNewPassword('');
      setFirstAccessConfirmPassword('');
      onLoginSuccess(updatedUser);
    } finally {
      setLoading(false);
    }
  };

  const handleForcedPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!forcedUser) return;
    const evalRes = validateNewStrongPassword(forcedNewPassword, forcedConfirmPassword);
    if (!evalRes.ok) {
      setError(evalRes.error || 'A nova senha não atende aos requisitos mínimos.');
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
        firstAccessPending: false,
        passwordChangedAtIso: new Date().toISOString(),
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
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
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
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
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
        title: 'Configurar Administrador Master',
        subtitle: 'Crie a conta principal do escritório para iniciar.',
      };
    }
    if (mode === 'first_access_onboarding') {
      return {
        title: FIRST_ACCESS_WELCOME_TITLE,
        subtitle: FIRST_ACCESS_WELCOME_BODY,
      };
    }
    if (mode === 'force_change_password') {
      return {
        title: 'Definir nova senha',
        subtitle: 'Sua senha foi revogada pelo Administrador Master. Cadastre uma nova senha.',
      };
    }
    if (mode === 'register') {
      return {
        title: PORTAL_CLIENT_REQUEST_LABEL,
        subtitle:
          'Envie sua solicitação ou complemente um pedido existente. A liberação e o vínculo empresarial são feitos exclusivamente pelo Auditor Master.',
      };
    }
    if (mode === 'recover') {
      return {
        title: 'Recuperar senha',
        subtitle: 'Informe seu usuário ou CPF para validar e redefinir o acesso.',
      };
    }
    if (mode === 'request_revocation') {
      return {
        title: 'Solicitar revogação ao Master',
        subtitle: 'Use esta opção caso não tenha acesso ao e-mail ou celular cadastrado.',
      };
    }
    if (mode === 'two_factor') {
      return {
        title: 'Verificação em 2 etapas',
        subtitle: 'Confirme o código de segurança enviado ao seu canal cadastrado.',
      };
    }
    return {
      title: 'Acessar conta',
      subtitle: '',
    };
  }, [isSetup, mode]);

  const showBackToLogin =
    !isSetup &&
    (mode === 'register' ||
      mode === 'recover' ||
      mode === 'request_revocation' ||
      mode === 'first_access_onboarding' ||
      mode === 'two_factor');

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#071122] text-[#0B1F3A] dark:text-[#F1F5FB] flex flex-col justify-center">
      <div className="w-full max-w-5xl mx-auto px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          {/* Left Institutional Brand Panel (Navy, Gold & White) */}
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
                    Gestão Contábil, Fiscal e Financeira
                  </div>
                </div>
              </div>

              <div className="h-[2px] w-12 bg-[#C89B3C]" aria-hidden="true" />

              <h1
                data-testid="login-institutional-tagline"
                className="font-display text-[28px] xl:text-[30px] font-extrabold tracking-tight text-white leading-[1.2] text-balance"
              >
                Acesso seguro para escritório e empresas.
              </h1>
            </div>

            <div className="border-t border-white/15 pt-5 space-y-3.5 mt-8 text-xs text-[#C8D6EA]">
              <div className="flex items-center gap-2.5">
                <UserCheck className="h-4 w-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                <span>Acesso unificado por usuário ou CPF</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Building2 className="h-4 w-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                <span>Ambiente financeiro isolado por empresa</span>
              </div>
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 text-[#D4AF37] shrink-0" aria-hidden="true" />
                <span>Bloqueio automático e verificação em 2 etapas</span>
              </div>
            </div>
          </aside>

          {/* Right Auth Card (Pure White with Navy/Gold Accents) */}
          <main className="lg:col-span-7 w-full max-w-lg mx-auto lg:max-w-none flex flex-col justify-center">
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
                      Gestão Contábil, Fiscal e Financeira
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-6 sm:p-8 lg:p-9">
                {showBackToLogin && (
                  <button
                    type="button"
                    data-testid="auth-back-to-login-btn"
                    onClick={() => {
                      if (mode === 'two_factor') {
                        setTwoFactorUser(null);
                        setTwoFactorChallengeId('');
                      }
                      switchMode('login');
                    }}
                    className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0B1F3A] dark:hover:text-[#E5BD59] transition cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Voltar para o login</span>
                  </button>
                )}

                {/* Form Heading & Theme Toggle */}
                <div className="flex items-start justify-between gap-3 mb-6">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B1F3A] dark:text-white leading-tight">
                      {activeHeading.title}
                    </h2>
                    {activeHeading.subtitle && (
                      <p className="text-xs sm:text-[13px] text-[#4A5E7A] dark:text-[#9DB2CE] mt-1">
                        {activeHeading.subtitle}
                      </p>
                    )}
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
                    className="mb-5 rounded-xl border border-[#C89B3C]/40 bg-[#FBF7EC] dark:bg-[#162238] px-3.5 py-3 text-xs sm:text-[13px] font-medium text-[#0B1F3A] dark:text-[#F1F5FB] flex items-start gap-2.5"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#C89B3C]" />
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

                {/* ==================== LOGIN (SINGLE FIELD: USUÁRIO OU CPF) ==================== */}
                {!isSetup && mode === 'login' && (
                  <form onSubmit={handleLoginSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="login-identifier" className={LABEL_CLASS}>
                        Usuário ou CPF
                      </label>
                      <input
                        id="login-identifier"
                        data-testid="login-identifier-input"
                        type="text"
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="mario ou 000.000.000-00"
                        className={INPUT_CLASS}
                        autoComplete="username"
                        autoFocus
                        required
                      />
                      {loginDetection.kind === 'cpf_invalid' && (
                        <p
                          data-testid="login-identifier-hint"
                          className="text-[11px] font-medium mt-1.5 text-rose-600 dark:text-rose-400"
                        >
                          {loginDetection.hint}
                        </p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="login-password"
                          className="text-xs font-semibold text-[#1E3558] dark:text-[#C8D6EA]"
                        >
                          Senha
                        </label>
                        <button
                          type="button"
                          data-testid="login-forgot-password-btn"
                          onClick={() => switchMode('recover', loginIdentifier)}
                          className="text-xs font-semibold text-[#9A6F10] dark:text-[#E5BD59] hover:underline cursor-pointer"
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
                          data-testid="login-toggle-password-btn"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-[#0B1F3A] dark:hover:text-[#E5BD59] cursor-pointer"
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
                      {loading ? 'Entrando...' : 'Entrar'}
                    </button>

                    <div className="pt-4 border-t border-[#E3EAF4] dark:border-[#1E3558] flex items-center justify-between gap-2 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                      <span>Primeiro acesso?</span>
                      <button
                        type="button"
                        data-testid="auth-open-register-btn"
                        onClick={() => switchMode('register')}
                        className="font-bold text-[#0B1F3A] dark:text-[#E5BD59] hover:underline cursor-pointer"
                      >
                        Solicitar cadastro
                      </button>
                    </div>
                  </form>
                )}

                {/* ==================== TAB 2: CADASTRAR / COMPLEMENTAR ==================== */}
                {!isSetup && mode === 'register' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#EEF2F8] dark:bg-[#091529] p-1">
                      <button
                        type="button"
                        data-testid="login-reg-tab-nova"
                        onClick={() => {
                          setRegSubTab('nova');
                          clearFeedback();
                        }}
                        className={`rounded-lg py-2 px-2.5 text-xs font-bold transition cursor-pointer ${
                          regSubTab === 'nova'
                            ? 'bg-[#0B1F3A] text-white dark:bg-[#C89B3C] dark:text-[#0B1F3A]'
                            : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                        }`}
                      >
                        Nova solicitação
                      </button>
                      <button
                        type="button"
                        data-testid="login-reg-tab-complementar"
                        onClick={() => {
                          setRegSubTab('complementar');
                          clearFeedback();
                        }}
                        className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 px-2.5 text-xs font-bold transition cursor-pointer ${
                          regSubTab === 'complementar'
                            ? 'bg-[#0B1F3A] text-white dark:bg-[#C89B3C] dark:text-[#0B1F3A]'
                            : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                        }`}
                      >
                        <FileEdit className="h-3.5 w-3.5" />
                        <span>Complementar / Acompanhar</span>
                      </button>
                    </div>

                    {regSubTab === 'nova' ? (
                      regSuccess ? (
                        <div data-testid="register-success-panel" className="space-y-4">
                          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/35 p-4 space-y-2.5">
                            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                              <CheckCircle2 className="h-5 w-5 shrink-0" />
                              <span>Solicitação enviada ao Auditor Master</span>
                            </div>
                            <p className="text-xs text-emerald-900/90 dark:text-emerald-200/90 leading-relaxed">
                              Protocolo:{' '}
                              <strong
                                data-testid="register-success-protocol"
                                className="font-mono tabular-nums"
                              >
                                {regSuccess.protocol}
                              </strong>
                              . Seu pedido foi encaminhado para <strong>Liberações Externas</strong>{' '}
                              e permanece bloqueado até análise e vínculo à empresa pelo{' '}
                              <strong>Auditor Master</strong>.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-emerald-200/80 dark:border-emerald-800/60 text-xs">
                              <div>
                                <span className="text-emerald-800/70 dark:text-emerald-300/70 block">
                                  Usuário solicitado
                                </span>
                                <strong className="font-mono text-emerald-950 dark:text-emerald-100">
                                  {regSuccess.username}
                                </strong>
                              </div>
                              <div>
                                <span className="text-emerald-800/70 dark:text-emerald-300/70 block">
                                  CPF informado
                                </span>
                                <strong className="font-mono tabular-nums text-emerald-950 dark:text-emerald-100">
                                  {regSuccess.cpf}
                                </strong>
                              </div>
                              <div className="sm:col-span-2">
                                <span className="text-emerald-800/70 dark:text-emerald-300/70 block">
                                  Empresa informada (referência)
                                </span>
                                <strong className="text-emerald-950 dark:text-emerald-100">
                                  {regSuccess.companyName}
                                </strong>
                              </div>
                            </div>
                            <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/85 pt-1">
                              Após a aprovação, no primeiro acesso você confirmará sua identidade
                              por SMS ou e-mail e criará sua nova senha pessoal.
                            </p>
                          </div>

                          <button
                            type="button"
                            data-testid="register-back-to-login-btn"
                            onClick={() => {
                              setLoginIdentifier(regSuccess.username);
                              switchMode('login');
                            }}
                            className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition cursor-pointer"
                          >
                            Voltar para o login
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
                              <label htmlFor="reg-phone" className={LABEL_CLASS}>
                                Celular (com DDD) *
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

                            <div className="sm:col-span-2">
                              <label htmlFor="reg-company" className={LABEL_CLASS}>
                                Nome da empresa à qual deseja solicitar acesso *
                              </label>
                              <input
                                id="reg-company"
                                data-testid="register-company-name-input"
                                type="text"
                                value={regCompanyName}
                                onChange={(e) => setRegCompanyName(e.target.value)}
                                placeholder="Digite o nome ou razão social da sua empresa"
                                className={INPUT_CLASS}
                                required
                              />
                              <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] mt-1">
                                Referência livre. A empresa oficial cadastrada no APEX será
                                pesquisada e vinculada exclusivamente pelo Auditor Master.
                              </p>
                            </div>

                            <div className="sm:col-span-2">
                              <label htmlFor="reg-cargo" className={LABEL_CLASS}>
                                Cargo / Função (opcional)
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
                          </div>

                          <button
                            type="submit"
                            disabled={loading}
                            data-testid="register-submit-btn"
                            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold uppercase tracking-wide shadow-sm transition disabled:opacity-60 cursor-pointer"
                          >
                            <Send className="h-4 w-4" />
                            <span>{loading ? 'Enviando solicitação...' : 'ENVIAR SOLICITAÇÃO'}</span>
                          </button>
                        </form>
                      )
                    ) : (
                      <div className="space-y-4" data-testid="login-reg-complementation-panel">
                        <form onSubmit={handleCompLookup} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-5">
                            <label htmlFor="login-comp-proto" className={LABEL_CLASS}>
                              Protocolo *
                            </label>
                            <input
                              id="login-comp-proto"
                              data-testid="login-comp-protocol-input"
                              type="text"
                              value={compProtocol}
                              onChange={(e) => setCompProtocol(e.target.value.toUpperCase())}
                              placeholder="EXT-202612-001"
                              className={`${INPUT_CLASS} font-mono`}
                              required
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label htmlFor="login-comp-cpf" className={LABEL_CLASS}>
                              CPF *
                            </label>
                            <input
                              id="login-comp-cpf"
                              data-testid="login-comp-cpf-input"
                              type="text"
                              value={compCpf}
                              onChange={(e) => {
                                const d = onlyDigits(e.target.value).slice(0, 11);
                                setCompCpf(d.length === 11 ? formatCpf(d) : e.target.value);
                              }}
                              placeholder="000.000.000-00"
                              className={`${INPUT_CLASS} font-mono`}
                              required
                            />
                          </div>
                          <button
                            type="submit"
                            data-testid="login-comp-lookup-btn"
                            className="sm:col-span-3 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] text-white px-3 py-2 text-xs font-extrabold cursor-pointer"
                          >
                            <Search className="h-3.5 w-3.5" />
                            <span>Localizar</span>
                          </button>
                        </form>

                        {compDoneProto && (
                          <div
                            data-testid="login-comp-done-banner"
                            className="rounded-xl border border-emerald-200 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/35 p-3.5 text-xs text-emerald-900 dark:text-emerald-200"
                          >
                            Solicitação original <strong className="font-mono">{compDoneProto}</strong>{' '}
                            atualizada e reenviada para <strong>Pendente de análise</strong> sem
                            duplicidade.
                          </div>
                        )}

                        {compFound && !compDoneProto && (() => {
                          const st = normalizePortalRequestStatus(compFound.status);
                          const stMeta = PORTAL_REQUEST_STATUS_META[st];
                          return (
                            <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1E3558] bg-[#F7FAFE] dark:bg-[#091529] p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-mono font-extrabold text-[#0B1F3A] dark:text-[#E5BD59]">
                                  {compFound.protocolo} · {compFound.nome}
                                </span>
                                <span
                                  data-testid="login-comp-status-badge"
                                  className="rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 px-2 py-0.5 text-[11px] font-extrabold"
                                >
                                  {stMeta.label}
                                </span>
                              </div>

                              {st === 'aguardando_complementacao' ? (
                                <form onSubmit={handleCompSubmit} className="space-y-3">
                                  <div className="rounded-lg border border-amber-300/70 bg-amber-50/90 dark:bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-100">
                                    <strong>Solicitação do Auditor Master:</strong>{' '}
                                    {compFound.solicitacaoComplementacao ||
                                      compFound.observacaoMaster}
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                      <label className={LABEL_CLASS}>Nome completo *</label>
                                      <input
                                        type="text"
                                        data-testid="login-comp-edit-name"
                                        value={compNome}
                                        onChange={(e) => setCompNome(e.target.value)}
                                        className={INPUT_CLASS}
                                        required
                                      />
                                    </div>
                                    <div>
                                      <label className={LABEL_CLASS}>Usuário desejado *</label>
                                      <input
                                        type="text"
                                        data-testid="login-comp-edit-login"
                                        value={compLogin}
                                        onChange={(e) =>
                                          setCompLogin(e.target.value.toLowerCase().replace(/\s+/g, ''))
                                        }
                                        className={`${INPUT_CLASS} font-mono`}
                                        required
                                      />
                                    </div>
                                    <div>
                                      <label className={LABEL_CLASS}>Celular *</label>
                                      <input
                                        type="tel"
                                        data-testid="login-comp-edit-phone"
                                        value={compTel}
                                        onChange={(e) =>
                                          setCompTel(formatBrPhoneInput(e.target.value))
                                        }
                                        className={`${INPUT_CLASS} font-mono`}
                                        required
                                      />
                                    </div>
                                    <div>
                                      <label className={LABEL_CLASS}>E-mail *</label>
                                      <input
                                        type="email"
                                        data-testid="login-comp-edit-email"
                                        value={compEmail}
                                        onChange={(e) => setCompEmail(e.target.value)}
                                        className={INPUT_CLASS}
                                        required
                                      />
                                    </div>
                                    <div className="sm:col-span-2">
                                      <label className={LABEL_CLASS}>
                                        Nome da empresa à qual deseja solicitar acesso *
                                      </label>
                                      <input
                                        type="text"
                                        data-testid="login-comp-edit-company"
                                        value={compEmpresa}
                                        onChange={(e) => setCompEmpresa(e.target.value)}
                                        className={INPUT_CLASS}
                                        required
                                      />
                                    </div>
                                    <div className="sm:col-span-2">
                                      <label className={LABEL_CLASS}>
                                        Observação complementar (opcional)
                                      </label>
                                      <textarea
                                        rows={2}
                                        data-testid="login-comp-edit-note"
                                        value={compNote}
                                        onChange={(e) => setCompNote(e.target.value)}
                                        className={INPUT_CLASS}
                                      />
                                    </div>
                                  </div>
                                  <button
                                    type="submit"
                                    data-testid="login-comp-resubmit-btn"
                                    className="w-full min-h-[44px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] text-white text-xs font-extrabold uppercase tracking-wide cursor-pointer"
                                  >
                                    REENVIAR COMPLEMENTAÇÃO
                                  </button>
                                </form>
                              ) : (
                                <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                                  Status atual: <strong>{stMeta.label}</strong>.
                                  {st === 'indeferido' && compFound.motivoIndeferimento
                                    ? ` Justificativa: ${compFound.motivoIndeferimento}`
                                    : ''}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== ESQUECI MINHA SENHA ==================== */}
                {!isSetup && mode === 'recover' && (
                  <div className="space-y-4">
                    {recoveryStep === 'identify' && (
                      <form onSubmit={handleRecoveryIdentify} className="space-y-4">
                        <div>
                          <label htmlFor="recover-identifier" className={LABEL_CLASS}>
                            Usuário ou CPF
                          </label>
                          <input
                            id="recover-identifier"
                            data-testid="recover-identifier-input"
                            type="text"
                            value={recoveryIdentifier}
                            onChange={(e) => setRecoveryIdentifier(e.target.value)}
                            placeholder="mario ou 000.000.000-00"
                            className={INPUT_CLASS}
                            autoFocus
                            required
                          />
                        </div>

                        <button
                          type="submit"
                          data-testid="recover-continue-btn"
                          className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition cursor-pointer"
                        >
                          Continuar
                        </button>

                        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500 dark:text-slate-400">
                            Sem acesso ao e-mail ou celular?
                          </span>
                          <button
                            type="button"
                            onClick={() => switchMode('request_revocation', recoveryIdentifier)}
                            className="font-bold text-[#9A6F10] dark:text-[#D4AF37] hover:underline cursor-pointer"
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
                                    ? 'border-[#C89B3C] bg-[#FBF7EC] dark:bg-[#162238]'
                                    : 'border-[#D8E1EE] dark:border-[#243B60] hover:border-[#C89B3C]/60'
                                }`}
                              >
                                <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] dark:text-white">
                                  <Mail className="h-3.5 w-3.5 text-[#C89B3C]" />
                                  <span>E-mail cadastrado</span>
                                </div>
                                <div className="text-[11px] font-mono text-[#4A5E7A] dark:text-[#9DB2CE] mt-1 truncate">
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
                                    ? 'border-[#C89B3C] bg-[#FBF7EC] dark:bg-[#162238]'
                                    : 'border-[#D8E1EE] dark:border-[#243B60] hover:border-[#C89B3C]/60'
                                }`}
                              >
                                <div className="flex items-center gap-2 text-xs font-bold text-[#0B1F3A] dark:text-white">
                                  <Smartphone className="h-3.5 w-3.5 text-[#C89B3C]" />
                                  <span>Celular cadastrado</span>
                                </div>
                                <div className="text-[11px] font-mono text-[#4A5E7A] dark:text-[#9DB2CE] mt-1">
                                  {recoveryProfile.maskedPhone}
                                </div>
                              </button>
                            )}
                          </div>
                        </div>

                        <div>
                          <label htmlFor="recover-contact" className={LABEL_CLASS}>
                            {recoveryChannel === 'email'
                              ? 'Confirme seu e-mail completo'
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
                            className="sm:w-auto min-h-[44px] rounded-xl border border-[#CBD7E8] dark:border-[#243B60] px-4 py-2.5 text-xs font-bold text-[#4A5E7A] dark:text-[#9DB2CE] hover:bg-[#F4F7FC] dark:hover:bg-[#132542] transition cursor-pointer"
                          >
                            Voltar
                          </button>
                          <button
                            type="submit"
                            disabled={loading}
                            data-testid="recover-send-code-btn"
                            className="flex-1 min-h-[44px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition disabled:opacity-60 cursor-pointer"
                          >
                            {loading ? 'Enviando código...' : 'Enviar código de verificação'}
                          </button>
                        </div>

                        {(recoveryDispatchUnavailable || true) && (
                          <div className="pt-3 border-t border-[#E3EAF4] dark:border-[#1E3558] flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">
                              Não consegue receber o código?
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                switchMode('request_revocation', recoveryProfile.authUser.user)
                              }
                              className="font-bold text-[#9A6F10] dark:text-[#E5BD59] hover:underline cursor-pointer"
                            >
                              Solicitar revogação ao Master
                            </button>
                          </div>
                        )}
                      </form>
                    )}

                    {recoveryStep === 'verify' && recoveryProfile && (
                      <form onSubmit={handleRecoveryVerifyAndReset} className="space-y-4">
                        {recoveryDeliveryNote && (
                          <div className="rounded-xl border border-[#C89B3C]/40 bg-[#FBF7EC] dark:bg-[#162238] px-3.5 py-2.5 text-xs text-[#0B1F3A] dark:text-[#F1F5FB]">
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
                          className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition disabled:opacity-60 cursor-pointer"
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
                              Você já pode entrar normalmente com seu usuário ou CPF e a nova senha.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition cursor-pointer"
                        >
                          Voltar para o login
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
                        <div className="rounded-xl border border-[#C89B3C]/40 bg-[#FBF7EC] dark:bg-[#162238] p-4 text-xs text-[#0B1F3A] dark:text-[#F1F5FB] space-y-2">
                          <div className="flex items-center gap-2 font-bold text-sm">
                            <ShieldAlert className="h-5 w-5 text-[#C89B3C] shrink-0" />
                            <span>
                              {revocationResult.reusedExisting
                                ? 'Solicitação já registrada'
                                : 'Solicitação enviada ao Administrador Master'}
                            </span>
                          </div>
                          <p>
                            Protocolo:{' '}
                            <strong className="font-mono tabular-nums">
                              {revocationResult.protocol}
                            </strong>
                            . O Administrador Master analisará o pedido e poderá revogar sua senha atual.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition cursor-pointer"
                        >
                          Voltar para o login
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleRevocationSubmit} className="space-y-4">
                        <div>
                          <label htmlFor="rev-identifier" className={LABEL_CLASS}>
                            Usuário ou CPF *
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
                            className="flex-1 min-h-[44px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition cursor-pointer"
                          >
                            Registrar pedido ao Auditor Master
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {/* ==================== FIRST-ACCESS ONBOARDING (SMS / EMAIL + NEW PASSWORD) ==================== */}
                {!isSetup && mode === 'first_access_onboarding' && firstAccessUser && (
                  <div className="space-y-5" data-testid="first-access-onboarding-panel">
                    <div className="rounded-xl border border-[#C89B3C]/45 bg-[#FFFDF7] dark:bg-[#14233D] p-3.5 text-xs space-y-1">
                      <div className="font-extrabold text-[#0B1F3A] dark:text-[#E5BD59]">
                        Primeiro acesso — {firstAccessUser.nome}
                      </div>
                      <p className="text-[#4A5E7A] dark:text-[#C8D6EA] leading-relaxed">
                        O acesso ao Portal do Cliente será liberado somente após a confirmação da
                        sua identidade e definição da sua nova senha pessoal.
                      </p>
                    </div>

                    {/* Step 1: Identity confirmation via SMS or Email */}
                    {!firstAccessVerifiedProof ? (
                      <div className="space-y-4" data-testid="first-access-step-verify">
                        <div className="space-y-2">
                          <div className="text-xs font-extrabold uppercase tracking-wider text-[#0B1F3A] dark:text-[#E5BD59]">
                            1. Confirme sua identidade
                          </div>
                          {firstAccessChannels.length === 0 ? (
                            <div className="rounded-xl border border-rose-200 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/35 p-3 text-xs text-rose-800 dark:text-rose-200">
                              Não há celular ou e-mail válido registrado nesta conta. Solicite a
                              atualização dos dados de contato ao Auditor Master.
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 gap-2">
                              {firstAccessChannels.map((opt) => {
                                const selected = firstAccessChannel === opt.channel;
                                return (
                                  <button
                                    key={opt.channel}
                                    type="button"
                                    data-testid={`first-access-channel-${opt.channel}`}
                                    onClick={() => {
                                      setFirstAccessChannel(opt.channel);
                                      setFirstAccessChallengeToken('');
                                      setFirstAccessCode('');
                                      setFirstAccessDeliveryState({ status: 'idle', detail: '' });
                                      clearFeedback();
                                    }}
                                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition cursor-pointer ${
                                      selected
                                        ? 'border-[#C89B3C] bg-[#FFFDF7] dark:bg-[#152542] ring-2 ring-[#C89B3C]/20'
                                        : 'border-[#CBD7E8] dark:border-[#243B60] bg-white dark:bg-[#0B172A] hover:border-[#C89B3C]/60'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      {opt.channel === 'sms' ? (
                                        <Smartphone className="h-4 w-4 text-[#C89B3C] shrink-0" />
                                      ) : (
                                        <Mail className="h-4 w-4 text-[#C89B3C] shrink-0" />
                                      )}
                                      <div className="min-w-0">
                                        <div className="text-xs font-extrabold text-[#0B1F3A] dark:text-white">
                                          {opt.label}
                                        </div>
                                        <div className="text-[11px] font-mono text-[#4A5E7A] dark:text-[#9DB2CE] truncate">
                                          {opt.maskedDestination}
                                        </div>
                                      </div>
                                    </div>
                                    <span
                                      className={`h-4 w-4 rounded-full border-2 shrink-0 ${
                                        selected
                                          ? 'border-[#C89B3C] bg-[#C89B3C]'
                                          : 'border-slate-300 dark:border-slate-600'
                                      }`}
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {firstAccessChannels.length > 0 && (
                            <button
                              type="button"
                              disabled={loading || activeFirstAccessCooldownSec > 0}
                              data-testid="first-access-send-code-btn"
                              onClick={() => void handleFirstAccessSendCode()}
                              className="w-full min-h-[44px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] px-4 py-2.5 text-xs font-extrabold uppercase tracking-wide transition disabled:opacity-60 cursor-pointer"
                            >
                              {loading
                                ? 'Enviando código...'
                                : activeFirstAccessCooldownSec > 0
                                  ? `Reenviar código em ${activeFirstAccessCooldownSec}s`
                                  : firstAccessChallengeToken
                                    ? 'Reenviar código de verificação'
                                    : 'Enviar código de verificação'}
                            </button>
                          )}

                          {/* Option to validate a single-use 6-digit code issued directly by the Auditor Master */}
                          <button
                            type="button"
                            data-testid="first-access-master-code-toggle"
                            onClick={() => {
                              clearFeedback();
                              setFirstAccessMasterMode((prev) => !prev);
                              setFirstAccessCode('');
                            }}
                            className="w-full rounded-xl border border-[#D4A437]/55 bg-[#FFFDF7] dark:bg-[#0D1A2E] hover:bg-[#FFF7E2] dark:hover:bg-[#132440] text-[#7A560B] dark:text-[#F1CF7A] px-3.5 py-2.5 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2"
                          >
                            <KeyRound className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {firstAccessMasterMode
                                ? 'Ocultar campo de código do Auditor Master'
                                : 'Já recebi o código de confirmação do Auditor Master'}
                            </span>
                          </button>
                        </div>

                        {/* Honest delivery feedback (never simulates fake SMS/email delivery) */}
                        {firstAccessDeliveryState.status === 'provider_unconfigured' && (
                          <div
                            data-testid="first-access-provider-unconfigured"
                            className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-3.5 text-xs text-amber-950 dark:text-amber-100 space-y-1.5"
                          >
                            <div className="font-extrabold flex items-center gap-1.5">
                              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                              <span>Provedor externo não configurado neste ambiente</span>
                            </div>
                            <p className="leading-relaxed">{firstAccessDeliveryState.detail}</p>
                            <p className="text-[11px] opacity-90">
                              Por segurança, o sistema não simula códigos nem libera a alteração de
                              senha sem validação real. Você pode tentar o outro canal cadastrado ou
                              solicitar ao Auditor Master o <strong>código de confirmação de 1º acesso</strong>{' '}
                              em <em>Equipe e Auditoria → Liberações Externas</em> e informá-lo no botão acima.
                            </p>
                          </div>
                        )}

                        {firstAccessDeliveryState.status === 'failed' && (
                          <div
                            data-testid="first-access-delivery-failed"
                            className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 p-3.5 text-xs text-rose-900 dark:text-rose-200 space-y-1"
                          >
                            <div>
                              <strong>Falha no envio:</strong> {firstAccessDeliveryState.detail}
                            </div>
                            <div className="text-[11px] opacity-90">
                              Tente o outro canal cadastrado ou informe o código de confirmação
                              fornecido pelo Auditor Master.
                            </div>
                          </div>
                        )}

                        {((firstAccessDeliveryState.status === 'sent' && firstAccessChallengeToken) ||
                          firstAccessMasterMode) && (
                          <form
                            onSubmit={handleFirstAccessVerifyCode}
                            className="space-y-3 pt-2 border-t border-[#E3EAF4] dark:border-[#1E3558]"
                          >
                            <div
                              data-testid={
                                firstAccessMasterMode
                                  ? 'first-access-master-code-notice'
                                  : 'first-access-delivery-sent'
                              }
                              className="rounded-lg border border-emerald-200 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/35 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200"
                            >
                              {firstAccessMasterMode
                                ? 'Informe o código de 6 dígitos de uso único fornecido pelo Auditor Master (válido por 10 minutos).'
                                : firstAccessDeliveryState.detail}
                            </div>
                            <div>
                              <label htmlFor="first-access-otp" className={LABEL_CLASS}>
                                Código de verificação (6 dígitos) *
                              </label>
                              <input
                                id="first-access-otp"
                                data-testid="first-access-otp-input"
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={firstAccessCode}
                                onChange={(e) =>
                                  setFirstAccessCode(e.target.value.replace(/\D/g, ''))
                                }
                                placeholder="000000"
                                className={`${INPUT_CLASS} font-mono tracking-[0.35em] text-center text-base font-bold`}
                                required
                              />
                            </div>
                            <button
                              type="submit"
                              disabled={loading}
                              data-testid="first-access-verify-code-btn"
                              className="w-full min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 text-xs font-extrabold uppercase tracking-wide transition disabled:opacity-60 cursor-pointer"
                            >
                              {loading ? 'Validando código...' : 'Confirmar identidade'}
                            </button>
                          </form>
                        )}

                        {/* Locked password preview explaining mandatory gating */}
                        <div
                          data-testid="first-access-password-locked-notice"
                          className="rounded-xl border border-dashed border-[#CBD7E8] dark:border-[#243B60] bg-[#F7FAFE] dark:bg-[#091529] px-3.5 py-3 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] flex items-center gap-2"
                        >
                          <Lock className="h-3.5 w-3.5 shrink-0 text-[#9A6F10] dark:text-[#E5BD59]" />
                          <span>
                            <strong>Etapa 2 (Criar nova senha pessoal):</strong> desbloqueada
                            somente após a validação do código de confirmação acima.
                          </span>
                        </div>
                      </div>
                    ) : (
                      /* Step 2: Mandatory new strong personal password (unlocked ONLY after OTP verification) */
                      <form
                        onSubmit={handleFirstAccessPasswordSubmit}
                        data-testid="first-access-step-password"
                        className="space-y-4"
                      >
                        <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4" />
                          <span>2. Crie sua nova senha pessoal</span>
                        </div>

                        <div>
                          <label htmlFor="first-access-new-pass" className={LABEL_CLASS}>
                            Nova senha *
                          </label>
                          <div className="relative">
                            <input
                              id="first-access-new-pass"
                              data-testid="first-access-new-password-input"
                              type={showFirstAccessPassword ? 'text' : 'password'}
                              value={firstAccessNewPassword}
                              onChange={(e) => setFirstAccessNewPassword(e.target.value)}
                              placeholder="Mínimo 8 caracteres (letras e números)"
                              className={`${INPUT_CLASS} pr-10`}
                              autoComplete="new-password"
                              required
                            />
                            <button
                              type="button"
                              onClick={() => setShowFirstAccessPassword((p) => !p)}
                              aria-label={showFirstAccessPassword ? 'Ocultar senha' : 'Mostrar senha'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                            >
                              {showFirstAccessPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label htmlFor="first-access-confirm-pass" className={LABEL_CLASS}>
                            Confirmar nova senha *
                          </label>
                          <input
                            id="first-access-confirm-pass"
                            data-testid="first-access-confirm-password-input"
                            type={showFirstAccessPassword ? 'text' : 'password'}
                            value={firstAccessConfirmPassword}
                            onChange={(e) => setFirstAccessConfirmPassword(e.target.value)}
                            placeholder="Repita sua nova senha"
                            className={INPUT_CLASS}
                            autoComplete="new-password"
                            required
                          />
                        </div>

                        <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1E3558] bg-[#F7FAFE] dark:bg-[#091529] p-3 text-[11px] space-y-1">
                          <div className={firstAccessPasswordEval.checks.minLength ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-500'}>
                            {firstAccessPasswordEval.checks.minLength ? '✓' : '○'} Mínimo de 8 caracteres
                          </div>
                          <div className={firstAccessPasswordEval.checks.hasLetter && firstAccessPasswordEval.checks.hasNumber ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-500'}>
                            {firstAccessPasswordEval.checks.hasLetter && firstAccessPasswordEval.checks.hasNumber ? '✓' : '○'} Contém letras e números
                          </div>
                          <div className={firstAccessPasswordEval.checks.notDefault ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-rose-600 font-semibold'}>
                            {firstAccessPasswordEval.checks.notDefault ? '✓' : '✕'} Diferente da senha inicial padrão (123456)
                          </div>
                          <div className={firstAccessPasswordEval.checks.matches ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-500'}>
                            {firstAccessPasswordEval.checks.matches ? '✓' : '○'} Confirmação idêntica
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={loading || !firstAccessPasswordEval.ok}
                          data-testid="first-access-save-password-btn"
                          className="w-full min-h-[46px] rounded-xl bg-[#0B1F3A] hover:bg-[#132E54] dark:bg-[#C89B3C] dark:hover:bg-[#D4AF37] text-white dark:text-[#0B1F3A] py-2.5 px-4 text-sm font-extrabold transition disabled:opacity-60 cursor-pointer"
                        >
                          {loading ? 'Salvando nova senha...' : 'Salvar nova senha e acessar o portal'}
                        </button>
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
                        placeholder="Mínimo 8 caracteres (letras e números)"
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
