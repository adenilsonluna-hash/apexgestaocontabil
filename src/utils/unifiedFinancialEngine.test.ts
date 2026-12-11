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

test('strict per-company financial isolation: entries, settlements, reversals, edits, and cancellations never mirror or mutate another company', () => {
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

  // 1. External customer bill belongs strictly to Empresa A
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

  // 2. Empresa A bills Empresa B (another registered company) for R$ 1.000,00 -> MUST NOT auto-create any bill in Empresa B!
  const aToBRes = createBillWithIntercompanySync(state, {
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
  assert.equal(aToBRes.ok, true);
  assert.ok(aToBRes.ok);
  assert.equal(aToBRes.mirroredBill, null, 'Must never automatically mirror a bill to Empresa B');
  assert.equal(aToBRes.counterpartCompany, null);
  const billA = aToBRes.primaryBill;
  assert.equal(billA.cli, empresaA.id);
  assert.equal(billA.tipo, 'receber');
  assert.equal(billA.linkedBillId, undefined);
  assert.equal(billA.intercompanyOpId, undefined);
  assert.equal(
    aToBRes.nextBills.filter((b) => b.cli === empresaB.id).length,
    0,
    'Empresa B must remain completely untouched when Empresa A launches a bill',
  );
  state = { ...state, clientFinancialBills: aToBRes.nextBills };

  // 3. Empresa B independently registers its own payable to Empresa A
  const bOwnRes = createBillWithIntercompanySync(state, {
    cli: empresaB.id,
    tipo: 'pagar',
    descricao: 'Consultoria Mensal Dezembro',
    contraparte: empresaA.nome,
    contraparteDoc: empresaA.doc,
    categoria: 'Serviços de Terceiros',
    valor: 1000,
    vencimento: '2026-12-15',
    refToday: '2026-12-10',
  });
  assert.equal(bOwnRes.ok, true);
  assert.ok(bOwnRes.ok);
  const billB = bOwnRes.primaryBill;
  assert.equal(billB.cli, empresaB.id);
  assert.equal(billB.tipo, 'pagar');
  assert.equal(billB.linkedBillId, undefined);
  state = { ...state, clientFinancialBills: bOwnRes.nextBills };

  // 4. Duplicate guard rejects identical double entry within the same company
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

  // 5. Tenant guard rejects cross-company settlement attempt (Empresa B trying to settle Empresa A's bill)
  const crossSettleBlocked = settleBillWithSync(state, {
    billId: billA.id,
    expectedClientId: empresaB.id,
    amount: 400,
    settledDate: '2026-12-12',
    forma: 'Pix',
    refToday: '2026-12-12',
  });
  assert.equal(crossSettleBlocked.ok, false);

  // 6. Partial payment of R$ 400,00 by Empresa B updates ONLY Empresa B (Empresa A stays R$ 0 settled!)
  const partialRes = settleBillWithSync(state, {
    billId: billB.id,
    expectedClientId: empresaB.id,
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
    assert.equal(partialRes.updatedCounterpartBill, null);
    state = {
      ...state,
      clientFinancialBills: partialRes.nextBills,
      bookkeepingEntries: partialRes.nextBookkeepingEntries,
    };
  }

  // Empresa A remains strictly unaffected by Empresa B's payment
  const snapAAfterBPartial = buildCompanyFinancialSnapshot(
    state,
    empresaA.id,
    { month: '2026-12', granularity: 'mensal' },
    '2026-12-12',
  );
  assert.equal(snapAAfterBPartial.entradasRealizadas, 0);
  assert.equal(snapAAfterBPartial.entradasPrevistas, 1300);
  assert.equal(snapAAfterBPartial.saldoRealizado, 500);
  assert.equal(snapAAfterBPartial.saldoPrevisto, 1800);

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

  // 7. Final settlement & reversal on Empresa B stays strictly isolated to Empresa B
  const finalRes = settleBillWithSync(state, {
    billId: billB.id,
    expectedClientId: empresaB.id,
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
    assert.equal(finalRes.updatedCounterpartBill, null);
    state = {
      ...state,
      clientFinancialBills: finalRes.nextBills,
      bookkeepingEntries: finalRes.nextBookkeepingEntries,
    };
  }

  const revRes = reverseBillSettlementWithSync(state, {
    billId: billB.id,
    expectedClientId: empresaB.id,
    settlementId: secondSettlementId,
    refToday: '2026-12-14',
  });
  assert.equal(revRes.ok, true);
  if (revRes.ok) {
    assert.equal(getBillRemainingAmount(revRes.updatedBill), 600);
    assert.equal(revRes.updatedCounterpartBill, null);
    state = {
      ...state,
      clientFinancialBills: revRes.nextBills,
      bookkeepingEntries: revRes.nextBookkeepingEntries,
    };
  }

  // 8. Cancelling Empresa A's bill cancels ONLY Empresa A and leaves Empresa B untouched
  const cancelRes = cancelBillWithSync(state, {
    billId: billA.id,
    expectedClientId: empresaA.id,
    reason: 'Distrato comercial',
    refToday: '2026-12-15',
  });
  assert.equal(cancelRes.ok, true);
  if (cancelRes.ok) {
    assert.equal(getBillStatus(cancelRes.cancelledBill, '2026-12-15'), 'cancelado');
    assert.equal(cancelRes.cancelledCounterpartBill, null);
    state = {
      ...state,
      clientFinancialBills: cancelRes.nextBills,
      bookkeepingEntries: cancelRes.nextBookkeepingEntries,
    };
  }
  const snapAAfterCancel = buildCompanyFinancialSnapshot(state, empresaA.id, { month: '2026-12' }, '2026-12-15');
  assert.equal(snapAAfterCancel.entradasPrevistas, 300);
  const snapBAfterACancel = buildCompanyFinancialSnapshot(state, empresaB.id, { month: '2026-12' }, '2026-12-15');
  assert.equal(snapBAfterACancel.saidasRealizadas, 400);
  assert.equal(snapBAfterACancel.saidasPrevistas, 600);

  // Master audit still keeps APEX isolated from client companies
  const audit = buildMasterFinancialAudit(state, '2026-12-15');
  const apexRow = audit.companies.find((c) => c.clientId === SELF_OFFICE_CLIENT_ID);
  assert.ok(apexRow && apexRow.isSelfOffice);
  assert.equal(apexRow.saldoRealizado, 0);
  assert.equal(apexRow.totalReceberAberto, 0);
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
