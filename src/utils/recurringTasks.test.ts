import test from 'node:test';
import assert from 'node:assert/strict';
import { RecurringTask } from '../types/apex';
import {
  buildRecurringTaskAlerts,
  evaluateRecurringTaskStatus,
  getTaskCycleDueDate,
  getTaskCycleKey,
  toggleRecurringTaskCycleCompletion,
} from './recurringTasks';
import { createSeededState } from './finance';

test('getTaskCycleKey and getTaskCycleDueDate handle mensal, trimestral, anual, and semanal', () => {
  assert.equal(getTaskCycleKey({ frequencia: 'mensal' }, '2026-04-10'), '2026-04');
  assert.equal(getTaskCycleKey({ frequencia: 'trimestral' }, '2026-04-10'), '2026-Q2');
  assert.equal(getTaskCycleKey({ frequencia: 'anual' }, '2026-04-10'), '2026');

  assert.equal(
    getTaskCycleDueDate({ frequencia: 'mensal', diaVencimento: 31 }, '2026-02-10'),
    '2026-02-28',
  );
  assert.equal(
    getTaskCycleDueDate({ frequencia: 'trimestral', diaVencimento: 20 }, '2026-04-10'),
    '2026-06-20',
  );
  assert.equal(
    getTaskCycleDueDate({ frequencia: 'anual', diaVencimento: 15, mesAnual: 9 }, '2026-04-10'),
    '2026-09-15',
  );
  // 2026-04-10 is Friday (weekday 5)
  assert.equal(
    getTaskCycleDueDate({ frequencia: 'semanal', diaVencimento: 5, diaSemana: 5 }, '2026-04-08'),
    '2026-04-10',
  );
});

test('evaluateRecurringTaskStatus classifies vencido, vence_hoje, proximo, agendado, and concluido', () => {
  const baseTask: RecurringTask = {
    id: 'rt-1',
    cli: '__all__',
    titulo: 'Fechamento mensal de folha',
    categoria: 'folha',
    frequencia: 'mensal',
    diaVencimento: 25,
    antecedenciaDias: 5,
    ativo: true,
    concluidos: [],
    criadoEm: '2026-04-01',
  };

  const agendado = evaluateRecurringTaskStatus(baseTask, '2026-04-15');
  assert.equal(agendado.status, 'agendado');
  assert.equal(agendado.shouldNotify, false);

  const proximo = evaluateRecurringTaskStatus(baseTask, '2026-04-21');
  assert.equal(proximo.status, 'proximo');
  assert.equal(proximo.shouldNotify, true);

  const venceHoje = evaluateRecurringTaskStatus(baseTask, '2026-04-25');
  assert.equal(venceHoje.status, 'vence_hoje');
  assert.equal(venceHoje.shouldNotify, true);

  const vencido = evaluateRecurringTaskStatus(baseTask, '2026-04-28');
  assert.equal(vencido.status, 'vencido');
  assert.equal(vencido.shouldNotify, true);

  const completed = toggleRecurringTaskCycleCompletion(baseTask, vencido.cycleKey);
  const concluido = evaluateRecurringTaskStatus(completed, '2026-04-28');
  assert.equal(concluido.status, 'concluido');
  assert.equal(concluido.shouldNotify, false);
});

test('buildRecurringTaskAlerts filters active due/overdue tasks and resolves client labels', () => {
  const state = createSeededState();
  const tasks: RecurringTask[] = [
    {
      id: 'rt-alert',
      cli: state.c[0].id,
      titulo: 'Fechamento de folha',
      categoria: 'folha',
      frequencia: 'mensal',
      diaVencimento: 20,
      antecedenciaDias: 5,
      ativo: true,
      concluidos: [],
      criadoEm: '2026-04-01',
    },
    {
      id: 'rt-future',
      cli: '__all__',
      titulo: 'Obrigação futura',
      categoria: 'fiscal',
      frequencia: 'mensal',
      diaVencimento: 28,
      antecedenciaDias: 3,
      ativo: true,
      concluidos: [],
      criadoEm: '2026-04-01',
    },
  ];

  const alerts = buildRecurringTaskAlerts(tasks, state.c, '2026-04-18');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].task.id, 'rt-alert');
  assert.equal(alerts[0].clientName, state.c[0].nome);
});
