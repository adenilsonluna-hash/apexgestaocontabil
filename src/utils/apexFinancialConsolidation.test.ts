import assert from 'node:assert/strict';
import test from 'node:test';
import { applyEntrySettlement, createSeededState } from './finance';
import {
  buildApexConsolidatedFinancials,
  buildConsolidatedStatementCsv,
} from './apexFinancialConsolidation';
import {
  applyFinancialIntegrationToState,
  propagatePortalBillSettlementToLedger,
  removeOriginPortalBillForLedgerEntry,
  SYNCED_LEDGER_PORTAL_BILL_PREFIX,
  SYNCED_PAYABLE_BK_PREFIX,
  SYNCED_PORTAL_BILL_LEDGER_PREFIX,
  SYNCED_RECEIVABLE_BK_PREFIX,
} from './receivablesSync';
import {
  ensureSelfOfficeClient,
  ensureSelfOfficeClientInState,
  findSelfOfficeClient,
  SELF_OFFICE_CLIENT_ID,
} from './selfOfficeClient';
import { isolatePortalAppState } from './companyScope';
import { canClientAccessModule } from './governancePermissions';

test('APEX self-office client automatically has ALL financial portal modules active', () => {
  const base = createSeededState();
  // Simulate legacy APEX client missing new financial portal flags
  const legacyApex = findSelfOfficeClient(base.c)!;
  const strippedClients = base.c.map((c) =>
    c.id === legacyApex.id
      ? {
          ...c,
          pt: {
            on: false,
            token: 'ptk-old',
            p: { parc: true, rec: true, doc: true, gui: true, up: true, rh: true },
          },
        }
      : c,
  );

  const upgraded = ensureSelfOfficeClient(strippedClients, base.config.prest);
  const apex = findSelfOfficeClient(upgraded)!;
  assert.ok(apex);
  assert.equal(apex.pt?.on, true);
  assert.equal(apex.pt?.p.entradaSaida, true);
  assert.equal(apex.pt?.p.contasPagar, true);
  assert.equal(apex.pt?.p.contasReceber, true);
  assert.equal(apex.pt?.p.fornecedores, true);
  assert.equal(apex.pt?.p.emitRec, true);
  assert.equal(apex.pt?.p.emitOrc, true);
  assert.equal(canClientAccessModule(apex, base.config.padrao, 'entradas_saidas'), true);
  assert.equal(canClientAccessModule(apex, base.config.padrao, 'contas_pagar'), true);
  assert.equal(canClientAccessModule(apex, base.config.padrao, 'contas_receber'), true);
  assert.equal(canClientAccessModule(apex, base.config.padrao, 'fornecedores'), true);

  // Strictly idempotent reference return on second call
  const second = ensureSelfOfficeClient(upgraded, base.config.prest);
  assert.equal(second, upgraded);
});

test('Bidirectional sync links office payables to APEX, syncs APEX Portal bills to Financeiro, and stays strictly idempotent', () => {
  const refToday = '2026-12-08';
  const base = ensureSelfOfficeClientInState(createSeededState());

  // Add an unowned office payable (legacy cli: '') and an external client + APEX Portal bill
  const stateWithMixedSources = {
    ...base,
    c: [
      ...base.c,
      { id: 'cli-ext-1', codigo: 'CLI-0050', nome: 'Horizonte Serviços Ltda', st: 'ativo' as const },
    ],
    l: [
      {
        id: 'rec-ext-paid',
        tipo: 'r' as const,
        desc: 'Honorários Contábeis Horizonte 12/2026',
        valor: 2500,
        venc: '2026-12-05',
        pago: '2026-12-05',
        forma: 'Pix',
        cli: 'cli-ext-1',
        competencia: '2026-12',
      },
      {
        id: 'rec-ext-overdue',
        tipo: 'r' as const,
        desc: 'Honorários Contábeis Horizonte 11/2026',
        valor: 1200,
        venc: '2026-11-10',
        pago: null,
        forma: 'Boleto',
        cli: 'cli-ext-1',
        competencia: '2026-11',
      },
      {
        id: 'pay-office-unowned',
        tipo: 'p' as const,
        desc: 'Aluguel Escritório APEX',
        valor: 1000,
        venc: '2026-12-06',
        pago: '2026-12-06',
        forma: 'Transferência',
        cli: '', // Unowned legacy payable
        forn: 'Imobiliária Central',
        competencia: '2026-12',
      },
    ],
    m: [],
    bookkeepingEntries: [
      // Direct manual inflow in APEX Livro Caixa (not in state.l)
      {
        id: 'bk-apex-manual-in',
        cli: SELF_OFFICE_CLIENT_ID,
        data: '2026-12-07',
        tipo: 'entrada' as const,
        status: 'efetivado' as const,
        categoria: 'Consultoria Avulsa',
        descricao: 'Consultoria Tributária Direta',
        valor: 500,
        origem: 'empresa' as const,
      },
      // External client's OWN bookkeeping entry (MUST NEVER leak into APEX office totals!)
      {
        id: 'bk-ext-private',
        cli: 'cli-ext-1',
        data: '2026-12-07',
        tipo: 'entrada' as const,
        status: 'efetivado' as const,
        categoria: 'Vendas de Produtos',
        descricao: 'Venda própria do cliente Horizonte',
        valor: 99999,
        origem: 'empresa' as const,
      },
    ],
    clientFinancialBills: [
      // Bill registered inside APEX's OWN Portal do Cliente
      {
        id: 'apex-portal-pay-1',
        cli: SELF_OFFICE_CLIENT_ID,
        tipo: 'pagar' as const,
        descricao: 'Assinatura Software Fiscal',
        contraparte: 'TechFiscal SA',
        categoria: 'Serviços Contratados',
        valor: 300,
        vencimento: '2026-12-20',
        pagoEm: null,
        formaPagamento: 'Boleto',
        origem: 'empresa' as const,
      },
      // External client's OWN bill (MUST NEVER leak into APEX office totals!)
      {
        id: 'ext-portal-rec-1',
        cli: 'cli-ext-1',
        tipo: 'receber' as const,
        descricao: 'Fatura privada cliente Horizonte',
        contraparte: 'Comprador X',
        categoria: 'Vendas a Prazo',
        valor: 77777,
        vencimento: '2026-12-15',
        pagoEm: null,
        origem: 'empresa' as const,
      },
    ],
  };

  const synced1 = applyFinancialIntegrationToState(stateWithMixedSources, refToday);
  const synced2 = applyFinancialIntegrationToState(synced1, refToday);
  assert.equal(synced2, synced1, 'Repeated sync must return exact same reference (idempotent)');

  // 1. Unowned payable is now linked to APEX
  const linkedPayable = synced1.l.find((e) => e.id === 'pay-office-unowned');
  assert.equal(linkedPayable?.cli, SELF_OFFICE_CLIENT_ID);

  // 2. APEX Portal payable was mirrored into Financeiro (`pb-led-*`)
  const mirroredPortalPay = synced1.l.find(
    (e) => e.id === `${SYNCED_PORTAL_BILL_LEDGER_PREFIX}apex-portal-pay-1`,
  );
  assert.ok(mirroredPortalPay, 'APEX Portal payable must appear in central Financeiro');
  assert.equal(mirroredPortalPay.tipo, 'p');
  assert.equal(mirroredPortalPay.cli, SELF_OFFICE_CLIENT_ID);
  assert.equal(mirroredPortalPay.valor, 300);

  // 3. External client's private Portal bill was NOT mirrored into APEX ledger
  assert.equal(
    synced1.l.some((e) => e.id.includes('ext-portal-rec-1')),
    false,
    'External client bills must NEVER leak into APEX office ledger',
  );

  // 4. Paid client receivable AND paid office payable synced into APEX Livro Caixa (`bk-rec-*`, `bk-pay-*`)
  assert.ok(
    (synced1.bookkeepingEntries || []).some(
      (b) => b.id.startsWith(`${SYNCED_RECEIVABLE_BK_PREFIX}rec-ext-paid`) && b.tipo === 'entrada' && b.valor === 2500,
    ),
  );
  assert.ok(
    (synced1.bookkeepingEntries || []).some(
      (b) => b.id.startsWith(`${SYNCED_PAYABLE_BK_PREFIX}pay-office-unowned`) && b.tipo === 'saida' && b.valor === 1000,
    ),
  );

  // 5. Central office receivables & payables mirrored into APEX's Portal (`led-pb-*`)
  assert.ok(
    (synced1.clientFinancialBills || []).some(
      (b) => b.id === `${SYNCED_LEDGER_PORTAL_BILL_PREFIX}rec-ext-overdue` && b.cli === SELF_OFFICE_CLIENT_ID && b.tipo === 'receber',
    ),
  );
  assert.ok(
    (synced1.clientFinancialBills || []).some(
      (b) => b.id === `${SYNCED_LEDGER_PORTAL_BILL_PREFIX}pay-office-unowned` && b.cli === SELF_OFFICE_CLIENT_ID && b.tipo === 'pagar' && b.pagoEm === '2026-12-06',
    ),
  );

  // 6. Consolidated APEX balances reconcile ALL APEX sources with ZERO double-counting and ZERO external leakage
  const cons = buildApexConsolidatedFinancials(synced1, { period: 'mes', refToday });
  // Realized inflows = 2500 (rec-ext-paid) + 500 (bk-apex-manual-in) = 3000 (NO duplicate from bk-rec-!)
  // Realized outflows = 1000 (pay-office-unowned) = 1000 (NO duplicate from bk-pay-!)
  assert.equal(cons.caixa.entradasPeriodo, 3000);
  assert.equal(cons.caixa.saidasPeriodo, 1000);
  assert.equal(cons.caixa.resultadoPeriodo, 2000);
  assert.equal(cons.caixa.saldoDisponivel, 2000);
  // Open receivables = 1200 (rec-ext-overdue); Open payables = 300 (apex-portal-pay-1)
  assert.equal(cons.contasAReceber.emAberto, 1200);
  assert.equal(cons.contasAPagar.emAberto, 300);
  // Saldo Projetado = 2000 + 1200 - 300 = 2900
  assert.equal(cons.caixa.saldoProjetado, 2900);
  // Inadimplencia = 1200 (1 client, 1 title)
  assert.equal(cons.inadimplencia.total, 1200);
  assert.equal(cons.inadimplencia.clientesCount, 1);
  assert.equal(cons.inadimplencia.titulosCount, 1);

  // 7. Per-company isolation in `porEmpresa` & `isolatePortalAppState`
  const extPos = cons.porEmpresa.find((p) => p.clientId === 'cli-ext-1');
  assert.ok(extPos);
  assert.equal(extPos.recebidoPeloEscritorio, 2500);
  assert.equal(extPos.emAtraso, 1200);
  assert.equal(extPos.entradasProprias, 99999);
  assert.equal(extPos.contasReceberPropriasAberto, 77777);

  const isolatedExtPortal = isolatePortalAppState(synced1, 'cli-ext-1');
  assert.equal(
    (isolatedExtPortal.clientFinancialBills || []).every((b) => b.cli === 'cli-ext-1'),
    true,
    'External client portal must strictly see only its own bills',
  );
  assert.equal(
    (isolatedExtPortal.bookkeepingEntries || []).every((b) => b.cli === 'cli-ext-1'),
    true,
    'External client portal must strictly see only its own cash entries',
  );

  // 8. Settling mirrored receivable from APEX Portal updates central ledger & consolidated cash!
  const mirroredOverdueBill = (synced1.clientFinancialBills || []).find(
    (b) => b.id === `${SYNCED_LEDGER_PORTAL_BILL_PREFIX}rec-ext-overdue`,
  )!;
  const updatedLedgerAfterPortalSettle = propagatePortalBillSettlementToLedger(
    synced1.l,
    mirroredOverdueBill,
    refToday,
  );
  const afterPortalSettle = applyFinancialIntegrationToState(
    { ...synced1, l: updatedLedgerAfterPortalSettle },
    refToday,
  );
  const consAfterSettle = buildApexConsolidatedFinancials(afterPortalSettle, { period: 'mes', refToday });
  assert.equal(consAfterSettle.inadimplencia.total, 0);
  assert.equal(consAfterSettle.caixa.saldoDisponivel, 3200);
  assert.equal(consAfterSettle.caixa.saldoProjetado, 2900);

  // 9. Deleting a pb-led-* entry cleanly removes origin APEX Portal bill
  const remainingBillsAfterDelete = removeOriginPortalBillForLedgerEntry(
    afterPortalSettle.clientFinancialBills,
    `${SYNCED_PORTAL_BILL_LEDGER_PREFIX}apex-portal-pay-1`,
  );
  assert.equal(
    remainingBillsAfterDelete.some((b) => b.id === 'apex-portal-pay-1'),
    false,
  );

  // 10. CSV statement export includes expected header and rows
  const csv = buildConsolidatedStatementCsv(cons.extrato, cons);
  assert.ok(csv.includes('EXTRATO FINANCEIRO CONSOLIDADO'));
  assert.ok(csv.includes('Horizonte'));
});

test('Intercompany APEX self-client charges never double-count in consolidated Saldo Disponivel or Resultado', () => {
  const refToday = '2026-12-08';
  const base = ensureSelfOfficeClientInState(createSeededState());
  const cleanState = {
    ...base,
    l: [
      applyEntrySettlement(
        {
          id: 'rec-apex-self',
          tipo: 'r' as const,
          desc: 'Mensalidade Interna APEX 12/2026',
          valor: 1500,
          venc: '2026-12-05',
          pago: null,
          cli: SELF_OFFICE_CLIENT_ID,
          competencia: '2026-12',
        },
        { id: 'set-self', data: '2026-12-05', valor: 1500, forma: 'Pix' },
      ),
    ],
    m: [],
    bookkeepingEntries: [],
    clientFinancialBills: [],
  };

  const synced = applyFinancialIntegrationToState(cleanState, refToday);
  const cons = buildApexConsolidatedFinancials(synced, { period: 'mes', refToday });

  // Intercompany receivable + mirrored payable cancel out in consolidated cash/result
  assert.equal(cons.caixa.entradasPeriodo, 0);
  assert.equal(cons.caixa.saidasPeriodo, 0);
  assert.equal(cons.caixa.saldoDisponivel, 0);
  assert.equal(cons.contasAReceber.intercompanyRecebidoPeriodo, 1500);
});
