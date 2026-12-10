import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAccountantRecord,
  createDefaultAccountantSeed,
  formatAccountantCredential,
  resolveDocumentAccountant,
  setDefaultAccountantInList,
  upsertAccountantList,
} from './accountants';
import { DEFAULT_PROVIDER, createSeededState } from './finance';

test('resolveDocumentAccountant picks preferred active accountant or default fallback', () => {
  const state = createSeededState();
  const seed = createDefaultAccountantSeed(DEFAULT_PROVIDER);
  const second = buildAccountantRecord({
    nome: 'Carla Mendes',
    crc: 'CRC/AC 009988/O-1',
    cpf: '111.222.333-44',
    cargo: 'Sócia Contadora',
    padrao: false,
  });
  const accountants = upsertAccountantList([seed], second);

  const chosen = resolveDocumentAccountant({ accountants, config: state.config }, second.id);
  assert.equal(chosen.nome, 'Carla Mendes');
  assert.equal(chosen.crc, 'CRC/AC 009988/O-1');

  const fallbackDefault = resolveDocumentAccountant({ accountants, config: state.config });
  assert.equal(fallbackDefault.nome, seed.nome);
  assert.equal(fallbackDefault.crc, seed.crc);
});

test('setDefaultAccountantInList guarantees single active default', () => {
  const a1 = buildAccountantRecord({
    nome: 'Contador 1',
    crc: 'CRC/AC 001',
    cpf: '000.000.000-01',
    padrao: true,
  });
  const a2 = buildAccountantRecord({
    nome: 'Contador 2',
    crc: 'CRC/AC 002',
    cpf: '000.000.000-02',
    padrao: false,
    ativo: false,
  });

  const next = setDefaultAccountantInList([a1, a2], a2.id);
  assert.equal(next[0].padrao, false);
  assert.equal(next[1].padrao, true);
  assert.equal(next[1].ativo, true);
  assert.ok(formatAccountantCredential(next[1]).includes('CRC/AC 002'));
});
