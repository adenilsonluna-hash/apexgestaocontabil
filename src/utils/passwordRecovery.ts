import {
  Client,
  LocalUser,
  PasswordRecoveryChannel,
  PasswordRevocationRequest,
  TeamMember,
  UserRole,
} from '../types/apex';
import { uid } from './format';
import { resolveUserCompanyBinding } from './teamAccess';
import { findAuthUserByIdentifier, normalizeDocIdentifier } from './users';

export interface ResolvedRecoveryProfile {
  authUser: LocalUser;
  teamMember?: TeamMember;
  email: string;
  phone: string;
  maskedEmail: string;
  maskedPhone: string;
  availableChannels: PasswordRecoveryChannel[];
}

export interface RevocationAuthorityCheck {
  allowed: boolean;
  error?: string;
  matchedRequest?: PasswordRevocationRequest;
}

export const normalizeRecoveryEmail = (raw?: string): string =>
  String(raw || '').trim().toLowerCase();

export const isValidRecoveryEmail = (raw?: string): boolean => {
  const clean = normalizeRecoveryEmail(raw);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
};

export const normalizeBrPhoneDigits = (raw?: string): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits.slice(2);
  }
  return digits;
};

export const isValidBrPhone = (raw?: string): boolean => {
  const digits = normalizeBrPhoneDigits(raw);
  return digits.length === 10 || digits.length === 11;
};

export const formatBrPhoneInput = (raw: string): string => {
  const d = normalizeBrPhoneDigits(raw).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

export const maskEmailForRecovery = (email?: string): string => {
  const clean = normalizeRecoveryEmail(email);
  if (!clean || !clean.includes('@')) return '';
  const [local, domain] = clean.split('@');
  const domainParts = domain.split('.');
  const domainMain = domainParts[0] || '';
  const domainTld = domainParts.slice(1).join('.');
  const visibleLocal = local.length <= 2 ? `${local[0] || '*'}***` : `${local.slice(0, 2)}***`;
  const visibleDomain =
    domainMain.length <= 2 ? `${domainMain[0] || '*'}***` : `${domainMain.slice(0, 2)}***`;
  return domainTld ? `${visibleLocal}@${visibleDomain}.${domainTld}` : `${visibleLocal}@${visibleDomain}`;
};

export const maskPhoneForRecovery = (phone?: string): string => {
  const d = normalizeBrPhoneDigits(phone);
  if (d.length < 8) return '';
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 3)}****-${d.slice(-4)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ****-${d.slice(-4)}`;
  }
  return `***-${d.slice(-4)}`;
};

const findTeamMemberForAuthUser = (
  authUser: LocalUser,
  team: readonly TeamMember[],
): TeamMember | undefined => {
  const normDoc = normalizeDocIdentifier(authUser.documento, authUser.docTipo);
  return team.find(
    (m) =>
      m.id === authUser.id ||
      m.user.trim().toLowerCase() === authUser.user.trim().toLowerCase() ||
      (normDoc && m.documento && normalizeDocIdentifier(m.documento, m.docTipo) === normDoc),
  );
};

export const resolveUserRecoveryProfile = (
  authUsers: readonly LocalUser[],
  team: readonly TeamMember[],
  rawIdentifier: string,
): ResolvedRecoveryProfile | null => {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) return null;

  let authUser = findAuthUserByIdentifier([...authUsers], trimmed, [...team]);

  // Fallback: match against TeamMember email/phone/cpf/login and bridge back to LocalUser
  if (!authUser) {
    const lower = trimmed.toLowerCase();
    const normDoc = normalizeDocIdentifier(trimmed);
    const phoneDigits = normalizeBrPhoneDigits(trimmed);
    const matchedMember = team.find((m) => {
      if (m.user.trim().toLowerCase() === lower) return true;
      if (normDoc && m.documento && normalizeDocIdentifier(m.documento, m.docTipo) === normDoc) {
        return true;
      }
      if (m.email && normalizeRecoveryEmail(m.email) === lower) return true;
      if (phoneDigits.length >= 10 && m.telefone && normalizeBrPhoneDigits(m.telefone) === phoneDigits) {
        return true;
      }
      return false;
    });
    if (matchedMember) {
      authUser = authUsers.find(
        (u) =>
          u.id === matchedMember.id ||
          u.user.trim().toLowerCase() === matchedMember.user.trim().toLowerCase(),
      );
    }
  }

  if (!authUser) return null;

  const teamMember = findTeamMemberForAuthUser(authUser, team);
  const email = normalizeRecoveryEmail(teamMember?.email || authUser.email);
  const phone = normalizeBrPhoneDigits(teamMember?.telefone || authUser.telefone);

  const availableChannels: PasswordRecoveryChannel[] = [];
  if (isValidRecoveryEmail(email)) availableChannels.push('email');
  if (isValidBrPhone(phone)) availableChannels.push('phone');

  return {
    authUser,
    teamMember,
    email,
    phone,
    maskedEmail: maskEmailForRecovery(email),
    maskedPhone: maskPhoneForRecovery(phone),
    availableChannels,
  };
};

export const matchesRegisteredRecoveryChannel = (
  profile: Pick<ResolvedRecoveryProfile, 'email' | 'phone'>,
  channel: PasswordRecoveryChannel,
  typedContact: string,
): boolean => {
  if (channel === 'email') {
    const target = normalizeRecoveryEmail(profile.email);
    const input = normalizeRecoveryEmail(typedContact);
    return Boolean(target && input && target === input);
  }
  const targetDigits = normalizeBrPhoneDigits(profile.phone);
  const inputDigits = normalizeBrPhoneDigits(typedContact);
  return Boolean(targetDigits.length >= 10 && inputDigits === targetDigits);
};

export const generateRevocationProtocol = (
  existing: readonly PasswordRevocationRequest[],
  nowMs = Date.now(),
): string => {
  const date = new Date(nowMs);
  const ym = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  const prefix = `REV-${ym}-`;
  let maxSeq = 0;
  for (const item of existing) {
    if (item.protocolo.startsWith(prefix)) {
      const seq = Number.parseInt(item.protocolo.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
};

export interface BuildRevocationRequestResult {
  ok: true;
  request: PasswordRevocationRequest;
  reusedExisting: boolean;
}

export interface BuildRevocationRequestError {
  ok: false;
  error: string;
}

export const buildPasswordRevocationRequest = (opts: {
  existingRequests: readonly PasswordRevocationRequest[];
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  clients: readonly Client[];
  officeName: string;
  identifier: string;
  motivo: string;
  contatoRetorno?: string;
  canalTentado?: PasswordRecoveryChannel | 'nenhum';
  nowMs?: number;
}): BuildRevocationRequestResult | BuildRevocationRequestError => {
  const cleanIdentifier = opts.identifier.trim();
  const cleanMotivo = opts.motivo.trim();
  if (!cleanIdentifier) {
    return {
      ok: false,
      error: 'Informe seu login, código (USR), CPF/CNPJ, e-mail ou celular cadastrado.',
    };
  }
  if (cleanMotivo.length < 8) {
    return {
      ok: false,
      error: 'Descreva brevemente o motivo da solicitação (mínimo de 8 caracteres).',
    };
  }

  const profile = resolveUserRecoveryProfile(opts.authUsers, opts.team, cleanIdentifier);
  if (!profile) {
    return {
      ok: false,
      error: 'Não encontramos nenhum usuário cadastrado com os dados informados.',
    };
  }
  if (profile.authUser.ativo === false || profile.teamMember?.ativo === false) {
    return {
      ok: false,
      error: 'Este usuário está desativado. Procure o Auditor Master do escritório.',
    };
  }

  // Reuse active pending request for the same user to avoid duplicate queue spam
  const existingPending = opts.existingRequests.find(
    (r) =>
      r.status === 'pendente' &&
      (r.targetUserId === profile.authUser.id ||
        r.targetLogin.toLowerCase() === profile.authUser.user.toLowerCase()),
  );
  if (existingPending) {
    return {
      ok: true,
      request: existingPending,
      reusedExisting: true,
    };
  }

  const binding = resolveUserCompanyBinding(
    profile.teamMember || profile.authUser,
    opts.clients,
    opts.officeName,
  );

  const nowMs = opts.nowMs ?? Date.now();
  const request: PasswordRevocationRequest = {
    id: uid(),
    protocolo: generateRevocationProtocol(opts.existingRequests, nowMs),
    targetUserId: profile.authUser.id,
    targetUserCode: profile.teamMember?.codigo || profile.authUser.codigo,
    targetUserName: profile.teamMember?.nome || profile.authUser.nome,
    targetLogin: profile.authUser.user,
    targetEmail: profile.email || undefined,
    targetPhone: profile.phone ? formatBrPhoneInput(profile.phone) : undefined,
    empresaId: binding.empresaId,
    empresaNome: binding.empresaNome,
    motivo: cleanMotivo.slice(0, 500),
    contatoRetorno: opts.contatoRetorno?.trim().slice(0, 140) || undefined,
    canalTentado: opts.canalTentado || 'nenhum',
    status: 'pendente',
    createdAt: nowMs,
  };

  return { ok: true, request, reusedExisting: false };
};

export const canActorRevokePassword = (opts: {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  requests: readonly PasswordRevocationRequest[];
  requestId?: string;
  targetUserId?: string;
}): RevocationAuthorityCheck => {
  if (opts.simulatedRole || !opts.isOriginalMaster || opts.actorRole !== 'auditor') {
    return {
      allowed: false,
      error: 'Somente o Auditor Master (em sessão real) pode revogar senhas de usuários.',
    };
  }

  const matchedRequest = opts.requests.find((r) => {
    if (r.status !== 'pendente') return false;
    if (opts.requestId && r.id === opts.requestId) return true;
    if (!opts.requestId && opts.targetUserId && r.targetUserId === opts.targetUserId) return true;
    return false;
  });

  if (!matchedRequest) {
    return {
      allowed: false,
      error:
        'A revogação de senha só pode ser executada mediante solicitação pendente registrada pelo usuário.',
    };
  }

  return { allowed: true, matchedRequest };
};

export const generateTemporaryPassword = (length = 10): string => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789@#';
  const bytes = new Uint8Array(Math.max(8, length));
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
};

export const applyRevocationDecision = (
  requests: readonly PasswordRevocationRequest[],
  opts: {
    requestId: string;
    decision: 'revogada' | 'recusada';
    resolvedBy: string;
    observacaoMaster?: string;
    nowMs?: number;
  },
): PasswordRevocationRequest[] => {
  const nowMs = opts.nowMs ?? Date.now();
  return requests.map((item) =>
    item.id === opts.requestId
      ? {
          ...item,
          status: opts.decision,
          resolvedAt: nowMs,
          resolvedBy: opts.resolvedBy,
          observacaoMaster: opts.observacaoMaster?.trim().slice(0, 300) || undefined,
        }
      : item,
  );
};

export const countPendingRevocationRequests = (
  requests?: readonly PasswordRevocationRequest[],
): number => (requests || []).filter((r) => r.status === 'pendente').length;
