import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchEntityRecord,
  matchOptionStrictly,
  normalizeSpokenCurrency,
  normalizeSpokenDate,
  normalizeSpokenDocument,
  normalizeSpokenMonth,
  normalizeSpokenPhone,
  normalizeSpokenTime,
  validateAndApplyVoicePatches,
} from './voiceFormEngine';
import type { VoiceFormContext } from '../types/voiceForm';

const RECEIPT_CONTEXT: VoiceFormContext = {
  moduleId: 'recibo',
  moduleTitle: 'Recibos',
  operationLabel: 'Emitir novo recibo',
  purpose: 'Preencher os dados para emissão de recibo financeiro.',
  todayIso: '2026-12-03',
  fields: [
    { key: 'selectedClientId', label: 'Cliente cadastrado', type: 'entity_ref', entityGroup: 'clients' },
    { key: 'pagadorNome', label: 'Nome do pagador', type: 'text', required: true },
    { key: 'pagadorDoc', label: 'CPF / CNPJ', type: 'cpf_cnpj' },
    { key: 'descricao', label: 'Descrição do serviço', type: 'text', required: true },
    { key: 'valor', label: 'Valor (R$)', type: 'currency', required: true },
    { key: 'data', label: 'Data do recebimento', type: 'date' },
    {
      key: 'forma',
      label: 'Forma de pagamento',
      type: 'select',
      options: [
        { value: 'Pix', label: 'Pix', aliases: ['pix', 'chave pix'] },
        { value: 'Dinheiro', label: 'Dinheiro', aliases: ['especie', 'em dinheiro'] },
        { value: 'Boleto', label: 'Boleto' },
      ],
    },
    { key: 'observacoes', label: 'Observações', type: 'textarea', allowClear: true },
  ],
  currentValues: {
    selectedClientId: '',
    pagadorNome: '',
    pagadorDoc: '',
    descricao: '',
    valor: '',
    data: '2026-12-03',
    forma: 'Pix',
    observacoes: 'Nota anterior',
  },
  entities: {
    clients: [
      {
        id: 'cli-1',
        label: 'Padaria Central LTDA',
        doc: '98.765.432/0001-55',
        phone: '(11) 99999-8888',
        email: 'contato@padariacentral.com.br',
      },
      {
        id: 'cli-2',
        label: 'João da Silva Consultoria',
        doc: '123.456.789-00',
      },
    ],
  },
};

test('normalizeSpokenCurrency handles written pt-BR numbers and formatted BRL amounts', () => {
  assert.equal(normalizeSpokenCurrency('dois mil e quinhentos reais'), '2500.00');
  assert.equal(normalizeSpokenCurrency('três mil reais'), '3000.00');
  assert.equal(normalizeSpokenCurrency('R$ 1.250,75'), '1250.75');
  assert.equal(normalizeSpokenCurrency('500'), '500.00');
  assert.equal(normalizeSpokenCurrency('trezentos e cinquenta reais e cinquenta centavos'), '350.50');
});

test('normalizeSpokenDate resolves relative Portuguese dates and month names', () => {
  assert.equal(normalizeSpokenDate('hoje', '2026-12-03'), '2026-12-03');
  assert.equal(normalizeSpokenDate('amanhã', '2026-12-03'), '2026-12-04');
  assert.equal(normalizeSpokenDate('dia 15 de dezembro', '2026-12-03'), '2026-12-15');
  assert.equal(normalizeSpokenDate('10/01/2027', '2026-12-03'), '2027-01-10');
  assert.equal(normalizeSpokenMonth('dezembro 2026', '2026-12-03'), '2026-12');
  assert.equal(normalizeSpokenTime('14h30'), '14:30');
});

test('normalizeSpokenDocument and normalizeSpokenPhone format Brazilian CPF, CNPJ and phones', () => {
  assert.equal(normalizeSpokenDocument('12345678900'), '123.456.789-00');
  assert.equal(normalizeSpokenDocument('98765432000155'), '98.765.432/0001-55');
  assert.equal(normalizeSpokenPhone('11987654321'), '(11) 98765-4321');
});

test('matchOptionStrictly selects only valid predefined options and rejects invented values', () => {
  const options = RECEIPT_CONTEXT.fields.find((f) => f.key === 'forma')!.options!;
  assert.equal(matchOptionStrictly('PIX', options)?.value, 'Pix');
  assert.equal(matchOptionStrictly('em espécie', options)?.value, 'Dinheiro');
  assert.equal(matchOptionStrictly('Criptomoeda', options), null);
});

test('matchEntityRecord locates existing registered clients by CNPJ or name', () => {
  const clients = RECEIPT_CONTEXT.entities!.clients;
  assert.equal(matchEntityRecord('98765432000155', clients)?.id, 'cli-1');
  assert.equal(matchEntityRecord('Padaria Central', clients)?.id, 'cli-1');
  assert.equal(matchEntityRecord('Empresa Inexistente XYZ', clients), null);
});

test('validateAndApplyVoicePatches enforces schema scope, supports partial edits/append/clear, and tracks missing required fields', () => {
  // Initial full fill
  const step1 = validateAndApplyVoicePatches(RECEIPT_CONTEXT, [
    { key: 'pagadorNome', action: 'set', value: 'João da Silva' },
    { key: 'pagadorDoc', action: 'set', value: '12345678900' },
    { key: 'valor', action: 'set', value: 'dois mil e quinhentos reais' },
    { key: 'descricao', action: 'set', value: 'Serviços de consultoria contábil' },
    { key: 'data', action: 'set', value: 'hoje' },
    { key: 'forma', action: 'set', value: 'PIX' },
    // Out-of-scope field must be rejected!
    { key: 'campoDeOutroModulo', action: 'set', value: 'intruso' },
  ]);

  assert.equal(step1.nextValues.pagadorNome, 'João da Silva');
  assert.equal(step1.nextValues.pagadorDoc, '123.456.789-00');
  assert.equal(step1.nextValues.valor, '2500.00');
  assert.equal(step1.nextValues.descricao, 'Serviços de consultoria contábil');
  assert.equal(step1.nextValues.data, '2026-12-03');
  assert.equal(step1.nextValues.forma, 'Pix');
  assert.equal(step1.missingRequired.length, 0);
  assert.equal(step1.rejectedNotes.length, 1);

  // Follow-up edit command: change value, payment method, append description, clear observations
  const step2Context: VoiceFormContext = {
    ...RECEIPT_CONTEXT,
    currentValues: step1.nextValues,
  };
  const step2 = validateAndApplyVoicePatches(step2Context, [
    { key: 'valor', action: 'set', value: 'três mil reais' },
    { key: 'forma', action: 'set', value: 'dinheiro' },
    { key: 'descricao', action: 'append', value: 'referente ao mês de dezembro' },
    { key: 'observacoes', action: 'clear' },
  ]);

  assert.equal(step2.nextValues.pagadorNome, 'João da Silva'); // Preserved!
  assert.equal(step2.nextValues.pagadorDoc, '123.456.789-00'); // Preserved!
  assert.equal(step2.nextValues.valor, '3000.00');
  assert.equal(step2.nextValues.forma, 'Dinheiro');
  assert.equal(
    step2.nextValues.descricao,
    'Serviços de consultoria contábil referente ao mês de dezembro',
  );
  assert.equal(step2.nextValues.observacoes, '');
});

test('validateAndApplyVoicePatches reports missing required fields when input is incomplete', () => {
  const partial = validateAndApplyVoicePatches(RECEIPT_CONTEXT, [
    { key: 'pagadorNome', action: 'set', value: 'Maria Oliveira' },
    { key: 'forma', action: 'set', value: 'Bitcoin' }, // invalid select option
  ]);
  assert.equal(partial.nextValues.pagadorNome, 'Maria Oliveira');
  assert.equal(partial.nextValues.forma, 'Pix'); // unchanged!
  assert.equal(partial.rejectedNotes.length, 1);
  assert.deepEqual(
    partial.missingRequired.map((m) => m.key).sort(),
    ['descricao', 'valor'],
  );
});
