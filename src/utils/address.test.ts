import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatCep,
  formatCityUf,
  formatStructuredAddress,
  hasStructuredAddressData,
  parseLegacyAddress,
  resolveAddressForEdit,
} from './address.ts';

test('formatCep formats up to 8 digits with hyphen', () => {
  assert.equal(formatCep('69980000'), '69980-000');
  assert.equal(formatCep('69.980-000abc'), '69980-000');
  assert.equal(formatCep('6998'), '6998');
});

test('formatStructuredAddress builds complete Brazilian address cleanly', () => {
  const formatted = formatStructuredAddress({
    cep: '69980000',
    logradouro: 'Rua Espírito Santo',
    numero: '761',
    complemento: 'Sala 02',
    bairro: 'Cruzeirão',
    cidade: 'Cruzeiro do Sul',
    uf: 'ac',
  });
  assert.equal(
    formatted,
    'Rua Espírito Santo, nº 761, Sala 02, Bairro Cruzeirão, CEP 69980-000, Cruzeiro do Sul/AC',
  );
  assert.equal(
    formatCityUf({ cidade: 'Cruzeiro do Sul', uf: 'ac' }),
    'Cruzeiro do Sul/AC',
  );
});

test('parseLegacyAddress extracts structured parts from legacy single-string addresses', () => {
  const parsed = parseLegacyAddress(
    'Av. 25 de Agosto, nº 3224, Centro, CEP 69980-000, Cruzeiro do Sul/AC',
  );
  assert.equal(parsed.logradouro, 'Av. 25 de Agosto');
  assert.equal(parsed.numero, '3224');
  assert.equal(parsed.bairro, 'Centro');
  assert.equal(parsed.cep, '69980-000');
  assert.equal(parsed.cidade, 'Cruzeiro do Sul');
  assert.equal(parsed.uf, 'AC');
});

test('resolveAddressForEdit prefers existing structured address and falls back to legacy', () => {
  const structured = {
    cep: '01001-000',
    logradouro: 'Praça da Sé',
    numero: '100',
    complemento: '',
    bairro: 'Sé',
    cidade: 'São Paulo',
    uf: 'SP',
  };
  const resolvedStructured = resolveAddressForEdit(structured, 'Outro endereço');
  assert.equal(resolvedStructured.logradouro, 'Praça da Sé');
  assert.equal(resolvedStructured.uf, 'SP');

  const resolvedLegacy = resolveAddressForEdit(
    undefined,
    'Rua Espírito Santo, nº 761, Bairro Cruzeirão, Cruzeiro do Sul/AC',
  );
  assert.equal(resolvedLegacy.logradouro, 'Rua Espírito Santo');
  assert.equal(resolvedLegacy.numero, '761');
  assert.equal(resolvedLegacy.bairro, 'Cruzeirão');
  assert.equal(resolvedLegacy.cidade, 'Cruzeiro do Sul');
  assert.equal(resolvedLegacy.uf, 'AC');
  assert.equal(hasStructuredAddressData(resolvedLegacy), true);
  assert.equal(hasStructuredAddressData(undefined), false);
});
