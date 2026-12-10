import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultGranularFromLegacy,
  canClientAccessModule,
  canClientPerformAction,
  isDocumentVisibleToClient,
  resolveClientGranularPermissions,
  sanitizeClientForPortal,
  syncLegacyFromGranular,
} from './governancePermissions.ts';
import { DEFAULT_PERMISSIONS } from './finance.ts';
import type { Client, DocumentItem } from '../types/apex.ts';

describe('governancePermissions — granular module/action control & strict client isolation', () => {
  const baseClient: Client = {
    id: 'cli-alpha',
    nome: 'Alpha Comércio Ltda',
    doc: '12.345.678/0001-90',
    obs: 'OBSERVAÇÃO PRIVADA DO CONTADOR — NÃO EXPOR',
    st: 'ativo',
    pt: {
      on: true,
      token: 'secret-token-123',
      p: { ...DEFAULT_PERMISSIONS, up: true },
    },
  };

  it('derives sensible granular defaults from legacy PortalPermissions and keeps sync bidirectional', () => {
    const granular = buildDefaultGranularFromLegacy({
      parc: true,
      rec: true,
      doc: true,
      gui: false,
      up: true,
      rh: false,
      emitRec: false,
      emitOrc: false,
      fornecedores: true,
    });
    assert.equal(granular.modules.financeiro, true);
    assert.equal(granular.modules.fornecedores, true);
    assert.equal(granular.modules.fiscal, false);
    assert.equal(granular.modules.pessoal, false);
    assert.equal(granular.actions.enviarDocumentos, true);
    assert.equal(granular.actions.baixarDocumentos, true);

    const syncedLegacy = syncLegacyFromGranular(granular, DEFAULT_PERMISSIONS);
    assert.equal(syncedLegacy.gui, false);
    assert.equal(syncedLegacy.rh, false);
    assert.equal(syncedLegacy.up, true);
    assert.equal(syncedLegacy.parc, true);
    assert.equal(syncedLegacy.fornecedores, true);
  });

  it('enforces per-module toggles, global action flags, and per-module action overrides', () => {
    const clientWithGranular: Client = {
      ...baseClient,
      pt: {
        on: true,
        p: { ...DEFAULT_PERMISSIONS },
        granular: {
          modules: {
            painel: true,
            cadastro: true,
            documentos: true,
            financeiro: true,
            entradas_saidas: false,
            contas_pagar: false,
            contas_receber: false,
            fornecedores: false,
            clientes: false,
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
            baixarDocumentos: false,
            aprovarInformacoes: true,
            consultarRelatorios: true,
          },
          moduleActions: {
            balancos: { baixarDocumentos: true },
          },
        },
      },
    };

    assert.equal(canClientAccessModule(clientWithGranular, DEFAULT_PERMISSIONS, 'balancos'), true);
    assert.equal(canClientAccessModule(clientWithGranular, DEFAULT_PERMISSIONS, 'pessoal'), false);
    assert.equal(
      canClientPerformAction(clientWithGranular, DEFAULT_PERMISSIONS, 'baixarDocumentos', 'documentos'),
      false,
    );
    assert.equal(
      canClientPerformAction(clientWithGranular, DEFAULT_PERMISSIONS, 'baixarDocumentos', 'balancos'),
      true,
    );
    assert.equal(
      canClientPerformAction(clientWithGranular, DEFAULT_PERMISSIONS, 'enviarDocumentos', 'documentos'),
      true,
    );
  });

  it('blocks all access when company is inactive or portal is disabled', () => {
    const inactive: Client = { ...baseClient, st: 'inativo' };
    assert.equal(canClientAccessModule(inactive, DEFAULT_PERMISSIONS, 'documentos'), false);
    assert.equal(canClientPerformAction(inactive, DEFAULT_PERMISSIONS, 'visualizar'), false);

    const portalOff: Client = { ...baseClient, pt: { on: false, p: { ...DEFAULT_PERMISSIONS } } };
    assert.equal(canClientAccessModule(portalOff, DEFAULT_PERMISSIONS, 'painel'), false);
  });

  it('never leaks internal office documents, unapproved office drafts, or other companies docs', () => {
    const docs: DocumentItem[] = [
      { id: '1', cli: 'cli-alpha', nome: 'Interno.pdf', aid: 'a1', url: '', tam: 10, data: '2026-05-01', vis: true, visibilidade: 'interno', origem: 'escritorio' },
      { id: '2', cli: 'cli-alpha', nome: 'Aguardando.pdf', aid: 'a2', url: '', tam: 10, data: '2026-05-01', vis: true, visibilidade: 'aguardando_aprovacao', origem: 'escritorio' },
      { id: '3', cli: 'cli-alpha', nome: 'Liberado.pdf', aid: 'a3', url: '', tam: 10, data: '2026-05-01', vis: true, visibilidade: 'compartilhado', origem: 'escritorio' },
      { id: '4', cli: 'cli-beta', nome: 'OutraEmpresa.pdf', aid: 'a4', url: '', tam: 10, data: '2026-05-01', vis: true, visibilidade: 'compartilhado', origem: 'escritorio' },
      { id: '5', cli: 'cli-alpha', nome: 'LegacyHidden.pdf', aid: 'a5', url: '', tam: 10, data: '2026-05-01', vis: false, origem: 'escritorio' },
      { id: '6', cli: 'cli-alpha', nome: 'EnvioCliente.pdf', aid: 'a6', url: '', tam: 10, data: '2026-05-01', vis: true, visibilidade: 'aguardando_aprovacao', origem: 'cliente' },
    ];

    const visibleIds = docs.filter((d) => isDocumentVisibleToClient(d, 'cli-alpha')).map((d) => d.id);
    assert.deepEqual(visibleIds, ['3', '6']);
  });

  it('strips internal accountant notes (obs) and portal tokens when sanitizing client record for portal', () => {
    const safe = sanitizeClientForPortal(baseClient) as unknown as Record<string, unknown>;
    assert.equal(safe.nome, 'Alpha Comércio Ltda');
    assert.equal('obs' in safe, false);
    assert.equal('pt' in safe, false);
    const resolved = resolveClientGranularPermissions(baseClient, DEFAULT_PERMISSIONS);
    assert.equal(resolved.modules.painel, true);
  });
});
