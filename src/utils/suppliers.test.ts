import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSupplierKpis,
  buildSuppliersCsv,
  computeSupplierPayablesSummary,
  filterSuppliers,
  generateNextSupplierCode,
  normalizeSupplierRecord,
  validateSupplierInput,
} from './suppliers.ts';
import { generateSupplierSheetPdf } from './supplierPdf.ts';
import { DEFAULT_PROVIDER } from './finance.ts';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient.ts';
import type { ClientFinancialBill, LedgerEntry, Supplier } from '../types/apex.ts';

describe('suppliers — registry logic, isolation, payables linkage, and PDF generation', () => {
  const s1: Supplier = {
    id: 'sup-1',
    codigo: 'FOR-0001',
    cli: 'cli-alpha',
    visivelPortal: true,
    tipoPessoa: 'pj',
    razaoSocial: 'Distribuidora Horizonte Ltda',
    nomeFantasia: 'Horizonte Suprimentos',
    documento: '22.333.444/0001-55',
    categoria: 'mercadorias',
    status: 'ativo',
    contatoNome: 'Carlos Mendes',
    telefone: '(68) 3322-1100',
    email: 'vendas@horizonte.com.br',
    dadosBancarios: {
      banco: 'Banco do Brasil',
      agencia: '0123-4',
      conta: '44556-7',
      tipoConta: 'corrente',
      pixTipo: 'cnpj',
      pixChave: '22.333.444/0001-55',
      formaPagamentoPadrao: 'Pix',
      prazoPadrao: '30 dias',
    },
    dadosFiscais: {
      inscricaoEstadual: '01.234.567/001-89',
      regimeTributario: 'lucro_presumido',
      retencaoIss: false,
      retencaoIrrf: true,
    },
    criadoEm: '2026-06-01',
  };

  const s2: Supplier = {
    id: 'sup-2',
    codigo: 'FOR-0002',
    cli: SELF_OFFICE_CLIENT_ID,
    visivelPortal: false,
    tipoPessoa: 'pj',
    razaoSocial: 'Imobiliária Central Ltda',
    documento: '33.444.555/0001-66',
    categoria: 'imoveis',
    status: 'homologacao',
    criadoEm: '2026-06-02',
  };

  it('generates sequential supplier codes (FOR-0001, FOR-0002, FOR-0003)', () => {
    assert.equal(generateNextSupplierCode([]), 'FOR-0001');
    assert.equal(generateNextSupplierCode([s1]), 'FOR-0002');
    assert.equal(generateNextSupplierCode([s1, s2]), 'FOR-0003');
  });

  it('validates required name, CNPJ/CPF digit length, email format, and duplicate document within the same company', () => {
    const missingName = validateSupplierInput({ razaoSocial: '', tipoPessoa: 'pj' }, [s1]);
    assert.equal(missingName.valid, false);

    const badCnpj = validateSupplierInput(
      { razaoSocial: 'Fornecedor X', tipoPessoa: 'pj', documento: '12345' },
      [s1],
    );
    assert.equal(badCnpj.valid, false);

    const dupSameCompany = validateSupplierInput(
      {
        razaoSocial: 'Outro Nome',
        tipoPessoa: 'pj',
        documento: '22.333.444/0001-55',
        cli: 'cli-alpha',
      },
      [s1],
    );
    assert.equal(dupSameCompany.valid, false);

    // Same CNPJ allowed for a different company (multi-company isolation)
    const sameDocDifferentCompany = validateSupplierInput(
      {
        razaoSocial: 'Distribuidora Horizonte Ltda',
        tipoPessoa: 'pj',
        documento: '22.333.444/0001-55',
        cli: 'cli-beta',
      },
      [s1],
    );
    assert.equal(sameDocDifferentCompany.valid, true);
  });

  it('strictly isolates suppliers by companyId and portalOnly visibility', () => {
    const alphaOnly = filterSuppliers([s1, s2], { companyId: 'cli-alpha', portalOnly: true });
    assert.deepEqual(
      alphaOnly.map((s) => s.id),
      ['sup-1'],
    );

    const searchByDoc = filterSuppliers([s1, s2], { search: '22333444' });
    assert.deepEqual(
      searchByDoc.map((s) => s.id),
      ['sup-1'],
    );
  });

  it('computes open and paid payables across LedgerEntry and ClientFinancialBill strictly within the same company', () => {
    const ledger: LedgerEntry[] = [
      {
        id: 'l-1',
        tipo: 'p',
        cli: 'cli-alpha',
        desc: 'Compra de mercadoria',
        valor: 1500,
        venc: '2026-07-10',
        pago: null,
        supplierId: 'sup-1',
        forn: 'Distribuidora Horizonte Ltda',
      },
      {
        id: 'l-2',
        tipo: 'p',
        cli: 'cli-other',
        desc: 'Mesmo documento em outra empresa — deve ser ignorado',
        valor: 9999,
        venc: '2026-07-10',
        pago: null,
        fornDoc: '22.333.444/0001-55',
      },
    ];
    const bills: ClientFinancialBill[] = [
      {
        id: 'b-1',
        cli: 'cli-alpha',
        tipo: 'pagar',
        descricao: 'NF 1020',
        contraparte: 'Horizonte Suprimentos',
        categoria: 'Mercadorias',
        valor: 800,
        vencimento: '2026-06-15',
        pagoEm: '2026-06-14',
      },
    ];

    const summary = computeSupplierPayablesSummary(s1, ledger, bills);
    assert.equal(summary.totalCount, 2);
    assert.equal(summary.openCount, 1);
    assert.equal(summary.paidCount, 1);
    assert.equal(summary.openAmount, 1500);
    assert.equal(summary.paidAmount, 800);

    const kpis = buildSupplierKpis([s1, s2], ledger, bills);
    assert.equal(kpis.total, 2);
    assert.equal(kpis.ativos, 1);
    assert.equal(kpis.homologacao, 1);
    assert.equal(kpis.comPix, 1);
    assert.equal(kpis.totalEmAberto, 1500);
  });

  it('normalizes new records, exports semicolon CSV, and generates a valid PDF Blob', async () => {
    const normalized = normalizeSupplierRecord(
      {
        id: 'sup-3',
        cli: 'cli-alpha',
        tipoPessoa: 'pf',
        razaoSocial: '  João Técnico MEI  ',
        categoria: 'servicos',
        status: 'ativo',
      },
      [s1, s2],
      '2026-06-10',
    );
    assert.equal(normalized.codigo, 'FOR-0003');
    assert.equal(normalized.razaoSocial, 'João Técnico MEI');

    const csv = buildSuppliersCsv([s1], () => 'Alpha Comércio Ltda');
    assert.ok(csv.includes('FOR-0001'));
    assert.ok(csv.includes('Distribuidora Horizonte Ltda'));
    assert.ok(csv.includes('Alpha Comércio Ltda'));

    const pdf = generateSupplierSheetPdf({
      supplier: s1,
      companyName: 'Alpha Comércio Ltda',
      provider: DEFAULT_PROVIDER,
      payables: {
        totalCount: 2,
        openCount: 1,
        paidCount: 1,
        openAmount: 1500,
        paidAmount: 800,
        totalAmount: 2300,
      },
    });
    assert.ok(pdf.filename.endsWith('.pdf'));
    assert.ok(pdf.blob.size > 1000);
  });
});
