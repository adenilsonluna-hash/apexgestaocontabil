import {
  Accountant,
  LocalUser,
  PasswordRecoveryChannel,
  ProviderConfig,
  StaffPermissions,
  SystemModuleKey,
  TeamMember,
  UserDocType,
  UserRole,
} from '../types/apex';
import { upsertAccountantList } from './accountants';
import {
  ensureTeamHasUniqueCodes,
  generateNextUserCode,
  normalizeEntityCode,
} from './entityCodes';
import { DEFAULT_STAFF_PERMISSIONS, resolveStaffPermissions, ROLE_LABELS } from './finance';
import { todayIso, uid } from './format';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import { normalizeAllowedModules } from './teamAccess';

export const USER_DOC_TYPE_LABELS: Record<UserDocType, string> = {
  cpf: 'CPF',
  cnpj: 'CNPJ',
  outro: 'Outro documento (RG / CRC / Passaporte)',
};

export const USER_ROLE_OPTIONS: Array<{
  id: UserRole;
  label: string;
  tier: 'Básico' | 'Operacional' | 'Intermediário' | 'Avançado' | 'Master';
  description: string;
}> = [
  {
    id: 'basico',
    label: ROLE_LABELS.basico,
    tier: 'Básico',
    description: 'Consulta painel, clientes e saldos sem alterar lançamentos financeiros.',
  },
  {
    id: 'funcionario',
    label: ROLE_LABELS.funcionario,
    tier: 'Operacional',
    description: 'Lança financeiro, clientes, escrituração fiscal, guias e documentos.',
  },
  {
    id: 'rh',
    label: ROLE_LABELS.rh,
    tier: 'Operacional',
    description: 'Opera admissões, rescisões, colaboradores e documentos de Pessoal.',
  },
  {
    id: 'financeiro',
    label: ROLE_LABELS.financeiro,
    tier: 'Intermediário',
    description: 'Controla receber, pagar, baixas, recibos, contratos e relatórios financeiros.',
  },
  {
    id: 'contador',
    label: ROLE_LABELS.contador,
    tier: 'Avançado',
    description: 'Atuação técnica completa: fiscal, contratos, auditoria e assinatura CRC em PDFs.',
  },
  {
    id: 'admin',
    label: ROLE_LABELS.admin,
    tier: 'Avançado',
    description: 'Gerencia equipe, clientes, portal, finanças, relatórios e exclusões.',
  },
  {
    id: 'auditor',
    label: ROLE_LABELS.auditor,
    tier: 'Master',
    description: 'Controle total irrestrito: auditoria, permissões, configurações APEX e backup.',
  },
];

export interface PermissionGroupDefinition {
  id: string;
  title: string;
  subtitle: string;
  items: Array<{
    key: keyof StaffPermissions;
    label: string;
    description: string;
  }>;
}

export const PERMISSION_GROUPS: PermissionGroupDefinition[] = [
  {
    id: 'basico_operacional',
    title: 'Básico & Operacional',
    subtitle: 'Rotina diária, financeiro, guias e Pessoal',
    items: [
      {
        key: 'consultar',
        label: 'Consultar painel e carteira',
        description: 'Visualizar indicadores, listas de clientes e vencimentos.',
      },
      {
        key: 'editar',
        label: 'Lançar contas a receber / pagar',
        description: 'Criar e editar títulos financeiros e parcelas.',
      },
      {
        key: 'baixar',
        label: 'Registrar baixas e recibos',
        description: 'Quitar parcelas totais/parciais e emitir recibos.',
      },
      {
        key: 'gerenciarDocumentos',
        label: 'Documentos e guias fiscais',
        description: 'Enviar, substituir e organizar arquivos na Área do Cliente.',
      },
      {
        key: 'gerenciarRh',
        label: 'Pessoal e folha dos clientes',
        description: 'Gerenciar admissões, rescisões e quadro de colaboradores.',
      },
    ],
  },
  {
    id: 'contabil_clientes',
    title: 'Clientes, Contábil & Contratos',
    subtitle: 'Cadastros empresariais, fiscal e portal',
    items: [
      {
        key: 'gerenciarClientes',
        label: 'Gerenciar clientes e rotinas',
        description: 'Cadastrar/editar empresas clientes e tarefas recorrentes.',
      },
      {
        key: 'escrituracaoFiscal',
        label: 'Escrituração, impostos e chat',
        description: 'Lançar caixa diário, prazos de impostos e responder chat.',
      },
      {
        key: 'gerenciarContratos',
        label: 'Planos e gerador de contratos',
        description: 'Criar planos, mensalidades e minutas societárias.',
      },
      {
        key: 'gerenciarPortal',
        label: 'Acessos e portal do cliente',
        description: 'Aprovar solicitações, links externos e matriz do portal.',
      },
      {
        key: 'assinarDocumentos',
        label: 'Contador responsável (CRC)',
        description: 'Assinar recibos, contratos e relatórios em PDF com CRC.',
      },
    ],
  },
  {
    id: 'avancado_master',
    title: 'Avançado, Auditoria & Master',
    subtitle: 'Relatórios, rastreabilidade e configurações',
    items: [
      {
        key: 'verRelatorios',
        label: 'Relatórios e exportação PDF/CSV',
        description: 'Acessar relatórios gerenciais e baixar cadernos PDF.',
      },
      {
        key: 'verAuditoria',
        label: 'Auditoria e rastreabilidade',
        description: 'Consultar histórico detalhado de alterações do sistema.',
      },
      {
        key: 'excluir',
        label: 'Excluir registros',
        description: 'Remover clientes, títulos, documentos e lançamentos.',
      },
      {
        key: 'gerenciarUsuarios',
        label: 'Gerenciar usuários e permissões',
        description: 'Cadastrar usuários, definir perfis e alterar acessos.',
      },
      {
        key: 'configurarSistema',
        label: 'Configurações da APEX e backup',
        description: 'Alterar logo, slogan, dados do escritório e restauração.',
      },
    ],
  },
];

export const detectDocType = (raw?: string): UserDocType => {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 14) return 'cnpj';
  if (digits.length === 11) return 'cpf';
  return raw && /[a-zA-Z]/.test(raw) ? 'outro' : 'cpf';
};

export const normalizeDocIdentifier = (raw?: string, tipo?: UserDocType): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (tipo === 'outro') {
    return trimmed.replace(/\s+/g, ' ').toUpperCase();
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length > 0 && (tipo === 'cpf' || tipo === 'cnpj' || !/[a-zA-Z]/.test(trimmed))) {
    return digits;
  }
  return trimmed.replace(/\s+/g, ' ').toUpperCase();
};

export const formatDocIdentifier = (raw?: string, tipo?: UserDocType): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (tipo === 'outro') return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && (!tipo || tipo === 'cpf')) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
  }
  if (digits.length === 14 && (!tipo || tipo === 'cnpj')) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  }
  return trimmed;
};

export const buildSuggestedLogin = (
  nome: string,
  documento: string,
  docTipo: UserDocType,
): string => {
  const normDoc = normalizeDocIdentifier(documento, docTipo);
  if (docTipo !== 'outro' && normDoc.length >= 6) {
    return normDoc;
  }
  if (normDoc) {
    return normDoc.toLowerCase().replace(/[^a-z0-9._-]/g, '');
  }
  return nome
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
};

export const setAllStaffPermissions = (checked: boolean): StaffPermissions => ({
  consultar: checked,
  editar: checked,
  baixar: checked,
  excluir: checked,
  gerenciarClientes: checked,
  escrituracaoFiscal: checked,
  gerenciarContratos: checked,
  gerenciarDocumentos: checked,
  gerenciarRh: checked,
  gerenciarPortal: checked,
  verRelatorios: checked,
  verAuditoria: checked,
  assinarDocumentos: checked,
  gerenciarUsuarios: checked,
  configurarSistema: checked,
});

export interface UnifiedUserDraft {
  id?: string;
  codigo?: string;
  nome: string;
  docTipo: UserDocType;
  documento: string;
  user: string;
  email: string;
  telefone: string;
  cargo: string;
  papel: UserRole;
  empresaId?: string;
  allowedModules?: SystemModuleKey[];
  ativo: boolean;
  isAccountant: boolean;
  crc: string;
  accountantDefault: boolean;
  twoFactorEnabled?: boolean;
  twoFactorChannel?: PasswordRecoveryChannel;
  assinaturaManualUrl?: string;
  assinaturaManualNome?: string;
  assinaturaManualAtualizadaEm?: string;
  permissions: StaffPermissions;
}

export const validateAndBuildUnifiedUser = (
  draft: UnifiedUserDraft,
  existingTeam: TeamMember[],
): { ok: true; member: TeamMember; nextTeam: TeamMember[] } | { ok: false; error: string } => {
  const nome = draft.nome.trim();
  if (!nome) {
    return { ok: false, error: 'Informe o nome completo do usuário.' };
  }

  const rawDoc = draft.documento.trim();
  const normDoc = normalizeDocIdentifier(rawDoc, draft.docTipo);
  if (!normDoc) {
    return { ok: false, error: 'Informe o CPF, CNPJ ou outro documento de identificação do usuário.' };
  }

  if (draft.docTipo === 'cpf' && normDoc.length !== 11) {
    return { ok: false, error: 'O CPF deve conter 11 dígitos numéricos.' };
  }
  if (draft.docTipo === 'cnpj' && normDoc.length !== 14) {
    return { ok: false, error: 'O CNPJ deve conter 14 dígitos numéricos.' };
  }

  const duplicateDoc = existingTeam.find(
    (m) =>
      m.id !== draft.id &&
      m.documento &&
      normalizeDocIdentifier(m.documento, m.docTipo) === normDoc,
  );
  if (duplicateDoc) {
    return {
      ok: false,
      error: `Já existe um usuário cadastrado com esta identificação (${duplicateDoc.nome}).`,
    };
  }

  const login = (
    draft.user.trim() || buildSuggestedLogin(nome, rawDoc, draft.docTipo)
  ).toLowerCase();
  if (!login) {
    return { ok: false, error: 'Informe um login de acesso para o usuário.' };
  }

  const duplicateLogin = existingTeam.find(
    (m) => m.id !== draft.id && m.user.trim().toLowerCase() === login,
  );
  if (duplicateLogin) {
    return {
      ok: false,
      error: `O login "${login}" já está em uso por ${duplicateLogin.nome}.`,
    };
  }

  const actsAsAccountant = Boolean(
    draft.isAccountant || draft.papel === 'contador' || draft.permissions.assinarDocumentos,
  );
  const crc = draft.crc.trim();
  if (draft.isAccountant && !crc) {
    return {
      ok: false,
      error: 'Informe o registro CRC para usuários marcados como Contador Responsável.',
    };
  }

  const existing = draft.id ? existingTeam.find((m) => m.id === draft.id) : undefined;
  const formattedDoc = formatDocIdentifier(rawDoc, draft.docTipo);
  const resolvedPerms: StaffPermissions = {
    ...resolveStaffPermissions(draft.papel, draft.permissions),
    assinarDocumentos: Boolean(draft.permissions.assinarDocumentos || draft.isAccountant),
  };

  const assignedCode =
    normalizeEntityCode(existing?.codigo) ||
    normalizeEntityCode(draft.codigo) ||
    generateNextUserCode(existingTeam);

  const resolvedEmpresaId =
    (draft.empresaId || existing?.empresaId || SELF_OFFICE_CLIENT_ID).trim() ||
    SELF_OFFICE_CLIENT_ID;
  const isCompanyRestricted = resolvedEmpresaId !== SELF_OFFICE_CLIENT_ID;
  const normalizedModules = Array.isArray(draft.allowedModules)
    ? normalizeAllowedModules(draft.allowedModules, draft.papel, isCompanyRestricted)
    : existing?.allowedModules;

  const resolvedSignatureUrl =
    draft.assinaturaManualUrl !== undefined
      ? draft.assinaturaManualUrl.trim() || undefined
      : existing?.assinaturaManualUrl;
  const resolvedSignatureName = resolvedSignatureUrl
    ? (
        draft.assinaturaManualNome !== undefined
          ? draft.assinaturaManualNome.trim()
          : existing?.assinaturaManualNome || ''
      ) || nome
    : undefined;
  const signatureChanged =
    (resolvedSignatureUrl || '') !== (existing?.assinaturaManualUrl || '') ||
    (resolvedSignatureName || '') !== (existing?.assinaturaManualNome || '');
  const resolvedSignatureUpdatedAt = resolvedSignatureUrl
    ? signatureChanged
      ? draft.assinaturaManualAtualizadaEm || new Date().toISOString()
      : existing?.assinaturaManualAtualizadaEm || draft.assinaturaManualAtualizadaEm || new Date().toISOString()
    : undefined;

  const member: TeamMember = {
    id: existing?.id || draft.id || uid(),
    codigo: assignedCode,
    nome,
    docTipo: draft.docTipo,
    documento: formattedDoc,
    user: login,
    email: draft.email.trim(),
    telefone: draft.telefone.trim(),
    cargo:
      draft.cargo.trim() ||
      (actsAsAccountant ? 'Contador Responsável' : ROLE_LABELS[draft.papel]),
    papel: draft.papel,
    empresaId: resolvedEmpresaId,
    ...(normalizedModules ? { allowedModules: normalizedModules } : {}),
    ativo: draft.ativo,
    isAccountant: actsAsAccountant,
    crc,
    accountantDefault: actsAsAccountant ? Boolean(draft.accountantDefault) : false,
    twoFactorEnabled: Boolean(draft.twoFactorEnabled),
    twoFactorChannel: draft.twoFactorChannel || existing?.twoFactorChannel || 'email',
    failedLoginAttempts: existing?.failedLoginAttempts,
    lockedByFailedAttempts: existing?.lockedByFailedAttempts,
    lockedAt: existing?.lockedAt,
    permissions: resolvedPerms,
    assinaturaManualUrl: resolvedSignatureUrl,
    assinaturaManualNome: resolvedSignatureName,
    assinaturaManualAtualizadaEm: resolvedSignatureUpdatedAt,
    ultimoAcesso: existing?.ultimoAcesso || Date.now(),
    criadoEm: existing?.criadoEm || todayIso(),
  };

  const baseList = existing
    ? existingTeam.map((m) => (m.id === member.id ? member : m))
    : [...existingTeam, member];

  const nextTeam =
    member.accountantDefault && member.ativo !== false
      ? baseList.map((m) =>
          m.id === member.id ? m : { ...m, accountantDefault: false },
        )
      : baseList;

  return { ok: true, member, nextTeam };
};

export const seedTeamFromAccountants = (
  team: TeamMember[],
  accountants: Accountant[],
): TeamMember[] => {
  const result = [...team];
  for (const acc of accountants) {
    const normCpf = normalizeDocIdentifier(acc.cpf, 'cpf');
    const alreadyExists = result.some(
      (m) =>
        m.id === acc.id ||
        (normCpf && m.documento && normalizeDocIdentifier(m.documento, m.docTipo) === normCpf),
    );
    if (!alreadyExists) {
      const fallbackLogin =
        normCpf ||
        acc.email?.trim().toLowerCase() ||
        buildSuggestedLogin(acc.nome, acc.crc, 'outro');
      result.push({
        id: acc.id,
        nome: acc.nome,
        docTipo: normCpf.length === 14 ? 'cnpj' : normCpf ? 'cpf' : 'outro',
        documento: acc.cpf || acc.crc,
        user: fallbackLogin,
        email: acc.email || '',
        telefone: acc.telefone || '',
        cargo: acc.cargo || 'Contador Responsável',
        papel: 'contador',
        empresaId: SELF_OFFICE_CLIENT_ID,
        ativo: acc.ativo,
        isAccountant: true,
        crc: acc.crc,
        accountantDefault: Boolean(acc.padrao),
        permissions: { ...DEFAULT_STAFF_PERMISSIONS.contador },
        ultimoAcesso: Date.now(),
        criadoEm: acc.criadoEm || todayIso(),
      });
    }
  }
  return ensureTeamHasUniqueCodes(result);
};

export const syncAccountantsFromUsers = (
  team: TeamMember[],
  existingAccountants: Accountant[],
  provider: ProviderConfig,
): { accountants: Accountant[]; defaultAccountant?: Accountant } => {
  const accountantUsers = team.filter(
    (m) => m.isAccountant || m.papel === 'contador' || m.permissions?.assinarDocumentos,
  );

  let nextList: Accountant[] = existingAccountants.filter((acc) => {
    const stillInTeam = team.find(
      (m) =>
        m.id === acc.id ||
        (acc.cpf &&
          m.documento &&
          normalizeDocIdentifier(m.documento, m.docTipo) ===
            normalizeDocIdentifier(acc.cpf, 'cpf')),
    );
    if (!stillInTeam) return accountantUsers.length === 0;
    return Boolean(
      stillInTeam.isAccountant ||
        stillInTeam.papel === 'contador' ||
        stillInTeam.permissions?.assinarDocumentos,
    );
  });

  for (const member of accountantUsers) {
    const normDoc = normalizeDocIdentifier(member.documento, member.docTipo);
    const matched = nextList.find(
      (a) =>
        a.id === member.id ||
        (normDoc && normalizeDocIdentifier(a.cpf, 'cpf') === normDoc),
    );
    const record: Accountant = {
      id: matched?.id || member.id,
      nome: member.nome,
      crc: member.crc?.trim() || matched?.crc || 'CRC em registro',
      cpf: member.documento || matched?.cpf || provider.cpf || '',
      cargo: member.cargo || matched?.cargo || 'Contador Responsável',
      email: member.email || matched?.email || '',
      telefone: member.telefone || matched?.telefone || '',
      padrao: Boolean(member.accountantDefault),
      ativo: member.ativo !== false,
      criadoEm: matched?.criadoEm || member.criadoEm || todayIso(),
    };
    nextList = upsertAccountantList(nextList, record);
  }

  const defaultAccountant =
    nextList.find((a) => a.padrao && a.ativo) ||
    nextList.find((a) => a.ativo) ||
    nextList[0];

  return { accountants: nextList, defaultAccountant };
};

export const findAuthUserByIdentifier = (
  users: LocalUser[],
  rawIdentifier: string,
  team: readonly TeamMember[] = [],
): LocalUser | undefined => {
  const trimmed = rawIdentifier.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  const normInputDoc = normalizeDocIdentifier(trimmed);
  const inputDigits = trimmed.replace(/\D/g, '');
  const looksLikeFormattedCpf = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(trimmed);
  const inputPhoneTail =
    !looksLikeFormattedCpf && inputDigits.length >= 10
      ? inputDigits.startsWith('55') && inputDigits.length >= 12
        ? inputDigits.slice(2)
        : inputDigits
      : '';

  const upperTrimmed = normalizeEntityCode(trimmed);
  const compactTrimmed = upperTrimmed.replace(/[^A-Z0-9]/g, '');

  const findLinkedMember = (u: LocalUser): TeamMember | undefined =>
    team.find(
      (m) => m.id === u.id || m.user.trim().toLowerCase() === u.user.trim().toLowerCase(),
    );

  // 1. Exact username match (highest priority)
  const byUsername = users.find((u) => u.user.trim().toLowerCase() === lower);
  if (byUsername) return byUsername;

  // 2. Exact CPF/CNPJ/document match across LocalUser and linked TeamMember
  if (normInputDoc) {
    const byDocument = users.find((u) => {
      if (u.documento && normalizeDocIdentifier(u.documento, u.docTipo) === normInputDoc) {
        return true;
      }
      const member = findLinkedMember(u);
      return Boolean(
        member?.documento &&
          normalizeDocIdentifier(member.documento, member.docTipo) === normInputDoc,
      );
    });
    if (byDocument) return byDocument;
  }

  // 3. User code (USR-0001 / USR0001)
  const byCode = users.find((u) => {
    const code = u.codigo || findLinkedMember(u)?.codigo;
    if (!code) return false;
    const uCode = normalizeEntityCode(code);
    return (
      uCode === upperTrimmed ||
      (Boolean(compactTrimmed) && uCode.replace(/[^A-Z0-9]/g, '') === compactTrimmed)
    );
  });
  if (byCode) return byCode;

  // 4. Exact e-mail match
  const byEmail = users.find((u) => {
    const email = (u.email || findLinkedMember(u)?.email || '').trim().toLowerCase();
    return Boolean(email && email === lower);
  });
  if (byEmail) return byEmail;

  // 5. Phone fallback (only when not colliding with an already-matched CPF or formatted CPF)
  if (inputPhoneTail) {
    const byPhone = users.find((u) => {
      const phone = u.telefone || findLinkedMember(u)?.telefone;
      if (!phone) return false;
      const userDigits = phone.replace(/\D/g, '');
      const userPhoneTail =
        userDigits.startsWith('55') && userDigits.length >= 12
          ? userDigits.slice(2)
          : userDigits;
      return Boolean(userPhoneTail && userPhoneTail === inputPhoneTail);
    });
    if (byPhone) return byPhone;
  }

  return undefined;
};

export const mergeMemberIntoAuthUsers = (
  authUsers: LocalUser[],
  member: TeamMember,
  passwordCredentials?: {
    salt: string;
    h: string;
    mustChangePassword?: boolean;
    firstAccessPending?: boolean;
    firstAccessVerifiedAtIso?: string;
    firstAccessChannel?: 'email' | 'sms';
    passwordChangedAtIso?: string;
  },
): LocalUser[] => {
  const normDoc = normalizeDocIdentifier(member.documento, member.docTipo);
  const idx = authUsers.findIndex(
    (u) =>
      u.id === member.id ||
      u.user.trim().toLowerCase() === member.user.trim().toLowerCase() ||
      (normDoc && u.documento && normalizeDocIdentifier(u.documento, u.docTipo) === normDoc),
  );

  if (idx >= 0) {
    return authUsers.map((u, i) =>
      i === idx
        ? {
            ...u,
            id: member.id,
            codigo: member.codigo || u.codigo,
            nome: member.nome,
            docTipo: member.docTipo,
            documento: member.documento,
            email: member.email ?? u.email,
            telefone: member.telefone ?? u.telefone,
            user: member.user,
            papel: member.papel,
            empresaId: member.empresaId || u.empresaId,
            ...(member.allowedModules ? { allowedModules: member.allowedModules } : {}),
            ativo: member.ativo !== false,
            twoFactorEnabled: member.twoFactorEnabled ?? u.twoFactorEnabled,
            twoFactorChannel: member.twoFactorChannel ?? u.twoFactorChannel,
            failedLoginAttempts:
              member.failedLoginAttempts !== undefined
                ? member.failedLoginAttempts
                : u.failedLoginAttempts,
            lockedByFailedAttempts:
              member.lockedByFailedAttempts !== undefined
                ? member.lockedByFailedAttempts
                : u.lockedByFailedAttempts,
            lockedAt: member.lockedAt !== undefined ? member.lockedAt : u.lockedAt,
            permissions: member.permissions,
            assinaturaManualUrl: member.assinaturaManualUrl,
            assinaturaManualNome: member.assinaturaManualNome,
            assinaturaManualAtualizadaEm: member.assinaturaManualAtualizadaEm,
            ...(passwordCredentials
              ? {
                  salt: passwordCredentials.salt,
                  h: passwordCredentials.h,
                  mustChangePassword: passwordCredentials.mustChangePassword ?? false,
                  firstAccessPending:
                    passwordCredentials.firstAccessPending !== undefined
                      ? passwordCredentials.firstAccessPending
                      : u.firstAccessPending,
                  firstAccessVerifiedAtIso:
                    passwordCredentials.firstAccessVerifiedAtIso !== undefined
                      ? passwordCredentials.firstAccessVerifiedAtIso
                      : u.firstAccessVerifiedAtIso,
                  firstAccessChannel:
                    passwordCredentials.firstAccessChannel !== undefined
                      ? passwordCredentials.firstAccessChannel
                      : u.firstAccessChannel,
                  passwordChangedAtIso:
                    passwordCredentials.passwordChangedAtIso !== undefined
                      ? passwordCredentials.passwordChangedAtIso
                      : u.passwordChangedAtIso,
                }
              : {}),
          }
        : u,
    );
  }

  if (!passwordCredentials) {
    return authUsers;
  }

  return [
    ...authUsers,
    {
      id: member.id,
      codigo: member.codigo,
      nome: member.nome,
      docTipo: member.docTipo,
      documento: member.documento,
      email: member.email,
      telefone: member.telefone,
      user: member.user,
      papel: member.papel,
      empresaId: member.empresaId,
      ...(member.allowedModules ? { allowedModules: member.allowedModules } : {}),
      ativo: member.ativo !== false,
      twoFactorEnabled: Boolean(member.twoFactorEnabled),
      twoFactorChannel: member.twoFactorChannel || 'email',
      failedLoginAttempts: member.failedLoginAttempts || 0,
      lockedByFailedAttempts: Boolean(member.lockedByFailedAttempts),
      lockedAt: member.lockedAt,
      mustChangePassword: passwordCredentials.mustChangePassword ?? false,
      firstAccessPending: Boolean(passwordCredentials.firstAccessPending),
      firstAccessVerifiedAtIso: passwordCredentials.firstAccessVerifiedAtIso,
      firstAccessChannel: passwordCredentials.firstAccessChannel,
      passwordChangedAtIso: passwordCredentials.passwordChangedAtIso,
      permissions: member.permissions,
      assinaturaManualUrl: member.assinaturaManualUrl,
      assinaturaManualNome: member.assinaturaManualNome,
      assinaturaManualAtualizadaEm: member.assinaturaManualAtualizadaEm,
      salt: passwordCredentials.salt,
      h: passwordCredentials.h,
    },
  ];
};
