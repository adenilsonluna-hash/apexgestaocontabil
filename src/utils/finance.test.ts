import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEntrySettlement,
  buildCashFlowSeries,
  buildClientPortalSnapshot,
  buildDashboardMonthHighlights,
  buildForecastCashFlowSeries,
  buildReportData,
  calcMonthDelta,
  clampPayableAlertDays,
  clampReceivableAlertDays,
  createSeededState,
  DEFAULT_PAYABLE_ALERT_DAYS,
  generateContractInstallments,
  getClientInfo,
  getContractExpirationInfo,
  getDueSoonSummary,
  getEntryPaidAmount,
  getEntryRemainingAmount,
  getEntryStatus,
  getExpiringContractsSummary,
  getPayableDueSoonInfo,
  getReceivableDueSoonInfo,
  getValidityInfo,
  removeEntrySettlement,
  sumValues,
} from './finance';
import { dueDate, nextMonths, numberToPortugueseWords } from './format';
import { buildBackupJson, normalizeAppState, parseBackupJson } from './storage';

test('dueDate clamps month-end days safely (Jan 31 -> Feb 28/29)', () => {
  assert.equal(dueDate(2025, 0, 31), '2025-01-31');
  assert.equal(dueDate(2025, 1, 31), '2025-02-28');
  assert.equal(dueDate(2024, 1, 31), '2024-02-29'); // leap year
  assert.equal(dueDate(2025, 12, 15), '2026-01-15');
});

test('sumValues rounds currency totals accurately without floating point drift', () => {
  assert.equal(sumValues([{ valor: 0.1 }, { valor: 0.2 }, { valor: 100.55 }]), 100.85);
});

test('getEntryStatus classifies paid, overdue, and open entries', () => {
  const today = '2026-05-15';
  assert.equal(
    getEntryStatus({ id: '1', tipo: 'r', desc: 'A', valor: 100, venc: '2026-05-01', pago: '2026-05-01' }, today),
    'pago',
  );
  assert.equal(
    getEntryStatus({ id: '2', tipo: 'r', desc: 'B', valor: 100, venc: '2026-05-10', pago: null }, today),
    'vencido',
  );
  assert.equal(
    getEntryStatus({ id: '3', tipo: 'r', desc: 'C', valor: 100, venc: '2026-05-20', pago: null }, today),
    'aberto',
  );
});

test('applyEntrySettlement and removeEntrySettlement handle partial and full payments', () => {
  const entry = {
    id: 'p-1',
    tipo: 'r' as const,
    desc: 'Honorários',
    valor: 1500,
    venc: '2026-05-20',
    pago: null,
  };

  const afterFirst = applyEntrySettlement(entry, {
    id: 'b1',
    data: '2026-05-10',
    valor: 600,
    forma: 'Pix',
    rnum: '0002/2026',
  });
  assert.equal(afterFirst.pago, null);
  assert.equal(getEntryPaidAmount(afterFirst), 600);
  assert.equal(getEntryRemainingAmount(afterFirst), 900);
  assert.equal(getEntryStatus(afterFirst, '2026-05-15'), 'parcial');

  const afterSecond = applyEntrySettlement(afterFirst, {
    id: 'b2',
    data: '2026-05-18',
    valor: 900,
    forma: 'Boleto',
    rnum: '0003/2026',
  });
  assert.equal(afterSecond.pago, '2026-05-18');
  assert.equal(getEntryPaidAmount(afterSecond), 1500);
  assert.equal(getEntryRemainingAmount(afterSecond), 0);
  assert.equal(getEntryStatus(afterSecond, '2026-05-25'), 'pago');

  const afterUndoSecond = removeEntrySettlement(afterSecond, 'b2');
  assert.equal(afterUndoSecond.pago, null);
  assert.equal(getEntryPaidAmount(afterUndoSecond), 600);
  assert.equal(getEntryRemainingAmount(afterUndoSecond), 900);
  assert.equal(getEntryStatus(afterUndoSecond, '2026-05-25'), 'parcial');

  const afterUndoFirst = removeEntrySettlement(afterUndoSecond, 'b1');
  assert.equal(afterUndoFirst.pago, null);
  assert.equal(getEntryPaidAmount(afterUndoFirst), 0);
  assert.equal(getEntryRemainingAmount(afterUndoFirst), 1500);
  assert.equal(getEntryStatus(afterUndoFirst, '2026-05-25'), 'vencido');
});

test('getClientInfo computes open amount, overdue amount, and punctuality including partials', () => {
  const state = createSeededState();
  const client = state.c[0];
  const entries = [
    { id: 'e1', tipo: 'r' as const, desc: 'P1', valor: 500, venc: '2026-04-10', pago: '2026-04-10', cli: client.id },
    applyEntrySettlement(
      { id: 'e2', tipo: 'r' as const, desc: 'P2', valor: 500, venc: '2026-05-01', pago: null, cli: client.id },
      { id: 'b1', data: '2026-05-05', valor: 200, forma: 'Pix' },
    ),
    { id: 'e3', tipo: 'r' as const, desc: 'P3', valor: 300, venc: '2026-05-25', pago: null, cli: client.id },
  ];
  const info = getClientInfo(client, entries, '2026-05-15');
  assert.equal(info.sit, 'atraso');
  assert.equal(info.aberto, 600);
  assert.equal(info.atraso, 300);
  assert.equal(info.maxOverdueDays, 14);
  assert.equal(info.nextDueDate, '2026-05-25');
  assert.equal(info.lastPaidDate, '2026-05-05');
  assert.equal(info.punctuality, 100);
});

test('generateContractInstallments creates monthly receivables across year boundary', () => {
  const contract = { id: 'm1', cli: 'c1', pl: 'p1', desc: 'Mensalidade', valor: 650, dia: 10 };
  const list = generateContractInstallments(contract, 2025, 10, 4); // Nov 2025 -> Feb 2026
  assert.equal(list.length, 4);
  assert.equal(list[0].venc, '2025-11-10');
  assert.equal(list[1].venc, '2025-12-10');
  assert.equal(list[2].venc, '2026-01-10');
  assert.equal(list[3].venc, '2026-02-10');
});

test('getValidityInfo detects expired and soon-to-expire documents', () => {
  const cert = { id: 'cert', nome: 'Certidões', cat: 'doc' as const, multi: true, rl: 'Validade', rt: 'date' as const };
  assert.deepEqual(getValidityInfo(cert, '2026-05-01', '2026-05-15'), { tone: 'v', label: 'Vencido' });
  assert.deepEqual(getValidityInfo(cert, '2026-05-25', '2026-05-15'), { tone: 'a', label: 'Vence em 10 dia(s)' });
  assert.deepEqual(getValidityInfo(cert, '2026-08-01', '2026-05-15'), { tone: 'p', label: 'Válido até 01/08/2026' });
});

test('numberToPortugueseWords formats BRL values accurately', () => {
  assert.equal(numberToPortugueseWords(1500), 'mil e quinhentos reais');
  assert.equal(numberToPortugueseWords(1.01), 'um real e um centavo');
  assert.equal(numberToPortugueseWords(299.5), 'duzentos e noventa e nove reais e cinquenta centavos');
});

test('buildClientPortalSnapshot respects portal permissions', () => {
  const state = createSeededState();
  const snapRestricted = buildClientPortalSnapshot(
    state.c[0],
    { parc: false, rec: false, doc: false, gui: false, up: false, rh: false },
    state,
    '2026-05-15',
  );
  assert.equal(snapRestricted.installments.length, 0);
  assert.equal(snapRestricted.documents.length, 0);
});

test('buildReportData aggregates monthly totals cleanly across partial settlements', () => {
  const partialEntry = applyEntrySettlement(
    applyEntrySettlement(
      { id: '1', tipo: 'r' as const, desc: 'R1', valor: 1000, venc: '2026-04-10', pago: null, cli: 'c1' },
      { id: 'b1', data: '2026-04-12', valor: 350, forma: 'Pix' },
    ),
    { id: 'b2', data: '2026-05-05', valor: 650, forma: 'Boleto' },
  );
  const entries = [
    partialEntry,
    { id: '2', tipo: 'p' as const, desc: 'P1', valor: 400, venc: '2026-05-12', pago: '2026-05-12', forn: 'F1', forma: 'Pix' },
  ];
  const rep = buildReportData(entries, [], '3', '', '', {}, '2026-05-15');
  assert.equal(rep.rows.length, 3);
  const apr = rep.rows.find((r) => r.month === '2026-04');
  const may = rep.rows.find((r) => r.month === '2026-05');
  assert.equal(apr?.recebido, 350);
  assert.equal(may?.recebido, 650);
  assert.equal(may?.pago, 400);

  const repPix = buildReportData(entries, [], '3', '', '', { forma: 'Pix' }, '2026-05-15');
  assert.equal(repPix.rows.find((r) => r.month === '2026-04')?.recebido, 350);
  assert.equal(repPix.rows.find((r) => r.month === '2026-05')?.recebido, 0);
  assert.equal(repPix.rows.find((r) => r.month === '2026-05')?.pago, 400);

  const repNov = buildReportData(entries, [], '6', '', '', {}, '2026-11-15');
  assert.equal(repNov.hi, '2026-11-30');
});

test('normalizeAppState preserves legacy caixafacil1 JSON backup structure', () => {
  const legacy = normalizeAppState({
    c: [{ id: 'c1', nome: 'Cliente Legado' }],
    l: [{ id: 'l1', tipo: 'r', desc: 'Hon', valor: 500, venc: '2026-05-10', pago: null, cli: 'c1' }],
    m: [],
  });
  assert.equal(legacy.c.length, 1);
  assert.equal(legacy.c[0].nome, 'Cliente Legado');
  assert.ok(legacy.tp.length >= 14);
  assert.ok(legacy.config.prest.nome.includes('APEX'));
});

test('getDueSoonSummary returns open and partial entries due within 0..3 days and excludes overdue, paid, and +4 days', () => {
  const refToday = '2026-11-15';
  const entries = [
    // Overdue (-1 day) -> excluded
    { id: 'overdue', tipo: 'r' as const, desc: 'Vencida ontem', valor: 300, venc: '2026-11-14', pago: null, cli: 'c1' },
    // Due today (0 days) -> included
    { id: 'today-p', tipo: 'p' as const, desc: 'Energia', valor: 450, venc: '2026-11-15', pago: null, forn: 'Energisa' },
    // Due in 2 days, partial settlement -> included with remaining amount
    applyEntrySettlement(
      { id: 'partial-r', tipo: 'r' as const, desc: 'Honorários', valor: 1000, venc: '2026-11-17', pago: null, cli: 'c1' },
      { id: 'b1', data: '2026-11-10', valor: 400, forma: 'Pix' },
    ),
    // Due in 3 days (boundary) -> included
    { id: 'day3-r', tipo: 'r' as const, desc: 'Consultoria', valor: 800, venc: '2026-11-18', pago: null, cli: 'c2' },
    // Due in 2 days, fully paid -> excluded
    { id: 'paid-p', tipo: 'p' as const, desc: 'Internet', valor: 200, venc: '2026-11-17', pago: '2026-11-12', forn: 'Vivo' },
    // Due in 4 days -> excluded
    { id: 'day4-p', tipo: 'p' as const, desc: 'Aluguel', valor: 2200, venc: '2026-11-19', pago: null, forn: 'Imobiliária' },
  ];

  const summary = getDueSoonSummary(entries, refToday, 3);
  assert.deepEqual(
    summary.items.map((item) => item.entry.id),
    ['today-p', 'partial-r', 'day3-r'],
  );
  assert.equal(summary.items[0].daysRemaining, 0);
  assert.equal(summary.items[1].remainingAmount, 600);
  assert.equal(summary.items[2].daysRemaining, 3);
  assert.equal(summary.receivableCount, 2);
  assert.equal(summary.payableCount, 1);
  assert.equal(summary.receivableTotal, 1400);
  assert.equal(summary.payableTotal, 450);
  assert.equal(summary.totalAmount, 1850);
});

test('buildCashFlowSeries aggregates previsto and realizado cash flow across months including partials', () => {
  const partialReceivable = applyEntrySettlement(
    applyEntrySettlement(
      { id: 'r1', tipo: 'r' as const, desc: 'Honorários', valor: 1000, venc: '2026-10-15', pago: null, cli: 'c1' },
      { id: 'b1', data: '2026-10-20', valor: 400, forma: 'Pix' },
    ),
    { id: 'b2', data: '2026-11-05', valor: 600, forma: 'Boleto' },
  );
  const entries = [
    partialReceivable,
    { id: 'p1', tipo: 'p' as const, desc: 'Aluguel', valor: 750, venc: '2026-11-10', pago: '2026-11-10', forn: 'Imob' },
    { id: 'r2', tipo: 'r' as const, desc: 'Mensalidade aberta', valor: 500, venc: '2026-11-25', pago: null, cli: 'c1' },
  ];
  const months = ['2026-09', '2026-10', '2026-11'];

  const previsto = buildCashFlowSeries(entries, months, 'previsto');
  assert.deepEqual(
    previsto.map((p) => ({ month: p.month, receitas: p.receitas, despesas: p.despesas, saldo: p.saldo })),
    [
      { month: '2026-09', receitas: 0, despesas: 0, saldo: 0 },
      { month: '2026-10', receitas: 1000, despesas: 0, saldo: 1000 },
      { month: '2026-11', receitas: 500, despesas: 750, saldo: -250 },
    ],
  );

  const realizado = buildCashFlowSeries(entries, months, 'realizado');
  assert.deepEqual(
    realizado.map((p) => ({ month: p.month, receitas: p.receitas, despesas: p.despesas, saldo: p.saldo })),
    [
      { month: '2026-09', receitas: 0, despesas: 0, saldo: 0 },
      { month: '2026-10', receitas: 400, despesas: 0, saldo: 400 },
      { month: '2026-11', receitas: 600, despesas: 750, saldo: -150 },
    ],
  );
});

test('getContractExpirationInfo and getExpiringContractsSummary detect expired and near-expiring contracts', () => {
  const refToday = '2026-11-15';
  const contracts = [
    // Explicit expiration in 10 days -> expiringSoon
    { id: 'm1', cli: 'c1', pl: 'p1', desc: 'Start', valor: 650, dia: 10, fim: '2026-11-25' },
    // Inferred from last parcel (in 25 days) -> expiringSoon
    { id: 'm2', cli: 'c2', pl: 'p1', desc: 'Essencial', valor: 299, dia: 10 },
    // Explicit expiration 3 days ago -> expired
    { id: 'm3', cli: 'c3', pl: 'p2', desc: 'Crescimento', valor: 1200, dia: 12, fim: '2026-11-12' },
    // Explicit expiration 45 days ahead -> outside 30-day window
    { id: 'm4', cli: 'c4', pl: 'p2', desc: 'Performance', valor: 2000, dia: 30, fim: '2026-12-30' },
  ];
  const entries = [
    { id: 'e1', tipo: 'r' as const, desc: 'P1', valor: 650, venc: '2026-12-10', pago: null, cli: 'c1', mid: 'm1' },
    { id: 'e2', tipo: 'r' as const, desc: 'P2', valor: 299, venc: '2026-12-10', pago: null, cli: 'c2', mid: 'm2' },
    { id: 'e3', tipo: 'r' as const, desc: 'P3', valor: 1200, venc: '2026-11-12', pago: '2026-11-12', cli: 'c3', mid: 'm3' },
    { id: 'e4', tipo: 'r' as const, desc: 'P4', valor: 2000, venc: '2026-12-30', pago: null, cli: 'c4', mid: 'm4' },
  ];

  const m1Info = getContractExpirationInfo(contracts[0], [entries[0]], refToday);
  assert.equal(m1Info.expirationDate, '2026-11-25');
  assert.equal(m1Info.daysRemaining, 10);
  assert.equal(m1Info.source, 'vigencia');

  const m2Info = getContractExpirationInfo(contracts[1], [entries[1]], refToday);
  assert.equal(m2Info.expirationDate, '2026-12-10');
  assert.equal(m2Info.daysRemaining, 25);
  assert.equal(m2Info.source, 'ultima_parcela');

  const summary30 = getExpiringContractsSummary(contracts, entries, refToday, 30);
  assert.deepEqual(
    summary30.items.map((i) => i.contract.id),
    ['m3', 'm1', 'm2'],
  );
  assert.equal(summary30.expiredCount, 1);
  assert.equal(summary30.expiringSoonCount, 2);
  assert.equal(summary30.totalMonthlyValue, 2149);

  const summary15 = getExpiringContractsSummary(contracts, entries, refToday, 15);
  assert.deepEqual(
    summary15.items.map((i) => i.contract.id),
    ['m3', 'm1'],
  );
});

test('buildDashboardMonthHighlights computes current vs previous month Entradas, Saídas, Saldo and MoM % delta', () => {
  const entries = [
    // Previous month (2026-10): Entradas = 4000, Saídas = 2500 -> Saldo = +1500
    { id: '1', tipo: 'r' as const, desc: 'R Out', valor: 4000, venc: '2026-10-10', pago: '2026-10-12' },
    { id: '2', tipo: 'p' as const, desc: 'P Out', valor: 2500, venc: '2026-10-15', pago: '2026-10-15' },
    // Current month (2026-11): Entradas realized = 5000 (previsto 6000), Saídas realized = 2000 (previsto 3000) -> Saldo = +3000
    { id: '3', tipo: 'r' as const, desc: 'R Nov 1', valor: 5000, venc: '2026-11-05', pago: '2026-11-06' },
    { id: '4', tipo: 'r' as const, desc: 'R Nov Aberto', valor: 1000, venc: '2026-11-28', pago: null },
    { id: '5', tipo: 'p' as const, desc: 'P Nov 1', valor: 2000, venc: '2026-11-08', pago: '2026-11-08' },
    { id: '6', tipo: 'p' as const, desc: 'P Nov Aberto', valor: 1000, venc: '2026-11-29', pago: null },
  ];

  const h = buildDashboardMonthHighlights(entries, '2026-11-18');
  assert.equal(h.currentMonth, '2026-11');
  assert.equal(h.previousMonth, '2026-10');
  assert.equal(h.entradasAtual, 5000);
  assert.equal(h.entradasAnterior, 4000);
  assert.equal(h.entradasPrevistoAtual, 6000);
  assert.equal(h.entradasDelta.pct, 25);
  assert.equal(h.entradasDelta.direction, 'up');

  assert.equal(h.saidasAtual, 2000);
  assert.equal(h.saidasAnterior, 2500);
  assert.equal(h.saidasPrevistoAtual, 3000);
  assert.equal(h.saidasDelta.pct, -20);
  assert.equal(h.saidasDelta.direction, 'down');

  assert.equal(h.saldoAtual, 3000);
  assert.equal(h.saldoAnterior, 1500);
  assert.equal(h.saldoDelta.pct, 100);
  assert.equal(h.saldoDelta.direction, 'up');

  // January rolls back cleanly to December of prior year
  const jan = buildDashboardMonthHighlights([], '2026-01-10');
  assert.equal(jan.previousMonth, '2025-12');
  assert.equal(jan.entradasDelta.pct, 0);

  // Zero previous base edge cases
  const noBase = calcMonthDelta(500, 0);
  assert.equal(noBase.hasBase, false);
  assert.equal(noBase.direction, 'up');
});

test('buildBackupJson and parseBackupJson preserve full state and validate structure', () => {
  const seeded = createSeededState();
  seeded.hrPayrolls = [
    {
      id: 'fp-1',
      cli: seeded.c[0].id,
      competencia: '2026-11',
      titulo: 'Folha Mensal Regular',
      valorTotal: 4500,
      colaboradoresCount: 3,
      nome: 'folha-nov-2026.pdf',
      aid: 'aid-fp-1',
      url: 'blob:fp-1',
      tam: 12000,
      enviadoPor: 'escritorio',
      data: '2026-11-18',
      vis: true,
    },
  ];

  const json = buildBackupJson(seeded);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.summary.clients, seeded.c.length);
    assert.equal(parsed.summary.payrolls, 1);
    assert.equal(parsed.state.hrPayrolls?.[0].titulo, 'Folha Mensal Regular');
  }

  const invalid = parseBackupJson('{"foo":"bar"}');
  assert.equal(invalid.ok, false);

  const malformed = parseBackupJson('not json');
  assert.equal(malformed.ok, false);
});

test('clampPayableAlertDays enforces bounds (1..60) and defaults safely', () => {
  assert.equal(clampPayableAlertDays(undefined), DEFAULT_PAYABLE_ALERT_DAYS);
  assert.equal(clampPayableAlertDays(''), DEFAULT_PAYABLE_ALERT_DAYS);
  assert.equal(clampPayableAlertDays(Number.NaN), DEFAULT_PAYABLE_ALERT_DAYS);
  assert.equal(clampPayableAlertDays(0), 1);
  assert.equal(clampPayableAlertDays(-5), 1);
  assert.equal(clampPayableAlertDays(5), 5);
  assert.equal(clampPayableAlertDays(10), 10);
  assert.equal(clampPayableAlertDays(15), 15);
  assert.equal(clampPayableAlertDays(120), 60);
});

test('getDueSoonSummary applies custom payableDaysAhead (5, 10, 15) independently of 3-day receivable window', () => {
  const refToday = '2026-11-15';
  const entries = [
    { id: 'r-day2', tipo: 'r' as const, desc: 'Hon 2d', valor: 500, venc: '2026-11-17', pago: null, cli: 'c1' },
    { id: 'r-day6', tipo: 'r' as const, desc: 'Hon 6d', valor: 700, venc: '2026-11-21', pago: null, cli: 'c1' },
    { id: 'p-day5', tipo: 'p' as const, desc: 'Aluguel 5d', valor: 2200, venc: '2026-11-20', pago: null, forn: 'Imob' },
    { id: 'p-day10', tipo: 'p' as const, desc: 'Software 10d', valor: 800, venc: '2026-11-25', pago: null, forn: 'ERP' },
    { id: 'p-day15', tipo: 'p' as const, desc: 'Energia 15d', valor: 450, venc: '2026-11-30', pago: null, forn: 'Energisa' },
    { id: 'p-day16', tipo: 'p' as const, desc: 'Internet 16d', valor: 250, venc: '2026-12-01', pago: null, forn: 'Vivo' },
    { id: 'p-paid-day4', tipo: 'p' as const, desc: 'Já pago', valor: 300, venc: '2026-11-19', pago: '2026-11-14', forn: 'Agua' },
  ];

  // Default 3 days -> only r-day2
  const s3 = getDueSoonSummary(entries, refToday, 3, 3);
  assert.deepEqual(s3.items.map((i) => i.entry.id), ['r-day2']);
  assert.equal(s3.payableCount, 0);

  // 5 days for payables -> r-day2 + p-day5 (r-day6 stays excluded)
  const s5 = getDueSoonSummary(entries, refToday, 3, 5);
  assert.deepEqual(s5.items.map((i) => i.entry.id), ['r-day2', 'p-day5']);
  assert.equal(s5.payableCount, 1);
  assert.equal(s5.payableTotal, 2200);

  // 10 days for payables -> includes p-day5 and p-day10
  const s10 = getDueSoonSummary(entries, refToday, 3, 10);
  assert.deepEqual(s10.items.map((i) => i.entry.id), ['r-day2', 'p-day5', 'p-day10']);
  assert.equal(s10.payableCount, 2);
  assert.equal(s10.payableTotal, 3000);

  // 15 days for payables -> includes p-day5, p-day10, p-day15, excludes p-day16 and paid
  const s15 = getDueSoonSummary(entries, refToday, 3, 15);
  assert.deepEqual(s15.items.map((i) => i.entry.id), ['r-day2', 'p-day5', 'p-day10', 'p-day15']);
  assert.equal(s15.payableCount, 3);
  assert.equal(s15.payableTotal, 3450);

  // getPayableDueSoonInfo flags individual payables accurately
  assert.equal(getPayableDueSoonInfo(entries[2], refToday, 3).isDueSoon, false);
  assert.equal(getPayableDueSoonInfo(entries[2], refToday, 5).isDueSoon, true);
  assert.equal(getPayableDueSoonInfo(entries[2], refToday, 5).daysRemaining, 5);
  assert.equal(getPayableDueSoonInfo(entries[0], refToday, 15).isDueSoon, false); // receivable ignored
  // getReceivableDueSoonInfo flags individual receivables accurately
  assert.equal(getReceivableDueSoonInfo(entries[1], refToday, 3).isDueSoon, false);
  assert.equal(getReceivableDueSoonInfo(entries[1], refToday, 6).isDueSoon, true);
  assert.equal(getReceivableDueSoonInfo(entries[1], refToday, 6).daysRemaining, 6);
  assert.equal(getReceivableDueSoonInfo(entries[2], refToday, 15).isDueSoon, false); // payable ignored
  assert.equal(clampReceivableAlertDays(0), 1);
  assert.equal(clampReceivableAlertDays(120), 60);
});

test('normalizeAppState and JSON backup preserve custom payableAlertDays and receivableAlertDays', () => {
  const seeded = createSeededState();
  seeded.config.payableAlertDays = 15;
  seeded.config.receivableAlertDays = 10;
  const json = buildBackupJson(seeded);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.state.config.payableAlertDays, 15);
    assert.equal(parsed.state.config.receivableAlertDays, 10);
  }
  const clamped = normalizeAppState({
    config: { ...seeded.config, payableAlertDays: 999, receivableAlertDays: -5 },
  });
  assert.equal(clamped.config.payableAlertDays, 60);
  assert.equal(clamped.config.receivableAlertDays, 1);
});

test('nextMonths generates 6 forward consecutive months including year rollover', () => {
  const months = nextMonths(6, new Date('2026-11-21T12:00:00'));
  assert.deepEqual(months, ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04']);
});

test('buildForecastCashFlowSeries projects scheduled entries and active recurring contracts without double-counting', () => {
  const months = nextMonths(6, new Date('2026-11-21T12:00:00'));
  const contracts = [
    { id: 'c-mensal', cli: 'c1', pl: 'p1', desc: 'Mensalidade Ativa', valor: 650, dia: 10 },
    { id: 'c-encerrando', cli: 'c2', pl: 'p1', desc: 'Contrato Curto', valor: 400, dia: 15, fim: '2027-01-31' },
  ];
  const entries = [
    { id: 'r-nov-contract', tipo: 'r' as const, desc: 'Mensalidade Nov', valor: 650, venc: '2026-11-10', pago: null, cli: 'c1', mid: 'c-mensal' },
    { id: 'r-dez-avulso', tipo: 'r' as const, desc: 'Honorário Extra', valor: 1500, venc: '2026-12-05', pago: null, cli: 'c1' },
    { id: 'p-nov', tipo: 'p' as const, desc: 'Aluguel', valor: 2200, venc: '2026-11-26', pago: null, forn: 'Imob' },
    { id: 'p-fev', tipo: 'p' as const, desc: 'Software Anual', valor: 900, venc: '2027-02-10', pago: null, forn: 'ERP' },
  ];

  // With recurring contracts enabled
  const withRecurring = buildForecastCashFlowSeries(entries, contracts, months, true);
  assert.equal(withRecurring.length, 6);
  // Nov/26: r-nov-contract (650 already billed, no duplicate) + c-encerrando (400 recurring) = 1050; saidas = 2200
  assert.equal(withRecurring[0].receitasLancadas, 650);
  assert.equal(withRecurring[0].receitasRecorrentes, 400);
  assert.equal(withRecurring[0].entradas, 1050);
  assert.equal(withRecurring[0].saidas, 2200);
  assert.equal(withRecurring[0].saldo, -1150);
  // Dez/26: r-dez-avulso (1500) + c-mensal (650) + c-encerrando (400) = 2550; saidas = 0
  assert.equal(withRecurring[1].entradas, 2550);
  assert.equal(withRecurring[1].saidas, 0);
  // Jan/27: both active contracts (650 + 400 = 1050)
  assert.equal(withRecurring[2].entradas, 1050);
  // Fev/27: c-encerrando expired in 2027-01, only c-mensal (650); saidas = 900 -> saldo = -250
  assert.equal(withRecurring[3].entradas, 650);
  assert.equal(withRecurring[3].saidas, 900);
  assert.equal(withRecurring[3].saldo, -250);

  // Strictly scheduled entries only
  const entriesOnly = buildForecastCashFlowSeries(entries, contracts, months, false);
  assert.equal(entriesOnly[0].entradas, 650);
  assert.equal(entriesOnly[1].entradas, 1500);
  assert.equal(entriesOnly[2].entradas, 0);
  assert.equal(entriesOnly[3].entradas, 0);
  assert.equal(entriesOnly[3].saidas, 900);
});




