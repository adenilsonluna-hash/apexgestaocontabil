import test from 'node:test';
import assert from 'node:assert/strict';
import { ClientFinancialBill } from '../types/apex';
import {
  buildClientSettlementAuditRecords,
  filterClientSettlementAuditRecords,
  formatSettlementTimestampBr,
  resolvePortalSettlementActor,
  summarizeClientSettlementAudit,
} from './clientSettlementAudit';
import { resolveNextPortalReceiptNumber } from './settlementReceipt';
import { SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX } from './receivablesSync';

const sampleBills: ClientFinancialBill[] = [
  {
    id: `${SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX}l1`,
    cli: 'cli-a',
    tipo: 'pagar',
    descricao: 'Honorários Contábeis 12/2026',
    contraparte: 'APEX Inteligência Empresarial',
    categoria: 'Honorários Contábeis',
    valor: 1500,
    valorPago: 1500,
    vencimento: '2026-12-10',
    pagoEm: '2026-12-09',
    formaPagamento: 'Pix',
    baixadoPor: 'Mário Silva (USR-0001)',
    baixadoEmIso: '2026-12-09T14:35:00.000Z',
    reciboNumero: '0012/2026',
    baixas: [
      {
        id: 'bx-1',
        data: '2026-12-09',
        valor: 1500,
        forma: 'Pix',
        baixadoPor: 'Mário Silva (USR-0001)',
        baixadoEmIso: '2026-12-09T14:35:00.000Z',
        reciboNumero: '0012/2026',
      },
    ],
  },
  {
    id: 'bill-rec-partial',
    cli: 'cli-a',
    tipo: 'receber',
    descricao: 'Consultoria Empresarial NF-104',
    contraparte: 'Cliente Ômega Ltda',
    categoria: 'Serviços',
    valor: 2000,
    valorPago: 1200,
    vencimento: '2026-12-15',
    formaPagamento: 'Transferência',
    baixas: [
      {
        id: 'bx-2',
        data: '2026-12-05',
        valor: 700,
        forma: 'Pix',
        baixadoPor: 'Ana Souza (USR-0002)',
        baixadoEmIso: '2026-12-05T10:15:00.000Z',
        reciboNumero: '0010/2026',
      },
      {
        id: 'bx-3',
        data: '2026-12-10',
        valor: 500,
        forma: 'Boleto',
        baixadoPor: 'Mário Silva (USR-0001)',
        baixadoEmIso: '2026-12-10T16:45:00.000Z',
        reciboNumero: '0014/2026',
      },
    ],
  },
  {
    id: 'bill-cancelled',
    cli: 'cli-a',
    tipo: 'pagar',
    descricao: 'Despesa cancelada',
    categoria: 'Outros',
    valor: 300,
    valorPago: 300,
    vencimento: '2026-12-01',
    pagoEm: '2026-12-01',
    canceladoEm: '2026-12-02',
    baixadoPor: 'Mário Silva (USR-0001)',
  },
  {
    id: 'bill-other-company',
    cli: 'cli-b',
    tipo: 'receber',
    descricao: 'Venda Empresa B (isolamento)',
    contraparte: 'Comprador B',
    categoria: 'Vendas',
    valor: 9999,
    valorPago: 9999,
    vencimento: '2026-12-08',
    pagoEm: '2026-12-08',
    baixadoPor: 'Carlos Externo (USR-0099)',
    baixadoEmIso: '2026-12-08T11:00:00.000Z',
    reciboNumero: '0099/2026',
  },
  {
    id: 'bill-open',
    cli: 'cli-a',
    tipo: 'receber',
    descricao: 'Mensalidade ainda em aberto',
    categoria: 'Serviços',
    valor: 800,
    vencimento: '2026-12-20',
  },
];

test('buildClientSettlementAuditRecords isolates strictly by clientId, excludes cancelled/open bills, and sorts newest first', () => {
  const records = buildClientSettlementAuditRecords(sampleBills, 'cli-a');
  assert.equal(records.length, 3);

  // Newest first: bx-3 (2026-12-10), then bx-1 (2026-12-09), then bx-2 (2026-12-05)
  assert.equal(records[0].settlementId, 'bx-3');
  assert.equal(records[0].baixadoPor, 'Mário Silva (USR-0001)');
  assert.equal(records[0].valorBaixado, 500);
  assert.equal(records[0].isParcial, true);
  assert.equal(records[0].reciboNumero, '0014/2026');

  assert.equal(records[1].settlementId, 'bx-1');
  assert.equal(records[1].origem, 'contrato_apex');
  assert.equal(records[1].isParcial, false);
  assert.equal(records[1].tipo, 'pagar');

  assert.equal(records[2].settlementId, 'bx-2');
  assert.equal(records[2].baixadoPor, 'Ana Souza (USR-0002)');
  assert.equal(records[2].tipo, 'receber');

  // Strict company isolation: cli-b records must never leak
  assert.equal(
    records.some((r) => r.clientId === 'cli-b'),
    false,
  );
});

test('filterClientSettlementAuditRecords and summarizeClientSettlementAudit filter by type, user, and search query', () => {
  const records = buildClientSettlementAuditRecords(sampleBills, 'cli-a');

  const onlyPagar = filterClientSettlementAuditRecords(records, { tipo: 'pagar' });
  assert.equal(onlyPagar.length, 1);
  assert.equal(onlyPagar[0].valorBaixado, 1500);

  const onlyAna = filterClientSettlementAuditRecords(records, {
    usuario: 'Ana Souza (USR-0002)',
  });
  assert.equal(onlyAna.length, 1);
  assert.equal(onlyAna[0].reciboNumero, '0010/2026');

  const byReceipt = filterClientSettlementAuditRecords(records, { search: '0014/2026' });
  assert.equal(byReceipt.length, 1);
  assert.equal(byReceipt[0].settlementId, 'bx-3');

  const summary = summarizeClientSettlementAudit(records);
  assert.equal(summary.totalCount, 3);
  assert.equal(summary.pagarCount, 1);
  assert.equal(summary.pagarTotal, 1500);
  assert.equal(summary.receberCount, 2);
  assert.equal(summary.receberTotal, 1200);
  assert.equal(summary.totalValor, 2700);
  assert.deepEqual(summary.usuarios, [
    'Ana Souza (USR-0002)',
    'Mário Silva (USR-0001)',
  ]);
});

test('formatSettlementTimestampBr and resolvePortalSettlementActor handle ISO dates, fallbacks, and user labels', () => {
  const formattedIso = formatSettlementTimestampBr('2026-12-09T14:35:00.000Z', '2026-12-09');
  assert.match(formattedIso, /^\d{2}\/\d{2}\/2026 às \d{2}:\d{2}$/);

  assert.equal(formatSettlementTimestampBr(undefined, '2026-12-09'), '09/12/2026');
  assert.equal(formatSettlementTimestampBr(undefined, undefined), '—');

  assert.equal(
    resolvePortalSettlementActor('Mário Silva (USR-0001)', { nome: 'Empresa Alfa' }),
    'Mário Silva (USR-0001)',
  );
  assert.equal(
    resolvePortalSettlementActor('', { nome: 'Empresa Alfa' }),
    'Empresa Alfa (Portal)',
  );
});

test('resolveNextPortalReceiptNumber guarantees sequential unique receipt numbers across payables and receivables', () => {
  const next = resolveNextPortalReceiptNumber(
    {
      clientIssuedReceipts: [],
      clientFinancialBills: sampleBills,
    },
    'cli-a',
    '2026-12-11',
  );
  // Highest receipt number for cli-a in sampleBills is 0014/2026 (cli-b has 0099/2026 which must be ignored)
  assert.equal(next, '0015/2026');
});
