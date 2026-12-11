import { Client, Contract, LocalUser, TeamMember } from '../types/apex.js';

export const CLIENT_CODE_PREFIX = 'CLI';
export const LEGACY_CLIENT_CODE_PREFIX = 'EMP';
export const USER_CODE_PREFIX = 'USR';
export const CONTRACT_CODE_PREFIX = 'CTR';

const DEFAULT_PAD_LENGTH = 4;

export const normalizeEntityCode = (raw?: string | null): string =>
  (raw || '').trim().toUpperCase();

export const formatEntityCode = (
  prefix: string,
  seq: number,
  padLength = DEFAULT_PAD_LENGTH,
): string => {
  const safeSeq = Math.max(1, Math.floor(Number.isFinite(seq) ? seq : 1));
  return `${prefix.toUpperCase()}-${String(safeSeq).padStart(padLength, '0')}`;
};

export const extractCodeSequence = (
  code: string | undefined | null,
  prefix: string,
): number | null => {
  const norm = normalizeEntityCode(code);
  if (!norm) return null;
  const escapedPrefix = prefix.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = norm.match(new RegExp(`^${escapedPrefix}-(\\d+)$`));
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/**
 * Compares two entity codes naturally by prefix and numeric sequence (CLI-0002 before CLI-0010).
 */
export const compareEntityCodes = (
  a?: string | null,
  b?: string | null,
): number => {
  const normA = normalizeEntityCode(a);
  const normB = normalizeEntityCode(b);
  if (normA === normB) return 0;
  if (!normA) return 1;
  if (!normB) return -1;

  const matchA = normA.match(/^([A-Z]+)-(\d+)$/);
  const matchB = normB.match(/^([A-Z]+)-(\d+)$/);
  if (matchA && matchB && matchA[1] === matchB[1]) {
    return Number.parseInt(matchA[2], 10) - Number.parseInt(matchB[2], 10);
  }
  return normA.localeCompare(normB, 'pt-BR', { numeric: true });
};

/**
 * Converts a legacy client code (EMP-0001) to the standardized client prefix (CLI-0001).
 */
export const migrateLegacyClientCode = (raw?: string | null): string => {
  const norm = normalizeEntityCode(raw);
  if (!norm) return '';
  const legacySeq = extractCodeSequence(norm, LEGACY_CLIENT_CODE_PREFIX);
  if (legacySeq !== null) {
    return formatEntityCode(CLIENT_CODE_PREFIX, legacySeq);
  }
  const currentSeq = extractCodeSequence(norm, CLIENT_CODE_PREFIX);
  if (currentSeq !== null) {
    return formatEntityCode(CLIENT_CODE_PREFIX, currentSeq);
  }
  return norm;
};

/**
 * Generates the next sequential, guaranteed-unique entity code (e.g. CLI-0001, USR-0001).
 */
export const generateNextUniqueCode = (
  prefix: string,
  existingCodes: Array<string | undefined | null>,
): string => {
  const upperPrefix = prefix.toUpperCase();
  const used = new Set<string>();
  let maxSeq = 0;

  for (const raw of existingCodes) {
    const norm = normalizeEntityCode(raw);
    if (!norm) continue;
    used.add(norm);
    const seq = extractCodeSequence(norm, upperPrefix);
    if (seq !== null && seq > maxSeq) {
      maxSeq = seq;
    }
  }

  let nextSeq = maxSeq + 1;
  let candidate = formatEntityCode(upperPrefix, nextSeq);
  while (used.has(candidate)) {
    nextSeq += 1;
    candidate = formatEntityCode(upperPrefix, nextSeq);
  }
  return candidate;
};

export const generateNextClientCode = (
  clients: Array<Pick<Client, 'codigo'>>,
): string =>
  generateNextUniqueCode(
    CLIENT_CODE_PREFIX,
    clients.map((c) => migrateLegacyClientCode(c.codigo)),
  );

export const generateNextUserCode = (
  team: Array<Pick<TeamMember, 'codigo'>>,
  authUsers: Array<Pick<LocalUser, 'codigo'>> = [],
): string =>
  generateNextUniqueCode(USER_CODE_PREFIX, [
    ...team.map((m) => m.codigo),
    ...authUsers.map((u) => u.codigo),
  ]);

export const generateNextContractCode = (
  contracts: Array<Pick<Contract, 'codigo'>>,
): string => generateNextUniqueCode(CONTRACT_CODE_PREFIX, contracts.map((m) => m.codigo));

/**
 * Validates a custom or auto-generated client code for format and uniqueness.
 */
export const validateCustomClientCode = (
  rawCode: string,
  clients: Array<Pick<Client, 'id' | 'codigo'>>,
  excludeClientId?: string,
): { valid: boolean; normalized: string; message?: string } => {
  const trimmed = normalizeEntityCode(rawCode);
  if (!trimmed) {
    return { valid: false, normalized: '', message: 'Informe um código para o cliente (ex.: CLI-0001).' };
  }
  const normalized = migrateLegacyClientCode(trimmed);
  if (!/^[A-Z]{2,6}-\d{1,6}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      message: 'Formato inválido. Use o padrão CLI-0001 (prefixo + hífen + número).',
    };
  }
  const duplicate = clients.find(
    (c) =>
      c.id !== excludeClientId &&
      migrateLegacyClientCode(c.codigo) === normalized,
  );
  if (duplicate) {
    return {
      valid: false,
      normalized,
      message: `O código ${normalized} já está em uso por outro cliente.`,
    };
  }
  return { valid: true, normalized };
};

/**
 * Guarantees every Contract in the list has a unique, non-empty `codigo` (CTR-XXXX).
 * Preserves existing valid unique codes; assigns sequential codes to missing or duplicate ones.
 */
export const ensureContractsHaveUniqueCodes = (contracts: Contract[]): Contract[] => {
  const used = new Set<string>();
  let maxSeq = 0;

  const validIndexSet = new Set<number>();
  contracts.forEach((contract, idx) => {
    const norm = normalizeEntityCode(contract.codigo);
    if (norm && !used.has(norm)) {
      used.add(norm);
      validIndexSet.add(idx);
      const seq = extractCodeSequence(norm, CONTRACT_CODE_PREFIX);
      if (seq !== null && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  });

  if (validIndexSet.size === contracts.length) {
    const needsCaseNorm = contracts.some((m) => m.codigo !== normalizeEntityCode(m.codigo));
    if (!needsCaseNorm) return contracts;
    return contracts.map((m) => ({ ...m, codigo: normalizeEntityCode(m.codigo) }));
  }

  let nextSeq = maxSeq;
  return contracts.map((contract, idx) => {
    if (validIndexSet.has(idx)) {
      const norm = normalizeEntityCode(contract.codigo);
      return contract.codigo === norm ? contract : { ...contract, codigo: norm };
    }
    let candidate = '';
    do {
      nextSeq += 1;
      candidate = formatEntityCode(CONTRACT_CODE_PREFIX, nextSeq);
    } while (used.has(candidate));
    used.add(candidate);
    return { ...contract, codigo: candidate };
  });
};

/**
 * Guarantees every Client in the list has a unique, non-empty `codigo` (CLI-XXXX).
 * Automatically migrates legacy EMP-XXXX codes to CLI-XXXX preserving sequence numbers,
 * preserves valid unique CLI-XXXX codes, and assigns sequential codes to missing or duplicate ones.
 */
export const ensureClientsHaveUniqueCodes = (clients: Client[]): Client[] => {
  const used = new Set<string>();
  let maxSeq = 0;

  // First pass: migrate legacy EMP-XXXX -> CLI-XXXX and collect valid unique existing codes
  const resolved = new Map<number, string>();
  clients.forEach((client, idx) => {
    const migrated = migrateLegacyClientCode(client.codigo);
    if (migrated && !used.has(migrated)) {
      used.add(migrated);
      resolved.set(idx, migrated);
      const seq = extractCodeSequence(migrated, CLIENT_CODE_PREFIX);
      if (seq !== null && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  });

  if (resolved.size === clients.length) {
    const needsUpdate = clients.some((c, idx) => c.codigo !== resolved.get(idx));
    if (!needsUpdate) return clients;
    return clients.map((c, idx) => {
      const target = resolved.get(idx)!;
      return c.codigo === target ? c : { ...c, codigo: target };
    });
  }

  let nextSeq = maxSeq;
  return clients.map((client, idx) => {
    const kept = resolved.get(idx);
    if (kept) {
      return client.codigo === kept ? client : { ...client, codigo: kept };
    }
    let candidate = '';
    do {
      nextSeq += 1;
      candidate = formatEntityCode(CLIENT_CODE_PREFIX, nextSeq);
    } while (used.has(candidate));
    used.add(candidate);
    return { ...client, codigo: candidate };
  });
};

/**
 * Re-sequences all client codes contiguously as CLI-0001, CLI-0002, ... CLI-NNNN
 * preserving their current order and reporting how many records changed.
 */
export const renumberClientsSequentialCodes = (
  clients: Client[],
): { clients: Client[]; changedCount: number } => {
  let changedCount = 0;
  const updated = clients.map((client, idx) => {
    const nextCode = formatEntityCode(CLIENT_CODE_PREFIX, idx + 1);
    if (client.codigo !== nextCode) {
      changedCount += 1;
      return { ...client, codigo: nextCode };
    }
    return client;
  });
  return { clients: changedCount > 0 ? updated : clients, changedCount };
};

/**
 * Guarantees every TeamMember has a unique, non-empty `codigo` (USR-XXXX).
 */
export const ensureTeamHasUniqueCodes = (
  team: TeamMember[],
  reservedCodes: Array<string | undefined | null> = [],
): TeamMember[] => {
  const used = new Set<string>();
  let maxSeq = 0;

  for (const raw of reservedCodes) {
    const norm = normalizeEntityCode(raw);
    if (!norm) continue;
    used.add(norm);
    const seq = extractCodeSequence(norm, USER_CODE_PREFIX);
    if (seq !== null && seq > maxSeq) {
      maxSeq = seq;
    }
  }

  const validIndexSet = new Set<number>();
  team.forEach((member, idx) => {
    const norm = normalizeEntityCode(member.codigo);
    if (norm && !used.has(norm)) {
      used.add(norm);
      validIndexSet.add(idx);
      const seq = extractCodeSequence(norm, USER_CODE_PREFIX);
      if (seq !== null && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  });

  if (validIndexSet.size === team.length) {
    const needsCaseNorm = team.some((m) => m.codigo !== normalizeEntityCode(m.codigo));
    if (!needsCaseNorm) return team;
    return team.map((m) => ({ ...m, codigo: normalizeEntityCode(m.codigo) }));
  }

  let nextSeq = maxSeq;
  return team.map((member, idx) => {
    if (validIndexSet.has(idx)) {
      const norm = normalizeEntityCode(member.codigo);
      return member.codigo === norm ? member : { ...member, codigo: norm };
    }
    let candidate = '';
    do {
      nextSeq += 1;
      candidate = formatEntityCode(USER_CODE_PREFIX, nextSeq);
    } while (used.has(candidate));
    used.add(candidate);
    return { ...member, codigo: candidate };
  });
};

/**
 * Guarantees every LocalUser in auth storage has a unique `codigo` (USR-XXXX),
 * syncing with matching TeamMember records when available.
 */
export const ensureAuthUsersHaveUniqueCodes = (
  authUsers: LocalUser[],
  team: TeamMember[] = [],
): LocalUser[] => {
  const used = new Set<string>();
  let maxSeq = 0;

  const track = (raw?: string | null) => {
    const norm = normalizeEntityCode(raw);
    if (!norm) return;
    used.add(norm);
    const seq = extractCodeSequence(norm, USER_CODE_PREFIX);
    if (seq !== null && seq > maxSeq) {
      maxSeq = seq;
    }
  };

  for (const m of team) track(m.codigo);

  const assigned: Array<string | null> = authUsers.map((u) => {
    const teamMatch = team.find(
      (m) =>
        m.id === u.id ||
        m.user.trim().toLowerCase() === u.user.trim().toLowerCase(),
    );
    if (teamMatch?.codigo) {
      const norm = normalizeEntityCode(teamMatch.codigo);
      track(norm);
      return norm;
    }
    const existingNorm = normalizeEntityCode(u.codigo);
    if (existingNorm && !used.has(existingNorm)) {
      track(existingNorm);
      return existingNorm;
    }
    return null;
  });

  let nextSeq = maxSeq;
  let changed = false;
  const result = authUsers.map((u, idx) => {
    let finalCode = assigned[idx];
    if (!finalCode) {
      do {
        nextSeq += 1;
        finalCode = formatEntityCode(USER_CODE_PREFIX, nextSeq);
      } while (used.has(finalCode));
      used.add(finalCode);
    }
    if (u.codigo !== finalCode) {
      changed = true;
      return { ...u, codigo: finalCode };
    }
    return u;
  });

  return changed ? result : authUsers;
};

/**
 * Flexible filter matching for entity codes.
 * Matches:
 * - Full code or substring: "CLI-0001", "cli-01", "USR-0002", "CTR-0001"
 * - Prefix only: "CLI", "USR", "CTR"
 * - Numeric shorthand: "1", "01", "0001" against "CLI-0001"
 * - Legacy client alias: "EMP-0001" or "EMP-1" also matches "CLI-0001"
 */
export const matchesEntityCodeFilter = (
  code: string | undefined | null,
  rawQuery: string,
): boolean => {
  const query = rawQuery.trim().toUpperCase();
  if (!query) return true;

  const normCode = normalizeEntityCode(code);
  if (!normCode) return false;

  // Support legacy EMP query alias when matching CLI client codes
  const effectiveQuery =
    normCode.startsWith(`${CLIENT_CODE_PREFIX}-`) && /^EMP([-\s]?\d*)?$/.test(query)
      ? query.replace(/^EMP/, CLIENT_CODE_PREFIX)
      : query;

  if (normCode.includes(effectiveQuery)) return true;

  // Compact match ignoring hyphens/spaces (e.g., "CLI0001" or "CLI1")
  const compactCode = normCode.replace(/[^A-Z0-9]/g, '');
  const compactQuery = effectiveQuery.replace(/[^A-Z0-9]/g, '');
  if (compactQuery && compactCode.includes(compactQuery)) return true;

  // Numeric shorthand match: "1" or "01" matches "CLI-0001" (sequence 1)
  const codeNumMatch = normCode.match(/(\d+)$/);
  if (codeNumMatch) {
    const codeSeq = Number.parseInt(codeNumMatch[1], 10);
    // Pure numeric query (e.g. "1", "001", "12")
    if (/^\d+$/.test(effectiveQuery)) {
      const querySeq = Number.parseInt(effectiveQuery, 10);
      if (codeSeq === querySeq) return true;
      if (codeNumMatch[1].includes(effectiveQuery)) return true;
    }
    // Prefix + unpadded number (e.g. "CLI-1", "CLI1", "USR-2")
    const prefixNumMatch = effectiveQuery.match(/^([A-Z]+)[-\s]?(\d+)$/);
    if (prefixNumMatch) {
      const [, qPrefix, qDigits] = prefixNumMatch;
      const codePrefix = normCode.split('-')[0] || '';
      if (codePrefix.startsWith(qPrefix)) {
        const querySeq = Number.parseInt(qDigits, 10);
        if (codeSeq === querySeq || codeNumMatch[1].includes(qDigits)) {
          return true;
        }
      }
    }
  }

  return false;
};

export const getClientCode = (clients: Client[], clientId?: string | null): string => {
  if (!clientId) return '';
  return clients.find((c) => c.id === clientId)?.codigo || '';
};

/**
 * Exclusive code-only filter for the Quick Search bar at the top of Planos e Contratos.
 * Filters strictly against auto-generated unique codes (CTR-XXXX contract code and CLI-XXXX client code),
 * rejecting free-text queries (like client or plan names).
 */
export const matchesContractQuickCodeFilter = (
  contractCode: string | undefined | null,
  clientCode: string | undefined | null,
  rawQuery: string,
): boolean => {
  const query = rawQuery.trim().toUpperCase();
  if (!query) return true;

  // Bare "C" matches either CTR or CLI prefix
  if (query === 'C') {
    return (
      matchesEntityCodeFilter(contractCode, query) ||
      matchesEntityCodeFilter(clientCode, query)
    );
  }
  // Explicit CLI (or legacy EMP) prefix -> match client code only
  if (/^(?:CL(I)?|E(M(P)?)?)([-\s]?\d+)?$/.test(query)) {
    return matchesEntityCodeFilter(clientCode, query);
  }
  // Explicit CTR prefix -> match contract code only
  if (/^CT(R)?([-\s]?\d+)?$/.test(query)) {
    return matchesEntityCodeFilter(contractCode, query);
  }
  // Numeric shorthand (e.g. "1", "0001", "02") -> match contract code or client code
  if (/^\d+$/.test(query)) {
    return (
      matchesEntityCodeFilter(contractCode, query) ||
      matchesEntityCodeFilter(clientCode, query)
    );
  }
  // Any non-code free text must NOT match in the exclusive code search bar
  return false;
};

export const formatActorWithCode = (
  name?: string | null,
  code?: string | null,
): string => {
  const cleanName = (name || 'Sistema').trim() || 'Sistema';
  const cleanCode = normalizeEntityCode(code);
  if (!cleanCode) return cleanName;
  if (cleanName.toUpperCase().includes(cleanCode)) return cleanName;
  return `${cleanName} (${cleanCode})`;
};
