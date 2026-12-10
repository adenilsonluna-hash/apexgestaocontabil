import assert from 'node:assert/strict';
import test from 'node:test';
import { createSeededState } from './finance.ts';
import {
  buildSystemDiagnostics,
  createSupportTicket,
  SUPPORT_MODULES_GUIDE,
  transitionSupportTicket,
} from './support.ts';

test('SUPPORT_MODULES_GUIDE covers all core operational modules and configuracoes', () => {
  const ids = SUPPORT_MODULES_GUIDE.map((g) => g.id);
  assert.deepEqual(ids, [
    'administre',
    'financeiro',
    'pessoal',
    'contabil',
    'fiscal',
    'configuracoes',
  ]);
});

test('createSupportTicket and transitionSupportTicket manage protocol lifecycle cleanly', () => {
  const t1 = createSupportTicket({
    assunto: 'Dúvida na importação XML',
    categoria: 'fiscal',
    prioridade: 'alta',
    descricao: 'Arquivo NFS-e municipal não reconheceu ISS retido.',
    solicitante: 'Adenilson',
    existingCount: 2,
    today: '2026-11-20',
  });

  assert.equal(t1.protocolo, 'SUP-2026-0003');
  assert.equal(t1.status, 'aberto');

  const updated = transitionSupportTicket([t1], t1.id, {
    status: 'resolvido',
    respostaSuporte: 'Ajustado filtro de alíquota municipal.',
    today: '2026-11-21',
  });

  assert.equal(updated[0].status, 'resolvido');
  assert.equal(updated[0].atualizadoEm, '2026-11-21');
  assert.match(updated[0].respostaSuporte || '', /municipal/i);
});

test('buildSystemDiagnostics evaluates accounting balance, tax reminders, and detailed addresses', () => {
  const state = createSeededState();
  delete state.c[0].enderecoDetalhado;

  const diag = buildSystemDiagnostics(state, { hasDriveConnected: false, refToday: '2026-11-20' });
  assert.equal(diag.totalChecks, 6);
  assert.equal(diag.criticalCount, 0);
  const addrCheck = diag.checks.find((c) => c.id === 'clients-address');
  assert.equal(addrCheck?.status, 'atencao');

  state.c[0].enderecoDetalhado = {
    cep: '69980-000',
    logradouro: 'Av. 25 de Agosto',
    numero: '3224',
    bairro: 'Centro',
    cidade: 'Cruzeiro do Sul',
    uf: 'AC',
  };
  const diagFixed = buildSystemDiagnostics(state, { hasDriveConnected: true, refToday: '2026-11-20' });
  const addrFixed = diagFixed.checks.find((c) => c.id === 'clients-address');
  assert.equal(addrFixed?.status, 'ok');
});
