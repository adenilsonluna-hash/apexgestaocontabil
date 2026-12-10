import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCashEntryFromSettledBill,
  filterClientBills,
  filterClientCashEntries,
  getClientActionablePendencies,
  summarizeClientBills,
  summarizeClientCashFlow,
} from './clientPortalWorkspace.ts';
import { createSeededState, DEFAULT_PERMISSIONS } from './finance.ts';
import type { BookkeepingEntry, Client, ClientFinancialBill } from '../types/apex.ts';

describe('clientPortalWorkspace — client-only pendencies & per-company financial isolation', () => {
  const clientA: Client = {
    id: 'cli-a',
    nome: 'Empresa Alpha Ltda',
    doc: '11.111.111/0001-11',
    email: 'alpha@empresa.com',
    tel: '(11) 99999-1111',
    end: 'Rua A, 100',
    cnae: '4712-1/00',
    regime: 'simples_nacional',
    st: 'ativo',
    pt: { on: true, p: { ...DEFAULT_PERMISSIONS } },
  };

  const clientB: Client = {
    id: 'cli-b',
    nome: 'Empresa Beta Ltda',
    doc: '22.222.222/0001-22',
    email: 'beta@empresa.com',
    tel: '(11) 99999-2222',
    end: 'Rua B, 200',
    cnae: '6201-5/01',
    regime: 'lucro_presumido',
    st: 'ativo',
    pt: { on: true, p: { ...DEFAULT_PERMISSIONS } },
  };

  it('returns ONLY client pendencies (like accountant document requests) and excludes internal office obligations', () => {
    const state = createSeededState();
    state.c = [clientA, clientB];
    state.d = [
      { id: 'd1', cli: 'cli-a', nome: 'Contrato.pdf', aid: 'a1', url: '', tam: 100, cat: 'doc', tp: 'constituicao', data: '2026-10-01', vis: true },
      { id: 'd2', cli: 'cli-a', nome: 'CNPJ.pdf', aid: 'a2', url: '', tam: 100, cat: 'doc', tp: 'cnpj', data: '2026-10-01', vis: true },
      { id: 'd3', cli: 'cli-a', nome: 'Alvara.pdf', aid: 'a3', url: '', tam: 100, cat: 'doc', tp: 'alvmun', data: '2026-10-01', vis: true },
      { id: 'd4', cli: 'cli-a', nome: 'Socios.pdf', aid: 'a4', url: '', tam: 100, cat: 'doc', tp: 'socios', data: '2026-10-01', vis: true },
      { id: 'd5', cli: 'cli-a', nome: 'Cert.pdf', aid: 'a5', url: '', tam: 100, cat: 'doc', tp: 'certdigital', data: '2026-10-01', vis: true },
    ];
    state.docRequests = [
      {
        id: 'dr-1',
        cli: 'cli-a',
        titulo: 'Extrato bancário de Outubro/2026',
        tipoId: 'outros',
        prazo: '2026-11-15',
        observacao: 'Enviar PDF completo do banco',
        status: 'pendente',
        criadoEm: '2026-11-01',
      },
      {
        id: 'dr-other',
        cli: 'cli-b',
        titulo: 'Documento confidencial da Empresa Beta',
        tipoId: 'outros',
        prazo: '2026-11-15',
        status: 'pendente',
        criadoEm: '2026-11-01',
      },
      {
        id: 'dr-done',
        cli: 'cli-a',
        titulo: 'Contrato já entregue',
        tipoId: 'outros',
        status: 'recebido',
        criadoEm: '2026-10-01',
      },
    ];
    state.companyChecklists = [
      {
        id: 'manual-office',
        clientId: 'cli-a',
        area: 'fiscal',
        descricao: 'Conferência interna SPED (escritório)',
        competencia: '2026-11',
        responsavel: 'Contador',
        status: 'pendente',
        origem: 'escritorio',
        visibilidade: 'compartilhado',
        conferencia: 'pendente_conferencia',
      },
      {
        id: 'manual-client',
        clientId: 'cli-a',
        area: 'documentos',
        descricao: 'Assinar procuração digital e devolver',
        competencia: '2026-11',
        prazo: '2026-11-28',
        responsavel: 'Contador',
        status: 'aguardando_cliente',
        origem: 'escritorio',
        visibilidade: 'compartilhado',
        conferencia: 'pendente_conferencia',
      },
    ];

    const pendencies = getClientActionablePendencies(state, clientA, '2026-11-24');

    // Must contain only the 2 client-actionable items for clientA
    assert.equal(pendencies.length, 2);
    assert.equal(pendencies[0].titulo, 'Extrato bancário de Outubro/2026');
    assert.equal(pendencies[0].isOverdue, true);
    assert.equal(pendencies[0].kind, 'solicitacao_contador');
    assert.equal(pendencies[1].titulo, 'Assinar procuração digital e devolver');
    assert.equal(pendencies[1].isOverdue, false);

    // Must NOT include any internal regime obligations (PGDAS-D, DEFIS, SPED, etc.) or clientB items
    assert.equal(
      pendencies.some((p) => /PGDAS|DEFIS|SPED|Beta|Conferência interna/i.test(p.titulo)),
      false,
    );
  });

  it('strictly isolates Entradas e Saídas (bookkeeping entries) per company', () => {
    const entries: BookkeepingEntry[] = [
      { id: 'e1', cli: 'cli-a', data: '2026-11-10', tipo: 'entrada', categoria: 'Vendas', descricao: 'Venda 01', valor: 1500, origem: 'empresa' },
      { id: 'e2', cli: 'cli-a', data: '2026-11-12', tipo: 'saida', categoria: 'Fornecedores', descricao: 'Compra 01', valor: 450, origem: 'empresa' },
      { id: 'e3', cli: 'cli-b', data: '2026-11-11', tipo: 'entrada', categoria: 'Vendas', descricao: 'Venda Beta', valor: 99000, origem: 'empresa' },
    ];

    const alphaEntries = filterClientCashEntries(entries, 'cli-a', '2026-11');
    assert.equal(alphaEntries.length, 2);
    assert.equal(alphaEntries.every((e) => e.cli === 'cli-a'), true);

    const summary = summarizeClientCashFlow(alphaEntries);
    assert.equal(summary.entradas, 1500);
    assert.equal(summary.saidas, 450);
    assert.equal(summary.saldo, 1050);
  });

  it('strictly isolates Contas a Pagar and Contas a Receber per company and syncs settlement to cash entry', () => {
    const bills: ClientFinancialBill[] = [
      { id: 'b1', cli: 'cli-a', tipo: 'pagar', descricao: 'Aluguel Loja', contraparte: 'Imob Sul', categoria: 'Aluguel e Ocupação', valor: 1800, vencimento: '2026-11-10', pagoEm: null, origem: 'empresa' },
      { id: 'b2', cli: 'cli-a', tipo: 'pagar', descricao: 'Internet Fibra', contraparte: 'Telecom', categoria: 'Energia, Água e Internet', valor: 200, vencimento: '2026-11-28', pagoEm: null, origem: 'empresa' },
      { id: 'b3', cli: 'cli-a', tipo: 'receber', descricao: 'Cliente João', contraparte: 'João Silva', categoria: 'Vendas a Prazo', valor: 3200, vencimento: '2026-11-26', pagoEm: null, origem: 'empresa' },
      { id: 'b4', cli: 'cli-b', tipo: 'pagar', descricao: 'Fornecedor Beta', contraparte: 'Beta Supply', categoria: 'Fornecedores', valor: 50000, vencimento: '2026-11-05', pagoEm: null, origem: 'empresa' },
    ];

    const alphaPayables = filterClientBills(bills, 'cli-a', 'pagar', 'todos', '2026-11-24');
    assert.equal(alphaPayables.length, 2);
    assert.equal(alphaPayables.every((b) => b.cli === 'cli-a'), true);

    const paySummary = summarizeClientBills(alphaPayables, '2026-11-24');
    assert.equal(paySummary.totalAberto, 2000);
    assert.equal(paySummary.totalVencido, 1800);
    assert.equal(paySummary.qtdVencido, 1);

    const alphaReceivables = filterClientBills(bills, 'cli-a', 'receber', 'todos', '2026-11-24');
    assert.equal(alphaReceivables.length, 1);
    assert.equal(alphaReceivables[0].valor, 3200);

    const syncedEntry = buildCashEntryFromSettledBill(alphaReceivables[0], '2026-11-24', 'cash-99');
    assert.equal(syncedEntry.cli, 'cli-a');
    assert.equal(syncedEntry.tipo, 'entrada');
    assert.equal(syncedEntry.valor, 3200);
    assert.equal(syncedEntry.origem, 'empresa');
  });
});
