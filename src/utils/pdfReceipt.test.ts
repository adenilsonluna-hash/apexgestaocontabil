import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReceiptDocumentData,
  generateReceiptPdf,
  RECEIPT_HALF_PAGE_HEIGHT_MM,
  RECEIPT_HALF_PAGE_WIDTH_MM,
} from './pdfReceipt';
import {
  COMMERCIAL_DOCUMENT_MODEL_LIST,
  normalizeCommercialDocumentModelId,
  numberToPtBrCurrencyWords,
  resolveCommercialDocumentModel,
} from './receiptModels';
import { createDefaultAccountantSeed, resolveDocumentAccountant } from './accountants';
import { DEFAULT_PROVIDER, createSeededState } from './finance';

test('commercial document system exposes exactly 5 standardized models with legacy normalization', () => {
  assert.equal(COMMERCIAL_DOCUMENT_MODEL_LIST.length, 5);
  assert.deepEqual(
    COMMERCIAL_DOCUMENT_MODEL_LIST.map((m) => m.id),
    ['padrao', 'classico', 'fundo_branco', 'colorido', 'executivo'],
  );
  assert.deepEqual(
    COMMERCIAL_DOCUMENT_MODEL_LIST.map((m) => m.label),
    ['Padrão', 'Clássico', 'Fundo Branco', 'Colorido', 'Executivo'],
  );
  assert.equal(normalizeCommercialDocumentModelId('branco'), 'fundo_branco');
  assert.equal(normalizeCommercialDocumentModelId('contabil_classico'), 'classico');
  assert.equal(normalizeCommercialDocumentModelId('unknown'), 'padrao');
  assert.equal(resolveCommercialDocumentModel('fundo_branco').isWhiteEconomy, true);
  assert.equal(resolveCommercialDocumentModel('colorido').tableHeaderFilled, true);
  assert.equal(resolveCommercialDocumentModel('executivo').headerStyle, 'executive_gold');
});

test('buildReceiptDocumentData avoids repeating contact, address, and description details', () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const entry = state.l.find((l) => l.tipo === 'r')!;
  const client = state.c.find((c) => c.id === entry.cli);

  const data = buildReceiptDocumentData(
    entry,
    client,
    DEFAULT_PROVIDER,
    '0042/2026',
    {
      amount: entry.valor,
      date: '2026-11-18',
      forma: 'Pix',
      variant: 'colorido',
    },
    accountant,
  );

  assert.ok(!data.footerLeft.includes(DEFAULT_PROVIDER.contato));
  assert.ok(!data.footerLeft.includes(DEFAULT_PROVIDER.email));
  assert.ok(!data.footerLeft.includes(DEFAULT_PROVIDER.endereco));
  assert.equal(data.footerSubline, null);
  assert.ok(!data.observationText.includes(entry.desc));
  assert.ok(!data.signature.roleLine.includes(DEFAULT_PROVIDER.nome));
  assert.ok(!data.signature.roleLine.includes(DEFAULT_PROVIDER.cpf));
  assert.equal(data.isPix, true);
  assert.equal(data.pixBeneficiaryLine, null);
});

test('buildReceiptDocumentData handles partial receipt metadata and distinct PIX holder', () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const entry = state.l.find((l) => l.tipo === 'r')!;
  const client = state.c.find((c) => c.id === entry.cli);
  const customProvider = {
    ...DEFAULT_PROVIDER,
    pixNome: 'APEX SERVICOS CONTABEIS LTDA',
  };

  const data = buildReceiptDocumentData(
    entry,
    client,
    customProvider,
    '0043/2026',
    {
      amount: 300,
      date: '2026-11-18',
      forma: 'Pix',
      remainingAfter: entry.valor - 300,
      variant: 'branco',
    },
    accountant,
  );

  assert.equal(data.variant, 'fundo_branco');
  assert.equal(data.statusLabel, 'RECIBO PARCIAL');
  assert.ok(data.service.subdescription?.includes('Baixa parcial'));
  assert.ok(data.pixBeneficiaryLine?.includes('APEX SERVICOS CONTABEIS LTDA'));
  assert.ok(data.filename.endsWith('-fundo_branco.pdf'));
});

test('generateReceiptPdf creates clean half-page unified receipts for all 5 standardized models', async () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const entry = state.l.find((l) => l.tipo === 'r')!;
  const client = state.c.find((c) => c.id === entry.cli);

  assert.equal(RECEIPT_HALF_PAGE_WIDTH_MM, 210);
  assert.equal(RECEIPT_HALF_PAGE_HEIGHT_MM, 148.5);

  const filenames = new Set<string>();
  for (const model of COMMERCIAL_DOCUMENT_MODEL_LIST) {
    const res = await generateReceiptPdf(
      entry,
      client,
      DEFAULT_PROVIDER,
      '0050/2026',
      { amount: entry.valor, date: '2026-11-18', forma: 'Pix', variant: model.id },
      accountant,
    );

    assert.ok(res.blob.size > 500, `Expected valid PDF blob for ${model.id}`);
    filenames.add(res.filename);
    assert.ok(
      res.signatureGapMm >= 18.0,
      `Expected expanded signature gap >= 18.0mm for ${model.id}, got ${res.signatureGapMm}mm`,
    );
    assert.deepEqual(res.backgroundRgb, model.pageBg);
    const centerPct =
      res.manualSignaturePlacement.xPercent + res.manualSignaturePlacement.widthPercent / 2;
    assert.ok(
      Math.abs(centerPct - 50) < 0.5,
      `Expected horizontally centered manual signature at 50% for ${model.id}, got ${centerPct}%`,
    );

    const rawPdf = await res.blob.text();
    const match = rawPdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([0-9.]+)\s+([0-9.]+)\s*\]/);
    assert.ok(match, 'Receipt PDF must include a MediaBox');
    const widthPt = Number(match[1]);
    const heightPt = Number(match[2]);
    assert.ok(widthPt > heightPt, `Expected landscape half-page receipt, got ${widthPt}x${heightPt}`);
    assert.ok(Math.abs(widthPt - 595.28) < 2, `Expected ~595.28pt width, got ${widthPt}`);
    assert.ok(Math.abs(heightPt - 420.94) < 2, `Expected ~420.94pt height, got ${heightPt}`);
  }
  assert.equal(filenames.size, 5, 'Every standardized model should produce a distinct filename');
});

test('buildReceiptDocumentData and generateReceiptPdf support avulso (unregistered) payer mode', async () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const avulsoEntry = {
    id: 'avulso-1',
    tipo: 'r' as const,
    desc: 'Consultoria contábil avulsa — Declaração IRPF',
    valor: 450,
    venc: '2026-11-18',
    pago: '2026-11-18',
    forma: 'Pix',
    cli: null,
  };

  const data = buildReceiptDocumentData(
    avulsoEntry,
    undefined,
    DEFAULT_PROVIDER,
    '0099/2026',
    {
      amount: 450,
      date: '2026-11-18',
      forma: 'Pix',
      variant: 'colorido',
      avulsoPayer: {
        nome: 'Carlos Eduardo Ferreira',
        doc: '123.456.789-00',
        tel: '(68) 99999-1111',
        email: 'carlos@exemplo.com',
        end: 'Rua Acre, 120 - Centro',
      },
    },
    accountant,
  );

  assert.equal(data.payer.name, 'Carlos Eduardo Ferreira');
  assert.equal(data.payer.docLine, 'CPF: 123.456.789-00');
  assert.ok(data.payer.contactLine?.includes('(68) 99999-1111'));
  assert.equal(data.payer.addressLine, 'Rua Acre, 120 - Centro');
  assert.ok(data.filename.includes('Carlos-Eduardo-Ferreira'));

  const pdfRes = await generateReceiptPdf(
    avulsoEntry,
    undefined,
    DEFAULT_PROVIDER,
    '0099/2026',
    {
      amount: 450,
      date: '2026-11-18',
      forma: 'Pix',
      variant: 'fundo_branco',
      avulsoPayer: { nome: 'Carlos Eduardo Ferreira', doc: '123.456.789-00' },
    },
    accountant,
  );
  assert.ok(pdfRes.blob.size > 500);
  assert.ok(pdfRes.filename.endsWith('-fundo_branco.pdf'));
});

test('numberToPtBrCurrencyWords converts Brazilian currency values accurately', () => {
  assert.equal(numberToPtBrCurrencyWords(0), 'zero reais');
  assert.equal(numberToPtBrCurrencyWords(1), 'um real');
  assert.equal(numberToPtBrCurrencyWords(340), 'trezentos e quarenta reais');
  assert.equal(numberToPtBrCurrencyWords(1000), 'mil reais');
  assert.equal(
    numberToPtBrCurrencyWords(1250.5),
    'mil duzentos e cinquenta reais e cinquenta centavos',
  );
  assert.equal(numberToPtBrCurrencyWords(0.75), 'setenta e cinco centavos');
  assert.equal(numberToPtBrCurrencyWords(2000000), 'dois milhões de reais');
});

test('resolveCommercialDocumentModel applies custom highlight color cleanly across all 5 models', () => {
  const violet = '#6D28D9';
  const classico = resolveCommercialDocumentModel('classico', 'padrao', violet);
  assert.equal(classico.accentHex, violet);
  assert.equal(classico.pixAccentHex, violet);
  assert.equal(classico.pageBgHex, '#FDFBF6');

  const fundoBranco = resolveCommercialDocumentModel('fundo_branco', 'padrao', violet);
  assert.equal(fundoBranco.accentHex, violet);
  assert.equal(fundoBranco.pageBgHex, '#FFFFFF');
  assert.equal(fundoBranco.softSurfaceHex, '#FFFFFF');

  const colorido = resolveCommercialDocumentModel('colorido', 'padrao', violet);
  assert.equal(colorido.primaryHex, violet);
  assert.equal(colorido.totalBgHex, violet);
  assert.notEqual(colorido.pageBgHex, '#FFFFFF');

  const executivo = resolveCommercialDocumentModel('executivo', 'padrao', violet);
  assert.equal(executivo.accentHex, violet);
  assert.equal(executivo.primaryHex, '#0B1F40');
});

