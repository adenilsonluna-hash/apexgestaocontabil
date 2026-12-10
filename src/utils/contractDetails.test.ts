import assert from 'node:assert/strict';
import test from 'node:test';
import { Contract, DocumentItem } from '../types/apex';
import {
  buildContractRenewalRecord,
  getAttachableClientDocuments,
  getContractLinkedDocuments,
  getContractRenewalHistory,
} from './contractDetails';
import {
  ensureContractsHaveUniqueCodes,
  generateNextContractCode,
  matchesContractQuickCodeFilter,
} from './entityCodes';

test('generateNextContractCode and ensureContractsHaveUniqueCodes guarantee unique CTR-XXXX codes', () => {
  assert.equal(generateNextContractCode([]), 'CTR-0001');
  assert.equal(
    generateNextContractCode([{ codigo: 'CTR-0001' }, { codigo: 'CTR-0004' }]),
    'CTR-0005',
  );

  const contracts: Contract[] = [
    { id: 'c1', cli: 'cli1', pl: 'p1', desc: 'A', valor: 500, dia: 10 },
    { id: 'c2', codigo: 'CTR-0001', cli: 'cli2', pl: 'p1', desc: 'B', valor: 700, dia: 10 },
    { id: 'c3', codigo: 'CTR-0001', cli: 'cli3', pl: 'p1', desc: 'C', valor: 900, dia: 10 },
  ];

  const normalized = ensureContractsHaveUniqueCodes(contracts);
  const codes = normalized.map((c) => c.codigo);
  assert.equal(new Set(codes).size, 3);
  assert.ok(codes.every((code) => /^CTR-\d{4}$/.test(code || '')));
});

test('matchesContractQuickCodeFilter matches exclusively by auto-generated unique codes and rejects free text', () => {
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', ''), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'CTR-0001'), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'ctr-1'), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'CLI-0002'), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'cli-2'), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'EMP-0002'), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', '1'), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', '2'), true);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'CTR-0002'), false);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'CLI-0001'), false);
  // Free text like client or plan names must NOT match
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'Cliente Modelo'), false);
  assert.equal(matchesContractQuickCodeFilter('CTR-0001', 'CLI-0002', 'Start'), false);
});

test('getContractLinkedDocuments resolves direct links, signed PDFs, and audit dossiers only for the target contract', () => {
  const contract: Contract = {
    id: 'ctr-1',
    codigo: 'CTR-0001',
    cli: 'cli-1',
    pl: 'plan-1',
    desc: 'Mensalidade',
    valor: 650,
    dia: 10,
    assinaturaDigital: {
      protocolo: 'PROT-1',
      status: 'assinado',
      token: 'tok-1',
      solicitadoEmIso: '2026-10-01T10:00:00Z',
      solicitadoPor: 'Admin',
      signatarioNome: 'Maria',
      signedDocId: 'doc-signed',
      auditDocId: 'doc-audit',
    },
  };

  const docs: DocumentItem[] = [
    { id: 'doc-direct', cli: 'cli-1', contractId: 'ctr-1', nome: 'Aditivo.pdf', aid: 'a1', url: '', tam: 100, data: '2026-11-10' },
    { id: 'doc-signed', cli: 'cli-1', nome: 'Contrato_Assinado.pdf', aid: 'a2', url: '', tam: 200, data: '2026-10-02' },
    { id: 'doc-audit', cli: 'cli-1', nome: 'Dossie_Assinatura.pdf', aid: 'a3', url: '', tam: 150, data: '2026-10-02' },
    { id: 'doc-other-ctr', cli: 'cli-1', contractId: 'ctr-2', nome: 'Outro_Contrato.pdf', aid: 'a4', url: '', tam: 100, data: '2026-11-12' },
    { id: 'doc-unlinked', cli: 'cli-1', nome: 'Alvara.pdf', aid: 'a5', url: '', tam: 100, data: '2026-11-05' },
  ];

  const linked = getContractLinkedDocuments(contract, docs);
  assert.equal(linked.length, 3);
  assert.deepEqual(
    linked.map((x) => x.doc.id).sort(),
    ['doc-audit', 'doc-direct', 'doc-signed'],
  );

  const attachable = getAttachableClientDocuments(contract, docs);
  assert.equal(attachable.some((d) => d.id === 'doc-unlinked'), true);
  assert.equal(attachable.some((d) => d.id === 'doc-direct'), false);
});

test('getContractRenewalHistory sorts newest renewals first', () => {
  const contract: Contract = {
    id: 'ctr-1',
    cli: 'cli-1',
    pl: 'plan-1',
    desc: 'Mensalidade',
    valor: 650,
    dia: 10,
    renovacoes: [
      buildContractRenewalRecord({
        id: 'r1',
        data: '2025-11-01',
        mesesAdicionados: 12,
        vigenciaAnterior: '2025-11-10',
        novaVigencia: '2026-11-10',
        valorMensal: 600,
      }),
      buildContractRenewalRecord({
        id: 'r2',
        data: '2026-11-01',
        mesesAdicionados: 12,
        vigenciaAnterior: '2026-11-10',
        novaVigencia: '2027-11-10',
        valorMensal: 650,
      }),
    ],
  };

  const history = getContractRenewalHistory(contract);
  assert.deepEqual(
    history.map((h) => h.id),
    ['r2', 'r1'],
  );
});
