import assert from 'node:assert/strict';
import test from 'node:test';
import { AppState, Client, LocalUser, TeamMember } from '../types/apex';
import {
  isUserLockedByFailedAttempts,
  MAX_FAILED_LOGIN_ATTEMPTS,
  recordFailedLoginAttempt,
  resetFailedLoginAttemptsOnSuccess,
  resolveTwoFactorChallengeConfig,
  unlockUserByAuditorMaster,
} from './authSecurity';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import {
  buildCompanyFinancialSnapshot,
  buildMasterFinancialAudit,
  cancelBillWithSync,
  createBillWithIntercompanySync,
  getBillPaidAmount,
  getBillRemainingAmount,
  getBillStatus,
  reverseBillSettlementWithSync,
  settleBillWithSync,
} from './unifiedFinancialEngine';

const makeClient = (overrides: Partial<Client> & { id: string; nome: string }): Client => ({
  id: overrides.id,
  nome: overrides.nome,
  doc: overrides.doc || '',
  st: overrides.st || 'ativo',
  isSelfOffice: overrides.isSelfOffice,
  tel: '',
  email: '',
  end: '',
  obs: '',
  pt: {
    on: true,
    token: `tok-${overrides.id}`,
    p: { parc: true, rec: true, doc: true, gui: true, up: true, rh: false },
  },
});

const apexOffice = makeClient({
  id: SELF_OFFICE_CLIENT_ID,
  nome: 'APEX Inteligência Empresarial Ltda.',
  doc: '12.345.678/0001-99',
  isSelfOffice: true,
});

const empresaA = makeClient({
  id: 'emp-a',
  nome: 'Empresa A Serviços Ltda.',
  doc: '11.222.333/0001-81',
});

const empresaB = makeClient({
  id: 'emp-b',
  nome: 'Empresa B Comércio Ltda.',
  doc: '44.555.666/0001-72',
});

test('full 10-scenario lifecycle: intercompany AR->AP mirroring, partial & full settlement, forecast vs realized cash flow, estorno, cancellation, and company isolation', () => {
  // Initial realized balance before period (Saldo Inicial = R$ 500 for Empresa A, R$ 2.000 for Empresa B)
  let state: Pick<AppState, 'c' | 'clientFinancialBills' | 'bookkeepingEntries'> = {
    c: [apexOffice, empresaA, empresaB],
    clientFinancialBills: [],
    bookkeepingEntries: [
      {
        id: 'init-a',
        cli: empresaA.id,
        data: '2026-11-28',
        tipo: 'entrada',
        status: 'efetivado',
        categoria: 'Aporte / Empréstimo',
        descricao: 'Saldo inicial A',
        valor: 500,
      },
      {
        id: 'init-b',
        cli: empresaB.id,
        data: '2026-11-28',
        tipo: 'entrada',
        status: 'efetivado',
        categoria: 'Aporte / Empréstimo',
        descricao: 'Saldo inicial B',
        valor: 2000,
      },
    ],
  };

  // 1. External non-registered customer MUST NOT generate any intercompany obligation
  const extRes = createBillWithIntercompanySync(state, {
    cli: empresaA.id,
    tipo: 'receber',
    descricao: 'Venda Balcão Cliente Externo',
    contraparte: 'Consumidor Avulso Externo',
    contraparteDoc: '99.999.999/0001-00',
    categoria: 'Vendas a Prazo',
    valor: 300,
    vencimento: '2026-12-20',
    refToday: '2026-12-10',
  });
  assert.equal(extRes.ok, true);
  if (extRes.ok) {
    assert.equal(extRes.mirroredBill, null);
    assert.equal(extRes.counterpartCompany, null);
    assert.equal(extRes.nextBills.length, 1);
    state = { ...state, clientFinancialBills: extRes.nextBills };
  }

  // 2. Empresa A bills Empresa B for R$ 1.000,00 -> MUST auto-create AP in Empresa B
  const icRes = createBillWithIntercompanySync(state, {
    cli: empresaA.id,
    tipo: 'receber',
    descricao: 'Consultoria Mensal Dezembro',
    contraparte: empresaB.nome,
    contraparteDoc: empresaB.doc,
    categoria: 'Serviços Prestados',
    valor: 1000,
    vencimento: '2026-12-15',
    refToday: '2026-12-10',
  });
  assert.equal(icRes.ok, true);
  assert.ok(icRes.ok && icRes.mirroredBill);
  const billA = icRes.ok ? icRes.primaryBill : null!;
  const billB = icRes.ok ? icRes.mirroredBill! : null!;
  assert.equal(billA.cli, empresaA.id);
  assert.equal(billA.tipo, 'receber');
  assert.equal(billB.cli, empresaB.id);
  assert.equal(billB.tipo, 'pagar');
  assert.equal(billA.intercompanyOpId, billB.intercompanyOpId);
  assert.equal(billA.linkedBillId, billB.id);
  assert.equal(billB.linkedBillId, billA.id);
  assert.equal(billB.valor, 1000);
  state = { ...state, clientFinancialBills: icRes.ok ? icRes.nextBills : [] };

  // 3. Duplicate guard rejects identical double entry
  const dupRes = createBillWithIntercompanySync(state, {
    cli: empresaA.id,
    tipo: 'receber',
    descricao: 'Consultoria Mensal Dezembro',
    contraparte: empresaB.nome,
    contraparteDoc: empresaB.doc,
    categoria: 'Serviços Prestados',
    valor: 1000,
    vencimento: '2026-12-15',
    refToday: '2026-12-10',
  });
  assert.equal(dupRes.ok, false);

  // 4. Before settlement: Forecasted vs Realized (ZERO open bills counted as realized cash!)
  const snapABefore = buildCompanyFinancialSnapshot(
    state,
    empresaA.id,
    { month: '2026-12', granularity: 'diario' },
    '2026-12-10',
  );
  assert.equal(snapABefore.saldoInicial, 500);
  assert.equal(snapABefore.entradasRealizadas, 0);
  assert.equal(snapABefore.entradasPrevistas, 1300); // 1000 (Empresa B) + 300 (externo)
  assert.equal(snapABefore.saldoRealizado, 500);
  assert.equal(snapABefore.saldoPrevisto, 1800);

  const snapBBefore = buildCompanyFinancialSnapshot(
    state,
    empresaB.id,
    { month: '2026-12', granularity: 'semanal' },
    '2026-12-10',
  );
  assert.equal(snapBBefore.saldoInicial, 2000);
  assert.equal(snapBBefore.saidasRealizadas, 0);
  assert.equal(snapBBefore.saidasPrevistas, 1000);
  assert.equal(snapBBefore.saldoRealizado, 2000);
  assert.equal(snapBBefore.saldoPrevisto, 1000);

  // 5. Partial payment of R$ 400,00 by Empresa B -> auto-updates Empresa A & Realized Cash Flow!
  const partialRes = settleBillWithSync(state, {
    billId: billB.id,
    amount: 400,
    settledDate: '2026-12-12',
    forma: 'Pix',
    refToday: '2026-12-12',
  });
  assert.equal(partialRes.ok, true);
  if (partialRes.ok) {
    assert.equal(getBillPaidAmount(partialRes.updatedBill), 400);
    assert.equal(getBillRemainingAmount(partialRes.updatedBill), 600);
    assert.equal(getBillStatus(partialRes.updatedBill, '2026-12-12'), 'parcial');
    assert.ok(partialRes.updatedCounterpartBill);
    assert.equal(getBillPaidAmount(partialRes.updatedCounterpartBill!), 400);
    assert.equal(getBillRemainingAmount(partialRes.updatedCounterpartBill!), 600);
    assert.equal(getBillStatus(partialRes.updatedCounterpartBill!, '2026-12-12'), 'parcial');
    state = {
      ...state,
      clientFinancialBills: partialRes.nextBills,
      bookkeepingEntries: partialRes.nextBookkeepingEntries,
    };
  }

  // Verify ZERO double-counting after partial settlement!
  const snapAPartial = buildCompanyFinancialSnapshot(
    state,
    empresaA.id,
    { month: '2026-12', granularity: 'mensal' },
    '2026-12-12',
  );
  assert.equal(snapAPartial.entradasRealizadas, 400);
  assert.equal(snapAPartial.entradasPrevistas, 900); // 600 remaining (B) + 300 (externo)
  assert.equal(snapAPartial.saldoRealizado, 900); // 500 + 400
  assert.equal(snapAPartial.saldoPrevisto, 1800); // 900 + 900 (identical total projection!)

  const snapBPartial = buildCompanyFinancialSnapshot(
    state,
    empresaB.id,
    { month: '2026-12' },
    '2026-12-12',
  );
  assert.equal(snapBPartial.saidasRealizadas, 400);
  assert.equal(snapBPartial.saidasPrevistas, 600);
  assert.equal(snapBPartial.saldoRealizado, 1600);
  assert.equal(snapBPartial.saldoPrevisto, 1000);

  // 6. Final settlement of remaining R$ 600,00 by Empresa B -> both bills become quitado!
  const finalRes = settleBillWithSync(state, {
    billId: billB.id,
    amount: 600,
    settledDate: '2026-12-14',
    forma: 'TED',
    refToday: '2026-12-14',
  });
  assert.equal(finalRes.ok, true);
  let secondSettlementId = '';
  if (finalRes.ok) {
    secondSettlementId = finalRes.createdSettlement.id;
    assert.equal(getBillStatus(finalRes.updatedBill, '2026-12-14'), 'quitado');
    assert.equal(getBillStatus(finalRes.updatedCounterpartBill!, '2026-12-14'), 'quitado');
    state = {
      ...state,
      clientFinancialBills: finalRes.nextBills,
      bookkeepingEntries: finalRes.nextBookkeepingEntries,
    };
  }

  const snapAFinal = buildCompanyFinancialSnapshot(state, empresaA.id, { month: '2026-12' }, '2026-12-14');
  assert.equal(snapAFinal.entradasRealizadas, 1000);
  assert.equal(snapAFinal.entradasPrevistas, 300); // only external bill remains open
  assert.equal(snapAFinal.saldoRealizado, 1500);
  assert.equal(snapAFinal.saldoPrevisto, 1800);

  // 7. Partial Reversal / Estorno of the second R$ 600,00 settlement -> reopens R$ 600 on BOTH A & B!
  const revRes = reverseBillSettlementWithSync(state, {
    billId: billB.id,
    settlementId: secondSettlementId,
    refToday: '2026-12-14',
  });
  assert.equal(revRes.ok, true);
  if (revRes.ok) {
    assert.equal(getBillRemainingAmount(revRes.updatedBill), 600);
    assert.equal(getBillRemainingAmount(revRes.updatedCounterpartBill!), 600);
    state = {
      ...state,
      clientFinancialBills: revRes.nextBills,
      bookkeepingEntries: revRes.nextBookkeepingEntries,
    };
  }
  const snapAAfterRev = buildCompanyFinancialSnapshot(state, empresaA.id, { month: '2026-12' }, '2026-12-14');
  assert.equal(snapAAfterRev.entradasRealizadas, 400);
  assert.equal(snapAAfterRev.entradasPrevistas, 900);

  // 8. Master audit verifies 100% synchronization, zero issues, and APEX completely isolated from clients
  const auditBeforeCancel = buildMasterFinancialAudit(state, '2026-12-14');
  assert.equal(auditBeforeCancel.issues.length, 0);
  assert.equal(auditBeforeCancel.intercompanyOperations.length, 1);
  assert.equal(auditBeforeCancel.intercompanyOperations[0].status, 'sincronizado');
  const apexRow = auditBeforeCancel.companies.find((c) => c.clientId === SELF_OFFICE_CLIENT_ID);
  assert.ok(apexRow && apexRow.isSelfOffice);
  assert.equal(apexRow.saldoRealizado, 0);
  assert.equal(apexRow.totalReceberAberto, 0);

  // 9. Cancellation of intercompany bill -> cancels BOTH A & B and reverses remaining R$ 400 realized cash!
  const cancelRes = cancelBillWithSync(state, {
    billId: billA.id,
    reason: 'Distrato comercial',
    refToday: '2026-12-15',
  });
  assert.equal(cancelRes.ok, true);
  if (cancelRes.ok) {
    assert.equal(getBillStatus(cancelRes.cancelledBill, '2026-12-15'), 'cancelado');
    assert.equal(getBillStatus(cancelRes.cancelledCounterpartBill!, '2026-12-15'), 'cancelado');
    state = {
      ...state,
      clientFinancialBills: cancelRes.nextBills,
      bookkeepingEntries: cancelRes.nextBookkeepingEntries,
    };
  }
  const snapAAfterCancel = buildCompanyFinancialSnapshot(state, empresaA.id, { month: '2026-12' }, '2026-12-15');
  assert.equal(snapAAfterCancel.entradasRealizadas, 0);
  assert.equal(snapAAfterCancel.entradasPrevistas, 300);
  const snapBAfterCancel = buildCompanyFinancialSnapshot(state, empresaB.id, { month: '2026-12' }, '2026-12-15');
  assert.equal(snapBAfterCancel.saidasRealizadas, 0);
  assert.equal(snapBAfterCancel.saidasPrevistas, 0);
});

test('authSecurity locks user after 5 failed attempts, allows ONLY real Auditor Master to unlock, and resolves 2FA', () => {
  let authUsers: LocalUser[] = [
    {
      id: 'u-client',
      nome: 'Juliana Souza',
      user: 'juliana.souza',
      email: 'juliana@alfa.com.br',
      telefone: '(11) 98888-7777',
      papel: 'basico',
      ativo: true,
      twoFactorEnabled: true,
      twoFactorChannel: 'email',
      salt: 's',
      h: 'h',
    },
  ];
  let team: TeamMember[] = [
    {
      id: 'u-client',
      nome: 'Juliana Souza',
      user: 'juliana.souza',
      email: 'juliana@alfa.com.br',
      telefone: '(11) 98888-7777',
      papel: 'basico',
      ativo: true,
      twoFactorEnabled: true,
      twoFactorChannel: 'email',
      ultimoAcesso: 0,
    },
  ];

  // 4 failures -> still not locked
  for (let i = 1; i < MAX_FAILED_LOGIN_ATTEMPTS; i += 1) {
    const res = recordFailedLoginAttempt({ authUsers, team, userId: 'u-client' });
    authUsers = res.nextAuthUsers;
    team = res.nextTeam;
    assert.equal(res.locked, false);
    assert.equal(res.remainingAttempts, MAX_FAILED_LOGIN_ATTEMPTS - i);
  }

  // 5th failure -> locked!
  const fifth = recordFailedLoginAttempt({ authUsers, team, userId: 'u-client' });
  authUsers = fifth.nextAuthUsers;
  team = fifth.nextTeam;
  assert.equal(fifth.locked, true);
  assert.equal(isUserLockedByFailedAttempts(authUsers[0], team[0]), true);

  // Non-master CANNOT unlock
  const denied = unlockUserByAuditorMaster({
    actorRole: 'admin',
    isOriginalMaster: false,
    targetUserId: 'u-client',
    authUsers,
    team,
  });
  assert.equal(denied.ok, false);

  // Real Auditor Master unlocks cleanly
  const unlocked = unlockUserByAuditorMaster({
    actorRole: 'auditor',
    isOriginalMaster: true,
    targetUserId: 'u-client',
    authUsers,
    team,
  });
  assert.equal(unlocked.ok, true);
  if (unlocked.ok) {
    assert.equal(isUserLockedByFailedAttempts(unlocked.nextAuthUsers[0], unlocked.nextTeam[0]), false);
    const resetRes = resetFailedLoginAttemptsOnSuccess({
      authUsers: unlocked.nextAuthUsers,
      team: unlocked.nextTeam,
      userId: 'u-client',
    });
    assert.equal(resetRes.changed, false);
  }

  // 2FA config resolves registered e-mail properly
  const twoFa = resolveTwoFactorChallengeConfig(authUsers[0], team[0]);
  assert.ok(twoFa);
  assert.equal(twoFa.channel, 'email');
  assert.equal(twoFa.destination, 'juliana@alfa.com.br');
});
