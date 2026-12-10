import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_SYSTEM_MODULE_KEYS,
  canManageTeamPermissions,
  canUserAccessMainView,
  deriveAllowedModulesFromLegacy,
  getFirstAllowedMainView,
  guardMasterTeamMutation,
  resolveAuditCompany,
  resolveUserAllowedModules,
  resolveUserCompanyBinding,
  syncStaffPermissionsFromAccess,
} from './teamAccess';
import { resolveStaffPermissions } from './finance';
import { SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import { Client, TeamMember } from '../types/apex';

const sampleClients: Client[] = [
  {
    id: SELF_OFFICE_CLIENT_ID,
    codigo: 'CLI-0001',
    nome: 'APEX Inteligência Empresarial Ltda.',
    isSelfOffice: true,
    doc: '12.345.678/0001-90',
    email: 'contato@apex.com',
    tel: '(68) 99999-0000',
    end: '',
    obs: '',
  },
  {
    id: 'cli-alpha',
    codigo: 'CLI-0002',
    nome: 'Alpha Comércio Ltda.',
    doc: '98.765.432/0001-10',
    email: 'alpha@empresa.com',
    tel: '(68) 98888-1111',
    end: '',
    obs: '',
  },
];

test('only Auditor Master can manage team permissions and last active Master is protected', () => {
  assert.equal(canManageTeamPermissions('auditor'), true);
  assert.equal(canManageTeamPermissions('admin'), false);
  assert.equal(canManageTeamPermissions('contador'), false);
  assert.equal(canManageTeamPermissions('financeiro'), false);

  const team: TeamMember[] = [
    {
      id: 'm1',
      nome: 'Adenilson Master',
      user: 'master',
      papel: 'auditor',
      ativo: true,
      ultimoAcesso: 1000,
    },
    {
      id: 'm2',
      nome: 'Ana Financeiro',
      user: 'ana',
      papel: 'financeiro',
      ativo: true,
      ultimoAcesso: 1000,
    },
  ];

  // Non-master blocked
  assert.equal(
    guardMasterTeamMutation({ actorRole: 'admin', team, targetId: 'm2', action: 'update' }).allowed,
    false,
  );
  // Deleting or demoting last active master blocked
  assert.equal(
    guardMasterTeamMutation({ actorRole: 'auditor', team, targetId: 'm1', action: 'delete' })
      .allowed,
    false,
  );
  assert.equal(
    guardMasterTeamMutation({
      actorRole: 'auditor',
      team,
      targetId: 'm1',
      nextRole: 'admin',
      action: 'update',
    }).allowed,
    false,
  );
  assert.equal(
    guardMasterTeamMutation({
      actorRole: 'auditor',
      team,
      targetId: 'm1',
      nextActive: false,
      action: 'toggle_active',
    }).allowed,
    false,
  );
  // Editing non-master allowed for Master
  assert.equal(
    guardMasterTeamMutation({
      actorRole: 'auditor',
      team,
      targetId: 'm2',
      nextRole: 'contador',
      action: 'update',
    }).allowed,
    true,
  );
});

test('explicit allowedModules strictly controls sidebar/view access without consultar leak', () => {
  const dpMember: TeamMember = {
    id: 'u-dp',
    nome: 'Carla DP',
    user: 'carla.dp',
    papel: 'rh',
    empresaId: SELF_OFFICE_CLIENT_ID,
    allowedModules: ['painel', 'pessoal', 'agenda'],
    ativo: true,
    ultimoAcesso: 1000,
  };
  const perms = syncStaffPermissionsFromAccess('rh', dpMember.allowedModules || [], {
    editar: true,
    baixar: false,
    excluir: false,
    assinarDocumentos: false,
  });
  const modules = resolveUserAllowedModules(dpMember, 'rh', perms);
  assert.deepEqual(modules, ['painel', 'agenda', 'pessoal']);

  // Must see Painel, Pessoal, Agenda, and Suporte — NOT Contábil, Fiscal, Financeiro, Clientes, or Auditoria
  assert.equal(
    canUserAccessMainView('pessoal', {
      effectiveRole: 'rh',
      isOriginalMaster: false,
      allowedModules: modules,
    }),
    true,
  );
  assert.equal(
    canUserAccessMainView('contabil', {
      effectiveRole: 'rh',
      isOriginalMaster: false,
      allowedModules: modules,
    }),
    false,
  );
  assert.equal(
    canUserAccessMainView('fiscal', {
      effectiveRole: 'rh',
      isOriginalMaster: false,
      allowedModules: modules,
    }),
    false,
  );
  assert.equal(
    canUserAccessMainView('fin', {
      effectiveRole: 'rh',
      isOriginalMaster: false,
      allowedModules: modules,
    }),
    false,
  );
  assert.equal(
    canUserAccessMainView('usuarios', {
      effectiveRole: 'rh',
      isOriginalMaster: false,
      allowedModules: modules,
    }),
    false,
  );
});

test('company-bound user is restricted to their linked company and blocked from office-only modules', () => {
  const clientUser: TeamMember = {
    id: 'u-cli',
    nome: 'Marcos Alpha',
    user: 'marcos.alpha',
    papel: 'financeiro',
    empresaId: 'cli-alpha',
    allowedModules: ['painel', 'area', 'financeiro', 'pessoal', 'crm', 'auditoria', 'configuracoes'],
    ativo: true,
    ultimoAcesso: 1000,
  };

  const binding = resolveUserCompanyBinding(clientUser, sampleClients);
  assert.equal(binding.isOfficeUser, false);
  assert.equal(binding.isRestrictedToCompany, true);
  assert.equal(binding.empresaId, 'cli-alpha');
  assert.equal(binding.empresaNome, 'Alpha Comércio Ltda.');

  const perms = syncStaffPermissionsFromAccess(
    'financeiro',
    clientUser.allowedModules || [],
    { editar: true, baixar: true },
    true,
  );
  const modules = resolveUserAllowedModules(clientUser, 'financeiro', perms);
  // Office-only modules stripped automatically (including internal Departamento Pessoal)
  assert.equal(modules.includes('crm'), false);
  assert.equal(modules.includes('pessoal'), false);
  assert.equal(modules.includes('auditoria'), false);
  assert.equal(modules.includes('configuracoes'), false);
  assert.equal(modules.includes('financeiro'), true);
  assert.equal(modules.includes('area'), true);

  assert.equal(
    canUserAccessMainView('pessoal', {
      effectiveRole: 'rh',
      isOriginalMaster: false,
      allowedModules: ['pessoal'],
      isCompanyRestricted: true,
    }),
    false,
  );
  assert.equal(
    canUserAccessMainView('usuarios', {
      effectiveRole: 'financeiro',
      isOriginalMaster: false,
      allowedModules: modules,
      isCompanyRestricted: true,
    }),
    false,
  );
  assert.equal(
    getFirstAllowedMainView({
      effectiveRole: 'financeiro',
      isOriginalMaster: false,
      allowedModules: ['area'],
      isCompanyRestricted: true,
    }),
    'area',
  );
});

test('legacy users without allowedModules or empresaId preserve access safely', () => {
  const legacyFinPerms = resolveStaffPermissions('financeiro');
  const legacyModules = deriveAllowedModulesFromLegacy('financeiro', legacyFinPerms);
  assert.equal(legacyModules.includes('financeiro'), true);
  assert.equal(legacyModules.includes('relatorios'), true);
  assert.equal(legacyModules.includes('contabil'), false);
  assert.equal(legacyModules.includes('pessoal'), false);

  const defaultBinding = resolveUserCompanyBinding({ empresaId: undefined }, sampleClients);
  assert.equal(defaultBinding.isOfficeUser, true);
  assert.equal(defaultBinding.isRestrictedToCompany, false);
  assert.equal(defaultBinding.empresaId, SELF_OFFICE_CLIENT_ID);

  const masterModules = resolveUserAllowedModules(
    { papel: 'auditor' },
    'auditor',
    resolveStaffPermissions('auditor'),
  );
  assert.equal(masterModules.length, ALL_SYSTEM_MODULE_KEYS.length);
});

test('resolveAuditCompany uses explicit empresaId or infers legacy client attribution', () => {
  const explicit = resolveAuditCompany(
    {
      id: 'a1',
      q: 'Ana (USR-0002)',
      a: 'Editou lançamento',
      t: 1000,
      empresaId: 'cli-alpha',
      empresaNome: 'Alpha Comércio Ltda.',
    },
    sampleClients,
  );
  assert.equal(explicit.empresaId, 'cli-alpha');
  assert.equal(explicit.empresaNome, 'Alpha Comércio Ltda.');

  const inferred = resolveAuditCompany(
    {
      id: 'a2',
      q: 'Carlos (USR-0003)',
      a: 'Gerou guia DAS para Alpha Comércio Ltda.',
      t: 2000,
    },
    sampleClients,
  );
  assert.equal(inferred.empresaId, 'cli-alpha');
  assert.equal(inferred.empresaNome, 'Alpha Comércio Ltda.');

  const officeFallback = resolveAuditCompany(
    {
      id: 'a3',
      q: 'Master (USR-0001)',
      a: 'Atualizou backup automático do sistema',
      t: 3000,
    },
    sampleClients,
  );
  assert.equal(officeFallback.empresaId, SELF_OFFICE_CLIENT_ID);
  assert.equal(officeFallback.empresaNome, 'APEX Inteligência Empresarial Ltda.');
});
