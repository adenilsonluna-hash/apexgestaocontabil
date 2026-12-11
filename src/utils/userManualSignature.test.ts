import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, LocalUser, ProviderConfig, TeamMember } from '../types/apex';
import { createSeededState, DEFAULT_PERMISSIONS, DEFAULT_STAFF_PERMISSIONS } from './finance';
import { scopeAppStateToClient } from './companyScope';
import {
  applyOwnManualSignatureUpdate,
  buildUserManualSignatureAuditMessage,
  canActorManageUserManualSignature,
  detectUserSignatureChange,
  isUserManualSignatureAuthorizedForCompany,
  resolveDocumentManualSignature,
  resolveUserManualSignature,
  stripOtherUsersManualSignatures,
  validateSignatureImageFile,
} from './userManualSignature';
import { mergeMemberIntoAuthUsers, UnifiedUserDraft, validateAndBuildUnifiedUser } from './users';

const PNG_USER_A =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_USER_B =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
const PNG_COMPANY =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const makeClient = (id: string, nome: string, authorized: boolean, companySigUrl?: string): Client => ({
  id,
  nome,
  doc: '12.345.678/0001-99',
  st: 'ativo',
  assinaturaManualUrl: companySigUrl,
  assinaturaManualNome: companySigUrl ? `${nome} Institucional` : undefined,
  pt: {
    on: true,
    token: 'tok-123',
    p: {
      ...DEFAULT_PERMISSIONS,
      assinaturaManualUsuarios: authorized,
    },
  },
});

const makeProvider = (sigUrl?: string): ProviderConfig => ({
  nome: 'APEX Inteligência Empresarial',
  contador: 'Adenilson Luna',
  cpf: '885.862.352-53',
  contato: '(68) 99957-0092',
  email: 'contato@apex.com.br',
  endereco: 'Rua Exemplo, 100',
  cidade: 'Rio Branco - AC',
  pixTipo: 'cpf',
  pixChave: '885.862.352-53',
  pixNome: 'APEX Inteligência Empresarial',
  assinaturaManualUrl: sigUrl,
  assinaturaManualNome: sigUrl ? 'APEX Escritório' : undefined,
});

const makeMember = (overrides: Partial<TeamMember>): TeamMember => ({
  id: 'u-1',
  codigo: 'USR-0001',
  nome: 'Ana Paula Silva',
  docTipo: 'cpf',
  documento: '111.222.333-44',
  user: 'ana.silva',
  email: 'ana@empresa.com',
  telefone: '68999990001',
  cargo: 'Analista Financeiro',
  papel: 'financeiro',
  empresaId: 'cli-1',
  ativo: true,
  permissions: { ...DEFAULT_STAFF_PERMISSIONS.financeiro },
  ultimoAcesso: Date.now(),
  ...overrides,
});

const makeAuthUser = (member: TeamMember): LocalUser => ({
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
  ativo: member.ativo,
  permissions: member.permissions,
  assinaturaManualUrl: member.assinaturaManualUrl,
  assinaturaManualNome: member.assinaturaManualNome,
  assinaturaManualAtualizadaEm: member.assinaturaManualAtualizadaEm,
  salt: 'salt-1',
  h: 'hash-1',
});

test('validateAndBuildUnifiedUser creates, preserves, replaces, and removes individual user signature and syncs LocalUser', () => {
  const createDraft: UnifiedUserDraft = {
    nome: 'Carlos Eduardo',
    docTipo: 'cpf',
    documento: '222.333.444-55',
    user: 'carlos.edu',
    email: 'carlos@cliente.com',
    telefone: '68999991111',
    cargo: 'Gerente Administrativo',
    papel: 'financeiro',
    empresaId: 'cli-1',
    ativo: true,
    isAccountant: false,
    crc: '',
    accountantDefault: false,
    assinaturaManualUrl: PNG_USER_A,
    assinaturaManualNome: 'Carlos Eduardo',
    permissions: { ...DEFAULT_STAFF_PERMISSIONS.financeiro },
  };

  const created = validateAndBuildUnifiedUser(createDraft, []);
  assert.equal(created.ok, true);
  if (!created.ok) return;

  assert.equal(created.member.assinaturaManualUrl, PNG_USER_A);
  assert.equal(created.member.assinaturaManualNome, 'Carlos Eduardo');
  assert.ok(created.member.assinaturaManualAtualizadaEm);
  assert.equal(detectUserSignatureChange(undefined, created.member), 'created');

  const syncedAuth = mergeMemberIntoAuthUsers([], created.member, { salt: 's', h: 'h' });
  assert.equal(syncedAuth[0].assinaturaManualUrl, PNG_USER_A);
  assert.equal(syncedAuth[0].assinaturaManualNome, 'Carlos Eduardo');

  // Edit unrelated field (cargo) omitting assinaturaManualUrl -> preserves existing signature
  const preserved = validateAndBuildUnifiedUser(
    {
      ...createDraft,
      id: created.member.id,
      cargo: 'Diretor Financeiro',
      assinaturaManualUrl: undefined,
      assinaturaManualNome: undefined,
    },
    created.nextTeam,
  );
  assert.equal(preserved.ok, true);
  if (!preserved.ok) return;
  assert.equal(preserved.member.assinaturaManualUrl, PNG_USER_A);
  assert.equal(detectUserSignatureChange(created.member, preserved.member), 'none');

  // Replace signature image
  const replaced = validateAndBuildUnifiedUser(
    {
      ...createDraft,
      id: created.member.id,
      assinaturaManualUrl: PNG_USER_B,
      assinaturaManualNome: 'Carlos E. Diretor',
    },
    preserved.nextTeam,
  );
  assert.equal(replaced.ok, true);
  if (!replaced.ok) return;
  assert.equal(replaced.member.assinaturaManualUrl, PNG_USER_B);
  assert.equal(replaced.member.assinaturaManualNome, 'Carlos E. Diretor');
  assert.equal(detectUserSignatureChange(preserved.member, replaced.member), 'updated');

  const syncedReplacedAuth = mergeMemberIntoAuthUsers(syncedAuth, replaced.member);
  assert.equal(syncedReplacedAuth[0].assinaturaManualUrl, PNG_USER_B);

  // Remove signature explicitly
  const removed = validateAndBuildUnifiedUser(
    {
      ...createDraft,
      id: created.member.id,
      assinaturaManualUrl: '',
      assinaturaManualNome: '',
    },
    replaced.nextTeam,
  );
  assert.equal(removed.ok, true);
  if (!removed.ok) return;
  assert.equal(removed.member.assinaturaManualUrl, undefined);
  assert.equal(detectUserSignatureChange(replaced.member, removed.member), 'removed');
});

test('Auditor Master checkbox gates individual user signature access for external company users', () => {
  const lockedCompany = makeClient('cli-locked', 'Empresa Sem Liberação Ltda', false, PNG_COMPANY);
  const authorizedCompany = makeClient('cli-ok', 'Empresa Liberada Ltda', true, PNG_COMPANY);
  const userA = makeMember({
    id: 'u-a',
    empresaId: 'cli-locked',
    assinaturaManualUrl: PNG_USER_A,
    assinaturaManualNome: 'Ana Paula Silva',
  });

  // External user in unauthorized company: blocked from using or managing own signature
  assert.equal(
    isUserManualSignatureAuthorizedForCompany({ company: lockedCompany, isInternalOfficeUser: false }),
    false,
  );
  assert.equal(
    canActorManageUserManualSignature({
      actorUserId: 'u-a',
      actorRole: 'financeiro',
      isOriginalMaster: false,
      targetUserId: 'u-a',
      targetCompany: lockedCompany,
      isActorInternalOffice: false,
    }),
    false,
  );
  assert.equal(
    resolveUserManualSignature({
      currentUser: userA,
      company: lockedCompany,
      isInternalOfficeUser: false,
    }),
    null,
  );

  // When Auditor Master checks the company box, ALL linked users gain access to their own signature
  assert.equal(
    isUserManualSignatureAuthorizedForCompany({ company: authorizedCompany, isInternalOfficeUser: false }),
    true,
  );
  assert.equal(
    canActorManageUserManualSignature({
      actorUserId: 'u-a',
      actorRole: 'financeiro',
      isOriginalMaster: false,
      targetUserId: 'u-a',
      targetCompany: authorizedCompany,
      isActorInternalOffice: false,
    }),
    true,
  );
  const resolvedUserSig = resolveUserManualSignature({
    currentUser: userA,
    company: authorizedCompany,
    isInternalOfficeUser: false,
  });
  assert.ok(resolvedUserSig);
  assert.equal(resolvedUserSig.source, 'user');
  assert.equal(resolvedUserSig.signerUserId, 'u-a');
  assert.equal(resolvedUserSig.signerName, 'Ana Paula Silva');
  assert.equal(resolvedUserSig.signerRole, 'Analista Financeiro');
});

test('strict per-user isolation blocks accessing or editing another user signature and strips it in scoped state', () => {
  const authorizedCompany = makeClient('cli-1', 'Empresa Alfa Ltda', true, PNG_COMPANY);
  const userA = makeMember({ id: 'u-a', nome: 'Ana', user: 'ana', empresaId: 'cli-1', assinaturaManualUrl: PNG_USER_A });
  const userB = makeMember({ id: 'u-b', nome: 'Bruno', user: 'bruno', empresaId: 'cli-1', assinaturaManualUrl: PNG_USER_B });

  // User A cannot manage User B's signature even when company is authorized
  assert.equal(
    canActorManageUserManualSignature({
      actorUserId: 'u-a',
      actorRole: 'admin',
      isOriginalMaster: false,
      targetUserId: 'u-b',
      targetCompany: authorizedCompany,
      isActorInternalOffice: false,
    }),
    false,
  );

  // Real Auditor Master CAN manage any user's signature; simulated role CANNOT
  assert.equal(
    canActorManageUserManualSignature({
      actorUserId: 'master-1',
      actorRole: 'auditor',
      isOriginalMaster: true,
      simulatedRole: null,
      targetUserId: 'u-b',
      targetCompany: authorizedCompany,
      isActorInternalOffice: true,
    }),
    true,
  );
  assert.equal(
    canActorManageUserManualSignature({
      actorUserId: 'master-1',
      actorRole: 'financeiro',
      isOriginalMaster: true,
      simulatedRole: 'financeiro',
      targetUserId: 'u-b',
      targetCompany: authorizedCompany,
      isActorInternalOffice: true,
    }),
    false,
  );

  // Stripping signatures for viewer u-a hides u-b's signature image
  const stripped = stripOtherUsersManualSignatures([userA, userB], 'u-a', false);
  assert.equal(stripped.find((m) => m.id === 'u-a')?.assinaturaManualUrl, PNG_USER_A);
  assert.equal(stripped.find((m) => m.id === 'u-b')?.assinaturaManualUrl, undefined);

  // Full AppState scoping for external user u-a also strips u-b's signature
  const demo = createSeededState();
  const stateWithUsers = {
    ...demo,
    c: [authorizedCompany, ...demo.c],
    team: [userA, userB, ...demo.team],
  };
  const scoped = scopeAppStateToClient(stateWithUsers, 'cli-1', {
    viewerUserId: 'u-a',
    canManageAllUsers: false,
  });
  assert.equal(scoped.team.find((m) => m.id === 'u-a')?.assinaturaManualUrl, PNG_USER_A);
  assert.equal(scoped.team.find((m) => m.id === 'u-b')?.assinaturaManualUrl, undefined);
});

test('resolveDocumentManualSignature keeps individual user signature and institutional company signature strictly separate', () => {
  const company = makeClient('cli-1', 'Empresa Beta Ltda', true, PNG_COMPANY);
  const provider = makeProvider(PNG_COMPANY);
  const userA = makeMember({
    id: 'u-a',
    nome: 'Ana Paula Silva',
    assinaturaManualUrl: PNG_USER_A,
    assinaturaManualNome: 'Ana Paula Silva',
  });

  // Auto mode selects authorized user's individual signature first, while keeping institutional separate
  const autoRes = resolveDocumentManualSignature({
    currentUser: userA,
    company,
    provider,
    isInternalOfficeUser: false,
  });
  assert.equal(autoRes.effectiveScope, 'user');
  assert.equal(autoRes.active?.source, 'user');
  assert.equal(autoRes.active?.imageUrl, PNG_USER_A);
  assert.equal(autoRes.institutionalSignature?.source, 'company');
  assert.equal(autoRes.institutionalSignature?.imageUrl, PNG_COMPANY);

  // Explicit company scope preserves institutional signature without mixing user's signature
  const companyRes = resolveDocumentManualSignature({
    currentUser: userA,
    company,
    provider,
    isInternalOfficeUser: false,
    preferredScope: 'company',
  });
  assert.equal(companyRes.effectiveScope, 'company');
  assert.equal(companyRes.active?.source, 'company');
  assert.equal(companyRes.active?.imageUrl, PNG_COMPANY);
  assert.equal(companyRes.active?.signerName, 'Empresa Beta Ltda Institucional');

  // If company authorization is revoked by Master, user scope is blocked and auto falls back to institutional
  const lockedCompany = makeClient('cli-1', 'Empresa Beta Ltda', false, PNG_COMPANY);
  const lockedAuto = resolveDocumentManualSignature({
    currentUser: userA,
    company: lockedCompany,
    provider,
    isInternalOfficeUser: false,
  });
  assert.equal(lockedAuto.userAuthorizedForCompany, false);
  assert.equal(lockedAuto.userSignature, null);
  assert.equal(lockedAuto.active?.source, 'company');

  const lockedForcedUser = resolveDocumentManualSignature({
    currentUser: userA,
    company: lockedCompany,
    provider,
    isInternalOfficeUser: false,
    preferredScope: 'user',
  });
  assert.equal(lockedForcedUser.active, null);
});

test('applyOwnManualSignatureUpdate updates only own user record, enforces Master authorization, and emits audit message', () => {
  const lockedCompany = makeClient('cli-1', 'Empresa Gama', false);
  const openCompany = makeClient('cli-1', 'Empresa Gama', true);
  const userA = makeMember({ id: 'u-a', nome: 'Ana Paula', user: 'ana', empresaId: 'cli-1' });
  const userB = makeMember({ id: 'u-b', nome: 'Bruno', user: 'bruno', empresaId: 'cli-1', assinaturaManualUrl: PNG_USER_B });
  const authUsers = [makeAuthUser(userA), makeAuthUser(userB)];

  const denied = applyOwnManualSignatureUpdate({
    actorUserId: 'u-a',
    actorRole: 'financeiro',
    isOriginalMaster: false,
    isActorInternalOffice: false,
    company: lockedCompany,
    team: [userA, userB],
    authUsers,
    imageUrl: PNG_USER_A,
  });
  assert.equal(denied.ok, false);

  const allowed = applyOwnManualSignatureUpdate({
    actorUserId: 'u-a',
    actorRole: 'financeiro',
    isOriginalMaster: false,
    isActorInternalOffice: false,
    company: openCompany,
    team: [userA, userB],
    authUsers,
    imageUrl: PNG_USER_A,
    signerName: 'Ana Paula',
  });
  assert.equal(allowed.ok, true);
  if (!allowed.ok) return;
  assert.equal(allowed.changeKind, 'created');
  assert.equal(allowed.nextTeam.find((m) => m.id === 'u-a')?.assinaturaManualUrl, PNG_USER_A);
  // User B remains completely untouched
  assert.equal(allowed.nextTeam.find((m) => m.id === 'u-b')?.assinaturaManualUrl, PNG_USER_B);
  assert.equal(allowed.nextAuthUsers.find((u) => u.id === 'u-a')?.assinaturaManualUrl, PNG_USER_A);
  assert.match(allowed.auditMessage, /Cadastrou assinatura manual individual/);
  assert.match(allowed.auditMessage, /Empresa Gama/);
});

test('validateSignatureImageFile rejects SVG/oversized files and audit messages cover all events', () => {
  assert.equal(validateSignatureImageFile({ type: 'image/png', size: 12000 }).ok, true);
  assert.equal(validateSignatureImageFile({ type: 'image/jpeg', size: 12000 }).ok, true);
  assert.equal(validateSignatureImageFile({ type: 'image/svg+xml', size: 500 }).ok, false);
  assert.equal(validateSignatureImageFile({ type: 'image/png', size: 5 * 1024 * 1024 }).ok, false);

  assert.match(
    buildUserManualSignatureAuditMessage({
      action: 'company_authorized',
      companyName: 'Empresa Delta',
    }),
    /Autorizou uso da assinatura manual individual.*Empresa Delta/,
  );
  assert.match(
    buildUserManualSignatureAuditMessage({
      action: 'document_signed',
      targetUserName: 'Ana Paula',
      targetUserLogin: 'ana',
      documentLabel: 'Recibo nº 0001/2026',
      signatureSource: 'user',
      companyName: 'Empresa Delta',
    }),
    /assinatura manual individual de Ana Paula.*Recibo nº 0001\/2026/,
  );
});
