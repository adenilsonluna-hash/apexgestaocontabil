import {
  CrmApexState,
  CrmApexSubView,
  CrmContact,
  CrmDeal,
} from '../types/crmApex';
import { normalizeWhatsappLines } from './crmWhatsappMulti';
import {
  normalizeOverflowAssignments,
  normalizeOverflowRules,
} from './crmWhatsappOverflow';

export type CrmPrimaryHubId =
  | 'painel'
  | 'conversas'
  | 'kanban'
  | 'disparos_agendados'
  | 'contatos'
  | 'auto_responder'
  | 'configuracoes_crm';

export type CrmOverviewInnerTab =
  | 'resumo'
  | 'monitoramento'
  | 'performance_whatsapp'
  | 'ia_relatorios';
export type CrmContactsInnerTab = 'base' | 'importacao';
export type CrmAutomationInnerTab = 'auto_responder' | 'fluxos' | 'agente_ia' | 'instrucoes_ia';
export type CrmSettingsInnerTab = 'whatsapp' | 'roteamento_setores' | 'transbordo' | 'nicho';

export interface CrmHubDefinition {
  id: CrmPrimaryHubId;
  label: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  subViews: CrmApexSubView[];
}

export const CRM_PRIMARY_HUBS: CrmHubDefinition[] = [
  {
    id: 'painel',
    label: 'Visão Geral',
    shortLabel: 'Visão Geral',
    title: 'Visão Geral do CRM',
    subtitle: 'Resumo operacional, monitoramento, performance WhatsApp e IA',
    subViews: ['painel', 'monitoramento_whatsapp', 'performance_whatsapp', 'performance_ia', 'historico_ia'],
  },
  {
    id: 'conversas',
    label: 'Conversas',
    shortLabel: 'Conversas',
    title: 'Conversas WhatsApp',
    subtitle: 'Atendimento em tempo real com envio direto, sugestões da IA e histórico completo do cliente',
    subViews: ['conversas'],
  },
  {
    id: 'kanban',
    label: 'Funil (Kanban)',
    shortLabel: 'Funil',
    title: 'Funil de Vendas',
    subtitle: 'Arraste oportunidades entre etapas, acompanhe receita prevista e inicie atendimento em 1 clique',
    subViews: ['kanban'],
  },
  {
    id: 'disparos_agendados',
    label: 'Disparos',
    shortLabel: 'Disparos',
    title: 'Disparos & Agendamentos',
    subtitle: 'Envio imediato ou agendado no WhatsApp com seleção rápida de contatos e proteção contra reenvio',
    subViews: ['disparos_agendados'],
  },
  {
    id: 'contatos',
    label: 'Contatos',
    shortLabel: 'Contatos',
    title: 'Contatos & Importação',
    subtitle: 'Base unificada de leads, extração de grupos, exportação (.txt/.csv/.xlsx) e sincronização',
    subViews: ['contatos', 'importacao_sync'],
  },
  {
    id: 'auto_responder',
    label: 'Automação & IA',
    shortLabel: 'Automação & IA',
    title: 'Estúdio de Automação & IA',
    subtitle: 'Auto-Responder, fluxos multi-nicho, agente treinado e instruções de atendimento reunidos',
    subViews: ['auto_responder', 'fluxos', 'agentes_ia', 'instrucoes_ia'],
  },
  {
    id: 'configuracoes_crm',
    label: 'Configurações',
    shortLabel: 'Configurações',
    title: 'Configurações do CRM',
    subtitle: 'Conexão multi-WhatsApp (QR Code), regras de roteamento por setor, transbordo e perfil do negócio',
    subViews: ['configuracoes_crm', 'whatsapp'],
  },
];

export interface ResolvedCrmHubRoute {
  hubId: CrmPrimaryHubId;
  hub: CrmHubDefinition;
  overviewTab: CrmOverviewInnerTab;
  aiReportMode: 'performance' | 'historico';
  contactsTab: CrmContactsInnerTab;
  automationTab: CrmAutomationInnerTab;
  settingsTab: CrmSettingsInnerTab;
}

export function resolveCrmHubRoute(subView: CrmApexSubView): ResolvedCrmHubRoute {
  const byId = (id: CrmPrimaryHubId) =>
    CRM_PRIMARY_HUBS.find((h) => h.id === id) || CRM_PRIMARY_HUBS[0];

  switch (subView) {
    case 'monitoramento_whatsapp':
      return {
        hubId: 'painel',
        hub: byId('painel'),
        overviewTab: 'monitoramento',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'roteamento_setores',
      };
    case 'performance_whatsapp':
      return {
        hubId: 'painel',
        hub: byId('painel'),
        overviewTab: 'performance_whatsapp',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'roteamento_setores',
      };
    case 'performance_ia':
      return {
        hubId: 'painel',
        hub: byId('painel'),
        overviewTab: 'ia_relatorios',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'historico_ia':
      return {
        hubId: 'painel',
        hub: byId('painel'),
        overviewTab: 'ia_relatorios',
        aiReportMode: 'historico',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'conversas':
      return {
        hubId: 'conversas',
        hub: byId('conversas'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'kanban':
      return {
        hubId: 'kanban',
        hub: byId('kanban'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'disparos_agendados':
      return {
        hubId: 'disparos_agendados',
        hub: byId('disparos_agendados'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'contatos':
      return {
        hubId: 'contatos',
        hub: byId('contatos'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'importacao_sync':
      return {
        hubId: 'contatos',
        hub: byId('contatos'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'importacao',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'fluxos':
      return {
        hubId: 'auto_responder',
        hub: byId('auto_responder'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'fluxos',
        settingsTab: 'transbordo',
      };
    case 'agentes_ia':
      return {
        hubId: 'auto_responder',
        hub: byId('auto_responder'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'agente_ia',
        settingsTab: 'transbordo',
      };
    case 'instrucoes_ia':
      return {
        hubId: 'auto_responder',
        hub: byId('auto_responder'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'instrucoes_ia',
        settingsTab: 'transbordo',
      };
    case 'auto_responder':
      return {
        hubId: 'auto_responder',
        hub: byId('auto_responder'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
    case 'whatsapp':
      return {
        hubId: 'configuracoes_crm',
        hub: byId('configuracoes_crm'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'whatsapp',
      };
    case 'configuracoes_crm':
      return {
        hubId: 'configuracoes_crm',
        hub: byId('configuracoes_crm'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'roteamento_setores',
      };
    case 'painel':
    default:
      return {
        hubId: 'painel',
        hub: byId('painel'),
        overviewTab: 'resumo',
        aiReportMode: 'performance',
        contactsTab: 'base',
        automationTab: 'auto_responder',
        settingsTab: 'transbordo',
      };
  }
}

export interface CrmCommandSummary {
  unreadConversationsCount: number;
  unreadMessagesTotal: number;
  openDealsCount: number;
  openDealsValue: number;
  contactsCount: number;
  scheduledBroadcastsPendingCount: number;
  activeAutomationsCount: number;
  activeFlowsCount: number;
  activeRulesCount: number;
  waitingOverflowCount: number;
}

export function computeCrmCommandSummary(crmState: CrmApexState): CrmCommandSummary {
  const conversations = crmState.conversations || [];
  let unreadConversationsCount = 0;
  let unreadMessagesTotal = 0;
  for (const conv of conversations) {
    if ((conv.unreadCount || 0) > 0) {
      unreadConversationsCount += 1;
      unreadMessagesTotal += conv.unreadCount || 0;
    }
  }

  const closedStageIds = new Set(
    (crmState.stages || [])
      .filter((s) => s.isWon || s.isLost)
      .map((s) => s.id),
  );
  const openDeals = (crmState.deals || []).filter((d) => !closedStageIds.has(d.stageId));
  const openDealsValue = openDeals.reduce((acc, d) => acc + (Number(d.value) || 0), 0);

  const scheduledBroadcastsPendingCount = (crmState.scheduledBroadcasts || []).filter(
    (b) => b.status === 'agendado' || b.status === 'enviando',
  ).length;

  const activeFlowsCount = (crmState.flows || []).filter((f) => f.enabled !== false).length;
  const activeRulesCount =
    crmState.autoResponderEnabled === false
      ? 0
      : (crmState.autoResponderRules || []).filter((r) => r.enabled).length;

  const lines = normalizeWhatsappLines(
    crmState.whatsappLines,
    crmState.connection?.phoneNumber,
  );
  const rules = normalizeOverflowRules(crmState.overflowRules, lines);
  const assignments = normalizeOverflowAssignments(crmState.overflowAssignments, {
    contacts: crmState.contacts || [],
    conversations,
    lines,
    rules,
  });
  const waitingOverflowCount = assignments.filter(
    (a) => a.status === 'aguardando',
  ).length;

  return {
    unreadConversationsCount,
    unreadMessagesTotal,
    openDealsCount: openDeals.length,
    openDealsValue,
    contactsCount: (crmState.contacts || []).length,
    scheduledBroadcastsPendingCount,
    activeAutomationsCount: activeFlowsCount + activeRulesCount,
    activeFlowsCount,
    activeRulesCount,
    waitingOverflowCount,
  };
}

export interface CrmQuickSearchItem {
  id: string;
  kind: 'action' | 'contact' | 'deal';
  title: string;
  subtitle: string;
  targetSubView?: CrmApexSubView;
  contactId?: string;
  actionId?: 'new_lead';
}

const QUICK_ACTIONS: CrmQuickSearchItem[] = [
  {
    id: 'act-new-lead',
    kind: 'action',
    title: 'Cadastrar novo lead / contato rápido',
    subtitle: 'Adiciona contato, negócio no funil e abre conversa no WhatsApp',
    actionId: 'new_lead',
  },
  {
    id: 'act-broadcast',
    kind: 'action',
    title: 'Novo disparo ou agendamento WhatsApp',
    subtitle: 'Envio imediato ou agendado com seleção rápida de contatos',
    targetSubView: 'disparos_agendados',
  },
  {
    id: 'act-whatsapp',
    kind: 'action',
    title: 'Conectar WhatsApp (QR Code)',
    subtitle: 'Parear aparelho e sincronizar conversas em tempo real',
    targetSubView: 'whatsapp',
  },
  {
    id: 'act-monitoring',
    kind: 'action',
    title: 'Monitorar WhatsApps e transbordos',
    subtitle: 'Status ao vivo de atendentes e filas de atendimento',
    targetSubView: 'monitoramento_whatsapp',
  },
  {
    id: 'act-autoresponder',
    kind: 'action',
    title: 'Configurar Auto-Responder e horário comercial',
    subtitle: 'Gatilhos automáticos, intervalos e expediente da equipe',
    targetSubView: 'auto_responder',
  },
  {
    id: 'act-flows',
    kind: 'action',
    title: 'Editar fluxos de atendimento',
    subtitle: 'Construtor visual de jornadas multi-nicho para leads',
    targetSubView: 'fluxos',
  },
  {
    id: 'act-import',
    kind: 'action',
    title: 'Importar ou sincronizar contatos',
    subtitle: 'CSV, Google Contatos, vCard ou extrator de grupos WhatsApp',
    targetSubView: 'importacao_sync',
  },
  {
    id: 'act-performance-wa',
    kind: 'action',
    title: 'Performance WhatsApp (gráficos e SLA)',
    subtitle: 'Volume por número conectado, tempo médio de resposta e atendimentos por setor',
    targetSubView: 'performance_whatsapp',
  },
  {
    id: 'act-routing',
    kind: 'action',
    title: 'Regras de roteamento por setor (Financeiro, Fiscal, Atendimento)',
    subtitle: 'Associar múltiplos números de WhatsApp e filtros automáticos por setor',
    targetSubView: 'configuracoes_crm',
  },
];

function normalizeSearch(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function searchCrmQuickPalette(
  query: string,
  crmState: CrmApexState,
  maxPerGroup = 5,
): CrmQuickSearchItem[] {
  const q = normalizeSearch(query);
  const contacts: CrmContact[] = crmState.contacts || [];
  const deals: CrmDeal[] = crmState.deals || [];
  const stageNameById = new Map((crmState.stages || []).map((s) => [s.id, s.name]));

  if (!q) {
    const recentContacts: CrmQuickSearchItem[] = contacts.slice(0, 3).map((c) => ({
      id: `ct-${c.id}`,
      kind: 'contact',
      title: c.name,
      subtitle: [c.company, c.phone].filter(Boolean).join(' · ') || 'Abrir conversa WhatsApp',
      contactId: c.id,
    }));
    return [...QUICK_ACTIONS.slice(0, 5), ...recentContacts];
  }

  const matchedContacts: CrmQuickSearchItem[] = contacts
    .filter((c) => {
      const hay = normalizeSearch(`${c.name} ${c.company || ''} ${c.phone || ''} ${c.email || ''}`);
      return hay.includes(q);
    })
    .slice(0, maxPerGroup)
    .map((c) => ({
      id: `ct-${c.id}`,
      kind: 'contact',
      title: c.name,
      subtitle: [c.company, c.phone].filter(Boolean).join(' · ') || 'Abrir conversa WhatsApp',
      contactId: c.id,
    }));

  const matchedDeals: CrmQuickSearchItem[] = deals
    .filter((d) => {
      const contact = contacts.find((c) => c.id === d.contactId);
      const hay = normalizeSearch(`${d.title} ${contact?.name || ''} ${contact?.company || ''}`);
      return hay.includes(q);
    })
    .slice(0, maxPerGroup)
    .map((d) => ({
      id: `deal-${d.id}`,
      kind: 'deal',
      title: d.title,
      subtitle: `${stageNameById.get(d.stageId) || 'Funil'} · R$ ${(Number(d.value) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
      targetSubView: 'kanban',
    }));

  const matchedActions = QUICK_ACTIONS.filter((a) =>
    normalizeSearch(`${a.title} ${a.subtitle}`).includes(q),
  ).slice(0, maxPerGroup);

  return [...matchedContacts, ...matchedDeals, ...matchedActions];
}
