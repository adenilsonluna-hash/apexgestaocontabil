import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyEntrySettlement,
  buildCashFlowSeries,
  buildReportData,
  createSeededState,
  removeEntrySettlement,
} from './finance';
import { buildDashboardOverview } from './dashboardMetrics';
import { buildHonorariosAnalysisReport } from './extendedReports';
import { isIntercompanyEntry } from './intercompany';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import {
  applyFinancialIntegrationToState,
  INTERCOMPANY_PAYABLE_PREFIX,
  propagateIntercompanyCounterpart,
  syncActiveContractReceivables,
  SYNCED_RECEIVABLE_BK_PREFIX,
  syncFinancialIntegration,
} from './receivablesSync';

test('syncActiveContractReceivables generates missing current-month receivables for active client contracts and stays idempotent', () => {
  const state = createSeededState();
  state.c.push(
    {
      id: 'cli-active-a',
      codigo: 'CLI-0010',
      nome: 'Alpha Comércio Ltda',
      st: 'ativo',
    },
    {
      id: 'cli-inactive-b',
      codigo: 'CLI-0011',
      nome: 'Beta Inativa Ltda',
      st: 'inativo',
    },
  );

  state.m.push(
    {
      id: 'ctr-active-a',
      codigo: 'CTR-0010',
      cli: 'cli-active-a',
      pl: 'plano-start',
      desc: 'Mensalidade Contábil – Alpha',
      valor: 1200,
      dia: 15,
      status: 'ativo',
      inicioVigencia: '2026-12-01',
      formaPagamento: 'Boleto',
    },
    {
      id: 'ctr-inactive-b',
      codigo: 'CTR-0011',
      cli: 'cli-inactive-b',
      pl: 'plano-start',
      desc: 'Mensalidade Inativa',
      valor: 800,
      dia: 10,
      status: 'ativo',
      inicioVigencia: '2026-12-01',
    },
    {
      id: 'ctr-cancelled-a',
      codigo: 'CTR-0012',
      cli: 'cli-active-a',
      pl: 'plano-essencial',
      desc: 'Contrato Cancelado',
      valor: 450,
      dia: 10,
      status: 'cancelado',
      inicioVigencia: '2026-12-01',
    },
  );

  const firstRun = syncActiveContractReceivables(state, '2026-12-07');
  assert.equal(firstRun.addedCount, 1);
  assert.equal(firstRun.addedTotal, 1200);
  assert.deepEqual(firstRun.affectedClientNames, ['Alpha Comércio Ltda']);
  assert.equal(firstRun.addedEntries[0].tipo, 'r');
  assert.equal(firstRun.addedEntries[0].cli, 'cli-active-a');
  assert.equal(firstRun.addedEntries[0].mid, 'ctr-active-a');
  assert.equal(firstRun.addedEntries[0].venc, '2026-12-15');
  assert.equal(firstRun.addedEntries[0].competencia, '2026-12');

  const secondRun = syncActiveContractReceivables(
    { ...state, l: firstRun.nextLedger },
    '2026-12-07',
  );
  assert.equal(secondRun.addedCount, 0);
  assert.equal(secondRun.nextLedger.length, firstRun.nextLedger.length);
});

test('syncActiveContractReceivables backfills missing historical months and respects start/end dates', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-dates',
    codigo: 'CLI-0020',
    nome: 'Datas Serviços Ltda',
    st: 'ativo',
  });
  state.m.push(
    {
      id: 'ctr-future',
      cli: 'cli-dates',
      pl: 'plano-start',
      desc: 'Contrato Futuro',
      valor: 900,
      dia: 10,
      status: 'ativo',
      inicioVigencia: '2027-02-01',
    },
    {
      id: 'ctr-expired',
      cli: 'cli-dates',
      pl: 'plano-start',
      desc: 'Contrato Encerrado Antigo',
      valor: 700,
      dia: 10,
      status: 'ativo',
      inicioVigencia: '2025-01-01',
      fim: '2025-12-31',
    },
    {
      id: 'ctr-backfill',
      cli: 'cli-dates',
      pl: 'plano-start',
      desc: 'Mensalidade Retroativa',
      valor: 950,
      dia: 12,
      status: 'ativo',
      inicioVigencia: '2026-10-01',
    },
  );

  const res = syncActiveContractReceivables(state, '2026-12-07');
  assert.equal(res.addedCount, 3, 'Should backfill Oct, Nov, Dec 2026 for contract with 0 installments');
  assert.deepEqual(
    res.addedEntries.map((e) => e.competencia).sort(),
    ['2026-10', '2026-11', '2026-12'],
  );
  assert.equal(
    res.addedEntries.some((e) => e.mid === 'ctr-future' || e.mid === 'ctr-expired'),
    false,
  );
});

test('syncFinancialIntegration recovers legacy client code references without losing payment history', () => {
  const state = createSeededState();
  state.c.push({
    id: 'cli-legacy-99',
    codigo: 'CLI-0099',
    nome: 'Legado Comércio Ltda',
    st: 'ativo',
  });
  state.l.push({
    id: 'rec-legacy-1',
    tipo: 'r',
    desc: 'Honorários históricos',
    valor: 1100,
    venc: '2026-10-10',
    pago: '2026-10-09',
    forma: 'Pix',
    cli: 'CLI-0099', // Legacy code instead of id
  });

  const synced = syncFinancialIntegration(state, '2026-12-07');
  assert.equal(synced.changed, true);
  assert.ok(synced.recoveredLegacyCount >= 1);
  const recovered = synced.nextLedger.find((e) => e.id === 'rec-legacy-1');
  assert.equal(recovered?.cli, 'cli-legacy-99');
  assert.equal(recovered?.pago, '2026-10-09');
  assert.equal(recovered?.valor, 1100);
});

test('APEX as client of the office creates paired intercompany receivable + payable without double-counting in consolidated reports', () => {
  const state = createSeededState();
  state.m.push({
    id: 'ctr-apex-self',
    codigo: 'CTR-APEX',
    cli: SELF_OFFICE_CLIENT_ID,
    pl: 'plano-crescimento',
    desc: 'Mensalidade Contábil APEX',
    valor: 1190,
    dia: 10,
    status: 'ativo',
    inicioVigencia: '2026-12-01',
    formaPagamento: 'Pix',
  });

  const hydrated = applyFinancialIntegrationToState(state, '2026-12-07');

  // 1. Receivable created in Contas a Receber with intercompany flag
  const apexRec = hydrated.l.find(
    (e) => e.tipo === 'r' && e.mid === 'ctr-apex-self' && e.cli === SELF_OFFICE_CLIENT_ID,
  );
  assert.ok(apexRec, 'APEX self-contract should create a receivable in Contas a Receber');
  assert.equal(apexRec.operacaoInterna, true);
  assert.equal(isIntercompanyEntry(apexRec, hydrated.c), true);
  assert.ok(apexRec.linkedEntryId?.startsWith(INTERCOMPANY_PAYABLE_PREFIX));

  // 2. Mirror payable automatically created in APEX individual Contas a Pagar
  const apexPay = hydrated.l.find((e) => e.id === apexRec.linkedEntryId);
  assert.ok(apexPay, 'Paired intercompany payable must be created in APEX Contas a Pagar');
  assert.equal(apexPay.tipo, 'p');
  assert.equal(apexPay.cli, SELF_OFFICE_CLIENT_ID);
  assert.equal(apexPay.valor, 1190);
  assert.equal(apexPay.operacaoInterna, true);
  assert.equal(apexPay.linkedEntryId, apexRec.id);

  // 3. Strictly idempotent on repeated sync
  const reSynced = applyFinancialIntegrationToState(hydrated, '2026-12-07');
  assert.equal(reSynced, hydrated, 'Second sync must return same reference when unchanged');

  // 4. Consolidated dashboard, cash flow, report, and honorarios eliminate intercompany self-billing
  const dashBase = buildDashboardOverview(state, '2026-12-07');
  const dashWithSelf = buildDashboardOverview(hydrated, '2026-12-07');
  assert.equal(
    dashWithSelf.openRecTotal,
    dashBase.openRecTotal,
    'Consolidated open receivables must not be inflated by APEX self-billing',
  );
  assert.equal(
    dashWithSelf.openPayTotal,
    dashBase.openPayTotal,
    'Consolidated open payables must not double-count APEX self-billing',
  );
  assert.equal(
    dashWithSelf.mrrTotal,
    dashBase.mrrTotal,
    'Consolidated MRR must exclude APEX self-contract',
  );
  assert.equal(dashWithSelf.intercompanyOpenTotal, 1190);

  const cfBase = buildCashFlowSeries(state.l, ['2026-12'], 'previsto');
  const cfWithSelf = buildCashFlowSeries(hydrated.l, ['2026-12'], 'previsto');
  assert.equal(cfWithSelf[0].receitas, cfBase[0].receitas);
  assert.equal(cfWithSelf[0].despesas, cfBase[0].despesas);

  const repBase = buildReportData(state.l, state.m, '1', '', '', {}, '2026-12-07');
  const repWithSelf = buildReportData(hydrated.l, hydrated.m, '1', '', '', {}, '2026-12-07');
  assert.equal(repWithSelf.rows[0].prevReceber, repBase.rows[0].prevReceber);
  assert.equal(repWithSelf.rows[0].prevPagar, repBase.rows[0].prevPagar);

  const honBase = buildHonorariosAnalysisReport(state, { months: ['2026-12'] }, '2026-12-07');
  const honWithSelf = buildHonorariosAnalysisReport(hydrated, { months: ['2026-12'] }, '2026-12-07');
  assert.equal(honWithSelf.mrrAtivo, honBase.mrrAtivo);

  // 5. Settling intercompany payable propagates settlement to receivable (and vice versa)
  const settledPay = applyEntrySettlement(apexPay, {
    id: 'set-ic-1',
    data: '2026-12-07',
    valor: 1190,
    forma: 'Pix',
  });
  const propagatedLedger = propagateIntercompanyCounterpart(
    hydrated.l.map((e) => (e.id === settledPay.id ? settledPay : e)),
    settledPay,
  );
  const updatedRec = propagatedLedger.find((e) => e.id === apexRec.id);
  assert.equal(updatedRec?.pago, '2026-12-07');
});

test('external client payments automatically sync into APEX Livro Caixa and clean up on reversal', () => {
  const base = applyFinancialIntegrationToState(createSeededState(), '2026-12-07');
  const manualCountBefore = (base.bookkeepingEntries || []).filter(
    (b) => !b.id.startsWith(SYNCED_RECEIVABLE_BK_PREFIX),
  ).length;

  const targetRec = base.l.find((e) => e.id === 'modelo-r1')!;
  const settled = applyEntrySettlement(targetRec, {
    id: 'set-ext-1',
    data: '2026-12-07',
    valor: 1500,
    forma: 'Pix',
  });

  const afterSettle = applyFinancialIntegrationToState(
    {
      ...base,
      l: base.l.map((e) => (e.id === settled.id ? settled : e)),
    },
    '2026-12-07',
  );

  const expectedBkId = `${SYNCED_RECEIVABLE_BK_PREFIX}${targetRec.id}-set-ext-1`;
  const syncedBk = (afterSettle.bookkeepingEntries || []).find((b) => b.id === expectedBkId);
  assert.ok(syncedBk, 'Settled external client payment must appear in APEX Livro Caixa');
  assert.equal(syncedBk.cli, SELF_OFFICE_CLIENT_ID);
  assert.equal(syncedBk.tipo, 'entrada');
  assert.equal(syncedBk.valor, 1500);
  assert.equal(syncedBk.data, '2026-12-07');

  // Reversing settlement removes the synced Livro Caixa entry while preserving manual entries
  const reversed = removeEntrySettlement(settled, 'set-ext-1');
  const afterReverse = applyFinancialIntegrationToState(
    {
      ...afterSettle,
      l: afterSettle.l.map((e) => (e.id === reversed.id ? reversed : e)),
    },
    '2026-12-07',
  );
  assert.equal(
    (afterReverse.bookkeepingEntries || []).some((b) => b.id === expectedBkId),
    false,
    'Reversing client payment must remove synced Livro Caixa entry',
  );
  const manualCountAfter = (afterReverse.bookkeepingEntries || []).filter(
    (b) => !b.id.startsWith(SYNCED_RECEIVABLE_BK_PREFIX),
  ).length;
  assert.equal(manualCountAfter, manualCountBefore, 'Manual bookkeeping entries must never be removed');
});

test('APEX receivables mirror automatically to each client company Contas a Pagar and sync settlements + baixadoPor bidirectionally', async () => {
  const {
    propagatePortalBillSettlementToLedger,
    SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX,
    SYNCED_LEDGER_PORTAL_BILL_PREFIX,
  } = await import('./receivablesSync');
  const {
    buildCompanyFinancialSnapshot,
    reverseBillSettlementWithSync,
    settleBillWithSync,
  } = await import('./unifiedFinancialEngine');
  const { buildReceiptDocumentData } = await import('./pdfReceipt');

  const base = createSeededState();
  base.c.push({
    id: 'cli-beta-sync',
    codigo: 'CLI-0100',
    nome: 'Beta Tecnologia Ltda',
    doc: '22.333.444/0001-55',
    st: 'ativo',
  });
  base.m.push({
    id: 'ctr-beta-1',
    codigo: 'CTR-0100',
    cli: 'cli-beta-sync',
    pl: 'plano-crescimento',
    desc: 'Mensalidade Contábil – Beta Tecnologia',
    valor: 1500,
    dia: 15,
    status: 'ativo',
    inicioVigencia: '2026-12-01',
    formaPagamento: 'Pix',
  });

  // 1. Sync creates APEX receivable in state.l AND mirrors it as Beta's Contas a Pagar (cli-ap-apex-*)
  const hydrated = applyFinancialIntegrationToState(base, '2026-12-07');
  const apexRec = hydrated.l.find(
    (e) => e.tipo === 'r' && e.cli === 'cli-beta-sync' && e.mid === 'ctr-beta-1',
  );
  assert.ok(apexRec, 'Contract must generate APEX receivable');

  const clientPayableId = `${SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX}${apexRec.id}`;
  const apexPortalRecId = `${SYNCED_LEDGER_PORTAL_BILL_PREFIX}${apexRec.id}`;
  const clientPayable = (hydrated.clientFinancialBills || []).find((b) => b.id === clientPayableId);
  assert.ok(clientPayable, 'APEX receivable must appear automatically in client Contas a Pagar');
  assert.equal(clientPayable.cli, 'cli-beta-sync');
  assert.equal(clientPayable.tipo, 'pagar');
  assert.equal(clientPayable.valor, 1500);
  assert.equal(clientPayable.linkedBillId, apexPortalRecId);

  // Client snapshot sees R$ 1.500,00 in Contas a Pagar (Saídas Previstas) without double-counting
  const snapBefore = buildCompanyFinancialSnapshot(hydrated, 'cli-beta-sync', { month: '2026-12' }, '2026-12-07');
  assert.equal(snapBefore.totalContasPagar, 1500);
  assert.equal(snapBefore.saidasPrevistas, 1500);
  assert.equal(snapBefore.saidasRealizadas, 0);

  // Strictly idempotent on repeated sync
  const reSynced = applyFinancialIntegrationToState(hydrated, '2026-12-07');
  assert.equal(reSynced, hydrated);

  // 2. Client settles R$ 500,00 partially as "João Beta (USR-0005)"
  const partialRes = settleBillWithSync(hydrated, {
    billId: clientPayableId,
    amount: 500,
    settledDate: '2026-12-07',
    forma: 'Pix',
    syncCashFlow: true,
    reciboNumero: 'REC-0001/2026',
    baixadoPor: 'João Beta (USR-0005)',
    baixadoEmIso: '2026-12-07T14:00:00.000Z',
    refToday: '2026-12-07',
  });
  assert.equal(partialRes.ok, true);
  if (!partialRes.ok) return;

  const ledgerAfterPartial = propagatePortalBillSettlementToLedger(
    hydrated.l,
    clientPayable,
    '2026-12-07',
    {
      amount: 500,
      forma: 'Pix',
      receiptNumber: 'REC-0001/2026',
      baixadoPor: 'João Beta (USR-0005)',
      baixadoEmIso: '2026-12-07T14:00:00.000Z',
    },
  );
  const stateAfterPartial = applyFinancialIntegrationToState(
    {
      ...hydrated,
      clientFinancialBills: partialRes.nextBills,
      bookkeepingEntries: partialRes.nextBookkeepingEntries,
      l: ledgerAfterPartial,
    },
    '2026-12-07',
  );

  const recAfterPartial = stateAfterPartial.l.find((e) => e.id === apexRec.id)!;
  assert.equal(recAfterPartial.pago, null, 'Partial payment must keep APEX receivable open');
  assert.equal(recAfterPartial.baixas?.length, 1);
  assert.equal(recAfterPartial.baixas?.[0].valor, 500);
  assert.equal(recAfterPartial.baixas?.[0].baixadoPor, 'João Beta (USR-0005)');
  assert.equal(recAfterPartial.baixadoPor, 'João Beta (USR-0005)');

  // Client snapshot: R$ 500 realized, R$ 1000 remaining predicted (no double counting!)
  const snapPartial = buildCompanyFinancialSnapshot(stateAfterPartial, 'cli-beta-sync', { month: '2026-12' }, '2026-12-07');
  assert.equal(snapPartial.saidasRealizadas, 500);
  assert.equal(snapPartial.saidasPrevistas, 1000);
  assert.equal(snapPartial.totalPago, 500);

  // Receipt PDF text includes Baixado por
  const receiptData = buildReceiptDocumentData(
    recAfterPartial,
    stateAfterPartial.c.find((c) => c.id === 'cli-beta-sync'),
    stateAfterPartial.config.prest,
    'REC-0001/2026',
    { amount: 500, remainingAfter: 1000, settledBy: 'João Beta (USR-0005)' },
  );
  assert.ok(receiptData.observationText.includes('Baixado por: João Beta (USR-0005)'));

  // 3. Client settles remaining R$ 1.000,00 as "Maria Financeiro (USR-0006)"
  const updatedPayable = (stateAfterPartial.clientFinancialBills || []).find((b) => b.id === clientPayableId)!;
  const fullRes = settleBillWithSync(stateAfterPartial, {
    billId: clientPayableId,
    amount: 1000,
    settledDate: '2026-12-08',
    forma: 'Transferência',
    syncCashFlow: true,
    reciboNumero: 'REC-0002/2026',
    baixadoPor: 'Maria Financeiro (USR-0006)',
    baixadoEmIso: '2026-12-08T09:30:00.000Z',
    refToday: '2026-12-08',
  });
  assert.equal(fullRes.ok, true);
  if (!fullRes.ok) return;

  const ledgerAfterFull = propagatePortalBillSettlementToLedger(
    stateAfterPartial.l,
    updatedPayable,
    '2026-12-08',
    {
      amount: 1000,
      forma: 'Transferência',
      receiptNumber: 'REC-0002/2026',
      baixadoPor: 'Maria Financeiro (USR-0006)',
      baixadoEmIso: '2026-12-08T09:30:00.000Z',
    },
  );
  const stateAfterFull = applyFinancialIntegrationToState(
    {
      ...stateAfterPartial,
      clientFinancialBills: fullRes.nextBills,
      bookkeepingEntries: fullRes.nextBookkeepingEntries,
      l: ledgerAfterFull,
    },
    '2026-12-08',
  );

  const recAfterFull = stateAfterFull.l.find((e) => e.id === apexRec.id)!;
  assert.equal(recAfterFull.pago, '2026-12-08');
  assert.equal(recAfterFull.baixadoPor, 'Maria Financeiro (USR-0006)');
  const betaCashEntries = (stateAfterFull.bookkeepingEntries || []).filter(
    (e) => e.cli === 'cli-beta-sync' && e.tipo === 'saida',
  );
  assert.equal(
    betaCashEntries.reduce((s, e) => s + e.valor, 0),
    1500,
    'Beta cash flow must sum exactly R$ 1.500 without duplicate mirrored entries',
  );

  // 4. Reversing settlement reopens both client payable and APEX receivable cleanly
  const revRes = reverseBillSettlementWithSync(stateAfterFull, {
    billId: clientPayableId,
    refToday: '2026-12-08',
  });
  assert.equal(revRes.ok, true);
  if (!revRes.ok) return;
  const ledgerAfterRev = propagatePortalBillSettlementToLedger(stateAfterFull.l, updatedPayable, null);
  const stateAfterRev = applyFinancialIntegrationToState(
    {
      ...stateAfterFull,
      clientFinancialBills: revRes.nextBills,
      bookkeepingEntries: revRes.nextBookkeepingEntries,
      l: ledgerAfterRev,
    },
    '2026-12-08',
  );
  const recAfterRev = stateAfterRev.l.find((e) => e.id === apexRec.id)!;
  assert.equal(recAfterRev.pago, null);
  assert.equal(recAfterRev.baixadoPor, undefined);
});

