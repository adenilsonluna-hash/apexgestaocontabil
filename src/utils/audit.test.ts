import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAuditStats,
  classifyAuditAction,
  filterAuditLogs,
  getAuditUserSummaries,
  toLocalIsoDate,
} from './audit';

const tsLocal = (year: number, month: number, day: number, hour = 14, min = 30) =>
  new Date(year, month - 1, day, hour, min, 0, 0).getTime();

test('toLocalIsoDate formats local date accurately even late at night', () => {
  const lateNight = tsLocal(2026, 11, 16, 23, 45);
  assert.equal(toLocalIsoDate(lateNight), '2026-11-16');
});

test('classifyAuditAction categorizes financial, contract, HR, document, client, and system actions', () => {
  assert.equal(classifyAuditAction('Registrou baixa parcial de R$ 500,00 em Receber'), 'financeiro');
  assert.equal(classifyAuditAction('Estornou pagamento do título #42'), 'financeiro');
  assert.equal(classifyAuditAction('Lançou entrada na escrituração de Empresa A'), 'financeiro');
  assert.equal(classifyAuditAction('Criou contrato mensal Plano Start'), 'contratos');
  assert.equal(classifyAuditAction('Aprovou pedido de admissão de Ana Paula'), 'rh');
  assert.equal(classifyAuditAction('Solicitou documento Balancete para Empresa A'), 'documentos');
  assert.equal(classifyAuditAction('Aprovou acesso ao portal para João'), 'clientes');
  assert.equal(classifyAuditAction('Atualizou configurações do prestador'), 'sistema');
});

test('filterAuditLogs filters by user, date range, category, and search query sorted newest first', () => {
  const logs = [
    {
      id: 'a1',
      q: 'Maria Silva',
      a: 'Cadastrou lançamento a receber de R$ 1.200,00',
      t: tsLocal(2026, 11, 10, 10, 0),
    },
    {
      id: 'a2',
      q: 'João Auditor',
      a: 'Estornou baixa da parcela 11/2026',
      t: tsLocal(2026, 11, 15, 18, 20),
    },
    {
      id: 'a3',
      q: 'Maria Silva',
      a: 'Cadastrou cliente Alfa Ltda',
      t: tsLocal(2026, 11, 16, 9, 15),
    },
    {
      id: 'a4',
      q: 'João Auditor',
      a: 'Criou contrato anual Plano Pro',
      t: tsLocal(2026, 11, 16, 11, 0),
    },
  ];

  // Filter by user
  const byMaria = filterAuditLogs(logs, { user: 'Maria Silva' });
  assert.equal(byMaria.length, 2);
  assert.equal(byMaria[0].id, 'a3');
  assert.equal(byMaria[1].id, 'a1');

  // Filter by date range
  const nov16Only = filterAuditLogs(logs, { fromDate: '2026-11-16', toDate: '2026-11-16' });
  assert.equal(nov16Only.length, 2);
  assert.equal(nov16Only[0].id, 'a4');

  // Filter by financial category + contracts
  const financialAndContracts = filterAuditLogs(logs, { category: 'financeiro_contratos' });
  assert.equal(financialAndContracts.length, 3);
  assert.ok(financialAndContracts.every((item) => item.id !== 'a3'));

  // Filter by pure financial category + user
  const joaoFinancial = filterAuditLogs(logs, {
    user: 'João Auditor',
    category: 'financeiro',
  });
  assert.equal(joaoFinancial.length, 1);
  assert.equal(joaoFinancial[0].id, 'a2');

  // Text search
  const searchEstorno = filterAuditLogs(logs, { search: 'estornou' });
  assert.equal(searchEstorno.length, 1);
  assert.equal(searchEstorno[0].id, 'a2');
});

test('getAuditUserSummaries and buildAuditStats compute actor counts and metrics cleanly', () => {
  const logs = [
    {
      id: '1',
      q: 'Ana',
      a: 'Registrou baixa integral',
      t: tsLocal(2026, 11, 15, 10, 0),
    },
    {
      id: '2',
      q: 'Ana',
      a: 'Cadastrou novo membro',
      t: tsLocal(2026, 11, 16, 8, 0),
    },
    {
      id: '3',
      q: 'Carlos',
      a: 'Editou valor do contrato',
      t: tsLocal(2026, 11, 16, 12, 0),
    },
  ];

  const users = getAuditUserSummaries(logs);
  assert.equal(users.length, 2);
  assert.equal(users[0].nome, 'Ana');
  assert.equal(users[0].count, 2);
  assert.equal(users[0].financialCount, 1);
  assert.equal(users[1].nome, 'Carlos');
  assert.equal(users[1].financialCount, 1);

  const filtered = filterAuditLogs(logs, {});
  const stats = buildAuditStats(filtered);
  assert.equal(stats.total, 3);
  assert.equal(stats.financialCount, 1);
  assert.equal(stats.contractsCount, 1);
  assert.equal(stats.uniqueUsersCount, 2);
  assert.equal(stats.latestTimestamp, logs[2].t);
});
