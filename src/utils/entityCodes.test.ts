import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, LocalUser, TeamMember } from '../types/apex';
import {
  CLIENT_CODE_PREFIX,
  compareEntityCodes,
  ensureAuthUsersHaveUniqueCodes,
  ensureClientsHaveUniqueCodes,
  ensureTeamHasUniqueCodes,
  extractCodeSequence,
  formatActorWithCode,
  formatEntityCode,
  generateNextClientCode,
  generateNextUniqueCode,
  generateNextUserCode,
  matchesEntityCodeFilter,
  migrateLegacyClientCode,
  renumberClientsSequentialCodes,
  USER_CODE_PREFIX,
  validateCustomClientCode,
} from './entityCodes';

test('formatEntityCode and extractCodeSequence handle valid prefixes', () => {
  assert.equal(formatEntityCode(CLIENT_CODE_PREFIX, 1), 'CLI-0001');
  assert.equal(formatEntityCode(USER_CODE_PREFIX, 42), 'USR-0042');
  assert.equal(formatEntityCode(CLIENT_CODE_PREFIX, 12345), 'CLI-12345');

  assert.equal(extractCodeSequence('CLI-0007', CLIENT_CODE_PREFIX), 7);
  assert.equal(extractCodeSequence('cli-0019', CLIENT_CODE_PREFIX), 19);
  assert.equal(extractCodeSequence('USR-0007', CLIENT_CODE_PREFIX), null);
  assert.equal(extractCodeSequence('', CLIENT_CODE_PREFIX), null);
});

test('migrateLegacyClientCode converts EMP-XXXX to CLI-XXXX preserving sequence', () => {
  assert.equal(migrateLegacyClientCode('EMP-0001'), 'CLI-0001');
  assert.equal(migrateLegacyClientCode('emp-0012'), 'CLI-0012');
  assert.equal(migrateLegacyClientCode('cli-7'), 'CLI-0007');
  assert.equal(migrateLegacyClientCode(''), '');
});

test('generateNextUniqueCode computes sequential collision-free codes', () => {
  assert.equal(generateNextUniqueCode('CLI', []), 'CLI-0001');
  assert.equal(generateNextUniqueCode('CLI', ['CLI-0001', 'CLI-0003']), 'CLI-0004');
  assert.equal(
    generateNextUniqueCode('USR', ['usr-0002', 'USR-0005', undefined, '']),
    'USR-0006',
  );
  assert.equal(
    generateNextClientCode([{ codigo: 'CLI-0001' }, { codigo: 'EMP-0002' }]),
    'CLI-0003',
  );
  assert.equal(
    generateNextUserCode([{ codigo: 'USR-0002' }], [{ codigo: 'USR-0004' }]),
    'USR-0005',
  );
});

test('ensureClientsHaveUniqueCodes migrates EMP to CLI, preserves sequence, and deduplicates collisions', () => {
  const clients: Client[] = [
    { id: 'c1', nome: 'Cliente A', codigo: 'emp-0002' },
    { id: 'c2', nome: 'Cliente B' },
    { id: 'c3', nome: 'Cliente C', codigo: 'CLI-0002' }, // duplicate with migrated c1
    { id: 'c4', nome: 'Cliente D', codigo: 'EMP-0005' },
  ];

  const normalized = ensureClientsHaveUniqueCodes(clients);
  assert.equal(normalized[0].codigo, 'CLI-0002');
  assert.equal(normalized[3].codigo, 'CLI-0005');
  assert.equal(normalized[1].codigo, 'CLI-0006');
  assert.equal(normalized[2].codigo, 'CLI-0007');

  const uniqueSet = new Set(normalized.map((c) => c.codigo));
  assert.equal(uniqueSet.size, 4);
});

test('renumberClientsSequentialCodes assigns contiguous CLI-0001..CLI-NNNN codes', () => {
  const clients: Client[] = [
    { id: 'c1', nome: 'Cliente A', codigo: 'CLI-0005' },
    { id: 'c2', nome: 'Cliente B', codigo: 'EMP-0009' },
    { id: 'c3', nome: 'Cliente C' },
  ];
  const { clients: renumbered, changedCount } = renumberClientsSequentialCodes(clients);
  assert.equal(changedCount, 3);
  assert.deepEqual(
    renumbered.map((c) => c.codigo),
    ['CLI-0001', 'CLI-0002', 'CLI-0003'],
  );

  const secondPass = renumberClientsSequentialCodes(renumbered);
  assert.equal(secondPass.changedCount, 0);
});

test('validateCustomClientCode enforces format and uniqueness', () => {
  const existing = [
    { id: 'c1', codigo: 'CLI-0001' },
    { id: 'c2', codigo: 'CLI-0002' },
  ];
  assert.equal(validateCustomClientCode('CLI-0003', existing).valid, true);
  assert.equal(validateCustomClientCode('cli-3', existing).normalized, 'CLI-0003');
  assert.equal(validateCustomClientCode('CLI-0001', existing, 'c1').valid, true);
  assert.equal(validateCustomClientCode('CLI-0001', existing, 'c2').valid, false);
  assert.equal(validateCustomClientCode('invalid code', existing).valid, false);
});

test('compareEntityCodes sorts naturally by numeric sequence', () => {
  const list = ['CLI-0010', 'CLI-0002', 'CLI-0001', 'CLI-0020'];
  list.sort(compareEntityCodes);
  assert.deepEqual(list, ['CLI-0001', 'CLI-0002', 'CLI-0010', 'CLI-0020']);
});

test('ensureTeamHasUniqueCodes and ensureAuthUsersHaveUniqueCodes stay synced', () => {
  const team: TeamMember[] = [
    {
      id: 'u1',
      nome: 'Ana Silva',
      user: 'ana',
      papel: 'admin',
      ultimoAcesso: 1000,
    },
    {
      id: 'u2',
      nome: 'Bruno Costa',
      user: 'bruno',
      papel: 'contador',
      codigo: 'USR-0003',
      ultimoAcesso: 1000,
    },
  ];

  const normalizedTeam = ensureTeamHasUniqueCodes(team);
  assert.equal(normalizedTeam[1].codigo, 'USR-0003');
  assert.equal(normalizedTeam[0].codigo, 'USR-0004');

  const authUsers: LocalUser[] = [
    {
      id: 'u1',
      nome: 'Ana Silva',
      user: 'ana',
      papel: 'admin',
      salt: 's1',
      h: 'h1',
    },
    {
      id: 'u3',
      nome: 'Carla Lima',
      user: 'carla',
      papel: 'basico',
      salt: 's3',
      h: 'h3',
    },
  ];

  const syncedAuth = ensureAuthUsersHaveUniqueCodes(authUsers, normalizedTeam);
  assert.equal(syncedAuth[0].codigo, 'USR-0004');
  assert.equal(syncedAuth[1].codigo, 'USR-0005');
});

test('matchesEntityCodeFilter supports CLI code, legacy EMP alias, prefix, compact, and numeric shorthand', () => {
  assert.equal(matchesEntityCodeFilter('CLI-0001', ''), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'CLI-0001'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'cli-0001'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'cli0001'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'CLI-1'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'EMP-0001'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'EMP-1'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', '1'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', '0001'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'CLI'), true);
  assert.equal(matchesEntityCodeFilter('CLI-0001', '2'), false);
  assert.equal(matchesEntityCodeFilter('CLI-0001', 'USR-0001'), false);
  assert.equal(matchesEntityCodeFilter('USR-0012', 'usr-12'), true);
  assert.equal(matchesEntityCodeFilter('USR-0012', '12'), true);
  assert.equal(matchesEntityCodeFilter(undefined, 'CLI-0001'), false);
});

test('formatActorWithCode appends code cleanly without duplication', () => {
  assert.equal(formatActorWithCode('Maria Silva', 'USR-0002'), 'Maria Silva (USR-0002)');
  assert.equal(
    formatActorWithCode('Maria Silva (USR-0002)', 'USR-0002'),
    'Maria Silva (USR-0002)',
  );
  assert.equal(formatActorWithCode('Sistema', undefined), 'Sistema');
});
