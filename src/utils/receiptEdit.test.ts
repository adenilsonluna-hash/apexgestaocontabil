import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { applyReceiptEditToState } from './receiptEdit';

test('applyReceiptEditToState updates office receipt entry and its baixa while preserving receipt number', () => {
  const state = createSeededState();
  const target = state.l.find((l) => l.tipo === 'r' && (l.baixas?.length || l.rnum))!;
  assert.ok(target, 'Seeded state must have at least one office receipt');

  const { nextState, receiptNumber } = applyReceiptEditToState(state, {
    source: 'office',
    targetId: target.id,
    baixaId: target.baixas?.[0]?.id,
    selectedClientId: '',
    pagadorNome: 'João da Silva Consultoria',
    pagadorDoc: '123.456.789-00',
    pagadorTel: '(68) 99988-7766',
    pagadorEmail: 'joao@consultoria.com.br',
    descricao: 'Honorários contábeis revisados — Novembro/2026',
    valor: 980.5,
    data: '2026-11-20',
    forma: 'Transferência',
    observacoes: 'Pagamento conferido via comprovante bancário.',
  });

  const updated = nextState.l.find((l) => l.id === target.id)!;
  assert.equal(receiptNumber, target.baixas?.[0]?.rnum || target.rnum || '');
  assert.equal(updated.desc, 'Honorários contábeis revisados — Novembro/2026');
  assert.equal(updated.valor, 980.5);
  assert.equal(updated.forma, 'Transferência');
  assert.equal(updated.cli, null);
  assert.equal(updated.avulsoPagador?.nome, 'João da Silva Consultoria');
  assert.equal(updated.avulsoPagador?.doc, '123.456.789-00');
  assert.equal(updated.baixas?.[0]?.valor, 980.5);
  assert.equal(updated.baixas?.[0]?.robs, 'Pagamento conferido via comprovante bancário.');
});

test('applyReceiptEditToState updates client-issued receipt cleanly', () => {
  const state = createSeededState();
  const withClientReceipt = {
    ...state,
    clientIssuedReceipts: [
      {
        id: 'cr-1',
        cli: state.c[0].id,
        numero: '0001/2026',
        pagadorNome: 'Cliente Original',
        descricao: 'Serviço inicial',
        valor: 250,
        data: '2026-11-10',
        forma: 'Pix',
        criadoEm: 100,
      },
    ],
  };

  const { nextState, receiptNumber } = applyReceiptEditToState(withClientReceipt, {
    source: 'client',
    targetId: 'cr-1',
    pagadorNome: 'Cliente Atualizado Ltda',
    pagadorDoc: '11.222.333/0001-44',
    descricao: 'Serviço atualizado com laudo',
    valor: 420,
    data: '2026-11-21',
    forma: 'Boleto',
    observacoes: 'Quitado integralmente.',
  });

  assert.equal(receiptNumber, '0001/2026');
  const updated = nextState.clientIssuedReceipts![0];
  assert.equal(updated.pagadorNome, 'Cliente Atualizado Ltda');
  assert.equal(updated.valor, 420);
  assert.equal(updated.forma, 'Boleto');
  assert.equal(updated.observacoes, 'Quitado integralmente.');
});
