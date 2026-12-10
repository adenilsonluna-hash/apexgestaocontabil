import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCompanyCompetenceSummary,
  buildJournalEntryFromIntake,
  buildMonthlyClosingChecklist,
  buildOfficeAccountingPendencies,
  buildReversalJournalEntry,
  canCloseMonthlyCompetence,
  createAccountingIntake,
  createClosedMonthlyRecord,
  DEFAULT_NORMATIVE_RULES,
  reopenMonthlyClosingRecord,
  resolveApplicableNormativeRules,
  resolveCompanyAccountingProfile,
  suggestAccountingClassification,
  transitionAccountingIntake,
  updateNormativeRuleWithVersion,
} from './accountingGovernance';
import { DEFAULT_CHART_OF_ACCOUNTS, calculateAccountingDre, calculateBalanceSheet, calculateTrialBalance } from './accounting';
import { createSeededState } from './finance';
import { isolatePortalAppState } from './companyScope';
import { Client } from '../types/apex';

const sampleClientA: Client = {
  id: 'cli-a',
  nome: 'Alpha Serviços Ltda',
  doc: '12.345.678/0001-90',
  regime: 'simples_nacional',
  porte: 'me',
  atividadeEconomica: 'servicos',
  enquadramentoContabil: 'nbc_tg_1002',
  regimeReconhecimento: 'competencia',
  periodicidadeApuracao: 'mensal',
  usaEstoque: false,
  possuiFolha: true,
  responsavelContabil: 'Dra. Carla Mendes',
  st: 'ativo',
};

const sampleClientB: Client = {
  id: 'cli-b',
  nome: 'Beta Indústria S/A',
  doc: '98.765.432/0001-10',
  regime: 'lucro_real',
  porte: 'grande',
  atividadeEconomica: 'industria',
  enquadramentoContabil: 'nbc_tg_completa',
  regimeReconhecimento: 'competencia',
  periodicidadeApuracao: 'mensal',
  usaEstoque: true,
  possuiFolha: true,
  responsavelContabil: 'Dr. Roberto Silva',
  st: 'ativo',
};

test('Entrepreneur intake follows 7-stage workflow, blocks unapproved posting, and integrates into Diário/DRE/Balanço', () => {
  const intake = createAccountingIntake({
    cli: sampleClientA.id,
    dataEvento: '2026-04-10',
    competencia: '2026-04',
    categoria: 'venda',
    titulo: 'Venda de consultoria mensal',
    descricao: 'Faturamento referente ao contrato mensal',
    valor: 4800,
    contraparte: 'Cliente Final XYZ',
    documentoRef: 'NFS-e 402',
    origemAtor: 'cliente',
    enviadoPor: 'João Empresário',
    chartAccounts: DEFAULT_CHART_OF_ACCOUNTS,
  });

  assert.equal(intake.status, 'recebida');
  assert.equal(intake.origemAtor, 'cliente');
  assert.equal(intake.historico.length, 1);

  // Hard rule: cannot generate journal entry while still in 'recebida'
  const blockedPost = buildJournalEntryFromIntake(intake, {
    debitAccountId: intake.debitAccountId!,
    creditAccountId: intake.creditAccountId!,
    processadoPor: 'Dra. Carla Mendes',
  });
  assert.equal(blockedPost.ok, false);

  // Accountant requests complement -> client responds -> accountant reviews -> approves -> processes
  const t1 = transitionAccountingIntake(intake, {
    toStatus: 'pendente_informacao',
    usuario: 'Dra. Carla Mendes',
    papel: 'contador',
    solicitacaoComplemento: 'Favor anexar PDF da NFS-e 402.',
  });
  assert.equal(t1.ok, true);
  if (!t1.ok) return;
  assert.equal(t1.record.status, 'pendente_informacao');
  assert.equal(t1.record.solicitacaoComplemento, 'Favor anexar PDF da NFS-e 402.');

  // Client cannot approve their own submission
  const clientApproveAttempt = transitionAccountingIntake(t1.record, {
    toStatus: 'aprovada',
    usuario: 'João Empresário',
    papel: 'cliente',
  });
  assert.equal(clientApproveAttempt.ok, false);

  const t2 = transitionAccountingIntake(t1.record, {
    toStatus: 'aguardando_conferencia',
    usuario: 'João Empresário',
    papel: 'cliente',
    respostaCliente: 'NFS-e 402 enviada em anexo.',
  });
  assert.equal(t2.ok, true);
  if (!t2.ok) return;

  const t3 = transitionAccountingIntake(t2.record, {
    toStatus: 'em_conferencia',
    usuario: 'Dra. Carla Mendes',
    papel: 'contador',
  });
  assert.equal(t3.ok, true);
  if (!t3.ok) return;

  const t4 = transitionAccountingIntake(t3.record, {
    toStatus: 'aprovada',
    usuario: 'Dra. Carla Mendes',
    papel: 'contador',
  });
  assert.equal(t4.ok, true);
  if (!t4.ok) return;

  const suggested = suggestAccountingClassification('venda', DEFAULT_CHART_OF_ACCOUNTS);
  const posted = buildJournalEntryFromIntake(t4.record, {
    debitAccountId: suggested.debitAccountId,
    creditAccountId: suggested.creditAccountId,
    processadoPor: 'Dra. Carla Mendes',
  });
  assert.equal(posted.ok, true);
  if (!posted.ok) return;

  assert.equal(posted.entry.intakeId, intake.id);
  assert.equal(posted.entry.sourceActorRole, 'cliente');
  assert.equal(posted.entry.enviadoPor, 'João Empresário');
  assert.equal(posted.entry.aprovadoPor, 'Dra. Carla Mendes');
  assert.equal(posted.entry.processadoPor, 'Dra. Carla Mendes');
  assert.equal(posted.entry.lines.reduce((s, l) => s + (l.tipo === 'D' ? l.valor : 0), 0), 4800);
  assert.equal(posted.entry.lines.reduce((s, l) => s + (l.tipo === 'C' ? l.valor : 0), 0), 4800);

  // Verify reflection in Trial Balance, DRE, and Balance Sheet
  const tb = calculateTrialBalance(DEFAULT_CHART_OF_ACCOUNTS, [posted.entry], sampleClientA.id, {
    startDate: '2026-04-01',
    endDate: '2026-04-30',
  });
  const dre = calculateAccountingDre(DEFAULT_CHART_OF_ACCOUNTS, [posted.entry], sampleClientA.id, {
    startDate: '2026-04-01',
    endDate: '2026-04-30',
  });
  const bp = calculateBalanceSheet(DEFAULT_CHART_OF_ACCOUNTS, [posted.entry], sampleClientA.id, '2026-04-30');
  assert.ok(tb.rows.length >= 2);
  assert.equal(tb.balanced, true);
  assert.equal(dre.receitaBruta, 4800);
  assert.equal(bp.totalAtivo, 4800);
});

test('Accountant direct posting & formal immutable reversal (estorno) preserve audit trail', () => {
  const direct = createAccountingIntake({
    cli: sampleClientA.id,
    dataEvento: '2026-04-12',
    competencia: '2026-04',
    categoria: 'despesa',
    titulo: 'Despesa de energia elétrica',
    descricao: 'Fatura concessionária abril',
    valor: 650,
    origemAtor: 'contador',
    enviadoPor: 'Dra. Carla Mendes',
    chartAccounts: DEFAULT_CHART_OF_ACCOUNTS,
  });

  assert.equal(direct.status, 'em_conferencia');
  const approved = transitionAccountingIntake(direct, {
    toStatus: 'aprovada',
    usuario: 'Dra. Carla Mendes',
    papel: 'contador',
  });
  assert.equal(approved.ok, true);
  if (!approved.ok) return;

  const built = buildJournalEntryFromIntake(approved.record, {
    debitAccountId: approved.record.debitAccountId!,
    creditAccountId: approved.record.creditAccountId!,
    processadoPor: 'Dra. Carla Mendes',
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  // Reversal without proper justification fails
  const badRev = buildReversalJournalEntry(built.entry, {
    usuario: 'Dra. Carla Mendes',
    justificativa: 'ok',
  });
  assert.equal(badRev.ok, false);

  const rev = buildReversalJournalEntry(built.entry, {
    usuario: 'Dra. Carla Mendes',
    justificativa: 'Valor duplicado com fatura já importada via OFX.',
    dataEstorno: '2026-04-15',
  });
  assert.equal(rev.ok, true);
  if (!rev.ok) return;

  assert.equal(rev.updatedOriginal.estornado, true);
  assert.equal(rev.updatedOriginal.estornadoPorId, rev.reversal.id);
  assert.equal(rev.reversal.origem, 'estorno');
  assert.equal(rev.reversal.estornoDeId, built.entry.id);

  // Original + reversal net out to zero in DRE
  const dreNet = calculateAccountingDre(
    DEFAULT_CHART_OF_ACCOUNTS,
    [rev.updatedOriginal, rev.reversal],
    sampleClientA.id,
    { startDate: '2026-04-01', endDate: '2026-04-30' },
  );
  assert.equal(dreNet.despesasOperacionais, 0);
});

test('Company framing profile & normative rules honor effective-date versioning without altering closed periods', () => {
  const profileA = resolveCompanyAccountingProfile(sampleClientA, '2026-04', DEFAULT_NORMATIVE_RULES);
  const profileB = resolveCompanyAccountingProfile(sampleClientB, '2026-04', DEFAULT_NORMATIVE_RULES);

  assert.equal(profileA.usaEstoque, false);
  assert.equal(profileB.usaEstoque, true);
  assert.ok(profileB.demonstracoesObrigatorias.some((d) => d.includes('DFC')));
  assert.ok(profileB.obrigacoesFiscais.some((o) => o.includes('e-LALUR')));
  assert.ok(profileA.obrigacoesFiscais.some((o) => o.includes('PGDAS-D')));

  // Close 2026-03 with rule version 1.0, then update rule to 2.0 effective 2026-05
  const baseRule = DEFAULT_NORMATIVE_RULES.find((r) => r.id === 'norm-itg-2000')!;
  const closedMarch = createClosedMonthlyRecord(
    sampleClientA.id,
    '2026-03',
    null,
    [],
    'Dra. Carla Mendes',
    [baseRule],
  );
  const updatedRule = updateNormativeRuleWithVersion(baseRule, {
    vigenciaInicio: '2026-05',
    versao: '2.0',
    descricao: 'Nova versão normativa válida a partir de maio/2026',
    resumoAlteracao: 'Atualização CFC 2026',
    usuario: 'Dra. Carla Mendes',
  });
  const rulesList = DEFAULT_NORMATIVE_RULES.map((r) => (r.id === updatedRule.id ? updatedRule : r));

  // Closed March still keeps frozen version 1.0
  const marchRules = resolveApplicableNormativeRules(sampleClientA, '2026-03', rulesList, closedMarch);
  const marchItg = marchRules.find((r) => r.id === 'norm-itg-2000');
  assert.equal(marchItg?.versao, '1.0');

  // Open May gets version 2.0
  const mayRules = resolveApplicableNormativeRules(sampleClientA, '2026-05', rulesList, null);
  const mayItg = mayRules.find((r) => r.id === 'norm-itg-2000');
  assert.equal(mayItg?.versao, '2.0');
});

test('Monthly closing checklist enforces zero pending intakes, 11 steps, traceable reopen, and strict company isolation', () => {
  const baseState = createSeededState();
  const intakeA = createAccountingIntake({
    cli: sampleClientA.id,
    dataEvento: '2026-04-05',
    competencia: '2026-04',
    categoria: 'venda',
    titulo: 'Venda Alpha',
    descricao: 'Serviço Alpha',
    valor: 1200,
    origemAtor: 'cliente',
    enviadoPor: 'Sócio Alpha',
  });
  const intakeB = createAccountingIntake({
    cli: sampleClientB.id,
    dataEvento: '2026-04-06',
    competencia: '2026-04',
    categoria: 'compra',
    titulo: 'Compra Beta',
    descricao: 'Matéria-prima Beta',
    valor: 9500,
    origemAtor: 'cliente',
    enviadoPor: 'Diretor Beta',
  });

  const testState = {
    ...baseState,
    c: [sampleClientA, sampleClientB],
    accountingIntakes: [intakeA, intakeB],
    monthlyClosings: [],
  };

  // Strict portal isolation guarantees Company A never sees Company B intakes
  const isolatedA = isolatePortalAppState(testState, sampleClientA.id);
  assert.equal((isolatedA.accountingIntakes || []).length, 1);
  assert.equal(isolatedA.accountingIntakes![0].cli, sampleClientA.id);

  // 15 centralized company areas
  const areas = buildCompanyCompetenceSummary(testState, sampleClientA.id, '2026-04');
  assert.equal(areas.length, 15);

  // Office pendencies central catches both companies
  const pendencies = buildOfficeAccountingPendencies(testState, '2026-04', '2026-04-20');
  assert.ok(pendencies.some((p) => p.clientId === sampleClientA.id && p.tipo === 'aguardando_conferencia'));
  assert.ok(pendencies.some((p) => p.clientId === sampleClientB.id && p.tipo === 'aguardando_conferencia'));

  // Closing blocked while intake is pending
  const checklist = buildMonthlyClosingChecklist(testState, sampleClientA.id, '2026-04');
  assert.equal(checklist.totalCount, 11);
  assert.equal(checklist.pendingIntakesCount, 1);
  const closeBlocked = canCloseMonthlyCompetence(checklist.steps, checklist.pendingIntakesCount);
  assert.equal(closeBlocked.ok, false);

  // When all 11 steps are validated and 0 pending intakes, closing succeeds and reopen logs justification
  const allDoneSteps = checklist.steps.map((s) => ({ ...s, concluido: true }));
  const closeOk = canCloseMonthlyCompetence(allDoneSteps, 0);
  assert.equal(closeOk.ok, true);

  const closedRec = createClosedMonthlyRecord(
    sampleClientA.id,
    '2026-04',
    null,
    allDoneSteps.map((s) => ({ key: s.key, concluido: true, validadoPor: 'Dra. Carla Mendes' })),
    'Dra. Carla Mendes',
    DEFAULT_NORMATIVE_RULES,
  );
  assert.equal(closedRec.status, 'fechado');

  const reopened = reopenMonthlyClosingRecord(closedRec, 'Dra. Carla Mendes', 'Ajuste de nota fiscal complementar emitida fora do prazo.');
  assert.equal(reopened.ok, true);
  if (!reopened.ok) return;
  assert.equal(reopened.record.status, 'em_fechamento');
  assert.equal(reopened.record.reaberturas?.length, 1);
});

test('Competence summary, closing checklist, and office pendencies read real upload/doc/invoice/bill/task/tax fields safely', () => {
  const baseState = createSeededState();
  const stateWithRecords = {
    ...baseState,
    c: [sampleClientA],
    d: [
      {
        id: 'doc-1',
        cli: sampleClientA.id,
        nome: 'Balancete Novembro',
        aid: 'aid-1',
        url: '',
        tam: 1024,
        tp: 'balanco',
        ref: '11/2026',
        data: '2026-11-28',
      },
    ],
    clientUploads: [
      {
        id: 'up-1',
        reqId: 'req-1',
        cli: sampleClientA.id,
        n: 'extrato-nov.pdf',
        aid: 'aid-up-1',
        u: '',
        t: 2048,
        dt: '2026-11-12',
        tp: 'application/pdf',
      },
    ],
    fiscalInvoices: [
      {
        id: 'nf-1',
        cli: sampleClientA.id,
        modeloXml: 'NFSe' as const,
        direcao: 'saida' as const,
        numero: '101',
        dataEmissao: '2026-11-10',
        competencia: '2026-11',
        emitenteNome: sampleClientA.nome,
        emitenteDoc: sampleClientA.doc || '',
        destinatarioNome: 'Tomador X',
        destinatarioDoc: '11.111.111/0001-11',
        valorProdutos: 0,
        valorServicos: 5000,
        valorTotal: 5000,
        vICMS: 0,
        vIPI: 0,
        vPIS: 0,
        vCOFINS: 0,
        vISS: 250,
        vIR: 0,
        vCSLL: 0,
        vINSS: 0,
        criadoEm: '2026-11-10T10:00:00Z',
      },
    ],
    clientFinancialBills: [
      {
        id: 'bill-1',
        cli: sampleClientA.id,
        tipo: 'pagar' as const,
        descricao: 'Fornecedor TI',
        categoria: 'Despesa',
        valor: 800,
        vencimento: '2026-11-25',
        pagoEm: null,
      },
    ],
    recurringTasks: [
      {
        id: 'task-1',
        cli: sampleClientA.id,
        titulo: 'Fechar PGDAS-D',
        categoria: 'fiscal' as const,
        frequencia: 'mensal' as const,
        diaVencimento: 20,
        antecedenciaDias: 5,
        ativo: true,
        concluidos: [],
        criadoEm: '2026-01-01T00:00:00Z',
      },
    ],
    taxReminders: [
      {
        id: 'tax-1',
        cli: sampleClientA.id,
        codigo: 'DAS',
        nome: 'Simples Nacional',
        diaVencimento: 20,
        antecedenciaDias: 5,
        ativo: true,
        competenciasPagas: [],
      },
    ],
  };

  const areas = buildCompanyCompetenceSummary(stateWithRecords, sampleClientA.id, '2026-11');
  const docsArea = areas.find((a) => a.key === 'documentos');
  const vendasArea = areas.find((a) => a.key === 'vendas');
  const billsArea = areas.find((a) => a.key === 'contas');
  const tasksArea = areas.find((a) => a.key === 'obrigacoes');

  assert.equal(docsArea?.count, 2); // 1 doc + 1 upload in 2026-11
  assert.equal(vendasArea?.count, 1); // 1 NFSe saida
  assert.equal(billsArea?.status, 'atencao'); // unpaid bill (!pagoEm)
  assert.equal(tasksArea?.status, 'atencao'); // open recurring task

  const checklist = buildMonthlyClosingChecklist(stateWithRecords, sampleClientA.id, '2026-11');
  assert.match(checklist.steps[0].autoSummary, /1 arquivo\(s\) do portal/);
  assert.match(checklist.steps[0].autoSummary, /1 doc\(s\) arquivado\(s\)/);

  const pendencies = buildOfficeAccountingPendencies(stateWithRecords, '2026-11', '2026-11-22');
  const taxPendency = pendencies.find((p) => p.id.startsWith('pend-tax-tax-1'));
  const taskPendency = pendencies.find((p) => p.id === 'pend-task-task-1');
  assert.ok(taxPendency);
  assert.equal(taxPendency?.targetModule, 'fiscal');
  assert.equal(taxPendency?.prioridade, 'alta');
  assert.ok(taskPendency);
  assert.equal(taskPendency?.targetModule, 'fiscal');
});

