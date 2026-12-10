import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateServerAuthorization,
  sanitizeGranularPermissionsInput,
  type StoredCompanyAccessPolicy,
} from './governancePolicy.ts';

describe('server governancePolicy — company isolation & granular authorization', () => {
  const samplePolicy: StoredCompanyAccessPolicy = {
    clientId: 'cli-1',
    clientName: 'Empresa Um Ltda',
    portalEnabled: true,
    status: 'ativo',
    granular: sanitizeGranularPermissionsInput({
      modules: {
        painel: true,
        cadastro: true,
        documentos: true,
        financeiro: true,
        contabilidade: false,
        fiscal: true,
        pessoal: false,
        balancos: true,
        obrigacoes: true,
        relatorios: true,
        emissoes: false,
      },
      actions: {
        visualizar: true,
        cadastrar: false,
        editar: false,
        excluir: false,
        enviarDocumentos: true,
        baixarDocumentos: true,
        aprovarInformacoes: false,
        consultarRelatorios: true,
      },
    }),
    updatedBy: 'Contador Master',
    updatedAt: '2026-05-15T10:00:00.000Z',
  };

  it('grants full access to admin across any company', () => {
    const decision = evaluateServerAuthorization({
      sessionRole: 'admin',
      targetClientId: 'cli-1',
      moduleKey: 'pessoal',
      actionKey: 'excluir',
      policy: samplePolicy,
    });
    assert.equal(decision.allowed, true);
  });

  it('strictly blocks cross-company access for client sessions (company isolation)', () => {
    const decision = evaluateServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'cli-2',
      targetClientId: 'cli-1',
      moduleKey: 'documentos',
      actionKey: 'visualizar',
      policy: samplePolicy,
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.enforcedIsolation, true);
    assert.match(decision.reason, /Isolamento entre empresas/i);
  });

  it('enforces module and action rules for authorized company session', () => {
    const allowedUpload = evaluateServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'cli-1',
      targetClientId: 'cli-1',
      moduleKey: 'documentos',
      actionKey: 'enviarDocumentos',
      policy: samplePolicy,
    });
    assert.equal(allowedUpload.allowed, true);

    const blockedDelete = evaluateServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'cli-1',
      targetClientId: 'cli-1',
      moduleKey: 'documentos',
      actionKey: 'excluir',
      policy: samplePolicy,
    });
    assert.equal(blockedDelete.allowed, false);

    const blockedModule = evaluateServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'cli-1',
      targetClientId: 'cli-1',
      moduleKey: 'pessoal',
      actionKey: 'visualizar',
      policy: samplePolicy,
    });
    assert.equal(blockedModule.allowed, false);
  });
});
