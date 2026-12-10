import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultBookRegistry,
  formatBookNumber,
  formatSequencePreview,
  getNextSequentialBookNumber,
  getNextSequentialBookNumberFormatted,
  parseBookNumber,
  registerIssuedBook,
  resolveBookTermsWithSequence,
  suggestNextBookExerciseRange,
  updateFirstBookAndResequence,
} from './accountingBookRegistry';
import { buildDefaultBalanceBookTerms } from './accounting';
import { createSeededState } from './finance';
import { normalizeAppState } from './storage';

test('formatBookNumber and parseBookNumber normalize sequential numbers cleanly', () => {
  assert.equal(formatBookNumber(1), '001');
  assert.equal(formatBookNumber(12), '012');
  assert.equal(formatBookNumber(1005), '1005');
  assert.equal(parseBookNumber('005'), 5);
  assert.equal(parseBookNumber('Livro 014'), 14);
  assert.equal(parseBookNumber('', 3), 3);
  assert.equal(parseBookNumber(0, 2), 2);
});

test('registerIssuedBook starts at 1st book and strictly increments subsequent books in sequence', () => {
  const initial = createDefaultBookRegistry(1);
  assert.equal(getNextSequentialBookNumber(initial), 1);
  assert.equal(getNextSequentialBookNumberFormatted(initial), '001');

  // Register 1st book (2025)
  const first = registerIssuedBook(initial, {
    tipo: 'diario',
    exercicioInicio: '2025-01-01',
    exercicioFim: '2025-12-31',
    totalFolhas: 12,
    origem: 'encerramento',
    textoAbertura: 'Contém o presente Livro Diário Geral nº 001...',
    textoEncerramento: 'Encerra-se o Livro Diário Geral nº 001...',
  });
  assert.equal(first.isNew, true);
  assert.equal(first.book.numero, 1);
  assert.equal(first.book.numeroFormatado, '001');
  assert.equal(getNextSequentialBookNumber(first.registry), 2);
  assert.equal(getNextSequentialBookNumberFormatted(first.registry), '002');

  // Re-issuing same type + exercise updates metadata in place without burning number 002
  const updatedSame = registerIssuedBook(first.registry, {
    tipo: 'diario',
    exercicioInicio: '2025-01-01',
    exercicioFim: '2025-12-31',
    totalFolhas: 18,
    origem: 'emissao_pdf',
  });
  assert.equal(updatedSame.isNew, false);
  assert.equal(updatedSame.book.numero, 1);
  assert.equal(updatedSame.book.totalFolhas, 18);
  assert.equal(getNextSequentialBookNumber(updatedSame.registry), 2);

  // Register 2nd book (2026) -> automatically becomes 002
  const second = registerIssuedBook(updatedSame.registry, {
    tipo: 'diario',
    exercicioInicio: '2026-01-01',
    exercicioFim: '2026-12-31',
    totalFolhas: 15,
    origem: 'encerramento',
    textoAbertura: 'Contém o presente Livro Diário Geral nº 002...',
    textoEncerramento: 'Encerra-se o Livro Diário Geral nº 002...',
  });
  assert.equal(second.isNew, true);
  assert.equal(second.book.numero, 2);
  assert.equal(second.book.numeroFormatado, '002');
  assert.equal(getNextSequentialBookNumber(second.registry), 3);

  // Suggested next exercise advances automatically to 2027
  const nextRange = suggestNextBookExerciseRange(second.registry, 2026);
  assert.deepEqual(nextRange, {
    exercicioInicio: '2027-01-01',
    exercicioFim: '2027-12-31',
  });
});

test('updateFirstBookAndResequence edits 1st book opening/closing terms and automatically re-sequences all subsequent books', () => {
  let reg = createDefaultBookRegistry(1);
  reg = registerIssuedBook(reg, {
    tipo: 'diario',
    exercicioInicio: '2024-01-01',
    exercicioFim: '2024-12-31',
    origem: 'encerramento',
    textoAbertura: 'Termo Abertura Livro nº 001 — 2024',
    textoEncerramento: 'Termo Encerramento Livro nº 001 — 2024',
  }).registry;
  reg = registerIssuedBook(reg, {
    tipo: 'diario',
    exercicioInicio: '2025-01-01',
    exercicioFim: '2025-12-31',
    origem: 'encerramento',
    textoAbertura: 'Termo Abertura Livro nº 002 — 2025',
    textoEncerramento: 'Termo Encerramento Livro nº 002 — 2025',
  }).registry;
  reg = registerIssuedBook(reg, {
    tipo: 'diario',
    exercicioInicio: '2026-01-01',
    exercicioFim: '2026-12-31',
    origem: 'encerramento',
    textoAbertura: 'Termo Abertura Livro nº 003 — 2026',
    textoEncerramento: 'Termo Encerramento Livro nº 003 — 2026',
  }).registry;

  // Edit 1st book to start at 5 (e.g. client migrated from previous accounting firm) + custom opening/closing terms
  const edited = updateFirstBookAndResequence(reg, {
    primeiroLivroNumero: 5,
    nire: '35299887766',
    textoAbertura: 'Abertura personalizada do Livro nº 001 migrado.',
    textoEncerramento: 'Encerramento personalizado do Livro nº 001 migrado.',
  });

  assert.equal(edited.primeiroLivroNumero, 5);
  assert.deepEqual(
    edited.livrosEmitidos.map((b) => b.numeroFormatado),
    ['005', '006', '007'],
  );
  assert.equal(getNextSequentialBookNumberFormatted(edited), '008');
  assert.ok(edited.livrosEmitidos[0].textoAbertura.includes('nº 005'));
  assert.ok(edited.livrosEmitidos[0].textoEncerramento.includes('nº 005'));
  assert.ok(edited.livrosEmitidos[1].textoAbertura.includes('nº 006'));
  assert.ok(edited.livrosEmitidos[2].textoEncerramento.includes('nº 007'));
  assert.equal(formatSequencePreview(5, 3), '005 → 006 → 007 → 008 (próximo)');
});

test('resolveBookTermsWithSequence syncs active BalanceBookTerms and normalizeAppState preserves registry', () => {
  const seeded = createSeededState();
  const client = seeded.c[0];
  const baseTerms = buildDefaultBalanceBookTerms(client, seeded.config.prest, undefined, {
    startDate: '2026-01-01',
    endDate: '2026-12-31',
  });

  const reg1 = registerIssuedBook(createDefaultBookRegistry(1), {
    tipo: 'diario',
    exercicioInicio: '2025-01-01',
    exercicioFim: '2025-12-31',
    origem: 'encerramento',
  }).registry;

  const synced = resolveBookTermsWithSequence(baseTerms, reg1, client);
  assert.equal(synced.livroNumero, '002');
  assert.ok(synced.textoAbertura.includes('nº 002'));
  assert.ok(synced.textoEncerramento.includes('nº 002'));

  const persisted = normalizeAppState({
    ...seeded,
    accountingBookRegistryByClient: { [client.id]: reg1 },
  });
  assert.equal(
    persisted.accountingBookRegistryByClient?.[client.id]?.livrosEmitidos.length,
    1,
  );
  assert.equal(
    persisted.accountingBookRegistryByClient?.[client.id]?.livrosEmitidos[0]?.numeroFormatado,
    '001',
  );
});
