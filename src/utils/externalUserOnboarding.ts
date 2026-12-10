import {
  Client,
  LocalUser,
  PortalPermissions,
  PortalRequest,
  SystemModuleKey,
  TeamMember,
  UserRole,
} from '../types/apex';
import { onlyDigits } from './brDocuments';
import { generateNextUserCode } from './entityCodes';
import { DEFAULT_PERMISSIONS, DEFAULT_STAFF_PERMISSIONS } from './finance';
import { todayIso, uid } from './format';
import { ensurePortalToken } from './portalAccess';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import {
  DEFAULT_MODULES_BY_ROLE,
  normalizeAllowedModules,
  syncStaffPermissionsFromAccess,
} from './teamAccess';
import { mergeMemberIntoAuthUsers, normalizeDocIdentifier } from './users';

export const EXTERNAL_USER_ALLOWED_ROLES: Array<{
  value: Exclude<UserRole, 'auditor'>;
  label: string;
  summary: string;
}> = [
  {
    value: 'basico',
    label: 'Usuário da Empresa (Área do Cliente)',
    summary: 'Acesso à Área do Cliente, documentos, guias e agenda da própria empresa',
  },
  {
    value: 'financeiro',
    label: 'Financeiro da Empresa',
    summary: 'Contas a receber, pagar, baixas, relatórios e Área do Cliente da própria empresa',
  },
  {
    value: 'rh',
    label: 'Departamento Pessoal / RH da Empresa',
    summary: 'Colaboradores, folhas, solicitações de DP e Área do Cliente da própria empresa',
  },
  {
    value: 'funcionario',
    label: 'Operacional da Empresa',
    summary: 'Rotinas diárias, atendimento, financeiro e Área do Cliente da própria empresa',
  },
  {
    value: 'admin',
    label: 'Gestor da Empresa',
    summary: 'Acesso amplo aos módulos empresariais permitidos, isolado à própria empresa',
  },
];

export const isExternalClientCompany = (client: Pick<Client, 'id' | 'isSelfOffice'>): boolean =>
  client.id !== SELF_OFFICE_CLIENT_ID && !client.isSelfOffice;

export const canActorApproveExternalUser = (opts: {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
}): { allowed: boolean; error?: string } => {
  if (opts.simulatedRole || !opts.isOriginalMaster || opts.actorRole !== 'auditor') {
    return {
      allowed: false,
      error:
        'Somente o Auditor Master (em sessão real) pode liberar usuários externos e vinculá-los à empresa solicitante.',
    };
  }
  return { allowed: true };
};

export const generateExternalUserRequestProtocol = (
  existing: readonly PortalRequest[],
  nowMs = Date.now(),
): string => {
  const date = new Date(nowMs);
  const ym = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  const prefix = `EXT-${ym}-`;
  let maxSeq = 0;
  for (const item of existing) {
    if (item.protocolo?.startsWith(prefix)) {
      const seq = Number.parseInt(item.protocolo.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
};

export const resolveTargetCompanyForExternalRequest = (
  request: Pick<PortalRequest, 'cli' | 'empresaOrigemLinkId' | 'empresaDoc' | 'empresa'>,
  clients: readonly Client[],
): Client | null => {
  const externalClients = clients.filter(isExternalClientCompany);

  const explicitId = request.cli || request.empresaOrigemLinkId;
  if (explicitId) {
    const byId = externalClients.find((c) => c.id === explicitId);
    if (byId) return byId;
  }

  const reqDigits = onlyDigits(request.empresaDoc || '');
  if (reqDigits.length >= 11) {
    const byDoc = externalClients.find((c) => onlyDigits(c.doc || '') === reqDigits);
    if (byDoc) return byDoc;
  }

  const cleanName = (request.empresa || '').trim().toLowerCase();
  if (cleanName.length >= 3) {
    const byName = externalClients.find((c) => c.nome.trim().toLowerCase() === cleanName);
    if (byName) return byName;
  }

  return null;
};

export const validateExternalUserLoginAvailability = (opts: {
  login: string;
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  portalRequests: readonly PortalRequest[];
  ignoreRequestId?: string;
}): { ok: boolean; normalizedLogin: string; error?: string } => {
  const normalizedLogin = opts.login
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');

  if (normalizedLogin.length < 3) {
    return {
      ok: false,
      normalizedLogin,
      error: 'Informe um login de acesso com pelo menos 3 caracteres (sem espaços).',
    };
  }

  if (!/^[a-z0-9._@-]+$/.test(normalizedLogin)) {
    return {
      ok: false,
      normalizedLogin,
      error: 'O login deve conter apenas letras, números, ponto (.), traço (-), sublinhado (_) ou @.',
    };
  }

  const usedInAuth = opts.authUsers.some(
    (u) => u.user.trim().toLowerCase() === normalizedLogin,
  );
  const usedInTeam = opts.team.some(
    (m) => m.user.trim().toLowerCase() === normalizedLogin,
  );
  const usedInPendingReq = opts.portalRequests.some(
    (r) =>
      r.id !== opts.ignoreRequestId &&
      r.status === 'pendente' &&
      r.loginDesejado?.trim().toLowerCase() === normalizedLogin,
  );

  if (usedInAuth || usedInTeam || usedInPendingReq) {
    return {
      ok: false,
      normalizedLogin,
      error: `O login "${normalizedLogin}" já está em uso ou aguardando liberação. Escolha outro login.`,
    };
  }

  return { ok: true, normalizedLogin };
};

export const findPendingOrBlockedExternalRequestByIdentifier = (
  requests: readonly PortalRequest[],
  rawIdentifier: string,
): PortalRequest | undefined => {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const normDoc = normalizeDocIdentifier(trimmed);

  return requests.find((r) => {
    if (r.status === 'aprovado') return false;
    if (r.loginDesejado && r.loginDesejado.trim().toLowerCase() === lower) return true;
    if (r.email && r.email.trim().toLowerCase() === lower) return true;
    if (normDoc && r.doc && normalizeDocIdentifier(r.doc, 'cpf') === normDoc) return true;
    return false;
  });
};

export const countPendingExternalUserRequests = (
  requests?: readonly PortalRequest[],
): number => (requests || []).filter((r) => r.status === 'pendente').length;

export interface ApproveExternalUserInput {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  masterName: string;
  request: PortalRequest;
  targetCompanyId: string;
  assignedRole: UserRole;
  assignedModules?: SystemModuleKey[];
  portalPermissions?: PortalPermissions;
  observacaoMaster?: string;
  fallbackCredentials?: { salt: string; h: string; mustChangePassword?: boolean };
  clients: readonly Client[];
  team: readonly TeamMember[];
  authUsers: readonly LocalUser[];
  portalRequests: readonly PortalRequest[];
  nowDateIso?: string;
}

export interface ApproveExternalUserSuccess {
  ok: true;
  company: Client;
  member: TeamMember;
  nextClients: Client[];
  nextTeam: TeamMember[];
  nextAuthUsers: LocalUser[];
  nextPortalRequests: PortalRequest[];
  usedTemporaryPassword: boolean;
}

export interface ApproveExternalUserFailure {
  ok: false;
  error: string;
}

export const approveExternalUserRequest = (
  opts: ApproveExternalUserInput,
): ApproveExternalUserSuccess | ApproveExternalUserFailure => {
  const authCheck = canActorApproveExternalUser({
    actorRole: opts.actorRole,
    isOriginalMaster: opts.isOriginalMaster,
    simulatedRole: opts.simulatedRole,
  });
  if (!authCheck.allowed) {
    return { ok: false, error: authCheck.error || 'Ação não autorizada.' };
  }

  const company = opts.clients.find((c) => c.id === opts.targetCompanyId);
  if (!company) {
    return {
      ok: false,
      error: 'Selecione a empresa cliente à qual este usuário externo será vinculado.',
    };
  }
  if (!isExternalClientCompany(company)) {
    return {
      ok: false,
      error:
        'Usuários externos cadastrados pelo Portal do Cliente devem ser vinculados a uma empresa cliente (não ao escritório interno APEX).',
    };
  }

  const safeRole: Exclude<UserRole, 'auditor'> =
    opts.assignedRole === 'auditor' ? 'admin' : opts.assignedRole;

  const baseModules =
    opts.assignedModules && opts.assignedModules.length > 0
      ? opts.assignedModules
      : opts.request.allowedModulesSugeridos && opts.request.allowedModulesSugeridos.length > 0
        ? opts.request.allowedModulesSugeridos
        : DEFAULT_MODULES_BY_ROLE[safeRole] || DEFAULT_MODULES_BY_ROLE.basico;

  const normalizedModules = normalizeAllowedModules(baseModules, safeRole, true);
  const roleDefaults = DEFAULT_STAFF_PERMISSIONS[safeRole] || DEFAULT_STAFF_PERMISSIONS.basico;
  const syncedPerms = syncStaffPermissionsFromAccess(
    safeRole,
    normalizedModules,
    roleDefaults,
    true,
  );

  const desiredLogin = (
    opts.request.loginDesejado ||
    opts.request.email ||
    opts.request.nome.toLowerCase().replace(/[^a-z0-9]+/g, '.')
  )
    .trim()
    .toLowerCase();

  const existingMember = opts.team.find(
    (m) =>
      (opts.request.approvedUserId && m.id === opts.request.approvedUserId) ||
      m.user.trim().toLowerCase() === desiredLogin,
  );

  const memberId = existingMember?.id || opts.request.approvedUserId || uid();
  const assignedCode =
    existingMember?.codigo ||
    opts.request.approvedUserCode ||
    generateNextUserCode([...opts.team], [...opts.authUsers]);

  const today = opts.nowDateIso || todayIso();
  const member: TeamMember = {
    id: memberId,
    codigo: assignedCode,
    nome: opts.request.nome.trim(),
    docTipo: 'cpf',
    documento: opts.request.doc?.trim() || '',
    user: desiredLogin,
    email: opts.request.email?.trim().toLowerCase() || '',
    telefone: opts.request.tel?.trim() || '',
    cargo: opts.request.cargo?.trim() || `Usuário Externo — ${company.nome}`,
    papel: safeRole,
    empresaId: company.id,
    allowedModules: normalizedModules,
    ativo: true,
    isAccountant: false,
    permissions: syncedPerms,
    ultimoAcesso: existingMember?.ultimoAcesso || 0,
    criadoEm: existingMember?.criadoEm || today,
  };

  const credentials =
    opts.request.passwordSalt && opts.request.passwordHash
      ? {
          salt: opts.request.passwordSalt,
          h: opts.request.passwordHash,
          mustChangePassword: false,
        }
      : opts.fallbackCredentials;

  if (!credentials) {
    return {
      ok: false,
      error:
        'Esta solicitação antiga não possui senha cadastrada. Gere uma senha temporária para concluir a liberação.',
    };
  }

  const usedTemporaryPassword = !(opts.request.passwordSalt && opts.request.passwordHash);

  const nextTeam = existingMember
    ? opts.team.map((m) => (m.id === existingMember.id ? member : m))
    : [...opts.team, member];

  const nextAuthUsers = mergeMemberIntoAuthUsers([...opts.authUsers], member, credentials);

  const resolvedToken = ensurePortalToken(opts.request.portalToken || company.pt?.token);
  const resolvedPortalPerms: PortalPermissions = {
    ...DEFAULT_PERMISSIONS,
    ...(company.pt?.p || {}),
    ...(opts.portalPermissions || opts.request.perm || {}),
  };

  const nextClients = opts.clients.map((c) =>
    c.id === company.id
      ? {
          ...c,
          pt: {
            on: true,
            token: resolvedToken,
            p: resolvedPortalPerms,
          },
        }
      : c,
  );

  const nextPortalRequests = opts.portalRequests.map((r) =>
    r.id === opts.request.id
      ? {
          ...r,
          status: 'aprovado' as const,
          cli: company.id,
          empresa: company.nome,
          empresaDoc: company.doc || r.empresaDoc,
          approvedUserId: member.id,
          approvedUserCode: assignedCode,
          papelSugerido: safeRole,
          allowedModulesSugeridos: normalizedModules,
          perm: resolvedPortalPerms,
          portalToken: resolvedToken,
          por: opts.masterName,
          em: today,
          observacaoMaster: opts.observacaoMaster?.trim().slice(0, 300) || undefined,
        }
      : r,
  );

  return {
    ok: true,
    company,
    member,
    nextClients,
    nextTeam,
    nextAuthUsers,
    nextPortalRequests,
    usedTemporaryPassword,
  };
};

export const blockExternalUserRequest = (opts: {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  masterName: string;
  request: PortalRequest;
  observacaoMaster?: string;
  team: readonly TeamMember[];
  authUsers: readonly LocalUser[];
  portalRequests: readonly PortalRequest[];
  nowDateIso?: string;
}):
  | {
      ok: true;
      nextTeam: TeamMember[];
      nextAuthUsers: LocalUser[];
      nextPortalRequests: PortalRequest[];
    }
  | { ok: false; error: string } => {
  const authCheck = canActorApproveExternalUser({
    actorRole: opts.actorRole,
    isOriginalMaster: opts.isOriginalMaster,
    simulatedRole: opts.simulatedRole,
  });
  if (!authCheck.allowed) {
    return { ok: false, error: authCheck.error || 'Ação não autorizada.' };
  }

  const today = opts.nowDateIso || todayIso();
  const targetUserId = opts.request.approvedUserId;
  const targetLogin = opts.request.loginDesejado?.trim().toLowerCase();

  const nextTeam = opts.team.map((m) =>
    (targetUserId && m.id === targetUserId) ||
    (targetLogin && m.user.trim().toLowerCase() === targetLogin)
      ? { ...m, ativo: false }
      : m,
  );

  const nextAuthUsers = opts.authUsers.map((u) =>
    (targetUserId && u.id === targetUserId) ||
    (targetLogin && u.user.trim().toLowerCase() === targetLogin)
      ? { ...u, ativo: false }
      : u,
  );

  const nextPortalRequests = opts.portalRequests.map((r) =>
    r.id === opts.request.id
      ? {
          ...r,
          status: 'bloqueado' as const,
          por: opts.masterName,
          em: today,
          observacaoMaster: opts.observacaoMaster?.trim().slice(0, 300) || undefined,
        }
      : r,
  );

  return { ok: true, nextTeam, nextAuthUsers, nextPortalRequests };
};
