import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client, PortalPermissions, TutorialItem, TutorialModuleDefinition } from '../types/apex';
import {
  acknowledgePendingCatalogTutorials,
  createDefaultClientTutorialConfig,
  getClientContractedTutorialModuleIds,
  isClientEligibleScope,
  resolveVisibleClientTutorials,
  resolveVisibleOfficeTutorials,
  syncClientTutorialConfigWithCatalog,
  toggleClientSingleTutorial,
  toggleClientTutorialModule,
  TUTORIAL_ITEMS,
  TUTORIAL_MODULES,
} from './tutorialCatalog';

const BASE_PERMS: PortalPermissions = {
  parc: true,
  rec: true,
  doc: true,
  gui: true,
  up: true,
  rh: false,
  emitRec: false,
  emitOrc: false,
  entradaSaida: true,
  contasPagar: true,
  contasReceber: false,
  fornecedores: false,
  radar: false,
};

const makeClient = (overrides: Partial<Client> = {}): Client => ({
  id: 'cli-test-1',
  nome: 'Empresa Teste Ltda',
  doc: '12.345.678/0001-99',
  st: 'ativo',
  pt: {
    on: true,
    p: { ...BASE_PERMS },
  },
  ...overrides,
});

describe('tutorialCatalog — 4-scope architecture & strict access rules', () => {
  it('covers all 4 required scopes and binds every tutorial to a real module', () => {
    const scopes = new Set(TUTORIAL_MODULES.map((m) => m.scope));
    assert.ok(scopes.has('admin_escritorio'));
    assert.ok(scopes.has('operacional_escritorio'));
    assert.ok(scopes.has('area_cliente'));
    assert.ok(scopes.has('compartilhado'));

    const moduleIds = new Set(TUTORIAL_MODULES.map((m) => m.id));
    for (const item of TUTORIAL_ITEMS) {
      assert.ok(moduleIds.has(item.moduleId), `Missing module for ${item.id}`);
      assert.ok(item.passos.length >= 2, `Tutorial ${item.id} must have step-by-step instructions`);
      for (const step of item.passos) {
        assert.ok(step.roteiroAudio.length > 10, `Step ${step.id} in ${item.id} needs audio script`);
        assert.ok(step.destaqueVisual.length > 5, `Step ${step.id} in ${item.id} needs visual cue`);
      }
    }
  });

  it('never leaks office internal tutorials to a client even if tampered into client.tutorialAccess', () => {
    const officeTutorial = TUTORIAL_ITEMS.find((t) => t.scope === 'admin_escritorio')!;
    const operationalTutorial = TUTORIAL_ITEMS.find((t) => t.scope === 'operacional_escritorio')!;
    const client = makeClient({
      tutorialAccess: {
        enabledModules: {
          [officeTutorial.moduleId]: true,
          [operationalTutorial.moduleId]: true,
          cli_portal_geral: true,
        },
        enabledTutorials: {
          [officeTutorial.id]: true,
          [operationalTutorial.id]: true,
          'tut-cli-portal-navegacao': true,
        },
        acknowledgedCatalogVersion: '2026.12.1',
        knownTutorialIds: [officeTutorial.id, operationalTutorial.id, 'tut-cli-portal-navegacao'],
      },
    });

    const visible = resolveVisibleClientTutorials({ client, defaultPerms: BASE_PERMS });
    assert.ok(visible.tutorials.every((t) => isClientEligibleScope(t.scope)));
    assert.equal(
      visible.tutorials.some((t) => t.id === officeTutorial.id || t.id === operationalTutorial.id),
      false,
    );
    assert.equal(
      visible.tutorials.some((t) => t.id === 'tut-cli-portal-navegacao'),
      true,
    );
  });

  it('respects contracted/enabled client modules (uncontracted modules never appear in Client Area)', () => {
    const client = makeClient({
      pt: {
        on: true,
        p: { ...BASE_PERMS, fornecedores: false, rh: false, emitRec: false, emitOrc: false },
      },
      tutorialAccess: {
        enabledModules: {
          cli_fornecedores: true,
          comp_pessoal_rh: true,
          cli_emissoes_proprias: true,
          cli_fluxo_caixa: true,
        },
        enabledTutorials: {
          'tut-cli-fornecedores': true,
          'tut-comp-pessoal-solicitacoes': true,
          'tut-cli-emissoes': true,
          'tut-cli-fluxo-caixa': true,
        },
        acknowledgedCatalogVersion: '2026.12.1',
        knownTutorialIds: [
          'tut-cli-fornecedores',
          'tut-comp-pessoal-solicitacoes',
          'tut-cli-emissoes',
          'tut-cli-fluxo-caixa',
        ],
      },
    });

    const contracted = getClientContractedTutorialModuleIds(client, BASE_PERMS);
    assert.equal(contracted.has('cli_fornecedores'), false);
    assert.equal(contracted.has('comp_pessoal_rh'), false);
    assert.equal(contracted.has('cli_fluxo_caixa'), true);

    const visible = resolveVisibleClientTutorials({ client, defaultPerms: BASE_PERMS });
    assert.equal(visible.tutorials.some((t) => t.id === 'tut-cli-fornecedores'), false);
    assert.equal(visible.tutorials.some((t) => t.id === 'tut-comp-pessoal-solicitacoes'), false);
    assert.equal(visible.tutorials.some((t) => t.id === 'tut-cli-fluxo-caixa'), true);
  });

  it('returns zero tutorials when client is inactive or portal is disabled', () => {
    const inactiveClient = makeClient({ st: 'inativo' });
    const blockedPortalClient = makeClient({ pt: { on: false, p: BASE_PERMS } });

    assert.equal(
      resolveVisibleClientTutorials({ client: inactiveClient, defaultPerms: BASE_PERMS }).tutorials
        .length,
      0,
    );
    assert.equal(
      resolveVisibleClientTutorials({ client: blockedPortalClient, defaultPerms: BASE_PERMS })
        .tutorials.length,
      0,
    );
  });

  it('supports individual tutorial toggle and full module toggle by Auditor Master', () => {
    const client = makeClient();
    const initial = createDefaultClientTutorialConfig(client, BASE_PERMS);

    // Disable only 1 tutorial inside cli_documentos_guias while keeping the other active
    const afterSingle = toggleClientSingleTutorial(
      initial,
      'tut-cli-enviar-arquivos',
      false,
      client,
      BASE_PERMS,
      'Auditor Master',
    );
    assert.equal(afterSingle.enabledTutorials['tut-cli-enviar-arquivos'], false);
    assert.equal(afterSingle.enabledTutorials['tut-cli-documentos-guias'], true);
    assert.equal(afterSingle.enabledModules['cli_documentos_guias'], true);

    // Disable entire module cli_documentos_guias
    const afterModuleOff = toggleClientTutorialModule(
      afterSingle,
      'cli_documentos_guias',
      false,
      client,
      BASE_PERMS,
      'Auditor Master',
    );
    assert.equal(afterModuleOff.enabledModules['cli_documentos_guias'], false);
    assert.equal(afterModuleOff.enabledTutorials['tut-cli-documentos-guias'], false);
    assert.equal(afterModuleOff.enabledTutorials['tut-cli-enviar-arquivos'], false);
  });

  it('preserves existing permissions on catalog update and NEVER auto-releases new tutorials to clients', () => {
    const client = makeClient();
    const existing = createDefaultClientTutorialConfig(client, BASE_PERMS);
    // Auditor Master explicitly disabled Fluxo de Caixa tutorial previously
    const customized = toggleClientTutorialModule(
      existing,
      'cli_fluxo_caixa',
      false,
      client,
      BASE_PERMS,
      'Auditor Master',
    );

    const newTutorial: TutorialItem = {
      id: 'tut-cli-novo-recurso-v2',
      moduleId: 'cli_portal_geral',
      scope: 'area_cliente',
      titulo: 'Novo Recurso Lançado na Atualização',
      resumo: 'Tutorial recém-criado automaticamente.',
      duracaoEstimada: '2 min',
      nivel: 'essencial',
      versao: '2026.13.0',
      atualizadoEm: '2026-12-10',
      dicaRapida: 'Aguardando aprovação do Auditor Master.',
      passos: [
        {
          id: 'p1',
          titulo: 'Passo 1',
          descricao: 'Descrição',
          elementoTela: 'Tela',
          destaqueVisual: 'Destaque',
          acaoEsperada: 'Ação',
          roteiroAudio: 'Áudio demonstrativo do novo recurso.',
        },
      ],
    };

    const extendedCatalog = [...TUTORIAL_ITEMS, newTutorial];
    const synced = syncClientTutorialConfigWithCatalog(
      customized,
      client,
      BASE_PERMS,
      TUTORIAL_MODULES as TutorialModuleDefinition[],
      extendedCatalog,
      '2026.13.0',
    );

    // Previous choice preserved
    assert.equal(synced.config.enabledModules['cli_fluxo_caixa'], false);
    assert.equal(synced.config.enabledTutorials['tut-cli-fluxo-caixa'], false);
    assert.equal(synced.config.enabledTutorials['tut-cli-portal-navegacao'], true);

    // New tutorial detected as pending AND NOT auto-enabled!
    assert.equal(synced.pendingNewTutorials.length, 1);
    assert.equal(synced.pendingNewTutorials[0].id, 'tut-cli-novo-recurso-v2');
    assert.equal(synced.config.enabledTutorials['tut-cli-novo-recurso-v2'], false);

    // Client still cannot see the new tutorial until Auditor Master approves it
    const clientWithOldConfig = { ...client, tutorialAccess: customized };
    const visibleBeforeApproval = resolveVisibleClientTutorials({
      client: clientWithOldConfig,
      defaultPerms: BASE_PERMS,
      catalogItems: extendedCatalog,
      catalogVersion: '2026.13.0',
    });
    assert.equal(
      visibleBeforeApproval.tutorials.some((t) => t.id === 'tut-cli-novo-recurso-v2'),
      false,
    );

    // Auditor Master approves the new tutorial
    const approved = acknowledgePendingCatalogTutorials(
      customized,
      ['tut-cli-novo-recurso-v2'],
      client,
      BASE_PERMS,
      'Auditor Master',
      TUTORIAL_MODULES,
      extendedCatalog,
      '2026.13.0',
    );
    assert.equal(approved.enabledTutorials['tut-cli-novo-recurso-v2'], true);
    assert.equal(approved.enabledModules['cli_fluxo_caixa'], false);
  });

  it('filters office Help Center strictly by allowedSystemModules while Auditor Master sees all', () => {
    const masterView = resolveVisibleOfficeTutorials({
      userRole: 'auditor',
      allowedSystemModules: ['painel'],
    });
    assert.equal(masterView.tutorials.length, TUTORIAL_ITEMS.length);

    const fiscalStaffView = resolveVisibleOfficeTutorials({
      userRole: 'funcionario',
      allowedSystemModules: ['fiscal'],
    });
    assert.ok(fiscalStaffView.tutorials.length > 0);
    assert.ok(fiscalStaffView.tutorials.every((t) => t.moduleId === 'op_fiscal'));
    assert.equal(
      fiscalStaffView.tutorials.some((t) => t.moduleId === 'adm_equipe_auditoria'),
      false,
    );
  });
});
