import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { buildBookkeepingSummary, buildCompanyMirror } from './companyMirror';

test('buildBookkeepingSummary calculates daily income, expense, net profit, and daily grouping', () => {
  const entries = [
    {
      id: 'b1',
      cli: 'c1',
      data: '2026-04-10',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Venda Balcão',
      valor: 1500,
    },
    {
      id: 'b2',
      cli: 'c1',
      data: '2026-04-10',
      tipo: 'saida' as const,
      categoria: 'Fornecedores / Mercadorias',
      descricao: 'Compra Insumos',
      valor: 450,
    },
    {
      id: 'b3',
      cli: 'c1',
      data: '2026-04-09',
      tipo: 'saida' as const,
      categoria: 'Despesas Operacionais',
      descricao: 'Internet',
      valor: 120,
    },
    {
      id: 'b4',
      cli: 'c2',
      data: '2026-04-10',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Outro cliente',
      valor: 9999,
    },
  ];

  const allSummary = buildBookkeepingSummary(entries, 'c1', { period: 'todos' }, '2026-04-10');
  assert.equal(allSummary.totalEntradas, 1500);
  assert.equal(allSummary.totalSaidas, 570);
  assert.equal(allSummary.lucroLiquido, 930);
  assert.equal(allSummary.count, 3);
  assert.equal(allSummary.dailyGroups.length, 2);
  assert.equal(allSummary.dailyGroups[0].data, '2026-04-10');
  assert.equal(allSummary.dailyGroups[0].saldo, 1050);

  const todayOnly = buildBookkeepingSummary(entries, 'c1', { period: 'hoje' }, '2026-04-10');
  assert.equal(todayOnly.count, 2);
  assert.equal(todayOnly.totalEntradas, 1500);
  assert.equal(todayOnly.totalSaidas, 450);
  assert.equal(todayOnly.lucroLiquido, 1050);
});

test('buildCompanyMirror aggregates client profit, guides, document requests, received docs, and payroll by name', () => {
  const base = createSeededState();
  const state = {
    ...base,
    d: [
      {
        id: 'g-vencida',
        cli: 'modelo-c1',
        nome: 'das-02-2026.pdf',
        aid: 'a1',
        url: '',
        tam: 1024,
        cat: 'guia' as const,
        tp: 'das',
        dir: 'e' as const,
        venc: '2026-03-20',
        valor: 920.5,
        gst: 'p' as const,
        data: '2026-03-05',
      },
      {
        id: 'g-vencer',
        cli: 'modelo-c1',
        nome: 'fgts-04-2026.pdf',
        aid: 'a2',
        url: '',
        tam: 2048,
        cat: 'guia' as const,
        tp: 'fgts',
        dir: 'e' as const,
        venc: '2026-04-20',
        valor: 540,
        gst: 'p' as const,
        data: '2026-04-05',
      },
      {
        id: 'g-paga',
        cli: 'modelo-c1',
        nome: 'inss-02-2026.pdf',
        aid: 'a3',
        url: '',
        tam: 1024,
        cat: 'guia' as const,
        tp: 'inss',
        dir: 'e' as const,
        venc: '2026-03-20',
        valor: 410,
        gst: 'g' as const,
        data: '2026-03-05',
      },
      {
        id: 'doc-rec',
        cli: 'modelo-c1',
        nome: 'contrato-social.pdf',
        aid: 'a4',
        url: '',
        tam: 3000,
        cat: 'doc' as const,
        tp: 'cs',
        dir: 'r' as const,
        data: '2026-04-01',
      },
    ],
    hrEmployees: [
      ...base.hrEmployees,
      {
        id: 'emp-2',
        cli: 'modelo-c1',
        nome: 'Bruno Costa Lima',
        cpf: '999.888.777-66',
        cargo: 'Vendedor',
        tipoContrato: 'clt' as const,
        dataAdmissao: '2026-02-01',
        salario: 3100,
        status: 'ativo' as const,
        documentos: [],
        origem: 'empresa' as const,
        criadoEm: '2026-02-01',
      },
      {
        id: 'emp-3',
        cli: 'modelo-c1',
        nome: 'Carlos Desligado',
        cpf: '000.111.222-33',
        cargo: 'Auxiliar',
        tipoContrato: 'clt' as const,
        dataAdmissao: '2025-01-01',
        dataDesligamento: '2026-03-10',
        salario: 1800,
        status: 'desligado' as const,
        documentos: [],
        origem: 'escritorio' as const,
        criadoEm: '2025-01-01',
      },
    ],
    bookkeepingEntries: [
      {
        id: 'bk-t1',
        cli: 'modelo-c1',
        data: '2026-04-08',
        tipo: 'entrada' as const,
        categoria: 'Vendas / Serviços',
        descricao: 'Serviço A',
        valor: 10000,
      },
      {
        id: 'bk-t2',
        cli: 'modelo-c1',
        data: '2026-04-09',
        tipo: 'saida' as const,
        categoria: 'Despesas Operacionais',
        descricao: 'Despesa B',
        valor: 3200,
      },
    ],
  };

  const mirror = buildCompanyMirror(state, 'modelo-c1', 'mes', '2026-04-10');
  assert.ok(mirror);
  assert.equal(mirror.receita, 10000);
  assert.equal(mirror.despesas, 3200);
  assert.equal(mirror.lucro, 6800);
  assert.equal(mirror.guidesVencidas.length, 1);
  assert.equal(mirror.guidesVencidasTotal, 920.5);
  assert.equal(mirror.guidesAVencer.length, 1);
  assert.equal(mirror.guidesAVencerTotal, 540);
  assert.equal(mirror.guidesPagasCount, 1);
  assert.equal(mirror.receivedDocs.length, 1);
  assert.equal(mirror.pendingDocRequestsCount, 1);
  assert.equal(mirror.employeesCount, 3);
  assert.equal(mirror.activeEmployeesCount, 2);
  assert.equal(mirror.activePayrollTotal, 5550);
  assert.equal(mirror.employeesByName[0].nome, 'Ana Paula Souza');
  assert.equal(mirror.employeesByName[1].nome, 'Bruno Costa Lima');
  assert.equal(mirror.employeesByName[1].salario, 3100);
});

test('buildClientMonthlyCashFlowSeries aggregates monthly client receitas and despesas accurately', async () => {
  const { buildClientMonthlyCashFlowSeries } = await import('./companyMirror');
  const entries = [
    {
      id: 'm1',
      cli: 'c1',
      data: '2026-02-15',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Fev Rec',
      valor: 5000,
    },
    {
      id: 'm2',
      cli: 'c1',
      data: '2026-02-20',
      tipo: 'saida' as const,
      categoria: 'Despesas Operacionais',
      descricao: 'Fev Desp',
      valor: 1800,
    },
    {
      id: 'm3',
      cli: 'c1',
      data: '2026-04-05',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Abr Rec',
      valor: 9200,
    },
    {
      id: 'm4',
      cli: 'c2',
      data: '2026-04-05',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Outro Cliente',
      valor: 99999,
    },
  ];

  const series6m = buildClientMonthlyCashFlowSeries(entries, 'c1', 6, '2026-04-10');
  assert.equal(series6m.length, 6);
  assert.equal(series6m[0].month, '2025-11');
  assert.equal(series6m[5].month, '2026-04');
  assert.equal(series6m[3].month, '2026-02');
  assert.equal(series6m[3].receitas, 5000);
  assert.equal(series6m[3].despesas, 1800);
  assert.equal(series6m[3].saldo, 3200);
  assert.equal(series6m[5].receitas, 9200);
  assert.equal(series6m[5].despesas, 0);

  const series12m = buildClientMonthlyCashFlowSeries(entries, 'c1', 12, '2026-04-10');
  assert.equal(series12m.length, 12);
});

test('buildClientFinancialBreakdown calculates totals, profit margin, and sorted categories', async () => {
  const { buildClientFinancialBreakdown } = await import('./companyMirror');
  const entries = [
    {
      id: 'e1',
      cli: 'c1',
      data: '2026-04-02',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Nota 101',
      valor: 8000,
    },
    {
      id: 'e2',
      cli: 'c1',
      data: '2026-04-05',
      tipo: 'entrada' as const,
      categoria: 'Receita Financeira',
      descricao: 'Rendimento',
      valor: 2000,
    },
    {
      id: 's1',
      cli: 'c1',
      data: '2026-04-06',
      tipo: 'saida' as const,
      categoria: 'Impostos e Guias',
      descricao: 'DAS',
      valor: 1500,
    },
    {
      id: 's2',
      cli: 'c1',
      data: '2026-04-07',
      tipo: 'saida' as const,
      categoria: 'Fornecedores / Mercadorias',
      descricao: 'Compra A',
      valor: 2500,
    },
  ];

  const summary = buildBookkeepingSummary(entries, 'c1', { period: 'mes' }, '2026-04-10');
  const breakdown = buildClientFinancialBreakdown(summary);

  assert.equal(breakdown.receita, 10000);
  assert.equal(breakdown.despesas, 4000);
  assert.equal(breakdown.lucro, 6000);
  assert.equal(breakdown.margemLucroPct, 60);
  assert.equal(breakdown.entradasCount, 2);
  assert.equal(breakdown.saidasCount, 2);
  assert.equal(breakdown.entradasPorCategoria[0].categoria, 'Vendas / Serviços');
  assert.equal(breakdown.entradasPorCategoria[0].percentual, 80);
  assert.equal(breakdown.saidasPorCategoria[0].categoria, 'Fornecedores / Mercadorias');
  assert.equal(breakdown.saidasPorCategoria[0].total, 2500);

  const zeroIncomeSummary = buildBookkeepingSummary(
    [entries[2]],
    'c1',
    { period: 'mes' },
    '2026-04-10',
  );
  const zeroBreakdown = buildClientFinancialBreakdown(zeroIncomeSummary);
  assert.equal(zeroBreakdown.receita, 0);
  assert.equal(zeroBreakdown.despesas, 1500);
  assert.equal(zeroBreakdown.lucro, -1500);
  assert.equal(zeroBreakdown.margemLucroPct, 0);
});

test('buildCompanyMirror and buildClientMonthlyCashFlowSeries handle late-month entries consistently', async () => {
  const { buildClientMonthlyCashFlowSeries } = await import('./companyMirror');
  const base = createSeededState();
  const state = {
    ...base,
    bookkeepingEntries: [
      {
        id: 'late-1',
        cli: 'modelo-c1',
        data: '2026-04-28',
        tipo: 'entrada' as const,
        categoria: 'Vendas / Serviços',
        descricao: 'Fechamento fim do mês',
        valor: 4200,
      },
      {
        id: 'late-2',
        cli: 'modelo-c1',
        data: '2026-05-05',
        tipo: 'entrada' as const,
        categoria: 'Vendas / Serviços',
        descricao: 'Previsão Maio',
        valor: 1500,
      },
    ],
  };

  const mirrorMes = buildCompanyMirror(state, 'modelo-c1', 'mes', '2026-04-10');
  assert.ok(mirrorMes);
  assert.equal(mirrorMes.receita, 4200);

  const seriesTodos = buildClientMonthlyCashFlowSeries(
    state.bookkeepingEntries,
    'modelo-c1',
    'todos',
    '2026-04-10',
  );
  assert.equal(seriesTodos.length, 6);
  assert.equal(seriesTodos[4].month, '2026-04');
  assert.equal(seriesTodos[4].receitas, 4200);
  assert.equal(seriesTodos[5].month, '2026-05');
  assert.equal(seriesTodos[5].receitas, 1500);
});

test('buildClientMonthlyCashFlowSeries handles BR dates, long spans, and out-of-window counts accurately', async () => {
  const { buildClientMonthlyCashFlowSeries, countClientBookkeepingOutsideMonths } = await import(
    './companyMirror'
  );
  const entries = [
    {
      id: 'old-1',
      cli: 'clube-61',
      data: '2014-01-10',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Registro antigo >10 anos',
      valor: 100,
    },
    {
      id: 'br-1',
      cli: 'clube-61',
      data: ' 15/11/2026 ',
      tipo: 'entrada' as const,
      categoria: 'Vendas / Serviços',
      descricao: 'Mensalidade sócios',
      valor: '1.500,50' as unknown as number,
    },
    {
      id: 'br-2',
      cli: 'clube-61',
      data: '2026-11-16',
      tipo: 'saida' as const,
      categoria: 'Despesas Operacionais',
      descricao: 'Manutenção',
      valor: 450.25,
    },
  ];

  const series6m = buildClientMonthlyCashFlowSeries(entries, 'clube-61', 6, '2026-11-17');
  assert.equal(series6m.length, 6);
  const nov = series6m.find((p) => p.month === '2026-11');
  assert.equal(nov?.receitas, 1500.5);
  assert.equal(nov?.despesas, 450.25);
  assert.equal(nov?.saldo, 1050.25);

  const outside = countClientBookkeepingOutsideMonths(
    entries,
    'clube-61',
    series6m.map((p) => p.month),
  );
  assert.equal(outside, 1);

  const seriesTodos = buildClientMonthlyCashFlowSeries(entries, 'clube-61', 'todos', '2026-11-17');
  assert.equal(seriesTodos[seriesTodos.length - 1].month, '2026-11');
  assert.equal(seriesTodos[seriesTodos.length - 1].receitas, 1500.5);
});
