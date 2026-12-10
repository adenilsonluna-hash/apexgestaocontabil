import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  CheckCircle2,
  Headphones,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Smartphone,
  UserCheck,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import type {
  CrmApexState,
  CrmApexSubView,
  CrmAttendantPresence,
  CrmOverflowAssignment,
  CrmOverflowAssignmentStatus,
  CrmOverflowFlowStatus,
  CrmWhatsappLineCategory,
  CrmWhatsappMonitorVisualStatus,
} from '../../types/crmApex';
import {
  buildLinePatchForMonitorPillState,
  countLinesByMonitorPillState,
  getNextWhatsappMonitorPillState,
  resolveWhatsappMonitorPillState,
  WHATSAPP_MONITOR_PILL_META,
  WHATSAPP_MONITOR_PILL_ORDER,
} from '../../utils/crmWhatsappStatusPill';
import {
  ATTENDANT_PRESENCE_LABELS,
  formatWhatsappPhoneDisplay,
  inferWhatsappLineCategory,
  normalizeWhatsappLines,
  WHATSAPP_LINE_CATEGORY_LABELS,
  WHATSAPP_LINE_ROLE_LABELS,
} from '../../utils/crmWhatsappMulti';
import {
  computeWhatsappMonitoringSnapshot,
  evaluateOverflowRule,
  isAssignmentSlaBreached,
  normalizeOverflowAssignments,
  normalizeOverflowRules,
  OVERFLOW_AI_INTENT_META,
  OVERFLOW_ASSIGNMENT_STATUS_META,
  OVERFLOW_FLOW_STATUS_META,
  rebalanceWaitingOverflows,
  reassignOverflowConversation,
  updateOverflowAssignmentStatus,
} from '../../utils/crmWhatsappOverflow';
import { uid } from '../../utils/format';
import type { WhatsappBridgeClientSnapshot } from './CrmWhatsappConnectView';
import { CrmServicePerformanceReport } from './CrmServicePerformanceReport';
import { CrmWhatsappRoutingConfigPanel } from './CrmWhatsappRoutingConfigPanel';

interface CrmWhatsappMonitoringPanelProps {
  crmState: CrmApexState;
  bridge: WhatsappBridgeClientSnapshot;
  onRefreshStatus: () => Promise<boolean>;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onNavigateSubView: (sub: CrmApexSubView) => void;
  onOpenContactChat: (contactId: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

function formatTimeHms(iso?: string | null): string {
  if (!iso) return '--:--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatElapsedMinutes(iso: string, nowMs: number): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'agora';
  const diffMin = Math.max(0, Math.floor((nowMs - ts) / 60_000));
  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `há ${diffMin} min`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m > 0 ? `há ${h}h ${m}m` : `há ${h}h`;
}

export const CrmWhatsappMonitoringPanel: React.FC<CrmWhatsappMonitoringPanelProps> = ({
  crmState,
  bridge,
  onRefreshStatus,
  onUpdateCrmState,
  onNavigateSubView,
  onOpenContactChat,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'ao_vivo' | 'relatorio' | 'regras'>('ao_vivo');
  const [refreshing, setRefreshing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastUpdatedIso, setLastUpdatedIso] = useState(() => new Date().toISOString());
  const [categoryFilter, setCategoryFilter] = useState<'all' | CrmWhatsappLineCategory>('all');
  const [pillFilter, setPillFilter] = useState<'all' | CrmWhatsappMonitorVisualStatus>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CrmOverflowAssignmentStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick real-time overflow test bar
  const [testBarOpen, setTestBarOpen] = useState(false);
  const [testClientName, setTestClientName] = useState('Fernanda Costa');
  const [testFlowStatus, setTestFlowStatus] =
    useState<CrmOverflowFlowStatus>('duvida_financeira');
  const [testSummary, setTestSummary] = useState(
    'Solicitou 2ª via do boleto e orientação sobre imposto DAS.',
  );

  // Live 5-second ticker for real-time elapsed timers
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
      setLastUpdatedIso(new Date().toISOString());
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  const whatsappLines = useMemo(
    () => normalizeWhatsappLines(crmState.whatsappLines, bridge.phoneNumber || crmState.connection.phoneNumber),
    [crmState.whatsappLines, bridge.phoneNumber, crmState.connection.phoneNumber],
  );

  const overflowRules = useMemo(
    () => normalizeOverflowRules(crmState.overflowRules, whatsappLines),
    [crmState.overflowRules, whatsappLines],
  );

  const assignments = useMemo(
    () =>
      normalizeOverflowAssignments(crmState.overflowAssignments, {
        contacts: crmState.contacts,
        conversations: crmState.conversations,
        lines: whatsappLines,
        rules: overflowRules,
      }),
    [crmState.overflowAssignments, crmState.contacts, crmState.conversations, whatsappLines, overflowRules],
  );

  const snapshot = useMemo(
    () =>
      computeWhatsappMonitoringSnapshot({
        lines: whatsappLines,
        assignments,
        primaryBridgeStatus: bridge.status,
        primaryBridgePhone: bridge.phoneNumber,
      }),
    [whatsappLines, assignments, bridge.status, bridge.phoneNumber],
  );

  const enrichedLines = useMemo(
    () =>
      snapshot.linesStatus.map((item) => ({
        ...item,
        pillState: resolveWhatsappMonitorPillState({
          line: item.line,
          effectiveConnectionStatus: item.effectiveConnectionStatus,
          waitingChatsCount: item.waitingChatsCount,
          isOverloaded: item.isOverloaded,
        }),
      })),
    [snapshot.linesStatus],
  );

  const pillCounts = useMemo(
    () => countLinesByMonitorPillState(enrichedLines.map((l) => l.pillState)),
    [enrichedLines],
  );

  const filteredLines = useMemo(() => {
    return enrichedLines.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (pillFilter !== 'all' && item.pillState !== pillFilter) return false;
      return true;
    });
  }, [enrichedLines, categoryFilter, pillFilter]);

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assignments.filter((item) => {
      if (categoryFilter !== 'all' && item.targetCategory !== categoryFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const line = whatsappLines.find((l) => l.id === item.targetLineId);
        const hay = `${item.contactName} ${item.contactPhone} ${item.attendantName} ${item.flowName} ${item.summary || ''} ${line?.label || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [assignments, categoryFilter, statusFilter, searchQuery, whatsappLines]);

  const slaBreachedWaitingCount = useMemo(
    () =>
      assignments.filter(
        (a) => a.status === 'aguardando' && isAssignmentSlaBreached(a, overflowRules, nowMs),
      ).length,
    [assignments, overflowRules, nowMs],
  );

  const handleRebalanceSlaQueue = () => {
    let summaryMsg = '';
    let count = 0;
    onUpdateCrmState((prev) => {
      const currentLines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      const currentRules = normalizeOverflowRules(prev.overflowRules, currentLines);
      const currentAssignments = normalizeOverflowAssignments(prev.overflowAssignments, {
        contacts: prev.contacts,
        conversations: prev.conversations,
        lines: currentLines,
        rules: currentRules,
      });
      const res = rebalanceWaitingOverflows({
        assignments: currentAssignments,
        lines: currentLines,
        rules: currentRules,
      });
      summaryMsg = res.summary;
      count = res.rebalancedCount;
      return {
        ...prev,
        overflowAssignments: res.assignments,
      };
    });
    onNotify(summaryMsg, count > 0);
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
      const now = Date.now();
      setNowMs(now);
      setLastUpdatedIso(new Date(now).toISOString());
    } finally {
      setRefreshing(false);
    }
  };

  const handleChangeAttendantPresence = (
    lineId: string,
    attendantStatus: CrmAttendantPresence,
  ) => {
    onUpdateCrmState((prev) => {
      const currentLines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      return {
        ...prev,
        whatsappLines: currentLines.map((l) =>
          l.id === lineId
            ? { ...l, attendantStatus, lastHeartbeatIso: new Date().toISOString() }
            : l,
        ),
      };
    });
    const line = whatsappLines.find((l) => l.id === lineId);
    onNotify(
      `Presença de ${line?.attendantName || line?.label || 'atendente'} alterada para ${ATTENDANT_PRESENCE_LABELS[attendantStatus].label}.`,
      true,
    );
  };

  const handleSetLinePillState = (
    lineId: string,
    nextState: CrmWhatsappMonitorVisualStatus,
  ) => {
    const nowIso = new Date().toISOString();
    onUpdateCrmState((prev) => {
      const currentLines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      return {
        ...prev,
        whatsappLines: currentLines.map((l) =>
          l.id === lineId ? buildLinePatchForMonitorPillState(l, nextState, nowIso) : l,
        ),
      };
    });
    const line = whatsappLines.find((l) => l.id === lineId);
    onNotify(
      `Status de ${line?.label || 'WhatsApp'} alterado para "${WHATSAPP_MONITOR_PILL_META[nextState].label}".`,
      true,
    );
  };

  const handleToggleLineConnection = (lineId: string) => {
    const target = enrichedLines.find((item) => item.line.id === lineId);
    if (!target) return;
    const nextState: CrmWhatsappMonitorVisualStatus =
      target.pillState === 'offline' ? 'online' : 'offline';
    handleSetLinePillState(lineId, nextState);
  };

  const handleReassignConversation = (assignmentId: string, nextLineId: string) => {
    const targetLine = whatsappLines.find((l) => l.id === nextLineId);
    if (!targetLine) return;
    onUpdateCrmState((prev) => {
      const currentLines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      const currentRules = normalizeOverflowRules(prev.overflowRules, currentLines);
      const currentAssignments = normalizeOverflowAssignments(prev.overflowAssignments, {
        contacts: prev.contacts,
        conversations: prev.conversations,
        lines: currentLines,
        rules: currentRules,
      });
      return {
        ...prev,
        overflowAssignments: reassignOverflowConversation(
          currentAssignments,
          assignmentId,
          targetLine,
        ),
      };
    });
    onNotify(
      `Conversa transferida para ${targetLine.attendantName || targetLine.label} (${targetLine.label}).`,
      true,
    );
  };

  const handleUpdateStatus = (
    assignmentId: string,
    nextStatus: CrmOverflowAssignmentStatus,
  ) => {
    onUpdateCrmState((prev) => {
      const currentLines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      const currentRules = normalizeOverflowRules(prev.overflowRules, currentLines);
      const currentAssignments = normalizeOverflowAssignments(prev.overflowAssignments, {
        contacts: prev.contacts,
        conversations: prev.conversations,
        lines: currentLines,
        rules: currentRules,
      });
      return {
        ...prev,
        overflowAssignments: updateOverflowAssignmentStatus(
          currentAssignments,
          assignmentId,
          nextStatus,
        ),
      };
    });
    onNotify(
      `Status do atendimento atualizado para "${OVERFLOW_ASSIGNMENT_STATUS_META[nextStatus].label}".`,
      true,
    );
  };

  const handleSimulateLiveOverflow = (e: React.FormEvent) => {
    e.preventDefault();
    const clientName = testClientName.trim() || 'Novo Lead WhatsApp';
    const triagemLine =
      whatsappLines.find((l) => l.role === 'triagem_automatica') || whatsappLines[0];

    const decision = evaluateOverflowRule({
      flowStatus: testFlowStatus,
      messageText: testSummary,
      lines: whatsappLines,
      rules: overflowRules,
      assignments,
      excludeLineId: triagemLine?.id,
    });

    if (!decision.targetLine) {
      onNotify('Nenhum WhatsApp ativo disponível para receber o transbordo.', false);
      return;
    }

    const nowIso = new Date().toISOString();
    const newAssignment: CrmOverflowAssignment = {
      id: `ov-asg-${uid()}`,
      contactName: clientName,
      contactPhone: '(11) 98420-3100',
      sourceLineId: triagemLine?.id,
      targetLineId: decision.targetLine.id,
      targetCategory: decision.targetCategory,
      attendantName: decision.attendantName,
      flowName: 'Fluxo Multi-WhatsApp Automático',
      flowStatus: testFlowStatus,
      detectedIntent: decision.detectedIntent || undefined,
      matchedBy: decision.matchedBy || undefined,
      ruleId: decision.matchedRule?.id,
      ruleName: decision.matchedRule?.name || 'Roteamento por Categoria',
      status: 'em_atendimento',
      firstResponseSeconds: 45,
      summary: testSummary.trim() || OVERFLOW_FLOW_STATUS_META[testFlowStatus].description,
      transferredAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    onUpdateCrmState((prev) => {
      const currentLines = normalizeWhatsappLines(prev.whatsappLines, prev.connection.phoneNumber);
      const currentRules = normalizeOverflowRules(prev.overflowRules, currentLines);
      const currentAssignments = normalizeOverflowAssignments(prev.overflowAssignments, {
        contacts: prev.contacts,
        conversations: prev.conversations,
        lines: currentLines,
        rules: currentRules,
      });
      return {
        ...prev,
        overflowAssignments: [newAssignment, ...currentAssignments].slice(0, 100),
      };
    });

    onNotify(decision.reason, true);
    setTestBarOpen(false);
  };

  return (
    <div className="space-y-4" data-testid="crm-whatsapp-monitoring-panel">
      {/* Top 3-Tab Hub Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#111A2E] border border-slate-200 dark:border-slate-800"
          role="tablist"
          aria-label="Seções de monitoramento e performance de atendimento"
        >
          {(
            [
              { id: 'ao_vivo', label: 'Monitoramento Ao Vivo', icon: Activity },
              { id: 'relatorio', label: 'Relatório de Performance', icon: BarChart3 },
              { id: 'regras', label: 'Regras de Transbordo', icon: SlidersHorizontal },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                data-testid={`monitor-hub-tab-${tab.id}`}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-lg transition cursor-pointer whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === 'ao_vivo' && snapshot.waitingOverflowChats > 0 && (
          <button
            type="button"
            onClick={handleRebalanceSlaQueue}
            data-testid="monitor-rebalance-sla-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-400/50 bg-amber-50 dark:bg-amber-500/15 px-3.5 py-2 text-xs font-extrabold text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25 transition cursor-pointer whitespace-nowrap"
          >
            <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              Redistribuir Fila ({snapshot.waitingOverflowChats}
              {slaBreachedWaitingCount > 0 ? ` · ${slaBreachedWaitingCount} SLA` : ''})
            </span>
          </button>
        )}
      </div>

      {activeTab === 'relatorio' && (
        <CrmServicePerformanceReport
          crmState={crmState}
          onUpdateCrmState={onUpdateCrmState}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'regras' && (
        <CrmWhatsappRoutingConfigPanel
          crmState={crmState}
          onUpdateCrmState={onUpdateCrmState}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'ao_vivo' && (
        <>
          {/* Top Real-Time Monitoring Strip */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <h3 className="font-extrabold text-slate-900 dark:text-slate-100">
                  Monitoramento de WhatsApps & Transbordos em Tempo Real
                </h3>
                <span className="text-slate-500 dark:text-slate-400" aria-hidden="true">
                  ·
                </span>
                <span
                  className="font-mono-num tabular-nums text-xs font-bold text-teal-700 dark:text-teal-300"
                  data-testid="monitor-connected-summary"
                >
                  {snapshot.connectedLines} de {snapshot.totalLines} conectado(s)
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
                Monitoramento contínuo (5s) · Atualizado às {formatTimeHms(lastUpdatedIso)} ·{' '}
                {overflowRules.filter((r) => r.enabled).length} regra(s) de transbordo ativa(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setTestBarOpen((v) => !v)}
                data-testid="monitor-toggle-test-btn"
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-3 py-2 text-xs font-extrabold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Simular Transbordo</span>
              </button>

              <button
                type="button"
                onClick={() => void handleManualRefresh()}
                disabled={refreshing}
                data-testid="monitor-refresh-btn"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs font-bold text-teal-900 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-teal-600 dark:text-teal-400 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Atualizar</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateSubView('configuracoes_crm')}
                data-testid="monitor-open-config-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-3.5 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Configurar Canais & Regras</span>
              </button>
            </div>
          </section>

      {/* Optional Inline Live Overflow Simulator Drawer */}
      {testBarOpen && (
        <form
          onSubmit={handleSimulateLiveOverflow}
          data-testid="monitor-simulate-form"
          className="rounded-2xl border border-teal-300 dark:border-teal-500/40 bg-slate-100/90 dark:bg-[#111F36] px-5 py-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                Disparar Teste de Transbordo Automático
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-slate-300">
                Aplica as regras ativas conforme o status do fluxo e atribui a conversa em tempo real ao WhatsApp e atendente disponíveis.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <label className="md:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Nome do Cliente
              <input
                type="text"
                value={testClientName}
                onChange={(e) => setTestClientName(e.target.value)}
                data-testid="monitor-sim-client-input"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <label className="md:col-span-3 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Status do Fluxo
              <select
                value={testFlowStatus}
                onChange={(e) => setTestFlowStatus(e.target.value as CrmOverflowFlowStatus)}
                data-testid="monitor-sim-status-select"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                {(Object.keys(OVERFLOW_FLOW_STATUS_META) as CrmOverflowFlowStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {OVERFLOW_FLOW_STATUS_META[key].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="md:col-span-4 block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Resumo / Contexto da Conversa
              <input
                type="text"
                value={testSummary}
                onChange={(e) => setTestSummary(e.target.value)}
                data-testid="monitor-sim-summary-input"
                className="mt-1 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
              />
            </label>

            <div className="md:col-span-2">
              <button
                type="submit"
                data-testid="monitor-sim-submit-btn"
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-3 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Transbordar</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 4 Single-Elevation KPI Cards */}
      <section
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        aria-label="Resumo do monitoramento de WhatsApps"
      >
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">WhatsApps Conectados</span>
            <Wifi className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-teal-600 dark:text-teal-400"
              data-testid="monitor-kpi-connected"
            >
              {snapshot.connectedLines}
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              de {snapshot.totalLines} canal(is)
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            {snapshot.disconnectedLines} desconectado(s)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Distribuição de Canais</span>
            <Smartphone className="h-4 w-4 text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
              {snapshot.atendimentoLines} / {snapshot.suporteFinanceiroLines}
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
            Atendimento · Suporte/Financeiro
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Em Atendimento Humano</span>
            <Headphones className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100"
              data-testid="monitor-kpi-active-overflow"
            >
              {snapshot.activeOverflowChats}
            </span>
            <span className="text-xs text-teal-700 dark:text-teal-300">conversa(s) ativa(s)</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            {snapshot.resolvedOverflowChats} concluída(s) hoje
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Fila de Transbordo</span>
            <UserCheck className="h-4 w-4 text-amber-400" aria-hidden="true" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-amber-300"
              data-testid="monitor-kpi-waiting-overflow"
            >
              {snapshot.waitingOverflowChats}
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-300">aguardando atendente</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
            Redistribuição automática se ocupado
          </div>
        </div>
      </section>

      {/* Connected WhatsApp Channels Status Grid */}
      <section
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
        data-testid="crm-wa-monitor-lines"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Status de Todos os WhatsApps Conectados
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Acompanhe conexão, categoria (Atendimento ou Suporte/Financeiro), disponibilidade do atendente e carga atual
            </p>
          </div>

          {/* Segmented Category & Status Pill Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800"
              role="group"
              aria-label="Filtrar canais por status operacional"
              data-testid="monitor-pill-filter-bar"
            >
              <button
                type="button"
                onClick={() => setPillFilter('all')}
                data-testid="monitor-pill-filter-all"
                className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all duration-200 cursor-pointer whitespace-nowrap ${
                  pillFilter === 'all'
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Todos ({enrichedLines.length})
              </button>
              {WHATSAPP_MONITOR_PILL_ORDER.map((stateId) => {
                const meta = WHATSAPP_MONITOR_PILL_META[stateId];
                const active = pillFilter === stateId;
                return (
                  <button
                    key={stateId}
                    type="button"
                    onClick={() => setPillFilter(stateId)}
                    data-testid={`monitor-pill-filter-${stateId}`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-full border transition-all duration-300 cursor-pointer whitespace-nowrap ${
                      active
                        ? `${meta.pillClasses} ring-2 ${meta.accentRingClasses}`
                        : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${meta.dotClasses}`} aria-hidden="true" />
                    <span>
                      {meta.label} ({pillCounts[stateId]})
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              className="flex items-center gap-1 p-1 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800"
              role="group"
              aria-label="Filtrar canais por categoria"
            >
              {(
                [
                  { id: 'all', label: `Setores (${snapshot.totalLines})` },
                  { id: 'atendimento', label: `Atendimento (${snapshot.atendimentoLines})` },
                  {
                    id: 'suporte_financeiro',
                    label: `Suporte/Fin. (${snapshot.suporteFinanceiroLines})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  data-testid={`monitor-cat-filter-${tab.id}`}
                  className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                    categoryFilter === tab.id
                      ? 'bg-teal-600 dark:bg-teal-500 text-white dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
          {filteredLines.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Nenhum canal WhatsApp neste status. Clique em &ldquo;Todos&rdquo; para ver todos os números.
            </div>
          ) : (
            filteredLines.map((item) => {
              const roleMeta = WHATSAPP_LINE_ROLE_LABELS[item.line.role];
              const presence = item.line.attendantStatus || 'disponivel';
              const presenceMeta = ATTENDANT_PRESENCE_LABELS[presence];
              const openTotal = item.activeChatsCount + item.waitingChatsCount;
              const pillMeta = WHATSAPP_MONITOR_PILL_META[item.pillState];
              const nextPillState = getNextWhatsappMonitorPillState(item.pillState);

              return (
                <div
                  key={item.line.id}
                  data-testid={`monitor-line-row-${item.line.id}`}
                  className="px-5 py-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center hover:bg-slate-50/90 dark:hover:bg-[#061120]/70 transition-colors duration-200"
                >
                  {/* Line identity & Interactive Visual Status Pill */}
                  <div className="lg:col-span-4 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                        {item.line.label}
                      </span>

                      {/* Dedicated Visual Status Pill with smooth color transition & live indicator */}
                      <button
                        type="button"
                        onClick={() => handleSetLinePillState(item.line.id, nextPillState)}
                        title={`Clique para alternar para "${WHATSAPP_MONITOR_PILL_META[nextPillState].label}"`}
                        data-testid={`monitor-status-pill-${item.line.id}`}
                        data-status={item.pillState}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold transition-all duration-300 ease-out active:scale-95 cursor-pointer whitespace-nowrap ${pillMeta.pillClasses}`}
                      >
                        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                          {pillMeta.pingClasses && (
                            <span
                              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-70 ${pillMeta.pingClasses}`}
                            />
                          )}
                          <span
                            className={`relative inline-flex rounded-full h-2 w-2 transition-colors duration-300 ${pillMeta.dotClasses}`}
                          />
                        </span>
                        <span>{pillMeta.label}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-mono-num tabular-nums text-teal-700 dark:text-teal-300 font-semibold">
                        {item.phoneDisplay}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{roleMeta.shortLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.categoryLabel}</span>
                    </div>
                  </div>

                  {/* Direct 3-State Smooth Status Pill Switcher */}
                  <div className="lg:col-span-3 min-w-0">
                    <div
                      className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#0B1120] p-1"
                      role="group"
                      aria-label={`Alternar status de ${item.line.label}`}
                    >
                      {WHATSAPP_MONITOR_PILL_ORDER.map((stateId) => {
                        const m = WHATSAPP_MONITOR_PILL_META[stateId];
                        const isCurrent = item.pillState === stateId;
                        const compactLabel =
                          stateId === 'aguardando_transbordo' ? 'Transbordo' : m.label;
                        return (
                          <button
                            key={stateId}
                            type="button"
                            onClick={() => handleSetLinePillState(item.line.id, stateId)}
                            data-testid={`monitor-pill-set-${item.line.id}-${stateId}`}
                            aria-pressed={isCurrent}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition-all duration-300 ease-out cursor-pointer whitespace-nowrap ${
                              isCurrent
                                ? `${m.pillClasses} shadow-2xs`
                                : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${m.dotClasses}`}
                              aria-hidden="true"
                            />
                            <span>{compactLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Attendant & Live Presence Control */}
                  <div className="lg:col-span-2 flex items-center gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {item.attendantName}
                      </div>
                      <div className={`text-[11px] font-semibold ${presenceMeta.toneClass}`}>
                        {presenceMeta.label}
                      </div>
                    </div>
                    <select
                      aria-label={`Disponibilidade de ${item.attendantName}`}
                      value={presence}
                      data-testid={`monitor-presence-select-${item.line.id}`}
                      onChange={(e) =>
                        handleChangeAttendantPresence(
                          item.line.id,
                          e.target.value as CrmAttendantPresence,
                        )
                      }
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer shrink-0"
                    >
                      <option value="disponivel">Disponível</option>
                      <option value="ocupado">Ocupado</option>
                      <option value="ausente">Ausente</option>
                    </select>
                  </div>

                  {/* Live Chat Load & Action */}
                  <div className="lg:col-span-3 flex items-center justify-between lg:justify-end gap-3">
                    <div className="min-w-[105px]">
                      <div className="flex items-center justify-between text-[11px] font-mono-num tabular-nums">
                        <span className="text-slate-600 dark:text-slate-300">Carga</span>
                        <span
                          className={
                            item.isOverloaded
                              ? 'text-amber-600 dark:text-amber-300 font-bold'
                              : 'text-slate-900 dark:text-slate-100 font-bold'
                          }
                        >
                          {openTotal}/{item.maxConcurrentChats}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#0B1120] overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            item.pillState === 'offline'
                              ? 'bg-rose-400'
                              : item.pillState === 'aguardando_transbordo' || item.isOverloaded
                                ? 'bg-amber-400'
                                : 'bg-emerald-500 dark:bg-emerald-400'
                          }`}
                          style={{ width: `${Math.max(4, item.loadPercent)}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleLineConnection(item.line.id)}
                      data-testid={`monitor-toggle-line-${item.line.id}`}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-all duration-200 cursor-pointer whitespace-nowrap ${
                        item.pillState !== 'offline'
                          ? 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 hover:border-rose-400 dark:hover:border-rose-500/50 hover:text-rose-700 dark:hover:text-rose-200'
                          : 'border-emerald-300 dark:border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-500/25'
                      }`}
                    >
                      {item.pillState !== 'offline' ? (
                        <>
                          <WifiOff className="h-3 w-3" aria-hidden="true" />
                          <span>Pausar</span>
                        </>
                      ) : (
                        <>
                          <Wifi className="h-3 w-3" aria-hidden="true" />
                          <span>Conectar</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Real-Time Overflowed Conversations Table */}
      <section
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden"
        data-testid="crm-wa-monitor-overflow-table"
      >
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
              Conversas Transbordadas por Atendente (Tempo Real)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Veja exatamente qual atendente e qual WhatsApp está cuidando de cada cliente e reatribua em 1 clique
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                data-testid="monitor-overflow-search"
                placeholder="Buscar cliente ou atendente..."
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-[#6C8EAE] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none w-52"
              />
            </div>

            <select
              aria-label="Filtrar por situação do atendimento"
              value={statusFilter}
              data-testid="monitor-status-filter"
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | CrmOverflowAssignmentStatus)
              }
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
            >
              <option value="all">Todas as situações ({assignments.length})</option>
              <option value="em_atendimento">Em atendimento</option>
              <option value="aguardando">Aguardando atendente</option>
              <option value="resolvida">Resolvidas</option>
            </select>
          </div>
        </div>

        {filteredAssignments.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Nenhuma conversa transbordada encontrada neste filtro.
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Ajuste o filtro ou clique em “Simular Transbordo” para validar o roteamento automático.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] text-[11px] font-bold text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3">Cliente & Contexto</th>
                  <th className="py-2.5 px-3">WhatsApp & Categoria</th>
                  <th className="py-2.5 px-3">Atendente Responsável</th>
                  <th className="py-2.5 px-3">Status do Fluxo</th>
                  <th className="py-2.5 px-3">Situação</th>
                  <th className="py-2.5 px-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800 text-xs">
                {filteredAssignments.map((item) => {
                  const targetLine = whatsappLines.find((l) => l.id === item.targetLineId);
                  const statusMeta = OVERFLOW_ASSIGNMENT_STATUS_META[item.status];
                  const flowStatusMeta = OVERFLOW_FLOW_STATUS_META[item.flowStatus];
                  const catLabel = WHATSAPP_LINE_CATEGORY_LABELS[item.targetCategory].label;

                  return (
                    <tr
                      key={item.id}
                      data-testid={`monitor-overflow-row-${item.id}`}
                      className="hover:bg-slate-50/90 dark:hover:bg-[#061120]/70 transition"
                    >
                      <td className="py-3 px-3 align-top max-w-[200px]">
                        <div className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                          {item.contactName}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums truncate">
                          {formatWhatsappPhoneDisplay(item.contactPhone) || item.contactPhone}
                        </div>
                        {item.summary && (
                          <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                            {item.summary}
                          </p>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top max-w-[195px]">
                        <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                          {targetLine?.label || 'WhatsApp da Equipe'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 truncate">
                          <span>{catLabel}</span>
                          {targetLine?.phoneNumber && (
                            <>
                              <span className="mx-1" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono-num tabular-nums text-teal-700 dark:text-teal-300">
                                {formatWhatsappPhoneDisplay(targetLine.phoneNumber)}
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div className="font-extrabold text-slate-900 dark:text-slate-100 truncate max-w-[160px]">
                          {item.attendantName}
                        </div>
                        <select
                          aria-label={`Reatribuir conversa de ${item.contactName}`}
                          value={item.targetLineId}
                          data-testid={`monitor-reassign-select-${item.id}`}
                          onChange={(e) => handleReassignConversation(item.id, e.target.value)}
                          className="mt-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer w-[160px]"
                        >
                          {whatsappLines.map((line) => (
                            <option key={line.id} value={line.id}>
                              {line.attendantName || line.label} ({WHATSAPP_LINE_CATEGORY_LABELS[inferWhatsappLineCategory(line)].label})
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3 px-3 align-top max-w-[165px]">
                        <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {item.detectedIntent
                            ? OVERFLOW_AI_INTENT_META[item.detectedIntent].shortLabel
                            : flowStatusMeta.shortLabel}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 truncate">
                          {item.ruleName || item.flowName}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <div className={`font-bold ${statusMeta.textClass}`}>
                          {statusMeta.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 font-mono-num tabular-nums flex items-center gap-1">
                          <span>{formatElapsedMinutes(item.transferredAtIso, nowMs)}</span>
                          {item.status === 'aguardando' &&
                            isAssignmentSlaBreached(item, overflowRules, nowMs) && (
                              <span
                                className="inline-flex items-center gap-0.5 font-bold text-amber-300"
                                title="Tempo de espera acima do SLA configurado"
                              >
                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                SLA
                              </span>
                            )}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {item.status === 'aguardando' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(item.id, 'em_atendimento')}
                              data-testid={`monitor-assume-btn-${item.id}`}
                              className="rounded-lg border border-teal-300 dark:border-teal-500/50 bg-teal-50/60 dark:bg-[#0F242A] px-2 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-500/20 transition cursor-pointer"
                            >
                              Assumir
                            </button>
                          )}

                          {item.status !== 'resolvida' ? (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(item.id, 'resolvida')}
                              data-testid={`monitor-resolve-btn-${item.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] font-bold text-teal-900 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
                            >
                              <CheckCircle2 className="h-3 w-3 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                              <span>Concluir</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleUpdateStatus(item.id, 'em_atendimento')}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-[#ECFDF5] transition cursor-pointer"
                            >
                              Reabrir
                            </button>
                          )}

                          {item.contactId && (
                            <button
                              type="button"
                              onClick={() => onOpenContactChat(item.contactId!)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:border-[#38BDF8] transition cursor-pointer"
                            >
                              <MessageSquare className="h-3 w-3" aria-hidden="true" />
                              <span>Chat</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
};
