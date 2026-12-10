import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PROVIDER,
  DEFAULT_STAFF_PERMISSIONS,
  resolveStaffPermissions,
} from './finance';
import {
  buildSuggestedLogin,
  findAuthUserByIdentifier,
  formatDocIdentifier,
  mergeMemberIntoAuthUsers,
  normalizeDocIdentifier,
  seedTeamFromAccountants,
  setAllStaffPermissions,
  syncAccountantsFromUsers,
  validateAndBuildUnifiedUser,
} from './users';

test('normalizeDocIdentifier and formatDocIdentifier handle CPF, CNPJ, and Outro', () => {
  assert.equal(normalizeDocIdentifier('123.456.789-00', 'cpf'), '12345678900');
  assert.equal(formatDocIdentifier('12345678900', 'cpf'), '123.456.789-00');
  assert.equal(normalizeDocIdentifier('12.345.678/0001-90', 'cnpj'), '12345678000190');
  assert.equal(formatDocIdentifier('12345678000190', 'cnpj'), '12.345.678/0001-90');
  assert.equal(normalizeDocIdentifier('  rg 987654-ac ', 'outro'), 'RG 987654-AC');
});

test('validateAndBuildUnifiedUser enforces unique CPF/CNPJ/Outro and builds complete permissions', () => {
  const first = validateAndBuildUnifiedUser(
    {
      nome: 'Maria Contadora',
      docTipo: 'cpf',
      documento: '11122233344',
      user: '',
      email: 'maria@apex.com',
      telefone: '(68) 99999-1111',
      cargo: 'Contadora Sênior',
      papel: 'contador',
      ativo: true,
      isAccountant: true,
      crc: 'CRC/AC 005544/O-1',
      accountantDefault: true,
      permissions: { ...DEFAULT_STAFF_PERMISSIONS.contador },
    },
    [],
  );

  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.member.documento, '111.222.333-44');
  assert.equal(first.member.user, '11122233344');
  assert.equal(first.member.permissions?.assinarDocumentos, true);
  assert.equal(first.member.permissions?.verAuditoria, true);

  // Duplicate CPF formatted differently must be blocked
  const duplicateCpf = validateAndBuildUnifiedUser(
    {
      nome: 'Outra Pessoa',
      docTipo: 'cpf',
      documento: '111.222.333-44',
      user: 'outra',
      email: '',
      telefone: '',
      cargo: 'Funcionário',
      papel: 'funcionario',
      ativo: true,
      isAccountant: false,
      crc: '',
      accountantDefault: false,
      permissions: { ...DEFAULT_STAFF_PERMISSIONS.funcionario },
    },
    first.nextTeam,
  );
  assert.equal(duplicateCpf.ok, false);

  // Adding basic employee with custom login succeeds
  const employee = validateAndBuildUnifiedUser(
    {
      nome: 'João Auxiliar',
      docTipo: 'cpf',
      documento: '55566677788',
      user: 'joao.aux',
      email: 'joao@apex.com',
      telefone: '',
      cargo: 'Auxiliar Administrativo',
      papel: 'basico',
      ativo: true,
      isAccountant: false,
      crc: '',
      accountantDefault: false,
      permissions: { ...DEFAULT_STAFF_PERMISSIONS.basico, gerenciarDocumentos: true },
    },
    first.nextTeam,
  );
  assert.equal(employee.ok, true);
  if (!employee.ok) return;
  assert.equal(employee.nextTeam.length, 2);
  assert.equal(employee.member.permissions?.consultar, true);
  assert.equal(employee.member.permissions?.gerenciarDocumentos, true);
  assert.equal(employee.member.permissions?.excluir, false);
});

test('syncAccountantsFromUsers and seedTeamFromAccountants keep single source of truth', () => {
  const seededAcc = {
    id: 'acc-1',
    nome: 'Dr. Carlos',
    crc: 'CRC/AC 007788/O-2',
    cpf: '222.333.444-55',
    cargo: 'Contador',
    email: 'carlos@apex.com',
    telefone: '68999990000',
    padrao: true,
    ativo: true,
    criadoEm: '2026-11-01',
  };
  const team = seedTeamFromAccountants([], [seededAcc]);
  assert.equal(team.length, 1);
  assert.equal(team[0].papel, 'contador');
  assert.equal(team[0].isAccountant, true);

  const { accountants, defaultAccountant } = syncAccountantsFromUsers(
    team,
    [],
    DEFAULT_PROVIDER,
  );
  assert.equal(accountants.length, 1);
  assert.equal(defaultAccountant?.nome, 'Dr. Carlos');
  assert.equal(defaultAccountant?.crc, 'CRC/AC 007788/O-2');
});

test('findAuthUserByIdentifier matches login, formatted/raw CPF/CNPJ, or email and merges auth', () => {
  const users = mergeMemberIntoAuthUsers(
    [],
    {
      id: 'u1',
      nome: 'Ana Financeiro',
      docTipo: 'cnpj',
      documento: '12.345.678/0001-90',
      email: 'ana@empresa.com',
      user: 'ana.fin',
      papel: 'financeiro',
      ativo: true,
      permissions: resolveStaffPermissions('financeiro'),
      ultimoAcesso: 1000,
    },
    { salt: 's1', h: 'hash1' },
  );

  assert.equal(findAuthUserByIdentifier(users, 'ana.fin')?.id, 'u1');
  assert.equal(findAuthUserByIdentifier(users, '12345678000190')?.id, 'u1');
  assert.equal(findAuthUserByIdentifier(users, '12.345.678/0001-90')?.id, 'u1');
  assert.equal(findAuthUserByIdentifier(users, 'ANA@EMPRESA.COM')?.id, 'u1');
  assert.equal(findAuthUserByIdentifier(users, 'inexistente'), undefined);

  assert.equal(buildSuggestedLogin('José Silva', '123.456.789-00', 'cpf'), '12345678900');
  const allOn = setAllStaffPermissions(true);
  assert.equal(Object.values(allOn).every(Boolean), true);
});
