import fs from 'node:fs/promises';
import path from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { resolveServerDataDir } from './runtimePaths.js';
import {
  ClientActionKey,
  ClientGranularPermissions,
  ClientModuleKey,
  ClientStatus,
} from '../types/apex.js';
import {
  CLIENT_ACTION_LIST,
  CLIENT_MODULE_LIST,
} from '../utils/governancePermissions.js';
import { db } from '../db/index.js';
import { companyAccessPolicies, governanceAuditLogs } from '../db/schema.js';

export interface StoredCompanyAccessPolicy {
  clientId: string;
  clientName: string;
  portalEnabled: boolean;
  status: ClientStatus;
  granular: ClientGranularPermissions;
  updatedBy: string;
  updatedAt: string;
}

export interface StoredGovernanceAuditEntry {
  id: string;
  clientId?: string;
  actorName: string;
  actorRole: string;
  action: string;
  moduleKey?: string;
  visibility?: string;
  details: Record<string, unknown>;
  createdAt: string;
}

interface LocalGovernanceStore {
  policies: Record<string, StoredCompanyAccessPolicy>;
  auditLogs: StoredGovernanceAuditEntry[];
}

const VALID_MODULES = new Set<string>(CLIENT_MODULE_LIST.map((m) => m.key));
const VALID_ACTIONS = new Set<string>(CLIENT_ACTION_LIST.map((a) => a.key));
const VALID_STATUSES = new Set<string>(['ativo', 'inativo', 'em_implantacao']);

const DATA_DIR = resolveServerDataDir();
const LOCAL_STORE_PATH = path.join(DATA_DIR, 'governance-policies.json');
const MAX_LOCAL_AUDIT = 400;

export const sanitizeGranularPermissionsInput = (
  input: unknown,
): ClientGranularPermissions => {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const rawModules = (raw.modules && typeof raw.modules === 'object'
    ? raw.modules
    : {}) as Record<string, unknown>;
  const rawActions = (raw.actions && typeof raw.actions === 'object'
    ? raw.actions
    : {}) as Record<string, unknown>;
  const rawModuleActions = (raw.moduleActions && typeof raw.moduleActions === 'object'
    ? raw.moduleActions
    : {}) as Record<string, unknown>;

  const modules = {} as Record<ClientModuleKey, boolean>;
  for (const mod of CLIENT_MODULE_LIST) {
    modules[mod.key] = Boolean(rawModules[mod.key]);
  }

  const actions = {} as Record<ClientActionKey, boolean>;
  for (const act of CLIENT_ACTION_LIST) {
    actions[act.key] = Boolean(rawActions[act.key]);
  }

  const moduleActions: Partial<
    Record<ClientModuleKey, Partial<Record<ClientActionKey, boolean>>>
  > = {};
  for (const [modKey, val] of Object.entries(rawModuleActions)) {
    if (!VALID_MODULES.has(modKey) || !val || typeof val !== 'object') continue;
    const cleanedMap: Partial<Record<ClientActionKey, boolean>> = {};
    for (const [actKey, flag] of Object.entries(val as Record<string, unknown>)) {
      if (!VALID_ACTIONS.has(actKey) || typeof flag !== 'boolean') continue;
      cleanedMap[actKey as ClientActionKey] = flag;
    }
    if (Object.keys(cleanedMap).length > 0) {
      moduleActions[modKey as ClientModuleKey] = cleanedMap;
    }
  }

  return {
    modules,
    actions,
    ...(Object.keys(moduleActions).length > 0 ? { moduleActions } : {}),
  };
};

export interface AuthorizationCheckInput {
  sessionRole: 'admin' | 'client';
  sessionClientId?: string;
  targetClientId: string;
  moduleKey: ClientModuleKey;
  actionKey: ClientActionKey;
  policy: StoredCompanyAccessPolicy | null;
}

export interface AuthorizationCheckResult {
  allowed: boolean;
  reason: string;
  enforcedIsolation: boolean;
}

/**
 * Pure server-side company isolation & granular permission evaluator.
 * - Administrators have full access to all companies.
 * - Clients are strictly locked to their own `sessionClientId === targetClientId`.
 * - Inactive companies or disabled portals are immediately blocked.
 * - Module and granular action (including per-module overrides) are enforced.
 */
export const evaluateServerAuthorization = (
  input: AuthorizationCheckInput,
): AuthorizationCheckResult => {
  const targetId = String(input.targetClientId || '').trim();
  if (!targetId) {
    return {
      allowed: false,
      reason: 'Empresa de destino não informada.',
      enforcedIsolation: true,
    };
  }

  if (input.sessionRole === 'admin') {
    return {
      allowed: true,
      reason: 'Acesso administrativo integral autorizado.',
      enforcedIsolation: false,
    };
  }

  const sessionId = String(input.sessionClientId || '').trim();
  if (!sessionId || sessionId !== targetId) {
    return {
      allowed: false,
      reason: 'Isolamento entre empresas violado: acesso restrito exclusivamente à própria empresa.',
      enforcedIsolation: true,
    };
  }

  if (!input.policy) {
    return {
      allowed: false,
      reason: 'Política de acesso da empresa não encontrada no servidor.',
      enforcedIsolation: true,
    };
  }

  if (input.policy.status === 'inativo' || !input.policy.portalEnabled) {
    return {
      allowed: false,
      reason: 'Portal desabilitado ou empresa inativa.',
      enforcedIsolation: true,
    };
  }

  const { modules, actions, moduleActions } = input.policy.granular;
  if (!modules[input.moduleKey]) {
    return {
      allowed: false,
      reason: `Módulo "${input.moduleKey}" não liberado para esta empresa.`,
      enforcedIsolation: true,
    };
  }

  const override = moduleActions?.[input.moduleKey]?.[input.actionKey];
  const actionAllowed = override !== undefined ? override : Boolean(actions[input.actionKey]);
  if (!actionAllowed) {
    return {
      allowed: false,
      reason: `Ação "${input.actionKey}" não autorizada para esta empresa.`,
      enforcedIsolation: true,
    };
  }

  return {
    allowed: true,
    reason: 'Acesso autorizado conforme política granular da empresa.',
    enforcedIsolation: true,
  };
};

const readLocalStore = async (): Promise<LocalGovernanceStore> => {
  try {
    const raw = await fs.readFile(LOCAL_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalGovernanceStore>;
    return {
      policies: parsed.policies && typeof parsed.policies === 'object' ? parsed.policies : {},
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    return { policies: {}, auditLogs: [] };
  }
};

const writeLocalStore = async (store: LocalGovernanceStore): Promise<void> => {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${LOCAL_STORE_PATH}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tempPath, LOCAL_STORE_PATH);
};

export const getCompanyAccessPolicy = async (
  clientId: string,
): Promise<{ policy: StoredCompanyAccessPolicy | null; storage: 'postgresql' | 'local' }> => {
  const cleanId = clientId.trim();
  if (!cleanId) return { policy: null, storage: 'local' };

  try {
    const [row] = await db
      .select()
      .from(companyAccessPolicies)
      .where(eq(companyAccessPolicies.clientExternalId, cleanId))
      .limit(1);

    if (row) {
      return {
        storage: 'postgresql',
        policy: {
          clientId: row.clientExternalId,
          clientName: row.clientName,
          portalEnabled: row.portalEnabled,
          status: (VALID_STATUSES.has(row.status) ? row.status : 'ativo') as ClientStatus,
          granular: sanitizeGranularPermissionsInput({
            modules: row.modulesJson,
            actions: row.actionsJson,
            moduleActions: row.moduleActionsJson,
          }),
          updatedBy: row.updatedBy,
          updatedAt: row.updatedAt.toISOString(),
        },
      };
    }
  } catch {
    // Fallback cleanly to local server store when PostgreSQL is unreachable
  }

  const local = await readLocalStore();
  return {
    storage: 'local',
    policy: local.policies[cleanId] || null,
  };
};

export const saveCompanyAccessPolicy = async (params: {
  clientId: string;
  clientName: string;
  portalEnabled: boolean;
  status: ClientStatus;
  granular: ClientGranularPermissions;
  actorName: string;
  actorRole?: string;
}): Promise<{ policy: StoredCompanyAccessPolicy; storage: 'postgresql' | 'local' }> => {
  const cleanId = params.clientId.trim();
  const cleanStatus: ClientStatus = VALID_STATUSES.has(params.status) ? params.status : 'ativo';
  const cleanGranular = sanitizeGranularPermissionsInput(params.granular);
  const nowIso = new Date().toISOString();
  const actorName = params.actorName.trim() || 'Administrador';
  const actorRole = params.actorRole?.trim() || 'admin';

  const record: StoredCompanyAccessPolicy = {
    clientId: cleanId,
    clientName: params.clientName.trim() || cleanId,
    portalEnabled: Boolean(params.portalEnabled),
    status: cleanStatus,
    granular: {
      ...cleanGranular,
      updatedAt: nowIso,
      updatedBy: actorName,
    },
    updatedBy: actorName,
    updatedAt: nowIso,
  };

  let storage: 'postgresql' | 'local' = 'local';

  try {
    await db
      .insert(companyAccessPolicies)
      .values({
        clientExternalId: record.clientId,
        clientName: record.clientName,
        portalEnabled: record.portalEnabled,
        status: record.status,
        modulesJson: record.granular.modules,
        actionsJson: record.granular.actions,
        moduleActionsJson: (record.granular.moduleActions || {}) as Record<
          string,
          Record<string, boolean>
        >,
        updatedBy: record.updatedBy,
        updatedAt: new Date(nowIso),
      })
      .onConflictDoUpdate({
        target: companyAccessPolicies.clientExternalId,
        set: {
          clientName: record.clientName,
          portalEnabled: record.portalEnabled,
          status: record.status,
          modulesJson: record.granular.modules,
          actionsJson: record.granular.actions,
          moduleActionsJson: (record.granular.moduleActions || {}) as Record<
            string,
            Record<string, boolean>
          >,
          updatedBy: record.updatedBy,
          updatedAt: new Date(nowIso),
        },
      });

    await db.insert(governanceAuditLogs).values({
      clientExternalId: record.clientId,
      actorName,
      actorRole,
      action: `Atualizou permissões granulares de ${record.clientName}`,
      moduleKey: 'permissoes',
      visibility: 'interno',
      detailsJson: {
        portalEnabled: record.portalEnabled,
        status: record.status,
        enabledModules: Object.entries(record.granular.modules)
          .filter(([, enabled]) => enabled)
          .map(([k]) => k),
        enabledActions: Object.entries(record.granular.actions)
          .filter(([, enabled]) => enabled)
          .map(([k]) => k),
      },
    });
    storage = 'postgresql';
  } catch {
    // Continue to atomic local server store below
  }

  const local = await readLocalStore();
  local.policies[record.clientId] = record;
  local.auditLogs.unshift({
    id: `gov-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    clientId: record.clientId,
    actorName,
    actorRole,
    action: `Atualizou permissões granulares de ${record.clientName}`,
    moduleKey: 'permissoes',
    visibility: 'interno',
    details: {
      portalEnabled: record.portalEnabled,
      status: record.status,
      enabledModulesCount: Object.values(record.granular.modules).filter(Boolean).length,
      enabledActionsCount: Object.values(record.granular.actions).filter(Boolean).length,
    },
    createdAt: nowIso,
  });
  local.auditLogs = local.auditLogs.slice(0, MAX_LOCAL_AUDIT);
  await writeLocalStore(local);

  return { policy: record, storage };
};

export const listGovernanceAuditEntries = async (
  clientId?: string,
  limit = 50,
): Promise<{ entries: StoredGovernanceAuditEntry[]; storage: 'postgresql' | 'local' }> => {
  const safeLimit = Math.min(200, Math.max(1, Math.round(limit)));
  const cleanClient = clientId?.trim();

  try {
    const query = cleanClient
      ? db
          .select()
          .from(governanceAuditLogs)
          .where(eq(governanceAuditLogs.clientExternalId, cleanClient))
          .orderBy(desc(governanceAuditLogs.createdAt))
          .limit(safeLimit)
      : db
          .select()
          .from(governanceAuditLogs)
          .orderBy(desc(governanceAuditLogs.createdAt))
          .limit(safeLimit);

    const rows = await query;
    return {
      storage: 'postgresql',
      entries: rows.map((r) => ({
        id: String(r.id),
        clientId: r.clientExternalId || undefined,
        actorName: r.actorName,
        actorRole: r.actorRole,
        action: r.action,
        moduleKey: r.moduleKey || undefined,
        visibility: r.visibility || undefined,
        details: (r.detailsJson || {}) as Record<string, unknown>,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  } catch {
    const local = await readLocalStore();
    const filtered = cleanClient
      ? local.auditLogs.filter((l) => l.clientId === cleanClient)
      : local.auditLogs;
    return {
      storage: 'local',
      entries: filtered.slice(0, safeLimit),
    };
  }
};
