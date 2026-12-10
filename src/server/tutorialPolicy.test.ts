import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canRoleManageTutorialPolicies,
  evaluateTutorialServerAuthorization,
  sanitizeClientTutorialPolicyInput,
  type StoredClientTutorialPolicy,
} from './tutorialPolicy';

describe('server/tutorialPolicy — backend security & authorization rules', () => {
  it('allows only Auditor Master role to manage client tutorial policies', () => {
    assert.equal(canRoleManageTutorialPolicies('auditor'), true);
    assert.equal(canRoleManageTutorialPolicies('AUDITOR'), true);
    assert.equal(canRoleManageTutorialPolicies('client'), false);
    assert.equal(canRoleManageTutorialPolicies('admin'), false);
    assert.equal(canRoleManageTutorialPolicies('funcionario'), false);
    assert.equal(canRoleManageTutorialPolicies(''), false);
  });

  it('strips office-internal modules and tutorials during policy sanitization', () => {
    const sanitized = sanitizeClientTutorialPolicyInput(
      {
        enabledModules: {
          adm_equipe_auditoria: true,
          op_contabil: true,
          cli_fornecedores: true,
          comp_pessoal_rh: false,
          unknown_mod: true,
        },
        enabledTutorials: {
          'tut-adm-equipe-auditor': true,
          'tut-op-contabil-livros': true,
          'tut-cli-fornecedores': true,
          'tut-comp-pessoal-solicitacoes': false,
          'injected-id': true,
        },
        knownTutorialIds: ['tut-adm-equipe-auditor', 'tut-cli-fornecedores'],
      },
      'Auditor Master',
    );

    assert.equal(sanitized.enabledModules['adm_equipe_auditoria'], undefined);
    assert.equal(sanitized.enabledModules['op_contabil'], undefined);
    assert.equal(sanitized.enabledModules['unknown_mod'], undefined);
    assert.equal(sanitized.enabledModules['cli_fornecedores'], true);
    assert.equal(sanitized.enabledModules['comp_pessoal_rh'], false);

    assert.equal(sanitized.enabledTutorials['tut-adm-equipe-auditor'], undefined);
    assert.equal(sanitized.enabledTutorials['tut-op-contabil-livros'], undefined);
    assert.equal(sanitized.enabledTutorials['injected-id'], undefined);
    assert.equal(sanitized.enabledTutorials['tut-cli-fornecedores'], true);
    assert.equal(sanitized.knownTutorialIds.includes('tut-adm-equipe-auditor'), false);
  });

  it('blocks cross-company client access (fail-closed)', () => {
    const decision = evaluateTutorialServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'empresa-a',
      targetClientId: 'empresa-b',
      clientActive: true,
      portalEnabled: true,
      contractedModuleIds: ['cli_portal_geral'],
      tutorialId: 'tut-cli-portal-navegacao',
      policy: null,
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.visibleTutorialIds.length, 0);
  });

  it('blocks client access to internal office tutorials even for own company', () => {
    const decision = evaluateTutorialServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'empresa-a',
      targetClientId: 'empresa-a',
      clientActive: true,
      portalEnabled: true,
      contractedModuleIds: ['cli_portal_geral', 'adm_equipe_auditoria'],
      tutorialId: 'tut-adm-equipe-auditor',
      policy: null,
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.visibleTutorialIds.includes('tut-adm-equipe-auditor'), false);
  });

  it('enforces intersection between contracted modules and stored Auditor Master policy', () => {
    const storedPolicy: StoredClientTutorialPolicy = {
      clientId: 'empresa-a',
      clientName: 'Empresa A',
      updatedAt: '2026-12-06T00:00:00Z',
      updatedBy: 'Auditor Master',
      config: {
        enabledModules: {
          cli_portal_geral: true,
          cli_fornecedores: true,
          cli_fluxo_caixa: false,
        },
        enabledTutorials: {
          'tut-cli-portal-navegacao': true,
          'tut-cli-fornecedores': true,
          'tut-cli-fluxo-caixa': false,
        },
        acknowledgedCatalogVersion: '2026.12.1',
        knownTutorialIds: [
          'tut-cli-portal-navegacao',
          'tut-cli-fornecedores',
          'tut-cli-fluxo-caixa',
        ],
      },
    };

    // Allowed: contracted AND enabled by Auditor Master
    const okDecision = evaluateTutorialServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'empresa-a',
      targetClientId: 'empresa-a',
      clientActive: true,
      portalEnabled: true,
      contractedModuleIds: ['cli_portal_geral', 'cli_fluxo_caixa'],
      tutorialId: 'tut-cli-portal-navegacao',
      policy: storedPolicy,
    });
    assert.equal(okDecision.allowed, true);
    assert.deepEqual(okDecision.visibleTutorialIds, ['tut-cli-portal-navegacao']);

    // Denied: enabled in policy, but NOT contracted by client
    const uncontractedDecision = evaluateTutorialServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'empresa-a',
      targetClientId: 'empresa-a',
      clientActive: true,
      portalEnabled: true,
      contractedModuleIds: ['cli_portal_geral', 'cli_fluxo_caixa'],
      tutorialId: 'tut-cli-fornecedores',
      policy: storedPolicy,
    });
    assert.equal(uncontractedDecision.allowed, false);

    // Denied: contracted by client, but disabled by Auditor Master
    const blockedByAuditorDecision = evaluateTutorialServerAuthorization({
      sessionRole: 'client',
      sessionClientId: 'empresa-a',
      targetClientId: 'empresa-a',
      clientActive: true,
      portalEnabled: true,
      contractedModuleIds: ['cli_portal_geral', 'cli_fluxo_caixa'],
      tutorialId: 'tut-cli-fluxo-caixa',
      policy: storedPolicy,
    });
    assert.equal(blockedByAuditorDecision.allowed, false);
  });
});
