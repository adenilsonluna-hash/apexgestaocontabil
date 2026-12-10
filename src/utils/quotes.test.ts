import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClientAreaQuotePayload,
  buildQuoteSummaryStats,
  calculateQuoteTotals,
  computeQuoteValidUntil,
  getClientAreaOfficeQuotes,
  nextClientReceiptNumber,
  nextQuoteNumber,
  resolveEffectiveQuoteStatus,
} from './quotes';
import { Client, CommercialQuote } from '../types/apex';

test('calculateQuoteTotals computes subtotal, clamped discount, and net total accurately', () => {
  const totals = calculateQuoteTotals(
    [
      { id: '1', descricao: 'Serviço A', quantidade: 2, valorUnitario: 350.5 },
      { id: '2', descricao: 'Serviço B', quantidade: 1, valorUnitario: 299 },
    ],
    100,
  );
  assert.equal(totals.subtotal, 1000);
  assert.equal(totals.desconto, 100);
  assert.equal(totals.total, 900);

  // Discount larger than subtotal clamps cleanly to subtotal
  const clamped = calculateQuoteTotals(
    [{ id: '1', descricao: 'Item', quantidade: 1, valorUnitario: 200 }],
    500,
  );
  assert.equal(clamped.desconto, 200);
  assert.equal(clamped.total, 0);
});

test('nextQuoteNumber and nextClientReceiptNumber increment sequentially per year', () => {
  const sample: CommercialQuote[] = [
    {
      id: 'q1',
      numero: 'ORC-2026-0001',
      destinatarioNome: 'Cliente A',
      titulo: 'T1',
      itens: [],
      desconto: 0,
      subtotal: 100,
      total: 100,
      validadeDias: 15,
      dataEmissao: '2026-05-01',
      dataValidade: '2026-05-16',
      status: 'pendente',
      criadoEm: 1,
    },
    {
      id: 'q2',
      numero: 'ORC-2026-0007',
      destinatarioNome: 'Cliente B',
      titulo: 'T2',
      itens: [],
      desconto: 0,
      subtotal: 200,
      total: 200,
      validadeDias: 15,
      dataEmissao: '2026-05-02',
      dataValidade: '2026-05-17',
      status: 'aprovado',
      criadoEm: 2,
    },
  ];
  assert.equal(nextQuoteNumber(sample, 2026), 'ORC-2026-0008');
  assert.equal(nextQuoteNumber(sample, 2027), 'ORC-2027-0001');
  assert.equal(nextClientReceiptNumber(['0001/2026', '0004/2026'], 2026), '0005/2026');
});

test('computeQuoteValidUntil, resolveEffectiveQuoteStatus, and buildQuoteSummaryStats handle pendente, aprovado, cancelado, and expiration', () => {
  assert.equal(computeQuoteValidUntil('2026-05-10', 15), '2026-05-25');

  const quotes: CommercialQuote[] = [
    {
      id: '1',
      numero: 'ORC-2026-0001',
      destinatarioNome: 'A',
      titulo: 'Aprovado',
      itens: [],
      desconto: 0,
      subtotal: 1000,
      total: 1000,
      validadeDias: 10,
      dataEmissao: '2026-05-01',
      dataValidade: '2026-05-11',
      status: 'aprovado',
      criadoEm: 1,
    },
    {
      id: '2',
      numero: 'ORC-2026-0002',
      destinatarioNome: 'B',
      titulo: 'Cancelado',
      itens: [],
      desconto: 0,
      subtotal: 500,
      total: 500,
      validadeDias: 5,
      dataEmissao: '2026-05-01',
      dataValidade: '2026-05-06',
      status: 'cancelado',
      criadoEm: 2,
    },
    {
      id: '3',
      numero: 'ORC-2026-0003',
      destinatarioNome: 'C',
      titulo: 'Pendente em aberto',
      itens: [],
      desconto: 0,
      subtotal: 800,
      total: 800,
      validadeDias: 15,
      dataEmissao: '2026-05-15',
      dataValidade: '2026-05-30',
      status: 'pendente',
      criadoEm: 3,
    },
    {
      id: '4',
      numero: 'ORC-2026-0004',
      destinatarioNome: 'D',
      titulo: 'Pendente expirado',
      itens: [],
      desconto: 0,
      subtotal: 400,
      total: 400,
      validadeDias: 5,
      dataEmissao: '2026-05-01',
      dataValidade: '2026-05-06',
      status: 'pendente',
      criadoEm: 4,
    },
  ];

  assert.equal(resolveEffectiveQuoteStatus(quotes[0], '2026-05-20'), 'aprovado');
  assert.equal(resolveEffectiveQuoteStatus(quotes[1], '2026-05-20'), 'cancelado');
  assert.equal(resolveEffectiveQuoteStatus(quotes[2], '2026-05-20'), 'pendente');
  assert.equal(resolveEffectiveQuoteStatus(quotes[3], '2026-05-20'), 'expirado');

  const stats = buildQuoteSummaryStats(quotes, '2026-05-20');
  assert.equal(stats.totalCount, 4);
  assert.equal(stats.approvedCount, 1);
  assert.equal(stats.openCount, 1);
  assert.equal(stats.rejectedOrExpiredCount, 2);
  assert.equal(stats.approvedTotal, 1000);
  assert.equal(stats.pipelineTotal, 800);
  assert.equal(stats.conversionRate, 33);
});

test('buildClientAreaQuotePayload transitions draft to pendente, creates visible client doc, and getClientAreaOfficeQuotes filters strictly', () => {
  const client: Client = {
    id: 'cli-1',
    nome: 'Alfa Serviços Ltda',
    doc: '12.345.678/0001-99',
    tel: '(68) 99999-1111',
    email: 'alfa@empresa.com.br',
    end: 'Rua Central, 100',
  };

  const draft: CommercialQuote = {
    id: 'q-draft',
    numero: 'ORC-2026-0010',
    destinatarioNome: 'Alfa Serviços Ltda',
    titulo: 'Revisão Tributária Anual',
    itens: [{ id: 'i1', descricao: 'Revisão Tributária', quantidade: 1, valorUnitario: 1950 }],
    desconto: 0,
    subtotal: 1950,
    total: 1950,
    validadeDias: 15,
    dataEmissao: '2026-05-20',
    dataValidade: '2026-06-04',
    status: 'rascunho',
    criadoEm: 100,
  };

  const { updatedQuote, documentItem } = buildClientAreaQuotePayload({
    quote: draft,
    targetClient: client,
    docId: 'doc-orc-1',
    aid: 'blob-1',
    url: 'blob:test',
    size: 45200,
    actorName: 'Administrador',
    sentAtMs: 500,
    today: '2026-05-20',
  });

  assert.equal(updatedQuote.cli, 'cli-1');
  assert.equal(updatedQuote.status, 'pendente');
  assert.equal(updatedQuote.enviadoParaAreaCliente, true);
  assert.equal(updatedQuote.enviadoParaAreaClientePor, 'Administrador');
  assert.equal(updatedQuote.docAreaClienteId, 'doc-orc-1');

  assert.equal(documentItem.id, 'doc-orc-1');
  assert.equal(documentItem.cli, 'cli-1');
  assert.equal(documentItem.cat, 'doc');
  assert.equal(documentItem.dir, 'e');
  assert.equal(documentItem.vis, true);
  assert.equal(documentItem.valor, 1950);
  assert.match(documentItem.nome, /ORC-2026-0010/);

  const visible = getClientAreaOfficeQuotes([updatedQuote, draft], 'cli-1');
  assert.equal(visible.length, 1);
  assert.equal(visible[0].id, 'q-draft');
  assert.equal(getClientAreaOfficeQuotes([updatedQuote], 'cli-other').length, 0);
});

test('generateCommercialQuotePdf produces valid A4 PDFs across all 5 standardized models', async () => {
  const { generateCommercialQuotePdf } = await import('./quotePdf');
  const { COMMERCIAL_DOCUMENT_MODEL_LIST } = await import('./receiptModels');
  const { DEFAULT_PROVIDER } = await import('./finance');

  const sampleQuote: CommercialQuote = {
    id: 'q-pdf-1',
    numero: 'ORC-2026-0010',
    destinatarioNome: '57.049.990 NERY WILLIAM DIAS GUIMARAES',
    destinatarioDoc: '57.049.990/0001-70',
    destinatarioEnd: 'Rua Afonso Pena, nº 1050, Bairro 25 de Agosto',
    destinatarioEmail: 'NERY82904@GMAIL.COM',
    destinatarioTel: '(68) 9999-0991',
    titulo: 'Transformação MEI para LTDA e Balanço Patrimonial',
    itens: [
      { id: '1', descricao: 'Processo de transformação da empresa MEI para LTDA UNIPESSOAL', quantidade: 1, valorUnitario: 1500 },
      { id: '2', descricao: 'Elaboração de Balanço Patrimonial e registro na JUCEAC', quantidade: 1, valorUnitario: 2000 },
    ],
    desconto: 0,
    subtotal: 3500,
    total: 3500,
    validadeDias: 30,
    dataEmissao: '2026-05-26',
    dataValidade: '2026-06-25',
    status: 'pendente',
    criadoEm: Date.now(),
  };

  const filenames = new Set<string>();
  for (const model of COMMERCIAL_DOCUMENT_MODEL_LIST) {
    const res = await generateCommercialQuotePdf(sampleQuote, DEFAULT_PROVIDER, {
      variant: model.id,
    });
    assert.ok(res.blob.size > 500, `Expected valid A4 PDF for ${model.id}`);
    filenames.add(res.filename);
    assert.ok(res.signatureGapMm >= 22, `Expected expanded quote signature gap >= 22mm, got ${res.signatureGapMm}mm`);
    assert.deepEqual(res.backgroundRgb, model.pageBg);
    const centerPct =
      res.manualSignaturePlacement.xPercent + res.manualSignaturePlacement.widthPercent / 2;
    assert.ok(
      Math.abs(centerPct - 50) < 0.5,
      `Expected horizontally centered quote manual signature at 50%, got ${centerPct}%`,
    );
    const rawPdf = await res.blob.text();
    const match = rawPdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*\]/);
    assert.ok(match, 'Quote PDF must include a MediaBox');
    assert.ok(Number(match[2]) > Number(match[1]), 'Quote PDF must be portrait A4');
  }
  assert.equal(filenames.size, 5, 'Every standardized quote model should produce a distinct filename');

  // Legacy 'branco' maps cleanly to 'fundo_branco'
  const legacyBranco = await generateCommercialQuotePdf(sampleQuote, DEFAULT_PROVIDER, {
    variant: 'branco',
  });
  assert.ok(legacyBranco.filename.endsWith('-fundo_branco.pdf'));
});


