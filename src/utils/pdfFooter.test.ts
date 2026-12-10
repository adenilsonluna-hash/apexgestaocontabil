import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PDF_FOOTER,
  normalizePdfFooterConfig,
  resolvePdfFooterLines,
} from './pdfFooter';
import { createSeededState, DEFAULT_PROVIDER } from './finance';
import { buildBackupJson, normalizeAppState, parseBackupJson } from './storage';
import { calculateBalanceSheet } from './accounting';
import { generateAccountingReportPdf } from './accountingPdf';
import { buildReceiptDocumentData, generateReceiptPdf } from './pdfReceipt';
import { buildComprehensiveReportsSnapshot } from './reports';
import { generateReportPdf } from './reportsPdf';
import { generatePayslipPdf } from './payslipPdf';
import { calculatePayroll } from './payrollCalc';

test('normalizePdfFooterConfig enforces defaults, bounds, and valid alignment', () => {
  const defaults = normalizePdfFooterConfig(undefined);
  assert.deepEqual(defaults, DEFAULT_PDF_FOOTER);

  const custom = normalizePdfFooterConfig({
    ativo: true,
    textoPrincipal: '  Rodape Oficial\nAPEX  ',
    textoSecundario: '  www.apex.com.br  ',
    exibirContato: false,
    exibirEndereco: true,
    exibirNumeracao: false,
    alinhamento: 'centro',
  });
  assert.equal(custom.textoPrincipal, 'Rodape Oficial APEX');
  assert.equal(custom.textoSecundario, 'www.apex.com.br');
  assert.equal(custom.exibirContato, false);
  assert.equal(custom.exibirEndereco, true);
  assert.equal(custom.exibirNumeracao, false);
  assert.equal(custom.alinhamento, 'centro');

  const invalidAlign = normalizePdfFooterConfig({
    alinhamento: 'invalido' as unknown as 'esquerda',
  });
  assert.equal(invalidAlign.alinhamento, 'esquerda');
});

test('resolvePdfFooterLines composes custom primary, secondary, contact, address, and disabled modes', () => {
  const withCustom = resolvePdfFooterLines(
    {
      ...DEFAULT_PROVIDER,
      pdfFooter: {
        ativo: true,
        textoPrincipal: 'APEX Contabilidade Consultiva',
        textoSecundario: 'Documento gerado eletronicamente',
        exibirContato: true,
        exibirEndereco: true,
        exibirNumeracao: true,
        alinhamento: 'centro',
      },
    },
    'Fallback Tecnico',
  );
  assert.equal(withCustom.enabled, true);
  assert.equal(withCustom.line1, 'APEX Contabilidade Consultiva');
  assert.ok(withCustom.line2.includes('Documento gerado eletronicamente'));
  assert.ok(withCustom.line2.includes(DEFAULT_PROVIDER.contato));
  assert.ok(withCustom.line2.includes('Rua Espírito Santo'));
  assert.equal(withCustom.alignment, 'centro');

  const withFallbackOnly = resolvePdfFooterLines(
    {
      ...DEFAULT_PROVIDER,
      pdfFooter: {
        ativo: true,
        textoPrincipal: '',
        textoSecundario: '',
        exibirContato: false,
        exibirEndereco: false,
        exibirNumeracao: true,
      },
    },
    'Recibo nº 0001 · Via do pagador',
  );
  assert.equal(withFallbackOnly.line1, 'Recibo nº 0001 · Via do pagador');
  assert.equal(withFallbackOnly.line2, '');

  const disabled = resolvePdfFooterLines(
    {
      ...DEFAULT_PROVIDER,
      pdfFooter: {
        ativo: false,
        textoPrincipal: 'Nao deve aparecer',
        textoSecundario: 'Tambem nao',
        exibirContato: true,
        exibirEndereco: true,
        exibirNumeracao: false,
      },
    },
    'Fallback Minimo',
  );
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.line1, 'Fallback Minimo');
  assert.equal(disabled.line2, '');
  assert.equal(disabled.showPageNumber, false);
});

test('normalizeAppState and JSON backup preserve custom provider pdfFooter settings', () => {
  const state = createSeededState();
  state.config.prest.pdfFooter = {
    ativo: true,
    textoPrincipal: 'RODAPE-EXCLUSIVO-APEX-2026',
    textoSecundario: 'CRC/AC 001245/O-9 · Confidencial',
    exibirContato: true,
    exibirEndereco: true,
    exibirNumeracao: true,
    alinhamento: 'direita',
  };

  const normalized = normalizeAppState(state);
  assert.equal(normalized.config.prest.pdfFooter?.textoPrincipal, 'RODAPE-EXCLUSIVO-APEX-2026');
  assert.equal(normalized.config.prest.pdfFooter?.alinhamento, 'direita');
  assert.equal(normalized.config.prest.pdfFooter?.exibirEndereco, true);

  const json = buildBackupJson(normalized);
  const parsed = parseBackupJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(
      parsed.state.config.prest.pdfFooter?.textoPrincipal,
      'RODAPE-EXCLUSIVO-APEX-2026',
    );
    assert.equal(
      parsed.state.config.prest.pdfFooter?.textoSecundario,
      'CRC/AC 001245/O-9 · Confidencial',
    );
  }
});

test('custom pdfFooter is applied across Balanço, Recibo, Relatórios Gerenciais, and Holerite PDFs', async () => {
  const state = createSeededState();
  const customMain = 'RODAPE-PADRAO-APEX-CONTABIL';
  const customSub = 'AVISO-LEGAL-DOCUMENTO-ELETRONICO';
  const customProvider = {
    ...state.config.prest,
    pdfFooter: {
      ativo: true,
      textoPrincipal: customMain,
      textoSecundario: customSub,
      exibirContato: true,
      exibirEndereco: false,
      exibirNumeracao: true,
      alinhamento: 'esquerda' as const,
    },
  };

  const client = state.c[0];

  // 1. Balanço Patrimonial PDF
  const balanceSheet = calculateBalanceSheet(
    state.chartAccounts || [],
    state.journalEntries || [],
    client.id,
  );
  const balancePdf = generateAccountingReportPdf({
    kind: 'balanco',
    client,
    periodLabel: '2026',
    provider: customProvider,
    balanceSheet,
    includeTerms: true,
  });
  const balanceText = await balancePdf.blob.text();
  assert.ok(balancePdf.blob.size > 1500);
  assert.ok(balanceText.includes(customMain), 'Expected custom footer primary line in Balanço PDF');
  assert.ok(balanceText.includes(customSub), 'Expected custom footer secondary line in Balanço PDF');

  // 2. Recibo PDF + document data
  const ledgerEntry = state.l.find((item) => item.tipo === 'r') || state.l[0];
  const receiptData = buildReceiptDocumentData(ledgerEntry, client, customProvider, '0099');
  assert.equal(receiptData.footerLeft, customMain);
  assert.ok(receiptData.footerSubline?.includes(customSub));
  const receiptPdf = await generateReceiptPdf(ledgerEntry, client, customProvider, '0099');
  const receiptText = await receiptPdf.blob.text();
  assert.ok(receiptText.includes(customMain), 'Expected custom footer primary line in Recibo PDF');
  assert.ok(receiptText.includes(customSub), 'Expected custom footer secondary line in Recibo PDF');

  // 3. Relatórios Gerenciais PDF
  const snapshot = buildComprehensiveReportsSnapshot(
    state,
    {
      period: '6',
      customStart: '',
      customEnd: '',
      personFilter: '',
      planFilter: '',
      methodFilter: '',
    },
    '2026-11-20',
  );
  const reportPdf = await generateReportPdf(snapshot, 'resumo', customProvider);
  const reportText = await reportPdf.blob.text();
  assert.ok(reportText.includes(customMain), 'Expected custom footer primary line in Relatório PDF');
  assert.ok(reportText.includes(customSub), 'Expected custom footer secondary line in Relatório PDF');

  // 4. Holerite PDF
  const employee = (state.hrEmployees || [])[0] || {
    nome: 'Colaborador Teste',
    cpf: '123.456.789-00',
    cargo: 'Analista Contabil',
    dataAdmissao: '2025-01-10',
    salario: 3200,
  };
  const calc = calculatePayroll({
    kind: 'mensal',
    salarioBase: employee.salario || 3200,
  });
  const payslipPdf = generatePayslipPdf({
    client,
    employee,
    competencia: '2026-11',
    calc,
    provider: customProvider,
  });
  const payslipText = await payslipPdf.blob.text();
  assert.ok(payslipText.includes(customMain), 'Expected custom footer primary line in Holerite PDF');
  assert.ok(payslipText.includes(customSub), 'Expected custom footer secondary line in Holerite PDF');
});
