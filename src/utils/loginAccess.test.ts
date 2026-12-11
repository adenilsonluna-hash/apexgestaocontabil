import assert from 'node:assert/strict';
import test from 'node:test';
import { Client, LocalUser, PortalRequest, TeamMember } from '../types/apex';
import {
  detectLoginIdentifier,
  findAuthUserByLoginOrCpf,
  GENERIC_LOGIN_ERROR,
  resolveLoginUserByUsernameOrCpf,
  resolvePostLoginMainView,
  validateFirstMasterSetupInput,
  validateSelfRegistrationInput,
} from './loginAccess';
import { resolveUserRecoveryProfile } from './passwordRecovery';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

const sampleAuthUsers: LocalUser[] = [
  {
    id: 'u-master',
    codigo: 'USR-0001',
    nome: 'Mário Auditor Master',
    docTipo: 'cpf',
    documento: '529.982.247-25',
    email: 'mario@apex.com.br',
    telefone: '(11) 98765-4321',
    user: 'mario',
    papel: 'auditor',
    empresaId: SELF_OFFICE_CLIENT_ID,
    ativo: true,
    salt: 'salt1',
    h: 'hash1',
  },
  {
    id: 'u-legacy',
    codigo: 'USR-0002',
    nome: 'Ana Contadora',
    // Legacy record missing documento on LocalUser, stored only on TeamMember
    user: 'ana.contadora',
    papel: 'contador',
    empresaId: SELF_OFFICE_CLIENT_ID,
    ativo: true,
    salt: 'salt2',
    h: 'hash2',
  },
  {
    id: 'u-phone-overlap',
    codigo: 'USR-0003',
    nome: 'Carlos Telefone',
    user: 'carlos',
    telefone: '(11) 14447-7735', // 11144477735 digits deliberately matching Ana's CPF
    papel: 'financeiro',
    empresaId: SELF_OFFICE_CLIENT_ID,
    ativo: true,
    salt: 'salt3',
    h: 'hash3',
  },
  {
    id: 'u-homonym-1',
    codigo: 'USR-0004',
    nome: 'João Silva',
    docTipo: 'cpf',
    documento: '714.287.938-60',
    user: 'joao.silva1',
    papel: 'basico',
    empresaId: 'cli-alfa',
    ativo: true,
    salt: 'salt4',
    h: 'hash4',
  },
  {
    id: 'u-homonym-2',
    codigo: 'USR-0005',
    nome: 'João Silva',
    docTipo: 'cpf',
    documento: '935.411.347-80',
    user: 'joao.silva2',
    papel: 'basico',
    empresaId: 'cli-alfa',
    ativo: true,
    salt: 'salt5',
    h: 'hash5',
  },
];

const sampleTeam: TeamMember[] = [
  {
    id: 'u-master',
    codigo: 'USR-0001',
    nome: 'Mário Auditor Master',
    docTipo: 'cpf',
    documento: '529.982.247-25',
    user: 'mario',
    email: 'mario@apex.com.br',
    telefone: '(11) 98765-4321',
    cargo: 'Auditor Master',
    papel: 'auditor',
    empresaId: SELF_OFFICE_CLIENT_ID,
    ativo: true,
    ultimoAcesso: 0,
    criadoEm: '2026-01-01',
  },
  {
    id: 'u-legacy',
    codigo: 'USR-0002',
    nome: 'Ana Contadora',
    docTipo: 'cpf',
    documento: '111.444.777-35',
    user: 'ana.contadora',
    email: 'ana@apex.com.br',
    telefone: '(11) 99999-1111',
    cargo: 'Contadora',
    papel: 'contador',
    empresaId: SELF_OFFICE_CLIENT_ID,
    ativo: true,
    ultimoAcesso: 0,
    criadoEm: '2026-01-02',
  },
];

const sampleClients: Client[] = [
  {
    id: SELF_OFFICE_CLIENT_ID,
    nome: 'APEX Inteligência Empresarial Ltda.',
    isSelfOffice: true,
    doc: '12.345.678/0001-99',
    st: 'ativo',
    tel: '',
    email: '',
    end: '',
    obs: '',
    pt: {
      on: false,
      token: '',
      p: {
        parc: false,
        rec: false,
        doc: false,
        gui: false,
        up: false,
        rh: false,
      },
    },
  },
  {
    id: 'cli-alfa',
    nome: 'Alfa Comércio Ltda.',
    doc: '33.000.167/0001-01',
    st: 'ativo',
    tel: '(11) 98888-7777',
    email: 'contato@alfa.com.br',
    end: 'Rua A, 100',
    obs: '',
    pt: {
      on: true,
      token: 'tok-alfa',
      p: {
        parc: true,
        rec: true,
        doc: true,
        gui: true,
        up: true,
        rh: false,
      },
    },
  },
];

test('detectLoginIdentifier distinguishes username, valid CPF, invalid CPF, and incomplete CPF', () => {
  assert.equal(detectLoginIdentifier('').kind, 'empty');
  assert.equal(detectLoginIdentifier('mario').kind, 'username');
  assert.equal(detectLoginIdentifier('  MARIO  ').normalizedValue, 'mario');
  assert.equal(detectLoginIdentifier('joao.silva').kind, 'username');

  const unformatted = detectLoginIdentifier('52998224725');
  assert.equal(unformatted.kind, 'cpf');
  assert.equal(unformatted.formattedCpf, '529.982.247-25');
  assert.equal(unformatted.isValidCpf, true);

  const formatted = detectLoginIdentifier(' 529.982.247-25 ');
  assert.equal(formatted.kind, 'cpf');
  assert.equal(formatted.normalizedValue, '52998224725');
  assert.equal(formatted.isValidCpf, true);

  const invalidCpf = detectLoginIdentifier('111.111.111-11');
  assert.equal(invalidCpf.kind, 'cpf_invalid');
  assert.equal(invalidCpf.isValidCpf, false);

  const invalidCheckDigit = detectLoginIdentifier('52998224726');
  assert.equal(invalidCheckDigit.kind, 'cpf_invalid');

  const partial = detectLoginIdentifier('529982');
  assert.equal(partial.kind, 'cpf_incomplete');
});

test('resolveLoginUserByUsernameOrCpf matches unique username or valid CPF, rejects full names, invalid CPFs, and ambiguity', () => {
  // Username matching (case-insensitive & whitespace-trimmed)
  assert.equal(findAuthUserByLoginOrCpf(sampleAuthUsers, sampleTeam, 'mario')?.id, 'u-master');
  assert.equal(findAuthUserByLoginOrCpf(sampleAuthUsers, sampleTeam, '  MARIO  ')?.id, 'u-master');

  // CPF matching (formatted, unformatted, spaced)
  assert.equal(findAuthUserByLoginOrCpf(sampleAuthUsers, sampleTeam, '52998224725')?.id, 'u-master');
  assert.equal(findAuthUserByLoginOrCpf(sampleAuthUsers, sampleTeam, '529.982.247-25')?.id, 'u-master');
  assert.equal(findAuthUserByLoginOrCpf(sampleAuthUsers, sampleTeam, ' 529.982.247-25 ')?.id, 'u-master');

  // Legacy user whose CPF is only on TeamMember — matches Ana (NOT Carlos whose phone has identical digits)
  const anaByRaw = resolveLoginUserByUsernameOrCpf(sampleAuthUsers, sampleTeam, '11144477735');
  assert.equal(anaByRaw.status, 'matched');
  assert.equal(anaByRaw.matchedBy, 'cpf');
  assert.equal(anaByRaw.user?.id, 'u-legacy');

  const anaByFormatted = resolveLoginUserByUsernameOrCpf(sampleAuthUsers, sampleTeam, '111.444.777-35');
  assert.equal(anaByFormatted.status, 'matched');
  assert.equal(anaByFormatted.user?.id, 'u-legacy');

  // Full name MUST NEVER be accepted for login (especially when homonyms share the same full name)
  const byFullName = resolveLoginUserByUsernameOrCpf(sampleAuthUsers, sampleTeam, 'João Silva');
  assert.equal(byFullName.status, 'not_found');
  assert.equal(byFullName.error, GENERIC_LOGIN_ERROR);

  // Invalid Brazilian CPF digits rejected cleanly
  const badCpf = resolveLoginUserByUsernameOrCpf(sampleAuthUsers, sampleTeam, '111.111.111-11');
  assert.equal(badCpf.status, 'invalid_cpf');

  // Unknown valid CPF returns generic non-enumerating error
  const unknownCpf = resolveLoginUserByUsernameOrCpf(sampleAuthUsers, sampleTeam, '39053344705');
  assert.equal(unknownCpf.status, 'not_found');
  assert.equal(unknownCpf.error, GENERIC_LOGIN_ERROR);

  // Ambiguous duplicate usernames in legacy data are rejected safely
  const duplicateUsers: LocalUser[] = [
    ...sampleAuthUsers,
    { ...sampleAuthUsers[0], id: 'u-dup-mario', documento: '935.411.347-80' },
  ];
  const ambig = resolveLoginUserByUsernameOrCpf(duplicateUsers, sampleTeam, 'mario');
  assert.equal(ambig.status, 'ambiguous');
  assert.equal(ambig.error, GENERIC_LOGIN_ERROR);
});

test('resolveUserRecoveryProfile finds legacy user by CPF and prioritizes email channel first', () => {
  const profile = resolveUserRecoveryProfile(sampleAuthUsers, sampleTeam, '111.444.777-35');
  assert.ok(profile);
  assert.equal(profile.authUser.id, 'u-legacy');
  assert.equal(profile.email, 'ana@apex.com.br');
  assert.deepEqual(profile.availableChannels, ['email', 'phone']);
});

test('validateSelfRegistrationInput enforces valid unique CPF, unique username, email, phone, open company name, and blocks role escalation', () => {
  const pendingReqs: PortalRequest[] = [
    {
      id: 'req-1',
      protocolo: 'EXT-202612-001',
      tipoSolicitacao: 'usuario_externo',
      nome: 'Pedro Pendente',
      doc: '987.654.321-00',
      loginDesejado: 'pedro.pendente',
      email: 'pedro@alfa.com.br',
      tel: '(11) 97777-6666',
      empresa: 'Alfa Comércio Ltda.',
      empresaInformada: 'Alfa Comércio Ltda.',
      status: 'pendente',
      criado: '2026-12-10',
      perm: {
        parc: true,
        rec: true,
        doc: true,
        gui: true,
        up: true,
        rh: false,
      },
    },
  ];

  // Invalid CPF digits
  const invalidCpf = validateSelfRegistrationInput({
    nome: 'Juliana Silva',
    cpf: '111.111.111-11',
    email: 'juliana@alfa.com.br',
    telefone: '11988887777',
    username: 'juliana',
    empresaInformada: 'Alfa Comércio Ltda.',
    authUsers: sampleAuthUsers,
    team: sampleTeam,
    portalRequests: pendingReqs,
    clients: sampleClients,
  });
  assert.equal(invalidCpf.ok, false);

  // Duplicate CPF already in authUsers
  const dupCpf = validateSelfRegistrationInput({
    nome: 'Outro Mario',
    cpf: '52998224725',
    email: 'outro@alfa.com.br',
    telefone: '11988887777',
    username: 'outromario',
    empresaInformada: 'Alfa Comércio Ltda.',
    authUsers: sampleAuthUsers,
    team: sampleTeam,
    portalRequests: pendingReqs,
    clients: sampleClients,
  });
  assert.equal(dupCpf.ok, false);

  // Duplicate username already in authUsers
  const dupUser = validateSelfRegistrationInput({
    nome: 'Juliana Silva',
    cpf: '39053344705',
    email: 'juliana@alfa.com.br',
    telefone: '11988887777',
    username: 'mario',
    empresaInformada: 'Alfa Comércio Ltda.',
    authUsers: sampleAuthUsers,
    team: sampleTeam,
    portalRequests: pendingReqs,
    clients: sampleClients,
  });
  assert.equal(dupUser.ok, false);

  // Missing valid phone is rejected (needed for SMS identity confirmation)
  const missingPhone = validateSelfRegistrationInput({
    nome: 'Juliana Silva',
    cpf: '39053344705',
    email: 'juliana@alfa.com.br',
    telefone: '',
    username: 'juliana.silva',
    empresaInformada: 'Alfa Comércio Ltda.',
    authUsers: sampleAuthUsers,
    team: sampleTeam,
    portalRequests: pendingReqs,
    clients: sampleClients,
  });
  assert.equal(missingPhone.ok, false);

  // Missing open company name is rejected
  const missingCompany = validateSelfRegistrationInput({
    nome: 'Juliana Silva',
    cpf: '39053344705',
    email: 'juliana@alfa.com.br',
    telefone: '11988887777',
    username: 'juliana.silva',
    empresaInformada: '  ',
    authUsers: sampleAuthUsers,
    team: sampleTeam,
    portalRequests: pendingReqs,
    clients: sampleClients,
  });
  assert.equal(missingCompany.ok, false);

  // Valid registration — open company name accepted without pre-binding, attempting 'auditor' escalation coerces to 'basico'
  const valid = validateSelfRegistrationInput({
    nome: 'Juliana Silva',
    cpf: '39053344705',
    email: 'juliana@alfa.com.br',
    telefone: '11988887777',
    username: 'juliana.silva',
    empresaInformada: 'Alfa Comércio Ltda.',
    papelSugerido: 'auditor',
    authUsers: sampleAuthUsers,
    team: sampleTeam,
    portalRequests: pendingReqs,
    clients: sampleClients,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.cpfFormatted, '390.533.447-05');
    assert.equal(valid.data.username, 'juliana.silva');
    assert.equal(valid.data.papelSugerido, 'basico');
    assert.equal(valid.data.empresaInformada, 'Alfa Comércio Ltda.');
    assert.equal(valid.data.telefoneFormatted, '(11) 98888-7777');
  }
});

test('validateFirstMasterSetupInput requires valid CPF, username, email, and matching passwords', () => {
  const bad = validateFirstMasterSetupInput({
    nome: 'Mário Master',
    cpf: '00000000000',
    username: 'mario',
    email: 'mario@apex.com.br',
    password: 'Password123',
    confirmPassword: 'Password123',
  });
  assert.equal(bad.ok, false);

  const ok = validateFirstMasterSetupInput({
    nome: 'Mário Master',
    cpf: '52998224725',
    username: 'mario',
    email: 'mario@apex.com.br',
    telefone: '11999998888',
    password: 'Password123',
    confirmPassword: 'Password123',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.data.cpfFormatted, '529.982.247-25');
    assert.equal(ok.data.username, 'mario');
  }
});

test('resolvePostLoginMainView routes each profile automatically to its authorized environment', () => {
  // Auditor Master -> Painel Geral
  assert.equal(
    resolvePostLoginMainView({
      role: 'auditor',
      isOriginalMaster: true,
      isCompanyRestricted: false,
      allowedModules: ['painel', 'crm', 'clientes', 'area', 'financeiro', 'auditoria', 'configuracoes'],
    }),
    'painel',
  );

  // Client bound external user with basic role -> Área do Cliente
  assert.equal(
    resolvePostLoginMainView({
      role: 'basico',
      isOriginalMaster: false,
      isCompanyRestricted: true,
      allowedModules: ['painel', 'area', 'agenda'],
    }),
    'area',
  );

  // Internal finance specialist without painel -> Financeiro
  assert.equal(
    resolvePostLoginMainView({
      role: 'financeiro',
      isOriginalMaster: false,
      isCompanyRestricted: false,
      allowedModules: ['financeiro', 'fornecedores', 'relatorios'],
    }),
    'fin',
  );

  // Internal RH specialist without painel -> Departamento Pessoal
  assert.equal(
    resolvePostLoginMainView({
      role: 'rh',
      isOriginalMaster: false,
      isCompanyRestricted: false,
      allowedModules: ['pessoal', 'agenda'],
    }),
    'pessoal',
  );
});
