import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDocumentKind,
  detectPhoneKind,
  formatBrPhone,
  formatCnae,
  formatCnpj,
  formatCpf,
  formatDocumentByType,
  getCpfFiscalRegion,
  getDocumentInputConfig,
  getPhoneInputConfig,
  inferTaxRegimeFromRfb,
  isValidBrPhone,
  validateCnpj,
  validateCpf,
  validateDocumentByType,
} from './brDocuments';

test('formatCpf and validateCpf handle valid, invalid, and repeated digits', () => {
  assert.equal(formatCpf('52998224725'), '529.982.247-25');
  assert.equal(formatCpf('529982'), '529.982');
  assert.equal(validateCpf('529.982.247-25'), true);
  assert.equal(validateCpf('529.982.247-26'), false);
  assert.equal(validateCpf('111.111.111-11'), false);
  assert.equal(validateCpf('12345'), false);
});

test('formatCnpj and validateCnpj handle Banco do Brasil and invalid CNPJs', () => {
  assert.equal(formatCnpj('00000000000191'), '00.000.000/0001-91');
  assert.equal(validateCnpj('00.000.000/0001-91'), true);
  assert.equal(validateCnpj('11.222.333/0001-81'), true);
  assert.equal(validateCnpj('00.000.000/0001-92'), false);
  assert.equal(validateCnpj('00.000.000/0000-00'), false);
});

test('formatDocumentByType strictly configures formatting for CNPJ, CPF, and Outro', () => {
  assert.equal(formatDocumentByType('00000000000191999', 'cnpj'), '00.000.000/0001-91');
  assert.equal(formatDocumentByType('52998224725999', 'cpf'), '529.982.247-25');
  assert.equal(formatDocumentByType('CRC/AC 002341/O-1', 'outro'), 'CRC/AC 002341/O-1');
  assert.equal(detectDocumentKind('529.982.247-25'), 'cpf');
  assert.equal(detectDocumentKind('00.000.000/0001-91'), 'cnpj');
});

test('validateDocumentByType reports empty, incomplete, valid, and invalid states', () => {
  assert.equal(validateDocumentByType('', 'cnpj').status, 'empty');
  assert.equal(validateDocumentByType('00.000', 'cnpj').status, 'incomplete');
  assert.equal(validateDocumentByType('00.000.000/0001-91', 'cnpj').status, 'valid');
  assert.equal(validateDocumentByType('00.000.000/0001-99', 'cnpj').status, 'invalid');
  assert.equal(validateDocumentByType('529.982.247-25', 'cpf').status, 'valid');
  assert.equal(validateDocumentByType('111.111.111-11', 'cpf').status, 'invalid');
});

test('getCpfFiscalRegion returns correct Receita Federal region from 9th digit', () => {
  const region = getCpfFiscalRegion('529.982.247-25');
  assert.ok(region);
  assert.equal(region.code, 7);
  assert.equal(region.states, 'ES, RJ');
  assert.equal(getCpfFiscalRegion('111.111.111-11'), null);
});

test('formatBrPhone configures masks for Celular (11 digits) and Fixo (10 digits)', () => {
  assert.equal(formatBrPhone('68999570092', 'celular'), '(68) 99957-0092');
  assert.equal(formatBrPhone('6833224455', 'fixo'), '(68) 3322-4455');
  assert.equal(formatBrPhone('683322445599', 'fixo'), '(68) 3322-4455');
  assert.equal(formatBrPhone('5568999570092', 'celular'), '(68) 99957-0092');
  assert.equal(detectPhoneKind('(68) 3322-4455'), 'fixo');
  assert.equal(detectPhoneKind('(68) 99957-0092'), 'celular');
  assert.equal(isValidBrPhone('(68) 99957-0092', 'celular'), true);
  assert.equal(isValidBrPhone('(68) 3322-4455', 'celular'), false);
  assert.equal(isValidBrPhone('(68) 3322-4455', 'fixo'), true);
});

test('formatCnae and inferTaxRegimeFromRfb normalize RFB metadata', () => {
  assert.equal(formatCnae(6201501), '6201-5/01');
  assert.equal(formatCnae('6920601'), '6920-6/01');
  assert.equal(inferTaxRegimeFromRfb({ opcaoMei: true }), 'mei');
  assert.equal(inferTaxRegimeFromRfb({ opcaoSimples: true }), 'simples_nacional');
  assert.equal(
    inferTaxRegimeFromRfb({ naturezaJuridica: 'Sociedade Anônima Aberta' }),
    'lucro_real',
  );
  assert.equal(
    inferTaxRegimeFromRfb({ porte: 'DEMAIS', naturezaJuridica: 'Sociedade Empresária Limitada' }),
    'lucro_presumido',
  );
});

test('input config helpers return appropriate masks and maxLengths', () => {
  assert.equal(getDocumentInputConfig('cpf').maxLength, 14);
  assert.equal(getDocumentInputConfig('cnpj').maxLength, 18);
  assert.equal(getPhoneInputConfig('celular').maxLength, 15);
  assert.equal(getPhoneInputConfig('fixo').maxLength, 14);
});
