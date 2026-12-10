import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import {
  buildCompanyConsolidatedPdfFilename,
  buildCompanyConsolidatedReport,
} from './companyConsolidatedReport';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';

test('buildCompanyConsolidatedPdfFilename builds clean ASCII slug with date', () => {
  const filename = buildCompanyConsolidatedPdfFilename(
    'Empresa Modelo Ltda (exemplo) — Ação & Gestão',
    '2026-11-25',
  );
  assert.equal(
    filename,
    'relatorio-consolidado-empresa-modelo-ltda-exemplo-acao-gestao-2026-11-25.pdf',
  );
});

test('buildCompanyConsolidatedReport fails closed when clientId is empty or unknown', () => {
  const state = createSeededState();
  assert.equal(buildCompanyConsolidatedReport(state, { clientId: '' }, '2026-11-25'), null);
  assert.equal(
    buildCompanyConsolidatedReport(state, { clientId: 'nao-existe' }, '2026-11-25'),
    null,
  );
});

test('buildCompanyConsolidatedReport isolates Cash Flow, Fiscal Obligations, and Honorários strictly per selected company', () => {
  const state = createSeededState();
  // Add a second isolated company with distinct cash flow, open guide, and contract
  state.c.push({
    id: 'cli-beta',
    nome: 'Beta Comércio LTDA',
    doc: '98.765.432/0001-10',
    regime: 'lucro_presumido',
    st: 'ativo',
  });
  state.bookkeepingEntries = [
    ...(state.bookkeepingEntries || []),
    {
      id: 'bk-beta-1',
      cli: 'cli-beta',
      data: '2026-11-15',
      tipo: 'entrada',
      categoria: 'Venda Atacado Beta',
      descricao: 'Venda Beta',
      forma: 'Pix',
      valor: 50000,
      origem: 'escritorio',
    },
  ];
  state.m.push({
    id: 'm-beta',
    cli: 'cli-beta',
    pl: 'plano-start',
    desc: 'Honorários Beta',
    valor: 3200,
    dia: 15,
  });
  state.d.push({
    id: 'guia-modelo-1',
    cli: 'modelo-c1',
    nome: 'Guia DAS 11-2026.pdf',
    aid: 'aid-guia-1',
    url: '',
    tam: 12000,
    cat: 'guia',
    tp: 'das',
    dir: 'e',
    data: '2026-11-10',
    venc: '2026-11-20',
    valor: 890,
    gst: 'p',
    vis: true,
  });
  state.d.push({
    id: 'guia-beta-1',
    cli: 'cli-beta',
    nome: 'Guia ISS Beta.pdf',
    aid: 'aid-guia-beta',
    url: '',
    tam: 12000,
    cat: 'guia',
    tp: 'iss',
    dir: 'e',
    data: '2026-11-10',
    venc: '2026-11-20',
    valor: 9999,
    gst: 'p',
    vis: true,
  });

  const repModelo = buildCompanyConsolidatedReport(
    state,
    { clientId: 'modelo-c1', windowMonths: 6 },
    '2026-11-25',
  );
  assert.ok(repModelo);
  assert.equal(repModelo.client.id, 'modelo-c1');
  assert.equal(repModelo.cashFlow.trend.points.length, 6);
  // Must NOT include Beta's 50,000 cash flow entry
  assert.ok(repModelo.cashFlow.trend.totalEntradas < 40000);
  // Must include modelo-c1's open guide, NOT Beta's guide
  assert.ok(repModelo.fiscal.pendingItems.some((i) => i.nome === 'Guia DAS 11-2026.pdf'));
  assert.equal(
    repModelo.fiscal.pendingItems.some((i) => i.nome === 'Guia ISS Beta.pdf'),
    false,
  );
  // Must include modelo-c1's MRR (650), NOT Beta's 3200
  assert.equal(repModelo.honorarios.mrrContratual, 650);
  assert.equal(repModelo.honorarios.activeContractsCount, 1);

  const repApex12 = buildCompanyConsolidatedReport(
    state,
    { clientId: SELF_OFFICE_CLIENT_ID, windowMonths: 12 },
    '2026-11-25',
  );
  assert.ok(repApex12);
  assert.equal(repApex12.cashFlow.trend.points.length, 12);
  assert.equal(repApex12.honorarios.monthlyHistory.length, 12);
  assert.equal(
    repApex12.fiscal.pendingItems.some((i) => i.nome === 'Guia DAS 11-2026.pdf'),
    false,
  );
});
