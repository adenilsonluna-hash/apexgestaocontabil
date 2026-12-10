import assert from 'node:assert/strict';
import test from 'node:test';
import { Client, Contract, LedgerEntry, Plan } from '../types/apex';
import { createSeededState } from './finance';
import {
  applyContractAdjustment,
  applyContractEdit,
  buildContractsCsv,
  buildPlansOverviewMetrics,
  duplicatePlanItem,
  getPlanServicePreview,
} from './plansAndContracts';

const samplePlans: Plan[] = [
  {
    id: 'pl-1',
    nome: 'Start',
    desc: 'Plano inicial',
    status: 'ativo',
    beneficios: ['Contabilidade mensal', 'Folha até 3 funcionários'],
    precos: [
      { id: 't1', r: 'Simples', valor: 650 },
      { id: 't2', r: 'Comércio', valor: 790 },
    ],
  },
  {
    id: 'pl-2',
    nome: 'Crescimento',
    desc: 'Plano intermediário',
    status: 'ativo',
    precos: [{ id: 't3', r: 'Presumido', valor: 1490 }],
  },
  {
    id: 'pl-3',
    nome: 'Legado',
    desc: 'Arquivado',
    status: 'arquivado',
    precos: [],
  },
];

const sampleContracts: Contract[] = [
  {
    id: 'ct-1',
    cli: 'cli-1',
    pl: 'pl-1',
    desc: 'Mensalidade – Plano Start',
    valor: 650,
    dia: 10,
    formaPagamento: 'Pix',
    reajusteIndice: 'IPCA',
    fim: '2026-12-10',
  },
  {
    id: 'ct-2',
    cli: 'cli-2',
    pl: 'pl-2',
    desc: 'Mensalidade – Plano Crescimento',
    valor: 1500,
    dia: 15,
    status: 'ativo',
  },
  {
    id: 'ct-3',
    cli: 'cli-3',
    pl: 'pl-1',
    desc: 'Mensalidade – Plano Start',
    valor: 500,
    dia: 5,
    status: 'suspenso',
  },
];

const sampleEntries: LedgerEntry[] = [
  // ct-1: 1 paid, 1 overdue, 1 future open
  {
    id: 'e1',
    tipo: 'r',
    cli: 'cli-1',
    mid: 'ct-1',
    desc: 'Mensalidade – Plano Start – 10/2026',
    valor: 650,
    venc: '2026-10-10',
    pago: '2026-10-10',
  },
  {
    id: 'e2',
    tipo: 'r',
    cli: 'cli-1',
    mid: 'ct-1',
    desc: 'Mensalidade – Plano Start – 11/2026',
    valor: 650,
    venc: '2026-11-10',
    pago: null,
  },
  {
    id: 'e3',
    tipo: 'r',
    cli: 'cli-1',
    mid: 'ct-1',
    desc: 'Mensalidade – Plano Start – 12/2026',
    valor: 650,
    venc: '2026-12-10',
    pago: null,
  },
  // ct-2: future open (on time)
  {
    id: 'e4',
    tipo: 'r',
    cli: 'cli-2',
    mid: 'ct-2',
    desc: 'Mensalidade – Plano Crescimento – 12/2026',
    valor: 1500,
    venc: '2026-12-15',
    pago: null,
  },
];

test('buildPlansOverviewMetrics computes MRR, ARR, average ticket, compliance, and per-plan traction', () => {
  const metrics = buildPlansOverviewMetrics(
    samplePlans,
    sampleContracts,
    sampleEntries,
    '2026-11-25',
  );

  // Suspended contract ct-3 must be excluded from active MRR
  assert.equal(metrics.activeContractsCount, 2);
  assert.equal(metrics.suspendedContractsCount, 1);
  assert.equal(metrics.mrrTotal, 2150);
  assert.equal(metrics.arrProjected, 25800);
  assert.equal(metrics.averageTicket, 1075);

  // ct-1 has overdue installment e2 (2026-11-10 < 2026-11-25); ct-2 is on time
  assert.equal(metrics.overdueContractsCount, 1);
  assert.equal(metrics.onTimeContractsCount, 1);
  assert.equal(metrics.adimplenciaPct, 50);

  // Plan catalog metrics
  assert.equal(metrics.activePlansCount, 2);
  assert.equal(metrics.archivedPlansCount, 1);
  assert.equal(metrics.totalTiersCount, 3);
  assert.equal(metrics.topPlanName, 'Crescimento');
  assert.equal(metrics.planMetrics['pl-1'].minPrice, 650);
  assert.equal(metrics.planMetrics['pl-1'].maxPrice, 790);
  assert.equal(metrics.planMetrics['pl-2'].mrr, 1500);
});

test('applyContractAdjustment recalculates monthly value and only updates untouched future open installments', () => {
  const res = applyContractAdjustment(
    sampleContracts[0],
    sampleEntries,
    10,
    '2026-11-25',
    true,
    'IGPM',
  );

  assert.equal(res.previousValue, 650);
  assert.equal(res.newValue, 715);
  assert.equal(res.updatedContract.valor, 715);
  assert.equal(res.updatedContract.ultimoReajusteEm, '2026-11-25');
  assert.equal(res.updatedContract.reajusteIndice, 'IGPM');

  // Only e3 (2026-12-10 >= 2026-11-25 and unpaid) is updated; paid e1 and past-due e2 stay untouched
  assert.equal(res.updatedInstallmentsCount, 1);
  assert.equal(res.updatedEntries.find((e) => e.id === 'e1')?.valor, 650);
  assert.equal(res.updatedEntries.find((e) => e.id === 'e2')?.valor, 650);
  assert.equal(res.updatedEntries.find((e) => e.id === 'e3')?.valor, 715);
  // Other contract e4 untouched
  assert.equal(res.updatedEntries.find((e) => e.id === 'e4')?.valor, 1500);
});

test('applyContractEdit updates plan, value, due day, and propagates safely to future open installments', () => {
  const res = applyContractEdit(
    sampleContracts[0],
    sampleEntries,
    {
      pl: 'pl-2',
      planName: 'Crescimento',
      valor: 1200,
      dia: 20,
      formaPagamento: 'Boleto',
      reajusteIndice: 'IPCA',
      observacoes: 'Upgrade de plano',
      status: 'ativo',
    },
    '2026-11-25',
    true,
  );

  assert.equal(res.updatedContract.pl, 'pl-2');
  assert.equal(res.updatedContract.desc, 'Mensalidade – Plano Crescimento');
  assert.equal(res.updatedContract.valor, 1200);
  assert.equal(res.updatedContract.dia, 20);
  assert.equal(res.updatedInstallmentsCount, 1);

  const e3 = res.updatedEntries.find((e) => e.id === 'e3');
  assert.equal(e3?.valor, 1200);
  assert.equal(e3?.venc, '2026-12-20');
  assert.equal(e3?.desc, 'Mensalidade – Plano Crescimento – 12/2026');
});

test('duplicatePlanItem creates an active non-featured copy with fresh tier IDs', () => {
  let seq = 0;
  const copy = duplicatePlanItem(
    { ...samplePlans[0], destaque: true, status: 'arquivado' },
    'pl-copy',
    () => `tier-new-${++seq}`,
  );

  assert.equal(copy.id, 'pl-copy');
  assert.equal(copy.nome, 'Start (Cópia)');
  assert.equal(copy.destaque, false);
  assert.equal(copy.status, 'ativo');
  assert.equal(copy.precos.length, 2);
  assert.equal(copy.precos[0].id, 'tier-new-1');
  assert.equal(copy.precos[1].id, 'tier-new-2');
});

test('buildContractsCsv outputs valid headers and company-scoped rows without Honorário wording', () => {
  const clients: Client[] = [
    { id: 'cli-1', nome: 'Alpha Ltda' },
    { id: 'cli-2', nome: 'Beta S/A' },
  ];
  const csv = buildContractsCsv(
    sampleContracts.slice(0, 2),
    clients,
    samplePlans,
    sampleEntries,
    '2026-11-25',
  );

  assert.ok(csv.includes('Cliente;Plano;Valor Mensal (R$)'));
  assert.ok(csv.includes('Alpha Ltda;Start;650,00'));
  assert.ok(csv.includes('Beta S/A;Crescimento;1500,00'));
  assert.ok(!/honor[aá]rio/i.test(csv));
});

test('getPlanServicePreview produces concise differentiating highlights and seeded plans clearly separate Essencial vs Start', () => {
  const seeded = createSeededState();
  const essencial = seeded.pl.find((p) => p.id === 'plano-essencial')!;
  const start = seeded.pl.find((p) => p.id === 'plano-start')!;

  const essPreview = getPlanServicePreview(essencial, 3);
  const startPreview = getPlanServicePreview(start, 3);

  assert.match(essPreview.headline, /sem funcion[aá]rios/i);
  assert.match(startPreview.headline, /com funcion[aá]rios/i);
  assert.equal(essPreview.items.length, 3);
  assert.equal(startPreview.items.length, 3);
  assert.equal(essPreview.extraCount, 0);

  const customWithMany = getPlanServicePreview(
    {
      id: 'pl-custom',
      nome: 'Personalizado',
      desc: '',
      publicoAlvo: 'Empresas sob medida',
      precos: [],
      beneficios: ['Item 1', 'Item 2', 'Item 3', 'Item 4', 'Item 5'],
    },
    3,
  );
  assert.equal(customWithMany.headline, 'Empresas sob medida');
  assert.equal(customWithMany.items.length, 3);
  assert.equal(customWithMany.extraCount, 2);
});

