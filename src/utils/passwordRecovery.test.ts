import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Client, LocalUser, PasswordRevocationRequest, TeamMember } from '../types/apex';
import {
  applyRevocationDecision,
  buildPasswordRevocationRequest,
  canActorRevokePassword,
  generateTemporaryPassword,
  maskEmailForRecovery,
  maskPhoneForRecovery,
  matchesRegisteredRecoveryChannel,
  resolveUserRecoveryProfile,
} from './passwordRecovery';

const sampleClients: Client[] = [
  {
    id: 'cli-self',
    nome: 'APEX Inteligência Empresarial',
    isSelfOffice: true,
    st: 'ativo',
    doc: '12.345.678/0001-90',
    email: 'contato@apex.com.br',
    tel: '(68) 99999-1000',
    resp: 'Adenilson',
  } as Client,
];

const sampleUsers: LocalUser[] = [
  {
    id: 'u-master',
    codigo: 'USR-0001',
    nome: 'Adenilson Luna',
    email: 'adenilson@apex.com.br',
    telefone: '(68) 99988-1234',
    user: 'admin',
    papel: 'auditor',
    ativo: true,
    salt: 's1',
    h: 'h1',
  },
  {
    id: 'u-staff',
    codigo: 'USR-0002',
    nome: 'Maria Silva',
    email: 'maria@apex.com.br',
    user: 'maria',
    papel: 'financeiro',
    ativo: true,
    salt: 's2',
    h: 'h2',
  },
];

const sampleTeam: TeamMember[] = [
  {
    id: 'u-master',
    codigo: 'USR-0001',
    nome: 'Adenilson Luna',
    user: 'admin',
    email: 'adenilson@apex.com.br',
    telefone: '(68) 99988-1234',
    papel: 'auditor',
    ativo: true,
    ultimoAcesso: Date.now(),
  },
  {
    id: 'u-staff',
    codigo: 'USR-0002',
    nome: 'Maria Silva',
    user: 'maria',
    email: 'maria@apex.com.br',
    telefone: '(11) 98765-4321',
    papel: 'financeiro',
    ativo: true,
    ultimoAcesso: Date.now(),
  },
];

describe('passwordRecovery pure rules', () => {
  it('masks registered email and Brazilian phone numbers without exposing full contact', () => {
    assert.equal(maskEmailForRecovery('adenilson@gmail.com'), 'ad***@gm***.com');
    assert.equal(maskPhoneForRecovery('(68) 99988-1234'), '(68) 9****-1234');
    assert.equal(maskPhoneForRecovery('5511987654321'), '(11) 9****-4321');
  });

  it('resolves user recovery channels combining LocalUser and TeamMember phone/email', () => {
    const profile = resolveUserRecoveryProfile(sampleUsers, sampleTeam, 'maria');
    assert.ok(profile);
    assert.equal(profile.email, 'maria@apex.com.br');
    assert.equal(profile.phone, '11987654321');
    assert.deepEqual(profile.availableChannels, ['email', 'phone']);
    assert.equal(matchesRegisteredRecoveryChannel(profile, 'email', 'MARIA@APEX.COM.BR'), true);
    assert.equal(matchesRegisteredRecoveryChannel(profile, 'email', 'outra@apex.com.br'), false);
    assert.equal(matchesRegisteredRecoveryChannel(profile, 'phone', '(11) 98765-4321'), true);
    assert.equal(matchesRegisteredRecoveryChannel(profile, 'phone', '+55 11 98765-4321'), true);
    assert.equal(matchesRegisteredRecoveryChannel(profile, 'phone', '(11) 90000-0000'), false);
  });

  it('creates a revocation request with sequential protocol and reuses active pending request', () => {
    const first = buildPasswordRevocationRequest({
      existingRequests: [],
      authUsers: sampleUsers,
      team: sampleTeam,
      clients: sampleClients,
      officeName: 'APEX Inteligência Empresarial',
      identifier: 'maria',
      motivo: 'Perdi acesso ao meu e-mail e troquei de número de celular.',
      contatoRetorno: '(11) 91111-2222',
      canalTentado: 'email',
      nowMs: Date.UTC(2026, 11, 9, 12, 0, 0),
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.reusedExisting, false);
    assert.equal(first.request.protocolo, 'REV-202612-001');
    assert.equal(first.request.status, 'pendente');

    const duplicate = buildPasswordRevocationRequest({
      existingRequests: [first.request],
      authUsers: sampleUsers,
      team: sampleTeam,
      clients: sampleClients,
      officeName: 'APEX Inteligência Empresarial',
      identifier: 'maria@apex.com.br',
      motivo: 'Solicitando novamente pois ainda não consegui entrar.',
    });
    assert.equal(duplicate.ok, true);
    if (!duplicate.ok) return;
    assert.equal(duplicate.reusedExisting, true);
    assert.equal(duplicate.request.id, first.request.id);
  });

  it('strictly restricts password revocation to real Auditor Master with a pending user request', () => {
    const req: PasswordRevocationRequest = {
      id: 'rev-1',
      protocolo: 'REV-202612-001',
      targetUserId: 'u-staff',
      targetUserName: 'Maria Silva',
      targetLogin: 'maria',
      motivo: 'Sem acesso ao e-mail',
      status: 'pendente',
      createdAt: Date.now(),
    };

    // Non-master roles are blocked even when a pending request exists
    assert.equal(
      canActorRevokePassword({
        actorRole: 'admin',
        isOriginalMaster: false,
        requests: [req],
        requestId: req.id,
      }).allowed,
      false,
    );
    assert.equal(
      canActorRevokePassword({
        actorRole: 'contador',
        isOriginalMaster: false,
        requests: [req],
        requestId: req.id,
      }).allowed,
      false,
    );

    // Master simulating another role is blocked
    assert.equal(
      canActorRevokePassword({
        actorRole: 'auditor',
        isOriginalMaster: true,
        simulatedRole: 'admin',
        requests: [req],
        requestId: req.id,
      }).allowed,
      false,
    );

    // Master without a pending user request is blocked
    assert.equal(
      canActorRevokePassword({
        actorRole: 'auditor',
        isOriginalMaster: true,
        simulatedRole: null,
        requests: [],
        targetUserId: 'u-staff',
      }).allowed,
      false,
    );

    // Real Auditor Master WITH pending request is allowed
    const okCheck = canActorRevokePassword({
      actorRole: 'auditor',
      isOriginalMaster: true,
      simulatedRole: null,
      requests: [req],
      requestId: req.id,
    });
    assert.equal(okCheck.allowed, true);
    assert.equal(okCheck.matchedRequest?.id, 'rev-1');

    // Once resolved, cannot be revoked again with the same request
    const resolved = applyRevocationDecision([req], {
      requestId: req.id,
      decision: 'revogada',
      resolvedBy: 'Adenilson Luna',
      observacaoMaster: 'Confirmado por telefone',
    });
    assert.equal(resolved[0].status, 'revogada');
    assert.equal(
      canActorRevokePassword({
        actorRole: 'auditor',
        isOriginalMaster: true,
        simulatedRole: null,
        requests: resolved,
        requestId: req.id,
      }).allowed,
      false,
    );
  });

  it('generates strong temporary passwords of requested length', () => {
    const temp = generateTemporaryPassword(12);
    assert.equal(temp.length, 12);
  });
});
