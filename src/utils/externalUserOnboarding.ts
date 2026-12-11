import {
  Client,
  DeliveryAttemptRecord,
  LocalUser,
  PortalPermissions,
  PortalRequest,
  PortalRequestHistoryEvent,
  PortalRequestStatus,
  SystemModuleKey,
  TeamMember,
  UserRole,
} from '../types/apex';
import { formatCpf, onlyDigits, validateCpf } from './brDocuments';
import { generateNextUserCode } from './entityCodes';
import { DEFAULT_PERMISSIONS, DEFAULT_STAFF_PERMISSIONS } from './finance';
import { todayIso, uid } from './format';
import {
  formatBrPhoneInput,
  isValidBrPhone,
  isValidRecoveryEmail,
  normalizeRecoveryEmail,
} from './passwordRecovery';
import { ensurePortalToken } from './portalAccess';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import {
  DEFAULT_MODULES_BY_ROLE,
  normalizeAllowedModules,
  syncStaffPermissionsFromAccess,
} from './teamAccess';
import { mergeMemberIntoAuthUsers, normalizeDocIdentifier } from './users';

export const PORTAL_CLIENT_REQUEST_LABEL =
  'Solicitação de Cadastro de Usuário – Portal do Cliente';

export type CanonicalPortalRequestStatus =
  | 'pendente'
  | 'em_analise'
  | 'aguardando_complementacao'
  | 'aprovado'
  | 'indeferido';

export const normalizePortalRequestStatus = (
  status?: PortalRequestStatus,
): CanonicalPortalRequestStatus => {
  if (status === 'bloqueado' || status === 'indeferido') return 'indeferido';
  if (status === 'em_analise') return 'em_analise';
  if (status === 'aguardando_complementacao') return 'aguardando_complementacao';
  if (status === 'aprovado') return 'aprovado';
  return 'pendente';
};

export const PORTAL_REQUEST_STATUS_META: Record<
  CanonicalPortalRequestStatus,
  { label: string; shortLabel: string; tone: 'warning' | 'info' | 'success' | 'danger' }
> = {
  pendente: {
    label: 'Pendente de análise',
    shortLabel: 'Pendente',
    tone: 'warning',
  },
  em_analise: {
    label: 'Em análise',
    shortLabel: 'Em análise',
    tone: 'info',
  },
  aguardando_complementacao: {
    label: 'Aguardando dados complementares',
    shortLabel: 'Aguard. dados',
    tone: 'warning',
  },
  aprovado: {
    label: 'Aprovada',
    shortLabel: 'Aprovada',
    tone: 'success',
  },
  indeferido: {
    label: 'Indeferida',
    shortLabel: 'Indeferida',
    tone: 'danger',
  },
};

export const isOpenPortalRequestStatus = (status?: PortalRequestStatus): boolean => {
  const normalized = normalizePortalRequestStatus(status);
  return (
    normalized === 'pendente' ||
    normalized === 'em_analise' ||
    normalized === 'aguardando_complementacao'
  );
};

export const getPortalRequestCategoryLabel = (
  req: Pick<PortalRequest, 'categoriaSolicitacao' | 'tipoSolicitacao'>,
): string => {
  if (
    req.categoriaSolicitacao === 'portal_cliente_cadastro' ||
    req.tipoSolicitacao === 'usuario_externo' ||
    !req.categoriaSolicitacao
  ) {
    return PORTAL_CLIENT_REQUEST_LABEL;
  }
  return 'Liberação Externa';
};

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
        'Somente o Auditor Master (em sessão real) pode analisar, solicitar complementação, aprovar ou indeferir solicitações de acesso externo.',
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

export const buildPortalRequestEvent = (opts: {
  tipo: PortalRequestHistoryEvent['tipo'];
  ator: string;
  descricao: string;
  statusAnterior?: PortalRequestStatus;
  statusNovo?: PortalRequestStatus;
  emIso?: string;
}): PortalRequestHistoryEvent => ({
  id: uid(),
  emIso: opts.emIso || new Date().toISOString(),
  tipo: opts.tipo,
  ator: opts.ator,
  descricao: opts.descricao,
  statusAnterior: opts.statusAnterior,
  statusNovo: opts.statusNovo,
});

export const resolveTargetCompanyForExternalRequest = (
  request: Pick<PortalRequest, 'cli' | 'empresaOrigemLinkId' | 'empresaDoc' | 'empresa' | 'empresaInformada'>,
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

  const cleanName = (request.empresaInformada || request.empresa || '').trim().toLowerCase();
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
  const usedInOpenReq = opts.portalRequests.some(
    (r) =>
      r.id !== opts.ignoreRequestId &&
      isOpenPortalRequestStatus(r.status) &&
      r.loginDesejado?.trim().toLowerCase() === normalizedLogin,
  );

  if (usedInAuth || usedInTeam || usedInOpenReq) {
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
    if (normalizePortalRequestStatus(r.status) === 'aprovado') return false;
    if (r.loginDesejado && r.loginDesejado.trim().toLowerCase() === lower) return true;
    if (r.email && r.email.trim().toLowerCase() === lower) return true;
    if (normDoc && r.doc && normalizeDocIdentifier(r.doc, 'cpf') === normDoc) return true;
    return false;
  });
};

export const findComplementaryRequestByProtocolAndCpf = (
  requests: readonly PortalRequest[],
  protocolo: string,
  cpf: string,
): PortalRequest | undefined => {
  const cleanProto = protocolo.trim().toUpperCase();
  const cpfDigits = onlyDigits(cpf);
  if (!cleanProto || cpfDigits.length !== 11) return undefined;

  return requests.find(
    (r) =>
      (r.protocolo || '').trim().toUpperCase() === cleanProto &&
      normalizeDocIdentifier(r.doc, 'cpf') === cpfDigits,
  );
};

export const countPendingExternalUserRequests = (
  requests?: readonly PortalRequest[],
): number =>
  (requests || []).filter((r) => isOpenPortalRequestStatus(r.status)).length;

export const startExternalRequestAnalysis = (opts: {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  masterName: string;
  request: PortalRequest;
  portalRequests: readonly PortalRequest[];
  nowDateIso?: string;
}):
  | { ok: true; updatedRequest: PortalRequest; nextPortalRequests: PortalRequest[] }
  | { ok: false; error: string } => {
  const authCheck = canActorApproveExternalUser(opts);
  if (!authCheck.allowed) {
    return { ok: false, error: authCheck.error || 'Ação não autorizada.' };
  }

  const currentStatus = normalizePortalRequestStatus(opts.request.status);
  if (currentStatus === 'aprovado' || currentStatus === 'indeferido') {
    return {
      ok: false,
      error: 'Esta solicitação já foi finalizada e não pode retornar para análise.',
    };
  }

  const today = opts.nowDateIso || todayIso();
  const event = buildPortalRequestEvent({
    tipo: 'analise_iniciada',
    ator: opts.masterName,
    descricao: `Análise iniciada pelo Auditor Master (${opts.masterName}).`,
    statusAnterior: opts.request.status,
    statusNovo: 'em_analise',
  });

  let updatedRequest: PortalRequest = opts.request;
  const nextPortalRequests = opts.portalRequests.map((r) => {
    if (r.id !== opts.request.id) return r;
    updatedRequest = {
      ...r,
      status: 'em_analise',
      por: opts.masterName,
      em: today,
      historicoEventos: [...(r.historicoEventos || []), event],
    };
    return updatedRequest;
  });

  return { ok: true, updatedRequest, nextPortalRequests };
};

export const requestExternalComplementaryData = (opts: {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  masterName: string;
  request: PortalRequest;
  detalhesSolicitados: string;
  portalRequests: readonly PortalRequest[];
  nowDateIso?: string;
}):
  | { ok: true; updatedRequest: PortalRequest; nextPortalRequests: PortalRequest[] }
  | { ok: false; error: string } => {
  const authCheck = canActorApproveExternalUser(opts);
  if (!authCheck.allowed) {
    return { ok: false, error: authCheck.error || 'Ação não autorizada.' };
  }

  const detalhes = opts.detalhesSolicitados.trim();
  if (detalhes.length < 5) {
    return {
      ok: false,
      error: 'Informe detalhadamente quais dados complementares ou correções o solicitante precisa enviar.',
    };
  }

  const currentStatus = normalizePortalRequestStatus(opts.request.status);
  if (currentStatus === 'aprovado') {
    return {
      ok: false,
      error: 'Solicitações já aprovadas não podem ser devolvidas para complementação.',
    };
  }

  const today = opts.nowDateIso || todayIso();
  const event = buildPortalRequestEvent({
    tipo: 'complementacao_solicitada',
    ator: opts.masterName,
    descricao: `Dados complementares solicitados: ${detalhes}`,
    statusAnterior: opts.request.status,
    statusNovo: 'aguardando_complementacao',
  });

  let updatedRequest: PortalRequest = opts.request;
  const nextPortalRequests = opts.portalRequests.map((r) => {
    if (r.id !== opts.request.id) return r;
    updatedRequest = {
      ...r,
      status: 'aguardando_complementacao',
      solicitacaoComplementacao: detalhes.slice(0, 600),
      complementacaoSolicitadaEm: today,
      observacaoMaster: detalhes.slice(0, 300),
      por: opts.masterName,
      em: today,
      historicoEventos: [...(r.historicoEventos || []), event],
    };
    return updatedRequest;
  });

  return { ok: true, updatedRequest, nextPortalRequests };
};

export interface ResubmitComplementationInput {
  protocolo: string;
  cpf: string;
  nome: string;
  telefone: string;
  email: string;
  username: string;
  cargo?: string;
  empresaInformada: string;
  observacaoSolicitante?: string;
  authUsers: readonly LocalUser[];
  team: readonly TeamMember[];
  portalRequests: readonly PortalRequest[];
  nowDateIso?: string;
}

/**
 * Allows the requester to edit and resubmit the ORIGINAL request when its status
 * is "Aguardando dados complementares" — preserving protocol, ID, and history
 * with ZERO duplication and returning it to "Pendente de análise".
 */
export const resubmitExternalRequestComplementation = (
  opts: ResubmitComplementationInput,
):
  | { ok: true; updatedRequest: PortalRequest; nextPortalRequests: PortalRequest[] }
  | { ok: false; error: string } => {
  const cpfDigits = onlyDigits(opts.cpf);
  if (cpfDigits.length !== 11 || !validateCpf(cpfDigits)) {
    return { ok: false, error: 'Informe um CPF válido para localizar a solicitação.' };
  }

  const target = findComplementaryRequestByProtocolAndCpf(
    opts.portalRequests,
    opts.protocolo,
    cpfDigits,
  );
  if (!target) {
    return {
      ok: false,
      error: 'Solicitação não encontrada. Verifique o número do protocolo e o CPF informado.',
    };
  }

  if (normalizePortalRequestStatus(target.status) !== 'aguardando_complementacao') {
    const meta = PORTAL_REQUEST_STATUS_META[normalizePortalRequestStatus(target.status)];
    return {
      ok: false,
      error: `Esta solicitação está com status "${meta.label}" e não está aberta para complementação.`,
    };
  }

  const nome = opts.nome.trim();
  if (nome.length < 3) {
    return { ok: false, error: 'Informe seu nome completo (mínimo de 3 caracteres).' };
  }

  const telefoneRaw = opts.telefone.trim();
  if (!isValidBrPhone(telefoneRaw)) {
    return { ok: false, error: 'Informe um número de celular válido com DDD.' };
  }

  const email = normalizeRecoveryEmail(opts.email);
  if (!isValidRecoveryEmail(email)) {
    return { ok: false, error: 'Informe um e-mail válido.' };
  }

  const empresaInformada = opts.empresaInformada.trim();
  if (empresaInformada.length < 3) {
    return {
      ok: false,
      error: 'Informe o nome da empresa à qual deseja solicitar acesso.',
    };
  }

  const loginCheck = validateExternalUserLoginAvailability({
    login: opts.username,
    authUsers: opts.authUsers,
    team: opts.team,
    portalRequests: opts.portalRequests,
    ignoreRequestId: target.id,
  });
  if (!loginCheck.ok) {
    return { ok: false, error: loginCheck.error || 'Nome de usuário indisponível.' };
  }

  const today = opts.nowDateIso || todayIso();
  const extraNote = opts.observacaoSolicitante?.trim();
  const event = buildPortalRequestEvent({
    tipo: 'complementacao_enviada',
    ator: nome,
    descricao: extraNote
      ? `Dados complementares enviados pelo solicitante: ${extraNote}`
      : 'Dados complementares atualizados e reenviados pelo solicitante para nova análise.',
    statusAnterior: target.status,
    statusNovo: 'pendente',
  });

  let updatedRequest: PortalRequest = target;
  const nextPortalRequests = opts.portalRequests.map((r) => {
    if (r.id !== target.id) return r;
    updatedRequest = {
      ...r,
      nome,
      doc: formatCpf(cpfDigits),
      tel: formatBrPhoneInput(telefoneRaw),
      email,
      cargo: opts.cargo?.trim() || r.cargo || 'Usuário da Empresa',
      loginDesejado: loginCheck.normalizedLogin,
      empresa: empresaInformada,
      empresaInformada,
      status: 'pendente',
      complementacaoEnviadaEm: today,
      historicoEventos: [...(r.historicoEventos || []), event],
    };
    return updatedRequest;
  });

  return { ok: true, updatedRequest, nextPortalRequests };
};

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
  /**
   * Hashed credentials for the standard initial password ("123456") with
   * a per-user random salt. Always forces mandatory first-access identity
   * verification and password change.
   */
  fallbackCredentials?: {
    salt: string;
    h: string;
    mustChangePassword?: boolean;
    firstAccessPending?: boolean;
  };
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
      error: 'Selecione a empresa cadastrada no APEX à qual este usuário será vinculado.',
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

  // Prefer newly generated hashed default password ("123456") with mandatory first-access
  // verification & password change; fall back to legacy request hash only if caller omitted fallbackCredentials.
  const credentials = opts.fallbackCredentials
    ? {
        salt: opts.fallbackCredentials.salt,
        h: opts.fallbackCredentials.h,
        mustChangePassword: opts.fallbackCredentials.mustChangePassword ?? true,
        firstAccessPending: opts.fallbackCredentials.firstAccessPending ?? true,
      }
    : opts.request.passwordSalt && opts.request.passwordHash
      ? {
          salt: opts.request.passwordSalt,
          h: opts.request.passwordHash,
          mustChangePassword: true,
          firstAccessPending: true,
        }
      : undefined;

  if (!credentials) {
    return {
      ok: false,
      error:
        'Não foi possível gerar as credenciais iniciais de primeiro acesso. Tente aprovar novamente.',
    };
  }

  const usedTemporaryPassword = Boolean(credentials.firstAccessPending || credentials.mustChangePassword);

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

  const approvalEvent = buildPortalRequestEvent({
    tipo: 'aprovada',
    ator: opts.masterName,
    descricao: `Solicitação aprovada pelo Auditor Master e vinculada exclusivamente à empresa ${company.nome}. Senha inicial padrão provisionada com confirmação de identidade e troca obrigatória no primeiro acesso.`,
    statusAnterior: opts.request.status,
    statusNovo: 'aprovado',
  });

  const nextPortalRequests = opts.portalRequests.map((r) =>
    r.id === opts.request.id
      ? {
          ...r,
          status: 'aprovado' as const,
          cli: company.id,
          empresaInformada: r.empresaInformada || r.empresa,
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
          historicoEventos: [...(r.historicoEventos || []), approvalEvent],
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

export const appendPortalRequestDeliveryLogs = (
  portalRequests: readonly PortalRequest[],
  requestId: string,
  deliveries: readonly DeliveryAttemptRecord[],
  actorName: string,
): PortalRequest[] => {
  if (!deliveries.length) return [...portalRequests];
  const summary = deliveries
    .map(
      (d) =>
        `${d.canal.toUpperCase()} (${d.destinoMascarado}): ${
          d.status === 'sent'
            ? 'enviado'
            : d.status === 'provider_unconfigured'
              ? 'provedor não configurado'
              : 'falha no envio'
        }`,
    )
    .join(' | ');

  const event = buildPortalRequestEvent({
    tipo: 'notificacao_enviada',
    ator: actorName,
    descricao: `Notificação de aprovação processada — ${summary}.`,
  });

  return portalRequests.map((r) =>
    r.id === requestId
      ? {
          ...r,
          notificacoesEntrega: [...(r.notificacoesEntrega || []), ...deliveries],
          historicoEventos: [...(r.historicoEventos || []), event],
        }
      : r,
  );
};

export const rejectExternalUserRequest = (opts: {
  actorRole: UserRole;
  isOriginalMaster: boolean;
  simulatedRole?: UserRole | null;
  masterName: string;
  request: PortalRequest;
  justificativa: string;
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

  const motivo = opts.justificativa.trim();
  if (motivo.length < 5) {
    return {
      ok: false,
      error: 'Informe uma justificativa obrigatória (mínimo de 5 caracteres) para indeferir a solicitação.',
    };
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

  const rejectEvent = buildPortalRequestEvent({
    tipo: 'indeferida',
    ator: opts.masterName,
    descricao: `Solicitação indeferida pelo Auditor Master. Justificativa: ${motivo}`,
    statusAnterior: opts.request.status,
    statusNovo: 'indeferido',
  });

  const nextPortalRequests = opts.portalRequests.map((r) =>
    r.id === opts.request.id
      ? {
          ...r,
          status: 'indeferido' as const,
          motivoIndeferimento: motivo.slice(0, 600),
          observacaoMaster: motivo.slice(0, 300),
          por: opts.masterName,
          em: today,
          historicoEventos: [...(r.historicoEventos || []), rejectEvent],
        }
      : r,
  );

  return { ok: true, nextTeam, nextAuthUsers, nextPortalRequests };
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
}) =>
  rejectExternalUserRequest({
    ...opts,
    justificativa:
      opts.observacaoMaster?.trim() || 'Solicitação indeferida pelo Auditor Master.',
  });
