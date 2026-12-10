import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeededState } from './finance';
import { buildReceiptDocumentData } from './pdfReceipt';
import {
  buildClientReceiptFromPortalBill,
  buildSettlementReceiptContextFromLedger,
  buildSettlementReceiptContextFromPortalBill,
  generateSettlementReceiptPdf,
  resolveNextOfficeReceiptNumber,
  resolveNextPortalReceiptNumber,
} from './settlementReceipt';
import { ClientFinancialBill, LedgerEntry } from '../types/apex';

test('resolveNextOfficeReceiptNumber and resolveNextPortalReceiptNumber increment sequentially per company', () => {
  const state = createSeededState();
  const office = resolveNextOfficeReceiptNumber({ rn: 14 }, '2026-12-08');
  assert.equal(office.numero, '0015/2026');
  assert.equal(office.nextRn, 15);

  const portalNum = resolveNextPortalReceiptNumber(
    {
      clientIssuedReceipts: [
        {
          id: 'r1',
          cli: 'c1',
          numero: '0001/2026',
          pagadorNome: 'Cliente A',
          descricao: 'Serviço',
          valor: 500,
          data: '2026-12-01',
          forma: 'Pix',
          criadoEm: 1,
        },
        {
          id: 'r2',
          cli: 'other-client',
          numero: '0009/2026',
          pagadorNome: 'Outro',
          descricao: 'Serviço',
          valor: 900,
          data: '2026-12-02',
          forma: 'Pix',
          criadoEm: 2,
        },
      ],
    },
    'c1',
    '2026-12-08',
  );
  assert.equal(portalNum, '0002/2026');
  assert.ok(state.c.length >= 2);
});

test('buildReceiptDocumentData uses correct cards and status labels for Contas a Pagar vs Contas a Receber', () => {
  const state = createSeededState();
  const extClient = state.c.find((c) => !c.isSelfOffice)!;

  const recEntry: LedgerEntry = {
    id: 'l-rec',
    tipo: 'r',
    desc: 'Mensalidade contábil',
    valor: 1500,
    venc: '2026-12-10',
    pago: '2026-12-08',
    forma: 'Pix',
    cli: extClient.id,
  };
  const recData = buildReceiptDocumentData(recEntry, extClient, state.config.prest, '0001/2026');
  assert.equal(recData.statusLabel, 'RECIBO');
  assert.equal(recData.emitterCardTitle, 'PRESTADOR DE SERVIÇO');
  assert.equal(recData.counterpartyCardTitle, 'RECEBEMOS DE');
  assert.ok(recData.filename.startsWith('Recibo-0001-2026-'));

  const payEntry: LedgerEntry = {
    id: 'l-pay',
    tipo: 'p',
    desc: 'Aluguel do escritório',
    valor: 2200,
    venc: '2026-12-13',
    pago: '2026-12-08',
    forma: 'Boleto',
    forn: 'Imobiliária Central',
    cli: 'apex-proprio',
  };
  const payData = buildReceiptDocumentData(payEntry, undefined, state.config.prest, '0002/2026', {
    avulsoPayer: { nome: 'Imobiliária Central' },
    direction: 'pagamento',
  });
  assert.equal(payData.statusLabel, 'RECIBO DE PAGAMENTO');
  assert.equal(payData.emitterCardTitle, 'PAGADOR / EMPRESA');
  assert.equal(payData.counterpartyCardTitle, 'PAGAMOS A (BENEFICIÁRIO)');
  assert.equal(payData.payer.name, 'Imobiliária Central');
  assert.ok(payData.filename.startsWith('Recibo-Pagamento-0002-2026-'));
});

test('generateSettlementReceiptPdf generates valid PDFs for all 4 flows (Admin Receber/Pagar and Portal Receber/Pagar)', async () => {
  const state = createSeededState();
  const extClient = state.c.find((c) => !c.isSelfOffice)!;
  const selfOffice = state.c.find((c) => c.isSelfOffice)!;

  // 1. Admin Receber
  const adminRec: LedgerEntry = {
    id: 'admin-r',
    tipo: 'r',
    desc: 'Honorários mensais',
    valor: 650,
    venc: '2026-12-10',
    pago: '2026-12-08',
    forma: 'Pix',
    cli: extClient.id,
    rnum: '0010/2026',
  };
  const ctxAdminRec = buildSettlementReceiptContextFromLedger(state, adminRec);
  const pdfAdminRec = await generateSettlementReceiptPdf(state, ctxAdminRec);
  const bytesAdminRec = new Uint8Array(await pdfAdminRec.blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytesAdminRec.slice(0, 5)), '%PDF-');
  assert.ok(pdfAdminRec.manualSignaturePlacement.page === 1);

  // 2. Admin Pagar (APEX)
  const adminPay: LedgerEntry = {
    id: 'admin-p',
    tipo: 'p',
    desc: 'Aluguel sede APEX',
    valor: 2200,
    venc: '2026-12-13',
    pago: '2026-12-08',
    forma: 'Boleto',
    forn: 'Imobiliária Central',
    cli: selfOffice.id,
    rnum: '0011/2026',
  };
  const ctxAdminPay = buildSettlementReceiptContextFromLedger(state, adminPay);
  assert.equal(ctxAdminPay.direction, 'pagamento');
  assert.equal(ctxAdminPay.counterpartyName, 'Imobiliária Central');
  const pdfAdminPay = await generateSettlementReceiptPdf(state, ctxAdminPay);
  const bytesAdminPay = new Uint8Array(await pdfAdminPay.blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytesAdminPay.slice(0, 5)), '%PDF-');

  // 3. Portal Client Bill Receber (External Client strictly isolated)
  const portalRecBill: ClientFinancialBill = {
    id: 'pb-rec-1',
    cli: extClient.id,
    tipo: 'receber',
    descricao: 'Venda de mercadorias NF 101',
    contraparte: 'Comprador Alpha Ltda',
    categoria: 'Vendas de Produtos',
    valor: 1200,
    vencimento: '2026-12-12',
    pagoEm: '2026-12-08',
    formaPagamento: 'Pix',
  };
  const clientRecObj = buildClientReceiptFromPortalBill(portalRecBill, extClient, '0001/2026', {
    date: '2026-12-08',
    forma: 'Pix',
  });
  assert.equal(clientRecObj.cli, extClient.id);
  assert.equal(clientRecObj.pagadorNome, 'Comprador Alpha Ltda');

  const ctxPortalRec = buildSettlementReceiptContextFromPortalBill(state, portalRecBill, extClient, {
    receiptNumber: '0001/2026',
  });
  const pdfPortalRec = await generateSettlementReceiptPdf(state, ctxPortalRec);
  const bytesPortalRec = new Uint8Array(await pdfPortalRec.blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytesPortalRec.slice(0, 5)), '%PDF-');

  // 4. Portal Client Bill Pagar (External Client strictly isolated)
  const portalPayBill: ClientFinancialBill = {
    id: 'pb-pay-1',
    cli: extClient.id,
    tipo: 'pagar',
    descricao: 'Compra de embalagens',
    contraparte: 'Distribuidora Sul',
    categoria: 'Fornecedores / Estoque',
    valor: 450,
    vencimento: '2026-12-15',
    pagoEm: '2026-12-08',
    formaPagamento: 'Transferência Bancária',
  };
  const ctxPortalPay = buildSettlementReceiptContextFromPortalBill(state, portalPayBill, extClient, {
    receiptNumber: '0002/2026',
  });
  assert.equal(ctxPortalPay.direction, 'pagamento');
  assert.equal(ctxPortalPay.issuerCompany?.id, extClient.id);
  const pdfPortalPay = await generateSettlementReceiptPdf(state, ctxPortalPay);
  const bytesPortalPay = new Uint8Array(await pdfPortalPay.blob.arrayBuffer());
  assert.equal(new TextDecoder().decode(bytesPortalPay.slice(0, 5)), '%PDF-');
  assert.ok(pdfPortalPay.filename.startsWith('Recibo-Pagamento-'));
});
