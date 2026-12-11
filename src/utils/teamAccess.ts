import {
  AuditLogItem,
  Client,
  LocalUser,
  MainView,
  StaffPermissions,
  SystemModuleKey,
  TeamMember,
  UserRole,
} from '../types/apex.js';
import { DEFAULT_STAFF_PERMISSIONS, resolveStaffPermissions } from './finance.js';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient.js';

export type ModuleGroupId = 'gestao' | 'financeiro' | 'tecnico' | 'governanca';

export interface SystemModuleDefinition {
  key: SystemModuleKey;
  label: string;
  shortLabel: string;
  description: string;
  group: ModuleGroupId;
  officeOnly?: boolean;
}

export interface ActionPermissionDefinition {
  key: 'editar' | 'baixar' | 'excluir' | 'assinarDocumentos';
  label: string;
  description: string;
}

export const MODULE_GROUP_LABELS: Record<ModuleGroupId, string> = {
  gestao: 'Gestão e Atendimento',
  financeiro: 'Financeiro e Relatórios',
  tecnico: 'Áreas Técnicas (DP, Contábil e Fiscal)',
  governanca: 'Auditoria e Sistema',
};

export const SYSTEM_MODULES: SystemModuleDefinition[] = [
  {
    key: 'painel',
    label: 'Painel Geral',
    shortLabel: 'Painel',
    description: 'Indicadores financeiros, pendências e visão executiva',
    group: 'gestao',
  },
  {
    key: 'crm',
    label: 'CRM APEX',
    shortLabel: 'CRM',
    description: 'Conversas, funil de vendas, contatos e disparos',
    group: 'gestao',
    officeOnly: true,
  },
  {
    key: 'clientes',
    label: 'Clientes, Planos e Contratos',
    shortLabel: 'Clientes',
    description: 'Cadastro de empresas, planos, contratos e tarefas',
    group: 'gestao',
  },
  {
    key: 'fornecedores',
    label: 'Fornecedores',
    shortLabel: 'Fornecedores',
    description: 'Cadastro completo de fornecedores, dados bancários, PIX e retenções',
    group: 'financeiro',
  },
  {
    key: 'area',
    label: 'Área do Cliente',
    shortLabel: 'Área Cliente',
    description: 'Documentos, guias, solicitações e portal da empresa',
    group: 'gestao',
  },
  {
    key: 'apoio',
    label: 'Central de Soluções',
    shortLabel: 'Soluções',
    description: 'Certidões, modelos contratuais, recibos e portais',
    group: 'gestao',
  },
  {
    key: 'inteligencia',
    label: 'RADAR',
    shortLabel: 'RADAR',
    description: 'Curadoria tributária, notícias e alertas setoriais',
    group: 'gestao',
  },
  {
    key: 'agenda',
    label: 'Agendamentos',
    shortLabel: 'Agenda',
    description: 'Compromissos, reuniões e prazos operacionais',
    group: 'gestao',
  },
  {
    key: 'financeiro',
    label: 'Financeiro (Receber e Pagar)',
    shortLabel: 'Financeiro',
    description: 'Lançamentos financeiros, vencimentos e fluxo de caixa',
    group: 'financeiro',
  },
  {
    key: 'relatorios',
    label: 'Relatórios Gerenciais',
    shortLabel: 'Relatórios',
    description: 'Emissão e exportação de relatórios em PDF e CSV',
    group: 'financeiro',
  },
  {
    key: 'pessoal',
    label: 'Departamento Pessoal (DP)',
    shortLabel: 'Pessoal',
    description: 'Gestão interna de colaboradores, folha, férias, rescisões, encargos e eSocial',
    group: 'tecnico',
    officeOnly: true,
  },
  {
    key: 'contabil',
    label: 'Contábil',
    shortLabel: 'Contábil',
    description: 'Lançamentos contábeis, DRE, balanço e livros',
    group: 'tecnico',
  },
  {
    key: 'fiscal',
    label: 'Fiscal (XML e Guias)',
    shortLabel: 'Fiscal',
    description: 'Notas fiscais XML, apuração de impostos e guias',
    group: 'tecnico',
  },
  {
    key: 'auditoria',
    label: 'Auditoria e Segurança',
    shortLabel: 'Auditoria',
    description: 'Consulta à trilha de ações, acessos e alterações',
    group: 'governanca',
    officeOnly: true,
  },
  {
    key: 'configuracoes',
    label: 'Configurações do Sistema',
    shortLabel: 'Configurações',
    description: 'Dados do escritório, backup, Drive e parâmetros fiscais',
    group: 'governanca',
    officeOnly: true,
  },
];

export const ALL_SYSTEM_MODULE_KEYS: SystemModuleKey[] = SYSTEM_MODULES.map((m) => m.key);

export const ACTION_PERMISSIONS: ActionPermissionDefinition[] = [
  {
    key: 'editar',
    label: 'Criar e editar registros',
    description: 'Incluir e alterar cadastros, lançamentos, contratos e documentos',
  },
  {
    key: 'baixar',
    label: 'Registrar baixas e recibos',
    description: 'Efetuar quitações financeiras, baixas parciais e emissão de recibos',
  },
  {
    key: 'excluir',
    label: 'Excluir registros',
    description: 'Remover títulos, clientes, documentos e lançamentos',
  },
  {
    key: 'assinarDocumentos',
    label: 'Assinar documentos (CRC)',
    description: 'Assinar demonstrações, contratos e relatórios como contador',
  },
];

export const DEFAULT_MODULES_BY_ROLE: Record<UserRole, SystemModuleKey[]> = {
  auditor: [...ALL_SYSTEM_MODULE_KEYS],
  admin: [
    'painel',
    'crm',
    'clientes',
    'fornecedores',
    'area',
    'apoio',
    'inteligencia',
    'agenda',
    'financeiro',
    'relatorios',
    'pessoal',
    'contabil',
    'fiscal',
    'auditoria',
  ],
  contador: [
    'painel',
    'clientes',
    'fornecedores',
    'area',
    'apoio',
    'inteligencia',
    'agenda',
    'relatorios',
    'pessoal',
    'contabil',
    'fiscal',
    'auditoria',
  ],
  financeiro: ['painel', 'clientes', 'fornecedores', 'agenda', 'financeiro', 'relatorios'],
  rh: ['painel', 'clientes', 'area', 'agenda', 'pessoal'],
  funcionario: ['painel', 'crm', 'clientes', 'fornecedores', 'area', 'apoio', 'agenda', 'financeiro'],
  basico: ['painel', 'area', 'agenda'],
  comum: ['painel', 'area', 'agenda'],
};

export const ROLE_SHORT_LABELS: Record<UserRole, string> = {
  auditor: 'Auditor Master',
  admin: 'Administrador',
  contador: 'Contador',
  financeiro: 'Financeiro',
  rh: 'Pessoal / DP',
  funcionario: 'Operacional',
  basico: 'Básico',
  comum: 'Básico',
};

export const ROLE_SELECT_OPTIONS: Array<{ value: UserRole; label: string; summary: string }> = [
  {
    value: 'auditor',
    label: 'Auditor Master',
    summary: 'Controle total do escritório, permissões da equipe e auditoria',
  },
  {
    value: 'admin',
    label: 'Administrador',
    summary: 'Gestão operacional ampla conforme módulos liberados pelo Auditor Master',
  },
  {
    value: 'contador',
    label: 'Contador Responsável',
    summary: 'Contábil, fiscal, DP, relatórios e assinatura técnica CRC',
  },
  {
    value: 'financeiro',
    label: 'Financeiro',
    summary: 'Contas a receber, pagar, baixas, clientes e relatórios',
  },
  {
    value: 'rh',
    label: 'Pessoal / DP',
    summary: 'Departamento pessoal, colaboradores, folhas e área do cliente',
  },
  {
    value: 'funcionario',
    label: 'Operacional',
    summary: 'Atendimento, CRM, clientes, área do cliente e rotinas diárias',
  },
  {
    value: 'basico',
    label: 'Básico / Consulta',
    summary: 'Acesso enxuto apenas aos módulos expressamente habilitados',
  },
];

export const isAuditorMaster = (role: UserRole | null | undefined): boolean => role === 'auditor';

export const canManageTeamPermissions = (role: UserRole | null | undefined): boolean =>
  role === 'auditor';

export const normalizeAllowedModules = (
  modules: readonly SystemModuleKey[] | undefined,
  role: UserRole,
  isCompanyRestricted = false,
): SystemModuleKey[] => {
  if (role === 'auditor' && !isCompanyRestricted) {
    return [...ALL_SYSTEM_MODULE_KEYS];
  }
  const allowedSet = new Set<SystemModuleKey>(
    (modules || []).filter((m): m is SystemModuleKey => ALL_SYSTEM_MODULE_KEYS.includes(m)),
  );
  if (isCompanyRestricted) {
    for (const def of SYSTEM_MODULES) {
      if (def.officeOnly) {
        allowedSet.delete(def.key);
      }
    }
  }
  return ALL_SYSTEM_MODULE_KEYS.filter((key) => allowedSet.has(key));
};

export const deriveAllowedModulesFromLegacy = (
  papel: UserRole,
  perms?: Partial<StaffPermissions>,
  isCompanyRestricted = false,
): SystemModuleKey[] => {
  if (papel === 'auditor' && !isCompanyRestricted) {
    return [...ALL_SYSTEM_MODULE_KEYS];
  }
  const resolved = resolveStaffPermissions(papel, perms);
  const baseDefaults = new Set<SystemModuleKey>(
    DEFAULT_MODULES_BY_ROLE[papel] || DEFAULT_MODULES_BY_ROLE.basico,
  );
  const result = new Set<SystemModuleKey>();

  if (resolved.consultar) {
    result.add('painel');
    result.add('agenda');
  }
  if (baseDefaults.has('crm') && (resolved.gerenciarClientes || resolved.editar)) {
    result.add('crm');
  }
  if (resolved.gerenciarClientes || resolved.gerenciarContratos) {
    result.add('clientes');
  }
  if (resolved.gerenciarDocumentos || resolved.gerenciarPortal || baseDefaults.has('area')) {
    result.add('area');
  }
  if (resolved.gerenciarContratos || resolved.gerenciarDocumentos || baseDefaults.has('apoio')) {
    result.add('apoio');
  }
  if (baseDefaults.has('inteligencia')) {
    result.add('inteligencia');
  }
  if (resolved.editar || resolved.baixar || baseDefaults.has('financeiro')) {
    result.add('financeiro');
    result.add('fornecedores');
  }
  if (resolved.verRelatorios) {
    result.add('relatorios');
  }
  if (resolved.gerenciarRh) {
    result.add('pessoal');
  }
  if (resolved.escrituracaoFiscal) {
    result.add('contabil');
    result.add('fiscal');
  }
  if (resolved.verAuditoria) {
    result.add('auditoria');
  }
  if (resolved.configurarSistema) {
    result.add('configuracoes');
  }

  // Ensure users with explicit non-empty defaults never end up locked out of Painel
  if (result.size === 0 && resolved.consultar) {
    result.add('painel');
  }

  return normalizeAllowedModules([...result], papel, isCompanyRestricted);
};

export const resolveUserAllowedModules = (
  member: Pick<TeamMember, 'papel' | 'allowedModules' | 'permissions' | 'empresaId'> | null | undefined,
  effectiveRole: UserRole,
  effectivePerms: StaffPermissions,
  ignoreMemberOverrides = false,
): SystemModuleKey[] => {
  const isCompanyRestricted =
    !ignoreMemberOverrides &&
    Boolean(member?.empresaId && member.empresaId !== SELF_OFFICE_CLIENT_ID);

  if (effectiveRole === 'auditor' && !isCompanyRestricted) {
    return [...ALL_SYSTEM_MODULE_KEYS];
  }

  if (!ignoreMemberOverrides && Array.isArray(member?.allowedModules)) {
    return normalizeAllowedModules(member.allowedModules, effectiveRole, isCompanyRestricted);
  }

  if (ignoreMemberOverrides) {
    return normalizeAllowedModules(
      DEFAULT_MODULES_BY_ROLE[effectiveRole] || DEFAULT_MODULES_BY_ROLE.basico,
      effectiveRole,
      false,
    );
  }

  return deriveAllowedModulesFromLegacy(
    effectiveRole,
    member?.permissions || effectivePerms,
    isCompanyRestricted,
  );
};

export const syncStaffPermissionsFromAccess = (
  papel: UserRole,
  allowedModules: readonly SystemModuleKey[],
  actions: Partial<Pick<StaffPermissions, 'editar' | 'baixar' | 'excluir' | 'assinarDocumentos'>>,
  isCompanyRestricted = false,
): StaffPermissions => {
  if (papel === 'auditor' && !isCompanyRestricted) {
    return { ...DEFAULT_STAFF_PERMISSIONS.auditor };
  }

  const mods = new Set(normalizeAllowedModules(allowedModules, papel, isCompanyRestricted));
  const defaults = DEFAULT_STAFF_PERMISSIONS[papel] || DEFAULT_STAFF_PERMISSIONS.basico;
  const canEdit = actions.editar ?? defaults.editar;
  const canSettle = actions.baixar ?? defaults.baixar;
  const canDelete = actions.excluir ?? defaults.excluir;
  const canSign = actions.assinarDocumentos ?? defaults.assinarDocumentos;

  return {
    consultar: mods.size > 0,
    editar: canEdit,
    baixar: canSettle && mods.has('financeiro'),
    excluir: canDelete,
    gerenciarClientes: mods.has('clientes'),
    escrituracaoFiscal: mods.has('contabil') || mods.has('fiscal'),
    gerenciarContratos: mods.has('clientes') || mods.has('apoio'),
    gerenciarDocumentos: mods.has('area'),
    gerenciarRh: mods.has('pessoal'),
    gerenciarPortal: !isCompanyRestricted && mods.has('area') && canEdit,
    verRelatorios: mods.has('relatorios'),
    verAuditoria: !isCompanyRestricted && mods.has('auditoria'),
    assinarDocumentos: canSign,
    gerenciarUsuarios: false,
    configurarSistema: !isCompanyRestricted && mods.has('configuracoes'),
  };
};

export interface UserCompanyBinding {
  empresaId: string;
  empresaNome: string;
  isOfficeUser: boolean;
  isRestrictedToCompany: boolean;
}

export const resolveUserCompanyBinding = (
  member: Pick<TeamMember, 'empresaId'> | Pick<LocalUser, 'empresaId'> | null | undefined,
  clients: readonly Client[],
  providerName?: string,
): UserCompanyBinding => {
  const officeName = (providerName || 'APEX Inteligência Empresarial').trim();
  const rawId = (member?.empresaId || '').trim();
  if (!rawId || rawId === SELF_OFFICE_CLIENT_ID) {
    const officeClient = clients.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice);
    return {
      empresaId: officeClient?.id || SELF_OFFICE_CLIENT_ID,
      empresaNome: officeClient?.nome || officeName,
      isOfficeUser: true,
      isRestrictedToCompany: false,
    };
  }

  const matchedClient = clients.find((c) => c.id === rawId);
  if (!matchedClient) {
    return {
      empresaId: SELF_OFFICE_CLIENT_ID,
      empresaNome: officeName,
      isOfficeUser: true,
      isRestrictedToCompany: false,
    };
  }

  if (matchedClient.isSelfOffice || matchedClient.id === SELF_OFFICE_CLIENT_ID) {
    return {
      empresaId: matchedClient.id,
      empresaNome: matchedClient.nome || officeName,
      isOfficeUser: true,
      isRestrictedToCompany: false,
    };
  }

  return {
    empresaId: matchedClient.id,
    empresaNome: matchedClient.nome,
    isOfficeUser: false,
    isRestrictedToCompany: true,
  };
};

export const canUserAccessMainView = (
  view: MainView,
  opts: {
    effectiveRole: UserRole;
    isOriginalMaster: boolean;
    allowedModules: readonly SystemModuleKey[];
    isCompanyRestricted?: boolean;
  },
): boolean => {
  if (view === 'suporte') return true;
  if (opts.effectiveRole === 'auditor' && !opts.isCompanyRestricted) return true;

  const mods = new Set(opts.allowedModules);
  switch (view) {
    case 'painel':
      return mods.has('painel');
    case 'crm':
      return !opts.isCompanyRestricted && mods.has('crm');
    case 'gestao':
      return mods.has('clientes');
    case 'area':
      return mods.has('area');
    case 'apoio':
      return mods.has('apoio');
    case 'inteligencia':
      return mods.has('inteligencia');
    case 'agenda':
      return mods.has('agenda');
    case 'fin':
      return mods.has('financeiro');
    case 'fornecedores':
      return mods.has('fornecedores') || mods.has('financeiro');
    case 'relat':
      return mods.has('relatorios');
    case 'pessoal':
    case 'rh':
      return !opts.isCompanyRestricted && mods.has('pessoal');
    case 'contabil':
      return mods.has('contabil');
    case 'fiscal':
      return mods.has('fiscal');
    case 'usuarios':
      return (
        !opts.isCompanyRestricted &&
        (opts.isOriginalMaster || opts.effectiveRole === 'auditor' || mods.has('auditoria'))
      );
    case 'configuracoes':
      return !opts.isCompanyRestricted && mods.has('configuracoes');
    default:
      return false;
  }
};

export const getFirstAllowedMainView = (opts: {
  effectiveRole: UserRole;
  isOriginalMaster: boolean;
  allowedModules: readonly SystemModuleKey[];
  isCompanyRestricted?: boolean;
}): MainView => {
  const order: MainView[] = [
    'painel',
    'area',
    'gestao',
    'fin',
    'fornecedores',
    'pessoal',
    'contabil',
    'fiscal',
    'crm',
    'apoio',
    'agenda',
    'relat',
    'inteligencia',
    'usuarios',
    'configuracoes',
    'suporte',
  ];
  return order.find((v) => canUserAccessMainView(v, opts)) || 'suporte';
};

export interface TeamMutationGuardResult {
  allowed: boolean;
  error?: string;
}

export const guardMasterTeamMutation = (opts: {
  actorRole: UserRole;
  team: readonly TeamMember[];
  targetId?: string;
  nextRole?: UserRole;
  nextActive?: boolean;
  action: 'create' | 'update' | 'toggle_active' | 'delete';
}): TeamMutationGuardResult => {
  if (!canManageTeamPermissions(opts.actorRole)) {
    return {
      allowed: false,
      error: 'Apenas o Auditor Master pode cadastrar usuários ou alterar permissões da equipe.',
    };
  }

  if (opts.action === 'create') {
    return { allowed: true };
  }

  const target = opts.targetId ? opts.team.find((m) => m.id === opts.targetId) : undefined;
  if (!target) {
    return { allowed: true };
  }

  const isTargetActiveMaster = target.papel === 'auditor' && target.ativo !== false;
  if (!isTargetActiveMaster) {
    return { allowed: true };
  }

  const otherActiveMasters = opts.team.filter(
    (m) => m.id !== target.id && m.papel === 'auditor' && m.ativo !== false,
  );

  if (otherActiveMasters.length === 0) {
    if (opts.action === 'delete') {
      return {
        allowed: false,
        error: 'Não é possível excluir o único Auditor Master ativo do sistema.',
      };
    }
    if (opts.action === 'toggle_active' && opts.nextActive === false) {
      return {
        allowed: false,
        error: 'Não é possível desativar o único Auditor Master ativo do sistema.',
      };
    }
    if (
      opts.action === 'update' &&
      ((opts.nextRole && opts.nextRole !== 'auditor') || opts.nextActive === false)
    ) {
      return {
        allowed: false,
        error: 'Mantenha ao menos um Auditor Master ativo antes de alterar este perfil.',
      };
    }
  }

  return { allowed: true };
};

export interface ResolvedAuditCompany {
  empresaId: string;
  empresaNome: string;
}

export const resolveAuditCompany = (
  item: AuditLogItem,
  clients: readonly Client[],
  providerName?: string,
): ResolvedAuditCompany => {
  const officeClient = clients.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice);
  const officeId = officeClient?.id || SELF_OFFICE_CLIENT_ID;
  const officeName = officeClient?.nome || (providerName || 'APEX Inteligência Empresarial').trim();

  if (item.empresaId) {
    const matched = clients.find((c) => c.id === item.empresaId);
    if (matched) {
      return { empresaId: matched.id, empresaNome: matched.nome };
    }
    if (item.empresaNome) {
      return { empresaId: item.empresaId, empresaNome: item.empresaNome };
    }
  }
  if (item.empresaNome) {
    const matchedByName = clients.find(
      (c) => c.nome.toLowerCase() === item.empresaNome?.trim().toLowerCase(),
    );
    return {
      empresaId: matchedByName?.id || officeId,
      empresaNome: matchedByName?.nome || item.empresaNome,
    };
  }

  // Infer from legacy log text (client name or code)
  const hay = `${item.a || ''} ${item.q || ''}`.toLowerCase();
  const nonOfficeClients = clients
    .filter((c) => c.id !== SELF_OFFICE_CLIENT_ID && !c.isSelfOffice)
    .sort((a, b) => b.nome.length - a.nome.length);

  for (const client of nonOfficeClients) {
    const nameLower = client.nome.trim().toLowerCase();
    const baseNameLower = nameLower.replace(/\s*\(exemplo\)\s*$/i, '').trim();
    const codeLower = (client.codigo || '').trim().toLowerCase();
    if (
      (nameLower.length >= 4 && hay.includes(nameLower)) ||
      (baseNameLower.length >= 4 && hay.includes(baseNameLower)) ||
      (codeLower && hay.includes(codeLower))
    ) {
      return { empresaId: client.id, empresaNome: client.nome };
    }
  }

  return { empresaId: officeId, empresaNome: officeName };
};

export const summarizeUserAccess = (
  member: Pick<TeamMember, 'papel' | 'allowedModules' | 'permissions' | 'empresaId'>,
): { modulesLabel: string; actionsLabel: string; modulesCount: number } => {
  const isCompanyRestricted = Boolean(
    member.empresaId && member.empresaId !== SELF_OFFICE_CLIENT_ID,
  );
  if (member.papel === 'auditor' && !isCompanyRestricted) {
    return {
      modulesLabel: 'Acesso total (Auditor Master)',
      actionsLabel: 'Controle completo de módulos, equipe e auditoria',
      modulesCount: ALL_SYSTEM_MODULE_KEYS.length,
    };
  }

  const perms = resolveStaffPermissions(member.papel, member.permissions);
  const modules = resolveUserAllowedModules(member, member.papel, perms, false);
  const moduleLabels = modules
    .map((key) => SYSTEM_MODULES.find((m) => m.key === key)?.shortLabel || key)
    .slice(0, 4);
  const extraCount = Math.max(0, modules.length - moduleLabels.length);
  const modulesLabel =
    modules.length === 0
      ? 'Nenhum módulo liberado'
      : extraCount > 0
        ? `${moduleLabels.join(', ')} +${extraCount}`
        : moduleLabels.join(', ');

  const activeActions: string[] = [];
  if (perms.editar) activeActions.push('Editar');
  if (perms.baixar && modules.includes('financeiro')) activeActions.push('Baixas');
  if (perms.excluir) activeActions.push('Excluir');
  if (perms.assinarDocumentos) activeActions.push('Assinar CRC');

  return {
    modulesLabel,
    actionsLabel: activeActions.length > 0 ? activeActions.join(' · ') : 'Somente consulta',
    modulesCount: modules.length,
  };
};
