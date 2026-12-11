import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendPortalRequestDeliveryLogs,
  approveExternalUserRequest,
  blockExternalUserRequest,
  canActorApproveExternalUser,
  countPendingExternalUserRequests,
  findComplementaryRequestByProtocolAndCpf,
  findPendingOrBlockedExternalRequestByIdentifier,
  generateExternalUserRequestProtocol,
  getPortalRequestCategoryLabel,
  isExternalClientCompany,
  normalizePortalRequestStatus,
  PORTAL_CLIENT_REQUEST_LABEL,
  rejectExternalUserRequest,
  requestExternalComplementaryData,
  resolveTargetCompanyForExternalRequest,
  resubmitExternalRequestComplementation,
  startExternalRequestAnalysis,
  validateExternalUserLoginAvailability,
} from './externalUserOnboarding';
import { createSeededState, DEFAULT_PERMISSIONS, DEFAULT_STAFF_PERMISSIONS } from './finance';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import { LocalUser, PortalRequest, TeamMember } from '../types/apex';

const makePendingRequest = (overrides?: Partial<PortalRequest>): PortalRequest => ({
  id: 'ext-req-1',
  protocolo: 'EXT-202604-001',
  tipoSolicitacao: 'usuario_externo',
  categoriaSolicitacao: 'portal_cliente_cadastro',
  nome: 'Carlos Externo',
  doc: '529.982.247-25',
  tel: '(11) 98888-7777',
  email: 'carlos@empresaalpha.com.br',
  cargo: 'Analista Financeiro',
  empresa: 'Empresa Modelo Alpha',
  empresaInformada: 'Empresa Modelo Alpha',
  loginDesejado: 'carlos.externo',
  papelSugerido: 'basico',
  criado: '2026-04-12',
  status: 'pendente',
  perm: { ...DEFAULT_PERMISSIONS },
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

  assert.equal(
    canActorApproveExternalUser({
      actorRole: 'admin',
      isOriginalMaster: false,
      simulatedRole: null,
    }).allowed,
    false,
  );

  assert.equal(
    canActorApproveExternalUser({
      actorRole: 'auditor',
      isOriginalMaster: true,
      simulatedRole: 'admin',
    }).allowed,
    false,
  );
});

test('category label and 5-status normalization map legacy bloqueado cleanly to indeferido', () => {
  const req = makePendingRequest();
  assert.equal(getPortalRequestCategoryLabel(req), PORTAL_CLIENT_REQUEST_LABEL);
  assert.equal(normalizePortalRequestStatus('pendente'), 'pendente');
  assert.equal(normalizePortalRequestStatus('em_analise'), 'em_analise');
  assert.equal(
    normalizePortalRequestStatus('aguardando_complementacao'),
    'aguardando_complementacao',
  );
  assert.equal(normalizePortalRequestStatus('aprovado'), 'aprovado');
  assert.equal(normalizePortalRequestStatus('indeferido'), 'indeferido');
  assert.equal(normalizePortalRequestStatus('bloqueado'), 'indeferido');
});

test('generateExternalUserRequestProtocol increments sequence within same UTC month', () => {
  const fixedNow = Date.UTC(2026, 3, 15, 12, 0, 0);
  const existing = [
    makePendingRequest({ id: 'r1', protocolo: 'EXT-202604-001' }),
    makePendingRequest({ id: 'r2', protocolo: 'EXT-202604-004' }),
    makePendingRequest({ id: 'r3', protocolo: 'EXT-202603-099' }),
  ];

  const next = generateExternalUserRequestProtocol(existing, fixedNow);
  assert.equal(next, 'EXT-202604-005');
});

test('validateExternalUserLoginAvailability rejects duplicates across authUsers, team, and open requests', () => {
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
  const openReqs = [
    makePendingRequest({ id: 'r1', loginDesejado: 'carlos.externo', status: 'em_analise' }),
    makePendingRequest({
      id: 'r2',
      loginDesejado: 'ana.complemento',
      status: 'aguardando_complementacao',
    }),
  ];

  assert.equal(
    validateExternalUserLoginAvailability({
      login: 'MASTER',
      authUsers,
      team,
      portalRequests: openReqs,
    }).ok,
    false,
  );

  assert.equal(
    validateExternalUserLoginAvailability({
      login: 'carlos.externo',
      authUsers,
      team,
      portalRequests: openReqs,
    }).ok,
    false,
  );

  // Ignoring own request ID during complementation edit must allow keeping same username
  assert.equal(
    validateExternalUserLoginAvailability({
      login: 'ana.complemento',
      authUsers,
      team,
      portalRequests: openReqs,
      ignoreRequestId: 'r2',
    }).ok,
    true,
  );

  const okRes = validateExternalUserLoginAvailability({
    login: 'maria.alpha',
    authUsers,
    team,
    portalRequests: openReqs,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.normalizedLogin, 'maria.alpha');
});

test('full lifecycle: pendente -> em_analise -> aguardando_complementacao -> in-place resubmit (no duplicate) -> aprovado with hashed initial password and firstAccessPending', () => {
  const state = createSeededState();
  const targetClient = state.c.find((c) => isExternalClientCompany(c))!;
  const selfOffice = state.c.find((c) => c.id === SELF_OFFICE_CLIENT_ID || c.isSelfOffice);
  const initialReq = makePendingRequest({
    empresa: 'Alpha Comércio (informado pelo solicitante)',
    empresaInformada: 'Alpha Comércio (informado pelo solicitante)',
    cli: undefined,
  });

  // 1. Start analysis (Master only)
  const analysisRes = startExternalRequestAnalysis({
    actorRole: 'auditor',
    isOriginalMaster: true,
    simulatedRole: null,
    masterName: 'Auditor Master',
    request: initialReq,
    portalRequests: [initialReq],
    nowDateIso: '2026-04-12',
  });
  assert.equal(analysisRes.ok, true);
  if (!analysisRes.ok) return;
  assert.equal(analysisRes.updatedRequest.status, 'em_analise');
  assert.equal(analysisRes.nextPortalRequests.length, 1);

  // 2. Request complementary data (note mandatory)
  const badComp = requestExternalComplementaryData({
    actorRole: 'auditor',
    isOriginalMaster: true,
    simulatedRole: null,
    masterName: 'Auditor Master',
    request: analysisRes.updatedRequest,
    detalhesSolicitados: 'ok',
    portalRequests: analysisRes.nextPortalRequests,
  });
  assert.equal(badComp.ok, false);

  const compReqRes = requestExternalComplementaryData({
    actorRole: 'auditor',
    isOriginalMaster: true,
    simulatedRole: null,
    masterName: 'Auditor Master',
    request: analysisRes.updatedRequest,
    detalhesSolicitados: 'Favor confirmar o nome completo da empresa e e-mail corporativo.',
    portalRequests: analysisRes.nextPortalRequests,
    nowDateIso: '2026-04-13',
  });
  assert.equal(compReqRes.ok, true);
  if (!compReqRes.ok) return;
  assert.equal(compReqRes.updatedRequest.status, 'aguardando_complementacao');
  assert.equal(countPendingExternalUserRequests(compReqRes.nextPortalRequests), 1);

  // 3. Requester locates original request by Protocol + CPF and resubmits IN PLACE
  const found = findComplementaryRequestByProtocolAndCpf(
    compReqRes.nextPortalRequests,
    'ext-202604-001',
    '52998224725',
  );
  assert.equal(found?.id, initialReq.id);

  const resubmitted = resubmitExternalRequestComplementation({
    protocolo: 'EXT-202604-001',
    cpf: '529.982.247-25',
    nome: 'Carlos Externo Atualizado',
    telefone: '(11) 98888-7777',
    email: 'carlos.corp@empresaalpha.com.br',
    username: 'carlos.externo',
    cargo: 'Coordenador Financeiro',
    empresaInformada: targetClient.nome,
    observacaoSolicitante: 'Dados corrigidos conforme solicitado.',
    authUsers: [],
    team: [],
    portalRequests: compReqRes.nextPortalRequests,
    nowDateIso: '2026-04-14',
  });
  assert.equal(resubmitted.ok, true);
  if (!resubmitted.ok) return;
  // Zero duplication: still exactly 1 request with original ID & protocol, returned to 'pendente'
  assert.equal(resubmitted.nextPortalRequests.length, 1);
  assert.equal(resubmitted.updatedRequest.id, initialReq.id);
  assert.equal(resubmitted.updatedRequest.protocolo, initialReq.protocolo);
  assert.equal(resubmitted.updatedRequest.status, 'pendente');
  assert.equal(resubmitted.updatedRequest.email, 'carlos.corp@empresaalpha.com.br');
  assert.ok((resubmitted.updatedRequest.historicoEventos?.length || 0) >= 3);

  // 4. Non-master approval is rejected
  const deniedNonMaster = approveExternalUserRequest({
    actorRole: 'admin',
    isOriginalMaster: false,
    simulatedRole: null,
    masterName: 'Admin Comum',
    request: resubmitted.updatedRequest,
    targetCompanyId: targetClient.id,
    assignedRole: 'basico',
    fallbackCredentials: { salt: 'salt-init', h: 'hash-123456', mustChangePassword: true, firstAccessPending: true },
    clients: state.c,
    team: [],
    authUsers: [],
    portalRequests: resubmitted.nextPortalRequests,
  });
  assert.equal(deniedNonMaster.ok, false);

  // 5. Binding external user to APEX self-office company is rejected
  if (selfOffice) {
    const deniedSelfOffice = approveExternalUserRequest({
      actorRole: 'auditor',
      isOriginalMaster: true,
      simulatedRole: null,
      masterName: 'Auditor Master',
      request: resubmitted.updatedRequest,
      targetCompanyId: selfOffice.id,
      assignedRole: 'basico',
      fallbackCredentials: { salt: 'salt-init', h: 'hash-123456', mustChangePassword: true, firstAccessPending: true },
      clients: state.c,
      team: [],
      authUsers: [],
      portalRequests: resubmitted.nextPortalRequests,
    });
    assert.equal(deniedSelfOffice.ok, false);
  }

  // 6. Valid Master approval binds exclusively to targetClient, forces firstAccessPending + mustChangePassword, strips auditor escalation
  const approved = approveExternalUserRequest({
    actorRole: 'auditor',
    isOriginalMaster: true,
    simulatedRole: null,
    masterName: 'Auditor Master',
    request: resubmitted.updatedRequest,
    targetCompanyId: targetClient.id,
    assignedRole: 'auditor', // must downgrade away from auditor
    assignedModules: ['auditoria', 'area', 'financeiro'],
    fallbackCredentials: {
      salt: 'salt-per-user-random',
      h: 'hashed-default-123456',
      mustChangePassword: true,
      firstAccessPending: true,
    },
    clients: state.c,
    team: [],
    authUsers: [],
    portalRequests: resubmitted.nextPortalRequests,
    nowDateIso: '2026-04-15',
  });

  assert.equal(approved.ok, true);
  if (!approved.ok) return;

  assert.equal(approved.member.empresaId, targetClient.id);
  assert.notEqual(approved.member.papel, 'auditor');
  assert.equal(approved.member.ativo, true);
  assert.equal(approved.member.allowedModules?.includes('auditoria'), false);
  assert.equal(approved.member.allowedModules?.includes('area'), true);

  const createdAuth = approved.nextAuthUsers.find((u) => u.user === 'carlos.externo');
  assert.ok(createdAuth);
  assert.equal(createdAuth.ativo, true);
  assert.equal(createdAuth.empresaId, targetClient.id);
  assert.equal(createdAuth.salt, 'salt-per-user-random');
  assert.equal(createdAuth.h, 'hashed-default-123456');
  assert.equal(createdAuth.mustChangePassword, true);
  assert.equal(createdAuth.firstAccessPending, true);

  const updatedReq = approved.nextPortalRequests.find((r) => r.id === initialReq.id)!;
  assert.equal(updatedReq.status, 'aprovado');
  assert.equal(updatedReq.cli, targetClient.id);
  assert.equal(updatedReq.approvedUserId, approved.member.id);
  assert.equal(countPendingExternalUserRequests(approved.nextPortalRequests), 0);

  // 7. Append honest notification delivery logs
  const withLogs = appendPortalRequestDeliveryLogs(
    approved.nextPortalRequests,
    initialReq.id,
    [
      {
        id: 'dlv-1',
        emIso: '2026-04-15T12:00:00.000Z',
        canal: 'email',
        destinoMascarado: 'ca***@empresaalpha.com.br',
        status: 'provider_unconfigured',
        provider: 'resend',
        detalhe: 'Provedor não configurado.',
      },
    ],
    'Auditor Master',
  );
  assert.equal(withLogs[0].notificacoesEntrega?.length, 1);
  assert.equal(withLogs[0].notificacoesEntrega?.[0].status, 'provider_unconfigured');
});

test('rejectExternalUserRequest enforces mandatory justification and deactivates any linked user', () => {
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
    findPendingOrBlockedExternalRequestByIdentifier([req], '52998224725')?.id,
    req.id,
  );

  const state = createSeededState();
  const targetClient = state.c.find((c) => isExternalClientCompany(c))!;
  const resolved = resolveTargetCompanyForExternalRequest(
    { cli: targetClient.id, empresa: targetClient.nome, empresaDoc: targetClient.doc },
    state.c,
  );
  assert.equal(resolved?.id, targetClient.id);

  // Empty justification must fail
  const missingReason = rejectExternalUserRequest({
    actorRole: 'auditor',
    isOriginalMaster: true,
    simulatedRole: null,
    masterName: 'Auditor Master',
    request: req,
    justificativa: '  ',
    team: [],
    authUsers: [],
    portalRequests: [req],
  });
  assert.equal(missingReason.ok, false);

  // Valid rejection sets status to 'indeferido', stores motivoIndeferimento, and deactivates user
  const rejected = blockExternalUserRequest({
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

  assert.equal(rejected.ok, true);
  if (!rejected.ok) return;
  assert.equal(rejected.nextPortalRequests[0].status, 'indeferido');
  assert.equal(
    rejected.nextPortalRequests[0].motivoIndeferimento,
    'Usuário não autorizado pela diretoria da empresa.',
  );
  assert.equal(rejected.nextTeam[0].ativo, false);
  assert.equal(rejected.nextAuthUsers[0].ativo, false);
});
