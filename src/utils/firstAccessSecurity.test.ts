import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_FIRST_ACCESS_PASSWORD,
  FIRST_ACCESS_WELCOME_BODY,
  FIRST_ACCESS_WELCOME_TITLE,
  maskEmailForDisplay,
  maskPhoneForDisplay,
  resolveFirstAccessChannels,
  validateNewStrongPassword,
} from './firstAccessSecurity';
import { LocalUser, TeamMember } from '../types/apex';

test('first-access welcome copy matches exact institutional specification', () => {
  assert.equal(FIRST_ACCESS_WELCOME_TITLE, 'Bem-vindo ao Portal do Cliente APEX!');
  assert.equal(
    FIRST_ACCESS_WELCOME_BODY,
    'Seu cadastro foi aprovado. Para garantir a segurança da sua conta, precisamos confirmar sua identidade e solicitar a criação de uma nova senha pessoal.',
  );
  assert.equal(DEFAULT_FIRST_ACCESS_PASSWORD, '123456');
});

test('validateNewStrongPassword rejects default 123456, short, letters-only, numbers-only, and mismatched passwords', () => {
  assert.equal(validateNewStrongPassword('123456', '123456').ok, false);
  assert.equal(validateNewStrongPassword('12345678', '12345678').ok, false);
  assert.equal(validateNewStrongPassword('Abc1234', 'Abc1234').ok, false); // 7 chars
  assert.equal(validateNewStrongPassword('ApenasLetras', 'ApenasLetras').ok, false);
  assert.equal(validateNewStrongPassword('98765432', '98765432').ok, false);
  assert.equal(validateNewStrongPassword('Apex2026!', 'Apex2026?').ok, false);

  const ok = validateNewStrongPassword('Apex2026!', 'Apex2026!');
  assert.equal(ok.ok, true);
  assert.equal(ok.checks.minLength, true);
  assert.equal(ok.checks.hasLetter, true);
  assert.equal(ok.checks.hasNumber, true);
  assert.equal(ok.checks.notDefault, true);
  assert.equal(ok.checks.matches, true);
});

test('maskEmailForDisplay and maskPhoneForDisplay hide personal contact info while preserving domain/suffix', () => {
  assert.equal(maskEmailForDisplay('juliana@empresa.com.br'), 'ju*****@empresa.com.br');
  assert.equal(maskPhoneForDisplay('(11) 98765-4321'), '(11) 9****-4321');
});

test('resolveFirstAccessChannels returns ONLY validated registered SMS/email channels', () => {
  const user: Pick<LocalUser, 'id' | 'user' | 'email' | 'telefone'> = {
    id: 'u-1',
    user: 'juliana',
    email: 'juliana@alfa.com.br',
    telefone: '11988887777',
  };
  const channels = resolveFirstAccessChannels(user, []);
  assert.equal(channels.length, 2);
  assert.equal(channels[0].channel, 'sms');
  assert.equal(channels[0].label, 'Receber código por SMS');
  assert.equal(channels[0].maskedDestination, '(11) 9****-7777');
  assert.equal(channels[1].channel, 'email');
  assert.equal(channels[1].label, 'Receber código por e-mail');
  assert.equal(channels[1].maskedDestination, 'ju*****@alfa.com.br');

  // Falls back to linked TeamMember if LocalUser lacks phone/email
  const team: TeamMember[] = [
    {
      id: 'u-2',
      codigo: 'USR-0010',
      nome: 'Pedro',
      user: 'pedro',
      email: 'pedro@beta.com.br',
      telefone: '(21) 99999-1234',
      papel: 'basico',
      ativo: true,
      ultimoAcesso: 0,
      criadoEm: '2026-04-01',
    },
  ];
  const fallbackChannels = resolveFirstAccessChannels(
    { id: 'u-2', user: 'pedro' },
    team,
  );
  assert.equal(fallbackChannels.length, 2);
  assert.equal(fallbackChannels[0].maskedDestination, '(21) 9****-1234');
  assert.equal(fallbackChannels[1].maskedDestination, 'pe***@beta.com.br');
});
