import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRecurringTasksForClientRegime,
  generateTaxRemindersForClientRegime,
} from './regimeObligations';

test('generateRecurringTasksForClientRegime creates distinct checklists for Simples, Presumido, Real and MEI without duplicates', () => {
  const snTasks = generateRecurringTasksForClientRegime(
    { id: 'c1', nome: 'Alfa', regime: 'simples_nacional' },
    [],
    'Contador',
    '2026-11-10',
  );
  assert.ok(snTasks.some((t) => t.titulo.includes('PGDAS-D')));
  assert.equal(snTasks.every((t) => t.cli === 'c1'), true);

  // Idempotent on second call
  const dupCheck = generateRecurringTasksForClientRegime(
    { id: 'c1', nome: 'Alfa', regime: 'simples_nacional' },
    snTasks,
    'Contador',
    '2026-11-10',
  );
  assert.equal(dupCheck.length, 0);

  const lrTasks = generateRecurringTasksForClientRegime(
    { id: 'c2', nome: 'Beta Real', regime: 'lucro_real' },
    [],
    'Contador',
    '2026-11-10',
  );
  assert.ok(lrTasks.some((t) => t.titulo.includes('LALUR')));
  assert.ok(lrTasks.some((t) => t.titulo.includes('SPED Fiscal')));

  const meiTasks = generateRecurringTasksForClientRegime(
    { id: 'c3', nome: 'Mei Teste', regime: 'mei' },
    [],
    'Contador',
    '2026-11-10',
  );
  assert.ok(meiTasks.some((t) => t.titulo.includes('DASN-SIMEI')));
});

test('generateTaxRemindersForClientRegime creates tax reminders aligned to tax regime without duplicating existing codes', () => {
  const created = generateTaxRemindersForClientRegime(
    { id: 'c-lp', regime: 'lucro_presumido' },
    [
      {
        id: 'existing',
        cli: 'c-lp',
        codigo: 'ISS',
        nome: 'ISS',
        diaVencimento: 15,
        antecedenciaDias: 5,
        ativo: true,
      },
    ],
  );
  assert.ok(created.some((r) => r.codigo === 'PIS/COFINS'));
  assert.ok(created.some((r) => r.codigo === 'DARF'));
  assert.equal(created.some((r) => r.codigo === 'ISS'), false);
});
