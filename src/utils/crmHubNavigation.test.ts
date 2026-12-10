import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRM_PRIMARY_HUBS,
  computeCrmCommandSummary,
  resolveCrmHubRoute,
  searchCrmQuickPalette,
} from './crmHubNavigation';
import { normalizeCrmApexState } from './crmApexEngine';
import type { CrmApexSubView } from '../types/crmApex';

test('resolveCrmHubRoute maps all 15 legacy CRM subViews into 7 primary hubs without broken routes', () => {
  assert.equal(CRM_PRIMARY_HUBS.length, 7);

  const allSubViews: CrmApexSubView[] = [
    'painel',
    'monitoramento_whatsapp',
    'performance_whatsapp',
    'performance_ia',
    'historico_ia',
    'conversas',
    'kanban',
    'disparos_agendados',
    'contatos',
    'importacao_sync',
    'auto_responder',
    'fluxos',
    'agentes_ia',
    'instrucoes_ia',
    'whatsapp',
    'configuracoes_crm',
  ];

  for (const sub of allSubViews) {
    const resolved = resolveCrmHubRoute(sub);
    assert.ok(resolved.hubId, `subView ${sub} must resolve to a hubId`);
    assert.ok(
      resolved.hub.subViews.includes(sub),
      `hub ${resolved.hubId} must own subView ${sub}`,
    );
  }

  assert.equal(resolveCrmHubRoute('monitoramento_whatsapp').overviewTab, 'monitoramento');
  assert.equal(
    resolveCrmHubRoute('performance_whatsapp').overviewTab,
    'performance_whatsapp',
  );
  assert.equal(resolveCrmHubRoute('performance_ia').overviewTab, 'ia_relatorios');
  assert.equal(resolveCrmHubRoute('performance_ia').aiReportMode, 'performance');
  assert.equal(resolveCrmHubRoute('historico_ia').aiReportMode, 'historico');
  assert.equal(resolveCrmHubRoute('importacao_sync').hubId, 'contatos');
  assert.equal(resolveCrmHubRoute('importacao_sync').contactsTab, 'importacao');
  assert.equal(resolveCrmHubRoute('fluxos').hubId, 'auto_responder');
  assert.equal(resolveCrmHubRoute('fluxos').automationTab, 'fluxos');
  assert.equal(resolveCrmHubRoute('agentes_ia').automationTab, 'agente_ia');
  assert.equal(resolveCrmHubRoute('instrucoes_ia').automationTab, 'instrucoes_ia');
  assert.equal(resolveCrmHubRoute('whatsapp').hubId, 'configuracoes_crm');
  assert.equal(resolveCrmHubRoute('whatsapp').settingsTab, 'whatsapp');
});

test('computeCrmCommandSummary computes unread chats, open pipeline value, and active automations', () => {
  const base = normalizeCrmApexState(undefined);
  const wonStage = base.stages.find((s) => s.isWon);
  const openStage = base.stages.find((s) => !s.isWon && !s.isLost)!;

  const state = {
    ...base,
    conversations: [
      { ...base.conversations[0], unreadCount: 3 },
      ...(base.conversations[1] ? [{ ...base.conversations[1], unreadCount: 0 }] : []),
    ],
    deals: [
      {
        id: 'd-open-1',
        title: 'Contrato Mensal Alfa',
        contactId: base.contacts[0].id,
        stageId: openStage.id,
        value: 1800,
        ownerName: 'Gestor',
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      },
      ...(wonStage
        ? [
            {
              id: 'd-won-1',
              title: 'Fechado Beta',
              contactId: base.contacts[0].id,
              stageId: wonStage.id,
              value: 5000,
              ownerName: 'Gestor',
              createdAtIso: new Date().toISOString(),
              updatedAtIso: new Date().toISOString(),
            },
          ]
        : []),
    ],
  };

  const summary = computeCrmCommandSummary(state);
  assert.equal(summary.unreadConversationsCount, 1);
  assert.equal(summary.unreadMessagesTotal, 3);
  assert.equal(summary.openDealsCount, 1);
  assert.equal(summary.openDealsValue, 1800);
  assert.equal(summary.contactsCount, state.contacts.length);
  assert.equal(
    summary.activeAutomationsCount,
    summary.activeFlowsCount + summary.activeRulesCount,
  );
});

test('searchCrmQuickPalette finds contacts, deals, and quick actions accent-insensitively', () => {
  const base = normalizeCrmApexState(undefined);
  const state = {
    ...base,
    contacts: [
      {
        id: 'ct-lucas',
        name: 'Lucas Ferreira',
        company: 'Ferreira Logística Ltda',
        phone: '(68) 99812-3456',
        email: 'lucas@ferreira.com.br',
        avatarInitials: 'LF',
        avatarTone: '#0D9488',
        notes: '',
        createdAtIso: new Date().toISOString(),
      },
      ...base.contacts,
    ],
  };

  const defaultItems = searchCrmQuickPalette('', state);
  assert.ok(defaultItems.some((i) => i.actionId === 'new_lead'));
  assert.ok(defaultItems.some((i) => i.contactId === 'ct-lucas'));

  const byAccentInsensitiveCompany = searchCrmQuickPalette('logistica', state);
  assert.equal(byAccentInsensitiveCompany[0]?.contactId, 'ct-lucas');

  const byAction = searchCrmQuickPalette('disparo', state);
  assert.ok(byAction.some((i) => i.targetSubView === 'disparos_agendados'));
});
