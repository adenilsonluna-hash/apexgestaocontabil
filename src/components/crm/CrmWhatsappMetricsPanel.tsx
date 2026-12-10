import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  Loader2,
  MessageSquare,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CrmApexState, CrmApexSubView } from '../../types/crmApex';
import {
  compileAgentKnowledgeContext,
  compileAgentSystemPrompt,
} from '../../utils/crmApexEngine';
import { computeWhatsappMetrics } from '../../utils/crmAutoResponder';
import { normalizeWhatsappLines } from '../../utils/crmWhatsappMulti';
import {
  computeWhatsappMonitoringSnapshot,
  normalizeOverflowAssignments,
  normalizeOverflowRules,
} from '../../utils/crmWhatsappOverflow';
import { uid } from '../../utils/format';
import type { WhatsappBridgeClientSnapshot } from './CrmWhatsappConnectView';

interface CrmWhatsappMetricsPanelProps {
  crmState: CrmApexState;
  bridge: WhatsappBridgeClientSnapshot;
  compactMode?: boolean;
  onRefreshStatus: () => Promise<boolean>;
  onNavigateSubView: (sub: CrmApexSubView) => void;
  onOpenContactChat: (contactId: string) => void;
}

interface AssistantChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAtIso: string;
  model?: string;
}

interface AssistantRolePreset {
  id: string;
  label: string;
  systemInstruction: string;
}

const BASE_ASSISTANT_ROLES: AssistantRolePreset[] = [
  {
    id: 'role-atendimento',
    label: 'Atendimento WhatsApp',
    systemInstruction:
      'Você é o especialista em operação de atendimento WhatsApp do CRM APEX. Ajude o gestor a interpretar métricas de envio e recebimento, redigir respostas rápidas cordiais e estruturar gatilhos de atendimento automático. Seja direto, prático e responda sempre em português brasileiro.',
  },
  {
    id: 'role-comercial',
    label: 'Comercial B2B',
    systemInstruction:
      'Você é um estrategista comercial B2B do CRM APEX. Auxilie o gestor na qualificação de leads, follow-up no WhatsApp, quebra de objeções de preço e conversão de propostas em contratos fechados. Responda em português brasileiro com clareza executiva.',
  },
  {
    id: 'role-contabil',
    label: 'Contábil & Fiscal',
    systemInstruction:
      'Você é um consultor contábil e fiscal sênior da APEX. Apoie a equipe na resposta a dúvidas frequentes de clientes no WhatsApp sobre boletos, guias DAS/DARF, Simples Nacional, Lucro Presumido/Real e prazos fiscais. Responda em português brasileiro objetivo.',
  },
];

const QUICK_ASSISTANT_PROMPTS = [
  'Resuma a operação do meu WhatsApp hoje com base nos números atuais.',
  'Crie uma mensagem curta de follow-up para clientes que pediram orçamento.',
  'Sugira 3 regras de Auto-Responder úteis para escritório contábil.',
];

function formatTimeHm(iso?: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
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

export const CrmWhatsappMetricsPanel: React.FC<CrmWhatsappMetricsPanelProps> = ({
  crmState,
  bridge,
  compactMode = false,
  onRefreshStatus,
  onNavigateSubView,
  onOpenContactChat,
}) => {
  const [refreshing, setRefreshing] = useState(false);
  const [lastManualCheckIso, setLastManualCheckIso] = useState<string>(
    bridge.lastCheckedAtIso || new Date().toISOString(),
  );

  // Multi-turn Gemini CRM Assistant state
  const [selectedRoleId, setSelectedRoleId] = useState<string>('role-atendimento');
  const [selectedModel, setSelectedModel] = useState<'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'>(
    'gemini-4-hydrogen',
  );
  const [chatMessages, setChatMessages] = useState<AssistantChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (bridge.lastCheckedAtIso) {
      setLastManualCheckIso(bridge.lastCheckedAtIso);
    }
  }, [bridge.lastCheckedAtIso]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [chatMessages.length, chatLoading]);

  const metrics = useMemo(
    () =>
      computeWhatsappMetrics(crmState, {
        status: bridge.status,
        mode: bridge.mode,
        phoneNumber: bridge.phoneNumber,
        profileName: bridge.profileName,
        connectedAtIso: bridge.connectedAtIso,
        contactsCount: bridge.contactsCount,
        serverSentCount: bridge.serverSentCount,
        serverReceivedTodayCount: bridge.serverReceivedTodayCount,
        lastCheckedAtIso: bridge.lastCheckedAtIso,
      }),
    [crmState, bridge],
  );

  const multiWaSnapshot = useMemo(() => {
    const lines = normalizeWhatsappLines(
      crmState.whatsappLines,
      bridge.phoneNumber || crmState.connection.phoneNumber,
    );
    const rules = normalizeOverflowRules(crmState.overflowRules, lines);
    const assignments = normalizeOverflowAssignments(crmState.overflowAssignments, {
      contacts: crmState.contacts,
      conversations: crmState.conversations,
      lines,
      rules,
    });
    return computeWhatsappMonitoringSnapshot({
      lines,
      assignments,
      primaryBridgeStatus: bridge.status,
      primaryBridgePhone: bridge.phoneNumber,
    });
  }, [crmState, bridge.status, bridge.phoneNumber]);

  const roleOptions: AssistantRolePreset[] = useMemo(() => {
    const agentRoles: AssistantRolePreset[] = crmState.aiAgents.map((agent) => ({
      id: `agent:${agent.id}`,
      label: `Persona: ${agent.name}`,
      systemInstruction: [
        compileAgentSystemPrompt(agent),
        compileAgentKnowledgeContext(agent)
          ? `Base de conhecimento:\n${compileAgentKnowledgeContext(agent)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    }));
    return [...BASE_ASSISTANT_ROLES, ...agentRoles];
  }, [crmState.aiAgents]);

  const activeRole = useMemo(
    () => roleOptions.find((r) => r.id === selectedRoleId) || roleOptions[0],
    [roleOptions, selectedRoleId],
  );

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshStatus();
      setLastManualCheckIso(new Date().toISOString());
    } finally {
      setRefreshing(false);
    }
  };

  const handleSendChat = async (overrideText?: string) => {
    if (chatLoading) return;
    const text = (overrideText !== undefined ? overrideText : chatInput).trim();
    if (!text) return;

    const userTurn: AssistantChatMessage = {
      id: `g-u-${uid()}`,
      role: 'user',
      text,
      createdAtIso: new Date().toISOString(),
    };

    const historySnapshot = chatMessages.map((m) => ({ role: m.role, text: m.text }));
    setChatMessages((prev) => [...prev, userTurn]);
    if (overrideText === undefined) setChatInput('');
    setChatError(null);
    setChatLoading(true);

    const liveMetricsContext = [
      'Contexto atual do Painel WhatsApp (tempo real):',
      `- Status da conexão WhatsApp: ${metrics.statusLabel}${bridge.phoneNumber ? ` (${bridge.phoneNumber})` : ''}`,
      `- Total de mensagens enviadas: ${metrics.totalMessagesSent} (${metrics.sentByHuman} humanas, ${metrics.sentByAi} por IA, ${metrics.sentToday} hoje)`,
      `- Mensagens recebidas hoje: ${metrics.receivedToday} (total histórico: ${metrics.totalReceived}, não lidas: ${metrics.unreadMessages})`,
      `- Conversas abertas: ${metrics.openConversations} · Contatos no CRM: ${metrics.totalContacts}`,
      `- Regras de Auto-Responder ativas: ${metrics.activeAutoResponderRules}/${metrics.totalAutoResponderRules} (${metrics.totalAutoRepliesTriggered} disparos automáticos)`,
    ].join('\n');

    try {
      const res = await fetch('/api/crm-apex/gemini-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'apex-ui',
        },
        body: JSON.stringify({
          message: text,
          history: historySnapshot,
          systemInstruction: `${activeRole.systemInstruction}\n\n${liveMetricsContext}`,
          model: selectedModel,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        model?: string;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.reply) {
        throw new Error(data.error || 'Não foi possível obter resposta do assistente Gemini.');
      }

      const modelTurn: AssistantChatMessage = {
        id: `g-m-${uid()}`,
        role: 'model',
        text: data.reply,
        createdAtIso: new Date().toISOString(),
        model: data.model || selectedModel,
      };
      setChatMessages((prev) => [...prev, modelTurn]);
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Falha de comunicação com o assistente Gemini.',
      );
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="crm-whatsapp-metrics-panel">
      {!compactMode && (
        <>
          {/* Real-Time Connection Strip */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              metrics.isOnline
                ? 'border-teal-300 dark:border-teal-500/50 bg-teal-50 dark:bg-teal-500/16 text-teal-600 dark:text-teal-400'
                : 'border-[#254A4C] bg-slate-50 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
            }`}
          >
            {metrics.isOnline ? <Wifi className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 ${
                  metrics.isOnline
                    ? 'bg-teal-600 dark:bg-teal-500'
                    : metrics.rawStatus === 'connecting' || metrics.rawStatus === 'qr_ready'
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                }`}
                aria-hidden="true"
              />
              <h3
                className="text-sm font-extrabold text-slate-900 dark:text-slate-100"
                data-testid="crm-wa-realtime-status"
              >
                WhatsApp {metrics.statusLabel}
              </h3>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {metrics.isOnline
                  ? `· ${bridge.phoneNumber || bridge.profileName || 'Sessão ativa'}`
                  : '· Aguardando pareamento via QR Code'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              Atualização em tempo real (5s) · Última checagem às {formatTimeHms(lastManualCheckIso)}
              {metrics.isOnline && bridge.connectedAtIso
                ? ` · Conectado desde ${formatTimeHm(bridge.connectedAtIso)}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            data-testid="crm-wa-refresh-metrics-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3.5 py-2 text-xs font-bold text-teal-900 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-teal-600 dark:text-teal-400 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Atualizar agora</span>
          </button>

          {metrics.isOnline ? (
            <button
              type="button"
              onClick={() => onNavigateSubView('conversas')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Abrir Conversas</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigateSubView('whatsapp')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-4 py-2 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 transition cursor-pointer whitespace-nowrap"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>Conectar WhatsApp</span>
            </button>
          )}
        </div>
      </section>

      {/* Multi-WhatsApp Live Monitor Shortcut Strip */}
      <section
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] px-5 py-3 flex flex-wrap items-center justify-between gap-3"
        data-testid="crm-painel-multiwa-strip"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="font-extrabold text-slate-900 dark:text-slate-100">
            Monitoramento Multi-WhatsApp
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num tabular-nums text-teal-700 dark:text-teal-300 font-bold">
            {multiWaSnapshot.connectedLines}/{multiWaSnapshot.totalLines} conectado(s)
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num tabular-nums">
            {multiWaSnapshot.atendimentoLines} Atendimento / {multiWaSnapshot.suporteFinanceiroLines} Suporte/Financeiro
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num tabular-nums text-slate-800 dark:text-slate-100 font-semibold">
            {multiWaSnapshot.activeOverflowChats} transbordada(s) em atendimento
          </span>
        </div>

        <button
          type="button"
          onClick={() => onNavigateSubView('monitoramento_whatsapp')}
          data-testid="painel-open-monitoring-btn"
          className="text-xs font-extrabold text-teal-600 dark:text-teal-400 hover:text-[#6EE7B7] transition cursor-pointer whitespace-nowrap"
        >
          Ver painel de monitoramento ao vivo →
        </button>
      </section>

      {/* 4 Core WhatsApp KPI Cards */}
      <section
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
        aria-label="Métricas principais do WhatsApp"
      >
        {/* KPI 1: Status da Conexão */}
        <div
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between"
          data-testid="metric-card-status"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Status da Conexão</span>
            {metrics.isOnline ? (
              <Wifi className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            ) : (
              <WifiOff className="h-4 w-4 text-rose-400" />
            )}
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className={`text-2xl font-extrabold tracking-tight ${
                metrics.isOnline ? 'text-teal-600 dark:text-teal-400' : 'text-rose-300'
              }`}
            >
              {metrics.statusLabel}
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 truncate">
            {bridge.mode === 'evolution' ? 'Evolution API' : 'QR Code Direto'} ·{' '}
            {metrics.totalContacts} contato(s)
          </div>
        </div>

        {/* KPI 2: Total de Mensagens Enviadas */}
        <div
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between"
          data-testid="metric-card-sent"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Total de Mensagens Enviadas</span>
            <ArrowUpRight className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100"
              data-testid="metric-value-total-sent"
            >
              {metrics.totalMessagesSent.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs text-teal-700 dark:text-teal-300 font-mono-num tabular-nums">
              {metrics.sentToday} hoje
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            {metrics.sentByHuman} humanas · {metrics.sentByAi} por IA
          </div>
        </div>

        {/* KPI 3: Mensagens Recebidas Hoje */}
        <div
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between"
          data-testid="metric-card-received-today"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Mensagens Recebidas Hoje</span>
            <ArrowDownLeft className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100"
              data-testid="metric-value-received-today"
            >
              {metrics.receivedToday.toLocaleString('pt-BR')}
            </span>
            <span className="text-xs text-sky-300 font-mono-num tabular-nums">
              {metrics.unreadMessages} não lida(s)
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
            {metrics.totalReceived} recebidas no total · {metrics.openConversations} abertas
          </div>
        </div>

        {/* KPI 4: Auto-Responder IA */}
        <div
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 flex flex-col justify-between"
          data-testid="metric-card-autoresponder"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Auto-Responder WhatsApp</span>
            <Zap className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold font-mono-num tabular-nums text-slate-900 dark:text-slate-100">
              {metrics.activeAutoResponderRules}
            </span>
            <span className="text-xs text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              de {metrics.totalAutoResponderRules} regras ativas
            </span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-600 dark:text-slate-300 font-mono-num tabular-nums">
              {metrics.totalAutoRepliesTriggered} disparo(s)
            </span>
            <button
              type="button"
              onClick={() => onNavigateSubView('auto_responder')}
              className="font-bold text-teal-600 dark:text-teal-400 hover:text-[#6EE7B7] cursor-pointer"
            >
              Configurar →
            </button>
          </div>
        </div>
      </section>
        </>
      )}

      {/* Main 2-Column Workspace: Activity & Chart (7/12) + CRM Assistant Chat (5/12) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Column: Chart + Recent Messages */}
        <div className="xl:col-span-7 space-y-4">
          {/* Hourly Volume Today */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Movimentação do WhatsApp Hoje
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Mensagens enviadas vs. recebidas por faixa horária no dia atual
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-teal-600 dark:bg-teal-500" />
                  Enviadas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#38BDF8]" />
                  Recebidas
                </span>
              </div>
            </div>

            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={metrics.hourlyToday}
                  margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                >
                  <CartesianGrid stroke="currentColor" strokeOpacity={0.12} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="hourLabel"
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={{ stroke: '#CBD5E1', strokeOpacity: 0.4 }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#040D1A',
                      border: '1px solid #1E4749',
                      borderRadius: '10px',
                      color: '#ECFDF5',
                      fontSize: '12px',
                    }}
                    cursor={{ fill: 'rgba(16, 185, 129, 0.08)' }}
                  />
                  <Bar dataKey="enviadas" name="Enviadas" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="recebidas" name="Recebidas" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Recent Messages Log */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                  Atividade Recente do WhatsApp
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Últimas mensagens registradas nas conversas do CRM
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSubView('conversas')}
                className="text-xs font-bold text-teal-600 dark:text-teal-400 hover:text-[#6EE7B7] cursor-pointer whitespace-nowrap"
              >
                Ver todas →
              </button>
            </div>

            {metrics.recentActivity.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-600 dark:text-slate-300">
                Nenhuma mensagem registrada ainda. Conecte seu WhatsApp ou inicie uma conversa em{' '}
                <strong className="text-slate-900 dark:text-slate-100">Conversas</strong>.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {metrics.recentActivity.map((item) => {
                  const isIncoming = item.sender === 'cliente';
                  const isAi = item.sender === 'ia';
                  return (
                    <div
                      key={item.id}
                      className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-extrabold text-slate-900 dark:text-slate-100 truncate">
                            {item.contactName}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span
                            className={`text-[11px] font-semibold ${
                              isIncoming
                                ? 'text-sky-700 dark:text-sky-300'
                                : isAi
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-teal-700 dark:text-teal-400'
                            }`}
                          >
                            {isIncoming
                              ? 'Recebida'
                              : isAi
                                ? 'Auto-IA enviada'
                                : 'Enviada'}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num tabular-nums">
                            {formatTimeHm(item.createdAtIso)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 truncate">{item.body}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenContactChat(item.contactId)}
                        className="shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-teal-100 hover:border-teal-500 dark:hover:border-teal-400 transition cursor-pointer"
                      >
                        Abrir
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Multi-Turn CRM Assistant Chat */}
        <aside
          className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111A2E] overflow-hidden flex flex-col h-[485px]"
          data-testid="crm-gemini-chatbot-panel"
          aria-label="Assistente do CRM"
        >
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-500/16 border border-teal-300 dark:border-teal-500/40 text-teal-600 dark:text-teal-400">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  Assistente do CRM
                </h3>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                  Roteiros de atendimento, follow-up e análise rápida
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setChatMessages([]);
                setChatError(null);
              }}
              disabled={chatMessages.length === 0 && !chatError}
              data-testid="crm-gemini-chat-clear"
              aria-label="Limpar histórico do assistente"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-teal-500 dark:hover:border-teal-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 transition cursor-pointer shrink-0"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Limpar</span>
            </button>
          </div>

          {/* Role & Mode Configuration Bar */}
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              Especialidade do assistente
              <select
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(e.target.value)}
                data-testid="crm-gemini-role-select"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                {roleOptions.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300">
              Velocidade de resposta
              <select
                value={selectedModel}
                onChange={(e) =>
                  setSelectedModel(
                    e.target.value as 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
                  )
                }
                data-testid="crm-gemini-model-select"
                className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-2.5 py-1.5 text-xs text-teal-700 dark:text-teal-300 focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none cursor-pointer"
              >
                <option value="gemini-4-hydrogen">Equilibrado (Recomendado)</option>
                <option value="gemini-3.1-flash-lite">Ultra-rápido</option>
              </select>
            </label>
          </div>

          {/* Scrollable Message Thread */}
          <div
            className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50 dark:bg-[#0B1120]"
            data-testid="crm-gemini-chat-thread"
          >
            {chatMessages.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Converse em múltiplos turnos mantendo o contexto da operação de hoje. Escolha um
                  papel acima ou clique em uma sugestão:
                </p>
                <div className="space-y-1.5">
                  {QUICK_ASSISTANT_PROMPTS.map((prompt, idx) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={chatLoading}
                      data-testid={`crm-gemini-quick-${idx}`}
                      onClick={() => void handleSendChat(prompt)}
                      className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111A2E] px-3 py-2 text-xs text-slate-800 dark:text-slate-100 hover:border-teal-400 dark:hover:border-teal-400 hover:bg-teal-50 dark:hover:bg-teal-500/15 transition cursor-pointer"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              chatMessages.map((m) => {
                const isUser = m.role === 'user';
                return (
                  <div
                    key={m.id}
                    data-testid={`crm-gemini-msg-${m.role}`}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                        isUser
                          ? 'bg-teal-50/80 dark:bg-[#0D282C] border border-teal-300 dark:border-teal-500/45 text-slate-900 dark:text-slate-100 rounded-tr-sm'
                          : 'bg-teal-50/80 dark:bg-[#0D282C] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-tl-sm'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 text-[10px] text-slate-600 dark:text-slate-300">
                        <span className="font-bold text-teal-900 dark:text-teal-100">
                          {isUser ? 'Você' : activeRole.label}
                        </span>
                        <span className="font-mono-num tabular-nums">
                          {formatTimeHm(m.createdAtIso)}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap">{m.text}</p>
                    </div>
                  </div>
                );
              })
            )}

            {chatLoading && (
              <div className="flex items-start" data-testid="crm-gemini-chat-loading">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-sm border border-slate-200 dark:border-slate-700 bg-teal-50/80 dark:bg-[#0D282C] px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-600 dark:text-teal-400" />
                  <span>Consultando Gemini...</span>
                </div>
              </div>
            )}

            {chatError && (
              <div
                data-testid="crm-gemini-chat-error"
                className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200 flex items-start justify-between gap-2"
              >
                <span>{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError(null)}
                  aria-label="Fechar aviso de erro"
                  className="text-rose-300 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendChat();
            }}
            className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1729] flex items-end gap-2"
          >
            <label htmlFor="crm-gemini-chat-input" className="sr-only">
              Mensagem para o Assistente Gemini
            </label>
            <textarea
              id="crm-gemini-chat-input"
              rows={2}
              value={chatInput}
              data-testid="crm-gemini-chat-input"
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendChat();
                }
              }}
              placeholder="Pergunte sobre suas métricas, peça roteiros ou simule respostas..."
              className="flex-1 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-[#5F8E88] focus:border-teal-500 dark:focus:border-teal-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={chatLoading || !chatInput.trim()}
              data-testid="crm-gemini-chat-send"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-teal-600 dark:bg-teal-500 px-4 text-xs font-extrabold text-white dark:text-slate-950 hover:bg-teal-700 dark:hover:bg-teal-400 disabled:opacity-50 transition cursor-pointer shrink-0"
            >
              {chatLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Enviar</span>
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
};
