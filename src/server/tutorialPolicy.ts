import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveServerDataDir } from './runtimePaths.js';
import type {
  ClientTutorialAccessConfig,
  TutorialModuleId,
} from '../types/apex.js';
import {
  getClientEligibleModules,
  getClientEligibleTutorials,
  getTutorialById,
  getTutorialModuleById,
  isClientEligibleScope,
  TUTORIAL_CATALOG_VERSION,
} from '../utils/tutorialCatalog.js';

export interface StoredClientTutorialPolicy {
  clientId: string;
  clientName: string;
  config: ClientTutorialAccessConfig;
  updatedAt: string;
  updatedBy: string;
}

export interface TutorialPolicyAuditEntry {
  id: string;
  clientId: string;
  clientName: string;
  actorName: string;
  actorRole: string;
  action: string;
  summary: string;
  createdAt: string;
}

interface TutorialPolicyFileStore {
  policies: Record<string, StoredClientTutorialPolicy>;
  audit: TutorialPolicyAuditEntry[];
}

const DATA_DIR = resolveServerDataDir();
const STORE_PATH = path.join(DATA_DIR, 'tutorial-policies.json');

const EMPTY_STORE: TutorialPolicyFileStore = {
  policies: {},
  audit: [],
};

const ELIGIBLE_MODULE_IDS = new Set<string>(getClientEligibleModules().map((m) => m.id));
const ELIGIBLE_TUTORIAL_IDS = new Set<string>(getClientEligibleTutorials().map((t) => t.id));

/**
 * Somente o Auditor Master pode alterar permissões de tutoriais por empresa cliente.
 */
export const canRoleManageTutorialPolicies = (actorRole: string | undefined): boolean =>
  String(actorRole || '').trim().toLowerCase() === 'auditor';

/**
 * Sanitiza e valida qualquer política enviada para uma empresa cliente:
 * - Remove IDs desconhecidos ou inválidos.
 * - Bloqueia terminantemente qualquer módulo ou tutorial exclusivo do escritório
 *   (`admin_escritorio` / `operacional_escritorio`).
 */
export const sanitizeClientTutorialPolicyInput = (
  raw: unknown,
  actorName = 'Auditor Master',
): ClientTutorialAccessConfig => {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawModules =
    obj.enabledModules && typeof obj.enabledModules === 'object'
      ? (obj.enabledModules as Record<string, unknown>)
      : {};
  const rawTutorials =
    obj.enabledTutorials && typeof obj.enabledTutorials === 'object'
      ? (obj.enabledTutorials as Record<string, unknown>)
      : {};
  const rawKnown = Array.isArray(obj.knownTutorialIds) ? obj.knownTutorialIds : [];

  const enabledModules: Record<string, boolean> = {};
  for (const modId of ELIGIBLE_MODULE_IDS) {
    if (Object.prototype.hasOwnProperty.call(rawModules, modId)) {
      enabledModules[modId] = Boolean(rawModules[modId]);
    }
  }

  const enabledTutorials: Record<string, boolean> = {};
  for (const tutId of ELIGIBLE_TUTORIAL_IDS) {
    if (Object.prototype.hasOwnProperty.call(rawTutorials, tutId)) {
      enabledTutorials[tutId] = Boolean(rawTutorials[tutId]);
    }
  }

  const knownSet = new Set<string>();
  for (const id of rawKnown) {
    if (typeof id === 'string' && ELIGIBLE_TUTORIAL_IDS.has(id)) {
      knownSet.add(id);
    }
  }
  for (const id of Object.keys(enabledTutorials)) {
    knownSet.add(id);
  }

  const acknowledgedCatalogVersion =
    typeof obj.acknowledgedCatalogVersion === 'string' &&
    obj.acknowledgedCatalogVersion.trim().length > 0
      ? obj.acknowledgedCatalogVersion.trim().slice(0, 40)
      : TUTORIAL_CATALOG_VERSION;

  return {
    enabledModules,
    enabledTutorials,
    acknowledgedCatalogVersion,
    knownTutorialIds: Array.from(knownSet),
    updatedAt: new Date().toISOString(),
    updatedBy: String(actorName || 'Auditor Master').slice(0, 120),
  };
};

export interface TutorialServerAuthInput {
  sessionRole: 'auditor' | 'office' | 'client';
  sessionClientId?: string;
  targetClientId: string;
  clientActive: boolean;
  portalEnabled: boolean;
  contractedModuleIds: string[];
  tutorialId?: string;
  moduleId?: string;
  policy: StoredClientTutorialPolicy | null;
}

export interface TutorialServerAuthDecision {
  allowed: boolean;
  reason: string;
  visibleTutorialIds: string[];
  policyVersion: string;
  enforcedBy: 'server_policy' | 'contracted_default';
}

/**
 * Avaliador autoritativo server-side de acesso a tutoriais (fail-closed):
 * - Isolamento estrito por empresa: um cliente nunca acessa tutoriais de outra empresa.
 * - Separação absoluta de escopo: um cliente nunca acessa tutoriais internos do escritório.
 * - Respeita módulos contratados/habilitados da empresa e política salva pelo Auditor Master.
 * - Novos tutoriais criados após a última revisão do Auditor Master ficam bloqueados até aprovação.
 */
export const evaluateTutorialServerAuthorization = (
  input: TutorialServerAuthInput,
): TutorialServerAuthDecision => {
  const targetClientId = String(input.targetClientId || '').trim();
  const sessionClientId = String(input.sessionClientId || '').trim();

  if (input.sessionRole === 'auditor') {
    const allEligible = getClientEligibleTutorials().map((t) => t.id);
    return {
      allowed: true,
      reason: 'Acesso administrativo concedido ao Auditor Master.',
      visibleTutorialIds: allEligible,
      policyVersion: TUTORIAL_CATALOG_VERSION,
      enforcedBy: input.policy ? 'server_policy' : 'contracted_default',
    };
  }

  if (input.sessionRole === 'office') {
    const allEligible = getClientEligibleTutorials().map((t) => t.id);
    return {
      allowed: true,
      reason: 'Consulta interna da equipe do escritório autorizada.',
      visibleTutorialIds: allEligible,
      policyVersion: TUTORIAL_CATALOG_VERSION,
      enforcedBy: input.policy ? 'server_policy' : 'contracted_default',
    };
  }

  // Sessão de cliente — regras fail-closed
  if (!targetClientId || !sessionClientId || sessionClientId !== targetClientId) {
    return {
      allowed: false,
      reason: 'Isolamento por empresa violado: um cliente não pode consultar tutoriais de outra empresa.',
      visibleTutorialIds: [],
      policyVersion: TUTORIAL_CATALOG_VERSION,
      enforcedBy: 'server_policy',
    };
  }

  if (!input.clientActive) {
    return {
      allowed: false,
      reason: 'Empresa inativa: acesso à Central de Ajuda do cliente suspenso.',
      visibleTutorialIds: [],
      policyVersion: TUTORIAL_CATALOG_VERSION,
      enforcedBy: 'server_policy',
    };
  }

  if (!input.portalEnabled) {
    return {
      allowed: false,
      reason: 'Portal do cliente bloqueado pelo escritório.',
      visibleTutorialIds: [],
      policyVersion: TUTORIAL_CATALOG_VERSION,
      enforcedBy: 'server_policy',
    };
  }

  const contractedSet = new Set<string>(
    (input.contractedModuleIds || []).filter((id) => ELIGIBLE_MODULE_IDS.has(id)),
  );

  const visibleTutorialIds = getClientEligibleTutorials()
    .filter((item) => {
      if (!contractedSet.has(item.moduleId)) return false;
      if (input.policy) {
        return Boolean(input.policy.config.enabledTutorials[item.id]);
      }
      return true;
    })
    .map((item) => item.id);

  const visibleSet = new Set(visibleTutorialIds);

  if (input.tutorialId) {
    const tut = getTutorialById(input.tutorialId);
    if (!tut) {
      return {
        allowed: false,
        reason: 'Tutorial inexistente no catálogo oficial.',
        visibleTutorialIds,
        policyVersion: TUTORIAL_CATALOG_VERSION,
        enforcedBy: input.policy ? 'server_policy' : 'contracted_default',
      };
    }
    if (!isClientEligibleScope(tut.scope)) {
      return {
        allowed: false,
        reason: 'Tutorial interno exclusivo do escritório APEX não permitido na Área do Cliente.',
        visibleTutorialIds,
        policyVersion: TUTORIAL_CATALOG_VERSION,
        enforcedBy: 'server_policy',
      };
    }
    if (!visibleSet.has(tut.id)) {
      return {
        allowed: false,
        reason: 'Tutorial não autorizado para esta empresa ou módulo não contratado.',
        visibleTutorialIds,
        policyVersion: TUTORIAL_CATALOG_VERSION,
        enforcedBy: input.policy ? 'server_policy' : 'contracted_default',
      };
    }
  }

  if (input.moduleId) {
    const mod = getTutorialModuleById(input.moduleId as TutorialModuleId);
    if (!mod || !isClientEligibleScope(mod.scope)) {
      return {
        allowed: false,
        reason: 'Módulo interno exclusivo do escritório APEX não permitido na Área do Cliente.',
        visibleTutorialIds,
        policyVersion: TUTORIAL_CATALOG_VERSION,
        enforcedBy: 'server_policy',
      };
    }
    if (!contractedSet.has(mod.id)) {
      return {
        allowed: false,
        reason: 'Módulo não contratado ou não habilitado para esta empresa.',
        visibleTutorialIds,
        policyVersion: TUTORIAL_CATALOG_VERSION,
        enforcedBy: 'server_policy',
      };
    }
    const hasVisibleInModule = getClientEligibleTutorials().some(
      (t) => t.moduleId === mod.id && visibleSet.has(t.id),
    );
    if (!hasVisibleInModule) {
      return {
        allowed: false,
        reason: 'Nenhum tutorial deste módulo está liberado pelo Auditor Master para esta empresa.',
        visibleTutorialIds,
        policyVersion: TUTORIAL_CATALOG_VERSION,
        enforcedBy: input.policy ? 'server_policy' : 'contracted_default',
      };
    }
  }

  return {
    allowed: true,
    reason: 'Acesso autorizado aos tutoriais liberados para a empresa.',
    visibleTutorialIds,
    policyVersion: TUTORIAL_CATALOG_VERSION,
    enforcedBy: input.policy ? 'server_policy' : 'contracted_default',
  };
};

const readStore = async (): Promise<TutorialPolicyFileStore> => {
  try {
    const raw = await fs.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TutorialPolicyFileStore>;
    return {
      policies: parsed.policies && typeof parsed.policies === 'object' ? parsed.policies : {},
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
    };
  } catch {
    return { ...EMPTY_STORE, policies: {}, audit: [] };
  }
};

const writeStoreAtomic = async (store: TutorialPolicyFileStore): Promise<void> => {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmpPath = `${STORE_PATH}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tmpPath, STORE_PATH);
};

export const getClientTutorialPolicy = async (
  clientId: string,
): Promise<{ policy: StoredClientTutorialPolicy | null; catalogVersion: string }> => {
  const safeId = String(clientId || '').trim();
  if (!safeId) {
    return { policy: null, catalogVersion: TUTORIAL_CATALOG_VERSION };
  }
  const store = await readStore();
  return {
    policy: store.policies[safeId] || null,
    catalogVersion: TUTORIAL_CATALOG_VERSION,
  };
};

export const saveClientTutorialPolicy = async (params: {
  clientId: string;
  clientName: string;
  config: unknown;
  actorName: string;
  actorRole: string;
}): Promise<{
  policy: StoredClientTutorialPolicy;
  auditEntry: TutorialPolicyAuditEntry;
}> => {
  if (!canRoleManageTutorialPolicies(params.actorRole)) {
    throw new Error('FORBIDDEN_NOT_AUDITOR_MASTER');
  }

  const safeClientId = String(params.clientId || '').trim().slice(0, 120);
  const safeClientName = String(params.clientName || safeClientId).trim().slice(0, 180);
  const safeActorName = String(params.actorName || 'Auditor Master').trim().slice(0, 120);

  const sanitizedConfig = sanitizeClientTutorialPolicyInput(params.config, safeActorName);
  const nowIso = new Date().toISOString();

  const policy: StoredClientTutorialPolicy = {
    clientId: safeClientId,
    clientName: safeClientName,
    config: sanitizedConfig,
    updatedAt: nowIso,
    updatedBy: safeActorName,
  };

  const enabledCount = Object.values(sanitizedConfig.enabledTutorials).filter(Boolean).length;
  const auditEntry: TutorialPolicyAuditEntry = {
    id: `tut-aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    clientId: safeClientId,
    clientName: safeClientName,
    actorName: safeActorName,
    actorRole: 'auditor',
    action: 'atualizar_permissoes_tutoriais',
    summary: `Atualizou permissões de tutoriais (${enabledCount} tutorial(is) liberado(s))`,
    createdAt: nowIso,
  };

  const store = await readStore();
  store.policies[safeClientId] = policy;
  store.audit = [auditEntry, ...store.audit].slice(0, 300);
  await writeStoreAtomic(store);

  return { policy, auditEntry };
};

export const listTutorialGovernanceAudit = async (
  clientId?: string,
  limit = 50,
): Promise<{ entries: TutorialPolicyAuditEntry[] }> => {
  const store = await readStore();
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
  const filtered = clientId
    ? store.audit.filter((e) => e.clientId === clientId)
    : store.audit;
  return { entries: filtered.slice(0, safeLimit) };
};
