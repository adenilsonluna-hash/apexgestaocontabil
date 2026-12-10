import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClientPortalLink,
  buildCompanyUserRegistrationLink,
  buildPortalInviteMessage,
  buildPortalRegistrationLink,
  buildPortalRequestLink,
  ensurePortalToken,
  parsePortalQuery,
  validatePortalLinkAccess,
} from './portalAccess';
import { createSeededState, DEFAULT_PERMISSIONS } from './finance';

test('buildClientPortalLink and parsePortalQuery round-trip portal access params', () => {
  const token = ensurePortalToken();
  assert.ok(token.startsWith('ptk-'));

  const link = buildClientPortalLink('https://escritorio.apex.com.br/', 'modelo-c1', token);
  const query = link.split('?')[1] || '';
  const parsed = parsePortalQuery(`?${query}`);

  assert.equal(parsed.portalClientId, 'modelo-c1');
  assert.equal(parsed.portalToken, token);
  assert.equal(parsed.portalEmpresaId, null);
});

test('validatePortalLinkAccess enforces accountant acceptance and token match', () => {
  const state = createSeededState();
  const targetClient = state.c.find((c) => c.id === 'modelo-c1')!;
  targetClient.pt = {
    on: true,
    p: { parc: true, rec: true, doc: true, gui: true, up: true, rh: true },
    token: 'ptk-valido-123',
  };

  const valid = validatePortalLinkAccess(state, 'modelo-c1', 'ptk-valido-123');
  assert.equal(valid.allowed, true);
  assert.equal(valid.client?.id, 'modelo-c1');

  const wrongToken = validatePortalLinkAccess(state, 'modelo-c1', 'ptk-errado');
  assert.equal(wrongToken.allowed, false);

  targetClient.pt.on = false;
  const blocked = validatePortalLinkAccess(state, 'modelo-c1', 'ptk-valido-123');
  assert.equal(blocked.allowed, false);

  const invite = buildPortalInviteMessage('Empresa Modelo', 'https://app.test/?portal=modelo-c1', 'APEX');
  assert.ok(invite.includes('aprovado e liberado pelo contador'));
  assert.ok(invite.includes('https://app.test/?portal=modelo-c1'));
});

test('self-registration (?portal=cadastro), company-scoped user registration, and request tracking work end-to-end', () => {
  const regUrl = buildPortalRegistrationLink('https://app.test/');
  assert.equal(regUrl, 'https://app.test/?portal=cadastro');

  const state = createSeededState();
  const registerMode = validatePortalLinkAccess(state, 'cadastro', null);
  assert.equal(registerMode.mode, 'register');
  assert.equal(registerMode.allowed, true);
  assert.equal(registerMode.client, null);

  // Company-scoped external user registration link
  const targetClient = state.c.find((c) => c.id === 'modelo-c1')!;
  targetClient.pt = {
    on: true,
    p: { ...DEFAULT_PERMISSIONS },
    token: 'ptk-empresa-77',
  };

  const companyRegUrl = buildCompanyUserRegistrationLink(
    'https://app.test/',
    targetClient.id,
    'ptk-empresa-77',
  );
  const parsedCompanyReg = parsePortalQuery(`?${companyRegUrl.split('?')[1]}`);
  assert.equal(parsedCompanyReg.portalClientId, 'cadastro');
  assert.equal(parsedCompanyReg.portalEmpresaId, targetClient.id);
  assert.equal(parsedCompanyReg.portalToken, 'ptk-empresa-77');

  const validCompanyReg = validatePortalLinkAccess(
    state,
    parsedCompanyReg.portalClientId,
    parsedCompanyReg.portalToken,
    parsedCompanyReg.portalEmpresaId,
  );
  assert.equal(validCompanyReg.mode, 'register');
  assert.equal(validCompanyReg.allowed, true);
  assert.equal(validCompanyReg.client?.id, targetClient.id);

  // Wrong or missing token on a company with active token must fail
  const badCompanyToken = validatePortalLinkAccess(state, 'cadastro', 'ptk-invalido', targetClient.id);
  assert.equal(badCompanyToken.mode, 'register');
  assert.equal(badCompanyToken.allowed, false);

  const missingCompanyToken = validatePortalLinkAccess(state, 'cadastro', null, targetClient.id);
  assert.equal(missingCompanyToken.mode, 'register');
  assert.equal(missingCompanyToken.allowed, false);

  const reqToken = 'ptk-req-999';
  state.portalRequests = [
    {
      id: 'req-99',
      nome: 'João Silva',
      doc: '123.456.789-00',
      tel: '(11) 99999-0000',
      email: 'joao@teste.com',
      empresa: 'Mercado Silva Ltda',
      empresaDoc: '12.345.678/0001-99',
      criado: '2026-04-10',
      status: 'pendente',
      perm: { ...DEFAULT_PERMISSIONS },
      portalToken: reqToken,
    },
  ];

  const reqLink = buildPortalRequestLink('https://app.test/', 'req-99', reqToken);
  const parsed = parsePortalQuery(`?${reqLink.split('?')[1]}`);
  assert.equal(parsed.portalClientId, 'req:req-99');
  assert.equal(parsed.portalToken, reqToken);

  const pendingCheck = validatePortalLinkAccess(state, 'req:req-99', reqToken);
  assert.equal(pendingCheck.mode, 'access');
  assert.equal(pendingCheck.allowed, false);

  // Accountant approves and links client with portal enabled
  state.c[0].pt = {
    on: true,
    p: { ...DEFAULT_PERMISSIONS, rh: false },
    token: reqToken,
  };
  state.portalRequests[0] = {
    ...state.portalRequests[0],
    status: 'aprovado',
    cli: state.c[0].id,
  };

  const approvedCheck = validatePortalLinkAccess(state, 'req:req-99', reqToken);
  assert.equal(approvedCheck.allowed, true);
  assert.equal(approvedCheck.client?.id, state.c[0].id);

  // Wrong token must block even if approved
  const badTokenCheck = validatePortalLinkAccess(state, 'req:req-99', 'ptk-outro');
  assert.equal(badTokenCheck.allowed, false);
});


