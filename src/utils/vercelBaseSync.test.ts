import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVercelDeploymentSnapshot,
  evaluateVercelBaseSync,
  parseVercelSnapshotOrBackup,
} from './vercelBaseSync';
import { createSeededState } from './finance';
import { LocalUser } from '../types/apex';

test('buildVercelDeploymentSnapshot and parseVercelSnapshotOrBackup preserve all business data including clients, payables, receivables, balances, revocations, and users', () => {
  const state = createSeededState();

  // Add real-world custom records across key modules
  state.c.push({
    id: 'cli-real-99',
    codigo: 'CLI-0099',
    nome: 'Construtora Horizonte Ltda',
    doc: '45.678.901/0001-22',
    st: 'ativo',
    tel: '(11) 98765-4321',
    email: 'financeiro@horizonte.com.br',
  });

  state.l.push({
    id: 'lan-real-1',
    cli: 'cli-real-99',
    tipo: 'r',
    desc: 'Honorários Contábeis 04/2026',
    valor: 3500,
    venc: '2026-04-20',
    pago: null,
    competencia: '2026-04',
  });

  state.l.push({
    id: 'lan-pay-1',
    cli: 'cli-real-99',
    tipo: 'p',
    desc: 'Aluguel Escritório 04/2026',
    valor: 4200,
    venc: '2026-04-15',
    pago: null,
    competencia: '2026-04',
  });

  state.clientFinancialBills = [
    ...(state.clientFinancialBills || []),
    {
      id: 'bill-pay-1',
      cli: 'cli-real-99',
      tipo: 'pagar',
      descricao: 'Fornecedor de Cimento Obra Sul',
      contraparte: 'Cimento Brasil S/A',
      categoria: 'Fornecedores',
      valor: 12450.5,
      vencimento: '2026-04-25',
      pagoEm: null,
      atualizadoEm: '2026-04-05',
    },
    {
      id: 'bill-rec-1',
      cli: 'cli-real-99',
      tipo: 'receber',
      descricao: 'Medição Obra Torre B',
      contraparte: 'Incorporadora Alfa',
      categoria: 'Receita de Serviços',
      valor: 48000,
      vencimento: '2026-04-28',
      pagoEm: null,
      atualizadoEm: '2026-04-05',
    },
  ];

  state.companyBalances = [
    {
      id: 'bal-1',
      clientId: 'cli-real-99',
      exercicio: '2026',
      status: 'em_elaboracao',
      visibilidade: 'compartilhado',
      conferencia: 'pendente_conferencia',
      atualizadoEm: '2026-04-05',
    },
  ];

  state.passwordRevocationRequests = [
    {
      id: 'rev-1',
      protocolo: 'REV-202604-001',
      targetUserId: 'u-master-1',
      targetLogin: 'master',
      targetUserName: 'Auditor Master',
      motivo: 'Teste de preservação',
      status: 'pendente',
      createdAt: 1712345678000,
    },
  ];

  const authUsers: LocalUser[] = [
    {
      id: 'u-master-1',
      codigo: 'USR-0001',
      nome: 'Auditor Master',
      user: 'master',
      email: 'master@apex.com.br',
      papel: 'auditor',
      salt: 'salt-1',
      h: 'hash-1',
      ativo: true,
    },
  ];

  const built = buildVercelDeploymentSnapshot(state, authUsers, {
    embeddedBlobs: {
      'blob-doc-1': 'data:text/plain;base64,QVBFSF9URVNU',
    },
    sourceOrigin: 'https://ais-dev.example.run.app',
    label: 'Base Oficial Abril 2026',
    snapshotId: 'vbase-20260410-120000-test',
    nowIso: '2026-04-10T12:00:00.000Z',
  });

  const parsed = parseVercelSnapshotOrBackup(built.json);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  assert.equal(parsed.vercelMeta?.enabled, true);
  assert.equal(parsed.vercelMeta?.snapshotId, 'vbase-20260410-120000-test');
  assert.equal(parsed.vercelMeta?.replaceOlderBase, true);

  // Verify custom client, payables, receivables, balances, revocations, users, and blobs survived 100%
  assert.ok(parsed.state.c.some((c) => c.id === 'cli-real-99' && c.nome === 'Construtora Horizonte Ltda'));
  assert.ok(parsed.state.l.some((l) => l.id === 'lan-real-1' && l.valor === 3500 && l.tipo === 'r'));
  assert.ok(parsed.state.l.some((l) => l.id === 'lan-pay-1' && l.valor === 4200 && l.tipo === 'p'));
  assert.ok(
    (parsed.state.clientFinancialBills || []).some(
      (b) => b.id === 'bill-pay-1' && b.tipo === 'pagar' && b.valor === 12450.5,
    ),
  );
  assert.ok(
    (parsed.state.clientFinancialBills || []).some(
      (b) => b.id === 'bill-rec-1' && b.tipo === 'receber' && b.valor === 48000,
    ),
  );
  assert.equal(parsed.state.companyBalances?.length, 1);
  assert.equal(parsed.state.passwordRevocationRequests?.length, 1);
  assert.equal(parsed.authUsers?.length, 1);
  assert.equal(parsed.embeddedBlobs?.['blob-doc-1'], 'data:text/plain;base64,QVBFSF9URVNU');

  // Verify summary counts & totals
  assert.ok(parsed.summary.payablesCount >= 2);
  assert.ok(parsed.summary.receivablesCount >= 2);
  assert.ok(parsed.summary.totalPayablesValue >= 16650.5);
  assert.ok(parsed.summary.totalReceivablesValue >= 51500);
  assert.equal(parsed.summary.embeddedBlobsCount, 1);
  assert.equal(parsed.summary.authUsersCount, 1);
});

test('parseVercelSnapshotOrBackup treats disabled placeholder gracefully and evaluateVercelBaseSync replaces older Vercel bases once per snapshotId', () => {
  const placeholder = JSON.stringify({
    _vercelBase: { enabled: false, snapshotId: '', exportedAt: '', replaceOlderBase: true },
  });
  const parsedPlaceholder = parseVercelSnapshotOrBackup(placeholder);
  assert.equal(parsedPlaceholder.ok, false);
  if (!parsedPlaceholder.ok) {
    assert.equal(parsedPlaceholder.inactivePlaceholder, true);
  }

  const activeMeta = {
    enabled: true,
    snapshotId: 'vbase-20260410-999999-abcd',
    exportedAt: '2026-04-10T15:00:00.000Z',
    replaceOlderBase: true,
  };

  // Fresh or older Vercel browser -> must replace old base
  assert.deepEqual(
    evaluateVercelBaseSync({ vercelMeta: activeMeta, appliedSnapshotId: null }),
    { shouldApply: true, reason: 'replace_old_base' },
  );
  assert.deepEqual(
    evaluateVercelBaseSync({ vercelMeta: activeMeta, appliedSnapshotId: 'vbase-20260101-000000-old1' }),
    { shouldApply: true, reason: 'replace_old_base' },
  );

  // Same snapshot already applied -> skip automatic overwrite so user edits on Vercel stay intact
  assert.deepEqual(
    evaluateVercelBaseSync({ vercelMeta: activeMeta, appliedSnapshotId: activeMeta.snapshotId }),
    { shouldApply: false, reason: 'already_applied' },
  );

  // Forced manual reimport -> always apply
  assert.deepEqual(
    evaluateVercelBaseSync({
      vercelMeta: activeMeta,
      appliedSnapshotId: activeMeta.snapshotId,
      force: true,
    }),
    { shouldApply: true, reason: 'forced_reimport' },
  );
});
