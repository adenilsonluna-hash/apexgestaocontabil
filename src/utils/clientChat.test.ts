import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClientChatReferences,
  createClientChatMessage,
  getClientChatMessages,
  getClientChatStats,
} from './clientChat';

test('createClientChatMessage trims whitespace, rejects empty messages, and preserves optional refLabel', () => {
  assert.equal(
    createClientChatMessage({
      clientId: 'c1',
      senderRole: 'contador',
      senderName: 'Adenilson',
      topic: 'documento',
      text: '   ',
    }),
    null,
  );

  const msg = createClientChatMessage({
    clientId: 'c1',
    senderRole: 'contador',
    senderName: 'Adenilson',
    topic: 'solicitacao',
    refLabel: 'Solicitação: Extrato bancário mensal consolidado',
    text: '  Por favor enviar o extrato atualizado.  ',
    createdAt: 1700000000000,
  });

  assert.ok(msg);
  assert.equal(msg.cli, 'c1');
  assert.equal(msg.senderRole, 'contador');
  assert.equal(msg.topic, 'solicitacao');
  assert.equal(msg.refLabel, 'Solicitação: Extrato bancário mensal consolidado');
  assert.equal(msg.text, 'Por favor enviar o extrato atualizado.');
  assert.equal(msg.createdAt, 1700000000000);
});

test('getClientChatMessages filters by clientId, topic, and search query in chronological order', () => {
  const messages = [
    {
      id: 'm2',
      cli: 'c1',
      senderRole: 'cliente' as const,
      senderName: 'Empresa A',
      topic: 'documento' as const,
      refLabel: 'Documento: contrato-social.pdf',
      text: 'Segue a cópia atualizada.',
      createdAt: 2000,
    },
    {
      id: 'm1',
      cli: 'c1',
      senderRole: 'contador' as const,
      senderName: 'Contador',
      topic: 'solicitacao' as const,
      refLabel: 'Solicitação: Extrato bancário',
      text: 'Aguardando extrato de outubro.',
      createdAt: 1000,
    },
    {
      id: 'm3',
      cli: 'c2',
      senderRole: 'contador' as const,
      senderName: 'Contador',
      topic: 'geral' as const,
      text: 'Mensagem de outro cliente.',
      createdAt: 3000,
    },
  ];

  const allC1 = getClientChatMessages(messages, 'c1');
  assert.equal(allC1.length, 2);
  assert.equal(allC1[0].id, 'm1');
  assert.equal(allC1[1].id, 'm2');

  const docOnly = getClientChatMessages(messages, 'c1', 'documento');
  assert.equal(docOnly.length, 1);
  assert.equal(docOnly[0].id, 'm2');

  const searchExtrato = getClientChatMessages(messages, 'c1', '', 'extrato');
  assert.equal(searchExtrato.length, 1);
  assert.equal(searchExtrato[0].id, 'm1');
});

test('buildClientChatReferences and getClientChatStats extract unique references and counts accurately', () => {
  const refs = buildClientChatReferences({
    explicitDocRequests: [
      {
        id: 'r1',
        cli: 'c1',
        titulo: 'Extrato bancário',
        status: 'pendente',
        criadoEm: '2026-11-10',
      },
    ],
    receivedDocs: [
      {
        id: 'd1',
        cli: 'c1',
        nome: 'balancete-2026.pdf',
        aid: 'a1',
        url: '',
        tam: 100,
        cat: 'doc',
        data: '2026-11-11',
      },
    ],
    pendingPortalUploads: [
      {
        id: 'u1',
        reqId: 'portal',
        cli: 'c1',
        n: 'nf-servicos.pdf',
        aid: 'a2',
        u: '',
        t: 500,
        dt: '2026-11-12',
        tp: 'outros',
      },
    ],
  });

  assert.equal(refs.length, 3);
  assert.equal(refs[0].topic, 'solicitacao');
  assert.equal(refs[1].topic, 'documento');
  assert.equal(refs[2].label, 'Documento: balancete-2026.pdf');

  const stats = getClientChatStats(
    [
      {
        id: '1',
        cli: 'c1',
        senderRole: 'contador',
        senderName: 'Contador',
        topic: 'geral',
        text: 'Oi',
        createdAt: 100,
      },
      {
        id: '2',
        cli: 'c1',
        senderRole: 'cliente',
        senderName: 'Cliente',
        topic: 'geral',
        text: 'Olá',
        createdAt: 500,
      },
    ],
    'c1',
  );
  assert.equal(stats.total, 2);
  assert.equal(stats.byAccountant, 1);
  assert.equal(stats.byClient, 1);
  assert.equal(stats.lastMessageAt, 500);
});
