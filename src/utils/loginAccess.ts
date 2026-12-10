import {
  Client,
  LocalUser,
  MainView,
  PortalRequest,
  SystemModuleKey,
  TeamMember,
  UserRole,
} from '../types/apex';
import { formatCnpj, formatCpf, onlyDigits, validateCnpj, validateCpf } from './brDocuments';
import {
  EXTERNAL_USER_ALLOWED_ROLES,
  isExternalClientCompany,
  validateExternalUserLoginAvailability,
} from './externalUserOnboarding';
import {
  formatBrPhoneInput,
  isValidBrPhone,
  isValidRecoveryEmail,
  normalizeRecoveryEmail,
} from './passwordRecovery';
import { canUserAccessMainView, getFirstAllowedMainView } from './teamAccess';
import { findAuthUserByIdentifier, normalizeDocIdentifier } from './users';

export type LoginIdentifierKind =
  | 'empty'
  | 'cpf'
  | 'cpf_incomplete'
  | 'username'
  | 'email'
  | 'code';

export interface LoginIdentifierDetection {
  kind: LoginIdentifierKind;
  hint: string;
  formattedCpf?: string;
  isValidCpf?: boolean;
}

/**
 * Detects whether the text entered in the login field is a CPF (with or without
 * punctuation), a username, a user code (USR-xxxx), or an e-mail address.
 */
export const detectLoginIdentifier = (raw: string): LoginIdentifierDetection => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { kind: 'empty', hint: '' };
  }

  if (trimmed.includes('@')) {
    return {
      kind: 'email',
      hint: 'Identificado como e-mail cadastrado',
    };
  }

  if (/^usr[-\s]?\d{2,}$/i.test(trimmed)) {
    return {
      kind: 'code',
      hint: 'Identificado como código de usuário',
    };
  }

  const digits = onlyDigits(trimmed);
  const onlyCpfChars = /^[\d.\-\s]+$/.test(trimmed);

  if (onlyCpfChars && digits.length > 0) {
    if (digits.length === 11) {
      const valid = validateCpf(digits);
      const formatted = formatCpf(digits);
      return {
        kind: 'cpf',
        formattedCpf: formatted,
        isValidCpf: valid,
        hint: valid
          ? `Identificado como CPF (${formatted})`
          : `Identificado como CPF de 11 dígitos (${formatted})`,
      };
    }
    if (digits.length < 11) {
      return {
        kind: 'cpf_incomplete',
        hint: `Digitando CPF (${digits.length}/11 dígitos) — informe os 11 números ou seu usuário`,
      };
    }
  }

  return {
    kind: 'username',
    hint: `Identificado como nome de usuário (${trimmed.toLowerCase()})`,
  };
};

/**
 * Unified user lookup by username OR CPF (formatted/unformatted), checking both
 * LocalUser credentials and linked TeamMember records so legacy users whose CPF
 * was stored on TeamMember can also log in via CPF seamlessly.
 */
export const findAuthUserByLoginOrCpf = (
  authUsers: readonly LocalUser[],
  team: readonly TeamMember[],
  rawIdentifier: string,
): LocalUser | undefined => {
  return findAuthUserByIdentifier([...authUsers], rawIdentifier, [...team]);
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
}): { duplicate: boolean; source?: 'auth' | 'team' | 'pending_request'; ownerName?: string } => {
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

  const inPending = opts.portalRequests.find(
    (r) =>
      r.id !== opts.ignoreRequestId &&
      r.status === 'pendente' &&
      r.doc &&
      normalizeDocIdentifier(r.doc, 'cpf') === digits,
  );
  if (inPending) {
    return { duplicate: true, source: 'pending_request', ownerName: inPending.nome };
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
  password: string;
  confirmPassword: string;
  empresaId?: string;
  empresaNome?: string;
  empresaCnpj?: string;
  papelSugerido?: UserRole;
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  portalRequests: readonly PortalRequest[];
  clients: readonly Client[];
}

export interface ValidatedSelfRegistration {
  nome: string;
  cpfFormatted: string;
  cpfDigits: string;
  email: string;
  telefoneFormatted: string;
  cargo: string;
  username: string;
  empresaId?: string;
  empresaNome: string;
  empresaDoc: string;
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
  });
  if (cpfCheck.duplicate) {
    return {
      ok: false,
      error:
        cpfCheck.source === 'pending_request'
          ? 'Já existe uma solicitação pendente com este CPF aguardando liberação do Auditor Master.'
          : 'Este CPF já está vinculado a um usuário cadastrado no sistema. Utilize "Entrar" ou "Esqueci minha senha".',
    };
  }

  const rawUsername = input.username.trim();
  if (/^\d{11}$/.test(onlyDigits(rawUsername)) && /^[\d.\-\s]+$/.test(rawUsername)) {
    return {
      ok: false,
      error: 'Escolha um nome de usuário com letras (ex.: mario ou joao.silva). Seu CPF já servirá como login alternativo.',
    };
  }

  const loginCheck = validateExternalUserLoginAvailability({
    login: rawUsername,
    authUsers: input.authUsers,
    team: input.team,
    portalRequests: input.portalRequests,
  });
  if (!loginCheck.ok) {
    return { ok: false, error: loginCheck.error || 'Nome de usuário indisponível.' };
  }

  const email = normalizeRecoveryEmail(input.email);
  if (!isValidRecoveryEmail(email)) {
    return {
      ok: false,
      error: 'Informe um e-mail válido para recuperação de senha e confirmação do cadastro.',
    };
  }

  const telefoneRaw = (input.telefone || '').trim();
  if (telefoneRaw && !isValidBrPhone(telefoneRaw)) {
    return {
      ok: false,
      error: 'Informe um celular/WhatsApp válido com DDD (10 ou 11 dígitos) ou deixe em branco.',
    };
  }

  if (input.password.length < 6) {
    return { ok: false, error: 'A senha deve conter no mínimo 6 caracteres.' };
  }
  if (input.password !== input.confirmPassword) {
    return { ok: false, error: 'A confirmação de senha não confere.' };
  }

  const externalClients = input.clients.filter(isExternalClientCompany);
  const selectedCompany = input.empresaId
    ? externalClients.find((c) => c.id === input.empresaId)
    : undefined;

  let empresaNome = selectedCompany?.nome || (input.empresaNome || '').trim();
  let empresaDoc = selectedCompany?.doc || (input.empresaCnpj || '').trim();

  if (!selectedCompany) {
    if (empresaNome.length < 3) {
      return {
        ok: false,
        error:
          externalClients.length > 0
            ? 'Selecione a empresa vinculada ou informe o nome da empresa solicitante.'
            : 'Informe o nome da empresa à qual seu acesso será vinculado.',
      };
    }
    const cnpjDigits = onlyDigits(empresaDoc);
    if (cnpjDigits.length > 0) {
      if (cnpjDigits.length === 14 && !validateCnpj(cnpjDigits)) {
        return { ok: false, error: 'O CNPJ informado para a empresa não é válido.' };
      }
      if (cnpjDigits.length === 14) {
        empresaDoc = formatCnpj(cnpjDigits);
      }
    }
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
      telefoneFormatted: telefoneRaw ? formatBrPhoneInput(telefoneRaw) : '',
      cargo: (input.cargo || '').trim() || 'Usuário da Empresa',
      username: loginCheck.normalizedLogin,
      empresaId: selectedCompany?.id,
      empresaNome,
      empresaDoc,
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
