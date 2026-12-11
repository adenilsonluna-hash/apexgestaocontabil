import {
  Client,
  LocalUser,
  MainView,
  PortalRequest,
  SystemModuleKey,
  TeamMember,
  UserRole,
} from '../types/apex';
import { formatCpf, onlyDigits, validateCpf } from './brDocuments';
import {
  EXTERNAL_USER_ALLOWED_ROLES,
  validateExternalUserLoginAvailability,
} from './externalUserOnboarding';
import {
  formatBrPhoneInput,
  isValidBrPhone,
  isValidRecoveryEmail,
  normalizeRecoveryEmail,
} from './passwordRecovery';
import { canUserAccessMainView, getFirstAllowedMainView } from './teamAccess';
import { normalizeDocIdentifier } from './users';

export type LoginIdentifierKind =
  | 'empty'
  | 'cpf'
  | 'cpf_invalid'
  | 'cpf_incomplete'
  | 'username';

export interface LoginIdentifierDetection {
  kind: LoginIdentifierKind;
  hint: string;
  normalizedValue: string;
  formattedCpf?: string;
  isValidCpf?: boolean;
}

export const GENERIC_LOGIN_ERROR = 'Usuário, CPF ou senha inválidos.';

/**
 * Normalizes a username entered in the login field by trimming spaces and
 * converting to lowercase. Rejects internal whitespace so full names cannot
 * be mistaken for a username.
 */
export const normalizeLoginUsername = (raw: string): string =>
  String(raw || '').trim().toLowerCase();

/**
 * Automatically detects whether the single "Usuário ou CPF" input contains a
 * Brazilian CPF (with or without punctuation/spaces) or a username.
 */
export const detectLoginIdentifier = (raw: string): LoginIdentifierDetection => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { kind: 'empty', hint: '', normalizedValue: '' };
  }

  const digits = onlyDigits(trimmed);
  const onlyCpfChars = /^[\d.\-\s]+$/.test(trimmed);

  if (onlyCpfChars && digits.length > 0) {
    if (digits.length === 11) {
      const valid = validateCpf(digits);
      const formatted = formatCpf(digits);
      if (valid) {
        return {
          kind: 'cpf',
          normalizedValue: digits,
          formattedCpf: formatted,
          isValidCpf: true,
          hint: `CPF válido (${formatted})`,
        };
      }
      return {
        kind: 'cpf_invalid',
        normalizedValue: digits,
        formattedCpf: formatted,
        isValidCpf: false,
        hint: 'CPF inválido. Verifique os 11 dígitos informados.',
      };
    }
    if (digits.length < 11) {
      return {
        kind: 'cpf_incomplete',
        normalizedValue: digits,
        hint: `CPF incompleto (${digits.length}/11 dígitos)`,
      };
    }
    return {
      kind: 'cpf_invalid',
      normalizedValue: digits,
      isValidCpf: false,
      hint: 'CPF inválido. Informe exatamente 11 dígitos.',
    };
  }

  const normalizedUsername = normalizeLoginUsername(trimmed);
  return {
    kind: 'username',
    normalizedValue: normalizedUsername,
    hint: '',
  };
};

export interface LoginUserResolutionResult {
  status: 'matched' | 'not_found' | 'invalid_cpf' | 'ambiguous';
  user?: LocalUser;
  matchedBy?: 'username' | 'cpf';
  error?: string;
}

const findLinkedTeamMember = (
  user: LocalUser,
  team: readonly TeamMember[],
): TeamMember | undefined => {
  const normUser = normalizeLoginUsername(user.user);
  return team.find(
    (m) => m.id === user.id || normalizeLoginUsername(m.user) === normUser,
  );
};

const getNormalizedUserCpf = (
  user: LocalUser,
  team: readonly TeamMember[],
): string => {
  const candidates = [
    { doc: user.documento, tipo: user.docTipo },
    (() => {
      const linked = findLinkedTeamMember(user, team);
      return linked ? { doc: linked.documento, tipo: linked.docTipo } : undefined;
    })(),
  ];

  for (const cand of candidates) {
    if (!cand?.doc) continue;
    if (cand.tipo === 'cnpj' || cand.tipo === 'outro') continue;
    const digits = normalizeDocIdentifier(cand.doc, 'cpf');
    if (digits.length === 11) {
      return digits;
    }
  }
  return '';
};

/**
 * Strict, unambiguous authentication lookup by ONLY:
 * 1) Unique normalized username (case-insensitive, trimmed — never full name)
 * 2) Valid Brazilian 11-digit CPF (with or without punctuation/spaces, checking
 *    both LocalUser and linked TeamMember records, never colliding with phone numbers)
 */
export const resolveLoginUserByUsernameOrCpf = (
  authUsers: readonly LocalUser[],
  team: readonly TeamMember[],
  rawIdentifier: string,
): LoginUserResolutionResult => {
  const trimmed = String(rawIdentifier || '').trim();
  if (!trimmed) {
    return { status: 'not_found', error: GENERIC_LOGIN_ERROR };
  }

  const detection = detectLoginIdentifier(trimmed);

  // 1. Numeric/CPF input path
  if (
    detection.kind === 'cpf' ||
    detection.kind === 'cpf_invalid' ||
    detection.kind === 'cpf_incomplete'
  ) {
    // Allow legacy numeric-only username match ONLY if exact unique username exists
    const exactNumericUsernameMatches = authUsers.filter(
      (u) => normalizeLoginUsername(u.user) === detection.normalizedValue,
    );
    if (exactNumericUsernameMatches.length === 1 && detection.kind !== 'cpf') {
      return {
        status: 'matched',
        user: exactNumericUsernameMatches[0],
        matchedBy: 'username',
      };
    }

    if (detection.kind === 'cpf_invalid' || detection.kind === 'cpf_incomplete') {
      return {
        status: 'invalid_cpf',
        error: 'CPF inválido. Verifique os 11 dígitos informados.',
      };
    }

    const cpfMatches = authUsers.filter(
      (u) => getNormalizedUserCpf(u, team) === detection.normalizedValue,
    );
    if (cpfMatches.length === 1) {
      return { status: 'matched', user: cpfMatches[0], matchedBy: 'cpf' };
    }
    if (cpfMatches.length > 1) {
      return { status: 'ambiguous', error: GENERIC_LOGIN_ERROR };
    }

    // Fallback: legacy account whose username itself was set to its valid CPF digits
    if (exactNumericUsernameMatches.length === 1) {
      return {
        status: 'matched',
        user: exactNumericUsernameMatches[0],
        matchedBy: 'cpf',
      };
    }

    return { status: 'not_found', error: GENERIC_LOGIN_ERROR };
  }

  // 2. Username path (never match by full name `nome`, never match if ambiguous)
  const normalizedUsername = detection.normalizedValue;
  if (!normalizedUsername || /\s/.test(normalizedUsername)) {
    return { status: 'not_found', error: GENERIC_LOGIN_ERROR };
  }

  const usernameMatches = authUsers.filter(
    (u) => normalizeLoginUsername(u.user) === normalizedUsername,
  );
  if (usernameMatches.length === 1) {
    return { status: 'matched', user: usernameMatches[0], matchedBy: 'username' };
  }
  if (usernameMatches.length > 1) {
    return { status: 'ambiguous', error: GENERIC_LOGIN_ERROR };
  }

  return { status: 'not_found', error: GENERIC_LOGIN_ERROR };
};

/**
 * Unified user lookup by username OR valid CPF (formatted/unformatted), checking both
 * LocalUser credentials and linked TeamMember records so legacy users whose CPF
 * was stored on TeamMember can also log in via CPF seamlessly.
 */
export const findAuthUserByLoginOrCpf = (
  authUsers: readonly LocalUser[],
  team: readonly TeamMember[],
  rawIdentifier: string,
): LocalUser | undefined => {
  const result = resolveLoginUserByUsernameOrCpf(authUsers, team, rawIdentifier);
  return result.status === 'matched' ? result.user : undefined;
};

/**
 * Checks whether a normalized CPF is already registered in active authUsers,
 * team members, or pending self-registration requests.
 */
export const findExistingCpfOwner = (opts: {
  cpf: string;
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  portalRequests: readonly PortalRequest[];
  ignoreUserId?: string;
  ignoreRequestId?: string;
}): {
  duplicate: boolean;
  source?: 'auth' | 'team' | 'pending_request' | 'complementation_request';
  ownerName?: string;
  requestProtocol?: string;
} => {
  const digits = onlyDigits(opts.cpf);
  if (digits.length !== 11) {
    return { duplicate: false };
  }

  const inAuth = opts.authUsers.find(
    (u) =>
      u.id !== opts.ignoreUserId &&
      u.documento &&
      normalizeDocIdentifier(u.documento, u.docTipo) === digits,
  );
  if (inAuth) {
    return { duplicate: true, source: 'auth', ownerName: inAuth.nome };
  }

  const inTeam = opts.team.find(
    (m) =>
      m.id !== opts.ignoreUserId &&
      m.documento &&
      normalizeDocIdentifier(m.documento, m.docTipo) === digits,
  );
  if (inTeam) {
    return { duplicate: true, source: 'team', ownerName: inTeam.nome };
  }

  const inOpenRequest = opts.portalRequests.find(
    (r) =>
      r.id !== opts.ignoreRequestId &&
      (r.status === 'pendente' ||
        r.status === 'em_analise' ||
        r.status === 'aguardando_complementacao') &&
      r.doc &&
      normalizeDocIdentifier(r.doc, 'cpf') === digits,
  );
  if (inOpenRequest) {
    return {
      duplicate: true,
      source:
        inOpenRequest.status === 'aguardando_complementacao'
          ? 'complementation_request'
          : 'pending_request',
      ownerName: inOpenRequest.nome,
      requestProtocol: inOpenRequest.protocolo,
    };
  }

  return { duplicate: false };
};

export interface SelfRegistrationInput {
  nome: string;
  cpf: string;
  email: string;
  telefone?: string;
  cargo?: string;
  username: string;
  password?: string;
  confirmPassword?: string;
  requirePassword?: boolean;
  /** Open text reference field: "Nome da empresa à qual deseja solicitar acesso" */
  empresaNome?: string;
  empresaInformada?: string;
  papelSugerido?: UserRole;
  ignoreRequestId?: string;
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  portalRequests: readonly PortalRequest[];
  clients?: readonly Client[];
}

export interface ValidatedSelfRegistration {
  nome: string;
  cpfFormatted: string;
  cpfDigits: string;
  email: string;
  telefoneFormatted: string;
  cargo: string;
  username: string;
  empresaNome: string;
  empresaInformada: string;
  papelSugerido: Exclude<UserRole, 'auditor'>;
}

export const validateSelfRegistrationInput = (
  input: SelfRegistrationInput,
): { ok: true; data: ValidatedSelfRegistration } | { ok: false; error: string } => {
  const nome = input.nome.trim();
  if (nome.length < 3) {
    return { ok: false, error: 'Informe seu nome completo (mínimo de 3 caracteres).' };
  }

  const cpfDigits = onlyDigits(input.cpf);
  if (cpfDigits.length !== 11 || !validateCpf(cpfDigits)) {
    return {
      ok: false,
      error: 'Informe um CPF válido (11 dígitos com dígitos verificadores válidos).',
    };
  }

  const cpfCheck = findExistingCpfOwner({
    cpf: cpfDigits,
    authUsers: input.authUsers,
    team: input.team,
    portalRequests: input.portalRequests,
    ignoreRequestId: input.ignoreRequestId,
  });
  if (cpfCheck.duplicate) {
    return {
      ok: false,
      error:
        cpfCheck.source === 'complementation_request'
          ? `Já existe uma solicitação aguardando dados complementares para este CPF${
              cpfCheck.requestProtocol ? ` (Protocolo ${cpfCheck.requestProtocol})` : ''
            }. Utilize a opção "Complementar solicitação" para atualizar o pedido original.`
          : cpfCheck.source === 'pending_request'
            ? `Já existe uma solicitação em aberto para este CPF${
                cpfCheck.requestProtocol ? ` (Protocolo ${cpfCheck.requestProtocol})` : ''
              } aguardando análise do Auditor Master.`
            : 'Este CPF já está vinculado a um usuário cadastrado no sistema. Utilize "Entrar" ou "Esqueci minha senha".',
    };
  }

  const rawUsername = input.username.trim();
  if (/^\d{11}$/.test(onlyDigits(rawUsername)) && /^[\d.\-\s]+$/.test(rawUsername)) {
    return {
      ok: false,
      error:
        'Escolha um nome de usuário com letras (ex.: mario ou joao.silva). Seu CPF já servirá como login alternativo.',
    };
  }

  const loginCheck = validateExternalUserLoginAvailability({
    login: rawUsername,
    authUsers: input.authUsers,
    team: input.team,
    portalRequests: input.portalRequests,
    ignoreRequestId: input.ignoreRequestId,
  });
  if (!loginCheck.ok) {
    return { ok: false, error: loginCheck.error || 'Nome de usuário indisponível.' };
  }

  const email = normalizeRecoveryEmail(input.email);
  if (!isValidRecoveryEmail(email)) {
    return {
      ok: false,
      error: 'Informe um e-mail válido para notificação e confirmação de identidade no primeiro acesso.',
    };
  }

  const telefoneRaw = (input.telefone || '').trim();
  if (!telefoneRaw || !isValidBrPhone(telefoneRaw)) {
    return {
      ok: false,
      error: 'Informe um número de celular válido com DDD (10 ou 11 dígitos) para confirmação de identidade via SMS.',
    };
  }

  if (input.requirePassword) {
    const pwd = input.password || '';
    const confirm = input.confirmPassword || '';
    if (pwd.length < 6) {
      return { ok: false, error: 'A senha deve conter no mínimo 6 caracteres.' };
    }
    if (pwd !== confirm) {
      return { ok: false, error: 'A confirmação de senha não confere.' };
    }
  }

  // Strictly open reference text field — NEVER lists or auto-matches registered companies!
  const empresaInformada = (input.empresaInformada ?? input.empresaNome ?? '').trim();
  if (empresaInformada.length < 3) {
    return {
      ok: false,
      error: 'Informe o nome da empresa à qual deseja solicitar acesso (mínimo de 3 caracteres).',
    };
  }

  const allowedRoleValues = new Set(EXTERNAL_USER_ALLOWED_ROLES.map((r) => r.value));
  const safeRole: Exclude<UserRole, 'auditor'> =
    input.papelSugerido &&
    input.papelSugerido !== 'auditor' &&
    allowedRoleValues.has(input.papelSugerido as Exclude<UserRole, 'auditor'>)
      ? (input.papelSugerido as Exclude<UserRole, 'auditor'>)
      : 'basico';

  return {
    ok: true,
    data: {
      nome,
      cpfFormatted: formatCpf(cpfDigits),
      cpfDigits,
      email,
      telefoneFormatted: formatBrPhoneInput(telefoneRaw),
      cargo: (input.cargo || '').trim() || 'Usuário da Empresa',
      username: loginCheck.normalizedLogin,
      empresaNome: empresaInformada,
      empresaInformada,
      papelSugerido: safeRole,
    },
  };
};

export interface FirstMasterSetupInput {
  nome: string;
  cpf: string;
  username: string;
  email: string;
  telefone?: string;
  password: string;
  confirmPassword: string;
}

export const validateFirstMasterSetupInput = (
  input: FirstMasterSetupInput,
):
  | {
      ok: true;
      data: {
        nome: string;
        cpfFormatted: string;
        username: string;
        email: string;
        telefoneFormatted: string;
      };
    }
  | { ok: false; error: string } => {
  const nome = input.nome.trim();
  if (nome.length < 3) {
    return { ok: false, error: 'Informe o nome completo do Auditor Master.' };
  }

  const cpfDigits = onlyDigits(input.cpf);
  if (cpfDigits.length !== 11 || !validateCpf(cpfDigits)) {
    return {
      ok: false,
      error: 'Informe um CPF válido (11 dígitos) para permitir acesso por usuário ou CPF.',
    };
  }

  const username = input.username.trim().toLowerCase().replace(/\s+/g, '');
  if (username.length < 3 || !/^[a-z0-9._@-]+$/.test(username)) {
    return {
      ok: false,
      error: 'Informe um nome de usuário válido (mínimo 3 caracteres, sem espaços).',
    };
  }

  const email = normalizeRecoveryEmail(input.email);
  if (!isValidRecoveryEmail(email)) {
    return {
      ok: false,
      error: 'Informe um e-mail válido para recuperação segura de senha.',
    };
  }

  const telefoneRaw = (input.telefone || '').trim();
  if (telefoneRaw && !isValidBrPhone(telefoneRaw)) {
    return {
      ok: false,
      error: 'Informe um celular/WhatsApp válido com DDD ou deixe o campo em branco.',
    };
  }

  if (input.password.length < 6) {
    return { ok: false, error: 'A senha deve conter no mínimo 6 caracteres.' };
  }
  if (input.password !== input.confirmPassword) {
    return { ok: false, error: 'A confirmação de senha não confere.' };
  }

  return {
    ok: true,
    data: {
      nome,
      cpfFormatted: formatCpf(cpfDigits),
      username,
      email,
      telefoneFormatted: telefoneRaw ? formatBrPhoneInput(telefoneRaw) : '',
    },
  };
};

/**
 * Resolves the ideal landing workspace view after authentication based on the
 * user's role, company isolation binding, and granted modules.
 */
export const resolvePostLoginMainView = (opts: {
  role: UserRole;
  isOriginalMaster: boolean;
  isCompanyRestricted: boolean;
  allowedModules: SystemModuleKey[];
}): MainView => {
  const accessCtx = {
    effectiveRole: opts.role,
    isOriginalMaster: opts.isOriginalMaster,
    allowedModules: opts.allowedModules,
    isCompanyRestricted: opts.isCompanyRestricted,
  };

  if (opts.role === 'auditor' && !opts.isCompanyRestricted) {
    return 'painel';
  }

  // External client users with basic/client-area profile land directly in Área do Cliente
  if (
    opts.isCompanyRestricted &&
    (opts.role === 'basico' || opts.role === 'comum') &&
    canUserAccessMainView('area', accessCtx)
  ) {
    return 'area';
  }

  if (canUserAccessMainView('painel', accessCtx)) {
    return 'painel';
  }

  const rolePreferredView: Partial<Record<UserRole, MainView>> = {
    financeiro: 'fin',
    rh: 'pessoal',
    contador: 'contabil',
    funcionario: 'area',
    basico: 'area',
    comum: 'area',
  };

  const preferred = rolePreferredView[opts.role];
  if (preferred && canUserAccessMainView(preferred, accessCtx)) {
    return preferred;
  }

  return getFirstAllowedMainView(accessCtx);
};
