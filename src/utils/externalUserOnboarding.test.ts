import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approveExternalUserRequest,
  blockExternalUserRequest,
  canActorApproveExternalUser,
  countPendingExternalUserRequests,
  findPendingOrBlockedExternalRequestByIdentifier,
  generateExternalUserRequestProtocol,
  isExternalClientCompany,
  resolveTargetCompanyForExternalRequest,
  validateExternalUserLoginAvailability,
} from './externalUserOnboarding';
import { createSeededState, DEFAULT_PERMISSIONS, DEFAULT_STAFF_PERMISSIONS } from './finance';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import { LocalUser, PortalRequest, TeamMember } from '../types/apex';

const makePendingRequest = (overrides?: Partial<PortalRequest>): PortalRequest => ({
  id: 'ext-req-1',
  protocolo: 'EXT-202604-001',
  tipoSolicitacao: 'usuario_externo',
  nome: 'Carlos Externo',
  doc: '123.456.789-01',
  tel: '(11) 98888-7777',
  email: 'carlos@empresaalpha.com.br',
  cargo: 'Analista Financeiro',
  empresa: 'Empresa Modelo Alpha',
  empresaDoc: '11.222.333/0001-81',
  cli: 'modelo-c1',
  empresaOrigemLinkId: 'modelo-c1',
  loginDesejado: 'carlos.externo',
  passwordSalt: 'salt-abc-123',
  passwordHash: 'hash-xyz-999',
  papelSugerido: 'financeiro',
  criado: '2026-04-12',
  status: 'pendente',
  perm: { ...DEFAULT_PERMISSIONS },
  portalToken: 'ptk-alpha-01',
  ...overrides,
});

test('canActorApproveExternalUser allows ONLY real Auditor Master without role simulation', () => {
  assert.equal(
    canActorApproveExternalUser({
      actorRole: 'auditor',
      isOriginalMaster: true,
      simulatedRole: null,
    }).allowed,
    true,
  );

  // Non-master auditor or admin cannot approve
  assert.equal(
    canActorApproveExternalUser({
      actorRole: 'admin',
      isOriginalMaster: false,
      simulatedRole: null,
    }).allowed,
    false,
  );

  // Master simulating another profile cannot approve
  assert.equal(
    canActorApproveExternalUser({
      actorRole: 'auditor',
      isOriginalMaster: true,
      simulatedRole: 'admin',
    }).allowed,
    false,
  );
});

test('generateExternalUserRequestProtocol increments sequence within same UTC month', () => {
  const fixedNow = Date.UTC(2026, 3, 15, 12, 0, 0); // 2026-04
  const existing = [
    makePendingRequest({ id: 'r1', protocolo: 'EXT-202604-001' }),
    makePendingRequest({ id: 'r2', protocolo: 'EXT-202604-004' }),
    makePendingRequest({ id: 'r3', protocolo: 'EXT-202603-099' }),
  ];

  const next = generateExternalUserRequestProtocol(existing, fixedNow);
  assert.equal(next, 'EXT-202604-005');
});

test('validateExternalUserLoginAvailability rejects duplicates across authUsers, team, and pending requests', () => {
  const authUsers: LocalUser[] = [
    {
      id: 'u-master',
      codigo: 'USR-0001',
      nome: 'Auditor Master',
      user: 'master',
      papel: 'auditor',
      salt: 's',
      h: 'h',
      ativo: true,
    },
  ];
  const team: TeamMember[] = [];
  const pending = [makePendingRequest({ id: 'r1', loginDesejado: 'carlos.externo' })];

  assert.equal(
    validateExternalUserLoginAvailability({
      login: 'MASTER',
      authUsers,
      team,
      portalRequests: pending,
    }).ok,
    false,
  );

  assert.equal(
    validateExternalUserLoginAvailability({
      login: 'carlos.externo',
      authUsers,
      team,
      portalRequests: pending,
    }).ok,
    false,
  );

  const okRes = validateExternalUserLoginAvailability({
    login: 'maria.alpha',
    authUsers,
    team,
    portalRequests: pending,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.normalizedLogin, 'maria.alpha');
});

test('approveExternalUserRequest binds user exclusively to requesting external company and blocks self-office or auditor escalation', () => {
  const state = createSeededState();
  const targetClient = state.c.find((c) => isExternalClientCompany(c))!;
  const selfOffice = state.c.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice);
  const req = makePendingRequest({
    cli: targetClient.id,
    empresaOrigemLinkId: targetClient.id,
    empresa: targetClient.nome,
    empresaDoc: targetClient.doc,
  });

  // 1. Non-master is rejected
  const deniedNonMaster = approveExternalUserRequest({
    actorRole: 'admin',
    isOriginalMaster: false,
    simulatedRole: null,
    masterName: 'Admin Comum',
    request: req,
    targetCompanyId: targetClient.id,
    assignedRole: 'basico',
    clients: state.c,
    team: [],
    authUsers: [],
    portalRequests: [req],
  });
  assert.equal(deniedNonMaster.ok, false);

  // 2. Binding external user to APEX self-office company is rejected
  if (selfOffice) {
    const deniedSelfOffice = approveExternalUserRequest({
      actorRole: 'auditor',
      isOriginalMaster: true,
      simulatedRole: null,
      masterName: 'Auditor Master',
      request: req,
      targetCompanyId: selfOffice.id,
      assignedRole: 'basico',
      clients: state.c,
      team: [],
      authUsers: [],
      portalRequests: [req],
    });
    assert.equal(deniedSelfOffice.ok, false);
  }

  // 3. Valid approval by real Auditor Master creates active company-restricted user & strips auditor role + office-only modules
  const approved = approveExternalUserRequest({
    actorRole: 'auditor',
    isOriginalMaster: true,
    simulatedRole: null,
    masterName: 'Auditor Master',
    request: req,
    targetCompanyId: targetClient.id,
    assignedRole: 'auditor', // must be downgraded away from auditor!
    assignedModules: ['auditoria', 'area', 'financeiro'],
    clients: state.c,
    team: [],
    authUsers: [],
    portalRequests: [req],
    nowDateIso: '2026-04-12',
  });

  assert.equal(approved.ok, true);
  if (!approved.ok) return;

  assert.equal(approved.member.empresaId, targetClient.id);
  assert.notEqual(approved.member.papel, 'auditor');
  assert.equal(approved.member.ativo, true);
  assert.equal(approved.member.allowedModules?.includes('auditoria'), false);
  assert.equal(approved.member.allowedModules?.includes('area'), true);

  // LocalUser created and active with hashed credentials from registration
  const createdAuth = approved.nextAuthUsers.find((u) => u.user === 'carlos.externo');
  assert.ok(createdAuth);
  assert.equal(createdAuth.ativo, true);
  assert.equal(createdAuth.empresaId, targetClient.id);
  assert.equal(createdAuth.salt, 'salt-abc-123');
  assert.equal(createdAuth.h, 'hash-xyz-999');

  // Portal request marked approved & linked to member + company
  const updatedReq = approved.nextPortalRequests.find((r) => r.id === req.id)!;
  assert.equal(updatedReq.status, 'aprovado');
  assert.equal(updatedReq.cli, targetClient.id);
  assert.equal(updatedReq.approvedUserId, approved.member.id);

  // Pending count drops to 0
  assert.equal(countPendingExternalUserRequests(approved.nextPortalRequests), 0);
});

test('findPendingOrBlockedExternalRequestByIdentifier and blockExternalUserRequest work accurately', () => {
  const req = makePendingRequest();
  assert.equal(
    findPendingOrBlockedExternalRequestByIdentifier([req], 'CARLOS.EXTERNO')?.id,
    req.id,
  );
  assert.equal(
    findPendingOrBlockedExternalRequestByIdentifier([req], 'carlos@empresaalpha.com.br')?.id,
    req.id,
  );
  assert.equal(
    findPendingOrBlockedExternalRequestByIdentifier([req], '12345678901')?.id,
    req.id,
  );

  const state = createSeededState();
  const targetClient = state.c.find((c) => isExternalClientCompany(c))!;
  const resolved = resolveTargetCompanyForExternalRequest(
    { cli: targetClient.id, empresa: targetClient.nome, empresaDoc: targetClient.doc },
    state.c,
  );
  assert.equal(resolved?.id, targetClient.id);

  // Block request and verify linked user deactivation
  const blocked = blockExternalUserRequest({
    actorRole: 'auditor',
    isOriginalMaster: true,
    simulatedRole: null,
    masterName: 'Auditor Master',
    request: req,
    observacaoMaster: 'Usuário não autorizado pela diretoria da empresa.',
    team: [
      {
        id: 'u-ext-1',
        codigo: 'USR-0002',
        nome: req.nome,
        user: 'carlos.externo',
        papel: 'basico',
        empresaId: targetClient.id,
        ativo: true,
        permissions: { ...DEFAULT_STAFF_PERMISSIONS.basico },
        ultimoAcesso: 0,
        criadoEm: '2026-04-12',
      },
    ],
    authUsers: [
      {
        id: 'u-ext-1',
        codigo: 'USR-0002',
        nome: req.nome,
        user: 'carlos.externo',
        papel: 'basico',
        empresaId: targetClient.id,
        salt: 's',
        h: 'h',
        ativo: true,
      },
    ],
    portalRequests: [req],
  });

  assert.equal(blocked.ok, true);
  if (!blocked.ok) return;
  assert.equal(blocked.nextPortalRequests[0].status, 'bloqueado');
  assert.equal(blocked.nextTeam[0].ativo, false);
  assert.equal(blocked.nextAuthUsers[0].ativo, false);
});
